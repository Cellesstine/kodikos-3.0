"""Comprehensive tests for deterministic construction intelligence rules, alert lifecycle, and company isolation."""
from datetime import timedelta
from decimal import Decimal

from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.budgets.models import BudgetLine
from apps.core.models import AuditLog, Company
from apps.equipment.models import Equipment, EquipmentAssignment, EquipmentNeed, Rental, UsageLog
from apps.insights import rules
from apps.insights.models import Alert
from apps.inventory import services as stock_services
from apps.inventory.models import Material, StockLocation
from apps.procurement import services as proc_services
from apps.procurement.models import Invoice, InvoiceLine, POLine, PurchaseOrder, Quotation
from apps.progress import services as prog_services
from apps.progress.models import Activity, ActivityDependency, ActivityMaterial
from apps.projects.models import Project, Site
from apps.suppliers.models import Supplier


class InsightsRulesAndLifecycleTests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.company = Company.objects.create(name="SARL BatiSud Algérie")
        self.other_company = Company.objects.create(name="EURL Concurrent")

        self.project = Project.objects.create(
            company=self.company,
            code="SA-01",
            name="Pôle Urbain Sidi Abdellah",
            wilaya="Alger",
            status=Project.Status.ACTIVE,
            start_date=self.today - timedelta(days=20),
            end_date=self.today + timedelta(days=30),
            contract_value=Decimal("10000000.00"),
        )
        self.site = Site.objects.create(
            company=self.company, project=self.project, name="Zone A", address="Alger"
        )
        self.location = StockLocation.objects.create(
            company=self.company, site=self.site, name="Magasin Central"
        )

        self.supplier = Supplier.objects.create(
            company=self.company,
            name="Lafarge Holcim Algérie",
            tax_id="001616012345",
            status=Supplier.Status.APPROVED,
        )

        # Realistic Algerian BTP materials
        self.cement = Material.objects.create(
            company=self.company,
            sku="CIM-CPJ42",
            name="Ciment CPJ 42.5",
            unit="t",
            pack_size=Decimal("10.000"),
            safety_stock=Decimal("20.000"),
            lead_time_days=4,
        )
        self.rebar = Material.objects.create(
            company=self.company,
            sku="FER-HA12",
            name="Rond à Béton HA12",
            unit="t",
            pack_size=Decimal("5.000"),
            safety_stock=Decimal("15.000"),
            lead_time_days=5,
        )
        self.sand = Material.objects.create(
            company=self.company,
            sku="SAB-03",
            name="Sable Lavé 0/3",
            unit="m3",
            pack_size=Decimal("20.000"),
            safety_stock=Decimal("10.000"),
            lead_time_days=3,
        )

        self.bl_conc = BudgetLine.objects.create(
            company=self.company,
            project=self.project,
            code="03-200",
            description="Béton & Ciment",
            amount=Decimal("2000000.00"),
        )

    def _headers(self, company=None):
        return {"HTTP_X_COMPANY_ID": str((company or self.company).id)}

    def test_material_shortage_and_late_delivery_detection(self):
        # 120t cement on hand, activity needs 500t over 30 days, incoming PO 100t arrives late (day +25)
        stock_services.post_movement(
            material=self.cement,
            location=self.location,
            kind="receipt",
            qty=Decimal("120.000"),
            unit_cost=Decimal("14500.00"),
        )
        act = Activity.objects.create(
            company=self.company,
            project=self.project,
            site=self.site,
            name="Coulage Dalle R+3",
            unit="m3",
            planned_qty=Decimal("1000.000"),
            planned_start=self.today,
            planned_end=self.today + timedelta(days=29),
        )
        ActivityMaterial.objects.create(
            company=self.company,
            activity=act,
            material=self.cement,
            qty_per_unit=Decimal("0.5000"),
            waste_pct=Decimal("0.00"),
        )
        po = PurchaseOrder.objects.create(
            company=self.company, number="BC-2026-100", project=self.project, supplier=self.supplier
        )
        POLine.objects.create(
            company=self.company,
            po=po,
            material=self.cement,
            budget_line=self.bl_conc,
            qty=Decimal("100.000"),
            unit_price=Decimal("14500.00"),
            promised_date=self.today + timedelta(days=25),
        )
        proc_services.submit_po(po)
        proc_services.approve_po(po)

        findings = rules.material_shortages(self.project, horizon=30, today=self.today)
        self.assertEqual(len(findings), 1)
        f = findings[0]
        self.assertEqual(f["material_name"], "Ciment CPJ 42.5")
        self.assertEqual(f["available_qty"], 120.0)
        self.assertEqual(f["required_qty"], 500.0)
        self.assertEqual(f["expected_incoming_qty"], 100.0)
        self.assertGreater(f["shortage_qty"], 0)
        self.assertIn("delivery_after_need", f["issues"])
        self.assertIn("insufficient_for_project_completion", f["issues"])
        self.assertEqual(f["severity"], "critical")

    def test_missing_data_emits_data_quality_warning_not_shortage(self):
        # In-progress activity without ActivityMaterial should trigger data_quality, not material_shortage
        Activity.objects.create(
            company=self.company,
            project=self.project,
            site=self.site,
            name="Maçonnerie Brique Rouge",
            unit="m2",
            planned_qty=Decimal("200.000"),
            planned_start=self.today - timedelta(days=2),
            planned_end=self.today + timedelta(days=10),
            status=Activity.Status.IN_PROGRESS,
        )
        intel = rules.material_intelligence(self.project, horizon=30, today=self.today)
        self.assertEqual(intel["shortages"], [])
        self.assertEqual(len(intel["data_warnings"]), 1)

        rules.run_all(self.project, today=self.today)
        self.assertFalse(Alert.objects.filter(project=self.project, type="material_shortage").exists())
        self.assertTrue(Alert.objects.filter(project=self.project, type="data_quality").exists())

    def test_construction_delay_and_dependency_cascade(self):
        pred = Activity.objects.create(
            company=self.company,
            project=self.project,
            site=self.site,
            name="Terrassement",
            unit="m3",
            planned_qty=Decimal("100.000"),
            planned_start=self.today - timedelta(days=15),
            planned_end=self.today - timedelta(days=2),
            status=Activity.Status.BLOCKED,
            blocked_reason="Intempéries",
        )
        succ = Activity.objects.create(
            company=self.company,
            project=self.project,
            site=self.site,
            name="Fondations Béton",
            unit="m3",
            planned_qty=Decimal("80.000"),
            planned_start=self.today,
            planned_end=self.today + timedelta(days=10),
        )
        ActivityDependency.objects.create(
            company=self.company, predecessor=pred, successor=succ, lag_days=2
        )

        found = rules.delays(self.project, today=self.today)
        types = [d["type"] for d in found]
        self.assertIn("delay", types)
        self.assertGreaterEqual(len(found), 2)

    def test_budget_overrun_and_price_spike_detection(self):
        Quotation.objects.create(
            company=self.company,
            supplier=self.supplier,
            material=self.sand,
            project=self.project,
            unit_price=Decimal("2500.00"),
        )
        # PO exceeding available budget on bl_conc (2,000,000) & high unit price (+40% vs quotation)
        po = PurchaseOrder.objects.create(
            company=self.company, number="BC-OVER-1", project=self.project, supplier=self.supplier
        )
        POLine.objects.create(
            company=self.company,
            po=po,
            material=self.sand,
            budget_line=self.bl_conc,
            qty=Decimal("700.000"),
            unit_price=Decimal("3500.00"),  # 2,450,000 > 2,000,000 budget AND +40% vs quote 2500
            promised_date=self.today + timedelta(days=2),
        )
        proc_services.submit_po(po)

        overruns = rules.budget_overruns(self.project, today=self.today)
        keys = {o["dedup_key"] for o in overruns}
        self.assertTrue(any(k.startswith("budget:po_exceeds:") for k in keys))
        self.assertTrue(any(k.startswith("budget:price_spike:") for k in keys))

    def test_supplier_performance_invoice_mismatch_and_delivery_monitoring(self):
        po = PurchaseOrder.objects.create(
            company=self.company, number="BC-SUP-1", project=self.project, supplier=self.supplier
        )
        pl = POLine.objects.create(
            company=self.company,
            po=po,
            material=self.rebar,
            budget_line=self.bl_conc,
            qty=Decimal("20.000"),
            unit_price=Decimal("50000.00"),
            promised_date=self.today - timedelta(days=6),  # overdue
        )
        proc_services.submit_po(po)
        proc_services.approve_po(po)

        # Partial delivery with 4t rejected
        proc_services.receive_delivery(
            po,
            self.location,
            [{"po_line": pl, "qty_received": Decimal("14.000"), "qty_rejected": Decimal("4.000"), "reason": "Rouille"}],
            note_no="BL-101",
        )
        # Invoice for 14t when only 10t accepted -> qty_mismatch
        inv = Invoice.objects.create(
            company=self.company, supplier=self.supplier, invoice_no="FAC-101", date=self.today
        )
        InvoiceLine.objects.create(
            company=self.company, invoice=inv, po_line=pl, qty=Decimal("14.000"), unit_price=Decimal("50000.00")
        )
        proc_services.match_invoice(inv)

        sc = rules.supplier_scorecard(self.supplier, today=self.today)
        self.assertEqual(sc["late_deliveries"], 1)
        self.assertEqual(sc["invoice_mismatches"], 1)
        self.assertEqual(sc["rejected_qty"], 4.0)
        self.assertGreaterEqual(sc["risk_score"], 50)

        delivs = rules.delivery_risks(self.project, today=self.today)
        self.assertTrue(any("delivery:late:" in d["dedup_key"] for d in delivs))
        self.assertTrue(any("delivery:rejected:" in d["dedup_key"] for d in delivs))
        self.assertTrue(any(m["match"].status == "qty_mismatch" for m in rules.invoice_mismatches(self.project)))

    def test_equipment_idle_detection(self):
        eq = Equipment.objects.create(
            company=self.company, code="GR-01", name="Grue à Tour", ownership="rented"
        )
        EquipmentAssignment.objects.create(
            company=self.company, equipment=eq, project=self.project, site=self.site, date_from=self.today - timedelta(days=10)
        )
        Rental.objects.create(
            company=self.company,
            equipment=eq,
            supplier=self.supplier,
            start_date=self.today - timedelta(days=10),
            end_date=self.today + timedelta(days=10),
            daily_rate=Decimal("40000.00"),
        )
        EquipmentNeed.objects.create(
            company=self.company,
            equipment=eq,
            project=self.project,
            date_from=self.today - timedelta(days=10),
            date_to=self.today + timedelta(days=2),
        )
        for d in range(5):
            UsageLog.objects.create(
                company=self.company, equipment=eq, date=self.today - timedelta(days=d), status="idle", hours=0
            )

        idle = rules.idle_rentals(self.project, today=self.today)
        self.assertEqual(len(idle), 1)
        self.assertGreater(idle[0]["leakage"], Decimal("0"))

    def test_alert_deduplication_and_auto_resolution_and_history(self):
        # Create shortage condition
        act = Activity.objects.create(
            company=self.company,
            project=self.project,
            site=self.site,
            name="Maçonnerie",
            unit="m2",
            planned_qty=Decimal("100.000"),
            planned_start=self.today,
            planned_end=self.today + timedelta(days=5),
        )
        ActivityMaterial.objects.create(
            company=self.company, activity=act, material=self.cement, qty_per_unit=Decimal("0.5000")
        )
        rules.run_all(self.project, today=self.today)
        alerts = Alert.objects.filter(project=self.project, type="material_shortage")
        self.assertEqual(alerts.count(), 1)
        alert = alerts.first()

        # Acknowledge via API
        ack = self.client.post(f"/insights/alerts/{alert.id}/acknowledge/", {}, format="json", **self._headers())
        self.assertEqual(ack.status_code, 200)

        # Running rules again must NOT create a duplicate open alert
        rules.run_all(self.project, today=self.today)
        self.assertEqual(Alert.objects.filter(project=self.project, type="material_shortage").count(), 1)
        alert.refresh_from_db()
        self.assertEqual(alert.status, Alert.Status.ACK)

        # Fulfill stock above required + safety_stock (50 + 20 = 70 -> receive 80)
        stock_services.post_movement(
            material=self.cement, location=self.location, kind="receipt", qty=Decimal("80.000")
        )
        rules.run_all(self.project, today=self.today)
        alert.refresh_from_db()
        self.assertEqual(alert.status, Alert.Status.RESOLVED)
        self.assertIsNotNone(alert.resolved_at)

        # Check alert history endpoint
        hist = self.client.get(f"/insights/alerts/{alert.id}/history/", **self._headers())
        self.assertEqual(hist.status_code, 200)
        actions = [h["action"] for h in hist.json()]
        self.assertIn("raised", actions)
        self.assertIn("acknowledged", actions)
        self.assertIn("auto_resolved", actions)

    def test_company_data_isolation(self):
        other_proj = Project.objects.create(
            company=self.other_company, code="OTH-1", name="Projet Secret Concurrent", status=Project.Status.ACTIVE
        )
        Alert.objects.create(
            company=self.other_company,
            project=other_proj,
            title="Secret Alert",
            type="delay",
            severity="critical",
            reason="Secret delay",
            dedup_key="secret:1",
        )
        # Company A cannot see Company B's portfolio, project intelligence, or alerts
        port = self.client.get("/insights/portfolio/intelligence/", **self._headers(self.company))
        self.assertEqual(port.status_code, 200)
        proj_ids = [p["id"] for p in port.json()["projects"]]
        self.assertNotIn(str(other_proj.id), proj_ids)

        forbidden_intel = self.client.get(
            f"/insights/projects/{other_proj.id}/intelligence/", **self._headers(self.company)
        )
        self.assertEqual(forbidden_intel.status_code, 404)

    def test_run_rules_management_command_and_seed_materials(self):
        call_command("run_rules", project=str(self.project.id))
        call_command("seed_demo")
        demo_co = Company.objects.get(name="SARL BatiSud Algérie")
        names = set(Material.objects.filter(company=demo_co).values_list("name", flat=True))
        for expected in ["Ciment CPJ 42.5", "Rond à Béton HA12", "Sable Lavé 0/3", "Brique Rouge 8 Trous", "Tube PVC Assainissement Ø200"]:
            self.assertIn(expected, names)

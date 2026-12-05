"""Idempotent management command to seed realistic Algerian BTP demo data for SARL BatiSud Algérie."""
from datetime import timedelta
from decimal import Decimal
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.budgets.models import BudgetLine
from apps.core.models import Company
from apps.equipment.models import Equipment, EquipmentAssignment, EquipmentNeed, Rental, UsageLog
from apps.insights import rules
from apps.inventory import services as stock_services
from apps.inventory.models import Material, StockLocation
from apps.procurement import services as proc_services
from apps.procurement.models import (
    Invoice,
    InvoiceLine,
    POLine,
    PRItem,
    PurchaseOrder,
    PurchaseRequest,
    Quotation,
)
from apps.progress import services as prog_services
from apps.progress.models import Activity, ActivityMaterial
from apps.projects.models import Project, Site
from apps.suppliers.models import Supplier, SupplierDocument


class Command(BaseCommand):
    help = "Seeds realistic demo data for SARL BatiSud Algérie if not already present."

    @transaction.atomic
    def handle(self, *args, **options):
        today = timezone.localdate()
        company, _ = Company.objects.get_or_create(name="SARL BatiSud Algérie")

        if Project.objects.filter(company=company).exists():
            # Ensure standard BTP materials exist on already-seeded demo companies
            extra_mats = [
                ("SAB-03", "Sable Lavé 0/3", "m3", Decimal("20.000"), Decimal("40.000"), 3),
                ("GRA-815", "Gravier 8/15 & 15/25", "m3", Decimal("25.000"), Decimal("50.000"), 3),
                ("BRI-8T", "Brique Rouge 8 Trous", "u", Decimal("1000.000"), Decimal("3000.000"), 4),
                ("BET-C25", "Béton Prêt à l'Emploi C25/30", "m3", Decimal("10.000"), Decimal("20.000"), 2),
                ("CAB-RO2V", "Câble Électrique U1000 RO2V", "ml", Decimal("100.000"), Decimal("250.000"), 6),
                ("PVC-200", "Tube PVC Assainissement Ø200", "ml", Decimal("50.000"), Decimal("120.000"), 5),
            ]
            for sku, name, unit, pack, safety, lt in extra_mats:
                Material.objects.get_or_create(
                    company=company,
                    sku=sku,
                    defaults={
                        "name": name,
                        "unit": unit,
                        "pack_size": pack,
                        "safety_stock": safety,
                        "lead_time_days": lt,
                    },
                )
            for proj in Project.objects.filter(company=company, status=Project.Status.ACTIVE):
                rules.run_all(proj)
            self.stdout.write(self.style.NOTICE("Demo data already exists for SARL BatiSud Algérie (materials & rules synced)."))
            return

        # Projects & Sites
        p1 = Project.objects.create(
            company=company,
            code="SA-2026",
            name="Pôle Urbain Sidi Abdellah",
            opportunity_name="AO-2026-12 · Réalisation 400 Logements LPL & VRD",
            client_name="OPGI Sidi Abdellah",
            market_ref="M-2026/041",
            contract_type="Marché Public",
            wilaya="Alger",
            commune="Sidi Abdellah · ZHUN Lot A",
            lead="Direction Travaux Centre",
            notes="Gros œuvre, ferraillage HA et suivi CTC.",
            status=Project.Status.ACTIVE,
            start_date=today - timedelta(days=45),
            end_date=today + timedelta(days=240),
            contract_value=Decimal("42000000.00"),
        )
        p2 = Project.objects.create(
            company=company,
            code="OR-2026",
            name="Résidence Les Jasmins Oran",
            opportunity_name="AO-2026-19 · Promotion Résidentielle R+7",
            client_name="Promoteur Oran Ouest",
            market_ref="M-2026/067",
            contract_type="Promotion Immobilière",
            wilaya="Oran",
            commune="Bir El Djir · Ilot B",
            lead="Direction Travaux Ouest",
            notes="Fondations spéciales et infrastructure béton armé.",
            status=Project.Status.ACTIVE,
            start_date=today - timedelta(days=20),
            end_date=today + timedelta(days=180),
            contract_value=Decimal("26500000.00"),
        )

        s1 = Site.objects.create(company=company, project=p1, name="Sidi Abdellah · ZHUN Lot A", address="16 - Alger")
        s2 = Site.objects.create(company=company, project=p2, name="Bir El Djir · Ilot B", address="31 - Oran")

        loc1 = StockLocation.objects.create(company=company, site=s1, name="Magasin Central Sidi Abdellah")
        loc2 = StockLocation.objects.create(company=company, site=s2, name="Parc Oran")

        # Budget lines (DQE)
        bl_steel = BudgetLine.objects.create(
            company=company, project=p1, code="03-100", description="Gros Oeuvre & Ferraillage", amount=Decimal("18500000.00")
        )
        bl_conc = BudgetLine.objects.create(
            company=company, project=p1, code="03-200", description="Béton & Ciment CPJ42.5", amount=Decimal("14000000.00")
        )
        bl_mep = BudgetLine.objects.create(
            company=company, project=p1, code="05-100", description="Coffrage & Échafaudage", amount=Decimal("9500000.00")
        )
        bl_oran = BudgetLine.objects.create(
            company=company, project=p2, code="03-150", description="Fondations & Infrastructure", amount=Decimal("12000000.00")
        )

        # Suppliers & Compliance documents
        sup_tosyali = Supplier.objects.create(
            company=company, name="Tosyali Algérie", tax_id="001631098765432", status=Supplier.Status.APPROVED, payment_terms_days=30
        )
        sup_lafarge = Supplier.objects.create(
            company=company, name="Lafarge Holcim Algérie", tax_id="001616012345678", status=Supplier.Status.APPROVED, payment_terms_days=45
        )
        sup_cosider = Supplier.objects.create(
            company=company, name="Cosider Location Engins", tax_id="001616099887766", status=Supplier.Status.PENDING, payment_terms_days=30
        )

        SupplierDocument.objects.create(
            company=company, supplier=sup_tosyali, doc_type="Attestation CNAS", expires_on=today + timedelta(days=120)
        )
        SupplierDocument.objects.create(
            company=company, supplier=sup_lafarge, doc_type="Extrait de Rôle", expires_on=today + timedelta(days=10)
        )
        SupplierDocument.objects.create(
            company=company, supplier=sup_cosider, doc_type="Registre de Commerce", expires_on=today + timedelta(days=30)
        )

        # Materials & Quotations
        mat_rebar = Material.objects.create(
            company=company, sku="FER-HA12", name="Rond à Béton HA12", unit="t", pack_size=Decimal("5.000"), safety_stock=Decimal("15.000"), lead_time_days=5
        )
        mat_cement = Material.objects.create(
            company=company, sku="CIM-CPJ42", name="Ciment CPJ 42.5", unit="t", pack_size=Decimal("10.000"), safety_stock=Decimal("20.000"), lead_time_days=4
        )
        mat_plywood = Material.objects.create(
            company=company, sku="COF-PAN", name="Panneau Coffrage 27mm", unit="m2", pack_size=Decimal("50.000"), safety_stock=Decimal("100.000"), lead_time_days=7
        )
        mat_sand = Material.objects.create(
            company=company, sku="SAB-03", name="Sable Lavé 0/3", unit="m3", pack_size=Decimal("20.000"), safety_stock=Decimal("40.000"), lead_time_days=3
        )
        mat_gravel = Material.objects.create(
            company=company, sku="GRA-815", name="Gravier 8/15 & 15/25", unit="m3", pack_size=Decimal("25.000"), safety_stock=Decimal("50.000"), lead_time_days=3
        )
        mat_bricks = Material.objects.create(
            company=company, sku="BRI-8T", name="Brique Rouge 8 Trous", unit="u", pack_size=Decimal("1000.000"), safety_stock=Decimal("3000.000"), lead_time_days=4
        )
        mat_concrete = Material.objects.create(
            company=company, sku="BET-C25", name="Béton Prêt à l'Emploi C25/30", unit="m3", pack_size=Decimal("10.000"), safety_stock=Decimal("20.000"), lead_time_days=2
        )
        mat_cables = Material.objects.create(
            company=company, sku="CAB-RO2V", name="Câble Électrique U1000 RO2V", unit="ml", pack_size=Decimal("100.000"), safety_stock=Decimal("250.000"), lead_time_days=6
        )
        mat_pvc = Material.objects.create(
            company=company, sku="PVC-200", name="Tube PVC Assainissement Ø200", unit="ml", pack_size=Decimal("50.000"), safety_stock=Decimal("120.000"), lead_time_days=5
        )

        Quotation.objects.create(
            company=company, supplier=sup_tosyali, material=mat_rebar, project=p1, unit_price=Decimal("132000.00"), valid_until=today + timedelta(days=60)
        )
        Quotation.objects.create(
            company=company, supplier=sup_lafarge, material=mat_cement, project=p1, unit_price=Decimal("14500.00"), valid_until=today + timedelta(days=60)
        )

        # Initial stock movements (simulated demo stock)
        stock_services.post_movement(
            material=mat_rebar, location=loc1, kind="receipt", qty=Decimal("8.000"), unit_cost=Decimal("132000.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_cement, location=loc1, kind="receipt", qty=Decimal("45.000"), unit_cost=Decimal("14500.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_plywood, location=loc2, kind="receipt", qty=Decimal("220.000"), unit_cost=Decimal("2400.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_sand, location=loc1, kind="receipt", qty=Decimal("32.000"), unit_cost=Decimal("2800.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_gravel, location=loc1, kind="receipt", qty=Decimal("65.000"), unit_cost=Decimal("3100.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_bricks, location=loc1, kind="receipt", qty=Decimal("4500.000"), unit_cost=Decimal("38.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_concrete, location=loc2, kind="receipt", qty=Decimal("28.000"), unit_cost=Decimal("13500.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_cables, location=loc1, kind="receipt", qty=Decimal("320.000"), unit_cost=Decimal("420.00"), ref_type="opening_stock"
        )
        stock_services.post_movement(
            material=mat_pvc, location=loc2, kind="receipt", qty=Decimal("90.000"), unit_cost=Decimal("1850.00"), ref_type="opening_stock"
        )

        # WBS Activities & Progress
        act_ferraillage = Activity.objects.create(
            company=company,
            project=p1,
            site=s1,
            name="Ferraillage Voiles & Poteaux R+2",
            unit="m3",
            planned_qty=Decimal("120.000"),
            planned_start=today - timedelta(days=15),
            planned_end=today + timedelta(days=10),
        )
        act_dalle = Activity.objects.create(
            company=company,
            project=p1,
            site=s1,
            name="Coulage Dalle Pleine Niveau 2",
            unit="m3",
            planned_qty=Decimal("180.000"),
            planned_start=today - timedelta(days=5),
            planned_end=today + timedelta(days=20),
        )
        act_oran = Activity.objects.create(
            company=company,
            project=p2,
            site=s2,
            name="Terrassement & Radier Général",
            unit="m3",
            planned_qty=Decimal("250.000"),
            planned_start=today - timedelta(days=10),
            planned_end=today + timedelta(days=25),
        )

        ActivityMaterial.objects.create(
            company=company, activity=act_ferraillage, material=mat_rebar, qty_per_unit=Decimal("0.3500"), waste_pct=Decimal("3.00")
        )
        ActivityMaterial.objects.create(
            company=company, activity=act_dalle, material=mat_cement, qty_per_unit=Decimal("0.3500"), waste_pct=Decimal("2.00")
        )

        prog_services.add_progress(act_ferraillage, Decimal("28.000"), "in_progress", note="Poteaux zone A ferraillés")
        prog_services.add_progress(act_dalle, Decimal("45.000"), "in_progress", note="Coulage 25% dalle niveau 2")
        prog_services.add_progress(act_oran, Decimal("75.000"), "in_progress", note="Radier zone nord terminé")

        # Purchase Requests (one submitted awaiting approval, one approved)
        pr_pending = PurchaseRequest.objects.create(
            company=company, project=p1, site=s1, needed_by=today + timedelta(days=4)
        )
        PRItem.objects.create(company=company, request=pr_pending, material=mat_rebar, activity=act_ferraillage, qty=Decimal("25.000"))
        proc_services.submit_pr(pr_pending)

        pr_approved = PurchaseRequest.objects.create(
            company=company, project=p1, site=s1, needed_by=today + timedelta(days=2)
        )
        pr_item_cem = PRItem.objects.create(company=company, request=pr_approved, material=mat_cement, activity=act_dalle, qty=Decimal("40.000"))
        proc_services.submit_pr(pr_approved)
        proc_services.decide_pr(pr_approved, approve=True, comment="Urgent coulage R+2")

        # Purchase Order 1: Approved & Sent, partially received + disputed invoice (3-way match)
        po1 = PurchaseOrder.objects.create(company=company, number="BC-2026-014", project=p1, supplier=sup_lafarge)
        po1_line = POLine.objects.create(
            company=company,
            po=po1,
            material=mat_cement,
            budget_line=bl_conc,
            request_item=pr_item_cem,
            qty=Decimal("40.000"),
            unit_price=Decimal("14500.00"),
            promised_date=today + timedelta(days=1),
        )
        proc_services.submit_po(po1)
        proc_services.approve_po(po1, comment="Budget lot béton validé")
        po1.status = PurchaseOrder.Status.SENT
        po1.save()

        proc_services.receive_delivery(
            po1,
            loc1,
            [{"po_line": po1_line, "qty_received": Decimal("35.000"), "qty_rejected": Decimal("2.000"), "reason": "Sacs endommagés"}],
            note_no="BL-8841",
        )

        inv1 = Invoice.objects.create(
            company=company, supplier=sup_lafarge, invoice_no="FAC-2026-091", date=today
        )
        InvoiceLine.objects.create(
            company=company, invoice=inv1, po_line=po1_line, qty=Decimal("35.000"), unit_price=Decimal("14500.00")
        )
        proc_services.match_invoice(inv1)

        # Purchase Order 2: Sent, awaiting gate delivery
        po2 = PurchaseOrder.objects.create(company=company, number="BC-2026-019", project=p1, supplier=sup_tosyali)
        POLine.objects.create(
            company=company,
            po=po2,
            material=mat_rebar,
            budget_line=bl_steel,
            qty=Decimal("15.000"),
            unit_price=Decimal("132000.00"),
            promised_date=today + timedelta(days=3),
        )
        proc_services.submit_po(po2)
        proc_services.approve_po(po2, comment="Approvisionnement fer HA12")
        po2.status = PurchaseOrder.Status.SENT
        po2.save()

        # Purchase Order 3: Pending Approval
        po3 = PurchaseOrder.objects.create(company=company, number="BC-2026-022", project=p1, supplier=sup_lafarge)
        POLine.objects.create(
            company=company,
            po=po3,
            material=mat_plywood,
            budget_line=bl_mep,
            qty=Decimal("150.000"),
            unit_price=Decimal("2400.00"),
            promised_date=today + timedelta(days=6),
        )
        proc_services.submit_po(po3)

        # Purchase Order 4 (Oran)
        po4 = PurchaseOrder.objects.create(company=company, number="BC-2026-025", project=p2, supplier=sup_tosyali)
        POLine.objects.create(
            company=company,
            po=po4,
            material=mat_rebar,
            budget_line=bl_oran,
            qty=Decimal("20.000"),
            unit_price=Decimal("132000.00"),
            promised_date=today + timedelta(days=4),
        )
        proc_services.submit_po(po4)
        proc_services.approve_po(po4, comment="Lot fondations Oran")

        # Equipment, Rentals & Usage Logs (including idle rental signal)
        eq_crane = Equipment.objects.create(company=company, code="GR-POTAIN-01", name="Grue à Tour Potain MC85", ownership="rented")
        eq_excavator = Equipment.objects.create(company=company, code="PEL-CAT-320", name="Pelle Hydraulique CAT 320", ownership="owned")

        EquipmentAssignment.objects.create(company=company, equipment=eq_crane, project=p1, site=s1, date_from=today - timedelta(days=20))
        EquipmentAssignment.objects.create(company=company, equipment=eq_excavator, project=p2, site=s2, date_from=today - timedelta(days=15))

        Rental.objects.create(
            company=company,
            equipment=eq_crane,
            supplier=sup_cosider,
            start_date=today - timedelta(days=20),
            end_date=today + timedelta(days=25),
            daily_rate=Decimal("45000.00"),
        )
        EquipmentNeed.objects.create(
            company=company,
            equipment=eq_crane,
            project=p1,
            date_from=today - timedelta(days=20),
            date_to=today + timedelta(days=10),
        )
        for d in range(6):
            UsageLog.objects.create(
                company=company,
                equipment=eq_crane,
                date=today - timedelta(days=d),
                status="idle",
                hours=Decimal("0.0"),
            )
        UsageLog.objects.create(
            company=company,
            equipment=eq_excavator,
            date=today,
            status="working",
            hours=Decimal("8.5"),
        )

        # Run rules engine to generate real alerts
        n_alerts = rules.run_all(p1) + rules.run_all(p2)
        self.stdout.write(self.style.SUCCESS(f"Seeded SARL BatiSud Algérie successfully ({n_alerts} alerts generated)."))

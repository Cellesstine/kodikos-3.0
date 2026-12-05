from datetime import date, timedelta
from decimal import Decimal
from rest_framework.test import APITestCase

from apps.core.models import AuditLog, Company
from apps.insights.models import Alert
from apps.inventory.models import StockLocation
from apps.progress.models import Activity
from apps.projects.models import Project, Site


class ProjectsApiTests(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="SARL BatiSud Algérie")
        self.headers = {"HTTP_X_COMPANY_ID": str(self.company.id)}

    def test_create_project_persists_metadata_and_provisions_site_and_stock_location(self):
        res = self.client.post(
            "/projects/projects/create/",
            {
                "name": "Résidence Les Oliviers",
                "opportunity_name": "AO-2026-24 · 250 Logements",
                "client_name": "OPGI Alger Est",
                "market_ref": "M-2026/084",
                "contract_type": "Marché Public",
                "wilaya": "Alger",
                "commune": "Sidi Abdellah",
                "lead": "Direction Travaux",
                "notes": "Suivi CTC",
                "health_status": "on_track",
                "contract_value": "950000000.00",
            },
            format="json",
            **self.headers,
        )
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        self.assertEqual(body["code"], "RL")
        self.assertEqual(body["opportunity_name"], "AO-2026-24 · 250 Logements")
        self.assertEqual(body["client_name"], "OPGI Alger Est")
        self.assertEqual(body["wilaya"], "Alger")
        self.assertEqual(body["health_status"], "on_track")
        self.assertEqual(body["phase"], "Active")
        self.assertEqual(body["budget"], 950000000.0)
        self.assertEqual(body["sites_count"], 1)

        project = Project.objects.get(pk=body["id"])
        site = Site.objects.get(project=project)
        self.assertEqual(site.name, "Sidi Abdellah")
        self.assertTrue(StockLocation.objects.filter(site=site, name="Magasin Central").exists())
        self.assertTrue(AuditLog.objects.filter(entity="Project", entity_id=project.id, action="created").exists())

    def test_project_filters_search_health_and_summary(self):
        p_active = Project.objects.create(
            company=self.company,
            code="SA-1",
            name="Pôle Sidi Abdellah",
            opportunity_name="AO-01",
            client_name="OPGI",
            wilaya="Alger",
            status=Project.Status.ACTIVE,
            contract_value=Decimal("100000.00"),
        )
        Project.objects.create(
            company=self.company,
            code="OR-2",
            name="Projet Oran",
            wilaya="Oran",
            status=Project.Status.PLANNING,
            contract_value=Decimal("50000.00"),
        )
        Project.objects.create(
            company=self.company,
            code="BL-3",
            name="Projet Blida",
            wilaya="Blida",
            status=Project.Status.CLOSED,
            contract_value=Decimal("25000.00"),
        )

        # Activity progress + high alert drive computed progress and at_risk health
        Activity.objects.create(
            company=self.company,
            project=p_active,
            name="Excavation",
            unit="m3",
            planned_qty=Decimal("100.000"),
            completed_qty=Decimal("40.000"),
            planned_start=date.today(),
            planned_end=date.today() + timedelta(days=10),
        )
        Alert.objects.create(
            company=self.company,
            project=p_active,
            type="delay",
            severity="high",
            reason="Late rebar",
            dedup_key=f"delay:{p_active.id}",
        )

        # Filter by status=active and search query
        res = self.client.get("/projects/projects/?status=active&q=OPGI", **self.headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data["results"]), 1)
        row = data["results"][0]
        self.assertEqual(row["id"], str(p_active.id))
        self.assertEqual(row["progress"], 40)
        self.assertEqual(row["health_status"], "at_risk")
        self.assertEqual(data["portfolio"]["total"], 3)
        self.assertEqual(data["portfolio"]["active_count"], 1)
        self.assertEqual(data["portfolio"]["planning_count"], 1)
        self.assertEqual(data["portfolio"]["completed_count"], 1)
        self.assertEqual(data["portfolio"]["at_risk_count"], 1)

        # Health filter
        risk_res = self.client.get("/projects/projects/?health=at_risk", **self.headers)
        self.assertEqual(len(risk_res.json()["results"]), 1)

        # Summary endpoint
        sum_res = self.client.get("/projects/projects/summary/", **self.headers)
        self.assertEqual(sum_res.status_code, 200)
        self.assertEqual(sum_res.json()["total_budget"], 175000.0)

    def test_status_action_persists_at_risk_completed_and_audit_reason(self):
        p = Project.objects.create(
            company=self.company,
            code="T-1",
            name="Chantier Test",
            status=Project.Status.ACTIVE,
        )

        r1 = self.client.post(
            f"/projects/projects/{p.id}/status/",
            {"status": "at_risk", "reason": "Retard livraison acier"},
            format="json",
            **self.headers,
        )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json()["health_status"], "at_risk")
        self.assertEqual(r1.json()["status_reason"], "Retard livraison acier")

        r2 = self.client.post(
            f"/projects/projects/{p.id}/status/",
            {"status": "completed", "reason": "PV réception définitive"},
            format="json",
            **self.headers,
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.json()["status"], "closed")
        self.assertEqual(r2.json()["health_status"], "completed")
        self.assertEqual(r2.json()["progress"], 100)
        self.assertIsNotNone(r2.json()["completed_at"])
        self.assertIn("actual_spend", r2.json())
        self.assertIn("committed", r2.json())

        # Completed project must appear in the completed projects list with full details
        comp_list = self.client.get("/projects/projects/?status=completed", **self.headers)
        self.assertEqual(comp_list.status_code, 200)
        results = comp_list.json()["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["id"], str(p.id))
        self.assertEqual(results[0]["status_reason"], "PV réception définitive")
        self.assertIsNotNone(results[0]["completed_at"])

        self.assertEqual(
            AuditLog.objects.filter(entity="Project", entity_id=p.id, action="status_changed").count(),
            2,
        )

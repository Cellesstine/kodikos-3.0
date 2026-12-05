from rest_framework.test import APITestCase

from apps.core.audit import audit
from apps.core.models import Company
from apps.projects.models import Project


class CoreApiTests(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="SARL BatiSud Algérie")
        self.other = Company.objects.create(name="Other Co")

    def test_root_index_lists_core_routes(self):
        res = self.client.get("/")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["func"], "core")
        self.assertIn("companies/", body["routes"])
        self.assertIn("audit-logs/", body["routes"])

    def test_company_crud_and_protected_delete(self):
        # Create
        created = self.client.post("/companies/create/", {"name": "EURL Atlas"}, format="json")
        self.assertEqual(created.status_code, 201)
        cid = created.json()["id"]

        # List
        listed = self.client.get("/companies/")
        self.assertEqual(listed.status_code, 200)
        names = [row["name"] for row in listed.json()["results"]]
        self.assertIn("EURL Atlas", names)

        # Update
        updated = self.client.patch(f"/companies/{cid}/", {"name": "EURL Atlas Pro"}, format="json")
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["name"], "EURL Atlas Pro")

        # Delete empty company succeeds
        deleted = self.client.delete(f"/companies/{cid}/")
        self.assertEqual(deleted.status_code, 204)

        # Delete company with dependent project returns 409 PROTECTED_RESOURCE
        Project.objects.create(company=self.company, code="P1", name="Test Project")
        blocked = self.client.delete(f"/companies/{self.company.id}/")
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json()["error"]["code"], "PROTECTED_RESOURCE")

    def test_audit_logs_are_tenant_scoped(self):
        p1 = Project.objects.create(company=self.company, code="P1", name="Alpha")
        p2 = Project.objects.create(company=self.other, code="P2", name="Beta")
        audit(p1, "created", after={"code": "P1"})
        audit(p2, "created", after={"code": "P2"})

        res = self.client.get("/audit-logs/", HTTP_X_COMPANY_ID=str(self.company.id))
        self.assertEqual(res.status_code, 200)
        rows = res.json()["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["entity_id"], str(p1.id))

        filtered = self.client.get(
            "/audit-logs/?entity=NonExistent",
            HTTP_X_COMPANY_ID=str(self.company.id),
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(filtered.json()["results"], [])

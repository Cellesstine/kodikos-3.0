"""End-to-end smoke test through the REST API without authentication."""
from datetime import date, timedelta
from rest_framework.test import APITestCase
from apps.core.models import Company


class FlowTest(APITestCase):
    def setUp(self):
        self.co = Company.objects.create(name="Acme BTP")

    def call(self, method, url, data=None, company=None):
        headers = {"HTTP_X_COMPANY_ID": str((company or self.co).id)} if company is not False else {}
        return getattr(self.client, method)("/" + url, data, format="json", **headers)

    def test_flow_without_auth(self):
        c = self.call
        # Root and default company work without X-Company-Id or authentication
        self.assertEqual(c("get", "", company=False).status_code, 200)
        self.assertEqual(c("get", "projects/projects/", company=False).status_code, 200)

        p = c("post", "projects/projects/create/", {"code": "P1", "name": "Tower", "status": "active"}).json()
        pid = p["id"]
        site = c("post", "projects/sites/create/", {"project": pid, "name": "Main"}).json()["id"]
        bl = c("post", "budgets/budget-lines/create/", {"project": pid, "code": "STEEL", "amount": "100000"}).json()["id"]
        mat = c("post", "inventory/materials/create/", {"sku": "R12", "name": "Rebar 12", "unit": "t", "safety_stock": "1", "lead_time_days": 5}).json()["id"]
        loc = c("post", "inventory/stock-locations/create/", {"site": site, "name": "Yard"}).json()["id"]
        sup = c("post", "suppliers/suppliers/create/", {"name": "Sider", "tax_id": "T1", "status": "approved"}).json()["id"]

        # request -> submit -> approve (no auth / self-approval restriction)
        pr = c("post", "procurement/purchase-requests/create/", {"project": pid, "site": site, "items": [{"material": mat, "qty": "10"}]})
        self.assertEqual(pr.status_code, 201, pr.content)
        prid = pr.json()["id"]
        self.assertEqual(c("post", f"procurement/purchase-requests/{prid}/submit/").status_code, 200)
        self.assertEqual(c("post", f"procurement/purchase-requests/{prid}/decision/", {"approve": True}).json()["status"], "approved")

        # PO: 10 t x 3000 = 30000 -> within budget
        po = c("post", "procurement/purchase-orders/create/", {"number": "PO-1", "project": pid, "supplier": sup,
              "lines": [{"material": mat, "budget_line": bl, "qty": "10", "unit_price": "3000", "promised_date": str(date.today() + timedelta(days=3))}]})
        self.assertEqual(po.status_code, 201, po.content)
        poid = po.json()["id"]
        line = po.json()["lines"][0]["id"]
        self.assertEqual(c("post", f"procurement/purchase-orders/{poid}/submit/").status_code, 200)
        a = c("post", f"procurement/purchase-orders/{poid}/approve/")
        self.assertEqual(a.status_code, 200, a.content)
        self.assertEqual(c("get", f"budgets/budget-lines/{bl}/summary/").json()["available"], 70000)

        # receipt (1 t rejected) -> stock = 9
        d = c("post", f"procurement/purchase-orders/{poid}/deliveries/", {"location": loc, "lines": [{"po_line": line, "qty_received": "10", "qty_rejected": "1"}]})
        self.assertEqual(d.status_code, 201, d.content)
        self.assertEqual(d.json()["po_status"], "partially_received")
        self.assertEqual(c("get", f"inventory/stock-movements/balances/?material={mat}").json()["qty"], 9)

        # invoice for 10 t (only 9 accepted) -> qty mismatch
        inv = c("post", "procurement/invoices/create/", {"supplier": sup, "invoice_no": "F1", "date": str(date.today()), "lines": [{"po_line": line, "qty": "10", "unit_price": "3000"}]})
        self.assertEqual(inv.status_code, 201, inv.content)
        self.assertEqual(c("post", f"procurement/invoices/{inv.json()['id']}/match/").json()["status"], "qty_mismatch")

        # duplicate invoice number must be a 400, not a 500
        dup = c("post", "procurement/invoices/create/", {"supplier": sup, "invoice_no": "F1", "date": str(date.today()), "lines": [{"po_line": line, "qty": "1", "unit_price": "3000"}]})
        self.assertEqual(dup.status_code, 400, dup.content)

        # tenant scoping works without auth
        other = Company.objects.create(name="Other")
        self.assertEqual(c("get", "projects/projects/", company=other).json()["results"], [])

        # progress & equipment endpoints work without auth
        act = c("post", "progress/activities/create/", {
            "project": pid,
            "site": site,
            "name": "Foundation",
            "unit": "m3",
            "planned_qty": "100",
            "planned_start": str(date.today()),
            "planned_end": str(date.today() + timedelta(days=10)),
        })
        self.assertEqual(act.status_code, 201, act.content)
        aid = act.json()["id"]
        self.assertEqual(c("post", f"progress/activities/{aid}/progress/", {"cum_qty": "20", "status": "in_progress"}).status_code, 201)

        eq = c("post", "equipment/create/", {"code": "CR-1", "name": "Crane", "ownership": "owned"})
        self.assertEqual(eq.status_code, 201, eq.content)
        eq_id = eq.json()["id"]
        self.assertEqual(c("get", "equipment/").status_code, 200)
        self.assertEqual(c("get", f"equipment/{eq_id}/").json()["code"], "CR-1")
        self.assertEqual(c("post", "equipment/", {"code": "CR-2", "name": "X", "ownership": "owned"}).status_code, 405)
        self.assertEqual(c("get", "equipment/create/").status_code, 405)

        # rules: alerts run without error
        self.assertEqual(c("post", "insights/run/").status_code, 200)
        al = c("get", "insights/alerts/").json()["results"]
        self.assertTrue(any(x["type"] == "invoice_mismatch" for x in al), al)
        alert_id = al[0]["id"]
        self.assertEqual(c("post", f"insights/alerts/{alert_id}/acknowledge/").status_code, 200)

    def test_all_endpoints_without_auth(self):
        # Companies routes: list on /companies/, POST-only on /companies/create/, retrieve on /companies/<id>/
        self.assertEqual(self.client.post("/companies/", {"name": "Blocked"}, format="json").status_code, 405)
        self.assertEqual(self.client.get("/companies/create/").status_code, 405)
        comp_resp = self.client.post("/companies/create/", {"name": "Beta BTP"}, format="json")
        self.assertEqual(comp_resp.status_code, 201, comp_resp.content)
        comp_id = comp_resp.json()["id"]
        self.assertEqual(self.client.get("/companies/").status_code, 200)
        self.assertEqual(self.client.get(f"/companies/{comp_id}/").json()["name"], "Beta BTP")
        headers = {"HTTP_X_COMPANY_ID": comp_id}

        # Invalid X-Company-Id returns 404 (not 403/500)
        bad = self.client.get("/projects/projects/", HTTP_X_COMPANY_ID="not-a-uuid")
        self.assertEqual(bad.status_code, 404)

        # Cross-company FK rejection still works
        other_co = Company.objects.create(name="Gamma BTP")
        other_proj = self.client.post(
            "/projects/projects/create/",
            {"code": "G1", "name": "Gamma", "status": "active"},
            format="json",
            HTTP_X_COMPANY_ID=str(other_co.id),
        ).json()["id"]
        cross = self.client.post(
            "/projects/sites/create/",
            {"project": other_proj, "name": "Bad Site"},
            format="json",
            **headers,
        )
        self.assertEqual(cross.status_code, 400)

        # Default company auto-creation when X-Company-Id is omitted
        from apps.core.models import AuditLog
        from apps.projects.models import Project
        AuditLog.objects.all().delete()
        Project.objects.all().delete()
        Company.objects.all().delete()
        default_proj = self.client.post(
            "/projects/projects/create/",
            {"code": "D1", "name": "Default Tower", "status": "active"},
            format="json",
        )
        self.assertEqual(default_proj.status_code, 201, default_proj.content)
        pid = default_proj.json()["id"]
        site_id = self.client.post("/projects/sites/create/", {"project": pid, "name": "Main"}, format="json").json()["id"]
        bl_id = self.client.post("/budgets/budget-lines/create/", {"project": pid, "code": "MAT", "amount": "50000"}, format="json").json()["id"]
        mat_id = self.client.post("/inventory/materials/create/", {"sku": "CEM", "name": "Cement", "unit": "bag"}, format="json").json()["id"]
        loc_id = self.client.post("/inventory/stock-locations/create/", {"site": site_id, "name": "Store"}, format="json").json()["id"]
        sup_id = self.client.post("/suppliers/suppliers/create/", {"name": "Lafarge", "tax_id": "TX-1", "status": "approved"}, format="json").json()["id"]

        # Direct stock movement
        mv = self.client.post(
            "/inventory/stock-movements/create/",
            {"material": mat_id, "location": loc_id, "kind": "receipt", "qty": "25"},
            format="json",
        )
        self.assertEqual(mv.status_code, 201, mv.content)

        # Equipment & rental endpoints
        eq_id = self.client.post("/equipment/create/", {"code": "EX-1", "name": "Excavator", "ownership": "rented"}, format="json").json()["id"]
        rental_id = self.client.post(
            "/equipment/rentals/create/",
            {
                "equipment": eq_id,
                "supplier": sup_id,
                "start_date": str(date.today() - timedelta(days=3)),
                "end_date": str(date.today() + timedelta(days=5)),
                "daily_rate": "1000",
            },
            format="json",
        ).json()["id"]
        self.assertEqual(self.client.get("/equipment/rentals/").status_code, 200)
        self.assertEqual(self.client.get(f"/equipment/rentals/{rental_id}/").status_code, 200)
        self.assertEqual(self.client.post("/equipment/rentals/", {}, format="json").status_code, 405)
        self.assertEqual(self.client.get("/equipment/rentals/create/").status_code, 405)
        self.assertEqual(self.client.get(f"/equipment/rentals/{rental_id}/utilization/").status_code, 200)
        self.assertEqual(self.client.post(f"/equipment/rentals/{rental_id}/return/").status_code, 200)

        # PO reject -> resubmit -> approve -> send
        po_id = self.client.post(
            "/procurement/purchase-orders/create/",
            {
                "number": "PO-2",
                "project": pid,
                "supplier": sup_id,
                "lines": [{"material": mat_id, "budget_line": bl_id, "qty": "5", "unit_price": "500"}],
            },
            format="json",
        ).json()["id"]
        self.assertEqual(self.client.post(f"/procurement/purchase-orders/{po_id}/submit/").status_code, 200)
        self.assertEqual(self.client.post(f"/procurement/purchase-orders/{po_id}/reject/", {"comment": "revise"}, format="json").json()["status"], "draft")
        self.assertEqual(self.client.post(f"/procurement/purchase-orders/{po_id}/submit/").status_code, 200)
        self.assertEqual(self.client.post(f"/procurement/purchase-orders/{po_id}/approve/").json()["status"], "approved")
        self.assertEqual(self.client.post(f"/procurement/purchase-orders/{po_id}/send/").json()["status"], "sent")

        # Insights forecast & scorecard
        self.assertEqual(self.client.get(f"/insights/projects/{pid}/forecast/materials/").status_code, 200)
        self.assertEqual(self.client.get(f"/insights/suppliers/{sup_id}/scorecard/").status_code, 200)
        self.assertEqual(self.client.get("/budgets/cost-entries/").status_code, 200)
        self.assertEqual(self.client.get("/progress/progress-updates/").status_code, 200)

        # Verify list routes reject POST (405) and /create/ routes reject GET (405)
        for base in (
            "/companies/",
            "/projects/projects/",
            "/projects/sites/",
            "/budgets/budget-lines/",
            "/suppliers/suppliers/",
            "/suppliers/supplier-documents/",
            "/inventory/materials/",
            "/inventory/stock-locations/",
            "/inventory/stock-movements/",
            "/procurement/purchase-requests/",
            "/procurement/purchase-orders/",
            "/procurement/invoices/",
            "/procurement/quotations/",
            "/progress/activities/",
            "/progress/activity-materials/",
            "/progress/activity-dependencies/",
            "/equipment/",
            "/equipment/rentals/",
            "/equipment/equipment-assignments/",
            "/equipment/equipment-needs/",
            "/equipment/equipment-usage/",
        ):
            self.assertEqual(self.client.get(base).status_code, 200, base)
            self.assertEqual(self.client.post(base, {}, format="json").status_code, 405, base)
            self.assertEqual(self.client.get(base + "create/").status_code, 405, base + "create/")

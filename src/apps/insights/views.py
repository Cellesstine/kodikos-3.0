from django.db.models import Q
from django.utils import timezone
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from apps.core.audit import audit
from apps.core.models import AuditLog
from apps.core.permissions import CompanyAccess
from apps.core.serializers import AuditLogSerializer
from apps.core.views import TenantViewSet
from apps.projects.models import Project
from apps.suppliers.models import Supplier
from . import rules, services
from .models import Alert
from .serializers import AlertSerializer


class AlertViewSet(TenantViewSet):
    http_method_names = ["get", "post"]
    queryset = Alert.objects.select_related("project").all()
    serializer_class = AlertSerializer
    project_field = "project"

    def get_queryset(self):
        qs = super().get_queryset()
        category = (self.request.query_params.get("category") or "").strip().lower()
        if category and category != "all":
            qs = qs.filter(Q(category=category) | Q(type=category))

        severity = (self.request.query_params.get("severity") or "").strip().lower()
        if severity and severity != "all":
            qs = qs.filter(severity=severity)

        status_param = (self.request.query_params.get("status") or "").strip().lower()
        if status_param and status_param != "all":
            qs = qs.filter(status=status_param)

        q = (self.request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(title__icontains=q)
                | Q(reason__icontains=q)
                | Q(recommendation__icontains=q)
                | Q(project__name__icontains=q)
            )
        return qs

    def create(self, request, *a, **k):  # alerts are created by rules only
        return Response(status=405)

    def _set(self, request, status, audit_action, **extra):
        a = self.get_object()
        prev_status = a.status
        a.status = status
        for k, v in extra.items():
            setattr(a, k, v)
        a.save()
        audit(
            a,
            audit_action,
            before={"status": prev_status},
            after={"status": status, **{k: str(v) for k, v in extra.items() if v is not None}},
        )
        return Response({"status": a.status})

    @action(detail=True, methods=["post"])
    def acknowledge(self, request, pk=None):
        return self._set(request, Alert.Status.ACK, "acknowledged", acknowledged_at=timezone.now())

    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        return self._set(
            request,
            Alert.Status.DISMISSED,
            "dismissed",
            dismiss_reason=(request.data.get("reason") or "")[:200],
        )

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        return self._set(request, Alert.Status.RESOLVED, "resolved", resolved_at=timezone.now())

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        a = self.get_object()
        logs = AuditLog.objects.filter(
            company=request.company,
            entity__iexact="alert",
            entity_id=a.id,
        ).order_by("-created_at")
        return Response(AuditLogSerializer(logs, many=True).data)

    @action(detail=False, methods=["get"], url_path="history")
    def all_history(self, request):
        logs = AuditLog.objects.filter(
            company=request.company,
            entity__iexact="alert",
        ).order_by("-created_at")[:100]
        return Response(AuditLogSerializer(logs, many=True).data)


@api_view(["POST"])
@permission_classes([CompanyAccess])
def run_rules(request):
    """Manual trigger (also: `manage.py run_rules`). Optionally scoped to ?project_id / body.project_id."""
    pid = request.data.get("project_id") or request.query_params.get("project_id")
    if pid:
        proj = get_object_or_404(Project, pk=pid, company=request.company)
        n = rules.run_all(proj)
        return Response({"alerts_raised_or_refreshed": n, "projects_analyzed": 1})

    projects = list(Project.objects.filter(company=request.company, status="active"))
    n = sum(rules.run_all(p) for p in projects)
    return Response({"alerts_raised_or_refreshed": n, "projects_analyzed": len(projects)})


@api_view(["GET"])
@permission_classes([CompanyAccess])
def material_forecast(request, project_id):
    p = get_object_or_404(Project, pk=project_id, company=request.company)
    try:
        horizon = int(request.query_params.get("horizon_days", 28))
    except ValueError:
        return Response(
            {"error": {"code": "BAD_HORIZON", "message": "horizon_days must be an integer."}},
            status=400,
        )

    detailed = str(request.query_params.get("detailed", "")).lower() in ("1", "true", "yes")
    intel = rules.material_intelligence(p, horizon=horizon)

    if detailed:
        return Response({
            "project_id": str(p.id),
            "project_name": p.name,
            "horizon_days": horizon,
            "materials": [
                {k: v for k, v in m.items() if k != "material"}
                for m in intel["materials"]
            ],
            "shortages": [
                {k: v for k, v in s.items() if k != "material"}
                for s in intel["shortages"]
            ],
            "data_warnings": intel["data_warnings"],
        })

    return Response([
        {
            "material": str(f["material"].id),
            "name": f["material"].name,
            "first_shortage_date": f["first_shortage_date"],
            "shortfall_qty": f["shortfall_qty"],
            "recommended_qty": f["recommended_qty"],
            "order_by": f["order_by"],
            "severity": f["severity"],
            "available_qty": f["available_qty"],
            "required_qty": f["required_qty"],
            "expected_incoming_qty": f["expected_incoming_qty"],
            "issues": f["issues"],
        }
        for f in intel["shortages"]
    ])


@api_view(["GET"])
@permission_classes([CompanyAccess])
def project_intelligence(request, project_id):
    p = get_object_or_404(Project, pk=project_id, company=request.company)
    try:
        horizon = int(request.query_params.get("horizon_days", 30))
    except ValueError:
        horizon = 30
    return Response(services.compute_project_intelligence(p, horizon=horizon))


@api_view(["GET"])
@permission_classes([CompanyAccess])
def portfolio_intelligence(request):
    try:
        horizon = int(request.query_params.get("horizon_days", 30))
    except ValueError:
        horizon = 30
    return Response(services.compute_portfolio_intelligence(request.company, horizon=horizon))


@api_view(["GET"])
@permission_classes([CompanyAccess])
def supplier_scorecard(request, supplier_id):
    s = get_object_or_404(Supplier, pk=supplier_id, company=request.company)
    return Response({"supplier": s.name, **rules.supplier_scorecard(s)})

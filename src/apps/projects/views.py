from django.db.models import Q
from rest_framework.decorators import action
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from apps.insights.models import Alert
from . import services
from .models import Project, Site
from .serializers import ProjectSerializer, ProjectStatusSerializer, SiteSerializer


class ProjectViewSet(TenantViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer

    def _base_company_queryset(self):
        return (
            super()
            .get_queryset()
            .prefetch_related("budget_lines", "activities", "alerts", "sites")
        )

    def get_queryset(self):
        qs = self._base_company_queryset()

        status_param = (self.request.query_params.get("status") or "").strip().lower()
        if status_param and status_param != "all":
            if status_param in ("completed", "closed"):
                qs = qs.filter(status=Project.Status.CLOSED).order_by("-completed_at", "-updated_at")
            elif status_param == "planning":
                qs = qs.filter(status=Project.Status.PLANNING)
            elif status_param == "active":
                qs = qs.filter(status=Project.Status.ACTIVE)

        q = (self.request.query_params.get("q") or self.request.query_params.get("search") or "").strip()
        if q:
            qs = qs.filter(
                Q(name__icontains=q)
                | Q(code__icontains=q)
                | Q(opportunity_name__icontains=q)
                | Q(client_name__icontains=q)
                | Q(market_ref__icontains=q)
                | Q(wilaya__icontains=q)
                | Q(commune__icontains=q)
                | Q(lead__icontains=q)
            )

        health_param = (self.request.query_params.get("health") or "").strip().lower()
        if health_param and health_param != "all":
            if health_param == "at_risk":
                qs = qs.filter(status=Project.Status.ACTIVE).filter(
                    Q(manual_at_risk=True)
                    | Q(alerts__status="open", alerts__severity__in=("critical", "high"))
                ).distinct()
            elif health_param == "on_track":
                risky = Alert.objects.filter(status="open", severity__in=("critical", "high")).values("project_id")
                qs = (
                    qs.filter(status=Project.Status.ACTIVE, manual_at_risk=False)
                    .exclude(pk__in=risky)
                    .distinct()
                )
            elif health_param == "planning":
                qs = qs.filter(status=Project.Status.PLANNING)
            elif health_param in ("completed", "closed"):
                qs = qs.filter(status=Project.Status.CLOSED)

        return qs

    def list(self, request, *args, **kwargs):
        portfolio = services.portfolio_summary(self._base_company_queryset())
        response = super().list(request, *args, **kwargs)
        if isinstance(response.data, dict):
            response.data["portfolio"] = portfolio
        return response

    @action(detail=False, methods=["get"])
    def summary(self, request):
        return Response(services.portfolio_summary(self._base_company_queryset()))

    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        project = self.get_object()
        ser = ProjectStatusSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        updated = services.update_project_status(
            project,
            ser.validated_data["status"],
            ser.validated_data.get("reason", ""),
        )
        return Response(self.get_serializer(updated).data)


class SiteViewSet(TenantViewSet):
    queryset = Site.objects.all()
    serializer_class = SiteSerializer
    project_field = "project"

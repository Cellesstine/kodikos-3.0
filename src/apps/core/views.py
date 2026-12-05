"""Tenant base viewset, company viewset, audit log viewset, and root index view."""
from rest_framework import viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from .models import AuditLog, Company
from .serializers import AuditLogSerializer, CompanySerializer


@api_view(["GET"])
@permission_classes([AllowAny])
def core(request):
    AVAILABLE_ROUTES = [
        "companies/",
        "companies/create/",
        "audit-logs/",
        "projects/",
        "budgets/",
        "suppliers/",
        "inventory/",
        "procurement/",
        "progress/",
        "equipment/",
        "insights/",
    ]
    return Response({
        "status": 200,
        "route": "/",
        "func": "core",
        "routes": AVAILABLE_ROUTES,
    })


class CompanyViewSet(viewsets.ModelViewSet):
    queryset = Company.objects.all().order_by("-created_at", "id")
    serializer_class = CompanySerializer
    permission_classes = [AllowAny]


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Company-scoped read-only audit log viewset; optional ?entity= filter."""
    queryset = AuditLog.objects.all()
    serializer_class = AuditLogSerializer

    def get_queryset(self):
        qs = super().get_queryset().filter(company=self.request.company).order_by("-created_at", "id")
        entity = self.request.query_params.get("entity")
        if entity:
            qs = qs.filter(entity=entity)
        return qs


class TenantViewSet(viewsets.ModelViewSet):
    """Auto-scopes queryset to the request company; optional ?project= filter."""
    project_field = None   # e.g. "project" -> enables ?project=<uuid>

    def get_queryset(self):
        qs = super().get_queryset().filter(company=self.request.company).order_by("-created_at", "id")
        pid = self.request.query_params.get("project")
        if pid and self.project_field:
            qs = qs.filter(**{self.project_field: pid})
        return qs

    def perform_create(self, serializer):
        serializer.save(company=self.request.company)

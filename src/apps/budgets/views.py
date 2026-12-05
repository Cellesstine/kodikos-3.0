from rest_framework.decorators import action
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from . import services
from .models import BudgetLine, CostEntry
from .serializers import BudgetLineSerializer, CostEntrySerializer


class BudgetLineViewSet(TenantViewSet):
    queryset = BudgetLine.objects.all()
    serializer_class = BudgetLineSerializer
    project_field = "project"

    def perform_create(self, serializer):
        obj = serializer.save(company=self.request.company)
        from apps.insights.services import trigger_project_analysis
        trigger_project_analysis(obj.project_id)
        return obj

    def perform_update(self, serializer):
        obj = serializer.save()
        from apps.insights.services import trigger_project_analysis
        trigger_project_analysis(obj.project_id)
        return obj

    @action(detail=True)
    def summary(self, request, pk=None):
        return Response(services.summary(self.get_object()))


class CostEntryViewSet(TenantViewSet):
    """Read-only ledger."""
    http_method_names = ["get"]
    queryset = CostEntry.objects.all()
    serializer_class = CostEntrySerializer
    project_field = "budget_line__project"

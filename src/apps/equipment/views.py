from django.utils import timezone
from rest_framework.decorators import action
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from . import services
from .models import Equipment, EquipmentAssignment, EquipmentNeed, Rental, UsageLog
from .serializers import (
    EquipmentAssignmentSerializer,
    EquipmentNeedSerializer,
    EquipmentSerializer,
    RentalSerializer,
    UsageLogSerializer,
)


class EquipmentViewSet(TenantViewSet):
    queryset = Equipment.objects.all()
    serializer_class = EquipmentSerializer


class RentalViewSet(TenantViewSet):
    queryset = Rental.objects.all()
    serializer_class = RentalSerializer

    @action(detail=True)
    def utilization(self, request, pk=None):
        return Response(services.utilization(self.get_object()))

    @action(detail=True, methods=["post"], url_path="return")
    def return_early(self, request, pk=None):
        """Ends the rental today."""
        r = self.get_object()
        r.status = "returned"
        r.end_date = max(r.start_date, min(r.end_date, timezone.localdate()))
        r.save()
        from apps.insights.services import trigger_company_analysis
        trigger_company_analysis(request.company.id)
        return Response({"status": r.status, "end_date": r.end_date})


class AssignmentViewSet(TenantViewSet):
    queryset = EquipmentAssignment.objects.all()
    serializer_class = EquipmentAssignmentSerializer
    project_field = "project"


class NeedViewSet(TenantViewSet):
    queryset = EquipmentNeed.objects.all()
    serializer_class = EquipmentNeedSerializer
    project_field = "project"


class UsageLogViewSet(TenantViewSet):
    queryset = UsageLog.objects.all()
    serializer_class = UsageLogSerializer

    def perform_create(self, serializer):
        obj = serializer.save(company=self.request.company)
        from apps.insights.services import trigger_company_analysis
        trigger_company_analysis(self.request.company.id)
        return obj

    def perform_update(self, serializer):
        obj = serializer.save()
        from apps.insights.services import trigger_company_analysis
        trigger_company_analysis(self.request.company.id)
        return obj

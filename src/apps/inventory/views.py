from rest_framework.decorators import action
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from . import services
from .models import Material, StockLocation, StockMovement
from .serializers import (
    MaterialSerializer,
    MovementIn,
    StockLocationSerializer,
    StockMovementSerializer,
)


class MaterialViewSet(TenantViewSet):
    queryset = Material.objects.all()
    serializer_class = MaterialSerializer


class StockLocationViewSet(TenantViewSet):
    queryset = StockLocation.objects.all()
    serializer_class = StockLocationSerializer


class StockMovementViewSet(TenantViewSet):
    """GET ledger; POST goes through the service (balance checks). No PUT/PATCH/DELETE."""
    http_method_names = ["get", "post"]
    queryset = StockMovement.objects.all()
    serializer_class = StockMovementSerializer

    def create(self, request, *a, **kw):
        s = MovementIn(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        if d["material"].company_id != request.company.id or d["location"].company_id != request.company.id:
            return Response({"error": {"code": "NOT_FOUND"}}, status=404)
        m = services.post_movement(**d)
        from apps.insights.services import trigger_project_analysis
        trigger_project_analysis(m.location.site.project_id)
        return Response(StockMovementSerializer(m, context={"request": request}).data, status=201)

    @action(detail=False)
    def balances(self, request):
        """GET /stock-movements/balances/?material=<id>&location=<id>"""
        material_id = request.query_params.get("material")
        if not material_id:
            return Response({"error": {"code": "MATERIAL_REQUIRED", "message": "Query parameter 'material' is required."}}, status=400)
        m = get_object_or_404(Material, pk=material_id, company=request.company)
        loc = request.query_params.get("location")
        loc = get_object_or_404(StockLocation, pk=loc, company=request.company) if loc else None
        return Response({"material": m.id, "qty": services.balance(m, loc)})

from rest_framework.decorators import action
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from . import services
from .models import Activity, ActivityDependency, ActivityMaterial, ProgressUpdate
from .serializers import (
    ActivityDependencySerializer,
    ActivityMaterialSerializer,
    ActivitySerializer,
    ProgressIn,
    ProgressUpdateSerializer,
)


class ActivityViewSet(TenantViewSet):
    queryset = Activity.objects.all()
    serializer_class = ActivitySerializer
    project_field = "project"

    @action(detail=True, methods=["post"])
    def progress(self, request, pk=None):
        a = self.get_object()
        s = ProgressIn(data=request.data)
        s.is_valid(raise_exception=True)
        services.add_progress(a, **s.validated_data)
        return Response(services.forecast(a), status=201)

    @action(detail=True)
    def forecast(self, request, pk=None):
        return Response(services.forecast(self.get_object()))


class ActivityMaterialViewSet(TenantViewSet):
    queryset = ActivityMaterial.objects.all()
    serializer_class = ActivityMaterialSerializer
    project_field = "activity__project"


class ActivityDependencyViewSet(TenantViewSet):
    queryset = ActivityDependency.objects.all()
    serializer_class = ActivityDependencySerializer


class ProgressUpdateViewSet(TenantViewSet):
    http_method_names = ["get"]
    queryset = ProgressUpdate.objects.all()
    serializer_class = ProgressUpdateSerializer
    project_field = "activity__project"

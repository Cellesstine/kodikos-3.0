from apps.core.views import TenantViewSet
from .models import Supplier, SupplierDocument
from .serializers import SupplierDocumentSerializer, SupplierSerializer


class SupplierViewSet(TenantViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer


class SupplierDocumentViewSet(TenantViewSet):
    queryset = SupplierDocument.objects.all()
    serializer_class = SupplierDocumentSerializer

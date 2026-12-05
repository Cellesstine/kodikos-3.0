from apps.core.serializers import serializer_for
from .models import Supplier, SupplierDocument

SupplierSerializer = serializer_for(Supplier)
SupplierDocumentSerializer = serializer_for(SupplierDocument)

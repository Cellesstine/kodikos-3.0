from django.urls import path
from .views import SupplierDocumentViewSet, SupplierViewSet

app_name = "suppliers"
urlpatterns = [
    path("suppliers/", SupplierViewSet.as_view({"get": "list"}), name="supplier-list"),
    path("suppliers/create/", SupplierViewSet.as_view({"post": "create"}), name="supplier-create"),
    path(
        "suppliers/<uuid:pk>/",
        SupplierViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="supplier-detail",
    ),
    path("supplier-documents/", SupplierDocumentViewSet.as_view({"get": "list"}), name="supplier-document-list"),
    path(
        "supplier-documents/create/",
        SupplierDocumentViewSet.as_view({"post": "create"}),
        name="supplier-document-create",
    ),
    path(
        "supplier-documents/<uuid:pk>/",
        SupplierDocumentViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="supplier-document-detail",
    ),
]

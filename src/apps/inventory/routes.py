from django.urls import path
from .views import MaterialViewSet, StockLocationViewSet, StockMovementViewSet

app_name = "inventory"
urlpatterns = [
    path("materials/", MaterialViewSet.as_view({"get": "list"}), name="material-list"),
    path("materials/create/", MaterialViewSet.as_view({"post": "create"}), name="material-create"),
    path("materials/<uuid:pk>/", MaterialViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}), name="material-detail"),
    path("stock-locations/", StockLocationViewSet.as_view({"get": "list"}), name="stock-location-list"),
    path("stock-locations/create/", StockLocationViewSet.as_view({"post": "create"}), name="stock-location-create"),
    path(
        "stock-locations/<uuid:pk>/",
        StockLocationViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="stock-location-detail",
    ),
    path("stock-movements/", StockMovementViewSet.as_view({"get": "list"}), name="stock-movement-list"),
    path("stock-movements/create/", StockMovementViewSet.as_view({"post": "create"}), name="stock-movement-create"),
    path("stock-movements/balances/", StockMovementViewSet.as_view({"get": "balances"}), name="stock-movement-balances"),
    path("stock-movements/<uuid:pk>/", StockMovementViewSet.as_view({"get": "retrieve"}), name="stock-movement-detail"),
]

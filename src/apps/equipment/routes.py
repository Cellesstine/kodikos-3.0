from django.urls import path
from .views import (
    AssignmentViewSet,
    EquipmentViewSet,
    NeedViewSet,
    RentalViewSet,
    UsageLogViewSet,
)

app_name = "equipment"
urlpatterns = [
    path("", EquipmentViewSet.as_view({"get": "list"}), name="equipment-list"),
    path("create/", EquipmentViewSet.as_view({"post": "create"}), name="equipment-create"),
    path(
        "<uuid:pk>/",
        EquipmentViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="equipment-detail",
    ),
    path("rentals/", RentalViewSet.as_view({"get": "list"}), name="rental-list"),
    path("rentals/create/", RentalViewSet.as_view({"post": "create"}), name="rental-create"),
    path(
        "rentals/<uuid:pk>/",
        RentalViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="rental-detail",
    ),
    path("rentals/<uuid:pk>/utilization/", RentalViewSet.as_view({"get": "utilization"}), name="rental-utilization"),
    path("rentals/<uuid:pk>/return/", RentalViewSet.as_view({"post": "return_early"}), name="rental-return"),
    path("equipment-assignments/", AssignmentViewSet.as_view({"get": "list"}), name="equipment-assignment-list"),
    path(
        "equipment-assignments/create/",
        AssignmentViewSet.as_view({"post": "create"}),
        name="equipment-assignment-create",
    ),
    path(
        "equipment-assignments/<uuid:pk>/",
        AssignmentViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="equipment-assignment-detail",
    ),
    path("equipment-needs/", NeedViewSet.as_view({"get": "list"}), name="equipment-need-list"),
    path("equipment-needs/create/", NeedViewSet.as_view({"post": "create"}), name="equipment-need-create"),
    path(
        "equipment-needs/<uuid:pk>/",
        NeedViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="equipment-need-detail",
    ),
    path("equipment-usage/", UsageLogViewSet.as_view({"get": "list"}), name="equipment-usage-list"),
    path("equipment-usage/create/", UsageLogViewSet.as_view({"post": "create"}), name="equipment-usage-create"),
    path(
        "equipment-usage/<uuid:pk>/",
        UsageLogViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="equipment-usage-detail",
    ),
]

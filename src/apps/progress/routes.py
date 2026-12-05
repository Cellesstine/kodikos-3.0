from django.urls import path
from .views import (
    ActivityDependencyViewSet,
    ActivityMaterialViewSet,
    ActivityViewSet,
    ProgressUpdateViewSet,
)

app_name = "progress"
urlpatterns = [
    path("activities/", ActivityViewSet.as_view({"get": "list"}), name="activity-list"),
    path("activities/create/", ActivityViewSet.as_view({"post": "create"}), name="activity-create"),
    path(
        "activities/<uuid:pk>/",
        ActivityViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="activity-detail",
    ),
    path("activities/<uuid:pk>/progress/", ActivityViewSet.as_view({"post": "progress"}), name="activity-progress"),
    path("activities/<uuid:pk>/forecast/", ActivityViewSet.as_view({"get": "forecast"}), name="activity-forecast"),
    path("activity-materials/", ActivityMaterialViewSet.as_view({"get": "list"}), name="activity-material-list"),
    path(
        "activity-materials/create/",
        ActivityMaterialViewSet.as_view({"post": "create"}),
        name="activity-material-create",
    ),
    path(
        "activity-materials/<uuid:pk>/",
        ActivityMaterialViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="activity-material-detail",
    ),
    path(
        "activity-dependencies/",
        ActivityDependencyViewSet.as_view({"get": "list"}),
        name="activity-dependency-list",
    ),
    path(
        "activity-dependencies/create/",
        ActivityDependencyViewSet.as_view({"post": "create"}),
        name="activity-dependency-create",
    ),
    path(
        "activity-dependencies/<uuid:pk>/",
        ActivityDependencyViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="activity-dependency-detail",
    ),
    path("progress-updates/", ProgressUpdateViewSet.as_view({"get": "list"}), name="progress-update-list"),
    path("progress-updates/<uuid:pk>/", ProgressUpdateViewSet.as_view({"get": "retrieve"}), name="progress-update-detail"),
]

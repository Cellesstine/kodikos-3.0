from django.urls import path
from .views import ProjectViewSet, SiteViewSet

app_name = "projects"
urlpatterns = [
    path("projects/", ProjectViewSet.as_view({"get": "list"}), name="project-list"),
    path("projects/create/", ProjectViewSet.as_view({"post": "create"}), name="project-create"),
    path("projects/summary/", ProjectViewSet.as_view({"get": "summary"}), name="project-summary"),
    path(
        "projects/<uuid:pk>/",
        ProjectViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="project-detail",
    ),
    path("projects/<uuid:pk>/status/", ProjectViewSet.as_view({"post": "status"}), name="project-status"),
    path("sites/", SiteViewSet.as_view({"get": "list"}), name="site-list"),
    path("sites/create/", SiteViewSet.as_view({"post": "create"}), name="site-create"),
    path(
        "sites/<uuid:pk>/",
        SiteViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="site-detail",
    ),
]

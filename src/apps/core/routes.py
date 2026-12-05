from django.urls import path
from .views import AuditLogViewSet, CompanyViewSet, core

app_name = "core"
urlpatterns: list = [
    path("", core, name="core"),
    path("companies/", CompanyViewSet.as_view({"get": "list"}), name="company-list"),
    path("companies/create/", CompanyViewSet.as_view({"post": "create"}), name="company-create"),
    path(
        "companies/<uuid:pk>/",
        CompanyViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="company-detail",
    ),
    path("audit-logs/", AuditLogViewSet.as_view({"get": "list"}), name="audit-log-list"),
    path("audit-logs/<uuid:pk>/", AuditLogViewSet.as_view({"get": "retrieve"}), name="audit-log-detail"),
]

from django.urls import path
from . import views

app_name = "insights"
urlpatterns = [
    path("alerts/", views.AlertViewSet.as_view({"get": "list"}), name="alert-list"),
    path("alerts/history/", views.AlertViewSet.as_view({"get": "all_history"}), name="alert-history-all"),
    path("alerts/<uuid:pk>/", views.AlertViewSet.as_view({"get": "retrieve"}), name="alert-detail"),
    path("alerts/<uuid:pk>/acknowledge/", views.AlertViewSet.as_view({"post": "acknowledge"}), name="alert-acknowledge"),
    path("alerts/<uuid:pk>/dismiss/", views.AlertViewSet.as_view({"post": "dismiss"}), name="alert-dismiss"),
    path("alerts/<uuid:pk>/resolve/", views.AlertViewSet.as_view({"post": "resolve"}), name="alert-resolve"),
    path("alerts/<uuid:pk>/history/", views.AlertViewSet.as_view({"get": "history"}), name="alert-history"),
    path("run/", views.run_rules, name="run-rules"),
    path("portfolio/intelligence/", views.portfolio_intelligence, name="portfolio-intelligence"),
    path("projects/<uuid:project_id>/intelligence/", views.project_intelligence, name="project-intelligence"),
    path("projects/<uuid:project_id>/forecast/materials/", views.material_forecast, name="material-forecast"),
    path("suppliers/<uuid:supplier_id>/scorecard/", views.supplier_scorecard, name="supplier-scorecard"),
]

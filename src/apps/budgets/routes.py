from django.urls import path
from .views import BudgetLineViewSet, CostEntryViewSet

app_name = "budgets"
urlpatterns = [
    path("budget-lines/", BudgetLineViewSet.as_view({"get": "list"}), name="budget-line-list"),
    path("budget-lines/create/", BudgetLineViewSet.as_view({"post": "create"}), name="budget-line-create"),
    path(
        "budget-lines/<uuid:pk>/",
        BudgetLineViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="budget-line-detail",
    ),
    path("budget-lines/<uuid:pk>/summary/", BudgetLineViewSet.as_view({"get": "summary"}), name="budget-line-summary"),
    path("cost-entries/", CostEntryViewSet.as_view({"get": "list"}), name="cost-entry-list"),
    path("cost-entries/<uuid:pk>/", CostEntryViewSet.as_view({"get": "retrieve"}), name="cost-entry-detail"),
]

from django.urls import include, path

def _build_api_patterns(ns_prefix=""):
    def ns(name):
        return f"{ns_prefix}{name}"

    return [
        path("", include("apps.core.routes", namespace=ns("core"))),
        path("projects/", include("apps.projects.routes", namespace=ns("projects"))),
        path("budgets/", include("apps.budgets.routes", namespace=ns("budgets"))),
        path("suppliers/", include("apps.suppliers.routes", namespace=ns("suppliers"))),
        path("inventory/", include("apps.inventory.routes", namespace=ns("inventory"))),
        path("procurement/", include("apps.procurement.routes", namespace=ns("procurement"))),
        path("progress/", include("apps.progress.routes", namespace=ns("progress"))),
        path("equipment/", include("apps.equipment.routes", namespace=ns("equipment"))),
        path("insights/", include("apps.insights.routes", namespace=ns("insights"))),
    ]


urlpatterns = [
    *_build_api_patterns(),
    path("api/", include((_build_api_patterns("api-"), "api"))),
]

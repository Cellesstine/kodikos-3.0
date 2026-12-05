from django.urls import path
from .views import (
    ApprovalViewSet,
    DeliveryViewSet,
    InvoiceViewSet,
    PurchaseOrderViewSet,
    PurchaseRequestViewSet,
    QuotationViewSet,
)

app_name = "procurement"
urlpatterns = [
    path("purchase-requests/", PurchaseRequestViewSet.as_view({"get": "list"}), name="purchase-request-list"),
    path("purchase-requests/create/", PurchaseRequestViewSet.as_view({"post": "create"}), name="purchase-request-create"),
    path(
        "purchase-requests/<uuid:pk>/",
        PurchaseRequestViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="purchase-request-detail",
    ),
    path("purchase-requests/<uuid:pk>/submit/", PurchaseRequestViewSet.as_view({"post": "submit"}), name="purchase-request-submit"),
    path("purchase-requests/<uuid:pk>/decision/", PurchaseRequestViewSet.as_view({"post": "decision"}), name="purchase-request-decision"),
    path("purchase-orders/", PurchaseOrderViewSet.as_view({"get": "list"}), name="purchase-order-list"),
    path("purchase-orders/create/", PurchaseOrderViewSet.as_view({"post": "create"}), name="purchase-order-create"),
    path(
        "purchase-orders/<uuid:pk>/",
        PurchaseOrderViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="purchase-order-detail",
    ),
    path("purchase-orders/<uuid:pk>/submit/", PurchaseOrderViewSet.as_view({"post": "submit"}), name="purchase-order-submit"),
    path("purchase-orders/<uuid:pk>/approve/", PurchaseOrderViewSet.as_view({"post": "approve"}), name="purchase-order-approve"),
    path("purchase-orders/<uuid:pk>/reject/", PurchaseOrderViewSet.as_view({"post": "reject"}), name="purchase-order-reject"),
    path("purchase-orders/<uuid:pk>/send/", PurchaseOrderViewSet.as_view({"post": "send"}), name="purchase-order-send"),
    path("purchase-orders/<uuid:pk>/deliveries/", PurchaseOrderViewSet.as_view({"post": "deliveries"}), name="purchase-order-deliveries"),
    path("invoices/", InvoiceViewSet.as_view({"get": "list"}), name="invoice-list"),
    path("invoices/create/", InvoiceViewSet.as_view({"post": "create"}), name="invoice-create"),
    path(
        "invoices/<uuid:pk>/",
        InvoiceViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="invoice-detail",
    ),
    path("invoices/<uuid:pk>/match/", InvoiceViewSet.as_view({"post": "match"}), name="invoice-match"),
    path("deliveries/", DeliveryViewSet.as_view({"get": "list"}), name="delivery-list"),
    path("deliveries/<uuid:pk>/", DeliveryViewSet.as_view({"get": "retrieve"}), name="delivery-detail"),
    path("approvals/", ApprovalViewSet.as_view({"get": "list"}), name="approval-list"),
    path("quotations/", QuotationViewSet.as_view({"get": "list"}), name="quotation-list"),
    path("quotations/create/", QuotationViewSet.as_view({"post": "create"}), name="quotation-create"),
    path(
        "quotations/<uuid:pk>/",
        QuotationViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update", "delete": "destroy"}),
        name="quotation-detail",
    ),
]

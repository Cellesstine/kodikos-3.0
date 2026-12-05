from rest_framework.decorators import action
from rest_framework.response import Response
from apps.core.views import TenantViewSet
from . import services
from .models import Approval, Delivery, Invoice, PurchaseOrder, PurchaseRequest, Quotation
from .serializers import (
    ApprovalSerializer,
    Comment,
    DeliverySerializer,
    InvoiceSerializer,
    POSerializer,
    PRSerializer,
    QuotationSerializer,
    Receipt,
)


class PurchaseRequestViewSet(TenantViewSet):
    queryset = PurchaseRequest.objects.prefetch_related("items")
    serializer_class = PRSerializer
    project_field = "project"

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        pr = self.get_object()
        services.submit_pr(pr)
        return Response({"status": pr.status})

    @action(detail=True, methods=["post"], url_path="decision")
    def decision(self, request, pk=None):
        pr = self.get_object()
        c = Comment(data=request.data)
        c.is_valid(raise_exception=True)
        services.decide_pr(pr, request.data.get("approve", False) is True, c.validated_data["comment"])
        return Response({"status": pr.status})


class PurchaseOrderViewSet(TenantViewSet):
    queryset = PurchaseOrder.objects.prefetch_related("lines")
    serializer_class = POSerializer
    project_field = "project"

    def _obj(self):
        return self.get_object()

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        po = self._obj()
        services.submit_po(po)
        return Response({"status": po.status})

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        po = self._obj()
        c = Comment(data=request.data)
        c.is_valid(raise_exception=True)
        services.approve_po(po, c.validated_data["comment"])
        return Response({"status": po.status, "total": po.total})

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        po = self._obj()
        c = Comment(data=request.data)
        c.is_valid(raise_exception=True)
        services.reject_po(po, c.validated_data["comment"])
        return Response({"status": po.status})

    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        po = self._obj()
        if po.status == "approved":
            po.status = "sent"
            po.save()
        return Response({"status": po.status})

    @action(detail=True, methods=["post"])
    def deliveries(self, request, pk=None):
        po = self._obj()
        r = Receipt(data=request.data)
        r.is_valid(raise_exception=True)
        d = r.validated_data
        for l in d["lines"]:
            if l["po_line"].company_id != request.company.id or d["location"].company_id != request.company.id:
                return Response({"error": {"code": "NOT_FOUND"}}, status=404)
        dv = services.receive_delivery(po, d["location"], d["lines"], d["note_no"])
        return Response({"delivery": dv.id, "po_status": po.status}, status=201)


class InvoiceViewSet(TenantViewSet):
    queryset = Invoice.objects.prefetch_related("lines__po_line__po").select_related("match", "supplier")
    serializer_class = InvoiceSerializer

    @action(detail=True, methods=["post"])
    def match(self, request, pk=None):
        m = services.match_invoice(self.get_object())
        return Response({"status": m.status, "details": m.details})


class DeliveryViewSet(TenantViewSet):
    http_method_names = ["get"]
    queryset = Delivery.objects.select_related("po__supplier", "location").prefetch_related("lines__po_line__material")
    serializer_class = DeliverySerializer
    project_field = "po__project"


class ApprovalViewSet(TenantViewSet):
    http_method_names = ["get"]
    queryset = Approval.objects.all()
    serializer_class = ApprovalSerializer


class QuotationViewSet(TenantViewSet):
    queryset = Quotation.objects.all()
    serializer_class = QuotationSerializer

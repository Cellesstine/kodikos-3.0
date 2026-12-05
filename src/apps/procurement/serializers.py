from decimal import Decimal
from django.db import transaction
from rest_framework import serializers
from apps.core.serializers import serializer_for
from apps.inventory.models import StockLocation
from .models import (
    Approval,
    Delivery,
    DeliveryLine,
    Invoice,
    InvoiceLine,
    POLine,
    PRItem,
    PurchaseOrder,
    PurchaseRequest,
    Quotation,
)


def nested(model, fields):
    meta = type("Meta", (), {"model": model, "fields": ["id", *fields]})
    return type(f"{model.__name__}In", (serializers.ModelSerializer,), {"Meta": meta})


def with_lines(base, lines_field, line_model, parent_fk, line_fields, **ro):
    """Header serializer with writable nested lines; company injected on both."""
    Line = nested(line_model, line_fields)

    class S(base):
        class Meta(base.Meta):
            pass

        def create(self, vd):
            lines = vd.pop(lines_field)
            with transaction.atomic():
                obj = super().create(vd)
                line_model.objects.bulk_create([
                    line_model(company_id=obj.company_id, **{parent_fk: obj}, **l)
                    for l in lines
                ])
            return obj

    S._declared_fields = {**S._declared_fields, lines_field: Line(many=True)}
    S.Meta.fields = "__all__"
    return S


PRSerializer = with_lines(
    serializer_for(PurchaseRequest, read_only=("status",)),
    "items",
    PRItem,
    "request",
    ["material", "activity", "qty"],
)
POSerializer = with_lines(
    serializer_for(PurchaseOrder, read_only=("status", "revision")),
    "lines",
    POLine,
    "po",
    ["material", "budget_line", "request_item", "qty", "unit_price", "promised_date"],
)
BaseInvoiceSerializer = with_lines(
    serializer_for(Invoice, read_only=("status",)),
    "lines",
    InvoiceLine,
    "invoice",
    ["po_line", "qty", "unit_price"],
)


class InvoiceSerializer(BaseInvoiceSerializer):
    match_status = serializers.SerializerMethodField()
    match_details = serializers.SerializerMethodField()
    billed_total = serializers.SerializerMethodField()

    def get_match_status(self, obj):
        match = getattr(obj, "match", None)
        return match.status if match else None

    def get_match_details(self, obj):
        match = getattr(obj, "match", None)
        return match.details if match else []

    def get_billed_total(self, obj):
        return sum((l.qty * l.unit_price for l in obj.lines.all()), Decimal(0))


class DeliveryLineReadSerializer(serializers.ModelSerializer):
    material_name = serializers.CharField(source="po_line.material.name", read_only=True)
    material_unit = serializers.CharField(source="po_line.material.unit", read_only=True)
    ordered_qty = serializers.DecimalField(source="po_line.qty", max_digits=14, decimal_places=3, read_only=True)
    unit_price = serializers.DecimalField(source="po_line.unit_price", max_digits=14, decimal_places=2, read_only=True)

    class Meta:
        model = DeliveryLine
        fields = [
            "id",
            "po_line",
            "material_name",
            "material_unit",
            "ordered_qty",
            "unit_price",
            "qty_received",
            "qty_rejected",
            "reason",
        ]


class DeliverySerializer(serializers.ModelSerializer):
    po_number = serializers.CharField(source="po.number", read_only=True)
    project = serializers.UUIDField(source="po.project_id", read_only=True)
    supplier_name = serializers.CharField(source="po.supplier.name", read_only=True)
    location_name = serializers.CharField(source="location.name", read_only=True)
    lines = DeliveryLineReadSerializer(many=True, read_only=True)

    class Meta:
        model = Delivery
        fields = [
            "id",
            "po",
            "po_number",
            "project",
            "supplier_name",
            "location",
            "location_name",
            "received_at",
            "note_no",
            "lines",
            "created_at",
        ]


ApprovalSerializer = serializer_for(Approval)
QuotationSerializer = serializer_for(Quotation)


class Comment(serializers.Serializer):
    comment = serializers.CharField(required=False, allow_blank=True, default="")


class ReceiptLine(serializers.Serializer):
    po_line = serializers.PrimaryKeyRelatedField(queryset=POLine.objects.all())
    qty_received = serializers.DecimalField(max_digits=14, decimal_places=3)
    qty_rejected = serializers.DecimalField(max_digits=14, decimal_places=3, default=0)
    reason = serializers.CharField(required=False, allow_blank=True)


class Receipt(serializers.Serializer):
    location = serializers.PrimaryKeyRelatedField(queryset=StockLocation.objects.all())
    note_no = serializers.CharField(required=False, allow_blank=True, default="")
    lines = ReceiptLine(many=True)

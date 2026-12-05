"""Request -> approval -> PO -> receipt -> invoice -> 3-way match."""
from decimal import Decimal
from django.db import models
from apps.core.models import TenantModel


class PurchaseRequest(TenantModel):
    class Status(models.TextChoices):
        DRAFT = "draft"
        SUBMITTED = "submitted"
        APPROVED = "approved"
        REJECTED = "rejected"
        CONVERTED = "converted"

    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="requests")
    site = models.ForeignKey("projects.Site", on_delete=models.PROTECT)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    needed_by = models.DateField(null=True, blank=True)


class PRItem(TenantModel):
    request = models.ForeignKey(PurchaseRequest, on_delete=models.CASCADE, related_name="items")
    material = models.ForeignKey("inventory.Material", on_delete=models.PROTECT)
    activity = models.ForeignKey("progress.Activity", null=True, blank=True, on_delete=models.SET_NULL)
    qty = models.DecimalField(max_digits=14, decimal_places=3)


class Quotation(TenantModel):
    supplier = models.ForeignKey("suppliers.Supplier", on_delete=models.CASCADE, related_name="quotations")
    material = models.ForeignKey("inventory.Material", on_delete=models.CASCADE, related_name="quotations")
    project = models.ForeignKey("projects.Project", null=True, blank=True, on_delete=models.CASCADE)
    unit_price = models.DecimalField(max_digits=14, decimal_places=2)
    valid_until = models.DateField(null=True, blank=True)


class PurchaseOrder(TenantModel):
    class Status(models.TextChoices):
        DRAFT = "draft"
        PENDING = "pending_approval"
        APPROVED = "approved"
        SENT = "sent"
        PARTIAL = "partially_received"
        RECEIVED = "received"
        CLOSED = "closed"
        CANCELLED = "cancelled"

    number = models.CharField(max_length=30)
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="purchase_orders")
    supplier = models.ForeignKey("suppliers.Supplier", on_delete=models.PROTECT, related_name="purchase_orders")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    revision = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "number"], name="uniq_po_number")]

    @property
    def total(self):
        return sum((l.qty * l.unit_price for l in self.lines.all()), Decimal(0))


class POLine(TenantModel):
    po = models.ForeignKey(PurchaseOrder, on_delete=models.CASCADE, related_name="lines")
    material = models.ForeignKey("inventory.Material", on_delete=models.PROTECT)
    budget_line = models.ForeignKey("budgets.BudgetLine", on_delete=models.PROTECT)
    request_item = models.ForeignKey(PRItem, null=True, blank=True, on_delete=models.SET_NULL)
    qty = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=14, decimal_places=2)
    promised_date = models.DateField(null=True, blank=True)


class Approval(TenantModel):
    subject_type = models.CharField(max_length=30)       # "purchase_request" | "purchase_order"
    subject_id = models.UUIDField()
    decision = models.CharField(max_length=10)           # approved | rejected
    comment = models.TextField(blank=True)

    class Meta:
        indexes = [models.Index(fields=["subject_type", "subject_id"])]


class Delivery(TenantModel):
    po = models.ForeignKey(PurchaseOrder, on_delete=models.PROTECT, related_name="deliveries")
    location = models.ForeignKey("inventory.StockLocation", on_delete=models.PROTECT)
    received_at = models.DateTimeField(auto_now_add=True)
    note_no = models.CharField(max_length=50, blank=True)


class DeliveryLine(TenantModel):
    delivery = models.ForeignKey(Delivery, on_delete=models.CASCADE, related_name="lines")
    po_line = models.ForeignKey(POLine, on_delete=models.PROTECT, related_name="delivery_lines")
    qty_received = models.DecimalField(max_digits=14, decimal_places=3)
    qty_rejected = models.DecimalField(max_digits=14, decimal_places=3, default=0)
    reason = models.CharField(max_length=200, blank=True)


class Invoice(TenantModel):
    supplier = models.ForeignKey("suppliers.Supplier", on_delete=models.PROTECT)
    invoice_no = models.CharField(max_length=50)
    date = models.DateField()
    status = models.CharField(max_length=15, default="received")   # received | matched | disputed

    class Meta:
        constraints = [models.UniqueConstraint(fields=["supplier", "invoice_no"], name="uniq_invoice_no")]


class InvoiceLine(TenantModel):
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="lines")
    po_line = models.ForeignKey(POLine, on_delete=models.PROTECT, related_name="invoice_lines")
    qty = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=14, decimal_places=2)


class InvoiceMatch(TenantModel):
    invoice = models.OneToOneField(Invoice, on_delete=models.CASCADE, related_name="match")
    status = models.CharField(max_length=20)   # matched | qty_mismatch | price_mismatch | no_receipt
    details = models.JSONField(default=list)

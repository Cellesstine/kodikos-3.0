"""Vendor directory and compliance documents. Performance is computed in `insights`."""
from django.db import models
from apps.core.models import TenantModel


class Supplier(TenantModel):
    class Status(models.TextChoices):
        PENDING = "pending"
        APPROVED = "approved"
        BLOCKED = "blocked"

    name = models.CharField(max_length=200)
    tax_id = models.CharField(max_length=50)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    payment_terms_days = models.PositiveIntegerField(default=30)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "tax_id"], name="uniq_supplier_tax")]


class SupplierDocument(TenantModel):
    supplier = models.ForeignKey(Supplier, on_delete=models.CASCADE, related_name="documents")
    doc_type = models.CharField(max_length=60)
    expires_on = models.DateField(null=True, blank=True)
    file = models.FileField(upload_to="supplier_docs/", null=True, blank=True)

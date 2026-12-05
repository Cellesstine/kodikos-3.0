"""Materials and the stock ledger. Balance = sum of movements."""
from django.db import models
from apps.core.models import AppendOnlyModel, TenantModel


class Material(TenantModel):
    sku = models.CharField(max_length=60)
    name = models.CharField(max_length=200)
    unit = models.CharField(max_length=20)
    pack_size = models.DecimalField(max_digits=10, decimal_places=3, default=1)
    safety_stock = models.DecimalField(max_digits=14, decimal_places=3, default=0)
    lead_time_days = models.PositiveIntegerField(default=7)   # default until supplier history exists

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "sku"], name="uniq_material_sku")]


class StockLocation(TenantModel):
    site = models.ForeignKey("projects.Site", on_delete=models.CASCADE, related_name="locations")
    name = models.CharField(max_length=100)


class StockMovement(AppendOnlyModel):
    class Kind(models.TextChoices):
        RECEIPT = "receipt"
        ISSUE = "issue"
        TRANSFER_IN = "transfer_in"
        TRANSFER_OUT = "transfer_out"
        ADJUSTMENT = "adjustment"
        RETURN = "return"

    material = models.ForeignKey(Material, on_delete=models.PROTECT, related_name="movements")
    location = models.ForeignKey(StockLocation, on_delete=models.PROTECT, related_name="movements")
    kind = models.CharField(max_length=15, choices=Kind.choices)
    qty = models.DecimalField(max_digits=14, decimal_places=3)          # signed
    unit_cost = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    ref_type = models.CharField(max_length=30, blank=True)
    ref_id = models.UUIDField(null=True, blank=True)
    occurred_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["material", "location", "occurred_at"])]

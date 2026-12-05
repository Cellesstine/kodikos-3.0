"""Assets, rentals, assignments, daily usage, and planned need windows."""
from django.db import models
from apps.core.models import TenantModel


class Equipment(TenantModel):
    class Ownership(models.TextChoices):
        OWNED = "owned"
        RENTED = "rented"

    code = models.CharField(max_length=40)
    name = models.CharField(max_length=200)
    ownership = models.CharField(max_length=10, choices=Ownership.choices)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "code"], name="uniq_equipment_code")]


class Rental(TenantModel):
    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name="rentals")
    supplier = models.ForeignKey("suppliers.Supplier", on_delete=models.PROTECT)
    start_date = models.DateField()
    end_date = models.DateField()
    daily_rate = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=12, default="active")   # active | returned

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(end_date__gte=models.F("start_date")), name="rental_dates")]


class EquipmentAssignment(TenantModel):
    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name="assignments")
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT)
    site = models.ForeignKey("projects.Site", on_delete=models.PROTECT)
    date_from = models.DateField()
    date_to = models.DateField(null=True, blank=True)   # null = open


class EquipmentNeed(TenantModel):
    """Planned requirement window; rental extending beyond it is a leakage signal."""
    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name="needs")
    project = models.ForeignKey("projects.Project", on_delete=models.CASCADE)
    date_from = models.DateField()
    date_to = models.DateField()


class UsageLog(TenantModel):
    class Status(models.TextChoices):
        WORKING = "working"
        IDLE = "idle"
        DOWN = "down"

    equipment = models.ForeignKey(Equipment, on_delete=models.CASCADE, related_name="usage")
    date = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices)
    hours = models.DecimalField(max_digits=4, decimal_places=1, default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["equipment", "date"], name="uniq_usage_day")]

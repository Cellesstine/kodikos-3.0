"""Projects and physical sites."""
from django.db import models
from apps.core.models import TenantModel


class Project(TenantModel):
    class Status(models.TextChoices):
        PLANNING = "planning"
        ACTIVE = "active"
        CLOSED = "closed"

    code = models.CharField(max_length=30)
    name = models.CharField(max_length=200)
    opportunity_name = models.CharField(max_length=255, blank=True, default="")
    client_name = models.CharField(max_length=200, blank=True, default="")
    market_ref = models.CharField(max_length=100, blank=True, default="")
    contract_type = models.CharField(max_length=80, blank=True, default="Marché Public")
    wilaya = models.CharField(max_length=80, blank=True, default="Alger")
    commune = models.CharField(max_length=150, blank=True, default="")
    lead = models.CharField(max_length=150, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PLANNING)
    manual_at_risk = models.BooleanField(default=False)
    status_reason = models.TextField(blank=True, default="")
    completed_at = models.DateTimeField(null=True, blank=True)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    contract_value = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "code"], name="uniq_project_code")]


class Site(TenantModel):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="sites")
    name = models.CharField(max_length=200)
    address = models.CharField(max_length=300, blank=True)

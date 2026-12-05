"""Alerts raised by rules. Everything else in insights is computed, not stored."""
from django.db import models
from apps.core.models import TenantModel


class Alert(TenantModel):
    class Status(models.TextChoices):
        OPEN = "open"
        ACK = "acknowledged"
        DISMISSED = "dismissed"
        RESOLVED = "resolved"

    project = models.ForeignKey("projects.Project", on_delete=models.CASCADE, related_name="alerts")
    title = models.CharField(max_length=240, blank=True, default="")
    category = models.CharField(max_length=40, blank=True, default="")
    type = models.CharField(max_length=40)        # material_shortage | invoice_mismatch | idle_rental | delay ...
    severity = models.CharField(max_length=10, default="medium")
    reason = models.TextField()
    recommendation = models.TextField(blank=True)
    impact_amount = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    impact_days = models.IntegerField(null=True, blank=True)
    owner_role = models.CharField(max_length=20, blank=True)
    dedup_key = models.CharField(max_length=200)
    fingerprint = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    payload = models.JSONField(default=dict, blank=True)
    dismiss_reason = models.CharField(max_length=200, blank=True)
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    ai_explanation = models.JSONField(null=True, blank=True)
    ai_generated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["company", "dedup_key"],
                condition=models.Q(status="open"),
                name="uniq_open_alert",
            )
        ]

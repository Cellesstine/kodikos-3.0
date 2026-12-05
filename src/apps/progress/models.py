"""Planned work, dependencies, material needs per activity, and manual progress reports."""
from django.db import models
from apps.core.models import AppendOnlyModel, TenantModel


class Activity(TenantModel):
    class Status(models.TextChoices):
        NOT_STARTED = "not_started"
        IN_PROGRESS = "in_progress"
        BLOCKED = "blocked"
        DONE = "done"

    project = models.ForeignKey("projects.Project", on_delete=models.CASCADE, related_name="activities")
    site = models.ForeignKey("projects.Site", null=True, blank=True, on_delete=models.SET_NULL)
    name = models.CharField(max_length=200)
    unit = models.CharField(max_length=20)
    planned_qty = models.DecimalField(max_digits=14, decimal_places=3)
    planned_start = models.DateField()
    planned_end = models.DateField()
    completed_qty = models.DecimalField(max_digits=14, decimal_places=3, default=0)   # cached from latest update
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.NOT_STARTED)
    blocked_reason = models.CharField(max_length=20, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(planned_end__gte=models.F("planned_start")), name="act_dates")]


class ActivityDependency(TenantModel):
    predecessor = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name="successor_links")
    successor = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name="predecessor_links")
    lag_days = models.IntegerField(default=0)


class ActivityMaterial(TenantModel):
    activity = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name="materials")
    material = models.ForeignKey("inventory.Material", on_delete=models.PROTECT)
    qty_per_unit = models.DecimalField(max_digits=14, decimal_places=4)
    waste_pct = models.DecimalField(max_digits=5, decimal_places=2, default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["activity", "material"], name="uniq_activity_material")]


class ProgressUpdate(AppendOnlyModel):
    activity = models.ForeignKey(Activity, on_delete=models.PROTECT, related_name="updates")
    reported_at = models.DateTimeField(auto_now_add=True)
    cum_qty = models.DecimalField(max_digits=14, decimal_places=3)
    status = models.CharField(max_length=15)
    blocked_reason = models.CharField(max_length=20, blank=True)
    note = models.TextField(blank=True)

    class Meta:
        indexes = [models.Index(fields=["activity", "reported_at"])]

"""Budget lines and the cost ledger (committed vs actual)."""
from django.db import models
from apps.core.models import AppendOnlyModel, TenantModel


class BudgetLine(TenantModel):
    project = models.ForeignKey("projects.Project", on_delete=models.CASCADE, related_name="budget_lines")
    code = models.CharField(max_length=40)
    description = models.CharField(max_length=200, blank=True)
    amount = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["project", "code"], name="uniq_budget_code"),
            models.CheckConstraint(condition=models.Q(amount__gte=0), name="budget_amount_gte0"),
        ]


class CostEntry(AppendOnlyModel):
    """Signed amounts. PO approval -> +committed. Matched invoice -> +actual and -committed."""
    class Kind(models.TextChoices):
        COMMITTED = "committed"
        ACTUAL = "actual"

    budget_line = models.ForeignKey(BudgetLine, on_delete=models.PROTECT, related_name="entries")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    source_type = models.CharField(max_length=30)
    source_id = models.UUIDField()

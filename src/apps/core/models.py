"""Shared abstract bases + Company + audit log. No business logic here."""
import uuid
from django.db import models


class BaseModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Company(BaseModel):
    """Organization / tenant container."""
    name = models.CharField(max_length=200)


class TenantModel(BaseModel):
    """Every business row belongs to exactly one company."""
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="+")

    class Meta:
        abstract = True


class AppendOnlyModel(TenantModel):
    """Ledger rows: can be inserted, never updated or deleted (corrections = reversing rows)."""

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError(f"{type(self).__name__} is append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError(f"{type(self).__name__} is append-only")

    class Meta:
        abstract = True


class AuditLog(AppendOnlyModel):
    entity = models.CharField(max_length=60)
    entity_id = models.UUIDField()
    action = models.CharField(max_length=60)
    before = models.JSONField(null=True, blank=True)
    after = models.JSONField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["company", "entity", "entity_id"])]

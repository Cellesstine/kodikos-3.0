from .models import AuditLog


def audit(obj, action, before=None, after=None):
    AuditLog.objects.create(company_id=obj.company_id, entity=type(obj).__name__,
                            entity_id=obj.pk, action=action, before=before, after=after)

from datetime import timedelta
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from apps.core.audit import audit
from apps.core.exceptions import DomainError
from .models import ProgressUpdate

OVERRUN_TOL = Decimal("1.10")


@transaction.atomic
def add_progress(activity, cum_qty, status, note="", blocked_reason=""):
    cum_qty = Decimal(cum_qty)
    if cum_qty < activity.completed_qty:
        raise DomainError("QTY_DECREASED", "Cumulative quantity cannot go down; post a note instead")
    if cum_qty > activity.planned_qty * OVERRUN_TOL and not note:
        raise DomainError("OVER_PLANNED", "Quantity exceeds plan by >10%: add a note")
    if status == "blocked" and not blocked_reason:
        raise DomainError("REASON_REQUIRED", "Blocked activities need a reason")
    u = ProgressUpdate.objects.create(
        company_id=activity.company_id,
        activity=activity,
        cum_qty=cum_qty,
        status=status,
        note=note,
        blocked_reason=blocked_reason,
    )
    activity.completed_qty, activity.status, activity.blocked_reason = cum_qty, status, blocked_reason
    activity.save(update_fields=["completed_qty", "status", "blocked_reason", "updated_at"])
    audit(activity, "progress", after={"cum_qty": str(cum_qty), "status": status})
    from apps.insights.services import trigger_project_analysis
    trigger_project_analysis(activity.project_id)
    return u


def forecast(activity, today=None):
    """Observed rate = completed / elapsed days since first update. Returns dict with forecast finish + delay."""
    today = today or timezone.localdate()
    first = activity.updates.order_by("reported_at").first()
    remaining = max(activity.planned_qty - activity.completed_qty, Decimal(0))
    out = {
        "percent": float(activity.completed_qty / activity.planned_qty * 100) if activity.planned_qty else 0,
        "forecast_finish": None,
        "variance_days": None,
    }
    if remaining == 0:
        out["forecast_finish"] = today
        out["variance_days"] = 0
        return out
    if not first or activity.completed_qty <= 0:
        return out
    elapsed = max((today - timezone.localtime(first.reported_at).date()).days, 1)
    rate = activity.completed_qty / elapsed
    finish = today + timedelta(days=int((remaining / rate).to_integral_value(rounding="ROUND_CEILING")))
    out.update(forecast_finish=finish, variance_days=(finish - activity.planned_end).days)
    return out

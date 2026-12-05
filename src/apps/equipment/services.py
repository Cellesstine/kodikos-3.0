from datetime import timedelta
from django.utils import timezone
from .models import UsageLog


def utilization(rental, today=None, window=30):
    """Rolling utilization + current idle streak for one rental."""
    today = today or timezone.localdate()
    start = max(rental.start_date, today - timedelta(days=window - 1))
    logs = {l.date: l.status for l in UsageLog.objects.filter(equipment=rental.equipment, date__range=(start, today))}
    days = (min(today, rental.end_date) - start).days + 1
    working = sum(1 for s in logs.values() if s == "working")
    streak, d = 0, today
    while logs.get(d) == "idle":
        streak += 1
        d -= timedelta(days=1)
    return {
        "rented_days": max(days, 0),
        "utilization": round(working / days, 2) if days > 0 else None,
        "idle_streak": streak,
    }

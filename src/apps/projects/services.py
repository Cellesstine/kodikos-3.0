"""Domain services for projects, sites, and portfolio metrics."""
import re
from decimal import Decimal
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from apps.budgets.models import CostEntry
from apps.core.audit import audit
from apps.inventory.models import StockLocation
from .models import Project, Site

UI_TO_BACKEND_STATUS = {
    "on_track": (Project.Status.ACTIVE, False),
    "active": (Project.Status.ACTIVE, False),
    "at_risk": (Project.Status.ACTIVE, True),
    "planning": (Project.Status.PLANNING, False),
    "completed": (Project.Status.CLOSED, False),
    "closed": (Project.Status.CLOSED, False),
}


def project_snapshot(project):
    return {
        "code": project.code,
        "name": project.name,
        "status": project.status,
        "manual_at_risk": project.manual_at_risk,
        "contract_value": str(project.contract_value) if project.contract_value is not None else None,
        "wilaya": project.wilaya,
        "lead": project.lead,
    }


def generate_project_code(company, name):
    words = re.sub(r"[^A-Za-z0-9\s]", "", name or "PR").strip().split()
    letters = "".join(w[0].upper() for w in words[:2]) or "PR"
    existing = set(Project.objects.filter(company=company).values_list("code", flat=True))
    if letters not in existing:
        return letters
    idx = 1
    while f"{letters}-{idx:02d}" in existing:
        idx += 1
    return f"{letters}-{idx:02d}"


def resolve_status_flags(raw_status, current_manual_at_risk=False):
    if not raw_status:
        return Project.Status.PLANNING, current_manual_at_risk
    key = str(raw_status).strip().lower()
    if key in UI_TO_BACKEND_STATUS:
        return UI_TO_BACKEND_STATUS[key]
    return Project.Status.ACTIVE, current_manual_at_risk


@transaction.atomic
def create_project(company, data):
    payload = dict(data)
    health_status = payload.pop("health_status", None)
    budget_alias = payload.pop("budget", None)
    if payload.get("contract_value") is None and budget_alias is not None:
        payload["contract_value"] = Decimal(str(budget_alias))

    raw_status = health_status or payload.get("status") or Project.Status.ACTIVE
    backend_status, manual_at_risk = resolve_status_flags(raw_status)
    payload["status"] = backend_status
    payload.setdefault("manual_at_risk", manual_at_risk)
    if backend_status == Project.Status.CLOSED and not payload.get("completed_at"):
        payload["completed_at"] = timezone.now()
    if health_status:
        payload["manual_at_risk"] = manual_at_risk

    if not (payload.get("code") or "").strip():
        payload["code"] = generate_project_code(company, payload.get("name", ""))

    project = Project.objects.create(company=company, **payload)

    site_name = project.commune.strip() or f"{project.name} · Site Principal"
    site = Site.objects.create(
        company=company,
        project=project,
        name=site_name[:200],
        address=(project.wilaya or "Alger")[:300],
    )
    StockLocation.objects.create(company=company, site=site, name="Magasin Central")

    audit(project, "created", after=project_snapshot(project))
    return project


@transaction.atomic
def update_project(project, data):
    before = project_snapshot(project)
    payload = dict(data)
    health_status = payload.pop("health_status", None)
    budget_alias = payload.pop("budget", None)
    if "contract_value" not in payload and budget_alias is not None:
        payload["contract_value"] = Decimal(str(budget_alias))

    if health_status:
        backend_status, manual_at_risk = resolve_status_flags(health_status, project.manual_at_risk)
        payload["status"] = backend_status
        payload["manual_at_risk"] = manual_at_risk
    elif "status" in payload:
        raw_status = str(payload["status"]).lower()
        backend_status, manual_at_risk = resolve_status_flags(raw_status, project.manual_at_risk)
        payload["status"] = backend_status
        if backend_status != Project.Status.ACTIVE:
            payload["manual_at_risk"] = False
        elif raw_status in ("on_track", "at_risk"):
            payload["manual_at_risk"] = manual_at_risk

    for attr, value in payload.items():
        setattr(project, attr, value)
    if project.status == Project.Status.CLOSED and project.completed_at is None:
        project.completed_at = timezone.now()
    elif project.status != Project.Status.CLOSED and project.completed_at is not None:
        project.completed_at = None
    project.save()

    audit(project, "updated", before=before, after=project_snapshot(project))
    return project


@transaction.atomic
def update_project_status(project, target_status, reason=""):
    before = project_snapshot(project)
    backend_status, manual_at_risk = resolve_status_flags(target_status, project.manual_at_risk)
    project.status = backend_status
    project.manual_at_risk = manual_at_risk
    project.status_reason = (reason or "").strip()
    if backend_status == Project.Status.CLOSED:
        project.completed_at = project.completed_at or timezone.now()
        from apps.insights.models import Alert
        now = timezone.now()
        for alert in Alert.objects.filter(
            company=project.company,
            project=project,
            status__in=[Alert.Status.OPEN, Alert.Status.ACK],
        ):
            prev_st = alert.status
            alert.status = Alert.Status.RESOLVED
            alert.resolved_at = now
            alert.save(update_fields=["status", "resolved_at", "updated_at"])
            audit(alert, "project_closed", before={"status": prev_st}, after={"status": "resolved"})
    else:
        project.completed_at = None
    project.save()

    after = project_snapshot(project)
    after["reason"] = project.status_reason
    audit(project, "status_changed", before=before, after=after)
    return project


def compute_project_metrics(project):
    budget_lines = list(project.budget_lines.all())
    activities = list(project.activities.all())
    alerts = list(project.alerts.all())
    sites = list(project.sites.all())

    budget_from_lines = sum((b.amount for b in budget_lines), Decimal("0.00"))
    budget = float(project.contract_value) if project.contract_value is not None else float(budget_from_lines)

    committed = float(
        CostEntry.objects.filter(budget_line__project=project, kind=CostEntry.Kind.COMMITTED)
        .aggregate(s=Sum("amount"))["s"]
        or Decimal("0.00")
    )
    actual_spend = float(
        CostEntry.objects.filter(budget_line__project=project, kind=CostEntry.Kind.ACTUAL)
        .aggregate(s=Sum("amount"))["s"]
        or Decimal("0.00")
    )

    if project.status == Project.Status.CLOSED:
        progress = 100
    elif activities:
        pcts = []
        for a in activities:
            planned = float(a.planned_qty or 0)
            done = float(a.completed_qty or 0)
            pcts.append(min(100, round((done / planned) * 100)) if planned > 0 else 0)
        progress = round(sum(pcts) / len(pcts))
    else:
        progress = 0

    completed_activities_count = sum(
        1 for a in activities if a.status == "done" or (a.planned_qty and a.completed_qty >= a.planned_qty)
    )

    open_high_alerts_count = sum(
        1 for a in alerts if a.status == "open" and a.severity in ("critical", "high")
    )

    if project.status == Project.Status.CLOSED:
        health_status = "completed"
        phase = "Completed"
    elif project.status == Project.Status.PLANNING:
        health_status = "planning"
        phase = "Planning"
    else:
        health_status = "at_risk" if (project.manual_at_risk or open_high_alerts_count > 0) else "on_track"
        phase = "Active"

    return {
        "short_code": (project.code or "PR")[:4].upper(),
        "budget": round(budget, 2),
        "committed": round(committed, 2),
        "actual_spend": round(actual_spend, 2),
        "progress": progress,
        "health_status": health_status,
        "phase": phase,
        "open_high_alerts_count": open_high_alerts_count,
        "sites_count": len(sites),
        "activities_count": len(activities),
        "completed_activities_count": completed_activities_count,
        "completed_at": project.completed_at.isoformat() if project.completed_at else None,
        "currency": "DZD",
    }


def portfolio_summary(queryset):
    projects = list(
        queryset.prefetch_related("budget_lines", "activities", "alerts", "sites")
    )
    total = len(projects)
    active_count = 0
    planning_count = 0
    completed_count = 0
    at_risk_count = 0
    total_budget = 0.0
    progress_sum = 0

    for p in projects:
        m = compute_project_metrics(p)
        total_budget += m["budget"]
        progress_sum += m["progress"]
        if m["health_status"] == "completed":
            completed_count += 1
        elif m["health_status"] == "planning":
            planning_count += 1
        else:
            active_count += 1
            if m["health_status"] == "at_risk":
                at_risk_count += 1

    avg_progress = round(progress_sum / total) if total > 0 else 0
    return {
        "total": total,
        "active_count": active_count,
        "planning_count": planning_count,
        "completed_count": completed_count,
        "at_risk_count": at_risk_count,
        "total_budget": round(total_budget, 2),
        "avg_progress": avg_progress,
    }

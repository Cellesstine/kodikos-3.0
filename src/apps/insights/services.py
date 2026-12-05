"""Business intelligence aggregation and automatic rule triggers."""
import logging
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.budgets import services as budget_services
from apps.budgets.models import BudgetLine
from apps.equipment.models import Rental
from apps.procurement.models import POLine, PurchaseOrder
from apps.progress.models import Activity
from apps.progress.services import forecast
from apps.projects.models import Project
from apps.suppliers.models import Supplier
from . import rules
from .models import Alert

logger = logging.getLogger(__name__)


def trigger_project_analysis(project_id_or_obj):
    """Schedule deterministic rules re-evaluation after commit if project is active."""
    pid = project_id_or_obj.id if hasattr(project_id_or_obj, "id") else project_id_or_obj
    if not pid:
        return

    def _run():
        try:
            proj = Project.objects.filter(pk=pid, status=Project.Status.ACTIVE).select_related("company").first()
            if proj:
                rules.run_all(proj)
        except Exception:
            logger.exception("Automatic rules analysis failed for project %s", pid)

    transaction.on_commit(_run)


def trigger_company_analysis(company_id):
    """Schedule deterministic rules re-evaluation for all active projects in a company."""
    if not company_id:
        return

    def _run():
        try:
            for proj in Project.objects.filter(company_id=company_id, status=Project.Status.ACTIVE).select_related("company"):
                rules.run_all(proj)
        except Exception:
            logger.exception("Automatic company analysis failed for company %s", company_id)

    transaction.on_commit(_run)


def compute_project_intelligence(project, horizon=30, today=None):
    """Gather factual, database-computed metrics and health signals for a project."""
    today = today or timezone.localdate()
    budget_lines = list(BudgetLine.objects.filter(project=project))
    total_lines_budget = sum((b.amount for b in budget_lines), Decimal(0))
    total_budget = total_lines_budget if total_lines_budget > 0 else (project.contract_value or Decimal(0))

    committed = Decimal(0)
    actual = Decimal(0)
    lot_summaries = []
    for bl in budget_lines:
        s = budget_services.summary(bl)
        committed += s["committed"]
        actual += s["actual"]
        lot_summaries.append({
            "id": str(bl.id),
            "code": bl.code,
            "description": bl.description,
            "budget": float(bl.amount),
            "committed": float(s["committed"]),
            "actual": float(s["actual"]),
            "available": float(s["available"]),
        })

    remaining_budget = total_budget - committed - actual
    budget_consumed_pct = float(((committed + actual) / total_budget) * 100) if total_budget > 0 else 0.0

    # Progress and schedule metrics
    activities = list(Activity.objects.filter(project=project).prefetch_related("materials__material"))
    act_details = []
    actual_pcts = []
    planned_pcts = []
    predicted_finishes = []
    delayed_count = 0
    blocked_count = 0

    for a in activities:
        fc = forecast(a, today)
        actual_pct = min(100.0, fc["percent"])
        actual_pcts.append(actual_pct)

        if today <= a.planned_start:
            planned_pct = 0.0
        elif today >= a.planned_end:
            planned_pct = 100.0
        else:
            span = max((a.planned_end - a.planned_start).days, 1)
            planned_pct = min(100.0, ((today - a.planned_start).days / span) * 100.0)
        planned_pcts.append(planned_pct)

        pred_finish = fc["forecast_finish"] or a.planned_end
        if pred_finish:
            predicted_finishes.append(pred_finish)
        var_days = fc["variance_days"] or (max((today - a.planned_end).days, 0) if today > a.planned_end and a.status != "done" else 0)
        if var_days > 0 or a.status == Activity.Status.BLOCKED:
            delayed_count += 1
        if a.status == Activity.Status.BLOCKED:
            blocked_count += 1

        act_details.append({
            "id": str(a.id),
            "name": a.name,
            "unit": a.unit,
            "planned_qty": float(a.planned_qty),
            "completed_qty": float(a.completed_qty),
            "actual_pct": round(actual_pct, 1),
            "planned_pct": round(planned_pct, 1),
            "planned_start": str(a.planned_start),
            "planned_end": str(a.planned_end),
            "forecast_finish": str(pred_finish) if pred_finish else None,
            "variance_days": var_days,
            "status": a.status,
            "blocked_reason": a.blocked_reason,
        })

    actual_progress = round(sum(actual_pcts) / len(actual_pcts), 1) if actual_pcts else (100.0 if project.status == Project.Status.CLOSED else 0.0)
    planned_progress = round(sum(planned_pcts) / len(planned_pcts), 1) if planned_pcts else 0.0
    predicted_completion = max(predicted_finishes) if predicted_finishes else project.end_date
    predicted_delay_days = (
        max(0, (predicted_completion - project.end_date).days)
        if (predicted_completion and project.end_date)
        else max((a["variance_days"] for a in act_details), default=0)
    )

    mat_intel = rules.material_intelligence(project, horizon=horizon, today=today)
    idle = rules.idle_rentals(project, today=today)
    avoidable_rental_cost = sum((f["leakage"] for f in idle), Decimal(0))
    deliv_risks = rules.delivery_risks(project, today=today)
    budget_risks = rules.budget_overruns(project, today=today)

    # Supplier scorecards for project suppliers
    proj_suppliers = Supplier.objects.filter(company=project.company, purchase_orders__project=project).distinct()
    supplier_scores = [
        {"id": str(s.id), "name": s.name, "status": s.status, **rules.supplier_scorecard(s, today=today)}
        for s in proj_suppliers
    ]

    # Open / Acknowledged alerts
    unresolved_alerts = list(
        Alert.objects.filter(
            company=project.company,
            project=project,
            status__in=[Alert.Status.OPEN, Alert.Status.ACK],
        ).order_by("-created_at")
    )
    crit_count = sum(1 for a in unresolved_alerts if a.severity == "critical")
    high_count = sum(1 for a in unresolved_alerts if a.severity == "high")

    if crit_count > 0 or project.manual_at_risk and high_count > 0:
        risk_level = "critical"
    elif high_count > 0 or project.manual_at_risk or delayed_count > 0:
        risk_level = "high"
    elif len(unresolved_alerts) > 0:
        risk_level = "medium"
    else:
        risk_level = "low"

    open_pos = PurchaseOrder.objects.filter(project=project).exclude(status__in=[PurchaseOrder.Status.CLOSED, PurchaseOrder.Status.CANCELLED])
    po_summary = [
        {
            "id": str(po.id),
            "number": po.number,
            "supplier": po.supplier.name,
            "status": po.status,
            "total": float(po.total),
        }
        for po in open_pos.select_related("supplier").prefetch_related("lines")[:20]
    ]

    return {
        "project": {
            "id": str(project.id),
            "code": project.code,
            "name": project.name,
            "wilaya": project.wilaya,
            "commune": project.commune,
            "status": project.status,
            "start_date": str(project.start_date) if project.start_date else None,
            "end_date": str(project.end_date) if project.end_date else None,
            "predicted_completion_date": str(predicted_completion) if predicted_completion else None,
            "predicted_delay_days": predicted_delay_days,
            "actual_progress_pct": actual_progress,
            "planned_progress_pct": planned_progress,
            "risk_level": risk_level,
            "currency": "DZD",
        },
        "financials": {
            "total_budget": float(round(total_budget, 2)),
            "committed": float(round(committed, 2)),
            "actual_spend": float(round(actual, 2)),
            "remaining_budget": float(round(remaining_budget, 2)),
            "consumed_pct": round(budget_consumed_pct, 1),
            "avoidable_rental_cost": float(round(avoidable_rental_cost, 2)),
            "lots": lot_summaries,
            "overrun_risks": [
                {
                    "title": b["title"],
                    "severity": b["severity"],
                    "reason": b["reason"],
                    "impact_amount": float(b["impact_amount"]),
                }
                for b in budget_risks
            ],
        },
        "schedule": {
            "total_activities": len(activities),
            "delayed_activities": delayed_count,
            "blocked_activities": blocked_count,
            "activities": act_details,
        },
        "materials": [
            {k: v for k, v in m.items() if k != "material"}
            for m in mat_intel["materials"]
        ],
        "shortages_count": len(mat_intel["shortages"]),
        "data_warnings": mat_intel["data_warnings"],
        "deliveries": {
            "risk_count": len(deliv_risks),
            "risks": [
                {
                    "title": d["title"],
                    "severity": d["severity"],
                    "reason": d["reason"],
                    "impact_days": d.get("impact_days"),
                    "affected_activities": d.get("payload", {}).get("affected_activities", []),
                }
                for d in deliv_risks
            ],
        },
        "procurement": {
            "open_pos": po_summary,
        },
        "suppliers": supplier_scores,
        "equipment": {
            "active_rentals": Rental.objects.filter(status="active", equipment__assignments__project=project).distinct().count(),
            "idle_alerts": len(idle),
            "avoidable_rental_cost": float(round(avoidable_rental_cost, 2)),
            "idle_details": [
                {
                    "equipment": f["rental"].equipment.name,
                    "daily_rate": float(f["rental"].daily_rate),
                    "idle_days": f["idle_days"],
                    "leakage": float(f["leakage"]),
                    "utilization": f["util"]["utilization"],
                }
                for f in idle
            ],
        },
        "alerts": [
            {
                "id": str(a.id),
                "title": a.title or a.type.replace("_", " ").title(),
                "category": a.category or a.type,
                "type": a.type,
                "severity": a.severity,
                "status": a.status,
                "reason": a.reason,
                "recommendation": a.recommendation,
                "impact_amount": float(a.impact_amount) if a.impact_amount is not None else None,
                "impact_days": a.impact_days,
                "owner_role": a.owner_role,
                "created_at": a.created_at.isoformat(),
            }
            for a in unresolved_alerts
        ],
        "alert_counts": {
            "open": sum(1 for a in unresolved_alerts if a.status == Alert.Status.OPEN),
            "acknowledged": sum(1 for a in unresolved_alerts if a.status == Alert.Status.ACK),
            "critical": crit_count,
            "high": high_count,
        },
    }


def compute_portfolio_intelligence(company, horizon=30, today=None):
    """Aggregate factual construction intelligence across all projects of a single company."""
    today = today or timezone.localdate()
    projects = list(Project.objects.filter(company=company).order_by("-created_at"))
    project_snapshots = []
    material_rows = []
    all_suppliers = {}

    total_budget = Decimal(0)
    total_committed = Decimal(0)
    total_actual = Decimal(0)
    total_avoidable_rental = Decimal(0)
    progress_values = []
    delayed_projects = 0

    for proj in projects:
        snap = compute_project_intelligence(proj, horizon=horizon, today=today)
        p_info = snap["project"]
        fin = snap["financials"]
        if proj.status != Project.Status.CLOSED:
            total_budget += Decimal(str(fin["total_budget"]))
            total_committed += Decimal(str(fin["committed"]))
            total_actual += Decimal(str(fin["actual_spend"]))
            total_avoidable_rental += Decimal(str(fin["avoidable_rental_cost"]))
            progress_values.append(p_info["actual_progress_pct"])
            if p_info["predicted_delay_days"] > 0 or snap["schedule"]["delayed_activities"] > 0:
                delayed_projects += 1

        project_snapshots.append({
            **p_info,
            "budget": fin["total_budget"],
            "committed": fin["committed"],
            "actual_spend": fin["actual_spend"],
            "remaining_budget": fin["remaining_budget"],
            "budget_consumed_pct": fin["consumed_pct"],
            "delayed_activities": snap["schedule"]["delayed_activities"],
            "blocked_activities": snap["schedule"]["blocked_activities"],
            "shortages_count": snap["shortages_count"],
            "open_alerts": snap["alert_counts"]["open"],
            "critical_alerts": snap["alert_counts"]["critical"],
        })

        for mat in snap["materials"]:
            material_rows.append({
                "project_id": p_info["id"],
                "project_name": p_info["name"],
                **{k: v for k, v in mat.items() if k != "daily_series"},
            })

        for sup in snap["suppliers"]:
            all_suppliers[sup["id"]] = sup

    unresolved = Alert.objects.filter(
        company=company,
        status__in=[Alert.Status.OPEN, Alert.Status.ACK],
    ).select_related("project").order_by("-created_at")

    open_count = unresolved.filter(status=Alert.Status.OPEN).count()
    critical_count = unresolved.filter(severity="critical").count()
    high_count = unresolved.filter(severity="high").count()

    active_projects = [p for p in projects if p.status == Project.Status.ACTIVE]
    overall_progress = round(sum(progress_values) / len(progress_values), 1) if progress_values else 0.0
    remaining_budget = total_budget - total_committed - total_actual

    overall_risk = (
        "critical" if critical_count > 0
        else "high" if (high_count > 0 or delayed_projects > 0)
        else "medium" if open_count > 0
        else "low"
    )

    material_rows.sort(key=lambda m: (-rules.SEVERITY_RANK.get(m["severity"], 0), -m["shortage_qty"]))

    return {
        "company": {"id": str(company.id), "name": company.name},
        "kpis": {
            "active_projects": len(active_projects),
            "total_projects": len(projects),
            "overall_progress_pct": overall_progress,
            "total_budget": float(round(total_budget, 2)),
            "committed": float(round(total_committed, 2)),
            "actual_spend": float(round(total_actual, 2)),
            "remaining_budget": float(round(remaining_budget, 2)),
            "open_alerts": open_count,
            "critical_alerts": critical_count,
            "predicted_delays": delayed_projects,
            "avoidable_rental_cost": float(round(total_avoidable_rental, 2)),
        },
        "overall_risk": overall_risk,
        "projects": project_snapshots,
        "material_intelligence": material_rows,
        "suppliers": sorted(all_suppliers.values(), key=lambda s: -s["risk_score"]),
        "top_alerts": [
            {
                "id": str(a.id),
                "project_id": str(a.project_id),
                "project_name": a.project.name,
                "title": a.title or a.type.replace("_", " ").title(),
                "category": a.category or a.type,
                "type": a.type,
                "severity": a.severity,
                "status": a.status,
                "reason": a.reason,
                "recommendation": a.recommendation,
                "impact_amount": float(a.impact_amount) if a.impact_amount is not None else None,
                "impact_days": a.impact_days,
                "owner_role": a.owner_role,
                "created_at": a.created_at.isoformat(),
            }
            for a in unresolved[:12]
        ],
    }


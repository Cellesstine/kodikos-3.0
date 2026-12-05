"""Transparent, deterministic construction intelligence rules.

Every metric and alert is computed strictly from database records using explicit formulas.
"""
import hashlib
import json
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from apps.budgets import services as budget_services
from apps.budgets.models import BudgetLine, CostEntry
from apps.core.audit import audit
from apps.equipment.models import EquipmentAssignment, EquipmentNeed, Rental, UsageLog
from apps.equipment.services import utilization
from apps.inventory.models import Material, StockLocation, StockMovement
from apps.inventory.services import balance
from apps.procurement.models import (
    DeliveryLine,
    InvoiceMatch,
    POLine,
    PurchaseOrder,
    Quotation,
)
from apps.procurement.services import accepted_qty
from apps.progress.models import Activity, ActivityDependency, ActivityMaterial
from apps.progress.services import forecast
from apps.suppliers.models import Supplier
from .models import Alert

SEVERITY_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}


def _compute_fingerprint(data: dict) -> str:
    raw = json.dumps(data, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _activity_required_materials(project):
    """Map material_id -> list of (activity, activity_material, remaining_demand)."""
    links = defaultdict(list)
    activities = (
        Activity.objects.filter(project=project)
        .exclude(status=Activity.Status.DONE)
        .prefetch_related("materials__material")
    )
    for a in activities:
        remaining_work = max(a.planned_qty - a.completed_qty, Decimal(0))
        for am in a.materials.all():
            req = remaining_work * am.qty_per_unit * (Decimal(1) + am.waste_pct / Decimal(100))
            links[am.material_id].append((a, am, req))
    return links


def material_intelligence(project, horizon=30, today=None):
    """Analyze material inventory, demand, PO deliveries, waste, and consumption.

    Returns:
      {
        "materials": [... per-material forecast & risk breakdown ...],
        "shortages": [... subset with actionable shortage/supply risk ...],
        "data_warnings": [... missing-data warnings ...],
      }
    """
    today = today or timezone.localdate()
    horizon = max(1, min(int(horizon or 30), 90))

    activities = list(
        Activity.objects.filter(project=project)
        .exclude(status=Activity.Status.DONE)
        .prefetch_related("materials__material")
    )

    data_warnings = []
    demand_by_mat_day = defaultdict(lambda: defaultdict(Decimal))
    total_remaining_req = defaultdict(Decimal)
    expected_completed_use = defaultdict(Decimal)
    earliest_need_date = {}
    affected_activities = defaultdict(list)
    materials_by_id = {}

    for a in activities:
        if a.planned_qty <= 0:
            data_warnings.append({
                "key": f"dq:act_qty:{a.id}",
                "title": f"Données manquantes · {a.name}",
                "reason": f"L'activité '{a.name}' a une quantité planifiée <= 0; impossible de calculer le besoin en matériaux.",
                "recommendation": "Renseigner la quantité planifiée (planned_qty) de l'activité.",
                "payload": {"activity_id": str(a.id)},
            })
            continue

        act_mats = list(a.materials.all())
        if a.status == Activity.Status.IN_PROGRESS and not act_mats:
            data_warnings.append({
                "key": f"dq:act_mats:{a.id}",
                "title": f"Nomenclature manquante · {a.name}",
                "reason": f"L'activité en cours '{a.name}' n'a aucun matériau lié (ActivityMaterial).",
                "recommendation": "Associer les matériaux requis à cette activité pour activer la prévision de rupture.",
                "payload": {"activity_id": str(a.id)},
            })
            continue

        remaining = max(a.planned_qty - a.completed_qty, Decimal(0))
        start = max(today, a.planned_start)
        end = max(a.planned_end, start)
        days = (end - start).days + 1
        per_day_work = remaining / Decimal(days) if remaining > 0 else Decimal(0)

        for am in act_mats:
            m = am.material
            materials_by_id[m.id] = m
            waste_factor = Decimal(1) + (am.waste_pct / Decimal(100))
            expected_completed_use[m.id] += a.completed_qty * am.qty_per_unit * waste_factor
            if remaining <= 0:
                continue
            rem_mat = remaining * am.qty_per_unit * waste_factor
            total_remaining_req[m.id] += rem_mat
            affected_activities[m.id].append(a.name)
            if m.id not in earliest_need_date or a.planned_start < earliest_need_date[m.id]:
                earliest_need_date[m.id] = a.planned_start

            daily_mat = per_day_work * am.qty_per_unit * waste_factor
            for i in range(days):
                d = start + timedelta(days=i)
                if (d - today).days < horizon:
                    demand_by_mat_day[m.id][d] += daily_mat

    # Also include done activities for overconsumption calculation
    done_activities = Activity.objects.filter(project=project, status=Activity.Status.DONE).prefetch_related("materials__material")
    for a in done_activities:
        for am in a.materials.all():
            materials_by_id[am.material_id] = am.material
            waste_factor = Decimal(1) + (am.waste_pct / Decimal(100))
            expected_completed_use[am.material_id] += a.completed_qty * am.qty_per_unit * waste_factor

    # Incoming PO lines and overdue PO lines
    open_po_lines = list(
        POLine.objects.filter(
            po__project=project,
            po__status__in=[
                PurchaseOrder.Status.APPROVED,
                PurchaseOrder.Status.SENT,
                PurchaseOrder.Status.PARTIAL,
            ],
        ).select_related("material", "po", "po__supplier")
    )

    incoming_by_mat_day = defaultdict(lambda: defaultdict(Decimal))
    total_incoming_by_mat = defaultdict(Decimal)
    overdue_qty_by_mat = defaultdict(Decimal)
    po_lines_by_mat = defaultdict(list)

    for pl in open_po_lines:
        m = pl.material
        materials_by_id[m.id] = m
        remaining_po = max(pl.qty - accepted_qty(pl), Decimal(0))
        if remaining_po <= 0:
            continue
        total_incoming_by_mat[m.id] += remaining_po
        po_lines_by_mat[m.id].append(pl)
        if pl.promised_date is None:
            data_warnings.append({
                "key": f"dq:po_date:{pl.id}",
                "title": f"Date de livraison manquante · {pl.po.number}",
                "reason": f"La ligne {m.name} du bon de commande {pl.po.number} n'a pas de date promise.",
                "recommendation": "Renseigner la date de livraison promise pour fiabiliser la prévision de stock.",
                "payload": {"po_id": str(pl.po_id), "material_id": str(m.id)},
            })
        else:
            if pl.promised_date < today:
                overdue_qty_by_mat[m.id] += remaining_po
            incoming_by_mat_day[m.id][max(pl.promised_date, today)] += remaining_po

    # Include materials that already have stock movements on this project
    project_moves = StockMovement.objects.filter(location__site__project=project).select_related("material")
    movement_counts = defaultdict(int)
    actual_issued_by_mat = defaultdict(Decimal)
    for mv in project_moves:
        materials_by_id[mv.material_id] = mv.material
        movement_counts[mv.material_id] += 1
        if mv.kind == StockMovement.Kind.ISSUE:
            actual_issued_by_mat[mv.material_id] += abs(mv.qty)

    # Also include any company materials with safety_stock > 0? Only if project has movements or activities;
    # keeping company materials in the intelligence table if linked to project OR having movements on project.
    material_reports = []
    shortages = []

    for mid, m in materials_by_id.items():
        on_hand = balance(m, project=project)
        safety = m.safety_stock or Decimal(0)
        incoming_qty = total_incoming_by_mat[mid]
        req_total = total_remaining_req[mid]
        per_day = demand_by_mat_day[mid]
        horizon_req = sum(per_day.values(), Decimal(0))

        # Historical daily issue rate over last 30 days
        thirty_days_ago = timezone.now() - timedelta(days=30)
        recent_issues = (
            StockMovement.objects.filter(
                material=m,
                location__site__project=project,
                kind=StockMovement.Kind.ISSUE,
                occurred_at__gte=thirty_days_ago,
            ).aggregate(s=Sum("qty"))["s"]
            or Decimal(0)
        )
        hist_daily_burn = abs(recent_issues) / Decimal(30)

        daily_series = []
        cum_in = Decimal(0)
        cum_out = Decimal(0)
        first_shortage_date = None
        worst_proj = on_hand
        worst_shortfall = Decimal(0)

        for i in range(horizon):
            d = today + timedelta(days=i)
            day_in = incoming_by_mat_day[mid].get(d, Decimal(0))
            day_demand = per_day.get(d, Decimal(0))
            cum_in += day_in
            cum_out += day_demand
            proj = on_hand + cum_in - cum_out
            below_safety = proj < safety
            if proj < worst_proj:
                worst_proj = proj
            if below_safety:
                if first_shortage_date is None:
                    first_shortage_date = d
                shortfall_d = safety - proj
                if shortfall_d > worst_shortfall:
                    worst_shortfall = shortfall_d
            daily_series.append({
                "date": str(d),
                "incoming": float(round(day_in, 3)),
                "demand": float(round(day_demand, 3)),
                "projected": float(round(proj, 3)),
                "safety_stock": float(round(safety, 3)),
                "below_safety": below_safety,
            })

        issues = []
        # A. Current stock insufficient
        if on_hand < safety or (on_hand <= 0 and horizon_req > 0):
            issues.append("insufficient_current_stock")
        # B. Projected stock insufficient in coming days
        if first_shortage_date is not None:
            issues.append("projected_shortage")
        # C. Expected delivery arrives after material is needed
        late_deliveries = []
        for pl in po_lines_by_mat[mid]:
            if pl.promised_date and (
                (first_shortage_date and pl.promised_date > first_shortage_date)
                or (mid in earliest_need_date and pl.promised_date > earliest_need_date[mid] and on_hand < safety)
            ):
                late_deliveries.append({
                    "po_number": pl.po.number,
                    "supplier": pl.po.supplier.name,
                    "promised_date": str(pl.promised_date),
                    "qty": float(max(pl.qty - accepted_qty(pl), Decimal(0))),
                })
        if late_deliveries:
            issues.append("delivery_after_need")
        # D. Supplier has not delivered expected quantity on time
        if overdue_qty_by_mat[mid] > 0:
            issues.append("supplier_undelivered")
        # E. Actual consumption higher than planned
        exp_used = expected_completed_use[mid]
        act_used = actual_issued_by_mat[mid]
        overconsumption_pct = Decimal(0)
        if exp_used > 0 and act_used > exp_used * Decimal("1.15"):
            overconsumption_pct = ((act_used - exp_used) / exp_used) * Decimal(100)
            issues.append("excess_consumption")
        # F. Activity requires material not registered in project inventory
        if req_total > 0 and movement_counts[mid] == 0 and on_hand <= 0:
            issues.append("unregistered_material")
        # G. Project has insufficient materials to complete upcoming activities
        completion_gap = max((req_total + safety) - (on_hand + incoming_qty), Decimal(0))
        if req_total > 0 and completion_gap > 0:
            issues.append("insufficient_for_project_completion")

        effective_shortage = max(worst_shortfall, completion_gap if "insufficient_for_project_completion" in issues else Decimal(0))
        # Ensure current deficit below safety is reflected even if no active demand yet
        if on_hand < safety:
            effective_shortage = max(effective_shortage, safety - on_hand)

        pack = m.pack_size if m.pack_size and m.pack_size > 0 else Decimal(1)
        recommended_qty = (
            (effective_shortage / pack).to_integral_value(rounding="ROUND_CEILING") * pack
            if effective_shortage > 0
            else Decimal(0)
        )

        shortage_date = first_shortage_date or (today if effective_shortage > 0 else None)
        order_by = (shortage_date - timedelta(days=m.lead_time_days + 2)) if shortage_date else None

        # Determine risk severity
        if not issues:
            severity = "low"
        elif (
            (on_hand <= 0 and req_total > 0)
            or (shortage_date is not None and (shortage_date - today).days <= m.lead_time_days)
            or (order_by is not None and order_by <= today and effective_shortage > 0)
            or "delivery_after_need" in issues
        ):
            severity = "critical"
        elif (
            "insufficient_current_stock" in issues
            or "supplier_undelivered" in issues
            or "unregistered_material" in issues
            or (shortage_date is not None and (shortage_date - today).days <= m.lead_time_days + 7)
        ):
            severity = "high"
        elif "projected_shortage" in issues or "excess_consumption" in issues or "insufficient_for_project_completion" in issues:
            severity = "medium"
        else:
            severity = "low"

        # 7 / 14 / 30 day consumption summaries
        def _sum_days(n_days):
            return sum(
                (per_day.get(today + timedelta(days=i), Decimal(0)) for i in range(min(n_days, horizon))),
                Decimal(0),
            )

        forecast_end_stock = Decimal(str(daily_series[-1]["projected"])) if daily_series else on_hand

        entry = {
            "material": m,
            "material_id": str(m.id),
            "sku": m.sku,
            "name": m.name,
            "material_name": m.name,
            "unit": m.unit,
            "project_id": str(project.id),
            "project_name": project.name,
            "available_qty": float(round(on_hand, 3)),
            "safety_stock": float(round(safety, 3)),
            "required_qty": float(round(req_total, 3)),
            "horizon_required_qty": float(round(horizon_req, 3)),
            "demand_7d": float(round(_sum_days(7), 3)),
            "demand_14d": float(round(_sum_days(14), 3)),
            "demand_30d": float(round(_sum_days(30), 3)),
            "historical_daily_burn": float(round(hist_daily_burn, 3)),
            "expected_incoming_qty": float(round(incoming_qty, 3)),
            "overdue_po_qty": float(round(overdue_qty_by_mat[mid], 3)),
            "forecasted_end_stock": float(round(forecast_end_stock, 3)),
            "shortage_qty": float(round(effective_shortage, 3)),
            "shortfall_qty": effective_shortage,
            "first_shortage_date": shortage_date,
            "expected_shortage_date": str(shortage_date) if shortage_date else None,
            "supplier_lead_time": m.lead_time_days,
            "recommended_qty": recommended_qty,
            "recommended_order_qty": float(round(recommended_qty, 3)),
            "order_by": order_by,
            "latest_order_date": str(order_by) if order_by else None,
            "overconsumption_pct": float(round(overconsumption_pct, 1)),
            "late_deliveries": late_deliveries,
            "affected_activities": affected_activities[mid],
            "issues": issues,
            "severity": severity,
            "at_risk": bool(issues),
            "daily_series": daily_series,
        }
        material_reports.append(entry)

        if issues:
            shortages.append({
                "type": "material_shortage",
                **entry,
            })

    shortages.sort(key=lambda x: (-SEVERITY_RANK.get(x["severity"], 0), x["expected_shortage_date"] or "9999-12-31"))
    material_reports.sort(key=lambda x: (-SEVERITY_RANK.get(x["severity"], 0), -x["shortage_qty"], x["name"]))
    return {
        "materials": material_reports,
        "shortages": shortages,
        "data_warnings": data_warnings,
    }


def material_shortages(project, horizon=28, today=None):
    """Backwards-compatible entry point returning shortage findings for a project."""
    return material_intelligence(project, horizon=horizon, today=today)["shortages"]


def invoice_mismatches(project):
    return [
        {"type": "invoice_mismatch", "match": m}
        for m in InvoiceMatch.objects.filter(
            company=project.company,
            status__in=["qty_mismatch", "price_mismatch", "no_receipt"],
            invoice__lines__po_line__po__project=project,
        )
        .select_related("invoice", "invoice__supplier")
        .distinct()
    ]


def idle_rentals(project, today=None):
    today = today or timezone.localdate()
    out = []
    for r in (
        Rental.objects.filter(status="active", equipment__assignments__project=project)
        .select_related("equipment", "supplier")
        .distinct()
    ):
        u = utilization(r, today)
        need = (
            EquipmentNeed.objects.filter(equipment=r.equipment, project=project)
            .order_by("-date_to")
            .first()
        )
        beyond = max((r.end_date - need.date_to).days, 0) if need and r.end_date > need.date_to else 0
        low_util = u["utilization"] is not None and u["rented_days"] >= 5 and u["utilization"] < 0.5
        if u["idle_streak"] >= 3 or low_util or beyond > 2:
            idle_days = max(u["idle_streak"], beyond)
            if idle_days == 0 and u["utilization"] is not None:
                idle_days = round(u["rented_days"] * (1 - u["utilization"]))
            out.append({
                "type": "idle_rental",
                "rental": r,
                "util": u,
                "beyond_need_days": beyond,
                "idle_days": idle_days,
                "leakage": Decimal(idle_days) * r.daily_rate,
            })
    return out


def equipment_conflicts(project, today=None):
    """Detect equipment double-bookings / overlapping needs and unfulfilled active needs."""
    today = today or timezone.localdate()
    findings = []

    needs = list(EquipmentNeed.objects.filter(project=project).select_related("equipment"))
    for need in needs:
        # Check overlapping needs across OTHER projects in the same company
        overlapping = (
            EquipmentNeed.objects.filter(
                company=project.company,
                equipment=need.equipment,
                date_from__lte=need.date_to,
                date_to__gte=need.date_from,
            )
            .exclude(project=project)
            .select_related("project")
        )
        for other in overlapping:
            findings.append({
                "type": "equipment_conflict",
                "equipment": need.equipment,
                "need": need,
                "conflict_project": other.project,
                "reason": (
                    f"{need.equipment.name} demandé simultanément sur {project.name} "
                    f"({need.date_from}→{need.date_to}) et {other.project.name} ({other.date_from}→{other.date_to})"
                ),
            })

        # Check active need window without an open/overlapping assignment or equipment down
        if need.date_from <= today <= need.date_to:
            assigned = EquipmentAssignment.objects.filter(
                equipment=need.equipment,
                project=project,
                date_from__lte=today,
            ).filter(Q(date_to__isnull=True) | Q(date_to__gte=today)).exists()
            latest_log = UsageLog.objects.filter(equipment=need.equipment, date=today).first()
            if not assigned:
                findings.append({
                    "type": "equipment_unavailable",
                    "equipment": need.equipment,
                    "need": need,
                    "reason": f"{need.equipment.name} requis aujourd'hui ({need.date_from}→{need.date_to}) mais non affecté au chantier.",
                })
            elif latest_log and latest_log.status == UsageLog.Status.DOWN:
                findings.append({
                    "type": "equipment_down",
                    "equipment": need.equipment,
                    "need": need,
                    "reason": f"{need.equipment.name} en panne (down) alors qu'il est requis sur {project.name}.",
                })
    return findings


def delays(project, today=None):
    today = today or timezone.localdate()
    out = []
    shortage_mats = {s["material"].id: s for s in material_shortages(project, horizon=14, today=today)}

    activities = list(
        Activity.objects.filter(project=project)
        .exclude(status=Activity.Status.DONE)
        .prefetch_related("materials__material", "predecessor_links__predecessor")
    )
    forecast_map = {}

    for a in activities:
        fc = forecast(a, today)
        forecast_map[a.id] = fc
        delay_days = fc["variance_days"] or 0
        reasons = []
        recs = []

        if a.status == Activity.Status.BLOCKED:
            reasons.append(f"bloquée ({a.blocked_reason or 'motif non précisé'})")
            recs.append("Lever le blocage prioritaire et réaffecter les équipes")

        if fc["forecast_finish"] and (fc["variance_days"] or 0) > 0:
            reasons.append(f"fin prévue {fc['forecast_finish']} (+{fc['variance_days']}j de retard)")
            recs.append("Renforcer les effectifs ou réorganiser le planning")

        if today > a.planned_end:
            overdue = (today - a.planned_end).days
            delay_days = max(delay_days, overdue)
            reasons.append(f"échéance dépassée de {overdue}j (fin prévue {a.planned_end})")
            recs.append("Prioriser cette activité en chemin critique")
        elif a.status == Activity.Status.NOT_STARTED and today > a.planned_start:
            late_start = (today - a.planned_start).days
            delay_days = max(delay_days, late_start)
            reasons.append(f"non démarrée (+{late_start}j après le début prévu {a.planned_start})")
            recs.append("Démarrer immédiatement ou réviser le séquencement")
        elif a.status == Activity.Status.IN_PROGRESS and a.planned_end > a.planned_start:
            total_span = (a.planned_end - a.planned_start).days
            elapsed = max((today - a.planned_start).days, 0)
            expected_pct = min(100.0, (elapsed / total_span) * 100.0) if total_span > 0 else 100.0
            actual_pct = fc["percent"]
            if expected_pct - actual_pct >= 20.0:
                reasons.append(f"cadence lente ({actual_pct:.0f}% réalisé vs {expected_pct:.0f}% planifié)")
                recs.append("Réaffecter des ouvriers sur ce lot")

        # Check material bottlenecks
        missing_mats = []
        for am in a.materials.all():
            if am.material_id in shortage_mats:
                missing_mats.append(am.material.name)
        if missing_mats:
            reasons.append(f"risque rupture matériaux: {', '.join(missing_mats)}")
            recs.append("Sécuriser les commandes et relancer les fournisseurs")

        # Check predecessor dependency risk
        for dep in a.predecessor_links.all():
            pred = dep.predecessor
            if pred.status != Activity.Status.DONE:
                pred_fc = forecast(pred, today)
                pred_end = max(pred_fc["forecast_finish"] or pred.planned_end, today)
                effective_start = pred_end + timedelta(days=dep.lag_days)
                if effective_start > a.planned_start:
                    cascade_days = (effective_start - a.planned_start).days
                    delay_days = max(delay_days, cascade_days)
                    reasons.append(f"dépendance '{pred.name}' décalée (+{cascade_days}j)")
                    recs.append(f"Débloquer le prédécesseur '{pred.name}'")

        if reasons:
            severity = "critical" if (a.status == Activity.Status.BLOCKED and missing_mats) or delay_days >= 10 else (
                "high" if a.status == Activity.Status.BLOCKED or delay_days >= 5 else "medium"
            )
            out.append({
                "type": "delay",
                "activity": a,
                "forecast": {**fc, "variance_days": delay_days},
                "delay_days": delay_days,
                "severity": severity,
                "reason": f"{a.name}: " + " ; ".join(reasons),
                "recommendation": " ; ".join(dict.fromkeys(recs)) or "Revoir les contraintes et rééquilibrer les ressources",
                "missing_materials": missing_mats,
            })

    # Project-level deadline risk
    if project.end_date and activities:
        max_finish = max((forecast_map[a.id]["forecast_finish"] or a.planned_end) for a in activities)
        if max_finish > project.end_date:
            proj_delay = (max_finish - project.end_date).days
            out.append({
                "type": "project_delay",
                "activity": None,
                "forecast": {"forecast_finish": max_finish, "variance_days": proj_delay, "percent": 0},
                "delay_days": proj_delay,
                "severity": "critical" if proj_delay >= 14 else "high",
                "reason": f"Risque retard livraison globale {project.name}: fin projetée {max_finish} vs contrat {project.end_date} (+{proj_delay}j).",
                "recommendation": "Prioriser le chemin critique, réaffecter les équipes et accélérer les approvisionnements.",
                "missing_materials": [],
            })

    return out


def budget_overruns(project, today=None):
    """Detect budget line overruns, pending POs exceeding budget, high prices, and rapid burn."""
    today = today or timezone.localdate()
    findings = []

    lines = list(BudgetLine.objects.filter(project=project))
    total_budget = sum((l.amount for l in lines), Decimal(0))
    if total_budget <= 0 and project.contract_value:
        total_budget = project.contract_value

    total_committed = Decimal(0)
    total_actual = Decimal(0)

    for line in lines:
        s = budget_services.summary(line)
        total_committed += s["committed"]
        total_actual += s["actual"]
        used = s["committed"] + s["actual"]
        if line.amount > 0 and used > line.amount:
            over = used - line.amount
            findings.append({
                "type": "budget_overrun",
                "dedup_key": f"budget:line_over:{line.id}",
                "severity": "critical" if over > line.amount * Decimal("0.1") else "high",
                "title": f"Dépassement budgétaire · Lot {line.code}",
                "reason": (
                    f"Lot {line.code} ({line.description or line.code}): engagé + réel ({used:,.2f} DZD) "
                    f"dépasse le budget ({line.amount:,.2f} DZD) de {over:,.2f} DZD."
                ),
                "impact_amount": over,
                "recommendation": "Geler les nouveaux engagements non critiques et réviser le DQE avec validation direction.",
                "payload": {"budget_line": str(line.id), "code": line.code, "overrun": float(over)},
            })
        elif line.amount > 0 and used >= line.amount * Decimal("0.9"):
            findings.append({
                "type": "budget_overrun",
                "dedup_key": f"budget:line_warn:{line.id}",
                "severity": "medium",
                "title": f"Budget presque épuisé · Lot {line.code}",
                "reason": (
                    f"Lot {line.code} consommé à {float(used / line.amount * 100):.1f}% "
                    f"(disponible: {s['available']:,.2f} DZD)."
                ),
                "impact_amount": max(Decimal(0), used - line.amount * Decimal("0.85")),
                "recommendation": "Contrôler strictement les prochains bons de commande sur ce lot.",
                "payload": {"budget_line": str(line.id), "code": line.code, "available": float(s["available"])},
            })

    # Pending POs exceeding remaining budget
    pending_pos = PurchaseOrder.objects.filter(
        project=project,
        status__in=[PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.PENDING],
    ).prefetch_related("lines__budget_line")
    for po in pending_pos:
        by_line = defaultdict(Decimal)
        for l in po.lines.all():
            by_line[l.budget_line] += l.qty * l.unit_price
        for bl, req_amt in by_line.items():
            avail = budget_services.summary(bl)["available"]
            if req_amt > avail:
                excess = req_amt - max(avail, Decimal(0))
                findings.append({
                    "type": "budget_overrun",
                    "dedup_key": f"budget:po_exceeds:{po.id}:{bl.id}",
                    "severity": "high",
                    "title": f"BC {po.number} dépasse le budget du lot {bl.code}",
                    "reason": (
                        f"Le bon de commande {po.number} nécessite {req_amt:,.2f} DZD sur le lot {bl.code}, "
                        f"mais seulement {avail:,.2f} DZD sont disponibles."
                    ),
                    "impact_amount": excess,
                    "recommendation": "Ne pas approuver sans réallocation budgétaire ou réduction des quantités.",
                    "payload": {"po_id": str(po.id), "po_number": po.number, "budget_line": str(bl.id)},
                })

    # Unusually high material unit prices vs Quotations (>10%)
    for pl in POLine.objects.filter(po__project=project).exclude(po__status=PurchaseOrder.Status.CANCELLED).select_related("material", "po"):
        q = (
            Quotation.objects.filter(company=project.company, material=pl.material)
            .filter(Q(project=project) | Q(project__isnull=True))
            .order_by("unit_price")
            .first()
        )
        if q and q.unit_price > 0 and pl.unit_price > q.unit_price * Decimal("1.10"):
            extra = (pl.unit_price - q.unit_price) * pl.qty
            pct = float((pl.unit_price - q.unit_price) / q.unit_price * 100)
            findings.append({
                "type": "budget_overrun",
                "dedup_key": f"budget:price_spike:{pl.id}",
                "severity": "medium",
                "title": f"Surcoût matériau · {pl.material.name}",
                "reason": (
                    f"{pl.po.number} ({pl.material.name}): prix unitaire {pl.unit_price:,.2f} DZD "
                    f"supérieur de {pct:.1f}% au meilleur devis ({q.unit_price:,.2f} DZD)."
                ),
                "impact_amount": extra,
                "recommendation": "Négocier le tarif fournisseur ou basculer vers le fournisseur moins-disant.",
                "payload": {"po_line": str(pl.id), "po_number": pl.po.number, "extra_cost": float(extra)},
            })

    # Active equipment rental cost projection vs remaining project budget
    rental_accrued = Decimal(0)
    for r in Rental.objects.filter(status="active", equipment__assignments__project=project).distinct():
        days = max((max(r.end_date, today) - r.start_date).days + 1, 0)
        rental_accrued += Decimal(days) * r.daily_rate

    # Rapid budget consumption vs physical progress
    acts = list(project.activities.all())
    avg_progress = (
        sum((min(100.0, float(a.completed_qty / a.planned_qty * 100)) if a.planned_qty > 0 else 0.0) for a in acts) / len(acts)
        if acts
        else 0.0
    )
    if total_budget > 0:
        consumed_total = total_committed + total_actual
        burn_pct = float(consumed_total / total_budget * 100)
        if consumed_total + rental_accrued > total_budget:
            over = (consumed_total + rental_accrued) - total_budget
            findings.append({
                "type": "budget_overrun",
                "dedup_key": f"budget:proj_over:{project.id}",
                "severity": "critical",
                "title": f"Risque de dépassement global · {project.name}",
                "reason": (
                    f"Engagements + réel + locations ({consumed_total + rental_accrued:,.2f} DZD) "
                    f"dépassent le budget total ({total_budget:,.2f} DZD)."
                ),
                "impact_amount": over,
                "recommendation": "Arbitrage budgétaire immédiat et gel des achats non critiques.",
                "payload": {"projected_total": float(consumed_total + rental_accrued), "budget": float(total_budget)},
            })
        elif burn_pct >= 60.0 and burn_pct - avg_progress >= 25.0:
            findings.append({
                "type": "budget_overrun",
                "dedup_key": f"budget:rapid_burn:{project.id}",
                "severity": "high",
                "title": f"Consommation rapide du budget · {project.name}",
                "reason": (
                    f"Budget consommé/engagé à {burn_pct:.1f}% alors que l'avancement physique n'est que de {avg_progress:.1f}%."
                ),
                "impact_amount": max(Decimal(0), consumed_total - (total_budget * Decimal(str(avg_progress / 100.0)))),
                "recommendation": "Auditer les coûts engagés et vérifier les quantités livrées vs facturées.",
                "payload": {"burn_pct": round(burn_pct, 1), "progress_pct": round(avg_progress, 1)},
            })

    return findings


def delivery_risks(project, today=None):
    """Detect late deliveries, partial POs, rejected materials, and deliveries after activity dates."""
    today = today or timezone.localdate()
    findings = []

    po_lines = list(
        POLine.objects.filter(po__project=project)
        .exclude(po__status__in=[PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.CANCELLED])
        .select_related("po", "po__supplier", "material", "request_item__activity")
        .prefetch_related("delivery_lines")
    )

    act_links = _activity_required_materials(project)

    for pl in po_lines:
        rec = accepted_qty(pl)
        rejected = sum((dl.qty_rejected for dl in pl.delivery_lines.all()), Decimal(0))
        outstanding = max(pl.qty - rec, Decimal(0))

        linked_acts = []
        if pl.request_item and pl.request_item.activity:
            linked_acts.append(pl.request_item.activity)
        for act, _, _ in act_links.get(pl.material_id, []):
            if act not in linked_acts:
                linked_acts.append(act)
        act_names = [a.name for a in linked_acts]

        # 1. Overdue / late delivery
        if outstanding > 0 and pl.promised_date and pl.promised_date < today:
            late_days = (today - pl.promised_date).days
            findings.append({
                "type": "delivery_risk",
                "dedup_key": f"delivery:late:{pl.id}",
                "severity": "critical" if late_days >= 5 else "high",
                "title": f"Livraison en retard · {pl.po.number} ({pl.material.name})",
                "reason": (
                    f"{pl.po.supplier.name}: {outstanding} {pl.material.unit} de {pl.material.name} "
                    f"attendus le {pl.promised_date} ({late_days}j de retard)."
                    + (f" Activités impactées: {', '.join(act_names)}." if act_names else "")
                ),
                "impact_days": late_days,
                "recommendation": f"Relancer {pl.po.supplier.name} immédiatement ou activer un fournisseur alternatif.",
                "payload": {
                    "po_id": str(pl.po_id),
                    "po_number": pl.po.number,
                    "supplier_id": str(pl.po.supplier_id),
                    "material_id": str(pl.material_id),
                    "affected_activities": act_names,
                },
            })

        # 2. Delivery promised after planned activity start
        elif outstanding > 0 and pl.promised_date and linked_acts:
            earliest_act = min(linked_acts, key=lambda a: a.planned_start)
            if pl.promised_date > earliest_act.planned_start:
                gap_days = (pl.promised_date - earliest_act.planned_start).days
                findings.append({
                    "type": "delivery_risk",
                    "dedup_key": f"delivery:after_act:{pl.id}",
                    "severity": "high" if gap_days >= 3 else "medium",
                    "title": f"Livraison après début d'activité · {pl.material.name}",
                    "reason": (
                        f"BC {pl.po.number}: livraison prévue le {pl.promised_date}, soit {gap_days}j après le début "
                        f"planifié de '{earliest_act.name}' ({earliest_act.planned_start})."
                    ),
                    "impact_days": gap_days,
                    "recommendation": "Avancer la date de livraison avec le fournisseur ou re-séquencer l'activité.",
                    "payload": {
                        "po_id": str(pl.po_id),
                        "activity_id": str(earliest_act.id),
                        "affected_activities": act_names,
                    },
                })

        # 3. Rejected materials on delivery
        if rejected > 0:
            findings.append({
                "type": "delivery_risk",
                "dedup_key": f"delivery:rejected:{pl.id}",
                "severity": "high" if outstanding > 0 else "medium",
                "title": f"Matériaux rejetés à réception · {pl.po.number}",
                "reason": (
                    f"{rejected} {pl.material.unit} de {pl.material.name} rejetés sur {pl.po.number} "
                    f"({pl.po.supplier.name}). Reliquat à livrer: {outstanding} {pl.material.unit}."
                ),
                "impact_amount": rejected * pl.unit_price,
                "recommendation": "Exiger le remplacement conforme auprès du fournisseur et ajuster la facturation.",
                "payload": {"po_id": str(pl.po_id), "rejected_qty": float(rejected), "affected_activities": act_names},
            })

        # 4. Partial / mismatch on received/closed PO
        if pl.po.status in (PurchaseOrder.Status.PARTIAL, PurchaseOrder.Status.RECEIVED, PurchaseOrder.Status.CLOSED) and rec != pl.qty:
            if pl.po.status == PurchaseOrder.Status.PARTIAL and outstanding > 0:
                findings.append({
                    "type": "delivery_risk",
                    "dedup_key": f"delivery:partial:{pl.id}",
                    "severity": "medium",
                    "title": f"Livraison partielle · {pl.po.number}",
                    "reason": (
                        f"{pl.po.number} ({pl.material.name}): reçu {rec}/{pl.qty} {pl.material.unit}; "
                        f"reste {outstanding} {pl.material.unit}."
                    ),
                    "impact_amount": outstanding * pl.unit_price,
                    "recommendation": "Planifier la livraison du reliquat avec le fournisseur.",
                    "payload": {"po_id": str(pl.po_id), "outstanding": float(outstanding)},
                })

    return findings


def supplier_scorecard(supplier, today=None):
    """Transparent supplier performance scorecard & deterministic risk score (0-100)."""
    today = today or timezone.localdate()
    lines = list(
        POLine.objects.filter(po__supplier=supplier)
        .exclude(po__status__in=[PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.CANCELLED])
        .select_related("po")
        .prefetch_related("delivery_lines__delivery")
    )

    promised_lines = [pl for pl in lines if pl.promised_date is not None]
    total_promised = len(promised_lines)
    otif_ok = 0
    late_deliveries = 0
    incomplete_orders = set()
    total_received = Decimal(0)
    total_rejected = Decimal(0)

    for pl in lines:
        dls = list(pl.delivery_lines.all())
        rec = sum((dl.qty_received for dl in dls), Decimal(0))
        rej = sum((dl.qty_rejected for dl in dls), Decimal(0))
        total_received += rec
        total_rejected += rej
        acc = rec - rej

        if acc < pl.qty and (pl.po.status == PurchaseOrder.Status.PARTIAL or (pl.promised_date and pl.promised_date < today)):
            incomplete_orders.add(pl.po_id)

        if pl.promised_date is not None:
            on_time_acc = sum(
                (dl.qty_received - dl.qty_rejected for dl in dls if dl.delivery.received_at.date() <= pl.promised_date),
                Decimal(0),
            )
            if on_time_acc >= pl.qty:
                otif_ok += 1
            elif acc < pl.qty and pl.promised_date < today:
                late_deliveries += 1
            elif any(dl.delivery.received_at.date() > pl.promised_date for dl in dls):
                late_deliveries += 1

    otif = round(otif_ok / total_promised, 2) if total_promised else None
    rejection_rate = round(float(total_rejected / total_received), 3) if total_received > 0 else 0.0

    mismatches = InvoiceMatch.objects.filter(
        company=supplier.company,
        invoice__supplier=supplier,
        status__in=["qty_mismatch", "price_mismatch", "no_receipt"],
    ).count()

    # Deterministic risk score (0 = safe, 100 = highest risk)
    risk_score = 0
    if otif is not None:
        risk_score += round((1.0 - otif) * 45)
    risk_score += min(25, late_deliveries * 8)
    risk_score += min(20, round(rejection_rate * 100))
    risk_score += min(20, mismatches * 10)
    risk_score += min(15, len(incomplete_orders) * 5)
    risk_score = min(100, risk_score)

    risk_level = (
        "critical" if risk_score >= 70 else "high" if risk_score >= 45 else "medium" if risk_score >= 25 else "low"
    )

    return {
        "lines": total_promised,
        "total_po_lines": len(lines),
        "otif": otif,
        "late_deliveries": late_deliveries,
        "incomplete_orders": len(incomplete_orders),
        "received_qty": float(round(total_received, 3)),
        "rejected_qty": float(round(total_rejected, 3)),
        "rejection_rate": rejection_rate,
        "invoice_mismatches": mismatches,
        "risk_score": risk_score,
        "risk_level": risk_level,
        "is_simulated": False,
    }


def supplier_risks(project, today=None):
    """Detect suppliers with poor delivery, quality, or invoicing performance on this project."""
    today = today or timezone.localdate()
    suppliers = (
        Supplier.objects.filter(company=project.company, purchase_orders__project=project)
        .distinct()
    )
    findings = []
    for sup in suppliers:
        sc = supplier_scorecard(sup, today=today)
        if sc["risk_score"] >= 45 or sc["late_deliveries"] >= 2 or sc["invoice_mismatches"] >= 2:
            findings.append({
                "type": "supplier_risk",
                "supplier": sup,
                "scorecard": sc,
                "severity": "critical" if sc["risk_score"] >= 70 else "high",
                "reason": (
                    f"Risque fournisseur {sup.name} (score {sc['risk_score']}/100): "
                    f"OTIF={int((sc['otif'] or 0) * 100) if sc['otif'] is not None else 'N/A'}%, "
                    f"{sc['late_deliveries']} retard(s), {sc['invoice_mismatches']} écart(s) facture, "
                    f"{sc['rejected_qty']} unités rejetées."
                ),
                "recommendation": "Auditer la performance du fournisseur, sécuriser un fournisseur de secours et bloquer les paiements en litige.",
            })
    return findings


def _upsert_alert(project, key, active_keys, **kw):
    """Update existing open/acknowledged alert without creating duplicates or resetting ack state."""
    active_keys.add(key)
    fp = _compute_fingerprint({
        "type": kw.get("type"),
        "severity": kw.get("severity"),
        "reason": kw.get("reason"),
        "impact_amount": str(kw.get("impact_amount") or ""),
        "impact_days": kw.get("impact_days"),
    })
    kw["fingerprint"] = fp
    kw.setdefault("category", kw.get("type", ""))
    existing = Alert.objects.filter(
        company=project.company,
        dedup_key=key,
        status__in=[Alert.Status.OPEN, Alert.Status.ACK],
    ).first()
    if existing:
        changed = existing.fingerprint != fp
        for field, val in kw.items():
            setattr(existing, field, val)
        existing.save()
        if changed:
            audit(existing, "updated", after={"severity": existing.severity, "reason": existing.reason[:160]})
        return existing
    created = Alert.objects.create(
        company=project.company,
        project=project,
        dedup_key=key,
        status=Alert.Status.OPEN,
        **kw,
    )
    audit(created, "raised", after={"type": created.type, "severity": created.severity, "title": created.title})
    return created


def run_all(project, today=None):
    """Evaluate all deterministic rules for a project, upsert alerts, and auto-resolve cleared ones."""
    today = today or timezone.localdate()
    active_keys = set()
    n = 0

    mat_intel = material_intelligence(project, horizon=30, today=today)
    for f in mat_intel["shortages"]:
        m = f["material"]
        sev = f["severity"]
        shortage_date = f["expected_shortage_date"] or str(today)
        order_by = f["latest_order_date"] or str(today)
        title_prefix = "CRITICAL MATERIAL SHORTAGE" if sev == "critical" else "Material Shortage Risk"
        _upsert_alert(
            project,
            f"shortage:{project.id}:{m.id}",
            active_keys,
            title=f"{title_prefix}: {m.name}",
            category="material_shortage",
            type="material_shortage",
            severity=sev,
            owner_role="procurement",
            impact_days=max(0, (f["first_shortage_date"] - today).days) if f["first_shortage_date"] else 0,
            reason=(
                f"{m.name} ({project.name}): requis {f['required_qty']} {m.unit}, "
                f"stock dispo {f['available_qty']} {m.unit}, livraisons attendues {f['expected_incoming_qty']} {m.unit}, "
                f"manque projeté {f['shortage_qty']} {m.unit} (seuil sécurité {f['safety_stock']} {m.unit}) "
                f"dès le {shortage_date}."
            ),
            recommendation=f"Créer un bon de commande de {f['recommended_order_qty']} {m.unit} avant le {order_by} (délai fournisseur {f['supplier_lead_time']}j).",
            payload={
                "material": str(m.id),
                "material_name": m.name,
                "unit": m.unit,
                "required_qty": f["required_qty"],
                "available_qty": f["available_qty"],
                "expected_incoming_qty": f["expected_incoming_qty"],
                "shortage_qty": f["shortage_qty"],
                "expected_shortage_date": shortage_date,
                "supplier_lead_time": f["supplier_lead_time"],
                "recommended_qty": f["recommended_order_qty"],
                "order_by": order_by,
                "issues": f["issues"],
                "affected_activities": f["affected_activities"],
            },
        )
        n += 1

    for dw in mat_intel["data_warnings"]:
        _upsert_alert(
            project,
            dw["key"],
            active_keys,
            title=dw["title"],
            category="data_quality",
            type="data_quality",
            severity="low",
            owner_role="pm",
            reason=dw["reason"],
            recommendation=dw["recommendation"],
            payload=dw["payload"],
        )
        n += 1

    for f in invoice_mismatches(project):
        m = f["match"]
        _upsert_alert(
            project,
            f"mismatch:{m.invoice_id}",
            active_keys,
            title=f"Écart facture 3-way match · {m.invoice.invoice_no}",
            category="invoice_mismatch",
            type="invoice_mismatch",
            severity="high",
            owner_role="finance",
            reason=f"Facture {m.invoice.invoice_no} ({m.invoice.supplier.name}): {m.status}",
            recommendation="Suspendre le paiement et résoudre l'écart avec le fournisseur (validation humaine requise).",
            payload={"invoice_id": str(m.invoice_id), "invoice_no": m.invoice.invoice_no, "details": m.details},
        )
        n += 1

    for f in idle_rentals(project, today=today):
        r = f["rental"]
        _upsert_alert(
            project,
            f"idle:{r.id}",
            active_keys,
            title=f"Engin loué sous-utilisé · {r.equipment.name}",
            category="equipment_risk",
            type="idle_rental",
            severity="high" if f["leakage"] > r.daily_rate * 4 else "medium",
            owner_role="pm",
            impact_amount=f["leakage"],
            impact_days=f["idle_days"],
            reason=(
                f"{r.equipment.name}: inactif {f['util']['idle_streak']}j consécutifs, "
                f"utilisation {f['util']['utilization']}, dépasse le besoin planifié de {f['beyond_need_days']}j "
                f"(surcoût estimé {f['leakage']:,.2f} DZD)."
            ),
            recommendation="Restituer l'engin ou le réaffecter à un autre chantier (approbation manager requise).",
            payload={"rental_id": str(r.id), "equipment_id": str(r.equipment_id), "utilization": f["util"]},
        )
        n += 1

    for f in equipment_conflicts(project, today=today):
        eq = f["equipment"]
        need = f["need"]
        _upsert_alert(
            project,
            f"{f['type']}:{need.id}",
            active_keys,
            title=f"Disponibilité équipement · {eq.name}",
            category="equipment_risk",
            type=f["type"],
            severity="high",
            owner_role="pm",
            reason=f["reason"],
            recommendation="Arbitrer l'affectation de l'équipement ou planifier une location complémentaire.",
            payload={"equipment_id": str(eq.id), "need_id": str(need.id)},
        )
        n += 1

    for f in delays(project, today=today):
        a = f["activity"]
        key = f"delay:project:{project.id}" if f["type"] == "project_delay" else f"delay:{a.id}"
        title = (
            f"Retard global projet · {project.name}"
            if f["type"] == "project_delay"
            else f"Retard activité · {a.name}"
        )
        _upsert_alert(
            project,
            key,
            active_keys,
            title=title,
            category="construction_delay",
            type=f["type"],
            owner_role="pm",
            impact_days=f["delay_days"],
            severity=f["severity"],
            reason=f["reason"],
            recommendation=f["recommendation"],
            payload={
                "activity_id": str(a.id) if a else None,
                "forecast_finish": str(f["forecast"]["forecast_finish"]) if f["forecast"]["forecast_finish"] else None,
                "missing_materials": f["missing_materials"],
            },
        )
        n += 1

    for f in budget_overruns(project, today=today):
        _upsert_alert(
            project,
            f["dedup_key"],
            active_keys,
            title=f["title"],
            category="budget_overrun",
            type="budget_overrun",
            severity=f["severity"],
            owner_role="finance",
            impact_amount=f["impact_amount"],
            reason=f["reason"],
            recommendation=f["recommendation"],
            payload=f["payload"],
        )
        n += 1

    for f in delivery_risks(project, today=today):
        _upsert_alert(
            project,
            f["dedup_key"],
            active_keys,
            title=f["title"],
            category="delivery_risk",
            type="delivery_risk",
            severity=f["severity"],
            owner_role="procurement",
            impact_days=f.get("impact_days"),
            impact_amount=f.get("impact_amount"),
            reason=f["reason"],
            recommendation=f["recommendation"],
            payload=f["payload"],
        )
        n += 1

    for f in supplier_risks(project, today=today):
        sup = f["supplier"]
        _upsert_alert(
            project,
            f"supplier_risk:{project.id}:{sup.id}",
            active_keys,
            title=f"Performance fournisseur critique · {sup.name}",
            category="supplier_risk",
            type="supplier_risk",
            severity=f["severity"],
            owner_role="procurement",
            reason=f["reason"],
            recommendation=f["recommendation"],
            payload={"supplier_id": str(sup.id), **f["scorecard"]},
        )
        n += 1

    # Auto-resolve previously open/acknowledged alerts whose underlying condition is now cleared
    now = timezone.now()
    stale = Alert.objects.filter(
        company=project.company,
        project=project,
        status__in=[Alert.Status.OPEN, Alert.Status.ACK],
    ).exclude(dedup_key__in=active_keys)
    for old_alert in stale:
        old_status = old_alert.status
        old_alert.status = Alert.Status.RESOLVED
        old_alert.resolved_at = now
        old_alert.save(update_fields=["status", "resolved_at", "updated_at"])
        audit(old_alert, "auto_resolved", before={"status": old_status}, after={"status": "resolved"})

    return n

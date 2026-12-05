"""All procurement state transitions. Views stay thin; rules live here."""
from decimal import Decimal
from django.db import transaction
from django.db.models import Sum
from apps.budgets import services as budget
from apps.core.audit import audit
from apps.core.exceptions import DomainError
from apps.inventory import services as stock
from .models import Approval, Delivery, DeliveryLine, InvoiceMatch

PRICE_TOL = Decimal("0.02")   # 2% price tolerance on invoice vs PO


def _need(cond, code, msg=""):
    if not cond:
        raise DomainError(code, msg)


@transaction.atomic
def submit_pr(pr):
    _need(pr.status == "draft", "BAD_STATE", f"PR is {pr.status}")
    _need(pr.items.exists(), "EMPTY", "Request has no items")
    pr.status = "submitted"
    pr.save()
    audit(pr, "submit")


@transaction.atomic
def decide_pr(pr, approve, comment=""):
    _need(pr.status == "submitted", "BAD_STATE")
    pr.status = "approved" if approve else "rejected"
    pr.save()
    Approval.objects.create(
        company_id=pr.company_id,
        subject_type="purchase_request",
        subject_id=pr.id,
        decision=pr.status,
        comment=comment,
    )
    audit(pr, pr.status)


@transaction.atomic
def submit_po(po):
    _need(po.status == "draft", "BAD_STATE")
    _need(po.lines.exists(), "EMPTY")
    _need(po.supplier.status == "approved", "SUPPLIER_NOT_APPROVED")
    po.status = "pending_approval"
    po.save()
    audit(po, "submit")


@transaction.atomic
def approve_po(po, comment=""):
    """Checks: state and budget availability. Commits cost."""
    _need(po.status == "pending_approval", "BAD_STATE")
    total = po.total
    for line in po.lines.select_related("budget_line"):
        amount = line.qty * line.unit_price
        avail = budget.summary(line.budget_line)["available"]
        _need(amount <= avail, "BUDGET_EXCEEDED", f"Line {line.budget_line.code}: need {amount}, available {avail}")
        budget.post(line.budget_line, "committed", amount, "po_line", line.id)
    po.status = "approved"
    po.save()
    Approval.objects.create(
        company_id=po.company_id,
        subject_type="purchase_order",
        subject_id=po.id,
        decision="approved",
        comment=comment,
    )
    audit(po, "approve", after={"total": str(total)})
    from apps.insights.services import trigger_project_analysis
    trigger_project_analysis(po.project_id)


@transaction.atomic
def reject_po(po, comment=""):
    _need(po.status == "pending_approval", "BAD_STATE")
    po.status = "draft"
    po.save()
    Approval.objects.create(
        company_id=po.company_id,
        subject_type="purchase_order",
        subject_id=po.id,
        decision="rejected",
        comment=comment,
    )
    audit(po, "reject")


def accepted_qty(po_line):
    r = po_line.delivery_lines.aggregate(r=Sum("qty_received"), x=Sum("qty_rejected"))
    return (r["r"] or Decimal(0)) - (r["x"] or Decimal(0))


@transaction.atomic
def receive_delivery(po, location, lines, note_no=""):
    """lines = [{po_line: POLine, qty_received, qty_rejected?, reason?}] -> delivery + stock receipts."""
    _need(po.status in ("approved", "sent", "partially_received"), "BAD_STATE", f"PO is {po.status}")
    d = Delivery.objects.create(company_id=po.company_id, po=po, location=location, note_no=note_no)
    for l in lines:
        pl = l["po_line"]
        _need(pl.po_id == po.id, "WRONG_PO")
        rej = Decimal(l.get("qty_rejected", 0))
        rec = Decimal(l["qty_received"])
        DeliveryLine.objects.create(
            company_id=po.company_id,
            delivery=d,
            po_line=pl,
            qty_received=rec,
            qty_rejected=rej,
            reason=l.get("reason", ""),
        )
        if rec - rej > 0:
            stock.post_movement(
                material=pl.material,
                location=location,
                kind="receipt",
                qty=rec - rej,
                unit_cost=pl.unit_price,
                ref_type="delivery",
                ref_id=d.id,
            )
    done = all(accepted_qty(pl) >= pl.qty for pl in po.lines.all())
    po.status = "received" if done else "partially_received"
    po.save()
    audit(d, "receive")
    from apps.insights.services import trigger_project_analysis
    trigger_project_analysis(po.project_id)
    return d


@transaction.atomic
def match_invoice(invoice):
    """3-way match per line. Clean match posts actual cost and releases the commitment."""
    details, status = [], "matched"
    for l in invoice.lines.select_related("po_line"):
        pl = l.po_line
        prior = pl.invoice_lines.exclude(invoice=invoice).aggregate(s=Sum("qty"))["s"] or Decimal(0)
        got = accepted_qty(pl)
        if got == 0:
            s = "no_receipt"
        elif prior + l.qty > got:
            s = "qty_mismatch"
        elif abs(l.unit_price - pl.unit_price) > pl.unit_price * PRICE_TOL:
            s = "price_mismatch"
        else:
            s = "matched"
        details.append({
            "po_line": str(pl.id),
            "status": s,
            "invoiced_qty": str(prior + l.qty),
            "accepted_qty": str(got),
            "price_diff": str(l.unit_price - pl.unit_price),
        })
        if s != "matched" and status == "matched":
            status = s
    m, _ = InvoiceMatch.objects.update_or_create(
        invoice=invoice,
        defaults={"company_id": invoice.company_id, "status": status, "details": details},
    )
    if status == "matched" and invoice.status != "matched":
        for l in invoice.lines.select_related("po_line__budget_line"):
            amt = l.qty * l.unit_price
            bl = l.po_line.budget_line
            budget.post(bl, "actual", amt, "invoice_line", l.id)
            budget.post(bl, "committed", -(l.qty * l.po_line.unit_price), "invoice_line", l.id)
        invoice.status = "matched"
    elif status != "matched":
        invoice.status = "disputed"
    invoice.save()
    audit(invoice, "match", after={"status": status})
    from apps.insights.services import trigger_project_analysis
    for pid in set(invoice.lines.values_list("po_line__po__project_id", flat=True)):
        trigger_project_analysis(pid)
    return m

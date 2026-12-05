from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone
from apps.core.exceptions import DomainError
from .models import StockMovement

OUT = {"issue", "transfer_out"}


def balance(material, location=None, project=None):
    qs = StockMovement.objects.filter(material=material)
    if location:
        qs = qs.filter(location=location)
    if project:
        qs = qs.filter(location__site__project=project)
    return qs.aggregate(s=Sum("qty"))["s"] or Decimal(0)


def post_movement(*, material, location, kind, qty, unit_cost=None, ref_type="", ref_id=None, allow_negative=False):
    """qty is given positive; sign is derived from kind (adjustment keeps its sign)."""
    qty = Decimal(qty)
    signed = -abs(qty) if kind in OUT else (qty if kind == "adjustment" else abs(qty))
    if signed < 0 and not allow_negative and balance(material, location) + signed < 0:
        raise DomainError("NEGATIVE_STOCK", f"Only {balance(material, location)} {material.unit} available")
    return StockMovement.objects.create(
        company_id=material.company_id,
        material=material,
        location=location,
        kind=kind,
        qty=signed,
        unit_cost=unit_cost,
        ref_type=ref_type,
        ref_id=ref_id,
        occurred_at=timezone.now(),
    )

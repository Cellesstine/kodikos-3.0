from decimal import Decimal
from django.db.models import Sum
from .models import CostEntry


def summary(line):
    def total(kind):
        return CostEntry.objects.filter(budget_line=line, kind=kind).aggregate(s=Sum("amount"))["s"] or Decimal(0)
    committed, actual = total("committed"), total("actual")
    return {
        "budget": line.amount,
        "committed": committed,
        "actual": actual,
        "available": line.amount - committed - actual,
    }


def post(line, kind, amount, source_type, source_id):
    return CostEntry.objects.create(
        company_id=line.company_id,
        budget_line=line,
        kind=kind,
        amount=amount,
        source_type=source_type,
        source_id=source_id,
    )

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import NotFound
from rest_framework.permissions import BasePermission


class CompanyAccess(BasePermission):
    """Resolves request.company from X-Company-Id or a default company without authentication."""

    def has_permission(self, request, view):
        from apps.core.models import Company

        cid = request.headers.get("X-Company-Id")
        if cid:
            try:
                company = Company.objects.filter(pk=cid).first()
            except (ValueError, DjangoValidationError):
                company = None
            if not company:
                raise NotFound("Company not found.")
        else:
            company = Company.objects.order_by("created_at", "id").first()
            if company is None:
                company = Company.objects.create(name="Default Company")

        request.company = company
        return True

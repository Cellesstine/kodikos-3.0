from django.db.models import ProtectedError
from rest_framework.response import Response
from rest_framework.views import exception_handler


class DomainError(Exception):
    """Business-rule violation. Raised by services, rendered as HTTP 409."""
    def __init__(self, code, message=""):
        super().__init__(message or code)
        self.code, self.message = code, message or code


def handler(exc, ctx):
    if isinstance(exc, DomainError):
        return Response({"error": {"code": exc.code, "message": exc.message}}, status=409)
    if isinstance(exc, ProtectedError):
        return Response(
            {
                "error": {
                    "code": "PROTECTED_RESOURCE",
                    "message": "This record cannot be deleted because other records depend on it.",
                }
            },
            status=409,
        )
    return exception_handler(exc, ctx)

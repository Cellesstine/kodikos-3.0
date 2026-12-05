"""Tenant base serializer and dynamic serializer helper."""
from rest_framework import serializers
from .models import AuditLog, Company, TenantModel


class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = "__all__"


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = "__all__"
        read_only_fields = ("id", "company", "entity", "entity_id", "action", "before", "after", "created_at", "updated_at")


class TenantSerializer(serializers.ModelSerializer):
    def validate(self, attrs):
        """Reject foreign keys that point at another company's rows."""
        cid = self.context["request"].company.id

        def check(v, key):
            if isinstance(v, TenantModel) and v.company_id != cid:
                raise serializers.ValidationError({key: "Not found in this company."})
            if isinstance(v, dict):
                for k2, v2 in v.items():
                    check(v2, key)
            if isinstance(v, list):
                for v2 in v:
                    check(v2, key)
        for k, v in attrs.items():
            check(v, k)
        return attrs


def serializer_for(model, read_only=()):
    meta = type("Meta", (), {"model": model, "fields": "__all__",
                             "read_only_fields": ("company",) + tuple(read_only)})
    return type(f"{model.__name__}Serializer", (TenantSerializer,), {"Meta": meta})

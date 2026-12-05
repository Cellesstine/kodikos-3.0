from rest_framework import serializers
from apps.core.serializers import TenantSerializer, serializer_for
from . import services
from .models import BudgetLine, CostEntry


class BudgetLineSerializer(TenantSerializer):
    committed = serializers.SerializerMethodField()
    actual = serializers.SerializerMethodField()
    available = serializers.SerializerMethodField()

    class Meta:
        model = BudgetLine
        fields = "__all__"
        read_only_fields = ("company",)

    def _summary(self, obj):
        cache = getattr(obj, "_cached_summary", None)
        if cache is None:
            cache = services.summary(obj)
            obj._cached_summary = cache
        return cache

    def get_committed(self, obj):
        return self._summary(obj)["committed"]

    def get_actual(self, obj):
        return self._summary(obj)["actual"]

    def get_available(self, obj):
        return self._summary(obj)["available"]


CostEntrySerializer = serializer_for(CostEntry)

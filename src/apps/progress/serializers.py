from rest_framework import serializers
from apps.core.serializers import serializer_for
from .models import Activity, ActivityDependency, ActivityMaterial, ProgressUpdate

ActivitySerializer = serializer_for(Activity, read_only=("completed_qty", "status", "blocked_reason"))
ActivityMaterialSerializer = serializer_for(ActivityMaterial)
ActivityDependencySerializer = serializer_for(ActivityDependency)
ProgressUpdateSerializer = serializer_for(ProgressUpdate)


class ProgressIn(serializers.Serializer):
    cum_qty = serializers.DecimalField(max_digits=14, decimal_places=3)
    status = serializers.ChoiceField(choices=Activity.Status.choices)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    blocked_reason = serializers.CharField(required=False, allow_blank=True, default="")

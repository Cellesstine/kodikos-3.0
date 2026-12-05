from rest_framework import serializers
from apps.core.serializers import TenantSerializer, serializer_for
from . import services
from .models import Project, Site


class ProjectSerializer(TenantSerializer):
    code = serializers.CharField(max_length=30, required=False, allow_blank=True)
    budget = serializers.DecimalField(
        max_digits=14, decimal_places=2, required=False, write_only=True, allow_null=True
    )
    health_status = serializers.ChoiceField(
        choices=["on_track", "at_risk", "planning", "completed"],
        required=False,
    )
    status = serializers.ChoiceField(
        choices=["planning", "active", "closed", "on_track", "at_risk", "completed"],
        required=False,
    )

    class Meta:
        model = Project
        fields = "__all__"
        read_only_fields = ("company", "manual_at_risk")

    def validate(self, attrs):
        attrs = super().validate(attrs)
        company = self.context["request"].company
        code = (attrs.get("code") or "").strip()
        if code:
            qs = Project.objects.filter(company=company, code=code)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"code": "A project with this code already exists."})
        return attrs

    def create(self, validated_data):
        company = validated_data.pop("company")
        return services.create_project(company, validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("company", None)
        return services.update_project(instance, validated_data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        metrics = services.compute_project_metrics(instance)
        data.update(metrics)
        return data


class ProjectStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=["on_track", "at_risk", "planning", "completed", "active", "closed"]
    )
    reason = serializers.CharField(required=False, allow_blank=True, default="")


SiteSerializer = serializer_for(Site)

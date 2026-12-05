from rest_framework import serializers
from .models import Alert


class AlertSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    project_wilaya = serializers.CharField(source="project.wilaya", read_only=True)

    class Meta:
        model = Alert
        exclude = ("ai_explanation", "ai_generated_at")
        read_only_fields = ("company",)

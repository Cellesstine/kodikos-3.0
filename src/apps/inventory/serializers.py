from rest_framework import serializers
from apps.core.serializers import serializer_for
from .models import Material, StockLocation, StockMovement

MaterialSerializer = serializer_for(Material)
StockLocationSerializer = serializer_for(StockLocation)
StockMovementSerializer = serializer_for(StockMovement)


class MovementIn(serializers.Serializer):
    material = serializers.PrimaryKeyRelatedField(queryset=Material.objects.all())
    location = serializers.PrimaryKeyRelatedField(queryset=StockLocation.objects.all())
    kind = serializers.ChoiceField(choices=StockMovement.Kind.choices)
    qty = serializers.DecimalField(max_digits=14, decimal_places=3)

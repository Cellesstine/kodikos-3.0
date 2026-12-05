from apps.core.serializers import serializer_for
from .models import Equipment, EquipmentAssignment, EquipmentNeed, Rental, UsageLog

EquipmentSerializer = serializer_for(Equipment)
RentalSerializer = serializer_for(Rental, read_only=("status",))
EquipmentAssignmentSerializer = serializer_for(EquipmentAssignment)
EquipmentNeedSerializer = serializer_for(EquipmentNeed)
UsageLogSerializer = serializer_for(UsageLog)

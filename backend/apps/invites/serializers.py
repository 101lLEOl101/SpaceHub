from rest_framework import serializers

from apps.users.passwords import password_error
from .models import Invite


class InviteInfoSerializer(serializers.ModelSerializer):
    plan = serializers.SerializerMethodField()
    expires_at = serializers.SerializerMethodField()

    class Meta:
        model = Invite
        fields = ("plan", "expires_at")

    def get_plan(self, obj):
        sub = obj.subscriptions.select_related("plan").first()
        return sub.plan.name if sub and sub.plan else ""

    def get_expires_at(self, obj):
        sub = obj.subscriptions.first()
        return sub.expires_at if sub else None


class RegisterWithInviteSerializer(serializers.Serializer):
    token = serializers.CharField()
    username = serializers.CharField(min_length=3, max_length=30)
    password = serializers.CharField(min_length=8, write_only=True)

    def validate_password(self, value):
        err = password_error(value)
        if err:
            raise serializers.ValidationError(err)
        return value

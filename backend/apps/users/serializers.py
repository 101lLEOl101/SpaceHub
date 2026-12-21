from django.conf import settings
from rest_framework import serializers
from .models import User

VALID_PLATFORMS = {"rooms", "quiet", "guests", "exit", "arrival"}


class UserMeSerializer(serializers.ModelSerializer):
    has_password = serializers.SerializerMethodField()
    has_google = serializers.SerializerMethodField()
    telegram_link_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "telegram_id",
            "platforms",
            "date_joined",
            "has_password",
            "has_google",
            "telegram_link_url",
            "is_staff",
        )
        read_only_fields = (
            "id",
            "telegram_id",
            "date_joined",
            "has_password",
            "has_google",
            "telegram_link_url",
            "is_staff",
        )

    def get_has_password(self, obj):
        return obj.has_usable_password()

    def get_has_google(self, obj):
        return bool(obj.google_sub)

    def get_telegram_link_url(self, obj):
        if obj.telegram_id:
            return None
        bot_username = getattr(settings, "BOT_USERNAME", "")
        if not bot_username:
            return None
        return f"https://t.me/{bot_username}?start={obj.link_token}"

    def validate_platforms(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Должен быть списком")
        invalid = set(value) - VALID_PLATFORMS
        if invalid:
            raise serializers.ValidationError(f"Неизвестные категории: {invalid}")
        return value

    def validate_username(self, value):
        if len(value) < 3 or len(value) > 30:
            raise serializers.ValidationError("Длина имени 3–30 символов")
        qs = User.objects.filter(username=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Это имя уже занято")
        return value

    def validate_email(self, value):
        if not value:
            return None
        qs = User.objects.filter(email=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Этот email уже используется")
        return value

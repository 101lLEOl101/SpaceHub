from django.conf import settings
from rest_framework import serializers
from .models import Subscription, MobilePass, CardPass
from .qr import qr_data_url
from .access import pass_status


class LinkedArticleShortSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    slug = serializers.SlugField()


class LinkedVideoShortSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    video_url = serializers.URLField()


class MobilePassSerializer(serializers.ModelSerializer):
    type = serializers.SerializerMethodField()
    name = serializers.SerializerMethodField()
    zone_names = serializers.SerializerMethodField()
    entry_code = serializers.SerializerMethodField()
    qr_code = serializers.SerializerMethodField()
    linked_articles = LinkedArticleShortSerializer(many=True, read_only=True)
    linked_videos = LinkedVideoShortSerializer(many=True, read_only=True)

    class Meta:
        model = MobilePass
        fields = (
            "id", "type", "name", "description", "zone_names",
            "entry_code", "qr_code",
            "linked_articles", "linked_videos",
            "is_active", "created_at",
        )

    def get_type(self, obj) -> str:
        return "mobile"

    def get_name(self, obj) -> str:
        return obj.user_name or obj.admin_name

    def get_zone_names(self, obj):
        return [s.name for s in obj.zones.all()]

    def get_entry_code(self, obj):
        return obj.scan_token if obj.is_active else None

    def get_qr_code(self, obj):
        code = self.get_entry_code(obj)
        return qr_data_url(code) if code else None


class CardPassSerializer(serializers.ModelSerializer):
    type = serializers.SerializerMethodField()
    name = serializers.SerializerMethodField()
    zone_name = serializers.CharField(source="zone.name", default=None, read_only=True)
    linked_articles = LinkedArticleShortSerializer(many=True, read_only=True)
    linked_videos = LinkedVideoShortSerializer(many=True, read_only=True)

    class Meta:
        model = CardPass
        fields = ("id", "type", "name", "description", "zone_name", "card_number",
                  "linked_articles", "linked_videos", "is_active", "created_at")

    def get_type(self, obj):
        return "rfid"

    def get_name(self, obj):
        return obj.user_name or obj.admin_name


class ResidentMobileSerializer(MobilePassSerializer):
    class Meta(MobilePassSerializer.Meta):
        fields = tuple(field for field in MobilePassSerializer.Meta.fields
                       if field not in ("entry_code", "qr_code"))


class ResidentCardSerializer(CardPassSerializer):
    last_four = serializers.SerializerMethodField()

    class Meta(CardPassSerializer.Meta):
        fields = tuple(field for field in CardPassSerializer.Meta.fields
                       if field != "card_number") + ("last_four",)

    def get_last_four(self, obj):
        return obj.card_number[-4:] if obj.card_number else None


class SubscriptionSerializer(serializers.ModelSerializer):
    plan = serializers.SerializerMethodField()
    hours = serializers.IntegerField(source="plan.hours", default=0, read_only=True)
    protocols = serializers.SerializerMethodField()
    used_minutes = serializers.SerializerMethodField()
    available = serializers.SerializerMethodField()
    passes = serializers.SerializerMethodField()

    class Meta:
        model = Subscription
        fields = (
            "id", "name", "plan", "hours", "expires_at", "is_active",
            "protocols", "used_minutes", "available", "passes",
        )

    def _mobile(self, obj):
        return [c for c in obj.mobile_passes.all() if c.is_active]

    def _rfid(self, obj):
        if not settings.RFID_ENABLED:
            return []
        return [c for c in obj.card_passes.all() if c.is_active]

    def get_plan(self, obj):
        return obj.plan.name if obj.plan else None

    def get_protocols(self, obj):
        level = obj.plan.name if obj.plan else None
        out = []
        if self._mobile(obj):
            out.append({"type": "mobile", "level": level})
        if self._rfid(obj):
            out.append({"type": "rfid", "level": level})
        return out

    def get_used_minutes(self, obj):
        return ((self.context.get("usage") or {}).get(obj.id) or {}).get("used_minutes")

    def get_available(self, obj):
        return bool(((self.context.get("usage") or {}).get(obj.id) or {}).get("available"))

    def get_passes(self, obj):
        result = []
        for items, serializer in ((self._mobile(obj), ResidentMobileSerializer),
                                  (self._rfid(obj), ResidentCardSerializer)):
            for cfg in items:
                result.append({**serializer(cfg).data, **pass_status(cfg, self.context)})
        return result

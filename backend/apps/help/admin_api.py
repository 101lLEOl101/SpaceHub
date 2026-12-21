from rest_framework import serializers, viewsets
from rest_framework.generics import RetrieveUpdateAPIView

from core.admin_api import ReorderMixin, StaffStealthMixin  # noqa: F401 — реэкспорт

from .models import (
    InstallConfig,
    InstallIcon,
    InstallProtocol,
    InstallPlatform,
    InstallApp,
    InstallBlock,
    InstallButton,
)


class InstallIconSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallIcon
        fields = ("id", "name", "svg")


class InstallProtocolSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallProtocol
        fields = ("id", "code", "name", "order", "is_active")


class InstallPlatformSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallPlatform
        fields = (
            "id", "protocol", "key", "display_name_ru", "display_name_en",
            "icon", "order", "is_active",
        )


class InstallAppSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallApp
        fields = ("id", "platform", "name", "featured", "icon", "order", "is_active")


class InstallBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallBlock
        fields = (
            "id", "app", "title_ru", "title_en",
            "description_ru", "description_en", "icon", "icon_color", "order",
        )


class InstallButtonSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallButton
        fields = ("id", "block", "text_ru", "text_en", "link", "type", "icon", "order")


class InstallSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = InstallConfig
        fields = (
            "brand_title", "brand_logo_url", "brand_support_url",
            "meta_title", "meta_description", "locales", "updated_at",
        )
        read_only_fields = ("updated_at",)


class InstallIconViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    queryset = InstallIcon.objects.all()
    serializer_class = InstallIconSerializer


class InstallProtocolViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    queryset = InstallProtocol.objects.all()
    serializer_class = InstallProtocolSerializer


class InstallPlatformViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = InstallPlatformSerializer

    def get_queryset(self):
        qs = InstallPlatform.objects.all()
        protocol = self.request.query_params.get("protocol")
        if protocol:
            qs = qs.filter(protocol_id=protocol)
        return qs


class InstallAppViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = InstallAppSerializer

    def get_queryset(self):
        qs = InstallApp.objects.all()
        platform = self.request.query_params.get("platform")
        if platform:
            qs = qs.filter(platform_id=platform)
        return qs


class InstallBlockViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = InstallBlockSerializer

    def get_queryset(self):
        qs = InstallBlock.objects.all()
        app = self.request.query_params.get("app")
        if app:
            qs = qs.filter(app_id=app)
        return qs


class InstallButtonViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = InstallButtonSerializer

    def get_queryset(self):
        qs = InstallButton.objects.all()
        block = self.request.query_params.get("block")
        if block:
            qs = qs.filter(block_id=block)
        return qs


class InstallSettingsView(StaffStealthMixin, RetrieveUpdateAPIView):
    serializer_class = InstallSettingsSerializer

    def get_object(self):
        return InstallConfig.get_solo()

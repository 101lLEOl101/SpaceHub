import hmac
import re

from django.conf import settings
from django.http import Http404
from rest_framework import serializers, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.admin_api import StaffStealthMixin
from core.bot_auth import parse_telegram_id, require_bot_secret

from .models import HealthCheck, Terminal
from .services import (
    ReportError,
    bot_staff_status,
    build_status,
    ingest_report,
    monitor_config,
    user_locations,
)


def _check_monitor_token(request) -> None:
    token = getattr(settings, "MONITOR_TOKEN", "")
    auth = request.headers.get("Authorization", "")
    given = auth[7:] if auth.startswith("Bearer ") else ""
    if not token or not hmac.compare_digest(given.encode(), token.encode()):
        raise Http404


class _MonitorTokenView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []
    throttle_classes: list = []

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        _check_monitor_token(request)


class MonitorReportView(_MonitorTokenView):
    def post(self, request):
        try:
            result = ingest_report(request.data)
        except ReportError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class MonitorConfigView(_MonitorTokenView):
    def get(self, request):
        return Response(monitor_config())


class MyLocationsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(user_locations(request.user))


class BotMonitoringView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def post(self, request):
        err = require_bot_secret(request)
        if err is not None:
            return err
        tg_id = parse_telegram_id(request.data.get("telegram_id"))
        if tg_id is None:
            return Response({"error": "missing_telegram_id"}, status=status.HTTP_400_BAD_REQUEST)
        from django.contrib.auth import get_user_model
        user = get_user_model().objects.filter(telegram_id=tg_id, is_active=True).first()
        if user is None:
            return Response({"error": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        if user.is_staff:
            return Response({"role": "staff", "status": bot_staff_status()})
        return Response({"role": "user", **user_locations(user)})


class AdminMonitoringStatusView(StaffStealthMixin, APIView):
    def get(self, request):
        return Response(build_status())


class AdminTerminalSerializer(serializers.ModelSerializer):
    kind = serializers.ChoiceField(choices=["QR", "RFID", "QR + RFID"], required=False, allow_blank=True)

    class Meta:
        model = Terminal
        fields = ("id", "address", "lane", "placement", "nodes", "remarks", "in_panel", "unprobeable",
                  "name", "probe_from", "is_monitored", "kind", "provider", "note", "is_hidden")
        read_only_fields = ("address", "lane", "placement", "nodes", "remarks", "in_panel", "unprobeable")

    def validate_name(self, v):
        return v.strip()


class AdminTerminalViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    queryset = Terminal.objects.all()
    serializer_class = AdminTerminalSerializer

    http_method_names = ["get", "patch", "delete"]

    def _changed(self):
        from apps.realtime.events import notify
        notify("monitoring")

    def perform_update(self, serializer):
        serializer.save()
        self._changed()

    def perform_destroy(self, instance):
        HealthCheck.objects.filter(target_type="terminal", target_name=instance.key).delete()
        instance.delete()
        self._changed()

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("manage/terminals", views.AdminTerminalViewSet, basename="manage-terminal")

urlpatterns = [
    path("config/", views.MonitorConfigView.as_view(), name="monitoring-config"),
    path("locations/", views.MyLocationsView.as_view(), name="monitoring-locations"),
    path("bot/", views.BotMonitoringView.as_view(), name="monitoring-bot"),
    path("report/", views.MonitorReportView.as_view(), name="monitoring-report"),
    path("manage/status/", views.AdminMonitoringStatusView.as_view(), name="manage-monitoring"),
    path("", include(router.urls)),
]

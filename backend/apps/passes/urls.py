from django.urls import path
from rest_framework.routers import SimpleRouter

from . import admin_api
from .views import BotSummaryView, PassQRView
from .webhooks import EventView, SimulatorView
router = SimpleRouter()
router.register("manage/zones", admin_api.AdminZoneViewSet, basename="manage-zone")
router.register("manage/plans", admin_api.AdminPlanViewSet, basename="manage-plan")
router.register(
    "manage/subscriptions",
    admin_api.AdminSubscriptionViewSet,
    basename="manage-subscription",
)

urlpatterns = [
    path("bot/", BotSummaryView.as_view()),
    path("mobile/<int:pk>/qr/", PassQRView.as_view()),
    path("events/", EventView.as_view()),
    path("manage/simulator/", SimulatorView.as_view()),
    path("manage/overview/", admin_api.AdminOverviewView.as_view(), name="manage-overview"),
    path("manage/passes/", admin_api.AdminPassesView.as_view(), name="manage-passes"),
    path(
        "manage/passes/bulk/",
        admin_api.AdminPassesBulkView.as_view(),
        name="manage-passes-bulk",
    ),
    path(
        "manage/acs/",
        admin_api.AdminAccessControlView.as_view(),
        name="manage-acs",
    ),
    path(
        "manage/acs/sync/",
        admin_api.AdminAccessControlSyncView.as_view(),
        name="manage-acs-sync",
    ),
    path(
        "manage/passes/<str:kind>/<int:pk>/",
        admin_api.AdminConfigDetailView.as_view(),
        name="manage-config-detail",
    ),
] + router.urls

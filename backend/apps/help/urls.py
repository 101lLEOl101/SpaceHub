from django.urls import path
from rest_framework.routers import DefaultRouter

from . import admin_api
from .views import (
    HelpVideoListView,
    HelpArticleListView,
    HelpArticleDetailView,
    InstallConfigView,
)

router = DefaultRouter()
router.register("manage/icons", admin_api.InstallIconViewSet, basename="install-icon")
router.register("manage/protocols", admin_api.InstallProtocolViewSet, basename="install-protocol")
router.register("manage/platforms", admin_api.InstallPlatformViewSet, basename="install-platform")
router.register("manage/apps", admin_api.InstallAppViewSet, basename="install-app")
router.register("manage/blocks", admin_api.InstallBlockViewSet, basename="install-block")
router.register("manage/buttons", admin_api.InstallButtonViewSet, basename="install-button")

urlpatterns = [
    path("videos/", HelpVideoListView.as_view(), name="help-videos"),
    path("install-config/", InstallConfigView.as_view(), name="install-config"),
    path("manage/settings/", admin_api.InstallSettingsView.as_view(), name="install-settings"),
    path("articles/", HelpArticleListView.as_view(), name="help-articles"),
    path("articles/<slug:slug>/", HelpArticleDetailView.as_view(), name="help-article-detail"),
] + router.urls

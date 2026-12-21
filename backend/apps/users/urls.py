from django.urls import path
from rest_framework.routers import SimpleRouter

from . import admin_api
from .views import (
    MeView,
    ChangePasswordView,
    ChangePasswordByGoogleView,
    ResetPasswordByGoogleView,
    WebRequestTelegramResetView,
    LinkTelegramView,
    UnlinkTelegramView,
    LinkGoogleView,
    UnlinkGoogleView,
    BotUserStatusView,
    BotInitPasswordResetView,
    BotInitLoginView,
    SetPasswordByTokenView,
)

router = SimpleRouter()
router.register("manage/users", admin_api.AdminUserViewSet, basename="manage-user")

urlpatterns = [
    path("me/", MeView.as_view(), name="user-me"),
    path("me/change-password/", ChangePasswordView.as_view(), name="change-password"),
    path(
        "me/change-password-by-google/",
        ChangePasswordByGoogleView.as_view(),
        name="change-password-by-google",
    ),
    path(
        "me/request-telegram-reset/",
        WebRequestTelegramResetView.as_view(),
        name="web-request-telegram-reset",
    ),
    path(
        "reset-password-by-google/",
        ResetPasswordByGoogleView.as_view(),
        name="reset-password-by-google",
    ),
    path("link-telegram/", LinkTelegramView.as_view(), name="link-telegram"),
    path("unlink-telegram/", UnlinkTelegramView.as_view(), name="unlink-telegram"),
    path("link-google/", LinkGoogleView.as_view(), name="link-google"),
    path("unlink-google/", UnlinkGoogleView.as_view(), name="unlink-google"),
    path(
        "bot-user-status/",
        BotUserStatusView.as_view(),
        name="bot-user-status",
    ),
    path(
        "bot-init-password-reset/",
        BotInitPasswordResetView.as_view(),
        name="bot-init-password-reset",
    ),
    path(
        "bot-init-login/",
        BotInitLoginView.as_view(),
        name="bot-init-login",
    ),
    path(
        "set-password-by-token/",
        SetPasswordByTokenView.as_view(),
        name="set-password-by-token",
    ),
] + router.urls

import os

from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from rest_framework_simplejwt.views import TokenRefreshView

from apps.passes.views import SubscriptionsView, SubscriptionsUsageView
from apps.users.views import (
    GoogleLoginView,
    LogoutView,
    TelegramInitDataLoginView,
    TelegramTokenLoginView,
    TokenObtainPairWithTelegramHintView,
)
ADMIN_URL = os.environ.get("ADMIN_URL", "admin").strip("/") + "/"

admin.site.site_header = "SpaceHub"
admin.site.site_title = "SpaceHub"

urlpatterns = [
    path(ADMIN_URL, admin.site.urls),
    path(
        "api/auth/token/",
        TokenObtainPairWithTelegramHintView.as_view(),
        name="token_obtain",
    ),
    path("api/auth/token/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("api/auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("api/auth/google/", GoogleLoginView.as_view(), name="auth-google"),
    path(
        "api/auth/telegram-token/",
        TelegramTokenLoginView.as_view(),
        name="auth-telegram-token",
    ),
    path(
        "api/auth/telegram-init/",
        TelegramInitDataLoginView.as_view(),
        name="auth-telegram-init",
    ),
    path("api/subscriptions/", SubscriptionsView.as_view()),
    path("api/subscriptions/usage/", SubscriptionsUsageView.as_view()),
    path("api/passes/", include("apps.passes.urls")),
    path("api/monitoring/", include("apps.monitoring.urls")),
    path("api/users/", include("apps.users.urls")),
    path("api/help/", include("apps.help.urls")),
    path("api/invites/", include("apps.invites.urls")),
    path("api/news/", include("apps.news.urls")),
    path("api/realtime/", include("apps.realtime.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

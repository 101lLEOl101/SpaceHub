from django.urls import path
from rest_framework.routers import SimpleRouter

from . import admin_api
from .views import (
    InviteInfoView,
    RegisterWithInviteView,
    BotRegisterWithInviteView,
    GoogleRegisterWithInviteView,
)

router = SimpleRouter()
router.register("manage/invites", admin_api.AdminInviteViewSet, basename="manage-invite")


urlpatterns = router.urls + [
    path("<str:token>/info/", InviteInfoView.as_view(), name="invite-info"),
    path("register/", RegisterWithInviteView.as_view(), name="invite-register"),
    path("bot-register/", BotRegisterWithInviteView.as_view(), name="invite-bot-register"),
    path("google-register/", GoogleRegisterWithInviteView.as_view(), name="invite-google-register"),
]

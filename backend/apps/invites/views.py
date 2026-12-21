import re

from django.db import IntegrityError, transaction
from django.db.models import F
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from rest_framework.throttling import ScopedRateThrottle
from rest_framework import status
from apps.users.models import User
from apps.users.google_auth import verify_google_id_token, GoogleTokenError
from apps.users.jwt import jwt_response_data
from core.bot_auth import parse_telegram_id, require_bot_secret
from .models import Invite
from .serializers import InviteInfoSerializer, RegisterWithInviteSerializer


_BAD_USERNAME_CHARS = re.compile(r"[^A-Za-z0-9_]")


def _derive_unique_username(base: str) -> str:
    cleaned = re.sub(r"[^\w.@+\-]", "_", base)[:25] or "user"
    username = cleaned
    counter = 1
    while User.objects.filter(username=username).exists():
        username = f"{cleaned}_{counter}"
        counter += 1
    return username


def _copy_admin_label(invite: Invite, user: User) -> None:
    label = (invite.recipient_label or "").strip()
    if label and not user.admin_label:
        user.admin_label = label
        user.save(update_fields=["admin_label"])


def _lock_invite(token: str):
    try:
        invite = Invite.objects.select_for_update().get(token=token)
    except Invite.DoesNotExist:
        return None, "invalid_token"
    if not invite.is_usable:
        return None, "invite_exhausted"
    return invite, None


def _finalize_invite(invite: Invite, user: User) -> None:
    _attach_invite_resources(invite, user)
    Invite.objects.filter(pk=invite.pk).update(times_used=F("times_used") + 1)
    invite.used_by.add(user)


def _attach_invite_resources(invite: Invite, user: User) -> None:
    from apps.passes.services import grant_full_subscription

    if invite.subscriptions.filter(user__isnull=True).update(user=user):
        return
    if not invite.times_used or invite.subscriptions.filter(user=user).exists():
        return
    template = invite.subscriptions.select_related("plan").order_by("id").first()
    if template and template.plan and template.is_active:
        grant_full_subscription(user, template.plan, invite=invite, expires_at=template.expires_at)


class InviteInfoView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, token):
        try:
            invite = Invite.objects.get(token=token)
        except Invite.DoesNotExist:
            return Response({"error": "invalid_token"}, status=status.HTTP_404_NOT_FOUND)
        if not invite.is_usable:
            return Response({"error": "invite_exhausted"}, status=status.HTTP_410_GONE)
        return Response(InviteInfoSerializer(invite).data)


class RegisterWithInviteView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "register"

    def post(self, request):
        ser = RegisterWithInviteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        token = ser.validated_data["token"]
        username = ser.validated_data["username"]
        password = ser.validated_data["password"]

        if User.objects.filter(username=username).exists():
            return Response({"error": "username_taken"}, status=status.HTTP_409_CONFLICT)

        with transaction.atomic():
            invite, err = _lock_invite(token)
            if err == "invalid_token":
                return Response({"error": err}, status=status.HTTP_404_NOT_FOUND)
            if err:
                return Response({"error": err}, status=status.HTTP_410_GONE)
            user = User.objects.create_user(username=username, password=password)
            _copy_admin_label(invite, user)
            _finalize_invite(invite, user)

        return Response(jwt_response_data(user), status=status.HTTP_201_CREATED)


class BotRegisterWithInviteView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        err = require_bot_secret(request)
        if err is not None:
            return err

        token = request.data.get("token", "")
        telegram_id = parse_telegram_id(request.data.get("telegram_id"))
        tg_username = _BAD_USERNAME_CHARS.sub("", str(request.data.get("tg_username") or ""))[:32]

        if not token or telegram_id is None:
            return Response(
                {"error": "token and telegram_id required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            invite, err = _lock_invite(token)
            if err == "invalid_token":
                return Response({"error": err}, status=status.HTTP_404_NOT_FOUND)
            if err:
                return Response({"error": err}, status=status.HTTP_410_GONE)


            existing = User.objects.filter(telegram_id=telegram_id).first()
            if existing:
                _finalize_invite(invite, existing)
                return Response({"ok": True, "username": existing.username, "existing": True})


            base = tg_username if len(tg_username) >= 3 else f"tg_{telegram_id}"
            username = base
            counter = 1
            while True:
                while User.objects.filter(username=username).exists():
                    username = f"{base}_{counter}"
                    counter += 1
                try:
                    with transaction.atomic():
                        user = User.objects.create_user(
                            username=username, telegram_id=telegram_id,
                        )
                    break
                except IntegrityError:
                    if User.objects.filter(telegram_id=telegram_id).exists():
                        return Response(
                            {"error": "telegram_already_used"},
                            status=status.HTTP_409_CONFLICT,
                        )
                    username = f"{base}_{counter}"
                    counter += 1
            _copy_admin_label(invite, user)
            _finalize_invite(invite, user)

        return Response({
            "ok": True,
            "username": user.username,
            "created": True,
        }, status=status.HTTP_201_CREATED)


class GoogleRegisterWithInviteView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "register"

    def post(self, request):
        token = request.data.get("token", "")
        try:
            info = verify_google_id_token(request.data.get("id_token", ""))
        except GoogleTokenError as e:
            return Response({"error": e.code}, status=status.HTTP_400_BAD_REQUEST)

        sub = info["sub"]
        email = info["email"]

        if User.objects.filter(google_sub=sub).exists():
            return Response({"error": "already_registered"}, status=status.HTTP_409_CONFLICT)
        if User.objects.filter(email=email).exists():
            return Response({"error": "email_already_used"}, status=status.HTTP_409_CONFLICT)

        username = _derive_unique_username(email.split("@", 1)[0])

        with transaction.atomic():
            invite, err = _lock_invite(token)
            if err == "invalid_token":
                return Response({"error": err}, status=status.HTTP_404_NOT_FOUND)
            if err:
                return Response({"error": err}, status=status.HTTP_410_GONE)
            user = User.objects.create_user(username=username, email=email)
            user.google_sub = sub
            user.save(update_fields=["google_sub"])
            _copy_admin_label(invite, user)
            _finalize_invite(invite, user)

        return Response(jwt_response_data(user), status=status.HTTP_201_CREATED)

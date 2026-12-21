from django.db.models import Q
from rest_framework.permissions import AllowAny, IsAuthenticated
from apps.users.models import User
from core.bot_auth import parse_telegram_id, require_bot_secret
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from .access import resident_access, resident_accounts, sites_for
from .models import ControllerAccount, MobilePass, Subscription
from .qr import qr_data_url
from .serializers import SubscriptionSerializer
from .services import subscription_usage

def _user_subscriptions_qs(user) -> list:
    return list(
        Subscription.objects.filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()), user=user, is_active=True)
        .select_related("plan")
        .prefetch_related(
            "mobile_passes__zones",
            "mobile_passes__linked_articles",
            "mobile_passes__linked_videos",
            "card_passes__zone",
            "card_passes__linked_articles",
            "card_passes__linked_videos",
        )
    )


def _serialize_user_subscriptions(user, request, *, with_usage: bool = False) -> list:
    subs = _user_subscriptions_qs(user)
    ctx = {"request": request, **resident_access(subs)}
    if with_usage:
        ctx["usage"] = subscription_usage(subs)
    return SubscriptionSerializer(subs, many=True, context=ctx).data


class SubscriptionsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_serialize_user_subscriptions(request.user, request, with_usage=True))


class PassQRView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        cfg = get_object_or_404(
            MobilePass.objects.select_related("subscription__plan"),
            Q(subscription__expires_at__isnull=True) | Q(subscription__expires_at__gt=timezone.now()),
            pk=pk, subscription__user=request.user, subscription__is_active=True, is_active=True,
        )
        row = get_object_or_404(ControllerAccount, name=cfg.admin_name, kind="mobile")
        if not row.entered_at:
            if not row.enabled or not sites_for(cfg, row):
                return Response({"detail": "Пропуск отключён."}, status=403)
            sub = cfg.subscription
            if sub.plan and sub.plan.hours:
                rows = resident_accounts([sub]).values()
                if sum(r.minutes + r.elapsed for r in rows) >= sub.plan.hours * 60:
                    return Response({"detail": "Лимит часов исчерпан."}, status=403)
        return Response({"qr_code": qr_data_url(cfg.scan_token)}, headers={"Cache-Control": "no-store"})


class SubscriptionsUsageView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        subs = _user_subscriptions_qs(request.user)
        return Response(subscription_usage(subs))


class BotSummaryView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        error = require_bot_secret(request)
        if error is not None:
            return error
        tg_id = parse_telegram_id(request.data.get("telegram_id"))
        if not tg_id:
            return Response(status=400)
        user = User.objects.filter(telegram_id=tg_id, is_active=True).first()
        if not user:
            return Response(status=404)
        subs = _user_subscriptions_qs(user)
        usage = subscription_usage(subs)
        return Response([{
            "name": s.plan.name if s.plan else s.name,
            "hours": s.plan.hours if s.plan else 0,
            "expiry": timezone.localdate(s.expires_at).strftime("%d.%m.%Y") if s.expires_at else None,
            "used": usage[s.id]["used_minutes"] if usage[s.id]["available"] else None,
        } for s in subs])

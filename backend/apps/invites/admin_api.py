import re
import secrets

from django.db.models import F, Q
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from core.admin_api import (
    AdminPagination,
    StaffStealthMixin,
    ordering_field,
    parse_bulk,
    run_bulk,
)

from apps.passes.adapters import PanelError
from apps.passes.admin_api import AdminSubscriptionDetailSerializer
from apps.passes.models import Plan, MobilePass, CardPass
from apps.passes.services import (
    PassServiceError,
    check_plan_panels,
    grant_full_subscription,
)

from .models import Invite


_LABEL_RE = re.compile(r"^[a-zA-Z0-9_-]{3,36}$")

_ADJECTIVES = (
    "amber", "brave", "calm", "clever", "cosmic", "fancy", "gentle",
    "lucky", "mellow", "noble", "quiet", "rapid", "shiny", "swift",
    "vivid", "witty",
)
_ANIMALS = (
    "fox", "lynx", "owl", "wolf", "hawk", "otter", "panda", "tiger",
    "raven", "koala", "gecko", "bison", "heron", "moose", "viper", "crane",
)


def _label_taken(label: str) -> bool:
    return (
        Invite.objects.filter(recipient_label__iexact=label).exists()
        or MobilePass.objects.filter(admin_name__iexact=label).exists()
        or CardPass.objects.filter(admin_name__iexact=label).exists()
    )


def _random_recipient_label() -> str:
    for _ in range(30):
        label = (
            f"{secrets.choice(_ADJECTIVES)}-{secrets.choice(_ANIMALS)}"
            f"-{secrets.randbelow(90) + 10}"
        )
        if _LABEL_RE.fullmatch(label) and not _label_taken(label):
            return label
    while True:
        label = f"guest-{secrets.token_hex(4)}"
        if not _label_taken(label):
            return label


def _sub_brief(sub) -> dict:
    return {
        "id": sub.id,
        "name": sub.name,
        "plan": sub.plan.name if sub.plan else None,
        "user": sub.user.username if sub.user else None,
        "mobile_count": sum(c.is_active for c in sub.mobile_passes.all()),
        "card_count": sum(c.is_active for c in sub.card_passes.all()),
    }


class AdminInviteSerializer(serializers.ModelSerializer):
    used_by = serializers.SerializerMethodField()
    is_usable = serializers.BooleanField(read_only=True)
    subscriptions = serializers.SerializerMethodField()

    def get_used_by(self, obj):
        return [{"id": u.id, "username": u.username} for u in obj.used_by.all()]

    class Meta:
        model = Invite
        fields = (
            "id", "token", "recipient_label", "max_uses", "times_used",
            "used_by", "is_active", "is_usable", "created_at", "subscriptions",
        )
        read_only_fields = ("token", "times_used", "created_at")

    def get_subscriptions(self, obj):
        return [_sub_brief(s) for s in obj.subscriptions.all()]


class AdminInviteDetailSerializer(AdminInviteSerializer):
    subscriptions = AdminSubscriptionDetailSerializer(many=True, read_only=True)


class AdminInviteViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    serializer_class = AdminInviteSerializer
    pagination_class = AdminPagination
    http_method_names = ["get", "post", "patch", "delete"]

    def get_serializer_class(self):
        if self.action == "retrieve":
            return AdminInviteDetailSerializer
        return AdminInviteSerializer

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        parsed = parse_bulk(request, {"enable", "disable", "delete"})
        if isinstance(parsed, Response):
            return parsed
        act, ids, _ = parsed

        def fn(inv):
            if act == "delete":
                inv.delete()
            elif inv.is_active != (act == "enable"):
                inv.is_active = act == "enable"
                inv.save(update_fields=["is_active"])

        return run_bulk(Invite.objects.filter(pk__in=ids), ids, fn,
                        label=lambda i: i.recipient_label or i.token)

    def get_queryset(self):
        qs = Invite.objects.all().prefetch_related(
            "used_by", "subscriptions", "subscriptions__plan",
            "subscriptions__user", "subscriptions__mobile_passes", "subscriptions__card_passes",
        )
        if self.action == "retrieve":
            qs = qs.prefetch_related(
                "subscriptions__invite",
                "subscriptions__mobile_passes__zones",
                "subscriptions__mobile_passes__linked_articles",
                "subscriptions__mobile_passes__linked_videos",
                "subscriptions__card_passes",
                "subscriptions__card_passes__zone",
                "subscriptions__card_passes__linked_articles",
                "subscriptions__card_passes__linked_videos",
            )
        p = self.request.query_params
        search = (p.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(recipient_label__icontains=search) | Q(token__icontains=search)
            )

        if (token := (p.get("token") or "").strip()):
            qs = qs.filter(token__icontains=token)
        if (label := (p.get("label") or "").strip()):
            qs = qs.filter(recipient_label__icontains=label)
        inv_status = p.get("status")

        usable_q = Q(is_active=True) & (
            Q(max_uses=0) | Q(times_used__lt=F("max_uses"))
        )
        if inv_status == "open":
            qs = qs.filter(usable_q)
        elif inv_status == "used":
            qs = qs.filter(times_used__gt=0)
        elif inv_status == "revoked":
            qs = qs.filter(~usable_q, times_used=0)
        return qs.order_by(ordering_field(
            p.get("ordering"),
            {"created": "created_at", "uses": "times_used"},
            default="-created_at",
        ))

    def create(self, request, *args, **kwargs):
        plan = None
        if request.data.get("plan"):
            try:
                plan = Plan.objects.get(pk=request.data["plan"])
            except (Plan.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"detail": "Тариф не найден."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        expires_at = None
        if request.data.get("expires_at"):
            expires_at = serializers.DateTimeField().run_validation(
                request.data["expires_at"]
            )


        acs_adapter = rfid_adapter = None
        if plan is not None:
            try:
                acs_adapter, rfid_adapter = check_plan_panels(plan)
            except (PassServiceError, PanelError) as e:
                return Response(
                    {"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY,
                )


        recipient_label = (request.data.get("recipient_label") or "").strip()
        if not recipient_label:
            recipient_label = _random_recipient_label()

        invite = Invite.objects.create(
            recipient_label=recipient_label,
            max_uses=serializers.IntegerField(min_value=0).run_validation(request.data.get("max_uses", 1)),
        )

        created_sub = None
        if plan is not None:
            try:
                created_sub = grant_full_subscription(
                    None, plan,
                    name=invite.recipient_label,
                    expires_at=expires_at,
                    invite=invite,
                    acs_adapter=acs_adapter,
                    rfid_adapter=rfid_adapter,
                )
            except (PassServiceError, PanelError) as e:
                invite.delete()
                return Response(
                    {"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY,
                )

        data = AdminInviteSerializer(
            Invite.objects.prefetch_related(
                "subscriptions__mobile_passes", "subscriptions__card_passes", "subscriptions__plan",
            ).get(pk=invite.pk)
        ).data
        data["created_subscription"] = _sub_brief(created_sub) if created_sub else None
        return Response(data, status=status.HTTP_201_CREATED)

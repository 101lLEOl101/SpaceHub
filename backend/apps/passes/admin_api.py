from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from core.admin_api import (
    AdminPagination,
    BulkError,
    ReorderMixin,
    StaffStealthMixin,
    ordering_field,
    parse_bulk,
    run_bulk,
)

from .adapters import PanelError
from .models import Plan, Zone, Subscription, MobilePass, CardPass
from .serializers import MobilePassSerializer, CardPassSerializer
from .services import (
    PassServiceError,
    change_subscription_group,
    check_plan_panels,
    grant_full_subscription,
    invalidate_acs_reconcile,
    acs_reconcile,
    reset_subscription_usage,
    resume_subscription,
    revoke_full_subscription,
    revoke_acs_subscription,
    revoke_card_pass,
    set_config_active,
    subscription_usage,
    suspend_subscription,
    sync_acs_users,
    sync_carddesk_cards,
)

User = get_user_model()


class AdminZoneSerializer(serializers.ModelSerializer):
    subscription_count = serializers.SerializerMethodField()

    class Meta:
        model = Zone
        fields = (
            "id", "name", "site", "description", "panel_type", "external_code",
            "is_active", "subscription_count",
        )

    def validate(self, attrs):
        kind = attrs.get("panel_type", getattr(self.instance, "panel_type", None))
        if kind == Zone.PanelType.ACS:
            code = attrs.get("external_code", getattr(self.instance, "external_code", ""))
            others = Zone.objects.filter(panel_type=kind).exclude(pk=getattr(self.instance, "pk", None))
            if not code or any(z.external_code == code for z in others):
                raise serializers.ValidationError("Укажите уникальный код группы СКУД.")
        return attrs

    def get_subscription_count(self, obj) -> int:
        return (self.context.get("sub_counts") or {}).get(obj.id, 0)


def _zone_subscription_counts(zones) -> dict[int, int]:
    ids = [s.id for s in zones]
    counts: dict[int, int] = dict.fromkeys(ids, 0)
    mobile = (
        Zone.objects.filter(id__in=ids)
        .annotate(n=Count(
            "mobile_passes__subscription",
            filter=Q(mobile_passes__subscription__isnull=False),
            distinct=True,
        ))
        .values_list("id", "n")
    )
    rfid = (
        Zone.objects.filter(id__in=ids)
        .annotate(n=Count(
            "card_passes__subscription",
            filter=Q(card_passes__subscription__isnull=False),
            distinct=True,
        ))
        .values_list("id", "n")
    )


    for sid, n in mobile:
        counts[sid] += n
    for sid, n in rfid:
        counts[sid] += n
    return counts


class AdminZoneViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    queryset = Zone.objects.all().order_by("name")
    serializer_class = AdminZoneSerializer

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if getattr(self, "_sub_counts", None) is not None:
            ctx["sub_counts"] = self._sub_counts
        return ctx

    def list(self, request, *args, **kwargs):
        zones = list(self.filter_queryset(self.get_queryset()))
        self._sub_counts = _zone_subscription_counts(zones)
        serializer = self.get_serializer(zones, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=["post"], url_path="sync-acs")
    def sync_acs(self, request):
        try:
            result = sync_acs_users()
        except PanelError as e:
            return Response(
                {"detail": f"AccessControl error: {e}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        invalidate_acs_reconcile()
        return Response(result)

    @action(detail=False, methods=["post"], url_path="sync-carddesk")
    def sync_carddesk(self, request):
        zones = list(Zone.objects.filter(
            panel_type=Zone.PanelType.CARD_DESK, is_active=True,
        ))
        if not zones:
            return Response(
                {"detail": "Нет активных card-desk зон в БД."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        reports = []
        errors = []
        for srv in zones:
            try:
                result = sync_carddesk_cards(srv)
            except (PassServiceError, PanelError) as e:
                errors.append(f"{srv.name}: {e}")
                continue
            reports.append({"zone": srv.name, **result})
        if errors and not reports:
            return Response(
                {"detail": "; ".join(errors)},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response({"reports": reports, "errors": errors})


class AdminPlanSerializer(serializers.ModelSerializer):
    zones = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Zone.objects.all(), required=False,
    )
    zone_details = serializers.SerializerMethodField()
    subscription_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Plan
        fields = (
            "id", "name", "description", "hours", "zones", "zone_details",
            "is_active", "order", "subscription_count",
        )

    def get_zone_details(self, obj):
        return [
            {"id": s.id, "name": s.name, "panel_type": s.panel_type,
             "is_active": s.is_active}
            for s in obj.zones.all()
        ]


class AdminPlanViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = AdminPlanSerializer

    def get_queryset(self):
        return (
            Plan.objects.all()
            .prefetch_related("zones")
            .annotate(subscription_count=Count("subscriptions", distinct=True))
            .order_by("order", "name", "pk")
        )


class AdminSubscriptionListSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    plan = serializers.SerializerMethodField()
    invite_token = serializers.CharField(
        source="invite.token", default=None, read_only=True,
    )
    invite = serializers.SerializerMethodField()
    protocols = serializers.SerializerMethodField()

    class Meta:
        model = Subscription
        fields = (
            "id", "name", "user", "plan", "invite_token", "invite",
            "protocols", "expires_at", "is_active", "created_at",
        )

    def get_invite(self, obj):
        if not obj.invite:
            return None
        return {
            "id": obj.invite.id,
            "token": obj.invite.token,
            "recipient_label": obj.invite.recipient_label,
        }

    def get_user(self, obj):
        if not obj.user:
            return None
        return {
            "id": obj.user.id,
            "username": obj.user.username,
            "admin_label": obj.user.admin_label,
        }

    def get_plan(self, obj):
        if not obj.plan:
            return None
        return {"id": obj.plan.id, "name": obj.plan.name}

    def get_protocols(self, obj):
        out = []
        if any(c.is_active for c in obj.mobile_passes.all()):
            out.append("mobile")
        if any(c.is_active for c in obj.card_passes.all()):
            out.append("rfid")
        return out


class AdminSubscriptionDetailSerializer(AdminSubscriptionListSerializer):
    mobile_passes = MobilePassSerializer(many=True, read_only=True)
    card_passes = CardPassSerializer(many=True, read_only=True)
    panel_usernames = serializers.SerializerMethodField()

    class Meta(AdminSubscriptionListSerializer.Meta):
        fields = AdminSubscriptionListSerializer.Meta.fields + (
            "mobile_passes", "card_passes", "panel_usernames",
        )

    def get_panel_usernames(self, obj) -> list[str]:
        return [c.admin_name for c in obj.mobile_passes.all() if c.admin_name]


class AdminSubscriptionViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    pagination_class = AdminPagination
    http_method_names = ["get", "post", "patch", "delete"]

    def get_serializer_class(self):
        if self.action in ("retrieve",):
            return AdminSubscriptionDetailSerializer
        return AdminSubscriptionListSerializer

    def get_queryset(self):
        qs = (
            Subscription.objects.all()
            .select_related("user", "plan", "invite")
            .prefetch_related(
                "mobile_passes", "mobile_passes__zones",
                "mobile_passes__linked_articles", "mobile_passes__linked_videos",
                "card_passes", "card_passes__zone",
                "card_passes__linked_articles", "card_passes__linked_videos",
            )
            .order_by("-created_at")
        )
        p = self.request.query_params
        search = (p.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__admin_label__icontains=search)
            )
        if p.get("active"):
            qs = qs.filter(is_active=True)
        if p.get("expiring"):
            qs = qs.filter(
                is_active=True,
                expires_at__isnull=False,
                expires_at__lte=timezone.now() + timedelta(days=7),
            )
        if p.get("ownerless"):
            qs = qs.filter(user__isnull=True)

        if (name := (p.get("name") or "").strip()):
            qs = qs.filter(name__icontains=name)
        if (user := (p.get("user") or "").strip()):
            qs = qs.filter(
                Q(user__username__icontains=user)
                | Q(user__admin_label__icontains=user)
            )
        if (plan := p.get("plan")) and plan.isdigit():
            qs = qs.filter(plan_id=int(plan))
        protocol = p.get("protocol")
        if protocol == "mobile":
            qs = qs.filter(mobile_passes__is_active=True).distinct()
        elif protocol == "rfid":
            qs = qs.filter(card_passes__is_active=True).distinct()
        if p.get("status") in ("1", "0"):
            qs = qs.filter(is_active=(p.get("status") == "1"))
        return qs.order_by(ordering_field(
            p.get("ordering"),
            {"name": "name", "expires": "expires_at", "created": "created_at"},
            default="-created_at",
        ))

    def list(self, request, *args, **kwargs):
        ordering = (request.query_params.get("ordering") or "").strip()
        if ordering.lstrip("-") != "usage":
            return super().list(request, *args, **kwargs)
        subs = list(self.filter_queryset(self.get_queryset()))
        usage = subscription_usage(subs)
        desc = ordering.startswith("-")

        def key(s):
            t = usage.get(s.id) or {}
            used = t.get("used_minutes") or 0
            return (0 if t.get("available") else 1, -used if desc else used)

        subs.sort(key=key)
        page = self.paginate_queryset(subs)
        ser = self.get_serializer(page, many=True)
        return self.get_paginated_response(ser.data)

    def create(self, request, *args, **kwargs):
        plan_id = request.data.get("plan")
        try:
            plan = Plan.objects.get(pk=plan_id)
        except (Plan.DoesNotExist, ValueError, TypeError):
            return Response(
                {"detail": "Тариф не найден."}, status=status.HTTP_400_BAD_REQUEST,
            )
        user = None
        if request.data.get("user"):
            try:
                user = User.objects.get(pk=request.data["user"])
            except User.DoesNotExist:
                return Response(
                    {"detail": "Резидент не найден."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        expires_at = serializers.DateTimeField(
            required=False, allow_null=True,
        ).run_validation(request.data.get("expires_at")) if request.data.get("expires_at") else None

        try:
            acs_adapter, rfid_adapter = check_plan_panels(plan)
            sub = grant_full_subscription(
                user, plan,
                name=(request.data.get("name") or "").strip(),
                expires_at=expires_at,
                acs_adapter=acs_adapter,
                rfid_adapter=rfid_adapter,
            )
        except (PassServiceError, PanelError) as e:
            return Response(
                {"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY,
            )
        data = AdminSubscriptionDetailSerializer(
            Subscription.objects.select_related("user", "plan", "invite")
            .prefetch_related("mobile_passes", "card_passes")
            .get(pk=sub.pk),
            context=self.get_serializer_context(),
        ).data
        return Response(data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        sub = self.get_object()
        allowed = {"name", "expires_at", "is_active", "user", "invite"}
        extra = set(request.data.keys()) - allowed
        if extra:
            return Response(
                {"detail": f"Поля недоступны для правки: {', '.join(sorted(extra))}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        data = {k: v for k, v in request.data.items()}
        owner_changes = {}
        if "user" in data:
            uid = data.pop("user")
            if uid in (None, ""):
                owner_changes["user"] = None
            else:
                try:
                    owner_changes["user"] = User.objects.get(pk=uid)
                except (User.DoesNotExist, ValueError, TypeError):
                    return Response(
                        {"detail": "Резидент не найден."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        if "invite" in data:
            from apps.invites.models import Invite

            iid = data.pop("invite")
            if iid in (None, ""):
                owner_changes["invite"] = None
            else:
                try:
                    owner_changes["invite"] = Invite.objects.get(pk=iid)
                except (Invite.DoesNotExist, ValueError, TypeError):
                    return Response(
                        {"detail": "Приглашение не найден."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        ser = AdminSubscriptionPatchSerializer(sub, data=data, partial=True)
        ser.is_valid(raise_exception=True)

        was_active = sub.is_active
        want_active = ser.validated_data.get("is_active", was_active)
        expires_at = ser.validated_data.get("expires_at", sub.expires_at)
        if want_active and not was_active and expires_at is not None:
            cutoff = timezone.now() - timedelta(days=settings.SUBSCRIPTION_GRACE_DAYS)
            if expires_at < cutoff:
                return Response(
                    {"detail": "Срок абонемента истёк — сначала продлите его."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if want_active != was_active:
            try:
                if want_active:
                    resume_subscription(sub)
                else:
                    suspend_subscription(sub)
            except (PassServiceError, PanelError) as e:
                return Response(
                    {"detail": f"Панель не ответила, ничего не изменено: {e}"},
                    status=status.HTTP_502_BAD_GATEWAY,
                )

        with transaction.atomic():
            for field, value in owner_changes.items():
                setattr(sub, field, value)
            if owner_changes:
                sub.save(update_fields=list(owner_changes))
            ser.save()
        return Response(
            AdminSubscriptionDetailSerializer(
                sub, context=self.get_serializer_context(),
            ).data
        )

    def destroy(self, request, *args, **kwargs):
        sub = self.get_object()
        try:
            revoke_full_subscription(sub, delete_local=True)
        except (PassServiceError, PanelError) as e:
            return Response(
                {"detail": f"Панель не ответила, абонемент не удалён: {e}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        invalidate_acs_reconcile()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        sub = self.get_object()
        try:
            revoke_full_subscription(sub)
        except (PassServiceError, PanelError) as e:
            return Response(
                {"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response({"ok": True})

    BULK_ACTIONS = {
        "enable", "disable", "extend", "add_group", "remove_group",
        "reset_usage", "delete",
    }

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        parsed = parse_bulk(request, self.BULK_ACTIONS)
        if isinstance(parsed, Response):
            return parsed
        act, ids, data = parsed
        subs = Subscription.objects.filter(pk__in=ids).prefetch_related(
            "mobile_passes", "card_passes",
        )
        now = timezone.now()
        grace_cutoff = now - timedelta(days=settings.SUBSCRIPTION_GRACE_DAYS)

        if act in ("enable", "disable"):
            want = act == "enable"

            def fn(sub):
                if sub.is_active == want:
                    return
                if want and sub.expires_at is not None and sub.expires_at < grace_cutoff:
                    raise BulkError("Срок истёк — сначала продлите.")
                (resume_subscription if want else suspend_subscription)(sub)

        elif act == "extend":
            days, until = data.get("days"), data.get("until")
            if until not in (None, ""):
                f = serializers.DateTimeField()
                try:
                    until = f.to_internal_value(until)
                except serializers.ValidationError:
                    return Response({"detail": "until — дата и время ISO."}, status=400)
                if until <= now:
                    return Response({"detail": "until — в будущем."}, status=400)
                days = None
            elif not (isinstance(days, int) and not isinstance(days, bool) and 1 <= days <= 3650):
                return Response({"detail": "days — от 1 до 3650 (или until)."}, status=400)
            activate = bool(data.get("activate"))

            def fn(sub):
                if until is not None:
                    new_exp = until
                elif sub.expires_at is None:
                    raise BulkError("Бессрочная — продлевать нечего.")
                else:
                    new_exp = max(sub.expires_at, now) + timedelta(days=days)
                if activate and not sub.is_active:
                    resume_subscription(sub)
                sub.expires_at = new_exp
                sub.expiry_notified_days = None
                sub.save(update_fields=["expires_at", "expiry_notified_days"])

        elif act in ("add_group", "remove_group"):
            try:
                zone = Zone.objects.get(
                    pk=data.get("zone"), panel_type=Zone.PanelType.ACS,
                )
            except (Zone.DoesNotExist, ValueError, TypeError):
                return Response({"detail": "zone — группа AccessControl."}, status=400)

            def fn(sub):
                change_subscription_group(sub, zone, add=act == "add_group")

        elif act == "reset_usage":
            def fn(sub):
                reset_subscription_usage(sub)

        else:
            def fn(sub):
                revoke_full_subscription(sub, delete_local=True)

        resp = run_bulk(subs, ids, fn, label=lambda s: s.name)
        if act in ("enable", "disable", "delete"):
            invalidate_acs_reconcile()
        return resp

    @action(detail=False, methods=["post"])
    def usage(self, request):
        ids = request.data.get("ids") or []
        subs = (
            Subscription.objects.filter(id__in=ids)
            .prefetch_related("mobile_passes", "card_passes")
        )
        return Response(subscription_usage(subs))


class AdminSubscriptionPatchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Subscription
        fields = ("name", "expires_at", "is_active")


class AdminPassesView(StaffStealthMixin, APIView):
    def get(self, request):
        p = request.query_params
        search = (p.get("search") or "").strip()
        kind = p.get("type")
        zone = p.get("zone")
        active = p.get("active")
        source = p.get("source")
        name = (p.get("name") or "").strip()
        sub = (p.get("sub") or "").strip()
        owner = (p.get("user") or "").strip()

        def base_filter(qs, *, is_rfid: bool):
            if search:
                qs = qs.filter(
                    Q(admin_name__icontains=search)
                    | Q(user_name__icontains=search)
                    | Q(subscription__user__username__icontains=search)
                    | Q(subscription__name__icontains=search)
                )
            if name:
                qs = qs.filter(
                    Q(admin_name__icontains=name) | Q(user_name__icontains=name)
                )
            if sub:
                qs = qs.filter(subscription__name__icontains=sub)
            if owner:
                qs = qs.filter(
                    Q(subscription__user__username__icontains=owner)
                    | Q(subscription__user__email__icontains=owner)
                    | Q(subscription__user__admin_label__icontains=owner)
                )
            if zone:
                qs = qs.filter(zone_id=zone) if is_rfid else qs.filter(zones__id=zone)
            if active in ("1", "0"):
                qs = qs.filter(is_active=(active == "1"))
            if source:
                qs = qs.filter(source=source)
            return qs.select_related("subscription", "subscription__user").distinct()

        out = []
        if kind in (None, "", "mobile"):
            mobile_qs = base_filter(MobilePass.objects.all(), is_rfid=False).prefetch_related("zones")
            for c in mobile_qs:
                out.append({
                    "id": c.id,
                    "type": "mobile",
                    "admin_name": c.admin_name,
                    "user_name": c.user_name,
                    "user": (
                        c.subscription.user.username
                        if c.subscription and c.subscription.user else None
                    ),
                    "user_id": c.subscription.user_id if c.subscription else None,
                    "user_label": (
                        c.subscription.user.admin_label
                        if c.subscription and c.subscription.user else ""
                    ),
                    "subscription": (
                        {"id": c.subscription_id, "name": c.subscription.name}
                        if c.subscription_id else None
                    ),
                    "zones": [s.name for s in c.zones.all()],
                    "source": c.source,
                    "is_active": c.is_active,
                    "last_synced_at": c.last_synced_at,
                    "created_at": c.created_at,
                })
        if kind in (None, "", "rfid"):
            card_qs = base_filter(CardPass.objects.all(), is_rfid=True).select_related("zone")
            for c in card_qs:
                out.append({
                    "id": c.id,
                    "type": "rfid",
                    "admin_name": c.admin_name,
                    "user_name": c.user_name,
                    "user": (
                        c.subscription.user.username
                        if c.subscription and c.subscription.user else None
                    ),
                    "user_id": c.subscription.user_id if c.subscription else None,
                    "user_label": (
                        c.subscription.user.admin_label
                        if c.subscription and c.subscription.user else ""
                    ),
                    "subscription": (
                        {"id": c.subscription_id, "name": c.subscription.name}
                        if c.subscription_id else None
                    ),
                    "zones": [c.zone.name] if c.zone else [],
                    "source": c.source,
                    "is_active": c.is_active,
                    "last_synced_at": c.last_synced_at,
                    "created_at": c.created_at,
                })


        ordering = (p.get("ordering") or "-created").strip()
        desc = ordering.startswith("-")
        field = ordering.lstrip("-")

        def sort_key(x):
            if field == "name":
                return (x["admin_name"] or x["user_name"] or "").lower()
            dt = x["last_synced_at"] if field == "synced" else x["created_at"]
            return dt.timestamp() if dt else 0.0

        if field in ("sub", "user"):
            def text(x):
                if field == "sub":
                    return (x["subscription"] or {}).get("name") or ""
                return x["user"] or ""
            filled = [x for x in out if text(x)]
            empty = [x for x in out if not text(x)]
            filled.sort(key=lambda x: text(x).lower(), reverse=desc)
            out = filled + empty
        else:
            out.sort(key=sort_key, reverse=desc)

        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        try:
            page_size = int(request.query_params.get("page_size") or 25)
        except ValueError:
            page_size = 25
        page_size = min(max(1, page_size), 100)
        start = (page - 1) * page_size
        return Response({
            "count": len(out),
            "next": None,
            "previous": None,
            "results": out[start:start + page_size],
        })


class AdminPassesBulkView(StaffStealthMixin, APIView):
    ACTIONS = {"enable", "disable", "delete"}

    def post(self, request):
        from core.admin_api import BULK_MAX

        act = request.data.get("action")
        if act not in self.ACTIONS:
            return Response({"detail": "action: enable, disable или delete."}, status=400)
        items = request.data.get("items")
        if not isinstance(items, list) or not items:
            return Response({"detail": "items — непустой список."}, status=400)
        if len(items) > BULK_MAX:
            return Response({"detail": f"Не больше {BULK_MAX} за раз."}, status=400)
        keys: list[tuple[str, int]] = []
        for it in items:
            kind = it.get("kind") if isinstance(it, dict) else None
            pk = it.get("id") if isinstance(it, dict) else None
            if kind not in ("mobile", "rfid") or not isinstance(pk, int) or isinstance(pk, bool):
                return Response({"detail": "items: [{kind: mobile|rfid, id: число}]."}, status=400)
            if (kind, pk) not in keys:
                keys.append((kind, pk))
        found = {
            **{("mobile", c.pk): c for c in MobilePass.objects.filter(
                pk__in=[pk for k, pk in keys if k == "mobile"])},
            **{("rfid", c.pk): c for c in CardPass.objects.filter(
                pk__in=[pk for k, pk in keys if k == "rfid"])},
        }
        done, failed = [], []
        for kind, pk in keys:
            key = f"{kind}:{pk}"
            cfg = found.get((kind, pk))
            if cfg is None:
                failed.append({"id": key, "name": key, "error": "Не найдено."})
                continue
            try:
                if act == "delete":
                    if kind == "mobile":
                        revoke_acs_subscription(cfg, delete_local=True)
                    else:
                        revoke_card_pass(cfg, delete_local=True)
                elif cfg.is_active != (act == "enable"):
                    set_config_active(cfg, act == "enable")
            except (PassServiceError, PanelError) as e:
                failed.append({"id": key, "name": cfg.admin_name, "error": str(e)})
            else:
                done.append(key)
        invalidate_acs_reconcile()
        return Response({"done": done, "failed": failed})


class AdminConfigDetailView(StaffStealthMixin, APIView):
    PATCHABLE = {"user_name", "description", "is_active", "subscription"}

    def _get_config(self, kind: str, pk: int):
        if kind == "mobile":
            try:
                return (
                    MobilePass.objects
                    .select_related("subscription", "subscription__user")
                    .prefetch_related("zones")
                    .get(pk=pk)
                )
            except MobilePass.DoesNotExist:
                raise Http404
        if kind == "rfid":
            try:
                return CardPass.objects.select_related(
                    "subscription", "subscription__user", "zone",
                ).get(pk=pk)
            except CardPass.DoesNotExist:
                raise Http404
        raise Http404

    def _serialize(self, request, kind: str, cfg):
        serializer = MobilePassSerializer if kind == "mobile" else CardPassSerializer
        data = serializer(cfg, context={"request": request}).data
        owner = cfg.subscription.user if cfg.subscription else None
        data.update({
            "admin_name": cfg.admin_name,
            "user_name": cfg.user_name,
            "user": owner.username if owner else None,
            "user_id": owner.id if owner else None,
            "subscription": (
                {"id": cfg.subscription_id, "name": cfg.subscription.name}
                if cfg.subscription_id else None
            ),
            "source": cfg.source,
            "last_synced_at": cfg.last_synced_at,
        })
        return data

    def get(self, request, kind: str, pk: int):
        return Response(self._serialize(request, kind, self._get_config(kind, pk)))

    def delete(self, request, kind: str, pk: int):
        cfg = self._get_config(kind, pk)
        try:
            if kind == "mobile":
                revoke_acs_subscription(cfg, delete_local=True)
            else:
                revoke_card_pass(cfg, delete_local=True)
        except (PassServiceError, PanelError) as e:
            return Response(
                {"detail": f"Панель не ответила, пропуск не удалён: {e}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        invalidate_acs_reconcile()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def patch(self, request, kind: str, pk: int):
        cfg = self._get_config(kind, pk)
        extra = set(request.data.keys()) - self.PATCHABLE
        if extra:
            return Response(
                {"detail": f"Поля недоступны для правки: {', '.join(sorted(extra))}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if "subscription" in request.data:
            sid = request.data["subscription"]
            if sid in (None, ""):
                cfg.subscription = None
            else:
                try:
                    cfg.subscription = Subscription.objects.get(pk=sid)
                except (Subscription.DoesNotExist, ValueError, TypeError):
                    return Response(
                        {"detail": "Абонемент не найдена."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        if "user_name" in request.data:
            cfg.user_name = str(request.data["user_name"]).strip()
        if "description" in request.data:
            cfg.description = str(request.data["description"])
        if "is_active" in request.data:
            want = bool(request.data["is_active"])
            if want != cfg.is_active:
                try:
                    set_config_active(cfg, want)
                except PanelError as e:
                    return Response(
                        {"detail": f"Панель не ответила, ничего не изменено: {e}"},
                        status=status.HTTP_502_BAD_GATEWAY,
                    )
        cfg.save()
        return Response(self._serialize(request, kind, cfg))


class AdminAccessControlView(StaffStealthMixin, APIView):
    def get(self, request):
        refresh = request.query_params.get("refresh") in ("1", "true")
        try:
            data = acs_reconcile(refresh=refresh)
        except PanelError as e:
            return Response(
                {"detail": f"AccessControl недоступна: {e}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        only = request.query_params.get("username")
        if only:
            names = {n.strip() for n in only.split(",") if n.strip()}
            return Response({
                "fetched_at": data["fetched_at"],
                "rows": [r for r in data["rows"] if r["username"] in names],
            })
        return Response(data)


class AdminAccessControlSyncView(StaffStealthMixin, APIView):
    FIELDS = ("active", "groups")
    SIDES = ("spacehub", "panel")

    def post(self, request):
        usernames = request.data.get("usernames")
        if usernames is not None and (
            not isinstance(usernames, list)
            or not all(isinstance(u, str) for u in usernames)
        ):
            return Response(
                {"detail": "usernames — список строк"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        push = request.data.get("push", False)
        if not isinstance(push, bool):
            return Response(
                {"detail": "push — true/false"}, status=status.HTTP_400_BAD_REQUEST,
            )
        resolutions = request.data.get("resolutions") or {}
        if not isinstance(resolutions, dict) or not all(
            isinstance(u, str) and isinstance(r, dict)
            and all(f in self.FIELDS and side in self.SIDES for f, side in r.items())
            for u, r in resolutions.items()
        ):
            return Response(
                {"detail": "resolutions — {username: {active|groups: spacehub|panel}}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if resolutions and not push and any(
            side == "spacehub" for r in resolutions.values() for side in r.values()
        ):
            return Response(
                {"detail": "Выбор «как в SpaceHub» отправляет в панель — нужен push=true."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            report = sync_acs_users(
                usernames=usernames, push=push, resolutions=resolutions,
            )
            invalidate_acs_reconcile()
            data = acs_reconcile(refresh=True)
        except PanelError as e:
            return Response(
                {"detail": f"AccessControl недоступна: {e}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response({"report": report, "reconcile": data})


class AdminOverviewView(StaffStealthMixin, APIView):
    def get(self, request):
        week_ago = timezone.now() - timedelta(days=7)
        recent = (
            User.objects.order_by("-date_joined")
            .prefetch_related("used_invites")[:10]
        )
        return Response({
            "users": User.objects.count(),
            "users_week": User.objects.filter(date_joined__gte=week_ago).count(),
            "subscriptions": Subscription.objects.count(),
            "subscriptions_active": Subscription.objects.filter(is_active=True).count(),
            "plans": Plan.objects.filter(is_active=True).count(),
            "invites_open": _open_invites_count(),
            "zones": Zone.objects.filter(is_active=True).count(),
            "recent_users": [
                {
                    "id": u.id,
                    "username": u.username,
                    "admin_label": u.admin_label,
                    "date_joined": u.date_joined,
                    "has_telegram": bool(u.telegram_id),
                    "has_google": bool(u.google_sub),
                    "via_invite": u.used_invites.exists(),
                }
                for u in recent
            ],
        })


def _open_invites_count() -> int:
    from apps.invites.models import Invite

    return sum(
        1 for i in Invite.objects.filter(is_active=True)
        if i.is_usable
    )

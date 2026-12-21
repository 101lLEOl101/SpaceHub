from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from core.admin_api import (
    AdminPagination,
    BulkError,
    StaffStealthMixin,
    ordering_field,
    parse_bulk,
    run_bulk,
)

from apps.passes.adapters import PanelError
from apps.passes.admin_api import AdminSubscriptionDetailSerializer
from apps.passes.services import (
    PassServiceError,
    invalidate_acs_reconcile,
    revoke_full_subscription,
    suspend_subscription,
)

User = get_user_model()

PATCHABLE = {"username", "email", "admin_label", "note", "is_active"}


class AdminUserSerializer(serializers.ModelSerializer):
    has_telegram = serializers.SerializerMethodField()
    has_google = serializers.SerializerMethodField()
    has_password = serializers.SerializerMethodField()
    subscription_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = User
        fields = (
            "id", "username", "email", "admin_label", "note", "is_active",
            "is_staff", "date_joined", "platforms",
            "has_telegram", "has_google", "has_password", "subscription_count",
        )


        read_only_fields = ("is_staff", "date_joined", "platforms")

    def get_has_telegram(self, obj) -> bool:
        return bool(obj.telegram_id)

    def get_has_google(self, obj) -> bool:
        return bool(obj.google_sub)

    def get_has_password(self, obj) -> bool:
        return obj.has_usable_password()


class AdminUserDetailSerializer(AdminUserSerializer):
    subscriptions = AdminSubscriptionDetailSerializer(many=True, read_only=True)

    class Meta(AdminUserSerializer.Meta):
        fields = AdminUserSerializer.Meta.fields + ("subscriptions",)


class AdminUserViewSet(StaffStealthMixin, viewsets.ModelViewSet):
    pagination_class = AdminPagination

    http_method_names = ["get", "post", "patch", "delete"]

    def create(self, request, *args, **kwargs):
        return Response(status=status.HTTP_405_METHOD_NOT_ALLOWED)

    def get_serializer_class(self):
        if self.action == "retrieve":
            return AdminUserDetailSerializer
        return AdminUserSerializer

    def get_queryset(self):
        qs = User.objects.all().annotate(
            subscription_count=Count("subscriptions", distinct=True)
        )
        if self.action == "retrieve":
            qs = qs.prefetch_related(
                "subscriptions", "subscriptions__plan", "subscriptions__invite",
                "subscriptions__mobile_passes",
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
            cond = (
                Q(username__icontains=search)
                | Q(email__icontains=search)
                | Q(admin_label__icontains=search)
            )
            if search.isdigit():
                cond |= Q(telegram_id=int(search))
            qs = qs.filter(cond)

        if (username := (p.get("username") or "").strip()):
            qs = qs.filter(
                Q(username__icontains=username)
                | Q(email__icontains=username)
                | Q(admin_label__icontains=username)
            )
        if p.get("subs") in ("1", "0"):
            qs = (
                qs.filter(subscription_count__gt=0)
                if p.get("subs") == "1"
                else qs.filter(subscription_count=0)
            )
        link = p.get("link")
        if link == "tg":
            qs = qs.filter(telegram_id__isnull=False)
        elif link == "google":
            qs = qs.exclude(google_sub__isnull=True).exclude(google_sub="")
        elif link == "password":
            qs = qs.exclude(password="").exclude(password__startswith="!")
        if p.get("active") in ("1", "0"):
            qs = qs.filter(is_active=(p.get("active") == "1"))
        return qs.order_by(ordering_field(
            p.get("ordering"),
            {
                "username": "username",
                "joined": "date_joined",
                "subs": "subscription_count",
            },
            default="-date_joined",
        ))

    def partial_update(self, request, *args, **kwargs):
        extra = set(request.data.keys()) - PATCHABLE
        if extra:
            return Response(
                {"detail": f"Поля недоступны для правки: {', '.join(sorted(extra))}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if (
            "is_active" in request.data
            and not request.data["is_active"]
            and int(kwargs.get("pk", 0)) == request.user.pk
        ):
            return Response(
                {"detail": "Нельзя заблокировать самого себя."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        if user.pk == request.user.pk:
            return Response(
                {"detail": "Нельзя удалить самого себя."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if user.is_superuser and not request.user.is_superuser:
            return Response(
                {"detail": "Суперрезидента может удалить только суперрезидент."},
                status=status.HTTP_403_FORBIDDEN,
            )
        mode = request.query_params.get("subscriptions", "revoke")
        if mode not in ("revoke", "keep"):
            return Response(
                {"detail": "subscriptions: revoke или keep."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            _delete_user(user, mode)
        except BulkError as e:
            return Response({"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY)
        invalidate_acs_reconcile()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        parsed = parse_bulk(request, {"enable", "disable", "suspend_subs", "delete"})
        if isinstance(parsed, Response):
            return parsed
        act, ids, data = parsed
        users = User.objects.filter(pk__in=ids)
        me = request.user

        if act in ("enable", "disable"):
            want = act == "enable"

            def fn(u):
                if not want and u.pk == me.pk:
                    raise BulkError("Нельзя заблокировать самого себя.")
                if u.is_active != want:
                    u.is_active = want
                    u.save(update_fields=["is_active"])

        elif act == "suspend_subs":
            def fn(u):
                for sub in u.subscriptions.filter(is_active=True).prefetch_related(
                    "mobile_passes", "card_passes",
                ):
                    suspend_subscription(sub)

        else:
            mode = data.get("subscriptions", "revoke")
            if mode not in ("revoke", "keep"):
                return Response({"detail": "subscriptions: revoke или keep."}, status=400)

            def fn(u):
                if u.pk == me.pk:
                    raise BulkError("Нельзя удалить самого себя.")
                if u.is_superuser and not me.is_superuser:
                    raise BulkError("Суперрезидента может удалить только суперрезидент.")
                _delete_user(u, mode)

        resp = run_bulk(users, ids, fn, label=lambda u: u.username)
        if act in ("suspend_subs", "delete"):
            invalidate_acs_reconcile()
        return resp


def _delete_user(user, mode: str) -> None:
    if mode == "revoke":
        subs = list(user.subscriptions.prefetch_related("mobile_passes", "card_passes"))
        for done, sub in enumerate(subs):
            try:
                revoke_full_subscription(sub, delete_local=True)
            except (PassServiceError, PanelError) as e:
                raise BulkError(
                    f"Панель не ответила на абонементе «{sub.name}» "
                    f"(удалено абонементов: {done} из {len(subs)}), "
                    f"резидент не удалён: {e}"
                ) from e
    user.delete()

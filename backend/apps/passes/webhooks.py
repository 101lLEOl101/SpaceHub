"""События контроллера. Один идентификатор события учитывается ровно один раз."""
import hashlib
import hmac
from uuid import UUID, uuid4

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import ValidationError

from core.admin_api import StaffStealthMixin
from apps.monitoring.models import Terminal
from apps.users.models import User
from apps.monitoring.tasks import refresh_terminals
from .access import account_key, identity, sites_for
from .adapters import invalidate
from .models import ControllerAccount, MobilePass, CardPass, Subscription, WebhookEvent


def dispatch(event, data):
    if event not in {"user.disabled", "user.modified", "user.enabled"}:
        return False
    if data.get("status") not in {"DISABLED", "ACTIVE"}:
        return True
    cfg = MobilePass.objects.filter(admin_name=data.get("username")).first()
    if cfg:
        cfg.is_active = data["status"] == "ACTIVE"
        cfg.panel_base = {**cfg.panel_base, "active": cfg.is_active}
        cfg.save(update_fields=["is_active", "panel_base"])
    return True


def accounts(**filters):
    from django.db.models import Q
    mobile = MobilePass.objects.filter(**filters).values_list("admin_name", flat=True)
    cards = CardPass.objects.filter(**filters).exclude(card_id=None).values_list("card_id", flat=True)
    return ControllerAccount.objects.filter(
        Q(kind="mobile", name__in=mobile) | Q(kind="rfid", ref__in=list(cards))
    )


@transaction.atomic
def apply_event(data):
    if not isinstance(data, dict):
        raise ValidationError("Ожидается объект события")
    event, key = data.get("event"), data.get("id")
    if not isinstance(key, str) or not key or len(key) > 64 or not isinstance(event, str):
        raise ValidationError("Нужны id и event")
    log, created = WebhookEvent.objects.get_or_create(
        dedup_key=key, defaults={"event": event, "payload": {"terminal": data.get("terminal")}},
    )
    if not created:
        return {"duplicate": True}
    if event in ("enter", "exit"):
        terminals = Terminal.objects.filter(address=data.get("terminal"), in_panel=True)
        if "lane" in data:
            lane = data["lane"]
            if type(lane) is not int or lane < 1:
                raise ValidationError("Неверный номер прохода")
            terminals = terminals.filter(lane=lane)
        matches = list(terminals[:2])
        if len(matches) > 1:
            raise ValidationError("Укажите номер прохода (lane)")
        if not matches or matches[0].faulty or not matches[0].site:
            raise ValidationError("Терминал недоступен")
        terminal = matches[0]
        site = terminal.site
        log.payload["lane"] = terminal.lane
        if "code" in data:
            code = data["code"]
            if not isinstance(code, str):
                raise ValidationError("Неверный формат кода")
            if len(code) == 32:
                mobile = MobilePass.objects.filter(scan_token=code).first()
                row = ControllerAccount.objects.filter(kind="mobile", name=mobile.admin_name).first() if mobile else None
            elif len(code) == 12 and all(c in "0123456789abcdefABCDEF" for c in code):
                # Номер демо-карты — первые 12 шестнадцатеричных цифр её UUID.
                from django.db.models.functions import Cast, Replace, Lower
                from django.db.models import CharField, Value
                cards = ControllerAccount.objects.filter(kind="rfid").annotate(
                    digits=Lower(Replace(Cast("ref", CharField()), Value("-"), Value("")))
                ).filter(digits__startswith=code.lower())
                row = cards.first() if cards.count() == 1 else None
            else:
                raise ValidationError("Неверный формат кода")
        else:
            try:
                identity = UUID(str(data.get("account")))
            except ValueError:
                raise ValidationError("Неверный идентификатор")
            row = ControllerAccount.objects.filter(ref=identity).first()
        if not row:
            raise ValidationError("Нет пропуска")
        if row.kind not in terminal.methods:
            raise ValidationError("Этот считыватель не поддерживает выбранный способ входа")
        cfg = (MobilePass.objects.filter(admin_name=row.name) if row.kind == "mobile"
               else CardPass.objects.filter(card_id=str(row.ref))).first()
        if not cfg or not cfg.subscription_id:
            raise ValidationError("Пропуск не привязан")
        sub = Subscription.objects.select_for_update().get(pk=cfg.subscription_id)
        row = ControllerAccount.objects.select_for_update().get(pk=row.pk)
        now = timezone.now()
        if event == "enter":
            if not (row.enabled and sub.user_id and sub.user.is_active and cfg.is_active and sub.is_active):
                raise ValidationError("Доступ закрыт")
            if sub.expires_at and sub.expires_at <= now:
                raise ValidationError("Абонемент истёк")
            if site not in sites_for(cfg, row):
                raise ValidationError("Филиал не входит в абонемент")
            # Параллельные сканирования разных абонементов одного владельца.
            User.objects.select_for_update().get(pk=sub.user_id)
            if accounts(subscription__user_id=sub.user_id).filter(entered_at__isnull=False).exists():
                raise ValidationError("Сначала завершите открытое посещение")
            if sub.plan and sub.plan.hours and sum(item.minutes for item in accounts(subscription=sub)) >= 60 * sub.plan.hours:
                raise ValidationError("Лимит часов исчерпан")
            row.entered_at, row.last_site = now, site
        else:
            if not row.entered_at or row.last_site != site:
                raise ValidationError("Нет открытого посещения в этом филиале")
            minutes = max(1, row.elapsed)
            row.minutes += minutes
            row.lifetime += minutes
            row.entered_at = None
            log.payload["minutes"] = minutes
        row.save(update_fields=["entered_at", "last_site", "minutes", "lifetime"])
        log.payload["pass_id"] = row.id
    elif not dispatch(event, data):
        raise ValidationError("Неизвестный тип события")
    log.processed = True
    log.event_timestamp = timezone.now()
    log.save()
    invalidate()
    return {"ok": True}


class EventView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        secret = settings.ACS_WEBHOOK_SECRET
        signature = hmac.new(secret.encode(), request.body, hashlib.sha256).hexdigest()
        if not secret or not hmac.compare_digest(signature.encode(), request.headers.get("X-Signature", "").encode()):
            return Response(status=403)
        return Response(apply_event(request.data))


def simulator_accounts():
    mobile = MobilePass.objects.select_related("subscription__plan", "subscription__user").prefetch_related("zones")
    cards = CardPass.objects.select_related("subscription__plan", "subscription__user", "zone")
    linked = {identity(cfg): cfg for cfg in [*mobile, *cards]}
    for row in ControllerAccount.objects.order_by("pk"):
        cfg = linked.get(account_key(row))
        sub = cfg.subscription if cfg else None
        name = row.name
        if sub:
            owner = sub.user.username if sub.user else "Без владельца"
            label = sub.plan.name if sub.plan else sub.name
            name = f"{owner} · {label} №{sub.id}"
        yield {
            "id": str(row.ref), "name": name, "kind": row.kind, "inside": bool(row.entered_at),
            "sites": sorted(sites_for(cfg, row)) if cfg else [],
            "pass_id": cfg.pk if cfg else None,
        }


class SimulatorView(StaffStealthMixin, APIView):
    def get(self, request):
        if not settings.DEMO_MODE:
            return Response({"enabled": False})
        return Response({
            "enabled": True,
            "accounts": list(simulator_accounts()),
            "terminals": [
                {"address": t.address, "lane": t.lane, "name": t.title, "faulty": t.faulty,
                 "methods": t.methods, "site": t.site}
                for t in Terminal.objects.filter(is_hidden=False, in_panel=True)
            ],
        })

    @transaction.atomic
    def post(self, request):
        if not settings.DEMO_MODE:
            return Response(status=404)
        action = request.data.get("action")
        lane = request.data.get("lane", 1)
        if type(lane) is not int or lane < 1:
            raise ValidationError("Неверный номер прохода")
        if action == "fault":
            t = Terminal.objects.select_for_update().filter(address=request.data.get("terminal"), lane=lane).first()
            if not t:
                return Response(status=404)
            t.faulty = not t.faulty
            t.save(update_fields=["faulty"])
            refresh_terminals()
        elif action == "drift":
            try:
                ref = UUID(str(request.data.get("account")))
            except ValueError:
                raise ValidationError("Неверный идентификатор")
            row = ControllerAccount.objects.select_for_update().filter(ref=ref, kind="mobile").first()
            if not row:
                raise ValidationError("Выберите мобильный пропуск")
            row.enabled = not row.enabled
            row.save(update_fields=["enabled"])
            invalidate()
        elif action in ("enter", "exit"):
            apply_event({"id": uuid4().hex, "event": action, "account": request.data.get("account"),
                         "terminal": request.data.get("terminal"), "lane": lane})
        else:
            raise ValidationError("Неизвестное действие")
        return self.get(request)

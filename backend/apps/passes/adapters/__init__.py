"""Локальная СКУД. Изменения попадают в кабинет через сверку или события."""
from django.db import IntegrityError, transaction
from django.utils import timezone

from .base import PanelClient, PanelError, PanelAuthError
from ..models import ControllerAccount, Zone


def invalidate():
    from django.core.cache import cache
    from apps.realtime.events import notify
    transaction.on_commit(lambda: cache.delete_many(["acs:reconcile", "subusage:acs", "subusage:rfid"]))
    notify("acs", "subscriptions", "monitoring")


class Controller:
    kind = "mobile"

    @property
    def records(self):
        return ControllerAccount.objects.filter(kind=self.kind).order_by("id")

    def lookup(self, identity):
        query = {"name": identity} if self.kind == "mobile" else {"ref": identity}
        try:
            return self.records.get(**query)
        except ControllerAccount.DoesNotExist as exc:
            raise PanelError("Пропуск не найден в СКУД") from exc

    def health_check(self):
        self.records.exists()
        return True

    def create_user(self, name, groups):
        try:
            with transaction.atomic():
                row = ControllerAccount.objects.create(kind=self.kind, name=name, groups=groups)
        except IntegrityError as exc:
            raise PanelError("Такой пропуск уже существует") from exc
        invalidate()
        return PanelClient(str(row.ref), str(row.ref), row.ref.hex[:12].upper())

    def delete_user(self, identity):
        self.lookup(identity).delete()
        invalidate()

    def set_user_active(self, identity, active):
        row = self.lookup(identity)
        row.enabled = active
        row.save(update_fields=["enabled"])
        invalidate()

    def reset_user_usage(self, identity):
        row = self.lookup(identity)
        row.minutes = 0
        if row.entered_at:
            row.entered_at = timezone.now()
        row.save(update_fields=["minutes", "entered_at"])
        invalidate()


class AccessAdapter(Controller):
    def serialize(self, row):
        return {
            "username": row.name, "uuid": str(row.ref), "credentialRef": str(row.ref),
            "accessGroups": row.groups, "status": "ACTIVE" if row.enabled else "DISABLED",
            "createdAt": row.created.isoformat(), "inside": row.entered_at is not None,
            "attendance": {
                "onlineAt": row.entered_at.isoformat() if row.entered_at else None,
                "lastSiteId": row.last_site, "usedMinutes": row.minutes + row.elapsed,
                "lifetimeMinutes": row.lifetime + row.elapsed,
            },
        }

    def get_user(self, name):
        return self.serialize(self.lookup(name))

    def patch_user_state(self, name, current, *, status=None, groups=None):
        row = self.lookup(name)
        if status is not None:
            row.enabled = status == "ACTIVE"
        if groups is not None:
            row.groups = groups
        row.save(update_fields=["enabled", "groups"])
        invalidate()

    def update_user_doors(self, name, groups):
        self.patch_user_state(name, None, groups=groups)

    def list_users(self, size=500, start=0, return_total=False):
        rows = [self.serialize(r) for r in self.records[start:start + size]]
        return (rows, self.records.count()) if return_total else rows

    def list_all_users(self):
        return [self.serialize(r) for r in self.records]

    def list_access_groups(self):
        groups = list(self.records.values_list("groups", flat=True))
        return [
            {"uuid": z.external_code, "name": z.name,
             "info": {"membersCount": sum(z.external_code in g for g in groups), "doorsCount": 1}}
            for z in Zone.objects.filter(panel_type=Zone.PanelType.ACS) if z.external_code
        ]

    def card_totals(self):
        rows = list(ControllerAccount.objects.filter(kind="rfid"))
        return sum(r.entered_at is not None for r in rows), sum(r.minutes + r.elapsed for r in rows)

    def list_nodes(self):
        inside = list(ControllerAccount.objects.exclude(entered_at=None).values_list("last_site", flat=True))
        return [
            {"uuid": site, "name": site, "isConnected": True,
             "isDisabled": False, "usersOnline": inside.count(site)}
            for site in sorted(set(Zone.objects.values_list("site", flat=True)))
        ]


class CardDeskAdapter(Controller):
    kind = "rfid"

    def list_users(self):
        return [{"id": str(row.ref), "name": row.name, "enabled": row.enabled,
                 "minutes": row.minutes + row.elapsed} for row in self.records]

    def get_client_config(self, identity):
        return self.lookup(identity).ref.hex[:12].upper()

"""Единые правила для кабинета, эмулятора и событий считывателей."""
from django.db.models import Q

from apps.monitoring.models import Terminal
from .models import CardPass, ControllerAccount, MobilePass


def sites_for(cfg, row):
    if not row:
        return set()
    if isinstance(cfg, CardPass):
        return {cfg.zone.site} if cfg.zone and cfg.zone.is_active else set()
    return {z.site for z in cfg.zones.all() if z.is_active and z.external_code in row.groups}


def identity(cfg):
    if isinstance(cfg, MobilePass):
        return ("mobile", cfg.admin_name)
    return ("rfid", cfg.card_id)


def account_key(row):
    return (row.kind, row.name if row.kind == "mobile" else str(row.ref))


def resident_accounts(subs):
    mobile = [c.admin_name for sub in subs for c in sub.mobile_passes.all()]
    cards = [c.card_id for sub in subs for c in sub.card_passes.all() if c.card_id]
    rows = ControllerAccount.objects.filter(
        Q(kind="mobile", name__in=mobile) | Q(kind="rfid", ref__in=cards)
    )
    return {account_key(r): r for r in rows}


def resident_access(subs):
    return {
        "accounts": resident_accounts(subs),
        "readers": list(Terminal.objects.filter(in_panel=True, is_hidden=False)),
    }


def pass_status(cfg, context):
    row = context["accounts"].get(identity(cfg))
    inside = bool(row and row.entered_at)
    sites = {row.last_site} if inside else sites_for(cfg, row)
    readers = [
        {"name": t.title, "site": t.site, "online": not t.faulty}
        for t in context["readers"] if row and t.site in sites and row.kind in t.methods
    ]
    return {
        "sites": sorted(sites),
        "readers": readers,
        "enabled": bool(row and row.enabled and sites),
        "inside": inside,
        "minutes": row.minutes + row.elapsed if row else None,
    }

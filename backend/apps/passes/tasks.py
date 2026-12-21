from __future__ import annotations

import logging
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.utils import timezone

from apps.users.notifications import send_telegram_message

from .adapters import PanelError, AccessAdapter, CardDeskAdapter
from .models import Subscription
from .services import (
    invalidate_acs_reconcile,
    suspend_subscription,
    sync_acs_users,
)

log = logging.getLogger(__name__)


@shared_task(name="passes.deactivate_expired_subscriptions")
def deactivate_expired_subscriptions(grace_days: int | None = None) -> dict:
    grace = settings.SUBSCRIPTION_GRACE_DAYS if grace_days is None else grace_days
    cutoff = timezone.now() - timedelta(days=grace)
    subs = list(
        Subscription.objects.filter(
            is_active=True, expires_at__isnull=False, expires_at__lt=cutoff
        )
    )


    acs = _try_adapter(AccessAdapter, "AccessControl")
    rfid = _try_adapter(CardDeskAdapter, "card-desk")

    suspended = failed = 0
    for sub in subs:
        try:
            suspend_subscription(sub, acs_adapter=acs, rfid_adapter=rfid)
            suspended += 1
        except PanelError as e:
            failed += 1
            log.error(
                "deactivate_expired: sub id=%s (%s) failed: %s", sub.id, sub.name, e
            )
    result = {
        "candidates": len(subs),
        "suspended": suspended,
        "failed": failed,
        "grace_days": grace,
    }
    log.info("deactivate_expired_subscriptions: %s", result)
    return result


def _try_adapter(cls, label):
    try:
        return cls()
    except PanelError as e:
        log.warning("deactivate_expired: %s adapter unavailable: %s", label, e)
        return None


@shared_task(name="passes.notify_expiring_subscriptions")
def notify_expiring_subscriptions() -> dict:
    thresholds = sorted(settings.SUBSCRIPTION_EXPIRY_NOTICE_DAYS)
    if not thresholds:
        return {"notified": 0, "reset": 0, "failed": 0}
    max_t = thresholds[-1]
    now = timezone.now()

    subs = Subscription.objects.filter(
        is_active=True,
        expires_at__isnull=False,
        user__telegram_id__isnull=False,
    ).select_related("user")

    notified = reset = failed = 0
    for sub in subs:
        days_left = (sub.expires_at - now).days
        if days_left > max_t:
            if sub.expiry_notified_days is not None:
                sub.expiry_notified_days = None
                sub.save(update_fields=["expiry_notified_days"])
                reset += 1
            continue
        if days_left < 0:
            continue
        threshold = next((t for t in thresholds if days_left <= t), None)
        if threshold is None:
            continue

        if sub.expiry_notified_days is not None and sub.expiry_notified_days <= threshold:
            continue
        if _send_expiry_notice(sub, days_left):
            sub.expiry_notified_days = threshold
            sub.save(update_fields=["expiry_notified_days"])
            notified += 1
        else:
            failed += 1

    result = {"notified": notified, "reset": reset, "failed": failed}
    log.info("notify_expiring_subscriptions: %s", result)
    return result


def _send_expiry_notice(sub, days_left: int) -> bool:
    date_str = timezone.localtime(sub.expires_at).strftime("%d.%m.%Y")
    if days_left <= 0:
        lead = f"Абонемент «{sub.name}» истекает сегодня ({date_str})."
    else:
        lead = f"Абонемент «{sub.name}» истекает {date_str} (осталось дней: {days_left})."
    text = lead + "\n\nПродлите абонемент, чтобы доступ не отключился."
    return send_telegram_message(sub.user.telegram_id, text)


@shared_task(name="passes.sync_acs_users")
def sync_acs_users_task() -> dict:
    try:
        report = sync_acs_users(push=settings.ACS_AUTO_SYNC_PUSH)
    except PanelError as e:
        log.warning("sync_acs_users_task: AccessControl unavailable: %s", e)
        return {"error": str(e)}
    invalidate_acs_reconcile()
    return report

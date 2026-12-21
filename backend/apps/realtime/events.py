from __future__ import annotations

import logging
import threading

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction

log = logging.getLogger(__name__)

GROUP = "manage"
TOPICS = frozenset({
    "users", "subscriptions", "passes", "invites", "plans", "zones", "acs",
    "monitoring",
})

_local = threading.local()


def _pending() -> set[str]:
    p = getattr(_local, "pending", None)
    if p is None:
        p = _local.pending = set()
    return p


def notify(*topics: str) -> None:
    topics_set = {t for t in topics if t in TOPICS}
    if not topics_set:
        return
    _pending().update(topics_set)


    transaction.on_commit(_flush)


def _flush() -> None:
    pending = _pending()
    topics = sorted(pending)
    pending.clear()
    if topics:
        send(topics)


def send(topics: list[str]) -> None:
    layer = get_channel_layer()
    if layer is None:
        return
    try:
        async_to_sync(layer.group_send)(
            GROUP, {"type": "manage.changed", "topics": topics},
        )
    except Exception as e:  # noqa: BLE001 — канал вторичен, данные уже в БД
        log.warning("realtime: не удалось разослать %s: %s", topics, e)

"""Одноразовые билеты на WebSocket.

Браузер не умеет слать заголовок Authorization в WebSocket-рукопожатии, а JWT
в URL мог бы попасть в журналы запросов. Поэтому админ с JWT берёт по REST билет
(случайная строка, живёт 30 с, гасится при первом использовании), и уже его
передаёт в `?ticket=`."""
from __future__ import annotations

import secrets

from django.core.cache import cache

TTL_SECONDS = 30
_PREFIX = "rt:ticket:"


def issue(user_id: int) -> str:
    ticket = secrets.token_urlsafe(32)
    cache.set(_PREFIX + ticket, user_id, TTL_SECONDS)
    return ticket


def consume(ticket: str) -> int | None:
    """user_id билета или None; билет после этого недействителен."""
    if not ticket or len(ticket) > 128:
        return None
    key = _PREFIX + ticket
    user_id = cache.get(key)
    if user_id is None:
        return None
    return user_id if cache.delete(key) else None

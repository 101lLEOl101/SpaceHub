"""Проверка внутренних запросов Telegram-бота."""
import hmac
import logging

from django.conf import settings
from rest_framework import status
from rest_framework.response import Response

log = logging.getLogger(__name__)


def require_bot_secret(request) -> Response | None:
    """None если bot_secret верный; иначе Response с ошибкой.

    - секрет не сконфигурен на бэке → 503 not_configured
    - неверный/отсутствует → 403 forbidden
    """
    provided = str(request.data.get("bot_secret") or "")
    if not settings.BOT_INTERNAL_SECRET:
        log.error("bot-api: BOT_INTERNAL_SECRET not configured")
        return Response(
            {"error": "not_configured"}, status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not hmac.compare_digest(provided.encode(), settings.BOT_INTERNAL_SECRET.encode()):
        log.warning(
            "bot-api: invalid bot_secret from %s", request.META.get("REMOTE_ADDR", "?"),
        )
        return Response({"error": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
    return None


def parse_telegram_id(raw) -> int | None:
    """telegram_id из тела запроса бота → положительный int; мусор → None.

    Без проверки строка вида "abc" долетала до BigIntegerField и давала 500.
    """
    if isinstance(raw, bool):
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None

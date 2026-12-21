"""Отправка сообщений резиденту в Telegram напрямую через Bot API.

Бэкенд шлёт сообщения (ссылка сброса пароля)
дёргая api.telegram.org/bot<BOT_TOKEN>/sendMessage — сам бот-процесс для этого
не нужен, достаточно токена. Единая точка, чтобы не дублировать HTTP-детали и
обработку ошибок по вьюхам/задачам.
"""
import logging

import requests
from django.conf import settings

log = logging.getLogger(__name__)


def send_telegram_message(chat_id, text, *, reply_markup=None, timeout=10) -> bool:
    """Отправить сообщение в Telegram. Возвращает True — доставлено (Telegram
    ответил ok), False — не сконфигурировано / сетевой сбой / Telegram вернул
    ошибку (детали в лог). Не бросает исключений: вызывающий сам решает,
    критичен ли сбой (откатить токен / просто пропустить уведомление)."""
    if not settings.BOT_TOKEN:
        log.error("send_telegram_message: BOT_TOKEN not configured")
        return False

    payload = {"chat_id": chat_id, "text": text}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{settings.BOT_TOKEN}/sendMessage",
            json=payload,
            timeout=timeout,
        )
    except requests.RequestException as e:
        # Только тип ошибки: текст исключения requests содержит URL запроса,
        # а в нём — /bot<BOT_TOKEN>/. log.exception выводил токен в логи.
        log.error("send_telegram_message: Telegram API unreachable (%s)", type(e).__name__)
        return False

    try:
        ok = resp.status_code == 200 and bool(resp.json().get("ok"))
    except ValueError:
        ok = False
    if not ok:
        log.error("send_telegram_message: Telegram returned %s", resp.status_code)
        return False
    return True

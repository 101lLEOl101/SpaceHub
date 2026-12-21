"""Проверка регистрации с коротким TTL. Ссылки на регистрацию и привязку доступны всем."""

import time

from aiogram import BaseMiddleware
from aiogram.types import CallbackQuery, Message, TelegramObject

from http_client import get_session

# tg_id -> (is_registered, expires_at_monotonic)
_status_cache: dict[int, tuple[bool, float]] = {}
_STATUS_TTL_SECONDS = 60


class RegisteredOnlyMiddleware(BaseMiddleware):
    async def __call__(self, handler, event: TelegramObject, data: dict):
        # Deep-link /start — пропускаем всегда (регистрация / привязка)
        if isinstance(event, Message) and event.text:
            if event.text.startswith("/start "):
                return await handler(event, data)

        user = event.from_user if hasattr(event, "from_user") else None
        if not user:
            return  # системное событие без резидента — игнорируем

        api_base_url = data.get("api_base_url", "")
        bot_internal_secret = data.get("bot_internal_secret", "")

        if not api_base_url or not bot_internal_secret:
            # Не можем проверить — пропускаем (dev-режим)
            return await handler(event, data)

        now = time.monotonic()
        cached = _status_cache.get(user.id)
        if cached is not None and cached[1] > now:
            registered = cached[0]
        else:
            try:
                session = get_session()
                async with session.post(
                    f"{api_base_url}/users/bot-user-status/",
                    json={
                        "bot_secret": bot_internal_secret,
                        "telegram_id": user.id,
                    },
                ) as resp:
                    code = resp.status
            except Exception:
                # Сеть упала — пропускаем (не кэшируем), чтобы не блокировать бота
                return await handler(event, data)

            # Кэшируем только однозначные ответы: 200 = зарегистрирован,
            # 404 = точно нет. Прочее (5xx-сбой бэкенда, 403/503-конфиг) —
            # временное: fail-open БЕЗ кэша, иначе на минуту вырубили бы резиденту
            # бота из-за мгновенного сбоя.
            if code == 200:
                registered = True
            elif code == 404:
                registered = False
            else:
                return await handler(event, data)
            _status_cache[user.id] = (registered, now + _STATUS_TTL_SECONDS)

        if registered:
            return await handler(event, data)

        # Резидент не найден — молча игнорируем
        if isinstance(event, CallbackQuery):
            await event.answer()

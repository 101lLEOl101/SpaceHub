"""Верификация Telegram WebApp initData."""
import hashlib
import hmac
import json
from urllib.parse import parse_qsl


def verify_telegram_init_data(init_data: str, bot_token: str) -> dict | None:
    """Проверяет HMAC-подпись `initData` от Telegram WebApp.

    Стандарт документации Telegram (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app):
    1. Парсим query-string в dict.
    2. Извлекаем `hash` — это и есть подпись.
    3. Собираем data_check_string = sorted(key=value) джойном через \\n.
    4. secret_key = HMAC_SHA256("WebAppData", bot_token)
    5. expected_hash = HMAC_SHA256(data_check_string, secret_key)
    6. compare_digest(expected_hash, hash).

    Возвращает распарсенный dict (с распарсенным `user` JSON) или None,
    если подпись невалидна или формат битый.
    """
    if not init_data or not bot_token:
        return None
    try:
        # parse_qsl с keep_blank_values=False, чтобы пустые поля не мешали
        parsed = dict(parse_qsl(init_data, strict_parsing=True))
    except ValueError:
        return None

    received_hash = parsed.pop("hash", None)
    if not received_hash:
        return None

    data_check_string = "\n".join(
        f"{k}={parsed[k]}" for k in sorted(parsed.keys())
    )
    secret_key = hmac.new(
        b"WebAppData", bot_token.encode(), hashlib.sha256
    ).digest()
    expected_hash = hmac.new(
        secret_key, data_check_string.encode(), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        return None

    # Распарсиваем user-JSON прямо здесь, чтобы caller не дублировал
    if "user" in parsed:
        try:
            parsed["user"] = json.loads(parsed["user"])
        except (json.JSONDecodeError, TypeError):
            return None

    return parsed

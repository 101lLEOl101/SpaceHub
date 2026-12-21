"""Проверка пароля валидаторами Django."""
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError


def password_error(new_password: str, user=None) -> str | None:
    """None если пароль валиден, иначе машиночитаемый код ошибки.

    Коды: `password_too_short` (< 8), `password_too_weak` (не прошёл прочие
    валидаторы — общий/числовой/похож на имя пользователя).
    """
    if not new_password or len(new_password) < 8:
        return "password_too_short"
    try:
        validate_password(new_password, user=user)
    except ValidationError:
        return "password_too_weak"
    return None

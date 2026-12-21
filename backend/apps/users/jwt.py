"""Выдача и отзыв сессий пользователя."""
from rest_framework_simplejwt.tokens import RefreshToken


def jwt_response_data(user) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        "ok": True,
        "username": user.username,
        "access": str(refresh.access_token),
        "refresh": str(refresh),
    }


def revoke_refresh_tokens(user) -> int:
    """Отозвать все выданные резиденту refresh-токены (в blacklist).

    Зовётся при смене/сбросе пароля: иначе украденная сессия жила бы ещё до
    7 дней (REFRESH_TOKEN_LIFETIME) и смена пароля её не обрывала. Access-токен
    доживает свои ≤2 ч — это ограничение stateless JWT. Возвращает число
    отозванных токенов.
    """
    from rest_framework_simplejwt.token_blacklist.models import (
        BlacklistedToken,
        OutstandingToken,
    )

    outstanding = OutstandingToken.objects.filter(user=user).exclude(
        blacklistedtoken__isnull=False,
    )
    tokens = list(outstanding)
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=t) for t in tokens], ignore_conflicts=True,
    )
    return len(tokens)

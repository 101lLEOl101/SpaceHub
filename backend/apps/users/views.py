import logging
import secrets
import time
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions, status
from rest_framework.generics import RetrieveAPIView
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from core.bot_auth import parse_telegram_id, require_bot_secret
from .models import User, new_link_token
from .serializers import UserMeSerializer
from .google_auth import verify_google_id_token, GoogleTokenError
from .jwt import jwt_response_data, revoke_refresh_tokens
from .notifications import send_telegram_message
from .passwords import password_error
from .telegram_auth import verify_telegram_init_data

logger = logging.getLogger(__name__)


class MeView(RetrieveAPIView):
    """GET — профиль; PATCH — обновление username / email / platforms."""
    serializer_class = UserMeSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        return self.request.user

    def patch(self, request, *args, **kwargs):
        serializer = self.get_serializer(
            self.get_object(), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class ChangePasswordView(APIView):
    """POST /api/users/me/change-password/ — установить или сменить пароль.

    Если у пользователя уже есть пароль (`has_usable_password`), требуется
    `old_password`. Если пароль не был установлен (чистый Google-резидент) —
    старый пароль не нужен.

    Троттл — чтобы украденным access-токеном нельзя было перебирать старый пароль.
    """
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        new_password = request.data.get("new_password", "")
        old_password = request.data.get("old_password", "")

        user = request.user
        err = password_error(new_password, user=user)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

        if user.has_usable_password():
            if not old_password or not user.check_password(old_password):
                return Response(
                    {"error": "wrong_old_password"},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        user.set_password(new_password)
        user.save(update_fields=["password"])
        # Старые сессии (в т.ч. украденные) обрываем; текущей отдаём новую пару.
        revoke_refresh_tokens(user)
        return Response(jwt_response_data(user))


class ChangePasswordByGoogleView(APIView):
    """POST /api/users/me/change-password-by-google/ — сменить пароль без старого.

    Подтверждение владения — свежий Google ID-токен, привязанный к тому же
    `google_sub`, что и у залогиненного резидента. Это даёт путь «я забыл
    текущий пароль, но Google у меня под рукой».

    Безопасность:
    - JWT обязателен (IsAuthenticated);
    - Google ID-токен проверяется через verify_google_id_token и должен
      совпасть с `user.google_sub` — атакующий, у которого только JWT,
      не может подделать токен Google.
    - Атакующий, у которого и так есть Google-аккаунт жертвы, уже владеет
      аккаунтом через `/auth/google/` — эндпоинт не расширяет его возможности.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        new_password = request.data.get("new_password", "") or ""
        credential = request.data.get("id_token", "") or ""

        user = request.user
        err = password_error(new_password, user=user)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

        if not user.google_sub:
            return Response(
                {"error": "google_not_linked"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            info = verify_google_id_token(credential)
        except GoogleTokenError as e:
            return Response({"error": e.code}, status=status.HTTP_400_BAD_REQUEST)

        if info["sub"] != user.google_sub:
            return Response(
                {"error": "google_account_mismatch"},
                status=status.HTTP_403_FORBIDDEN,
            )

        user.set_password(new_password)
        user.save(update_fields=["password"])
        revoke_refresh_tokens(user)
        return Response(jwt_response_data(user))


class ResetPasswordByGoogleView(APIView):
    """POST /api/users/reset-password-by-google/ — сброс пароля без авторизации.

    Для страницы логина: пользователь забыл пароль, но Google привязан.
    Подтверждает владение Google-аккаунтом → задаёт новый пароль → сразу
    получает JWT-пару.

    Безопасность: эквивалент GoogleLoginView (вход по Google) + смена пароля
    в одном шаге. Если злоумышленник владеет Google-аккаунтом жертвы, он и
    так может войти через /api/auth/google/, поэтому дополнительного
    расширения поверхности атаки нет.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        credential = request.data.get("id_token", "") or ""
        new_password = request.data.get("new_password", "") or ""

        err = password_error(new_password)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

        try:
            info = verify_google_id_token(credential)
        except GoogleTokenError as e:
            return Response({"error": e.code}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.get(google_sub=info["sub"])
        except User.DoesNotExist:
            return Response(
                {"error": "user_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        user.set_password(new_password)
        user.save(update_fields=["password"])
        revoke_refresh_tokens(user)

        return Response(jwt_response_data(user))


class TokenObtainPairWithTelegramHintView(TokenObtainPairView):
    """Кастомная замена стандартному /api/auth/token/.

    При неудачной попытке логина смотрим на резидента: если у него привязан
    Telegram, но пароль не установлен (`unusable_password`) — отдаём
    `{"reason": "telegram_only", "bot_url": ...}` с кодом 400. Фронтенд
    показывает кнопку deep-link на бота вместо «неверный пароль».

    Минор-leak: атакующий, угадавший имя telegram-only резидента, узнает что
    резидент существует и telegram-only. Это эквивалентно тому, что он уже
    может узнать через попытку обычного логина (sub-second timing
    отличается). UX-выгода (понятная подсказка) перевешивает.
    """
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request, *args, **kwargs):
        try:
            return super().post(request, *args, **kwargs)
        except exceptions.AuthenticationFailed:
            username = (request.data.get("username", "") or "").strip()
            if username and settings.BOT_USERNAME:
                user = User.objects.filter(username=username).first()
                if user and user.telegram_id and not user.has_usable_password():
                    return Response(
                        {
                            "reason": "telegram_only",
                            "bot_url": f"https://t.me/{settings.BOT_USERNAME}",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            raise


class BotInitLoginView(APIView):
    """POST /api/users/bot-init-login/ — вызывается ботом.

    Body: {bot_secret, telegram_id}
    Генерит одноразовый login-token c TTL `LOGIN_TOKEN_TTL_SECONDS` (по
    умолчанию 60 секунд) и возвращает URL `<FRONTEND_URL>/login-tg?token=...`.
    Бот отправляет эту ссылку резиденту inline-кнопкой «Войти».

    Защита: `BOT_INTERNAL_SECRET` через `hmac.compare_digest` — иначе
    эндпоинт превратился бы в оракул для захвата любого аккаунта по
    `telegram_id`.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        telegram_id = request.data.get("telegram_id")

        err = require_bot_secret(request)
        if err is not None:
            return err
        if not settings.FRONTEND_URL:
            logger.error("bot-init-login: FRONTEND_URL not configured")
            return Response(
                {"error": "not_configured"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if telegram_id is None:
            return Response(
                {"error": "missing_telegram_id"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            user = User.objects.get(telegram_id=telegram_id)
        except User.DoesNotExist:
            return Response(
                {"error": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        token = secrets.token_urlsafe(32)
        ttl_seconds = settings.LOGIN_TOKEN_TTL_SECONDS
        user.login_token = token
        user.login_token_expires_at = timezone.now() + timedelta(seconds=ttl_seconds)
        user.save(update_fields=["login_token", "login_token_expires_at"])

        url = f"{settings.FRONTEND_URL.rstrip('/')}/login-tg?token={token}"
        return Response({"url": url, "ttl_seconds": ttl_seconds})


class TelegramTokenLoginView(APIView):
    """POST /api/auth/telegram-token/ — обмен login-token на JWT-пару.

    Body: {token}
    Атомарно «сжигает» токен: select_for_update + save с очисткой полей.
    Просроченный/повторный токен → 410 Gone.

    Возвращает JWT-пару + username, как и остальные точки входа на сайт.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        token = (request.data.get("token", "") or "").strip()
        if not token:
            return Response(
                {"error": "missing_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            try:
                user = User.objects.select_for_update().get(login_token=token)
            except User.DoesNotExist:
                return Response(
                    {"error": "invalid_token"},
                    status=status.HTTP_410_GONE,
                )

            expired = (
                not user.login_token_expires_at
                or user.login_token_expires_at < timezone.now()
            )
            # «Сжигаем» токен в обоих случаях — после использования и при
            # просрочке. Save до return, чтобы expired-токен не висел в БД.
            user.login_token = None
            user.login_token_expires_at = None
            user.save(update_fields=["login_token", "login_token_expires_at"])

            if expired:
                return Response(
                    {"error": "token_expired"},
                    status=status.HTTP_410_GONE,
                )

        return Response(jwt_response_data(user))


class TelegramInitDataLoginView(APIView):
    """POST /api/auth/telegram-init/ — авто-логин через Telegram Mini App.

    Body: {init_data: "<raw initData query string из window.Telegram.WebApp>"}

    Шаги:
    1. Проверяем HMAC-подпись через `BOT_TOKEN`.
    2. Проверяем `auth_date` ≤ `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` (по умолчанию 5 мин)
       — защита от replay перехваченной initData.
    3. Достаём `user.id` из распарсенных данных, ищем User по `telegram_id`.
    4. Возвращаем JWT-пару.

    Никаких токенов в БД, никаких TTL'ов на стороне приложения.
    Кнопка в боте — `WebAppInfo(url="<host>/tg-auth")`, работает
    многократно: каждое открытие WebApp генерит свежий `initData`.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        init_data = request.data.get("init_data", "") or ""

        if not settings.BOT_TOKEN:
            logger.error("telegram-init-login: BOT_TOKEN not configured")
            return Response(
                {"error": "not_configured"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not init_data:
            return Response(
                {"error": "missing_init_data"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        parsed = verify_telegram_init_data(init_data, settings.BOT_TOKEN)
        if parsed is None:
            logger.warning(
                "telegram-init-login: invalid signature from %s",
                request.META.get("REMOTE_ADDR", "?"),
            )
            return Response(
                {"error": "invalid_signature"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        # Replay-защита: auth_date — UNIX-timestamp когда Telegram сгенерил initData
        try:
            auth_date = int(parsed.get("auth_date", "0"))
        except (TypeError, ValueError):
            return Response(
                {"error": "invalid_auth_date"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        age = int(time.time()) - auth_date
        max_age = settings.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS
        if age < 0 or age > max_age:
            logger.info(
                "telegram-init-login: stale initData (age=%ss > max=%ss)", age, max_age,
            )
            return Response(
                {"error": "stale_init_data"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        tg_user = parsed.get("user") or {}
        tg_id = tg_user.get("id")
        if not tg_id:
            return Response(
                {"error": "missing_user"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            user = User.objects.get(telegram_id=tg_id)
        except User.DoesNotExist:
            # Намеренно не создаём резидентов автоматически — регистрация только
            # через инвайт-ссылку. Резидент с непривязанным TG не должен
            # авторизоваться через initData.
            return Response(
                {"error": "user_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(jwt_response_data(user))


class WebRequestTelegramResetView(APIView):
    """POST /api/users/me/request-telegram-reset/ — отправить себе ссылку сброса в Telegram.

    Залогиненный web-резидент, у которого привязан Telegram, жмёт кнопку — бэкенд
    генерит одноразовый токен и посылает в его Telegram-чат ссылку
    `/set-password?token=...`. Это второй фактор: чтобы воспользоваться
    ссылкой, атакующему нужен и JWT жертвы, и её Telegram.

    Бэкенд дергает Telegram Bot API напрямую через BOT_TOKEN, без посредничества
    bot-сервиса — так проще и меньше движущихся частей.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if not user.telegram_id:
            return Response(
                {"error": "telegram_not_linked"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not settings.BOT_TOKEN or not settings.FRONTEND_URL:
            logger.error(
                "web-request-telegram-reset: BOT_TOKEN or FRONTEND_URL not configured"
            )
            return Response(
                {"error": "not_configured"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        token = secrets.token_urlsafe(32)
        ttl_minutes = settings.PASSWORD_RESET_TOKEN_TTL_MINUTES
        user.password_reset_token = token
        user.password_reset_expires_at = timezone.now() + timedelta(minutes=ttl_minutes)
        user.save(update_fields=["password_reset_token", "password_reset_expires_at"])

        url = f"{settings.FRONTEND_URL.rstrip('/')}/set-password?token={token}"
        text = (
            "Вы запросили смену пароля для веб-страницы.\n\n"
            f"Нажмите кнопку ниже (действует {ttl_minutes} мин).\n\n"
            "Если это были не вы — проигнорируйте сообщение, ссылка "
            "станет недействительной автоматически."
        )
        sent = send_telegram_message(
            user.telegram_id,
            text,
            reply_markup={
                "inline_keyboard": [
                    [{"text": "Установить новый пароль", "url": url}]
                ]
            },
        )
        if not sent:
            # Откатываем токен, чтобы не висел зря в БД
            user.password_reset_token = None
            user.password_reset_expires_at = None
            user.save(update_fields=["password_reset_token", "password_reset_expires_at"])
            return Response(
                {"error": "telegram_send_failed"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response({"ok": True, "ttl_minutes": ttl_minutes})


class LinkTelegramView(APIView):
    """POST /api/users/link-telegram/ — бот привязывает Telegram по link_token.

    Body: {bot_secret, token, telegram_id}

    Только бот может использовать ссылку. После привязки токен меняется.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        err = require_bot_secret(request)
        if err is not None:
            return err

        token = request.data.get("token", "") or ""
        telegram_id = parse_telegram_id(request.data.get("telegram_id"))
        if not token or telegram_id is None:
            return Response(
                {"error": "token and telegram_id required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            try:
                user = User.objects.select_for_update().get(link_token=token)
            except User.DoesNotExist:
                return Response(
                    {"error": "invalid_token"},
                    status=status.HTTP_404_NOT_FOUND,
                )
            # Already linked to this same person — just confirm
            if user.telegram_id == telegram_id:
                return Response({"ok": True, "username": user.username, "already": True})
            # Already linked to someone else
            if user.telegram_id is not None:
                return Response(
                    {"error": "already_linked"},
                    status=status.HTTP_409_CONFLICT,
                )
            # Check if this telegram_id is already linked to a different account
            if User.objects.filter(telegram_id=telegram_id).exists():
                return Response(
                    {"error": "telegram_already_used"},
                    status=status.HTTP_409_CONFLICT,
                )
            user.telegram_id = telegram_id
            user.link_token = new_link_token()
            user.save(update_fields=["telegram_id", "link_token"])
        return Response({"ok": True, "username": user.username})


class GoogleLoginView(APIView):
    """POST /api/auth/google/ — вход по Google ID-токену.

    Намеренно НЕ создаёт новых пользователей — регистрация идёт только через инвайт.
    Ищем строго по `google_sub`, чтобы один пароль-аккаунт не могли захватить через
    совпадение email.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        try:
            info = verify_google_id_token(request.data.get("id_token", ""))
        except GoogleTokenError as e:
            return Response({"error": e.code}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.get(google_sub=info["sub"])
        except User.DoesNotExist:
            return Response(
                {"error": "user_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(jwt_response_data(user))


class LinkGoogleView(APIView):
    """POST /api/users/link-google/ — привязать Google к уже аутентифицированному аккаунту."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            info = verify_google_id_token(request.data.get("id_token", ""))
        except GoogleTokenError as e:
            return Response({"error": e.code}, status=status.HTTP_400_BAD_REQUEST)

        user = request.user
        if user.google_sub:
            return Response(
                {"error": "already_linked"},
                status=status.HTTP_409_CONFLICT,
            )

        sub = info["sub"]
        email = info["email"]

        if User.objects.filter(google_sub=sub).exclude(pk=user.pk).exists():
            return Response(
                {"error": "google_already_used"},
                status=status.HTTP_409_CONFLICT,
            )
        if User.objects.filter(email=email).exclude(pk=user.pk).exists():
            return Response(
                {"error": "email_already_used"},
                status=status.HTTP_409_CONFLICT,
            )

        user.google_sub = sub
        update_fields = ["google_sub"]
        if not user.email:
            user.email = email
            update_fields.append("email")
        user.save(update_fields=update_fields)
        return Response({"ok": True})


class UnlinkGoogleView(APIView):
    """POST /api/users/unlink-google/ — отвязать Google.

    Запрещено, если у пользователя не установлен пароль — иначе он залочит себя.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if not user.google_sub:
            return Response(
                {"error": "not_linked"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.has_usable_password():
            return Response(
                {"error": "password_required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.google_sub = None
        user.save(update_fields=["google_sub"])
        return Response({"ok": True})


class UnlinkTelegramView(APIView):
    """POST /api/users/unlink-telegram/ — отвязать Telegram от аккаунта.

    Работает только из веб-сессии (требуется JWT). После отвязки резидент может
    заново привязать любой другой Telegram через новый `link_token` (старый
    меняется, чтобы прежняя ссылка из чата больше ничего не привязывала).

    Запрещено, если других способов входа нет (ни пароля, ни Google) —
    иначе резидент запрёт себя, как и в UnlinkGoogleView.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if not user.telegram_id:
            return Response(
                {"error": "not_linked"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.has_usable_password() and not user.google_sub:
            return Response(
                {"error": "password_required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.telegram_id = None
        user.link_token = new_link_token()
        user.save(update_fields=["telegram_id", "link_token"])
        return Response({"ok": True})


class BotUserStatusView(APIView):
    """POST /api/users/bot-user-status/ — бот проверяет статус резидента.

    Body: {bot_secret, telegram_id}
    Возвращает {has_password, username}. Защита через BOT_INTERNAL_SECRET,
    чтобы нельзя было перебирать привязанные telegram_id.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        telegram_id = request.data.get("telegram_id")

        err = require_bot_secret(request)
        if err is not None:
            return err

        if telegram_id is None:
            return Response(
                {"error": "missing_telegram_id"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            user = User.objects.get(telegram_id=telegram_id)
        except User.DoesNotExist:
            return Response(
                {"error": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response({
            "has_password": user.has_usable_password(),
            "username": user.username,
        })


class BotInitPasswordResetView(APIView):
    """POST /api/users/bot-init-password-reset/ — вызывается ботом.

    Body: {bot_secret, telegram_id}
    Генерит одноразовый токен для резидента, сохраняет его с TTL и возвращает
    ссылку на фронтенд `/set-password?token=...`. Бот затем пересылает эту
    ссылку пользователю в чат.

    Защита через общий секрет `BOT_INTERNAL_SECRET` — без него эндпоинт
    был бы оракулом для захвата любого аккаунта по `telegram_id`.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        telegram_id = request.data.get("telegram_id")

        err = require_bot_secret(request)
        if err is not None:
            return err
        if not settings.FRONTEND_URL:
            logger.error("bot-init-password-reset: FRONTEND_URL not configured")
            return Response(
                {"error": "not_configured"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if telegram_id is None:
            return Response(
                {"error": "missing_telegram_id"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            user = User.objects.get(telegram_id=telegram_id)
        except User.DoesNotExist:
            # Не отличаем «нет резидента» от других ошибок — чтобы нельзя было
            # по ответу перебирать, какие telegram_id привязаны.
            return Response(
                {"error": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        token = secrets.token_urlsafe(32)
        ttl_minutes = settings.PASSWORD_RESET_TOKEN_TTL_MINUTES
        user.password_reset_token = token
        user.password_reset_expires_at = timezone.now() + timedelta(minutes=ttl_minutes)
        user.save(update_fields=["password_reset_token", "password_reset_expires_at"])

        url = f"{settings.FRONTEND_URL.rstrip('/')}/set-password?token={token}"
        return Response({"url": url, "ttl_minutes": ttl_minutes})


class SetPasswordByTokenView(APIView):
    """POST /api/users/set-password-by-token/ — вызывается фронтом.

    Body: {token, new_password}
    Находит резидента по `password_reset_token`, проверяет срок действия,
    ставит новый пароль, обнуляет токен и возвращает JWT-пару, чтобы
    резидент сразу оказался залогинен на фронте.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        token = request.data.get("token", "") or ""
        new_password = request.data.get("new_password", "") or ""

        if not token:
            return Response(
                {"error": "missing_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        err = password_error(new_password)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.get(password_reset_token=token)
        except User.DoesNotExist:
            return Response(
                {"error": "invalid_token"},
                status=status.HTTP_404_NOT_FOUND,
            )

        if (
            not user.password_reset_expires_at
            or user.password_reset_expires_at < timezone.now()
        ):
            # Чистим просроченный токен, чтобы он не болтался в БД.
            user.password_reset_token = None
            user.password_reset_expires_at = None
            user.save(update_fields=["password_reset_token", "password_reset_expires_at"])
            return Response(
                {"error": "token_expired"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)
        user.password_reset_token = None
        user.password_reset_expires_at = None
        user.save(update_fields=[
            "password", "password_reset_token", "password_reset_expires_at",
        ])
        revoke_refresh_tokens(user)

        return Response(jwt_response_data(user))


class LogoutView(APIView):
    """POST /api/auth/logout/ {refresh} — отозвать refresh-токен этой сессии.

    Credential здесь — сам refresh, поэтому AllowAny. Битый/уже
    отозванный токен — тоже 200: выход должен быть идемпотентным и не
    подсказывать, валиден ли токен.
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        raw = request.data.get("refresh") or ""
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except TokenError:
                pass
        return Response({"ok": True})

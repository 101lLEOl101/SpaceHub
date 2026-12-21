"""Тесты вью входа: JWT obtain + telegram-hint, Google login, telegram-init, telegram-token."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from datetime import timedelta

from .helpers import build_init_data

User = get_user_model()
BOT_TOKEN = "123456:test-bot-token"


class TokenObtainWithTelegramHintTests(TestCase):
    def test_password_user_logs_in(self):
        User.objects.create_user(username="alice", password="secret123")
        resp = self.client.post(
            reverse("token_obtain"),
            data={"username": "alice", "password": "secret123"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())

    def test_wrong_password_is_401(self):
        User.objects.create_user(username="alice", password="secret123")
        resp = self.client.post(
            reverse("token_obtain"),
            data={"username": "alice", "password": "WRONG"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)

    @override_settings(BOT_USERNAME="spacehub_bot")
    def test_telegram_only_user_gets_hint(self):
        """Резидент с telegram_id и без пароля → 400 telegram_only + bot_url."""
        User.objects.create_user(username="tguser", telegram_id=777)
        resp = self.client.post(
            reverse("token_obtain"),
            data={"username": "tguser", "password": "whatever"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)
        body = resp.json()
        self.assertEqual(body["reason"], "telegram_only")
        self.assertEqual(body["bot_url"], "https://t.me/spacehub_bot")

    @override_settings(BOT_USERNAME="spacehub_bot")
    def test_unknown_user_no_hint(self):
        """Несуществующий резидент не должен получать telegram-подсказку → 401."""
        resp = self.client.post(
            reverse("token_obtain"),
            data={"username": "ghost", "password": "x"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)


class GoogleLoginViewTests(TestCase):
    @patch("apps.users.views.verify_google_id_token")
    def test_existing_user_logs_in(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        User.objects.create_user(username="g", google_sub="sub-1")
        resp = self.client.post(
            reverse("auth-google"),
            data={"id_token": "tok"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())

    @patch("apps.users.views.verify_google_id_token")
    def test_unknown_google_sub_404(self, mock_verify):
        mock_verify.return_value = {"sub": "nope", "email": "a@example.test"}
        resp = self.client.post(
            reverse("auth-google"),
            data={"id_token": "tok"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 404)
        self.assertEqual(resp.json()["error"], "user_not_found")

    @patch("apps.users.views.verify_google_id_token")
    def test_invalid_token_400(self, mock_verify):
        from apps.users.google_auth import GoogleTokenError
        mock_verify.side_effect = GoogleTokenError("invalid_token")
        resp = self.client.post(
            reverse("auth-google"),
            data={"id_token": "bad"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "invalid_token")


@override_settings(BOT_TOKEN=BOT_TOKEN, TELEGRAM_INIT_DATA_MAX_AGE_SECONDS=300)
class TelegramInitDataLoginTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="tg", telegram_id=42)
        self.url = reverse("auth-telegram-init")

    def test_valid_init_data_logs_in(self):
        init = build_init_data(BOT_TOKEN, user={"id": 42, "first_name": "T"})
        resp = self.client.post(
            self.url, data={"init_data": init}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())

    def test_invalid_signature_401(self):
        init = build_init_data("wrong-token", user={"id": 42})
        resp = self.client.post(
            self.url, data={"init_data": init}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)
        self.assertEqual(resp.json()["error"], "invalid_signature")

    def test_stale_init_data_401(self):
        old = int((timezone.now() - timedelta(minutes=10)).timestamp())
        init = build_init_data(BOT_TOKEN, user={"id": 42}, auth_date=old)
        resp = self.client.post(
            self.url, data={"init_data": init}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 401)
        self.assertEqual(resp.json()["error"], "stale_init_data")

    def test_unknown_telegram_id_404(self):
        init = build_init_data(BOT_TOKEN, user={"id": 99999})
        resp = self.client.post(
            self.url, data={"init_data": init}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 404)
        self.assertEqual(resp.json()["error"], "user_not_found")

    def test_missing_init_data_400(self):
        resp = self.client.post(
            self.url, data={"init_data": ""}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "missing_init_data")

    def test_missing_user_field_400(self):
        init = build_init_data(BOT_TOKEN)  # no user
        resp = self.client.post(
            self.url, data={"init_data": init}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "missing_user")

    @override_settings(BOT_TOKEN="")
    def test_not_configured_503(self):
        resp = self.client.post(
            self.url, data={"init_data": "x"}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 503)


@override_settings(FRONTEND_URL="https://spacehub.example", LOGIN_TOKEN_TTL_SECONDS=60)
class TelegramTokenLoginTests(TestCase):
    def setUp(self):
        self.url = reverse("auth-telegram-token")

    def _user_with_token(self, token="login-tok", expires_in=60):
        user = User.objects.create_user(username="tg", telegram_id=5)
        user.login_token = token
        user.login_token_expires_at = timezone.now() + timedelta(seconds=expires_in)
        user.save()
        return user

    def test_valid_token_burns_and_returns_jwt(self):
        user = self._user_with_token()
        resp = self.client.post(
            self.url, data={"token": "login-tok"}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())
        user.refresh_from_db()
        self.assertIsNone(user.login_token)

    def test_reused_token_410(self):
        self._user_with_token()
        self.client.post(self.url, data={"token": "login-tok"},
                         content_type="application/json")
        resp = self.client.post(self.url, data={"token": "login-tok"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 410)

    def test_expired_token_410_and_burned(self):
        user = self._user_with_token(expires_in=-10)
        resp = self.client.post(
            self.url, data={"token": "login-tok"}, content_type="application/json",
        )
        self.assertEqual(resp.status_code, 410)
        self.assertEqual(resp.json()["error"], "token_expired")
        user.refresh_from_db()
        self.assertIsNone(user.login_token)

    def test_missing_token_400(self):
        resp = self.client.post(self.url, data={"token": ""},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 400)


@override_settings(BOT_INTERNAL_SECRET="sek", FRONTEND_URL="https://spacehub.example",
                   LOGIN_TOKEN_TTL_SECONDS=60)
class BotInitLoginTests(TestCase):
    def setUp(self):
        self.url = reverse("bot-init-login")
        self.user = User.objects.create_user(username="tg", telegram_id=8)

    def test_valid_request_returns_url(self):
        resp = self.client.post(
            self.url, data={"bot_secret": "sek", "telegram_id": 8},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertIn("/login-tg?token=", body["url"])
        self.assertEqual(body["ttl_seconds"], 60)
        self.user.refresh_from_db()
        self.assertTrue(self.user.login_token)

    def test_wrong_secret_403(self):
        resp = self.client.post(
            self.url, data={"bot_secret": "bad", "telegram_id": 8},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_unknown_telegram_id_404(self):
        resp = self.client.post(
            self.url, data={"bot_secret": "sek", "telegram_id": 9999},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 404)

    @override_settings(BOT_INTERNAL_SECRET="")
    def test_not_configured_503(self):
        resp = self.client.post(
            self.url, data={"bot_secret": "", "telegram_id": 8},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 503)


class AuthThrottleTests(TestCase):
    """Троттлинг login-эндпоинта (scope=auth). В обычном тест-прогоне троттл
    выключен (settings.TESTING обнуляет рейты), поэтому включаем низкий рейт,
    подменяя THROTTLE_RATES прямо на классе троттла — DRF привязывает этот
    словарь на этапе импорта, и override_settings его уже не достаёт."""

    def setUp(self):
        from django.core.cache import cache
        from rest_framework.throttling import ScopedRateThrottle
        cache.clear()
        self._orig_rates = ScopedRateThrottle.THROTTLE_RATES
        ScopedRateThrottle.THROTTLE_RATES = {
            "auth": "3/min", "password_reset": "3/min", "register": "3/min",
        }

    def tearDown(self):
        from rest_framework.throttling import ScopedRateThrottle
        ScopedRateThrottle.THROTTLE_RATES = self._orig_rates

    def test_login_throttled_after_limit(self):
        url = reverse("token_obtain")
        codes = [
            self.client.post(
                url, data={"username": "x", "password": "y"},
                content_type="application/json",
            ).status_code
            for _ in range(6)
        ]
        # Первые 3 попытки — 401 (неверный пароль), дальше — 429.
        self.assertIn(429, codes)
        self.assertEqual(codes[-1], 429)


class JwtRotationTests(TestCase):
    """ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION: refresh отдаёт новый
    refresh, старый попадает в blacklist и переиспользованию не подлежит."""

    def test_refresh_rotates_and_old_is_blacklisted(self):
        User.objects.create_user(username="alice", password="secret123")
        obtain = self.client.post(
            reverse("token_obtain"),
            data={"username": "alice", "password": "secret123"},
            content_type="application/json",
        )
        old_refresh = obtain.json()["refresh"]

        rotated = self.client.post(
            reverse("token_refresh"),
            data={"refresh": old_refresh},
            content_type="application/json",
        )
        self.assertEqual(rotated.status_code, 200)
        new_refresh = rotated.json().get("refresh")
        self.assertTrue(new_refresh)
        self.assertNotEqual(new_refresh, old_refresh)

        # Повторное использование старого refresh — 401 (в blacklist).
        reused = self.client.post(
            reverse("token_refresh"),
            data={"refresh": old_refresh},
            content_type="application/json",
        )
        self.assertEqual(reused.status_code, 401)

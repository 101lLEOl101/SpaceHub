"""Тесты вью привязки/отвязки + bot-эндпоинтов: link/unlink telegram/google,
bot-user-status, bot-init-password-reset, MeView."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.users.google_auth import GoogleTokenError

User = get_user_model()


class MeViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("user-me")

    def test_get_profile(self):
        user = User.objects.create_user(username="alice", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.get(self.url)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["username"], "alice")

    def test_patch_updates_platforms(self):
        user = User.objects.create_user(username="alice", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.patch(self.url, {"platforms": ["exit"]}, format="json")
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.platforms, ["exit"])

    def test_anonymous_denied(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)


@override_settings(BOT_INTERNAL_SECRET="sek")
class LinkTelegramViewTests(TestCase):
    def setUp(self):
        self.url = reverse("link-telegram")

    def test_links_by_link_token(self):
        user = User.objects.create_user(username="u", link_token="lt-1")
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "lt-1", "telegram_id": 100},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.telegram_id, 100)
        # Ссылка одноразовая: после привязки токен сменился.
        self.assertNotEqual(user.link_token, "lt-1")
        self.assertTrue(user.link_token)

    def test_idempotent_same_telegram(self):
        User.objects.create_user(username="u", link_token="lt-1", telegram_id=100)
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "lt-1", "telegram_id": 100},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["already"])

    def test_account_already_linked_to_other_409(self):
        User.objects.create_user(username="u", link_token="lt-1", telegram_id=100)
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "lt-1", "telegram_id": 200},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "already_linked")

    def test_telegram_id_used_elsewhere_409(self):
        User.objects.create_user(username="owner", telegram_id=300)
        User.objects.create_user(username="u", link_token="lt-1")
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "lt-1", "telegram_id": 300},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "telegram_already_used")

    def test_invalid_token_404(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "ghost", "telegram_id": 1},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 404)

    def test_missing_fields_400(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": "lt-1"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 400)

    def test_requires_bot_secret(self):
        """Без секрета бота привязать нельзя — иначе утёкшая ссылка = чужой аккаунт."""
        user = User.objects.create_user(username="u", link_token="lt-1")
        for secret in (None, "wrong"):
            data = {"token": "lt-1", "telegram_id": 100}
            if secret is not None:
                data["bot_secret"] = secret
            resp = self.client.post(self.url, data=data, content_type="application/json")
            self.assertEqual(resp.status_code, 403)
        user.refresh_from_db()
        self.assertIsNone(user.telegram_id)

    def test_garbage_telegram_id_400(self):
        User.objects.create_user(username="u", link_token="lt-1")
        resp = self.client.post(
            self.url, data={"bot_secret": "sek", "token": "lt-1", "telegram_id": "abc"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 400)


class UnlinkTelegramViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("unlink-telegram")

    def test_unlinks(self):
        user = User.objects.create_user(username="u", telegram_id=100, password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertIsNone(user.telegram_id)

    def test_unlink_rotates_link_token(self):
        user = User.objects.create_user(
            username="u", telegram_id=100, password="pw123456", link_token="lt-old",
        )
        self.client.force_authenticate(user)
        self.assertEqual(self.client.post(self.url, {}).status_code, 200)
        user.refresh_from_db()
        self.assertNotEqual(user.link_token, "lt-old")

    def test_telegram_only_user_cannot_lock_himself_out(self):
        """Нет ни пароля, ни Google — отвязка Telegram запрещена."""
        user = User.objects.create_user(username="u", telegram_id=100)
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "password_required")
        user.refresh_from_db()
        self.assertEqual(user.telegram_id, 100)

    def test_google_user_without_password_can_unlink(self):
        user = User.objects.create_user(username="u", telegram_id=100, google_sub="g-1")
        self.client.force_authenticate(user)
        self.assertEqual(self.client.post(self.url, {}).status_code, 200)

    def test_not_linked_400(self):
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 400)


class LinkGoogleViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("link-google")

    @patch("apps.users.views.verify_google_id_token")
    def test_links_google(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "new@example.test"}
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"id_token": "tok"})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.google_sub, "sub-1")
        self.assertEqual(user.email, "new@example.test")

    @patch("apps.users.views.verify_google_id_token")
    def test_already_linked_409(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        user = User.objects.create_user(username="u", google_sub="existing", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"id_token": "tok"})
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "already_linked")

    @patch("apps.users.views.verify_google_id_token")
    def test_google_used_by_other_409(self, mock_verify):
        mock_verify.return_value = {"sub": "taken-sub", "email": "a@example.test"}
        User.objects.create_user(username="owner", google_sub="taken-sub")
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"id_token": "tok"})
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "google_already_used")

    @patch("apps.users.views.verify_google_id_token")
    def test_invalid_token_400(self, mock_verify):
        mock_verify.side_effect = GoogleTokenError("invalid_token")
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"id_token": "bad"})
        self.assertEqual(resp.status_code, 400)


class UnlinkGoogleViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("unlink-google")

    def test_unlinks_when_password_set(self):
        user = User.objects.create_user(username="u", google_sub="s1", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertIsNone(user.google_sub)

    def test_blocked_without_password(self):
        """Без пароля отвязка Google залочила бы резидента → запрет."""
        user = User.objects.create_user(username="u", google_sub="s1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "password_required")

    def test_not_linked_400(self):
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "not_linked")


@override_settings(BOT_INTERNAL_SECRET="sek")
class BotUserStatusViewTests(TestCase):
    def setUp(self):
        self.url = reverse("bot-user-status")

    def test_returns_has_password(self):
        User.objects.create_user(username="u", telegram_id=1, password="pw123456")
        resp = self.client.post(self.url, data={"bot_secret": "sek", "telegram_id": 1},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["has_password"])

    def test_wrong_secret_403(self):
        resp = self.client.post(self.url, data={"bot_secret": "bad", "telegram_id": 1},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 403)

    def test_unknown_user_404(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "telegram_id": 999},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 404)

    @override_settings(BOT_INTERNAL_SECRET="")
    def test_not_configured_503(self):
        resp = self.client.post(self.url, data={"bot_secret": "", "telegram_id": 1},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 503)


@override_settings(BOT_INTERNAL_SECRET="sek", FRONTEND_URL="https://spacehub.example",
                   PASSWORD_RESET_TOKEN_TTL_MINUTES=15)
class BotInitPasswordResetViewTests(TestCase):
    def setUp(self):
        self.url = reverse("bot-init-password-reset")
        self.user = User.objects.create_user(username="u", telegram_id=2)

    def test_returns_set_password_url(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "telegram_id": 2},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("/set-password?token=", resp.json()["url"])
        self.user.refresh_from_db()
        self.assertTrue(self.user.password_reset_token)

    def test_wrong_secret_403(self):
        resp = self.client.post(self.url, data={"bot_secret": "bad", "telegram_id": 2},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 403)

    def test_unknown_user_404(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "telegram_id": 999},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 404)

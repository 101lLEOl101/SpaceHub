"""Тесты вью смены/сброса пароля: change-password(+google), reset-by-google,
set-password-by-token, request-telegram-reset."""
from unittest.mock import patch, MagicMock

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from datetime import timedelta
from rest_framework.test import APIClient

from apps.users.google_auth import GoogleTokenError

User = get_user_model()


class ChangePasswordViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("change-password")

    def test_password_user_needs_correct_old_password(self):
        user = User.objects.create_user(username="a", password="oldpass1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"old_password": "oldpass1", "new_password": "newpass-9z"})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.check_password("newpass-9z"))

    def test_wrong_old_password_rejected(self):
        user = User.objects.create_user(username="a", password="oldpass1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"old_password": "WRONG", "new_password": "newpass-9z"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "wrong_old_password")

    def test_passwordless_user_sets_without_old(self):
        """Google/Telegram-резидент без пароля устанавливает пароль без old_password."""
        user = User.objects.create_user(username="g", google_sub="s1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"new_password": "newpass-9z"})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.check_password("newpass-9z"))

    def test_short_password_rejected(self):
        user = User.objects.create_user(username="a", password="oldpass1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"old_password": "oldpass1", "new_password": "12345"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "password_too_short")

    def test_weak_password_rejected(self):
        user = User.objects.create_user(username="a", password="oldpass1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"old_password": "oldpass1", "new_password": "password123"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "password_too_weak")

    def test_anonymous_denied(self):
        resp = self.client.post(self.url, {"new_password": "newpass-9z"})
        self.assertEqual(resp.status_code, 401)


class ChangePasswordByGoogleViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("change-password-by-google")
        self.user = User.objects.create_user(username="g", google_sub="sub-1", password="oldpass1")
        self.client.force_authenticate(self.user)

    @patch("apps.users.views.verify_google_id_token")
    def test_matching_sub_changes_password(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "brandnew-9z"})
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("brandnew-9z"))

    @patch("apps.users.views.verify_google_id_token")
    def test_mismatched_sub_403(self, mock_verify):
        mock_verify.return_value = {"sub": "other-sub", "email": "a@example.test"}
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "brandnew-9z"})
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(resp.json()["error"], "google_account_mismatch")

    def test_no_google_linked_400(self):
        user = User.objects.create_user(username="nogoogle", password="oldpass1")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "brandnew-9z"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "google_not_linked")

    def test_short_password_400(self):
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "123"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "password_too_short")


class ResetPasswordByGoogleViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("reset-password-by-google")

    @patch("apps.users.views.verify_google_id_token")
    def test_resets_and_returns_jwt(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        user = User.objects.create_user(username="g", google_sub="sub-1")
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "freshpass1"})
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())
        user.refresh_from_db()
        self.assertTrue(user.check_password("freshpass1"))

    @patch("apps.users.views.verify_google_id_token")
    def test_unknown_sub_404(self, mock_verify):
        mock_verify.return_value = {"sub": "nope", "email": "a@example.test"}
        resp = self.client.post(self.url, {"id_token": "tok", "new_password": "freshpass1"})
        self.assertEqual(resp.status_code, 404)

    @patch("apps.users.views.verify_google_id_token")
    def test_invalid_token_400(self, mock_verify):
        mock_verify.side_effect = GoogleTokenError("invalid_token")
        resp = self.client.post(self.url, {"id_token": "bad", "new_password": "freshpass1"})
        self.assertEqual(resp.status_code, 400)


class SetPasswordByTokenViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("set-password-by-token")

    def _user_with_reset(self, token="reset-tok", expires_in=900):
        user = User.objects.create_user(username="u", telegram_id=3)
        user.password_reset_token = token
        user.password_reset_expires_at = timezone.now() + timedelta(seconds=expires_in)
        user.save()
        return user

    def test_valid_token_sets_password_and_returns_jwt(self):
        user = self._user_with_reset()
        resp = self.client.post(self.url, {"token": "reset-tok", "new_password": "setttt12"})
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.json())
        user.refresh_from_db()
        self.assertTrue(user.check_password("setttt12"))
        self.assertIsNone(user.password_reset_token)

    def test_expired_token_400_and_cleared(self):
        user = self._user_with_reset(expires_in=-10)
        resp = self.client.post(self.url, {"token": "reset-tok", "new_password": "setttt12"})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "token_expired")
        user.refresh_from_db()
        self.assertIsNone(user.password_reset_token)

    def test_invalid_token_404(self):
        resp = self.client.post(self.url, {"token": "ghost", "new_password": "setttt12"})
        self.assertEqual(resp.status_code, 404)

    def test_missing_token_400(self):
        resp = self.client.post(self.url, {"token": "", "new_password": "setttt12"})
        self.assertEqual(resp.status_code, 400)

    def test_short_password_400(self):
        self._user_with_reset()
        resp = self.client.post(self.url, {"token": "reset-tok", "new_password": "123"})
        self.assertEqual(resp.status_code, 400)


@override_settings(BOT_TOKEN="bot-tok", FRONTEND_URL="https://spacehub.example",
                   PASSWORD_RESET_TOKEN_TTL_MINUTES=15)
class WebRequestTelegramResetViewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse("web-request-telegram-reset")

    @patch("apps.users.notifications.requests.post")
    def test_sends_link_and_saves_token(self, mock_post):
        mock_post.return_value = MagicMock(status_code=200, json=lambda: {"ok": True})
        user = User.objects.create_user(username="u", telegram_id=10)
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.password_reset_token)
        mock_post.assert_called_once()

    def test_no_telegram_linked_400(self):
        user = User.objects.create_user(username="u", password="pw123456")
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["error"], "telegram_not_linked")

    @patch("apps.users.notifications.requests.post")
    def test_telegram_send_failure_rolls_back_token(self, mock_post):
        mock_post.return_value = MagicMock(status_code=200, json=lambda: {"ok": False},
                                           text="error")
        user = User.objects.create_user(username="u", telegram_id=11)
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 502)
        user.refresh_from_db()
        self.assertIsNone(user.password_reset_token)

    @patch("apps.users.notifications.requests.post")
    def test_telegram_unreachable_rolls_back_token(self, mock_post):
        import requests as req
        mock_post.side_effect = req.RequestException("boom")
        user = User.objects.create_user(username="u", telegram_id=12)
        self.client.force_authenticate(user)
        resp = self.client.post(self.url, {})
        self.assertEqual(resp.status_code, 502)
        user.refresh_from_db()
        self.assertIsNone(user.password_reset_token)

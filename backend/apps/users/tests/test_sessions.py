"""Отзыв сессий: смена/сброс пароля и выход гасят refresh-токены."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

User = get_user_model()

NEW_PASSWORD = "Fresh-pass-2026"


class SessionRevocationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="alice", password="Old-pass-2026", google_sub="g-1",
        )
        self.client = APIClient()

    def _refresh_ok(self, refresh: str) -> bool:
        resp = self.client.post(reverse("token_refresh"), {"refresh": refresh}, format="json")
        return resp.status_code == 200

    def test_change_password_revokes_old_sessions(self):
        stolen = str(RefreshToken.for_user(self.user))
        self.client.force_authenticate(self.user)
        resp = self.client.post(reverse("change-password"), {
            "old_password": "Old-pass-2026", "new_password": NEW_PASSWORD,
        }, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["ok"])
        fresh = resp.json()["refresh"]
        self.client.force_authenticate(None)
        self.assertFalse(self._refresh_ok(stolen))
        self.assertTrue(self._refresh_ok(fresh))

    @patch("apps.users.views.verify_google_id_token")
    def test_change_password_by_google_revokes(self, mock_verify):
        mock_verify.return_value = {"sub": "g-1", "email": "a@example.test"}
        stolen = str(RefreshToken.for_user(self.user))
        self.client.force_authenticate(self.user)
        resp = self.client.post(reverse("change-password-by-google"), {
            "id_token": "t", "new_password": NEW_PASSWORD,
        }, format="json")
        self.assertEqual(resp.status_code, 200)
        self.client.force_authenticate(None)
        self.assertFalse(self._refresh_ok(stolen))

    @patch("apps.users.views.verify_google_id_token")
    def test_reset_by_google_revokes(self, mock_verify):
        mock_verify.return_value = {"sub": "g-1", "email": "a@example.test"}
        stolen = str(RefreshToken.for_user(self.user))
        resp = self.client.post(reverse("reset-password-by-google"), {
            "id_token": "t", "new_password": NEW_PASSWORD,
        }, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(self._refresh_ok(stolen))
        self.assertTrue(self._refresh_ok(resp.json()["refresh"]))

    def test_set_password_by_token_revokes(self):
        stolen = str(RefreshToken.for_user(self.user))
        self.user.password_reset_token = "reset-tok"
        self.user.password_reset_expires_at = timezone.now() + timedelta(minutes=5)
        self.user.save()
        resp = self.client.post(reverse("set-password-by-token"), {
            "token": "reset-tok", "new_password": NEW_PASSWORD,
        }, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(self._refresh_ok(stolen))

    def test_logout_blacklists_refresh(self):
        refresh = str(RefreshToken.for_user(self.user))
        resp = self.client.post(reverse("auth-logout"), {"refresh": refresh}, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(self._refresh_ok(refresh))

    def test_logout_garbage_is_ok(self):
        resp = self.client.post(reverse("auth-logout"), {"refresh": "junk"}, format="json")
        self.assertEqual(resp.status_code, 200)
        resp = self.client.post(reverse("auth-logout"), {}, format="json")
        self.assertEqual(resp.status_code, 200)

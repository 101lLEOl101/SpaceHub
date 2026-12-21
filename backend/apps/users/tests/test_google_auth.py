"""Тесты verify_google_id_token: все коды GoogleTokenError + happy path.

verify_oauth2_token (сетевой вызов в Google) замокан — проверяем только
нашу обвязку вокруг него.
"""
from unittest.mock import patch

from django.test import TestCase, override_settings

from apps.users.google_auth import verify_google_id_token, GoogleTokenError

CLIENT_ID = "test-client-id.apps.googleusercontent.com"


@override_settings(GOOGLE_CLIENT_ID=CLIENT_ID)
class VerifyGoogleIdTokenTests(TestCase):
    def _payload(self, **overrides):
        base = {
            "sub": "google-sub-123",
            "email": "user@example.test",
            "email_verified": True,
            "name": "User",
        }
        base.update(overrides)
        return base

    @override_settings(GOOGLE_CLIENT_ID="")
    def test_not_configured(self):
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("anything")
        self.assertEqual(cm.exception.code, "google_not_configured")

    def test_missing_token(self):
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("")
        self.assertEqual(cm.exception.code, "missing_token")

    @patch("apps.users.google_auth.google_id_token.verify_oauth2_token")
    def test_invalid_token(self, mock_verify):
        mock_verify.side_effect = ValueError("bad signature")
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("raw-token")
        self.assertEqual(cm.exception.code, "invalid_token")

    @patch("apps.users.google_auth.google_id_token.verify_oauth2_token")
    def test_missing_claims_no_sub(self, mock_verify):
        mock_verify.return_value = self._payload(sub="")
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("raw-token")
        self.assertEqual(cm.exception.code, "missing_claims")

    @patch("apps.users.google_auth.google_id_token.verify_oauth2_token")
    def test_missing_claims_no_email(self, mock_verify):
        mock_verify.return_value = self._payload(email="")
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("raw-token")
        self.assertEqual(cm.exception.code, "missing_claims")

    @patch("apps.users.google_auth.google_id_token.verify_oauth2_token")
    def test_email_not_verified(self, mock_verify):
        mock_verify.return_value = self._payload(email_verified=False)
        with self.assertRaises(GoogleTokenError) as cm:
            verify_google_id_token("raw-token")
        self.assertEqual(cm.exception.code, "email_not_verified")

    @patch("apps.users.google_auth.google_id_token.verify_oauth2_token")
    def test_happy_path_returns_payload(self, mock_verify):
        mock_verify.return_value = self._payload()
        info = verify_google_id_token("raw-token")
        self.assertEqual(info["sub"], "google-sub-123")
        self.assertEqual(info["email"], "user@example.test")
        mock_verify.assert_called_once()

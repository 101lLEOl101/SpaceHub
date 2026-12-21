"""Тесты UserMeSerializer: валидация платформ/username/email + computed-поля."""
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.users.serializers import UserMeSerializer

User = get_user_model()


class UserMeSerializerValidationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="alice", password="secret123")

    def _serializer(self, data):
        return UserMeSerializer(self.user, data=data, partial=True)

    def test_valid_platforms_accepted(self):
        s = self._serializer({"platforms": ["rooms", "exit"]})
        self.assertTrue(s.is_valid(), s.errors)

    def test_unknown_platform_rejected(self):
        s = self._serializer({"platforms": ["rooms", "blackberry"]})
        self.assertFalse(s.is_valid())
        self.assertIn("platforms", s.errors)

    def test_platforms_must_be_list(self):
        s = self._serializer({"platforms": "rooms"})
        self.assertFalse(s.is_valid())
        self.assertIn("platforms", s.errors)

    def test_username_too_short_rejected(self):
        s = self._serializer({"username": "ab"})
        self.assertFalse(s.is_valid())
        self.assertIn("username", s.errors)

    def test_username_too_long_rejected(self):
        s = self._serializer({"username": "x" * 31})
        self.assertFalse(s.is_valid())
        self.assertIn("username", s.errors)

    def test_username_taken_by_another_user_rejected(self):
        User.objects.create_user(username="taken")
        s = self._serializer({"username": "taken"})
        self.assertFalse(s.is_valid())
        self.assertIn("username", s.errors)

    def test_keeping_own_username_allowed(self):
        """Свой же username при partial-update не считается занятым."""
        s = self._serializer({"username": "alice"})
        self.assertTrue(s.is_valid(), s.errors)

    def test_email_taken_by_another_user_rejected(self):
        User.objects.create_user(username="other", email="taken@example.test")
        s = self._serializer({"email": "taken@example.test"})
        self.assertFalse(s.is_valid())
        self.assertIn("email", s.errors)

    def test_empty_email_normalized_to_none(self):
        s = self._serializer({"email": ""})
        self.assertTrue(s.is_valid(), s.errors)
        self.assertIsNone(s.validated_data["email"])


class UserMeSerializerComputedFieldsTests(TestCase):
    def test_has_password_true_for_password_user(self):
        user = User.objects.create_user(username="pw", password="secret123")
        self.assertTrue(UserMeSerializer(user).data["has_password"])

    def test_has_password_false_for_tg_user(self):
        user = User.objects.create_user(username="tg", telegram_id=1)
        self.assertFalse(UserMeSerializer(user).data["has_password"])

    def test_has_google_reflects_google_sub(self):
        user = User.objects.create_user(username="g", google_sub="sub-123")
        self.assertTrue(UserMeSerializer(user).data["has_google"])

    @override_settings(BOT_USERNAME="spacehub_bot")
    def test_telegram_link_url_present_when_unlinked(self):
        user = User.objects.create_user(username="u")
        url = UserMeSerializer(user).data["telegram_link_url"]
        self.assertEqual(url, f"https://t.me/spacehub_bot?start={user.link_token}")

    @override_settings(BOT_USERNAME="spacehub_bot")
    def test_telegram_link_url_none_when_already_linked(self):
        user = User.objects.create_user(username="u", telegram_id=42)
        self.assertIsNone(UserMeSerializer(user).data["telegram_link_url"])

    @override_settings(BOT_USERNAME="")
    def test_telegram_link_url_none_without_bot_username(self):
        user = User.objects.create_user(username="u")
        self.assertIsNone(UserMeSerializer(user).data["telegram_link_url"])

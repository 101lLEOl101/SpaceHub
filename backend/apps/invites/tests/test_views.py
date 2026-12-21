"""Тесты вью регистрации по инвайту: info, web register, bot-register, google-register."""
import threading
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client, TestCase, TransactionTestCase, override_settings
from django.urls import reverse

from apps.invites.models import Invite
from apps.users.google_auth import GoogleTokenError

User = get_user_model()


class InviteInfoViewTests(TestCase):
    def test_invalid_token_404(self):
        resp = self.client.get(reverse("invite-info", args=["nope"]))
        self.assertEqual(resp.status_code, 404)

    def test_exhausted_invite_410(self):
        invite = Invite.objects.create(max_uses=1, times_used=1)
        resp = self.client.get(reverse("invite-info", args=[invite.token]))
        self.assertEqual(resp.status_code, 410)


class RegisterWithInviteViewTests(TestCase):
    def setUp(self):
        self.url = reverse("invite-register")
        self.invite = Invite.objects.create(recipient_label="Получатель", max_uses=2)

    def _post(self, **overrides):
        data = {"token": self.invite.token, "username": "newuser", "password": "Zx9-quiet-marmot"}
        data.update(overrides)
        return self.client.post(self.url, data=data, content_type="application/json")

    def test_creates_user_and_returns_jwt(self):
        resp = self._post()
        self.assertEqual(resp.status_code, 201)
        self.assertIn("access", resp.json())
        user = User.objects.get(username="newuser")
        self.assertTrue(user.check_password("Zx9-quiet-marmot"))

    def test_admin_label_copied_from_invite(self):
        self._post()
        user = User.objects.get(username="newuser")
        self.assertEqual(user.admin_label, "Получатель")

    def test_times_used_incremented_and_user_recorded(self):
        self._post()
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.times_used, 1)
        self.assertEqual(self.invite.used_by.count(), 1)

    def test_username_taken_409(self):
        User.objects.create_user(username="newuser", password="x")
        resp = self._post()
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "username_taken")

    def test_invalid_token_404(self):
        resp = self._post(token="ghost")
        self.assertEqual(resp.status_code, 404)

    def test_exhausted_invite_410(self):
        self.invite.max_uses = 1
        self.invite.times_used = 1
        self.invite.save()
        resp = self._post()
        self.assertEqual(resp.status_code, 410)

    def test_short_password_400(self):
        resp = self._post(password="123")
        self.assertEqual(resp.status_code, 400)


class InviteConcurrencyTests(TransactionTestCase):
    """Проверка лимита мест при одновременных запросах (select_for_update + F()).

    Без блокировки два одновременных запроса оба прошли бы is_usable-проверку
    по устаревшему times_used и создали бы 2 резидентов на инвайт с max_uses=1.
    На Postgres select_for_update сериализует их: второй ждёт коммита первого,
    перечитывает times_used=1 и получает 410."""

    def test_two_concurrent_registrations_one_wins(self):
        invite = Invite.objects.create(max_uses=1)
        url = reverse("invite-register")
        results: list[int] = []
        barrier = threading.Barrier(2)

        def worker(i: int):
            barrier.wait()  # стартуем максимально одновременно
            try:
                resp = Client().post(
                    url,
                    data={
                        "token": invite.token,
                        "username": f"racer{i}",
                        "password": "Zx9-quiet-marmot",
                    },
                    content_type="application/json",
                )
                results.append(resp.status_code)
            finally:
                connection.close()  # закрыть per-thread соединение

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        invite.refresh_from_db()
        self.assertEqual(invite.times_used, 1)
        self.assertEqual(sorted(results), [201, 410])
        self.assertEqual(User.objects.filter(username__startswith="racer").count(), 1)


@override_settings(BOT_INTERNAL_SECRET="sek")
class BotRegisterWithInviteViewTests(TestCase):
    def setUp(self):
        self.url = reverse("invite-bot-register")
        self.invite = Invite.objects.create(max_uses=5)

    def _post(self, **overrides):
        data = {
            "bot_secret": "sek", "token": self.invite.token,
            "telegram_id": 555, "tg_username": "vasya",
        }
        data.update(overrides)
        return self.client.post(self.url, data=data, content_type="application/json")

    def test_creates_telegram_user_without_password(self):
        resp = self._post()
        self.assertEqual(resp.status_code, 201)
        self.assertTrue(resp.json()["created"])
        user = User.objects.get(telegram_id=555)
        self.assertFalse(user.has_usable_password())

    def test_username_collision_suffixed(self):
        User.objects.create_user(username="vasya")
        self._post()
        self.assertTrue(User.objects.filter(username="vasya_1", telegram_id=555).exists())

    def test_missing_fields_400(self):
        resp = self.client.post(self.url, data={"bot_secret": "sek", "token": self.invite.token},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 400)

    def test_invalid_token_404(self):
        resp = self._post(token="ghost")
        self.assertEqual(resp.status_code, 404)

    def test_requires_bot_secret(self):
        resp = self._post(bot_secret="wrong")
        self.assertEqual(resp.status_code, 403)
        self.assertFalse(User.objects.filter(telegram_id=555).exists())
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.times_used, 0)

    def test_garbage_telegram_id_400(self):
        resp = self._post(telegram_id="abc")
        self.assertEqual(resp.status_code, 400)

    def test_tg_username_sanitized(self):
        resp = self._post(tg_username="<b>x</b>&y")
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(User.objects.get(telegram_id=555).username, "bxby")

    def test_short_tg_username_falls_back(self):
        self._post(tg_username="")
        self.assertTrue(User.objects.filter(username="tg_555").exists())


class GoogleRegisterWithInviteViewTests(TestCase):
    def setUp(self):
        self.url = reverse("invite-google-register")
        self.invite = Invite.objects.create(max_uses=5)

    @patch("apps.invites.views.verify_google_id_token")
    def test_creates_google_user(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "vasya@example.test"}
        resp = self.client.post(self.url, data={"token": self.invite.token, "id_token": "tok"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 201)
        user = User.objects.get(google_sub="sub-1")
        self.assertEqual(user.email, "vasya@example.test")
        self.assertEqual(user.username, "vasya")

    @patch("apps.invites.views.verify_google_id_token")
    def test_already_registered_409(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        User.objects.create_user(username="x", google_sub="sub-1")
        resp = self.client.post(self.url, data={"token": self.invite.token, "id_token": "tok"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "already_registered")

    @patch("apps.invites.views.verify_google_id_token")
    def test_email_already_used_409(self, mock_verify):
        mock_verify.return_value = {"sub": "new-sub", "email": "taken@example.test"}
        User.objects.create_user(username="x", email="taken@example.test")
        resp = self.client.post(self.url, data={"token": self.invite.token, "id_token": "tok"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["error"], "email_already_used")

    @patch("apps.invites.views.verify_google_id_token")
    def test_invalid_google_token_400(self, mock_verify):
        mock_verify.side_effect = GoogleTokenError("invalid_token")
        resp = self.client.post(self.url, data={"token": self.invite.token, "id_token": "bad"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 400)

    @patch("apps.invites.views.verify_google_id_token")
    def test_exhausted_invite_410(self, mock_verify):
        mock_verify.return_value = {"sub": "sub-1", "email": "a@example.test"}
        self.invite.max_uses = 1
        self.invite.times_used = 1
        self.invite.save()
        resp = self.client.post(self.url, data={"token": self.invite.token, "id_token": "tok"},
                                content_type="application/json")
        self.assertEqual(resp.status_code, 410)

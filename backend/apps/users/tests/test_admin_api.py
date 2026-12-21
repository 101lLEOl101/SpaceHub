from django.contrib.auth import get_user_model
from unittest.mock import patch

from rest_framework.test import APIClient, APITestCase

from apps.passes.adapters import PanelError
from apps.passes.models import Plan, Subscription, MobilePass

User = get_user_model()


class AdminUserApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        cls.plain = User.objects.create_user(
            username="pleb", password="x", telegram_id=123456,
            admin_label="Коллега Сергей",
        )
        plan = Plan.objects.create(name="Тариф-API")
        Subscription.objects.create(user=cls.plain, name="S", plan=plan)

    def staff_client(self):
        c = APIClient()
        c.force_authenticate(self.staff)
        return c

    def test_stealth(self):
        self.assertEqual(APIClient().get("/api/users/manage/users/").status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.get("/api/users/manage/users/").status_code, 404)

    def test_list_flags_and_count(self):
        res = self.staff_client().get("/api/users/manage/users/")
        self.assertEqual(res.status_code, 200)
        row = next(r for r in res.json()["results"] if r["username"] == "pleb")
        self.assertTrue(row["has_telegram"])
        self.assertFalse(row["has_google"])
        self.assertTrue(row["has_password"])
        self.assertEqual(row["subscription_count"], 1)
        self.assertNotIn("telegram_id", row)

    def test_search(self):
        c = self.staff_client()
        res = c.get("/api/users/manage/users/?search=Сергей")
        self.assertEqual(res.json()["count"], 1)
        res = c.get("/api/users/manage/users/?search=123456")
        self.assertEqual(res.json()["count"], 1)
        res = c.get("/api/users/manage/users/?search=нет-такого")
        self.assertEqual(res.json()["count"], 0)

    def test_column_filters_and_ordering(self):
        c = self.staff_client()
        base = "/api/users/manage/users/"

        self.assertEqual(c.get(f"{base}?username=Серг").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?subs=1").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?subs=0").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?link=tg").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?link=google").json()["count"], 0)
        self.assertEqual(c.get(f"{base}?link=password").json()["count"], 2)
        self.assertEqual(c.get(f"{base}?active=1").json()["count"], 2)
        self.assertEqual(c.get(f"{base}?active=0").json()["count"], 0)
        res = c.get(f"{base}?ordering=username")
        self.assertEqual(res.json()["results"][0]["username"], "boss")
        res = c.get(f"{base}?ordering=-subs")
        self.assertEqual(res.json()["results"][0]["username"], "pleb")
        self.assertEqual(c.get(f"{base}?ordering=;drop").status_code, 200)

    def test_link_password_excludes_unusable(self):
        tg_only = User.objects.create_user(username="tgonly", telegram_id=777)
        tg_only.set_unusable_password()
        tg_only.save()
        res = self.staff_client().get("/api/users/manage/users/?link=password")
        self.assertNotIn(
            "tgonly", [r["username"] for r in res.json()["results"]],
        )

    def test_detail_with_subscriptions(self):
        res = self.staff_client().get(f"/api/users/manage/users/{self.plain.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()["subscriptions"]), 1)
        self.assertEqual(res.json()["subscriptions"][0]["name"], "S")

    def test_patch_username_email(self):
        c = self.staff_client()
        res = c.patch(f"/api/users/manage/users/{self.plain.id}/", {
            "username": "pleb_renamed", "email": "pleb@changed.example.test",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.plain.refresh_from_db()
        self.assertEqual(self.plain.username, "pleb_renamed")
        self.assertEqual(self.plain.email, "pleb@changed.example.test")

        res = c.patch(f"/api/users/manage/users/{self.plain.id}/", {
            "username": "boss",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.plain.refresh_from_db()
        self.assertEqual(self.plain.username, "pleb_renamed")

    def test_cannot_block_self(self):
        c = self.staff_client()
        res = c.patch(f"/api/users/manage/users/{self.staff.id}/", {
            "is_active": False,
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.staff.refresh_from_db()
        self.assertTrue(self.staff.is_active)

    def test_patch_allowed_only(self):
        c = self.staff_client()
        res = c.patch(f"/api/users/manage/users/{self.plain.id}/", {
            "note": "vip", "is_active": False,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.plain.refresh_from_db()
        self.assertEqual(self.plain.note, "vip")
        self.assertFalse(self.plain.is_active)
        res = c.patch(f"/api/users/manage/users/{self.plain.id}/", {
            "is_staff": True,
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.plain.refresh_from_db()
        self.assertFalse(self.plain.is_staff)


class AdminUserDeleteTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        self.victim = User.objects.create_user(username="victim", password="x")
        self.sub = Subscription.objects.create(user=self.victim, name="S")
        self.cfg = MobilePass.objects.create(admin_name="victim_s", subscription=self.sub)
        self.c = APIClient()
        self.c.force_authenticate(self.staff)

    def url(self, pk, q=""):
        return f"/api/users/manage/users/{pk}/{q}"

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_revokes_subscriptions_by_default(self, mock_acs_cls):
        res = self.c.delete(self.url(self.victim.pk))
        self.assertEqual(res.status_code, 204)
        mock_acs_cls.return_value.delete_user.assert_called_once_with("victim_s")
        self.assertFalse(User.objects.filter(pk=self.victim.pk).exists())
        self.assertFalse(Subscription.objects.filter(pk=self.sub.pk).exists())
        self.assertFalse(MobilePass.objects.filter(pk=self.cfg.pk).exists())

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_keep_subscriptions(self, mock_acs_cls):
        res = self.c.delete(self.url(self.victim.pk, "?subscriptions=keep"))
        self.assertEqual(res.status_code, 204)
        mock_acs_cls.assert_not_called()
        self.assertFalse(User.objects.filter(pk=self.victim.pk).exists())
        self.sub.refresh_from_db()
        self.assertIsNone(self.sub.user)

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_panel_error_keeps_user(self, mock_acs_cls):
        mock_acs_cls.return_value.delete_user.side_effect = PanelError("down")
        res = self.c.delete(self.url(self.victim.pk))
        self.assertEqual(res.status_code, 502)
        self.assertTrue(User.objects.filter(pk=self.victim.pk).exists())
        self.assertTrue(Subscription.objects.filter(pk=self.sub.pk).exists())

    def test_delete_bad_mode(self):
        res = self.c.delete(self.url(self.victim.pk, "?subscriptions=maybe"))
        self.assertEqual(res.status_code, 400)
        self.assertTrue(User.objects.filter(pk=self.victim.pk).exists())

    def test_cannot_delete_self(self):
        res = self.c.delete(self.url(self.staff.pk))
        self.assertEqual(res.status_code, 400)
        self.assertTrue(User.objects.filter(pk=self.staff.pk).exists())

    def test_staff_cannot_delete_superuser(self):
        su = User.objects.create_superuser(username="root", password="x")
        res = self.c.delete(self.url(su.pk, "?subscriptions=keep"))
        self.assertEqual(res.status_code, 403)
        self.assertTrue(User.objects.filter(pk=su.pk).exists())

    def test_delete_stealth(self):
        self.assertEqual(APIClient().delete(self.url(self.victim.pk)).status_code, 404)
        c = APIClient()
        c.force_authenticate(self.victim)
        self.assertEqual(c.delete(self.url(self.staff.pk)).status_code, 404)
        self.assertTrue(User.objects.filter(pk=self.staff.pk).exists())

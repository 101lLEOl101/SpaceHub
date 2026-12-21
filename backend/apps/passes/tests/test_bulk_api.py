from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.passes.adapters import PanelError, AccessAdapter
from apps.passes.models import Plan, Zone, Subscription, MobilePass, CardPass
from apps.invites.models import Invite
from apps.news.models import News

User = get_user_model()
SUBS = "/api/passes/manage/subscriptions/bulk/"


class BulkBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        cls.u1 = User.objects.create_user(username="u1", password="x")
        cls.u2 = User.objects.create_user(username="u2", password="x")

    def setUp(self):
        self.c = APIClient()
        self.c.force_authenticate(self.staff)

    def post(self, url, body):
        return self.c.post(url, body, format="json")


class SubscriptionBulkTests(BulkBase):
    def setUp(self):
        super().setUp()
        self.plan = Plan.objects.create(name="P")
        now = timezone.now()
        self.s1 = Subscription.objects.create(
            user=self.u1, name="S1", plan=self.plan, expires_at=now + timedelta(days=5),
        )
        self.s2 = Subscription.objects.create(
            user=self.u2, name="S2", plan=self.plan, is_active=False,
            expires_at=now - timedelta(days=60),
        )
        self.s3 = Subscription.objects.create(name="S3", plan=self.plan)

    def test_stealth_and_validation(self):
        self.assertEqual(APIClient().post(SUBS, {}, format="json").status_code, 404)
        plain = APIClient()
        plain.force_authenticate(self.u1)
        self.assertEqual(plain.post(SUBS, {}, format="json").status_code, 404)
        self.assertEqual(self.post(SUBS, {"action": "nuke", "ids": [1]}).status_code, 400)
        self.assertEqual(self.post(SUBS, {"action": "delete", "ids": []}).status_code, 400)
        self.assertEqual(self.post(SUBS, {"action": "delete", "ids": ["1"]}).status_code, 400)
        self.assertEqual(
            self.post(SUBS, {"action": "delete", "ids": list(range(1, 502))}).status_code, 400,
        )
        self.assertEqual(
            self.post(SUBS, {"action": "extend", "ids": [self.s1.id], "days": 0}).status_code, 400,
        )

    @patch("apps.passes.admin_api.suspend_subscription")
    def test_disable_partial_failure(self, mock_suspend):
        def boom(sub):
            if sub.pk == self.s1.pk:
                raise PanelError("timeout")
        mock_suspend.side_effect = boom
        s4 = Subscription.objects.create(name="S4", plan=self.plan)
        res = self.post(SUBS, {"action": "disable", "ids": [self.s1.id, s4.id, self.s2.id, 9999]})
        self.assertEqual(res.status_code, 200)
        body = res.json()

        self.assertEqual(body["done"], [s4.id, self.s2.id])
        failed = {f["id"]: f for f in body["failed"]}
        self.assertIn("timeout", failed[self.s1.id]["error"])
        self.assertEqual(failed[self.s1.id]["name"], "S1")
        self.assertEqual(failed[9999]["error"], "Не найдено.")
        self.assertEqual(mock_suspend.call_count, 2)

    @patch("apps.passes.admin_api.resume_subscription")
    def test_enable_rejects_long_expired(self, mock_resume):
        res = self.post(SUBS, {"action": "enable", "ids": [self.s2.id]})
        self.assertEqual(res.json()["done"], [])
        self.assertIn("продлите", res.json()["failed"][0]["error"])
        mock_resume.assert_not_called()

    @patch("apps.passes.admin_api.resume_subscription")
    def test_extend_days_from_now_or_expiry(self, mock_resume):
        old1 = self.s1.expires_at
        res = self.post(SUBS, {
            "action": "extend", "ids": [self.s1.id, self.s2.id, self.s3.id],
            "days": 30, "activate": True,
        })
        body = res.json()
        self.assertEqual(body["done"], [self.s1.id, self.s2.id])
        self.assertEqual(body["failed"][0]["id"], self.s3.id)
        self.s1.refresh_from_db()
        self.s2.refresh_from_db()
        self.assertEqual(self.s1.expires_at, old1 + timedelta(days=30))

        self.assertGreater(self.s2.expires_at, timezone.now() + timedelta(days=29))
        mock_resume.assert_called_once()

    @patch("apps.passes.admin_api.resume_subscription", side_effect=PanelError("down"))
    def test_extend_activate_panel_error_keeps_expiry(self, _):
        old = self.s2.expires_at
        res = self.post(SUBS, {
            "action": "extend", "ids": [self.s2.id], "days": 10, "activate": True,
        })
        self.assertEqual(res.json()["done"], [])
        self.s2.refresh_from_db()
        self.assertEqual(self.s2.expires_at, old)

    def test_extend_until(self):
        until = (timezone.now() + timedelta(days=100)).replace(microsecond=0)
        res = self.post(SUBS, {
            "action": "extend", "ids": [self.s3.id], "until": until.isoformat(),
        })
        self.assertEqual(res.json()["done"], [self.s3.id])
        self.s3.refresh_from_db()
        self.assertEqual(self.s3.expires_at, until)
        past = (timezone.now() - timedelta(days=1)).isoformat()
        self.assertEqual(
            self.post(SUBS, {"action": "extend", "ids": [self.s3.id], "until": past}).status_code,
            400,
        )

    @patch("apps.passes.admin_api.revoke_full_subscription")
    def test_delete(self, mock_revoke):
        res = self.post(SUBS, {"action": "delete", "ids": [self.s1.id, self.s3.id]})
        self.assertEqual(res.json()["done"], [self.s1.id, self.s3.id])
        self.assertEqual(mock_revoke.call_count, 2)
        mock_revoke.assert_called_with(self.s3, delete_local=True)

    @patch("apps.passes.services.AccessAdapter")
    def test_add_and_remove_group(self, mock_cls):
        a = MagicMock(spec=AccessAdapter)
        mock_cls.return_value = a
        core = Zone.objects.create(
            name="Core", site="Атриум", panel_type=Zone.PanelType.ACS,
            external_code="sq-core",
        )
        test = Zone.objects.create(
            name="Test", site="Атриум", panel_type=Zone.PanelType.ACS,
            external_code="sq-test",
        )
        cfg = MobilePass.objects.create(admin_name="u1_s1", subscription=self.s1)
        cfg.zones.set([core])
        a.get_user.return_value = {"accessGroups": [{"uuid": "sq-core"}]}

        res = self.post(SUBS, {
            "action": "add_group", "ids": [self.s1.id, self.s3.id], "zone": test.id,
        })
        self.assertEqual(res.json()["done"], [self.s1.id])
        self.assertIn("QR", res.json()["failed"][0]["error"])
        a.update_user_doors.assert_called_once_with("u1_s1", ["sq-core", "sq-test"])
        self.assertEqual({s.pk for s in cfg.zones.all()}, {core.pk, test.pk})


        a.get_user.return_value = {"accessGroups": [{"uuid": "sq-core"}, {"uuid": "sq-test"}]}
        self.post(SUBS, {"action": "remove_group", "ids": [self.s1.id], "zone": test.id})
        res = self.post(SUBS, {"action": "remove_group", "ids": [self.s1.id], "zone": core.id})
        self.assertIn("последняя группа", res.json()["failed"][0]["error"])
        self.assertEqual([s.pk for s in cfg.zones.all()], [core.pk])

        self.assertEqual(
            self.post(SUBS, {"action": "add_group", "ids": [self.s1.id], "zone": 999}).status_code,
            400,
        )

    @patch("apps.passes.services.AccessAdapter")
    def test_reset_usage(self, mock_cls):
        a = MagicMock(spec=AccessAdapter)
        mock_cls.return_value = a
        MobilePass.objects.create(admin_name="u1_s1", subscription=self.s1)
        res = self.post(SUBS, {"action": "reset_usage", "ids": [self.s1.id, self.s3.id]})
        self.assertEqual(res.json()["done"], [self.s1.id])
        a.reset_user_usage.assert_called_once_with("u1_s1")


class UserBulkTests(BulkBase):
    URL = "/api/users/manage/users/bulk/"

    def test_create_still_not_allowed(self):
        res = self.post("/api/users/manage/users/", {"username": "new"})
        self.assertEqual(res.status_code, 405)
        self.assertFalse(User.objects.filter(username="new").exists())

    def test_disable_skips_self(self):
        res = self.post(self.URL, {"action": "disable", "ids": [self.u1.id, self.staff.id]})
        self.assertEqual(res.json()["done"], [self.u1.id])
        self.assertIn("самого себя", res.json()["failed"][0]["error"])
        self.u1.refresh_from_db()
        self.staff.refresh_from_db()
        self.assertFalse(self.u1.is_active)
        self.assertTrue(self.staff.is_active)

    @patch("apps.users.admin_api.suspend_subscription")
    def test_suspend_subs_only_active(self, mock_suspend):
        Subscription.objects.create(user=self.u1, name="a")
        Subscription.objects.create(user=self.u1, name="b", is_active=False)
        res = self.post(self.URL, {"action": "suspend_subs", "ids": [self.u1.id, self.u2.id]})
        self.assertEqual(res.json()["done"], [self.u1.id, self.u2.id])
        mock_suspend.assert_called_once()

    @patch("apps.users.admin_api.revoke_full_subscription")
    def test_delete_keep_and_revoke(self, mock_revoke):
        sub = Subscription.objects.create(user=self.u1, name="keepme")
        Subscription.objects.create(user=self.u2, name="revokeme")
        res = self.post(self.URL, {"action": "delete", "ids": [self.u1.id], "subscriptions": "keep"})
        self.assertEqual(res.json()["done"], [self.u1.id])
        mock_revoke.assert_not_called()
        sub.refresh_from_db()
        self.assertIsNone(sub.user)

        mock_revoke.side_effect = PanelError("down")
        res = self.post(self.URL, {"action": "delete", "ids": [self.u2.id, self.staff.id]})
        self.assertEqual(res.json()["done"], [])
        self.assertTrue(User.objects.filter(pk=self.u2.pk).exists())
        self.assertEqual(len(res.json()["failed"]), 2)

        self.assertEqual(
            self.post(self.URL, {"action": "delete", "ids": [self.u2.id], "subscriptions": "x"}).status_code,
            400,
        )


class ConfigBulkTests(BulkBase):
    URL = "/api/passes/manage/passes/bulk/"

    @patch("apps.passes.admin_api.set_config_active")
    def test_disable_mixed_kinds(self, mock_set):
        v = MobilePass.objects.create(admin_name="v1")
        w = CardPass.objects.create(admin_name="w1", is_active=False)
        res = self.post(self.URL, {"action": "disable", "items": [
            {"kind": "mobile", "id": v.id}, {"kind": "rfid", "id": w.id}, {"kind": "rfid", "id": 999},
        ]})
        body = res.json()
        self.assertEqual(body["done"], [f"mobile:{v.id}", f"rfid:{w.id}"])
        self.assertEqual(body["failed"][0]["id"], "rfid:999")
        mock_set.assert_called_once_with(v, False)

    @patch("apps.passes.admin_api.revoke_acs_subscription")
    def test_delete_and_validation(self, mock_revoke):
        v = MobilePass.objects.create(admin_name="v1")
        res = self.post(self.URL, {"action": "delete", "items": [{"kind": "mobile", "id": v.id}]})
        self.assertEqual(res.json()["done"], [f"mobile:{v.id}"])
        mock_revoke.assert_called_once_with(v, delete_local=True)
        self.assertEqual(
            self.post(self.URL, {"action": "delete", "items": [{"kind": "x", "id": 1}]}).status_code, 400,
        )
        self.assertEqual(APIClient().post(self.URL, {}, format="json").status_code, 404)


class InviteNewsBulkTests(BulkBase):
    def test_invites(self):
        a = Invite.objects.create(recipient_label="A")
        b = Invite.objects.create(recipient_label="B")
        url = "/api/invites/manage/invites/bulk/"
        res = self.post(url, {"action": "disable", "ids": [a.id, b.id]})
        self.assertEqual(res.json()["done"], [a.id, b.id])
        self.assertFalse(Invite.objects.get(pk=a.id).is_active)
        self.post(url, {"action": "delete", "ids": [a.id]})
        self.assertFalse(Invite.objects.filter(pk=a.id).exists())

    def test_news(self):
        n = News.objects.create(title="N", slug="n", content="c", is_published=False)
        url = "/api/news/manage/news/bulk/"
        res = self.post(url, {"action": "publish", "ids": [n.id]})
        self.assertEqual(res.json()["done"], [n.id])
        n.refresh_from_db()
        self.assertTrue(n.is_published)
        self.post(url, {"action": "delete", "ids": [n.id]})
        self.assertFalse(News.objects.filter(pk=n.id).exists())


class ResetUsageAdapterTests(APITestCase):
    def test_reset_usage_path(self):
        from apps.passes.models import ControllerAccount
        row = ControllerAccount.objects.create(name="alice", kind="mobile", minutes=67, lifetime=99)
        a = AccessAdapter()
        a.reset_user_usage("alice")
        row.refresh_from_db()
        self.assertEqual((row.minutes, row.lifetime), (0, 99))
        with self.assertRaises(PanelError):
            a.reset_user_usage("ghost")

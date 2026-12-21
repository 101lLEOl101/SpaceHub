from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient, APITestCase

from apps.passes.models import Plan, Subscription
from apps.passes.services import PassServiceError
from apps.invites.models import Invite

User = get_user_model()


class AdminInviteApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        cls.plain = User.objects.create_user(username="pleb", password="x")
        cls.plan = Plan.objects.create(name="Тариф-API")

    def staff_client(self):
        c = APIClient()
        c.force_authenticate(self.staff)
        return c

    def test_stealth(self):
        self.assertEqual(APIClient().get("/api/invites/manage/invites/").status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.get("/api/invites/manage/invites/").status_code, 404)

    def test_public_invite_routes_still_work(self):
        inv = Invite.objects.create(recipient_label="x")
        res = APIClient().get(f"/api/invites/{inv.token}/info/")
        self.assertEqual(res.status_code, 200)

    def test_list(self):
        inv = Invite.objects.create(recipient_label="Коллега Сергей")
        Subscription.objects.create(invite=inv, name="без владельца", plan=self.plan)
        res = self.staff_client().get("/api/invites/manage/invites/")
        self.assertEqual(res.status_code, 200)
        row = res.json()["results"][0]
        self.assertEqual(row["recipient_label"], "Коллега Сергей")
        self.assertTrue(row["is_usable"])
        self.assertEqual(row["subscriptions"][0]["name"], "без владельца")

    def test_column_filters_and_ordering(self):
        opened = Invite.objects.create(recipient_label="Открытый")
        used = Invite.objects.create(
            recipient_label="Использованный", max_uses=1, times_used=1,
        )
        Invite.objects.create(recipient_label="Отозванный", is_active=False)
        c = self.staff_client()
        base = "/api/invites/manage/invites/"
        res = c.get(f"{base}?token={opened.token[:6]}")
        self.assertEqual(res.json()["count"], 1)
        self.assertEqual(c.get(f"{base}?label=Использ").json()["count"], 1)
        by_status = lambda s: [  # noqa: E731
            r["recipient_label"] for r in c.get(f"{base}?status={s}").json()["results"]
        ]
        self.assertEqual(by_status("open"), ["Открытый"])
        self.assertEqual(by_status("used"), ["Использованный"])
        self.assertEqual(by_status("revoked"), ["Отозванный"])
        res = c.get(f"{base}?ordering=-uses")
        self.assertEqual(res.json()["results"][0]["recipient_label"], "Использованный")
        self.assertEqual(c.get(f"{base}?ordering=;drop").status_code, 200)

        Invite.objects.create(recipient_label="Безлимит", max_uses=0, times_used=3)
        self.assertIn("Безлимит", by_status("open"))
        self.assertIn("Безлимит", by_status("used"))

    def test_detail_full_subscriptions(self):
        from apps.passes.models import MobilePass

        inv = Invite.objects.create(recipient_label="Детальный")
        sub = Subscription.objects.create(invite=inv, name="полная", plan=self.plan)
        MobilePass.objects.create(
            admin_name="det_v", subscription=sub, scan_token="dtok",
            credential_ref="test-ref-x",
        )
        res = self.staff_client().get(f"/api/invites/manage/invites/{inv.id}/")
        self.assertEqual(res.status_code, 200)
        s = res.json()["subscriptions"][0]
        self.assertEqual(s["plan"]["name"], "Тариф-API")
        cfg = s["mobile_passes"][0]
        self.assertEqual("dtok", cfg["entry_code"])
        self.assertNotIn("credential_ref", cfg)

        res = self.staff_client().get("/api/invites/manage/invites/")
        row = next(
            r for r in res.json()["results"] if r["recipient_label"] == "Детальный"
        )
        self.assertNotIn("mobile_passes", row["subscriptions"][0])

    def test_create_without_plan(self):
        res = self.staff_client().post("/api/invites/manage/invites/", {
            "recipient_label": "Без абонемента", "max_uses": 2,
        })
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertTrue(data["token"])
        self.assertIsNone(data["created_subscription"])
        self.assertEqual(data["max_uses"], 2)

    def test_create_without_label_generates_random_nick(self):
        res = self.staff_client().post("/api/invites/manage/invites/", {})
        self.assertEqual(res.status_code, 201)
        label = res.json()["recipient_label"]
        self.assertTrue(label)
        self.assertRegex(label, r"^[a-zA-Z0-9_-]{3,36}$")

        res2 = self.staff_client().post("/api/invites/manage/invites/", {})
        self.assertNotEqual(res2.json()["recipient_label"], label)

        res3 = self.staff_client().post("/api/invites/manage/invites/", {
            "recipient_label": "Коллега Ваня",
        })
        self.assertEqual(res3.json()["recipient_label"], "Коллега Ваня")

    def test_random_label_avoids_existing_names(self):
        from apps.passes.models import MobilePass
        from apps.invites.admin_api import _label_taken, _random_recipient_label

        Invite.objects.create(recipient_label="brave-fox-42")
        MobilePass.objects.create(admin_name="swift-owl-77")
        self.assertTrue(_label_taken("brave-fox-42"))
        self.assertTrue(_label_taken("BRAVE-FOX-42"))
        self.assertTrue(_label_taken("swift-owl-77"))
        self.assertFalse(_label_taken("никем-не-занят"))
        generated = _random_recipient_label()
        self.assertRegex(generated, r"^[a-zA-Z0-9_-]{3,36}$")
        self.assertNotIn(generated.lower(), {"brave-fox-42", "swift-owl-77"})

    @patch("apps.invites.admin_api.grant_full_subscription")
    def test_create_with_plan_eager_grant(self, mock_grant):
        def fake_grant(user, plan, *, name, expires_at, invite, **kwargs):
            return Subscription.objects.create(
                user=None, invite=invite, name=name or "Абонемент", plan=plan,
            )
        mock_grant.side_effect = fake_grant
        res = self.staff_client().post("/api/invites/manage/invites/", {
            "recipient_label": "Родители", "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertIsNotNone(data["created_subscription"])
        self.assertEqual(data["created_subscription"]["plan"], "Тариф-API")
        mock_grant.assert_called_once()

    @patch("apps.invites.admin_api.grant_full_subscription")
    @patch("apps.invites.admin_api.check_plan_panels")
    def test_preflight_panel_down_no_invite_created(self, mock_check, mock_grant):
        mock_check.side_effect = PassServiceError("AccessControl-панель не отвечает")
        before = Invite.objects.count()
        res = self.staff_client().post("/api/invites/manage/invites/", {
            "recipient_label": "Не создастся", "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 502)
        self.assertIn("не отвечает", res.json()["detail"])
        self.assertEqual(Invite.objects.count(), before)
        mock_grant.assert_not_called()

    @patch("apps.invites.admin_api.grant_full_subscription")
    @patch("apps.invites.admin_api.check_plan_panels")
    def test_preflight_adapters_reused_in_grant(self, mock_check, mock_grant):
        acs, rfid = object(), object()
        mock_check.return_value = (acs, rfid)
        mock_grant.side_effect = lambda user, plan, *, invite, **kw: (
            Subscription.objects.create(user=None, invite=invite, name="s", plan=plan)
        )
        res = self.staff_client().post("/api/invites/manage/invites/", {
            "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 201)
        kwargs = mock_grant.call_args.kwargs
        self.assertIs(kwargs["acs_adapter"], acs)
        self.assertIs(kwargs["rfid_adapter"], rfid)

    def test_create_without_plan_skips_preflight(self):
        with patch("apps.invites.admin_api.check_plan_panels") as mock_check:
            res = self.staff_client().post("/api/invites/manage/invites/", {
                "recipient_label": "Только ссылка",
            })
        self.assertEqual(res.status_code, 201)
        mock_check.assert_not_called()

    @patch("apps.invites.admin_api.grant_full_subscription")
    def test_panel_error_rolls_back_invite(self, mock_grant):
        mock_grant.side_effect = PassServiceError("panel down")
        before = Invite.objects.count()
        res = self.staff_client().post("/api/invites/manage/invites/", {
            "recipient_label": "Сломается", "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 502)
        self.assertEqual(Invite.objects.count(), before)

    def test_patch_deactivate(self):
        inv = Invite.objects.create(recipient_label="x")
        res = self.staff_client().patch(
            f"/api/invites/manage/invites/{inv.id}/", {"is_active": False},
            format="json",
        )
        self.assertEqual(res.status_code, 200)
        inv.refresh_from_db()
        self.assertFalse(inv.is_active)

    def test_delete(self):
        inv = Invite.objects.create(recipient_label="удалить")
        res = self.staff_client().delete(f"/api/invites/manage/invites/{inv.id}/")
        self.assertEqual(res.status_code, 204)
        self.assertFalse(Invite.objects.filter(pk=inv.pk).exists())

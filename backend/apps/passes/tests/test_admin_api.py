from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.passes.adapters import PanelAuthError, AccessAdapter, CardDeskAdapter
from apps.passes.models import Plan, Zone, Subscription, MobilePass, CardPass
from apps.passes.services import (
    PassServiceError,
    check_plan_panels,
    grant_full_subscription,
)

User = get_user_model()


class AdminApiAccessMixin:
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(
            username="boss", password="x", is_staff=True,
        )
        cls.plain = User.objects.create_user(username="pleb", password="x", admin_label="Сосед Пётр")

    def staff_client(self) -> APIClient:
        c = APIClient()
        c.force_authenticate(self.staff)
        return c

    def assert_stealth(self, url: str):
        self.assertEqual(APIClient().get(url).status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.get(url).status_code, 404)


class ZoneAdminApiTests(AdminApiAccessMixin, APITestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.srv = Zone.objects.create(
            name="Основной", site="Атриум",
            panel_type=Zone.PanelType.ACS, external_code="group-uuid",
        )

    def test_stealth(self):
        self.assert_stealth("/api/passes/manage/zones/")

    def test_list_with_counts(self):
        sub = Subscription.objects.create(user=self.plain, name="S")
        cfg = MobilePass.objects.create(
            admin_name="pleb", subscription=sub,
        )
        cfg.zones.add(self.srv)
        res = self.staff_client().get("/api/passes/manage/zones/")
        self.assertEqual(res.status_code, 200)
        row = next(r for r in res.json() if r["id"] == self.srv.id)
        self.assertEqual(row["subscription_count"], 1)
        self.assertEqual(row["panel_type"], "acs")

    def test_crud(self):
        c = self.staff_client()
        res = c.post("/api/passes/manage/zones/", {
            "name": "Зал B", "site": "Атриум", "panel_type": "manual",
        })
        self.assertEqual(res.status_code, 201)
        sid = res.json()["id"]
        res = c.patch(f"/api/passes/manage/zones/{sid}/", {"is_active": False})
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["is_active"])

    @patch("apps.passes.admin_api.sync_acs_users")
    def test_sync_acs(self, mock_sync):
        mock_sync.return_value = {
            "panel_users": 5, "created": 1, "updated": 2,
            "unchanged": 2, "unmatched_groups": [],
        }
        res = self.staff_client().post("/api/passes/manage/zones/sync-acs/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["created"], 1)

    @patch("apps.passes.admin_api.sync_carddesk_cards")
    def test_sync_carddesk_no_zones(self, mock_sync):
        res = self.staff_client().post("/api/passes/manage/zones/sync-carddesk/")
        self.assertEqual(res.status_code, 400)
        mock_sync.assert_not_called()

    @patch("apps.passes.admin_api.sync_carddesk_cards")
    def test_sync_carddesk_ok(self, mock_sync):
        Zone.objects.create(
            name="Карта A", site="Атриум", panel_type=Zone.PanelType.CARD_DESK,
        )
        mock_sync.return_value = {"panel_cards": 3, "created": 0, "updated": 1, "fetched": 0}
        res = self.staff_client().post("/api/passes/manage/zones/sync-carddesk/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["reports"][0]["zone"], "Карта A")


class PlanAdminApiTests(AdminApiAccessMixin, APITestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.srv = Zone.objects.create(
            name="Основной", site="Атриум", panel_type=Zone.PanelType.ACS,
        )

    def test_stealth(self):
        self.assert_stealth("/api/passes/manage/plans/")

    def test_crud_with_zones(self):
        c = self.staff_client()
        res = c.post("/api/passes/manage/plans/", {
            "name": "Тариф-API", "zones": [self.srv.id],
        })
        self.assertEqual(res.status_code, 201)
        pid = res.json()["id"]
        res = c.get("/api/passes/manage/plans/")
        row = next(r for r in res.json() if r["id"] == pid)
        self.assertEqual(row["zone_details"][0]["name"], "Основной")
        self.assertEqual(row["subscription_count"], 0)
        res = c.patch(f"/api/passes/manage/plans/{pid}/", {"zones": []}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["zones"], [])


class SubscriptionAdminApiTests(AdminApiAccessMixin, APITestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.plan = Plan.objects.create(name="Тариф-API")
        cls.sub = Subscription.objects.create(
            user=cls.plain, name="Desk", plan=cls.plan,
        )
        cls.mobile = MobilePass.objects.create(
            admin_name="pleb_badge", user_name="Desk",
            subscription=cls.sub, scan_token="tok123", credential_ref="test-ref-x",
        )

    def test_stealth(self):
        self.assert_stealth("/api/passes/manage/subscriptions/")

    def test_list_filters(self):
        Subscription.objects.create(name="без владельца")
        c = self.staff_client()
        res = c.get("/api/passes/manage/subscriptions/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["count"], 2)
        res = c.get("/api/passes/manage/subscriptions/?ownerless=1")
        self.assertEqual(res.json()["count"], 1)
        res = c.get("/api/passes/manage/subscriptions/?search=ESK")
        self.assertEqual(res.json()["count"], 1)
        self.assertEqual(res.json()["results"][0]["protocols"], ["mobile"])
        self.assertEqual(
            res.json()["results"][0]["user"]["admin_label"], self.plain.admin_label,
        )

    @patch("apps.passes.admin_api.subscription_usage")
    def test_ordering_by_usage(self, mock_usage):
        a = Subscription.objects.create(name="A")
        b = Subscription.objects.create(name="B")
        mock_usage.return_value = {
            self.sub.id: {"used_minutes": 500, "available": True},
            a.id: {"used_minutes": 0, "available": False},
            b.id: {"used_minutes": 9000, "available": True},
        }
        c = self.staff_client()
        base = "/api/passes/manage/subscriptions/"
        names = lambda r: [x["name"] for x in r.json()["results"]]  # noqa: E731
        res = c.get(f"{base}?ordering=-usage")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["count"], 3)
        self.assertEqual(names(res), ["B", "Desk", "A"])
        res = c.get(f"{base}?ordering=usage")
        self.assertEqual(names(res), ["Desk", "B", "A"])

        res = c.get(f"{base}?ordering=-usage&page_size=1&page=2")
        self.assertEqual(names(res), ["Desk"])

    def test_column_filters_and_ordering(self):
        Subscription.objects.create(name="Ничейная", is_active=False)
        c = self.staff_client()
        base = "/api/passes/manage/subscriptions/"
        self.assertEqual(c.get(f"{base}?name=esk").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?user=pleb").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?plan={self.plan.id}").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?plan=мусор").json()["count"], 2)
        self.assertEqual(c.get(f"{base}?protocol=mobile").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?protocol=rfid").json()["count"], 0)
        self.assertEqual(c.get(f"{base}?status=0").json()["count"], 1)
        self.assertEqual(c.get(f"{base}?status=1").json()["count"], 1)
        res = c.get(f"{base}?ordering=name")
        self.assertEqual(res.json()["results"][0]["name"], "Desk")
        res = c.get(f"{base}?ordering=-name")
        self.assertEqual(res.json()["results"][0]["name"], "Ничейная")
        self.assertEqual(c.get(f"{base}?ordering=;drop").status_code, 200)

    def test_detail_nested_passes(self):
        res = self.staff_client().get(
            f"/api/passes/manage/subscriptions/{self.sub.id}/"
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(len(data["mobile_passes"]), 1)
        cfg = data["mobile_passes"][0]
        self.assertEqual("tok123", cfg["entry_code"])
        self.assertNotIn("credential_ref", cfg)
        self.assertEqual(len(data["panel_usernames"]), 1)

    @patch("apps.passes.admin_api.grant_full_subscription")
    def test_create_grants(self, mock_grant):
        mock_grant.return_value = self.sub
        res = self.staff_client().post("/api/passes/manage/subscriptions/", {
            "plan": self.plan.id, "user": self.plain.id, "name": "Новая",
        })
        self.assertEqual(res.status_code, 201)
        mock_grant.assert_called_once()
        args, kwargs = mock_grant.call_args
        self.assertEqual(args[0], self.plain)
        self.assertEqual(args[1], self.plan)
        self.assertEqual(kwargs["name"], "Новая")

    @patch("apps.passes.admin_api.grant_full_subscription")
    def test_create_panel_error_502(self, mock_grant):
        mock_grant.side_effect = PassServiceError("panel down")
        res = self.staff_client().post("/api/passes/manage/subscriptions/", {
            "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 502)
        self.assertIn("panel down", res.json()["detail"])

    @patch("apps.passes.admin_api.grant_full_subscription")
    @patch("apps.passes.admin_api.check_plan_panels")
    def test_create_preflight_blocks_grant(self, mock_check, mock_grant):
        mock_check.side_effect = PassServiceError("card-desk-панель не отвечает")
        res = self.staff_client().post("/api/passes/manage/subscriptions/", {
            "plan": self.plan.id,
        })
        self.assertEqual(res.status_code, 502)
        mock_grant.assert_not_called()

    def test_create_bad_plan(self):
        res = self.staff_client().post("/api/passes/manage/subscriptions/", {})
        self.assertEqual(res.status_code, 400)

    @patch("apps.passes.admin_api.suspend_subscription")
    def test_patch_allowed_fields_only(self, mock_suspend):
        c = self.staff_client()
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "name": "Переименована", "is_active": False,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.name, "Переименована")
        self.assertFalse(self.sub.is_active)
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "plan": 99,
        }, format="json")
        self.assertEqual(res.status_code, 400)

    @patch("apps.passes.admin_api.resume_subscription")
    @patch("apps.passes.admin_api.suspend_subscription")
    def test_patch_is_active_syncs_panel(self, mock_suspend, mock_resume):
        c = self.staff_client()
        url = f"/api/passes/manage/subscriptions/{self.sub.id}/"
        res = c.patch(url, {"is_active": False}, format="json")
        self.assertEqual(res.status_code, 200)
        mock_suspend.assert_called_once()
        mock_resume.assert_not_called()
        self.sub.refresh_from_db()
        self.assertFalse(self.sub.is_active)

        future = (timezone.now() + timezone.timedelta(days=30)).isoformat()
        res = c.patch(url, {"is_active": True, "expires_at": future}, format="json")
        self.assertEqual(res.status_code, 200)
        mock_resume.assert_called_once()
        self.sub.refresh_from_db()
        self.assertTrue(self.sub.is_active)


        res = c.patch(url, {"is_active": True, "name": "Ещё"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(mock_resume.call_count, 1)

    @patch("apps.passes.admin_api.resume_subscription")
    def test_patch_resume_expired_rejected(self, mock_resume):
        self.sub.is_active = False
        self.sub.expires_at = timezone.now() - timezone.timedelta(days=30)
        self.sub.save()
        res = self.staff_client().patch(
            f"/api/passes/manage/subscriptions/{self.sub.id}/",
            {"is_active": True}, format="json",
        )
        self.assertEqual(res.status_code, 400)
        mock_resume.assert_not_called()

    @patch("apps.passes.admin_api.suspend_subscription")
    def test_patch_panel_error_changes_nothing(self, mock_suspend):
        from apps.passes.adapters import PanelError

        mock_suspend.side_effect = PanelError("down")
        other = User.objects.create_user(username="owner2", password="x")
        res = self.staff_client().patch(
            f"/api/passes/manage/subscriptions/{self.sub.id}/",
            {"is_active": False, "name": "Новое", "user": other.id}, format="json",
        )
        self.assertEqual(res.status_code, 502)
        self.sub.refresh_from_db()
        self.assertTrue(self.sub.is_active)
        self.assertEqual(self.sub.name, "Desk")
        self.assertEqual(self.sub.user, self.plain)

    def test_patch_invalid_field_changes_nothing(self):
        other = User.objects.create_user(username="owner3", password="x")
        res = self.staff_client().patch(
            f"/api/passes/manage/subscriptions/{self.sub.id}/",
            {"user": other.id, "expires_at": "не дата"}, format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.user, self.plain)

    def test_patch_reassign_owner(self):
        other = User.objects.create_user(username="new_owner", password="x")
        c = self.staff_client()
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "user": other.id,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.user, other)
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "user": None,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.sub.refresh_from_db()
        self.assertIsNone(self.sub.user)
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "user": 99999,
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_patch_reassign_invite(self):
        from apps.invites.models import Invite

        inv = Invite.objects.create(recipient_label="Приёмный")
        c = self.staff_client()
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "invite": inv.id,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["invite"]["recipient_label"], "Приёмный")
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.invite, inv)
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "invite": None,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.sub.refresh_from_db()
        self.assertIsNone(self.sub.invite)
        res = c.patch(f"/api/passes/manage/subscriptions/{self.sub.id}/", {
            "invite": 99999,
        }, format="json")
        self.assertEqual(res.status_code, 400)

    @patch("apps.passes.admin_api.revoke_full_subscription")
    def test_revoke(self, mock_revoke):
        res = self.staff_client().post(
            f"/api/passes/manage/subscriptions/{self.sub.id}/revoke/"
        )
        self.assertEqual(res.status_code, 200)
        mock_revoke.assert_called_once()

    @patch("apps.passes.admin_api.subscription_usage")
    def test_usage_batch(self, mock_usage):
        mock_usage.return_value = {self.sub.id: {"used_minutes": 42, "available": True}}
        res = self.staff_client().post(
            "/api/passes/manage/subscriptions/usage/",
            {"ids": [self.sub.id]}, format="json",
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()[str(self.sub.id)]["used_minutes"], 42)

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_removes_in_panel_then_db(self, mock_acs_cls):
        res = self.staff_client().delete(
            f"/api/passes/manage/subscriptions/{self.sub.id}/"
        )
        self.assertEqual(res.status_code, 204)
        mock_acs_cls.return_value.delete_user.assert_called_once_with("pleb_badge")
        self.assertFalse(Subscription.objects.filter(pk=self.sub.id).exists())
        self.assertFalse(MobilePass.objects.filter(pk=self.mobile.id).exists())

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_panel_error_keeps_subscription(self, mock_acs_cls):
        from apps.passes.adapters import PanelError
        mock_acs_cls.return_value.delete_user.side_effect = PanelError("down")
        res = self.staff_client().delete(
            f"/api/passes/manage/subscriptions/{self.sub.id}/"
        )
        self.assertEqual(res.status_code, 502)
        self.assertTrue(Subscription.objects.filter(pk=self.sub.id).exists())
        self.assertTrue(MobilePass.objects.filter(pk=self.mobile.id).exists())

    def test_delete_stealth(self):
        url = f"/api/passes/manage/subscriptions/{self.sub.id}/"
        self.assertEqual(APIClient().delete(url).status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.delete(url).status_code, 404)
        self.assertTrue(Subscription.objects.filter(pk=self.sub.id).exists())


class CheckPlanPanelsTests(APITestCase):
    def _plan(self, *panel_types):
        plan = Plan.objects.create(name=f"pf-{'-'.join(panel_types) or 'empty'}")
        for i, pt in enumerate(panel_types):
            srv = Zone.objects.create(name=f"pf-{pt}-{i}", site="Атриум", panel_type=pt)
            plan.zones.add(srv)
        return plan

    def test_plan_without_zones_touches_nothing(self):
        acs, rfid = check_plan_panels(self._plan())
        self.assertIsNone(acs)
        self.assertIsNone(rfid)

    def test_healthy_panels_return_adapters(self):
        acs = MagicMock(spec=AccessAdapter)
        acs.health_check.return_value = True
        rfid = MagicMock(spec=CardDeskAdapter)
        rfid.health_check.return_value = True
        out_acs, out_rfid = check_plan_panels(
            self._plan("acs", "carddesk"), acs_adapter=acs, rfid_adapter=rfid,
        )
        self.assertIs(out_acs, acs)
        self.assertIs(out_rfid, rfid)
        acs.health_check.assert_called_once()
        rfid.health_check.assert_called_once()

    def test_acs_down_raises(self):
        acs = MagicMock(spec=AccessAdapter)
        acs.health_check.return_value = False
        with self.assertRaisesMessage(PassServiceError, "AccessControl"):
            check_plan_panels(self._plan("acs"), acs_adapter=acs)

    def test_carddesk_down_raises(self):
        rfid = MagicMock(spec=CardDeskAdapter)
        rfid.health_check.return_value = False
        with self.assertRaisesMessage(PassServiceError, "card-desk"):
            check_plan_panels(self._plan("carddesk"), rfid_adapter=rfid)

    def test_inactive_zones_ignored(self):
        plan = Plan.objects.create(name="pf-inactive")
        srv = Zone.objects.create(
            name="pf-off", site="Атриум",
            panel_type=Zone.PanelType.ACS, is_active=False,
        )
        plan.zones.add(srv)
        acs, rfid = check_plan_panels(plan)
        self.assertIsNone(acs)
        self.assertIsNone(rfid)


class GrantFullRollbackTests(APITestCase):
    def test_panel_auth_error_rolls_back_subscription(self):
        plan = Plan.objects.create(name="pf-rollback")
        srv = Zone.objects.create(
            name="rfid-r", site="Атриум", panel_type=Zone.PanelType.CARD_DESK,
        )
        plan.zones.add(srv)
        before = Subscription.objects.count()
        with patch(
            "apps.passes.services.CardDeskAdapter",
            side_effect=PanelAuthError("no creds"),
        ):
            with self.assertRaises(PanelAuthError):
                grant_full_subscription(None, plan, name="сирота")
        self.assertEqual(Subscription.objects.count(), before)


class PassRegistryAdminApiTests(AdminApiAccessMixin, APITestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.plan = Plan.objects.create(name="Тариф-API")
        cls.sub = Subscription.objects.create(user=cls.plain, name="S", plan=cls.plan)
        srv = Zone.objects.create(
            name="Карта A", site="Атриум", panel_type=Zone.PanelType.CARD_DESK,
        )
        MobilePass.objects.create(
            admin_name="pleb_v", subscription=cls.sub,
        )
        CardPass.objects.create(
            admin_name="pleb_w", subscription=cls.sub, zone=srv,
        )

    def test_stealth(self):
        self.assert_stealth("/api/passes/manage/passes/")

    def test_merged_list_and_filters(self):
        c = self.staff_client()
        res = c.get("/api/passes/manage/passes/")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["count"], 2)
        data = body["results"]
        self.assertEqual({d["type"] for d in data}, {"mobile", "rfid"})

        self.assertNotIn("credential_ref", data[0])
        self.assertNotIn("card_number", data[0])

        self.assertEqual({d["user_label"] for d in data}, {self.plain.admin_label})
        res = c.get("/api/passes/manage/passes/?type=rfid")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["rfid"])
        res = c.get("/api/passes/manage/passes/?search=pleb_v")
        self.assertEqual(res.json()["count"], 1)

    def test_field_filters(self):
        c = self.staff_client()
        srv_rfid = Zone.objects.get(name="Карта A")

        res = c.get(f"/api/passes/manage/passes/?zone={srv_rfid.id}")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["rfid"])

        res = c.get("/api/passes/manage/passes/?source=auto")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["mobile"])
        res = c.get("/api/passes/manage/passes/?source=manual")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["rfid"])
        res = c.get("/api/passes/manage/passes/?source=нет-такого")
        self.assertEqual(res.json()["count"], 0)

        rfid = CardPass.objects.get(admin_name="pleb_w")
        rfid.is_active = False
        rfid.save(update_fields=["is_active"])
        res = c.get("/api/passes/manage/passes/?active=1")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["mobile"])
        res = c.get("/api/passes/manage/passes/?active=0")
        self.assertEqual([d["type"] for d in res.json()["results"]], ["rfid"])

    def test_column_filters_name_sub(self):
        c = self.staff_client()
        res = c.get("/api/passes/manage/passes/?name=pleb_v")
        self.assertEqual(res.json()["count"], 1)
        self.assertEqual(res.json()["results"][0]["type"], "mobile")

        self.assertEqual(c.get("/api/passes/manage/passes/?sub=S").json()["count"], 2)
        self.assertEqual(c.get("/api/passes/manage/passes/?sub=pleb").json()["count"], 0)
        self.assertEqual(c.get("/api/passes/manage/passes/?sub=нет").json()["count"], 0)
        self.assertEqual(c.get("/api/passes/manage/passes/?user=pleb").json()["count"], 2)
        self.assertEqual(c.get("/api/passes/manage/passes/?user=Пётр").json()["count"], 2)
        self.assertEqual(c.get("/api/passes/manage/passes/?user=boss").json()["count"], 0)

    def test_ordering_by_user_and_sub_puts_empty_last(self):
        MobilePass.objects.create(admin_name="orphan_v")
        c = self.staff_client()
        for o in ("user", "-user", "sub", "-sub"):
            res = c.get(f"/api/passes/manage/passes/?ordering={o}")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["results"][-1]["admin_name"], "orphan_v", o)

    def test_ordering(self):
        c = self.staff_client()
        names = lambda r: [d["admin_name"] for d in r.json()["results"]]  # noqa: E731
        res = c.get("/api/passes/manage/passes/?ordering=name")
        self.assertEqual(names(res), ["pleb_v", "pleb_w"])
        res = c.get("/api/passes/manage/passes/?ordering=-name")
        self.assertEqual(names(res), ["pleb_w", "pleb_v"])

    @patch("apps.passes.services.AccessAdapter")
    def test_patch_config(self, mock_acs_cls):
        c = self.staff_client()
        v = MobilePass.objects.get(admin_name="pleb_v")
        other = User.objects.create_user(username="heir", password="x")
        other_sub = Subscription.objects.create(user=other, name="S2")
        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "user_name": "Новое имя", "description": "заметка",
            "is_active": False, "subscription": other_sub.id,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        v.refresh_from_db()
        self.assertEqual(v.user_name, "Новое имя")
        self.assertEqual(v.description, "заметка")
        self.assertFalse(v.is_active)
        mock_acs_cls.return_value.set_user_active.assert_called_once_with("pleb_v", False)
        self.assertEqual(v.subscription, other_sub)

        self.assertEqual(res.json()["user"], "heir")
        self.assertEqual(res.json()["user_id"], other.id)

        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "subscription": None,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        v.refresh_from_db()
        self.assertIsNone(v.subscription)
        self.assertIsNone(res.json()["user"])

        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "admin_name": "hacked",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "user": other.id,
        }, format="json")
        self.assertEqual(res.status_code, 400)
        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "subscription": 99999,
        }, format="json")
        self.assertEqual(res.status_code, 400)

        self.assertEqual(
            APIClient().patch(
                f"/api/passes/manage/passes/mobile/{v.id}/", {}, format="json",
            ).status_code,
            404,
        )

        w = CardPass.objects.get(admin_name="pleb_w")
        res = c.patch(f"/api/passes/manage/passes/rfid/{w.id}/", {
            "user_name": "RFID имя",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        w.refresh_from_db()
        self.assertEqual(w.user_name, "RFID имя")

    @patch("apps.passes.services.AccessAdapter")
    def test_patch_config_active_panel_error(self, mock_acs_cls):
        from apps.passes.adapters import PanelError
        mock_acs_cls.return_value.set_user_active.side_effect = PanelError("down")
        c = self.staff_client()
        v = MobilePass.objects.get(admin_name="pleb_v")
        self.assertTrue(v.is_active)
        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "is_active": False, "description": "не сохранится",
        }, format="json")
        self.assertEqual(res.status_code, 502)
        v.refresh_from_db()
        self.assertTrue(v.is_active)
        self.assertNotEqual(v.description, "не сохранится")

    @patch("apps.passes.services.AccessAdapter")
    def test_patch_config_same_active_skips_panel(self, mock_acs_cls):
        c = self.staff_client()
        v = MobilePass.objects.get(admin_name="pleb_v")
        res = c.patch(f"/api/passes/manage/passes/mobile/{v.id}/", {
            "is_active": True,
        }, format="json")
        self.assertEqual(res.status_code, 200)
        mock_acs_cls.assert_not_called()

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_mobile_config(self, mock_acs_cls):
        c = self.staff_client()
        v = MobilePass.objects.get(admin_name="pleb_v")
        res = c.delete(f"/api/passes/manage/passes/mobile/{v.id}/")
        self.assertEqual(res.status_code, 204)
        mock_acs_cls.return_value.delete_user.assert_called_once_with("pleb_v")
        self.assertFalse(MobilePass.objects.filter(pk=v.id).exists())

        self.assertTrue(Subscription.objects.filter(pk=self.sub.id).exists())

    @patch("apps.passes.services.AccessAdapter")
    def test_delete_mobile_config_panel_error(self, mock_acs_cls):
        from apps.passes.adapters import PanelError
        mock_acs_cls.return_value.delete_user.side_effect = PanelError("down")
        v = MobilePass.objects.get(admin_name="pleb_v")
        res = self.staff_client().delete(f"/api/passes/manage/passes/mobile/{v.id}/")
        self.assertEqual(res.status_code, 502)
        self.assertTrue(MobilePass.objects.filter(pk=v.id).exists())

    @patch("apps.passes.services.CardDeskAdapter")
    def test_delete_card_pass_rfid_disabled_skips_panel(self, mock_rfid_cls):
        w = CardPass.objects.get(admin_name="pleb_w")
        w.card_id = "card-1"
        w.save(update_fields=["card_id"])
        with self.settings(RFID_ENABLED=False):
            res = self.staff_client().delete(f"/api/passes/manage/passes/rfid/{w.id}/")
        self.assertEqual(res.status_code, 204)
        mock_rfid_cls.assert_not_called()
        self.assertFalse(CardPass.objects.filter(pk=w.id).exists())

    def test_delete_config_stealth(self):
        v = MobilePass.objects.get(admin_name="pleb_v")
        url = f"/api/passes/manage/passes/mobile/{v.id}/"
        self.assertEqual(APIClient().delete(url).status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.delete(url).status_code, 404)
        self.assertTrue(MobilePass.objects.filter(pk=v.id).exists())

    def test_detail(self):
        c = self.staff_client()
        v = MobilePass.objects.get(admin_name="pleb_v")
        res = c.get(f"/api/passes/manage/passes/mobile/{v.id}/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["admin_name"], "pleb_v")
        self.assertEqual(data["subscription"]["name"], "S")
        self.assertNotIn("credential_ref", data)
        w = CardPass.objects.get(admin_name="pleb_w")
        res = c.get(f"/api/passes/manage/passes/rfid/{w.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["zone_name"], "Карта A")

        self.assertEqual(c.get("/api/passes/manage/passes/ss/1/").status_code, 404)
        self.assertEqual(
            c.get("/api/passes/manage/passes/mobile/99999/").status_code, 404,
        )

        self.assertEqual(
            APIClient().get(f"/api/passes/manage/passes/mobile/{v.id}/").status_code,
            404,
        )

    def test_pagination(self):
        c = self.staff_client()
        res = c.get("/api/passes/manage/passes/?page_size=1")
        body = res.json()
        self.assertEqual(body["count"], 2)
        self.assertEqual(len(body["results"]), 1)
        first_id = (body["results"][0]["type"], body["results"][0]["id"])
        res2 = c.get("/api/passes/manage/passes/?page_size=1&page=2")
        body2 = res2.json()
        self.assertEqual(len(body2["results"]), 1)
        self.assertNotEqual(
            first_id, (body2["results"][0]["type"], body2["results"][0]["id"]),
        )

        res3 = c.get("/api/passes/manage/passes/?page_size=1&page=99")
        self.assertEqual(res3.json()["results"], [])


class OverviewAdminApiTests(AdminApiAccessMixin, APITestCase):
    def test_stealth(self):
        self.assert_stealth("/api/passes/manage/overview/")

    def test_counters(self):
        plan = Plan.objects.create(name="Тариф-API")
        Subscription.objects.create(user=self.plain, name="S", plan=plan)
        res = self.staff_client().get("/api/passes/manage/overview/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["users"], 2)
        self.assertEqual(data["subscriptions"], 1)
        self.assertEqual(data["subscriptions_active"], 1)

        self.assertEqual(data["plans"], Plan.objects.filter(is_active=True).count())
        self.assertEqual(len(data["recent_users"]), 2)
        newest = data["recent_users"][0]
        self.assertIn("has_telegram", newest)


class AccessControlAdminApiTests(AdminApiAccessMixin, APITestCase):
    URL = "/api/passes/manage/acs/"

    def test_stealth(self):
        self.assert_stealth(self.URL)
        self.assertEqual(APIClient().post(self.URL + "sync/").status_code, 404)

    @patch("apps.passes.admin_api.acs_reconcile")
    def test_get_and_filter_by_username(self, mock_rec):
        mock_rec.return_value = {
            "fetched_at": timezone.now(), "summary": {}, "groups": [], "nodes": [],
            "rows": [{"username": "a"}, {"username": "b"}],
        }
        c = self.staff_client()
        self.assertEqual(len(c.get(self.URL).json()["rows"]), 2)
        res = c.get(self.URL + "?username=b&refresh=1")
        self.assertEqual(res.json()["rows"], [{"username": "b"}])
        mock_rec.assert_called_with(refresh=True)

    @patch("apps.passes.admin_api.acs_reconcile")
    def test_panel_down_502(self, mock_rec):
        mock_rec.side_effect = PanelAuthError("bad token")
        self.assertEqual(self.staff_client().get(self.URL).status_code, 502)

    @patch("apps.passes.admin_api.acs_reconcile")
    @patch("apps.passes.admin_api.sync_acs_users")
    def test_sync_selected(self, mock_sync, mock_rec):
        mock_sync.return_value = {"created": 1}
        mock_rec.return_value = {"rows": []}
        res = self.staff_client().post(
            self.URL + "sync/", {"usernames": ["newbie"]}, format="json",
        )
        self.assertEqual(res.status_code, 200)
        mock_sync.assert_called_once_with(usernames=["newbie"], push=False, resolutions={})
        self.assertEqual(res.json()["report"], {"created": 1})

    @patch("apps.passes.admin_api.acs_reconcile")
    @patch("apps.passes.admin_api.sync_acs_users")
    def test_sync_apply_with_resolutions(self, mock_sync, mock_rec):
        mock_sync.return_value = {"pushed": 1}
        mock_rec.return_value = {"rows": []}
        body = {"push": True, "resolutions": {"eva": {"active": "spacehub", "groups": "panel"}}}
        res = self.staff_client().post(self.URL + "sync/", body, format="json")
        self.assertEqual(res.status_code, 200)
        mock_sync.assert_called_once_with(
            usernames=None, push=True, resolutions=body["resolutions"],
        )

    @patch("apps.passes.admin_api.sync_acs_users")
    def test_sync_bad_push_or_resolutions_400(self, mock_sync):
        c = self.staff_client()
        for body in (
            {"push": "yes"},
            {"push": True, "resolutions": {"eva": {"status": "spacehub"}}},
            {"push": True, "resolutions": {"eva": {"active": "mine"}}},
            {"push": True, "resolutions": ["eva"]},

            {"push": False, "resolutions": {"eva": {"active": "spacehub"}}},
        ):
            res = c.post(self.URL + "sync/", body, format="json")
            self.assertEqual(res.status_code, 400, body)
        mock_sync.assert_not_called()

    @patch("apps.passes.admin_api.sync_acs_users")
    def test_sync_bad_usernames_400(self, mock_sync):
        res = self.staff_client().post(
            self.URL + "sync/", {"usernames": "newbie"}, format="json",
        )
        self.assertEqual(res.status_code, 400)
        mock_sync.assert_not_called()

import hashlib
import hmac
import json
from datetime import timedelta

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.users.models import User
from apps.monitoring.models import Terminal
from ..models import ControllerAccount, Plan, Zone, WebhookEvent
from ..services import grant_full_subscription


@override_settings(ACS_WEBHOOK_SECRET="test-events", DEMO_MODE=True)
class VisitTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="tester")
        plan = Plan.objects.create(name="Дневной", hours=1)
        plan.zones.add(Zone.objects.create(name="Зал", site="Атриум", external_code="main", panel_type="acs"))
        self.sub = grant_full_subscription(self.user, plan)
        self.row = ControllerAccount.objects.get()
        self.terminal = Terminal.objects.create(address="T1", nodes=[{"name": "Атриум"}])

    def send(self, key, event):
        body = json.dumps({"id": key, "terminal": "T1", "account": str(self.row.ref), "event": event})
        signature = hmac.new(b"test-events", body.encode(), hashlib.sha256).hexdigest()
        return self.client.post("/api/passes/events/", body, content_type="application/json",
                                HTTP_X_SIGNATURE=signature)

    def test_exit_is_idempotent_and_limit_enforced(self):
        self.assertEqual(self.send("in", "enter").status_code, 200)
        ControllerAccount.objects.update(entered_at=timezone.now() - timedelta(minutes=61))
        self.assertEqual(self.send("out", "exit").status_code, 200)
        self.assertTrue(self.send("out", "exit").json()["duplicate"])
        self.row.refresh_from_db()
        self.assertEqual(self.row.minutes, 61)
        self.assertEqual(self.send("next", "enter").status_code, 400)
        self.assertEqual(WebhookEvent.objects.count(), 2)

    def test_reject_unsigned_and_non_staff(self):
        self.assertEqual(self.client.post("/api/passes/events/", {}).status_code, 403)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get("/api/passes/manage/simulator/").status_code, 404)

    def test_terminal_failure_and_expiry(self):
        self.terminal.faulty = True
        self.terminal.save()
        self.assertEqual(self.send("fail", "enter").status_code, 400)
        self.terminal.faulty = False
        self.terminal.save()
        self.sub.expires_at = timezone.now() - timedelta(days=1)
        self.sub.save()
        self.assertEqual(self.send("expired", "enter").status_code, 400)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get("/api/subscriptions/").json(), [])


    def scan(self, key, event, code):
        body = json.dumps({"id": key, "terminal": "T1", "code": code, "event": event})
        signature = hmac.new(b"test-events", body.encode(), hashlib.sha256).hexdigest()
        return self.client.post("/api/passes/events/", body, content_type="application/json",
                                HTTP_X_SIGNATURE=signature)

    def test_shared_time_and_no_double_entry(self):
        from ..services import grant_card_pass
        zone = Zone.objects.create(name="Стойка", panel_type="carddesk", site="Атриум")
        card = grant_card_pass(self.user, zone, subscription=self.sub)
        code = self.sub.mobile_passes.get().scan_token
        self.assertEqual(self.scan("qr", "enter", code).status_code, 200)
        self.assertEqual(self.scan("again", "enter", card.card_number).status_code, 400)
        self.assertEqual(self.scan("qr-exit", "exit", code).status_code, 200)
        self.assertEqual(self.scan("rfid", "enter", card.card_number).status_code, 200)
        ControllerAccount.objects.filter(kind="rfid").update(entered_at=timezone.now()-timedelta(minutes=59))
        self.assertEqual(self.scan("rfid-exit", "exit", card.card_number).status_code, 200)
        self.assertEqual(self.scan("limit", "enter", code).status_code, 400)
        self.assertNotIn(code, str(list(WebhookEvent.objects.values("payload"))))

    @override_settings(BOT_INTERNAL_SECRET="test-internal")
    def test_bot_summary_has_no_credentials(self):
        self.user.telegram_id = 123
        self.user.save()
        path = "/api/passes/bot/"
        self.assertEqual(self.client.post(path, {"telegram_id": 123}).status_code, 403)
        response = self.client.post(path, {"telegram_id": 123, "bot_secret": "test-internal"})
        self.assertEqual(response.json(), [{"name": "Дневной", "hours": 1, "expiry": None, "used": 0}])


    def test_multi_use_invite_grants_independent_passes(self):
        from apps.invites.models import Invite
        from apps.invites.views import _finalize_invite
        invite = Invite.objects.create(max_uses=2, recipient_label="Семинар")
        original = grant_full_subscription(None, self.sub.plan, invite=invite)
        _finalize_invite(invite, self.user)
        invite.refresh_from_db()
        other = User.objects.create_user(username="second")
        _finalize_invite(invite, other)
        self.assertEqual(invite.subscriptions.count(), 2)
        second = invite.subscriptions.get(user=other)
        self.assertNotEqual(second.mobile_passes.get().scan_token, original.mobile_passes.get().scan_token)


    def test_multiple_plans_sites_methods_and_private_delivery(self):
        plan = Plan.objects.create(name="Команда", hours=2)
        hall = self.sub.plan.zones.get()
        quiet = Zone.objects.create(name="Тихий зал", site=hall.site, panel_type="acs", external_code="quiet")
        other = Zone.objects.create(name="Офис", site="Маяк", panel_type="acs", external_code="east")
        desk = Zone.objects.create(name="Турникет", site=hall.site, panel_type="carddesk")
        plan.zones.add(hall, quiet, other, desk)
        team = grant_full_subscription(self.user, plan)
        self.assertEqual(team.mobile_passes.count(), 2)
        mobile = team.mobile_passes.get(zones=hall)
        self.assertEqual(mobile.zones.count(), 2)
        foreign = team.mobile_passes.get(zones=other)
        card = team.card_passes.get()
        self.assertNotEqual(mobile.scan_token, self.sub.mobile_passes.get().scan_token)

        self.terminal.kind = "QR"
        self.terminal.save()
        self.assertEqual(self.scan("wrong-site", "enter", foreign.scan_token).status_code, 400)
        self.assertEqual(self.scan("wrong-method", "enter", card.card_number).status_code, 400)
        self.assertEqual(self.scan("right", "enter", mobile.scan_token).status_code, 200)
        self.assertEqual(self.scan("other-plan", "enter", self.sub.mobile_passes.get().scan_token).status_code, 400)
        self.assertEqual(self.scan("leave", "exit", mobile.scan_token).status_code, 200)
        self.terminal.kind = "RFID"
        self.terminal.save()
        self.assertEqual(self.scan("wrong-qr", "enter", mobile.scan_token).status_code, 400)
        self.assertEqual(self.scan("card", "enter", card.card_number).status_code, 200)

        self.client.force_authenticate(self.user)
        response = self.client.get("/api/subscriptions/")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(mobile.scan_token, str(response.json()))
        self.assertNotIn(card.card_number, str(response.json()))
        data = {s["id"]: s for s in response.json()}
        self.assertEqual(data[self.sub.pk]["used_minutes"], 0)
        self.assertEqual(data[team.pk]["used_minutes"], 1)
        passes = data[team.pk]["passes"]
        self.assertEqual(len(passes), 3)
        info = next(c for c in passes if c["type"] == "rfid")
        self.assertTrue(info["inside"])
        self.assertEqual(info["last_four"], card.card_number[-4:])
        self.assertEqual(info["readers"][0]["site"], hall.site)
        self.assertFalse(any(c["readers"] for c in passes if c["type"] == "mobile"))
        self.assertEqual(self.scan("exit-card", "exit", card.card_number).status_code, 200)

        path = f"/api/passes/mobile/{mobile.pk}/qr/"
        resp = self.client.get(path)
        self.assertEqual(resp["Cache-Control"], "no-store")
        self.assertTrue(resp.json()["qr_code"].startswith("data:image/png;base64,"))
        self.client.force_authenticate(User.objects.create_user(username="visitor"))
        self.assertEqual(self.client.get(path).status_code, 404)
        self.client.force_authenticate(self.user)
        team.expires_at = timezone.now() - timedelta(minutes=1)
        team.save()
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(len(self.client.get("/api/subscriptions/").json()), 1)

    def test_extension_preserves_disabled_pass_and_existing_balance(self):
        from ..services import change_subscription_group, resume_subscription, set_config_active, suspend_subscription
        site = Zone.objects.create(name="Запад", site="Маяк", panel_type="acs", external_code="west")
        self.assertTrue(change_subscription_group(self.sub, site, add=True))
        self.assertFalse(change_subscription_group(self.sub, site, add=True))
        cfg = self.sub.mobile_passes.get(zones=site)
        self.assertEqual(self.sub.mobile_passes.count(), 2)
        self.assertEqual(self.scan("other-site", "enter", cfg.scan_token).status_code, 400)
        set_config_active(cfg, False)
        suspend_subscription(self.sub)
        from ..services import sync_acs_users
        sync_acs_users()
        resume_subscription(self.sub)
        self.assertFalse(ControllerAccount.objects.get(name=cfg.admin_name).enabled)
        self.assertTrue(ControllerAccount.objects.get(name=self.row.name).enabled)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get(f"/api/passes/mobile/{cfg.pk}/qr/").status_code, 404)
        self.assertEqual(len(self.client.get("/api/subscriptions/").json()[0]["passes"]), 1)

    def test_simulator_checks_lane_and_method(self):
        self.user.is_staff = True
        self.user.save()
        self.client.force_authenticate(self.user)
        Terminal.objects.create(address="T1", lane=2, kind="RFID", nodes=self.terminal.nodes)
        path = "/api/passes/manage/simulator/"
        data = {"action": "enter", "account": str(self.row.ref), "terminal": "T1", "lane": 2}
        self.assertEqual(self.client.post(path, data, format="json").status_code, 400)
        data["lane"] = 1
        self.assertEqual(self.client.post(path, data, format="json").status_code, 200)
        self.assertEqual(self.send("ambiguous", "exit").status_code, 400)

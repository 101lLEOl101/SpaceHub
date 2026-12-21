from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.test import TestCase, override_settings
from django.utils import timezone

from apps.passes.adapters import PanelError, AccessAdapter, CardDeskAdapter
from apps.passes.models import Zone, Subscription, MobilePass, CardPass
from apps.passes.services import resume_subscription, suspend_subscription
from apps.passes.tasks import (
    deactivate_expired_subscriptions,
    notify_expiring_subscriptions,
    sync_acs_users_task,
)
from apps.users.models import User


def _acs_adapter():
    return MagicMock(spec=AccessAdapter)


def _rfid_adapter():
    return MagicMock(spec=CardDeskAdapter)


class SuspendResumeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="bob", password="x")
        self.rfid_zone = Zone.objects.create(
            name="Карта B", site="Атриум", panel_type=Zone.PanelType.CARD_DESK,
        )
        self.sub = Subscription.objects.create(user=self.user, name="Phone")
        self.mobile = MobilePass.objects.create(
            subscription=self.sub, admin_name="bob", user_name="bob",
        )
        self.rfid = CardPass.objects.create(
            subscription=self.sub, zone=self.rfid_zone, admin_name="bob-rfid",
            user_name="bob", card_id="42", card_number="A100001245EF",
        )

    def test_suspend_disables_both_panels_not_delete(self):
        acs, rfid = _acs_adapter(), _rfid_adapter()
        suspend_subscription(self.sub, acs_adapter=acs, rfid_adapter=rfid)
        acs.set_user_active.assert_called_once_with("bob", False)
        rfid.set_user_active.assert_called_once_with("42", False)
        acs.delete_user.assert_not_called()
        rfid.delete_user.assert_not_called()
        self.sub.refresh_from_db()
        self.assertFalse(self.sub.is_active)

        self.assertTrue(MobilePass.objects.filter(pk=self.mobile.pk).exists())
        self.assertTrue(CardPass.objects.filter(pk=self.rfid.pk).exists())

    def test_resume_enables_and_reactivates(self):
        self.sub.is_active = False
        self.sub.save(update_fields=["is_active"])
        acs, rfid = _acs_adapter(), _rfid_adapter()
        resume_subscription(self.sub, acs_adapter=acs, rfid_adapter=rfid)
        acs.set_user_active.assert_called_once_with("bob", True)
        rfid.set_user_active.assert_called_once_with("42", True)
        self.sub.refresh_from_db()
        self.assertTrue(self.sub.is_active)

    @override_settings(RFID_ENABLED=False)
    def test_suspend_skips_rfid_when_rfid_disabled(self):
        acs = _acs_adapter()
        with patch(
            "apps.passes.services.CardDeskAdapter", side_effect=PanelError("no creds"),
        ):
            suspend_subscription(self.sub, acs_adapter=acs)
        acs.set_user_active.assert_called_once_with("bob", False)
        self.sub.refresh_from_db()
        self.assertFalse(self.sub.is_active)

    def test_suspend_skips_rfid_without_client_id(self):
        self.rfid.card_id = ""
        self.rfid.save(update_fields=["card_id"])
        acs, rfid = _acs_adapter(), _rfid_adapter()
        suspend_subscription(self.sub, acs_adapter=acs, rfid_adapter=rfid)
        rfid.set_user_active.assert_not_called()
        acs.set_user_active.assert_called_once_with("bob", False)

    def test_panel_error_leaves_is_active_untouched(self):
        acs, rfid = _acs_adapter(), _rfid_adapter()
        acs.set_user_active.side_effect = PanelError("boom")
        with self.assertRaises(PanelError):
            suspend_subscription(self.sub, acs_adapter=acs, rfid_adapter=rfid)
        self.sub.refresh_from_db()
        self.assertTrue(self.sub.is_active)


class DeactivateExpiredTaskTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="u", password="x")
        self.now = timezone.now()

    def _sub(self, name, expires_at, is_active=True):
        sub = Subscription.objects.create(
            user=self.user, name=name, expires_at=expires_at, is_active=is_active,
        )
        MobilePass.objects.create(
            subscription=sub, admin_name=f"acs-{name}", user_name=name,
        )
        return sub

    def _run(self, acs, rfid):
        from unittest.mock import patch
        with patch("apps.passes.tasks.AccessAdapter", return_value=acs), \
             patch("apps.passes.tasks.CardDeskAdapter", return_value=rfid):
            return deactivate_expired_subscriptions(grace_days=3)

    def test_suspends_only_expired_beyond_grace(self):
        expired = self._sub("expired", self.now - timedelta(days=5))
        in_grace = self._sub("ingrace", self.now - timedelta(days=1))
        future = self._sub("future", self.now + timedelta(days=10))
        never = self._sub("never", None)
        acs, rfid = _acs_adapter(), _rfid_adapter()

        result = self._run(acs, rfid)

        self.assertEqual(result["suspended"], 1)
        self.assertEqual(result["candidates"], 1)
        for s, active in [(expired, False), (in_grace, True), (future, True), (never, True)]:
            s.refresh_from_db()
            self.assertEqual(s.is_active, active, f"{s.name} should be active={active}")
        acs.set_user_active.assert_called_once_with("acs-expired", False)

    def test_already_inactive_not_reprocessed(self):
        self._sub("old", self.now - timedelta(days=30), is_active=False)
        acs, rfid = _acs_adapter(), _rfid_adapter()
        result = self._run(acs, rfid)
        self.assertEqual(result["candidates"], 0)
        acs.set_user_active.assert_not_called()

    def test_panel_failure_counted_not_fatal(self):
        self._sub("a", self.now - timedelta(days=5))
        self._sub("b", self.now - timedelta(days=5))
        acs, rfid = _acs_adapter(), _rfid_adapter()
        acs.set_user_active.side_effect = PanelError("down")
        result = self._run(acs, rfid)
        self.assertEqual(result["failed"], 2)
        self.assertEqual(result["suspended"], 0)


@override_settings(SUBSCRIPTION_EXPIRY_NOTICE_DAYS=[7, 3, 1])
class NotifyExpiringTaskTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="u", telegram_id=555)
        self.now = timezone.now()

    def _sub(self, name, days_from_now, telegram=True, notified=None, is_active=True):
        owner = self.user if telegram else User.objects.create_user(username=f"n{name}")


        return Subscription.objects.create(
            user=owner, name=name,
            expires_at=self.now + timedelta(days=days_from_now, hours=12),
            is_active=is_active, expiry_notified_days=notified,
        )

    def _run(self):
        with patch("apps.passes.tasks.send_telegram_message", return_value=True) as m:
            result = notify_expiring_subscriptions()
        return result, m

    def test_notifies_once_per_threshold(self):
        sub = self._sub("s", 5)
        result, m = self._run()
        self.assertEqual(result["notified"], 1)
        m.assert_called_once()
        self.assertEqual(m.call_args.args[0], 555)
        sub.refresh_from_db()
        self.assertEqual(sub.expiry_notified_days, 7)

        result2, m2 = self._run()
        self.assertEqual(result2["notified"], 0)
        m2.assert_not_called()

    def test_escalates_to_more_urgent_threshold(self):
        sub = self._sub("s", 2, notified=7)
        result, _ = self._run()
        self.assertEqual(result["notified"], 1)
        sub.refresh_from_db()
        self.assertEqual(sub.expiry_notified_days, 3)

    def test_no_telegram_skipped(self):
        self._sub("s", 5, telegram=False)
        result, m = self._run()
        self.assertEqual(result["notified"], 0)
        m.assert_not_called()

    def test_expired_not_notified(self):
        self._sub("s", -1)
        result, m = self._run()
        self.assertEqual(result["notified"], 0)
        m.assert_not_called()

    def test_renewal_resets_flag(self):
        sub = self._sub("s", 30, notified=1)
        result, m = self._run()
        self.assertEqual(result["reset"], 1)
        self.assertEqual(result["notified"], 0)
        m.assert_not_called()
        sub.refresh_from_db()
        self.assertIsNone(sub.expiry_notified_days)

    def test_send_failure_leaves_flag_unset(self):
        sub = self._sub("s", 5)
        with patch("apps.passes.tasks.send_telegram_message", return_value=False):
            result = notify_expiring_subscriptions()
        self.assertEqual(result["failed"], 1)
        self.assertEqual(result["notified"], 0)
        sub.refresh_from_db()
        self.assertIsNone(sub.expiry_notified_days)


class SyncAccessControlTaskTests(TestCase):
    @patch("apps.passes.tasks.sync_acs_users")
    def test_reports(self, mock_sync):
        mock_sync.return_value = {"created": 2}
        self.assertEqual(sync_acs_users_task(), {"created": 2})

    @patch("apps.passes.tasks.sync_acs_users")
    def test_panel_down_not_fatal(self, mock_sync):
        mock_sync.side_effect = PanelError("down")
        self.assertIn("error", sync_acs_users_task())

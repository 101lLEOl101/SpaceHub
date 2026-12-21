from unittest.mock import MagicMock, patch

from django.core.cache import cache
from django.test import TestCase, override_settings

from apps.passes.adapters import PanelError, AccessAdapter, CardDeskAdapter
from apps.passes.services import _acs_usage_map, _carddesk_usage_map


@override_settings(TESTING=False)
class UsageCacheTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_acs_failure_is_cached_briefly(self):
        acs = MagicMock(spec=AccessAdapter)
        acs.list_users.side_effect = PanelError("timeout")
        self.assertIsNone(_acs_usage_map(acs))
        self.assertIsNone(_acs_usage_map(acs))

        self.assertEqual(acs.list_users.call_count, 1)

    def test_acs_success_cached(self):
        acs = MagicMock(spec=AccessAdapter)
        acs.list_users.return_value = ([{"username": "a", "usedMinutes": 5}], 1)
        self.assertEqual(_acs_usage_map(acs), {"a": 5})
        self.assertEqual(_acs_usage_map(acs), {"a": 5})
        self.assertEqual(acs.list_users.call_count, 1)

    @override_settings(RFID_ENABLED=True)
    def test_carddesk_failure_is_cached_briefly(self):
        rfid = MagicMock(spec=CardDeskAdapter)
        rfid.list_users.side_effect = PanelError("down")
        self.assertIsNone(_carddesk_usage_map(rfid))
        self.assertIsNone(_carddesk_usage_map(rfid))
        self.assertEqual(rfid.list_users.call_count, 1)

    @override_settings(RFID_ENABLED=False)
    def test_carddesk_not_called_when_rfid_disabled(self):
        with patch("apps.passes.services.CardDeskAdapter") as cls:
            self.assertIsNone(_carddesk_usage_map())
        cls.assert_not_called()

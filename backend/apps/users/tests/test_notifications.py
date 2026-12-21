from unittest.mock import patch

import requests
from django.test import TestCase, override_settings

from apps.users.notifications import send_telegram_message

TOKEN = "123456:SECRET-bot-token"


@override_settings(BOT_TOKEN=TOKEN)
class SendTelegramMessageTests(TestCase):
    @patch("apps.users.notifications.requests.post")
    def test_network_error_does_not_log_token(self, mock_post):
        mock_post.side_effect = requests.ConnectionError(
            f"Max retries exceeded with url: /bot{TOKEN}/sendMessage"
        )
        with self.assertLogs("apps.users.notifications", level="ERROR") as logs:
            self.assertFalse(send_telegram_message(1, "hi"))
        self.assertNotIn(TOKEN, "\n".join(logs.output))
        self.assertNotIn("SECRET", "\n".join(logs.output))

    @patch("apps.users.notifications.requests.post")
    def test_non_json_response_is_failure(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.side_effect = ValueError("not json")
        mock_post.return_value.text = "<html>"
        self.assertFalse(send_telegram_message(1, "hi"))

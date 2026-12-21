import unittest

from handlers.start import BTN_CHANGE_PASSWORD, BTN_SET_PASSWORD, _main_menu_keyboard


class MenuTests(unittest.TestCase):
    def test_password_button(self):
        for has_password, expected in [(False, BTN_SET_PASSWORD), (True, BTN_CHANGE_PASSWORD)]:
            keyboard = _main_menu_keyboard("", has_password)
            self.assertEqual(keyboard.keyboard[0][0].text, expected)


    def test_usage_summary(self):
        from handlers.start import format_summary
        self.assertIn("1 ч 5 мин", format_summary([dict(name="A", expiry=None, hours=2, used=55)]))
        self.assertIn("безлимит", format_summary([dict(name="A", expiry=None, hours=0, used=10)]))
        self.assertIn("Нет действующих", format_summary([]))

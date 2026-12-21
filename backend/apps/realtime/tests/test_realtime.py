"""WebSocket админки: билеты, consumer, рассылка событий по сигналам."""
import json
from unittest.mock import patch

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from channels.routing import URLRouter
from asgiref.testing import ApplicationCommunicator
from django.contrib.auth import get_user_model
from django.utils import timezone
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from apps.passes.models import Subscription
from apps.realtime import tickets
from apps.realtime.events import GROUP, notify
from apps.realtime.routing import websocket_urlpatterns

User = get_user_model()
WS_APP = URLRouter(websocket_urlpatterns)


class WebsocketCommunicator(ApplicationCommunicator):
    """Мини-версия channels.testing.WebsocketCommunicator: пакет
    Для тестов используем встроенный ApplicationCommunicator из asgiref."""

    def __init__(self, app, path):
        p, _, qs = path.partition("?")
        super().__init__(app, {
            "type": "websocket", "path": p, "query_string": qs.encode(),
            "headers": [], "subprotocols": [],
        })

    async def connect(self, timeout=1):
        await self.send_input({"type": "websocket.connect"})
        resp = await self.receive_output(timeout)
        return resp["type"] == "websocket.accept", resp

    async def receive_json_from(self, timeout=1):
        resp = await self.receive_output(timeout)
        return json.loads(resp["text"])

    async def disconnect(self, code=1000, timeout=1):
        await self.send_input({"type": "websocket.disconnect", "code": code})
        await self.wait(timeout)


class TicketViewTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        cls.plain = User.objects.create_user(username="pleb", password="x")

    def test_stealth(self):
        url = "/api/realtime/manage/ticket/"
        self.assertEqual(APIClient().post(url).status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.post(url).status_code, 404)

    def test_issue_and_consume_once(self):
        c = APIClient()
        c.force_authenticate(self.staff)
        res = c.post("/api/realtime/manage/ticket/")
        self.assertEqual(res.status_code, 200)
        t = res.json()["ticket"]
        self.assertEqual(tickets.consume(t), self.staff.pk)
        self.assertIsNone(tickets.consume(t))  # одноразовый
        self.assertIsNone(tickets.consume(""))
        self.assertIsNone(tickets.consume("x" * 500))


class ConsumerTests(TransactionTestCase):
    def setUp(self):
        self.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        self.plain = User.objects.create_user(username="pleb", password="x")

    def test_rejects_without_valid_ticket(self):
        async def run():
            for path in ("/api/ws/manage/", "/api/ws/manage/?ticket=nope"):
                comm = WebsocketCommunicator(WS_APP, path)
                connected, _ = await comm.connect()
                self.assertFalse(connected)
        async_to_sync(run)()

    def test_rejects_non_staff_ticket(self):
        ticket = tickets.issue(self.plain.pk)

        async def run():
            comm = WebsocketCommunicator(WS_APP, f"/api/ws/manage/?ticket={ticket}")
            connected, _ = await comm.connect()
            self.assertFalse(connected)
        async_to_sync(run)()

    def test_staff_receives_changed_events(self):
        ticket = tickets.issue(self.staff.pk)

        async def run():
            comm = WebsocketCommunicator(WS_APP, f"/api/ws/manage/?ticket={ticket}")
            connected, _ = await comm.connect()
            self.assertTrue(connected)
            self.assertEqual(await comm.receive_json_from(), {"type": "hello"})
            await get_channel_layer().group_send(
                GROUP, {"type": "manage.changed", "topics": ["users"]},
            )
            self.assertEqual(
                await comm.receive_json_from(), {"type": "changed", "topics": ["users"]},
            )
            await comm.disconnect()
        async_to_sync(run)()

    def test_ticket_reuse_rejected(self):
        ticket = tickets.issue(self.staff.pk)

        async def run():
            first = WebsocketCommunicator(WS_APP, f"/api/ws/manage/?ticket={ticket}")
            self.assertTrue((await first.connect())[0])
            second = WebsocketCommunicator(WS_APP, f"/api/ws/manage/?ticket={ticket}")
            self.assertFalse((await second.connect())[0])
            await first.disconnect()
        async_to_sync(run)()


class NotifyTests(TestCase):
    @patch("apps.realtime.events.send")
    def test_signals_coalesce_until_commit(self, mock_send):
        with self.captureOnCommitCallbacks(execute=True):
            u = User.objects.create_user(username="newbie", password="x")
            Subscription.objects.create(user=u, name="Дневной", expires_at=timezone.now())
            mock_send.assert_not_called()  # до коммита — ничего
        mock_send.assert_called_once_with(["subscriptions", "users"])

    @patch("apps.realtime.events.send")
    def test_unknown_topics_ignored(self, mock_send):
        with self.captureOnCommitCallbacks(execute=True):
            notify("nonsense")
        mock_send.assert_not_called()

    def test_send_survives_broken_layer(self):
        """Redis лёг — сохранение модели не падает."""
        class Broken:
            async def group_send(self, *a, **kw):
                raise ConnectionError("redis down")
        with patch("apps.realtime.events.get_channel_layer", return_value=Broken()):
            with self.captureOnCommitCallbacks(execute=True):
                User.objects.create_user(username="ok", password="x")

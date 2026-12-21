from __future__ import annotations

from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.contrib.auth import get_user_model

from . import tickets
from .events import GROUP


@database_sync_to_async
def _staff_user_id(ticket: str) -> int | None:
    user_id = tickets.consume(ticket)
    if user_id is None:
        return None
    ok = get_user_model().objects.filter(
        pk=user_id, is_active=True, is_staff=True,
    ).exists()
    return user_id if ok else None


class ManageEventsConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        qs = parse_qs((self.scope.get("query_string") or b"").decode())
        ticket = (qs.get("ticket") or [""])[0]
        user_id = await _staff_user_id(ticket)
        if user_id is None:
            await self.close()
            return
        self.user_id = user_id
        await self.channel_layer.group_add(GROUP, self.channel_name)
        await self.accept()
        await self.send_json({"type": "hello"})

    async def disconnect(self, code):
        if getattr(self, "user_id", None) is not None:
            await self.channel_layer.group_discard(GROUP, self.channel_name)

    async def receive_json(self, content, **kwargs):
        return

    async def manage_changed(self, event):
        await self.send_json({"type": "changed", "topics": event.get("topics", [])})

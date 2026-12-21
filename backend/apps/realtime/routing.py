from django.urls import path

from .consumers import ManageEventsConsumer

websocket_urlpatterns = [
    path("api/ws/manage/", ManageEventsConsumer.as_asgi()),
]

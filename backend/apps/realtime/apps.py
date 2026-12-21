from django.apps import AppConfig


class RealtimeConfig(AppConfig):
    """WebSocket-события React-админки (Django Channels).

    Только сигнал «что-то поменялось, перечитай»: данные по WS не ходят, страница
    сама перезапрашивает свой REST."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.realtime"
    verbose_name = "Realtime (WebSocket админки)"

    def ready(self):
        from . import signals  # noqa: F401 — подключает post_save/post_delete

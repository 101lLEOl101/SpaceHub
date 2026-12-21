from celery import shared_task

from .models import Terminal
from .services import ingest_report


@shared_task
def refresh_terminals():
    checks = [
        {"type": "terminal", "key": t.key, "name": t.key, "title": "Считыватель",
         "ok": not t.faulty, "error": "Нет ответа от контроллера" if t.faulty else "",
         "details": {"latency_ms": 12 + t.id * 3}}
        for t in Terminal.objects.filter(is_monitored=True, is_hidden=False)
    ]
    return ingest_report({"checks": checks})

from __future__ import annotations

import logging
from datetime import timedelta

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from .models import HealthCheck, Terminal

log = logging.getLogger(__name__)


STALE_AFTER = timedelta(minutes=5)
MAX_CHECKS = 300
PANEL_NODES_KEY = "monitoring:panel"
PANEL_NODES_TTL = 30


SEVERITY = {"error": 3, "stale": 2, "unknown": 1, "ok": 0, "disabled": -1}


class ReportError(ValueError):
    pass


def _str(v, field: str, *, max_len: int, required: bool = True) -> str:
    if v is None or v == "":
        if required:
            raise ReportError(f"{field}: обязательное поле")
        return ""
    if not isinstance(v, str):
        raise ReportError(f"{field}: строка")
    return v.strip()[:max_len]


def ingest_report(data) -> dict:
    if not isinstance(data, dict) or not isinstance(data.get("checks"), list):
        raise ReportError("checks: список")
    checks = data["checks"]
    if len(checks) > MAX_CHECKS:
        raise ReportError(f"checks: не больше {MAX_CHECKS}")

    now = timezone.now()
    parsed = []
    for i, c in enumerate(checks):
        if not isinstance(c, dict):
            raise ReportError(f"checks[{i}]: объект")
        ttype = c.get("type")
        if ttype not in HealthCheck.Target.values:
            raise ReportError(f"checks[{i}].type: одно из {', '.join(HealthCheck.Target.values)}")
        ok = c.get("ok")
        if not isinstance(ok, bool):
            raise ReportError(f"checks[{i}].ok: true/false")
        details = c.get("details") or {}
        if not isinstance(details, dict):
            raise ReportError(f"checks[{i}].details: объект")
        parsed.append({
            "key": _str(c.get("key"), f"checks[{i}].key", max_len=128),
            "type": ttype,
            "name": _str(c.get("name"), f"checks[{i}].name", max_len=128),
            "title": _str(c.get("title"), "title", max_len=200, required=False),
            "ok": ok,
            "error": "" if ok else (_str(c.get("error"), "error", max_len=2000, required=False)
                                    or "проверка не прошла"),
            "details": details,
        })

    changed = 0
    with transaction.atomic():
        existing = {h.key: h for h in HealthCheck.objects.select_for_update().filter(
            key__in=[p["key"] for p in parsed])}
        for p in parsed:
            h = existing.get(p["key"])
            if h is None:
                HealthCheck.objects.create(
                    key=p["key"], target_type=p["type"], target_name=p["name"],
                    title=p["title"], ok=p["ok"], error=p["error"], details=p["details"],
                    checked_at=now, since=now,
                )
                changed += 1
                continue
            if h.ok != p["ok"]:
                h.since = now
                changed += 1
            h.target_type, h.target_name, h.title = p["type"], p["name"], p["title"]
            h.ok, h.error, h.details, h.checked_at = p["ok"], p["error"], p["details"], now
            h.save()
    if changed:
        from apps.realtime.events import notify
        notify("monitoring")
    return {"saved": len(parsed), "changed": changed}


def _panel_snapshot():
    from apps.passes.adapters import AccessAdapter
    return {"nodes": [
        {"name": site["name"], "address": site["name"],
         "connected": True, "disabled": False, "message": "", "status_change": None,
         "users_online": site["usersOnline"], "firmware": "2.4"}
        for site in AccessAdapter().list_nodes()
    ]}, None


def probe_source(terminal):
    return terminal.probe_from or "Ресепшен"


def monitor_config():
    return {"terminals": [t.key for t in Terminal.objects.filter(is_monitored=True, is_hidden=False)]}


def _check_state(h: HealthCheck, now) -> str:
    if now - h.checked_at > STALE_AFTER:
        return "stale"
    return "ok" if h.ok else "error"


def _check_json(h: HealthCheck, now) -> dict:
    return {
        "key": h.key,
        "title": h.title or h.key,
        "state": _check_state(h, now),
        "error": h.error,
        "details": h.details,
        "checked_at": h.checked_at,
        "since": h.since,
    }


def _worst(states) -> str:
    states = list(states)
    if not states:
        return "unknown"
    return max(states, key=lambda s: SEVERITY[s])


def _reason(source: str, text: str, since=None, state: str = "error") -> dict:
    return {"source": source, "text": text, "since": since, "state": state}


def _check_reasons(checks: list[dict], source: str) -> list[dict]:
    out = []
    for c in checks:
        if c["state"] == "error":
            out.append(_reason(source, f"{c['title']}: {c['error']}", c["since"]))
        elif c["state"] == "stale":
            out.append(_reason(source, f"{c['title']}: нет свежих данных монитора",
                               c["checked_at"], "stale"))
    return out


def build_status() -> dict:
    now = timezone.now()
    checks = list(HealthCheck.objects.all())
    by_target: dict[tuple[str, str], list[dict]] = {}
    for h in checks:
        by_target.setdefault((h.target_type, h.target_name), []).append(_check_json(h, now))

    snap, panel_error = _panel_snapshot()
    panel = snap["nodes"] if snap else None

    terminals = []
    terminals_by_node: dict[str, list[dict]] = {}
    for r in Terminal.objects.filter(is_hidden=False):
        watched = r.in_panel and r.is_monitored and not r.unprobeable
        rc = by_target.get(("terminal", r.key), []) if watched else []
        state = _worst(c["state"] for c in rc)
        src = probe_source(r)
        info = ""
        if not r.in_panel:
            info = "Терминала с этим кодом больше нет в панели"
        elif not r.is_monitored:
            info = "Мониторинг выключен"
        elif r.unprobeable:
            info = r.unprobeable
        elif not rc:
            info = "Ждём первый отчёт монитора"
        item = {
            "id": r.id, "key": r.key, "name": r.name, "title": r.title,
            "address": r.address, "lane": r.lane, "placement": r.placement,
            "nodes": [n.get("name", "") for n in r.nodes or []],
            "remarks": r.remarks or [], "in_panel": r.in_panel,
            "probe_from": r.probe_from, "probe_source": src,
            "is_monitored": r.is_monitored, "unprobeable": r.unprobeable,
            "kind": r.kind, "provider": r.provider, "note": r.note,
            "state": state, "info": info,
            "reasons": _check_reasons(rc, r.title),
            "checks": rc,
            "checked_at": max((c["checked_at"] for c in rc), default=None),
        }
        terminals.append(item)
        if r.in_panel:
            for n in item["nodes"]:
                terminals_by_node.setdefault(n.lower(), []).append(item)

    names: dict[str, dict | None] = {}
    for n in panel or []:
        names[n["name"].lower()] = n

    extra = {name for (t, name) in by_target if t == "node"} | {
        n for r in terminals if r["in_panel"] for n in r["nodes"]
    }
    for name in extra:
        names.setdefault(name.lower(), None)

    node_checks = {n.lower(): v for (t, n), v in by_target.items() if t == "node"}
    nodes = []
    for key, pn in names.items():
        display = pn["name"] if pn else next((x for x in extra if x.lower() == key), key)
        nc = node_checks.get(key, [])
        rel = terminals_by_node.get(key, [])
        reasons: list[dict] = []
        states: list[str] = []
        if pn is not None:
            if pn["disabled"]:
                states.append("disabled")
            elif not pn["connected"]:
                states.append("error")
                msg = pn["message"] or "филиал не подключена к панели"
                reasons.append(_reason("Панель", msg, pn["status_change"]))
            else:
                states.append("ok")
        states += [c["state"] for c in nc]
        reasons += _check_reasons(nc, "Филиал")
        own_state = "disabled" if pn and pn["disabled"] else _worst(states)
        for r in rel:
            states.append(r["state"] if r["state"] in ("error", "stale") else "ok")
            if r["state"] in ("error", "stale"):
                reasons += [
                    _reason(f"Через терминал {r['title']}", x["text"], x["since"], x["state"])
                    for x in r["reasons"]
                ]
        state = "disabled" if pn and pn["disabled"] else _worst(states)
        nodes.append({
            "name": display,
            "panel": pn,
            "state": state,
            "own_state": own_state,
            "reasons": reasons,
            "checks": nc,
            "terminals": [r["key"] for r in rel],
        })
    nodes.sort(key=lambda n: (-SEVERITY[n["state"]], n["name"].lower()))
    terminals.sort(key=lambda r: (-SEVERITY[r["state"]], r["name"].lower()))

    control = [
        {"name": name, "type": t, "state": _worst(c["state"] for c in cs), "checks": cs,
         "reasons": _check_reasons(cs, name)}
        for (t, name), cs in sorted(by_target.items())
        if t in ("front", "origin", "other")
    ]
    last_dt = max((h.checked_at for h in checks), default=None)
    return {
        "generated_at": now,
        "last_report_at": last_dt,
        "monitor_stale": last_dt is None or now - last_dt > STALE_AFTER,
        "panel_error": panel_error,
        "nodes": nodes,
        "terminals": terminals,
        "control": control,
        "summary": {
            "nodes_error": sum(1 for n in nodes if n["state"] == "error"),
            "terminals_error": sum(1 for r in terminals if r["state"] == "error"),
            "nodes": len(nodes),
            "terminals": len(terminals),
        },
    }


def user_locations(user):
    return {"available": True, "locations": [
        {"name": n["name"], "state": n["state"]} for n in build_status()["nodes"]
    ]}


def bot_staff_status():
    return build_status()["summary"]

from __future__ import annotations

import logging
import re
from typing import Iterable

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from .adapters import PanelError, AccessAdapter, CardDeskAdapter
from .models import Plan, Zone, Subscription, MobilePass, CardPass

log = logging.getLogger(__name__)
User = get_user_model()


class PassServiceError(Exception):
    pass


_ACS_USERNAME_RE = re.compile(r"[^a-zA-Z0-9_-]")
_ACS_USERNAME_MAX = 36
_ACS_USERNAME_MIN = 3


def _sanitize_acs_username(base: str) -> str:
    cleaned = _ACS_USERNAME_RE.sub("_", base or "user")[:_ACS_USERNAME_MAX]
    if len(cleaned) < _ACS_USERNAME_MIN:
        cleaned = (cleaned + "_user")[:_ACS_USERNAME_MAX]
    return cleaned or "user"


def _resolve_unique_acs_name(base: str) -> str:
    candidate = _sanitize_acs_username(base)
    if not MobilePass.objects.filter(admin_name=candidate).exists():
        return candidate
    counter = 2
    while True:
        suffix = f"-{counter}"
        head = candidate[: _ACS_USERNAME_MAX - len(suffix)]
        attempt = f"{head}{suffix}"
        if not MobilePass.objects.filter(admin_name=attempt).exists():
            return attempt
        counter += 1


def _validate_acs_zones(zones: list[Zone]) -> list[str]:
    if not zones:
        raise PassServiceError("zones list must not be empty")
    not_acs = [s.name for s in zones if s.panel_type != Zone.PanelType.ACS]
    if not_acs:
        raise PassServiceError(
            f"zones must all be AccessControl: not-acs={not_acs}"
        )
    tags = [s.external_code for s in zones if s.external_code]
    missing = [s.name for s in zones if not s.external_code]
    if missing:
        raise PassServiceError(
            f"zones without external_code (group code): {missing}"
        )
    return tags


def set_subscription_zones(
    cfg: MobilePass,
    zones: Iterable[Zone],
    *,
    previous: Iterable[Zone] | None = None,
    adapter: AccessAdapter | None = None,
) -> MobilePass:
    zones = list(zones)
    tags = _validate_acs_zones(zones)
    prev = list(cfg.zones.all()) if previous is None else list(previous)
    removed = {s.external_code for s in prev if s.external_code} - set(tags)
    a = adapter or AccessAdapter()

    try:
        panel_user = a.get_user(cfg.admin_name)
        if panel_user is None:
            raise PanelError(f"'{cfg.admin_name}' not found on panel")
        current = _extract_group_uuids(panel_user.get("accessGroups"))
        merged = [q for q in current if q not in removed]
        merged += [t for t in tags if t not in merged]
        if set(merged) != set(current):
            a.update_user_doors(cfg.admin_name, merged)
    except PanelError as e:
        raise PassServiceError(f"AccessControl update_user_doors failed: {e}") from e

    kept = [q for q in merged if q not in tags]
    with transaction.atomic():
        cfg.zones.set(zones)
        cfg.last_synced_at = timezone.now()
        cfg.save(update_fields=["last_synced_at"])

    log.info(
        "subscription zones updated: admin_name=%s zones=%s kept_panel_only=%s",
        cfg.admin_name, [s.name for s in zones], kept,
    )
    return cfg


def grant_acs_subscription(
    user: User | None,
    zones: Iterable[Zone],
    *,
    admin_name: str = "",
    user_name: str = "",
    description: str = "",
    invite=None,
    subscription=None,
    adapter: AccessAdapter | None = None,
) -> MobilePass:
    zones = list(zones)
    group_uuids = _validate_acs_zones(zones)

    base = (admin_name or "").strip()
    if not base:
        if user is None:
            raise PassServiceError(
                "admin_name required when user is None (ownerless config)"
            )
        base = user.username

    a = adapter or AccessAdapter()


    cfg = None
    for attempt in range(3):
        admin_name = _resolve_unique_acs_name(base)
        try:
            result = a.create_user(admin_name, group_uuids)
        except PanelError as e:
            raise PassServiceError(f"AccessControl create_user failed: {e}") from e

        try:
            with transaction.atomic():
                cfg = MobilePass.objects.create(
                    invite=invite,
                    subscription=subscription,
                    admin_name=admin_name,
                    user_name=user_name or admin_name,
                    description=description,
                    credential_ref=result.credential_ref,
                    source=MobilePass.Source.AUTO,
                    last_synced_at=timezone.now(),
                )
                cfg.zones.set(zones)
                if invite is not None:
                    cfg.linked_articles.set(invite.linked_articles.all())
                    cfg.linked_videos.set(invite.linked_videos.all())
            break
        except IntegrityError as e:
            try:
                a.delete_user(admin_name)
            except PanelError:
                log.warning(
                    "grant: cleanup of orphaned panel user %s failed", admin_name,
                )
            if attempt == 2:
                raise PassServiceError(
                    f"admin_name collision unresolved after retries: {e}"
                ) from e

    log.info(
        "AccessControl subscription granted: user=%s admin_name=%s zones=%s",
        user.username if user else "<none>",
        admin_name, [s.name for s in zones],
    )
    return cfg


def revoke_acs_subscription(
    cfg: MobilePass,
    *,
    delete_local: bool = False,
    adapter: AccessAdapter | None = None,
) -> None:
    a = adapter or AccessAdapter()
    try:
        a.delete_user(cfg.admin_name)
    except PanelError as e:
        raise PassServiceError(f"AccessControl delete_user failed: {e}") from e

    if delete_local:
        cfg.delete()
    else:
        cfg.is_active = False
        cfg.save(update_fields=["is_active"])

    log.info("AccessControl subscription revoked: admin_name=%s delete_local=%s",
             cfg.admin_name, delete_local)


def grant_subscription(user, zones, **kwargs) -> MobilePass:
    return grant_acs_subscription(user, list(zones), **kwargs)


def revoke_subscription(
    cfg: MobilePass, *, delete_local: bool = False, adapter=None,
) -> None:
    return revoke_acs_subscription(
        cfg, delete_local=delete_local, adapter=adapter
    )


def _extract_group_uuids(groups) -> list[str]:
    out: list[str] = []
    for sq in groups or []:
        if isinstance(sq, dict):
            uid = sq.get("uuid")
            if uid:
                out.append(uid)
        elif isinstance(sq, str):
            out.append(sq)
    return out


SYNC_FIELDS = ("active", "groups")
SYNC_CONFLICT_REASONS = ("both_changed", "sub_inactive")


def _acs_known_groups() -> dict[str, Zone]:
    return {
        s.external_code: s
        for s in Zone.objects.filter(
            panel_type=Zone.PanelType.ACS, is_active=True,
        )
        if s.external_code
    }


def _acs_panel_state(u: dict, known) -> dict:
    return {
        "active": (u.get("status") or "") != "DISABLED",
        "groups": sorted(
            {q for q in _extract_group_uuids(u.get("accessGroups")) if q in known}
        ),
    }


def _acs_db_state(cfg: MobilePass, known) -> dict:
    return {
        "active": cfg.is_active and (not cfg.subscription_id or cfg.subscription.is_active),
        "groups": sorted({s.external_code for s in cfg.zones.all() if s.external_code in known}),
    }


def acs_sync_changes(
    cfg: MobilePass,
    panel_user: dict,
    known,
    *,
    resolutions: dict | None = None,
    fields: tuple[str, ...] = SYNC_FIELDS,
) -> list[dict]:
    ours = _acs_db_state(cfg, known)
    theirs = _acs_panel_state(panel_user, known)
    base = cfg.panel_base or {}
    resolutions = resolutions or {}
    sub = cfg.subscription
    out: list[dict] = []


    o, t, b = ours["active"], theirs["active"], base.get("active")
    if "active" in fields and o != t:
        ch = {"field": "active", "spacehub": o, "panel": t}
        res = resolutions.get("active")
        if res in ("spacehub", "panel"):
            ch.update(direction="push" if res == "spacehub" else "pull", resolved=res)
        elif b is not None and t == b:
            ch.update(direction="push")
        elif b is not None and o != b:
            ch.update(direction="conflict", reason="both_changed")
        else:
            ch.update(direction="pull")
            if t and sub is not None and not sub.is_active:
                ch.update(direction="conflict", reason="sub_inactive")
        ch["result"] = (
            o if ch["direction"] == "push"
            else t if ch["direction"] == "pull" else None
        )
        out.append(ch)


    o_set, t_set = set(ours["groups"]), set(theirs["groups"])
    if "groups" in fields and o_set != t_set:
        ch = {"field": "groups", "spacehub": sorted(o_set), "panel": sorted(t_set)}
        res = resolutions.get("groups")
        b_raw = base.get("groups")
        if res in ("spacehub", "panel"):
            merged = o_set if res == "spacehub" else t_set
            ch["resolved"] = res
        elif b_raw is None:
            merged = t_set
        else:
            b_set = set(b_raw)
            merged = (b_set | (o_set - b_set) | (t_set - b_set)) - (
                (b_set - o_set) | (b_set - t_set)
            )
        if merged == t_set:
            ch["direction"] = "pull"
        elif merged == o_set:
            ch["direction"] = "push"
        else:
            ch["direction"] = "merge"
        ch["result"] = sorted(merged)
        out.append(ch)
    return out


def _acs_apply_user(
    cfg: MobilePass,
    u: dict,
    changes: list[dict],
    known: dict[str, Zone],
    *,
    push: bool,
    adapter: AccessAdapter | None,
    fields: tuple[str, ...] = SYNC_FIELDS,
) -> tuple[bool, bool]:
    theirs = _acs_panel_state(u, known)
    want_db: dict = {}
    want_panel: dict = {}
    for ch in changes:
        d = ch["direction"]
        if d == "conflict":
            continue
        if d in ("pull", "merge"):
            want_db[ch["field"]] = ch["result"]
        if d in ("push", "merge"):
            want_panel[ch["field"]] = ch["result"]

    pushed = False
    if push and want_panel:
        status = None
        if "active" in want_panel:
            status = "ACTIVE" if want_panel["active"] else "DISABLED"
        groups = None
        if "groups" in want_panel:
            foreign = [
                q for q in _extract_group_uuids(u.get("accessGroups"))
                if q not in known
            ]
            groups = list(dict.fromkeys(foreign + want_panel["groups"]))
        adapter.patch_user_state(
            cfg.admin_name, u, status=status, groups=groups,
        )
        pushed = True
        if "active" in want_panel:
            theirs["active"] = want_panel["active"]
        if "groups" in want_panel:
            theirs["groups"] = sorted(want_panel["groups"])

    changed: list[str] = []
    with transaction.atomic():
        if "active" in want_db and cfg.is_active != want_db["active"]:
            cfg.is_active = want_db["active"]
            changed.append("is_active")
            sub = cfg.subscription
            if cfg.is_active and sub is not None and not sub.is_active:
                sub.is_active = True
                sub.save(update_fields=["is_active"])
        zones_changed = False
        if "groups" in want_db:
            keep = [s for s in cfg.zones.all() if s.external_code not in known]
            target = keep + [known[q] for q in want_db["groups"] if q in known]
            if {s.id for s in cfg.zones.all()} != {s.id for s in target}:
                cfg.zones.set(target)
                zones_changed = True

        ours = {"active": cfg.is_active, "groups": sorted(
            want_db["groups"] if "groups" in want_db else _acs_db_state(cfg, known)["groups"]
        )}
        base = dict(cfg.panel_base or {})
        for f in fields:
            if ours[f] == theirs[f]:
                base[f] = ours[f]
        if base != (cfg.panel_base or {}):
            cfg.panel_base = base
            changed.append("panel_base")
        if changed:
            cfg.save(update_fields=changed)
    db_changed = zones_changed or any(f != "panel_base" for f in changed)
    return db_changed, pushed


def sync_acs_users(
    *,
    adapter: AccessAdapter | None = None,
    page_size: int = 500,
    usernames: Iterable[str] | None = None,
    push: bool = False,
    resolutions: dict | None = None,
    panel_users: list[dict] | None = None,
    create_missing: bool = True,
    fields: tuple[str, ...] = SYNC_FIELDS,
) -> dict:
    only = set(usernames) if usernames is not None else None
    resolutions = resolutions or {}
    known = _acs_known_groups()

    a = adapter
    if panel_users is None:
        a = a or AccessAdapter()
        panel_users = []
        start = 0
        while True:
            batch, total = a.list_users(size=page_size, start=start, return_total=True)
            if not batch:
                break
            panel_users.extend(batch)
            start += len(batch)
            if start >= total:
                break
    if only is not None:
        panel_users = [u for u in panel_users if u.get("username") in only]

    names = [u["username"] for u in panel_users if u.get("username")]
    existing = {
        c.admin_name: c
        for c in MobilePass.objects.filter(admin_name__in=names)
        .select_related("subscription")
        .prefetch_related("zones")
    }

    created = updated = unchanged = pushed = pending_push = 0
    conflicts: list[dict] = []
    errors: list[dict] = []
    unmatched_groups: set[str] = set()
    now = timezone.now()
    seen_ids: list[int] = []

    for u in panel_users:
        username = u.get("username")
        if not username:
            continue
        group_uuids = _extract_group_uuids(u.get("accessGroups", []))
        unmatched_groups.update(q for q in group_uuids if q not in known)
        controller_ref = u.get("credentialRef", "")

        cfg = existing.get(username)
        if cfg is None:
            if not create_missing:
                continue
            state = _acs_panel_state(u, known)
            with transaction.atomic():
                cfg = MobilePass.objects.create(
                    admin_name=username,
                    credential_ref=controller_ref,
                    source=MobilePass.Source.AUTO,
                    last_synced_at=now,
                    is_active=state["active"],
                    panel_base=state,
                )
                cfg.zones.set([known[q] for q in state["groups"]])
            created += 1
            continue

        changes = acs_sync_changes(
            cfg, u, known, resolutions=resolutions.get(username), fields=fields,
        )
        for ch in changes:
            if ch["direction"] == "conflict":
                conflicts.append(
                    {"username": username, "field": ch["field"], "reason": ch["reason"]}
                )
            elif not push and ch["direction"] in ("push", "merge"):
                pending_push += 1
        if push and a is None and any(
            ch["direction"] in ("push", "merge") for ch in changes
        ):
            a = AccessAdapter()
        try:
            db_changed, did_push = _acs_apply_user(
                cfg, u, changes, known, push=push, adapter=a, fields=fields,
            )
        except PanelError as e:
            log.warning("acs sync: push '%s' failed: %s", username, e)
            errors.append({"username": username, "error": str(e)[:300]})
            continue
        if did_push:
            pushed += 1


        if controller_ref and cfg.credential_ref != controller_ref:
            cfg.credential_ref = controller_ref
            cfg.save(update_fields=["credential_ref"])
            db_changed = True
        if db_changed or did_push:
            updated += 1
        else:
            unchanged += 1
        seen_ids.append(cfg.id)


    if seen_ids:
        MobilePass.objects.filter(id__in=seen_ids).update(last_synced_at=now)

    log.info(
        "AccessControl sync: panel_users=%d created=%d updated=%d unchanged=%d pushed=%d "
        "pending_push=%d conflicts=%d errors=%d unmatched_groups=%s",
        len(panel_users), created, updated, unchanged, pushed, pending_push,
        len(conflicts), len(errors), sorted(unmatched_groups),
    )
    if created or updated:
        invalidate_acs_reconcile()
    return {
        "panel_users": len(panel_users),
        "created": created,
        "updated": updated,
        "unchanged": unchanged,
        "pushed": pushed,
        "pending_push": pending_push,
        "conflicts": conflicts,
        "errors": errors,
        "unmatched_groups": sorted(unmatched_groups),
    }


RECONCILE_ISSUES = (
    "missing_in_db",
    "missing_on_panel",
    "status",
    "groups_panel_only",
    "groups_db_only",
    "unknown_group",
    "credential_ref_changed",
)
_RECONCILE_CACHE = "acs:reconcile"
_RECONCILE_TTL = 60

RECONCILE_ONLINE_WINDOW_SEC = 5 * 60


def _parse_dt(value):
    if not value:
        return None
    from django.utils.dateparse import parse_datetime

    try:
        return parse_datetime(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def invalidate_acs_reconcile() -> None:
    from apps.realtime.events import notify

    cache.delete(_RECONCILE_CACHE)
    notify("acs")


def acs_reconcile(
    *,
    adapter: AccessAdapter | None = None,
    refresh: bool = False,
) -> dict:
    use_cache = not getattr(settings, "TESTING", False)
    if use_cache and not refresh:
        cached = cache.get(_RECONCILE_CACHE)
        if cached is not None:
            return cached

    a = adapter or AccessAdapter()
    panel_users = a.list_all_users()
    panel_groups = a.list_access_groups()
    try:
        panel_nodes = a.list_nodes()
    except PanelError as e:
        log.warning("acs_reconcile: nodes unavailable: %s", e)
        panel_nodes = []
    node_name = {n.get("uuid"): n.get("name") for n in panel_nodes if n.get("uuid")}

    zones = list(Zone.objects.filter(panel_type=Zone.PanelType.ACS))
    known = {s.external_code: s for s in zones if s.external_code and s.is_active}
    sync_counts = {"pull": 0, "push": 0, "merge": 0, "conflict": 0}
    zone_by_tag = {s.external_code: s for s in zones if s.external_code}
    group_name = {q.get("uuid"): q.get("name") for q in panel_groups if q.get("uuid")}

    passes = {
        c.admin_name: c
        for c in MobilePass.objects.select_related(
            "subscription__user", "subscription__plan",
        ).prefetch_related("zones")
    }
    panel_by_name = {u["username"]: u for u in panel_users if u.get("username")}

    now = timezone.now()
    rows: list[dict] = []
    issue_counts = dict.fromkeys(RECONCILE_ISSUES, 0)
    online_now = 0
    usage_total = 0

    names = list(panel_by_name) + [n for n in passes if n not in panel_by_name]
    for username in names:
        p = panel_by_name.get(username)
        c = passes.get(username)
        if p is None and (
            not c.is_active or c.source != MobilePass.Source.AUTO
        ):
            continue

        issues: list[str] = []
        p_sq = _extract_group_uuids(p.get("accessGroups")) if p else []
        for sq in (p or {}).get("accessGroups") or []:
            if isinstance(sq, dict) and sq.get("uuid") and sq.get("name"):
                group_name.setdefault(sq["uuid"], sq["name"])
        d_sq = [s.external_code for s in c.zones.all() if s.external_code] if c else []

        if c is None:
            issues.append("missing_in_db")
        if p is None:
            issues.append("missing_on_panel")
        if p is not None and c is not None:
            enabled = c.is_active and (not c.subscription_id or c.subscription.is_active)
            if ((p.get("status") or "") != "DISABLED") != enabled:
                issues.append("status")
            if set(p_sq) - set(d_sq):
                issues.append("groups_panel_only")
            if set(d_sq) - set(p_sq):
                issues.append("groups_db_only")
            panel_url = p.get("credentialRef") or ""
            if panel_url and c.credential_ref and panel_url != c.credential_ref:
                issues.append("credential_ref_changed")
        if any(q not in zone_by_tag for q in p_sq):
            issues.append("unknown_group")
        for code in issues:
            issue_counts[code] += 1

        groups = []
        for q in dict.fromkeys(p_sq + d_sq):
            srv = zone_by_tag.get(q)
            groups.append({
                "uuid": q,
                "name": group_name.get(q) or (srv.name if srv else q[:8]),
                "where": "both" if q in p_sq and q in d_sq else ("panel" if q in p_sq else "db"),
                "zone_id": srv.id if srv else None,
            })

        panel = None
        if p is not None:
            usage = p.get("attendance") or {}
            online_at = usage.get("onlineAt") or p.get("onlineAt")
            online_dt = _parse_dt(online_at)
            is_online = p["inside"] if "inside" in p else bool(
                online_dt and (now - online_dt).total_seconds() < RECONCILE_ONLINE_WINDOW_SEC
            )
            online_now += is_online
            used = _acs_used_minutes(p)
            usage_total += used
            last_node = usage.get("lastSiteId") or p.get("lastSiteId")
            panel = {
                "status": p.get("status") or "",
                "used_minutes": used,
                "lifetime_minutes": usage.get("lifetimeMinutes")
                or p.get("lifetimeMinutes"),
                "online_at": online_at,
                "online": is_online,
                "last_node": node_name.get(last_node) if last_node else None,
                "expire_at": p.get("expireAt"),
                "pass_limit": p.get("passLimit"),
                "created_at": p.get("createdAt"),
            }

        sync = acs_sync_changes(c, p, known) if (c is not None and p is not None) else []
        for ch in sync:
            sync_counts[ch["direction"]] += 1
        sub = c.subscription if c else None
        rows.append({
            "username": username,
            "config_id": c.id if c else None,
            "config_active": c.is_active if c else None,
            "source": c.source if c else None,
            "subscription": {
                "id": sub.id,
                "name": sub.name,
                "is_active": sub.is_active,
                "expires_at": sub.expires_at,
                "plan": sub.plan.name if sub.plan else None,
            } if sub else None,
            "user": (
                {"id": sub.user.id, "username": sub.user.username}
                if sub and sub.user else None
            ),
            "panel": panel,
            "groups": groups,
            "issues": issues,

            "sync": sync,
        })

    seen_tags = set()
    groups_out = []
    for q in panel_groups:
        uid = q.get("uuid")
        if not uid:
            continue
        seen_tags.add(uid)
        srv = zone_by_tag.get(uid)
        info = q.get("info") or {}
        groups_out.append({
            "uuid": uid,
            "name": q.get("name") or uid[:8],
            "members": info.get("membersCount"),
            "doors": info.get("doorsCount"),
            "on_panel": True,
            "zone": (
                {"id": srv.id, "name": srv.name, "is_active": srv.is_active}
                if srv else None
            ),
        })
    for tag, srv in zone_by_tag.items():
        if tag not in seen_tags:
            groups_out.append({
                "uuid": tag,
                "name": srv.name,
                "members": None,
                "doors": None,
                "on_panel": False,
                "zone": {"id": srv.id, "name": srv.name, "is_active": srv.is_active},
            })

    if hasattr(type(a), "card_totals"):
        inside, minutes = a.card_totals()
        online_now += inside
        usage_total += minutes

    result = {
        "fetched_at": now,
        "summary": {
            "panel_users": len(panel_by_name),
            "spacehub_passes": sum(1 for r in rows if r["config_id"] is not None),
            "in_sync": sum(1 for r in rows if not r["issues"]),
            "with_issues": sum(1 for r in rows if r["issues"]),
            "issues": issue_counts,
            "online_now": online_now,
            "usage_minutes": usage_total,
            "groups_unmapped": sum(
                1 for q in groups_out if q["on_panel"] and q["zone"] is None
            ),
            "groups_missing_on_panel": sum(1 for q in groups_out if not q["on_panel"]),
            "sync": sync_counts,
        },
        "groups": groups_out,
        "nodes": [
            {
                "uuid": n.get("uuid"),
                "name": n.get("name"),
                "connected": n.get("isConnected"),
                "disabled": n.get("isDisabled"),
                "users_online": n.get("usersOnline"),
            }
            for n in panel_nodes
        ],
        "rows": rows,
    }
    if use_cache:
        cache.set(_RECONCILE_CACHE, result, _RECONCILE_TTL)
    return result


_RFID_NAME_MAX = 64


def _validate_carddesk_zone(zone: Zone) -> None:
    if zone.panel_type != Zone.PanelType.CARD_DESK:
        raise PassServiceError(
            f"zone '{zone.name}' is panel_type={zone.panel_type}, "
            "expected carddesk"
        )
    if not zone.is_active:
        raise PassServiceError(f"zone '{zone.name}' is not active")


def _default_rfid_card_name(user: User, zone: Zone) -> str:
    raw = f"{user.username}-{zone.name}"
    return raw[:_RFID_NAME_MAX]


def grant_card_pass(
    user: User | None,
    zone: Zone,
    *,
    admin_name: str = "",
    user_name: str = "",
    description: str = "",
    invite=None,
    subscription=None,
    adapter: CardDeskAdapter | None = None,
) -> CardPass:
    _validate_carddesk_zone(zone)

    base = (admin_name or "").strip()
    if not base:
        if user is None:
            raise PassServiceError(
                "admin_name required when user is None (ownerless RFID config)"
            )
        base = _default_rfid_card_name(user, zone)

    a = adapter or CardDeskAdapter()
    card_name = base[:_RFID_NAME_MAX]

    try:
        result = a.create_user(card_name, [])
    except PanelError as e:
        raise PassServiceError(f"card-desk create_user failed: {e}") from e

    with transaction.atomic():
        cfg = CardPass.objects.create(
            invite=invite,
            subscription=subscription,
            zone=zone,
            admin_name=card_name,
            user_name=user_name or card_name,
            description=description,
            card_number=result.card_number,
            card_id=result.external_id,
            source=CardPass.Source.AUTO,
            last_synced_at=timezone.now(),
        )
        if invite is not None:
            cfg.linked_articles.set(invite.linked_articles.all())
            cfg.linked_videos.set(invite.linked_videos.all())

    log.info(
        "card-desk card granted: user=%s zone=%s card_name=%s client_id=%s",
        user.username if user else "<none>",
        zone.name, card_name, result.external_id,
    )
    return cfg


def revoke_card_pass(
    cfg: CardPass,
    *,
    delete_local: bool = False,
    adapter: CardDeskAdapter | None = None,
) -> None:
    if cfg.card_id and settings.RFID_ENABLED:
        a = adapter or CardDeskAdapter()
        try:
            a.delete_user(cfg.card_id)
        except PanelError as e:
            if "404" not in str(e):
                raise PassServiceError(
                    f"card-desk delete_user failed: {e}"
                ) from e
            log.warning(
                "card-desk delete_user: already gone (client_id=%s)",
                cfg.card_id,
            )

    if delete_local:
        cfg.delete()
    else:
        cfg.is_active = False
        cfg.save(update_fields=["is_active"])

    log.info(
        "card-desk card revoked: admin_name=%s client_id=%s delete_local=%s",
        cfg.admin_name, cfg.card_id, delete_local,
    )


def sync_carddesk_cards(
    zone: Zone,
    *,
    adapter: CardDeskAdapter | None = None,
    fetch_passes: bool = True,
    force_refresh: bool = False,
) -> dict:
    _validate_carddesk_zone(zone)

    a = adapter or CardDeskAdapter()
    cards = a.list_users()


    client_ids = [str(p["id"]) for p in cards if p.get("id")]
    existing = {
        c.card_id: c
        for c in CardPass.objects.filter(card_id__in=client_ids)
    }

    created = updated = fetched = 0
    now = timezone.now()


    pending: list[tuple[str, dict]] = []
    for card in cards:
        client_id = card.get("id")
        if not client_id:
            continue
        cid = str(client_id)
        card_name = (card.get("name") or "")[:_RFID_NAME_MAX]
        is_enabled = card.get("enabled", True)

        defaults = {
            "admin_name": card_name,
            "zone": zone,
            "source": CardPass.Source.AUTO,
            "last_synced_at": now,
            "is_active": is_enabled,
        }

        prev = existing.get(cid)
        need_conf = fetch_passes and (
            force_refresh or prev is None or not prev.card_number
        )
        if need_conf:
            try:
                defaults["card_number"] = a.get_client_config(cid)
                fetched += 1
            except PanelError as e:
                log.warning(
                    "card-desk sync: get_client_config(%s) failed: %s",
                    cid, e,
                )
        pending.append((cid, defaults))


    with transaction.atomic():
        for cid, defaults in pending:
            _, was_created = CardPass.objects.update_or_create(
                card_id=cid,
                defaults=defaults,
            )
            if was_created:
                created += 1
            else:
                updated += 1

    log.info(
        "card-desk sync: zone=%s cards=%d created=%d updated=%d fetched=%d "
        "force_refresh=%s",
        zone.name, len(cards), created, updated, fetched, force_refresh,
    )
    return {
        "panel_cards": len(cards),
        "created": created,
        "updated": updated,
        "fetched": fetched,
    }


def check_plan_panels(
    plan: Plan,
    *,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> tuple[AccessAdapter | None, CardDeskAdapter | None]:
    zones = list(plan.zones.filter(is_active=True)) if plan else []
    need_acs = any(s.panel_type == Zone.PanelType.ACS for s in zones)
    need_rfid = any(s.panel_type == Zone.PanelType.CARD_DESK for s in zones)

    if need_acs:
        try:
            acs_adapter = acs_adapter or AccessAdapter()
        except PanelError as e:
            raise PassServiceError(f"AccessControl: {e}") from e
        if not acs_adapter.health_check():
            raise PassServiceError(
                "AccessControl-панель не отвечает (health check) — ничего не создано, "
                "попробуйте позже"
            )
    if need_rfid:
        try:
            rfid_adapter = rfid_adapter or CardDeskAdapter()
        except PanelError as e:
            raise PassServiceError(f"card-desk: {e}") from e
        if not rfid_adapter.health_check():
            raise PassServiceError(
                "card-desk-панель не отвечает (health check) — ничего не создано, "
                "попробуйте позже"
            )
    return acs_adapter, rfid_adapter


def _issue_site_pass(sub, zones, adapter=None):
    return grant_acs_subscription(
        sub.user, zones, admin_name=sub.name, user_name=zones[0].site,
        invite=sub.invite, subscription=sub, adapter=adapter,
    )


def grant_full_subscription(
    user: User | None,
    plan: Plan,
    *,
    name: str = "",
    expires_at=None,
    invite=None,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> Subscription:
    zones = list(plan.zones.filter(is_active=True)) if plan else []
    acs_zones = [s for s in zones if s.panel_type == Zone.PanelType.ACS]


    rfid_zones = (
        [s for s in zones if s.panel_type == Zone.PanelType.CARD_DESK]
        if settings.RFID_ENABLED else []
    )

    sub_name = (name or "").strip()
    if not sub_name:
        sub_name = (
            (user.username if user else "")
            or (getattr(invite, "recipient_label", "") if invite else "")
            or "Абонемент"
        )

    sub = Subscription.objects.create(
        user=user, invite=invite, name=sub_name, plan=plan, expires_at=expires_at,
    )

    created: list[tuple[str, object]] = []
    try:
        by_site: dict[str, list[Zone]] = {}
        for zone in acs_zones:
            by_site.setdefault(zone.site, []).append(zone)
        for group in by_site.values():
            mobile = _issue_site_pass(sub, group, acs_adapter)
            created.append(("mobile", mobile))
        for rfid_srv in rfid_zones:
            rfid_admin = sub_name if len(rfid_zones) == 1 else f"{sub_name}-{rfid_srv.name}"
            card = grant_card_pass(
                user, rfid_srv, admin_name=rfid_admin, user_name=sub_name,
                invite=invite, subscription=sub, adapter=rfid_adapter,
            )
            created.append(("rfid", card))
    except (PassServiceError, PanelError):
        for kind, cfg in created:
            try:
                if kind == "mobile":
                    revoke_acs_subscription(cfg, delete_local=True, adapter=acs_adapter)
                else:
                    revoke_card_pass(cfg, delete_local=True, adapter=rfid_adapter)
            except Exception:  # noqa: BLE001 — best-effort откат, исходная ошибка важнее
                log.exception("grant_full_subscription rollback failed for %s", kind)
        sub.delete()
        raise

    log.info(
        "full subscription granted: user=%s name=%s plan=%s mobile=%d rfid=%d",
        user.username if user else "<none>", sub_name,
        plan.name if plan else "-", len(by_site), len(rfid_zones),
    )
    return sub


def revoke_full_subscription(
    sub: Subscription,
    *,
    delete_local: bool = False,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> None:
    for cfg in sub.mobile_passes.all():
        revoke_acs_subscription(cfg, delete_local=delete_local, adapter=acs_adapter)
    for cfg in sub.card_passes.all():
        revoke_card_pass(cfg, delete_local=delete_local, adapter=rfid_adapter)
    if delete_local:
        sub.delete()
    else:
        sub.is_active = False
        sub.save(update_fields=["is_active"])
    log.info("full subscription revoked: name=%s delete_local=%s", sub.name, delete_local)


def _set_subscription_active(
    sub: Subscription,
    *,
    active: bool,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> None:
    for cfg in sub.mobile_passes.all():
        acs_adapter = acs_adapter or AccessAdapter()
        acs_adapter.set_user_active(cfg.admin_name, active and cfg.is_active)
    if settings.RFID_ENABLED:
        for cfg in sub.card_passes.all():
            if not cfg.card_id:
                continue
            rfid_adapter = rfid_adapter or CardDeskAdapter()
            rfid_adapter.set_user_active(str(cfg.card_id), active and cfg.is_active)
    sub.is_active = active
    update_fields = ["is_active"]
    if active:
        sub.expiry_notified_days = None
        update_fields.append("expiry_notified_days")
    sub.save(update_fields=update_fields)
    log.info(
        "subscription %s: name=%s", "resumed" if active else "suspended", sub.name
    )


def set_config_active(
    cfg: MobilePass | CardPass,
    active: bool,
    *,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> None:
    enabled = active and (not cfg.subscription_id or cfg.subscription.is_active)
    if isinstance(cfg, MobilePass):
        (acs_adapter or AccessAdapter()).set_user_active(cfg.admin_name, enabled)
    elif settings.RFID_ENABLED and cfg.card_id:
        (rfid_adapter or CardDeskAdapter()).set_user_active(str(cfg.card_id), enabled)
    cfg.is_active = active
    cfg.save(update_fields=["is_active"])
    invalidate_acs_reconcile()
    log.info("config %s: %s", "enabled" if active else "disabled", cfg.admin_name)


def suspend_subscription(
    sub: Subscription,
    *,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> None:
    _set_subscription_active(sub, active=False, acs_adapter=acs_adapter, rfid_adapter=rfid_adapter)


def resume_subscription(
    sub: Subscription,
    *,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> None:
    _set_subscription_active(sub, active=True, acs_adapter=acs_adapter, rfid_adapter=rfid_adapter)


def reset_subscription_usage(
    sub: Subscription, *, acs_adapter: AccessAdapter | None = None,
) -> int:
    cfgs = list(sub.mobile_passes.all())
    cards = list(sub.card_passes.exclude(card_id=None))
    if not cfgs and not cards:
        raise PassServiceError("У абонемента нет пропусков")
    for cfg in cfgs:
        acs_adapter = acs_adapter or AccessAdapter()
        acs_adapter.reset_user_usage(cfg.admin_name)
    if cards:
        adapter = CardDeskAdapter()
        for card in cards:
            adapter.reset_user_usage(card.card_id)
    return len(cfgs) + len(cards)


def change_subscription_group(
    sub: Subscription,
    zone: Zone,
    *,
    add: bool,
    acs_adapter: AccessAdapter | None = None,
) -> bool:
    cfgs = list(sub.mobile_passes.prefetch_related("zones"))
    if not cfgs:
        raise PassServiceError("у абонемента нет QR-пропуска")
    if add:
        # Не расширяем QR другого филиала при групповой выдаче.
        cfgs = [cfg for cfg in cfgs if any(z.site == zone.site for z in cfg.zones.all())]
        if not cfgs:
            with transaction.atomic():
                cfg = _issue_site_pass(sub, [zone], acs_adapter)
                if not sub.is_active:
                    (acs_adapter or AccessAdapter()).set_user_active(cfg.admin_name, False)
            invalidate_acs_reconcile()
            return True
    changed = False
    for cfg in cfgs:
        current = list(cfg.zones.all())
        has = any(s.pk == zone.pk for s in current)
        if add == has:
            continue
        new = current + [zone] if add else [s for s in current if s.pk != zone.pk]
        if not new:
            raise PassServiceError(
                f"«{zone.name}» — последняя группа у {cfg.admin_name}, убрать нельзя"
            )
        set_subscription_zones(cfg, new, previous=current, adapter=acs_adapter)
        changed = True
    if changed:
        invalidate_acs_reconcile()
    return changed


def _acs_used_minutes(u: dict) -> int:
    if u.get("usedMinutes") is not None:
        return u.get("usedMinutes") or 0
    return (u.get("attendance") or {}).get("usedMinutes") or 0


_USAGE_CACHE_TTL = 60
_USAGE_CACHE_ACS = "subusage:acs"
_USAGE_CACHE_RFID = "subusage:rfid"


_USAGE_DOWN_TTL = 30
_USAGE_DOWN_SUFFIX = ":down"


def _acs_usage_map(acs_adapter: AccessAdapter | None = None) -> dict | None:
    use_cache = not getattr(settings, "TESTING", False)
    if use_cache:
        cached = cache.get(_USAGE_CACHE_ACS)
        if cached is not None:
            return cached
        if cache.get(_USAGE_CACHE_ACS + _USAGE_DOWN_SUFFIX):
            return None
    acs_by_name: dict[str, int] = {}
    try:
        a = acs_adapter or AccessAdapter()
        start = 0
        while True:
            batch, total = a.list_users(size=500, start=start, return_total=True)
            if not batch:
                break
            for u in batch:
                if u.get("username"):
                    acs_by_name[u["username"]] = _acs_used_minutes(u)
            start += len(batch)
            if start >= total:
                break
    except PanelError:
        log.warning("subscription_usage: AccessControl unavailable")
        if use_cache:
            cache.set(_USAGE_CACHE_ACS + _USAGE_DOWN_SUFFIX, True, _USAGE_DOWN_TTL)
        return None
    if use_cache:
        cache.set(_USAGE_CACHE_ACS, acs_by_name, _USAGE_CACHE_TTL)
    return acs_by_name


def _carddesk_usage_map(rfid_adapter: CardDeskAdapter | None = None) -> dict | None:
    if not settings.RFID_ENABLED:
        return None
    use_cache = not getattr(settings, "TESTING", False)
    if use_cache:
        cached = cache.get(_USAGE_CACHE_RFID)
        if cached is not None:
            return cached
        if cache.get(_USAGE_CACHE_RFID + _USAGE_DOWN_SUFFIX):
            return None
    rfid_by_id: dict[str, int] = {}
    try:
        wa = rfid_adapter or CardDeskAdapter()
        for p in wa.list_users():
            if p.get("id") is not None:
                rfid_by_id[str(p["id"])] = (p.get("minutes") or 0) + (p.get("extraMinutes") or 0)
    except PanelError:
        log.warning("subscription_usage: card-desk unavailable")
        if use_cache:
            cache.set(_USAGE_CACHE_RFID + _USAGE_DOWN_SUFFIX, True, _USAGE_DOWN_TTL)
        return None
    if use_cache:
        cache.set(_USAGE_CACHE_RFID, rfid_by_id, _USAGE_CACHE_TTL)
    return rfid_by_id


def subscription_usage(
    subs,
    *,
    acs_adapter: AccessAdapter | None = None,
    rfid_adapter: CardDeskAdapter | None = None,
) -> dict:
    subs = list(subs)
    result = {s.id: {"used_minutes": 0, "available": False} for s in subs}
    if not subs:
        return result


    acs_by_name = _acs_usage_map(acs_adapter) or {}
    rfid_by_id = _carddesk_usage_map(rfid_adapter) or {}

    for s in subs:
        total_minutes = 0
        available = False
        for cfg in s.mobile_passes.all():
            if cfg.admin_name in acs_by_name:
                total_minutes += acs_by_name[cfg.admin_name]
                available = True
        for cfg in s.card_passes.all():
            cid = str(cfg.card_id) if cfg.card_id else None
            if cid and cid in rfid_by_id:
                total_minutes += rfid_by_id[cid]
                available = True
        result[s.id] = {"used_minutes": total_minutes, "available": available}
    return result

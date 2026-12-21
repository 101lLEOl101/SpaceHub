from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.passes.adapters import PanelError, AccessAdapter
from apps.passes.adapters.base import PanelClient
from apps.passes.models import Zone, Subscription, MobilePass
from apps.passes.services import (
    PassServiceError,
    _extract_group_uuids,
    _sanitize_acs_username,
    grant_acs_subscription,
    grant_subscription,
    revoke_acs_subscription,
    acs_reconcile,
    acs_sync_changes,
    revoke_subscription,
    set_subscription_zones,
    sync_acs_users,
)

User = get_user_model()

GROUP_A = "e51a1e43-6788-577e-a5a8-97ad85f3135f"


def _mock_adapter():
    return MagicMock(spec=AccessAdapter)


def _controller_user(username="bob", sub="test-acs-bob", group=GROUP_A, status="ACTIVE"):
    return {
        "username": username,
        "credentialRef": sub,
        "accessGroups": [{"uuid": group, "name": "Group"}],
        "status": status,
    }


class ExtractGroupUuidsTests(TestCase):
    def test_dict_form(self):
        self.assertEqual(
            _extract_group_uuids([{"uuid": "a", "name": "X"}, {"uuid": "b"}]),
            ["a", "b"],
        )

    def test_str_form(self):
        self.assertEqual(_extract_group_uuids(["a", "b"]), ["a", "b"])

    def test_empty_and_none(self):
        self.assertEqual(_extract_group_uuids([]), [])
        self.assertEqual(_extract_group_uuids(None), [])

    def test_dict_without_uuid_skipped(self):
        self.assertEqual(
            _extract_group_uuids([{"name": "no-uuid"}, {"uuid": "ok"}]), ["ok"]
        )


class SyncAccessControlUsersTests(TestCase):
    def setUp(self):
        self.s1 = Zone.objects.create(
            name="Атриум", site="Атриум",
            panel_type=Zone.PanelType.ACS, external_code=GROUP_A,
        )

    def test_creates_new_config(self):
        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user()], 1)
        result = sync_acs_users(adapter=adapter)
        self.assertEqual(result["created"], 1)
        cfg = MobilePass.objects.get(admin_name="bob")
        self.assertEqual(cfg.credential_ref, "test-acs-bob")
        self.assertEqual(set(cfg.zones.all()), {self.s1})

    def test_update_preserves_scan_token_and_repoints(self):
        existing = MobilePass.objects.create(
            admin_name="bob", user_name="bob",
            credential_ref="test-old-sub",
        )
        token_before = existing.scan_token
        self.assertTrue(token_before)

        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user(sub="test-acs-new")], 1)
        result = sync_acs_users(adapter=adapter)

        self.assertEqual(result["updated"], 1)
        existing.refresh_from_db()
        self.assertEqual(existing.scan_token, token_before)
        self.assertEqual(existing.credential_ref, "test-acs-new")
        self.assertEqual(set(existing.zones.all()), {self.s1})

    def test_unchanged_config_not_rewritten(self):
        cfg = MobilePass.objects.create(
            admin_name="bob", user_name="bob",
            credential_ref="test-acs-bob",
            is_active=True,
        )
        cfg.zones.set([self.s1])

        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user()], 1)
        result = sync_acs_users(adapter=adapter)

        self.assertEqual(result["unchanged"], 1)
        self.assertEqual(result["updated"], 0)
        self.assertEqual(result["created"], 0)

    def test_reports_unmatched_groups(self):
        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user(group="unknown-group")], 1)
        result = sync_acs_users(adapter=adapter)
        self.assertEqual(result["unmatched_groups"], ["unknown-group"])

    def test_inactive_status_sets_is_active_false(self):
        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user(status="DISABLED")], 1)
        sync_acs_users(adapter=adapter)
        self.assertFalse(MobilePass.objects.get(admin_name="bob").is_active)

    def test_pagination_single_page(self):
        adapter = _mock_adapter()
        adapter.list_users.return_value = (
            [_controller_user(username=f"u{i}") for i in range(3)], 3,
        )
        result = sync_acs_users(adapter=adapter, page_size=500)
        self.assertEqual(result["created"], 3)
        adapter.list_users.assert_called_once()

    def test_only_acs_zones_matched(self):
        Zone.objects.create(
            name="Other-same-tag", site="Атриум",
            panel_type=Zone.PanelType.MANUAL, external_code=GROUP_A,
        )
        adapter = _mock_adapter()
        adapter.list_users.return_value = ([_controller_user()], 1)
        sync_acs_users(adapter=adapter)
        cfg = MobilePass.objects.get(admin_name="bob")
        self.assertEqual(set(cfg.zones.all()), {self.s1})


def _acs_zone(name="Атриум", tag=GROUP_A):
    return Zone.objects.create(
        name=name, site="Атриум",
        panel_type=Zone.PanelType.ACS, external_code=tag,
    )


def _other_zone(name="OTHER", tag="manual-x"):
    return Zone.objects.create(
        name=name, site="Атриум",
        panel_type=Zone.PanelType.MANUAL, external_code=tag,
    )


class GrantAccessControlTests(TestCase):
    def test_creates_user_and_config(self):
        s = _acs_zone()
        adapter = _mock_adapter()
        adapter.create_user.return_value = PanelClient(
            external_id="uuid-1", credential_ref="test-acs-sub"
        )
        cfg = grant_acs_subscription(
            None, [s], admin_name="alice", adapter=adapter
        )
        adapter.create_user.assert_called_once_with("alice", [GROUP_A])
        self.assertEqual(cfg.credential_ref, "test-acs-sub")
        self.assertEqual(set(cfg.zones.all()), {s})
        self.assertEqual(cfg.source, MobilePass.Source.AUTO)
        self.assertTrue(cfg.scan_token)

    def test_grant_binds_invite(self):
        from apps.invites.models import Invite
        inv = Invite.objects.create(recipient_label="X")
        s = _acs_zone()
        adapter = _mock_adapter()
        adapter.create_user.return_value = PanelClient(
            external_id="u", credential_ref="test-acs-s"
        )
        cfg = grant_acs_subscription(
            None, [s], admin_name="alice", invite=inv, adapter=adapter
        )
        self.assertEqual(cfg.invite, inv)

    def test_requires_admin_name_when_user_none(self):
        s = _acs_zone()
        with self.assertRaises(PassServiceError):
            grant_acs_subscription(None, [s], adapter=_mock_adapter())

    def test_rejects_non_acs_zone(self):
        with self.assertRaises(PassServiceError):
            grant_acs_subscription(
                None, [_other_zone()], admin_name="bob", adapter=_mock_adapter()
            )

    def test_unique_name_suffix_on_collision(self):
        MobilePass.objects.create(admin_name="alice", user_name="alice")
        s = _acs_zone()
        adapter = _mock_adapter()
        adapter.create_user.return_value = PanelClient(
            external_id="u", credential_ref="test-acs-s"
        )
        cfg = grant_acs_subscription(
            None, [s], admin_name="alice", adapter=adapter
        )
        self.assertNotEqual(cfg.admin_name, "alice")
        self.assertTrue(cfg.admin_name.startswith("alice"))

    def test_retries_on_race_and_cleans_orphan(self):
        s = _acs_zone()
        adapter = _mock_adapter()
        calls = {"n": 0}

        def _side_effect(name, tags, **kw):
            calls["n"] += 1
            if calls["n"] == 1:
                MobilePass.objects.create(admin_name=name, user_name=name)
            return PanelClient(external_id="u", credential_ref="test-acs-s")

        adapter.create_user.side_effect = _side_effect
        cfg = grant_acs_subscription(
            None, [s], admin_name="alice", adapter=adapter
        )
        self.assertNotEqual(cfg.admin_name, "alice")
        self.assertEqual(adapter.create_user.call_count, 2)

        adapter.delete_user.assert_called_once_with("alice")


class SetZonesDispatchTests(TestCase):
    def test_acs_dispatch(self):
        s = _acs_zone()
        cfg = MobilePass.objects.create(
            admin_name="bob", user_name="bob", credential_ref="test-acs-x"
        )
        adapter = _mock_adapter()
        adapter.get_user.return_value = {"username": "bob", "accessGroups": []}
        set_subscription_zones(cfg, [s], adapter=adapter)
        adapter.update_user_doors.assert_called_once_with("bob", [GROUP_A])
        self.assertEqual(set(cfg.zones.all()), {s})

    def test_keeps_groups_added_manually_on_panel(self):
        a_srv = _acs_zone()
        b_srv = Zone.objects.create(
            name="Core", site="Атриум", panel_type=Zone.PanelType.ACS,
            external_code="core-uuid",
        )
        cfg = MobilePass.objects.create(admin_name="eva", user_name="eva")
        cfg.zones.set([a_srv])
        adapter = _mock_adapter()
        adapter.get_user.return_value = {
            "username": "eva",
            "accessGroups": [{"uuid": GROUP_A}, {"uuid": "guest-manual"}],
        }
        set_subscription_zones(cfg, [a_srv, b_srv], adapter=adapter)
        adapter.update_user_doors.assert_called_once_with(
            "eva", [GROUP_A, "guest-manual", "core-uuid"]
        )

    def test_removed_group_dropped_manual_kept(self):
        a_srv = _acs_zone()
        b_srv = Zone.objects.create(
            name="Core", site="Атриум", panel_type=Zone.PanelType.ACS,
            external_code="core-uuid",
        )
        cfg = MobilePass.objects.create(admin_name="eva", user_name="eva")
        adapter = _mock_adapter()
        adapter.get_user.return_value = {
            "username": "eva",
            "accessGroups": [
                {"uuid": GROUP_A}, {"uuid": "core-uuid"}, {"uuid": "guest-manual"},
            ],
        }
        set_subscription_zones(
            cfg, [a_srv], previous=[a_srv, b_srv], adapter=adapter,
        )
        adapter.update_user_doors.assert_called_once_with(
            "eva", [GROUP_A, "guest-manual"]
        )
        self.assertEqual(set(cfg.zones.all()), {a_srv})

    def test_same_set_does_not_patch_panel(self):
        s = _acs_zone()
        cfg = MobilePass.objects.create(admin_name="bob", user_name="bob")
        cfg.zones.set([s])
        adapter = _mock_adapter()
        adapter.get_user.return_value = {"accessGroups": [{"uuid": GROUP_A}]}
        set_subscription_zones(cfg, [s], adapter=adapter)
        adapter.update_user_doors.assert_not_called()

    def test_missing_on_panel_is_error(self):
        s = _acs_zone()
        cfg = MobilePass.objects.create(admin_name="ghost", user_name="ghost")
        adapter = _mock_adapter()
        adapter.get_user.return_value = None
        with self.assertRaises(PassServiceError):
            set_subscription_zones(cfg, [s], adapter=adapter)
        self.assertFalse(cfg.zones.exists())

    def test_mixed_panel_types_rejected(self):
        cfg = MobilePass.objects.create(admin_name="bob", user_name="bob")
        with self.assertRaises(PassServiceError):
            set_subscription_zones(cfg, [_acs_zone(), _other_zone()])


class RevokeAccessControlTests(TestCase):
    def setUp(self):
        self.s = _acs_zone()
        self.cfg = MobilePass.objects.create(admin_name="bob", user_name="bob")
        self.cfg.zones.set([self.s])

    def test_deactivates(self):
        adapter = _mock_adapter()
        revoke_acs_subscription(self.cfg, adapter=adapter)
        adapter.delete_user.assert_called_once_with("bob")
        self.cfg.refresh_from_db()
        self.assertFalse(self.cfg.is_active)

    def test_delete_local(self):
        adapter = _mock_adapter()
        revoke_acs_subscription(self.cfg, delete_local=True, adapter=adapter)
        self.assertFalse(MobilePass.objects.filter(pk=self.cfg.pk).exists())

    def test_revoke_dispatch_picks_acs(self):
        adapter = _mock_adapter()
        revoke_subscription(self.cfg, adapter=adapter)
        adapter.delete_user.assert_called_once_with("bob")


class GrantSubscriptionDispatchTests(TestCase):
    def test_dispatch_to_acs(self):
        s = _acs_zone()
        adapter = _mock_adapter()
        adapter.create_user.return_value = PanelClient(
            external_id="u", credential_ref="test-acs-s"
        )
        cfg = grant_subscription(None, [s], admin_name="bob", adapter=adapter)
        adapter.create_user.assert_called_once()
        self.assertEqual(cfg.credential_ref, "test-acs-s")


class DispatchHelperTests(TestCase):
    def test_sanitize_acs_username(self):
        self.assertEqual(_sanitize_acs_username("a.b@c d"), "a_b_c_d")
        self.assertGreaterEqual(len(_sanitize_acs_username("x")), 3)
        self.assertLessEqual(len(_sanitize_acs_username("y" * 50)), 36)


class SyncOnlyUsernamesTests(TestCase):
    def test_only_listed_usernames_imported(self):
        _acs_zone()
        adapter = _mock_adapter()
        adapter.list_users.return_value = (
            [_controller_user("bob"), _controller_user("alice", sub="test-acs-alice")], 2,
        )
        res = sync_acs_users(adapter=adapter, usernames=["alice"])
        self.assertEqual(res["created"], 1)
        self.assertTrue(MobilePass.objects.filter(admin_name="alice").exists())
        self.assertFalse(MobilePass.objects.filter(admin_name="bob").exists())
        adapter.update_user_doors.assert_not_called()
        adapter.set_user_active.assert_not_called()


class ReconcileTests(TestCase):
    def setUp(self):
        self.core = Zone.objects.create(
            name="Core", site="Атриум", panel_type=Zone.PanelType.ACS,
            external_code=GROUP_A,
        )
        self.owner = User.objects.create_user(username="eva_user", password="x")
        sub = Subscription.objects.create(user=self.owner, name="Eva")
        for name, active in (("eva", True), ("dmitry", True), ("kirill", True),
                             ("old", False)):
            cfg = MobilePass.objects.create(
                admin_name=name, user_name=name, credential_ref=f"test-acs-{name}",
                is_active=active, subscription=sub if name == "eva" else None,
            )
            cfg.zones.set([self.core])
        self.adapter = _mock_adapter()
        eva = _controller_user("eva", sub="test-acs-eva")
        eva["accessGroups"].append({"uuid": "guest", "name": "Гости"})
        eva["attendance"] = {
            "usedMinutes": 1024,
            "onlineAt": timezone.now().isoformat(),
            "lastSiteId": "n1",
        }
        self.adapter.list_all_users.return_value = [
            eva,
            _controller_user("dmitry", sub="test-acs-dmitry", status="DISABLED"),
            _controller_user("newbie", sub="test-acs-newbie"),
        ]
        self.adapter.list_access_groups.return_value = [
            {"uuid": GROUP_A, "name": "Core", "info": {"membersCount": 2, "doorsCount": 3}},
            {"uuid": "guest", "name": "Гости", "info": {"membersCount": 1, "doorsCount": 1}},
        ]
        self.adapter.list_nodes.return_value = [{"uuid": "n1", "name": "Мастерская"}]

    def test_issue_codes(self):
        res = acs_reconcile(adapter=self.adapter)
        rows = {r["username"]: r for r in res["rows"]}
        self.assertEqual(rows["eva"]["issues"], ["groups_panel_only", "unknown_group"])
        self.assertEqual(rows["dmitry"]["issues"], ["status"])
        self.assertEqual(rows["newbie"]["issues"], ["missing_in_db"])
        self.assertEqual(rows["kirill"]["issues"], ["missing_on_panel"])

        self.assertNotIn("old", rows)
        eva = rows["eva"]
        self.assertEqual(eva["user"]["username"], "eva_user")
        self.assertTrue(eva["panel"]["online"])
        self.assertEqual(eva["panel"]["last_node"], "Мастерская")
        self.assertEqual(
            [(q["name"], q["where"]) for q in eva["groups"]],
            [("Core", "both"), ("Гости", "panel")],
        )
        self.assertEqual(res["summary"]["with_issues"], 4)
        self.assertEqual(res["summary"]["groups_unmapped"], 1)
        groups = {q["name"]: q for q in res["groups"]}
        self.assertEqual(groups["Core"]["zone"]["id"], self.core.id)
        self.assertIsNone(groups["Гости"]["zone"])

    def test_read_only(self):
        acs_reconcile(adapter=self.adapter)
        for m in ("create_user", "update_user_doors", "delete_user", "set_user_active"):
            getattr(self.adapter, m).assert_not_called()
        self.assertFalse(MobilePass.objects.filter(admin_name="newbie").exists())

    def test_nodes_failure_tolerated(self):
        self.adapter.list_nodes.side_effect = PanelError("boom")
        res = acs_reconcile(adapter=self.adapter)
        self.assertEqual(res["nodes"], [])

    def test_panel_failure_raises(self):
        self.adapter.list_all_users.side_effect = PanelError("down")
        with self.assertRaises(PanelError):
            acs_reconcile(adapter=self.adapter)


SQ_B = "4523ceea-f897-5c13-a1e5-15057c0dd961"


class TwoWaySyncTests(TestCase):
    def setUp(self):
        self.a = _acs_zone("A", GROUP_A)
        self.b = _acs_zone("B", SQ_B)
        self.owner = User.objects.create_user(username="eva_user", password="x")
        self.sub = Subscription.objects.create(user=self.owner, name="Eva")
        self.cfg = MobilePass.objects.create(
            admin_name="eva", user_name="eva", credential_ref="test-acs-eva",
            is_active=True, subscription=self.sub,
            panel_base={"active": True, "groups": [GROUP_A]},
        )
        self.cfg.zones.set([self.a])
        self.adapter = _mock_adapter()

    def panel(self, *, status="ACTIVE", groups=(GROUP_A,), extra=()):
        u = _controller_user("eva", sub="test-acs-eva", status=status)
        u["accessGroups"] = [{"uuid": q, "name": q} for q in (*groups, *extra)]
        self.adapter.list_users.return_value = ([u], 1)
        return u

    def sync(self, **kw):
        return sync_acs_users(adapter=self.adapter, **kw)

    def reload(self):
        self.cfg.refresh_from_db()
        self.sub.refresh_from_db()
        return {s.external_code for s in self.cfg.zones.all()}

    def test_in_sync_nothing_happens(self):
        self.panel()
        r = self.sync(push=True)
        self.assertEqual((r["unchanged"], r["pushed"]), (1, 0))
        self.adapter.patch_user_state.assert_not_called()

    def test_panel_change_pulled(self):
        self.panel(status="DISABLED", groups=(GROUP_A, SQ_B))
        r = self.sync()
        self.assertEqual(r["updated"], 1)
        self.assertEqual(self.reload(), {GROUP_A, SQ_B})
        self.assertFalse(self.cfg.is_active)
        self.assertEqual(self.cfg.panel_base, {"active": False, "groups": sorted([GROUP_A, SQ_B])})
        self.adapter.patch_user_state.assert_not_called()

    def test_spacehub_change_waits_without_push(self):
        self.panel()
        self.cfg.is_active = False
        self.cfg.save()
        r = self.sync()
        self.assertEqual(r["pending_push"], 1)
        self.adapter.patch_user_state.assert_not_called()
        self.reload()
        self.assertFalse(self.cfg.is_active)
        self.assertTrue(self.cfg.panel_base["active"])

    def test_spacehub_change_pushed(self):
        u = self.panel(extra=("guest",))
        self.cfg.is_active = False
        self.cfg.save()
        self.cfg.zones.set([self.a, self.b])
        r = self.sync(push=True)
        self.assertEqual(r["pushed"], 1)
        self.adapter.patch_user_state.assert_called_once()
        args, kw = self.adapter.patch_user_state.call_args
        self.assertEqual(args, ("eva", u))
        self.assertEqual(kw["status"], "DISABLED")

        self.assertEqual(kw["groups"], ["guest", *sorted([GROUP_A, SQ_B])])
        self.reload()
        self.assertEqual(self.cfg.panel_base, {"active": False, "groups": sorted([GROUP_A, SQ_B])})

    def test_no_base_active_pulls(self):
        self.cfg.panel_base = {"groups": [GROUP_A]}
        self.cfg.save()
        ch = acs_sync_changes(self.cfg, self.panel(status="DISABLED"), {GROUP_A: self.a})
        self.assertEqual(ch[0]["direction"], "pull")

    def test_real_conflict_and_resolution(self):
        self.cfg.panel_base = {"active": "stale", "groups": [GROUP_A]}
        self.cfg.is_active = False
        self.cfg.save()
        self.panel(status="ACTIVE")
        r = self.sync(push=True)
        self.assertEqual(r["conflicts"], [{"username": "eva", "field": "active", "reason": "both_changed"}])
        self.adapter.patch_user_state.assert_not_called()
        r = self.sync(push=True, resolutions={"eva": {"active": "spacehub"}})
        self.assertEqual(r["conflicts"], [])
        self.assertEqual(self.adapter.patch_user_state.call_args.kwargs["status"], "DISABLED")

    def test_enabled_on_panel_for_inactive_subscription_is_conflict(self):
        self.cfg.is_active = False
        self.cfg.panel_base = {"active": False, "groups": [GROUP_A]}
        self.cfg.save()
        self.sub.is_active = False
        self.sub.save()
        self.panel(status="ACTIVE")
        r = self.sync()
        self.assertEqual(r["conflicts"][0]["reason"], "sub_inactive")
        self.reload()
        self.assertFalse(self.cfg.is_active)

        self.sync(resolutions={"eva": {"active": "panel"}})
        self.reload()
        self.assertTrue(self.cfg.is_active)
        self.assertTrue(self.sub.is_active)

    def test_groups_merge_both_sides(self):
        self.cfg.zones.set([self.a, self.b])
        self.panel(groups=())
        r = self.sync(push=True)
        self.assertEqual(r["conflicts"], [])
        self.assertEqual(self.adapter.patch_user_state.call_args.kwargs["groups"], [SQ_B])
        self.assertEqual(self.reload(), {SQ_B})
        self.assertEqual(self.cfg.panel_base["groups"], [SQ_B])

    def test_limited_is_not_disabled(self):
        self.panel(status="LIMITED")
        r = self.sync(push=True)
        self.assertEqual(r["unchanged"], 1)
        self.adapter.patch_user_state.assert_not_called()

    def test_push_failure_keeps_db(self):
        self.panel()
        self.cfg.is_active = False
        self.cfg.save()
        self.adapter.patch_user_state.side_effect = PanelError("down")
        r = self.sync(push=True)
        self.assertEqual(r["errors"][0]["username"], "eva")
        self.reload()
        self.assertFalse(self.cfg.is_active)
        self.assertTrue(self.cfg.panel_base["active"])

    def test_no_base_panel_wins_and_seeds_base(self):
        self.cfg.panel_base = {}
        self.cfg.save()
        self.panel(status="DISABLED", groups=(SQ_B,))
        self.sync(push=True)
        self.assertEqual(self.reload(), {SQ_B})
        self.assertFalse(self.cfg.is_active)
        self.assertEqual(self.cfg.panel_base, {"active": False, "groups": [SQ_B]})
        self.adapter.patch_user_state.assert_not_called()

    def test_created_config_gets_base(self):
        u = _controller_user("newbie", sub="test-acs-newbie")
        self.adapter.list_users.return_value = ([u], 1)
        self.sync()
        cfg = MobilePass.objects.get(admin_name="newbie")
        self.assertEqual(cfg.panel_base, {"active": True, "groups": [GROUP_A]})


class WebhookUserSyncTests(TestCase):
    def setUp(self):
        self.a = _acs_zone("A", GROUP_A)
        self.cfg = MobilePass.objects.create(
            admin_name="eva", user_name="eva", credential_ref="test-acs-eva",
            is_active=True, panel_base={"active": True, "groups": [GROUP_A]},
        )
        self.cfg.zones.set([self.a])

    @patch("apps.passes.services.AccessAdapter", side_effect=AssertionError("no panel calls"))
    def test_disabled_event_pulls_status_without_panel(self, _):
        from apps.passes import webhooks
        webhooks.dispatch("user.disabled", {"username": "eva", "status": "DISABLED"})
        self.cfg.refresh_from_db()
        self.assertFalse(self.cfg.is_active)

        self.assertEqual({s.external_code for s in self.cfg.zones.all()}, {GROUP_A})
        self.assertEqual(self.cfg.panel_base, {"active": False, "groups": [GROUP_A]})

    @patch("apps.passes.services.AccessAdapter", side_effect=AssertionError("no panel calls"))
    def test_unknown_user_not_created(self, _):
        from apps.passes import webhooks
        webhooks.dispatch("user.modified", {"username": "ghost", "status": "ACTIVE",
                                            "accessGroups": []})
        self.assertFalse(MobilePass.objects.filter(admin_name="ghost").exists())

    def test_payload_without_status_ignored(self):
        from apps.passes import webhooks
        self.assertTrue(webhooks.dispatch("user.modified", {"username": "eva"}))
        self.cfg.refresh_from_db()
        self.assertTrue(self.cfg.is_active)


class ReconcileSyncPlanTests(TestCase):
    def test_rows_carry_sync_plan(self):
        srv = _acs_zone("A", GROUP_A)
        cfg = MobilePass.objects.create(
            admin_name="eva", user_name="eva", credential_ref="test-acs-eva",
            is_active=False, panel_base={"active": True, "groups": [GROUP_A]},
        )
        cfg.zones.set([srv])
        adapter = _mock_adapter()
        adapter.list_all_users.return_value = [_controller_user("eva", sub="test-acs-eva")]
        adapter.list_access_groups.return_value = []
        adapter.list_nodes.return_value = []
        res = acs_reconcile(adapter=adapter)
        row = res["rows"][0]
        self.assertEqual(
            row["sync"],
            [{"field": "active", "spacehub": False, "panel": True, "direction": "push", "result": False}],
        )
        self.assertEqual(res["summary"]["sync"]["push"], 1)

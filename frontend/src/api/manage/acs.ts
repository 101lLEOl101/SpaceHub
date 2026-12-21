
import api from "../client";

export type AcsIssue =
  | "missing_in_db"
  | "missing_on_panel"
  | "status"
  | "groups_panel_only"
  | "groups_db_only"
  | "unknown_group"
  | "credential_ref_changed";


export const ISSUE_META: Record<
  AcsIssue,
  { label: string; hint: string; tone: "red" | "yellow" | "accent"; fixable: boolean }
> = {
  missing_in_db: {
    label: "нет в SpaceHub",
    hint: "Резидент есть в панели, в SpaceHub пропуска нет. «Подтянуть» заведёт ничейный пропуск — потом привяжите к абонементу.",
    tone: "yellow",
    fixable: true,
  },
  missing_on_panel: {
    label: "нет в панели",
    hint: "Активный пропуск SpaceHub, а резидента в СКУД нет — проход закрыт. Перевыдайте абонемент.",
    tone: "red",
    fixable: false,
  },
  status: {
    label: "статус",
    hint: "Выключатель в панели (DISABLED) не совпадает с SpaceHub. Проверьте направление синхронизации.",
    tone: "red",
    fixable: true,
  },
  groups_panel_only: {
    label: "группа только в панели",
    hint: "Группа у резидента есть в панели, а в SpaceHub нет. Проверьте направление синхронизации.",
    tone: "yellow",
    fixable: true,
  },
  groups_db_only: {
    label: "группа только в SpaceHub",
    hint: "В SpaceHub группа числится, а в панели её у резидента нет. Проверьте направление синхронизации.",
    tone: "yellow",
    fixable: true,
  },
  unknown_group: {
    label: "группа не найдена",
    hint: "В панели у резидента группа, которой нет в SpaceHub. Добавьте её в таблице групп выше.",
    tone: "accent",
    fixable: false,
  },
  credential_ref_changed: {
    label: "Код",
    hint: "Идентификаторы пропуска различаются. Загрузите актуальное значение из СКУД.",
    tone: "yellow",
    fixable: true,
  },
};

export const ISSUE_ORDER = Object.keys(ISSUE_META) as AcsIssue[];

export interface AcsGroupRef {
  uuid: string;
  name: string;
  where: "both" | "panel" | "db";
  zone_id: number | null;
}

export interface AcsPanelInfo {
  status: string;
  used_minutes: number;
  lifetime_minutes: number | null;
  online_at: string | null;
  online: boolean;
  last_node: string | null;
  expire_at: string | null;
  pass_limit: number | null;
  created_at: string | null;
}

export interface AcsRow {
  username: string;
  config_id: number | null;
  config_active: boolean | null;
  source: string | null;
  subscription: {
    id: number;
    name: string;
    is_active: boolean;
    expires_at: string | null;
    plan: string | null;
  } | null;
  user: { id: number; username: string } | null;
  panel: AcsPanelInfo | null;
  groups: AcsGroupRef[];
  issues: AcsIssue[];

  sync: AcsSyncChange[];
}

export type AcsSyncField = "active" | "groups";
export type AcsSyncDirection = "pull" | "push" | "merge" | "conflict";
export type AcsSyncSide = "spacehub" | "panel";


export interface AcsSyncChange {
  field: AcsSyncField;
  direction: AcsSyncDirection;
  spacehub: boolean | string[];
  panel: boolean | string[];
  result: boolean | string[] | null;
  reason?: "both_changed" | "sub_inactive";
  resolved?: AcsSyncSide;
}

export interface SyncReport {
  panel_users: number;
  created: number;
  updated: number;
  unchanged: number;
  pushed: number;
  pending_push: number;
  conflicts: { username: string; field: AcsSyncField; reason: string }[];
  errors: { username: string; error: string }[];
  unmatched_groups: string[];
}

export interface AcsGroup {
  uuid: string;
  name: string;
  members: number | null;
  doors: number | null;
  on_panel: boolean;
  zone: { id: number; name: string; is_active: boolean } | null;
}

export interface AcsNode {
  uuid: string;
  name: string;
  connected: boolean | null;
  disabled: boolean | null;
  users_online: number | null;
}

export interface AcsSummary {
  panel_users: number;
  spacehub_passes: number;
  in_sync: number;
  with_issues: number;
  issues: Record<AcsIssue, number>;
  online_now: number;
  usage_minutes: number;
  groups_unmapped: number;
  groups_missing_on_panel: number;
  sync: Record<AcsSyncDirection, number>;
}

export interface AcsReconcile {
  fetched_at: string;
  summary: AcsSummary;
  groups: AcsGroup[];
  nodes: AcsNode[];
  rows: AcsRow[];
}

const BASE = "/passes/manage/acs";

export const acsApi = {
  reconcile: (refresh = false) =>
    api
      .get<AcsReconcile>(`${BASE}/`, { params: refresh ? { refresh: 1 } : undefined })
      .then((r) => r.data),

  rows: (usernames: string[]) =>
    api
      .get<{ fetched_at: string; rows: AcsRow[] }>(`${BASE}/`, {
        params: { username: usernames.join(",") },
      })
      .then((r) => r.data),

  sync: (
    opts: {
      usernames?: string[];
      push?: boolean;
      resolutions?: Record<string, Partial<Record<AcsSyncField, AcsSyncSide>>>;
    } = {},
  ) =>
    api
      .post<{ report: SyncReport; reconcile: AcsReconcile }>(`${BASE}/sync/`, opts)
      .then((r) => r.data),
};

export { fmtAgo } from "../../components/manage/ui";

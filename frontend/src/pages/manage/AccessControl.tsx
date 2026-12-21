
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ISSUE_META,
  ISSUE_ORDER,
  fmtAgo,
  acsApi,
  type AcsIssue,
  type AcsReconcile,
  type AcsRow,
  type AcsGroup,
  type AcsSyncField,
  type AcsSyncSide,
  type SyncReport,
} from "../../api/manage/acs";
import { zonesApi } from "../../api/manage/zones";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import {
  DataTable,
  FilterChips,
  SearchInput,
  LiveBadge,
  StatCard,
  errText,
  useAutoRefresh,
  fmtDuration,
  type Column,
} from "../../components/manage/ui";
import {
  IssueTag,
  PanelStatus,
  GroupChips,
  SyncPlanCell,
} from "../../components/manage/AccessControlBits";
import { useManageCounters } from "./ManageLayout";

type View = "issues" | "all" | "plan" | "conflicts" | AcsIssue;


const PLAN_COVERS: AcsIssue[] = ["status", "groups_panel_only", "groups_db_only"];

function reportText(r: SyncReport, who: string): string {
  const parts = [
    `создано ${r.created}`,
    `обновлено ${r.updated}`,
    `отправлено в панель ${r.pushed}`,
    `без изменений ${r.unchanged}`,
  ];
  if (r.pending_push) parts.push(`ждут отправки в панель ${r.pending_push}`);
  if (r.conflicts.length) parts.push(`конфликтов ${r.conflicts.length}`);
  if (r.errors.length) parts.push(`ошибок панели ${r.errors.length}`);
  return `Синхронизация (${who}): ${parts.join(", ")}.`;
}

export default function AccessControl() {
  const [data, setData] = useState<AcsReconcile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null); // "all" | username | group code
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [view, setView] = useState<View>("issues");
  const [search, setSearch] = useState("");
  const [subId, setSubId] = useState<number | null>(null);
  const { refresh: refreshCounters, setRwIssues } = useManageCounters();

  const apply = useCallback(
    (d: AcsReconcile) => {
      setData(d);
      setRwIssues(d.summary.with_issues);
    },
    [setRwIssues],
  );

  const load = useCallback(
    (refresh = false) => {
      setLoading(true);
      acsApi
        .reconcile(refresh)
        .then(apply)
        .catch((e) => setMsg({ kind: "err", text: errText(e, "СКУД не ответила") }))
        .finally(() => setLoading(false));
    },
    [apply],
  );

  useEffect(() => load(false), [load]);

  const poll = useCallback(() => {
    if (busy === null) acsApi.reconcile().then(apply).catch(() => {});
  }, [apply, busy]);

  useAutoRefresh(poll, { topics: ["acs"], minGapMs: 15_000 });

  const sync = async (opts: {
    usernames?: string[];
    push?: boolean;
    resolutions?: Record<string, Partial<Record<AcsSyncField, AcsSyncSide>>>;
  }) => {
    setBusy(opts.usernames ? opts.usernames[0] : opts.push ? "apply" : "all");
    setMsg(null);
    try {
      const { report, reconcile } = await acsApi.sync(opts);
      apply(reconcile);
      const who = opts.usernames ? `«${opts.usernames.join(", ")}»` : "вся панель";
      setMsg({ kind: report.errors.length ? "err" : "ok", text: reportText(report, who) });
      refreshCounters();
    } catch (e) {
      setMsg({ kind: "err", text: errText(e, "Синхронизация не удалась") });
    } finally {
      setBusy(null);
    }
  };

  const applyPlan = () => {
    const n = s?.sync;
    const toPanel = (n?.push ?? 0) + (n?.merge ?? 0);
    if (
      toPanel > 0 &&
      !window.confirm(
        `Отправить в СКУД ${toPanel} изм. из SpaceHub и записать в SpaceHub ${n?.pull ?? 0} изм. из панели? Конфликты (${n?.conflict ?? 0}) не трогаются.`,
      )
    )
      return;
    void sync({ push: true });
  };

  const resolve = (row: AcsRow, field: AcsSyncField, side: AcsSyncSide) => {
    const verb =
      side === "spacehub"
        ? "Отправить в панель значение из SpaceHub"
        : "Записать в SpaceHub значение из панели";
    if (!window.confirm(`${verb} для ${row.username}?`)) return;
    void sync({
      usernames: [row.username],
      push: side === "spacehub",
      resolutions: { [row.username]: { [field]: side } },
    });
  };

  const adoptGroup = async (q: AcsGroup) => {
    setBusy(q.uuid);
    setMsg(null);
    try {
      await zonesApi.create({
        name: q.name,

        site: q.name,
        panel_type: "acs",
        external_code: q.uuid,
        description: "Заведён из сверки СКУД",
        is_active: true,
      });
      setMsg({
        kind: "ok",
        text: `Группа «${q.name}» добавлена в SpaceHub. Теперь её можно включить в тариф.`,
      });
      refreshCounters();
      load(true);
    } catch (e) {
      setMsg({ kind: "err", text: errText(e, "Не удалось создать группу") });
    } finally {
      setBusy(null);
    }
  };

  const rows = data?.rows ?? [];
  const s = data?.summary;

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (view === "issues" && !r.issues.length && !r.sync.length) return false;
      if (view === "plan" && !r.sync.length) return false;
      if (view === "conflicts" && !r.sync.some((c) => c.direction === "conflict")) return false;
      if (
        view !== "issues" && view !== "all" && view !== "plan" && view !== "conflicts" &&
        !r.issues.includes(view)
      )
        return false;
      if (!q) return true;
      return `${r.username} ${r.user?.username ?? ""} ${r.subscription?.name ?? ""} ${r.groups
        .map((x) => x.name)
        .join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, view, search]);

  const planRows = rows.filter((r) => r.sync.length).length;
  const conflictRows = rows.filter((r) => r.sync.some((c) => c.direction === "conflict")).length;
  const groupNames = useMemo(() => {
    const m = new Map<string, string>();
    data?.groups.forEach((q) => m.set(q.uuid, q.name));
    return m;
  }, [data]);
  const groupName = (uuid: string) => groupNames.get(uuid) ?? uuid.slice(0, 8);

  const chips = [
    { value: "issues", label: `Расхождения · ${s?.with_issues ?? 0}` },
    { value: "plan", label: `К синхронизации · ${planRows}` },
    ...(conflictRows ? [{ value: "conflicts", label: `Конфликты · ${conflictRows}` }] : []),
    { value: "all", label: `Все · ${rows.length}` },
    ...ISSUE_ORDER.filter((code) => (s?.issues[code] ?? 0) > 0).map((code) => ({
      value: code,
      label: `${ISSUE_META[code].label} · ${s!.issues[code]}`,
    })),
  ];

  const columns: Column<AcsRow>[] = [
    {
      key: "user",
      label: "Резидент панели",
      minWidth: 170,
      render: (r) => (
        <div className="acs-who">
          <span className="mono">{r.username}</span>
          {r.user ? (
            <Link className="cell-link acs-who__owner" to={`/manage/users/${r.user.id}`}>
              {r.user.username}
            </Link>
          ) : (
            <span className="acs-who__owner dim">
              {r.config_id ? "без владельца" : "нет в SpaceHub"}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "sub",
      label: "Абонемент",
      minWidth: 140,
      render: (r) =>
        r.subscription ? (
          <button type="button" className="cell-link" onClick={() => setSubId(r.subscription!.id)}>
            {r.subscription.name}
          </button>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      key: "status",
      label: "Статус",
      minWidth: 120,
      render: (r) => <PanelStatus row={r} />,
    },
    {
      key: "online",
      label: "В офисе",
      minWidth: 130,
      render: (r) =>
        r.panel ? (
          <div className="acs-online">
            <span className={`acs-online__dot${r.panel.online ? " is-on" : ""}`} />
            <span>
              {r.panel.online ? "в офисе" : fmtAgo(r.panel.online_at)}
              {r.panel.last_node && <small className="dim">{r.panel.last_node}</small>}
            </span>
          </div>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      key: "groups",
      label: "Группы доступа",
      minWidth: 180,
      render: (r) => <GroupChips groups={r.groups} />,
    },
    {
      key: "sync",
      label: "Сверка данных",
      minWidth: 260,
      render: (r) => {

        const other = r.issues.filter(
          (code) => !PLAN_COVERS.includes(code) || !r.config_id || !r.panel,
        );
        if (!r.sync.length && !r.issues.length) {
          return <span className="tag tag--green">совпадает</span>;
        }
        return (
          <div className="acs-sync-cell">
            {r.config_id && r.panel && r.sync.length > 0 && (
              <SyncPlanCell
                changes={r.sync}
                groupName={groupName}
                disabled={busy !== null}
                onResolve={(field, side) => resolve(r, field, side)}
              />
            )}
            {other.length > 0 && (
              <div className="acs-issues">
                {other.map((code) => (
                  <IssueTag key={code} code={code} />
                ))}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (r) => {
        if (!r.panel) return null;
        const actionable = r.sync.filter((c) => c.direction !== "conflict");
        const pushes = actionable.some((c) => c.direction !== "pull");
        const needsPull = !r.config_id || r.issues.includes("credential_ref_changed");
        if (!actionable.length && !needsPull) return null;
        return (
          <button
            type="button"
            className="btn btn--ghost btn--small"
            disabled={busy !== null}
            title={
              pushes
                ? "Применить изменения строки: изменения SpaceHub уйдут в панель, панели — в SpaceHub"
                : "Записать в SpaceHub то, что сейчас в панели"
            }
            onClick={() => sync({ usernames: [r.username], push: pushes })}
          >
            {busy === r.username ? "…" : pushes ? "Применить" : "Подтянуть"}
          </button>
        );
      },
    },
  ];

  const inSyncPct = s && rows.length ? Math.round((s.in_sync / rows.length) * 100) : null;

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>СКУД</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          сверка с панелью
          {data && <> · данные {fmtAgo(data.fetched_at)}</>}
        </span>
        <div className="admin-title__actions">
          <button
            type="button"
            className="btn btn--ghost btn--small"
            disabled={loading || busy !== null}
            onClick={() => load(true)}
          >
            {loading ? "Проверяю…" : "↻ Проверить снова"}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            disabled={loading || busy !== null}
            title="Записать в SpaceHub изменения из панели; в панель ничего не уходит"
            onClick={() => sync({})}
          >
            {busy === "all" ? "Синхронизация…" : "⇣ Только из панели"}
          </button>
          <button
            type="button"
            className="btn btn--small"
            disabled={loading || busy !== null || !s || s.sync.pull + s.sync.push + s.sync.merge === 0}
            title="Применить изменения: изменения SpaceHub — в панель, изменения панели — в SpaceHub"
            onClick={applyPlan}
          >
            {busy === "apply" ? "Применяю…" : "⇅ Применить изменения"}
          </button>
        </div>
      </div>

      <div className="msg msg--info acs-banner">
        <b>Сверка с системой контроля доступа.</b> Стрелки показывают, куда будут переданы изменения.
        SpaceHub сравнивает обе версии с последним согласованным состоянием. Конфликты можно разрешить вручную.
      </div>

      {msg && (
        <div className={`msg msg--${msg.kind}`} style={{ marginBottom: 14 }}>
          {msg.text}
        </div>
      )}

      <div className="stats">
        <StatCard
          icon="users"
          label="Пропусков в СКУД"
          value={s?.panel_users ?? "…"}
          delta={s ? `${s.spacehub_passes} пропусков в SpaceHub` : undefined}
        />
        <StatCard
          icon="check"
          tone="green"
          label="Совпадает"
          value={s ? <>{s.in_sync}{inSyncPct != null && <small> · {inSyncPct}%</small>}</> : "…"}
          delta={
            s
              ? `изменения: ← ${s.sync.pull} · → ${s.sync.push + s.sync.merge}${s.sync.conflict ? ` · ⚠ ${s.sync.conflict}` : ""}`
              : undefined
          }
        />
        <StatCard
          icon="alert"
          tone={s && s.with_issues ? "red" : "green"}
          label="Расхождений"
          value={s?.with_issues ?? "…"}
          delta={
            s
              ? s.with_issues
                ? "проверьте изменения ниже"
                : "всё сходится"
              : undefined
          }
          deltaKind={s && s.with_issues ? "down" : "up"}
        />
        <StatCard
          icon="pulse"
          tone="accent"
          label="Сейчас в офисе"
          value={s?.online_now ?? "…"}
          delta={s ? `учтено ${fmtDuration(s.usage_minutes)}` : undefined}
        />
      </div>

      {data && data.nodes.length > 0 && (
        <div className="acs-nodes" aria-label="Филиалы панели">
          {data.nodes.map((n) => (
            <span
              key={n.uuid}
              className={`acs-node${n.disabled ? " is-off" : n.connected ? " is-up" : " is-down"}`}
              title={n.disabled ? "выключена" : n.connected ? "на связи" : "нет связи"}
            >
              <i />
              {n.name}
              {n.users_online != null && <b>{n.users_online}</b>}
            </span>
          ))}
        </div>
      )}

      {data && (
        <section className="card acs-groups">
          <div className="card__head">
            <div>
              <h3>Группы доступа панели</h3>
              <p className="section__hint">
                Чтобы включить группу в тариф, добавьте её в SpaceHub.
              </p>
            </div>
            <Link className="btn btn--ghost btn--small" to="/manage/groups">
              Группы доступа SpaceHub →
            </Link>
          </div>
          <div className="acs-group-grid">
            {data.groups.map((q) => (
              <div
                key={q.uuid}
                className={`acs-group${!q.zone ? " acs-group--unmapped" : ""}${!q.on_panel ? " acs-group--gone" : ""}`}
              >
                <div className="acs-group__top">
                  <b>{q.name}</b>
                  {q.zone ? (
                    q.on_panel ? (
                      <span className="tag tag--green">в SpaceHub</span>
                    ) : (
                      <span className="tag tag--red">нет в панели</span>
                    )
                  ) : (
                    <span className="tag tag--yellow">не заведён</span>
                  )}
                </div>
                <div className="acs-group__meta">
                  <span>
                    <b>{q.members ?? "—"}</b> резидентов
                  </span>
                  <span>
                    входов <b>{q.doors ?? "—"}</b>
                  </span>
                </div>
                <code className="acs-group__uuid">{q.uuid}</code>
                {!q.zone && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    disabled={busy !== null}
                    onClick={() => adoptGroup(q)}
                  >
                    {busy === q.uuid ? "…" : "+ Завести в SpaceHub"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <h3 className="admin-subtitle">Резиденты</h3>
      {data ? (
        <DataTable
          columns={columns}
          rows={visible}
          rowKey={(r) => r.username}
          empty={
            view === "issues" || view === "plan"
              ? "Расхождений нет — панель и SpaceHub совпадают"
              : "Ничего не найдено"
          }
          filters={
            <>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Поиск: username, владелец, абонемент, группа…"
              />
              <FilterChips
                label="Фильтр сверки"
                options={chips}
                value={view}
                onChange={(v) => setView(v as View)}
              />
            </>
          }
        />
      ) : (
        !msg && <div className="table-wrap table-empty">Загружаю данные панели…</div>
      )}

      {view !== "all" && view !== "issues" && view !== "plan" && view !== "conflicts" && (
        <p className="section__hint" style={{ marginTop: 10 }}>
          {ISSUE_META[view].hint}
        </p>
      )}

      <SubscriptionDrawer
        subId={subId}
        onClose={() => setSubId(null)}
        onChanged={() => load(true)}
      />
    </main>
  );
}

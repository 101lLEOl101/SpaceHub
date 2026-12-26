
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { zonesApi, protocolOf, type AdminZone } from "../../api/manage/zones";
import { monitoringApi, type MonitoringStatus } from "../../api/manage/monitoring";
import {
  ISSUE_META,
  ISSUE_ORDER,
  fmtAgo,
  acsApi,
  type AcsReconcile,
} from "../../api/manage/acs";
import {
  Dot,
  ProtocolBadge,
  StatCard,
  errText,
  fmtDuration,
  fmtDate,
  Avatar,
  LiveBadge,
  useAutoRefresh,
} from "../../components/manage/ui";
import { useManageCounters } from "./ManageLayout";

export default function ManageDashboard() {
  const { overview, setRwIssues } = useManageCounters();
  const [zones, setZones] = useState<AdminZone[]>([]);
  const [acs, setRw] = useState<AcsReconcile | null>(null);
  const [acsError, setRwError] = useState<string | null>(null);
  const [mon, setMon] = useState<MonitoringStatus | null>(null);
  const [monError, setMonError] = useState<string | null>(null);

  const loadMon = useCallback(() => {
    monitoringApi
      .status()
      .then((d) => {
        setMon(d);
        setMonError(null);
      })
      .catch((e) => setMonError(errText(e, "Не удалось загрузить мониторинг")));
  }, []);
  useEffect(loadMon, [loadMon]);
  useAutoRefresh(loadMon, { topics: ["monitoring"] });

  const load = useCallback(() => {
    zonesApi.list().then(setZones).catch(() => {});
    acsApi
      .reconcile()
      .then((d) => {
        setRw(d);
        setRwError(null);
        setRwIssues(d.summary.with_issues);
      })
      .catch((e) => setRwError(errText(e, "Контроллер не ответил")));
  }, [setRwIssues]);

  useEffect(load, [load]);

  useAutoRefresh(load, { topics: ["acs", "zones"], minGapMs: 15_000 });

  const s = acs?.summary;
  const panelMembers = new Map(
    (acs?.groups ?? []).filter((q) => q.zone).map((q) => [q.zone!.id, q.members]),
  );
  const nodesUp = acs?.nodes.filter((n) => n.connected && !n.disabled).length ?? 0;

  const recentLimit = Math.min(10, Math.max(5, zones.length));

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Обзор</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          {new Date().toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" })}
        </span>
        <div className="admin-title__actions">
          <Link className="btn btn--ghost btn--small" to="/manage/subscriptions">
            + Оформить абонемент
          </Link>
          <Link className="btn btn--small" to="/manage/invites">
            + Создать приглашение
          </Link>
        </div>
      </div>

      <div className="stats">
        <StatCard
          icon="users"
          to="/manage/users"
          label="Резиденты"
          value={overview?.users ?? "…"}
          delta={overview ? `+${overview.users_week} за неделю` : undefined}
          deltaKind={overview && overview.users_week > 0 ? "up" : "flat"}
        />
        <StatCard
          icon="subs"
          tone="green"
          to="/manage/subscriptions"
          label="Активных абонементов"
          value={overview?.subscriptions_active ?? "…"}
          delta={overview ? `${overview.subscriptions} всего · тарифов ${overview.plans}` : undefined}
        />
        <StatCard
          icon="invite"
          tone="yellow"
          to="/manage/invites"
          label="Открытых приглашений"
          value={overview?.invites_open ?? "…"}
          delta="ждут регистрации"
        />
        <StatCard
          icon="pulse"
          tone="accent"
          to="/manage/acs"
          label="Сейчас в офисе"
          value={s?.online_now ?? (acsError ? "—" : "…")}
          delta={s ? `учтено ${fmtDuration(s.usage_minutes)}` : acsError ? "контроллер недоступен" : undefined}
        />
      </div>

      <section className={`card acs-health${s?.with_issues ? " acs-health--warn" : ""}`}>
        <div className="card__head">
          <div>
            <h3>
              <span className={`acs-online__dot${acs ? " is-on" : ""}`} /> Сверка пропусков
            </h3>
            <p className="section__hint">
              {acs
                ? `QR-пропуска на входе · данные ${fmtAgo(acs.fetched_at)}`
                : acsError ?? "Запрашиваю данные контроллера…"}
            </p>
          </div>
          <Link className="btn btn--ghost btn--small" to="/manage/acs">
            Открыть сверку →
          </Link>
        </div>
        {s && (
          <div className="acs-health__body">
            <div className="acs-health__meter">
              <div className="acs-meter" aria-label={`Совпадает ${s.in_sync} из ${s.in_sync + s.with_issues}`}>
                <span style={{ flexGrow: s.in_sync }} className="acs-meter__ok" />
                <span style={{ flexGrow: s.with_issues }} className="acs-meter__bad" />
              </div>
              <div className="acs-health__nums">
                <span>
                  В контроллере <b>{s.panel_users}</b>
                </span>
                <span>
                  Совпадений <b>{s.in_sync}</b>
                </span>
                <span className={s.with_issues ? "is-warn" : undefined}>
                  Расхождений <b>{s.with_issues}</b>
                </span>
              </div>
              {s.with_issues > 0 && (
                <div className="acs-issues" style={{ marginTop: 10 }}>
                  {ISSUE_ORDER.filter((c) => s.issues[c] > 0).map((c) => (
                    <span key={c} className={`tag tag--${ISSUE_META[c].tone}`} title={ISSUE_META[c].hint}>
                      {ISSUE_META[c].label} · {s.issues[c]}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {acs.nodes.length > 0 && (
              <div className="acs-health__nodes">
                <span className="field__label">
                  Контроллеры филиалов · {nodesUp}/{acs.nodes.length} на связи
                </span>
                <div className="acs-nodes acs-nodes--compact">
                  {acs.nodes.map((n) => (
                    <span
                      key={n.uuid}
                      className={`acs-node${n.disabled ? " is-off" : n.connected ? " is-up" : " is-down"}`}
                    >
                      <i />
                      {n.name}
                      {n.users_online != null && <b>{n.users_online}</b>}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <MonitoringCard data={mon} error={monError} />

      <div className="cols-2 cols-2--even">
        <section className="card">
          <div className="card__head">
            <div>
              <h3>Группы доступа</h3>
              <p className="section__hint">Абонементов в SpaceHub · QR-пропусков в контроллере</p>
            </div>
            <Link className="btn btn--ghost btn--small" to="/manage/groups">
              Все →
            </Link>
          </div>
          <div className="list">
            {zones.map((srv) => {
              const members = panelMembers.get(srv.id);
              return (
                <div key={srv.id} className="list__row">
                  <Dot color={srv.is_active ? "green" : "gray"} />
                  <b>{srv.name}</b>
                  <ProtocolBadge protocol={protocolOf(srv.panel_type)} />
                  <span className="list__meta">
                    {srv.is_active ? (
                      <>
                        {srv.subscription_count} абон.
                        {members != null && <span className="dim"> · {members} в контроллере</span>}
                      </>
                    ) : (
                      "выключен"
                    )}
                  </span>
                </div>
              );
            })}
            {!zones.length && (
              <p className="section__hint">Групп нет — загляните в раздел «Группы доступа».</p>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card__head">
            <div>
              <h3>Новые пользователи</h3>
              <p className="section__hint">Последние регистрации</p>
            </div>
            <Link className="btn btn--ghost btn--small" to="/manage/users">
              Все →
            </Link>
          </div>
          <div className="list list--recent">
            {(overview?.recent_users ?? []).slice(0, recentLimit).map((u) => (
              <Link key={u.id} to={`/manage/users/${u.id}`} className="list__row list__row--link">
                <Avatar name={u.username} size={24} />
                <b>{u.username}</b>
                {u.via_invite && <span className="tag tag--green">по приглашению</span>}
                {u.has_telegram && <span className="tag">telegram</span>}
                {u.has_google && <span className="tag">google</span>}
                <span className="list__meta mono">{fmtDate(u.date_joined)}</span>
              </Link>
            ))}
            {!overview?.recent_users?.length && <p className="section__hint">Пока никого.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}


function MonitoringCard({ data, error }: { data: MonitoringStatus | null; error: string | null }) {
  const sum = data?.summary;
  const bad = sum ? sum.nodes_error + sum.terminals_error : 0;
  const problems = (data?.nodes ?? [])
    .filter((n) => n.state === "error" || n.state === "stale")
    .flatMap((n) => n.reasons.slice(0, 1).map((r) => ({ who: n.name, ...r })));
  const control = (data?.control ?? []).filter((c) => c.state === "error");
  return (
    <section className={`card mon-overview${bad || control.length ? " mon-overview--warn" : ""}`}>
      <div className="card__head">
        <div>
          <h3>
            <span className={`acs-online__dot${data && !data.monitor_stale ? " is-on" : ""}`} /> Мониторинг
          </h3>
          <p className="section__hint">
            {data
              ? data.monitor_stale
                ? `Монитор молчит · последний отчёт ${fmtAgo(data.last_report_at)}`
                : `Филиалы и терминалы · отчёт ${fmtAgo(data.last_report_at)}`
              : error ?? "Загружаю…"}
          </p>
        </div>
        <Link className="btn btn--ghost btn--small" to="/manage/monitoring">
          Подробнее →
        </Link>
      </div>
      {data && sum && (
        <div className="mon-overview__body">
          <div className="acs-health__nums">
            <span className={sum.nodes_error ? "is-warn" : undefined}>
              Филиалы <b>{sum.nodes - sum.nodes_error}</b>/{sum.nodes}
            </span>
            <span className={sum.terminals_error ? "is-warn" : undefined}>
              Терминалы <b>{sum.terminals - sum.terminals_error}</b>/{sum.terminals}
            </span>
            {data.control.length > 0 && (
              <span className={control.length ? "is-warn" : undefined}>
                сервисы коворкинга: <b>{control.length ? "ошибка" : "ок"}</b>
              </span>
            )}
          </div>
          {(problems.length > 0 || control.length > 0) && (
            <ul className="mon-reasons mon-overview__problems">
              {problems.slice(0, 4).map((p, i) => (
                <li key={i} className={`mon-reason--${p.state}`}>
                  <b>{p.who}</b>
                  <span>
                    {p.source !== "Филиал" && p.source !== "Панель" ? `${p.source}: ` : ""}
                    {p.text}
                  </span>
                  {p.since && <small>{fmtAgo(p.since)}</small>}
                </li>
              ))}
              {control.map((c) => (
                <li key={`${c.type}-${c.name}`} className="mon-reason--error">
                  <b>{c.name}</b>
                  <span>{c.reasons[0]?.text ?? "ошибка"}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mon-overview__chips">
            {data.nodes.map((n) => (
              <span key={n.name} className={`mon-chip mon-chip--${n.state}`} title={n.reasons[0]?.text}>
                <i aria-hidden="true" />
                {n.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

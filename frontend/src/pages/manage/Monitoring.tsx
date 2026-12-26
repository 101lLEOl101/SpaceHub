
import Simulator from "./Simulator";
import { useCallback, useEffect, useState } from "react";
import {
  monitoringApi,
  type HealthCheckItem,
  type HealthReason,
  type HealthState,
  type MonNode,
  type MonTerminal,
  type MonitoringStatus,
  type TerminalPatch,
} from "../../api/manage/monitoring";
import { TrashIcon, useConfirm } from "../../components/manage/ConfirmDialog";
import {
  Drawer,
  Field,
  LiveBadge,
  StatCard,
  Switch,
  errText,
  fmtAgo,
  useAutoRefresh,
} from "../../components/manage/ui";

const STATE_LABEL: Record<HealthState, string> = {
  ok: "работает",
  error: "ошибка",
  stale: "нет данных",
  unknown: "не проверяется",
  disabled: "выключена",
};
const STATE_PILL: Record<HealthState, string> = {
  ok: "green",
  error: "red",
  stale: "yellow",
  unknown: "gray",
  disabled: "gray",
};

function StatePill({ state }: { state: HealthState }) {
  return <span className={`pill pill--${STATE_PILL[state]}`}>{STATE_LABEL[state]}</span>;
}

function Reasons({ reasons }: { reasons: HealthReason[] }) {
  if (!reasons.length) return null;
  return (
    <ul className="mon-reasons">
      {reasons.map((r, i) => (
        <li key={i} className={`mon-reason--${r.state}`}>
          <b>{r.source}</b>
          <span>{r.text}</span>
          {r.since && <small>с {new Date(r.since).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })} · {fmtAgo(r.since)}</small>}
        </li>
      ))}
    </ul>
  );
}

function Checks({ checks }: { checks: HealthCheckItem[] }) {
  if (!checks.length) return <p className="dim mon-none">Проверок пока нет — монитор их не присылает.</p>;
  return (
    <ul className="mon-checks">
      {checks.map((c) => (
        <li key={c.key} className={`mon-check mon-check--${c.state}`}>
          <i aria-hidden="true" />
          <span>{c.title}</span>
          <small title={new Date(c.checked_at).toLocaleString("ru-RU")}>{fmtAgo(c.checked_at)}</small>
        </li>
      ))}
    </ul>
  );
}

function NodeCard({ n, terminals }: { n: MonNode; terminals: Map<string, MonTerminal> }) {
  const p = n.panel;
  return (
    <article className={`card mon-card mon-card--${n.state}`}>
      <div className="mon-card__head">
        <div>
          <h3>
            {n.name}
          </h3>
          <p className="dim">
            {p
              ? p.disabled
                ? "выключена в панели"
                : p.connected
                  ? `в панели на связи${p.users_online != null ? ` · в офисе ${p.users_online}` : ""}`
                  : "в панели нет связи"
              : "нет в панели (или панель не ответила)"}
          </p>
        </div>
        <StatePill state={n.state} />
      </div>
      <Reasons reasons={n.reasons} />
      {n.terminals.length > 0 && (
        <div className="mon-chain">
          <span className="dim">Вход через</span>
          {n.terminals.map((key) => {
            const r = terminals.get(key);
            return (
              <span key={key} className={`mon-chip mon-chip--${r?.state ?? "unknown"}`} title={key}>
                <i aria-hidden="true" />
                {r?.title ?? key}
              </span>
            );
          })}
        </div>
      )}
      {n.checks.length > 0 && <Checks checks={n.checks} />}
    </article>
  );
}

function TerminalRow({ r, onEdit }: { r: MonTerminal; onEdit: (r: MonTerminal) => void }) {
  return (
    <article className={`mon-terminal mon-terminal--${r.state}`}>
      <div className="mon-terminal__main">
        <div className="mon-terminal__name">
          <b>{r.title}</b>
          <StatePill state={r.state} />
          {!r.in_panel && <span className="pill pill--yellow">нет в панели</span>}
          <button type="button" className="btn btn--ghost btn--small mon-terminal__edit" onClick={() => onEdit(r)}>
            Изменить
          </button>
        </div>
        <div className="mon-terminal__meta">
          <code>{r.key}</code>
          <span className="mon-arrow" aria-label="ведёт на">→</span>
          <span>{r.nodes.length ? r.nodes.join(", ") : <span className="dim">филиал не найдена</span>}</span>
          {r.placement && <span className="tag">{r.placement}</span>}
          {r.kind && <span className="tag">{r.kind}</span>}
          {r.provider && <span className="dim">{r.provider}</span>}
        </div>
        {r.name && r.remarks.length > 0 && (
          <p className="dim mon-remarks">Обозначения: {r.remarks.join(" · ")}</p>
        )}
        {r.info ? (
          <p className="dim mon-info">{r.info}</p>
        ) : (
          r.probe_source && (
            <p className="dim mon-info">
              Контроллер · {r.probe_source}
              {r.probe_from ? "" : ""}
            </p>
          )
        )}
        {r.note && <p className="mon-note">{r.note}</p>}
        <Reasons reasons={r.reasons} />
      </div>
      {r.checks.length > 0 && <Checks checks={r.checks} />}
    </article>
  );
}

type TerminalForm = Required<Omit<TerminalPatch, "is_hidden">> & { is_hidden: boolean };

function TerminalDrawer({
  terminal,
  onClose,
  onSaved,
}: {
  terminal: MonTerminal | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<TerminalForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();

  useEffect(() => {
    setErr(null);
    setForm(
      terminal && {
        name: terminal.name,
        probe_from: terminal.probe_from,
        is_monitored: terminal.is_monitored,
        kind: ["QR", "RFID"].includes(terminal.kind) ? terminal.kind : "QR + RFID",
        provider: terminal.provider,
        note: terminal.note,
        is_hidden: false,
      },
    );
  }, [terminal]);

  const set = <K extends keyof TerminalForm>(k: K, v: TerminalForm[K]) => form && setForm({ ...form, [k]: v });

  const save = () => {
    if (!terminal || !form) return;
    setSaving(true);
    monitoringApi
      .updateTerminal(terminal.id, form)
      .then(() => {
        onSaved();
        onClose();
      })
      .catch((e) => setErr(errText(e, "Не удалось сохранить")))
      .finally(() => setSaving(false));
  };

  const auto = terminal && !terminal.probe_from ? terminal.probe_source : "";
  return (
    <>
      <Drawer
        open={!!terminal}
        title={terminal ? `Терминал ${terminal.title}` : ""}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn" disabled={saving || !form} onClick={save}>
              Сохранить
            </button>
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              Отмена
            </button>
            {terminal && !terminal.in_panel && (
              <button
                type="button"
                className="btn btn--danger-ghost"
                style={{ marginLeft: "auto" }}
                onClick={() =>
                  ask({
                    title: `Удалить терминал ${terminal.title}?`,
                    body: "Терминала с этим кодом в панели больше нет. Удалятся заметка и история проверок.",
                    action: () => monitoringApi.deleteTerminal(terminal.id),
                  }).then((ok) => {
                    if (!ok) return;
                    onSaved();
                    onClose();
                  })
                }
              >
                <TrashIcon />
                Удалить
              </button>
            )}
          </>
        }
      >
        {terminal && form && (
          <div className="form-grid form-grid--one">
            {err && <div className="msg msg--err">{err}</div>}
            <div className="mon-panelbox">
              <span className="field__label">Данные контроллера</span>
              <dl>
                <dt>Адрес</dt>
                <dd><code>{terminal.key}</code></dd>
                <dt>Место установки</dt>
                <dd>{terminal.placement || "—"}</dd>
                <dt>Филиалы</dt>
                <dd>{terminal.nodes.join(", ") || "—"}</dd>
                <dt>Обозначения</dt>
                <dd>{terminal.remarks.join(" · ") || "—"}</dd>
              </dl>
            </div>
            <Field label="Имя терминала">
              {(id) => (
                <input
                  id={id}
                  className="input"
                  placeholder={terminal.remarks[0] ?? "Вход с улицы"}
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                />
              )}
            </Field>
            <Field label="Контроллер">
              {(id) => (
                <>
                  <input
                    id={id}
                    className="input"
                    placeholder={auto ? `авто: ${auto}` : "Контроллер"}
                    value={form.probe_from}
                    onChange={(e) => set("probe_from", e.target.value)}
                  />
                  <span className="field__hint">
                    Если поле пустое, используется контроллер на стойке ресепшена.
                  </span>
                </>
              )}
            </Field>
            <Field label="Проверки" group>
              {() => (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <Switch checked={form.is_monitored} onChange={(v) => set("is_monitored", v)}>
                    Мониторить
                  </Switch>
                  <Switch checked={form.is_hidden} onChange={(v) => set("is_hidden", v)}>
                    Скрыть со страницы
                  </Switch>
                </div>
              )}
            </Field>
            <Field label="Производитель">
              {(id) => (
                <input id={id} className="input" placeholder="например, SpaceHub" value={form.provider}
                  onChange={(e) => set("provider", e.target.value)} />
              )}
            </Field>
            <Field label="Способы входа">
              {(id) => (
                <select id={id} className="input" value={form.kind} onChange={e => set("kind", e.target.value)}>
                  <option value="QR">Только QR-код</option>
                  <option value="RFID">Только карта RFID</option>
                  <option value="QR + RFID">QR-код и карта RFID</option>
                </select>
              )}
            </Field>
            <Field label="Заметка">
              {(id) => (
                <textarea id={id} className="input" style={{ minHeight: 80 }} value={form.note}
                  onChange={(e) => set("note", e.target.value)} />
              )}
            </Field>
          </div>
        )}
      </Drawer>
      {dialog}
    </>
  );
}


export default function Monitoring() {
  const [data, setData] = useState<MonitoringStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    monitoringApi
      .status()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errText(e, "Не удалось загрузить статус")));
  }, []);
  useEffect(load, [load]);
  useAutoRefresh(load, { topics: ["monitoring"] });

  const s = data?.summary;
  const [editing, setEditing] = useState<MonTerminal | null>(null);
  const closeEdit = useCallback(() => setEditing(null), []);
  const terminals = new Map((data?.terminals ?? []).map((r) => [r.key, r]));
  const control = data?.control ?? [];

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Мониторинг</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          состояние контроллеров и терминалов входа
          {data && ` · последний отчёт ${fmtAgo(data.last_report_at)}`}
        </span>
      </div>

      {error && <div className="msg msg--err" style={{ marginBottom: 14 }}>{error}</div>}
      <Simulator reload={load} />
      {data?.monitor_stale && (
        <div className="msg msg--warn" style={{ marginBottom: 14 }}>
          {data.last_report_at
            ? `Монитор молчит с ${new Date(data.last_report_at).toLocaleString("ru-RU")} — статусы ниже могут быть устаревшими.`
            : "От монитора ещё не было ни одного отчёта. Статус филиалов — только от контроллера."}
        </div>
      )}
      {data?.panel_error && (
        <div className="msg msg--warn" style={{ marginBottom: 14 }}>{data.panel_error}</div>
      )}

      <div className="stats">
        <StatCard
          icon="alert"
          tone={s && s.nodes_error ? "red" : "green"}
          label="Филиалы с ошибкой"
          value={s ? <>{s.nodes_error}<small> из {s.nodes}</small></> : "…"}
          deltaKind={s && s.nodes_error ? "down" : "up"}
          delta={s ? (s.nodes_error ? "проверьте терминалы" : "все доступны") : undefined}
        />
        <StatCard
          icon="groups"
          tone={s && s.terminals_error ? "red" : "green"}
          label="Терминалы с ошибкой"
          value={s ? <>{s.terminals_error}<small> из {s.terminals}</small></> : "…"}
          deltaKind={s && s.terminals_error ? "down" : "up"}
          delta={s ? (s.terminals_error ? "затронутые филиалы отмечены" : "все пропускают") : undefined}
        />
        <StatCard
          icon="pulse"
          tone={data?.monitor_stale ? "yellow" : "accent"}
          label="Монитор"
          value={data ? (data.monitor_stale ? "молчит" : "на связи") : "…"}
          delta={data ? `отчёт ${fmtAgo(data.last_report_at)}` : undefined}
        />
      </div>

      <section className="mon-section">
        <h3 className="mon-section__title">Филиалы</h3>
        <div className="mon-grid">
          {data?.nodes.map((n) => <NodeCard key={n.name} n={n} terminals={terminals} />)}
          {data && data.nodes.length === 0 && <p className="dim">Филиалов нет.</p>}
        </div>
      </section>

      <section className="mon-section">
        <h3 className="mon-section__title">Терминалы</h3>
        <div className="card mon-terminals">
          {data?.terminals.map((r) => <TerminalRow key={r.id} r={r} onEdit={setEditing} />)}
          {data && data.terminals.length === 0 && (
            <p className="dim mon-none">
              Нет зарегистрированных терминалов.
            </p>
          )}
        </div>
      </section>

      {control.length > 0 && (
        <section className="mon-section">
          <h3 className="mon-section__title">Сайт и абонемента</h3>
          <div className="mon-grid">
            {control.map((c) => (
              <article key={`${c.type}-${c.name}`} className={`card mon-card mon-card--${c.state}`}>
                <div className="mon-card__head">
                  <div>
                    <h3>{c.name}</h3>
                    <p className="dim">{c.type === "front" ? "фронт" : c.type === "origin" ? "origin" : "другое"}</p>
                  </div>
                  <StatePill state={c.state} />
                </div>
                <Reasons reasons={c.reasons} />
                <Checks checks={c.checks} />
              </article>
            ))}
          </div>
        </section>
      )}
      <TerminalDrawer terminal={editing} onClose={closeEdit} onSaved={load} />
    </main>
  );
}

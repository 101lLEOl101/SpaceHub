
import { useCallback, useEffect, useState } from "react";
import { plansApi, type AdminPlan } from "../../api/manage/plans";
import {
  zonesApi,
  protocolOf,
  type AdminZone,
} from "../../api/manage/zones";
import {
  Drawer,
  Field,
  FilterChips,
  ProtocolBadge,
  SearchInput,
  Switch,
  errText,
} from "../../components/manage/ui";

const STATUS_FILTERS = [
  { value: "", label: "Все" },
  { value: "on", label: "Активные" },
  { value: "off", label: "Выключенные" },
];
import { Select } from "../../components/manage/Select";
import { useManageCounters } from "./ManageLayout";

function planProtocols(plan: AdminPlan): string[] {
  return [...new Set(plan.zone_details.map((s) => protocolOf(s.panel_type)))];
}

export default function Plans() {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [zones, setZones] = useState<AdminZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", hours: 0, description: "", zones: [] as number[] });

  const [edits, setEdits] = useState<
    Record<
      number,
      { name: string; hours: number; description: string; is_active: boolean; zones: number[] }
    >
  >({});

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const { refresh } = useManageCounters();

  const load = useCallback(() => {
    Promise.all([plansApi.list(), zonesApi.list()])
      .then(([ps, ss]) => {
        setPlans(ps);
        setZones(ss);
        setEdits({});
      })
      .catch(() => setMsg({ kind: "err", text: "Не удалось загрузить тарифы" }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const editOf = (p: AdminPlan) =>
    edits[p.id] ?? {
      name: p.name,
      hours: p.hours,
      description: p.description,
      is_active: p.is_active,
      zones: p.zones,
    };

  const setEditOf = (
    p: AdminPlan,
    patch: Partial<{
      name: string;
      hours: number;
      description: string;
      is_active: boolean;
      zones: number[];
    }>,
  ) => setEdits((prev) => ({ ...prev, [p.id]: { ...editOf(p), ...patch } }));

  const savePlan = async (p: AdminPlan) => {
    const e = editOf(p);
    setSaving(true);
    try {
      await plansApi.update(p.id, {
        name: e.name,
        hours: e.hours,
        description: e.description,
        is_active: e.is_active,
        zones: e.zones,
      });
      setMsg({ kind: "ok", text: `Тариф «${e.name}» сохранён` });
      load();
      refresh();
    } catch (err: unknown) {
      setMsg({ kind: "err", text: errText(err, "Не удалось сохранить тариф") });
    } finally {
      setSaving(false);
    }
  };

  const deletePlan = async (p: AdminPlan) => {
    if (p.subscription_count > 0) {
      setMsg({
        kind: "err",
        text: `У тарифа «${p.name}» есть абонементы (${p.subscription_count}) — сначала переведите их.`,
      });
      return;
    }
    if (!window.confirm(`Удалить тариф «${p.name}»?`)) return;
    try {
      await plansApi.remove(p.id);
      load();
      refresh();
    } catch (err: unknown) {
      setMsg({ kind: "err", text: errText(err, "Не удалось удалить тариф") });
    }
  };

  const createPlan = async () => {
    setSaving(true);
    try {
      await plansApi.create({
        name: form.name,
        hours: form.hours,
        description: form.description,
        zones: form.zones,
      });
      setCreateOpen(false);
      setForm({ name: "", hours: 0, description: "", zones: [] });
      load();
      refresh();
    } catch (err: unknown) {
      setMsg({ kind: "err", text: errText(err, "Не удалось создать тариф") });
    } finally {
      setSaving(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visiblePlans = plans.filter(
    (p) =>
      (!q || `${p.name} ${p.description}`.toLowerCase().includes(q)) &&
      (statusFilter === "" || p.is_active === (statusFilter === "on")),
  );

  const toggleFormZone = (id: number) =>
    setForm((f) => ({
      ...f,
      zones: f.zones.includes(id)
        ? f.zones.filter((x) => x !== id)
        : [...f.zones, id],
    }));

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Тарифы</h2>
        <span className="admin-title__hint">условия посещения коворкинга</span>
        <div className="admin-title__actions">
          <button type="button" className="btn btn--small" onClick={() => setCreateOpen(true)}>
            + Новый тариф
          </button>
        </div>
      </div>

      <div className="msg msg--info" style={{ marginBottom: 14 }}>
        Тариф определяет филиалы, способы входа и лимит часов. При выдаче абонемента пропуска создаются автоматически.
      </div>

      {msg && (
        <div className={`msg msg--${msg.kind}`} style={{ marginBottom: 14 }}>
          {msg.text}
        </div>
      )}


      <div className="table-wrap" style={{ marginBottom: 14 }}>
        <div className="table-filters">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Поиск по названию тарифа…"
          />
          <FilterChips
            label="Статус тарифа"
            options={STATUS_FILTERS}
            value={statusFilter}
            onChange={setStatusFilter}
          />
        </div>
      </div>

      {!loading && plans.length === 0 && (
        <p className="section__hint">Тарифов пока нет — создайте первый.</p>
      )}
      {!loading && plans.length > 0 && visiblePlans.length === 0 && (
        <p className="section__hint">Ничего не найдено по фильтрам.</p>
      )}

      {visiblePlans.map((p, idx) => {
        const e = editOf(p);
        const chosen = zones.filter((s) => e.zones.includes(s.id));
        const available = zones.filter(
          (s) => s.is_active && !e.zones.includes(s.id),
        );
        return (
          <details className="acc" key={p.id} open={idx === 0}>
            <summary>
              {p.name}
              <span className="tag">{p.hours ? p.hours + " ч" : "Безлимит"}</span>
              <span className="dim" style={{ fontWeight: 400, fontSize: "12.5px" }}>
                {p.subscription_count} абонементов
              </span>
              <span className="acc__meta">
                {planProtocols(p).map((proto) => (
                  <ProtocolBadge key={proto} protocol={proto} />
                ))}
                {!p.is_active && <span className="pb pb--empty">выключен</span>}
              </span>
            </summary>
            <div className="acc__body">
              <div className="form-grid form-grid--two" style={{ marginBottom: 14 }}>
                <Field label="Название">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      type="text"
                      value={e.name}
                      onChange={(ev) => setEditOf(p, { name: ev.target.value })}
                    />
                  )}
                </Field>
                <Field label="Часов на абонемент (0 — безлимит)">
                  {(id) => (
                    <input id={id} className="input" type="number" min={0} step={1} value={e.hours}
                      onChange={(ev) => setEditOf(p, { hours: Math.max(0, Math.floor(Number(ev.target.value))) })} />
                  )}
                </Field>
                <Field label="Описание (для админа)">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      type="text"
                      value={e.description}
                      onChange={(ev) => setEditOf(p, { description: ev.target.value })}
                    />
                  )}
                </Field>
              </div>
              <div style={{ marginBottom: 12 }}>
                <Switch
                  checked={e.is_active}
                  onChange={(v) => setEditOf(p, { is_active: v })}
                >
                  Тариф активен (доступен при выдаче)
                </Switch>
              </div>
              <p className="field__hint" style={{ marginBottom: 10 }}>
                При выдаче создаётся один QR-код на филиал и отдельная карта на каждую группу RFID.
                Все пропуска расходуют часы этого абонемента.
              </p>
              <span className="field__label" id={`plan-groups-${p.id}`}>Группы доступа тарифа</span>
              <div
                className="srv-chips"
                role="group"
                aria-labelledby={`plan-groups-${p.id}`}
                style={{ margin: "6px 0 10px" }}
              >
                {chosen.length === 0 && (
                  <span className="field__hint">пока пусто — добавьте группу</span>
                )}
                {chosen.map((s) => (
                  <span className="srv-chip" key={s.id}>
                    <ProtocolBadge protocol={protocolOf(s.panel_type)} /> {s.name}
                    <button
                      type="button"
                      className="icon-btn icon-btn--danger"
                      title="Убрать"
                      aria-label={`Убрать группу ${s.name}`}
                      style={{ width: 20, height: 20 }}
                      onClick={() =>
                        setEditOf(p, { zones: e.zones.filter((x) => x !== s.id) })
                      }
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              <Select
                style={{ maxWidth: 280 }}
                value=""
                placeholder="+ добавить группу…"
                aria-label="Добавить группу в тариф"
                onChange={(v) => {
                  const id = Number(v);
                  if (id) setEditOf(p, { zones: [...e.zones, id] });
                }}
                options={available.map((s) => ({
                  value: String(s.id),
                  label: `${s.name} (${protocolOf(s.panel_type)})`,
                }))}
              />
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: "1px dashed var(--border)",
                }}
              >
                <button
                  type="button"
                  className="btn btn--small"
                  disabled={saving}
                  onClick={() => savePlan(p)}
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  className="btn btn--danger-ghost btn--small"
                  onClick={() => deletePlan(p)}
                >
                  Удалить тариф
                </button>
              </div>
            </div>
          </details>
        );
      })}


      <Drawer
        open={createOpen}
        title="Новый тариф"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={saving || !form.name}
              onClick={createPlan}
            >
              Создать тариф
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setCreateOpen(false)}
            >
              Отмена
            </button>
          </>
        }
      >
        <div className="form-grid form-grid--one">
          <Field label="Название">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                placeholder="Напр. Премиум"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Описание (для админа)">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            )}
          </Field>
          <Field label="Часов на абонемент (0 — безлимит)">
            {(id) => (
              <input id={id} className="input" type="number" min={0} step={1} value={form.hours}
                onChange={(ev) => setForm({ ...form, hours: Math.max(0, Math.floor(Number(ev.target.value))) })} />
            )}
          </Field>
          <Field label="Группы доступа" group>
            {() => <>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {zones
                .filter((s) => s.is_active)
                .map((s) => (
                  <Switch
                    key={s.id}
                    checked={form.zones.includes(s.id)}
                    onChange={() => toggleFormZone(s.id)}
                  >
                    <ProtocolBadge protocol={protocolOf(s.panel_type)} /> {s.name}
                  </Switch>
                ))}
            </div>
            <span className="field__hint">
              Способы входа тарифа выводятся автоматически из типов выбранных групп.
            </span>
            </>}
          </Field>
        </div>
      </Drawer>
    </main>
  );
}

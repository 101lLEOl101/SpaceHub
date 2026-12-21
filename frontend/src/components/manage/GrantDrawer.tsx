
import { useEffect, useMemo, useState } from "react";
import { plansApi, type AdminPlan } from "../../api/manage/plans";
import { subscriptionsApi } from "../../api/manage/subscriptions";
import { protocolOf } from "../../api/manage/zones";
import UserPicker, { type PickedUser } from "./UserPicker";
import { Drawer, Field, ProtocolBadge, errText } from "./ui";
import { Select } from "./Select";

const EXPIRES_PRESETS = [
  { value: "", label: "Бессрочно" },
  { value: "1m", label: "1 месяц" },
  { value: "3m", label: "3 месяца" },
  { value: "1y", label: "1 год" },
  { value: "custom", label: "До даты…" },
] as const;

function presetToIso(preset: string, customDate: string): string | null {
  if (preset === "custom") {
    return customDate ? new Date(`${customDate}T23:59:59`).toISOString() : null;
  }
  if (!preset) return null;
  const d = new Date();
  if (preset === "1m") d.setMonth(d.getMonth() + 1);
  if (preset === "3m") d.setMonth(d.getMonth() + 3);
  if (preset === "1y") d.setFullYear(d.getFullYear() + 1);
  return d.toISOString();
}

interface GrantDrawerProps {
  open: boolean;
  onClose: () => void;
  onGranted: () => void;

  fixedUser?: { id: number; username: string };
}

export default function GrantDrawer({ open, onClose, onGranted, fixedUser }: GrantDrawerProps) {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [planId, setPlanId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState("");
  const [customDate, setCustomDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pickedUser, setPickedUser] = useState<PickedUser | null>(null);

  useEffect(() => {
    if (!open) return;
    plansApi
      .list()
      .then((ps) => {
        const active = ps.filter((p) => p.is_active);
        setPlans(active);
        setPlanId((cur) => cur ?? active[0]?.id ?? null);
      })
      .catch(() => setError("Не удалось загрузить тарифы"));
  }, [open]);

  const plan = useMemo(() => plans.find((p) => p.id === planId) ?? null, [plans, planId]);

  const submit = async () => {
    if (!planId) return;
    setSaving(true);
    setError(null);
    try {
      await subscriptionsApi.grant({
        plan: planId,
        user: fixedUser?.id ?? pickedUser?.id ?? null,
        name: name.trim(),
        expires_at: presetToIso(preset, customDate),
      });
      onGranted();
      onClose();
      setName("");
      setPreset("");
      setPickedUser(null);
    } catch (e: unknown) {

      setError(errText(e, "Не удалось оформить абонемент"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      title={fixedUser ? `Оформить абонемент · ${fixedUser.username}` : "Оформить абонемент"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={saving || !planId} onClick={submit}>
            {saving ? "Оформляем…" : "Оформить"}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Отмена
          </button>
        </>
      }
    >
      <div className="msg msg--info">
        Тариф задаёт набор групп и способ входаов. Бэкенд провижинит пропуска всех
        способ входаов тарифа разом через API панелей.
      </div>
      {error && <div className="msg msg--err">{error}</div>}
      <div className="form-grid form-grid--one">
        {!fixedUser && (
          <Field label="Резидент" group>
            {() => <>
              <UserPicker
                value={pickedUser}
                onChange={setPickedUser}
                emptyLabel="— без владельца (под приглашение)"
              />
              <span className="field__hint">
                Пусто — абонемент без владельца, привяжется через приглашение.
              </span>
            </>}
          </Field>
        )}
        <Field label="Тариф" group>
          {() => <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {plans.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`chip${p.id === planId ? " chip--active" : ""}`}
                onClick={() => setPlanId(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
          {plan && (
            <span className="field__hint">
              Состав: {plan.zone_details.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && " · "}
                  <ProtocolBadge protocol={protocolOf(s.panel_type)} /> {s.name}
                </span>
              ))}
            </span>
          )}
          </>}
        </Field>
        <Field label="Название (видит резидент)">
          {(id) => (
            <input
              id={id}
              className="input"
              type="text"
              placeholder="Напр. Рабочее место"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Срок действия">
          {(id) => <>
            <Select
              id={id}
              value={preset}
              onChange={setPreset}
              options={EXPIRES_PRESETS}
            />
            {preset === "custom" && (
              <input
                className="input"
                type="date"
                aria-label="Дата окончания"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
              />
            )}
          </>}
        </Field>
      </div>
    </Drawer>
  );
}

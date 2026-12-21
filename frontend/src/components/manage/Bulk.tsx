
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errText } from "./ui";
import { Select, type SelectOption } from "./Select";

export type BulkId = number | string;

export interface BulkResult {
  done: BulkId[];
  failed: { id: BulkId; name: string; error: string }[];
}

export const failedIds = (r: BulkResult) => r.failed.map((f) => f.id);


export interface Selection<K extends BulkId = BulkId> {
  selected: ReadonlySet<K>;
  toggle: (id: K) => void;
  setMany: (ids: K[], on: boolean) => void;
  clear: () => void;
  keepOnly: (ids: K[]) => void;
}

export function useSelection<K extends BulkId = BulkId>(): Selection<K> {
  const [selected, setSelected] = useState<ReadonlySet<K>>(() => new Set());
  const toggle = useCallback((id: K) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const setMany = useCallback((ids: K[], on: boolean) => {
    setSelected((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  const keepOnly = useCallback((ids: K[]) => setSelected(new Set(ids)), []);
  return { selected, toggle, setMany, clear, keepOnly };
}


export function BulkBar({
  sel,
  children,
}: {
  sel: Selection<BulkId> | Selection<number> | Selection<string>;
  children: ReactNode;
}) {
  const n = sel.selected.size;
  if (n === 0) return null;
  return (
    <div className="bulk-bar" role="toolbar" aria-label="Действия с выбранными">
      <span className="bulk-bar__count">
        Выбрано <b>{n}</b>
      </span>
      <div className="bulk-bar__actions">{children}</div>
      <button type="button" className="bulk-bar__clear" onClick={sel.clear}>
        Снять выделение
      </button>
    </div>
  );
}


type Values = Record<string, string | number | boolean>;

export type BulkParam = { key: string; when?: (v: Values) => boolean } & (
  | { kind: "number"; label: string; min: number; max: number; default: number; suffix?: string }
  | { kind: "date"; label: string; default?: string }
  | { kind: "select"; label: string; options: SelectOption[]; default?: string }
  | { kind: "checkbox"; label: ReactNode; hint?: ReactNode; default?: boolean }
  | { kind: "segment"; options: { value: string; label: string }[]; default: string }
);

export interface BulkRequest {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  params?: BulkParam[];

  validate?: (v: Values) => string | null;
  call: (v: Values) => Promise<BulkResult>;
  onDone?: (r: BulkResult) => void;
}

function defaults(params: BulkParam[] = []): Values {
  const v: Values = {};
  for (const p of params) {
    if (p.kind === "checkbox") v[p.key] = p.default ?? false;
    else if (p.kind === "number") v[p.key] = p.default;
    else v[p.key] = p.default ?? "";
  }
  return v;
}

function BulkDialog({ req, onClose }: { req: BulkRequest; onClose: () => void }) {
  const [values, setValues] = useState<Values>(() => defaults(req.params));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const busyRef = useRef(false);
  busyRef.current = busy;
  const set = (k: string, v: string | number | boolean) => setValues((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    if (!req.params?.length) cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!busyRef.current) onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prevFocus?.focus();
    };
  }, [onClose, req.params]);

  const confirm = async () => {
    const bad = req.validate?.(values) ?? null;
    if (bad) {
      setError(bad);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await req.call(values);
      req.onDone?.(r);
      if (r.failed.length === 0) onClose();
      else setResult(r);
    } catch (e: unknown) {
      setError(errText(e, "Не получилось"));
    } finally {
      setBusy(false);
    }
  };

  const visible = (req.params ?? []).filter((p) => !p.when || p.when(values));

  return createPortal(
    <div className="admin admin--overlay">
      <div className="picker-scrim" onClick={() => !busy && onClose()} />
      <div className="confirm-dialog bulk-dialog" role="alertdialog" aria-modal="true"
        aria-labelledby={titleId}>
        <h3 id={titleId}>{req.title}</h3>
        {result ? (
          <>
            <div className="confirm-dialog__body">
              {result.done.length > 0 && <>Сделано: <b>{result.done.length}</b>. </>}
              Не вышло: <b>{result.failed.length}</b>. Неудавшиеся остались выбранными — можно повторить.
            </div>
            <ul className="bulk-dialog__failed">
              {result.failed.map((f) => (
                <li key={String(f.id)}>
                  <b>{f.name}</b>
                  <span>{f.error}</span>
                </li>
              ))}
            </ul>
            <div className="confirm-dialog__actions">
              <button type="button" className="btn" onClick={onClose}>
                Закрыть
              </button>
            </div>
          </>
        ) : (
          <>
            {req.body && <div className="confirm-dialog__body">{req.body}</div>}
            {visible.length > 0 && (
              <div className="bulk-dialog__params">
                {visible.map((p) => (
                  <ParamField key={p.key} p={p} value={values[p.key]} onChange={(v) => set(p.key, v)}
                    disabled={busy} />
                ))}
              </div>
            )}
            {error && <div className="msg msg--err">{error}</div>}
            <div className="confirm-dialog__actions">
              <button ref={cancelRef} type="button" className="btn btn--ghost" disabled={busy}
                onClick={onClose}>
                Отмена
              </button>
              <button type="button" className={`btn${req.danger ? " btn--danger" : ""}`}
                disabled={busy} onClick={confirm}>
                {busy ? "Выполняю…" : req.confirmLabel}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function ParamField({ p, value, onChange, disabled }: {
  p: BulkParam;
  value: string | number | boolean;
  onChange: (v: string | number | boolean) => void;
  disabled: boolean;
}) {
  const id = useId();
  switch (p.kind) {
    case "segment":
      return (
        <div className="bulk-seg" role="radiogroup">
          {p.options.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
              className={`bulk-seg__opt${value === o.value ? " bulk-seg__opt--on" : ""}`}
              disabled={disabled} onClick={() => onChange(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      );
    case "checkbox":
      return (
        <label className="confirm-dialog__option">
          <input type="checkbox" checked={Boolean(value)} disabled={disabled}
            onChange={(e) => onChange(e.target.checked)} />
          <span>
            {p.label}
            {p.hint && <small>{p.hint}</small>}
          </span>
        </label>
      );
    case "number":
      return (
        <div className="field">
          <label className="field__label" htmlFor={id}>{p.label}</label>
          <div className="bulk-num">
            <input id={id} className="input" type="number" inputMode="numeric" min={p.min} max={p.max}
              value={String(value)} disabled={disabled}
              onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
            {p.suffix && <span>{p.suffix}</span>}
          </div>
        </div>
      );
    case "date":
      return (
        <div className="field">
          <label className="field__label" htmlFor={id}>{p.label}</label>
          <input id={id} className="input" type="date" value={String(value)} disabled={disabled}
            onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    case "select":
      return (
        <div className="field">
          <label className="field__label" htmlFor={id}>{p.label}</label>
          <Select id={id} value={String(value)} options={p.options} disabled={disabled}
            onChange={(v) => onChange(v)} placeholder="Выберите…" />
        </div>
      );
  }
}

export function useBulkDialog() {
  const [req, setReq] = useState<BulkRequest | null>(null);
  const run = useCallback((r: BulkRequest) => setReq(r), []);
  const onClose = useCallback(() => setReq(null), []);
  const dialog = req ? <BulkDialog req={req} onClose={onClose} /> : null;
  return { run, dialog };
}


export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? one
    : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  return `${n} ${w}`;
}


export const endOfDayIso = (d: string) => new Date(`${d}T23:59:59`).toISOString();


import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Select } from "./Select";
import {
  manageRealtime,
  type RealtimeStatus,
  type RealtimeTopic,
} from "../../api/manage/realtime";


interface DrawerProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({ open, title, onClose, footer, children }: DrawerProps) {
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    const prevFocus = document.activeElement as HTMLElement | null;
    panelRef.current
      ?.querySelector<HTMLElement>("input, select, textarea, button")
      ?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prevFocus?.focus();
    };
  }, [open, onClose]);

  return (
    <>
      <div
        className={`drawer-scrim${open ? " drawer-scrim--open" : ""}`}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        className={`drawer${open ? " drawer--open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        inert={!open}
      >
        <div className="drawer__head">
          <h3 id={titleId}>{title}</h3>
          <button
            type="button"
            className="btn btn--ghost btn--small drawer__close"
            onClick={onClose}
          >
            Закрыть
          </button>
        </div>
        <div className="drawer__body">{children}</div>
        {footer && <div className="drawer__foot">{footer}</div>}
      </aside>
    </>
  );
}


interface CollapsibleProps {
  title: ReactNode;
  meta?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function Collapsible({ title, meta, defaultOpen, children }: CollapsibleProps) {
  return (
    <details className="acc" open={defaultOpen}>
      <summary>
        {title}
        {meta != null && <span className="acc__meta">{meta}</span>}
      </summary>
      <div className="acc__body">{children}</div>
    </details>
  );
}


export type ColumnFilterDef =
  | { kind: "text"; placeholder?: string }
  | { kind: "select"; options: ChipOption[] };

export interface Column<T> {
  key: string;
  label: string;
  className?: string;
  render: (row: T) => ReactNode;

  sortKey?: string;

  filter?: ColumnFilterDef;

  minWidth?: number;
}

export interface SortState {
  key: string;
  dir: "asc" | "desc";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => number | string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;

  filters?: ReactNode;

  sort?: SortState | null;
  onSort?: (s: SortState | null) => void;

  colFilters?: Record<string, string>;
  onColFilter?: (key: string, value: string) => void;

  selection?: {
    selected: ReadonlySet<number | string>;
    toggle: (id: never) => void;
    setMany: (ids: never[], on: boolean) => void;
  };
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  filters,
  sort,
  onSort,
  colFilters,
  onColFilter,
  selection,
}: DataTableProps<T>) {
  const showColFilters = onColFilter != null && columns.some((c) => c.filter);
  const sel = selection as
    | { selected: ReadonlySet<number | string>; toggle: (id: number | string) => void;
        setMany: (ids: (number | string)[], on: boolean) => void }
    | undefined;
  const pageKeys = rows.map(rowKey);
  const pickedOnPage = sel ? pageKeys.filter((k) => sel.selected.has(k)).length : 0;
  const allOnPage = pageKeys.length > 0 && pickedOnPage === pageKeys.length;
  const span = columns.length + (sel ? 1 : 0);

  const cycleSort = (key: string) => {
    if (!onSort) return;
    if (!sort || sort.key !== key) onSort({ key, dir: "asc" });
    else if (sort.dir === "asc") onSort({ key, dir: "desc" });
    else onSort(null);
  };

  return (
    <div className="table-wrap">
      {filters && <div className="table-filters">{filters}</div>}
      <table className="table">
        <thead>
          <tr>
            {sel && (
              <th className="col-check" rowSpan={showColFilters ? 2 : 1}>
                <CheckBox
                  label={allOnPage ? "Снять выделение со страницы" : "Выбрать все на странице"}
                  checked={allOnPage}
                  mixed={pickedOnPage > 0 && !allOnPage}
                  disabled={pageKeys.length === 0}
                  onChange={() => sel.setMany(pageKeys, !allOnPage)}
                />
              </th>
            )}
            {columns.map((c) => {
              const active = c.sortKey != null && sort?.key === c.sortKey;
              return (
                <th
                  key={c.key}
                  className={c.className}
                  style={c.minWidth ? { minWidth: c.minWidth } : undefined}
                  aria-sort={
                    active
                      ? sort!.dir === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {c.sortKey && onSort ? (
                    <button
                      type="button"
                      className={`th-sort${active ? " th-sort--active" : ""}`}
                      aria-label={`Сортировка: ${c.label}`}
                      onClick={() => cycleSort(c.sortKey!)}
                    >
                      {c.label}
                      <span className="th-sort__icon" aria-hidden="true">
                        {active ? (sort!.dir === "asc" ? "↑" : "↓") : "⇅"}
                      </span>
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
          {showColFilters && (
            <tr className="table-colfilters">
              {columns.map((c) => {
                const val = colFilters?.[c.key] ?? "";
                return (
                  <th key={c.key}>
                    {c.filter?.kind === "text" && (
                      <input
                        className={`th-filter${val !== "" ? " th-filter--set" : ""}`}
                        type="text"
                        placeholder={c.filter.placeholder ?? "Фильтр…"}
                        aria-label={`Фильтр: ${c.label}`}
                        value={val}
                        onChange={(e) => onColFilter!(c.key, e.target.value)}
                      />
                    )}
                    {c.filter?.kind === "select" && (
                      <Select
                        className={`th-filter${val !== "" ? " th-filter--set" : ""}`}
                        aria-label={`Фильтр: ${c.label}`}
                        value={val}
                        onChange={(v) => onColFilter!(c.key, v)}
                        options={[{ value: "", label: "все" }, ...c.filter.options]}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="table-empty" colSpan={span}>
                {empty ?? "Пока пусто"}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={[
                  onRowClick ? "clickable" : "",
                  sel?.selected.has(rowKey(row)) ? "row--picked" : "",
                ].filter(Boolean).join(" ") || undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
              >
                {sel && (
                  <td className="col-check" onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}>
                    <CheckBox
                      label="Выбрать строку"
                      checked={sel.selected.has(rowKey(row))}
                      onChange={() => sel.toggle(rowKey(row))}
                    />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.key} className={c.className}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}


export function CheckBox({ checked, mixed, onChange, label, disabled }: {
  checked: boolean; mixed?: boolean; onChange: () => void; label: string; disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(mixed);
  }, [mixed]);
  return (
    <label className="chk" title={label}>
      <input ref={ref} type="checkbox" checked={checked} disabled={disabled}
        aria-label={label} onChange={onChange} />
      <span className="chk__box" aria-hidden="true" />
    </label>
  );
}


export function useTableControls(defaultSort: SortState | null = null) {
  const [sort, setSort] = useState<SortState | null>(defaultSort);
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const setColFilter = (key: string, value: string) =>
    setColFilters((prev) => ({ ...prev, [key]: value }));
  const clearColFilters = () => setColFilters({});
  const hasColFilters = Object.values(colFilters).some((v) => v !== "");

  const ordering = sort ? `${sort.dir === "desc" ? "-" : ""}${sort.key}` : null;
  return {
    sort,
    setSort,
    colFilters,
    setColFilter,
    clearColFilters,
    hasColFilters,
    ordering,
  };
}


interface PaginationProps {
  count: number;
  page: number; // 1-based
  pageSize: number;
  onPage: (page: number) => void;
}

export function Pagination({ count, page, pageSize, onPage }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, count);

  const nums: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) {
      nums.push(p);
    } else if (nums[nums.length - 1] !== "…") {
      nums.push("…");
    }
  }

  return (
    <div className="pagination">
      <span>{from}–{to} из {count}</span>
      <div className="pagination__pages">
        {nums.map((p, i) =>
          p === "…" ? (
            <button key={`e${i}`} disabled>…</button>
          ) : (
            <button
              key={p}
              className={p === page ? "current" : undefined}
              aria-current={p === page ? "page" : undefined}
              aria-label={`Страница ${p}`}
              onClick={() => onPage(p)}
            >
              {p}
            </button>
          ),
        )}
        {page < pages && (
          <button aria-label="Следующая страница" onClick={() => onPage(page + 1)}>
            ›
          </button>
        )}
      </div>
    </div>
  );
}


interface FieldProps {
  label: ReactNode;

  group?: boolean;
  wide?: boolean;
  style?: CSSProperties;
  children: (id: string) => ReactNode;
}


export function Field({ label, group, wide, style, children }: FieldProps) {
  const id = useId();
  const cls = `field${wide ? " field--wide" : ""}`;
  if (group) {
    return (
      <div className={cls} style={style} role="group" aria-labelledby={id}>
        <span className="field__label" id={id}>{label}</span>
        {children(id)}
      </div>
    );
  }
  return (
    <div className={cls} style={style}>
      <label className="field__label" htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}


export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="tf-search">
      <span className="tf-search__icon" aria-hidden="true">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6" />
        </svg>
      </span>
      <input
        className="input"
        type="text"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value !== "" && (
        <button
          type="button"
          className="tf-search__clear"
          aria-label="Очистить поиск"
          onClick={() => onChange("")}
        >
          ✕
        </button>
      )}
    </div>
  );
}

export interface ChipOption {
  value: string;
  label: string;
}


export function FilterChips({
  options,
  value,
  onChange,
  label,
}: {
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  return (
    <div className="tf-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`chip${o.value === value ? " chip--active" : ""}`}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}


export function FilterSelect({
  options,
  value,
  onChange,
  label,
  neutralValue = "",
}: {
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  neutralValue?: string;
}) {
  return (
    <Select
      className={`input tf-select${value !== neutralValue ? " tf-select--set" : ""}`}
      aria-label={label}
      value={value}
      onChange={onChange}
      options={options}
    />
  );
}


const statStroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;


const STAT_ICONS = {
  users: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  subs: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  ),
  invite: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  ),
  groups: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <rect x="2" y="2" width="20" height="8" rx="2" />
      <rect x="2" y="14" width="20" height="8" rx="2" />
      <path d="M6 6h.01M6 18h.01" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  ),
  alert: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  ),
  pulse: (
    <svg viewBox="0 0 24 24" {...statStroke}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
};

export type StatIcon = keyof typeof STAT_ICONS;

export function StatCard({
  label,
  value,
  delta,
  deltaKind = "flat",
  icon,
  tone = "accent",
  to,
}: {
  label: ReactNode;
  value: ReactNode;
  delta?: ReactNode;
  deltaKind?: "up" | "down" | "flat";
  icon?: StatIcon;

  tone?: "accent" | "green" | "yellow" | "red";

  to?: string;
}) {
  const body = (
    <>
      <div className="stat__label">
        {icon && <span className={`stat__icon stat__icon--${tone}`}>{STAT_ICONS[icon]}</span>}
        {label}
      </div>
      <div className="stat__value">{value}</div>
      {delta != null && <div className={`stat__delta stat__delta--${deltaKind}`}>{delta}</div>}
    </>
  );
  return to ? (
    <Link className="stat stat--link" to={to}>
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}


export function ProtocolBadge({ protocol }: { protocol: string }) {
  const mod =
    protocol === "rfid" ? " pb--rfid" : protocol === "manual" ? " pb--manual" : "";
  return <span className={`pb${mod}`}>{protocol === "mobile" ? "QR" : protocol}</span>;
}

export function Dot({ color }: { color: "green" | "yellow" | "red" | "gray" }) {
  return <span className={`dot dot--${color}`} />;
}


export function Switch({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <i />
      {children}
    </label>
  );
}


export function fmtDuration(minutes: number | null | undefined): string {
  if (minutes == null) return "—";
  return Math.floor(minutes / 60) + " ч " + Math.floor(minutes % 60) + " мин";
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}


export function fmtExpires(iso: string | null | undefined): string {
  if (!iso) return "бессрочно";
  return fmtDate(iso);
}


export function errText(e: unknown, fallback: string): string {
  const detail = (e as { response?: { data?: { detail?: string } } })?.response
    ?.data?.detail;
  return detail || fallback;
}


export const AUTO_REFRESH_MS = 30_000;

export const LIVE_FALLBACK_MS = 5 * 60_000;
const EVENT_DEBOUNCE_MS = 800;

export function useRealtimeStatus(): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>(manageRealtime.status);
  useEffect(() => manageRealtime.onStatus(setStatus), []);
  return status;
}


export function useAutoRefresh(
  fn: () => void,
  opts: { topics?: RealtimeTopic[]; ms?: number; minGapMs?: number } = {},
) {
  const { ms = AUTO_REFRESH_MS, minGapMs = 0 } = opts;
  const topicsKey = (opts.topics ?? []).join(",");
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  }, [fn]);
  useEffect(() => {
    const topics = topicsKey ? topicsKey.split(",") : null;
    let last = Date.now();
    let debounce: number | undefined;
    const run = () => {

      if (document.visibilityState !== "visible") return;
      last = Date.now();
      ref.current();
    };
    const tick = () => {
      const live = manageRealtime.status === "live";
      if (!live || Date.now() - last >= LIVE_FALLBACK_MS) run();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    const unsub = manageRealtime.subscribe((ev) => {
      if (ev !== "*" && topics && !ev.some((t) => topics.includes(t))) return;
      window.clearTimeout(debounce);
      const wait = Math.max(EVENT_DEBOUNCE_MS, minGapMs - (Date.now() - last));
      debounce = window.setTimeout(run, wait);
    });
    const id = window.setInterval(tick, ms);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsub();
      window.clearInterval(id);
      window.clearTimeout(debounce);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, minGapMs, topicsKey]);
}


export function LiveBadge() {
  const status = useRealtimeStatus();
  const live = status === "live";
  return (
    <span
      className={`live-badge${live ? "" : " live-badge--poll"}`}
      title={
        live
          ? "Данные обновляются сразу при изменениях (WebSocket)"
          : `В офисе-обновления недоступны, данные обновляются раз в ${AUTO_REFRESH_MS / 1000} с`
      }
    >
      <i />
      {live ? "live" : "авто"}
    </span>
  );
}


export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return "никогда";
  const sec = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 60) return "только что";
  if (sec < 3600) return `${Math.floor(sec / 60)} мин назад`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} ч назад`;
  if (sec < 86400 * 30) return `${Math.floor(sec / 86400)} дн назад`;
  if (sec < 86400 * 365) return `${Math.floor(sec / (86400 * 30))} мес назад`;
  return `${Math.floor(sec / (86400 * 365))} г назад`;
}


export function ExpiresCell({ iso }: { iso: string | null | undefined }) {
  if (!iso) return <span className="dim">бессрочно</span>;
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
  const tone = days < 0 ? "red" : days <= 7 ? "yellow" : "";
  const rel =
    days < 0 ? `истекла ${-days} дн назад` : days === 0 ? "истекает сегодня" : `через ${days} дн`;
  return (
    <span className="two-line">
      <span>{fmtDate(iso)}</span>
      <small className={tone ? `tone-${tone}` : "dim"}>{rel}</small>
    </span>
  );
}


export function StatusPill({
  tone,
  children,
}: {
  tone: "green" | "yellow" | "red" | "gray";
  children: ReactNode;
}) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}


export function StatusToggle({
  active,
  onLabel,
  offLabel,
  offTone = "gray",
  confirmText,
  onToggle,
  disabled,
  title,
}: {
  active: boolean;
  onLabel: string;
  offLabel: string;
  offTone?: "gray" | "red";

  confirmText?: (next: boolean) => string | null;
  onToggle: (next: boolean) => Promise<void>;
  disabled?: boolean;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    const q = confirmText?.(next);
    if (q && !window.confirm(q)) return;
    setBusy(true);
    try {
      await onToggle(next);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span
      className={`status-toggle${busy ? " is-busy" : ""}`}
      title={title}
      onClick={(e) => e.stopPropagation()}
    >
      <Switch checked={active} onChange={change} disabled={disabled || busy}>
        <span className={`pill pill--${active ? "green" : offTone}`}>
          {active ? onLabel : offLabel}
        </span>
      </Switch>
    </span>
  );
}


export function UserLabel({ label }: { label: string | null | undefined }) {
  const text = (label ?? "").trim();
  if (!text) return null;
  return (
    <span className="label-chip" title={`Метка: ${text}`}>
      {text}
    </span>
  );
}


export function Avatar({ name, size }: { name: string; size?: number }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const style: CSSProperties = {
    ["--av-h" as string]: String(h),
    ...(size ? { width: size, height: size, fontSize: Math.round(size * 0.38) } : {}),
  };
  return (
    <span className="user-cell__avatar avatar--hue" style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export function initials(name: string): string {
  return name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "•";
}

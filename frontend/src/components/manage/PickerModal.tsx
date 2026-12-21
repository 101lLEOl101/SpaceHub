
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Paginated } from "../../api/manage/resource";
import { usersApi, type AdminUser } from "../../api/manage/users";
import {
  subscriptionsApi,
  type AdminSubscription,
} from "../../api/manage/subscriptions";
import { invitesApi, type AdminInvite } from "../../api/manage/invites";
import {
  DataTable,
  Dot,
  Pagination,
  ProtocolBadge,
  SearchInput,
  fmtDate,
  fmtExpires,
  initials,
  type Column,
} from "./ui";

const PAGE_SIZE = 10;


interface PickerModalProps<T> {
  open: boolean;
  title: string;
  searchPlaceholder: string;
  columns: Column<T>[];
  rowKey: (row: T) => number | string;

  fetchPage: (params: {
    search?: string;
    page: number;
    page_size: number;
  }) => Promise<Paginated<T>>;
  onPick: (row: T) => void;
  onClose: () => void;
}

export function PickerModal<T>({
  open,
  title,
  searchPlaceholder,
  columns,
  rowKey,
  fetchPage,
  onPick,
  onClose,
}: PickerModalProps<T>) {
  const [rows, setRows] = useState<T[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setPage(1);
    const prevFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation(); // не закрывать drawer под модалом
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prevFocus?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      fetchPage({ search: search.trim() || undefined, page, page_size: PAGE_SIZE })
        .then((r) => {
          setRows(r.results);
          setCount(r.count);
        })
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [open, search, page, fetchPage]);

  if (!open) return null;


  return createPortal(
    <div className="admin admin--overlay">
      <div className="picker-scrim" onClick={onClose} />
      <div
        ref={panelRef}
        className="picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="picker__head">
          <h3 id={titleId}>{title}</h3>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={onClose}
          >
            Закрыть
          </button>
        </div>
        <div className="picker__body">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={rowKey}
            onRowClick={(row) => {
              onPick(row);
              onClose();
            }}
            empty="Ничего не найдено"
            filters={
              <SearchInput
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
              />
            }
          />
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />
        </div>
      </div>
    </div>,
    document.body,
  );
}


export function PickControl({
  display,
  emptyLabel,
  onOpen,
  onClear,
}: {

  display: ReactNode | null;
  emptyLabel: string;
  onOpen: () => void;
  onClear?: () => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {display != null ? (
        <span className="srv-chip">
          {display}
          {onClear && (
            <button
              type="button"
              className="icon-btn icon-btn--danger"
              style={{ width: 20, height: 20 }}
              aria-label="Отвязать"
              title="Отвязать"
              onClick={onClear}
            >
              ✕
            </button>
          )}
        </span>
      ) : (
        <span className="dim" style={{ fontSize: 13 }}>
          {emptyLabel}
        </span>
      )}
      <button type="button" className="btn btn--ghost btn--small" onClick={onOpen}>
        Выбрать…
      </button>
    </div>
  );
}


const fetchUsers = (p: { search?: string; page: number; page_size: number }) =>
  usersApi.listPaged(p);

const USER_COLUMNS: Column<AdminUser>[] = [
  {
    key: "who",
    label: "Резидент",
    minWidth: 170,
    render: (u) => (
      <span className="user-cell">
        <span className="user-cell__avatar">{initials(u.username)}</span>
        <span>
          <b>{u.username}</b>
          {u.admin_label && (
            <span className="dim" style={{ marginLeft: 8, fontSize: "12.5px" }}>
              {u.admin_label}
            </span>
          )}
        </span>
      </span>
    ),
  },
  {
    key: "subs",
    label: "Абонементы",
    render: (u) =>
      u.subscription_count > 0 ? u.subscription_count : <span className="pb pb--empty">нет</span>,
  },
  {
    key: "links",
    label: "Привязки",
    className: "dim",
    render: (u) =>
      [u.has_telegram && "TG", u.has_google && "Google", u.has_password && "пароль"]
        .filter(Boolean)
        .join(" · ") || "—",
  },
  {
    key: "joined",
    label: "Регистрация",
    className: "dim",
    render: (u) => fmtDate(u.date_joined),
  },
  {
    key: "status",
    label: "Статус",
    render: (u) => (
      <>
        <Dot color={u.is_active ? "green" : "red"} />{" "}
        {u.is_active ? "активен" : "заблокирован"}
      </>
    ),
  },
];

export function UserPickerModal({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (u: AdminUser) => void;
}) {
  return (
    <PickerModal
      open={open}
      title="Выбрать резидента"
      searchPlaceholder="Поиск: логин, email, метка, Telegram ID…"
      columns={USER_COLUMNS}
      rowKey={(u) => u.id}
      fetchPage={fetchUsers}
      onPick={onPick}
      onClose={onClose}
    />
  );
}


const fetchSubs = (p: { search?: string; page: number; page_size: number }) =>
  subscriptionsApi.listPaged(p);

const SUB_COLUMNS: Column<AdminSubscription>[] = [
  {
    key: "name",
    label: "Абонемент",
    minWidth: 150,
    render: (s) => (
      <span style={{ fontWeight: 600 }}>
        {s.name}
        <span className="mono dim" style={{ fontSize: "11.5px", marginLeft: 6 }}>
          sub_{s.id}
        </span>
      </span>
    ),
  },
  {
    key: "user",
    label: "Резидент",
    className: "dim",
    render: (s) => s.user?.username ?? "— без владельца",
  },
  {
    key: "plan",
    label: "Тариф",
    render: (s) =>
      s.plan ? <span className="tag tag--accent">{s.plan.name}</span> : <span className="dim">—</span>,
  },
  {
    key: "protos",
    label: "Способы входа",
    render: (s) => (
      <span className="protos">
        {s.protocols.length ? (
          s.protocols.map((p) => <ProtocolBadge key={p} protocol={p} />)
        ) : (
          <span className="pb pb--empty">нет</span>
        )}
      </span>
    ),
  },
  { key: "expires", label: "До", render: (s) => fmtExpires(s.expires_at) },
  {
    key: "status",
    label: "Статус",
    render: (s) => (
      <>
        <Dot color={s.is_active ? "green" : "gray"} />{" "}
        {s.is_active ? "активна" : "не активна"}
      </>
    ),
  },
];

export function SubscriptionPickerModal({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (s: AdminSubscription) => void;
}) {
  return (
    <PickerModal
      open={open}
      title="Выбрать абонемент"
      searchPlaceholder="Поиск: имя, резидент…"
      columns={SUB_COLUMNS}
      rowKey={(s) => s.id}
      fetchPage={fetchSubs}
      onPick={onPick}
      onClose={onClose}
    />
  );
}


const fetchInvites = (p: { search?: string; page: number; page_size: number }) =>
  invitesApi.listPaged(p);

const INVITE_COLUMNS: Column<AdminInvite>[] = [
  {
    key: "token",
    label: "Код",
    className: "mono",
    render: (i) => i.token.slice(0, 10) + "…",
  },
  {
    key: "label",
    label: "Для кого",
    minWidth: 130,
    render: (i) => i.recipient_label || <span className="dim">без комментария</span>,
  },
  {
    key: "uses",
    label: "Использован",
    className: "dim",
    render: (i) =>
      `${i.times_used}/${i.max_uses === 0 ? "∞" : i.max_uses}` +
      (i.used_by.length
        ? ` · ${i.used_by.map((u) => u.username).join(", ")}`
        : ""),
  },
  {
    key: "status",
    label: "Статус",
    render: (i) =>
      i.is_usable ? (
        <span className="tag tag--yellow">открыт</span>
      ) : i.times_used > 0 ? (
        <span className="tag tag--green">использован</span>
      ) : (
        <span className="tag tag--red">отозван</span>
      ),
  },
  {
    key: "created",
    label: "Создан",
    className: "dim",
    render: (i) => fmtDate(i.created_at),
  },
];

export function InvitePickerModal({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (i: AdminInvite) => void;
}) {
  return (
    <PickerModal
      open={open}
      title="Выбрать приглашение"
      searchPlaceholder="Поиск по коду или комментарию…"
      columns={INVITE_COLUMNS}
      rowKey={(i) => i.id}
      fetchPage={fetchInvites}
      onPick={onPick}
      onClose={onClose}
    />
  );
}

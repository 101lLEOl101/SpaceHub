
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usersApi, type AdminUser } from "../../api/manage/users";
import LinkBadges from "../../components/manage/LinkBadges";
import { RowDeleteButton, useConfirm } from "../../components/manage/ConfirmDialog";
import { deleteUserRequest } from "../../components/manage/deleteRequests";
import {
  Avatar,
  DataTable,
  FilterChips,
  Pagination,
  SearchInput,
  StatusToggle,
  UserLabel,
  errText,
  fmtAgo,
  fmtDate,
  useTableControls,
  type Column,
  LiveBadge,
  useAutoRefresh,
} from "../../components/manage/ui";
import { useManageCounters } from "./ManageLayout";
import { useBulkDialog, useSelection } from "../../components/manage/Bulk";
import { UserBulkActions } from "../../components/manage/BulkActions";

const PAGE_SIZE = 25;


const QUICK = [
  { value: "", label: "Все", params: {} },
  { value: "tg", label: "С Telegram", params: { link: "tg" } },
  { value: "google", label: "С Google", params: { link: "google" } },
  { value: "nosubs", label: "Без абонементов", params: { subs: "0" } },
  { value: "blocked", label: "Заблокированные", params: { active: "0" } },
];

export default function Users() {
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [quick, setQuick] = useState("");
  const {
    sort,
    setSort,
    colFilters,
    setColFilter,
    clearColFilters,
    hasColFilters,
    ordering,
  } = useTableControls();
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { overview, refresh } = useManageCounters();
  const { ask, dialog } = useConfirm();
  const sel = useSelection<number>();
  const bulk = useBulkDialog();

  const load = useCallback(() => {
    const params: Record<string, unknown> = { page, page_size: PAGE_SIZE };
    if (search.trim()) params.search = search.trim();
    if (colFilters.who?.trim()) params.username = colFilters.who.trim();
    if (colFilters.subs) params.subs = colFilters.subs;
    if (colFilters.links) params.link = colFilters.links;
    if (colFilters.status) params.active = colFilters.status;
    if (ordering) params.ordering = ordering;
    Object.assign(params, QUICK.find((q) => q.value === quick)?.params);
    usersApi
      .listPaged(params)
      .then((r) => {
        setRows(r.results);
        setCount(r.count);
      })
      .catch(() => setError("Не удалось загрузить резидентов"));
  }, [page, search, quick, colFilters, ordering]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);
  useAutoRefresh(load, { topics: ["users"] });

  const setUserActive = async (u: AdminUser, next: boolean) => {
    try {
      await usersApi.update(u.id, { is_active: next });
      setRows((rs) => rs.map((r) => (r.id === u.id ? { ...r, is_active: next } : r)));
      setError(null);
    } catch (e: unknown) {
      setError(errText(e, "Не удалось изменить статус"));
    }
  };

  const columns: Column<AdminUser>[] = [
    {
      key: "who",
      label: "Резидент",
      sortKey: "username",
      filter: { kind: "text", placeholder: "логин, email, метка…" },
      minWidth: 170,
      render: (u) => (
        <Link className="user-cell" to={`/manage/users/${u.id}`} onClick={(e) => e.stopPropagation()}>
          <Avatar name={u.username} />
          <span className="two-line">
            <span className="name-line">
              <b>{u.username}</b>
              <UserLabel label={u.admin_label} />
              {u.is_staff && <span className="tag tag--accent">staff</span>}
            </span>
            {u.email && <small className="dim">{u.email}</small>}
          </span>
        </Link>
      ),
    },
    {
      key: "subs",
      label: "Абонементы",
      sortKey: "subs",
      filter: {
        kind: "select",
        options: [
          { value: "1", label: "есть" },
          { value: "0", label: "нет" },
        ],
      },
      render: (u) =>
        u.subscription_count > 0 ? (
          <span className="count-chip">{u.subscription_count}</span>
        ) : (
          <span className="pb pb--empty">нет</span>
        ),
    },
    {
      key: "links",
      label: "Привязки",
      filter: {
        kind: "select",
        options: [
          { value: "tg", label: "Telegram" },
          { value: "google", label: "Google" },
          { value: "password", label: "пароль" },
        ],
      },
      render: (u) => <LinkBadges u={u} />,
    },
    {
      key: "joined",
      label: "Регистрация",
      sortKey: "joined",
      render: (u) => (
        <span className="two-line">
          <span>{fmtDate(u.date_joined)}</span>
          <small className="dim">{fmtAgo(u.date_joined)}</small>
        </span>
      ),
    },
    {
      key: "status",
      label: "Статус",
      filter: {
        kind: "select",
        options: [
          { value: "1", label: "активные" },
          { value: "0", label: "заблокированные" },
        ],
      },
      render: (u) => (
        <StatusToggle
          active={u.is_active}
          onLabel="активен"
          offLabel="заблокирован"
          offTone="red"
          title="Вход на сайт и в бота. Абонементы выключаются на странице «Абонементы»."
          confirmText={(next) =>
            `${next ? "Разблокировать" : "Заблокировать"} резидента ${u.username}?`
          }
          onToggle={(next) => setUserActive(u, next)}
        />
      ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (u) => (
        <RowDeleteButton
          label="Удалить резидента"
          onClick={() =>
            ask(deleteUserRequest(u)).then((ok) => {
              if (!ok) return;
              load();
              refresh();
            })
          }
        />
      ),
    },
  ];

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Резиденты</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          {overview ? `${overview.users} аккаунтов` : ""}
        </span>
        <div className="admin-title__actions">
          <Link className="btn btn--small" to="/manage/invites">
            + Создать приглашение
          </Link>
        </div>
      </div>

      {error && (
        <div className="msg msg--err" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(u) => u.id}
        selection={sel}
        onRowClick={(u) => navigate(`/manage/users/${u.id}`)}
        empty="Пользователей не найдено"
        sort={sort}
        onSort={(s) => {
          setSort(s);
          setPage(1);
        }}
        colFilters={colFilters}
        onColFilter={(k, v) => {
          setColFilter(k, v);
          setPage(1);
        }}
        filters={
          <>
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Поиск: логин, email, метка, Telegram ID…"
            />
            <FilterChips
              label="Быстрый фильтр"
              options={QUICK}
              value={quick}
              onChange={(v) => {
                setQuick(v);
                setPage(1);
              }}
            />
            {(hasColFilters || sort !== null) && (
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => {
                  clearColFilters();
                  setSort(null);
                  setPage(1);
                }}
              >
                ✕ Сбросить колонки
              </button>
            )}
          </>
        }
      />

      <UserBulkActions sel={sel} run={bulk.run} onDone={() => { load(); refresh(); }} />
      <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />
      {dialog}
      {bulk.dialog}
    </main>
  );
}

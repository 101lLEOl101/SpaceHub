
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  subscriptionsApi,
  type AdminSubscription,
  type SubUsage,
} from "../../api/manage/subscriptions";
import { plansApi, type AdminPlan } from "../../api/manage/plans";
import { zonesApi, type AdminZone } from "../../api/manage/zones";
import { useBulkDialog, useSelection } from "../../components/manage/Bulk";
import { SubscriptionBulkActions } from "../../components/manage/BulkActions";
import GrantDrawer from "../../components/manage/GrantDrawer";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import { RowDeleteButton, useConfirm } from "../../components/manage/ConfirmDialog";
import { deleteSubscriptionRequest } from "../../components/manage/deleteRequests";
import {
  Avatar,
  DataTable,
  ExpiresCell,
  FilterChips,
  Pagination,
  ProtocolBadge,
  SearchInput,
  StatusToggle,
  UserLabel,
  errText,
  fmtDuration,
  fmtDate,
  useTableControls,
  type Column,
  LiveBadge,
  useAutoRefresh,
} from "../../components/manage/ui";
import { useManageCounters } from "./ManageLayout";

const PAGE_SIZE = 25;

const FILTERS = [
  { value: "", label: "Все" },
  { value: "active", label: "Активные" },
  { value: "expiring", label: "Истекают ≤7 дн" },
  { value: "ownerless", label: "Без владельца" },
];

export default function Subscriptions() {
  const [rows, setRows] = useState<AdminSubscription[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const {
    sort,
    setSort,
    colFilters,
    setColFilter,
    clearColFilters,
    hasColFilters,
    ordering,
  } = useTableControls();
  const [usage, setUsage] = useState<SubUsage>({});
  const [grantOpen, setGrantOpen] = useState(false);
  const [openedId, setOpenedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { overview, refresh } = useManageCounters();
  const { ask, dialog } = useConfirm();
  const sel = useSelection<number>();
  const bulk = useBulkDialog();
  const [zones, setZones] = useState<AdminZone[]>([]);
  useEffect(() => {
    zonesApi.list().then(setZones).catch(() => {});
  }, []);

  const load = useCallback(() => {
    const params: Record<string, unknown> = { page, page_size: PAGE_SIZE };
    if (search.trim()) params.search = search.trim();
    if (filter) params[filter] = 1;

    if (colFilters.name?.trim()) params.name = colFilters.name.trim();
    if (colFilters.user?.trim()) params.user = colFilters.user.trim();
    if (colFilters.plan) params.plan = colFilters.plan;
    if (colFilters.protos) params.protocol = colFilters.protos;
    if (colFilters.status) params.status = colFilters.status;
    if (ordering) params.ordering = ordering;
    subscriptionsApi
      .listPaged(params)
      .then((r) => {
        setRows(r.results);
        setCount(r.count);

        const ids = r.results.map((s) => s.id);
        if (ids.length) {
          subscriptionsApi
            .usage(ids)
            .then((t) => setUsage((prev) => ({ ...prev, ...t })))
            .catch(() => {});
        }
      })
      .catch(() => setError("Не удалось загрузить абонемента"));
  }, [page, search, filter, colFilters, ordering]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);
  useAutoRefresh(load, { topics: ["subscriptions"] });

  const setSubActive = async (s: AdminSubscription, next: boolean) => {
    try {
      const upd = await subscriptionsApi.updateFields(s.id, { is_active: next });
      setRows((rs) => rs.map((r) => (r.id === s.id ? { ...r, is_active: upd.is_active } : r)));
      setError(null);
      refresh();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось изменить статус абонемента"));
    }
  };

  useEffect(() => {
    plansApi.list().then(setPlans).catch(() => {});
  }, []);

  const changed = () => {
    load();
    refresh();
  };

  const columns: Column<AdminSubscription>[] = [
    {
      key: "name",
      label: "Абонемент",
      sortKey: "name",
      filter: { kind: "text", placeholder: "имя…" },
      minWidth: 150,
      render: (s) => (
        <span className="two-line">
          <b>{s.name}</b>
          <small className="dim mono">
            №{s.id} · {fmtDate(s.created_at)}
          </small>
        </span>
      ),
    },
    {
      key: "user",
      label: "Резидент / приглашение",
      filter: { kind: "text", placeholder: "логин, метка…" },
      minWidth: 150,
      render: (s) => (
        <div className="owner-cell">
          {s.user ? (
            <>
            <Link
              className="user-cell"
              to={`/manage/users/${s.user.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              <Avatar name={s.user.username} size={24} />
              <span className="cell-link">{s.user.username}</span>
            </Link>
            <UserLabel label={s.user.admin_label} />
            </>
          ) : (
            <span className="dim">без владельца</span>
          )}
          {s.invite && (
            <Link
              className={`tag${s.user ? "" : " tag--yellow"}`}
              title={`приглашение ${s.invite.token.slice(0, 10)}… — открыть карточку`}
              to={`/manage/invites/${s.invite.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              {s.user ? "приглашение" : "ждёт регистрации"} ·{" "}
              {s.invite.recipient_label || `${s.invite.token.slice(0, 8)}…`}
            </Link>
          )}
        </div>
      ),
    },
    {
      key: "plan",
      label: "Тариф",
      filter: {
        kind: "select",
        options: plans.map((p) => ({ value: String(p.id), label: p.name })),
      },
      render: (s) =>
        s.plan ? <span className="tag tag--accent">{s.plan.name}</span> : <span className="dim">—</span>,
    },
    {
      key: "protos",
      label: "Способы входа",
      filter: {
        kind: "select",
        options: [
          { value: "mobile", label: "QR" },
          { value: "rfid", label: "RFID" },
        ],
      },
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
    {
      key: "usage",
      label: "Время",
      sortKey: "usage",
      className: "num mono",
      render: (s) => {
        const t = usage[String(s.id)];
        return t?.available ? fmtDuration(t.used_minutes) : "—";
      },
    },
    {
      key: "expires",
      label: "До",
      sortKey: "expires",
      render: (s) => <ExpiresCell iso={s.expires_at} />,
    },
    {
      key: "status",
      label: "Статус",
      filter: {
        kind: "select",
        options: [
          { value: "1", label: "активные" },
          { value: "0", label: "не активные" },
        ],
      },
      render: (s) => (
        <StatusToggle
          active={s.is_active}
          onLabel="активен"
          offLabel="выключен"
          title="Выключение = резидент DISABLED в СКУД; ключи и ссылка сохраняются."
          confirmText={(next) =>
            next
              ? `Включить абонемент «${s.name}»?`
              : `Выключить абонемент «${s.name}»? Проход будет закрыт до повторной активации.`
          }
          onToggle={(next) => setSubActive(s, next)}
        />
      ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (s) => (
        <RowDeleteButton
          label="Удалить абонемент"
          onClick={() =>
            ask(deleteSubscriptionRequest(s)).then((ok) => ok && changed())
          }
        />
      ),
    },
  ];

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Абонементы</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          {overview ? `${overview.subscriptions_active} активных из ${overview.subscriptions} · ` : ""}
          один срок действия для всех способов входа
        </span>
        <div className="admin-title__actions">
          <button type="button" className="btn btn--small" onClick={() => setGrantOpen(true)}>
            + Оформить абонемент
          </button>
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
        rowKey={(s) => s.id}
        selection={sel}
        onRowClick={(s) => setOpenedId(s.id)}
        empty="Абонементов не найдено"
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
              placeholder="Поиск: имя, резидент…"
            />
            <FilterChips
              label="Фильтр абонементов"
              options={FILTERS}
              value={filter}
              onChange={(v) => {
                setFilter(v);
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

      <SubscriptionBulkActions sel={sel} run={bulk.run} onDone={changed} zones={zones} />
      <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />

      <GrantDrawer
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        onGranted={changed}
      />
      <SubscriptionDrawer
        subId={openedId}
        onClose={() => setOpenedId(null)}
        onChanged={changed}
      />
      {dialog}
      {bulk.dialog}
    </main>
  );
}

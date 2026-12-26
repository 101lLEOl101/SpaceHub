
import { useCallback, useEffect, useState } from "react";
import {
  fetchAdminPasses,
  fetchAdminConfigDetail,
  updateAdminConfig,
  type AdminConfigRow,
  type AdminConfigDetail,
} from "../../api/manage/passes";
import { zonesApi, type AdminZone } from "../../api/manage/zones";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import { RowDeleteButton, TrashIcon, useConfirm } from "../../components/manage/ConfirmDialog";
import { deleteConfigRequest } from "../../components/manage/deleteRequests";
import { useBulkDialog, useSelection } from "../../components/manage/Bulk";
import { ConfigBulkActions, configKey } from "../../components/manage/BulkActions";
import { type PickedUser } from "../../components/manage/UserPicker";
import {
  PickControl,
  SubscriptionPickerModal,
} from "../../components/manage/PickerModal";
import {
  Avatar,
  DataTable,
  Dot,
  Drawer,
  Field,
  Pagination,
  ProtocolBadge,
  SearchInput,
  StatusToggle,
  Switch,
  UserLabel,
  errText,
  fmtDate,
  useTableControls,
  type Column,
  LiveBadge,
  useAutoRefresh,
} from "../../components/manage/ui";
import { Link } from "react-router-dom";

const PAGE_SIZE = 25;

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--small"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        })
      }
    >
      {copied ? "✓ Скопировано" : label}
    </button>
  );
}

export default function PassRegistry() {
  const [rows, setRows] = useState<AdminConfigRow[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [zones, setZones] = useState<AdminZone[]>([]);

  const [search, setSearch] = useState("");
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

  const [detail, setDetail] = useState<AdminConfigDetail | null>(null);
  const [qrShown, setQrShown] = useState(false);
  const [openedSubId, setOpenedSubId] = useState<number | null>(null);

  const [editUserName, setEditUserName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editActive, setEditActive] = useState(true);


  const [editSub, setEditSub] = useState<{
    id: number;
    name: string;
    user: PickedUser | null;
  } | null>(null);
  const [subPickerOpen, setSubPickerOpen] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const { ask, dialog } = useConfirm();
  const sel = useSelection<string>();
  const bulk = useBulkDialog();

  useEffect(() => {
    zonesApi.list().then(setZones).catch(() => {});
  }, []);

  const load = useCallback(() => {
    fetchAdminPasses({
      search: search.trim() || undefined,
      name: colFilters.cfg?.trim() || undefined,
      sub: colFilters.sub?.trim() || undefined,
      user: colFilters.user?.trim() || undefined,
      type: colFilters.proto || undefined,
      zone: colFilters.srv ? Number(colFilters.srv) : undefined,
      active: colFilters.status || undefined,
      ordering: ordering ?? undefined,
      page,
      page_size: PAGE_SIZE,
    })
      .then((r) => {
        setRows(r.results);
        setCount(r.count);
      })
      .catch(() => setError("Не удалось загрузить пропуска"));
  }, [search, colFilters, ordering, page]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);
  useAutoRefresh(load, { topics: ["passes"] });

  const setCfgActive = async (c: AdminConfigRow, next: boolean) => {
    try {
      const upd = await updateAdminConfig(c.type, c.id, { is_active: next });
      setRows((rs) =>
        rs.map((r) =>
          r.type === c.type && r.id === c.id ? { ...r, is_active: upd.is_active } : r,
        ),
      );
      setError(null);
    } catch (e: unknown) {
      setError(errText(e, "Не удалось изменить статус пропуска"));
    }
  };

  const resetPage = () => setPage(1);

  const hasFilters = hasColFilters || search !== "" || sort !== null;
  const resetFilters = () => {
    setSearch("");
    clearColFilters();
    setSort(null);
    resetPage();
  };

  const openConfig = (row: AdminConfigRow) => {
    setQrShown(false);
    fetchAdminConfigDetail(row.type, row.id)
      .then((d) => {
        setDetail(d);
        setEditUserName(d.user_name);
        setEditDescription(d.description ?? "");
        setEditActive(d.is_active);

        setEditSub(
          d.subscription
            ? {
                ...d.subscription,
                user:
                  d.user_id != null && d.user
                    ? { id: d.user_id, username: d.user }
                    : null,
              }
            : null,
        );
      })
      .catch(() => setError("Не удалось загрузить пропуск"));
  };

  const saveConfig = async () => {
    if (!detail) return;
    setSavingCfg(true);
    try {
      await updateAdminConfig(detail.type, detail.id, {
        user_name: editUserName,
        description: editDescription,
        is_active: editActive,
        subscription: editSub?.id ?? null,
      });
      setDetail(null);
      load();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось сохранить пропуск"));
    } finally {
      setSavingCfg(false);
    }
  };

  const columns: Column<AdminConfigRow>[] = [
    {
      key: "cfg",
      label: "Пропуск",
      sortKey: "name",
      filter: { kind: "text", placeholder: "имя…" },
      minWidth: 150,
      render: (c) => {
        const main = c.admin_name || c.user_name || `cfg_${c.id}`;
        return (
          <span className="two-line">
            <b className="mono">{main}</b>
            {c.user_name && c.user_name !== main && (
              <small className="dim">видит резидент: {c.user_name}</small>
            )}
          </span>
        );
      },
    },
    {
      key: "user",
      label: "Резидент",
      sortKey: "user",
      filter: { kind: "text", placeholder: "логин, метка…" },
      minWidth: 140,
      render: (c) =>
        c.user && c.user_id != null ? (
          <Link
            className="user-cell"
            to={`/manage/users/${c.user_id}`}
            onClick={(e) => e.stopPropagation()}
          >
            <Avatar name={c.user} size={20} />
            <span className="cell-link">{c.user}</span>
            <UserLabel label={c.user_label} />
          </Link>
        ) : (
          <span className="pb pb--empty">ничейный</span>
        ),
    },
    {
      key: "sub",
      label: "Абонемент",
      sortKey: "sub",
      filter: { kind: "text", placeholder: "абонемент…" },
      minWidth: 140,
      render: (c) =>
        c.subscription ? (
          <button
            type="button"
            className="cell-link"
            title="Открыть карточку абонемента"
            onClick={(e) => {
              e.stopPropagation();
              setOpenedSubId(c.subscription!.id);
            }}
          >
            {c.subscription.name}
          </button>
        ) : (
          <span className="dim">без абонемента</span>
        ),
    },
    {
      key: "proto",
      label: "Способ входа",
      filter: {
        kind: "select",
        options: [
          { value: "mobile", label: "QR" },
          { value: "rfid", label: "RFID" },
        ],
      },
      render: (c) => <ProtocolBadge protocol={c.type} />,
    },
    {
      key: "srv",
      label: "Группа / филиал",
      filter: {
        kind: "select",
        options: zones.map((s) => ({ value: String(s.id), label: s.name })),
      },
      minWidth: 130,
      render: (c) =>
        c.zones.length ? (
          <span className="srv-chips">
            {c.zones.map((n) => (
              <span key={n} className="srv-chip">
                {n}
              </span>
            ))}
          </span>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      key: "created",
      label: "Создан",
      className: "dim",
      sortKey: "created",
      render: (c) => fmtDate(c.created_at),
    },
    {
      key: "status",
      label: "Статус",
      filter: {
        kind: "select",
        options: [
          { value: "1", label: "активные" },
          { value: "0", label: "выключенные" },
        ],
      },
      render: (c) => (
        <StatusToggle
          active={c.is_active}
          onLabel="активен"
          offLabel="выключен"
          title={
            c.type === "mobile"
              ? "Контроллер перестанет принимать этот пропуск. Его можно включить снова."
              : "Заблокировать RFID-карту."
          }
          confirmText={(next) =>
            next
              ? `Включить пропуск ${c.admin_name}?`
              : `Выключить пропуск ${c.admin_name}? Этот пропуск у владельца перестанет работать.`
          }
          onToggle={(next) => setCfgActive(c, next)}
        />
      ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (c) => (
        <RowDeleteButton
          label="Удалить пропуск"
          onClick={() => ask(deleteConfigRequest(c)).then((ok) => ok && load())}
        />
      ),
    },
  ];

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Пропуска · техническое обслуживание</h2>
        <LiveBadge />
        <span className="admin-title__hint">
          {count} всего · учёт мобильных пропусков и RFID-карт
        </span>
      </div>

      <div className="msg msg--info" style={{ marginBottom: 14 }}>
        Обычная выдача идёт через <Link to="/manage/subscriptions">Абонементы</Link>.
        Этот раздел — для отладки; клик по строке открывает карточку пропуска.
      </div>

      {error && (
        <div className="msg msg--err" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(c) => configKey(c.type, c.id)}
        selection={sel}
        onRowClick={openConfig}
        empty="Пропусков не найдено"
        sort={sort}
        onSort={(s) => {
          setSort(s);
          resetPage();
        }}
        colFilters={colFilters}
        onColFilter={(k, v) => {
          setColFilter(k, v);
          resetPage();
        }}
        filters={
          <>
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                resetPage();
              }}
              placeholder="Поиск: имя, абонемент, резидент…"
            />
            {hasFilters && (
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={resetFilters}
              >
                ✕ Сбросить всё
              </button>
            )}
          </>
        }
      />

      <ConfigBulkActions sel={sel} run={bulk.run} onDone={load} />
      <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />


      <Drawer
        open={detail !== null}
        title={
          detail && (
            <>
              <span className="mono" style={{ fontSize: 14 }}>
                {detail.admin_name || detail.user_name}
              </span>{" "}
              <ProtocolBadge protocol={detail.type} />
            </>
          )
        }
        onClose={() => setDetail(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={savingCfg || !detail}
              onClick={saveConfig}
            >
              {savingCfg ? "Сохраняем…" : "Сохранить"}
            </button>
            {detail?.subscription && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setOpenedSubId(detail.subscription!.id);
                  setDetail(null);
                }}
              >
                Открыть абонемент «{detail.subscription.name}» →
              </button>
            )}
            <button
              type="button"
              className="btn btn--danger-ghost"
              disabled={savingCfg || !detail}
              onClick={() =>
                detail &&
                ask(deleteConfigRequest(detail)).then((ok) => {
                  if (!ok) return;
                  setDetail(null);
                  load();
                })
              }
            >
              <TrashIcon />
              Удалить
            </button>
          </>
        }
      >
        {detail && (
          <>
            <details className="acc" open>
              <summary>
                Пропуск <span className="acc__meta">выдача</span>
              </summary>
              <div className="acc__body">
                {detail.type === "mobile" ? (
                  detail.entry_code ? (
                    <>
                      <Field label="Код мобильного пропуска" wide style={{ marginBottom: 12 }}>
                        {(id) => (
                          <input
                            id={id}
                            className="input mono"
                            type="text"
                            readOnly
                            value={detail.entry_code ?? ""}
                          />
                        )}
                      </Field>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => setQrShown((v) => !v)}
                        >
                          {qrShown ? "Скрыть QR" : "Показать QR"}
                        </button>
                        <CopyBtn
                          text={detail.entry_code}
                          label="Копировать код"
                        />
                      </div>
                    </>
                  ) : (
                    <span className="field__hint">Пропуск отключён.</span>
                  )
                ) : (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    Номер карты · {detail.card_number || "Не назначена"}
                  </div>
                )}
                {qrShown && detail.qr_code && (
                  <img
                    src={detail.qr_code}
                    alt="QR"
                    style={{
                      display: "block",
                      width: "100%",
                      maxWidth: 220,
                      margin: "12px auto 0",
                      borderRadius: "var(--radius)",
                      background: "#fff",
                      padding: 8,
                    }}
                  />
                )}
              </div>
            </details>

            <details className="acc" open>
              <summary>Идентификация</summary>
              <div className="acc__body">
                <div className="form-grid form-grid--two">
                  <Field label="admin_name (панель, не редактируется)">
                    {(id) => (
                      <input id={id} className="input mono" type="text" value={detail.admin_name} disabled />
                    )}
                  </Field>
                  <Field label="user_name (видит резидент)">
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="text"
                        value={editUserName}
                        onChange={(e) => setEditUserName(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Владелец (из абонемента, не редактируется)">
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="text"
                        value={
                          editSub
                            ? editSub.user?.username ?? "— без владельца абонемент"
                            : "— без абонемента"
                        }
                        disabled
                      />
                    )}
                  </Field>
                  <Field label="Абонемент" wide group>
                    {() => <>
                      <PickControl
                        display={
                          editSub ? `${editSub.name} · sub_${editSub.id}` : null
                        }
                        emptyLabel="— без абонемента"
                        onOpen={() => setSubPickerOpen(true)}
                        onClear={editSub ? () => setEditSub(null) : undefined}
                      />
                      <span className="field__hint">
                        Владелец пропуска — владелец абонемента. Чтобы передать
                        пропуск другому резиденту, выберите его абонемент; без абонемента
                        пропуск ничейный и резиденту не виден.
                      </span>
                    </>}
                  </Field>
                  <Field label="Описание (для админа)" wide>
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Группа / филиал" wide>
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="text"
                        value={
                          detail.type === "mobile"
                            ? detail.zone_names?.join(" · ") || "—"
                            : detail.zone_name ?? "—"
                        }
                        disabled
                      />
                    )}
                  </Field>
                </div>
                <div style={{ marginTop: 12 }}>
                  <Switch checked={editActive} onChange={setEditActive}>
                    Пропуск активен
                  </Switch>
                  <small className="dim" style={{ display: "block", marginTop: 4 }}>
                    Если выключить пропуск, контроллер перестанет его принимать.
                  </small>
                </div>
              </div>
            </details>

            <details className="acc">
              <summary>Служебное</summary>
              <div className="acc__body">
                <div className="form-grid form-grid--two">
                  <Field label="Источник">
                    {(id) => (
                      <input id={id} className="input mono" type="text" value={detail.source} disabled />
                    )}
                  </Field>
                  <Field label="Последний sync">
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="text"
                        value={detail.last_synced_at ? fmtDate(detail.last_synced_at) : "—"}
                        disabled
                      />
                    )}
                  </Field>
                  <Field label="Создан">
                    {(id) => (
                      <input id={id} className="input" type="text" value={fmtDate(detail.created_at)} disabled />
                    )}
                  </Field>
                </div>
              </div>
            </details>
          </>
        )}
      </Drawer>


      <SubscriptionPickerModal
        open={subPickerOpen}
        onClose={() => setSubPickerOpen(false)}
        onPick={(s) => {

          setEditSub({
            id: s.id,
            name: s.name,
            user: s.user ? { id: s.user.id, username: s.user.username } : null,
          });
        }}
      />

      <SubscriptionDrawer
        subId={openedSubId}
        onClose={() => setOpenedSubId(null)}
        onChanged={load}
      />
      {dialog}
      {bulk.dialog}
    </main>
  );
}

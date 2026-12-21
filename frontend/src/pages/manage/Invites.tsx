
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  invitesApi,
  inviteUrl,
  type AdminInvite,
  type AdminInviteCreated,
} from "../../api/manage/invites";
import { plansApi, type AdminPlan } from "../../api/manage/plans";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import {
  DataTable,
  Field,
  Pagination,
  SearchInput,
  Switch,
  errText,
  fmtDate,
  useTableControls,
  type Column,
} from "../../components/manage/ui";
import { Select } from "../../components/manage/Select";
import { TrashIcon } from "../../components/manage/ConfirmDialog";
import { useManageCounters } from "./ManageLayout";
import { useBulkDialog, useSelection } from "../../components/manage/Bulk";
import { InviteBulkActions } from "../../components/manage/BulkActions";

const PAGE_SIZE = 25;

function CopyRow({ value, hint }: { value: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field">
      <button
        type="button"
        className="invite-link"
        onClick={() =>
          navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          })
        }
      >
        <code>{value}</code>
        <span>{copied ? "✓ скопировано" : "копировать"}</span>
      </button>
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  );
}

export default function Invites() {
  const [rows, setRows] = useState<AdminInvite[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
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
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState(1);
  const [withPlan, setWithPlan] = useState(true);
  const [planId, setPlanId] = useState<number | null>(null);
  const [expPreset, setExpPreset] = useState("");
  const [saving, setSaving] = useState(false);
  const [drawerErr, setDrawerErr] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminInviteCreated | null>(null);

  const [openedSubId, setOpenedSubId] = useState<number | null>(null);
  const { refresh } = useManageCounters();
  const navigate = useNavigate();


  const [searchParams] = useSearchParams();
  useEffect(() => {
    const t = searchParams.get("token");
    if (t) setColFilter("token", t);

  }, []);

  const load = useCallback(() => {
    const params: Record<string, unknown> = { page, page_size: PAGE_SIZE };
    if (search.trim()) params.search = search.trim();
    if (colFilters.token?.trim()) params.token = colFilters.token.trim();
    if (colFilters.label?.trim()) params.label = colFilters.label.trim();
    if (colFilters.status) params.status = colFilters.status;
    if (ordering) params.ordering = ordering;
    invitesApi
      .listPaged(params)
      .then((r) => {
        setRows(r.results);
        setCount(r.count);
      })
      .catch(() => setMsg({ kind: "err", text: "Не удалось загрузить приглашения" }));
  }, [page, search, colFilters, ordering]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    plansApi
      .list()
      .then((ps) => {
        const active = ps.filter((p) => p.is_active);
        setPlans(active);
        setPlanId((cur) => cur ?? active[0]?.id ?? null);
      })
      .catch(() => {});
  }, []);

  const expiresIso = (): string | null => {
    if (!expPreset) return null;
    const d = new Date();
    if (expPreset === "1m") d.setMonth(d.getMonth() + 1);
    if (expPreset === "1y") d.setFullYear(d.getFullYear() + 1);
    return d.toISOString();
  };

  const create = async () => {
    setSaving(true);
    setDrawerErr(null);
    try {
      const res = await invitesApi.createWithPlan({
        recipient_label: label.trim(),
        max_uses: maxUses,
        plan: withPlan ? planId : null,
        expires_at: withPlan ? expiresIso() : null,
      });
      setCreated(res);
      load();
      refresh();
    } catch (e: unknown) {

      setDrawerErr(errText(e, "Не удалось создать приглашение"));
    } finally {
      setSaving(false);
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setCreated(null);
    setDrawerErr(null);
    setLabel("");
    setMaxUses(1);
  };

  const deactivate = async (inv: AdminInvite) => {
    if (!window.confirm(`Отозвать приглашение ${inv.token.slice(0, 8)}…?`)) return;
    try {
      await invitesApi.update(inv.id, { is_active: false });
      load();
      refresh();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось отозвать") });
    }
  };

  const removeInvite = async (inv: AdminInvite) => {
    if (!window.confirm("Удалить приглашение безвозвратно?")) return;
    try {
      await invitesApi.remove(inv.id);
      load();
      refresh();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось удалить") });
    }
  };

  const sel = useSelection<number>();
  const bulk = useBulkDialog();


  const seen = useRef(new Map<number, AdminInvite>());
  useEffect(() => {
    for (const r of rows) seen.current.set(r.id, r);
  }, [rows]);
  const copySelected = () => {
    const links = [...sel.selected]
      .map((id) => seen.current.get(id))
      .filter((i): i is AdminInvite => Boolean(i))
      .map((i) => (i.recipient_label ? `${i.recipient_label}: ${inviteUrl(i.token)}` : inviteUrl(i.token)));
    navigator.clipboard.writeText(links.join("\n")).then(() =>
      setMsg({ kind: "ok", text: `Скопировано ссылок: ${links.length}` }),
    );
  };

  const copyLink = (inv: AdminInvite) => {
    navigator.clipboard.writeText(inviteUrl(inv.token)).then(() =>
      setMsg({ kind: "ok", text: "Ссылка-приглашение скопирована" }),
    );
  };

  const columns: Column<AdminInvite>[] = [
    {
      key: "token",
      label: "Код",
      className: "mono",
      filter: { kind: "text", placeholder: "код…" },
      render: (i) => i.token.slice(0, 10) + "…",
    },
    {
      key: "label",
      label: "Для кого",
      filter: { kind: "text", placeholder: "комментарий…" },
      minWidth: 130,
      render: (i) =>
        i.recipient_label || <span className="dim">без комментария</span>,
    },
    {
      key: "sub",
      label: "Абонемент при регистрации",
      render: (i) =>
        i.subscriptions.length ? (
          <>
            {i.subscriptions.map((s) => (
              <span key={s.id} style={{ marginRight: 8, whiteSpace: "nowrap" }}>
                <button
                  type="button"
                  className="tag tag--accent"
                  style={{ cursor: "pointer" }}
                  title="Открыть карточку абонемента"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenedSubId(s.id);
                  }}
                >
                  {s.name} ↗
                </button>
                {s.plan && (
                  <span className="dim" style={{ fontSize: "12px", marginLeft: 4 }}>
                    {s.plan}
                  </span>
                )}
              </span>
            ))}
          </>
        ) : (
          <span className="tag">без абонемента</span>
        ),
    },
    {
      key: "uses",
      label: "Использован",
      className: "dim",
      sortKey: "uses",
      render: (i) => (
        <>
          {i.times_used}/{i.max_uses === 0 ? "∞" : i.max_uses}
          {i.used_by.map((u, idx) => (
            <span key={u.id}>
              {idx === 0 ? " · " : ", "}
              <Link
                className="cell-link"
                to={`/manage/users/${u.id}`}
                onClick={(e) => e.stopPropagation()}
              >
                {u.username}
              </Link>
            </span>
          ))}
        </>
      ),
    },
    {
      key: "status",
      label: "Статус",
      filter: {
        kind: "select",
        options: [
          { value: "open", label: "открыт" },
          { value: "used", label: "использован" },
          { value: "revoked", label: "отозван" },
        ],
      },
      render: (i) =>
        i.is_usable ? (
          <span className="tag tag--yellow">открыт</span>
        ) : i.times_used > 0 ? (
          <>
            <span className="tag tag--green">использован</span>{" "}
            <span className="dim">{fmtDate(i.created_at)}</span>
          </>
        ) : (
          <span className="tag tag--red">отозван</span>
        ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (i) => (
        <>
          <button
            type="button"
            className="icon-btn"
            title="Копировать ссылку"
            aria-label="Копировать ссылку"
            onClick={(e) => {
              e.stopPropagation();
              copyLink(i);
            }}
          >
            ⧉
          </button>
          {i.is_usable ? (
            <button
              type="button"
              className="icon-btn icon-btn--danger"
              title="Отозвать"
              aria-label="Отозвать"
              onClick={(e) => {
                e.stopPropagation();
                deactivate(i);
              }}
            >
              ✕
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn icon-btn--danger"
              title="Удалить"
              aria-label="Удалить"
              onClick={(e) => {
                e.stopPropagation();
                removeInvite(i);
              }}
            >
              <TrashIcon />
            </button>
          )}
        </>
      ),
    },
  ];

  const chosenPlan = plans.find((p) => p.id === planId) ?? null;

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Приглашения</h2>
        <span className="admin-title__hint">
          регистрация по ссылке — абонемент закрепляется за резидентом
        </span>
        <div className="admin-title__actions">
          <button
            type="button"
            className="btn btn--small"
            onClick={() => setDrawerOpen(true)}
          >
            + Новое приглашение
          </button>
        </div>
      </div>

      {msg && (
        <div className={`msg msg--${msg.kind}`} style={{ marginBottom: 14 }}>
          {msg.text}
        </div>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(i) => i.id}
        selection={sel}
        onRowClick={(i) => navigate(`/manage/invites/${i.id}`)}
        empty="Приглашений не найдено"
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
              placeholder="Поиск по коду или комментарию…"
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

      <InviteBulkActions sel={sel} run={bulk.run} onCopy={copySelected}
        onDone={() => { load(); refresh(); }} />
      {bulk.dialog}
      <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />


      {drawerOpen && (
        <>
          <div className="drawer-scrim drawer-scrim--open" onClick={closeDrawer} />
          <aside
            className="drawer drawer--open"
            role="dialog"
            aria-modal="true"
            aria-label="Новое приглашение"
          >
            <div className="drawer__head">
              <h3>Новое приглашение</h3>
              <button
                type="button"
                className="btn btn--ghost btn--small drawer__close"
                onClick={closeDrawer}
              >
                Закрыть
              </button>
            </div>
            <div className="drawer__body">
              {drawerErr && <div className="msg msg--err">{drawerErr}</div>}
              {!created ? (
                <div className="form-grid form-grid--one">
                  <Field label="Ник для админа (не обязательно, но рекомендуется)">
                    {(id) => <>
                      <input
                        id={id}
                        className="input"
                        type="text"
                        placeholder="Кому отправите приглашение"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                      />
                      <span className="field__hint">
                        Пусто — сгенерируется случайный ник (напр. brave-fox-42).
                      </span>
                    </>}
                  </Field>
                  <Field label="Макс. использований (0 — безлимит)">
                    {(id) => (
                      <input
                        id={id}
                        className="input"
                        type="number"
                        min={0}
                        value={maxUses}
                        onChange={(e) => setMaxUses(Number(e.target.value))}
                      />
                    )}
                  </Field>

                  <Switch checked={withPlan} onChange={setWithPlan}>
                    Сразу выдать абонемент при регистрации
                  </Switch>

                  {withPlan && (
                    <>
                      <Field label="Тариф абонемента" group>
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
                        {chosenPlan && (
                          <span className="field__hint">
                            Провижинит все способы входа тарифа разом (без владельца абонемент,
                            привяжется при регистрации).
                          </span>
                        )}
                        </>}
                      </Field>
                      <Field label="Срок абонемента">
                        {(id) => (
                          <Select
                            id={id}
                            value={expPreset}
                            onChange={setExpPreset}
                            options={[
                              { value: "", label: "Бессрочно" },
                              { value: "1m", label: "1 месяц" },
                              { value: "1y", label: "1 год" },
                            ]}
                          />
                        )}
                      </Field>
                    </>
                  )}
                </div>
              ) : (
                <div className="form-grid form-grid--one">
                  <div className="msg msg--ok">
                    Приглашение создано для «{created.recipient_label}»
                    {created.created_subscription ? " — абонемент выдан" : ""}.
                  </div>
                  <div className="divider">после создания</div>
                  <Field label="Ссылка-приглашение" group>
                    {() => (
                      <CopyRow
                        value={inviteUrl(created.token)}
                        hint="Резидент сам придумает логин и пароль, абонемент появится у него автоматически."
                      />
                    )}
                  </Field>
                  {created.created_subscription && (
                    <div className="field__hint">
                      Пропуска после регистрации · QR × {created.created_subscription.mobile_count}
                      {" · "}RFID × {created.created_subscription.card_count}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="drawer__foot">
              {!created ? (
                <button
                  type="button"
                  className="btn"
                  disabled={saving || (withPlan && !planId)}
                  onClick={create}
                >
                  {saving ? "Создаём…" : "Создать приглашение"}
                </button>
              ) : (
                <button type="button" className="btn" onClick={closeDrawer}>
                  Готово
                </button>
              )}
            </div>
          </aside>
        </>
      )}


      <SubscriptionDrawer
        subId={openedSubId}
        onClose={() => setOpenedSubId(null)}
        onChanged={() => {
          load();
          refresh();
        }}
      />
    </main>
  );
}

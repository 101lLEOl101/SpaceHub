
import { useCallback, useEffect, useState } from "react";
import {
  zonesApi,
  protocolOf,
  type AdminZone,
  type PanelType,
} from "../../api/manage/zones";
import {
  DataTable,
  Dot,
  Drawer,
  Field,
  ProtocolBadge,
  SearchInput,
  Switch,
  errText,
  useTableControls,
  type Column,
} from "../../components/manage/ui";
import { RowDeleteButton, TrashIcon, useConfirm } from "../../components/manage/ConfirmDialog";
import { deleteGroupRequest } from "../../components/manage/deleteRequests";
import { useManageCounters } from "./ManageLayout";

const EMPTY_FORM = {
  name: "",
  site: "",
  description: "",
  panel_type: "acs" as PanelType,
  external_code: "",
  is_active: true,
};

export default function Groups() {
  const [zones, setZones] = useState<AdminZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selected, setSelected] = useState<AdminZone | null>(null);
  const [edit, setEdit] = useState(EMPTY_FORM);
  const [addOpen, setAddOpen] = useState(false);
  const [add, setAdd] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");
  const {
    sort,
    setSort,
    colFilters,
    setColFilter,
    clearColFilters,
    hasColFilters,
  } = useTableControls();
  const { refresh } = useManageCounters();
  const { ask, dialog } = useConfirm();

  const load = useCallback(() => {
    zonesApi
      .list()
      .then(setZones)
      .catch(() => setMsg({ kind: "err", text: "Не удалось загрузить группы доступа" }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const openZone = (s: AdminZone) => {
    setSelected(s);
    setEdit({
      name: s.name,
      site: s.site,
      description: s.description,
      panel_type: s.panel_type,
      external_code: s.external_code,
      is_active: s.is_active,
    });
  };

  const saveSelected = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await zonesApi.update(selected.id, {
        name: edit.name,
        site: edit.site,
        external_code: edit.external_code,
        description: edit.description,
        is_active: edit.is_active,
      });
      setSelected(null);
      load();
      refresh();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось сохранить") });
    } finally {
      setSaving(false);
    }
  };

  const createZone = async () => {
    setSaving(true);
    try {
      await zonesApi.create(add);
      setAddOpen(false);
      setAdd(EMPTY_FORM);
      load();
      refresh();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось добавить") });
    } finally {
      setSaving(false);
    }
  };

  const q = search.trim().toLowerCase();
  const tagQ = (colFilters.tag ?? "").trim().toLowerCase();
  const nameQ = (colFilters.name ?? "").trim().toLowerCase();
  const visible = zones.filter(
    (s) =>
      (!q ||
        `${s.name} ${s.site} ${s.external_code} ${s.description}`
          .toLowerCase()
          .includes(q)) &&
      (!nameQ || s.name.toLowerCase().includes(nameQ)) &&
      (!colFilters.panel || s.panel_type === colFilters.panel) &&
      (!tagQ || `${s.external_code} ${s.site}`.toLowerCase().includes(tagQ)) &&
      (!colFilters.status || s.is_active === (colFilters.status === "1")),
  );
  if (sort) {
    const dir = sort.dir === "asc" ? 1 : -1;
    visible.sort((a, b) =>
      sort.key === "subs"
        ? dir * (a.subscription_count - b.subscription_count)
        : dir * a.name.localeCompare(b.name, "ru"),
    );
  }

  const askDelete = (srv: AdminZone) =>
    ask(deleteGroupRequest(srv)).then((ok) => {
      if (!ok) return;
      setSelected(null);
      load();
      refresh();
    });

  const columns: Column<AdminZone>[] = [
    {
      key: "name",
      label: "Группа",
      sortKey: "name",
      filter: { kind: "text", placeholder: "название…" },
      minWidth: 130,
      render: (s) => <b>{s.name}</b>,
    },
    {
      key: "panel",
      label: "Тип панели",
      filter: {
        kind: "select",
        options: [
          { value: "acs", label: "СКУД" },
          { value: "carddesk", label: "Карты" },
          { value: "manual", label: "Вручную" },
        ],
      },
      render: (s) => <span className="mono">{s.panel_type === "acs" ? "СКУД" : s.panel_type === "carddesk" ? "Карты" : "Вручную"}</span>,
    },
    {
      key: "tag",
      label: "Код / филиал",
      filter: { kind: "text", placeholder: "код, филиал…" },
      minWidth: 140,
      render: (s) => (
        <span className="mono dim">{s.external_code || s.site}</span>
      ),
    },
    {
      key: "proto",
      label: "Способ входа",
      render: (s) => <ProtocolBadge protocol={protocolOf(s.panel_type)} />,
    },
    {
      key: "subs",
      label: "Абонементов",
      className: "num mono",
      sortKey: "subs",
      render: (s) => s.subscription_count,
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
      render: (s) => (
        <>
          <Dot color={s.is_active ? "green" : "gray"} />{" "}
          {s.is_active ? "активна" : "выключена"}
        </>
      ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (s) => (
        <RowDeleteButton label="Удалить группу из SpaceHub" onClick={() => askDelete(s)} />
      ),
    },
  ];

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Группы доступа</h2>
        <span className="admin-title__hint">филиалы и способы входа</span>
        <div className="admin-title__actions">
          <button
            type="button"
            className="btn btn--small"
            onClick={() => setAddOpen(true)}
          >
            + Добавить вручную
          </button>
        </div>
      </div>

      <div className="msg msg--info" style={{ marginBottom: 14 }}>
        Выберите филиал и способ входа для каждой группы. В один тариф можно включить несколько групп.
      </div>

      {msg && (
        <div className={`msg msg--${msg.kind}`} style={{ marginBottom: 14 }}>
          {msg.text}
        </div>
      )}

      {!loading && (
        <DataTable
          columns={columns}
          rows={visible}
          rowKey={(s) => s.id}
          onRowClick={openZone}
          empty={
            zones.length
              ? "Ничего не найдено по фильтрам"
              : "Групп нет — запустите Sync или добавьте вручную"
          }
          sort={sort}
          onSort={setSort}
          colFilters={colFilters}
          onColFilter={setColFilter}
          filters={
            <>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Поиск: название, филиал, код, описание…"
              />
              {(hasColFilters || sort !== null) && (
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => {
                    clearColFilters();
                    setSort(null);
                  }}
                >
                  ✕ Сбросить колонки
                </button>
              )}
            </>
          }
        />
      )}

      <p className="section__hint" style={{ marginTop: 12 }}>
        Счётчик показывает число абонементов с доступом к группе.
      </p>


      <Drawer
        open={selected !== null}
        title={
          selected && (
            <>
              {selected.name}{" "}
              <ProtocolBadge protocol={protocolOf(selected.panel_type)} />
            </>
          )
        }
        onClose={() => setSelected(null)}
        footer={
          <>
            <button type="button" className="btn" disabled={saving} onClick={saveSelected}>
              Сохранить
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setSelected(null)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="btn btn--danger-ghost"
              disabled={saving || !selected}
              onClick={() => selected && askDelete(selected)}
            >
              <TrashIcon />
              Удалить
            </button>
          </>
        }
      >
        <div className="msg msg--info">
          Код группы связывает пропуска с контроллером. Изменение кода затронет сверку с системой доступа.
        </div>
        <div className="form-grid form-grid--one">
          <Field label="Название группы">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Тип панели (фиксирован)">
            {(id) => (
              <input id={id} className="input mono" type="text" value={edit.panel_type} disabled />
            )}
          </Field>
          <Field label="Филиал">
            {(id) => (
              <input
                id={id}
                className="input mono"
                type="text"
                value={edit.site}
                onChange={(e) => setEdit({ ...edit, site: e.target.value })}
              />
            )}
          </Field>
          <Field label="Код группы СКУД">
            {(id) => (
              <input
                id={id}
                className="input mono"
                type="text"
                value={edit.external_code}
                onChange={(e) => setEdit({ ...edit, external_code: e.target.value })}
              />
            )}
          </Field>
          <Field label="Описание">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                placeholder="для админа"
                value={edit.description}
                onChange={(e) => setEdit({ ...edit, description: e.target.value })}
              />
            )}
          </Field>
          <Switch
            checked={edit.is_active}
            onChange={(v) => setEdit({ ...edit, is_active: v })}
          >
            Активен (доступен для тарифов)
          </Switch>
        </div>
      </Drawer>


      <Drawer
        open={addOpen}
        title="Добавить вручную"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={saving || !add.name || !add.site}
              onClick={createZone}
            >
              Добавить
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setAddOpen(false)}
            >
              Отмена
            </button>
          </>
        }
      >
        <div className="msg msg--info">
          Для мобильного пропуска укажите уникальный код группы в системе контроля доступа.
        </div>
        <div className="form-grid form-grid--one">
          <Field label="Тип панели" group>
            {() => (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {(["acs", "carddesk"] as PanelType[]).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    className={`chip${add.panel_type === pt ? " chip--active" : ""}`}
                    onClick={() => setAdd({ ...add, panel_type: pt })}
                  >
                    {pt === "acs" ? "Мобильный QR" : "Карта RFID"}
                  </button>
                ))}
              </div>
            )}
          </Field>
          <Field label="Название">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                placeholder="Атриум · рабочий зал"
                value={add.name}
                onChange={(e) => setAdd({ ...add, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Филиал">
            {(id) => (
              <input
                id={id}
                className="input mono"
                type="text"
                placeholder="Атриум"
                value={add.site}
                onChange={(e) => setAdd({ ...add, site: e.target.value })}
              />
            )}
          </Field>
          <Field label="Код группы СКУД">
            {(id) => (
              <input
                id={id}
                className="input mono"
                type="text"
                value={add.external_code}
                onChange={(e) => setAdd({ ...add, external_code: e.target.value })}
              />
            )}
          </Field>
          <Switch
            checked={add.is_active}
            onChange={(v) => setAdd({ ...add, is_active: v })}
          >
            Активен
          </Switch>
        </div>
      </Drawer>
      {dialog}
    </main>
  );
}

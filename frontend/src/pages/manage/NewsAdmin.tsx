
import { useCallback, useEffect, useState } from "react";
import { newsApi, type AdminNews } from "../../api/manage/news";
import {
  DataTable,
  Drawer,
  Field,
  Switch,
  errText,
  fmtDate,
  useTableControls,
  type Column,
} from "../../components/manage/ui";
import { TrashIcon } from "../../components/manage/ConfirmDialog";
import { useBulkDialog, useSelection } from "../../components/manage/Bulk";
import { NewsBulkActions } from "../../components/manage/BulkActions";

const EMPTY = {
  title: "",
  slug: "",
  content: "",
  is_published: true,
};

export default function NewsAdmin() {
  const [rows, setRows] = useState<AdminNews[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [editing, setEditing] = useState<AdminNews | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [drawerErr, setDrawerErr] = useState<string | null>(null);

  const { sort, setSort, colFilters, setColFilter } = useTableControls();

  const sel = useSelection<number>();
  const bulk = useBulkDialog();

  const load = useCallback(() => {
    newsApi
      .list()
      .then(setRows)
      .catch(() => setMsg({ kind: "err", text: "Не удалось загрузить новости" }));
  }, []);

  useEffect(load, [load]);

  const openCreate = () => {
    setForm({ ...EMPTY });
    setCoverFile(null);
    setDrawerErr(null);
    setCreating(true);
    setEditing(null);
  };

  const openEdit = (n: AdminNews) => {
    setForm({
      title: n.title,
      slug: n.slug,
      content: n.content,
      is_published: n.is_published,
    });
    setCoverFile(null);
    setDrawerErr(null);
    setEditing(n);
    setCreating(false);
  };

  const close = () => {
    setEditing(null);
    setCreating(false);
  };

  const save = async () => {
    setSaving(true);
    setDrawerErr(null);
    try {
      const payload = { ...form, cover_file: coverFile };
      if (creating) {
        await newsApi.createForm(payload);
      } else if (editing) {
        await newsApi.updateForm(editing.id, payload);
      }
      close();
      load();
    } catch (e: unknown) {
      setDrawerErr(errText(e, "Не удалось сохранить"));
    } finally {
      setSaving(false);
    }
  };

  const togglePublished = async (n: AdminNews) => {
    try {
      await newsApi.update(n.id, { is_published: !n.is_published });
      load();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось изменить статус") });
    }
  };

  const remove = async (n: AdminNews) => {
    if (!window.confirm(`Удалить новость «${n.title}»?`)) return;
    try {
      await newsApi.remove(n.id);
      load();
    } catch (e: unknown) {
      setMsg({ kind: "err", text: errText(e, "Не удалось удалить") });
    }
  };

  const columns: Column<AdminNews>[] = [
    {
      key: "title",
      label: "Заголовок",
      sortKey: "title",
      filter: { kind: "text", placeholder: "заголовок…" },
      minWidth: 170,
      render: (n) => <b>{n.title}</b>,
    },
    {
      key: "slug",
      label: "Slug",
      className: "mono dim",
      filter: { kind: "text", placeholder: "slug…" },
      render: (n) => n.slug,
    },
    {
      key: "date",
      label: "Дата",
      className: "dim",
      sortKey: "date",
      render: (n) => fmtDate(n.created_at),
    },
    {
      key: "status",
      label: "Статус",
      filter: {
        kind: "select",
        options: [
          { value: "pub", label: "опубликовано" },
          { value: "hidden", label: "скрыто" },
        ],
      },
      render: (n) =>
        n.is_published ? (
          <span className="tag tag--green">опубликовано</span>
        ) : (
          <span className="tag tag--yellow">скрыто</span>
        ),
    },
    {
      key: "act",
      label: "",
      className: "actions-cell",
      render: (n) => (
        <>
          <button
            type="button"
            className="icon-btn"
            title={n.is_published ? "Снять с публикации" : "Опубликовать"}
            aria-label={n.is_published ? "Снять с публикации" : "Опубликовать"}
            onClick={(e) => {
              e.stopPropagation();
              togglePublished(n);
            }}
          >
            {n.is_published ? "◎" : "◉"}
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--danger"
            title="Удалить"
            aria-label="Удалить"
            onClick={(e) => {
              e.stopPropagation();
              remove(n);
            }}
          >
            <TrashIcon />
          </button>
        </>
      ),
    },
  ];

  const drawerOpen = creating || editing !== null;

  const titleQ = (colFilters.title ?? "").trim().toLowerCase();
  const slugQ = (colFilters.slug ?? "").trim().toLowerCase();
  const visible = rows.filter(
    (n) =>
      (!titleQ || n.title.toLowerCase().includes(titleQ)) &&
      (!slugQ || n.slug.toLowerCase().includes(slugQ)) &&
      (!colFilters.status || n.is_published === (colFilters.status === "pub")),
  );
  if (sort) {
    const dir = sort.dir === "asc" ? 1 : -1;
    visible.sort((a, b) =>
      sort.key === "date"
        ? dir * a.created_at.localeCompare(b.created_at)
        : dir * a.title.localeCompare(b.title, "ru"),
    );
  }

  return (
    <main className="admin-main">
      <div className="admin-title">
        <h2>Новости</h2>
        <span className="admin-title__hint">
          {rows.filter((n) => n.is_published).length} опубликовано ·{" "}
          {rows.filter((n) => !n.is_published).length} скрыто
        </span>
        <div className="admin-title__actions">
          <button type="button" className="btn btn--small" onClick={openCreate}>
            + Написать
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
        rows={visible}
        rowKey={(n) => n.id}
        selection={sel}
        onRowClick={openEdit}
        empty={rows.length ? "Ничего не найдено по фильтрам" : "Новостей пока нет"}
        sort={sort}
        onSort={setSort}
        colFilters={colFilters}
        onColFilter={setColFilter}
      />
      <NewsBulkActions sel={sel} run={bulk.run} onDone={load} />
      {bulk.dialog}

      <Drawer
        open={drawerOpen}
        title={creating ? "Новая публикация" : "Редактор"}
        onClose={close}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={saving || !form.title || !form.slug}
              onClick={save}
            >
              {saving ? "Сохраняем…" : "Сохранить"}
            </button>
            <button type="button" className="btn btn--ghost" onClick={close}>
              Отмена
            </button>
          </>
        }
      >
        {drawerErr && <div className="msg msg--err">{drawerErr}</div>}
        <div className="form-grid form-grid--one">
          <Field label="Заголовок">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            )}
          </Field>
          <Field label="URL-slug">
            {(id) => (
              <input
                id={id}
                className="input mono"
                type="text"
                placeholder="new-meeting-rooms"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
            )}
          </Field>
          <Field label="Текст · Markdown">
            {(id) => (
              <textarea
                id={id}
                className="input"
                style={{ minHeight: 180, fontFamily: "var(--font-mono)", fontSize: "12.5px" }}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
              />
            )}
          </Field>
          <Field label="Обложка (опционально)">
            {(id) => <>
              <input
                id={id}
                className="input"
                type="file"
                accept="image/*"
                onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
              />
              {editing?.cover_image && !coverFile && (
                <span className="field__hint">Текущая обложка сохранится.</span>
              )}
            </>}
          </Field>
          <Switch
            checked={form.is_published}
            onChange={(v) => setForm({ ...form, is_published: v })}
          >
            Опубликовано
          </Switch>
        </div>
      </Drawer>
    </main>
  );
}

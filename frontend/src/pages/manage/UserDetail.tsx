
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { usersApi, type AdminUser } from "../../api/manage/users";
import BackLink from "../../components/manage/BackLink";
import GrantDrawer from "../../components/manage/GrantDrawer";
import SubscriptionAccordion, {
  useSubUsage,
} from "../../components/manage/SubscriptionAccordion";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import { Avatar, Field, fmtAgo, fmtDate, errText } from "../../components/manage/ui";
import LinkBadges from "../../components/manage/LinkBadges";
import { useConfirm } from "../../components/manage/ConfirmDialog";
import { deleteUserRequest } from "../../components/manage/deleteRequests";
import { useManageCounters } from "./ManageLayout";

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const [user, setUser] = useState<AdminUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grantOpen, setGrantOpen] = useState(false);
  const [openedSubId, setOpenedSubId] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const { refresh } = useManageCounters();
  const { ask, dialog } = useConfirm();
  const navigate = useNavigate();

  const usage = useSubUsage(user?.subscriptions);

  const load = useCallback(() => {
    if (!id) return;
    usersApi
      .get(Number(id))
      .then((u) => {
        setUser(u);
        setLabel(u.admin_label);
        setNote(u.note);
        setUsername(u.username);
        setEmail(u.email);
      })
      .catch(() => setError("Резидент не найден"));
  }, [id]);

  useEffect(load, [load]);

  const saveMeta = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await usersApi.update(user.id, {
        username: username.trim(),
        email: email.trim(),
        admin_label: label,
        note,
      });
      load();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось сохранить"));
    } finally {
      setSaving(false);
    }
  };

  const toggleBlocked = async () => {
    if (!user) return;
    const verb = user.is_active ? "Заблокировать" : "Разблокировать";
    if (!window.confirm(`${verb} резидента ${user.username}?`)) return;
    try {
      await usersApi.update(user.id, { is_active: !user.is_active });
      load();
      refresh();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось изменить статус"));
    }
  };

  if (error && !user) {
    return (
      <main className="admin-main">
        <div className="msg msg--err">{error}</div>
      </main>
    );
  }
  if (!user) return <main className="admin-main" />;

  const links = [
    user.has_telegram && "Telegram",
    user.has_google && "Google",
    user.has_password && "пароль",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className="admin-main">
      <BackLink fallback="/manage/users">Назад</BackLink>

      <div
        className="card"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 16,
        }}
      >
        <Avatar name={user.username} size={52} />
        <div>
          <div style={{ fontSize: 19, fontWeight: 700, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {user.username}
            <span className={`tag tag--${user.is_active ? "green" : "red"}`}>
              {user.is_active ? "активен" : "заблокирован"}
            </span>
            {user.is_staff && <span className="tag tag--accent">staff</span>}
          </div>
          <div className="dim" style={{ fontSize: "12.5px", marginTop: 4, display: "flex", gap: 14, flexWrap: "wrap" }}>
            <span>с {fmtDate(user.date_joined)} · {fmtAgo(user.date_joined)}</span>
            {user.admin_label && <span>{user.admin_label}</span>}
            <LinkBadges u={user} />
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn--small" onClick={() => setGrantOpen(true)}>
            + Оформить абонемент
          </button>
          <button
            type="button"
            className="btn btn--danger-ghost btn--small"
            onClick={toggleBlocked}
          >
            {user.is_active ? "Заблокировать" : "Разблокировать"}
          </button>
          <button
            type="button"
            className="btn btn--danger-ghost btn--small"
            onClick={() =>
              ask(
                deleteUserRequest({
                  ...user,
                  subscription_count: user.subscriptions?.length ?? user.subscription_count,
                }),
              ).then((ok) => {
                if (!ok) return;
                refresh();
                navigate("/manage/users");
              })
            }
          >
            Удалить
          </button>
        </div>
      </div>

      {error && (
        <div className="msg msg--err" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>

        <div
          className="dim"
          style={{
            fontSize: "13px",
            display: "flex",
            gap: 18,
            flexWrap: "wrap",
            marginBottom: 16,
            paddingBottom: 14,
            borderBottom: "1px dashed var(--border)",
          }}
        >
          <span>
            <span className="field__label" style={{ marginRight: 6 }}>Привязки</span>
            {links || "—"}
          </span>
          <span>
            <span className="field__label" style={{ marginRight: 6 }}>Платформы</span>
            {user.platforms?.length ? user.platforms.join(", ") : "—"}
          </span>
        </div>

        <div className="form-grid form-grid--two" style={{ maxWidth: 860 }}>
          <Field label="Логин (username)">
            {(id) => <>
              <input
                id={id}
                className="input mono"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <span className="field__hint">
                Это логин для входа на сайт — резидент должен знать о смене.
              </span>
            </>}
          </Field>
          <Field label="Email">
            {(id) => (
              <input
                id={id}
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <Field label="Метка (кто это)">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            )}
          </Field>
          <Field label="Заметка админа">
            {(id) => (
              <input
                id={id}
                className="input"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </div>
        <button
          type="button"
          className="btn btn--small"
          style={{ marginTop: 14 }}
          disabled={saving || !username.trim()}
          onClick={saveMeta}
        >
          Сохранить изменения
        </button>
      </div>

      <div className="admin-title" style={{ marginBottom: 12 }}>
        <h3>Абонементы</h3>
        <span className="admin-title__hint">
          {user.subscriptions?.length
            ? "клик по строке — карточка с QR и ссылками"
            : "абонементов нет"}
        </span>
      </div>

      {(user.subscriptions ?? []).map((s, idx) => (
        <SubscriptionAccordion
          key={s.id}
          sub={s}
          usage={usage}
          defaultOpen={idx === 0}
          onOpenCard={setOpenedSubId}
        />
      ))}

      <GrantDrawer
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        onGranted={() => {
          load();
          refresh();
        }}
        fixedUser={{ id: user.id, username: user.username }}
      />
      <SubscriptionDrawer
        subId={openedSubId}
        onClose={() => setOpenedSubId(null)}
        onChanged={() => {
          load();
          refresh();
        }}
      />
      {dialog}
    </main>
  );
}

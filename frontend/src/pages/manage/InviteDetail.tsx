
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  invitesApi,
  inviteUrl,
  type AdminInviteDetail,
} from "../../api/manage/invites";
import BackLink from "../../components/manage/BackLink";
import SubscriptionAccordion, {
  useSubUsage,
} from "../../components/manage/SubscriptionAccordion";
import SubscriptionDrawer from "../../components/manage/SubscriptionDrawer";
import { Field, Switch, errText, fmtDate } from "../../components/manage/ui";
import { useManageCounters } from "./ManageLayout";

function statusTag(inv: AdminInviteDetail) {
  if (inv.is_usable) return <span className="tag tag--yellow">открыт</span>;
  if (inv.times_used > 0) return <span className="tag tag--green">использован</span>;
  return <span className="tag tag--red">отозван</span>;
}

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

export default function InviteDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [inv, setInv] = useState<AdminInviteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [openedSubId, setOpenedSubId] = useState<number | null>(null);
  const { refresh } = useManageCounters();

  const load = useCallback(() => {
    if (!id) return;
    invitesApi
      .getDetail(Number(id))
      .then((i) => {
        setInv(i);
        setLabel(i.recipient_label);
        setMaxUses(i.max_uses);
        setIsActive(i.is_active);
      })
      .catch(() => setError("Приглашение не найден"));
  }, [id]);

  useEffect(load, [load]);

  const usage = useSubUsage(inv?.subscriptions);

  const save = async () => {
    if (!inv) return;
    setSaving(true);
    setError(null);
    try {
      await invitesApi.update(inv.id, {
        recipient_label: label.trim(),
        max_uses: maxUses,
        is_active: isActive,
      });
      load();
      refresh();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось сохранить"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!inv) return;
    if (!window.confirm("Удалить приглашение безвозвратно?")) return;
    try {
      await invitesApi.remove(inv.id);
      refresh();
      navigate("/manage/invites");
    } catch (e: unknown) {
      setError(errText(e, "Не удалось удалить"));
    }
  };

  if (error && !inv) {
    return (
      <main className="admin-main">
        <BackLink fallback="/manage/invites">Назад</BackLink>
        <div className="msg msg--err">{error}</div>
      </main>
    );
  }
  if (!inv) return <main className="admin-main" />;

  return (
    <main className="admin-main">
      <BackLink fallback="/manage/invites">Назад</BackLink>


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
        <span
          className="user-cell__avatar"
          style={{ width: 52, height: 52, fontSize: 22 }}
          aria-hidden="true"
        >
          ✉
        </span>
        <div>
          <div
            style={{
              fontSize: 19,
              fontWeight: 700,
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            {inv.recipient_label || "Приглашение"}
            {statusTag(inv)}
          </div>
          <div
            className="dim"
            style={{ fontSize: "12.5px", marginTop: 4, display: "flex", gap: 14, flexWrap: "wrap" }}
          >
            <span>создан {fmtDate(inv.created_at)}</span>
            <span className="mono">{inv.token.slice(0, 12)}…</span>
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn--danger-ghost btn--small"
            onClick={remove}
          >
            Удалить приглашение
          </button>
        </div>
      </div>

      {error && (
        <div className="msg msg--err" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}


      <div className="card" style={{ marginBottom: 16 }}>
        <Field label="Ссылка-приглашение" group>
          {() => (
            <CopyRow
              value={inviteUrl(inv.token)}
              hint="Токен фиксирован — ссылка не меняется."
            />
          )}
        </Field>
        <div className="form-grid form-grid--two" style={{ maxWidth: 860, marginTop: 14 }}>
          <Field label="Ник для админа (кому отправлен)">
            {(fid) => (
              <input
                id={fid}
                className="input"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            )}
          </Field>
          <Field label="Макс. использований (0 — безлимит)">
            {(fid) => (
              <input
                id={fid}
                className="input"
                type="number"
                min={0}
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value))}
              />
            )}
          </Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Switch checked={isActive} onChange={setIsActive}>
            Приглашение активен (можно реактивировать отозванный)
          </Switch>
        </div>
        <div
          className="dim"
          style={{ fontSize: "13px", marginTop: 12 }}
        >
          Использован {inv.times_used}/{inv.max_uses === 0 ? "∞" : inv.max_uses}
          {inv.used_by.map((u, idx) => (
            <span key={u.id}>
              {idx === 0 ? " · " : ", "}
              <Link className="cell-link" to={`/manage/users/${u.id}`}>
                {u.username}
              </Link>
            </span>
          ))}
        </div>
        <button
          type="button"
          className="btn btn--small"
          style={{ marginTop: 14 }}
          disabled={saving}
          onClick={save}
        >
          Сохранить изменения
        </button>
      </div>


      <div className="admin-title" style={{ marginBottom: 12 }}>
        <h3>Абонементы приглашения</h3>
        <span className="admin-title__hint">
          {inv.subscriptions.length
            ? "перепривяжутся резиденту при регистрации"
            : "абонементов нет — приглашение только для регистрации"}
        </span>
      </div>

      {inv.subscriptions.map((s, idx) => (
        <SubscriptionAccordion
          key={s.id}
          sub={s}
          usage={usage}
          defaultOpen={idx === 0}
          onOpenCard={setOpenedSubId}
          showOwner
          showInvite={false}
        />
      ))}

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

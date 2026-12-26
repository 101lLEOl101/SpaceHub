
import { useEffect, useState } from "react";
import {
  subscriptionsApi,
  type AdminSubscription,
} from "../../api/manage/subscriptions";
import { updateAdminConfig } from "../../api/manage/passes";
import UserPicker, { type PickedUser } from "./UserPicker";
import { InvitePickerModal, PickControl } from "./PickerModal";
import { MobileDelivery, CardDelivery } from "./PassDelivery";
import { Collapsible, Drawer, Dot, Field, Switch, errText, fmtExpires } from "./ui";
import { PanelBlock } from "./AccessControlBits";
import { TrashIcon, useConfirm } from "./ConfirmDialog";
import { deleteSubscriptionRequest } from "./deleteRequests";

interface Props {
  subId: number | null;
  onClose: () => void;
  onChanged: () => void;
}

export default function SubscriptionDrawer({ subId, onClose, onChanged }: Props) {
  const [sub, setSub] = useState<AdminSubscription | null>(null);
  const [name, setName] = useState("");
  const [expires, setExpires] = useState(""); // yyyy-mm-dd | ""
  const [isActive, setIsActive] = useState(true);
  const [owner, setOwner] = useState<PickedUser | null>(null);
  const [invite, setInvite] = useState<{ id: number; label: string } | null>(null);
  const [invitePickerOpen, setInvitePickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();

  useEffect(() => {
    if (subId == null) {
      setSub(null);
      return;
    }
    setError(null);
    subscriptionsApi
      .get(subId)
      .then((s) => {
        setSub(s);
        setName(s.name);
        setExpires(s.expires_at ? s.expires_at.slice(0, 10) : "");
        setIsActive(s.is_active);
        setOwner(s.user ? { id: s.user.id, username: s.user.username } : null);
        setInvite(
          s.invite
            ? {
                id: s.invite.id,
                label: s.invite.recipient_label || `${s.invite.token.slice(0, 8)}…`,
              }
            : null,
        );
      })
      .catch(() => setError("Не удалось загрузить абонемент"));
  }, [subId]);

  const save = async () => {
    if (!sub) return;
    setSaving(true);
    setError(null);
    try {
      await subscriptionsApi.updateFields(sub.id, {
        name,
        expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
        is_active: isActive,
        user: owner?.id ?? null,
        invite: invite?.id ?? null,
      });
      onChanged();
      onClose();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось сохранить"));
    } finally {
      setSaving(false);
    }
  };

  const passToggle = (pass: { type: "mobile" | "rfid"; id: number; is_active: boolean }) => {
    const toggle = async () => {
      if (!sub) return;
      setSaving(true);
      setError(null);
      try {
        await updateAdminConfig(pass.type, pass.id, {is_active: !pass.is_active});
        const updated = await subscriptionsApi.get(sub.id);
        setSub(current => current?.id === updated.id ? updated : current);
        onChanged();
      } catch (e) {
        setError(errText(e, "Не удалось изменить состояние пропуска"));
      } finally {
        setSaving(false);
      }
    };
    return <button type="button" className="btn btn--small btn--ghost" disabled={saving}
      style={{marginTop: 12}} onClick={toggle}>
      {pass.is_active ? "Отключить этот пропуск" : "Включить этот пропуск"}
    </button>;
  };

  const revoke = async () => {
    if (!sub) return;
    if (!window.confirm(`Отозвать абонемент «${sub.name}»? Пропуска будут удалены из панелей.`)) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await subscriptionsApi.revoke(sub.id);
      onChanged();
      onClose();
    } catch (e: unknown) {
      setError(errText(e, "Не удалось отозвать абонемент"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={subId != null}
      title={sub?.name ?? "Абонемент"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={saving || !sub} onClick={save}>
            Сохранить
          </button>
          <button
            type="button"
            className="btn btn--danger-ghost"
            disabled={saving || !sub}
            onClick={revoke}
          >
            Отозвать
          </button>
          <button
            type="button"
            className="btn btn--danger-ghost"
            disabled={saving || !sub}
            title="Удалить абонемент целиком: в панели и в SpaceHub"
            onClick={() =>
              sub &&
              ask(deleteSubscriptionRequest(sub)).then((ok) => {
                if (!ok) return;
                onChanged();
                onClose();
              })
            }
          >
            <TrashIcon />
              Удалить
          </button>
        </>
      }
    >
      {error && <div className="msg msg--err">{error}</div>}
      {sub && (
        <>
          <Collapsible title="Основное" meta={`sub_${sub.id}`} defaultOpen>
            <div className="form-grid form-grid--two">
              <Field label="Название">
                {(id) => (
                  <input
                    id={id}
                    className="input"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Владелец" group>
                {() => (
                  <UserPicker
                    value={owner}
                    onChange={setOwner}
                    emptyLabel="— без владельца"
                  />
                )}
              </Field>
              <Field label="Тариф">
                {(id) => (
                  <input id={id} className="input" type="text" value={sub.plan?.name ?? "—"} disabled />
                )}
              </Field>
              <Field label="Приглашение (через который выдана)" group>
                {() => (
                  <PickControl
                    display={invite ? invite.label : null}
                    emptyLabel="— не из приглашения"
                    onOpen={() => setInvitePickerOpen(true)}
                    onClear={invite ? () => setInvite(null) : undefined}
                  />
                )}
              </Field>
              <Field label="Действует до (пусто — бессрочно)">
                {(id) => (
                  <input
                    id={id}
                    className="input"
                    type="date"
                    value={expires}
                    onChange={(e) => setExpires(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div style={{ marginTop: 12 }}>
              <Switch checked={isActive} onChange={setIsActive}>
                Абонемент активен
              </Switch>
            </div>
            <span className="field__hint" style={{ display: "block", marginTop: 8 }}>
              {fmtExpires(sub.expires_at)}. Для смены тарифа выдайте новый абонемент.
            </span>
          </Collapsible>

          {(sub.mobile_passes ?? []).map((c) => (
            <Collapsible
              key={`v${c.id}`}
              title={"QR-пропуск №" + c.id}
              meta={
                <>
                  {c.zone_names.join(" · ")}
                  <Dot color={c.is_active ? "green" : "gray"} />
                </>
              }
            >
              <MobileDelivery cfg={c} />
              {passToggle(c)}
            </Collapsible>
          ))}

          {(sub.panel_usernames ?? []).length > 0 && (
            <Collapsible title="QR-пропуска на входе" meta="данные контроллера" defaultOpen>
              <PanelBlock usernames={sub.panel_usernames!} />
            </Collapsible>
          )}

          {(sub.card_passes ?? []).map((c) => (
            <Collapsible
              key={`w${c.id}`}
              title={"RFID-пропуск №" + c.id}
              meta={
                <>
                  {c.zone_name ?? "—"}
                  <Dot color={c.is_active ? "green" : "gray"} />
                </>
              }
            >
              <CardDelivery cfg={c} />
              {passToggle(c)}
              <span className="field__hint" style={{ display: "block", marginTop: 8 }}>
                Карту RFID можно получить у администратора филиала.
              </span>
            </Collapsible>
          ))}

          <InvitePickerModal
            open={invitePickerOpen}
            onClose={() => setInvitePickerOpen(false)}
            onPick={(i) =>
              setInvite({
                id: i.id,
                label: i.recipient_label || `${i.token.slice(0, 8)}…`,
              })
            }
          />
        </>
      )}
      {dialog}
    </Drawer>
  );
}


import { usersApi } from "../../api/manage/users";
import { subscriptionsApi } from "../../api/manage/subscriptions";
import { deleteAdminConfig } from "../../api/manage/passes";
import { zonesApi } from "../../api/manage/zones";
import type { ConfirmRequest } from "./ConfirmDialog";

export function deleteUserRequest(u: {
  id: number;
  username: string;
  subscription_count?: number;
}): ConfirmRequest {
  const subs = u.subscription_count ?? 0;
  return {
    title: `Удалить резидента ${u.username}?`,
    body: (
      <p>
        Аккаунт удаляется насовсем: вход на сайт и в бота пропадёт, привязки
        Telegram/Google — тоже. Отменить нельзя.
      </p>
    ),
    option:
      subs > 0
        ? {
            label: `Удалить и его абонементы (${subs})`,
            hint:
              "Контроллер удалит пропуска резидента. " +
              "Без галочки абонементы останутся без владельца.",
            defaultChecked: true,
          }
        : undefined,
    action: (withSubs) =>
      usersApi.removeWith(u.id, withSubs || subs === 0 ? "revoke" : "keep"),
  };
}

export function deleteSubscriptionRequest(s: {
  id: number;
  name: string;
}): ConfirmRequest {
  return {
    title: `Удалить абонемент «${s.name}»?`,
    body: (
      <>
        <p>
          Пропуска будут отозваны, доступ в коворкинг
          перестанет работать. Отменить нельзя.
        </p>
        <p>
          Если нужно только временно выключить доступ — используйте
          переключатель статуса.
        </p>
      </>
    ),
    action: () => subscriptionsApi.remove(s.id),
  };
}

export function deleteConfigRequest(c: {
  id: number;
  type: "mobile" | "rfid";
  admin_name: string;
}): ConfirmRequest {
  return {
    title: `Удалить пропуск ${c.admin_name}?`,
    body: (
      <p>
        {c.type === "mobile"
          ? "Контроллер удалит пропуск. Этот QR-код перестанет работать."
          : "Физическая карта будет отозвана в системе контроля доступа."}{" "}
        Абонемент остаётся — без этого способа входа. Отменить нельзя.
      </p>
    ),
    action: () => deleteAdminConfig(c.type, c.id),
  };
}

export function deleteGroupRequest(s: {
  id: number;
  name: string;
  subscription_count: number;
}): ConfirmRequest {
  return {
    title: `Удалить группу «${s.name}» из SpaceHub?`,
    body: (
      <>
        <p>
          Группа останется в контроллере. В SpaceHub она исчезнет из тарифов и пропусков.
        </p>
        {s.subscription_count > 0 && (
          <p>
            <b>Группа есть в {s.subscription_count} абонементах</b>. Если нужно временно ограничить доступ, отключите группу.
          </p>
        )}
        <p>
          Чтобы вернуть группу, добавьте её вручную с тем же кодом группы из контроллера.
        </p>
      </>
    ),
    action: () => zonesApi.remove(s.id),
  };
}

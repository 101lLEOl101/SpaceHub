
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
            label: `Удалить и его абонемента (${subs})`,
            hint:
              "Резиденты в панели СКУД удаляются, доступ у него перестанет работать. " +
              "Без галочки абонемента останутся без владельца и продолжат работать.",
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
          ? "Резидент удаляется в панели СКУД, его ссылка перестанет работать."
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
          Удаляется только запись в SpaceHub: в панели СКУД группа остаётся,
          у резидентов ничего не меняется. Из тарифов она пропадёт.
        </p>
        {s.subscription_count > 0 && (
          <p>
            <b>Группа есть в {s.subscription_count} абонементах</b>. Если нужно временно ограничить доступ, отключите группу.
          </p>
        )}
        <p>
          Чтобы вернуть группу, добавьте её вручную с тем же кодом СКУД.
        </p>
      </>
    ),
    action: () => zonesApi.remove(s.id),
  };
}

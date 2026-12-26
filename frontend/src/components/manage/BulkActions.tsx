
import { subscriptionsApi } from "../../api/manage/subscriptions";
import { usersApi } from "../../api/manage/users";
import { invitesApi } from "../../api/manage/invites";
import { newsApi } from "../../api/manage/news";
import { bulkAdminPasses } from "../../api/manage/passes";
import type { AdminZone } from "../../api/manage/zones";
import { TrashIcon } from "./ConfirmDialog";
import {
  BulkBar,
  endOfDayIso,
  failedIds,
  plural,
  type BulkRequest,
  type BulkResult,
  type Selection,
} from "./Bulk";

type Run = (r: BulkRequest) => void;

interface Props<K extends number | string> {
  sel: Selection<K>;
  run: Run;

  onDone: () => void;
}


function after<K extends number | string>(sel: Selection<K>, onDone: () => void) {
  return (r: BulkResult) => {
    sel.keepOnly(failedIds(r) as K[]);
    onDone();
  };
}

function Btn({ children, onClick, danger }: {
  children: React.ReactNode; onClick: () => void; danger?: boolean;
}) {
  return (
    <button type="button" className={`btn ${danger ? "btn--danger-ghost" : "btn--ghost"} btn--small`}
      onClick={onClick}>
      {children}
    </button>
  );
}


export function SubscriptionBulkActions({ sel, run, onDone, zones }: Props<number> & {
  zones: AdminZone[];
}) {
  const ids = [...sel.selected];
  const what = plural(ids.length, "абонемент", "абонемента", "абонементов");
  const done = after(sel, onDone);
  const groups = zones
    .filter((s) => s.panel_type === "acs")
    .map((s) => ({ value: String(s.id), label: s.name }));

  const group = (add: boolean) =>
    run({
      title: add ? `Добавить группу: ${what}` : `Убрать группу: ${what}`,
      body: add
        ? "Резиденты получат доступ к помещениям этой группы."
        : "Нельзя исключить последнюю группу доступа из абонемента.",
      confirmLabel: add ? "Добавить" : "Убрать",
      params: [{ kind: "select", key: "zone", label: "Группа", options: groups }],
      validate: (v) => (v.zone ? null : "Выберите группу."),
      call: (v) =>
        subscriptionsApi.bulk(add ? "add_group" : "remove_group", ids, { zone: Number(v.zone) }),
      onDone: done,
    });

  return (
    <BulkBar sel={sel}>
      <Btn onClick={() => run({
        title: `Включить ${what}?`,
        body: "Резиденты в панели станут ACTIVE. Абонементы, истёкшие больше grace-срока, не включатся — их сначала продлить.",
        confirmLabel: "Включить",
        call: () => subscriptionsApi.bulk("enable", ids),
        onDone: done,
      })}>Включить</Btn>
      <Btn onClick={() => run({
        title: `Выключить ${what}?`,
        body: "Вход в коворкинг по этим пропускам будет временно закрыт.",
        confirmLabel: "Выключить",
        danger: true,
        call: () => subscriptionsApi.bulk("disable", ids),
        onDone: done,
      })}>Выключить</Btn>
      <Btn onClick={() => run({
        title: `Продлить ${what}`,
        confirmLabel: "Продлить",
        params: [
          { kind: "segment", key: "mode", default: "days",
            options: [{ value: "days", label: "На N дней" }, { value: "until", label: "До даты" }] },
          { kind: "number", key: "days", label: "Сколько дней", min: 1, max: 3650, default: 30,
            suffix: "от текущего срока (если он прошёл — от сегодня)",
            when: (v) => v.mode === "days" },
          { kind: "date", key: "until", label: "Новый срок", when: (v) => v.mode === "until" },
          { kind: "checkbox", key: "activate", label: "Заодно включить выключенные",
            hint: "Иначе выключенная абонемент останется выключенной, только с новым сроком.",
            default: true },
        ],
        validate: (v) => {
          if (v.mode === "until") return v.until ? null : "Выберите дату.";
          const d = Number(v.days);
          return Number.isInteger(d) && d >= 1 && d <= 3650 ? null : "Дней — от 1 до 3650.";
        },
        call: (v) => subscriptionsApi.bulk("extend", ids, v.mode === "until"
          ? { until: endOfDayIso(String(v.until)), activate: v.activate }
          : { days: Number(v.days), activate: v.activate }),
        onDone: done,
      })}>Продлить</Btn>
      {groups.length > 0 && <Btn onClick={() => group(true)}>+ группа</Btn>}
      {groups.length > 0 && <Btn onClick={() => group(false)}>− группа</Btn>}
      <Btn onClick={() => run({
        title: `Сбросить время: ${what}?`,
        body: "Счётчик использованного времени в контроллере обнулится. Отменить нельзя.",
        confirmLabel: "Сбросить",
        danger: true,
        call: () => subscriptionsApi.bulk("reset_usage", ids),
        onDone: done,
      })}>Сбросить время</Btn>
      <Btn danger onClick={() => run({
        title: `Удалить ${what}?`,
        body: "Пропуска будут отозваны. Восстановить их нельзя.",
        confirmLabel: "Удалить",
        danger: true,
        call: () => subscriptionsApi.bulk("delete", ids),
        onDone: done,
      })}><TrashIcon /> Удалить</Btn>
    </BulkBar>
  );
}


export function UserBulkActions({ sel, run, onDone }: Props<number>) {
  const ids = [...sel.selected];
  const what = plural(ids.length, "резидента", "резидентов", "резидентов");
  const done = after(sel, onDone);
  return (
    <BulkBar sel={sel}>
      <Btn onClick={() => run({
        title: `Разрешить вход: ${what}?`,
        confirmLabel: "Разрешить",
        call: () => usersApi.bulk("enable", ids),
        onDone: done,
      })}>Разрешить вход</Btn>
      <Btn onClick={() => run({
        title: `Запретить вход: ${what}?`,
        body: "Не смогут войти на сайт и в бота. Абонементы сохранятся. Себя выключить нельзя.",
        confirmLabel: "Запретить",
        danger: true,
        call: () => usersApi.bulk("disable", ids),
        onDone: done,
      })}>Запретить вход</Btn>
      <Btn onClick={() => run({
        title: `Выключить абонементы: ${what}?`,
        body: "Доступ в коворкинг будет приостановлен. Восстановить его можно в разделе «Абонементы».",
        confirmLabel: "Выключить абонементы",
        danger: true,
        call: () => usersApi.bulk("suspend_subs", ids),
        onDone: done,
      })}>Выключить абонементы</Btn>
      <Btn danger onClick={() => run({
        title: `Удалить ${what}?`,
        body: "Аккаунты будут удалены. Отменить нельзя.",
        confirmLabel: "Удалить",
        danger: true,
        params: [{
          kind: "checkbox", key: "revoke", default: true,
          label: "Удалить и их абонемента",
          hint: "Иначе абонемента останутся без владельца и продолжат работать.",
        }],
        call: (v) => usersApi.bulk("delete", ids, { subscriptions: v.revoke ? "revoke" : "keep" }),
        onDone: done,
      })}><TrashIcon /> Удалить</Btn>
    </BulkBar>
  );
}


export const configKey = (kind: "mobile" | "rfid", id: number) => `${kind}:${id}`;

export function ConfigBulkActions({ sel, run, onDone }: Props<string>) {
  const items = [...sel.selected].map((k) => {
    const [kind, id] = k.split(":");
    return { kind: kind as "mobile" | "rfid", id: Number(id) };
  });
  const what = plural(items.length, "пропуск", "пропуска", "пропусков");
  const done = after(sel, onDone);
  return (
    <BulkBar sel={sel}>
      <Btn onClick={() => run({
        title: `Включить ${what}?`,
        confirmLabel: "Включить",
        call: () => bulkAdminPasses("enable", items),
        onDone: done,
      })}>Включить</Btn>
      <Btn onClick={() => run({
        title: `Выключить ${what}?`,
        body: "Резидент в панели станет DISABLED, пропуска сохранятся.",
        confirmLabel: "Выключить",
        danger: true,
        call: () => bulkAdminPasses("disable", items),
        onDone: done,
      })}>Выключить</Btn>
      <Btn danger onClick={() => run({
        title: `Удалить ${what}?`,
        body: "Пропуска будут отозваны. Восстановить их нельзя.",
        confirmLabel: "Удалить",
        danger: true,
        call: () => bulkAdminPasses("delete", items),
        onDone: done,
      })}><TrashIcon /> Удалить</Btn>
    </BulkBar>
  );
}


export function InviteBulkActions({ sel, run, onDone, onCopy }: Props<number> & {

  onCopy: () => void;
}) {
  const ids = [...sel.selected];
  const what = plural(ids.length, "приглашение", "приглашения", "приглашений");
  const done = after(sel, onDone);
  return (
    <BulkBar sel={sel}>
      <Btn onClick={onCopy}>Скопировать ссылки</Btn>
      <Btn onClick={() => run({
        title: `Включить ${what}?`,
        confirmLabel: "Включить",
        call: () => invitesApi.bulk("enable", ids),
        onDone: done,
      })}>Включить</Btn>
      <Btn onClick={() => run({
        title: `Выключить ${what}?`,
        body: "По этим ссылкам больше нельзя будет зарегистрироваться. Уже выданные абонементы работают.",
        confirmLabel: "Выключить",
        call: () => invitesApi.bulk("disable", ids),
        onDone: done,
      })}>Выключить</Btn>
      <Btn danger onClick={() => run({
        title: `Удалить ${what}?`,
        body: "Ссылки перестанут работать. Выданные по ним абонемента останутся. Отменить нельзя.",
        confirmLabel: "Удалить",
        danger: true,
        call: () => invitesApi.bulk("delete", ids),
        onDone: done,
      })}><TrashIcon /> Удалить</Btn>
    </BulkBar>
  );
}


export function NewsBulkActions({ sel, run, onDone }: Props<number>) {
  const ids = [...sel.selected];
  const what = plural(ids.length, "новость", "новости", "новостей");
  const done = after(sel, onDone);
  return (
    <BulkBar sel={sel}>
      <Btn onClick={() => run({
        title: `Опубликовать ${what}?`,
        confirmLabel: "Опубликовать",
        call: () => newsApi.bulk("publish", ids),
        onDone: done,
      })}>Опубликовать</Btn>
      <Btn onClick={() => run({
        title: `Скрыть ${what}?`,
        confirmLabel: "Скрыть",
        call: () => newsApi.bulk("hide", ids),
        onDone: done,
      })}>Скрыть</Btn>
      <Btn danger onClick={() => run({
        title: `Удалить ${what}?`,
        body: "Отменить нельзя.",
        confirmLabel: "Удалить",
        danger: true,
        call: () => newsApi.bulk("delete", ids),
        onDone: done,
      })}><TrashIcon /> Удалить</Btn>
    </BulkBar>
  );
}

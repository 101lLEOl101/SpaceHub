
import { useEffect, useState } from "react";
import {
  ISSUE_META,
  fmtAgo,
  acsApi,
  type AcsIssue,
  type AcsRow,
  type AcsGroupRef,
  type AcsSyncChange,
  type AcsSyncField,
  type AcsSyncSide,
} from "../../api/manage/acs";
import { errText, fmtDuration } from "./ui";

export function IssueTag({ code }: { code: AcsIssue }) {
  const m = ISSUE_META[code];
  return (
    <span className={`tag tag--${m.tone}`} title={m.hint}>
      {m.label}
    </span>
  );
}

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "активен", DISABLED: "выключен", LIMITED: "лимит исчерпан", EXPIRED: "срок истёк",
};

const STATUS_TONE: Record<string, string> = {
  ACTIVE: "green",
  DISABLED: "gray",
  LIMITED: "yellow",
  EXPIRED: "red",
};


export function PanelStatus({ row }: { row: AcsRow }) {
  if (!row.panel) {
    return <span className="pill pill--red">нет в контроллере</span>;
  }
  const st = row.panel.status || "—";
  return (
    <div className="acs-status">
      <span className={`pill pill--${STATUS_TONE[st] ?? "gray"}`}>{STATUS_LABEL[st] ?? st}</span>
      {row.issues.includes("status") && row.config_active != null && (
        <small className="dim">в SpaceHub: {row.config_active ? "активен" : "выключен"}</small>
      )}
    </div>
  );
}

const WHERE_TITLE = {
  both: "есть и в контроллере, и в SpaceHub",
  panel: "только в контроллере",
  db: "только в SpaceHub — в контроллере у резидента нет",
};

export function GroupChips({ groups }: { groups: AcsGroupRef[] }) {
  if (!groups.length) return <span className="dim">—</span>;
  return (
    <div className="srv-chips">
      {groups.map((q) => (
        <span
          key={q.uuid}
          className={`srv-chip srv-chip--${q.where}${q.zone_id == null ? " srv-chip--unknown" : ""}`}
          title={WHERE_TITLE[q.where] + (q.zone_id == null ? "; в SpaceHub не заведён" : "")}
        >
          {q.name}
          {q.where === "panel" && <em>контроллер</em>}
          {q.where === "db" && <em>SpaceHub</em>}
        </span>
      ))}
    </div>
  );
}


export function PanelBlock({ usernames }: { usernames: string[] }) {
  const [rows, setRows] = useState<AcsRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = usernames.join(",");

  useEffect(() => {
    if (!key) return;
    setRows(null);
    setError(null);
    acsApi
      .rows(key.split(","))
      .then((d) => setRows(d.rows))
      .catch((e) => setError(errText(e, "Контроллер не ответил")));
  }, [key]);

  if (!key) return null;
  if (error) return <div className="msg msg--err">{error}</div>;
  if (!rows) return <p className="section__hint">Запрашиваю данные контроллера…</p>;
  if (!rows.length) {
    return <p className="section__hint">В контроллере нет активного пропуска. Так бывает после отзыва.</p>;
  }
  return (
    <>
      {rows.map((r) => (
        <div key={r.username} className="acs-panel">
          <dl className="acs-facts">
            <div>
              <dt>Пропуск</dt>
              <dd className="mono">{r.username}</dd>
            </div>
            <div>
              <dt>Статус</dt>
              <dd>
                <PanelStatus row={r} />
              </dd>
            </div>
            <div>
              <dt>В офисе</dt>
              <dd>
                {r.panel ? (r.panel.online ? "сейчас" : fmtAgo(r.panel.online_at)) : "—"}
                {r.panel?.last_node && <small className="dim"> · {r.panel.last_node}</small>}
              </dd>
            </div>
            <div>
              <dt>Время</dt>
              <dd className="mono">{r.panel ? fmtDuration(r.panel.used_minutes) : "—"}</dd>
            </div>
          </dl>
          <div className="acs-panel__groups">
            <span className="field__label">Группы доступа</span>
            <GroupChips groups={r.groups} />
          </div>
          {r.issues.length > 0 ? (
            <div className="acs-issues" style={{ marginTop: 10 }}>
              {r.issues.map((c) => (
                <IssueTag key={c} code={c} />
              ))}
            </div>
          ) : (
            <span className="tag tag--green" style={{ marginTop: 10 }}>
              совпадает с контроллером
            </span>
          )}
        </div>
      ))}
    </>
  );
}


const DIR_META = {
  pull: { arrow: "←", label: "В SpaceHub", tone: "accent" },
  push: { arrow: "→", label: "В контроллер", tone: "purple" },
  merge: { arrow: "⇄", label: "Объединить", tone: "accent" },
  conflict: { arrow: "⚠", label: "конфликт", tone: "red" },
} as const;

const REASON_TEXT = {
  both_changed: "поменяли обе стороны",
  sub_inactive: "в контроллере включён, а абонемент в SpaceHub выключен",
};

function describe(ch: AcsSyncChange, groupName: (uuid: string) => string): string {
  if (ch.field === "active") {
    const v = (x: unknown) => (x ? "активен" : "выключен");
    if (ch.direction === "conflict") return `SpaceHub: ${v(ch.spacehub)}, контроллер: ${v(ch.panel)}`;
    return `статус → ${v(ch.result)}`;
  }
  const result = (ch.result ?? []) as string[];
  if (ch.direction === "conflict" || ch.direction === "merge") {
    return `группы доступа: ${result.map(groupName).join(", ") || "нет"}`;
  }

  const before = new Set((ch.direction === "pull" ? ch.spacehub : ch.panel) as string[]);
  const after = new Set(result);
  const parts = [
    ...[...after].filter((q) => !before.has(q)).map((q) => `+${groupName(q)}`),
    ...[...before].filter((q) => !after.has(q)).map((q) => `−${groupName(q)}`),
  ];
  return `группы доступа ${parts.join(" ") || "—"}`;
}


export function SyncPlanCell({
  changes,
  groupName,
  disabled,
  onResolve,
}: {
  changes: AcsSyncChange[];
  groupName: (uuid: string) => string;
  disabled?: boolean;
  onResolve: (field: AcsSyncField, side: AcsSyncSide) => void;
}) {
  if (!changes.length) return <span className="tag tag--green">согласовано</span>;
  return (
    <div className="acs-plan">
      {changes.map((ch) => {
        const m = DIR_META[ch.direction];
        return (
          <div key={ch.field} className={`acs-plan__item acs-plan__item--${ch.direction}`}>
            <span className={`tag tag--${m.tone}`} title={m.label}>
              {m.arrow} {m.label}
            </span>
            <span className="acs-plan__what">{describe(ch, groupName)}</span>
            {ch.direction === "conflict" && (
              <>
                {ch.reason && <small className="dim">{REASON_TEXT[ch.reason]}</small>}
                <span className="acs-plan__choose">
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    disabled={disabled}
                    title="Отправить значение SpaceHub в контроллер"
                    onClick={() => onResolve(ch.field, "spacehub")}
                  >
                    как в SpaceHub
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    disabled={disabled}
                    title="Записать значение контроллера в SpaceHub"
                    onClick={() => onResolve(ch.field, "panel")}
                  >
                    как в контроллере
                  </button>
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

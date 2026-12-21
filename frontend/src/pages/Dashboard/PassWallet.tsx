import { useEffect, useRef, useState } from "react";
import PassGuide from "./PassGuide";
import { fetchPassQR } from "../../api/subscriptions";
import type { Pass, Subscription } from "../../types";

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return [hours && hours + " ч", (minutes % 60 !== 0 || !hours) && minutes % 60 + " мин"].filter(Boolean).join(" ");
}

function passKey(pass: Pass) {
  return pass.type + "-" + pass.id;
}

function method(pass: Pass) {
  return pass.type === "mobile" ? "QR-код" : "Карта RFID";
}

function site(pass: Pass) {
  return pass.sites.join(", ") || (pass.type === "mobile" ? pass.zone_names.join(", ") : pass.zone_name) || "Нет доступа";
}

function PassIcon({ type }: {type: Pass["type"]}) {
  return <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    {type === "mobile" ? <path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 14h3v3h4m-7 0v4h3m4 0h.01M21 13h.01"/>
      : <><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/></>}
  </svg>;
}

function Membership({ sub, selected, onSelect }: {sub: Subscription; selected: boolean; onSelect: () => void}) {
  const used = sub.used_minutes ?? 0;
  const left = Math.max(0, sub.hours * 60 - used);
  const until = sub.expires_at && new Date(sub.expires_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
  return <button type="button" className="membership" aria-pressed={selected} onClick={onSelect}>
    <span className="membership__meta">
      <span>Абонемент №{sub.id}</span>
      <span className="membership__check" aria-hidden="true">{selected && "✓"}</span>
    </span>
    <strong>{sub.plan || sub.name}</strong>
    <span className="membership__terms">{until ? "До " + until : "Бессрочно"}</span>
    <span className="membership__balance">
      {!sub.available ? "Нет данных о посещениях" : sub.hours ?
        <><b>{duration(left)}</b> из {sub.hours} ч осталось</> :
        <><b>Безлимит</b> · использовано {duration(used)}</>}
    </span>
    {sub.available && sub.hours > 0 && <span className="membership__meter">
      <span style={{width: left / (sub.hours * 60) * 100 + "%"}} />
    </span>}
    <span className="membership__methods">
      {sub.protocols.map(({type}) => <span key={type}>{type === "mobile" ? "QR" : "RFID"}</span>)}
      <span>{[...new Set(sub.passes.flatMap(pass => pass.sites))].sort((a,b) => a.localeCompare(b,"ru")).join(" · ") || "Нет доступных филиалов"}</span>
    </span>
  </button>;
}

function PassDialog({ pass, sub, close }: {pass: Pass; sub: Subscription; close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [qr, setQR] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    const controller = new AbortController();
    if (pass.type === "mobile") {
      fetchPassQR(pass.id, controller.signal).then(data => {
        if (!controller.signal.aborted) setQR(data);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    }
    return () => { controller.abort(); modal.close(); };
  }, [pass.id, pass.type]);

  return <dialog ref={ref} aria-labelledby="pass-title" className="access-dialog" onCancel={close}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div>
      <span className="access-note">{sub.plan || sub.name} №{sub.id} · {method(pass)} №{pass.id}</span>
      <h2 id="pass-title">{site(pass)}</h2>
      {pass.type === "mobile" ? <>
        {qr ? <img src={qr} alt="Пропуск для входа" width={232} height={232}/> :
          error ? <p role="alert">QR-код недоступен. Проверьте статус пропуска и остаток часов.</p> : <p>Загружаем код…</p>}
      </> : <>
        <div className="access-dialog__card"><PassIcon type="rfid" />SpaceHub
          <strong>{pass.last_four ? "••••  ••••  " + pass.last_four : "Номер не назначен"}</strong>
        </div>
      </>}
      {!error && <PassGuide pass={pass} />}
      {pass.description && <p>{pass.description}</p>}
      {pass.readers.map((reader,i) => <span className="access-note" key={i}>
        {reader.name}{!reader.online && " · недоступен"}
      </span>)}
      <button className="btn btn--block" onClick={close}>Закрыть</button>
    </div>
  </dialog>;
}

export default function PassWallet({subscriptions}: {subscriptions: Subscription[]}) {
  const [selected, select] = useState<number>();
  const [opened, open] = useState<string>();
  const sub = subscriptions.find(s => s.id === selected) ?? subscriptions.find(s => s.passes.some(p => p.inside)) ?? subscriptions[0];
  const exhausted = sub.available && sub.hours > 0 && (sub.used_minutes ?? 0) >= sub.hours * 60;
  const visiting = subscriptions.find(s => s.passes.some(p => p.inside));
  const passes = [...sub.passes].sort((a,b) => site(a).localeCompare(site(b), "ru") || a.type.localeCompare(b.type));
  const canOpen = (pass: Pass) => pass.type === "rfid" || pass.inside || (pass.enabled && !visiting && !exhausted);
  const dialog = passes.find(p => passKey(p) === opened && canOpen(p));
  return <>
    <div className="memberships" role="group" aria-label="Выберите абонемент">
      {subscriptions.map(s => <Membership sub={s} key={s.id} selected={s.id === sub.id}
        onSelect={() => { select(s.id); open(undefined); }} />)}
    </div>
    <section className="access-list" aria-label="Способы входа">
      <div className="resident__row">
        <h2>Способы входа</h2><span className="access-note">{sub.plan || sub.name} · №{sub.id}</span>
      </div>
      {visiting && visiting.id !== sub.id && <p role="status">Сначала завершите визит по абонементу №{visiting.id}.</p>}
      {exhausted && <p role="status">Лимит часов исчерпан.{visiting?.id === sub.id && " Для выхода используйте тот же пропуск."}</p>}
      {!passes.length && <p>Нет активных пропусков</p>}
      {passes.map(pass => {
        const card = pass.type === "rfid";
        const readers = pass.readers.filter(t => t.online).map(t => t.name.startsWith(t.site + " · ") ?
          t.name.slice(t.site.length + 3) : t.name);
        return <article className="access-row" key={passKey(pass)}>
          <span className={"access-icon access-icon--" + pass.type}><PassIcon type={pass.type}/></span>
          <div className="access-row__info">
            <h3>{site(pass)} <span>{method(pass)}{card && pass.last_four && " ·· " + pass.last_four}</span></h3>
            <p>{pass.inside ? "Вы в коворкинге · используйте для выхода" : !pass.enabled ? "Доступ приостановлен" :
              readers.join(", ") || (pass.readers.length ? "Считыватель недоступен" : "Нет подходящих считывателей")}</p>
          </div>
          <span className="access-row__usage">{pass.minutes != null && <>Учтено {duration(pass.minutes)}</>}</span>
          <button type="button" className={"btn btn--small" + (card ? " btn--ghost" : "")}
            aria-label={(card ? "О карте" : pass.inside ? "QR для выхода" : "Показать QR-код") + " · " + site(pass)}
            disabled={!canOpen(pass)} onClick={() => open(passKey(pass))}>
            {card ? "О карте" : pass.inside ? "QR для выхода" : "Показать QR-код"}
          </button>
        </article>;
      })}
      {passes.length > 1 && <p className="access-note">{visiting?.id === sub.id ? "Завершите визит тем же пропуском, которым вошли." :
        "Время по всем пропускам списывается с выбранного абонемента."}</p>}
    </section>
    {dialog && <PassDialog key={passKey(dialog)} pass={dialog} sub={sub} close={() => open(undefined)} />}
  </>;
}

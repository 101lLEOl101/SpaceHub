import { useEffect, useState } from "react";
import { simulator, type Simulation } from "../../api/passes";

type Gate = Simulation["terminals"][number];
const key = (gate: Gate) => gate.address + ":" + gate.lane;
const method = (kind: string) => kind === "mobile" ? "QR" : "RFID";

export default function Simulator({ reload }: { reload: () => void }) {
  const [data, setData] = useState<Simulation>();
  const [account, select] = useState("");
  const [terminal, choose] = useState("");
  const [message, show] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    simulator.load().then(({ data }) => {
      if (!data.enabled) return;
      setData(data);
      select(data.accounts[0]?.id || "");
      if (data.terminals.length) choose(key(data.terminals[0]));
    }).catch(() => {});
  }, []);

  if (!data?.enabled) return null;
  const person = data.accounts.find(a => a.id === account);
  const gate = data.terminals.find(t => key(t) === terminal);
  async function send(action: string) {
    if (!gate) return;
    setBusy(true);
    try {
      const result = await simulator.apply(action, account, gate.address, gate.lane);
      setData(result.data);
      show(action === "drift" ? "Статус изменён только в контроллере. Откройте раздел «Сверка пропусков»." :
        action === "fault" ? "Состояние считывателя изменено." : action === "enter" ? "Вход зарегистрирован." : "Выход зарегистрирован.");
      reload();
    } catch (e: any) {
      const body = e.response?.data;
      show(Array.isArray(body) ? body[0] : "Операция недоступна.");
    } finally { setBusy(false); }
  }
  return <details className="card" style={{padding:16, marginBottom:18}}>
    <summary style={{cursor:"pointer"}}>Проверка прохода · деморежим</summary>
    <p className="section__hint" style={{marginTop:12}}>
      Выберите пропуск и вход. Здесь можно проверить проход без турникета. Время визита спишется с выбранного абонемента.
      Чтобы создать расхождение для сверки, измените статус QR-пропуска только в контроллере.
    </p>
    <div style={{display:"flex", gap:12, flexWrap:"wrap", marginTop:14}}>
      <select aria-label="Пропуск" className="input" style={{width:"auto"}} value={account} onChange={e => {select(e.target.value); show("");}}>
        {data.accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {method(a.kind)} {a.pass_id && "№" + a.pass_id} · {a.sites.join(", ")} {a.inside && "· в офисе"}</option>)}
      </select>
      <select aria-label="Терминал" className="input" style={{width:"auto"}} value={terminal} onChange={e => {choose(e.target.value); show("");}}>
        {data.terminals.map(t => <option key={key(t)} value={key(t)}>{t.name} · {t.methods.map(method).join(" + ")}{t.faulty && " · сбой"}</option>)}
      </select>
      <button className="btn btn--small" disabled={busy || !gate || !person} onClick={() => send(person?.inside ? "exit" : "enter")}>
        {person?.inside ? "Отметить выход" : "Отметить вход"}
      </button>
      <button className="btn btn--small btn--ghost" disabled={busy || !gate} onClick={() => send("fault")}>
        {gate?.faulty ? "Восстановить терминал" : "Имитировать сбой"}
      </button>
      <button className="btn btn--small btn--ghost" disabled={busy || person?.kind !== "mobile"} onClick={() => send("drift")}>Изменить статус в контроллере</button>
    </div>
    {!message && gate && person && (!gate.methods.includes(person.kind) || !person.sites.includes(gate.site)) &&
      <p role="status" style={{marginTop:12}}>Пропуск не подходит для этого входа. Выберите другой считыватель или проверьте отказ.</p>}
    {message && <p role="status" style={{marginTop:12}}>{message}</p>}
  </details>;
}

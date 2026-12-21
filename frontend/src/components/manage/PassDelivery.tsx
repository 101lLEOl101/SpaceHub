
import { useState } from "react";
import type {
  AdminMobilePass,
  AdminCardPass,
} from "../../api/manage/subscriptions";
import { Field } from "./ui";

export function CopyBtn({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--small"
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {copied ? "✓ Скопировано" : label}
    </button>
  );
}

export function QrToggle({ qr, alt }: { qr: string | null; alt: string }) {
  const [shown, setShown] = useState(false);
  if (!qr) return null;
  return (
    <>
      <button
        type="button"
        className="btn btn--ghost btn--small"
        onClick={() => setShown((v) => !v)}
      >
        {shown ? "Скрыть QR" : "Показать QR"}
      </button>
      {shown && (


        <div style={{ flexBasis: "100%", order: 99 }}>
          <img
            src={qr}
            alt={alt}
            style={{
              display: "block",
              width: "100%",
              maxWidth: 220,
              margin: "10px auto 0",
              borderRadius: "var(--radius)",
              background: "#fff",
              padding: 8,
            }}
          />
        </div>
      )}
    </>
  );
}


export function MobileDelivery({ cfg }: { cfg: AdminMobilePass }) {
  if (!cfg.entry_code) {
    return <span className="field__hint">Код пропуска недоступен.</span>;
  }
  return (
    <>
      <Field label="Код мобильного пропуска" wide style={{ marginBottom: 12 }}>
        {(id) => (
          <input
            id={id}
            className="input mono"
            type="text"
            readOnly
            value={cfg.entry_code ?? ""}
          />
        )}
      </Field>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <QrToggle qr={cfg.qr_code} alt="QR абонемента" />
        <CopyBtn text={cfg.entry_code} label="Копировать код" />
      </div>
    </>
  );
}


export function CardDelivery({ cfg }: { cfg: AdminCardPass }) {
  return <div>Номер RFID-карты · <strong>{cfg.card_number || "Не назначена"}</strong></div>;
}

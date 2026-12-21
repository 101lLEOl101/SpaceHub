
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  subscriptionsApi,
  type AdminSubscription,
  type SubUsage,
} from "../../api/manage/subscriptions";
import { MobileDelivery, CardDelivery } from "./PassDelivery";
import {
  Collapsible,
  Dot,
  ProtocolBadge,
  fmtDuration,
  fmtDate,
  fmtExpires,
} from "./ui";


export function useSubUsage(subs: { id: number }[] | undefined): SubUsage {
  const [usage, setUsage] = useState<SubUsage>({});
  const key = (subs ?? []).map((s) => s.id).join(",");
  useEffect(() => {
    if (!key) return;
    subscriptionsApi
      .usage(key.split(",").map(Number))
      .then((t) => setUsage((prev) => ({ ...prev, ...t })))
      .catch(() => {});
  }, [key]);
  return usage;
}

function DlItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="field__label">{label}</dt>
      <dd style={{ margin: 0, fontSize: "13.5px" }}>{children}</dd>
    </div>
  );
}

const DIVIDER = {
  marginTop: 14,
  paddingTop: 14,
  borderTop: "1px dashed var(--border)",
} as const;

export default function SubscriptionAccordion({
  sub,
  usage,
  defaultOpen,
  onOpenCard,
  showOwner = false,
  showInvite = true,
}: {
  sub: AdminSubscription;
  usage: SubUsage;
  defaultOpen?: boolean;

  onOpenCard: (id: number) => void;

  showOwner?: boolean;

  showInvite?: boolean;
}) {
  const t = usage[String(sub.id)];
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      title={
        <>
          {sub.name}{" "}
          <span className="protos">
            {sub.protocols.map((p) => (
              <ProtocolBadge key={p} protocol={p} />
            ))}
          </span>
          {sub.plan && (
            <span className="dim" style={{ fontWeight: 400, fontSize: "12.5px" }}>
              тариф «{sub.plan.name}»
            </span>
          )}
        </>
      }
      meta={
        <>
          <Dot color={sub.is_active ? "green" : "gray"} />
          {sub.is_active ? "активна" : "не активна"}
        </>
      }
    >
      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: "12px 20px",
          margin: 0,
        }}
      >
        <DlItem label="Тариф">{sub.plan?.name ?? "—"}</DlItem>
        <DlItem label="Действует до">{fmtExpires(sub.expires_at)}</DlItem>
        <DlItem label="Оформлена">{fmtDate(sub.created_at)}</DlItem>
        <DlItem label="Время">
          <span className="mono">{t?.available ? fmtDuration(t.used_minutes) : "—"}</span>
        </DlItem>
        {showOwner && (
          <DlItem label="Владелец">
            {sub.user ? (
              <Link className="cell-link" to={`/manage/users/${sub.user.id}`}>
                {sub.user.username}
              </Link>
            ) : (
              "— без владельца"
            )}
          </DlItem>
        )}
        {showInvite && sub.invite && (
          <DlItem label="Приглашение">
            <Link className="cell-link" to={`/manage/invites/${sub.invite.id}`}>
              {sub.invite.recipient_label || `${sub.invite.token.slice(0, 8)}…`}
            </Link>
          </DlItem>
        )}
      </dl>


      {(sub.mobile_passes ?? []).map((c) => (
        <div key={`v${c.id}`} style={DIVIDER}>
          <div
            className="field__label"
            style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}
          >
            <ProtocolBadge protocol="mobile" /> {c.zone_names.join(" · ")}
            <Dot color={c.is_active ? "green" : "gray"} />
          </div>
          <MobileDelivery cfg={c} />
        </div>
      ))}
      {(sub.card_passes ?? []).map((c) => (
        <div key={`w${c.id}`} style={DIVIDER}>
          <div
            className="field__label"
            style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}
          >
            <ProtocolBadge protocol="rfid" /> {c.zone_name ?? "—"}
            <Dot color={c.is_active ? "green" : "gray"} />
          </div>
          <CardDelivery cfg={c} />
        </div>
      ))}

      <div style={{ ...DIVIDER, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => onOpenCard(sub.id)}
        >
          Открыть карточку (правки, revoke)
        </button>
      </div>
    </Collapsible>
  );
}

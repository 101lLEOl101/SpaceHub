
import type { ReactNode } from "react";
import type { AdminUser } from "../../api/manage/users";

const TG_ICON = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M21.9 4.3 18.7 19.4c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1-1 .2-1.5L20.5 2.9c.9-.3 1.6.2 1.4 1.4z" />
  </svg>
);
const GOOGLE_ICON = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" />
    <path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" opacity=".75" />
    <path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14z" opacity=".55" />
    <path d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z" opacity=".9" />
  </svg>
);
const KEY_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <circle cx="8" cy="15" r="4" />
    <path d="m10.8 12.2 9.2-9.2M17 6l3 3M15 8l2 2" />
  </svg>
);


export default function LinkBadges({ u }: { u: Pick<AdminUser, "has_telegram" | "has_google" | "has_password"> }) {
  const items = [
    u.has_telegram && { key: "tg", icon: TG_ICON, label: "TG" },
    u.has_google && { key: "google", icon: GOOGLE_ICON, label: "Google" },
    u.has_password && { key: "pw", icon: KEY_ICON, label: "пароль" },
  ].filter(Boolean) as { key: string; icon: ReactNode; label: string }[];
  if (!items.length) return <span className="dim">—</span>;
  return (
    <span className="link-badges" aria-label={items.map((i) => i.label).join(" · ")}>
      {items.map((i) => (
        <span key={i.key} className={`link-badge link-badge--${i.key}`} title={i.label}>
          {i.icon}
          {i.label}
        </span>
      ))}
    </span>
  );
}

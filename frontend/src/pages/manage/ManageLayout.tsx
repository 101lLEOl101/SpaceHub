
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import ThemeToggle from "../../components/ThemeToggle";
import { fetchOverview, type Overview } from "../../api/manage/overview";
import { useAuth } from "../../store/auth";
import { useAutoRefresh } from "../../components/manage/ui";
import "./admin.css";

interface CountersCtx {
  overview: Overview | null;
  refresh: () => void;

  acsIssues: number | null;
  setRwIssues: (n: number | null) => void;
}

const ManageCountersContext = createContext<CountersCtx>({
  overview: null,
  refresh: () => {},
  acsIssues: null,
  setRwIssues: () => {},
});

export function useManageCounters() {
  return useContext(ManageCountersContext);
}

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const ICONS = {
  dash: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  subs: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  ),
  plans: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M20.59 13.41 13.42 20.6a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  ),
  invites: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  ),
  groups: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <rect x="2" y="2" width="20" height="8" rx="2" />
      <rect x="2" y="14" width="20" height="8" rx="2" />
      <line x1="6" y1="6" x2="6.01" y2="6" />
      <line x1="6" y1="18" x2="6.01" y2="18" />
    </svg>
  ),
  news: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
      <path d="M18 14h-8M15 18h-5M10 6h8v4h-8z" />
    </svg>
  ),
  install: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <path d="M12 7v7M9 11l3 3 3-3" />
    </svg>
  ),
  sync: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  ),
  pulse: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  passes: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M12 2 4 6v6c0 5 3.4 9.4 8 10 4.6-.6 8-5 8-10V6l-8-4z" />
    </svg>
  ),
  back: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  ),
  out: (
    <svg viewBox="0 0 24 24" {...stroke}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  burger: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  ),
};

interface NavItem {
  to: string;
  label: string;
  icon: keyof typeof ICONS;
  countKey?: keyof Pick<
    Overview,
    "users" | "subscriptions_active" | "plans" | "invites_open" | "zones"
  >;
  end?: boolean;

  alertKey?: "acsIssues";
}

const NAV_MAIN: NavItem[] = [
  { to: "/manage", label: "Обзор", icon: "dash", end: true },
  { to: "/manage/users", label: "Резиденты", icon: "users", countKey: "users" },
  { to: "/manage/subscriptions", label: "Абонементы", icon: "subs", countKey: "subscriptions_active" },
  { to: "/manage/plans", label: "Тарифы", icon: "plans", countKey: "plans" },
  { to: "/manage/invites", label: "Приглашения", icon: "invites", countKey: "invites_open" },
  { to: "/manage/groups", label: "Группы доступа", icon: "groups", countKey: "zones" },
];

const NAV_SYNC: NavItem[] = [
  { to: "/manage/acs", label: "Сверка пропусков", icon: "sync", alertKey: "acsIssues" },
  { to: "/manage/monitoring", label: "Мониторинг", icon: "pulse" },
];

const NAV_CONTENT: NavItem[] = [
  { to: "/manage/news", label: "Новости", icon: "news" },
  { to: "/manage/install", label: "Инструкции", icon: "install" },
  { to: "/manage/passes", label: "Пропуска", icon: "passes" },
];

function NavLinks({
  items,
  overview,
  acsIssues,
}: {
  items: NavItem[];
  overview: Overview | null;
  acsIssues?: number | null;
}) {
  return (
    <nav className="admin-side__nav">
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end}>
          {ICONS[n.icon]}
          <span>{n.label}</span>
          {n.countKey && overview && (
            <span className="count">{overview[n.countKey]}</span>
          )}
          {n.alertKey && acsIssues != null && (
            <span
              className={`count count--badge${acsIssues ? " count--warn" : " count--ok"}`}
              title={acsIssues ? `Расхождений с панелью: ${acsIssues}` : "Совпадает с панелью"}
            >
              {acsIssues || "✓"}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function Brand({ className }: { className: string }) {
  return (
    <NavLink to="/manage" end className={className}>
      <span className="admin-brand__mark" aria-hidden="true" />
      SpaceHub <span className="admin-side__brand-badge">админ</span>
    </NavLink>
  );
}

export default function ManageLayout() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [acsIssues, setRwIssues] = useState<number | null>(null);
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const refresh = useCallback(() => {
    fetchOverview()
      .then(setOverview)
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useAutoRefresh(refresh);

  useEffect(() => {
    setSideOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sideOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSideOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sideOpen]);

  return (
    <div className={`admin${sideOpen ? " side-open" : ""}`}>
      <div className="admin-scrim" onClick={() => setSideOpen(false)} />
      <aside className="admin-side">
        <Brand className="admin-side__brand" />
        <div className="admin-side__group">Выдача</div>
        <NavLinks items={NAV_MAIN} overview={overview} />
        <div className="admin-side__group">Состояние</div>
        <NavLinks items={NAV_SYNC} overview={overview} acsIssues={acsIssues} />
        <div className="admin-side__group">Контент и обслуживание</div>
        <NavLinks items={NAV_CONTENT} overview={overview} />
        <div className="admin-side__footer">
          <nav className="admin-side__nav">
            <NavLink to="/" end>
              {ICONS.back}
              <span>К приложению</span>
            </NavLink>
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                logout();
                navigate("/login");
              }}
            >
              {ICONS.out}
              <span>Выйти</span>
            </a>
          </nav>
          <div className="admin-side__footer-row">
            <ThemeToggle />
          </div>
        </div>
      </aside>
      <div className="admin-col">
        <div className="admin-topbar">
          <button
            type="button"
            className="admin-topbar__burger"
            aria-label="Меню"
            onClick={() => setSideOpen((v) => !v)}
          >
            {ICONS.burger}
          </button>
          <Brand className="admin-topbar__brand" />
        </div>
        <ManageCountersContext.Provider value={{ overview, refresh, acsIssues, setRwIssues }}>
          <Outlet />
        </ManageCountersContext.Provider>
      </div>
    </div>
  );
}

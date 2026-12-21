import { NavLink } from "react-router-dom";
import { useAuth } from "../../store/auth";

const SVG_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export default function MobileNav() {
  const { user } = useAuth();

  return (
    <nav className="mobile-nav">
      <div className="mobile-nav__inner">
        <NavLink to="/" end>
          <svg {...SVG_PROPS}>
            <path d="M3 10 12 3l9 7v11h-7v-7h-4v7H3z" />
          </svg>
          Пропуска
        </NavLink>
        <NavLink to="/instructions">
          <svg {...SVG_PROPS}>
            <path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15" />
          </svg>
          Библиотека
        </NavLink>
        <NavLink to="/news">
          <svg {...SVG_PROPS}>
            <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
            <path d="M18 14h-8M15 18h-5M10 6h8v4h-8z" />
          </svg>
          Новости
        </NavLink>
        <NavLink to="/profile">
          <svg {...SVG_PROPS}>
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          Профиль
        </NavLink>
        {user?.is_staff && (
          <NavLink to="/manage">
            <svg {...SVG_PROPS}>
              <rect x="3" y="3" width="7" height="9" rx="1" />
              <rect x="14" y="3" width="7" height="5" rx="1" />
              <rect x="14" y="12" width="7" height="9" rx="1" />
              <rect x="3" y="16" width="7" height="5" rx="1" />
            </svg>
            Админка
          </NavLink>
        )}
      </div>
    </nav>
  );
}

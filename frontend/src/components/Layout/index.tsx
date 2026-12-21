import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../store/auth";
import ThemeToggle from "../ThemeToggle";
import MobileNav from "../MobileNav";
import "./style.css";

function initials(username?: string): string {
  if (!username) return "?";
  return username.slice(0, 2).toUpperCase();
}

export default function Layout() {
  const { user } = useAuth();

  return (
    <div className="layout">
      <header className="header">
        <div className="header__inner">
          <NavLink to="/" end className="header__brand">SpaceHub</NavLink>
          <nav className="header__nav">
            <NavLink to="/" end>Пропуска</NavLink>
            <NavLink to="/instructions">Библиотека</NavLink>
            <NavLink to="/news">Новости</NavLink>
            {user?.is_staff && <NavLink to="/manage">Админка</NavLink>}
          </nav>
          <span className="header__spacer"></span>
          <div className="header__user">
            <NavLink to="/profile" className="header__username">
              <span className="header__avatar">{initials(user?.username)}</span>
              <span className="header__name">{user?.username}</span>
            </NavLink>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
      <MobileNav />
    </div>
  );
}

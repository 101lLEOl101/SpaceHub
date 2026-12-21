import { Link } from "react-router-dom";


export default function NotFound() {
  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.75rem",
        textAlign: "center",
        color: "var(--text-muted)",
      }}
    >
      <div style={{ fontSize: "3rem", fontWeight: 700, color: "var(--text)" }}>404</div>
      <p>Страница не найдена</p>
      <Link to="/" style={{ color: "var(--accent-text)" }}>
        На главную
      </Link>
    </div>
  );
}

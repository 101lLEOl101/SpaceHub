
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

export default function BackLink({
  fallback,
  children,
}: {

  fallback: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const canGoBack =
    typeof window.history.state?.idx === "number" && window.history.state.idx > 0;
  return (
    <button
      type="button"
      className="backlink dim"
      onClick={() => (canGoBack ? navigate(-1) : navigate(fallback))}
    >
      ← {children}
    </button>
  );
}

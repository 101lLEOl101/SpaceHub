import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../store/auth";
import { Loader } from "./Loader";
import { isInsideTelegram } from "../utils/telegram";

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading"><Loader label="Загрузка" /></div>;
  if (!user) {

    if (isInsideTelegram()) {
      const next = encodeURIComponent(location.pathname + location.search);
      return <Navigate to={`/tg-auth?next=${next}`} replace />;
    }
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

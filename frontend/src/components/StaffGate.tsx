import { useAuth } from "../store/auth";
import { Loader } from "./Loader";
import NotFound from "../pages/NotFound";


export default function StaffGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="page-loading"><Loader label="Загрузка" /></div>;
  if (!user?.is_staff) return <NotFound />;
  return <>{children}</>;
}

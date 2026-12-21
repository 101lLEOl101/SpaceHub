import { lazy, Suspense, useEffect } from "react";
import { Routes, Route } from "react-router-dom";
import { useAuth } from "./store/auth";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login";
import LoginTg from "./pages/LoginTg";
import TgAuth from "./pages/TgAuth";
import { Loader } from "./components/Loader";
import Dashboard from "./pages/Dashboard";
import Library from "./pages/Instructions";
import ArticleDetail from "./pages/Instructions/ArticleDetail";
import News from "./pages/News";
import NewsDetail from "./pages/News/NewsDetail";
import NotFound from "./pages/NotFound";
import StaffGate from "./components/StaffGate";
const ManageLayout = lazy(() => import("./pages/manage/ManageLayout"));
const InstallEditor = lazy(() => import("./pages/manage/InstallEditor"));
const ManageDashboard = lazy(() => import("./pages/manage/Dashboard"));
const ManageUsers = lazy(() => import("./pages/manage/Users"));
const ManageUserDetail = lazy(() => import("./pages/manage/UserDetail"));
const ManageInviteDetail = lazy(() => import("./pages/manage/InviteDetail"));
const ManageSubscriptions = lazy(() => import("./pages/manage/Subscriptions"));
const ManagePlans = lazy(() => import("./pages/manage/Plans"));
const ManageInvites = lazy(() => import("./pages/manage/Invites"));
const ManageGroups = lazy(() => import("./pages/manage/Groups"));
const ManageAccessControl = lazy(() => import("./pages/manage/AccessControl"));
const ManageMonitoring = lazy(() => import("./pages/manage/Monitoring"));
const ManagePassRegistry = lazy(() => import("./pages/manage/PassRegistry"));
const ManageNews = lazy(() => import("./pages/manage/NewsAdmin"));

const Profile = lazy(() => import("./pages/Profile"));
const Register = lazy(() => import("./pages/Register"));
const SetPassword = lazy(() => import("./pages/SetPassword"));

export default function App() {
  const { loadUser } = useAuth();

  useEffect(() => {

    if (window.location.pathname.startsWith("/tg-auth")) return;
    loadUser();
  }, [loadUser]);

  return (
    <Suspense fallback={<Loader />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/login-tg" element={<LoginTg />} />
        <Route path="/tg-auth" element={<TgAuth />} />
        <Route path="/register/:token" element={<Register />} />
        <Route path="/set-password" element={<SetPassword />} />
      <Route
        path="/manage"
        element={
          <StaffGate>
            <ManageLayout />
          </StaffGate>
        }
      >
        <Route index element={<ManageDashboard />} />
        <Route path="users" element={<ManageUsers />} />
        <Route path="users/:id" element={<ManageUserDetail />} />
        <Route path="subscriptions" element={<ManageSubscriptions />} />
        <Route path="plans" element={<ManagePlans />} />
        <Route path="invites" element={<ManageInvites />} />
        <Route path="invites/:id" element={<ManageInviteDetail />} />
        <Route path="groups" element={<ManageGroups />} />
        <Route path="acs" element={<ManageAccessControl />} />
        <Route path="monitoring" element={<ManageMonitoring />} />
        <Route path="passes" element={<ManagePassRegistry />} />
        <Route path="news" element={<ManageNews />} />

        <Route
          path="install"
          element={
            <main className="admin-main">
              <InstallEditor />
            </main>
          }
        />
      </Route>
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<Dashboard />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/instructions" element={<Library />} />
          <Route path="/instructions/articles/:slug" element={<ArticleDetail />} />
          <Route path="/news" element={<News />} />
          <Route path="/news/:slug" element={<NewsDetail />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

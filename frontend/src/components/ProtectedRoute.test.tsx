import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import ProtectedRoute from "./ProtectedRoute";
import { useAuth } from "../store/auth";

function renderAt(initial = "/private") {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route
          path="/private"
          element={
            <ProtectedRoute>
              <div>secret content</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<div>login page</div>} />
        <Route path="/tg-auth" element={<div>tg auth</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.setState({ user: null, loading: true });
});

describe("ProtectedRoute", () => {
  it("shows loader while loading", () => {
    useAuth.setState({ loading: true, user: null });
    const { container } = renderAt();
    expect(container.querySelector(".page-loading")).toBeInTheDocument();
    expect(screen.queryByText("secret content")).not.toBeInTheDocument();
  });

  it("redirects to /login when not authenticated", () => {
    useAuth.setState({ loading: false, user: null });
    renderAt();
    expect(screen.getByText("login page")).toBeInTheDocument();
    expect(screen.queryByText("secret content")).not.toBeInTheDocument();
  });

  it("renders children when authenticated", () => {
    useAuth.setState({ loading: false, user: { id: 1, username: "alice" } as never });
    renderAt();
    expect(screen.getByText("secret content")).toBeInTheDocument();
  });

  it("sends Telegram Mini App to /tg-auth instead of the login form", () => {
    sessionStorage.setItem("spacehub:tgInitData", "x");
    useAuth.setState({ loading: false, user: null });
    renderAt();
    expect(screen.getByText("tg auth")).toBeInTheDocument();
    sessionStorage.clear();
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import StaffGate from "./StaffGate";
import { useAuth } from "../store/auth";

function renderGate() {
  return render(
    <MemoryRouter>
      <StaffGate>
        <div>admin content</div>
      </StaffGate>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useAuth.setState({ user: null, loading: true });
});

describe("StaffGate", () => {
  it("shows loader while loading", () => {
    useAuth.setState({ loading: true, user: null });
    const { container } = renderGate();
    expect(container.querySelector(".page-loading")).toBeInTheDocument();
  });

  it("renders NotFound (not admin) for anonymous", () => {
    useAuth.setState({ loading: false, user: null });
    renderGate();
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("renders NotFound for non-staff users (no leak)", () => {
    useAuth.setState({ loading: false, user: { id: 1, username: "bob", is_staff: false } as never });
    renderGate();
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("renders children for staff", () => {
    useAuth.setState({ loading: false, user: { id: 1, username: "root", is_staff: true } as never });
    renderGate();
    expect(screen.getByText("admin content")).toBeInTheDocument();
  });
});

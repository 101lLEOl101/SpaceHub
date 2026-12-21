import { describe, it, expect, vi, beforeEach } from "vitest";
import { useAuth } from "./auth";
import * as authApi from "../api/auth";

vi.mock("../api/auth");

const mocked = authApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useAuth.setState({ user: null, loading: true });
});

describe("useAuth store", () => {
  it("login sets user after fetchMe", async () => {
    mocked.login.mockResolvedValue(undefined);
    mocked.fetchMe.mockResolvedValue({ id: 1, username: "alice" });
    await useAuth.getState().login("alice", "pw");
    expect(useAuth.getState().user?.username).toBe("alice");
  });

  it("logout clears user and calls apiLogout", () => {
    useAuth.setState({ user: { id: 1, username: "alice" } as never });
    useAuth.getState().logout();
    expect(useAuth.getState().user).toBeNull();
    expect(mocked.logout).toHaveBeenCalled();
  });

  it("loadUser with no token sets loading false, user null", async () => {
    await useAuth.getState().loadUser();
    const s = useAuth.getState();
    expect(s.loading).toBe(false);
    expect(s.user).toBeNull();
    expect(mocked.fetchMe).not.toHaveBeenCalled();
  });

  it("loadUser with valid token loads user", async () => {
    localStorage.setItem("access", "tok");
    mocked.fetchMe.mockResolvedValue({ id: 1, username: "alice" });
    await useAuth.getState().loadUser();
    const s = useAuth.getState();
    expect(s.user?.username).toBe("alice");
    expect(s.loading).toBe(false);
  });

  it("loadUser clears user when fetchMe fails", async () => {
    localStorage.setItem("access", "tok");
    mocked.fetchMe.mockRejectedValue(new Error("401"));
    await useAuth.getState().loadUser();
    const s = useAuth.getState();
    expect(s.user).toBeNull();
    expect(s.loading).toBe(false);
  });

  it("updatePlatforms updates user", async () => {
    mocked.updateProfile.mockResolvedValue({ id: 1, username: "alice", platforms: ["exit"] });
    await useAuth.getState().updatePlatforms(["exit"]);
    expect(useAuth.getState().user?.platforms).toEqual(["exit"]);
  });
});

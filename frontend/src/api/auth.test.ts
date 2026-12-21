import { describe, it, expect, vi, beforeEach } from "vitest";
import api from "./client";
import {
  login,
  loginWithGoogle,
  setPasswordByToken,
  resetPasswordByGoogle,
  loginByTelegramInitData,
  logout,
  fetchMe,
  updateProfile,
} from "./auth";

vi.mock("./client", () => ({
  default: { post: vi.fn(), get: vi.fn(), patch: vi.fn() },
}));

const mockApi = api as unknown as {
  post: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("login", () => {
  it("stores access and refresh tokens", async () => {
    mockApi.post.mockResolvedValue({ data: { access: "a1", refresh: "r1" } });
    await login("alice", "secret");
    expect(localStorage.getItem("access")).toBe("a1");
    expect(localStorage.getItem("refresh")).toBe("r1");
    expect(mockApi.post).toHaveBeenCalledWith("/auth/token/", {
      username: "alice",
      password: "secret",
    });
  });
});

describe("loginWithGoogle", () => {
  it("posts id_token and stores tokens", async () => {
    mockApi.post.mockResolvedValue({ data: { access: "a2", refresh: "r2", ok: true } });
    await loginWithGoogle("google-id-token");
    expect(localStorage.getItem("access")).toBe("a2");
    expect(mockApi.post).toHaveBeenCalledWith("/auth/google/", { id_token: "google-id-token" });
  });
});

describe("setPasswordByToken", () => {
  it("stores tokens returned after setting password", async () => {
    mockApi.post.mockResolvedValue({ data: { access: "a3", refresh: "r3" } });
    await setPasswordByToken("reset-tok", "newpass1");
    expect(localStorage.getItem("access")).toBe("a3");
    expect(mockApi.post).toHaveBeenCalledWith("/users/set-password-by-token/", {
      token: "reset-tok",
      new_password: "newpass1",
    });
  });
});

describe("resetPasswordByGoogle", () => {
  it("stores tokens", async () => {
    mockApi.post.mockResolvedValue({ data: { access: "a4", refresh: "r4" } });
    await resetPasswordByGoogle("idtok", "newpass1");
    expect(localStorage.getItem("access")).toBe("a4");
  });
});

describe("loginByTelegramInitData", () => {
  it("posts init_data and stores tokens", async () => {
    mockApi.post.mockResolvedValue({ data: { access: "a5", refresh: "r5" } });
    await loginByTelegramInitData("raw-init-data");
    expect(localStorage.getItem("access")).toBe("a5");
    expect(mockApi.post).toHaveBeenCalledWith("/auth/telegram-init/", {
      init_data: "raw-init-data",
    });
  });
});

describe("logout", () => {
  it("clears tokens from localStorage", () => {
    localStorage.setItem("access", "x");
    localStorage.setItem("refresh", "y");
    mockApi.post.mockResolvedValue({ data: { ok: true } });
    logout();
    expect(localStorage.getItem("access")).toBeNull();
    expect(localStorage.getItem("refresh")).toBeNull();
  });

  it("revokes the refresh token on the backend", () => {
    localStorage.setItem("refresh", "r-1");
    mockApi.post.mockResolvedValue({ data: { ok: true } });
    logout();
    expect(mockApi.post).toHaveBeenCalledWith("/auth/logout/", { refresh: "r-1" });
  });
});

describe("fetchMe / updateProfile", () => {
  it("fetchMe returns user data", async () => {
    mockApi.get.mockResolvedValue({ data: { id: 1, username: "alice" } });
    const user = await fetchMe();
    expect(user.username).toBe("alice");
    expect(mockApi.get).toHaveBeenCalledWith("/users/me/");
  });

  it("updateProfile patches and returns user", async () => {
    mockApi.patch.mockResolvedValue({ data: { id: 1, username: "bob" } });
    const user = await updateProfile({ username: "bob" });
    expect(user.username).toBe("bob");
    expect(mockApi.patch).toHaveBeenCalledWith("/users/me/", { username: "bob" });
  });
});

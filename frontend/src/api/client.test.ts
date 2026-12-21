import { describe, it, expect, vi, beforeEach } from "vitest";

// Мокаем axios до импорта client.ts — нужно перехватить и create()-инстанс
// (на нём вешаются интерсепторы), и standalone axios.post (refresh-запрос).
const instance = vi.fn() as unknown as {
  (cfg: unknown): unknown;
  interceptors: {
    request: { use: ReturnType<typeof vi.fn> };
    response: { use: ReturnType<typeof vi.fn> };
  };
};
instance.interceptors = {
  request: { use: vi.fn() },
  response: { use: vi.fn() },
};
const axiosPost = vi.fn();

vi.mock("axios", () => ({
  default: { create: () => instance, post: (...a: unknown[]) => axiosPost(...a) },
}));

// Импорт после мока — регистрирует интерсепторы на instance
await import("./client");

const requestFulfilled = instance.interceptors.request.use.mock.calls[0][0];
const responseRejected = instance.interceptors.response.use.mock.calls[0][1];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("request interceptor", () => {
  it("adds Authorization header when access token present", () => {
    localStorage.setItem("access", "tok-123");
    const cfg = requestFulfilled({ headers: {} });
    expect(cfg.headers.Authorization).toBe("Bearer tok-123");
  });

  it("leaves header unset when no token", () => {
    const cfg = requestFulfilled({ headers: {} });
    expect(cfg.headers.Authorization).toBeUndefined();
  });
});

describe("response 401 interceptor", () => {
  it("refreshes token and retries original request", async () => {
    localStorage.setItem("refresh", "r1");
    axiosPost.mockResolvedValue({ data: { access: "new-access" } });
    const original = { headers: {}, _retry: undefined };
    await responseRejected({ response: { status: 401 }, config: original });
    expect(localStorage.getItem("access")).toBe("new-access");
    expect(instance).toHaveBeenCalledWith(original);
  });

  it("does not retry twice", async () => {
    const err = { response: { status: 401 }, config: { _retry: true } };
    await expect(responseRejected(err)).rejects.toBe(err);
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it("clears tokens and redirects to /login when refresh fails", async () => {
    localStorage.setItem("access", "old");
    localStorage.setItem("refresh", "r1");
    axiosPost.mockRejectedValue(new Error("refresh expired"));

    const hrefSetter = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { set href(v: string) { hrefSetter(v); } },
    });

    // После провала refresh интерсептор всё равно реджектит исходную ошибку —
    // но перед этим успевает очистить токены и инициировать редирект.
    await expect(
      responseRejected({ response: { status: 401 }, config: { headers: {} } }),
    ).rejects.toBeDefined();
    expect(localStorage.getItem("access")).toBeNull();
    expect(localStorage.getItem("refresh")).toBeNull();
    expect(hrefSetter).toHaveBeenCalledWith("/login");
  });

  it("does not redirect away from /tg-auth when refresh fails", async () => {
    localStorage.setItem("access", "old");
    localStorage.setItem("refresh", "r1");
    axiosPost.mockRejectedValue(new Error("refresh expired"));
    const hrefSetter = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/tg-auth", search: "", hash: "", set href(v: string) { hrefSetter(v); } },
    });
    await expect(
      responseRejected({ response: { status: 401 }, config: { headers: {} } }),
    ).rejects.toBeDefined();
    expect(localStorage.getItem("access")).toBeNull();
    expect(hrefSetter).not.toHaveBeenCalled();
  });

  it("passes through non-401 errors", async () => {
    const err = { response: { status: 500 }, config: {} };
    await expect(responseRejected(err)).rejects.toBe(err);
  });

  it("stores rotated refresh token from refresh response", async () => {
    localStorage.setItem("refresh", "r1");
    axiosPost.mockResolvedValue({ data: { access: "a2", refresh: "r2" } });
    await responseRejected({ response: { status: 401 }, config: { headers: {} } });
    expect(localStorage.getItem("access")).toBe("a2");
    expect(localStorage.getItem("refresh")).toBe("r2");
  });

  it("single-flight: concurrent 401s trigger only one refresh call", async () => {
    localStorage.setItem("refresh", "r1");
    let resolvePost: (v: unknown) => void = () => {};
    axiosPost.mockReturnValue(new Promise((r) => { resolvePost = r; }));

    const p1 = responseRejected({ response: { status: 401 }, config: { headers: {} } });
    const p2 = responseRejected({ response: { status: 401 }, config: { headers: {} } });
    resolvePost({ data: { access: "shared", refresh: "r2" } });
    await Promise.all([p1, p2]);

    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("access")).toBe("shared");
  });
});

describe("loginRedirectTarget", () => {
  it("skips login and public pages, sends Mini App to /tg-auth", async () => {
    const { loginRedirectTarget } = await import("./client");
    expect(loginRedirectTarget("/tg-auth")).toBeNull();
    expect(loginRedirectTarget("/register/abc")).toBeNull();
    expect(loginRedirectTarget("/login")).toBeNull();
    expect(loginRedirectTarget("/instructions")).toBe("/login");
    sessionStorage.setItem("spacehub:tgInitData", "x");
    expect(loginRedirectTarget("/instructions", "?a=1")).toBe(
      `/tg-auth?next=${encodeURIComponent("/instructions?a=1")}`,
    );
    sessionStorage.clear();
  });
});

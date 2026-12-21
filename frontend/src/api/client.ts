import axios from "axios";
import { isInsideTelegram } from "../utils/telegram";

const api = axios.create({ baseURL: "/api" });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Single-flight refresh: при ротации refresh-токенов (ROTATE_REFRESH_TOKENS +
// BLACKLIST_AFTER_ROTATION на бэке) старый refresh сжигается после первого
// использования. Если несколько запросов словят 401 одновременно, только
// первый должен обновить токены; остальные ждут тот же промис — иначе второй
// вызов пойдёт с уже blacklist'нутым refresh и разлогинит резидента.
let refreshPromise: Promise<string> | null = null;

// Страницы входа и публичные страницы сами решают, что делать без сессии.
// Жёсткий уход на /login отсюда ломал вход через Telegram: старый протухший
// токен в Mini App → 401 → /login вместо входа по initData.
const NO_LOGIN_REDIRECT = ["/login", "/login-tg", "/tg-auth", "/register", "/set-password"];

/** Куда уводить при умершей сессии: null — никуда (страница входа/публичная),
 *  в Mini App — на вход по initData с возвратом обратно, иначе — на /login. */
export function loginRedirectTarget(pathname: string, search = ""): string | null {
  if (NO_LOGIN_REDIRECT.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  if (isInsideTelegram()) return `/tg-auth?next=${encodeURIComponent(pathname + search)}`;
  return "/login";
}

function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;
  const refresh = localStorage.getItem("refresh");
  if (!refresh) return Promise.reject(new Error("no_refresh"));

  refreshPromise = axios
    .post("/api/auth/token/refresh/", { refresh })
    .then(({ data }) => {
      localStorage.setItem("access", data.access);
      // При ROTATE_REFRESH_TOKENS бэк возвращает и новый refresh — сохраняем,
      // старый уже в blacklist.
      if (data.refresh) {
        localStorage.setItem("refresh", data.refresh);
      }
      return data.access as string;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      if (localStorage.getItem("refresh")) {
        try {
          const access = await refreshAccessToken();
          original.headers.Authorization = `Bearer ${access}`;
          return api(original);
        } catch {
          localStorage.removeItem("access");
          localStorage.removeItem("refresh");
          const target = loginRedirectTarget(window.location.pathname || "/", window.location.search || "");
          if (target) window.location.href = target;
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;

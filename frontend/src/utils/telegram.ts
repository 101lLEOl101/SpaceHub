// Telegram Mini App: initData, признак «открыто в Telegram», внешние ссылки.
//
// initData Telegram кладёт в URL-фрагмент (`#tgWebAppData=…&tgWebAppVersion=…`)
// ещё до загрузки SDK. Inline-скрипт в index.html сохраняет её в sessionStorage
// при самом первом рендере — дальше роутер может поменять URL, а SDK с
// telegram.org грузится не всегда быстро. Поэтому вход не зависит от SDK.

export const TG_INIT_DATA_KEY = "spacehub:tgInitData";

interface TelegramWebApp {
  initData?: string;
  platform?: string;
  openLink?: (url: string, opts?: { try_instant_view?: boolean; try_browser?: string | boolean }) => void;
}

export function getTelegramWebApp(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

/** `tgWebAppData` из фрагмента или query строки (raw initData, как её подписал Telegram). */
export function initDataFromUrl(hash?: string, search?: string): string {
  for (const part of [hash, search]) {
    const raw = (part || "").replace(/^[#?]/, "");
    if (!raw.includes("tgWebAppData=")) continue;
    const value = new URLSearchParams(raw).get("tgWebAppData");
    if (value) return value;
  }
  return "";
}

/** initData Mini App: SDK → URL → сохранённая при старте копия. */
export function getTelegramInitData(): string {
  const tg = getTelegramWebApp();
  if (tg && typeof tg.initData === "string" && tg.initData) return tg.initData;
  const fromUrl = initDataFromUrl(window.location.hash, window.location.search);
  if (fromUrl) return fromUrl;
  try {
    return sessionStorage.getItem(TG_INIT_DATA_KEY) || "";
  } catch {
    return "";
  }
}

/** Открыто ли в Telegram Mini App. SDK создаёт `Telegram.WebApp` и в обычном
 *  браузере (platform="unknown"), поэтому смотрим на platform и initData. */
export function isInsideTelegram(): boolean {
  const tg = getTelegramWebApp();
  if (tg && typeof tg.platform === "string" && tg.platform && tg.platform !== "unknown") return true;
  return !!getTelegramInitData();
}

export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

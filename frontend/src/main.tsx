import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { GoogleOAuthProvider } from "@react-oauth/google";
import App from "./App";

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

// ─── Telegram WebApp integration ─────────────────────────────────────────
// `telegram-web-app.js` создаёт `window.Telegram.WebApp` даже в обычном
// браузере — это stub с platform="unknown" и пустым initData. Поэтому
// `if (!tg) return` НЕ фильтрует не-TG: реальное присутствие надо
// определять по `tg.platform !== "unknown"` (или непустому initData).
// Иначе класс is-tg-webapp падал и в десктопный браузер, скрывая шапку.
function isInsideTelegramWebApp(tg: any): boolean {
  if (!tg) return false;
  if (typeof tg.platform === "string" && tg.platform && tg.platform !== "unknown") {
    return true;
  }
  if (typeof tg.initData === "string" && tg.initData.length > 0) return true;
  return false;
}

// Если страница открыта внутри Telegram Mini App:
//   1. Вызываем ready()/expand(), чтобы клиент перестал показывать спиннер
//      и раскрыл webview на всю высоту.
//   2. Помечаем <html class="is-tg-webapp"> — CSS подгоняет отступы.
//   3. Если резидент ни разу не трогал ThemeToggle (нет ключа spacehub:theme),
//      ставим тему по themeParams.colorScheme — UI совпадает с темой
//      клиента (тёмный TG → тёмная SpaceHub).
//   4. Слушаем themeChanged — пока резидент не переключил тему руками,
//      следуем за TG.
async function initTelegramWebApp() {
  // SDK грузится условно (см. index.html). Ждём пока он либо загрузится,
  // либо мы убедимся, что не в Mini App — иначе window.Telegram?.WebApp
  // ещё undefined и init молча скипнется для реальных TG-резидентов.
  await (window.__tgSdkReady ?? Promise.resolve());
  const tg = (window as any)?.Telegram?.WebApp;
  if (!isInsideTelegramWebApp(tg)) return;
  try {
    tg.ready();
    tg.expand();
  } catch {
    /* ignore */
  }
  document.documentElement.classList.add("is-tg-webapp");

  const applyTgColorScheme = () => {
    if (localStorage.getItem("spacehub:theme")) return;
    const scheme = tg.colorScheme === "light" ? "light" : "dark";
    document.documentElement.classList.toggle("light", scheme === "light");
  };
  applyTgColorScheme();
  try {
    tg.onEvent?.("themeChanged", applyTgColorScheme);
  } catch {
    /* ignore */
  }
}

initTelegramWebApp();

const tree = (
  <BrowserRouter>
    <App />
  </BrowserRouter>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {googleClientId ? (
      <GoogleOAuthProvider clientId={googleClientId}>{tree}</GoogleOAuthProvider>
    ) : (
      tree
    )}
  </StrictMode>
);

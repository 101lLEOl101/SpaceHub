import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { loginByTelegramToken } from "../../api/auth";
import { useAuth } from "../../store/auth";
import "./style.css";

const ERRORS: Record<string, string> = {
  invalid_token: "Ссылка уже использована или недействительна.",
  token_expired: "Срок действия ссылки истёк (60 секунд). Запросите новую в боте.",
  missing_token: "В ссылке нет токена.",
};

// Telegram WebApp API подгружается через <script> в index.html. Здесь
// мягко используем его (если есть) — чтобы внутри Mini App webview
// сразу был fullscreen и тёмная тема, без попытки требовать наличие.
function initTelegramWebApp() {
  const tg = (window as any)?.Telegram?.WebApp;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
  } catch {
    // API мог измениться — молча игнорируем
  }
}

export default function LoginTg() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const { loadUser } = useAuth();

  const [error, setError] = useState("");
  // useEffect в Strict Mode дёргается дважды → токен «сгорает» с первого вызова,
  // второй вернёт 410. Защищаемся через ref-флаг.
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    initTelegramWebApp();

    if (!token) {
      setError(ERRORS.missing_token);
      return;
    }

    // Идемпотентность для WebApp: резидент может закрыть и снова открыть
    // ту же кнопку «Войти» в чате. Первый клик сжёг токен и положил JWT
    // в localStorage; второй клик с тем же URL получит 410, но JWT
    // уже есть — просто идём на дашборд, не показывая ошибку.
    const hadJwtBefore = !!localStorage.getItem("access");

    (async () => {
      try {
        await loginByTelegramToken(token);
        await loadUser();
        navigate("/", { replace: true });
      } catch (err: any) {
        const code = err?.response?.data?.error;

        if (
          (code === "invalid_token" || code === "token_expired") &&
          hadJwtBefore
        ) {
          // Повторное открытие WebApp с уже использованным токеном.
          // loadUser сам обновит access через refresh-токен, если надо.
          try {
            await loadUser();
            navigate("/", { replace: true });
            return;
          } catch {
            // JWT тоже умер — падаем в общую ветку с сообщением ниже.
          }
        }

        setError(
          (code && ERRORS[code]) ||
            "Не удалось войти. Вернитесь в бот и нажмите «Открыть личный кабинет» ещё раз."
        );
      }
    })();
  }, [token, navigate, loadUser]);

  return (
    <div className="login-tg-page">
      <div className="login-tg-card">
        <h1>SpaceHub</h1>
        {error ? (
          <>
            <div className="login-tg-card__error">{error}</div>
            <p className="login-tg-card__hint">
              Откройте Telegram-бот и нажмите «Открыть личный кабинет»
              ещё раз — ссылка одноразовая и действует 60 секунд.
            </p>
            <Link to="/login" className="btn">
              На страницу входа
            </Link>
          </>
        ) : (
          <p className="login-tg-card__hint">Входим...</p>
        )}
      </div>
    </div>
  );
}

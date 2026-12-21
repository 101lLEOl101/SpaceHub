import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { loginByTelegramInitData } from "../../api/auth";
import { useAuth } from "../../store/auth";
import { Loader } from "../../components/Loader";
import { getTelegramInitData, safeNext } from "../../utils/telegram";
import "./style.css";

const ERRORS: Record<string, string> = {
  missing_init_data:
    "Нет данных авторизации Telegram — откройте сайт через кнопку «Открыть личный кабинет» в боте.",
  invalid_signature:
    "Telegram-подпись не прошла проверку. Закройте окно и нажмите кнопку «Открыть личный кабинет» в боте ещё раз.",
  stale_init_data:
    "Сессия Telegram устарела. Закройте окно и нажмите кнопку «Открыть личный кабинет» в боте ещё раз.",
  invalid_auth_date: "Битая метка времени Telegram.",
  missing_user: "Нет данных пользователя в initData.",
  user_not_found:
    "Ваш Telegram не привязан ни к одному аккаунту. Зарегистрируйтесь по инвайт-ссылке.",
  not_configured: "Авторизация через Telegram не настроена на сервере.",
};

function initTelegramWebApp() {
  const tg = (window as any)?.Telegram?.WebApp;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
  } catch {
    /* ignore */
  }
}

export default function TgAuth() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const { loadUser } = useAuth();

  const [error, setError] = useState("");
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const hadJwtBefore = !!localStorage.getItem("access");

    (async () => {
      // initData берём из URL (сохранена inline-скриптом index.html) — SDK
      // ждём, только если её там нет: SDK с telegram.org бывает медленным.
      let initData = getTelegramInitData();
      if (!initData) {
        await (window.__tgSdkReady ?? Promise.resolve());
        initData = getTelegramInitData();
      }
      void (window.__tgSdkReady ?? Promise.resolve()).then(initTelegramWebApp);

      const enter = async () => {
        await loadUser();
        if (!useAuth.getState().user) throw new Error("no_user");
        navigate(next, { replace: true });
      };

      // Страница открыта НЕ через Telegram WebApp (нет initData), но в
      // localStorage уже есть JWT — резидент логинился раньше и просто заглянул
      // на /tg-auth напрямую. Идём дальше.
      if (!initData && hadJwtBefore) {
        try {
          await enter();
          return;
        } catch {
          /* JWT умер — падаем в общую ветку */
        }
      }

      if (!initData) {
        setError(ERRORS.missing_init_data);
        return;
      }

      try {
        await loginByTelegramInitData(initData);
        await enter();
      } catch (err: any) {
        const code = err?.response?.data?.error;
        // Если бэкенд отверг initData (stale и т.п.), но у резидента ещё есть
        // рабочий JWT — зайдём по нему.
        if (hadJwtBefore && localStorage.getItem("access")) {
          try {
            await enter();
            return;
          } catch {
            /* пропускаем */
          }
        }
        setError(
          (code && ERRORS[code]) ||
            "Не удалось войти. Закройте окно и попробуйте снова."
        );
      }
    })();
  }, [navigate, loadUser, next]);

  return (
    <div className="tg-auth-page">
      <div className="tg-auth-card">
        <h1>SpaceHub</h1>
        {error ? (
          <>
            <div className="tg-auth-card__error">{error}</div>
            <Link to="/login" className="btn">
              На страницу входа
            </Link>
          </>
        ) : (
          <div className="tg-auth-card__loading">
            <Loader label="Входим" size={72} />
          </div>
        )}
      </div>
    </div>
  );
}

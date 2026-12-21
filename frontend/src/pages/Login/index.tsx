import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { GoogleLogin, type CredentialResponse } from "@react-oauth/google";
import { useAuth } from "../../store/auth";
import { resetPasswordByGoogle } from "../../api/auth";
import ThemeToggle from "../../components/ThemeToggle";
import PasswordStrength from "../../components/PasswordStrength";
import "./style.css";

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

const RESET_ERRORS: Record<string, string> = {
  password_too_short: "Пароль должен быть не короче 8 символов",
  email_not_verified: "Email в Google-аккаунте не подтверждён",
  invalid_token: "Google отклонил токен",
  google_not_configured: "Google-вход не настроен на сервере",
  user_not_found: "К этому Google-аккаунту не привязан ни один профиль",
};

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [telegramOnly, setTelegramOnly] = useState<string | null>(null);
  const { login, loginWithGoogle, loadUser } = useAuth();
  const navigate = useNavigate();

  const [showReset, setShowReset] = useState(false);
  const [resetNew, setResetNew] = useState("");
  const [resetNew2, setResetNew2] = useState("");
  const [resetMsg, setResetMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setTelegramOnly(null);
    try {
      await login(username, password);
      navigate("/");
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.reason === "telegram_only") {
        setTelegramOnly(data.bot_url || "");
      } else {
        setError("Неверный логин или пароль");
      }
    }
  };

  const handleGoogle = async (cred: CredentialResponse) => {
    if (!cred.credential) {
      setError("Не удалось получить токен Google");
      return;
    }
    setError("");
    try {
      await loginWithGoogle(cred.credential);
      navigate("/");
    } catch (err: any) {
      const code = err.response?.data?.error;
      if (code === "user_not_found") {
        setError("Этот Google-аккаунт не зарегистрирован. Используйте инвайт-ссылку.");
      } else if (code === "email_not_verified") {
        setError("Email в Google-аккаунте не подтверждён");
      } else {
        setError("Не удалось войти через Google");
      }
    }
  };

  const handleGoogleReset = async (cred: CredentialResponse) => {
    if (!cred.credential) return;
    setResetMsg(null);
    if (resetNew.length < 8) {
      setResetMsg({ kind: "err", text: "Пароль должен быть не короче 8 символов" });
      return;
    }
    if (resetNew !== resetNew2) {
      setResetMsg({ kind: "err", text: "Пароли не совпадают" });
      return;
    }
    setResetBusy(true);
    try {
      await resetPasswordByGoogle(cred.credential, resetNew);
      await loadUser();
      navigate("/");
    } catch (err: any) {
      const code = err.response?.data?.error;
      setResetMsg({
        kind: "err",
        text: RESET_ERRORS[code] || "Не удалось сбросить пароль",
      });
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-page__theme">
        <ThemeToggle />
      </div>

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-card__head">
          <div className="brand-mark">
            <span className="brand-mark__dot"></span>SpaceHub
          </div>
          <h1>Кабинет резидента</h1>
          <p>Для регистрации откройте приглашение от администратора.</p>
        </div>

        <div className="auth-form">
          {error && <div className="msg msg--err">{error}</div>}
          {telegramOnly !== null && (
            <div className="tg-only">
              <p>
                У вашего аккаунта нет пароля для веб-страницы — вход
                только через Telegram-бот. Откройте бота и нажмите
                «Открыть личный кабинет».
              </p>
              {telegramOnly && (
                <a
                  href={telegramOnly}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--block"
                >
                  Перейти в бот
                </a>
              )}
            </div>
          )}

          <div className="field">
            <label className="field__label" htmlFor="login-username">Логин</label>
            <input
              id="login-username"
              className="input"
              type="text"
              placeholder="Логин"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="login-password">Пароль</label>
            <input
              id="login-password"
              className="input"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="auth-form__row">
            <button type="submit" className="btn">Войти</button>
            {googleClientId && (
              <button
                type="button"
                className="auth-form__link"
                onClick={() => setShowReset((v) => !v)}
                aria-expanded={showReset}
              >
                {showReset ? "Скрыть" : "Забыли пароль?"}
              </button>
            )}
          </div>

          {showReset && googleClientId && (
            <div className="reset-panel">
              <div className="reset-panel__title">Сброс пароля через Google</div>
              <p className="reset-panel__hint">
                Введите новый пароль и подтвердите личность через Google.
                Пароль обновится, если этот Google-аккаунт привязан к вашему профилю.
              </p>
              <div className="field">
                <label className="field__label" htmlFor="reset-new">Новый пароль</label>
                <input
                  id="reset-new"
                  className="input"
                  type="password"
                  placeholder="Минимум 8 символов"
                  value={resetNew}
                  onChange={(e) => setResetNew(e.target.value)}
                  minLength={8}
                  disabled={resetBusy}
                  autoComplete="new-password"
                />
                <PasswordStrength password={resetNew} />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="reset-new2">Повторите пароль</label>
                <input
                  id="reset-new2"
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={resetNew2}
                  onChange={(e) => setResetNew2(e.target.value)}
                  minLength={8}
                  disabled={resetBusy}
                  autoComplete="new-password"
                />
              </div>
              {resetMsg && (
                <div className={`msg msg--${resetMsg.kind}`}>{resetMsg.text}</div>
              )}
              <div className="auth-google">
                <GoogleLogin
                  onSuccess={handleGoogleReset}
                  onError={() =>
                    setResetMsg({ kind: "err", text: "Ошибка Google" })
                  }
                  theme="filled_black"
                  text="continue_with"
                  shape="rectangular"
                  locale="ru"
                />
              </div>
            </div>
          )}

          {googleClientId && (
            <>
              <div className="divider"><span>или</span></div>
              <div className="auth-google">
                <GoogleLogin
                  onSuccess={handleGoogle}
                  onError={() => setError("Ошибка Google")}
                  theme="filled_black"
                  text="signin_with"
                  shape="rectangular"
                  locale="ru"
                />
              </div>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

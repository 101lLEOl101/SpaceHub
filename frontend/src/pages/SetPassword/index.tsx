import { useState, useEffect, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { setPasswordByToken } from "../../api/auth";
import { useAuth } from "../../store/auth";
import ThemeToggle from "../../components/ThemeToggle";
import PasswordStrength from "../../components/PasswordStrength";
import "./style.css";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_token: "Ссылка недействительна или уже использована.",
  token_expired: "Срок действия ссылки истёк. Запросите новую в боте.",
  missing_token: "Токен не найден в ссылке.",
  password_too_short: "Пароль должен быть не короче 8 символов.",
  password_too_weak: "Пароль слишком простой — избегайте распространённых и полностью числовых.",
};

export default function SetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const { loadUser } = useAuth();

  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setError("В ссылке нет токена. Запросите новую в боте.");
    }
  }, [token]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Пароль должен быть не короче 8 символов.");
      return;
    }
    if (password !== password2) {
      setError("Пароли не совпадают.");
      return;
    }
    setBusy(true);
    try {
      await setPasswordByToken(token, password);
      await loadUser();
      navigate("/");
    } catch (err: any) {
      const code = err?.response?.data?.error;
      setError(
        (code && ERROR_MESSAGES[code]) ||
          "Не удалось установить пароль. Попробуйте позже."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-page__theme"><ThemeToggle /></div>

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-card__head">
          <div className="brand-mark">
            <span className="brand-mark__dot"></span>SpaceHub
          </div>
          <h1>Задайте пароль</h1>
          <p>
            Установите пароль, чтобы входить в личный кабинет
            с этого устройства и других браузеров.
          </p>
        </div>

        <div className="auth-form">
          {error && <div className="msg msg--err">{error}</div>}

          <div className="field">
            <label className="field__label" htmlFor="sp-new">Новый пароль</label>
            <input
              id="sp-new"
              className="input"
              type="password"
              placeholder="Минимум 8 символов"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
              disabled={!token || busy}
              autoComplete="new-password"
            />
            <PasswordStrength password={password} />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="sp-new2">Повторите пароль</label>
            <input
              id="sp-new2"
              className="input"
              type="password"
              placeholder="••••••••"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              minLength={8}
              required
              disabled={!token || busy}
              autoComplete="new-password"
            />
          </div>

          <button type="submit" className="btn btn--block" disabled={!token || busy}>
            {busy ? "Сохранение..." : "Сохранить пароль"}
          </button>
        </div>
      </form>
    </div>
  );
}

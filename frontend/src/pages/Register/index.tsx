import { useEffect, useState, type FormEvent } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { GoogleLogin, type CredentialResponse } from "@react-oauth/google";
import {
  fetchInviteInfo,
  registerWithInvite,
  registerWithInviteGoogle,
} from "../../api/invites";
import { useAuth } from "../../store/auth";
import ThemeToggle from "../../components/ThemeToggle";
import PasswordStrength from "../../components/PasswordStrength";
import { Loader } from "../../components/Loader";
import "./style.css";

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export default function Register() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { loadUser } = useAuth();

  const [status, setStatus] = useState<"loading" | "valid" | "invalid" | "used">("loading");
  const [plan, setPlan] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetchInviteInfo(token)
      .then((data) => {
        setPlan(data.plan + (data.expires_at ? " · до " + new Date(data.expires_at).toLocaleDateString("ru-RU") : ""));
        setStatus("valid");
      })
      .catch((err) => {
        if (err.response?.status === 410) setStatus("used");
        else setStatus("invalid");
      });
  }, [token]);


  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError("");
    if (password.length < 8) {
      setError("Пароль должен быть не короче 8 символов");
      return;
    }
    if (password !== password2) {
      setError("Пароли не совпадают");
      return;
    }
    setSubmitting(true);
    try {
      const data = await registerWithInvite(token, username, password);
      localStorage.setItem("access", data.access);
      localStorage.setItem("refresh", data.refresh);
      await loadUser();
      navigate("/");
    } catch (err: any) {
      const code = err.response?.data?.error;
      if (code === "username_taken") setError("Это имя уже занято");
      else if (code === "invite_exhausted") setError("Инвайт больше не действителен");
      else if (err.response?.data?.password) setError("Выберите более сложный пароль");
      else setError("Ошибка регистрации. Попробуйте ещё раз.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async (cred: CredentialResponse) => {
    if (!token) return;
    if (!cred.credential) {
      setError("Не удалось получить токен Google");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const data = await registerWithInviteGoogle(token, cred.credential);
      localStorage.setItem("access", data.access);
      localStorage.setItem("refresh", data.refresh);
      await loadUser();
      navigate("/");
    } catch (err: any) {
      const code = err.response?.data?.error;
      if (code === "already_registered") {
        setError("Этот Google-аккаунт уже зарегистрирован. Войдите через страницу входа.");
      } else if (code === "email_already_used") {
        setError("Пользователь с таким email уже существует");
      } else if (code === "email_not_verified") {
        setError("Email в Google-аккаунте не подтверждён");
      } else if (code === "invite_exhausted") {
        setError("Инвайт больше не действителен");
      } else {
        setError("Ошибка регистрации через Google");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (status === "invalid" || status === "used") {
    return <div className="auth-page"><div className="auth-card">
      <h1>Приглашение недоступно</h1>
      <p>Попросите организатора прислать новую ссылку.</p>
      <a className="btn" href="/">Вернуться в коворкинг</a>
    </div></div>;
  }

  if (status === "loading") {
    return <div className="page-loading"><Loader label="Проверяем ссылку" /></div>;
  }

  return (
    <div className="auth-page">
      <div className="auth-page__theme"><ThemeToggle /></div>

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-card__head">
          <div className="brand-mark">
            <span className="brand-mark__dot"></span>SpaceHub
          </div>
          <h1>Приглашение в коворкинг</h1>
          <p>Создайте аккаунт, чтобы стать резидентом</p>
        </div>

        {plan && (
          <div className="invite-summary">
            <div className="invite-summary__icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </div>
            <div>
              <div className="invite-summary__title">
                {plan}
              </div>
              <div className="invite-summary__hint">
                Пропуска появятся в кабинете после регистрации
              </div>
            </div>
          </div>
        )}

        <div className="auth-form">
          {error && <div className="msg msg--err">{error}</div>}

          <div className="field">
            <label className="field__label" htmlFor="reg-username">Логин</label>
            <input
              id="reg-username"
              className="input"
              type="text"
              placeholder="Логин"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              minLength={3}
              required
              autoComplete="username"
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="reg-password">Пароль</label>
            <input
              id="reg-password"
              className="input"
              type="password"
              placeholder="Минимум 8 символов"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
              autoComplete="new-password"
            />
            <PasswordStrength password={password} />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="reg-password2">Повторите пароль</label>
            <input
              id="reg-password2"
              className="input"
              type="password"
              placeholder="••••••••"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              minLength={8}
              required
              autoComplete="new-password"
            />
          </div>

          <button type="submit" className="btn btn--block" disabled={submitting}>
            {submitting ? "Регистрация..." : "Создать аккаунт"}
          </button>

          {googleClientId && (
            <>
              <div className="divider"><span>или</span></div>
              <div className="auth-google">
                <GoogleLogin
                  onSuccess={handleGoogle}
                  onError={() => setError("Ошибка Google")}
                  theme="filled_black"
                  text="signup_with"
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

import { useEffect, useState, type FormEvent } from "react";
import { GoogleLogin, type CredentialResponse } from "@react-oauth/google";
import { useAuth } from "../../store/auth";
import {
  changePassword,
  changePasswordByGoogle,
  linkGoogle,
  requestTelegramPasswordReset,
  unlinkGoogle,
  unlinkTelegram,
} from "../../api/auth";
import PasswordStrength from "../../components/PasswordStrength";
import { Loader } from "../../components/Loader";
import "./style.css";

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
const botUsername = import.meta.env.VITE_BOT_USERNAME || "";
const botUrl = `https://t.me/${botUsername}`;

type Msg = { kind: "ok" | "err"; text: string } | null;

const ERROR_MESSAGES: Record<string, string> = {
  username_taken: "Это имя уже занято",
  email_already_used: "Этот email уже используется",
  already_linked: "Google уже подключён",
  google_already_used: "Этот Google-аккаунт уже привязан к другому пользователю",
  not_linked: "Не подключено",
  password_required: "Сначала установите пароль, иначе после отвязки войти будет нечем",
  wrong_old_password: "Неверный текущий пароль",
  password_too_short: "Пароль должен быть не короче 8 символов",
  password_too_weak: "Пароль слишком простой — избегайте распространённых и полностью числовых",
  email_not_verified: "Email в Google-аккаунте не подтверждён",
  invalid_token: "Google отклонил токен",
  google_not_configured: "Google-вход не настроен на сервере",
  google_not_linked: "Google не привязан к профилю",
  google_account_mismatch: "Этот Google-аккаунт не совпадает с привязанным",
  telegram_not_linked: "Telegram не привязан к профилю",
  not_configured: "Функция не настроена на сервере",
  telegram_unreachable: "Telegram недоступен, попробуйте позже",
  telegram_send_failed: "Не удалось отправить сообщение в Telegram",
};

function readError(err: any, fallback: string): string {
  const code = err?.response?.data?.error;
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  const data = err?.response?.data;
  if (data && typeof data === "object") {
    for (const key of ["username", "email", "platforms"]) {
      const val = (data as any)[key];
      if (Array.isArray(val) && val.length) return String(val[0]);
    }
  }
  return fallback;
}

function initials(username?: string): string {
  if (!username) return "?";
  return username.slice(0, 2).toUpperCase();
}

function formatJoined(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function GoogleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 18 18">
      <path d="M17.64 9.2c0-.64-.06-1.25-.17-1.84H9v3.48h4.84c-.21 1.13-.85 2.08-1.81 2.72v2.26h2.92c1.71-1.57 2.69-3.89 2.69-6.62z" fill="#4285F4" />
      <path d="M9 18c2.43 0 4.47-.81 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.95v2.33A9 9 0 0 0 9 18z" fill="#34A853" />
      <path d="M3.96 10.71A5.41 5.41 0 0 1 3.68 9c0-.59.1-1.17.28-1.71V4.96H.95A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.04l3-2.33z" fill="#FBBC05" />
      <path d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.59C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.68 5.18 6.66 3.58 9 3.58z" fill="#EA4335" />
    </svg>
  );
}

function TelegramIcon({ size = 22, color = "#26A5E4" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  );
}

export default function Profile() {
  const { user, loadUser, updateProfile, logout } = useAuth();

  const [username, setUsername] = useState("");
  const [profileMsg, setProfileMsg] = useState<Msg>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [pwMsg, setPwMsg] = useState<Msg>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [googleMsg, setGoogleMsg] = useState<Msg>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  const [tgMsg, setTgMsg] = useState<Msg>(null);
  const [tgBusy, setTgBusy] = useState(false);

  const [gResetNew, setGResetNew] = useState("");
  const [gResetNew2, setGResetNew2] = useState("");
  const [gResetMsg, setGResetMsg] = useState<Msg>(null);
  const [gResetBusy, setGResetBusy] = useState(false);

  const [tgResetMsg, setTgResetMsg] = useState<Msg>(null);
  const [tgResetBusy, setTgResetBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setUsername(user.username);
    }
  }, [user]);

  if (!user) return <div className="page-loading"><Loader label="Загрузка" /></div>;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileBusy(true);
    try {
      await updateProfile({ username: username.trim() });
      setProfileMsg({ kind: "ok", text: "Сохранено" });
    } catch (err) {
      setProfileMsg({ kind: "err", text: readError(err, "Не удалось сохранить") });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ kind: "err", text: "Пароль должен быть не короче 8 символов" });
      return;
    }
    if (newPassword !== newPassword2) {
      setPwMsg({ kind: "err", text: "Пароли не совпадают" });
      return;
    }
    setPwBusy(true);
    try {
      await changePassword(newPassword, user.has_password ? oldPassword : undefined);
      setPwMsg({
        kind: "ok",
        text: user.has_password ? "Пароль изменён" : "Пароль установлен",
      });
      setOldPassword("");
      setNewPassword("");
      setNewPassword2("");
      await loadUser();
    } catch (err) {
      setPwMsg({ kind: "err", text: readError(err, "Не удалось сменить пароль") });
    } finally {
      setPwBusy(false);
    }
  };

  const handleLinkGoogle = async (cred: CredentialResponse) => {
    if (!cred.credential) return;
    setGoogleMsg(null);
    setGoogleBusy(true);
    try {
      await linkGoogle(cred.credential);
      setGoogleMsg({ kind: "ok", text: "Google подключён" });
      await loadUser();
    } catch (err) {
      setGoogleMsg({ kind: "err", text: readError(err, "Не удалось подключить Google") });
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setGoogleMsg(null);
    setGoogleBusy(true);
    try {
      await unlinkGoogle();
      setGoogleMsg({ kind: "ok", text: "Google отключён" });
      await loadUser();
    } catch (err) {
      setGoogleMsg({ kind: "err", text: readError(err, "Не удалось отвязать Google") });
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleResetCredential = async (cred: CredentialResponse) => {
    if (!cred.credential) return;
    setGResetMsg(null);
    if (gResetNew.length < 8) {
      setGResetMsg({ kind: "err", text: "Пароль должен быть не короче 8 символов" });
      return;
    }
    if (gResetNew !== gResetNew2) {
      setGResetMsg({ kind: "err", text: "Пароли не совпадают" });
      return;
    }
    setGResetBusy(true);
    try {
      await changePasswordByGoogle(cred.credential, gResetNew);
      setGResetMsg({ kind: "ok", text: "Пароль обновлён" });
      setGResetNew("");
      setGResetNew2("");
      await loadUser();
    } catch (err) {
      setGResetMsg({ kind: "err", text: readError(err, "Не удалось сменить пароль") });
    } finally {
      setGResetBusy(false);
    }
  };

  const handleTelegramReset = async () => {
    setTgResetMsg(null);
    setTgResetBusy(true);
    try {
      const { ttl_minutes } = await requestTelegramPasswordReset();
      setTgResetMsg({
        kind: "ok",
        text: `Ссылка отправлена в Telegram. Действует ${ttl_minutes} мин — откройте её, чтобы задать новый пароль.`,
      });
    } catch (err) {
      setTgResetMsg({ kind: "err", text: readError(err, "Не удалось отправить ссылку") });
    } finally {
      setTgResetBusy(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    setTgMsg(null);
    setTgBusy(true);
    try {
      await unlinkTelegram();
      setTgMsg({ kind: "ok", text: "Telegram отвязан" });
      await loadUser();
    } catch (err) {
      setTgMsg({ kind: "err", text: readError(err, "Не удалось отвязать Telegram") });
    } finally {
      setTgBusy(false);
    }
  };

  const showResetSection = user.has_password && (user.has_google || user.telegram_id);

  return (
    <div>
      <div className="page-title">
        <h2>Профиль</h2>
        <span className="page-title__hint">Учётная запись и способы входа</span>
      </div>

      <div className="profile">
        <aside className="profile-side">
          <div className="profile-side__user">
            <div className="profile-side__avatar">{initials(user.username)}</div>
            <div>
              <div className="profile-side__name">{user.username}</div>
              <div className="profile-side__sub">с {formatJoined(user.date_joined)}</div>
            </div>
          </div>

          {botUsername && <div className="profile-side__cta">
            <a
              className="tg-shortcut"
              href={botUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="tg-shortcut__icon">
                <TelegramIcon size={16} color="#fff" />
              </span>
              <span className="tg-shortcut__text">
                <span className="tg-shortcut__title">Открыть бота</span>
                <span className="tg-shortcut__sub">@{botUsername} · управление через Telegram</span>
              </span>
              <svg
                className="tg-shortcut__arrow"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="7" y1="17" x2="17" y2="7" />
                <polyline points="7 7 17 7 17 17" />
              </svg>
            </a>
          </div>}

          <nav className="profile-side__nav">
            <a href="#account" className="active">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="7" r="4" />
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              </svg>
              Основные данные
            </a>
            <a href="#password">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              {user.has_password ? "Пароль" : "Установить пароль"}
            </a>
            {showResetSection && (
              <a href="#reset">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
                Сброс пароля
              </a>
            )}
            <a href="#providers">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.72-1.71" />
              </svg>
              Привязки
            </a>
            <a href="#logout">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              Выход
            </a>
          </nav>
        </aside>

        <div>
          <section className="section" id="account">
            <h3>Основные данные</h3>
            <p className="section__hint">
              Имя пользователя видно только вам и администратору.
            </p>
            <form onSubmit={handleSaveProfile} className="profile__form">
              <div className="field">
                <label className="field__label" htmlFor="profile-username">Логин</label>
                <input
                  id="profile-username"
                  className="input"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  minLength={3}
                  maxLength={30}
                  required
                />
              </div>
              {profileMsg && (
                <div className={`msg msg--${profileMsg.kind === "ok" ? "ok" : "err"}`}>
                  {profileMsg.kind === "ok" ? "✓ " : ""}{profileMsg.text}
                </div>
              )}
              <button type="submit" className="btn" disabled={profileBusy}>
                {profileBusy ? "Сохранение..." : "Сохранить"}
              </button>
            </form>
          </section>

          <section className="section" id="password">
            <h3>{user.has_password ? "Изменить пароль" : "Установить пароль для веб-страницы"}</h3>
            <p className="section__hint">
              {user.has_password
                ? "Введите текущий пароль и задайте новый. Минимальная длина — 8 символов."
                : "У вас ещё нет пароля. Установите его, чтобы входить на сайт по логину и паролю."}
            </p>
            <form onSubmit={handleChangePassword} className="profile__form">
              {user.has_password && (
                <div className="field">
                  <label className="field__label">Текущий пароль</label>
                  <input
                    className="input"
                    type="password"
                    placeholder="••••••••"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
              )}
              <div className="field">
                <label className="field__label">Новый пароль</label>
                <input
                  className="input"
                  type="password"
                  placeholder="Минимум 8 символов"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  required
                />
                <PasswordStrength password={newPassword} />
              </div>
              <div className="field">
                <label className="field__label">Повторите пароль</label>
                <input
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={newPassword2}
                  onChange={(e) => setNewPassword2(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  required
                />
              </div>
              {pwMsg && <div className={`msg msg--${pwMsg.kind === "ok" ? "ok" : "err"}`}>{pwMsg.text}</div>}
              <button type="submit" className="btn" disabled={pwBusy}>
                {pwBusy
                  ? "Сохранение..."
                  : user.has_password ? "Изменить пароль" : "Установить пароль"}
              </button>
            </form>
          </section>

          {showResetSection && (
            <section className="section" id="reset">
              <h3>Сбросить пароль</h3>
              <p className="section__hint">
                Не помните текущий пароль? Подтвердите личность через Google или
                Telegram и установите новый.
              </p>

              {user.has_google && (
                <div className="profile__reset-group">
                  <h4 className="profile__reset-sub-header">Через Google</h4>
                  <p className="profile__reset-hint">
                    Введите новый пароль и нажмите кнопку Google для подтверждения.
                  </p>
                  <div className="field">
                    <label className="field__label">Новый пароль</label>
                    <input
                      className="input"
                      type="password"
                      placeholder="Минимум 8 символов"
                      value={gResetNew}
                      onChange={(e) => setGResetNew(e.target.value)}
                      minLength={8}
                      disabled={gResetBusy}
                      autoComplete="new-password"
                    />
                    <PasswordStrength password={gResetNew} />
                  </div>
                  <div className="field">
                    <label className="field__label">Повторите пароль</label>
                    <input
                      className="input"
                      type="password"
                      placeholder="••••••••"
                      value={gResetNew2}
                      onChange={(e) => setGResetNew2(e.target.value)}
                      minLength={8}
                      disabled={gResetBusy}
                      autoComplete="new-password"
                    />
                  </div>
                  {gResetMsg && <div className={`msg msg--${gResetMsg.kind === "ok" ? "ok" : "err"}`}>{gResetMsg.text}</div>}
                  {googleClientId ? (
                    <GoogleLogin
                      onSuccess={handleGoogleResetCredential}
                      onError={() => setGResetMsg({ kind: "err", text: "Ошибка Google" })}
                      theme="filled_black"
                      text="continue_with"
                      shape="rectangular"
                      locale="ru"
                    />
                  ) : (
                    <p className="profile__reset-hint">Google-вход не настроен.</p>
                  )}
                </div>
              )}

              {user.telegram_id && (
                <div className="profile__reset-group">
                  <h4 className="profile__reset-sub-header">Через Telegram</h4>
                  <p className="profile__reset-hint">
                    Бот пришлёт одноразовую ссылку в Telegram. Откройте её и задайте новый пароль.
                  </p>
                  {tgResetMsg && <div className={`msg msg--${tgResetMsg.kind === "ok" ? "ok" : "err"}`}>{tgResetMsg.text}</div>}
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={handleTelegramReset}
                    disabled={tgResetBusy}
                  >
                    <TelegramIcon size={14} color="currentColor" />
                    {tgResetBusy ? "Отправка..." : "Отправить ссылку в Telegram"}
                  </button>
                </div>
              )}
            </section>
          )}

          <section className="section" id="providers">
            <h3>Привязки</h3>
            <p className="section__hint">
              Связанные способы входа. Google — для быстрого логина и
              восстановления, Telegram — для бота и автологина.
            </p>

            <div className="provider-row">
              <div className="provider-row__icon">
                <GoogleIcon />
              </div>
              <div>
                <div className="provider-row__title">Google</div>
                <div className={`provider-row__sub${user.has_google ? " provider-row__sub--ok" : ""}`}>
                  {user.has_google ? "подключён" : "не подключён"}
                </div>
                {!user.has_password && user.has_google && (
                  <div className="profile__reset-hint" style={{ marginTop: 6 }}>
                    Чтобы отвязать Google, сначала установите пароль выше.
                  </div>
                )}
              </div>
              <div className="provider-row__actions">
                {user.has_google ? (
                  <button
                    type="button"
                    className="btn btn--danger-ghost btn--small"
                    onClick={handleUnlinkGoogle}
                    disabled={googleBusy || !user.has_password}
                    title={!user.has_password ? "Сначала установите пароль" : undefined}
                  >
                    Отвязать
                  </button>
                ) : googleClientId ? (
                  <GoogleLogin
                    onSuccess={handleLinkGoogle}
                    onError={() => setGoogleMsg({ kind: "err", text: "Ошибка Google" })}
                    theme="filled_black"
                    text="continue_with"
                    shape="rectangular"
                    locale="ru"
                  />
                ) : (
                  <span className="profile__reset-hint">не настроен</span>
                )}
              </div>
            </div>
            {googleMsg && <div className={`msg msg--${googleMsg.kind === "ok" ? "ok" : "err"} profile__msg`}>{googleMsg.text}</div>}

            <div className="provider-row">
              <div className="provider-row__icon">
                <TelegramIcon />
              </div>
              <div>
                <div className="provider-row__title">Telegram</div>
                <div className={`provider-row__sub${user.telegram_id ? " provider-row__sub--ok" : ""}`}>
                  {user.telegram_id
                    ? `ID ${user.telegram_id} — подключён · @${botUsername}`
                    : "не подключён"}
                </div>
              </div>
              <div className="provider-row__actions">
                {user.telegram_id ? (
                  <>
                    {botUsername && <a
                      className="btn btn--small"
                      href={botUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <TelegramIcon size={14} color="currentColor" />
                      Открыть бота
                    </a>}
                    <button
                      type="button"
                      className="btn btn--danger-ghost btn--small"
                      onClick={handleUnlinkTelegram}
                      disabled={tgBusy}
                    >
                      Отвязать
                    </button>
                  </>
                ) : user.telegram_link_url ? (
                  <a
                    className="btn btn--small"
                    href={user.telegram_link_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Привязать
                  </a>
                ) : (
                  <span className="profile__reset-hint">недоступно</span>
                )}
              </div>
            </div>
            {tgMsg && <div className={`msg msg--${tgMsg.kind === "ok" ? "ok" : "err"} profile__msg`}>{tgMsg.text}</div>}
          </section>

          <section className="section" id="logout">
            <h3>Выход</h3>
            <p className="section__hint">
              Завершить сессию на этом устройстве. Войти заново можно через
              бота в Telegram, Google или по логину и паролю.
            </p>
            <button
              type="button"
              className="btn btn--danger-ghost"
              onClick={logout}
            >
              Выйти из аккаунта
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

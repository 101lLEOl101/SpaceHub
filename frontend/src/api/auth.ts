import api from "./client";
import type { User, Platform } from "../types";

interface TokenPair {
  access: string;
  refresh: string;
}

export async function login(username: string, password: string) {
  const { data } = await api.post<TokenPair>("/auth/token/", { username, password });
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export async function loginWithGoogle(idToken: string) {
  const { data } = await api.post<TokenPair & { ok: boolean; username: string }>(
    "/auth/google/",
    { id_token: idToken }
  );
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export async function fetchMe() {
  const { data } = await api.get<User>("/users/me/");
  return data;
}

export interface ProfilePatch {
  username?: string;
  email?: string | null;
  platforms?: Platform[];
}

export async function updateProfile(patch: ProfilePatch) {
  const { data } = await api.patch<User>("/users/me/", patch);
  return data;
}


function storeTokens(data: Partial<TokenPair> | undefined) {
  if (data?.access) localStorage.setItem("access", data.access);
  if (data?.refresh) localStorage.setItem("refresh", data.refresh);
}

export async function changePassword(newPassword: string, oldPassword?: string) {
  const { data } = await api.post<Partial<TokenPair>>("/users/me/change-password/", {
    new_password: newPassword,
    old_password: oldPassword ?? "",
  });
  storeTokens(data);
}

export async function changePasswordByGoogle(idToken: string, newPassword: string) {
  const { data } = await api.post<Partial<TokenPair>>(
    "/users/me/change-password-by-google/",
    { id_token: idToken, new_password: newPassword }
  );
  storeTokens(data);
}

export async function requestTelegramPasswordReset() {
  const { data } = await api.post<{ ok: boolean; ttl_minutes: number }>(
    "/users/me/request-telegram-reset/",
    {}
  );
  return data;
}

export async function resetPasswordByGoogle(idToken: string, newPassword: string) {
  const { data } = await api.post<TokenPair & { ok: boolean; username: string }>(
    "/users/reset-password-by-google/",
    { id_token: idToken, new_password: newPassword }
  );
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export async function linkGoogle(idToken: string) {
  await api.post("/users/link-google/", { id_token: idToken });
}

export async function unlinkGoogle() {
  await api.post("/users/unlink-google/", {});
}

export async function unlinkTelegram() {
  await api.post("/users/unlink-telegram/", {});
}

export async function setPasswordByToken(token: string, newPassword: string) {
  const { data } = await api.post<TokenPair & { ok: boolean; username: string }>(
    "/users/set-password-by-token/",
    { token, new_password: newPassword }
  );
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export async function loginByTelegramToken(token: string) {
  const { data } = await api.post<TokenPair & { ok: boolean; username: string }>(
    "/auth/telegram-token/",
    { token }
  );
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export async function loginByTelegramInitData(initData: string) {
  const { data } = await api.post<TokenPair & { ok: boolean; username: string }>(
    "/auth/telegram-init/",
    { init_data: initData }
  );
  localStorage.setItem("access", data.access);
  localStorage.setItem("refresh", data.refresh);
  return data;
}

export function logout() {


  const refresh = localStorage.getItem("refresh");
  if (refresh) {
    Promise.resolve(api.post("/auth/logout/", { refresh })).catch(() => {});
  }
  localStorage.removeItem("access");
  localStorage.removeItem("refresh");
}

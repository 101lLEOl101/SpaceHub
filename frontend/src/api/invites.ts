import api from "./client";

export async function fetchInviteInfo(token: string) {
  const { data } = await api.get<{ plan: string; expires_at: string | null }>(`/invites/${token}/info/`);
  return data;
}

interface InviteRegisterResponse {
  ok: boolean;
  username: string;
  access: string;
  refresh: string;
}

export async function registerWithInvite(
  token: string,
  username: string,
  password: string
) {
  const { data } = await api.post<InviteRegisterResponse>("/invites/register/", {
    token,
    username,
    password,
  });
  return data;
}

export async function registerWithInviteGoogle(token: string, idToken: string) {
  const { data } = await api.post<InviteRegisterResponse>(
    "/invites/google-register/",
    { token, id_token: idToken }
  );
  return data;
}

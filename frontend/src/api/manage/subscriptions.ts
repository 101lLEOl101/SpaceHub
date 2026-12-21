import api from "../client";
import { resource } from "./resource";


export interface AdminMobilePass {
  id: number;
  type: "mobile";
  name: string;
  description: string;
  zone_names: string[];
  entry_code: string | null;
  qr_code: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AdminCardPass {
  id: number;
  type: "rfid";
  name: string;
  description: string;
  zone_name: string | null;
  card_number: string | null;

  is_active: boolean;
  created_at: string;
}

export interface AdminSubscription {
  id: number;
  name: string;
  user: { id: number; username: string; admin_label?: string } | null;
  plan: { id: number; name: string } | null;
  invite_token: string | null;
  invite: { id: number; token: string; recipient_label: string } | null;
  protocols: string[];
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  mobile_passes?: AdminMobilePass[];
  card_passes?: AdminCardPass[];

  panel_usernames?: string[];
}

export interface SubUsage {
  [subId: string]: { used_minutes: number; available: boolean };
}

const BASE = "/passes/manage";

export const subscriptionsApi = {
  ...resource<AdminSubscription>(BASE, "subscriptions"),
  grant: (data: {
    plan: number;
    user?: number | null;
    name?: string;
    expires_at?: string | null;
  }) =>
    api
      .post<AdminSubscription>(`${BASE}/subscriptions/`, data)
      .then((r) => r.data),
  revoke: (id: number) =>
    api.post(`${BASE}/subscriptions/${id}/revoke/`).then((r) => r.data),

  updateFields: (
    id: number,
    data: {
      name?: string;
      expires_at?: string | null;
      is_active?: boolean;
      user?: number | null;
      invite?: number | null;
    },
  ) =>
    api
      .patch<AdminSubscription>(`${BASE}/subscriptions/${id}/`, data)
      .then((r) => r.data),
  usage: (ids: number[]) =>
    api
      .post<SubUsage>(`${BASE}/subscriptions/usage/`, { ids })
      .then((r) => r.data),
};

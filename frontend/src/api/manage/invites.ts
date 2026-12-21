import api from "../client";
import { resource } from "./resource";
import type { AdminSubscription } from "./subscriptions";

export interface AdminInviteSubscription {
  id: number;
  name: string;
  plan: string | null;
  mobile_count: number;
  card_count: number;
  user: string | null;
}

export interface AdminInvite {
  id: number;
  token: string;
  recipient_label: string;
  max_uses: number;
  times_used: number;
  used_by: { id: number; username: string }[];
  is_active: boolean;
  is_usable: boolean;
  created_at: string;
  subscriptions: AdminInviteSubscription[];
}


export interface AdminInviteCreated extends AdminInvite {
  created_subscription: AdminInviteSubscription | null;
}


export interface AdminInviteDetail extends Omit<AdminInvite, "subscriptions"> {
  subscriptions: AdminSubscription[];
}

const BASE = "/invites/manage";

export const invitesApi = {
  ...resource<AdminInvite>(BASE, "invites"),
  getDetail: (id: number) =>
    api.get<AdminInviteDetail>(`${BASE}/invites/${id}/`).then((r) => r.data),
  createWithPlan: (data: {
    recipient_label?: string;
    max_uses?: number;
    plan?: number | null;
    expires_at?: string | null;
  }) =>
    api.post<AdminInviteCreated>(`${BASE}/invites/`, data).then((r) => r.data),
};


export function inviteUrl(token: string): string {
  return `${window.location.origin}/register/${token}`;
}

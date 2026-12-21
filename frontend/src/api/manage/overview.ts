import api from "../client";

export interface RecentUser {
  id: number;
  username: string;
  admin_label: string;
  date_joined: string;
  has_telegram: boolean;
  has_google: boolean;
  via_invite: boolean;
}


export interface Overview {
  users: number;
  users_week: number;
  subscriptions: number;
  subscriptions_active: number;
  plans: number;
  invites_open: number;
  zones: number;
  recent_users: RecentUser[];
}

export const fetchOverview = () =>
  api.get<Overview>("/passes/manage/overview/").then((r) => r.data);

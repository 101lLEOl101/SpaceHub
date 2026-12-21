import api from "../client";
import { resource } from "./resource";
import type { AdminSubscription } from "./subscriptions";

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  admin_label: string;
  note: string;
  is_active: boolean;
  is_staff: boolean;
  date_joined: string;
  has_telegram: boolean;
  has_google: boolean;
  has_password: boolean;
  subscription_count: number;
  platforms: string[];
  subscriptions?: AdminSubscription[]; // detail only
}

const users = resource<AdminUser>("/users/manage", "users");

export const usersApi = {
  ...users,

  removeWith: (id: number, subscriptions: "revoke" | "keep") =>
    api
      .delete(`${users.url}${id}/`, { params: { subscriptions } })
      .then(() => undefined),
};

import api from "../client";
import type { Paginated } from "./resource";
import type { BulkResult } from "../../components/manage/Bulk";


export interface AdminConfigRow {
  id: number;
  type: "mobile" | "rfid";
  admin_name: string;
  user_name: string;
  user: string | null;
  user_id: number | null;

  user_label?: string;
  subscription: { id: number; name: string } | null;
  zones: string[];
  source: string;
  is_active: boolean;
  last_synced_at: string | null;
  created_at: string;
}

export const fetchAdminPasses = (params?: {
  search?: string;
  name?: string; // колонка «Пропуск» (admin_name/user_name)
  sub?: string; // колонка «Абонемент» (имя абонемента)
  user?: string; // колонка «Резидент» (логин/email/метка владельца)
  type?: string;
  zone?: number;
  active?: string; // "1" | "0"
  source?: string; // auto | manual
  ordering?: string; // [-]created | [-]synced | [-]name | [-]sub | [-]user
  page?: number;
  page_size?: number;
}) =>
  api
    .get<Paginated<AdminConfigRow>>("/passes/manage/passes/", { params })
    .then((r) => r.data);


export interface AdminConfigDetail {
  id: number;
  type: "mobile" | "rfid";
  name: string;
  description: string;
  admin_name: string;
  user_name: string;
  user: string | null;
  user_id: number | null;
  subscription: { id: number; name: string } | null;
  source: string;
  last_synced_at: string | null;
  is_active: boolean;
  created_at: string;

  zone_names?: string[];
  entry_code?: string | null;
  qr_code?: string | null;

  zone_name?: string | null;
  card_number?: string | null;
}

export const fetchAdminConfigDetail = (kind: "mobile" | "rfid", id: number) =>
  api
    .get<AdminConfigDetail>(`/passes/manage/passes/${kind}/${id}/`)
    .then((r) => r.data);


export const updateAdminConfig = (
  kind: "mobile" | "rfid",
  id: number,
  data: {
    user_name?: string;
    description?: string;
    is_active?: boolean;
    subscription?: number | null;
  },
) =>
  api
    .patch<AdminConfigDetail>(`/passes/manage/passes/${kind}/${id}/`, data)
    .then((r) => r.data);


export const deleteAdminConfig = (kind: "mobile" | "rfid", id: number) =>
  api.delete(`/passes/manage/passes/${kind}/${id}/`).then(() => undefined);


export const bulkAdminPasses = (
  action: "enable" | "disable" | "delete",
  items: { kind: "mobile" | "rfid"; id: number }[],
) =>
  api
    .post<BulkResult>("/passes/manage/passes/bulk/", { action, items })
    .then((r) => r.data);

import api from "../client";
import type { BulkResult } from "../../components/manage/Bulk";


export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}


export function resource<T extends { id: number }>(base: string, path: string) {
  const url = `${base}/${path}/`;
  return {
    url,
    list: (params?: Record<string, unknown>) =>
      api.get<T[]>(url, { params }).then((r) => r.data),
    listPaged: (params?: Record<string, unknown>) =>
      api.get<Paginated<T>>(url, { params }).then((r) => r.data),
    get: (id: number) => api.get<T>(`${url}${id}/`).then((r) => r.data),
    create: (data: Partial<T>) => api.post<T>(url, data).then((r) => r.data),
    update: (id: number, data: Partial<T>) =>
      api.patch<T>(`${url}${id}/`, data).then((r) => r.data),
    remove: (id: number) => api.delete(`${url}${id}/`).then(() => undefined),
    reorder: (ids: number[]) =>
      api.post(`${url}reorder/`, { ids }).then((r) => r.data),

    bulk: (action: string, ids: number[], params: Record<string, unknown> = {}) =>
      api.post<BulkResult>(`${url}bulk/`, { ...params, action, ids }).then((r) => r.data),
  };
}

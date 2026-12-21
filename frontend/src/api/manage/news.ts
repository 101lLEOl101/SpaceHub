import api from "../client";
import { resource } from "./resource";

export interface AdminNews {
  id: number;
  title: string;
  slug: string;
  content: string;
  cover_image: string | null;
  is_published: boolean;
  order: number;
  created_at: string;
}

const BASE = "/news/manage";

const base = resource<AdminNews>(BASE, "news");


function toForm(data: Partial<AdminNews> & { cover_file?: File | null }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(data)) {
    if (k === "cover_file" || v === undefined) continue;
    fd.append(k, typeof v === "boolean" ? String(v) : (v as string));
  }
  if (data.cover_file) fd.append("cover_image", data.cover_file);
  return fd;
}

export const newsApi = {
  ...base,
  createForm: (data: Partial<AdminNews> & { cover_file?: File | null }) =>
    api.post<AdminNews>(`${BASE}/news/`, toForm(data)).then((r) => r.data),
  updateForm: (id: number, data: Partial<AdminNews> & { cover_file?: File | null }) =>
    api.patch<AdminNews>(`${BASE}/news/${id}/`, toForm(data)).then((r) => r.data),
};

import api from "../client";
import { resource } from "./resource";

export interface AdminIcon {
  id: number;
  name: string;
  svg: string;
}
export interface AdminProtocol {
  id: number;
  code: string;
  name: string;
  order: number;
  is_active: boolean;
}

export interface AdminPlatform {
  id: number;
  protocol: number;
  key: string;
  display_name_ru: string;
  display_name_en: string;
  icon: number | null;
  order: number;
  is_active: boolean;
}
export interface AdminApp {
  id: number;
  platform: number;
  name: string;
  featured: boolean;
  icon: number | null;
  order: number;
  is_active: boolean;
}
export interface AdminBlock {
  id: number;
  app: number;
  title_ru: string;
  title_en: string;
  description_ru: string;
  description_en: string;
  icon: number | null;
  icon_color: string;
  order: number;
}
export type AdminButtonType = "external" | "passes" | "copyButton";
export interface AdminButton {
  id: number;
  block: number;
  text_ru: string;
  text_en: string;
  link: string;
  type: AdminButtonType;
  icon: number | null;
  order: number;
}
export interface AdminSettings {
  brand_title: string;
  brand_logo_url: string;
  brand_support_url: string;
  meta_title: string;
  meta_description: string;
  locales: string;
  updated_at?: string;
}

const BASE = "/help/manage";

export const iconsApi = resource<AdminIcon>(BASE, "icons");
export const protocolsApi = resource<AdminProtocol>(BASE, "protocols");
export const platformsApi = resource<AdminPlatform>(BASE, "platforms");
export const appsApi = resource<AdminApp>(BASE, "apps");
export const blocksApi = resource<AdminBlock>(BASE, "blocks");
export const buttonsApi = resource<AdminButton>(BASE, "buttons");

export const settingsApi = {
  get: () => api.get<AdminSettings>(`${BASE}/settings/`).then((r) => r.data),
  save: (data: Partial<AdminSettings>) =>
    api.patch<AdminSettings>(`${BASE}/settings/`, data).then((r) => r.data),
};

export const PLATFORM_KEYS: { key: string; label: string }[] = [
  { key: "arrival", label: "Вход" },
  { key: "exit", label: "Выход" },
  { key: "rooms", label: "Переговорные" },
  { key: "quiet", label: "Тихая зона" },
  { key: "guests", label: "Гости" },
  { key: "parking", label: "Парковка" },
  { key: "support", label: "Помощь" },
];

export function buttonTypes(_code: string): { value: AdminButtonType; label: string }[] {
  return [
    { value: "external", label: "Внешняя ссылка" },
    { value: "passes", label: "Мои пропуска" },
    { value: "copyButton", label: "Копировать текст" },
  ];
}

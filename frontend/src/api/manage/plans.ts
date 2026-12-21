import { resource } from "./resource";
import type { PanelType } from "./zones";

export interface AdminPlan {
  id: number;
  name: string;
  hours: number;
  description: string;
  zones: number[];
  zone_details: { id: number; name: string; panel_type: PanelType; is_active: boolean }[];
  is_active: boolean;
  order: number;
  subscription_count: number;
}

export const plansApi = resource<AdminPlan>("/passes/manage", "plans");

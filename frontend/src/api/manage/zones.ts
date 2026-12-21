import { resource } from "./resource";

export type PanelType = "acs" | "carddesk" | "manual";

export interface AdminZone {
  id: number;
  name: string;
  site: string;
  description: string;
  panel_type: PanelType;
  external_code: string;
  is_active: boolean;
  subscription_count: number;
}

const BASE = "/passes/manage";

export const zonesApi = resource<AdminZone>(BASE, "zones");


export function protocolOf(panelType: PanelType): string {
  if (panelType === "acs") return "mobile";
  if (panelType === "carddesk") return "rfid";
  return "manual";
}

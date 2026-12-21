import api from "../client";


export type HealthState = "ok" | "error" | "stale" | "unknown" | "disabled";

export interface HealthCheckItem {
  key: string;
  title: string;
  state: HealthState;
  error: string;
  details: Record<string, unknown>;
  checked_at: string;
  since: string;
}

export interface HealthReason {
  source: string;
  text: string;
  since: string | null;
  state: "error" | "stale";
}


export interface MonTerminal {
  id: number;
  key: string;
  name: string;
  title: string;
  address: string;
  lane: number;
  placement: string;
  nodes: string[];
  remarks: string[];
  in_panel: boolean;
  probe_from: string;
  probe_source: string;
  is_monitored: boolean;
  unprobeable: string;
  kind: string;
  provider: string;
  note: string;
  state: HealthState;

  info: string;
  reasons: HealthReason[];
  checks: HealthCheckItem[];
  checked_at: string | null;
}

export type TerminalPatch = Partial<
  Pick<MonTerminal, "name" | "probe_from" | "is_monitored" | "kind" | "provider" | "note">
> & { is_hidden?: boolean };

export interface MonNode {
  name: string;
  panel: {
    name: string;
    address: string;
    connected: boolean;
    disabled: boolean;
    message: string;
    status_change: string | null;
    users_online: number | null;
    firmware: string;
  } | null;
  state: HealthState;

  own_state: HealthState;
  reasons: HealthReason[];
  checks: HealthCheckItem[];

  terminals: string[];
}

export interface MonControl {
  name: string;
  type: "front" | "origin" | "other";
  state: HealthState;
  checks: HealthCheckItem[];
  reasons: HealthReason[];
}

export interface MonitoringStatus {
  generated_at: string;
  last_report_at: string | null;
  monitor_stale: boolean;
  panel_error: string | null;
  nodes: MonNode[];
  terminals: MonTerminal[];
  control: MonControl[];
  summary: { nodes_error: number; terminals_error: number; nodes: number; terminals: number };
}

const BASE = "/monitoring/manage";

export const monitoringApi = {
  status: () => api.get<MonitoringStatus>(`${BASE}/status/`).then((r) => r.data),
  updateTerminal: (id: number, data: TerminalPatch) =>
    api.patch(`${BASE}/terminals/${id}/`, data).then((r) => r.data),
  deleteTerminal: (id: number) => api.delete(`${BASE}/terminals/${id}/`),
};

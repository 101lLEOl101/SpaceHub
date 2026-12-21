import api from "./client";
import type { Subscription } from "../types";

export async function fetchSubscriptions() {
  const { data } = await api.get<Subscription[]>("/subscriptions/");
  return data;
}

export type SubscriptionUsage = Record<number, { used_minutes: number; available: boolean }>;


export async function fetchSubscriptionsUsage() {
  const { data } = await api.get<SubscriptionUsage>("/subscriptions/usage/");
  return data;
}


export type LocationState = "ok" | "down" | "unknown";
export interface MyLocations {
  available: boolean;
  checked_at?: string | null;
  locations: { name: string; state: LocationState }[];
}

export async function fetchMyLocations() {
  const { data } = await api.get<MyLocations>("/monitoring/locations/");
  return data;
}


export async function fetchPassQR(id: number, signal: AbortSignal) {
  const { data } = await api.get<{ qr_code: string }>("/passes/mobile/" + id + "/qr/", { signal });
  return data.qr_code;
}

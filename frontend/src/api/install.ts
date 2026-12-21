import api from "./client";
import type { InstallConfig } from "../types";

export async function fetchInstallConfig() {
  const { data } = await api.get<InstallConfig>("/help/install-config/");
  return data;
}

import api from "./client";

export type Simulation = {
  enabled: boolean;
  accounts: { id: string; name: string; kind: string; inside: boolean; sites: string[]; pass_id: number | null }[];
  terminals: { address: string; lane: number; name: string; faulty: boolean; site: string; methods: string[] }[];
};

const path = "/passes/manage/simulator/";

export const simulator = {
  load: () => api.get<Simulation>(path),
  apply: (action: string, account: string, terminal: string, lane: number) =>
    api.post<Simulation>(path, { action, account, terminal, lane }),
};

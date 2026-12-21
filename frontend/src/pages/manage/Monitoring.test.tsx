import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("./Simulator", () => ({ default: () => null }));

const { now } = vi.hoisted(() => ({ now: new Date().toISOString() }));
vi.mock("../../api/manage/monitoring", () => ({
  monitoringApi: {
    status: vi.fn().mockResolvedValue({
      generated_at: now,
      last_report_at: now,
      monitor_stale: false,
      panel_error: null,
      summary: { nodes_error: 1, terminals_error: 1, nodes: 2, terminals: 2 },
      control: [],
      nodes: [
        {
          name: "Атриум", state: "error", checks: [], terminals: ["T-01:1"],
          panel: { name: "Атриум", address: "", connected: true, disabled: false,
                   message: "", status_change: null, users_online: 4, firmware: "" },
          reasons: [{ source: "Через терминал Главный вход", text: "путь: таймаут 8 с", since: now, state: "error" }],
        },
        { name: "Маяк", state: "ok", checks: [], terminals: [], reasons: [], panel: null },
      ],
      terminals: [
        {
          id: 1, key: "T-01:1", name: "Главный вход", title: "Главный вход",
          address: "T-01", lane: 1, placement: "Этаж 1", nodes: ["Атриум"],
          remarks: ["Атриум"], in_panel: true, probe_from: "", probe_source: "Стойка",
          is_monitored: true, unprobeable: "", info: "",
          kind: "RFID", provider: "SpaceHub", note: "", state: "error", checked_at: now,
          reasons: [{ source: "Главный вход", text: "путь: таймаут 8 с", since: now, state: "error" }],
          checks: [{ key: "k", title: "путь", state: "error", error: "таймаут 8 с", details: {},
                     checked_at: now, since: now }],
        },
        {
          id: 2, key: "T-02:1", name: "", title: "Северный вход",
          address: "T-02", lane: 1, placement: "", nodes: ["Панорама"],
          remarks: ["Северный вход"], in_panel: false, probe_from: "", probe_source: "",
          is_monitored: true, unprobeable: "Терминал на обслуживании",
          info: "Терминала с этим кодом больше нет в панели",
          kind: "", provider: "", note: "", state: "unknown", checked_at: null,
          reasons: [], checks: [],
        },
      ],
    }),
  },
}));

import Monitoring from "./Monitoring";

describe("Мониторинг", () => {
  it("филиал с ошибкой из-за терминала показывает причину и цепочку", async () => {
    render(<MemoryRouter><Monitoring /></MemoryRouter>);
    const card = (await screen.findByRole("heading", { name: /Атриум/ })).closest("article")!;
    expect(within(card).getByText("ошибка")).toBeInTheDocument();
    expect(within(card).getByText("Через терминал Главный вход")).toBeInTheDocument();
    expect(within(card).getByText("Главный вход")).toBeInTheDocument();
    expect(screen.getByText("T-01:1")).toBeInTheDocument();
    expect(screen.getAllByText("путь: таймаут 8 с").length).toBe(2);
    expect(screen.getByText(/Контроллер · Стойка/)).toBeInTheDocument();
  });

  it("терминал не из панели: пометка, причина и удаление в drawer", async () => {
    render(<MemoryRouter><Monitoring /></MemoryRouter>);
    const row = (await screen.findByText("Северный вход", { selector: "b" })).closest("article")!;
    expect(within(row).getByText("нет в панели")).toBeInTheDocument();
    expect(within(row).getByText("Терминала с этим кодом больше нет в панели")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Изменить" }));
    const drawer = screen.getByRole("dialog", { name: /Терминал Северный вход/ });
    expect(within(drawer).getByRole("button", { name: /Удалить/ })).toBeInTheDocument();
    expect(within(drawer).getByLabelText("Имя терминала")).toHaveValue("");
  });
});

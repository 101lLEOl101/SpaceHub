import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { fetchPassQR } from "../../api/subscriptions";
import type { Pass, Subscription } from "../../types";
import PassWallet from "./PassWallet";

vi.mock("../../api/subscriptions", () => ({ fetchPassQR: vi.fn(async () => "test.png") }));
vi.mock("../../api/install", () => ({
  fetchInstallConfig: async () => ({ protocols: {
    rfid: { platforms: { exit: { apps: [{ blocks: [{
      title: {ru: "Завершить визит по карте"}, description: {ru: "Приложите карту"}, buttons: [],
    }] }] } } },
  } }),
}));

const mobile = { id: 1, type: "mobile", enabled: true, sites: ["Атриум"], readers: [], minutes: 0 } as Pass;
const card = { ...mobile, type: "rfid", last_four: "3456" } as Pass;
const team = {
  id: 1, plan: "Команда", hours: 10, used_minutes: 20, available: true, protocols: [], passes: [mobile, card],
} as Subscription;
const personal = { ...team, id: 2, plan: "Гибкий", passes: [{ ...mobile, id: 3 }] };

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

describe("Пропуска", () => {
  it("запрашивает QR только для выбранного абонемента", async () => {
    render(<PassWallet subscriptions={[team, personal]} />);
    expect(fetchPassQR).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Гибкий"));
    expect(screen.queryByText("О карте")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Показать QR-код"));
    expect(await screen.findByRole("img")).toBeInTheDocument();
    expect(fetchPassQR).toHaveBeenCalledWith(3, expect.any(AbortSignal));
    fireEvent.click(screen.getByText("Закрыть"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("выбирает открытое посещение и подсказку для выхода по карте", async () => {
    render(<PassWallet subscriptions={[personal, {...team, passes: [mobile, {...card, inside: true}]}]} />);
    expect(screen.getByText("Показать QR-код")).toBeDisabled();
    fireEvent.click(screen.getByText("О карте"));
    expect(await screen.findByText("Завершить визит по карте")).toBeInTheDocument();
    expect(fetchPassQR).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Закрыть"));
    fireEvent.click(screen.getByText("Гибкий"));
    expect(screen.getByText("Показать QR-код")).toBeDisabled();
  });

  it("при нулевом остатке позволяет завершить визит", () => {
    const empty = {...team, used_minutes: 600};
    const {rerender} = render(<PassWallet subscriptions={[empty]} />);
    expect(screen.getByText("Показать QR-код")).toBeDisabled();
    rerender(<PassWallet subscriptions={[{...empty, passes: [{...mobile, inside: true}]}]} />);
    expect(screen.getByText("QR для выхода")).toBeEnabled();
  });
});

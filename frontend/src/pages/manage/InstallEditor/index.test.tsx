import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../../api/manage/install", () => ({
  iconsApi: { list: vi.fn().mockResolvedValue([]) },
  protocolsApi: {
    list: vi.fn().mockResolvedValue([{ id: 1, code: "mobile", name: "QR", order: 0, is_active: true }]),
  },
  platformsApi: { list: vi.fn().mockResolvedValue([]) },
  appsApi: { list: vi.fn().mockResolvedValue([]) },
  blocksApi: { list: vi.fn().mockResolvedValue([]) },
  buttonsApi: { list: vi.fn().mockResolvedValue([]) },
  settingsApi: {
    get: vi.fn().mockResolvedValue({
      brand_title: "", brand_logo_url: "", brand_support_url: "",
      meta_title: "", meta_description: "", locales: "ru,en",
    }),
  },
  PLATFORM_KEYS: [{ key: "arrival", label: "Вход" }],
  buttonTypes: () => [{ value: "external", label: "ext" }],
}));

import InstallEditor from "./index";

describe("InstallEditor", () => {
  it("renders editor with protocol selector and prompts to add a platform", async () => {
    render(
      <MemoryRouter>
        <InstallEditor />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Инструкции")).toBeInTheDocument();

    expect(await screen.findByText("QR")).toBeInTheDocument();
    expect(await screen.findByText(/Добавьте или выберите категорию/)).toBeInTheDocument();
  });
});

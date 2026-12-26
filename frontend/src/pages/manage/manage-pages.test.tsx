
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { zone, plan, subscription } = vi.hoisted(() => ({
  zone: {
    id: 1,
    name: "Синий зал",
    site: "Атриум",
    description: "",
    panel_type: "acs",
    external_code: "group-uuid",
    is_active: true,
    subscription_count: 218,
  },
  plan: {
    id: 1,
    name: "Стандарт",
    description: "",
    zones: [1],
    zone_details: [{ id: 1, name: "Синий зал", panel_type: "acs", is_active: true }],
    is_active: true,
    order: 0,
    subscription_count: 512,
  },
  subscription: {
    id: 1207,
    name: "Рабочее место",
    user: { id: 5, username: "demo_anna" },
    plan: { id: 1, name: "Стандарт" },
    invite_token: null,
    protocols: ["mobile", "rfid"],
    expires_at: null,
    is_active: true,
    created_at: "2026-04-21T00:00:00Z",
  },
}));

vi.mock("../../api/manage/zones", () => ({
  zonesApi: {
    list: vi.fn().mockResolvedValue([zone]),
    update: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
  },
  protocolOf: (pt: string) => (pt === "acs" ? "mobile" : pt === "carddesk" ? "rfid" : "manual"),
}));

vi.mock("../../api/manage/plans", () => ({
  plansApi: {
    list: vi.fn().mockResolvedValue([plan]),
    update: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("../../api/manage/subscriptions", () => ({
  subscriptionsApi: {
    listPaged: vi.fn().mockResolvedValue({ count: 1, next: null, previous: null, results: [subscription] }),
    usage: vi.fn().mockResolvedValue({ "1207": { used_minutes: 125, available: true } }),
    get: vi.fn().mockResolvedValue(subscription),
    grant: vi.fn(),
    revoke: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("../../api/manage/users", () => ({
  usersApi: {
    listPaged: vi.fn().mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 5, username: "demo_anna", email: "", admin_label: "Коллега",
        note: "", is_active: true, is_staff: false,
        date_joined: "2026-04-21T00:00:00Z", platforms: [],
        has_telegram: true, has_google: true, has_password: true,
        subscription_count: 2,
      }],
    }),
    get: vi.fn(),
    update: vi.fn(),
    removeWith: vi.fn(),
  },
}));

vi.mock("../../api/manage/invites", () => ({
  invitesApi: {
    listPaged: vi.fn().mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 3, token: "abcdef123456", recipient_label: "Коллега Сергей",
        max_uses: 1, times_used: 0, used_by: [], is_active: true,
        is_usable: true, created_at: "2026-07-01T00:00:00Z",
        subscriptions: [{ id: 9, name: "без владельца", plan: "Стандарт", user: null, mobile_count: 0, card_count: 0 }],
      }],
    }),
    createWithPlan: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
  inviteUrl: (t: string) => `https://spacehub.example/register/${t}`,
}));

vi.mock("../../api/manage/news", () => ({
  newsApi: {
    list: vi.fn().mockResolvedValue([{
      id: 1, title: "Новая переговорная в «Маяке»", slug: "new-room", content: "x",
      cover_image: null, is_published: true, order: 0,
      created_at: "2026-07-04T00:00:00Z",
    }]),
    createForm: vi.fn(),
    updateForm: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("../../api/manage/passes", () => ({
  fetchAdminPasses: vi.fn().mockResolvedValue({
    count: 1,
    next: null,
    previous: null,
    results: [{
      id: 7, type: "mobile", admin_name: "guest_qr", user_name: "Рабочее место",
      user: "demo_anna", subscription: { id: 1207, name: "Рабочее место" },
      zones: ["Синий зал"], source: "auto", is_active: true,
      last_synced_at: null, created_at: "2026-04-21T00:00:00Z",
    }],
  }),
  fetchAdminConfigDetail: vi.fn().mockResolvedValue({
    id: 7, type: "mobile", name: "Рабочее место", description: "",
    admin_name: "guest_qr", user_name: "Рабочее место",
    user: "demo_anna", user_id: 5,
    subscription: { id: 1207, name: "Рабочее место" }, source: "auto",
    last_synced_at: null, is_active: true, created_at: "2026-04-21T00:00:00Z",
    zone_names: ["Синий зал"],
    entry_code: "demo-entry-code", qr_code: null,
  }),
  updateAdminConfig: vi.fn().mockResolvedValue({}),
  deleteAdminConfig: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../api/manage/overview", () => ({
  fetchOverview: vi.fn().mockResolvedValue({
    users: 512, users_week: 8, subscriptions: 700, subscriptions_active: 640,
    plans: 5, invites_open: 12, zones: 6,
    recent_users: [{
      id: 5, username: "lena_k", admin_label: "", date_joined: "2026-07-10T00:00:00Z",
      has_telegram: true, has_google: false, via_invite: true,
    }],
  }),
}));

vi.mock("../../api/manage/monitoring", () => ({
  monitoringApi: {
    status: vi.fn().mockResolvedValue({
      generated_at: "2026-12-06T05:00:00Z", last_report_at: "2026-12-06T05:00:00Z",
      monitor_stale: false, panel_error: null, terminals: [], control: [],
      summary: { nodes_error: 1, terminals_error: 1, nodes: 2, terminals: 3 },
      nodes: [
        { name: "Галерея", state: "error", checks: [], terminals: [], own_state: "ok", panel: null,
          reasons: [{ source: "Через терминал T-13", text: "таймаут 8 с", since: null, state: "error" }] },
        { name: "Читальный зал", state: "ok", checks: [], terminals: [], own_state: "ok", panel: null, reasons: [] },
      ],
    }),
  },
}));

vi.mock("../../api/manage/acs", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../api/manage/acs")>();
  const reconcile = {
    fetched_at: "2026-12-05T20:00:00Z",
    summary: {
      panel_users: 3, spacehub_passes: 2, in_sync: 1, with_issues: 2,
      issues: {
        missing_in_db: 1, missing_on_panel: 0, status: 0, groups_panel_only: 1,
        groups_db_only: 0, unknown_group: 1, credential_ref_changed: 0,
      },
      online_now: 1, usage_minutes: 2048, groups_unmapped: 1, groups_missing_on_panel: 0,
      sync: { pull: 0, push: 0, merge: 0, conflict: 1 },
    },
    groups: [
      { uuid: "group-uuid", name: "Синий зал", members: 2, doors: 3, on_panel: true,
        zone: { id: 1, name: "Синий зал", is_active: true } },
      { uuid: "guest-group", name: "Гости", members: 1, doors: 1, on_panel: true, zone: null },
    ],
    nodes: [{ uuid: "n1", name: "Мастерская", connected: true, disabled: false, users_online: 4 }],
    rows: [
      {
        username: "eva_pass", config_id: 11, config_active: true, source: "auto",
        subscription: { id: 1207, name: "Рабочее место", is_active: true, expires_at: null, plan: "Стандарт" },
        user: { id: 5, username: "demo_anna" },
        panel: { status: "ACTIVE", used_minutes: 1024, lifetime_minutes: null, online_at: null,
          online: true, last_node: "Мастерская", expire_at: null, pass_limit: null, created_at: null },
        groups: [
          { uuid: "group-uuid", name: "Синий зал", where: "both", zone_id: 1 },
          { uuid: "guest-group", name: "Гости", where: "panel", zone_id: null },
        ],
        issues: ["groups_panel_only", "unknown_group"],
        sync: [{ field: "active", direction: "conflict", spacehub: false, panel: true,
          result: null, reason: "sub_inactive" }],
      },
      {
        username: "newbie", config_id: null, config_active: null, source: null,
        subscription: null, user: null,
        panel: { status: "ACTIVE", used_minutes: 0, lifetime_minutes: null, online_at: null,
          online: false, last_node: null, expire_at: null, pass_limit: null, created_at: null },
        groups: [], issues: ["missing_in_db"], sync: [],
      },
      {
        username: "fine_user", config_id: 12, config_active: true, source: "auto",
        subscription: null, user: null, panel: null, groups: [], issues: [], sync: [],
      },
    ],
  };
  return {
    ...orig,
    acsApi: {
      reconcile: vi.fn().mockResolvedValue(reconcile),
      rows: vi.fn().mockResolvedValue({ fetched_at: reconcile.fetched_at, rows: [] }),
      sync: vi.fn().mockResolvedValue({
        report: { panel_users: 3, created: 1, updated: 0, unchanged: 2, pushed: 0,
          pending_push: 0, conflicts: [], errors: [], unmatched_groups: [] },
        reconcile,
      }),
    },
  };
});

import Groups from "./Groups";
import AccessControl from "./AccessControl";
import Plans from "./Plans";
import Subscriptions from "./Subscriptions";
import Users from "./Users";
import Invites from "./Invites";
import NewsAdmin from "./NewsAdmin";
import PassRegistry from "./PassRegistry";
import ManageDashboard from "./Dashboard";

const wrap = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("manage pages (smoke)", () => {
  it("Groups: таблица групп со способом входа и счётчиком", async () => {
    wrap(<Groups />);
    expect(await screen.findByText("Синий зал")).toBeInTheDocument();
    expect(screen.getByText("218")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Группы доступа" })).toBeInTheDocument();
  });

  it("Plans: аккордеон тарифа с числом абонементов", async () => {
    wrap(<Plans />);
    expect(await screen.findByText("Стандарт")).toBeInTheDocument();
    expect(screen.getByText("512 абонементов")).toBeInTheDocument();
  });

  it("Subscriptions: строка абонемента + загрузка времени посещений", async () => {
    wrap(<Subscriptions />);
    expect(await screen.findByText("Рабочее место")).toBeInTheDocument();
    expect(await screen.findByText("demo_anna")).toBeInTheDocument();
    expect(await screen.findByText(/2 ч 5 мин/)).toBeInTheDocument();
  });

  it("Users: строка резидента с привязками", async () => {
    wrap(<Users />);
    expect(await screen.findByText("demo_anna")).toBeInTheDocument();
    expect(screen.getByLabelText("TG · Google · пароль")).toBeInTheDocument();
    expect(screen.getByTitle("Метка: Коллега")).toBeInTheDocument();
  });

  it("Users: переключатель статуса — confirm, PATCH, строка не открывается", async () => {
    const { usersApi } = await import("../../api/manage/users");
    vi.mocked(usersApi.update).mockResolvedValue({} as never);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    wrap(<Users />);
    const toggle = await screen.findByRole("checkbox", { name: /активен/ });
    fireEvent.click(toggle);
    expect(usersApi.update).not.toHaveBeenCalled(); // отказ в confirm
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(usersApi.update).toHaveBeenCalledWith(5, { is_active: false }),
    );
    expect(await screen.findByText("заблокирован")).toBeInTheDocument();
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    confirmSpy.mockRestore();
  });

  it("Users: удаление — окно с галочкой абонементов, отмена ничего не шлёт", async () => {
    const { usersApi } = await import("../../api/manage/users");
    vi.mocked(usersApi.removeWith).mockResolvedValue(undefined);
    wrap(<Users />);
    fireEvent.click(await screen.findByRole("button", { name: "Удалить резидента" }));
    let dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Удалить резидента demo_anna?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(usersApi.removeWith).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Удалить резидента" }));
    dialog = await screen.findByRole("alertdialog");
    const box = within(dialog).getByRole("checkbox", { name: /Удалить и его абонементы \(2\)/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => expect(usersApi.removeWith).toHaveBeenCalledWith(5, "keep"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("Subscriptions: ошибка панели при удалении остаётся в окне", async () => {
    const { subscriptionsApi } = await import("../../api/manage/subscriptions");
    vi.mocked(subscriptionsApi.remove)
      .mockRejectedValueOnce({ response: { data: { detail: "Панель не ответила" } } })
      .mockResolvedValueOnce(undefined);
    wrap(<Subscriptions />);
    fireEvent.click(await screen.findByRole("button", { name: "Удалить абонемент" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(await within(dialog).findByText(/Панель не ответила/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(subscriptionsApi.remove).toHaveBeenCalledTimes(2);
    expect(subscriptionsApi.remove).toHaveBeenCalledWith(1207);
  });

  it("PassRegistry: удаление пропуска из строки", async () => {
    const { deleteAdminConfig } = await import("../../api/manage/passes");
    wrap(<PassRegistry />);
    fireEvent.click(await screen.findByRole("button", { name: "Удалить пропуск" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Абонемент остаётся/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => expect(deleteAdminConfig).toHaveBeenCalledWith("mobile", 7));
  });

  it("Groups: удаление группы предупреждает об абонементах", async () => {
    const { zonesApi } = await import("../../api/manage/zones");
    vi.mocked(zonesApi.remove).mockResolvedValue(undefined);
    wrap(<Groups />);
    fireEvent.click(await screen.findByRole("button", { name: "Удалить группу из SpaceHub" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Группа есть в 218 абонементах/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => expect(zonesApi.remove).toHaveBeenCalledWith(1));
  });

  it("Invites: строка приглашения со статусом", async () => {
    wrap(<Invites />);
    expect(await screen.findByText("Коллега Сергей")).toBeInTheDocument();

    const open = screen.getAllByText("открыт");
    expect(open.some((el) => el.classList.contains("tag"))).toBe(true);
  });

  it("NewsAdmin: строка новости", async () => {
    wrap(<NewsAdmin />);
    expect(await screen.findByText("Новая переговорная в «Маяке»")).toBeInTheDocument();
    const pub = screen.getAllByText("опубликовано");
    expect(pub.some((el) => el.classList.contains("tag"))).toBe(true);
  });

  it("PassRegistry: строка пропуска + колоночные фильтры/сортировка", async () => {
    wrap(<PassRegistry />);
    expect(await screen.findByText("guest_qr")).toBeInTheDocument();

    expect(
      await screen.findByRole("button", { name: "Рабочее место" }),
    ).toBeInTheDocument();

    expect(screen.getByLabelText("Фильтр: Способ входа")).toBeInTheDocument();
    expect(screen.getByLabelText("Фильтр: Группа / филиал")).toBeInTheDocument();
    expect(screen.getByLabelText("Фильтр: Статус")).toBeInTheDocument();

    expect(screen.getByLabelText("Сортировка: Создан")).toBeInTheDocument();
    expect(screen.getByLabelText("Сортировка: Пропуск")).toBeInTheDocument();
  });

  it("PassRegistry: владелец в карточке read-only и не уходит в PATCH", async () => {
    const { updateAdminConfig } = await import("../../api/manage/passes");
    wrap(<PassRegistry />);

    fireEvent.click(await screen.findByText("guest_qr"));

    const owner = (await screen.findByLabelText(
      "Владелец (из абонемента, не редактируется)",
    )) as HTMLInputElement;
    expect(owner).toBeDisabled();
    expect(owner.value).toBe("demo_anna");


    const drawer = owner.closest(".drawer") as HTMLElement;
    fireEvent.click(within(drawer).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(updateAdminConfig).toHaveBeenCalled());
    const payload = vi.mocked(updateAdminConfig).mock.calls[0][2];
    expect(payload).not.toHaveProperty("user");
    expect(payload.subscription).toBe(1207);
  });

  it("Dashboard: группы доступа и stat-карточки", async () => {
    wrap(<ManageDashboard />);
    expect(await screen.findByText("Синий зал")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Обзор" })).toBeInTheDocument();

    expect(await screen.findByText("Мастерская")).toBeInTheDocument();

    expect(await screen.findByText("Через терминал T-13: таймаут 8 с")).toBeInTheDocument();
    expect(screen.getByText("Галерея", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Подробнее →" })).toHaveAttribute("href", "/manage/monitoring");
  });

  it("Сверка пропусков — по умолчанию только расхождения, точечный «Обновить SpaceHub»", async () => {
    const { acsApi } = await import("../../api/manage/acs");
    wrap(<AccessControl />);
    expect(await screen.findByText("eva_pass")).toBeInTheDocument();
    expect(screen.getByText("newbie")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Сверка QR-пропусков" })).toBeVisible();
    fireEvent.click(screen.getByText("Как читать сверку и что изменят кнопки"));
    expect(screen.getByText(/Система контроля и управления доступом/)).toBeVisible();
    expect(screen.getByRole("link", { name: "«Пропуска»" })).toHaveAttribute("href", "/manage/passes");

    expect(screen.queryByText("fine_user")).not.toBeInTheDocument();

    expect(screen.getByRole("button", { name: "+ Завести в SpaceHub" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Обновить SpaceHub" }));
    await waitFor(() =>
      expect(acsApi.sync).toHaveBeenCalledWith({ usernames: ["newbie"], push: false }),
    );
    expect(await screen.findByText(/создано 1/)).toBeInTheDocument();
  });

  it("Сверка пропусков — конфликт решается кнопкой в строке", async () => {
    const { acsApi } = await import("../../api/manage/acs");
    vi.mocked(acsApi.sync).mockClear();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    wrap(<AccessControl />);
    expect(await screen.findByText(/абонемент в SpaceHub выключен/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "как в контроллере" }));
    await waitFor(() =>
      expect(acsApi.sync).toHaveBeenCalledWith({
        usernames: ["eva_pass"],
        push: false,
        resolutions: { eva_pass: { active: "panel" } },
      }),
    );
    confirmSpy.mockRestore();
  });
});

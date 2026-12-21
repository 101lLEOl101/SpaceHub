import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  getTelegramInitData,
  initDataFromUrl,
  isInsideTelegram,
  safeNext,
  TG_INIT_DATA_KEY,
} from "./telegram";

const INIT = "query_id=AA&user=%7B%22id%22%3A1%7D&auth_date=1&hash=abc";
const HASH = `#tgWebAppData=${encodeURIComponent(INIT)}&tgWebAppVersion=8.0&tgWebAppPlatform=ios`;

type W = { Telegram?: unknown };

beforeEach(() => {
  sessionStorage.clear();
  delete (window as unknown as W).Telegram;
  window.history.replaceState(null, "", "/tg-auth");
});
afterEach(() => {
  delete (window as unknown as W).Telegram;
});

describe("initData", () => {
  it("parses tgWebAppData from the URL fragment", () => {
    expect(initDataFromUrl(HASH)).toBe(INIT);
    expect(initDataFromUrl("", `?tgWebAppData=${encodeURIComponent(INIT)}`)).toBe(INIT);
    expect(initDataFromUrl("#foo=1")).toBe("");
  });

  it("prefers SDK, then URL, then saved copy", () => {
    sessionStorage.setItem(TG_INIT_DATA_KEY, "saved");
    expect(getTelegramInitData()).toBe("saved");
    window.history.replaceState(null, "", `/tg-auth${HASH}`);
    expect(getTelegramInitData()).toBe(INIT);
    (window as unknown as W).Telegram = { WebApp: { initData: "sdk", platform: "ios" } };
    expect(getTelegramInitData()).toBe("sdk");
  });

  it("detects Telegram by platform or initData, not by SDK stub", () => {
    (window as unknown as W).Telegram = { WebApp: { initData: "", platform: "unknown" } };
    expect(isInsideTelegram()).toBe(false);
    sessionStorage.setItem(TG_INIT_DATA_KEY, "saved");
    expect(isInsideTelegram()).toBe(true);
  });
});

describe("safeNext", () => {
  it("allows only internal paths", () => {
    expect(safeNext("/manage")).toBe("/manage");
    expect(safeNext(null)).toBe("/");
    expect(safeNext("//outside.example.test")).toBe("/");
    expect(safeNext("/\\outside.example.test")).toBe("/");
    expect(safeNext("https://outside.example.test")).toBe("/");
  });
});

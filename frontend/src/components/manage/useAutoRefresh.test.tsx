
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const { fake } = vi.hoisted(() => {
  const listeners = new Set<(ev: unknown) => void>();
  return {
    fake: {
      status: "off" as "off" | "live",
      listeners,
      subscribe(l: (ev: unknown) => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      onStatus() {
        return () => {};
      },
      emit(ev: unknown) {
        listeners.forEach((l) => l(ev));
      },
    },
  };
});
vi.mock("../../api/manage/realtime", () => ({ manageRealtime: fake }));

import { useAutoRefresh, AUTO_REFRESH_MS, LIVE_FALLBACK_MS } from "./ui";

describe("useAutoRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake.status = "off";
  });
  afterEach(() => vi.useRealTimers());

  it("событие своей темы → один вызов после склейки, чужая тема — нет", () => {
    const fn = vi.fn();
    renderHook(() => useAutoRefresh(fn, { topics: ["users"] }));
    act(() => {
      fake.emit(["subscriptions"]);
      vi.advanceTimersByTime(1000);
    });
    expect(fn).not.toHaveBeenCalled();
    act(() => {
      fake.emit(["users"]);
      fake.emit(["users", "subscriptions"]);
      vi.advanceTimersByTime(1000);
    });
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => {
      fake.emit("*"); // после переподключения — перечитать всё
      vi.advanceTimersByTime(1000);
    });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("опрос раз в 30 с без сокета, при живом сокете — раз в 5 мин", () => {
    const fn = vi.fn();
    renderHook(() => useAutoRefresh(fn));
    act(() => vi.advanceTimersByTime(AUTO_REFRESH_MS));
    expect(fn).toHaveBeenCalledTimes(1);
    fake.status = "live";
    act(() => vi.advanceTimersByTime(AUTO_REFRESH_MS * 3));
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(LIVE_FALLBACK_MS));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("minGapMs: дорогой запрос по событиям не чаще заданного", () => {
    const fn = vi.fn();
    renderHook(() => useAutoRefresh(fn, { topics: ["acs"], minGapMs: 15_000 }));
    act(() => {
      fake.emit(["acs"]);
      vi.advanceTimersByTime(1000);
    });
    expect(fn).not.toHaveBeenCalled(); // хук только что смонтирован — ждём 15 с
    act(() => vi.advanceTimersByTime(14_000));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("отписывается при размонтировании", () => {
    const { unmount } = renderHook(() => useAutoRefresh(vi.fn()));
    expect(fake.listeners.size).toBe(1);
    unmount();
    expect(fake.listeners.size).toBe(0);
  });
});

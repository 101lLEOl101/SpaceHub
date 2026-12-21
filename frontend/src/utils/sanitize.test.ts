import { describe, it, expect } from "vitest";
import { sanitizeSvg } from "./sanitize";

describe("sanitizeSvg", () => {
  it("keeps benign svg geometry", () => {
    const out = sanitizeSvg('<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>');
    expect(out).toContain("<path");
    expect(out).toContain("viewBox");
  });

  it("strips <script> inside svg", () => {
    const out = sanitizeSvg('<svg><script>alert(1)</script><circle r="5"/></svg>');
    expect(out).not.toContain("<script");
    expect(out).toContain("<circle");
  });

  it("strips event handlers", () => {
    const out = sanitizeSvg('<svg onload="alert(1)"><rect width="1" height="1"/></svg>');
    expect(out).not.toContain("onload");
  });

  it("returns empty string for nullish input", () => {
    expect(sanitizeSvg(null)).toBe("");
    expect(sanitizeSvg(undefined)).toBe("");
    expect(sanitizeSvg("")).toBe("");
  });
});

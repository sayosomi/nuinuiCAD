import { describe, expect, it } from "vitest";
import { resolveTextBackgroundPaint, WHITE_OUTPUT_BACKDROP } from "./textBackgroundPaint";

const auto = (foreground: string) => ({ kind: "autoContrast" as const, foreground });

describe("resolved text backdrop paint", () => {
  it("uses a resolved string on one destination without changing another", () => {
    expect(resolveTextBackgroundPaint(auto("#f2D8bE"), "rgb(30 30 30)")).toBeUndefined();
    expect(resolveTextBackgroundPaint(auto("#f2D8bE"), WHITE_OUTPUT_BACKDROP))
      .toEqual({ kind: "fixed", hex: "#222222" });
    expect(resolveTextBackgroundPaint(auto("#C72B3B"), WHITE_OUTPUT_BACKDROP)).toBeUndefined();
    expect(resolveTextBackgroundPaint(auto("#C72B3B"), "#1e1e1e")).toEqual({ kind: "fixed", hex: "#FAFAFA" });
  });

  it("paints the opaque surface fallback for a non-color string, without treating it as CSS", () => {
    expect(resolveTextBackgroundPaint(auto("#fff"), WHITE_OUTPUT_BACKDROP)).toEqual({ kind: "fixed", hex: "#FFFFFF" });
    expect(resolveTextBackgroundPaint(auto("DMC300"), "rgb(30 30 30)")).toEqual({ kind: "fixed", hex: "#1E1E1E" });
    expect(resolveTextBackgroundPaint(auto(""), "rgba(255, 255, 255, .5)", "#010101"))
      .toEqual({ kind: "fixed", hex: "#808080" });
  });

  it("preserves existing fixed, theme, none and omitted paint", () => {
    const fixed = { kind: "fixed", hex: "#Cc0000" } as const;
    const theme = { kind: "themeRole", role: "muted" } as const;
    expect(resolveTextBackgroundPaint(fixed, "#1e1e1e")).toBe(fixed);
    expect(resolveTextBackgroundPaint(theme, "#1e1e1e")).toBe(theme);
    expect(resolveTextBackgroundPaint({ kind: "none" }, "#1e1e1e")).toBeUndefined();
    expect(resolveTextBackgroundPaint(undefined, "#1e1e1e")).toBeUndefined();
  });
});

import { describe, expect, test } from "vitest";
import { ACCENTS } from "./storage";
import { normalizeTintHue } from "./theme";

describe("background tint hue", () => {
  test("normalizes each chromatic accent while preserving relative hue", () => {
    for (const accent of ACCENTS.filter((item) => item.id !== "mono")) {
      const match = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(normalizeTintHue(accent.color));
      expect(match).not.toBeNull();
      const channels = match?.slice(1).map(Number) ?? [];
      expect(Math.min(...channels)).toBe(0);
      expect(Math.max(...channels)).toBe(255);
    }
    expect(normalizeTintHue("#a855f7")).toBe("rgb(131 0 255)");
    expect(normalizeTintHue("#14b8a6")).toBe("rgb(0 255 227)");
  });
  test("grayscale and invalid input stay neutral", () => {
    expect(normalizeTintHue("#ffffff")).toBe("#808080");
    expect(normalizeTintHue("#000000")).toBe("#808080");
    expect(normalizeTintHue("invalid")).toBe("#808080");
  });
});

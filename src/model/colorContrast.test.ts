import { describe, expect, it } from "vitest";
import { autoContrastTextBackground, contrastRatio } from "./colorContrast";

const rgb = (red: number, green = red, blue = red) => ({ red, green, blue });

describe("destination-dependent text contrast", () => {
  it("keeps readable colors bare in each destination, independently", () => {
    const pale = rgb(242, 216, 190);
    const red = rgb(199, 43, 59);
    expect(autoContrastTextBackground(pale, rgb(30))).toBeNull();
    expect(autoContrastTextBackground(pale, rgb(255))).toBe("#222222");
    expect(autoContrastTextBackground(red, rgb(30))).toBe("#FAFAFA");
    expect(autoContrastTextBackground(red, rgb(255))).toBeNull();
  });

  it("uses the exact unrounded threshold, with pure extremes only when needed", () => {
    expect(contrastRatio(rgb(118), rgb(255))).toBeGreaterThan(4.5);
    expect(contrastRatio(rgb(119), rgb(255))).toBeLessThan(4.5);
    expect(autoContrastTextBackground(rgb(118), rgb(255))).toBeNull();
    expect(autoContrastTextBackground(rgb(119), rgb(255))).toBe("#000000");
    expect(autoContrastTextBackground(rgb(117), rgb(100))).toBe("#FFFFFF");
    // Fixed double-precision witness for the equality branch. Do not
    // round either the channels or the computed ratio before the comparison.
    const exactChannel = 117.37036844336755;
    expect(contrastRatio(rgb(exactChannel), rgb(3))).toBe(4.5);
    expect(autoContrastTextBackground(rgb(exactChannel), rgb(3))).toBeNull();
    expect(autoContrastTextBackground(rgb(exactChannel + 1e-9), rgb(3))).toBeNull();
    expect(autoContrastTextBackground(rgb(exactChannel - 1e-9), rgb(3))).not.toBeNull();
  });
});

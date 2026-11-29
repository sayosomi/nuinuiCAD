import { afterEach, describe, expect, it } from "vitest";
import {
  clearTextLayoutCacheForTests,
  resolveLogicalTextLayout,
  textLayoutCacheSizeForTests
} from "./textLayout";

afterEach(() => clearTextLayoutCacheForTests());

describe("shared logical text layout", () => {
  it("resolves the fixed physical widths, baselines, bounds, and codepoint starts", () => {
    const layout = resolveLogicalTextLayout("AB\n日本", 4);
    expect(layout.sourceText).toBe("AB\n日本");
    expect(layout.width).toBe(8);
    expect(layout.height).toBeCloseTo(8.8, 12);
    expect(layout.lines.map((line) => line.width)).toEqual([4.96, 8]);
    expect(layout.lines.map((line) => line.baselineY)).toEqual([-3.2, -8]);
    expect(layout.lines.map((line) => line.bounds)).toEqual([
      { minX: 0, minY: -4, maxX: 4.96, maxY: 0 },
      { minX: 0, minY: -8.8, maxX: 8, maxY: -4.8 }
    ]);
    expect(layout.bounds).toEqual({ minX: 0, minY: -8.8, maxX: 8, maxY: 0 });
    expect(layout.lines.map((line) => line.codepointAdvances)).toEqual([[2.48, 2.48], [4, 4]]);

    const mixed = resolveLogicalTextLayout("AB日本", 4);
    expect(mixed.lines[0]?.graphemeRuns.map((run) => run.startX)).toEqual([0, 2.48, 4.96, 8.96]);
    expect(mixed.width).toBe(12.96);
  });

  it("preserves spaces, empty lines, trailing newlines, and normalized line endings", () => {
    const text = "AB日本\n\n A  日本 B \n";
    const layout = resolveLogicalTextLayout(text, 4);
    expect(layout.sourceText).toBe(text);
    expect(layout.normalizedText).toBe(text);
    expect(layout.lines.map((line) => line.width)).toEqual([12.96, 0, 25.36, 0]);
    expect(layout.height).toBeCloseTo(18.4, 12);
    expect(layout.lines.map((line) => line.baselineY)).toEqual([-3.2, -8, -12.8, -17.6]);
    expect(layout.lines[2]?.graphemeRuns.map((run) => run.startX)).toEqual([
      0, 2.48, 4.96, 7.44, 9.92, 13.92, 17.92, 20.4, 22.88
    ]);
    expect(resolveLogicalTextLayout("AB\r\n日本\r", 4).lines.map((line) => line.width)).toEqual([4.96, 8, 0]);
    expect(resolveLogicalTextLayout("AB\r日本", 4).normalizedText).toBe("AB\n日本");
  });

  it("scales the same em metrics at sizes two and four and preserves graphemes", () => {
    for (const size of [2, 4]) {
      const layout = resolveLogicalTextLayout("Aか\u3099e\u0301", size);
      expect(layout.lines[0]?.graphemeRuns.map((run) => run.text)).toEqual(["A", "か\u3099", "e\u0301"]);
      expect(layout.lines[0]?.graphemeRuns.map((run) => run.codepointLength)).toEqual([1, 2, 2]);
      expect(layout.lines[0]?.codepointAdvances).toEqual([0.62 * size, size, 0, 0.62 * size, 0]);
      expect(layout.width).toBe(2.24 * size);
      expect(layout.height).toBe(size);
    }
  });

  it("keeps em layouts within the string and total-codepoint retention limits", () => {
    for (let index = 0; index < 260; index += 1) {
      resolveLogicalTextLayout(`cache-entry-${index}`, 1);
    }
    expect(textLayoutCacheSizeForTests().strings).toBe(256);
    expect(textLayoutCacheSizeForTests().codepoints).toBeLessThanOrEqual(65_536);

    clearTextLayoutCacheForTests();
    resolveLogicalTextLayout("x".repeat(65_537), 1);
    expect(textLayoutCacheSizeForTests()).toEqual({ strings: 0, codepoints: 0 });

    resolveLogicalTextLayout("a".repeat(40_000), 1);
    resolveLogicalTextLayout("b".repeat(30_000), 1);
    expect(textLayoutCacheSizeForTests()).toEqual({ strings: 1, codepoints: 30_000 });
  });

  it("reuses the normalized immutable em layout across line-ending forms and sizes", () => {
    const crlf = resolveLogicalTextLayout("A\r\nB", 4);
    const lf = resolveLogicalTextLayout("A\nB", 2);
    expect(crlf.sourceText).toBe("A\r\nB");
    expect(lf.sourceText).toBe("A\nB");
    expect(textLayoutCacheSizeForTests()).toEqual({ strings: 1, codepoints: 3 });
    expect(crlf.lines[0]?.width).toBe(2.48);
    expect(lf.lines[0]?.width).toBe(1.24);
  });
});

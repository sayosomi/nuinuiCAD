import { afterEach, describe, expect, it } from "vitest";
import {
  clearTextLayoutCacheForTests,
  resolveLogicalTextLayout,
  positionTextLayoutOffset,
  textAnchorInBlock,
  rotatedTextBlockOffsets,
  rotateTextLayoutOffset,
  textBackgroundBounds,
  textLayoutCacheSizeForTests
} from "./textLayout";

afterEach(() => clearTextLayoutCacheForTests());

describe("shared logical text layout", () => {
  it("#2795 uses the verified native cell widths for every anchor without altering the vertical baseline", () => {
    const text = "Aｶﾞ漢\ne\u0301";
    const receipt = { text, lines: [[
      {text:"A",advancesEm:[0.5]},
      {text:"ｶﾞ",advancesEm:[0.5,0.5]},
      {text:"漢",advancesEm:[1]}
    ], [{text:"e\u0301",advancesEm:[0.5,0]}]] };
    const layout = resolveLogicalTextLayout(text,4,receipt);
    expect(layout.width).toBe(10);
    expect(layout.lines.map(l=>l.width)).toEqual([10,2]);
    expect(layout.lines.map(l=>l.baselineY)).toEqual([-3.2,-8]);
    expect(layout.lines[0]?.graphemeRuns.map(r=>[r.text,r.startX,r.advance])).toEqual([["A",0,2],["ｶﾞ",2,4],["漢",6,4]]);
    expect(textBackgroundBounds(layout,true)).toEqual({minX:-1,minY:-9.8,maxX:11,maxY:1});
    for (const [position,x,y] of [
      ["topLeft",0,0],["bottomLeft",0,-8.8],["topRight",10,0],
      ["bottomRight",10,-8.8],["topCenter",5,0],["bottomCenter",5,-8.8]
    ] as const) {
      expect(textAnchorInBlock(layout,position)).toEqual({x,y});
      const baseline=positionTextLayoutOffset({x:0,y:-3.2},{x,y},90);
      expect(baseline.x).toBeCloseTo(3.2+y);
      expect(baseline.y).toBeCloseTo(-x);
    }
    expect(()=>resolveLogicalTextLayout("changed",4,receipt)).toThrow(/receipt/);
    expect(()=>resolveLogicalTextLayout(text,4,{...receipt,lines:[] })).toThrow(/receipt/);
  });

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

  it.each([
    ["topLeft", 0, 0], ["bottomLeft", 0, 8.8], ["topRight", -8, 0],
    ["bottomRight", -8, 8.8], ["topCenter", -4, 0], ["bottomCenter", -4, 8.8]
  ] as const)("uses the %s position of the whole logical block, not one line", (position, x, y) => {
    const layout = resolveLogicalTextLayout("AB\n日本", 4);
    expect(rotatedTextBlockOffsets(layout, 0, position)[0]).toEqual({ x, y });
  });

  it("keeps the selected corner fixed after rotation; updates for new text and size", () => {
    const layout = resolveLogicalTextLayout("AB\n日本", 4);
    const anchor = textAnchorInBlock(layout, "bottomRight");
    expect(rotatedTextBlockOffsets(layout, 90, "bottomRight")[0]).toEqual({ x: -8.8, y: -8 });
    expect(rotatedTextBlockOffsets(layout, 90, "bottomRight")[2]).toEqual({ x: 0, y: 0 });
    const first = positionTextLayoutOffset({ x: 0, y: layout.lines[0]!.baselineY }, anchor, 90);
    const second = positionTextLayoutOffset({ x: 0, y: layout.lines[1]!.baselineY }, anchor, 90);
    expect(first.x + 7).toBeCloseTo(1.4, 10);
    expect(second.x + 7).toBeCloseTo(6.2, 10);
    expect(first.y + 6).toBe(-2);
    expect(second.y + 6).toBe(-2);
    const edited = resolveLogicalTextLayout("ABC\n日本語\n", 2);
    expect(rotatedTextBlockOffsets(edited, 0, "bottomRight")[0]).toEqual({ x: -6, y: 6.8 });
  });

  it("rotates label baselines and the full block about the upper-left anchor", () => {
    const layout = resolveLogicalTextLayout("AB\n日本", 4);
    expect(layout.lines.map(line => rotateTextLayoutOffset({ x: 0, y: line.baselineY }, 90))).toEqual([
      { x: 3.2, y: 0 }, { x: 8, y: 0 }
    ]);
    expect(rotatedTextBlockOffsets(layout, 90)).toEqual([
      { x: 0, y: 0 }, { x: 0, y: 8 }, { x: 8.8, y: 8 }, { x: 8.8, y: 0 }
    ]);
    const testPoint = { x: 8, y: -8.8 };
    const positive = rotateTextLayoutOffset(testPoint, 30);
    expect(positive.x).toBeCloseTo(4 * Math.sqrt(3) + 4.4);
    expect(positive.y).toBeCloseTo(4 - 4.4 * Math.sqrt(3));
    const negative = rotateTextLayoutOffset(testPoint, -30);
    expect(negative.x).toBeCloseTo(4 * Math.sqrt(3) - 4.4);
    expect(negative.y).toBeCloseTo(-4 - 4.4 * Math.sqrt(3));
    expect(rotateTextLayoutOffset(testPoint, 360)).toEqual(testPoint);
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

it("#2416 builds one protected rectangle; distinguishes empty lines from zero-advance text", () => {
  const layout = (text: string, size = 4) => textBackgroundBounds(resolveLogicalTextLayout(text, size));
  expect(layout("AB\r\n日本")).toEqual({minX:-1,maxX:9,minY:-9.8,maxY:1});
  expect(layout("\r\n\r")).toBeUndefined();
  expect(layout("A",0)).toBeUndefined();
  expect(layout("\u0301")).toEqual({minX:-1,maxX:5,minY:-5,maxY:1});
  expect(layout("   ")).toEqual({minX:-1,maxX:13,minY:-5,maxY:1});
  expect(layout("AB\n\n")?.minY).toBeCloseTo(-14.6);
});

import { describe, expect, it } from "vitest";
import { OutputPlanError, resolvePhysicalOutput, resolvePrivatePrintGrid, type OutputBounds, type OutputDrawable } from "./outputCore";

const bounds = (maxX: number, maxY: number, minX = 0, minY = 0): OutputBounds =>
  ({ minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY });

const input = (maxX: number, maxY: number, overlapMm = 10, paperWidthMm = 210, paperHeightMm = 297) =>
  ({ bounds: bounds(maxX, maxY), overlapMm, paperWidthMm, paperHeightMm, empty: false });

// Independent bijective base-26 index calculation, not the production encoder.
const alphabetLabel = (ordinal: bigint): string => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let result = "";
  while (ordinal > 0n) {
    ordinal -= 1n;
    result = alphabet[Number(ordinal % 26n)] + result;
    ordinal /= 26n;
  }
  return result;
};

describe("private analytic print grid", () => {
  it("matches each canonical legacy physical page, with independent coordinates, order and joining identities", () => {
    for (const nativeFixedCell of [false, true]) {
      for (const [paperWidthMm, paperHeightMm, orientation, columns, rows] of [
        [210, 297, "portrait", 4, 2],
        [297, 210, "landscape", 3, 3]
      ] as const) {
        const line: OutputDrawable = {
          kind: "line", elementId: "line", name: "line",
          start: { x: -50, y: -20 }, end: { x: 650, y: 500 },
          stroke: { widthMm: 0.25, style: "solid", colorHex: "#000000" }
        };
        // Non-null identity chooses the existing deterministic fixed-cell label
        // arithmetic only. No installed/qualified font or encoder is invoked.
        const legacy = resolvePhysicalOutput({
          kind: "print", paper: "a4", orientation, paperWidthMm, paperHeightMm, overlapMm: 10,
          ...(nativeFixedCell ? { labelFont: { family: "fixture", postScriptName: "fixture", fingerprint: "fixture" } } : {})
        }, [line]);
        const grid = resolvePrivatePrintGrid({
          ...input(650, 500, 10, paperWidthMm, paperHeightMm),
          bounds: bounds(650, 500, -50, -20), nativeFixedCell
        });
        expect(grid).toMatchObject({ columns, rows, pageCount: columns * rows, strideXmm: paperWidthMm - 20, strideYmm: paperHeightMm - 20 });
        expect(legacy.print?.warning).toEqual({ kind: "physical-paper-overflow" });
        expect(legacy.print?.pages).toHaveLength(columns * rows);
        for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
          const index = row * columns + column;
          const page = grid.pageAt(index);
          const vertical = row * (columns - 1) + column;
          const horizontal = BigInt(index);
          expect(page).toEqual(legacy.print!.pages[index]);
          expect(page).toMatchObject({ index, column, row, origin: { x: column * (paperWidthMm - 20) - 10, y: row * (paperHeightMm - 20) - 10 } });
          expect(page.guides.map(guide => guide.positionMm)).toEqual([10, paperWidthMm - 10, 10, paperHeightMm - 10]);
          expect(page.guides.map(guide => guide.label?.text)).toEqual([
            column > 0 ? String(vertical) : undefined,
            column < columns - 1 ? String(vertical + 1) : undefined,
            row > 0 ? alphabetLabel(horizontal - BigInt(columns) + 1n) : undefined,
            row < rows - 1 ? alphabetLabel(horizontal + 1n) : undefined
          ]);
          for (const [guide, center] of page.guides.map((guide, i) => [guide, [
            { x: 5, y: paperHeightMm / 2 }, { x: paperWidthMm - 5, y: paperHeightMm / 2 },
            { x: paperWidthMm / 2, y: 5 }, { x: paperWidthMm / 2, y: paperHeightMm - 5 }
          ][i]] as const)) {
            if (!guide.label) continue;
            expect(guide.label.center).toEqual(center);
            expect(guide.label.rotationDeg).toBe(guide.axis === "vertical" ? 90 : 0);
            if (nativeFixedCell) expect(guide.label.advancesMm.every(a => a === guide.label!.fontSizeMm / 2)).toBe(true);
          }
        }
      }
    }
  });

  it("preserves exact boundary, genuine crossing, valid empty and zero-overlap distinctions", () => {
    expect(resolvePrivatePrintGrid(input(380, 554))).toMatchObject({ columns: 2, rows: 2 });
    expect(resolvePrivatePrintGrid(input(380 + Number.EPSILON * 380, 554))).toMatchObject({ columns: 2, rows: 2 });
    expect(resolvePrivatePrintGrid(input(380.001, 554.001))).toMatchObject({ columns: 3, rows: 3 });
    const noOverlap = resolvePrivatePrintGrid(input(420, 594, 0));
    expect(noOverlap.pageAt(3)).toEqual({ index: 3, row: 1, column: 1, origin: { x: 210, y: 297 }, guides: [] });
    const empty = resolvePrivatePrintGrid({ ...input(0, 0), empty: true });
    expect(empty).toMatchObject({ rows: 0, columns: 0, pageCount: 0 });
    expect(() => empty.pageAt(0)).toThrow(OutputPlanError);
    expect(resolvePrivatePrintGrid(input(0, 0))).toMatchObject({ rows: 1, columns: 1, pageCount: 1 });
    const negative = resolvePrivatePrintGrid({ ...input(0, 0), bounds: bounds(-1, -2, -5, -6) });
    expect(negative).toMatchObject({ rows: 1, columns: 1, pageCount: 1 });
  });

  it("selects only one page of a grid beyond any JS array length and snapshots its inputs", () => {
    const columns = 90_000_000, rows = 90_000_000;
    const settings = input(columns * 190, rows * 277);
    const grid = resolvePrivatePrintGrid(settings);
    expect(grid.pageCount).toBe(8_100_000_000_000_000);
    expect(grid).not.toHaveProperty("pages");
    settings.overlapMm = 0;
    settings.bounds.maxX = 1;
    const index = grid.pageCount - 1;
    const page = grid.pageAt(index);
    expect(page).toMatchObject({ index, column: columns - 1, row: rows - 1,
      origin: { x: (columns - 1) * 190 - 10, y: (rows - 1) * 277 - 10 } });
    expect(page.guides.map(g => g.label?.text)).toEqual([
      String(BigInt(rows - 1) * BigInt(columns - 1) + BigInt(columns - 1)),
      undefined, alphabetLabel(BigInt(rows - 2) * BigInt(columns) + BigInt(columns)), undefined
    ]);
    page.origin.x = 0;
    expect(grid.pageAt(index).origin.x).toBe((columns - 1) * 190 - 10);
    expect(grid.pageAt(index - columns).guides[3].label?.text).toBe(page.guides[2].label?.text);
    for (const invalid of [-1, 0.5, NaN, Infinity, grid.pageCount, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => grid.pageAt(invalid)).toThrow(OutputPlanError);
    }
  });

  it("refuses invalid or nonrepresentable physical inputs without materializing a page array", () => {
    for (const invalid of [
      input(1, 1, 105), input(1, 1, -1), input(1, 1, NaN), input(1, 1, 0, Infinity),
      input(1, 1, 0, 0), input(1e308, 1), input(190 * 100_000_000, 277 * 100_000_000),
      input(190 * 1e15, 1), // existing rounding tolerance would consume multiple page strides
      input(1.7e308, 1, 0, 1e308, 297), // last physical edge overflows
      input(1e14, 1, 0.000001), // positive overlap cannot be represented at the far edge
      { ...input(1, 1), empty: true },
      { ...input(1, 1), bounds: { ...bounds(1, 1), width: 2 } },
      { ...input(1, 1), bounds: bounds(-1, 1) },
      { ...input(1, 1), bounds: bounds(1e308, 1, -1e308, 0) }
    ]) expect(() => resolvePrivatePrintGrid(invalid)).toThrow(OutputPlanError);
  });
});

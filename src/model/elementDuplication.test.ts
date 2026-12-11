import { describe, expect, it } from "vitest";
import type { CadElement } from "../types/geometry";
import { remapElementReferences } from "./elementDuplication";

describe("remapElementReferences", () => {
  const expectRemap = (element: CadElement, entries: [string, string][], expected: CadElement) => {
    const before = structuredClone(element);
    expect(remapElementReferences(element, new Map(entries))).toEqual(expected);
    expect(element).toEqual(before);
  };

  it("rewrites only mapped line endpoint targets and preserves caller-owned identity", () => {
    const source = {
      id: "line-after-clone", name: "直線AB", type: "line", activity: "visible",
      parentGroupId: "caller-group", startPoint: { mode: "reference", pointId: "point-a" },
      endPoint: { mode: "reference", pointId: "point-b" }
    } satisfies CadElement;
    expectRemap(source, [
      ["point-a", "point-a-copy"], ["caller-group", "other-group"], ["line-after-clone", "other-line"]
    ], { ...source, startPoint: { mode: "reference", pointId: "point-a-copy" } });
  });

  it("rewrites an image origin and exact numeric expression without changing image metadata", () => {
    const source = {
      id: "image", name: "下絵", type: "image", activity: "visible", sourcePath: "underlay.png",
      originPoint: { mode: "reference", pointId: "point-a" }, naturalWidthPx: 300, naturalHeightPx: 200,
      sourceDpi: 300, targetPixelsPerMm: 10, scale: { kind: "expression", expression: "distance(point-a, point-a)" },
      angleDeg: 0, mirrorX: false
    } satisfies CadElement;
    expectRemap(source, [["point-a", "point-a-copy"]], {
      ...source, originPoint: { mode: "reference", pointId: "point-a-copy" },
      scale: { kind: "expression", expression: "distance(point-a-copy, point-a-copy)" }
    });
  });

  it("preserves an unmapped anchor while rewriting the exact numeric member reference", () => {
    const source = {
      id: "point", name: "オフセット点", type: "offsetPoint", activity: "visible",
      fromPoint: { mode: "reference", pointId: "anchor" }, fromPointId: "anchor",
      dx: { kind: "expression", expression: "@line.length" }, dy: 0
    } satisfies CadElement;
    expectRemap(source, [["line", "line-copy"]], {
      ...source, dx: { kind: "expression", expression: "@line-copy.length" }
    });
  });

  it("keeps the caller-projected parent while rewriting both offset-point anchor forms", () => {
    const source = {
      id: "point-b-copy", name: "点B", type: "offsetPoint", activity: "visible", parentGroupId: "group-copy",
      fromPoint: { mode: "reference", pointId: "point-a" }, fromPointId: "point-a", dx: 30, dy: 0
    } satisfies CadElement;
    expectRemap(source, [["point-a", "point-a-copy"], ["group-copy", "unrelated"]], {
      ...source, fromPoint: { mode: "reference", pointId: "point-a-copy" }, fromPointId: "point-a-copy"
    });
  });

  it("rewrites a Bezier extreme's source, segment index, and direction expression", () => {
    const source = {
      id: "extreme", name: "方向極値点", type: "bezierExtremePoint", activity: "visible", baseLineId: "curve",
      segmentIndex: { kind: "expression", expression: "curve.length" },
      directionDeg: { kind: "expression", expression: "curve.startAngleDeg + 90" }
    } satisfies CadElement;
    expectRemap(source, [["curve", "bezierCurve-copy"]], {
      ...source, baseLineId: "bezierCurve-copy",
      segmentIndex: { kind: "expression", expression: "bezierCurve-copy.length" },
      directionDeg: { kind: "expression", expression: "bezierCurve-copy.startAngleDeg + 90" }
    });
  });

  it("rewrites a Bezier bulge's source and segment index expression", () => {
    const source = {
      id: "bulge", name: "最大膨らみ点", type: "bezierBulgePoint", activity: "visible", baseLineId: "curve",
      segmentIndex: { kind: "expression", expression: "curve.length" }
    } satisfies CadElement;
    expectRemap(source, [["curve", "bezierCurve-copy"]], {
      ...source, baseLineId: "bezierCurve-copy",
      segmentIndex: { kind: "expression", expression: "bezierCurve-copy.length" }
    });
  });

  it("preserves the unlabelled reverse statement and an unmapped target", () => {
    const source = { id: "reverse", name: "", type: "pathReverse", activity: "visible", targetLineId: "line-ab" } satisfies CadElement;
    expectRemap(source, [["reverse", "not-the-callers-id"]], source);
    expectRemap(source, [["line-ab", "line-ab-copy"]], { ...source, targetLineId: "line-ab-copy" });
  });

  it("rewrites division endpoints and preserves literal distance placement", () => {
    const source = {
      id: "division", name: "分点", type: "divisionPoint", activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" }, endPoint: { mode: "reference", pointId: "point-b" },
      placement: { kind: "distance", value: 7 }
    } satisfies CadElement;
    expectRemap(source, [["point-a", "point-a-copy"], ["point-b", "point-b-copy"]], {
      ...source,
      startPoint: { mode: "reference", pointId: "point-a-copy" }, endPoint: { mode: "reference", pointId: "point-b-copy" }
    });
  });

  it("rewrites the line division reference and preserves the endpoint key and ratio placement", () => {
    const source = {
      id: "division", name: "線上分点", type: "lineDivisionPoint", activity: "visible",
      endpoint: { lineId: "line-ab", endpointKey: "start" }, placement: { kind: "ratio", value: 0.2 }
    } satisfies CadElement;
    expectRemap(source, [["line-ab", "line-copy"]], {
      ...source, endpoint: { lineId: "line-copy", endpointKey: "start" }
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  CANVAS_AUXILIARY_HIT_ORDER,
  canvasAuxiliaryHitRank,
  compareCanvasAuxiliaryHitOrder
} from "./canvasDrawOrder";

describe("Auxiliary Canvas hit order", () => {
  it("keeps the existing auxiliary category order and ranks later categories in front", () => {
    expect(CANVAS_AUXILIARY_HIT_ORDER).toEqual([
      "image",
      "line",
      "polyline",
      "arcLine",
      "bezierCurve",
      "offsetLine",
      "joinedPath",
      "text",
      "point"
    ]);
    expect(canvasAuxiliaryHitRank("point")).toBeGreaterThan(canvasAuxiliaryHitRank("line"));
    expect(canvasAuxiliaryHitRank("line")).toBeGreaterThan(canvasAuxiliaryHitRank("image"));
  });

  it("sorts front-to-back by category, then by later array item", () => {
    expect([
      { kind: "line" as const, arrayIndex: 0 },
      { kind: "point" as const, arrayIndex: 0 },
      { kind: "point" as const, arrayIndex: 1 },
      { kind: "image" as const, arrayIndex: 4 }
    ].sort(compareCanvasAuxiliaryHitOrder)).toEqual([
      { kind: "point", arrayIndex: 1 },
      { kind: "point", arrayIndex: 0 },
      { kind: "line", arrayIndex: 0 },
      { kind: "image", arrayIndex: 4 }
    ]);
  });
});

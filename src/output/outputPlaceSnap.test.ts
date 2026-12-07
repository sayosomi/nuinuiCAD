import { expect, it } from "vitest";
import type { OutputDrawable, OutputPlacementPlan, OutputPlan } from "./outputCore";
import { outputPlaceSnapCorrectionFor, outputPlaceSnapPointsFor, outputPlaceSnapSnapshotFor } from "./outputPlaceSnap";

const stroke = { widthMm: 1, style: "solid", colorHex: "#000000" } as const;
const line = { kind: "line", start: { x: 120, y: 90 }, end: { x: 154, y: 112 } } as const;
const drawable = { elementId: "line", name: "Line", stroke };
const place = (id: string, drawables: OutputDrawable[]): OutputPlacementPlan => ({
  id, groupId: "shared", origin: { x: 0, y: 0 }, at: { x: 100, y: 50 },
  scale: 1, angleDeg: 0, mirror: "both", drawables
});
const print = (sx: number, sy: number, pages: { column: number; row: number }[] = [{ column: 0, row: 0 }]) => ({
  strideXmm: sx, strideYmm: sy, pages
}) as OutputPlan["print"];
const plan = (placements: OutputPlacementPlan[], paper?: OutputPlan["print"]) => ({
  kind: paper ? "print" : "svg", placements, print: paper
}) as OutputPlan;

it("uses actual path vertices in occurrence order and excludes unsupported geometry points", () => {
  const rectangle = [
    { kind: "line" as const, start: { x: 1, y: 2 }, end: { x: 5, y: 2 } },
    { kind: "line" as const, start: { x: 5, y: 2 }, end: { x: 5, y: 9 } },
    { kind: "line" as const, start: { x: 5, y: 9 }, end: { x: 1, y: 9 } },
    { kind: "line" as const, start: { x: 1, y: 9 }, end: { x: 1, y: 2 } }
  ];
  const pts = outputPlaceSnapPointsFor(place("move", [
    { ...drawable, kind: "polyline", closed: true, segments: rectangle },
    { ...drawable, kind: "joinedPath", segments: [{ ...line, start: { x: NaN, y: 1 } }] },
    { ...drawable, kind: "offsetLine", segments: [{ ...line, kind: "bezier", control1: { x: 3, y: 3 }, control2: { x: 4, y: 4 } }] },
    { ...drawable, kind: "arc", center: { x: 5, y: 5 }, radius: 5, startAngleDeg: 0, sweepAngleDeg: 90 },
    { elementId: "text", name: "Label", kind: "text", anchor: { x: 0, y: 0 }, text: "Label",
      fontSizeMm: 4, widthMm: 10, lineWidthsMm: [10], lineAdvancesMm: [[]], lineClusterLengths: [[]],
      lineHeightMm: 4, rotationDeg: 0, mirrorX: false, colorHex: "#000000" },
    { ...drawable, ...line }
  ]));
  expect(pts.filter(p => p.drawableIndex === 0).map(p => p.point)).toEqual(
    [[1, 2], [5, 2], [5, 2], [5, 9], [5, 9], [1, 9], [1, 9], [1, 2]].map(([x, y]) => ({ x, y }))
  );
  expect(pts.filter(p => p.drawableIndex === 1).map(p => p.point)).toEqual([{ x: 154, y: 112 }]);
  expect(pts.filter(p => p.drawableIndex === 2).map(p => p.point)).toEqual([{ x: 120, y: 90 }, { x: 154, y: 112 }]);
  expect(pts.filter(p => p.drawableIndex === 3).map(p => p.point)).toEqual([{ x: 10, y: 5 }, { x: 5, y: 10 }]);
  expect(pts.some(p => p.drawableIndex === 4)).toBe(false);
  expect(pts.filter(p => p.point.x === 120 && p.point.y === 90).map(p => p.drawableIndex)).toEqual([2, 5]);
});

it("excludes the entire moved place, retains same-group targets, enforces zoom/Shift and resolves an exact tie by occurrence", () => {
  const moving = place("moving", [{ ...drawable, ...line }]);
  const target = place("target", [{ ...drawable, ...line }, { ...drawable, ...line }]);
  const snapshot = outputPlaceSnapSnapshotFor(plan([moving, target]), "moving");
  expect(snapshot.points.map(p => p.placeId)).toEqual(["target", "target", "target", "target"]);
  expect(snapshot.edges).toEqual([]);
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 117, y: 86 }, 2)).toMatchObject({
    kind: "point", x: 120, y: 90, target: { drawableIndex: 0, endpoint: 0 }
  });
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 117, y: 86 }, 2.1)).toBeNull();
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 117, y: 86 }, 1, "y")).toBeNull();
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 117, y: 90 }, 1, "y")).toMatchObject({ x: 120, y: 90 });
});

it("uses finite stride-grid edges for overlap, second pages, landscape and zero overlap", () => {
  const snapshot = outputPlaceSnapSnapshotFor(plan([], print(190, 277,
    [{ column: 0, row: 0 }, { column: 1, row: 0 }, { column: 0, row: 1 }])), "moving");
  expect(snapshot.edges.filter(e => e.axis === "x" && e.coordinate === 190)).toEqual([
    { axis: "x", coordinate: 190, from: 0, to: 277 },
    { axis: "x", coordinate: 190, from: 277, to: 554 }
  ]);
  for (const [raw, expected] of [
    [{ x: 4, y: 85 }, { x: 0 }], [{ x: 186, y: 85 }, { x: 190 }],
    [{ x: 50, y: 4 }, { y: 0 }], [{ x: 50, y: 273 }, { y: 277 }],
    [{ x: 186, y: 273 }, { x: 190, y: 277 }], [{ x: 376, y: 90 }, { x: 380 }],
    [{ x: 60, y: 551 }, { y: 554 }], [{ x: 384, y: 281 }, { x: 380, y: 277 }]
  ] as const) expect(outputPlaceSnapCorrectionFor(snapshot, raw, 1)).toMatchObject({ kind: "page", ...expected });
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 200, y: 104 }, 2)).toBeNull();
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 376, y: 350 }, 1)).toBeNull();
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 186, y: 85 }, 1, "x")).toBeNull();
  expect(outputPlaceSnapSnapshotFor(plan([], print(277, 190)), "moving").edges)
    .toContainEqual({ axis: "x", coordinate: 277, from: 0, to: 190 });
  expect(outputPlaceSnapSnapshotFor(plan([], print(210, 297)), "moving").edges)
    .toContainEqual({ axis: "y", coordinate: 297, from: 0, to: 210 });
});

it("compares whole point and page corrections without mixing axes, preferring the point on a tie", () => {
  const target = place("target", [{ ...drawable, ...line, start: { x: 182, y: 90 } }]);
  const snapshot = outputPlaceSnapSnapshotFor(plan([target], print(190, 277)), "moving");
  expect(outputPlaceSnapCorrectionFor(snapshot, { x: 186, y: 90 }, 1)).toMatchObject({ kind: "point", x: 182, y: 90 });
  const page = outputPlaceSnapCorrectionFor(snapshot, { x: 187, y: 91 }, 1);
  expect(page).toMatchObject({ kind: "page", x: 190 });
  expect(page).not.toHaveProperty("y");
});

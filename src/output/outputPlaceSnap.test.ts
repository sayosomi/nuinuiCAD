import { expect, it } from "vitest";
import { buildOutputPlan, type OutputDrawable, type OutputPlacementPlan, type OutputPlan } from "./outputCore";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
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

it("takes independently calculated transformed endpoints, visible mirror sides and mirrorCopy segments from a real plan", () => {
  const source = [
    "nui 1",
    "layer draft",
    "style Hidden {",
    "  visible: false,",
    "}",
    "namespace G {",
    "  point Origin = coordinate(x: 2, y: 3)",
    "  line Core = segment(start: (5, 7), end: (9, 7))",
    "  line Other = segment(start: (6, 8), end: (10, 8))",
    "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Core, Other])",
    "  line Omitted in draft = segment(start: (201, 300), end: (205, 300))",
    "  line Invisible[Hidden] = segment(start: (301, 400), end: (305, 400))",
    "  line Disabled = segment(start: (401, 500), end: (405, 500), enabled: false)",
    "}",
    "layout L {",
    "  place G(origin: G::Origin, at: (100, 50), scale: 2, angle: 90, mirror: true)",
    "  place G(at: (20, 30), mirror: both)",
    "}",
    "svg S(layout: L, layers: [default], margin: 0)"
  ].join("\n");
  const compiled = compileFreshCanonicalText(source);
  expect(compiled.diagnostics).toEqual([]);
  if (compiled.status === "fatal") throw new Error("fixture did not compile");
  const doc = compiled.doc;
  const evaluation = evaluateElementsReference(doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex }));
  const actual = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
  const [transformed, mirrored] = actual.placements;
  if (!transformed || !mirrored) throw new Error("missing accepted placements");
  const coordinatePairs = (placement: OutputPlacementPlan) => outputPlaceSnapPointsFor(placement)
    .map(({ point: p }) => [Number(p.x.toFixed(10)), Number(p.y.toFixed(10))]);
  // (5,7)-(2,3)=(3,4); mirror, scale and rotate give (-8,-6); add at.
  expect(coordinatePairs(transformed).slice(0, 2)).toEqual([[92, 44], [92, 36]]);
  expect(coordinatePairs(mirrored)).toEqual([
    [25, 37], [29, 37], [26, 38], [30, 38],
    [15, 37], [11, 37], [14, 38], [10, 38],
    [15, 37], [11, 37], [14, 38], [10, 38],
    [25, 37], [29, 37], [26, 38], [30, 38]
  ]);
  const snap = outputPlaceSnapSnapshotFor(actual, transformed.id);
  expect(snap.points).toHaveLength(16);
  expect(new Set(snap.points.map(({ drawableIndex, segmentIndex, endpoint }) =>
    `${drawableIndex}:${segmentIndex}:${endpoint}`)).size).toBe(16);
  expect(snap.points.every(p => p.placeId === mirrored.id)).toBe(true);
});

it("#2846 narrow guide-point precedence: vertical, horizontal, corner, radius, lock, tie", () => {
  const snapshot = (coords: readonly (readonly [number, number])[]) => outputPlaceSnapSnapshotFor(plan([
    place("t", coords.map(([x, y]) => ({ ...drawable, ...line, start: { x, y }, end: { x, y } })))
  ], print(190, 277)), "m");
  const snap = (points: readonly (readonly [number, number])[], x: number, y: number, zoom = 1, lock?: "x" | "y") =>
    outputPlaceSnapCorrectionFor(snapshot(points), { x, y }, zoom, lock);
  expect(snap([[190, 90], [190, 90]], 187, 91)).toMatchObject({ kind: "point", x: 190, y: 90, target: { drawableIndex: 0, endpoint: 0 } });
  expect(snap([[90, 277]], 91, 274)).toMatchObject({ kind: "point", x: 90, y: 277 });
  expect(snap([[190, 90]], 187, 91, 3.2)).toMatchObject({ kind: "page", x: 190 });
  expect(snap([[190, 90]], 187, 91, 1, "y")).toMatchObject({ kind: "page", x: 190 });
  expect(snap([[190, 90]], 187, 91, 1, "x")).toBeNull();
  expect(snap([[190, 90]], 187, 90, 1, "y")).toMatchObject({ kind: "point", x: 190, y: 90 });
  expect(snap([[190, 272], [186, 277]], 187, 274)).toMatchObject({ kind: "point", x: 186, y: 277 }); // Existing closest whole point already wins.
  expect(snap([[190, 270], [183, 277]], 187, 274)).toMatchObject({ kind: "page", x: 190, y: 277 });
  expect(snap([[190, 277]], 187, 274)).toMatchObject({ kind: "point", x: 190, y: 277 });
  const beyond = snapshot([[190, 280]]);
  const vertical = beyond.edges.filter(e => e.axis === "x" && e.coordinate === 190);
  expect(outputPlaceSnapCorrectionFor({ ...beyond, edges: vertical }, { x: 187, y: 274 }, 1))
    .toEqual({ kind: "page", edges: vertical, x: 190 }); // Within radius but beyond the finite guide.
  expect(snap([[190, 86], [190, 90]], 187, 91)).toMatchObject({ kind: "point", x: 190, y: 90 });
  expect(snap([[190 + 1e-10, 90]], 187, 91)).toMatchObject({ kind: "page", x: 190 });
  expect(snap([[186, 91], [190, 90]], 187, 91)).toMatchObject({ kind: "point", x: 186, y: 91 });
});

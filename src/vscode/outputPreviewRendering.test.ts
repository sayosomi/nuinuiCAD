import { describe, expect, it } from "vitest";
import type { OutputDrawable, OutputPathSegment, OutputPlan } from "../output/outputCore";
import {
  outputPreviewFillContourPathDataFor,
  outputPreviewGuideLinesFor,
  outputPreviewPageRectsFor,
  outputPreviewPathDataFor
} from "./outputPreviewRendering";

const plan = {
  kind: "print",
  drawables: [{
    kind: "line",
    elementId: "line-1",
    name: "AB",
    start: { x: 0, y: 0 },
    end: { x: 10, y: 10 },
    stroke: { widthMm: 1, style: "solid", colorHex: "#123456" }
  }],
  print: {
    paper: "a4",
    orientation: "portrait",
    paperWidthMm: 210,
    paperHeightMm: 297,
    overlapMm: 10,
    strideXmm: 190,
    strideYmm: 277,
    columns: 1,
    rows: 1,
    pages: [{
      index: 0,
      column: 0,
      row: 0,
      origin: { x: -10, y: -10 },
      guides: [
        { axis: "vertical", positionMm: 10 },
        { axis: "vertical", positionMm: 200 },
        { axis: "horizontal", positionMm: 10 },
        { axis: "horizontal", positionMm: 287 }
      ]
    }]
  }
} as unknown as OutputPlan;

const fill = { colorHex: "#abcdef", opacity: 0.25 };
const stroke = { widthMm: 1, style: "dashed" as const, colorHex: "#123456" };

const fillableDrawable = (
  kind: "joinedPath" | "offsetLine" | "polyline",
  segments: OutputPathSegment[],
  elementId = "filled-path"
): OutputDrawable => kind === "polyline"
  ? { kind, elementId, name: elementId, segments, closed: true, stroke, fill }
  : { kind, elementId, name: elementId, segments, stroke, fill };

describe("Output Preview rendering projection", () => {
  const size = { width: 500, height: 400 };
  const viewport = { panX: 0, panY: 0, zoom: 1 };

  it("projects physical page rectangles and page-local guides", () => {
    expect(outputPreviewPageRectsFor(plan, size, viewport)[0]).toEqual({
      x: 240,
      y: -87,
      width: 210,
      height: 297
    });
    const guides = outputPreviewGuideLinesFor(plan, size, viewport);
    expect(guides).toHaveLength(4);
    expect(guides[0]).toEqual({
      x1: 250,
      y1: 210,
      x2: 250,
      y2: -87
    });
  });

  it("keeps model coordinates Y-up at the SVG path boundary", () => {
    expect(outputPreviewPathDataFor(plan.drawables[0], size, viewport)).toBe("M 250 200 L 260 190");
  });

  it("emits one independent closed contour for a filled square without changing its segmented stroke path", () => {
    const square = fillableDrawable("polyline", [
      { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { kind: "line", start: { x: 10, y: 0 }, end: { x: 10, y: 10 } },
      { kind: "line", start: { x: 10, y: 10 }, end: { x: 0, y: 10 } },
      { kind: "line", start: { x: 0, y: 10 }, end: { x: 0, y: 0 } }
    ]);

    expect(outputPreviewFillContourPathDataFor(square, size, viewport)).toBe(
      "M 250 200 L 260 200 L 260 190 L 250 190 L 250 200 Z"
    );
    expect(outputPreviewPathDataFor(square, size, viewport)).toBe(
      "M 250 200 L 260 200 M 260 200 L 260 190 M 260 190 L 250 190 M 250 190 L 250 200"
    );
  });

  it("continues joined Bezier segments with their control points and direction", () => {
    const joined = fillableDrawable("joinedPath", [
      { kind: "line", start: { x: 0, y: 0 }, end: { x: 2, y: 0 } },
      {
        kind: "bezier",
        start: { x: 2, y: 0 },
        control1: { x: 3, y: 1 },
        control2: { x: 4, y: 1 },
        end: { x: 5, y: 0 }
      },
      { kind: "line", start: { x: 5, y: 0 }, end: { x: 0, y: 0 } }
    ]);

    expect(outputPreviewFillContourPathDataFor(joined, size, viewport)).toBe(
      "M 250 200 L 252 200 C 253 199, 254 199, 255 200 L 250 200 Z"
    );
  });

  it("retains existing arc samples as continuation lines in a closed joined path", () => {
    const radians = (degrees: number) => degrees * Math.PI / 180;
    const arcStart = { x: 10, y: 0 };
    const arcEnd = { x: Math.cos(radians(8)) * 10, y: Math.sin(radians(8)) * 10 };
    const arc = fillableDrawable("joinedPath", [
      { kind: "arc", center: { x: 0, y: 0 }, radius: 10, startAngleDeg: 0, sweepAngleDeg: 8 },
      { kind: "line", start: arcEnd, end: arcStart }
    ]);
    const middle = { x: 250 + Math.cos(radians(4)) * 10, y: 200 - Math.sin(radians(4)) * 10 };
    const end = { x: 250 + Math.cos(radians(8)) * 10, y: 200 - Math.sin(radians(8)) * 10 };

    expect(outputPreviewFillContourPathDataFor(arc, size, viewport)).toBe(
      `M 260 200 L ${middle.x} ${middle.y} L ${end.x} ${end.y} L 260 200 Z`
    );
  });

  it("preserves transformed, reversed segment order for a closed offset line", () => {
    const offset = fillableDrawable("offsetLine", [
      { kind: "line", start: { x: 20, y: 30 }, end: { x: 10, y: 30 } },
      { kind: "line", start: { x: 10, y: 30 }, end: { x: 10, y: 20 } },
      { kind: "line", start: { x: 10, y: 20 }, end: { x: 20, y: 30 } }
    ]);

    expect(outputPreviewFillContourPathDataFor(offset, size, { panX: 5, panY: -3, zoom: 2 })).toBe(
      "M 295 137 L 275 137 L 275 157 L 295 137 Z"
    );
  });

  it("does not invent fill for unfilled, open, coincident-endpoint, or plan-suppressed paths", () => {
    const unfilled = { ...fillableDrawable("polyline", []), fill: undefined } as OutputDrawable;
    const open = {
      ...fillableDrawable("polyline", [
        { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
        { kind: "line", start: { x: 10, y: 0 }, end: { x: 0, y: 0 } }
      ]),
      closed: false,
      fill: undefined
    } as OutputDrawable;
    const selfIntersectingWithoutResolvedFill = fillableDrawable("joinedPath", [
      { kind: "line", start: { x: 20, y: 0 }, end: { x: 30, y: 10 } },
      { kind: "line", start: { x: 30, y: 10 }, end: { x: 20, y: 10 } },
      { kind: "line", start: { x: 20, y: 10 }, end: { x: 30, y: 0 } },
      { kind: "line", start: { x: 30, y: 0 }, end: { x: 20, y: 0 } }
    ]);
    const planSuppressed = { ...selfIntersectingWithoutResolvedFill, fill: undefined } as OutputDrawable;

    expect(outputPreviewFillContourPathDataFor(unfilled, size, viewport)).toBeNull();
    expect(outputPreviewFillContourPathDataFor(open, size, viewport)).toBeNull();
    expect(outputPreviewFillContourPathDataFor(planSuppressed, size, viewport)).toBeNull();
  });
});

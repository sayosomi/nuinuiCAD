import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { ComputedGeometry } from "../types/geometry";
import { primitivesForGeometry, primitiveToElement, serializedPrimitiveLines } from "./bakeGeometry";

const compile = (source: string) => {
  const result = compileFreshCanonicalText(source);
  if (result.status === "fatal") throw new Error(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n"));
  return result;
};

describe("shared geometry primitive conversion", () => {
  it("preserves lossless world-coordinate conversion and serializes unnamed primitives without Style references", () => {
    const current = compile([
      "nui 1",
      "style Guide {",
      "  visible: true,",
      "}",
      "point Start = coordinate(x: 0, y: 0)",
      "point Mid = coordinate(x: 5, y: 4)",
      "curve Curve [Guide] = bezier(start: Start, end: (10, 0), startAngle: 0, startLength: 3, endAngle: 180, endLength: 4, intermediates: [knot(point: Mid, angle: 90, incoming: 2, outgoing: 1)])",
      "arc Clockwise = arc(center: (100, 20), radius: 13, start: 230, end: 20, direction: @clockwise)"
    ].join("\n"));
    const evaluation = evaluateElements(
      current.doc.document.elements,
      buildEvaluationOptions({ compiledDocument: current.doc, evaluationLimitIndex: undefined })
    );
    const curve = current.doc.document.elements.find((element) => element.name === "Curve")!;
    const arc = current.doc.document.elements.find((element) => element.name === "Clockwise")!;
    const convertedCurve = primitivesForGeometry(evaluation.computedGeometry.get(curve.id)!);
    const convertedArc = primitivesForGeometry(evaluation.computedGeometry.get(arc.id)!);

    expect(convertedCurve.status).toBe("ok");
    expect(convertedCurve.status === "ok" && convertedCurve.primitives).toHaveLength(2);
    expect(convertedCurve.status === "ok" && convertedCurve.primitives[0]).toMatchObject({
      kind: "bezier",
      start: { x: 0, y: 0 },
      control1: { x: 3, y: 0 },
      control2: { x: 5, y: 2 },
      end: { x: 5, y: 4 }
    });
    expect(convertedArc).toMatchObject({
      status: "ok",
      primitives: [{ kind: "arc", center: { x: 100, y: 20 }, radius: 13, startAngleDeg: 230, endAngleDeg: 20, direction: "clockwise" }]
    });
    if (convertedCurve.status !== "ok") return;

    const generated = primitiveToElement(convertedCurve.primitives[0]!, "snapshot-curve");
    expect(generated).toMatchObject({ name: "", type: "bezierCurve", activity: "visible" });
    expect(generated.modifierNames).toBeUndefined();
    expect(serializedPrimitiveLines(generated, "")).toEqual([
      expect.stringContaining("curve = bezier(start: (0, 0), end: (5, 4)")
    ]);
    expect(serializedPrimitiveLines(generated, "")[0]).not.toContain("Guide");
  });

  it("preserves unsupported and non-lossless conversion reasons", () => {
    const image: ComputedGeometry = {
      kind: "image",
      elementId: "image",
      name: "Reference",
      sourcePath: "fixture.png",
      origin: { kind: "point", elementId: "image", name: "Reference", x: 0, y: 0 },
      naturalWidthPx: 100,
      naturalHeightPx: 50,
      sourceDpi: 100,
      targetPixelsPerMm: 4,
      scale: 1,
      angleDeg: 0,
      mirrorX: false,
      widthMm: 25,
      heightMm: 12.5
    };
    const text: ComputedGeometry = {
      kind: "text",
      elementId: "text",
      name: "Label",
      text: "label",
      anchor: null,
      fontSize: 12
    };
    const closedOffset: ComputedGeometry = {
      kind: "offsetLine",
      elementId: "offset",
      name: "Offset",
      baseLineIds: [],
      start: null,
      end: null,
      segments: [],
      closed: true,
      length: 0,
      startTangentAngleDeg: null,
      endTangentAngleDeg: null
    };

    expect(primitivesForGeometry(image)).toEqual({
      status: "failed",
      reason: { code: "unsupported-geometry-kind", geometryKind: "image" }
    });
    expect(primitivesForGeometry(text)).toEqual({
      status: "failed",
      reason: { code: "unsupported-geometry-kind", geometryKind: "text" }
    });
    expect(primitivesForGeometry(closedOffset)).toEqual({
      status: "failed",
      reason: {
        code: "not-losslessly-representable",
        geometryKind: "offsetLine",
        detail: "closed offset cannot be represented exactly"
      }
    });
  });
});

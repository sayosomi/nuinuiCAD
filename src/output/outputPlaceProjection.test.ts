import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type { DslPhysicalSpan } from "@nuinuicad/nui-language";
import { evaluateOutputPlan } from "./outputCore";
import {
  classifyOutputPlaceAtDragability,
  projectOutputPlaces
} from "./outputPlaceProjection";

const compileSource = (lines: string[]) => {
  const compiled = compileFreshCanonicalText(lines.join("\n"));
  if (compiled.status === "fatal") throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.doc;
};

const spanText = (source: string, span: DslPhysicalSpan | null) =>
  span?.segments.map((segment) => source.slice(segment.from, segment.to)).join("\n") ?? null;

const rangeText = (source: string, range: { from: number; to: number } | null) =>
  range ? source.slice(range.from, range.to) : null;

describe("SAY-108 output place projection", () => {
  it("projects transformed origin, authored properties, placed geometry, and exact source targets", async () => {
    const doc = compileSource([
      "nui 1",
      "const dx: number = 30",
      "namespace G {",
      "  point A = coordinate(x: 5, y: 5)",
      "  point B = coordinate(x: 15, y: 5)",
      "  line AB = segment(start: A, end: B)",
      "}",
      "group GPrint = G::*", "layout L {",
      "  place GPrint(origin: G::A, at: (10, 20), scale: 2, angle: 30, mirror: true)",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]! });
    const [projection] = projectOutputPlaces({ compiledDocument: doc, plan });
    const source = doc.spans.sourceMap.source;

    expect(projection).toBeDefined();
    expect(projection).toMatchObject({
      layoutName: "L",
      groupName: "GPrint",
      transformedOrigin: { x: 10, y: 20 },
      dragability: { draggable: true, literals: { x: 10, y: 20 } }
    });
    expect(projection!.drawables.some((drawable) => drawable.name === "AB")).toBe(true);
    expect(rangeText(source, projection!.statementRange)).toContain("place G");
    expect(spanText(source, projection!.authored.group.sourceSpan)).toBe("GPrint");
    expect(rangeText(source, projection!.authored.group.targetRange)).toBe("GPrint");
    expect(projection!.authored.at.text).toBe("(10, 20)");
    expect(spanText(source, projection!.authored.at.x?.sourceSpan ?? null)).toBe("10");
    expect(spanText(source, projection!.authored.at.y?.sourceSpan ?? null)).toBe("20");
    expect(projection!.authored.origin?.text).toBe("G::A");
    expect(rangeText(source, projection!.authored.origin?.targetRange ?? null)).toBe("A");
    expect(projection!.authored.scale?.text).toBe("2");
    expect(projection!.authored.angle?.text).toBe("30");
    expect(projection!.authored.mirror?.text).toBe("true");
  });

  it("keeps reference/expression-driven at non-draggable while preserving individual definition targets", async () => {
    const doc = compileSource([
      "nui 1",
      "const x: number = 10",
      "const y: number = 20",
      "namespace G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "group GPrint = G::*", "layout L {",
      "  place GPrint(at: (x + 5, y))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]! });
    const [projection] = projectOutputPlaces({ compiledDocument: doc, plan });
    const source = doc.spans.sourceMap.source;

    expect(projection?.dragability).toEqual({
      draggable: false,
      reason: {
        code: "at-not-direct-finite-numeric-literals",
        issues: [
          { axis: "x", reason: "not-direct-numeric-literal" },
          { axis: "y", reason: "not-direct-numeric-literal" }
        ]
      }
    });
    expect(projection?.authored.at.x?.text).toBe("x + 5");
    expect(projection?.authored.at.y?.text).toBe("y");
    expect(projection?.authored.at.x?.references.map((reference) => rangeText(source, reference.targetRange))).toEqual(["x"]);
    expect(projection?.authored.at.y?.references.map((reference) => rangeText(source, reference.targetRange))).toEqual(["y"]);
  });

  it("marks only the non-literal axis when the other coordinate is a direct literal", () => {
    expect(classifyOutputPlaceAtDragability("10", "y")).toEqual({
      draggable: false,
      reason: {
        code: "at-not-direct-finite-numeric-literals",
        issues: [{ axis: "y", reason: "not-direct-numeric-literal" }]
      }
    });
  });

  it("accepts signed and exponent literals but rejects a non-finite direct literal", () => {
    expect(classifyOutputPlaceAtDragability("-10", "+2.5e1")).toEqual({
      draggable: true,
      literals: { x: -10, y: 25 }
    });
    expect(classifyOutputPlaceAtDragability("1e999", "20")).toEqual({
      draggable: false,
      reason: {
        code: "at-not-direct-finite-numeric-literals",
        issues: [{ axis: "x", reason: "non-finite-numeric-literal" }]
      }
    });
  });

  it("does not invent omitted place properties", async () => {
    const doc = compileSource([
      "nui 1",
      "namespace G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "group GPrint = G::*", "layout L {",
      "  place GPrint(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]! });
    const [projection] = projectOutputPlaces({ compiledDocument: doc, plan });

    expect(projection?.authored.origin).toBeUndefined();
    expect(projection?.authored.scale).toBeUndefined();
    expect(projection?.authored.angle).toBeUndefined();
    expect(projection?.authored.mirror).toBeUndefined();
  });

  it("keeps one source projection and one source handle for both output sides", async () => {
    const doc = compileSource([
      "nui 1",
      "namespace G {",
      "  line Symmetric = segment(start: (-10, 0), end: (10, 0))",
      "  text Label = label(text: \"label\", anchor: (0, 5))",
      "}",
      "group GPrint = G::*", "layout L {",
      "  place GPrint(at: (20, 30), mirror: both)",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]! });
    const projections = projectOutputPlaces({ compiledDocument: doc, plan });
    const authoredPlaceId = doc.document.layouts[0]!.placements[0]!.id;

    expect(plan.placements).toHaveLength(1);
    expect(plan.placements[0]).toMatchObject({ id: authoredPlaceId, mirror: "both" });
    expect(projections).toHaveLength(1);
    expect(projections[0]).toMatchObject({ placeId: authoredPlaceId, authored: { mirror: { text: "both" } } });
    expect(projections[0]!.drawables).toHaveLength(3);
    expect(projections[0]!.drawables.filter(({ kind }) => kind === "text")).toHaveLength(1);
    const symmetric = projections[0]!.drawables.filter(({ name }) => name === "Symmetric");
    expect(symmetric).toHaveLength(2);
    expect(symmetric[0]).toMatchObject({ kind: "line", start: { x: 10, y: 30 }, end: { x: 30, y: 30 } });
    expect(symmetric[1]).toMatchObject({ kind: "line", start: { x: 30, y: 30 }, end: { x: 10, y: 30 } });
  });
});

import { describe, expect, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { parseDsl, serializeExtractDeclaration } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";

const base = `nui 1\nline Path = segment(start: (0,0), end: (100,0))\npoint Cut = coordinate(x: 40, y: 0)\npoint Cut1 = coordinate(x: 30, y: 0)\npoint Cut2 = coordinate(x: 70, y: 0)\n`;
const extractFixtures = [
  {
    count: 1,
    source: `${base}extract E(source: Path, parts: [middle: start..Cut])`,
    lengths: [40],
    editedLengths: [40]
  },
  {
    count: 2,
    source: `${base}extract E(source: Path, parts: [lower: start..Cut, upper: Cut..end])`,
    lengths: [40, 60],
    editedLengths: [40, 80]
  },
  {
    count: 3,
    source: `${base}extract E(source: Path, parts: [lower: start..Cut1, middle: Cut1..Cut2, upper: Cut2..end])`,
    lengths: [30, 40, 30],
    editedLengths: [30, 40, 50]
  }
] as const;
describe("extract saved Source and serializer", () => {
  it("serializes head and per-part Style/layer selectors with legal reference syntax", () => {
    const input = "extract E[Common] in finished(source: Path, parts: [a[Local] in draft: start..end, b: end..start], visible: true)";
    const head = parseDsl(input).statements[0];
    if (head.kind !== "extract") throw new Error("Missing head");
    const formatted = serializeExtractDeclaration(head);
    expect(formatted).toContain("extract E[Common] in finished(");
    expect(formatted).toContain("a[Local] in draft: start..end,");
    const reparsed = parseDsl(formatted);
    expect(reparsed.diagnostics).toEqual([]);
    expect(serializeExtractDeclaration(reparsed.statements[0] as typeof head)).toBe(formatted);
  });
  it("#2389 round-trips direct endpoint spelling and physical geometry", () => {
    const prefix = base + "line Guide = segment(start: (20,0), end: (70,0))\n";
    const authored = prefix + "extract E(source: Path, parts: [middle: Guide#start..Guide#end])";
    const cold = compileFreshCanonicalText(authored, true);
    expect(cold.status).toBe("valid");
    const head = parseDsl(authored).statements.find(statement => statement.kind === "extract");
    if (head?.kind !== "extract") throw Error("extract head absent");
    const serialized = serializeExtractDeclaration(head);
    expect(serialized).toContain("middle: Guide#start..Guide#end");
    const warm = compileCanonicalText(cold, prefix + serialized);
    expect(warm.status).toBe("valid");
    expect(warm.doc.document.elements.map(element => element.id)).toEqual(cold.doc.document.elements.map(element => element.id));
    const reopened = compileFreshCanonicalText(prefix + serialized, true);
    expect(reopened.status).toBe("valid");
    const computed = evaluateElementsReference(reopened.doc.document.elements,
      buildEvaluationOptions({ compiledDocument: reopened.doc, evaluationLimitIndex: undefined }));
    expect([...computed.computedGeometry.values()].find(value => value.kind === "joinedPath")).toMatchObject({
      length: 50, start: { x: 20, y: 0 }, end: { x: 70, y: 0 }
    });
  });

  it.each(extractFixtures)("round-trips and reevaluates the explicit $count-part nui 1 fixture", fixture => {
    const parsed = parseDsl(fixture.source);
    const head = parsed.statements.find(statement => statement.kind === "extract")!;
    if (head.kind !== "extract") throw new Error("Missing head");
    expect(head.parts).toHaveLength(fixture.count);
    const formatted = serializeExtractDeclaration(head);
    expect(serializeExtractDeclaration(parseDsl(formatted).statements[0] as typeof head)).toBe(formatted);
    const cold = compileFreshCanonicalText(base + formatted);
    expect(cold.status).toBe("valid");
    const evaluate = (compiled: typeof cold.doc) => evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    const lengths = (result: ReturnType<typeof evaluate>) => [...result.computedGeometry.values()].filter(g => g.kind === "joinedPath").map(g => g.length);
    expect(lengths(evaluate(cold.doc))).toEqual(fixture.lengths);
    const warm = compileCanonicalText(cold, base + formatted);
    expect(warm.doc.document.elements.map(e => e.id)).toEqual(cold.doc.document.elements.map(e => e.id));
    const reopened = compileFreshCanonicalText(base + formatted);
    expect(lengths(evaluate(reopened.doc))).toEqual(lengths(evaluate(cold.doc)));
    const edited = compileCanonicalText(warm, (base + formatted).replace("end: (100,0)", "end: (120,0)"));
    expect(lengths(evaluate(edited.doc))).toEqual(fixture.editedLengths);
  });
});

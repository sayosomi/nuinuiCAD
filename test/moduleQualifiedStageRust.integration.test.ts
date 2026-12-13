import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("SAY-453 caller-qualified Module export stages over Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 30000);

  afterAll(() => rustStdio?.dispose());

  it("matches base, final, named, path, derived-point, and Module-selected export references", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Root = segment(start: (0, 0), end: (9, 12))",
      "const Root_base: line = Root",
      "move Root(from: (0, 0), to: (2, 3))",
      "const Root_rootShifted: line = Root",
      "line RootBase = from(source: Root_base)",
      "line RootNamed = from(source: Root_rootShifted)",
      "module Producer() {",
      "  line L = segment(start: (0, 0), end: (9, 12))",
      "  const L_base: line = L",
      "  move L(from: (0, 0), to: (5, 7))",
      "const L_shifted: line = L",
      "  move L(from: (5, 7), to: (8, 11))",
      "const L_finish: line = L",
      "  curve P = bezier(start: (1, 2), end: (7, 2), startAngle: 45, startLength: 2, endAngle: 135, endLength: 2)",
      "  const P_base: path = P",
      "  move P(from: (1, 2), to: (3, 4))",
      "const P_pathShifted: path = P",
      "  move P(from: (3, 4), to: (6, 8))",
      "const P_pathFinish: path = P",
      "  const Selected: line = L_shifted",
      "  export { L: L, L_base: L_base, L_shifted: L_shifted, L_finish: L_finish, P: P, P_base: P_base, P_pathShifted: P_pathShifted, P_pathFinish: P_pathFinish, Selected: Selected }",
      "}",
      "instance I = Producer()",
      "line PlainLine = from(source: I.L)",
      "line BaseLine = from(source: I.L_base)",
      "line FinalLine = from(source: I.L)",
      "line NamedLine = from(source: I.L_shifted)",
      "path BasePath = from(source: I.P_base)",
      "path FinalPath = from(source: I.P)",
      "path NamedPath = from(source: I.P_pathShifted)",
      "line SelectedLine = from(source: I.Selected)",
      "point Start = offset(from: I.L#start, dx: 0, dy: 0)",
      "point End = offset(from: I.L#end, dx: 0, dy: 0)",
      "point SelectedStart = offset(from: I.Selected#start, dx: 0, dy: 0)",
      "point SelectedEnd = offset(from: I.Selected#end, dx: 0, dy: 0)",
      "line Caller = segment(start: (0, 0), end: (9, 12))",
      "move Caller(from: I.L#start, to: I.L#end)",
      "const Caller_viaExport: line = Caller"
    ].join("\n"), true);
    if (!fixture.compiled) throw new Error("expected compiled caller-qualified stage fixture");
    const analysis = fixture.compiled.doc.moduleSemanticAnalysis;
    if (!analysis) throw new Error("missing Module semantic analysis");
    const references = [...analysis.rootGeometryReferencesByStatementId.values()].flat().map((site) => site.reference);
    const referenceFor = (source: string) => references.find((reference) => reference.source === source);
    for (const member of ["L_base", "L", "L_shifted", "P_base", "P", "P_pathShifted"]) {
      expect(referenceFor(`I.${member}`)?.target).toMatchObject({ kind: "deferredModuleExport", exportName: member });
      expect(referenceFor(`I.${member}`)?.target).not.toHaveProperty("pointKey");
    }
    expect(referenceFor("I.L#start")).toMatchObject({
      role: "derivedPoint",
      target: { kind: "deferredModuleExport", pointKey: "start" }
    });
    expect(referenceFor("I.L#start")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.L#end")).toMatchObject({
      role: "derivedPoint",
      target: { kind: "deferredModuleExport", pointKey: "end" }
    });
    expect(referenceFor("I.L#end")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.Selected#start")).toMatchObject({
      role: "derivedPoint",
      target: { kind: "deferredModuleExport", pointKey: "start" }
    });
    expect(referenceFor("I.Selected#start")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.Selected#end")).toMatchObject({
      role: "derivedPoint",
      target: { kind: "deferredModuleExport", pointKey: "end" }
    });
    expect(referenceFor("I.Selected#end")?.target).not.toHaveProperty("stagePath");
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = (name: string) => {
        const element = fixture.elements.find((candidate) => candidate.name === name);
        if (!element) throw new Error(`missing geometry ${name}`);
        return result.computedGeometry.get(element.id);
      };
      expect(geometry("BaseLine")).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 9, y: 12 } });
      expect(Math.hypot(9, 12)).toBe(15);
      expect(geometry("FinalLine")).toMatchObject({ start: { x: 8, y: 11 }, end: { x: 17, y: 23 } });
      expect(geometry("NamedLine")).toMatchObject({ start: { x: 5, y: 7 }, end: { x: 14, y: 19 } });
      expect(geometry("PlainLine")).toMatchObject({ start: { x: 8, y: 11 }, end: { x: 17, y: 23 } });
      expect(geometry("SelectedLine")).toMatchObject({ start: { x: 5, y: 7 }, end: { x: 14, y: 19 } });
      expect(geometry("RootBase")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 9, y: 12 } });
      expect(geometry("RootNamed")).toMatchObject({ start: { x: 2, y: 3 }, end: { x: 11, y: 15 } });
      expect(geometry("BasePath")).toMatchObject({
        kind: "bezierCurve",
        segments: [expect.objectContaining({
          start: expect.objectContaining({ x: 1, y: 2 }),
          end: expect.objectContaining({ x: 7, y: 2 })
        })]
      });
      expect(geometry("NamedPath")).toMatchObject({
        kind: "bezierCurve",
        segments: [expect.objectContaining({
          start: expect.objectContaining({ x: 3, y: 4 }),
          end: expect.objectContaining({ x: 9, y: 4 })
        })]
      });
      expect(geometry("FinalPath")).toMatchObject({
        kind: "bezierCurve",
        segments: [expect.objectContaining({
          start: expect.objectContaining({ x: 6, y: 8 }),
          end: expect.objectContaining({ x: 12, y: 8 })
        })]
      });
      expect(geometry("Start")).toMatchObject({ kind: "point", x: 8, y: 11 });
      expect(geometry("End")).toMatchObject({ kind: "point", x: 17, y: 23 });
      expect(geometry("SelectedStart")).toMatchObject({ kind: "point", x: 5, y: 7 });
      expect(geometry("SelectedEnd")).toMatchObject({ kind: "point", x: 14, y: 19 });
    }
  }, 30000);
});

describe("SAY-454 Module-local whole-geometry stages in offset inputs over Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 30000);

  afterAll(() => rustStdio?.dispose());

  it("matches base and named Module-local offset stages in TypeScript and persistent Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      "const L_base: line = L",
      "  move L(from: (0, 0), to: (5, 0))",
      "const L_shifted: line = L",
      "  line BaseOffset = offset(sources: [L_base], distance: 2, side: @left)",
      "  line NamedOffset = offset(sources: [L_shifted], distance: 2, side: @left)",
      "}",
      "instance I = M()"
    ].join("\n"));
    if (!fixture.compiled) throw new Error("expected compiled Module-local offset-stage fixture");
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = (name: string) => {
        const element = fixture.elements.find((candidate) => candidate.name === name);
        if (!element) throw new Error(`missing geometry ${name}`);
        return result.computedGeometry.get(element.id);
      };
      expect(geometry("BaseOffset")).toMatchObject({
        kind: "offsetLine",
        length: 20,
        segments: [expect.objectContaining({
          start: expect.objectContaining({ x: 0, y: 2 }),
          end: expect.objectContaining({ x: 20, y: 2 })
        })]
      });
      expect(geometry("NamedOffset")).toMatchObject({
        kind: "offsetLine",
        length: 20,
        segments: [expect.objectContaining({
          start: expect.objectContaining({ x: 5, y: 2 }),
          end: expect.objectContaining({ x: 25, y: 2 })
        })]
      });
    }
  }, 30000);
});

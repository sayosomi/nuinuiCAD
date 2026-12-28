import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../src/model/canvasLayerPresentation";
import {
  geometryValueOccurrenceKey,
  parseDslReferenceToken,
  queryDslCompletion,
  queryDslDocumentSymbols,
  queryDslFormatting,
  queryDslSignatureHelp,
  resolveAuthoredSourceGeometryDeclaration,
  resolveSourceLexicalPath
} from "@nuinuicad/nui-language";
import { compileCanonicalText, compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildOutputPlan } from "../src/output/outputCore";
import { evaluateWithRustOptions, fixtureFromSource as compileFixtureFromSource, normalizeParityPayload, optionsFor } from "./evaluationParitySupport";

const fixtureFromSource = (source: string) => compileFixtureFromSource(source, true);

const sources = `nui 1
layer finished
layer construction
style outline {
  color: foreground,
}
style guide {
  lineType: dashed,
}

line Shoulder = segment(start: (10, 0), end: (20, 0))
line Side = segment(start: (40, 30), end: (40, 10))
line Dart = segment(start: (-5, 12), end: (0, 3))`;

const evaluate = (source: string, previous?: ReturnType<typeof fixtureFromSource>) => {
  const compiled = previous?.compiled && compileCanonicalText(previous.compiled, source);
  if (compiled?.status === "fatal") throw new Error(JSON.stringify(compiled.diagnostics));
  const fixture = compiled ? {
    compiled,
    elements: compiled.doc.document.elements,
    evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex
  } : fixtureFromSource(source);
  const options = optionsFor(fixture);
  const payload = evaluateElementsReferencePayload(fixture.elements, options);
  if (process.env.VITE_RUN_RUST_PARITY === "1") {
    const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath");
    if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
      throw new Error("transformCopyDeclarationRuntime parity requires the provided absolute rustFixtureParityBinaryPath");
    }
    expect(normalizeParityPayload(evaluateWithRustOptions(process.cwd(), fixture.elements, options, { prebuiltBinaryPath }))).toEqual(normalizeParityPayload(payload));
  }
  const result = evaluationPayloadToResult(payload);
  return { fixture, result };
};

const expectEndpoints = (
  evaluated: ReturnType<typeof evaluate>,
  name: string,
  coordinates: [number, number, number, number]
) => {
  const element = evaluated.fixture.elements.find((item) => item.name === name);
  expect(element, name).toBeDefined();
  const geometry = evaluated.result.computedGeometry.get(element!.id);
  expect(geometry, name).toBeDefined();
  expect(geometry).toHaveProperty("start");
  expect(geometry).toHaveProperty("end");
  const { start, end } = geometry as { start: { x: number; y: number }; end: { x: number; y: number } };
  [start.x, start.y, end.x, end.y].forEach((value, index) => expect(value).toBeCloseTo(coordinates[index], 8));
};

describe("#1757 named transformCopy", () => {
  it("keeps a record-prefixed transformCopy member bound to the declaration head", () => {
    const source = `nui 1
record Settings(width: number)
style Mark {
  color: foreground,
}
namespace G {
  line L = segment(start: (0, 0), end: (10, 0))
  transformCopy E[Mark](startPoint: (0, 0), endPoint: (20, 0), parts: [part: L])
  move E.part(from: (0, 0), to: (0, 0))
}
group GSet = G::*
layout Sheet {
  place GSet(at: (0, 0))
}
print P(layout: Sheet, layers: [default], paper: a4, overlap: 0)
svg S(layout: Sheet, layers: [default], margin: 0)`;
    const fresh = compileFreshCanonicalText(source, true);
    const evaluated = evaluate(source);
    const document = evaluated.fixture.compiled!.doc;
    const part = document.document.elements.find((element) => element.name === "part");
    const geometry = part ? evaluated.result.computedGeometry.get(part.id) : undefined;
    const svg = buildOutputPlan({
      compiledDocument: document,
      output: document.document.svgOutputs[0]!,
      evaluation: evaluated.result
    });
    const print = buildOutputPlan({
      compiledDocument: document,
      output: document.document.printOutputs[0]!,
      evaluation: evaluated.result
    });

    expect(fresh.currentCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(evaluated.fixture.compiled!.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(evaluated.result.errors).toEqual([]);
    expect(evaluated.result.geometryValueErrors).toEqual([]);
    expect(geometry).toBeDefined();
    expectEndpoints(evaluated, "part", [20, 0, 30, 0]);
    expect(svg.drawables.map((drawable) => drawable.name)).toContain("part");
    expect(print.drawables.map((drawable) => drawable.name)).toContain("part");
    expect(svg.rustPayload.drawables.map((drawable) => drawable.name)).toContain("part");
    expect(print.rustPayload.drawables.map((drawable) => drawable.name)).toContain("part");
  });

  it.each([
    "shoulder: Shoulder, side: Side, dart[guide] in construction: Dart",
    "dart[guide] in construction: Dart, side: Side, shoulder: Shoulder"
  ])("copies the exact disconnected fixture independently with parts [%s]", (parts) => {
    const evaluated = evaluate(`${sources}

transformCopy Copied[outline] in finished(
  startPoint: (0, 0),
  endPoint: (100, 50),
  scale: 1,
  angleDeg: 90,
  mirrorX: false,
  parts: [${parts},],
)`);
    expect(evaluated.fixture.compiled!.diagnostics).toEqual([]);
    expect(evaluated.result.errors).toEqual([]);
    expect(evaluated.result.geometryValueErrors).toEqual([]);
    expectEndpoints(evaluated, "shoulder", [100, 60, 100, 70]);
    expectEndpoints(evaluated, "side", [70, 90, 90, 90]);
    expectEndpoints(evaluated, "dart", [88, 45, 97, 50]);
    expectEndpoints(evaluated, "Shoulder", [10, 0, 20, 0]);
    expectEndpoints(evaluated, "Side", [40, 30, 40, 10]);
    expectEndpoints(evaluated, "Dart", [-5, 12, 0, 3]);
    expect(evaluated.fixture.elements.some((element) => element.name === "Copied")).toBe(false);
  });

  it.each<[string, [number, number, number, number]]>([
    ["", [12, 20, 12, 23]],
    ["angleDeg: 90,", [10, 22, 7, 22]],
    ["scale: 2,", [14, 20, 14, 26]],
    ["mirrorX: true,", [8, 20, 8, 23]],
    ["mirrorX: true, scale: 2, angleDeg: 90,", [10, 16, 4, 16]]
  ])("uses the evaluated startPoint when endPoint is omitted (%s)", (args, endpoints) => {
    const evaluated = evaluate(`nui 1
line L = segment(start: (12, 20), end: (12, 23))
transformCopy Implicit(startPoint: (10, 20), ${args} parts: [implicit: L])
transformCopy Explicit(startPoint: (10, 20), endPoint: (10, 20), ${args} parts: [explicit: L])`);
    expect(evaluated.fixture.compiled!.diagnostics).toEqual([]);
    expect(evaluated.result.errors).toEqual([]);
    expect(evaluated.result.geometryValueErrors).toEqual([]);
    expectEndpoints(evaluated, "implicit", endpoints);
    expectEndpoints(evaluated, "explicit", endpoints);
  });
});

describe("legacy transformCopy syntax rejection", () => {
  it.each(["line Copied", "const Copied: path"])("rejects %s", (declaration) => {
    const compiled = compileFreshCanonicalText(`${sources}
${declaration} = transformCopy(startPoint: (0, 0), endPoint: (100, 50), baseLines: [Shoulder])`);
    expect(compiled.currentCompiled.document).toBeNull();
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code: "retired-transform-copy-construction" }));
  });

  it("copies the first source alone at the independent coordinates", () => {
    const evaluated = evaluate(`${sources}
transformCopy C(startPoint: (0, 0), endPoint: (100, 50), angleDeg: 90, parts: [Copied: Shoulder])`);
    expect(evaluated.result.errors).toEqual([]);
    expectEndpoints(evaluated, "Copied", [100, 60, 100, 70]);
  });
});

describe("#1757 dependencies", () => {
  it("keeps invalid transformCopy source diagnostics with a preceding root record", () => {
    const evaluated = evaluate(`nui 1
record Settings(width: number)
line L = segment(start: (0, 0), end: (20, 0))
transformCopy E(startPoint: (20, 0), endPoint: (40, 0), parts: [bad: Missing, good: L])`, 1);
    const diagnostic = evaluated.fixture.compiled!.diagnostics.find((item) => item.isolatedExtractPart);
    const bad = evaluated.fixture.elements.find((element) => element.name === "bad");

    expect(evaluated.fixture.compiled!.diagnostics.filter((item) => item.severity === "error")).toHaveLength(1);
    expect(diagnostic).toMatchObject({ severity: "error", isolatedExtractPart: { boundary: "source" } });
    expectEndpoints(evaluated, "good", [20, 0, 40, 0]);
    expect(bad && evaluated.result.computedGeometry.has(bad.id)).toBe(false);
  });

  it.each(["before", "after"])("applies a copied member's later move with a scalar %s the declaration", (position) => {
    const angle = "const angle: number = -45";
    const evaluated = evaluate(`nui 1
${position === "before" ? angle : ""}
line L = segment(start: (0, 0), end: (20, 0))
transformCopy C(startPoint: (0, 0), parts: [copy: L])
${position === "after" ? angle : ""}
move C.copy(from: (0, 0), to: (0, 0), angleDeg: angle)`);
    expect(evaluated.fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(evaluated.result.errors).toEqual([]);
    expectEndpoints(evaluated, "L", [0, 0, 20, 0]);
    expectEndpoints(evaluated, "copy", [0, 0, Math.sqrt(200), -Math.sqrt(200)]);
  });

  it("captures separate source recipes and isolates later source and part edits", () => {
    const evaluated = evaluate(`nui 1
line L = segment(start: (0, 0), end: (20, 0))
move L(from: (0, 0), to: (0, 10))
transformCopy C(startPoint: (0, 0), endPoint: (20, 0), parts: [first: L, second: L])
move L(from: (0, 0), to: (0, 30))
move C.second(from: (0, 0), to: (0, -10))`);
    expect(evaluated.result.errors).toEqual([]);
    expectEndpoints(evaluated, "L", [0, 40, 20, 40]);
    expectEndpoints(evaluated, "first", [20, 10, 40, 10]);
    expectEndpoints(evaluated, "second", [20, 0, 40, 0]);
  });

  it("keeps healthy siblings when the other member's source cannot resolve", () => {
    const evaluated = evaluate(`nui 1
line L = segment(start: (0, 0), end: (20, 0))
transformCopy C(startPoint: (0, 0), parts: [bad: Missing, good: L])`);
    expect(evaluated.fixture.compiled!.diagnostics).toHaveLength(1);
    expect(evaluated.fixture.compiled!.diagnostics[0]?.isolatedExtractPart?.boundary).toBe("source");
    expect(evaluated.result.errors).toHaveLength(1);
    expectEndpoints(evaluated, "good", [0, 0, 20, 0]);
    expect(evaluated.result.computedGeometry.has(evaluated.fixture.elements.find(element => element.name === "bad")!.id)).toBe(false);
  });
});

describe("#1757 primitive and publication contracts", () => {
  it("preserves a mirrored arc sweep, closed paths, and independent source orientation", () => {
    const { fixture, result } = evaluate(`nui 1
line AB = segment(start: (0, 0), end: (10, 0))
line BC = segment(start: (20, 0), end: (10, 0))
arc Quarter = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)
line Loop = polyline(points: [(0, 0), (6, 0), (0, 8)], closed: true)
transformCopy Parts(startPoint: (0, 0), endPoint: (30, 40), mirrorX: true, scale: 2, angleDeg: 90,
  parts: [p: AB, q: BC, duplicate: AB, arcPart: Quarter, loopPart: Loop])
`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const geometry = (name: string) => result.computedGeometry.get(fixture.elements.find(element => element.name === name)!.id);
    for (const [name, from, to] of [["p", 40, 20], ["q", 0, 20], ["duplicate", 40, 20]] as const) {
      expect(geometry(name)).toMatchObject({ segments: [{ kind: "line", start: { x: expect.closeTo(30, 8), y: from }, end: { x: expect.closeTo(30, 8), y: to } }] });
    }
    expect(new Set(["p", "q", "duplicate"].map(name => geometry(name)?.elementId)).size).toBe(3);
    expect(geometry("arcPart")).toMatchObject({
      segments: [{
        kind: "arc", center: { x: 30, y: 40 }, radius: 20, sweepAngleDeg: -90,
        start: { x: 30, y: 20 }, end: { x: 10, y: expect.closeTo(40, 8) }
      }]
    });
    expect(geometry("Quarter")).toMatchObject({ radius: 10, sweepAngleDeg: 90 });
    expect(geometry("loopPart")).toMatchObject({ closed: true, length: 48, segments: [{ kind: "line" }, { kind: "line" }, { kind: "line" }] });
  });

  it("keeps loop-owned copies independent with an outer point and an iteration scalar", () => {
    const { fixture, result } = evaluate(`nui 1
const draw: boolean = true
point A = coordinate(x: 0, y: 0)
line L = segment(start: A, end: (10, 0))
for i in range(min: 0, max: 2, step: 1) {
  if (draw) {
    transformCopy C(startPoint: A, endPoint: (0, 5 * i), parts: [edge: L])
  }
}
`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const template = fixture.elements.find(element => element.name === "edge")!.id;
    const rows = result.forGroupGeneratedRows!.filter(row => row.templateElementId === template);
    expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(3);
    expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toMatchObject(
      [0, 5, 10].map(y => ({ start: { x: 0, y }, end: { x: 10, y } }))
    );
  });

  it.each([
    "transformCopy C(parts: [part: L])",
    "transformCopy C(startPoint: (0, 0), endPoint: Missing, parts: [part: L])",
    "transformCopy C(startPoint: (0, 0), parts: [])",
    "transformCopy C(startPoint: (0, 0), parts: [part: L, part: L])",
    "transformCopy C(startPoint: (0, 0), parts: [part: L])\npath Use = from(source: C)"
  ])("rejects an invalid copy declaration or namespace use", (declaration) => {
    const source = `nui 1\nline L = segment(start: (0, 0), end: (10, 0))\n${declaration}`;
    expect(compileFreshCanonicalText(source).diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  });

  it("honors style, layer and visibility independently of the source properties", () => {
    const { fixture, result } = evaluate(`${sources}
style ancestor {
  width: 2px,
}
group GSet = G::*
apply GSet(style: ancestor)
namespace G {
  line Hidden[guide] in construction = segment(start: (0, 0), end: (4, 0))
  transformCopy Inherited[outline] in finished(startPoint: (0, 0),
    parts: [normal: Hidden, accent[guide] in construction: Shoulder])
  if (false) {
    transformCopy Off(startPoint: (0, 0), parts: [disabled: Shoulder])
  }
  transformCopy HiddenCopies in construction(startPoint: (0, 0), parts: [hiddenCopy: Shoulder])
}`);
    expect(result.errors).toEqual([]);
    const elements = fixture.elements;
    const normal = elements.find(element => element.name === "normal")!;
    const accent = elements.find(element => element.name === "accent")!;
    const hidden = elements.find(element => element.name === "Hidden")!;
    const disabled = elements.find(element => element.name === "disabled")!;
    const hiddenCopy = elements.find(element => element.name === "hiddenCopy")!;
    expect(normal.modifierNames).toEqual(["outline"]);
    expect(accent.modifierNames).toEqual(["outline", "guide"]);
    const layers = fixture.compiled!.doc.document.sourceLayerMembershipsByElementId;
    expect(layers?.get(normal.id)).toMatchObject({ layerName: "finished" });
    expect(layers?.get(accent.id)).toMatchObject({ layerName: "construction" });
    expect(layers?.get(hidden.id)).toMatchObject({ layerName: "construction" });
    expect(result.effectiveVisibleElementIds?.has(normal.id)).toBe(true);
    expect(result.effectiveVisibleElementIds?.has(hidden.id)).toBe(true);
    expect(result.effectiveVisibleElementIds?.has(hiddenCopy.id)).toBe(true);
    const compiled = fixture.compiled!.doc;
    const baseline = projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result,sourceVisibility:true});
    const row = baseline.layers.find(layer=>layer.name==="construction")!;
    const presentation = projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result,sourceVisibility:true,
      viewOverrides:new Map([[row.id,{rowId:row.id,sourceVisible:true,visible:false}]])});
    const visible = canvasLayerVisibleElementIds(new Set(result.computedGeometry.keys()),presentation);
    expect(visible.has(normal.id)).toBe(true);
    expect(visible.has(hidden.id)).toBe(false);
    expect(visible.has(hiddenCopy.id)).toBe(false);
    expect(result.computedGeometry.has(hiddenCopy.id)).toBe(true);
    expect(result.computedGeometry.has(disabled.id)).toBe(false);
    expectEndpoints({ fixture, result }, "normal", [0, 0, 4, 0]);
  });
});


describe("#1757 source authoring and save/reload", () => {
  it("preserves a named member and its omitted endpoint through formatting and a source edit", () => {
    const sourceText = `nui 1
// Keep the basis live.
const pivot: number = 10
point Anchor = coordinate(x: pivot, y: 20)
line L = segment(start: (12, 20), end: (12, 23))
transformCopy C(
startPoint: Anchor,
angleDeg: 90,
parts: [part: L],
)`;
    const formatting = queryDslFormatting({ normalizedSource: sourceText, options: { tabSize: 2, insertSpaces: true } });
    const formatted = [...formatting].sort((a, b) => b.range.from - a.range.from).reduce(
      (text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), sourceText);
    expect(formatted).toContain("// Keep the basis live.");
    expect(formatted).not.toContain("endPoint:");
    const first = compileFreshCanonicalText(formatted, true);
    const compiled = first.currentCompiled;
    expect(first.diagnostics).toEqual([]);
    const snapshot = { normalizedSource: formatted, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const semantic = { compiled, sourceRevision: snapshot.sourceRevision, sourceText: formatted };
    const signature = queryDslSignatureHelp({
      source: snapshot, semantic, position: formatted.indexOf("startPoint:") + "startPoint: ".length
    });
    expect(signature?.signatures[0]?.parameters).toContainEqual(expect.objectContaining({ name: "endPoint", optional: true }));
    const symbols = queryDslDocumentSymbols({ source: snapshot, statements: compiled.statements, sourceMap: compiled.spans.sourceMap });
    expect(symbols.find(symbol => symbol.name === "C")).toMatchObject({
      kind: "object", detail: "transformCopy", children: [{ name: "part" }]
    });
    const prefix = "nui 1\ntransformCopy Incomplete(";
    const completions = queryDslCompletion({ source: { normalizedSource: prefix, sourceRevision: 0 }, position: prefix.length });
    expect(completions?.candidates).toContainEqual(expect.objectContaining({ label: "endPoint" }));

    const edited = formatted.replace("pivot: number = 10", "pivot: number = 9");
    const next = compileCanonicalText(first, edited);
    expect(next.diagnostics).toEqual([]);
    const id = (result: typeof first) => result.doc.document.elements.find(element => element.name === "part")!.id;
    expect(id(next)).toBe(id(first));
    expectEndpoints(evaluate(formatted), "part", [10, 22, 7, 22]);
    expectEndpoints(evaluate(edited), "part", [9, 23, 6, 23]);
  });
});

const operandLine = "line L = segment(start: (0, 0), end: (10, 0))";
const operandHead = (kind: "extract" | "transformCopy", part: string, params = "") =>
  kind === "extract"
    ? `extract C(source: L, parts: [${part}: start..end])`
    : `transformCopy C(startPoint: (0, 0), endPoint: (20, 0)${params}, parts: [${part}: L])`;

const inOperandModule = (body: string) => `module Shape() {
${body}
}
instance One = Shape()`;

const operandContexts = [
  ["root", (body: string) => body],
  ["Group", (body: string) => `namespace G {\n${body}\n}`],
  ["Module", inOperandModule],
  ["for/if", (body: string) => `const draw: boolean = true
for i in range(min: 0, max: 1, step: 1) {
  if (draw) {
${body}
  }
}`],
  ["record-prefixed root", (body: string) => `record Settings(width: number)\n${body}`]
] as const;

const operandKinds = ["extract", "transformCopy"] as const;
const operandParts = ["L", "CopiedL"] as const;

const expectOperandGeometry = (evaluated: ReturnType<typeof evaluate>) => {
  expect(evaluated.fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(evaluated.result.errors).toEqual([]);
  expect(evaluated.result.geometryValueErrors).toEqual([]);
  return [...evaluated.result.computedGeometry.values()].filter(g => g.kind === "joinedPath" || g.kind === "offsetLine");
};

describe("#1813 declaration operands", () => {
  it.each(operandContexts.flatMap(([scope, wrap]) =>
    operandKinds.flatMap(kind => operandParts.map(part => [scope, kind, part, wrap] as const))
  ))("resolves %s %s using part name %s (A)", (scope, kind, part, wrap) => {
    const head = operandHead(kind, part).replace(
      "endPoint: (20, 0)",
      scope === "for/if" ? "endPoint: (20, 5 * i)" : "endPoint: (20, 0)"
    );
    const evaluated = evaluate(`nui 1\n${wrap(`${operandLine}\n${head}`)}`);
    const members = expectOperandGeometry(evaluated);
    const compiled = evaluated.fixture.compiled!.currentCompiled;
    const namespace = compiled.sourceLexicalNamespace!;
    const headIndex = compiled.statements.findIndex(statement => statement.kind === "extract");
    const originalLookup = resolveSourceLexicalPath(namespace, headIndex, parseDslReferenceToken("L"));
    const member = resolveAuthoredSourceGeometryDeclaration(namespace, headIndex, parseDslReferenceToken("C"), part);
    if (originalLookup.kind !== "resolved" || !member) throw new Error("Missing operand declarations");
    const originalId = originalLookup.declaration.statementId;
    const memberId = member.statementId;
    expect(memberId).not.toBe(originalId);

    const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis!;
    const body = analysis.definitions.flatMap(definition => definition.bodyStatements).find(item => item.statementId === memberId);
    const sites = body?.geometryReferences ?? analysis.rootGeometryReferencesByStatementId.get(memberId) ?? [];
    expect(sites.filter(site => site.runtimeOnly)).toMatchObject([{ reference: { target: { kind: "geometryValue", statementId: memberId } } }]);
    expect(sites.find(site => !site.runtimeOnly)?.reference.target).toMatchObject({
      kind: scope === "for/if" ? "forGroupOccurrence" : "sourceGeometry", statementId: originalId
    });
    const value = analysis.geometryValues.find(item => item.statementId === memberId);
    expect(value?.construction).toMatchObject({ source: { target: { statementId: originalId } } });

    const originalElementId = compiled.moduleMaterialization?.executionStatements
      .find(entry => entry.sourceStatementId === originalId)?.runtimeElementId
      ?? compiled.statementMap!.elementIdByStatementIndex.get(originalLookup.declaration.statementIndex);
    const program = compiled.geometryValueProgram?.filter(entry => entry.sourceStatementId === memberId) ?? [];
    expect(program).toHaveLength(1);
    expect(program[0]!.construction).toMatchObject({ source: { target: { statementId: originalElementId } } });
    const graph = compiled.typedDependencyGraph!;
    expect(graph.cycles).toEqual([]);
    const occurrence = geometryValueOccurrenceKey(program[0]!.occurrence);
    expect(graph.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "geometry-value", id: occurrence }),
      to: expect.objectContaining({ kind: "geometry-stage", ownerId: originalElementId })
    }));
    expect(graph.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "element", name: part }),
      to: expect.objectContaining({ kind: "geometry-value", id: occurrence })
    }));
    const rows = scope === "for/if" ? 2 : 1;
    const originals = [...evaluated.result.computedGeometry.values()].filter(g => g.kind === "line");
    expect(originals).toHaveLength(rows);
    expect(members).toHaveLength(rows);
    expect(new Set([...originals, ...members].map(g => g.elementId)).size).toBe(rows * 2);
    expect(originals).toMatchObject(Array.from({ length: rows }, () => ({
      start: { x: 0, y: 0 }, end: { x: 10, y: 0 }
    })));
    const dx = kind === "extract" ? 0 : 20;
    expect(members).toMatchObject(Array.from({ length: rows }, (_, index) => {
      const y = kind === "transformCopy" && scope === "for/if" ? index * 5 : 0;
      return { start: { x: dx, y }, end: { x: dx + 10, y } };
    }));
  });

  const point = "point P = coordinate(x: 5, y: 0)";
  const copy = (args: string, part: string) => `transformCopy C(${args}, parts: [${part}: L])`;
  const families = [
    ["sibling", "line B = segment(start: (0, 3), end: (10, 3))",
      (collide: boolean) => `transformCopy C(startPoint: (0, 0), parts: [${collide ? "L: B, B: L" : "CopiedB: B, CopiedL: L"}])`,
      [[0, 3, 10, 3], [0, 0, 10, 0]]],
    ["start point", point,
      (collide: boolean) => copy("startPoint: P, endPoint: (20, 0)", collide ? "P" : "Part"), [[15, 0, 25, 0]]],
    ["extract boundary", point,
      (collide: boolean) => `extract C(source: L, parts: [${collide ? "P" : "Part"}: start..P])`, [[0, 0, 5, 0]]],
    ["scale", "const factor: number = 2",
      (collide: boolean) => copy("startPoint: (0, 0), scale: factor", collide ? "factor" : "Part"), [[0, 0, 20, 0]]],
    ["coordinate scalar", "const factor: number = 2",
      (collide: boolean) => copy("startPoint: (0, 0), endPoint: (5 * factor, 0)", collide ? "factor" : "Part"), [[10, 0, 20, 0]]],
    ["end point", point,
      (collide: boolean) => copy("startPoint: (0, 0), endPoint: P", collide ? "P" : "Part"), [[5, 0, 15, 0]]],
    ["angle", "const angle: number = 90",
      (collide: boolean) => copy("startPoint: (0, 0), angleDeg: angle", collide ? "angle" : "Part"), [[0, 0, 0, 10]]],
    ["mirror", "const flag: boolean = true",
      (collide: boolean) => copy("startPoint: (0, 0), mirrorX: flag", collide ? "flag" : "Part"), [[0, 0, -10, 0]]],
    ["geometry property", "line Measure = segment(start: (0, 0), end: (5, 0))",
      (collide: boolean) => copy("startPoint: (0, 0), scale: Measure#length / 5", collide ? "Measure" : "Part"), [[0, 0, 10, 0]]],
    ["geometry builtin", "line Measure = segment(start: (0, 0), end: (5, 0))",
      (collide: boolean) => copy("startPoint: (0, 0), scale: distance(Measure#start, Measure#end) / 5", collide ? "Measure" : "Part"), [[0, 0, 10, 0]]]
  ] as const;
  it.each(["root", "Module"].flatMap(scope =>
    families.flatMap(([name, inputs, head, coordinates]) =>
      [true, false].map(collide => [scope, name, collide, inputs, head, coordinates] as const)
    )
  ))("resolves %s %s with collision=%s (B)", (scope, name, collide, inputs, head, coordinates) => {
    const body = [operandLine, inputs, head(collide)].join("\n");
    const evaluated = evaluate(`nui 1\n${scope === "Module" ? inOperandModule(body) : body}`);
    const members = expectOperandGeometry(evaluated);
    expect(members).toMatchObject(coordinates.map(([x1, y1, x2, y2]) => ({
      start: { x: expect.closeTo(x1, 8), y: expect.closeTo(y1, 8) },
      end: { x: expect.closeTo(x2, 8), y: expect.closeTo(y2, 8) }
    })));
    if (name === "geometry builtin" || name === "geometry property") {
      const compiled = evaluated.fixture.compiled!.currentCompiled;
      const measure = evaluated.fixture.elements.find(e => e.type === "line" && e.name === "Measure")!;
      const entry = compiled.geometryValueProgram![0]!;
      expect(compiled.typedDependencyGraph!.edges).toContainEqual(expect.objectContaining({
        from: expect.objectContaining({ kind: "geometry-value", id: geometryValueOccurrenceKey(entry.occurrence) }),
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: measure.id })
      }));
    }
  });

  it.each([
    ["undefined input", "transformCopy C(startPoint: (0, 0), parts: [L: Missing])", "module-undefined-geometry-reference"],
    ["duplicate member", `${operandLine}\nextract C(source: L, parts: [Part: start..end, Part: start..end])`, "extract-duplicate-part"],
    ["Module outer capture", `${operandLine}\n${inOperandModule(operandHead("extract", "L"))}`, "module-outer-capture"],
    ["genuine cycle", "point A = offset(from: B, dx: 1, dy: 0)\npoint B = offset(from: A, dx: 1, dy: 0)", "dependency-cycle"]
  ])("reports %s (D)", (_name, body, code) => {
    const compiled = compileFreshCanonicalText(`nui 1\n${body}`);
    expect(compiled.diagnostics.filter(d => d.severity === "error").map(d => d.code)).toContain(code);
  });

  it("keeps ordinary nearest-scope shadowing (D)", () => {
    const evaluated = evaluate(`nui 1
${operandLine}
namespace G {
  line L = segment(start: (0, 3), end: (10, 3))
  ${operandHead("extract", "L")}
}`);
    expect(expectOperandGeometry(evaluated)).toMatchObject([{ start: { x: 0, y: 3 }, end: { x: 10, y: 3 } }]);
  });

  it.each(operandKinds.flatMap(kind => operandParts.map(part => [kind, part] as const)))(
    "keeps the captured prefix for %s / %s (E)", (kind, part) => {
      const evaluated = evaluate(`nui 1
${operandLine}
move L(from: (0, 0), to: (0, 10))
${operandHead(kind, part).replace("endPoint: (20, 0)", "endPoint: (0, 0)")}
move L(from: (0, 0), to: (0, 30))`);
      expect(expectOperandGeometry(evaluated)).toMatchObject([{ start: { x: 0, y: 10 }, end: { x: 10, y: 10 } }]);
      const program = evaluated.fixture.compiled!.currentCompiled.geometryValueProgram!;
      expect(program[0]?.construction).toMatchObject({ source: { target: { stagePath: ["$prefix:2"] } } });
      const original = [...evaluated.result.computedGeometry.values()].find(g => g.kind === "line");
      expect(original).toMatchObject({ start: { x: 0, y: 40 }, end: { x: 10, y: 40 } });
    }
  );

  it.each(operandKinds.flatMap(kind => operandParts.map(part => [kind, part] as const)))(
    "updates %s / %s when the source parameter changes (E)", (kind, part) => {
      const source = `nui 1
const width: number = 10
line L = segment(start: (0, 0), end: (width, 0))
${operandHead(kind, part)}
move C.${part}(from: (0, 0), to: (0, 4))`;
      const before = evaluate(source);
      const after = evaluate(source.replace("number = 10", "number = 20"), before.fixture);
      expect(after.fixture.elements.map(e => e.id)).toEqual(before.fixture.elements.map(e => e.id));
      const x = kind === "extract" ? 0 : 20;
      for (const [evaluated, width] of [[before, 10], [after, 20]] as const) {
        expect(expectOperandGeometry(evaluated)).toMatchObject([{ start: { x, y: 4 }, end: { x: x + width, y: 4 } }]);
        const original = [...evaluated.result.computedGeometry.values()].find(g => g.kind === "line");
        expect(original).toMatchObject({ start: { x: 0, y: 0 }, end: { x: width, y: 0 } });
      }
    }
  );
});

describe("#2645 point members", () => {
  const source = `nui 1
point Apex = coordinate(x: 10, y: 20)
line Shoulder = segment(start: Apex, end: (30, 20))
transformCopy Copied(startPoint: (0, 0), endPoint: (100, 50), angleDeg: 90, parts: [shoulder: Shoulder, apex: Apex])
line Guide = segment(start: Copied.apex, end: (100, 100))`;

  it("shares the path transform and materializes an independent point", () => {
    const mixed = evaluate(source);
    expectEndpoints(mixed, "shoulder", [80, 60, 80, 80]);
    expectEndpoints(mixed, "Guide", [80, 60, 100, 100]);
    const apex = mixed.fixture.elements.find(item => item.name === "apex")!;
    expect(mixed.result.computedGeometry.get(apex.id)).toMatchObject({ kind: "point", x: 80, y: 60 });
    const reflected = evaluate(source.replace("parts:", "mirrorX: true, scale: 2, parts:"));
    expectEndpoints(reflected, "Guide", [60, 30, 100, 100]);
    expectEndpoints(reflected, "shoulder", [60, 30, 60, -10]);
  });

  it("keeps copied points out of path-only arguments", () => {
    const bad = compileFreshCanonicalText(source + "\npath Wrong = from(source: Copied.apex)", true);
    expect(bad.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", line: 6 }));
  });

  it("resolves a forward point copy through another named member", () => {
    const chain = source.replace("apex: Apex", "apex: Other.p") +
      "\ntransformCopy Other(startPoint: (0, 0), parts: [p: Apex, alias: Apex])";
    expectEndpoints(evaluate(chain), "Guide", [80, 60, 100, 100]);
  });

  it("offers point and path declarations at a member source", () => {
    const compiled = evaluate(source).fixture.compiled!.doc;
    const sourceRevision = compiled.sourceRevision;
    const completion = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision },
      position: source.indexOf("apex: Apex") + "apex: ".length,
      semantic: { compiled, sourceRevision }
    });
    expect(completion?.candidates.map(candidate => candidate.label)).toEqual(expect.arrayContaining(["Apex", "Shoulder"]));
  });

  it.each(operandContexts)("resolves copied points inside %s", (scope, wrap) => {
    const [header, point, line, copy, guide] = source.split("\n");
    const input = scope === "for/if"
      ? [header, point, line, wrap(copy)].join("\n")
      : [header, wrap([point, line, copy, guide].join("\n"))].join("\n");
    const evaluated = evaluate(input);
    expectOperandGeometry(evaluated);
    expect([...evaluated.result.computedGeometry.values()]).toContainEqual(
      expect.objectContaining({ kind: "point", x: 80, y: 60 }));
  });

  it("copies an endpoint as a point", () => {
    expectEndpoints(evaluate(source.replace("apex: Apex", "apex: Shoulder#end")), "Guide", [80, 80, 100, 100]);
  });

  it("isolates a missing sibling while preserving the point", () => {
    const mixed = evaluate(source.replace("shoulder: Shoulder", "shoulder: Missing"));
    expectEndpoints(mixed, "Guide", [80, 60, 100, 100]);
    expect(mixed.fixture.compiled!.diagnostics).toContainEqual(expect.objectContaining({
      isolatedExtractPart: expect.objectContaining({ boundary: "source" })
    }));
  });

  it("copies a public Module point", () => {
    const evaluated = evaluate(`nui 1
module Shape() {
  point Apex = coordinate(x: 10, y: 20)
  export { Tip: Apex }
}
instance One = Shape()
transformCopy C(startPoint: (0, 0), endPoint: (5, 5), parts: [p: One.Tip])
line Guide = segment(start: C.p, end: (0, 0))`);
    expectEndpoints(evaluated, "Guide", [15, 25, 0, 0]);
  });

  it("copies a Module point argument", () => {
    const evaluated = evaluate(`nui 1
point Origin = coordinate(x: 10, y: 20)
module Shape(Apex: point) {
  transformCopy C(startPoint: (0, 0), endPoint: (5, 5), parts: [p: Apex])
  line Guide = segment(start: C.p, end: (0, 0))
}
instance One = Shape(Apex: Origin)`);
    expectOperandGeometry(evaluated);
    expect([...evaluated.result.computedGeometry.values()]).toContainEqual(
      expect.objectContaining({ kind: "point", x: 15, y: 25 }));
  });

  it("tracks source edits with only point members", () => {
    const points = source.replace("shoulder: Shoulder, ", "");
    const initial = evaluate(points);
    expectEndpoints(initial, "Guide", [80, 60, 100, 100]);
    expectEndpoints(evaluate(points.replace("x: 10", "x: 15"), initial.fixture), "Guide", [80, 65, 100, 100]);
  });
});

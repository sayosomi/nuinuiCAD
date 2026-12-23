import { renderHook, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { evaluationStateIsCurrentFor, useEvaluationEngine } from "../geometry/useEvaluationEngine";
import type { RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import {
  confirmVscodeReferencePickCanvasSession, referencePickHoverForCanvasOption,
  selectVscodeReferencePickCanvasDraft, startVscodeReferencePickCanvasSession
} from "../vscode/referencePickCanvasSession";
import { planVscodeReferencePickSourceEdit } from "../vscode/referencePickSourceEdit";
import { referencePickTargetProofFor } from "../vscode/referencePickProtocol";
import { compileDslDocument, createModuleRuntimeContext, resolveSourceLexicalPath, type CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { sourceReferenceText } from "./moduleSemanticCandidateBoundary";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { referencePickCandidates } from "./referencePickCandidates";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "./canvasLayerPresentation";
import pickExample from "../../test/fixtures/issue-1760/pick.nui?raw";
import generatedInputFixture from "../../test/fixtures/issue-1760/generated-input.nui?raw";

const REVISION = 52;

const compileSource = (source: string): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `pick-scope:${index}`]))
  });
};

const targetAt = (source: string, compiled: CompiledDslDocument, fragment: string) => {
  const from = source.indexOf(fragment);
  if (from < 0) throw new Error(`missing target fragment: ${fragment}`);
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: REVISION },
    position: from + "sources: [".length,
    semantic: { sourceRevision: REVISION, compiled }
  });
  if (!target) throw new Error(`no target for fragment: ${fragment}`);
  return target;
};

const evaluationInput = (compiled: CompiledDslDocument) => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture did not compile");
  const options = buildEvaluationOptions({
    evaluationLimitIndex: compiled.document.evaluationLimitIndex,
    compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion }
  });
  return { elements: compiled.document.elements, options };
};

const evaluate = (compiled: CompiledDslDocument) => {
  const { elements, options } = evaluationInput(compiled);
  return evaluateElements(elements, options);
};

// Source remains semantically addressable on hidden layers; the visual
// projection is the same filter as the actual Canvas Pick overlay.
const visibleCandidatesFor = (compiled:CompiledDslDocument,evaluation:ReturnType<typeof evaluate>, candidates:ReturnType<typeof referencePickCandidates>) => {
  const layers = projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document!.elements,evaluation,moduleMaterialization:compiled.moduleMaterialization});
  const hidden = layers.layers.find(row => row.name === "HiddenLayer");
  if (!hidden) return candidates;
  const visible = canvasLayerVisibleElementIds(new Set(candidates.map(c=>c.elementId)), {...layers,hiddenLayerIds:new Set([hidden.id])});
  return candidates.filter(c=>visible.has(c.elementId));
};
const bases = (
  source: string,
  compiled: CompiledDslDocument,
  fragment: string
) => referencePickCandidates({
  compiled,
  evaluation: evaluate(compiled),
  target: targetAt(source, compiled, fragment)
}).flatMap((candidate) => candidate.options.map((option) => option.reference.base));

describe("referencePickCandidates source scope", () => {
  it("uses the shortest authored lexical path that resolves to the candidate", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "namespace G {",
      "  line In = segment(start: A, end: B)",
      "  line InnerUse = offset(sources: [In], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "line OuterUse = offset(sources: [G::In], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    expect(bases(source, compiled, "sources: [In]")).toContain("In");
    expect(bases(source, compiled, "sources: [G::In]")).toContain("G::In");
  });

  it("#1789 resolves nested groups by shortest spelling and escapes a shadow at the root", () => {
    const source = [
      "nui 1",
      "module M(width: number) {",
      "  line Out = segment(start: (0, 0), end: (width, 0))",
      "  line Private = segment(start: (0, 5), end: (width, 5))",
      "  export { Out: Out }",
      "}",
      "namespace G {",
      "  namespace Nested {",
      "    instance I = M(width: 10)",
      "  }",
      "  line OuterBase = segment(start: (0, 20), end: (10, 20))",
      "  line OuterTarget = offset(sources: [OuterBase], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "namespace H {",
      "  namespace G {",
      "    namespace Nested {",
      "      instance I = M(width: 30)",
      "    }",
      "  }",
      "  line InnerBase = segment(start: (0, 40), end: (10, 40))",
      "  line InnerTarget = offset(sources: [InnerBase], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluate(compiled);
    expect(evaluation.errors).toEqual([]);
    expect(bases(source, compiled, "sources: [OuterBase]")).toContain("Nested::I::Out");
    const target = targetAt(source, compiled, "sources: [InnerBase]");
    const candidates = referencePickCandidates({ compiled, evaluation, target });
    for (const [base, absolute] of [["G::Nested::I::Out", false], ["::G::Nested::I::Out", true]] as const) {
      const matching = candidates.filter(c => c.options.some(o => o.reference.base === base));
      expect(matching).toHaveLength(1);
      const name = resolveSourceLexicalPath(compiled.sourceLexicalNamespace!, target.sourceAnchor.statementIndex,
        { absolute, segments: ["G", "Nested", "I"] });
      if (name.kind !== "resolved") throw new Error("test fixture must resolve both spellings");
      expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(matching[0]!.elementId)?.instancePath.at(-1))
        .toBe(name.declaration.statementId);
      expect(evaluation.computedGeometry.get(matching[0]!.elementId)).toMatchObject({
        end: { x: absolute ? 10 : 30, y: 0 }
      });
      const position = source.indexOf("sources: [InnerBase]") + "sources: [".length;
      const sourceSnapshot = { normalizedSource: source, sourceRevision: REVISION };
      const proof = referencePickTargetProofFor(source, target)!;
      const uri = "file:///issue-1789-shadow.nui";
      const opened = startVscodeReferencePickCanvasSession({
        request: { type: "referencePickStartRequest", requestId: 1789, documentUri: uri, documentVersion: 1,
          normalizedSourceOffset: position, targetProof: proof },
        authoritativeDocumentUri: uri, authoritativeDocumentVersion: 1, source: sourceSnapshot,
        compiled, evaluation, evaluationIsCurrent: true
      });
      if (!opened.session || opened.result.status !== "started") throw new Error("shadowed Pick did not start");
      const hit = opened.session.candidates.find(c => c.elementId === matching[0]!.elementId)!;
      const option = hit.options.find(o => o.kind === "geometry" && o.reference.base === base)!;
      // This slot accepts multiple paths: deselect its seed then choose the
      // exact candidate, as the Canvas UI would.
      const seedOwner = opened.session.candidates.find(c => c.options.some(o => o.reference.base === "InnerBase"))!;
      const seed = seedOwner.options.find(o => o.kind === "geometry" && o.reference.base === "InnerBase")!;
      const cleared = selectVscodeReferencePickCanvasDraft(opened.session, referencePickHoverForCanvasOption(seedOwner, seed));
      const chosen = selectVscodeReferencePickCanvasDraft(cleared, referencePickHoverForCanvasOption(hit, option));
      const { result } = confirmVscodeReferencePickCanvasSession(chosen);
      if (result?.resultKind !== "geometry") throw new Error("shadowed Pick did not confirm");
      const receiver = absolute ? "::G::Nested::I" : "G::Nested::I";
      expect(result.references).toEqual([{ base, authoredMember: { receiver, name: "Out" } }]);
      const edit = planVscodeReferencePickSourceEdit({
        source: sourceSnapshot, compiled, normalizedSourceOffset: position, targetProof: proof,
        references: result.references, allowedCandidateReferences: opened.result.candidateReferences
      });
      expect(edit).not.toBeNull();
      const changed = source.slice(0, edit!.range.from) + edit!.replacement + source.slice(edit!.range.to);
      expect(changed).toBe(source.replace("[InnerBase]", `[${receiver}.Out]`));
      const recompiled = compileSource(changed);
      expect(recompiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const updated = evaluate(recompiled);
      expect(updated.errors).toEqual([]);
      const actual = recompiled.document!.elements.find(e => e.name === "InnerTarget")!;
      expect(updated.computedGeometry.get(actual.id)).toMatchObject({ end: { x: absolute ? 10 : 30 } });
    }
    expect(candidates.some(c => c.options.some(o => o.reference.base.includes("Private")))).toBe(false);
  });

  it.each([
    "  instance G = M(width: 30)",
    "  line G = segment(start: (0, 60), end: (30, 60))"
  ])("#1789 resolves an absolute export independently of a shadowing declaration (%s)", shadow => {
    const source = [
      "nui 1",
      "module M(width: number) {",
      "  line Out = segment(start: (0, 0), end: (width, 0))",
      "  export { Out: Out }",
      "}",
      "namespace G {",
      "  instance I = M(width: 10)",
      "}",
      "namespace H {",
      shadow,
      "  line InnerBase = segment(start: (0, 40), end: (10, 40))",
      "  line InnerTarget = offset(sources: [InnerBase], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluate(compiled);
    expect(evaluation.errors).toEqual([]);
    const target = targetAt(source, compiled, "sources: [InnerBase]");
    const lexical = resolveSourceLexicalPath(compiled.sourceLexicalNamespace!, target.sourceAnchor.statementIndex,
      { absolute: true, segments: ["G", "I"] });
    expect(lexical.kind).toBe("resolved");
    const candidates = referencePickCandidates({ compiled, evaluation, target });
    const references = candidates.flatMap(candidate => candidate.options.map(o => o.reference));
    expect(references.some(reference => reference.base === "::G::I::Out")).toBe(true);
    expect(references.some(reference => reference.base === "G::I::Out")).toBe(false);
    expect(references.some(reference => reference.base === "InnerBase")).toBe(true);
    expect(planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION }, compiled,
      normalizedSourceOffset: target.range.from, targetProof: referencePickTargetProofFor(source, target),
      references: [{ base: "::G::I::Out" }], allowedCandidateReferences: references
    })).not.toBeNull();
  });

  it("projects a Source target onto each concrete parent instance for direct nested exports", () => {
    const source = [
      "nui 1",
      "module Child() {",
      "  line Out = segment(start: (0, 0), end: (10, 0))",
      "  export { Out: Out }",
      "}",
      "module Parent() {",
      "  instance C1 = Child()",
      "  line Use = offset(sources: [C1.Out], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance P1 = Parent()",
      "instance P2 = Parent()"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const references = bases(source, compiled, "sources: [C1.Out]");
    expect(references.filter((base) => base === "C1::Out")).toHaveLength(2);
    expect(references.some((base) => base.includes("P1"))).toBe(false);
    expect(references.some((base) => base.includes("P2"))).toBe(false);
  });
});

it("Browse proves root Module exports and grouped lexical paths without a destination", () => {
  const source = `nui 1
module M() {
 line Public = segment(start: (0,0), end: (20,0))
 line Private = segment(start: (0,10), end: (20,10))
  export { Public: Public }
}
instance X = M()
namespace G {
 line In = segment(start: (0,20), end: (20,20))
}`;
  const compiled = compileSource(source);
  expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const candidates = referencePickCandidates({ compiled, evaluation: evaluate(compiled), target: null });
  const names = candidates.flatMap(c => c.options.map(o => o.reference.base));
  expect(names).toEqual(expect.arrayContaining(['X::Public', 'G::In']));
  expect(names.some(n => n.includes('Private'))).toBe(false);
});

it("Browse qualifies group-local Module exports and preserves target-bound relative paths", () => {
  const source = [
    "nui 1",
    "module M() {",
    "  line Out = segment(start: (0, 0), end: (20, 0))",
    "  line Private = segment(start: (0, 10), end: (20, 10))",
    "  export { Out: Out }",
    "}",
    "instance Root = M()",
    "namespace G1 {",
    "  instance I = M()",
    "  const Proof: line = I.Out",
    "  line Use = offset(sources: [I.Out], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
    "  line Ordinary = segment(start: (0, 30), end: (20, 30))",
    "}",
    "namespace G2 {",
    "  instance I = M()",
    "  line Ordinary = segment(start: (0, 40), end: (20, 40))",
    "}",
    "layer HiddenLayer", "instance Hidden = M()", "group HiddenSet = [Hidden]", "apply HiddenSet(layer: HiddenLayer)",
    "if (false) {", "instance Disabled = M()", "}"
  ].join("\n");
  const compiled = compileSource(source);
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const evaluation = evaluate(compiled);
  expect(evaluation.errors).toEqual([]);
  const candidates = visibleCandidatesFor(compiled,evaluation,referencePickCandidates({ compiled, evaluation, target: null, stagedAuthoredMembers: true }));
  const names = candidates.flatMap(candidate => candidate.options.map(option => option.reference.base));

  expect(names).toContain("Root::Out");
  expect(names).toContain("G1::I::Out");
  expect(names).toContain("G2::I::Out");
  expect(names).not.toContain("I::Out");
  expect(names).toContain("G1::Ordinary");
  expect(names).toContain("G2::Ordinary");
  expect(names.some(name => name.includes("Private"))).toBe(false);
  expect(names).not.toContain("Hidden::Out");
  expect(names).not.toContain("Disabled::Out");

  const candidateFor = (base: string) => candidates.find(candidate =>
    candidate.options.some(option => option.reference.base === base)
  );
  const g1 = candidateFor("G1::I::Out");
  const g2 = candidateFor("G2::I::Out");
  const root = candidateFor("Root::Out");
  expect(g1).toBeDefined();
  expect(g2).toBeDefined();
  expect(root).toBeDefined();
  if (!g1 || !g2 || !root || !compiled.moduleMaterialization || !compiled.sourceLexicalNamespace) return;

  const declarationIdFor = (segments: string[]) => {
    const resolved = resolveSourceLexicalPath(compiled.sourceLexicalNamespace!, 0, { absolute: false, segments });
    expect(resolved.kind).toBe("resolved");
    return resolved.kind === "resolved" ? resolved.declaration.statementId : null;
  };
  const g1InstanceId = declarationIdFor(["G1", "I"]);
  const g2InstanceId = declarationIdFor(["G2", "I"]);
  const rootInstanceId = declarationIdFor(["Root"]);
  expect(g1InstanceId).not.toBeNull();
  expect(g2InstanceId).not.toBeNull();
  expect(rootInstanceId).not.toBeNull();
  expect(compiled.moduleMaterialization.originByRuntimeElementId.get(g1.elementId)?.instancePath.at(-1)).toBe(g1InstanceId);
  expect(compiled.moduleMaterialization.originByRuntimeElementId.get(g2.elementId)?.instancePath.at(-1)).toBe(g2InstanceId);
  expect(compiled.moduleMaterialization.originByRuntimeElementId.get(root.elementId)?.instancePath.at(-1)).toBe(rootInstanceId);
  expect(g1.elementId).not.toBe(g2.elementId);
  expect(g1.options).toContainEqual(expect.objectContaining({ reference: { base: "G1::I::Out", authoredMember: { receiver: "G1::I", name: "Out" }, pointKey: "end" } }));

  expect(bases(source, compiled, "sources: [I.Out]")).toContain("I::Out");
});

describe("#1760 example Canvas picks", () => {
  // Keep the archived fixture untouched; only project authored selectors.
  const source = pickExample.replace("first.start", "first#start")
    .replace("first.length", "first#length").replace("Sample::BC", "Sample.BC");

  it("offers relative public and private members inside the definition", () => {
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    const references = bases(source, compiled, "sources: [BC]");
    expect(references.filter(reference => reference === "BC")).toHaveLength(2);
    expect(references.filter(reference => reference === "Private")).toHaveLength(2);
    expect(references).not.toContain("Sample::BC");
  });

  it("offers the actual parameter names for matching inputs", () => {
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    const candidates = referencePickCandidates({ compiled, evaluation: evaluate(compiled), target: targetAt(source, compiled, "sources: [BC]") });
    const trial = compiled.document!.elements.find(element => element.name === "Trial")!;
    const unrelated = compiled.document!.elements.find(element => element.name === "Unrelated")!;
    expect(candidates.find(candidate => candidate.elementId === trial.id)?.options.map(option => option.reference.base))
      .toEqual(["first", "second"]);
    expect(candidates.find(candidate => candidate.elementId === unrelated.id)).toBeUndefined();
  });

  it("proves parameter endpoints and length at their respective Source targets", () => {
    const compiled = compileSource(source);
    const evaluation = evaluate(compiled);
    const trialId = compiled.document!.elements.find(element => element.name === "Trial")!.id;
    const optionsAt = (fragment: string, prefix: string) => {
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: REVISION },
        position: source.indexOf(fragment) + prefix.length,
        semantic: { sourceRevision: REVISION, compiled }
      });
      if (!target) throw new Error(`missing target for ${fragment}`);
      return referencePickCandidates({ compiled, evaluation, target }).find(candidate => candidate.elementId === trialId)?.options;
    };
    expect(optionsAt("from: first#start", "from: ")).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "point", reference: { base: "first", pointKey: "start" }, point: expect.objectContaining({ x: 0, y: 0 }) }),
      expect.objectContaining({ kind: "point", reference: { base: "first", pointKey: "end" }, point: expect.objectContaining({ x: 20, y: 0 }) })
    ]));
    expect(optionsAt("x: first#length", "x: ")).toContainEqual(expect.objectContaining({
      kind: "numericProperty", reference: { base: "first" }, properties: expect.arrayContaining(["length"])
    }));
  });

  it("qualifies an accessible export and keeps example references out of root", () => {
    const compiled = compileSource(source);
    const references = bases(source, compiled, "sources: [Sample.BC]");
    expect(references).toContain("Sample::BC");
    expect(references).not.toContain("Private");
    expect(bases(source, compiled, "sources: [Root]")).not.toContain("Sample::BC");
    expect(bases(source, compiled, "sources: [Root]")).not.toContain("Trial");
  });

  it("offers only example-owned drawables for an example transformation", () => {
    const source = [
      "nui 1",
      "module Draft() {",
      "  line Edge = segment(start: (0, 0), end: (20, 0))",
      "  export { Edge: Edge }",
      "}",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "instance Actual = Draft()",
      "example {",
      "  line Copy = from(source: Base)",
      "  instance Trial = Draft()",
      "  move Copy(from: (0, 0), to: (0, 30))",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    const target = queryDslReferencePickTarget({
      source: { normalizedSource: source, sourceRevision: REVISION },
      position: source.indexOf("move Copy") + "move ".length,
      semantic: { sourceRevision: REVISION, compiled }
    });
    expect(target?.syntax).toBe("transformationTarget");
    const candidates = referencePickCandidates({ compiled, evaluation: evaluate(compiled), target });
    expect(candidates.flatMap(candidate => candidate.options.map(option => option.reference.base)).sort())
      .toEqual(["Copy", "Trial::Edge"]);
  });
});

it.each([true, false])("keeps generated example occurrences local with Module declarations %s", (includeModule) => {
  const declarations = [
    "nui 1",
    ...(includeModule ? ["module Empty() {", "}"] : []),
    "example {",
    "  for i in range(min: 0, max: 1, step: 1) {",
    "    point Mark = coordinate(x: i, y: 0)",
    "  }",
    "  point Local = offset(from: Mark[0], dx: 1, dy: 0)",
    "}",
  ].join("\n");
  expect(compileSource(declarations).diagnostics).toEqual([]);
  const leak = compileSource(`${declarations}\npoint Outside = offset(from: Mark[0], dx: 1, dy: 0)`);
  expect(leak.diagnostics).toContainEqual(expect.objectContaining({ code: "example-occurrence-inaccessible" }));
});

it("uses the exact member of a geometry collection input", () => {
  const source = [
    "nui 1",
    "module Draft(inputs: line[]) {",
    "  line Use = offset(sources: [inputs[0]], distance: 1, side: @left)",
    "}",
    "example {",
    "  line First = segment(start: (0, 0), end: (20, 0))",
    "  line Last = segment(start: (0, 2), end: (20, 2))",
    "  instance Sample = Draft(inputs: [Last, First])",
    "}"
  ].join("\n");
  const compiled = compileSource(source);
  expect(compiled.diagnostics).toEqual([]);
  const evaluation = evaluate(compiled);
  expect(evaluation.errors).toEqual([]);
  const candidates = referencePickCandidates({ compiled, evaluation, target: targetAt(source, compiled, "sources: [inputs[0]]") });
  expect(candidates.flatMap(candidate => candidate.options.map(option => [option.reference.base, option.reference.occurrenceIndex])))
    .toEqual([["inputs", 1], ["inputs", 0]]);
});

describe("generated Module parameter Pick in both evaluators", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  }, 120_000);
  afterAll(() => rust?.dispose());

  it.each(["same", "outside", "other", "shadow"] as const)("#2564 picks the child export from the $0 scope", async location => {
    const library = [
      "nui 1", "export module Child(y: number) {",
      "  line Private = segment(start: (0, y + 1), end: (20, y + 1))",
      "  line Public = segment(start: (0, y), end: (20, y))",
      "  point Marker = coordinate(x: 1, y: y)",
      "  export { Out: Public, Mark: Marker }", "}"
    ].join("\n");
    const ref = location === "same" ? "N.Out" : location === "shadow" ? "J::N.Out" : "H::N.Out";
    const targets = [
      `line Mirror = mirrorCopy(axis1: A, axis2: B, baseLines: [${ref}])`,
      `path Probe = from(source: ${ref})`
    ];
    const text = [
      "nui 1", 'import "./child.nui" as lib',
      "module Wrapper() {", "  instance Only = lib::Child(y: 30)", "}",
      "module DifferentParent() {", "  namespace H {", "    instance N = lib::Child(y: 40)", "  }", "}",
      "module Parent() {", "  instance Wrapped = Wrapper()",
      "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 0, y: 10)",
      "  namespace J {", "    instance N = lib::Child(y: 20)", "  }",
      "  namespace H {", "    instance N = lib::Child(y: 10)",
      ...(location === "same" ? targets.map(target => `    ${target}`) : []), "  }",
      ...(location === "outside" ? targets.map(target => `  ${target}`) : []),
      ...(location === "other" || location === "shadow" ? ["  namespace T {",
        ...(location === "shadow" ? ["    point H = coordinate(x: 2, y: 3)"] : []),
        ...targets.map(target => `    ${target}`), "  }"] : []),
      "}", "example {", "  instance Display = Parent()", "  instance Decoy = DifferentParent()", "}"
    ].join("\n");
    const source = { kind: "root-current" as const, documentId: documentIdFromHost("file:///scope-2564.nui"),
      normalizedSource: text, sourceRevision: REVISION };
    const graph = await buildMultiDocumentImportGraph({
      root: source, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost("file:///child.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:scope-2564"), normalizedSource: library
        } };
      } }
    });
    const artifact = graph.nodes.get(source.documentId)?.artifact;
    expect(graph.valid).toBe(true);
    if (!artifact) throw new Error("Missing current root graph");
    const compiled = compileDslDocument(text, {
      preparsed: artifact.parsed, sourceRevision: REVISION, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(compiled.diagnostics).toEqual([]);
    const { elements, options } = evaluationInput(compiled);
    for (const evaluation of [evaluateElements(elements, options), evaluationPayloadToResult(await rust.evaluate(elements, options))]) {
      expect(evaluation.errors).toEqual([]);
      // Wrong-owner and transitive exports are actually drawn; absence from
      // Pick must be due to Source authority, not absent runtime geometry.
      expect([...evaluation.computedGeometry.values()].filter(item => item.name === "Public").map(item =>
        item.kind === "line" ? item.start.y : null).sort()).toEqual([10, 20, 30, 40]);
      for (const [key, role] of [["baseLines: [", "multiple"], ["source: ", "single"]] as const) {
        const position = text.lastIndexOf(key) + key.length + ref.length - 2;
        const target = queryDslReferencePickTarget({ source, position, semantic: { compiled, sourceRevision: REVISION } });
        expect(target).toMatchObject({ multiplicity: role });
        if (!target) throw new Error("Missing current Pick target");
        const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
        const exports = candidates.filter(candidate => candidate.geometry?.name === "Public").map(candidate => ({
          y: candidate.geometry?.kind === "line" ? candidate.geometry.start.y : null,
          choices: candidate.options.map(option => sourceReferenceText(option.reference, true))
        }));
        if (location === "shadow") {
          expect(exports).toContainEqual({ y: 10, choices: ["::H::N.Out"] });
        } else {
          expect(exports).toContainEqual({ y: 10, choices: [ref] });
        }
        expect(exports).toContainEqual({ y: 20, choices: ["J::N.Out"] });
        expect(exports.filter(candidate => candidate.choices.includes(ref)).map(candidate => candidate.y))
          .toEqual([location === "shadow" ? 20 : 10]);
        expect(exports.some(candidate => candidate.y === 30 || candidate.y === 40)).toBe(false);
        expect(candidates.some(candidate => candidate.geometry?.name === "Private" || candidate.geometry?.name === "Marker")).toBe(false);
        expect(referencePickCandidates({ compiled, evaluation, stagedAuthoredMembers: true,
          target: { ...target, sourceAnchor: { ...target.sourceAnchor, sourceRevision: REVISION - 1 } }
        })).toEqual([]);
      }
    }
  });

  const draft = [
    "nui 1",
    "module Draft(input: line) {",
    "  line Use = offset(sources: [input], distance: 1, side: @left)",
    "}"
  ];
  const marks = [
    "  for i in range(min: 0, max: 2, step: 1) {",
    "    line Mark = segment(start: (0, i), end: (20, i))",
    "  }"
  ];

  const assertPicks = async (
    source: string,
    expected: { base: string; occurrenceIndex?: number }[][],
    runtimeError?: RegExp,
    presentation?: "visible-generated" | "hidden-generated"
  ) => {
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    const { elements, options } = evaluationInput(compiled);
    const target = targetAt(source, compiled, "sources: [input]");
    if (presentation) {
      const inputRange = { from: source.indexOf("[input]"), to: source.indexOf("[input]") + "[input]".length };
      expect(target).toMatchObject({
        expectedGeometryInterface: "path",
        role: "geometry",
        multiplicity: "multiple",
        range: inputRange
      });
      expect(source.slice(target.range.from, target.range.to)).toBe("[input]");
      const targetScope = compiled.sourceLexicalNamespace?.scopeIndex.scopes.get(target.sourceAnchor.scopeId);
      expect(targetScope?.kind).toBe("module");
    }
    for (const [engine, evaluation] of [
      ["TypeScript", evaluateElements(elements, options)],
      ["Rust", evaluationPayloadToResult(await rust.evaluate(elements, options))]
    ] as const) {
      if (runtimeError) expect(evaluation.errors, engine).toContainEqual(expect.objectContaining({ message: expect.stringMatching(runtimeError) }));
      else expect(evaluation.errors, engine).toEqual([]);
      const candidates = visibleCandidatesFor(compiled,evaluation,referencePickCandidates({ compiled, evaluation, target }));
      const rows = evaluation.forGroupGeneratedRows ?? [];
      expect(rows, engine).toHaveLength(expected.length);
      expect(rows.map(row => candidates.find(candidate => candidate.elementId === row.generatedElementId)?.options
        .map(option => option.reference) ?? []), engine).toEqual(expected);
      if (presentation) {
        const generatedIds = rows.map(row => row.generatedElementId);
        expect(rows.map(row => {
          const geometry = evaluation.computedGeometry.get(row.generatedElementId);
          return geometry?.kind === "line" ? geometry.start.y : null;
        }), engine)
          .toEqual([0, 1, 2]);
        expect(generatedIds.map(id => evaluation.effectiveVisibleElementIds?.has(id) ?? false), engine)
          .toEqual([true, true, true]);
        // An authored parameter keeps its exact selected occurrence even
        // when ordinary visibility legitimately excludes it from Canvas Pick.
        expect([...(evaluation.moduleParameterOccurrences?.values() ?? [])], engine).toContain(generatedIds[2]);
        const use = elements.find(element => element.name === "Use");
        expect(use, engine).toBeDefined();
        expect(use && evaluation.computedGeometry.get(use.id), engine).toMatchObject({ start: { y: 3 } });
      }
    }
  };

  it.each([
    { selector: "2", source: generatedInputFixture },
    { selector: "1 + 1", source: generatedInputFixture.replace("Mark[2]", "Mark[1 + 1]") },
    {
      selector: "index",
      source: generatedInputFixture.replace(
        "  instance Sample = Draft(input: Mark[2])",
        "  const index: number = 2\n  instance Sample = Draft(input: Mark[index])"
      )
    }
  ])("uses only the third visible occurrence with exported Mark[$selector]", async ({ source }) => {
    await assertPicks(source, [[], [], [{ base: "input" }]], undefined, "visible-generated");
  });


  it("#1760 B-H9 starts Canvas Pick with the selected generated input from the real evaluation hook", async () => {
    const text = generatedInputFixture.replace("Mark[2]", "Mark[1 + 1]");
    const compiled = compileSource(text);
    expect(compiled.diagnostics).toEqual([]);
    const { elements, options } = evaluationInput(compiled);
    expect(options.moduleParameterOccurrenceRequests).toHaveLength(1);
    const transport = vi.fn<RustEvaluationTransport>(input => rust.evaluateInput(input));
    const { result, rerender, unmount } = renderHook(({ includeRequests }: { includeRequests: boolean }) =>
      useEvaluationEngine(elements, {
        ...options,
        moduleParameterOccurrenceRequests: includeRequests ? options.moduleParameterOccurrenceRequests : undefined
      }, REVISION, transport), { initialProps: { includeRequests: true } });
    const target = targetAt(text, compiled, "sources: [input]");
    const proof = referencePickTargetProofFor(text, target);
    if (!proof) throw new Error("Missing the native Source target proof");
    const uri = "file:///generated-input-issue-1760.nui";
    const started = () => startVscodeReferencePickCanvasSession({
      request: {
        type: "referencePickStartRequest", requestId: 1760,
        documentUri: uri, documentVersion: 1, normalizedSourceOffset: target.range.from + 1,
        targetProof: proof, initialDraftReferences: [{ base: "input" }]
      },
      source: { normalizedSource: text, sourceRevision: REVISION },
      compiled,
      evaluation: result.current.evaluation,
      evaluationIsCurrent: evaluationStateIsCurrentFor(result.current, REVISION),
      authoritativeDocumentUri: uri,
      authoritativeDocumentVersion: 1
    });
    const assertSelectedRow = () => {
      expect(result.current.source).toBe("rust");
      const evaluation = result.current.evaluation;
      expect(evaluation.errors).toEqual([]);
      const rows = evaluation.forGroupGeneratedRows ?? [];
      expect(rows.map(row => evaluation.computedGeometry.get(row.generatedElementId)))
        .toMatchObject([0, 1, 2].map(y => ({ kind: "line", start: { x: 0, y }, end: { x: 20, y } })));
      expect(rows.every(row => evaluation.effectiveVisibleElementIds?.has(row.generatedElementId))).toBe(true);
      const start = started();
      expect.soft(start.result.status).toBe("started");
      expect.soft(transport.mock.lastCall?.[0].moduleMaterialization?.parameterOccurrenceRequests).toHaveLength(1);
      if (!start.session) throw new Error("Canvas rejected the valid authored input");
      expect(start.session.draft.draftReferences).toEqual([{ base: "input" }]);
      expect(rows.map(row => start.session?.candidates.find(candidate => candidate.elementId === row.generatedElementId)
        ?.options.map(option => option.reference) ?? [])).toEqual([[], [], [{ base: "input" }]]);
    };
    try {
      await waitFor(() => expect(result.current.status).toBe("ready"));
      assertSelectedRow();
      const firstRequest = result.current.evaluationRequestRevision;
      rerender({ includeRequests: false });
      await waitFor(() => {
        expect(result.current.evaluationRequestRevision).toBeGreaterThan(firstRequest);
        expect(result.current.status).toBe("ready");
      });
      expect(transport).toHaveBeenCalledTimes(2);
      expect(transport.mock.lastCall?.[0].moduleMaterialization?.parameterOccurrenceRequests).toBeUndefined();
      expect(result.current.evaluation.moduleParameterOccurrences).toBeUndefined();
      expect(started().result.status).toBe("rejected");
      const secondRequest = result.current.evaluationRequestRevision;
      rerender({ includeRequests: true });
      await waitFor(() => {
        expect(result.current.evaluationRequestRevision).toBeGreaterThan(secondRequest);
        expect(result.current.status).toBe("ready");
      });
      expect(transport).toHaveBeenCalledTimes(3);
      assertSelectedRow();
    } finally {
      unmount();
    }
  });

  it("preserves a hidden generated argument without offering it in Canvas Pick", async () => {
    const source = generatedInputFixture.replace("example {", "example {\n layer HiddenLayer").replace("line Mark =", "line Mark in HiddenLayer =");
    await assertPicks(source, [[], [], []], undefined, "hidden-generated");
  });

  it("distinguishes nested instances with different parameter bindings", async () => {
    await assertPicks([...draft,
      "module Bridge(input: line) {", "  instance Forwarded = Draft(input: input)", "}",
      "module Wrapper(index: number) {", ...marks,
      "  instance Child = Bridge(input: Mark[index])", "}",
      "example {", "  instance First = Wrapper(index: 2)", "  instance Second = Wrapper(index: 0)", "}"
    ].join("\n"), [[], [], [{ base: "input" }], [{ base: "input" }], [], []]);
  });

  it.each(["3", "1 / 2"])("withholds a parameter choice for an invalid index %s", async (index) => {
    await assertPicks([...draft,
      "example {", ...marks, `  const index: number = ${index}`,
      "  instance Sample = Draft(input: Mark[index])", "}"
    ].join("\n"), [[], [], []], /evaluation-collection-index-invalid/);
  });

  it("uses a typed collection read as the occurrence selector", async () => {
    await assertPicks([...draft,
      "example {", ...marks, "  const indices: number[] = [0, 2]",
      "  instance Sample = Draft(input: Mark[indices[1]])", "}"
    ].join("\n"), [[], [], [{ base: "input" }]]);
  });

  it("withholds a parameter choice when the selector value is unavailable", async () => {
    await assertPicks([...draft,
      "example {", ...marks, "  const index: number = 1 / 0",
      "  instance Sample = Draft(input: Mark[index])", "}"
    ].join("\n"), [[], [], []], /evaluation-divide-by-zero/);
  });

  it("retains the bound transformation stage on the chosen generated row", async () => {
    const source = [...draft,
      "example {", ...marks.slice(0, -1),
      "    move Mark(from: (0, 0), to: (0, 10))", "  }",
      "  const index: number = 2", "  instance Sample = Draft(input: Mark[index])", "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    const { elements, options } = evaluationInput(compiled);
    const target = targetAt(source, compiled, "sources: [input]");
    for (const evaluation of [evaluateElements(elements, options), evaluationPayloadToResult(await rust.evaluate(elements, options))]) {
      expect(evaluation.errors).toEqual([]);
      const rows = evaluation.forGroupGeneratedRows ?? [];
      expect(rows).toHaveLength(3);
      const selected = rows[2]!.generatedElementId;
      expect(evaluation.computedGeometry.get(selected)).toMatchObject({ start: { x: 0, y: 12 } });
      const candidates = referencePickCandidates({ compiled, evaluation, target });
      expect(candidates.filter(candidate => candidate.options.some(option => option.reference.base === "input"))
        .map(candidate => candidate.elementId)).toEqual([selected]);
      const use = elements.find(element => element.name === "Use")!;
      expect(evaluation.computedGeometry.get(use.id)).toMatchObject({ start: { x: 0, y: 13 } });
    }
  });
});

it("#1772 proves an absolute root point without widening visibility or closed scope", () => {
  const source = `nui 1
point Root = coordinate(x: 10, y: 0)
layer HiddenLayer
namespace G {
  point Hidden in HiddenLayer = coordinate(x: 1, y: 6)
  if (false) {
    point Disabled = coordinate(x: 1, y: 7)
  }
}
point A = coordinate(x: 20, y: 0)
namespace Local {
  point Root = coordinate(x: 30, y: 0)
  line G = segment(start: (0, 30), end: (10, 30))
  line Pick = segment(start: A, end: Root)
}
module M() {
  point Root = coordinate(x: 40, y: 0)
  line Inside = segment(start: Root, end: (50, 0))
  export { Inside: Inside }
}
instance I = M()`;
  const compiled = compileSource(source);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const evaluation = evaluate(compiled);
  expect(evaluation.errors).toEqual([]);
  const namespace = compiled.sourceLexicalNamespace!;
  const targetFor = (fragment: string) => queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: REVISION },
    position: source.indexOf(fragment) + "start: ".length,
    semantic: { sourceRevision: REVISION, sourceText: source, compiled }
  })!;
  const target = targetFor("start: A,");
  const root = resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex, { absolute: true, segments: ["Root"] });
  const local = resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex, { absolute: false, segments: ["Root"] });
  if (root.kind !== "resolved" || local.kind !== "resolved") throw new Error("both root and local points must resolve");
  const rootId = compiled.statementMap!.elementIdByStatementIndex.get(root.declaration.statementIndex);
  const localId = compiled.statementMap!.elementIdByStatementIndex.get(local.declaration.statementIndex);
  expect(rootId).not.toBe(localId);
  const candidates = visibleCandidatesFor(compiled,evaluation,referencePickCandidates({ compiled, evaluation, target }));
  const owners = (base: string) => candidates.filter(c => c.options.some(o => o.reference.base === base)).map(c => c.elementId);
  expect(owners("::Root")).toEqual([rootId]);
  expect(owners("Root")).toEqual([localId]);
  expect(owners("::G::Hidden")).toEqual([]);
  expect(owners("::G::Disabled")).toEqual([]);
  const inner = targetFor("start: Root, end: (50, 0)");
  expect(referencePickCandidates({ compiled, evaluation, target: inner }).some(c => c.options.some(o => o.reference.base === "::Root"))).toBe(false);
});

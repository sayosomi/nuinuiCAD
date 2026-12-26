import { describe, expect, it, vi } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { canvasReferenceCopyLeavesForCandidate } from "../vscode/canvasReferenceCopy";
import { referencePickAuthoredText } from "../vscode/referencePickProtocol";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { EvaluationResult } from "../types/geometry";
import { hitTestReferencePickPoints } from "./referencePickHitTest";
import * as pointAnchors from "./pointAnchors";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import {
  referencePickCandidates,
  referencePickSourceIdentityAtTarget,
  referencePickCandidateForSelectedElement
} from "./referencePickCandidates";

const REVISION = 41;

const compileSource = (source: string, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `reference-pick:${index}`]))
  });
};

const evaluateSource = (compiled: CompiledDslDocument): EvaluationResult => {
  if (!compiled.document || !compiled.statementMap) throw new Error("reference-pick fixture did not compile");
  return evaluateElements(compiled.document.elements, {
    evaluationLimitIndex: compiled.document.evaluationLimitIndex,
    statementInfoByElementId: compiled.statementMap.byElementId,
    statementIdByStatementIndex: compiled.statementMap.statementIdByStatementIndex,
    sourceExecutionPositionByElementId: compiled.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId,
    transformationRecipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes
  });
};

const targetAt = (source: string, compiled: CompiledDslDocument, fragment: string, prefix = "") => {
  const fragmentStart = source.indexOf(fragment);
  if (fragmentStart < 0) throw new Error(`missing target fragment: ${fragment}`);
  const position = fragmentStart + prefix.length;
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: REVISION },
    position,
    semantic: { sourceRevision: REVISION, compiled }
  });
  if (!target) throw new Error(`no reference-pick target for: ${fragment}`);
  return target;
};

const referenceBases = (candidates: ReturnType<typeof referencePickCandidates>) =>
  candidates.flatMap((candidate) => candidate.options.map((option) => option.reference.base));

describe("#1761 selected reference candidates", () => {
  const visibilityFor = (compiled: CompiledDslDocument, evaluation: EvaluationResult) =>
    canvasPresentationEligibleElementIds({
      elements: compiled.document!.elements,


      evaluation,
      showCanvasPoints: true
    });

  it("constructs options only for the selected element while retaining root and nested reference context", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "namespace Front {",
      "  line Seam = segment(start: (0, 0), end: (20, 0))",
      "}",
      "namespace Back {",
      "  line Seam = segment(start: (0, 10), end: (20, 10))",
      "}",
      ...Array.from({ length: 18 }, (_, i) => `line Other${i} = segment(start: (0, ${20 + i}), end: (20, ${20 + i}))`)
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    const eligible = visibilityFor(compiled, evaluation);
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    expect(browse.length).toBeGreaterThan(20);
    const seamAt = (y: number) => {
      const matches = [...evaluation.computedGeometry.values()].filter(geometry =>
        geometry.kind === "line" && geometry.start.x === 0 && geometry.start.y === y &&
        geometry.end.x === 20 && geometry.end.y === y
      );
      expect(matches, `authored seam at Y=${y}`).toHaveLength(1);
      return matches[0]!.elementId;
    };
    // Identify the physical drawables before checking any spelling returned by
    // the shared canonical option builder.
    const frontId = seamAt(0);
    const backId = seamAt(10);
    const wanted = browse.find(row => row.elementId === frontId);
    const other = browse.find(row => row.elementId === backId);
    expect(wanted).toBeDefined();
    expect(other).toBeDefined();
    const pointWork = vi.spyOn(pointAnchors, "selectablePointsForGeometry");
    try {
      const selected = referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: frontId, canvasEligibleElementIds: eligible
      });
      expect(selected?.options).toEqual(wanted!.options);
      expect(selected?.identity.runtimeElementId).toBe(frontId);
      expect(selected?.options).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "geometry", reference: { base: "Front::Seam" } }),
        expect.objectContaining({ kind: "point", reference: { base: "Front::Seam", pointKey: "start" } }),
        expect.objectContaining({ kind: "numericProperty", properties: expect.arrayContaining(["length"]) }),
        expect.objectContaining({ kind: "numericProperty", properties: expect.arrayContaining(["startPoint.x"]) })
      ]));
      expect(pointWork.mock.calls.length).toBeGreaterThan(0);
      expect(pointWork.mock.calls.every(([geometry]) => geometry.elementId === frontId)).toBe(true);
      const back = referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: backId, canvasEligibleElementIds: eligible
      });
      expect(back?.options).toEqual(other!.options);
      expect(back?.options.every(option => option.reference.base === "Back::Seam")).toBe(true);
    } finally {
      pointWork.mockRestore();
    }
  });

  it("selects anonymous styled geometry on Canvas without exposing a reference (#1715)", () => {
    const compiled = compileSource([
      "nui 1", "style Guide {", "  width: 2px,", "}",
      "namespace AnonymousSet {",
      "  line [Guide] = segment(start: (0, 0), end: (20, 0))",
      "}",
      "line Named = segment(start: (0, 10), end: (20, 10))"
    ].join("\n"));
    expect(compiled.diagnostics).toEqual([]);
    const evaluation = evaluateSource(compiled);
    const eligible = visibilityFor(compiled, evaluation);
    const anonymous = compiled.document!.elements.find(element => element.type === "line" && !element.name)!;
    const named = compiled.document!.elements.find(element => element.name === "Named")!;
    expect(eligible.has(anonymous.id)).toBe(true);
    expect(eligible.has(named.id)).toBe(true);
    const select = (selectedElementId: string) => referencePickCandidateForSelectedElement({
      compiled, evaluation, selectedElementId, canvasEligibleElementIds: eligible
    });
    expect(select(anonymous.id)).toBeNull();
    expect(select(named.id)).not.toBeNull();
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    expect(browse.find(item => item.elementId === anonymous.id)?.options).toEqual([]);
    expect(browse.some(item => item.elementId === named.id)).toBe(true);
  });

  it("excludes retained failed geometry from source reference selection without losing independent rows", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point C = offset(from: A, dx: 1, dy: 2)"
    ].join("\n");
    const compiled = compileSource(source);
    const evaluation = evaluateSource(compiled);
    const target = targetAt(source, compiled, "from: A", "from: ");
    const a = compiled.document!.elements.find(element => element.name === "A")!;
    const b = compiled.document!.elements.find(element => element.name === "B")!;
    expect(evaluation.computedGeometry.has(a.id)).toBe(true);
    const candidates = referencePickCandidates({
      compiled, target, evaluation: {
        ...evaluation,
        errors: [{ elementId: a.id, message: "failed authoring row" }] as EvaluationResult["errors"]
      }
    });
    expect(candidates.some(candidate => candidate.elementId === a.id)).toBe(false);
    expect(candidates.some(candidate => candidate.elementId === b.id)).toBe(true);
  });

  it("refuses noncurrent presentation, unavailable geometry and generated rows", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: i * 20, y: 10)",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    const eligible = visibilityFor(compiled, evaluation);
    const a = compiled.document!.elements.find(element => element.name === "A")!;
    const generated = evaluation.forGroupGeneratedRows?.[0]?.generatedElementId;
    expect(generated).toBeDefined();
    const select = (id: string, result = evaluation, canvas = eligible) => referencePickCandidateForSelectedElement({
      compiled, evaluation: result, selectedElementId: id, canvasEligibleElementIds: canvas
    });
    expect(select(a.id)?.options).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "point", reference: { base: "A" } }),
      expect.objectContaining({ kind: "numericProperty", properties: ["x", "y"] })
    ]));
    expect(select(a.id, evaluation, new Set())).toBeNull();
    expect(select(a.id, { ...evaluation, effectiveEnabledElementIds: new Set() })).toBeNull();
    expect(select(a.id, { ...evaluation, effectiveVisibleElementIds: new Set() })).toBeNull();
    expect(select(a.id, { ...evaluation, computedGeometry: new Map() })).toBeNull();
    expect(select(generated!, evaluation, new Set([generated!]))).toBeNull();
    expect(referencePickCandidates({ compiled, evaluation, target: null }).find(row => row.elementId === generated)?.options.some(option =>
      option.reference.occurrenceIndex !== undefined)).toBe(true);
  });
});

describe("referencePickCandidates", () => {
  it("offers owner endpoints without public stage selectors", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "move A(from: (0, 0), to: (5, 0))",
      "extend A#end(to: (20, 0))"
    ].join("\n");
    const compiled = compileSource(source, true);
    expect(compiled.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    const candidates = referencePickCandidates({ compiled, evaluation, target: targetAt(source, compiled, "extend A#end", "extend ") });
    const options = candidates.flatMap((candidate) => candidate.options);
    expect(options).toEqual(expect.arrayContaining([
      expect.objectContaining({ reference: { base: "A", pointKey: "end" }, point: expect.objectContaining({ x: 20, y: 0 }) }),
      expect.objectContaining({ reference: { base: "A", pointKey: "start" }, point: expect.objectContaining({ x: 5, y: 0 }) })
    ]));
    expect(options.every(option => !option.reference.pointKey?.includes("."))).toBe(true);
    expect(options.some((option) => option.reference.pointKey?.includes("final"))).toBe(false);
  });

  it("uses evaluator-owned occurrence order for bulk and indexed transformation choices", () => {
    const source = [
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Mark = segment(start: (i * 20, 0), end: (i * 20 + 10, 0))",
      "  move Mark(from: (0, 0), to: (5, 0))",
      "  reverse Mark[1]()",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    expect(evaluation.errors).toEqual([]);
    const candidates = referencePickCandidates({ compiled, evaluation, target: targetAt(source, compiled, "reverse Mark[1]", "reverse ") });
    expect(candidates.flatMap((candidate) => candidate.options.map((option) => option.reference))).toEqual(expect.arrayContaining([
      { base: "Mark" }, { base: "Mark", occurrenceIndex: 0 }, { base: "Mark", occurrenceIndex: 1 }
    ]));
  });
  it("uses strict line/path assignability, source order, and current Canvas visibility", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Straight = segment(start: A, end: B)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "module M(straight: line, broad: path) {",
      "}",
      "instance X = M(straight: Straight, broad: Curve)",
      "line Later = segment(start: A, end: B)"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);

    const strictTarget = targetAt(source, compiled, "straight: Straight", "straight: ");
    const strict = referencePickCandidates({ compiled, evaluation, target: strictTarget });
    expect(referenceBases(strict)).toContain("Straight");
    expect(referenceBases(strict)).not.toContain("Curve");
    expect(referenceBases(strict)).toContain("Later");

    const broadTarget = targetAt(source, compiled, "broad: Curve", "broad: ");
    const broad = referencePickCandidates({ compiled, evaluation, target: broadTarget });
    expect(referenceBases(broad)).toEqual(expect.arrayContaining(["Straight", "Curve"]));
    expect(referenceBases(broad)).toContain("Later");

    const straightId = compiled.document!.elements.find((element) => element.name === "Straight")!.id;
    const hiddenEvaluation: EvaluationResult = {
      ...evaluation,
      effectiveVisibleElementIds: new Set(
        [...(evaluation.effectiveVisibleElementIds ?? [])].filter((elementId) => elementId !== straightId)
      )
    };
    expect(referenceBases(referencePickCandidates({
      compiled,
      evaluation: hiddenEvaluation,
      target: broadTarget
    }))).not.toContain("Straight");
  });

  it("offers canonical point references and restricts endpoint-only targets to line endpoints", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point Offset = offset(from: A, dx: 2, dy: 0)",
      "point On = onLine(from: Base#start, distance: 5)"
    ].join("\n");
    const compiled = compileSource(source, true);
    const evaluation = evaluateSource(compiled);

    const pointTarget = targetAt(source, compiled, "from: A", "from: ");
    const pointReferences = referencePickCandidates({ compiled, evaluation, target: pointTarget })
      .flatMap((candidate) => candidate.options.map((option) => option.reference));
    expect(pointReferences).toContainEqual({ base: "A" });
    expect(pointReferences).toContainEqual({ base: "Base", pointKey: "start" });
    expect(pointReferences).toContainEqual({ base: "Base", pointKey: "end" });

    const endpointTarget = targetAt(source, compiled, "from: Base#start", "from: ");
    const endpointOptions = referencePickCandidates({ compiled, evaluation, target: endpointTarget })
      .flatMap((candidate) => candidate.options);
    expect(endpointOptions.length).toBeGreaterThan(0);
    expect(endpointOptions.every((option) =>
      option.kind === "point" &&
      option.reference.pointKey !== undefined &&
      (option.reference.pointKey === "start" || option.reference.pointKey === "end")
    )).toBe(true);
  });

  it("authors safe Module export references and private local references from Source anchors", () => {
    const source = [
      "nui 1",
      "module Maker() {",
      "  line Out = segment(start: (0, 0), end: (10, 0))",
      "  export { Out: Out }",
      "}",
      "instance Root = Maker()",
      "line RootUse = offset(sources: [Root.Out], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "module LocalModule() {",
      "  line Local = segment(start: (0, 0), end: (5, 0))",
      "  line LocalUse = offset(sources: [Local], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance LocalInstance = LocalModule()"
    ].join("\n");
    const compiled = compileSource(source, true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);

    const rootTarget = targetAt(source, compiled, "sources: [Root.Out]", "sources: [");
    const rootOptions = referencePickCandidates({ compiled, evaluation, target: rootTarget, stagedAuthoredMembers: true })
      .flatMap(candidate => candidate.options);
    expect(rootOptions.map(option => referencePickAuthoredText(option.reference, undefined, true))).toContain("Root.Out");

    const localTarget = targetAt(source, compiled, "sources: [Local]", "sources: [");
    expect(referenceBases(referencePickCandidates({ compiled, evaluation, target: localTarget, stagedAuthoredMembers: true })))
      .toContain("Local");
    expect(referenceBases(referencePickCandidates({ compiled, evaluation, target: rootTarget, stagedAuthoredMembers: true })))
      .not.toContain("Local");
  });

  it("spells only proven Module exports and generated parts as members", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  line Part = segment(start: (0, 0), end: (7, 0))",
      "}",
      "module Maker() {",
      "  line Part = segment(start: (0, 0), end: (11, 0))",
      "  line Private = segment(start: (0, 0), end: (13, 0))",
      "  export { Part: Part }",
      "}",
      "instance M = Maker()",
      "line Edge = segment(start: (0, 0), end: (17, 0))",
      "extract E(source: Edge, parts: [Part: start..end])",
      "transformCopy C(startPoint: (2, 3), parts: [Part: Edge])",
      "line Use = offset(sources: [M.Part], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a compiled document");
    const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const target = targetAt(source, compiled, "sources: [M.Part]", "sources: [");
    const selected = (at: typeof target | null) => referencePickCandidates({
      compiled, evaluation, target: at, stagedAuthoredMembers: true
    }).flatMap(candidate => candidate.options.flatMap(option => {
      if (at && option.kind === "geometry") return [referencePickAuthoredText(option.reference, undefined, true)];
      if (!at && option.kind === "numericProperty" && option.properties.includes("length")) {
        return [referencePickAuthoredText(option.reference, "length", true)];
      }
      return [];
    }));
    const browse = selected(null);
    const targetValues = selected(target);
    expect(browse).toEqual(expect.arrayContaining([
      "G::Part#length", "M.Part#length", "E.Part#length", "C.Part#length"
    ]));
    expect(targetValues).toEqual(expect.arrayContaining(["G::Part", "M.Part", "E.Part", "C.Part"]));
    expect([...browse, ...targetValues].some(text => /Private|[MEC]::Part/.test(text))).toBe(false);
    const actual = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: compiled.stagedRootScalarReferenceRoles })
      .flatMap(candidate => candidate.options.map(option => option.reference));
    for (const [label, wrong] of [
      ["G::Part", { base: "G::Part", authoredMember: { receiver: "G", name: "Part" } }],
      ["M.Part", { base: "M::Part" }],
      ["E.Part", { base: "E::Part" }],
      ["C.Part", { base: "C::Part" }]
    ] as const) {
      const canonical = actual.find(reference => referencePickAuthoredText(reference) === label);
      expect(canonical).toBeDefined();
      expect(referencePickSourceIdentityAtTarget(compiled, target, canonical!)).not.toBeNull();
      expect(referencePickSourceIdentityAtTarget(compiled, target, wrong)).toBeNull();
    }
  });

  it("uses lexical declaration identity to distinguish shadowed candidate references", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  point Other = coordinate(x: 0, y: 0)",
      "  namespace Inner {",
      "    point Other = coordinate(x: 10, y: 0)",
      "    line OuterUse = segment(start: Outer::Other, end: Outer::Inner::Other)",
      "    line InnerUse = segment(start: Other, end: Outer::Inner::Other)",
      "  }",
      "}"
    ].join("\n");
    const compiled = compileSource(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    expect(evaluation.errors).toEqual([]);

    const outerTarget = targetAt(source, compiled, "start: Outer::Other", "start: ");
    const shortInnerTarget = targetAt(source, compiled, "start: Other", "start: ");
    const qualifiedInnerTarget = targetAt(source, compiled, "end: Outer::Inner::Other", "end: ");
    const identityAt = (target: ReturnType<typeof targetAt>, base: string) =>
      referencePickSourceIdentityAtTarget(compiled, target, { base });

    const outerIdentity = identityAt(outerTarget, "Outer::Other");
    const shadowedOuterIdentity = identityAt(shortInnerTarget, "Outer::Other");
    const shortInnerIdentity = identityAt(shortInnerTarget, "Other");
    const qualifiedInnerIdentity = identityAt(qualifiedInnerTarget, "Outer::Inner::Other");
    expect(outerIdentity).not.toBeNull();
    expect(shadowedOuterIdentity).not.toBeNull();
    expect(shortInnerIdentity).not.toBeNull();
    expect(qualifiedInnerIdentity).not.toBeNull();
    expect(outerIdentity).not.toEqual(shortInnerIdentity);
    expect(shadowedOuterIdentity).toEqual(outerIdentity);
    expect(qualifiedInnerIdentity).toEqual(shortInnerIdentity);

    const refsFor = (target: ReturnType<typeof targetAt>) =>
      referencePickCandidates({ compiled, evaluation, target })
        .flatMap((candidate) => candidate.options.map((option) => option.reference));
    const outerReferences = refsFor(outerTarget);
    const innerReferences = refsFor(shortInnerTarget);
    expect(outerReferences.find((reference) =>
      identityAt(outerTarget, reference.base) !== null &&
      JSON.stringify(identityAt(outerTarget, reference.base)) === JSON.stringify(outerIdentity)
    )).toEqual({ base: "Outer::Other" });
    expect(innerReferences.find((reference) =>
      identityAt(shortInnerTarget, reference.base) !== null &&
      JSON.stringify(identityAt(shortInnerTarget, reference.base)) === JSON.stringify(shortInnerIdentity)
    )).toEqual({ base: "Other" });
  });

  it("keeps Module export identities distinct for separate materialized instances", () => {
    const source = [
      "nui 1",
      "module Maker() {",
      "  point P = coordinate(x: 5, y: 0)",
      "  export { P: P }",
      "}",
      "instance First = Maker()",
      "instance Second = Maker()",
      "line Use = segment(start: First.P, end: Second.P)"
    ].join("\n");
    const compiled = compileSource(source, true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateSource(compiled);
    expect(evaluation.errors).toEqual([]);
    const target = targetAt(source, compiled, "end: Second.P", "end: ");
    const firstIdentity = referencePickSourceIdentityAtTarget(compiled, target, { base: "First::P", authoredMember: { receiver: "First", name: "P" } });
    const qualifiedFirstIdentity = referencePickSourceIdentityAtTarget(compiled, target, { base: "::First::P", authoredMember: { receiver: "::First", name: "P" } });
    const secondIdentity = referencePickSourceIdentityAtTarget(compiled, target, { base: "Second::P", authoredMember: { receiver: "Second", name: "P" } });
    const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
    const references = candidates.flatMap((candidate) => candidate.options.map((option) => option.reference));
    const materializedEntryFor = (base: string) => {
      const candidate = candidates.find((entry) => entry.options.some((option) => referencePickAuthoredText(option.reference, undefined, true) === base));
      return compiled.moduleMaterialization?.executionStatements.find((entry) =>
        entry.runtimeElementId === candidate?.elementId
      );
    };
    const firstEntry = materializedEntryFor("First.P");
    const secondEntry = materializedEntryFor("Second.P");

    expect(references).toEqual(expect.arrayContaining([{ base: "First::P", authoredMember: { receiver: "First", name: "P" } }, { base: "Second::P", authoredMember: { receiver: "Second", name: "P" } }]));
    expect(references.map(reference => referencePickAuthoredText(reference, undefined, true)))
      .toEqual(expect.arrayContaining(["First.P", "Second.P"]));
    expect(firstIdentity).not.toBeNull();
    expect(qualifiedFirstIdentity).toEqual(firstIdentity);
    expect(secondIdentity).not.toBeNull();
    expect(secondIdentity).not.toEqual(firstIdentity);
    expect(firstEntry?.sourceStatementId).toBe(secondEntry?.sourceStatementId);
    expect(firstEntry?.instancePath).not.toEqual(secondEntry?.instancePath);
  });

  it("#2951 keeps coincident authored Bezier start and intermediate option identities distinct", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 30, y: 0)",
      "point C = coordinate(x: 15, y: 10)",
      "line Line = segment(start: A, end: B)",
      "arc Arc = arc(center: A, radius: 20, start: 0, end: 90)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5), knot(point: A, angle: 45, incoming: 5, outgoing: 5)])",
      "point Use = offset(from: A, dx: Line#length, dy: 0)"
    ].join("\n");
    const compiled = compileSource(source, true);
    const evaluation = evaluateSource(compiled);
    const target = targetAt(source, compiled, "Line#length");
    const candidates = referencePickCandidates({ compiled, evaluation, target });

    // #2951: actual authored Curve start and its second knot are coincident.
    // Hit facts must keep both independent roles, not choose by position or name.
    const curve = [...evaluation.computedGeometry.values()].find(item=>item.name==="Curve");
    if (curve?.kind !== "bezierCurve") throw new Error("missing curve");
    const coincident = hitTestReferencePickPoints({
      screen:{x:0,y:0}, candidates:candidates.filter(item=>item.elementId===curve.elementId),
      worldToScreen:point=>point, hitRadiusPx:0.1
    });
    const roles = coincident.map(hit=>hit.option.kind==="numericProperty" && hit.option.subgeometry.kind==="point"
      ? hit.option.subgeometry.anchor.pointKey : null);
    expect(roles).toEqual([`intermediate:${curve.intermediateSlotIds[1]}`,"start"]);
    expect(coincident.map(hit=>hit.candidateElementId)).toEqual([curve.elementId,curve.elementId]);

  });

  it("curates endpoint-aware numeric properties for line, arc, and Bezier subgeometry", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 30, y: 0)",
      "point C = coordinate(x: 15, y: 10)",
      "line Line = segment(start: A, end: B)",
      "arc Arc = arc(center: A, radius: 20, start: 0, end: 90)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5), knot(point: A, angle: 45, incoming: 5, outgoing: 5)])",
      "point Use = offset(from: A, dx: Line#length, dy: 0)"
    ].join("\n");
    const compiled = compileSource(source, true);
    const evaluation = evaluateSource(compiled);
    const target = targetAt(source, compiled, "Line#length");
    const candidates = referencePickCandidates({ compiled, evaluation, target });

    const optionsFor = (name: string) => {
      const geometry = [...evaluation.computedGeometry.values()].find((item) => item.name === name);
      const candidate = candidates.find((item) => item.elementId === geometry?.elementId);
      if (!candidate) throw new Error("missing numeric candidate: " + name);
      return candidate.options.filter((option) => option.kind === "numericProperty");
    };
    const propertiesFor = (name: string, subgeometry: string) => {
      const requested = JSON.parse(subgeometry) as { kind: string; anchor?: { pointKey?: string } };
      const option = optionsFor(name).find((item) =>
        item.subgeometry.kind === requested.kind &&
        (requested.kind !== "point" ||
          (item.subgeometry.kind === "point" && item.subgeometry.anchor.pointKey === requested.anchor?.pointKey))
      );
      if (!option || option.kind !== "numericProperty") throw new Error("missing numeric option: " + name + "/" + subgeometry);
      return option.properties;
    };

    expect(propertiesFor("Line", JSON.stringify({ kind: "body" }))).toEqual(["length"]);
    expect(propertiesFor("Line", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Line", pointKey: "start" }
    }))).toEqual([
      "startPoint.x", "startPoint.y", "startAngleDeg"
    ]);
    expect(propertiesFor("Line", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Line", pointKey: "end" }
    }))).toEqual([
      "endPoint.x", "endPoint.y", "endAngleDeg"
    ]);

    expect(propertiesFor("Arc", JSON.stringify({ kind: "body" }))).toEqual([
      "length", "radius", "sweepAngleDeg"
    ]);
    expect(propertiesFor("Arc", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Arc", pointKey: "start" }
    }))).toEqual([
      "startPoint.x", "startPoint.y", "startAngleDeg", "startRadiusAngleDeg"
    ]);
    expect(propertiesFor("Arc", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Arc", pointKey: "end" }
    }))).toEqual([
      "endPoint.x", "endPoint.y", "endAngleDeg", "endRadiusAngleDeg"
    ]);
    expect(propertiesFor("Arc", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Arc", pointKey: "center" }
    }))).toEqual(["centerPoint.x", "centerPoint.y"]);

    expect(propertiesFor("Curve", JSON.stringify({ kind: "body" }))).toEqual(["length"]);
    expect(propertiesFor("Curve", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Curve", pointKey: "start" }
    }))).toEqual([
      "startPoint.x", "startPoint.y", "startAngleDeg", "startHandleLength"
    ]);
    expect(propertiesFor("Curve", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Curve", pointKey: "end" }
    }))).toEqual([
      "endPoint.x", "endPoint.y", "endAngleDeg", "endHandleLength"
    ]);
    expect(propertiesFor("Curve", JSON.stringify({
      kind: "point", anchor: { mode: "derived", elementId: "Curve", pointKey: `intermediate:${compiled.document!.elements.find(e => e.type === "bezierCurve")!.intermediatePoints[0]!.id}` }
    }))).toEqual([
      "intermediatePoints[1].x",
      "intermediatePoints[1].y",
      "intermediatePoints[1].incomingHandleAngleDeg",
      "intermediatePoints[1].incomingHandleLength",
      "intermediatePoints[1].outgoingHandleAngleDeg",
      "intermediatePoints[1].outgoingHandleLength"
    ]);

    const authored = (name: string) => optionsFor(name).flatMap(option => option.properties.map(property =>
      referencePickAuthoredText(option.reference, property, true)));
    expect(authored("Line")).toEqual(expect.arrayContaining(["Line#length", "Line#start#x", "Line#end#y"]));
    expect(authored("Arc")).toContain("Arc#centerPoint#x");
    expect(authored("Curve")).toContain("Curve#intermediatePoints[1]#incomingHandleLength");

    // A's first control is 5mm right of A. The final control is 5mm right
    // of B (construction endAngle=180), so the direction into the curve
    // is rightward at both endpoints. Round-trip the actual inserted
    // strings through Source, not just the candidate's property list.
    for (const [end, key, value] of [
      ["start", "startAngleDeg", 0], ["end", "endAngleDeg", 0],
      ["start", "startHandleLength", 5], ["end", "endHandleLength", 5]
    ] as const) {
      const option = optionsFor("Curve").find(item =>
        item.subgeometry.kind === "point" && item.subgeometry.anchor.pointKey === end &&
        item.properties.includes(key));
      if (!option) throw new Error(`Missing ${end} option for ${key}`);
      const expression = referencePickAuthoredText(option.reference, key, true);
      expect(expression).toBe(`Curve#${key}`);
      const selectedSource = compileSource(source.replace("dx: Line#length", `dx: ${expression}`), true);
      expect(selectedSource.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(selectedSource)) throw new Error("Expected a valid Source document");
      const selectedEvaluation = evaluateElements(selectedSource.document.elements, buildEvaluationOptions({
        compiledDocument: selectedSource, evaluationLimitIndex: selectedSource.document.evaluationLimitIndex
      }));
      expect(selectedEvaluation.errors).toEqual([]);
      const used = [...selectedEvaluation.computedGeometry.values()].find(item => item.name === "Use");
      expect(used?.kind).toBe("point");
      if (used?.kind !== "point") throw new Error("Expected source to consume the picked property");
      expect(used.x).toBeCloseTo(value);
    }
    expect(authored("Curve")).not.toContain("Curve#startHandleAngleDeg");
    expect(authored("Curve")).not.toContain("Curve#endHandleAngleDeg");

    const curveGeometry = [...evaluation.computedGeometry.values()].find((item) => item.name === "Curve");
    if (!curveGeometry || curveGeometry.kind !== "bezierCurve") throw new Error("missing Bezier geometry");
    const reorderedEvaluation: EvaluationResult = {
      ...evaluation,
      computedGeometry: new Map(evaluation.computedGeometry).set(curveGeometry.elementId, {
        ...curveGeometry,
        intermediateSlotIds: [...curveGeometry.intermediateSlotIds!].reverse()
      })
    };
    const reorderedOptions = referencePickCandidates({ compiled, evaluation: reorderedEvaluation, target })
      .find((candidate) => candidate.elementId === curveGeometry.elementId)?.options
      .filter((option) => option.kind === "numericProperty") ?? [];
    const reorderedIntermediate = (stableId: string) => reorderedOptions.find((option) =>
      option.kind === "numericProperty" &&
      option.subgeometry.kind === "point" &&
      option.subgeometry.anchor.pointKey === "intermediate:" + stableId
    );
    expect(reorderedIntermediate(curveGeometry.intermediateSlotIds![0]!)?.properties).toEqual([
      "intermediatePoints[2].x",
      "intermediatePoints[2].y",
      "intermediatePoints[2].incomingHandleAngleDeg",
      "intermediatePoints[2].incomingHandleLength",
      "intermediatePoints[2].outgoingHandleAngleDeg",
      "intermediatePoints[2].outgoingHandleLength"
    ]);
    expect(reorderedIntermediate(curveGeometry.intermediateSlotIds![1]!)?.properties).toEqual([
      "intermediatePoints[1].x",
      "intermediatePoints[1].y",
      "intermediatePoints[1].incomingHandleAngleDeg",
      "intermediatePoints[1].incomingHandleLength",
      "intermediatePoints[1].outgoingHandleAngleDeg",
      "intermediatePoints[1].outgoingHandleLength"
    ]);

    const allProperties = optionsFor("Curve").flatMap((option) =>
      option.kind === "numericProperty" ? option.properties : []
    );
    expect(allProperties).not.toContain("startTangentAngleDeg");
    expect(allProperties).not.toContain("endTangentAngleDeg");
  });

  it("filters unavailable intermediate angles while retaining zero current lengths", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 30, y: 0)",
      "point C = coordinate(x: 15, y: 10)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5)])",
      "point Use = offset(from: A, dx: Curve#intermediatePoints[1]#x, dy: 0)"
    ].join("\n");
    const compiled = compileSource(source, true);
    const evaluation = evaluateSource(compiled);
    const curveGeometry = [...evaluation.computedGeometry.values()].find((item) => item.name === "Curve");
    if (!curveGeometry || curveGeometry.kind !== "bezierCurve") throw new Error("missing Bezier geometry");
    const zeroHandleEvaluation: EvaluationResult = {
      ...evaluation,
      computedGeometry: new Map(evaluation.computedGeometry).set(curveGeometry.elementId, {
        ...curveGeometry,
        segments: [
          { ...curveGeometry.segments[0], control2: curveGeometry.segments[0].end },
          { ...curveGeometry.segments[1], control1: curveGeometry.segments[1].start }
        ]
      })
    };
    const target = targetAt(source, compiled, "Curve#intermediatePoints[1]#x");
    const options = referencePickCandidates({ compiled, evaluation: zeroHandleEvaluation, target })
      .flatMap((candidate) => candidate.options)
      .flatMap((option) => option.kind === "numericProperty" && option.subgeometry.kind === "point" && option.subgeometry.anchor.pointKey === `intermediate:${compiled.document!.elements.find(e => e.type === "bezierCurve")!.intermediatePoints[0]!.id}` ? [option] : []);
    expect(options).toHaveLength(1);
    expect(options[0]?.properties).toEqual([
      "intermediatePoints[1].x",
      "intermediatePoints[1].y",
      "intermediatePoints[1].incomingHandleLength",
      "intermediatePoints[1].outgoingHandleLength"
    ]);
  });

  it("filters non-finite computed numeric values without making support a second authority", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Line = segment(start: A, end: B)",
      "point Use = offset(from: A, dx: Line#length, dy: 0)"
    ].join("\n");
    const compiled = compileSource(source, true);
    const evaluation = evaluateSource(compiled);
    const lineGeometry = [...evaluation.computedGeometry.values()].find((item) => item.name === "Line");
    if (!lineGeometry || lineGeometry.kind !== "line") throw new Error("missing line geometry");
    const nonFiniteEvaluation: EvaluationResult = {
      ...evaluation,
      computedGeometry: new Map(evaluation.computedGeometry).set(lineGeometry.elementId, {
        ...lineGeometry,
        length: Number.NaN
      })
    };
    const target = targetAt(source, compiled, "Line#length");
    const options = referencePickCandidates({ compiled, evaluation: nonFiniteEvaluation, target })
      .flatMap((candidate) => candidate.options)
      .filter((option) => option.kind === "numericProperty");

    expect(options.some((option) => option.reference.base === "Line" && option.subgeometry.kind === "body")).toBe(false);
    expect(options.some((option) => option.properties.includes("startPoint.x"))).toBe(true);
    expect(options.flatMap((option) => option.properties)).not.toContain("length");
  });
});

it("offers real point coordinates with only finite x/y in numeric picking", () => {
  const source = 'nui 1\npoint tip = coordinate(x: 10, y: 20)\npoint other = coordinate(x: 40, y: 50)\nconst bottom_y: number = tip#y - 6.3';
  const compiled = compileSource(source, true);
  expect(compiled.document).not.toBeNull();
  const target = targetAt(source, compiled, 'tip#y');
  const candidates = referencePickCandidates({ compiled, evaluation: evaluateSource(compiled), target });
  for (const [base, x, y] of [['tip', 10, 20], ['other', 40, 50]] as const) {
    expect(candidates.flatMap(c => c.options).find(o => o.reference.base === base)).toEqual(expect.objectContaining({ kind: 'numericProperty', reference: { base }, subgeometry: { kind: 'body' }, point: expect.objectContaining({ x, y }), properties: ['x', 'y'] }));
  }
});


it("Browse separates compiler reference identity from display names and excludes unidentifiable geometry", () => {
  const compiled = compileSource("nui 1\npoint Authored = coordinate(x: 10, y: 20)");
  const evaluation = evaluateSource(compiled);
  for (const [id, geometry] of evaluation.computedGeometry) evaluation.computedGeometry.set(id, { ...geometry, name: "Fabricated Display Label" });
  const browse = referencePickCandidates({ compiled, evaluation, target: null });
  expect(browse.flatMap(c => c.options.map(o => o.reference.base))).toContain("Authored");
  expect(browse.flatMap(c => c.options.map(o => o.reference.base))).not.toContain("Fabricated Display Label");
  const unknown = referencePickCandidates({ compiled: { ...compiled, sourceLexicalNamespace: { ...compiled.sourceLexicalNamespace!, allDeclarations: [] } }, evaluation, target: null });
  expect(unknown).toContainEqual(expect.objectContaining({ options: [], authority: { status: "unidentifiable", reason: expect.any(String) } }));
  expect(unknown.flatMap(c => c.options)).toEqual([]);
});

it("#1967 Pick and Copy use the public alias of the exact grouped runtime origin, never the private spelling", () => {
  const source = [
    "nui 1", "module Maker(n: number) {",
    "  namespace Internal {", "    line Edge = segment(start: (0, 0), end: (n, 0))", "  }",
    "  line Hidden = segment(start: (0, 5), end: (n, 5))",
    "  export { Visible: Internal::Edge }", "}",
    "instance First = Maker(n: 10)", "instance Second = Maker(n: 20)",
    "line Use = offset(sources: [First.Visible], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
  ].join("\n");
  const compiled = compileSource(source, true);
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected exact compiled public slots");
  const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect(evaluation.errors).toEqual([]);
  const target = targetAt(source, compiled, "sources: [First.Visible]", "sources: [");
  const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
  const references = candidates.flatMap(candidate => candidate.options.map(option => option.reference));
  const authored = (reference: typeof references[number]) => referencePickAuthoredText(reference, undefined, true);
  expect(references.map(authored)).toEqual(expect.arrayContaining(["First.Visible", "Second.Visible"]));
  expect(references.map(authored).some(text => /Hidden|Internal|\.Edge/u.test(text))).toBe(false);
  const first = references.find(reference => authored(reference) === "First.Visible")!;
  const second = references.find(reference => authored(reference) === "Second.Visible")!;
  const firstIdentity = referencePickSourceIdentityAtTarget(compiled, target, first);
  const secondIdentity = referencePickSourceIdentityAtTarget(compiled, target, second);
  expect(firstIdentity?.declarationStatementId).toBe(secondIdentity?.declarationStatementId);
  expect(firstIdentity?.moduleInstanceStatementIds).toHaveLength(1);
  expect(firstIdentity?.moduleInstanceStatementIds).not.toEqual(secondIdentity?.moduleInstanceStatementIds);
  expect(referencePickSourceIdentityAtTarget(compiled, target, {
    base: "First::Edge", authoredMember: { receiver: "First", name: "Edge" }
  })).toBeNull();
  const secondPick = candidates.find(candidate => candidate.options.some(option => authored(option.reference) === "Second.Visible"));
  if (!secondPick) throw new Error("Expected Second.Visible to select its own runtime line");
  const copyCandidate = referencePickCandidateForSelectedElement({ compiled, evaluation,
    selectedElementId: secondPick.elementId, canvasEligibleElementIds: new Set([secondPick.elementId]), stagedAuthoredMembers: true });
  const leaves = canvasReferenceCopyLeavesForCandidate(copyCandidate, true);
  expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
    "Second.Visible", "Second.Visible#end", "Second.Visible#length"
  ]));
  expect(leaves.every(leaf => leaf.sourceText.startsWith("Second.Visible"))).toBe(true);
  const hidden = compiled.document.elements.find(element => element.name === "Hidden");
  if (!hidden) throw new Error("Private fixture must include a real materialized line");
  expect(evaluation.computedGeometry.has(hidden.id)).toBe(true);
  const privateCandidate = referencePickCandidateForSelectedElement({ compiled, evaluation, selectedElementId: hidden.id,
    canvasEligibleElementIds: new Set([hidden.id]), stagedAuthoredMembers: true });
  expect(canvasReferenceCopyLeavesForCandidate(privateCandidate, true)).toEqual([]);
  const rewritten = source.replace("sources: [First.Visible]", `sources: [${authored(second)}]`);
  expect(compileSource(rewritten, true).diagnostics.filter(row => row.severity === "error")).toEqual([]);
});

it.each(["root", "module"] as const)("#2607 keeps legal endpoint choices and drops only cyclic dependencies in %s", mode => {
  const source = [
    "nui 1", ...(mode === "module" ? ["module Draft() {"] : []),
    "namespace Piece {",
    "line Safe = segment(start: (0, 0), end: (20, 0))",
        "namespace Sibling {", "extract Cut(source: Safe, parts: [Top: start..end])", "}",
    "namespace Closed {", "transformCopy Seed(startPoint: (0,2), parts: [Part: Safe])", "}",
    "curve Outline = bezier(", "  start: Closed::Seed.Part#start,", "  end: (20, 10),", "  startAngle: 10, startLength: 2, endAngle: 0, endLength: 2", ")",
    "extract Cut(source: Outline, parts: [Top: start..end])",
    "line Further = offset(sources: [Cut.Top], distance: 2, side: @right)",
    "}", ...(mode === "module" ? ["}", "example {", "instance DraftA = Draft()", "instance DraftB = Draft()", "}"] : [])
  ].join("\n");
  const compiled = compileSource(source, true);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("missing current cycle Pick fixture");
  const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect([...evaluation.errors]).toEqual([]);
  const target = targetAt(source, compiled, "start: Closed::Seed.Part#start", "start: ");
  const get = (target: ReturnType<typeof targetAt> | null, excludeCyclicSourceReferences?: true) =>
    referencePickCandidates({ compiled, evaluation, target, excludeCyclicSourceReferences, stagedAuthoredMembers: true })
      .flatMap(candidate => candidate.options.map(option => option.reference));
  const options = get(target, true);
  expect(options).toContainEqual(expect.objectContaining({ pointKey: "start", base: expect.stringMatching(/(?:^|::)Safe$/) }));
  expect(options).toContainEqual(expect.objectContaining({ pointKey: "start", authoredMember: { receiver: expect.stringMatching(/Sibling::Cut$/), name: "Top" } }));
  expect(options.some(ref => /(?:^|::)(Outline|Further)$/.test(ref.base) ||
    (ref.authoredMember?.name === "Top" && !ref.authoredMember.receiver.includes("Sibling")))).toBe(false);
  expect(get(target).some(ref => ref.authoredMember?.name === "Top" &&
    !ref.authoredMember.receiver.includes("Sibling"))).toBe(true);
  if (mode === "root") expect(get(null).some(ref => ref.authoredMember?.name === "Top")).toBe(true);
});

it("offers points and paths for transformCopy parts but only points for the pivot", () => {
  const source = [
    "nui 1",
    "point Apex = coordinate(x: 2, y: 3)",
    "line Edge = segment(start: (0, 0), end: (17, 0))",
    "transformCopy C(startPoint: Apex, parts: [Part: Edge])"
  ].join("\n");
  const compiled = compileSource(source, true);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a compiled document");
  const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: undefined
  }));
  const labels = (fragment: string) => referencePickCandidates({
    compiled, evaluation, target: targetAt(source, compiled, fragment, fragment.split(":")[0] + ": "), stagedAuthoredMembers: true
  }).flatMap(candidate => candidate.options.map(option => referencePickAuthoredText(option.reference, undefined, true)));
  expect(labels("Part: Edge")).toEqual(expect.arrayContaining(["Apex", "Edge"]));
  expect(labels("startPoint: Apex")).not.toContain("Edge");
});

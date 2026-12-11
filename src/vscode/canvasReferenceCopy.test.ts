import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { evaluateElements } from "../geometry/evaluate";
import type { ComputedGeometry } from "../types/geometry";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence, referencePickCandidates } from "../model/referencePickCandidates";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { canvasReferenceCopyLeavesForCandidate } from "./canvasReferenceCopy";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  type RootCurrentSourceSnapshot,
  type DependencySavedSourceSnapshot
} from "@nuinuicad/nui-language/workspace";

const compile = (source: string, authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 }, authored);
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `copy-reference:${index}`]))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  return compiled;
};

const setup = (compiled: CompiledDslDocument) => {
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("invalid copy fixture");
  const { elements } = compiled.document;
  const evaluation = evaluateElements(elements, buildEvaluationOptions({
    compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
    evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  const eligible = canvasPresentationEligibleElementIds({
    elements, evaluation, showCanvasPoints: true
  });
  const select = (id: string, stagedAuthoredMembers?: true) => referencePickCandidateForSelectedElement({
    compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: eligible, stagedAuthoredMembers
  });
  return { elements, evaluation, eligible, select };
};

describe("#1761 canonical Canvas reference copy leaves", () => {
  it("keeps canonical text, one leaf per property and no duplicates", () => {
    const { elements, select } = setup(compile([
      "nui 1", "point A = coordinate(x: 0, y: 0)", "group Front {",
      "  line Seam = segment(start: (0, 0), end: (20, 0))", "}"
    ].join("\n")));
    const candidate = select(elements.find(element => element.name === "Seam")!.id)!;
    expect(candidate).toBeTruthy();
    const leaves = canvasReferenceCopyLeavesForCandidate(candidate);
    expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Front::Seam", "Front::Seam.start", "Front::Seam.end",
      "Front::Seam.length", "Front::Seam.startPoint.x", "Front::Seam.endPoint.y"
    ]));
    expect(leaves.some(leaf => leaf.sourceText === "Front::Seam.radius")).toBe(false);
    expect(new Set(leaves.map(leaf => leaf.key)).size).toBe(leaves.length);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, options: [...candidate.options, ...candidate.options]
    })).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, authority: { status: "unverified", reason: "No insertion destination" }
    })).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate(null)).toEqual([]);

    expect(canvasReferenceCopyLeavesForCandidate(select(elements.find(element => element.name === "A")!.id))
      .map(leaf => leaf.sourceText)).toEqual(["A", "A.x", "A.y"]);
  });

  it("#2320 copies authored references that recompile to the selected geometry", () => {
    const source = [
      "nui 1", "group Front {",
      "  line Seam = segment(start: (2, 3), end: (6, 3))", "}",
      "module Maker(x: number) {",
      "  export line Public = segment(start: (x, 0), end: (x + 8, 0))",
      "  line Private = segment(start: (0, 7), end: (2, 7))", "}",
      "instance First = Maker(x: 10)", "instance Second = Maker(x: 30)"
    ].join("\n");
    const { evaluation, select } = setup(compile(source, true));
    const leafFor = (x: number, y: number, expected: string) => {
      const match = [...evaluation.computedGeometry.values()].filter(geometry =>
        geometry.kind === "line" && geometry.start.x === x && geometry.start.y === y);
      expect(match).toHaveLength(1);
      const candidate = select(match[0]!.elementId, true);
      const leaves = canvasReferenceCopyLeavesForCandidate(candidate, true);
      expect(leaves.map(leaf => leaf.sourceText)).toContain(expected);
      expect(leaves.some(leaf => leaf.sourceText.includes("Private"))).toBe(false);
      return leaves.find(leaf => leaf.sourceText === expected)!.sourceText;
    };
    const x = leafFor(30, 0, "Second.Public#start#x");
    const y = leafFor(2, 3, "Front::Seam#end#y");
    const roundTrip = setup(compile(source + `\npoint Copied = coordinate(x: ${x}, y: ${y})`, true));
    const copied = roundTrip.elements.find(element => element.name === "Copied");
    expect(copied).toBeDefined();
    expect(roundTrip.evaluation.computedGeometry.get(copied!.id)).toMatchObject({ kind: "point", x: 30, y: 3 });
  });

  it("projects the existing canonical references for a curve, local export, nested group and extract parts", () => {
    const compiled = compile([
      "nui 1",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "point Cut = coordinate(x: 40, y: 0)",
      "extract E(source: L, parts: [lower: start..Cut, upper: Cut..end])",
      "move E::lower(from: (0, 0), to: (0, 8))",
      "move E::upper(from: (40, 0), to: (40, 12))",
      "curve Curve = bezier(start: (0, 20), end: (20, 20), startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "group Outer {",
      "  group Inner {",
      "    line Seam = segment(start: (0, 30), end: (40, 30))",
      "  }",
      "}",
      "module M() {",
      "  export line Public = segment(start: (0, 40), end: (20, 40))",
      "}",
      "instance X = M()"
    ].join("\n"));
    const { elements, evaluation, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    const expected = [
      ["L", "L"], ["lower", "E::lower"], ["upper", "E::upper"], ["Curve", "Curve"],
      ["Seam", "Outer::Inner::Seam"], ["Public", "X::Public"]
    ];
    for (const [authoredName, base] of expected) {
      const subject = elements.filter(element => element.name === authoredName);
      expect(subject, authoredName).toHaveLength(1);
      const candidate = browse.find(row => row.elementId === subject[0]!.id);
      expect(candidate, base).toBeDefined();
      const selected = select(subject[0]!.id);
      expect(selected?.options, base).toEqual(candidate!.options);
      const texts = canvasReferenceCopyLeavesForCandidate(selected).map(leaf => leaf.sourceText);
      expect(texts, base).toEqual(expect.arrayContaining([base, `${base}.start`, `${base}.length`]));
      expect(texts.every(text => text === base || text.startsWith(`${base}.`))).toBe(true);
    }
  });

  it("copies the exact imported line for each physical instance and refuses hidden, disabled or private lines", async () => {
    // Same shape and names as the shipped #1671 grouped-import test, but the
    // caller-authored Y argument separates each instance in physical space.
    const root: RootCurrentSourceSnapshot = {
      kind: "root-current", documentId: documentIdFromHost("file:///workspace/pick_group_root.nui"),
      sourceRevision: 11, normalizedSource: [
        "nui 1",
        'import "./pick_group_lib.nui" as lib',
        "instance Root = lib::M(y: 0)",
        "group G1 {",
        "  instance I = lib::M(y: 20)",
        "}",
        "group G2 {",
        "  instance I = lib::M(y: 40)",
        "}",
        "instance Hidden(visible: false) = lib::M(y: 60)",
        "instance Disabled(enabled: false) = lib::M(y: 80)"
      ].join("\n")
    };
    const library: DependencySavedSourceSnapshot = {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///workspace/pick_group_lib.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:copy-reference-group-fixture"),
      normalizedSource: [
        "nui 1", "export module M(y: number) {",
        "  export line Out = segment(start: (0, y), end: (20, y))",
        "  line Private = segment(start: (0, y + 5), end: (20, y + 5))", "}"
      ].join("\n")
    };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (importer, path) =>
        importer === root.documentId && path === "./pick_group_lib.nui"
          ? { status: "loaded", snapshot: library }
          : { status: "failed", reason: "missing" } }
    });
    expect(graph.valid).toBe(true);
    const rootArtifact = graph.nodes.get(root.documentId)!.artifact;
    const libraryArtifact = graph.nodes.get(library.documentId)!.artifact;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootArtifact.parsed, sourceRevision: root.sourceRevision,
      assignedStatementIds: rootArtifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const { evaluation, eligible, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    const origins = compiled.moduleMaterialization!.originByRuntimeElementId;
    const compilerStatementId = (artifact: typeof rootArtifact, source: string, declaration: string) => {
      const index = artifact.parsed.statements.findIndex(statement =>
        source.slice(statement.documentRange.from, statement.documentRange.to).trimStart().startsWith(declaration)
      );
      expect(index, declaration).toBeGreaterThanOrEqual(0);
      const id = artifact.statementIdByStatementIndex.get(index);
      expect(id, declaration).toBeDefined();
      return id!;
    };
    const outId = compilerStatementId(libraryArtifact, library.normalizedSource, "export line Out");
    const privateId = compilerStatementId(libraryArtifact, library.normalizedSource, "line Private");
    const lineAt = (y: number) => {
      const rows = [...evaluation.computedGeometry.values()].filter(geometry =>
        geometry.kind === "line" && geometry.start.x === 0 && geometry.end.x === 20 &&
        geometry.start.y === y && geometry.end.y === y
      );
      expect(rows, `physical line at Y=${y}`).toHaveLength(1);
      return rows[0]!.elementId;
    };
    for (const [path, memberPath, y, declaration] of [
      ["Root::Out", "Root.Out", 0, "instance Root = lib::M(y: 0)"],
      ["G1::I::Out", "G1::I.Out", 20, "instance I = lib::M(y: 20)"],
      ["G2::I::Out", "G2::I.Out", 40, "instance I = lib::M(y: 40)"]
    ] as const) {
      const id = lineAt(y);
      const instanceId = compilerStatementId(rootArtifact, root.normalizedSource, declaration);
      const candidate = select(id);
      expect(candidate?.identity, path).toEqual({
        runtimeElementId: id, sourceStatementId: outId, sourceDocumentId: library.documentId,
        instancePath: [instanceId]
      });
      const sameDrawableBrowse = browse.find(row => row.elementId === id);
      expect(sameDrawableBrowse, path).toBeDefined();
      expect(candidate?.options, path).toEqual(sameDrawableBrowse!.options);
      const leaves = canvasReferenceCopyLeavesForCandidate(candidate).map(leaf => leaf.sourceText);
      expect(leaves, path).toEqual(expect.arrayContaining([
        path, `${path}.start`, `${path}.end`, `${path}.length`, `${path}.startPoint.x`
      ]));
      expect(leaves.every(ref => ref === path || ref.startsWith(`${path}.`))).toBe(true);
      const staged = select(id, true);
      const stagedLeaves = canvasReferenceCopyLeavesForCandidate(staged, true);
      expect(staged?.identity).toEqual(candidate?.identity);
      expect(stagedLeaves.map(leaf => leaf.key)).toEqual(canvasReferenceCopyLeavesForCandidate(candidate).map(leaf => leaf.key));
      expect(stagedLeaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
        memberPath, `${memberPath}#start`, `${memberPath}#end`, `${memberPath}#length`, `${memberPath}#start#x`
      ]));
    }
    for (const y of [5, 25, 45]) {
      const id = lineAt(y);
      expect(origins.get(id)?.sourceStatementId).toBe(privateId);
      expect(eligible.has(id)).toBe(true);
      expect(select(id)).toBeNull();
      expect(select(id, true)).toBeNull();
    }
    for (const [declaration, mode] of [
      ["instance Hidden(visible: false)", "hidden"],
      ["instance Disabled(enabled: false)", "disabled"]
    ] as const) {
      const instanceId = compilerStatementId(rootArtifact, root.normalizedSource, declaration);
      const pair = [...origins.entries()].find(([, origin]) =>
        origin.sourceStatementId === outId && origin.instancePath.at(-1) === instanceId);
      expect(pair, mode).toBeDefined();
      const id = pair![0];
      expect(eligible.has(id), mode).toBe(false);
      if (mode === "hidden") {
        expect(evaluation.computedGeometry.has(id)).toBe(true);
        expect(evaluation.effectiveVisibleElementIds?.has(id)).toBe(false);
      } else expect(evaluation.effectiveEnabledElementIds?.has(id)).toBe(false);
      expect(select(id), mode).toBeNull();
      expect(select(id, true), mode).toBeNull();
      expect(referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: new Set([id])
      }), mode).toBeNull();
    }
  });
});

describe("#1797 generated Canvas reference leaves", () => {
  it("copies the physically located middle occurrence with Browse-compatible canonical leaves", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 10, max: 30, step: 10, showGenerated: true) {",
      "  line Mark = segment(start: (i, 0), end: (i, 10))",
      "}"
    ].join("\n"));
    const { evaluation, select, elements } = setup(compiled);
    const match = [...evaluation.computedGeometry.values()].filter(shape =>
      shape.kind === "line" && shape.start.x === 20 && shape.end.x === 20 &&
      shape.start.y === 0 && shape.end.y === 10);
    expect(match).toHaveLength(1);
    const id = match[0]!.elementId;
    const browse = referencePickCandidates({ compiled, evaluation, target: null }).find(candidate => candidate.elementId === id);
    expect(browse?.options.some(option => option.reference.occurrenceIndex === 1)).toBe(true);
    expect(canvasReferenceCopyLeavesForCandidate(select(id))).toEqual([]);
    const eligibleOccurrences = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
      compiled, evaluation, selectedElementId: id, eligibleOccurrences
    });
    expect(candidate?.options).toEqual(browse?.options);
    const leaves = canvasReferenceCopyLeavesForCandidate(candidate);
    expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Mark[1]", "Mark[1].start", "Mark[1].length", "Mark[1].startPoint.x"
    ]));
    const stagedCandidate = referencePickCandidateForSelectedGeneratedOccurrence({
      compiled, evaluation, selectedElementId: id, eligibleOccurrences, stagedAuthoredMembers: true
    });
    expect(stagedCandidate?.identity).toEqual(candidate?.identity);
    expect(stagedCandidate?.identity.generated?.ordinal).toBe(1);
    const stagedLeaves = canvasReferenceCopyLeavesForCandidate(stagedCandidate, true);
    expect(stagedLeaves.map(leaf => leaf.key)).toEqual(leaves.map(leaf => leaf.key));
    expect(stagedLeaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Mark[1]", "Mark[1]#start", "Mark[1]#length", "Mark[1]#start#x"
    ]));
  });
  it("copies generated points and curves without guessing geometry names or reindexing nested rows", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
      "  for j in range(min: 0, max: 1, step: 1, showGenerated: true) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)", "  }",
      "  curve C = bezier(start: (i * 10, 30), end: (i * 10, 40), startAngle: 90, startLength: 3, endAngle: 270, endLength: 3)",
      "}", "line First = segment(start: P[0], end: (0, 0))",
      "line Last = segment(start: P[3], end: (0, 0))"
    ].join("\n"));
    const { elements, evaluation } = setup(compiled);
    const eligibleOccurrences = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    const leavesFor = (match: (shape: ComputedGeometry) => boolean) => {
      const shapes = [...evaluation.computedGeometry.values()].filter(match);
      expect(shapes).toHaveLength(1);
      const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
        compiled, evaluation, selectedElementId: shapes[0]!.elementId, eligibleOccurrences
      });
      expect(candidate).not.toBeNull();
      return canvasReferenceCopyLeavesForCandidate(candidate).map(leaf => leaf.sourceText);
    };
    const xs = [0, 1, 10, 11];
    for (const [ordinal, x] of xs.entries()) {
      expect(leavesFor(shape => shape.kind === "point" && shape.x === x && shape.y === 5))
        .toEqual(expect.arrayContaining([`P[${ordinal}]`, `P[${ordinal}].x`, `P[${ordinal}].y`]));
    }
    expect(leavesFor(shape => shape.kind === "bezierCurve" && shape.segments[0]?.start.x === 10))
      .toEqual(expect.arrayContaining(["C[1]", "C[1].start", "C[1].end"]));
  });

});

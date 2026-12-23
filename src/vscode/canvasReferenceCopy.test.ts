import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { describe, expect, it, vi } from "vitest";
import * as language from "@nuinuicad/nui-language";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { evaluateElements } from "../geometry/evaluate";
import type { ComputedGeometry } from "../types/geometry";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  generatedCanvasReferenceName, generatedCanvasReferenceRoots,
  referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence, referencePickCandidates
} from "../model/referencePickCandidates";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { canvasReferenceCopyLeavesForCandidate, canvasModuleDefinitionReferenceCopyLeaf } from "./canvasReferenceCopy";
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
  const layers=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true});
  const hidden=layers.layers.find(row=>row.name==="HiddenLayer");
  const eligible = canvasPresentationEligibleElementIds({
    elements, evaluation, showCanvasPoints: true,canvasLayerPresentation:{...layers,hiddenLayerIds:new Set(hidden?[hidden.id]:[])}
  });
  const select = (id: string, stagedAuthoredMembers?: true) => referencePickCandidateForSelectedElement({
    compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: eligible, stagedAuthoredMembers
  });
  return { elements, evaluation, eligible, select };
};

describe("#1761 canonical Canvas reference copy leaves", () => {
  it("#2701 proves the whole Group member only for single-copy and preserves the Example-tail binding", () => {
    const prefix = [
      "nui 1", "point Dot = coordinate(x:1,y:2)", "example {",
      "  namespace Work {", "    point Dot = coordinate(x:13,y:7)",
      "    namespace Deep {", "      point Dot = coordinate(x:27,y:8)", "    }", "  }",
      "  namespace Other {", "    point Dot = coordinate(x:45,y:9)", "  }"
    ].join("\n");
    const compiled = compile(prefix + "\n}", true);
    const { elements, evaluation, eligible } = setup(compiled);
    const copy = (x: number, singleCanvasCopy: boolean) => {
      const selected = elements.find(element => {
        const shape = evaluation.computedGeometry.get(element.id);
        return shape?.kind === "point" && shape.x === x;
      })!;
      return canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: selected.id, canvasEligibleElementIds: eligible,
        stagedAuthoredMembers: true, singleCanvasCopy
      }), true);
    };
    expect(copy(13, false)).toEqual([]);
    expect(copy(27, true)).toEqual([expect.objectContaining({sourceText:"Work::Deep::Dot",exampleTailScope:true})]);
    expect(copy(1, true).some(leaf => leaf.exampleTailScope)).toBe(false);
    const work = copy(13, true);
    expect(work).toHaveLength(1);
    expect(work[0]).toMatchObject({ sourceText: "Work::Dot", exampleTailScope: true });
    expect(copy(45, true)).toEqual([expect.objectContaining({ sourceText: "Other::Dot", exampleTailScope: true })]);
    const pasted = setup(compile(prefix + `\n  point Pasted = from(source: ${work[0]!.sourceText})\n}`, true));
    expect(pasted.evaluation.computedGeometry.get(pasted.elements.find(element => element.name === "Pasted")!.id))
      .toMatchObject({ kind: "point", x: 13, y: 7 });
  });

  it.each([false, true])("#2647 copies only the authored Example point (same-name root: %s)", shadow => {
    const source = [
      "nui 1", "module Helper() {", "  point Hidden = coordinate(x: 6, y: 7)", "}",
      ...(shadow ? ["point ear_base = coordinate(x: 1, y: 2)"] : []),
      "example {", "  point ear_base = coordinate(x: 29, y: 47)"
    ].join("\n");
    const compiled = compile(source + "\n}", true);
    const { elements, evaluation, eligible } = setup(compiled);
    const selected = elements.find(element => {
      const shape = evaluation.computedGeometry.get(element.id);
      return shape?.kind === "point" && shape.x === 29 && shape.y === 47;
    })!;
    expect(eligible.has(selected.id)).toBe(true);
    const copyLeaves = (singleCanvasCopy: boolean) => canvasReferenceCopyLeavesForCandidate(
      referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: selected.id, canvasEligibleElementIds: eligible,
        stagedAuthoredMembers: true, singleCanvasCopy
      }), true
    ).map(leaf => leaf.sourceText);
    expect(copyLeaves(false)).toEqual([]);
    const copied = copyLeaves(true);
    expect(copied).toEqual(["ear_base", "ear_base#x", "ear_base#y"]);
    const roundTrip = setup(compile(source + [
      "", `  point pasted = from(source: ${copied[0]})`,
      `  point numeric = coordinate(x: ${copied[1]}, y: ${copied[2]})`, "}"
    ].join("\n"), true));
    for (const name of ["pasted", "numeric"]) {
      const pasted = roundTrip.elements.find(element => element.name === name)!;
      expect(roundTrip.evaluation.computedGeometry.get(pasted.id)).toMatchObject({ kind: "point", x: 29, y: 47 });
    }
  });

  it("#2647 copies the same coordinate proof through a real saved import graph", async () => {
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "instance Imported = lib::Marker()",
      "point ear_base = coordinate(x: 1, y: 2)", "example {",
      "  point ear_base = coordinate(x: 29, y: 47)", "}"
    ].join("\n");
    const root: RootCurrentSourceSnapshot = {
      kind: "root-current", documentId: documentIdFromHost("file:///workspace/example.nui"),
      normalizedSource: source, sourceRevision: 1
    };
    const library: DependencySavedSourceSnapshot = {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///workspace/lib.nui"),
      normalizedSource: "nui 1\nexport module Marker() {\n  point Fixed = coordinate(x: 81, y: 99)\n}\n",
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:fixture-copy-example")
    };
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_owner, path) => path === "./lib.nui" ?
        { status: "loaded", snapshot: library } : { status: "failed", reason: "missing" } }
    });
    expect(graph.valid).toBe(true);
    expect(graph.dependencyFingerprints.size).toBe(1);
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const compiled = compileDslDocument(source, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    const { evaluation, eligible } = setup(compiled);
    const point = [...evaluation.computedGeometry.values()].find(row => row.kind === "point" && row.x === 29 && row.y === 47)!;
    const candidate = referencePickCandidateForSelectedElement({
      compiled, evaluation, selectedElementId: point.elementId, canvasEligibleElementIds: eligible,
      stagedAuthoredMembers: true, singleCanvasCopy: true
    });
    const info = compiled.statementMap!.byElementId.get(point.elementId)!;
    const ownerId = artifact.statementIdByStatementIndex.get(info.statementIndex);
    expect(ownerId).toBeDefined();
    expect(candidate?.identity).toMatchObject({ sourceStatementId: ownerId, instancePath: [] });
    expect(canvasReferenceCopyLeavesForCandidate(candidate, true).map(leaf => leaf.sourceText))
      .toEqual(["ear_base", "ear_base#x", "ear_base#y"]);
  });

  it("#2649 copies the unique direct path export of the selected example instance", () => {
    const source = [
      "nui 1", "module Ear(x: number) {", "  namespace ear {",
      "    curve outline = bezier(start: (0, 0), end: (8, 0), startAngle: 0, startLength: 2, endAngle: 0, endLength: 2)",
      "    transformCopy moved(startPoint: (0, 0), endPoint: (x, 5), parts: [outline: outline, hidden: outline])",
      "  }", "  export { outer: ear::moved.outline }", "}",
      "example {", "  instance first = Ear(x: 10)", "  instance second = Ear(x: 30)"
    ].join("\n");
    const compiled = compile(source + "\n}", true);
    const { elements, evaluation, eligible, select } = setup(compiled);
    const leavesFor = (id: string) => canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
      compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: eligible,
      stagedAuthoredMembers: true, singleCanvasCopy: true
    }), true).map(leaf => leaf.sourceText);
    const parts = elements.filter(e => e.type === "materializedPath" && e.name === "outline");
    expect(parts).toHaveLength(2);
    for (const [index, name] of ["first", "second"].entries()) {
      const id = parts[index]!.id;
      expect(select(id, true)).toBeNull();
      const leaves = leavesFor(id);
      expect(leaves).toEqual(expect.arrayContaining([name + ".outer", name + ".outer#end", name + ".outer#length"]));
      const body = leaves.find(text => !text.includes("#"));
      const roundTrip = setup(compile(source + `\n  path probe = from(source: ${body})\n}`, true));
      const probe = roundTrip.elements.find(e => e.name === "probe")!;
      const x = index === 0 ? 10 : 30;
      const expected = { start: { x, y: 5 }, end: { x: x + 8, y: 5 }, length: 8 };
      expect(evaluation.computedGeometry.get(id)).toMatchObject(expected);
      expect(roundTrip.evaluation.computedGeometry.get(probe.id)).toMatchObject(expected);
    }
    for (const other of elements.filter(e => e.name === "hidden" || e.type === "bezierCurve")) {
      expect(leavesFor(other.id)).toEqual([]);
    }
  });

  it("#2540 proves definition-only paths for direct same-file Example geometry", () => {
    const compiled = compile([
      "nui 1", "module Face() {", "  namespace face {", "    namespace box {",
      "      point left_top = coordinate(x: 10, y: 12)",
      "      line lip = segment(start: left_top, end: (13, 12))",
      "      path edge = from(source: lip)",
      "      extract Cut(source: lip, parts: [half: start..end])",
      "    }", "  }", "  export { Public: face::box::lip }", "}",
      "instance Outside = Face()", "example {", "  instance Preview = Face()", "}"
    ].join("\n"), true);
    const namespace = compiled.sourceLexicalNamespace!;
    const runtimeId = (name: string, instanceName = "Preview") => {
      const declaration = namespace.allDeclarations.find(item => item.kind === "geometry" && item.name === name)!;
      const instance = namespace.allDeclarations.find(item => item.kind === "moduleInstance" && item.name === instanceName)!;
      const match = [...compiled.moduleMaterialization!.originByRuntimeElementId].find(([, info]) =>
        info.sourceStatementId === declaration.statementId && info.instancePath[0] === instance.statementId);
      if (!match) throw new Error(`fixture missing ${name} in ${instanceName}`);
      return { id: match[0], declaration };
    };
    for (const name of ["left_top", "edge", "lip"]) {
      const { id, declaration } = runtimeId(name);
      const leaf = canvasModuleDefinitionReferenceCopyLeaf(compiled, id);
      expect(leaf).toMatchObject({ kind: "geometry", sourceText: `face::box::${name}`, moduleDefinitionScope: "Face" });
      const anchor = namespace.allDeclarations.find(item => item.kind === "namespace" && item.name === "face")!;
      const path = language.parseDslReferenceToken(leaf!.sourceText);
      expect(language.resolveAuthoredSourceGeometryDeclaration(namespace, anchor.statementIndex, path)?.statementId)
        .toBe(declaration.statementId);
    }
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled, runtimeId("lip", "Outside").id)).toBeNull();
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled, runtimeId("half").id)).toMatchObject({
      kind: "geometry", sourceText: "face::box::Cut.half", moduleDefinitionScope: "Face"
    });
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled, runtimeId("half", "Outside").id)).toBeNull();
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled, runtimeId("left_top", "Outside").id)).toBeNull();
    expect(canvasModuleDefinitionReferenceCopyLeaf(compiled, "unknown")).toBeNull();
  });

  it("keeps canonical text, one leaf per property and no duplicates", () => {
    const { elements, select } = setup(compile([
      "nui 1", "point A = coordinate(x: 0, y: 0)", "namespace Front {",
      "  line Seam = segment(start: (0, 0), end: (20, 0))", "}"
    ].join("\n"), true));
    const candidate = select(elements.find(element => element.name === "Seam")!.id, true)!;
    expect(candidate).toBeTruthy();
    const leaves = canvasReferenceCopyLeavesForCandidate(candidate, true);
    expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Front::Seam", "Front::Seam#start", "Front::Seam#end",
      "Front::Seam#length", "Front::Seam#start#x", "Front::Seam#end#y"
    ]));
    expect(leaves.some(leaf => leaf.sourceText === "Front::Seam#radius")).toBe(false);
    expect(new Set(leaves.map(leaf => leaf.key)).size).toBe(leaves.length);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, options: [...candidate.options, ...candidate.options]
    }, true)).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, authority: { status: "unverified", reason: "No insertion destination" }
    }, true)).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate(null)).toEqual([]);

    expect(canvasReferenceCopyLeavesForCandidate(select(elements.find(element => element.name === "A")!.id, true), true)
      .map(leaf => leaf.sourceText)).toEqual(["A", "A#x", "A#y"]);
  });

  it("#2320 copies authored references that recompile to the selected geometry", () => {
    const source = [
      "nui 1", "namespace Front {",
      "  line Seam = segment(start: (2, 3), end: (6, 3))", "}",
      "module Maker(x: number) {",
      "  line Public = segment(start: (x, 0), end: (x + 8, 0))",
      "  line Private = segment(start: (0, 7), end: (2, 7))", "  export { Public: Public }", "}",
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
      "move E.lower(from: (0, 0), to: (0, 8))",
      "move E.upper(from: (40, 0), to: (40, 12))",
      "curve Curve = bezier(start: (0, 20), end: (20, 20), startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "namespace Outer {",
      "  namespace Inner {",
      "    line Seam = segment(start: (0, 30), end: (40, 30))",
      "  }",
      "}",
      "module M() {",
      "  line Public = segment(start: (0, 40), end: (20, 40))",
      "  export { Public: Public }",
      "}",
      "instance X = M()"
    ].join("\n"), true);
    const { elements, evaluation, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null, stagedAuthoredMembers: true });
    const expected = [
      ["L", "L"], ["lower", "E.lower"], ["upper", "E.upper"], ["Curve", "Curve"],
      ["Seam", "Outer::Inner::Seam"], ["Public", "X.Public"]
    ];
    for (const [authoredName, base] of expected) {
      const subject = elements.filter(element => element.name === authoredName);
      expect(subject, authoredName).toHaveLength(1);
      const candidate = browse.find(row => row.elementId === subject[0]!.id);
      expect(candidate, base).toBeDefined();
      const selected = select(subject[0]!.id, true);
      expect(selected?.options, base).toEqual(candidate!.options);
      const texts = canvasReferenceCopyLeavesForCandidate(selected, true).map(leaf => leaf.sourceText);
      expect(texts, base).toEqual(expect.arrayContaining([base, `${base}#start`, `${base}#length`]));
      expect(texts.every(text => text === base || text.startsWith(`${base}#`))).toBe(true);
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
        "namespace G1 {",
        "  instance I = lib::M(y: 20)",
        "}",
        "namespace G2 {",
        "  instance I = lib::M(y: 40)",
        "}",
        "layer HiddenLayer","instance Hidden = lib::M(y: 60)","group HiddenSet=[Hidden]","apply HiddenSet(layer: HiddenLayer)",
        "if (false) {","instance Disabled = lib::M(y: 80)","}"
      ].join("\n")
    };
    const library: DependencySavedSourceSnapshot = {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///workspace/pick_group_lib.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:copy-reference-group-fixture"),
      normalizedSource: [
        "nui 1", "export module M(y: number) {",
        "  line Out = segment(start: (0, y), end: (20, y))",
        "  line Private = segment(start: (0, y + 5), end: (20, y + 5))", "  export { Out: Out }", "}"
      ].join("\n")
    };
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (importer, path) =>
        importer === root.documentId && path === "./pick_group_lib.nui"
          ? { status: "loaded", snapshot: library }
          : { status: "failed", reason: "missing" } }
    });
    expect(graph.valid).toBe(true);
    const rootArtifact = graph.nodes.get(root.documentId)!.artifact;
    const libraryArtifact = graph.nodes.get(library.documentId)!.artifact;
    const compiled = compileDslDocument(root.normalizedSource, {
      stagedRootScalarReferenceRoles: true,
      preparsed: rootArtifact.parsed, sourceRevision: root.sourceRevision,
      assignedStatementIds: rootArtifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const { evaluation, eligible, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null, stagedAuthoredMembers: true });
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
    const outId = compilerStatementId(libraryArtifact, library.normalizedSource, "line Out");
    const privateId = compilerStatementId(libraryArtifact, library.normalizedSource, "line Private");
    const lineAt = (y: number) => {
      const rows = [...evaluation.computedGeometry.values()].filter(geometry =>
        geometry.kind === "line" && geometry.start.x === 0 && geometry.end.x === 20 &&
        geometry.start.y === y && geometry.end.y === y
      );
      expect(rows, `physical line at Y=${y}`).toHaveLength(1);
      return rows[0]!.elementId;
    };
    for (const [path, y, declaration] of [
      ["Root.Out", 0, "instance Root = lib::M(y: 0)"],
      ["G1::I.Out", 20, "instance I = lib::M(y: 20)"],
      ["G2::I.Out", 40, "instance I = lib::M(y: 40)"]
    ] as const) {
      const id = lineAt(y);
      const instanceId = compilerStatementId(rootArtifact, root.normalizedSource, declaration);
      const candidate = select(id, true);
      expect(candidate?.identity, path).toEqual({
        runtimeElementId: id, sourceStatementId: outId, sourceDocumentId: library.documentId,
        instancePath: [instanceId]
      });
      const sameDrawableBrowse = browse.find(row => row.elementId === id);
      expect(sameDrawableBrowse, path).toBeDefined();
      expect(candidate?.options, path).toEqual(sameDrawableBrowse!.options);
      const leaves = canvasReferenceCopyLeavesForCandidate(candidate, true);
      const spelling = leaves.map(leaf => leaf.sourceText);
      expect(spelling, path).toEqual(expect.arrayContaining([
        path, `${path}#start`, `${path}#end`, `${path}#length`, `${path}#start#x`
      ]));
      expect(spelling.every(ref => ref === path || ref.startsWith(`${path}#`))).toBe(true);
      expect(new Set(leaves.map(leaf => leaf.key)).size).toBe(leaves.length);
    }
    for (const y of [5, 25, 45]) {
      const id = lineAt(y);
      expect(origins.get(id)?.sourceStatementId).toBe(privateId);
      expect(eligible.has(id)).toBe(true);
      expect(select(id, true)).toBeNull();
    }
    for (const [declaration, mode] of [
      ["instance Hidden", "hidden"],
      ["instance Disabled", "disabled"]
    ] as const) {
      const instanceId = compilerStatementId(rootArtifact, root.normalizedSource, declaration);
      const pair = [...origins.entries()].find(([, origin]) =>
        origin.sourceStatementId === outId && origin.instancePath.at(-1) === instanceId);
      expect(pair, mode).toBeDefined();
      const id = pair![0];
      expect(eligible.has(id), mode).toBe(false);
      if (mode === "hidden") {
        expect(evaluation.computedGeometry.has(id)).toBe(true);
        expect(evaluation.effectiveVisibleElementIds?.has(id)).toBe(true);
      } else expect(evaluation.computedGeometry.has(id)).toBe(false);
      expect(select(id, true), mode).toBeNull();
      if(mode==="disabled") expect(referencePickCandidateForSelectedElement({
        compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: new Set([id]), stagedAuthoredMembers: true
      }), mode).toBeNull();
    }
  });
});

describe("#1797 generated Canvas reference leaves", () => {
  it.each([0, 29])("#2102 publishes at most one root lookup per template for range 0..%i", max => {
    const compiled = compile([
      "nui 1",
      "namespace Front {",
      `  for i in range(min: 0, max: ${max}, step: 1) {`,
      "    line Seam = segment(start: (i, 0), end: (i, 10))",
      "    point Mark = coordinate(x: i, y: 20)", "  }", "}",
      "point Control = coordinate(x: -2, y: 20)"
    ].join("\n"), true);
    const { elements, evaluation } = setup(compiled);
    const seam = elements.find(element => element.name === "Seam")!;
    const mark = elements.find(element => element.name === "Mark")!;
    const eligible = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    expect(eligible.size).toBe(2 * (max + 1));
    const resolve = vi.spyOn(language, "indexedForGroupTemplateDeclarationsAt");
    try {
      const roots = generatedCanvasReferenceRoots(compiled);
      expect([...roots.keys()]).toEqual([seam.id, mark.id]);
      expect(resolve.mock.calls.map(call => call[3]).sort()).toEqual(["Front::Mark", "Front::Seam"]);
      for (const [id, proof] of eligible) {
        const geometry = evaluation.computedGeometry.get(id);
        const x = geometry?.kind === "line" ? geometry.start.x : geometry?.kind === "point" ? geometry.x : undefined;
        const name = proof.templateElementId === seam.id ? "Seam" : "Mark";
        expect(x).toBeTypeOf("number");
        expect(generatedCanvasReferenceName(roots, proof, geometry)).toBe(`Front::${name}[${x}]`);
      }
      expect(resolve).toHaveBeenCalledTimes(2);
    } finally {
      resolve.mockRestore();
    }
    for (const template of [seam, mark]) {
      const last = [...eligible.values()].find(proof => proof.templateElementId === template.id && proof.ordinal === max)!;
      const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
        compiled, evaluation, selectedElementId: last.generatedElementId, eligibleOccurrences: eligible, stagedAuthoredMembers: true
      });
      expect(canvasReferenceCopyLeavesForCandidate(candidate, true).map(leaf => leaf.sourceText))
        .toContain(`Front::${template.name}[${max}]`);
    }
  });

  it("#2102 does not give a shadowed generated template the ordinary drawable's name", () => {
    const compiled = compile([
      "nui 1", "point Mark = coordinate(x: 100, y: 100)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: i, y: 20)", "}"
    ].join("\n"), true);
    const { elements, evaluation } = setup(compiled);
    const eligible = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    expect(eligible.size).toBe(2);
    const roots = generatedCanvasReferenceRoots(compiled);
    expect(roots.size).toBe(0);
    for (const [id, proof] of eligible) {
      expect(generatedCanvasReferenceName(roots, proof, evaluation.computedGeometry.get(id))).toBeUndefined();
      expect(referencePickCandidateForSelectedGeneratedOccurrence({
        compiled, evaluation, selectedElementId: id, eligibleOccurrences: eligible, stagedAuthoredMembers: true
      })).toBeNull();
    }
  });

  it("copies the physically located middle occurrence with Browse-compatible canonical leaves", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 10, max: 30, step: 10) {",
      "  line Mark = segment(start: (i, 0), end: (i, 10))",
      "}"
    ].join("\n"), true);
    const { evaluation, select, elements } = setup(compiled);
    const match = [...evaluation.computedGeometry.values()].filter(shape =>
      shape.kind === "line" && shape.start.x === 20 && shape.end.x === 20 &&
      shape.start.y === 0 && shape.end.y === 10);
    expect(match).toHaveLength(1);
    const id = match[0]!.elementId;
    const browse = referencePickCandidates({ compiled, evaluation, target: null, stagedAuthoredMembers: true }).find(candidate => candidate.elementId === id);
    expect(browse?.options.some(option => option.reference.occurrenceIndex === 1)).toBe(true);
    expect(canvasReferenceCopyLeavesForCandidate(select(id, true), true)).toEqual([]);
    const eligibleOccurrences = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
      compiled, evaluation, selectedElementId: id, eligibleOccurrences, stagedAuthoredMembers: true
    });
    expect(candidate?.options).toEqual(browse?.options);
    expect(candidate?.identity.generated?.ordinal).toBe(1);
    const leaves = canvasReferenceCopyLeavesForCandidate(candidate, true);
    expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Mark[1]", "Mark[1]#start", "Mark[1]#length", "Mark[1]#start#x"
    ]));
  });
  it("copies generated points and curves without guessing geometry names or reindexing nested rows", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)", "  }",
      "  curve C = bezier(start: (i * 10, 30), end: (i * 10, 40), startAngle: 90, startLength: 3, endAngle: 270, endLength: 3)",
      "}", "line First = segment(start: P[0], end: (0, 0))",
      "line Last = segment(start: P[3], end: (0, 0))"
    ].join("\n"), true);
    const { elements, evaluation } = setup(compiled);
    const eligibleOccurrences = indexGeneratedCanvasSelection({ elements, evaluation, frame: {} });
    const leavesFor = (match: (shape: ComputedGeometry) => boolean) => {
      const shapes = [...evaluation.computedGeometry.values()].filter(match);
      expect(shapes).toHaveLength(1);
      const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
        compiled, evaluation, selectedElementId: shapes[0]!.elementId, eligibleOccurrences, stagedAuthoredMembers: true
      });
      expect(candidate).not.toBeNull();
      return canvasReferenceCopyLeavesForCandidate(candidate, true).map(leaf => leaf.sourceText);
    };
    const xs = [0, 1, 10, 11];
    for (const [ordinal, x] of xs.entries()) {
      expect(leavesFor(shape => shape.kind === "point" && shape.x === x && shape.y === 5))
        .toEqual(expect.arrayContaining([`P[${ordinal}]`, `P[${ordinal}]#x`, `P[${ordinal}]#y`]));
    }
    expect(leavesFor(shape => shape.kind === "bezierCurve" && shape.segments[0]?.start.x === 10))
      .toEqual(expect.arrayContaining(["C[1]", "C[1]#start", "C[1]#end"]));
  });

});

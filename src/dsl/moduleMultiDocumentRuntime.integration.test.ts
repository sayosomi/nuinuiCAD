import { effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import { createElement } from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { OutputPreviewApp } from "../vscode/OutputPreviewApp";
import { vscodeMultiDocumentGraphSnapshot } from "../vscode/multiDocumentGraphTransport";
import type { VscodeToExtensionMessage } from "../vscode/protocol";
import { createRustStdioParityClient, evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { evaluationPayloadToResult, type EvaluationPayload } from "../geometry/evaluationPayload";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { projectCanvasFills } from "../components/canvasFillPresentation";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { loadFreshNuiDocumentSnapshot } from "../../mcp-server/src/documentSnapshot";
import { evaluateNuiDocument } from "../../mcp-server/src/documentEvaluation";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { analyzeDslLintDiagnostics, compileDslDocument, moduleParameterScalarBindingIdFor, moduleScalarBindingIdFor, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { applyLineSplices, buildModuleModelPatch, compileFormalOutputFor, compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { parseDsl } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { buildOutputPlan, evaluateOutputPlan, PX_TO_MM, type OutputPlan } from "../output/outputCore";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { renderCanvasGeometryFixture as renderCanvasGeometry } from "../../test/canvasRendererFixture";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  analyzeMultiDocumentSource,
  buildMultiDocumentImportGraph,
  buildMultiDocumentSemanticOccurrenceIndex,
  projectMultiDocumentModuleSemanticDocumentView,
  queryMultiDocumentDefinition,
  SavedDocumentArtifactCache,
  type MultiDocumentSavedSourceLoader,
  type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";
import {
  documentIdFromHost,
  savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import { createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import { sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import { queryDslCanvasSourceDefinitionQualified } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget, queryDslSourceValueStepIntent } from "@nuinuicad/nui-language";
import { referencePickAuthoredText } from "../vscode/referencePickProtocol";
import { parseDslAuthoredGeometryOperandReference, parseDslReferenceToken } from "@nuinuicad/nui-language";
import { referencePickCandidates } from "../model/referencePickCandidates";
import {
  canvasLayerVisibleElementIds,
  projectCanvasLayerPresentation
} from "../model/canvasLayerPresentation";
import {
  confirmVscodeReferencePickCanvasSession, referencePickHoverForCanvasOption,
  selectVscodeReferencePickCanvasDraft, startVscodeReferencePickCanvasSession
} from "../vscode/referencePickCanvasSession";
import { planVscodeReferencePickSourceEdit } from "../vscode/referencePickSourceEdit";
import { referencePickTargetProofFor } from "../vscode/referencePickProtocol";
import {
  canvasRuntimePresentationFor,
  projectVscodeMultiDocumentCanvasRuntime,
  serializeSourceEditingDocument
} from "../vscode/multiDocumentRuntimeTransport";

import numericOptionsRoot from "../../test/fixtures/issue-1831/main.nui?raw";
import numericOptionsLibrary from "../../test/fixtures/issue-1831/library.nui?raw";

import exampleLibrary from "../../test/fixtures/issue-1760/library.nui?raw";
import exampleImporter from "../../test/fixtures/issue-1760/importer.nui?raw";
import exampleFacade from "../../test/fixtures/issue-1760/facade.nui?raw";
import generatedInput from "../../test/fixtures/issue-1760/generated-input.nui?raw";

// Preserve the historical fixture; only the point-axis reads change roles.

const rootSource = (id: string, normalizedSource: string): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost(id),
  normalizedSource,
  sourceRevision: 1
});

const savedSource = (id: string, fingerprint: string, normalizedSource: string): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint),
  normalizedSource
});

const loaderFrom = (entries: ReadonlyMap<string, DependencySavedSourceSnapshot>): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, validatedRelativePath): Promise<SavedDependencyLoadResult> {
    const snapshot = entries.get(`${importerDocumentId}|${validatedRelativePath}`);
    return snapshot ? { status: "loaded", snapshot } : { status: "failed", reason: "missing" };
  }
});

const compileImported = async (
  root: RootCurrentSourceSnapshot,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot>,
  cache?: SavedDocumentArtifactCache,
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>,
  stagedRootScalarReferenceRoles?: true
) => {
  const graph = await buildMultiDocumentImportGraph({
    root,
    stagedAuthoredEndpoint: stagedRootScalarReferenceRoles,
    ...(cache ? { cache } : {}),
    ...(rootStatementIdByStatementIndex ? { rootStatementIdByStatementIndex } : {}),
    loader: loaderFrom(dependencies),
    declarationContributors: [moduleDeclarationContributor]
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
  const context = createModuleRuntimeContext(graph, semantics);
  const rootNode = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(root.normalizedSource, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context,
    stagedRootScalarReferenceRoles
  });
  return { graph, semantics, context, compiled };
};

const evaluateCompiled = (compiled: ReturnType<typeof compileDslDocument>) => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    throw new Error("expected a compiled document");
  }
  return evaluateElements(
    compiled.document.elements,
    buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    })
  );
};

const exactRustProcessFor2392 = () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("#2392 needs the real Rust stdio snapshot");
  return new RustEvaluationProcess(binary);
};

const evaluateCompiledWithRust = (compiled: ReturnType<typeof compileDslDocument>) => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    throw new Error("expected a compiled document");
  }
  return evaluationPayloadToResult(evaluateWithRustOptions(
    process.cwd(),
    compiled.document.elements,
    buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    })
  ));
};

it("#3033 shares authored input provenance across a saved Module and distinct lexical owners", async () => {
  const root = rootSource("file:///input-provenance/root.nui", [
    "nui 1", 'import "./lib.nui" as lib',
    "const Size:number=9", "const Supplied:number=5", "instance A=lib::Pattern()", "instance B=lib::Pattern(Width:Supplied)",
    "namespace Origin {", " const Size:number=3",
    ' text Result=label(text:sourceName(Result#input#size) ?? "none",anchor:(0,0),size:Size)',
    "}", "namespace Other {", " const Different:number=4",
    ' text Result=label(text:sourceName(Result#input#size) ?? "none",anchor:(0,0),size:Different)', "}",
    'text Public=label(text:sourceName(Public#input#size) ?? "none",anchor:(0,0),size:A.Visible)'
  ].join("\n"));
  const library = savedSource("file:///input-provenance/lib.nui", "input-provenance", [
    "nui 1", "const Default:number=2", "export module Pattern(Width:number=Default) {",
    ' text Note=label(text:sourceName(Note#input#size) ?? "none",anchor:(0,0),size:Width)',
    " const Private:number=Width", " export { Visible:Private }", "}"
  ].join("\n"));
  const {compiled} = await compileImported(root, new Map([[root.documentId+"|./lib.nui",library]]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].flatMap(row=>row.kind==="text"?[`${row.text}:${row.fontSize}`]:[]).sort())
      .toEqual(["Default:2","Different:4","Size:3","Supplied:5","Visible:2"]);
  }
});

it.each([false,true])("does not evaluate geometry-value intervals of an inactive saved Module (active=%s)",async active=>{
  const libraryText=["nui 1","export module Piece(guide: path) {","namespace Five {","namespace Deep {",
    "line L=segment(start:(0,0),end:(100,0))",
    "extract E(source:L,parts:[Part:guide#start..guide#end])","}","}","}"].join("\n");
  const root=rootSource("file:///inactive-extract/root.nui",["nui 1",'import "./lib.nui" as Lib',
    "line Good=segment(start:(20,0),end:(70,0))","line Bad=segment(start:(20,20),end:(70,20))",
    "instance Keep=Lib::Piece(guide:Good)",`if (${active}) {`,"instance Conditional=Lib::Piece(guide:Bad)","}"].join("\n"));
  const library=savedSource("file:///inactive-extract/lib.nui","sealed",libraryText);
  const {compiled}=await compileImported(root,new Map([[root.documentId+"|./lib.nui",library]]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const result of [evaluateCompiled(compiled),evaluateCompiledWithRust(compiled)]){
    expect([...result.computedGeometry.values()].filter(row=>row.name==="Part")).toHaveLength(1);
    if(active)expect(result.geometryValueErrors?.some(error=>error.extract)).toBe(true);
    else {expect(result.errors).toEqual([]);expect(result.geometryValueErrors).toEqual([]);}
  }
});

it("#2389 evaluates imported extract endpoint intervals through the saved graph", async () => {
  const libraryText = [
    "nui 1", "export module Piece(guide: path) {",
    "  line L = segment(start: (0, 0), end: (100, 0))",
    "  extract E(source: L, parts: [lower: start..guide#start, middle: guide#start..guide#end, upper: guide#end..end])",
    "}"
  ].join("\n");
  const root = rootSource("file:///issue-2389/main.nui", [
    "nui 1", 'import "./library.nui" as Lib',
    "line Guide = segment(start: (20, 0), end: (70, 0))",
    "instance A = Lib::Piece(guide: Guide)"
  ].join("\n"));
  const library = savedSource("file:///issue-2389/library.nui", "2389-library", libraryText);
  const { graph, compiled } = await compileImported(root, new Map([[root.documentId + "|./library.nui", library]]), undefined, undefined, true);
  expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
  expect(compiled.diagnostics).toEqual([]);
  for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const parts = [...result.computedGeometry.values()].filter(row => row.kind === "joinedPath");
    expect(parts).toHaveLength(3);
    expect(new Set(parts.map(row => row.elementId)).size).toBe(3);
    for (const [name, start, end] of [["lower", 0, 20], ["middle", 20, 70], ["upper", 70, 100]] as const) {
      const row = parts.find(value => value.name?.split("::").at(-1) === name);
      expect(row).toMatchObject({ start: { x: start, y: 0 }, end: { x: end, y: 0 }, length: end - start });
      expect(row?.elementId).not.toBe(compiled.document?.elements.find(el => el.name === "Guide")?.id);
    }
  }
});

it("#2320 preserves authored geometry selectors in graph-bound collection conditions", async () => {
  const libraryText = `nui 1
export module Pick(width: number) {
  point Near = coordinate(x: 5, y: 0)
  point Far = coordinate(x: 20, y: 0)
  line Probe = segment(start: (0, 0), end: (width, 0))
  const Chosen: point[] = if (width > 0) { if (Probe#length > 8) { [Far] } else { [Near] } } else { [Near] }
  point Result = offset(from: Chosen[0], dx: 1, dy: 2)
  export { Result: Result }
}`;
  const root = rootSource("file:///issue-2320/main.nui", `nui 1
import "./library.nui" as Lib
instance Short = Lib::Pick(width: 5)
instance Long = Lib::Pick(width: 12)
point First = offset(from: Short.Result, dx: 0, dy: 0)
point Second = offset(from: Long.Result, dx: 0, dy: 0)
line Span = segment(start: First, end: Second)
const SpanList: line[] = [Span]
const selected: line = SpanList[0]
point LengthRead = coordinate(x: selected#length, y: selected#end#x)`);
  const dependencies = (text: string) => new Map([[`${root.documentId}|./library.nui`,
    savedSource("file:///issue-2320/library.nui", text === libraryText ? "authored" : "retired", text)]]);
  const { graph, compiled } = await compileImported(root, dependencies(libraryText), undefined, undefined, true);
  expect(graph.valid).toBe(true);
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(result.errors).toEqual([]);
    for (const [name, x] of [["First", 6], ["Second", 21]] as const) {
      const point = compiled.document?.elements.find(element => element.name === name);
      expect(result.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x, y: 2 });
    }
    const measure = compiled.document?.elements.find(element => element.name === "LengthRead");
    expect(result.computedGeometry.get(measure!.id)).toMatchObject({ kind: "point", x: 15, y: 21 });
  }
  const old = await compileImported(root, dependencies(libraryText.replace("Probe#length", "Probe.length")), undefined, undefined, true);
  expect(old.compiled.document).toBeNull();
  for (const invalid of ["selected.length", "SpanList#length", "selected#radius"]) {
    const source = { ...root, normalizedSource: root.normalizedSource.replace("selected#length", invalid) };
    const rejected = await compileImported(source, dependencies(libraryText), undefined, undefined, true);
    expect(rejected.compiled.document, invalid).toBeNull();
  }
});

it.each(["plain", "annotated"])("#1831 %s local and saved imported Source have fixed runtime values", async mode => {
  // Independent control removes only the known fixture suffixes, never by invoking production lowering.
  const fixture = (raw: string) => mode === "annotated" ? raw : raw.replaceAll(
    /\((?:step: 0\.1, min: 0, max: 10|step: (?:0\.05|0\.1|0\.5|1|2|5))\)/g, ""
  );
  const source = rootSource("file:///issue-1831/main.nui", fixture(numericOptionsRoot));
  const library = savedSource("file:///issue-1831/library.nui", "1831-library-v1", fixture(numericOptionsLibrary));
  const { graph, compiled } = await compileImported(source, new Map([[`${source.documentId}|./library.nui`, library]]), undefined, undefined, true);
  expect(graph.valid, JSON.stringify({ graph: graph.diagnostics, compile: compiled.diagnostics, syntax: [...graph.nodes].map(([id, n]) => [id, n.artifact.parsed.diagnostics]) })).toBe(true);
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document?.layouts[0]).toMatchObject({ scale: 2.4, placements: [{ at: { x: 7, y: 8 }, scale: 3.2 }] });
  expect(compiled.document?.modifiers).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "S", widthPx: 1.5, fillOpacity: 0.5 }),
    expect.objectContaining({ name: "ViaConst", widthPx: 1.25, fillOpacity: 0.25 })
  ]));
  expect(compiled.document?.printOutputs[0]?.overlap).toBe(19);
  expect(compiled.document?.svgOutputs[0]?.margin).toBe(18);
  expect(JSON.stringify(compiled.document?.elements.filter(element => element.type !== "text"))).not.toMatch(/\((?:step|min|max):/);
  const directLibrary = compileFreshCanonicalText(fixture(numericOptionsLibrary), true).currentCompiled;
  expect(directLibrary.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  for (const result of [evaluateCompiled(directLibrary), evaluateCompiledWithRust(directLibrary)]) {
    expect(result.errors).toEqual([]);
    const edge = directLibrary.document!.elements.find(element => element.name === "AB")!;
    expect(result.computedGeometry.get(edge.id)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 60, y: 0 } });
  }
  expect(compiled.document!.elements.some(element => element.name === "Origin" || element.name === "Sample")).toBe(false);
  const bindingId = (name: string) => compiled.bindingAnalysis!.catalog.bindings.find(binding => binding.name === name)!.id;
  for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(result.errors).toEqual([]);
    for (const [name, x, y] of [["P", 3.3, -5], ["Left", 89, 0]] as const) {
      const elementId = compiled.document!.elements.find(element => element.name === name)!.id;
      expect(result.computedGeometry.get(elementId)).toMatchObject({ kind: "point", x, y });
    }
    const label = compiled.document!.elements.find(element => element.name === "ValueLabel")!;
    expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "n=7" });
    const generatedRows = result.forGroupGeneratedRows;
    if (!generatedRows) throw new Error("Expected generated carry rows from the evaluator");
    const marks = generatedRows.filter(row => row.elementName.includes("CarryMark"));
    expect(marks.map(row => result.computedGeometry.get(row.generatedElementId)).map(g => g?.kind === "point" ? [g.x, g.y] : null))
      .toEqual([[0, 0], [1, 1], [2, 2]]);
    for (const [name, value] of [["N", 5], ["V", 17], ["RecordWidth", 30], ["Selected", 9]] as const) {
      expect(result.computedScalarBindings?.get(bindingId(name)), JSON.stringify(result.computedScalarBindings?.get(bindingId(name)))).toMatchObject({ status: "ok", value: { kind: "number", value } });
    }
    expect([...result.computedGeometry.values()].flatMap(geometry =>
      geometry.kind === "line" && geometry.start.y === 0 && geometry.end.y === 0 && geometry.start.x === 100
        ? [geometry.end.x - geometry.start.x] : []
    ).sort((a, b) => a - b)).toEqual([45, 60, 80]);
  }
}, 125_000);

describe("M2 imported materialized path recipe scopes", () => {
  it.each([
    ["extract", true], ["extract", false], ["transformCopy", true], ["transformCopy", false]
  ] as const)("%s / angle before source %s", async (kind, angleBefore) => {
    const source = "line L = segment(start: (0, 0), end: (20, 0))";
    const copy = kind === "extract"
      ? "extract C(source: L, parts: [copy: start..end])"
      : "transformCopy C(startPoint: (0, 0), parts: [copy: L])";
    const angle = "const angle: number = -45";
    const move = "move C.copy(from: (0, 0), to: (0, 0), angleDeg: angle)";
    const body = angleBefore ? [angle, source, copy, move] : [source, copy, angle, move];
    const library = savedSource("issue-1701-library", "sha256:issue-1701-library", [
      "nui 1", "export module Shape() {", ...body.map(row => `  ${row}`), "}"
    ].join("\n"));
    const root = rootSource("issue-1701-root", [
      "nui 1", 'import "./shape.nui" as lib', "instance First = lib::Shape()", "instance Second = lib::Shape()"
    ].join("\n"));
    const { graph, compiled } = await compileImported(root, new Map([[`${root.documentId}|./shape.nui`, library]]), undefined, undefined, true);
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const savedLibrary = compileFreshCanonicalText(library.normalizedSource, true);
    expect(savedLibrary.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(analyzeDslLintDiagnostics(savedLibrary.currentCompiled)
      .filter(diagnostic => diagnostic.code === "unused-typed-declaration")).toEqual([]);
    for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      for (const name of ["L", "copy"]) {
        const elements = compiled.document!.elements.filter(element => element.name === name);
        expect(new Set(elements.map(element => element.id)).size).toBe(2);
        for (const element of elements) {
          const geometry = evaluation.computedGeometry.get(element.id);
          if (!geometry || !("end" in geometry)) throw new Error(`Missing path ${element.id}`);
          expect(geometry.end?.x).toBeCloseTo(name === "L" ? 20 : 14.1421356237, 8);
          expect(geometry.end?.y).toBeCloseTo(name === "L" ? 0 : -14.1421356237, 8);
        }
      }
    }
  }, 20_000);
});

const issue1702Library = savedSource("issue-1702-copy2-library", "sha256:issue-1702-copy2-library", `nui 1\nexport module Copy2() {\n  point Origin = coordinate(x: 0, y: 0)\n  line Source = segment(start: (0, 0), end: (10, 0))\n  layer Helper\n  transformCopy Copy in Helper(startPoint: Origin, parts: [transformed: Source])\n  path copy2 = from(source: Copy.transformed)\n  export { copy2: copy2 }\n}`);

const issue1702Root = (copy2Target: string) => rootSource("issue-1702-copy2-root", `nui 1\nimport "./copy2_lib.nui" as lib\nnamespace body_front {\n  line unrelated = segment(start: (30, 30), end: (40, 30))\n  namespace seam {\n    line upper = segment(start: (5, -10), end: (5, 10))\n    instance corner = lib::Copy2()\n    edge [\n      ${copy2Target},\n      upper#start\n    ](index: 0)\n  }\n}`);

const issue1702ShadowRoot = (copy2Target: string) => rootSource("issue-1702-shadow-root", `nui 1\nimport "./copy2_lib.nui" as lib\ninstance corner = lib::Copy2()\nnamespace body_front {\n  line unrelated = segment(start: (30, 30), end: (40, 30))\n  namespace seam {\n    line upper = segment(start: (5, -10), end: (5, 10))\n    instance corner = lib::Copy2()\n    edge [\n      ${copy2Target},\n      upper#start\n    ](index: 0)\n  }\n}\nnamespace other {\n  instance corner = lib::Copy2()\n}`);

const compileIssue1702Edge = async (copy2Target: string) => {
  const root = issue1702Root(copy2Target);
  const imported = await compileImported(root, new Map([[
    `${root.documentId}|./copy2_lib.nui`,
    issue1702Library
  ]]), undefined, undefined, true);
  return { root, ...imported };
};

const compileIssue1702ShadowEdge = async (copy2Target: string) => {
  const root = issue1702ShadowRoot(copy2Target);
  const imported = await compileImported(root, new Map([[
    `${root.documentId}|./copy2_lib.nui`,
    issue1702Library
  ]]), undefined, undefined, true);
  return { root, ...imported };
};

const issue1702TargetOwner = (
  compiled: ReturnType<typeof compileDslDocument>,
  libraryDocumentId: typeof issue1702Library.documentId,
  selector: string
) => {
  const reference = parseDslAuthoredGeometryOperandReference(selector);
  const exportedMember = reference?.postfix?.[0];
  if (!reference || exportedMember?.kind !== "member" || reference.property !== "end") {
    throw new Error(`expected a qualified endpoint selector: ${selector}`);
  }
  const edgeStatementIndex = compiled.statements.findIndex(statement =>
    statement.kind === "transformation" && statement.construction === "edge"
  );
  if (!compiled.sourceLexicalNamespace || !compiled.moduleSemanticAnalysis || !compiled.moduleMaterialization ||
      !compiled.moduleRuntimeContext || !compiled.statementMap || edgeStatementIndex < 0) {
    throw new Error("expected lexical, semantic, runtime, and materialization products for the edge target");
  }
  const instanceLookup = resolveSourceLexicalPath(
    compiled.sourceLexicalNamespace,
    edgeStatementIndex,
    reference.path, { authoredRolePath: true }
  );
  expect(instanceLookup.kind).toBe("resolved");
  if (instanceLookup.kind !== "resolved" || instanceLookup.declaration.kind !== "moduleInstance") {
    throw new Error(`expected a resolved Module instance path for ${selector}`);
  }
  const instance = compiled.moduleSemanticAnalysis.instancesByStatementId.get(instanceLookup.declaration.statementId);
  if (!instance?.callee || instance.calleeResolution !== "resolved") {
    throw new Error(`expected a resolved Module callee for ${selector}`);
  }
  const definition = (instance.callee.definitionIdentity
    ? compiled.moduleRuntimeContext.definitionFor(instance.callee.definitionIdentity)
    : null) ?? instance.callee.definition;
  if (!definition) throw new Error(`expected the exact Module definition identity for ${selector}`);
  const exportName = exportedMember.name;
  const exported = definition.exports.find(candidate => candidate.kind === "geometry" && candidate.name === exportName);
  if (!exported || exported.kind !== "geometry") throw new Error(`expected a public geometry export ${exportName}`);
  const entry = compiled.moduleMaterialization.executionStatements.find(candidate =>
    candidate.origin?.kind === "moduleBody" &&
    candidate.origin.sourceDocumentId === libraryDocumentId &&
    candidate.sourceStatementId === exported.exportedStatementId &&
    candidate.sourceStatementIndex === exported.exportedStatementIndex &&
    candidate.instancePath.length === 1 &&
    candidate.instancePath[0] === instance.statementId
  );
  if (!entry) throw new Error(`expected materialized export ${exportName} for the resolved Module instance`);
  const owner = sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap }, entry.runtimeElementId);
  expect(owner).toMatchObject({
    runtimeElementId: entry.runtimeElementId,
    kind: "moduleBody",
    sourceStatementId: entry.sourceStatementId,
    sourceStatementIndex: exported.exportedStatementIndex,
    sourceDocumentId: libraryDocumentId,
    sourceIdentity: { documentId: libraryDocumentId, localIdentity: exported.exportedStatementId },
    origin: {
      kind: "moduleBody",
      instancePath: [instance.statementId],
      sourceDocumentId: libraryDocumentId,
      moduleDefinitionIdentity: definition.identity
    }
  });
  expect(owner?.sourceStatementId).toBe(entry.sourceStatementId);

  const sourceRecipe = compiled.document?.transformationRecipes?.find(recipe =>
    recipe.sourceStatementIndex === edgeStatementIndex && recipe.construction === "edge"
  );
  const runtimeRecipe = compiled.runtimeTransformationRecipes?.find(recipe =>
    recipe.sourceStatementIndex === edgeStatementIndex && recipe.construction === "edge"
  );
  expect(sourceRecipe?.targets.map(target => target.ownerId)).toContain(entry.sourceStatementId);
  expect(runtimeRecipe?.targets.map(target => target.ownerId)).toContain(entry.runtimeElementId);
  return { instance, definition, exported, entry, owner, sourceRecipe, runtimeRecipe };
};

const assertIssue1702Geometry = (
  compiled: ReturnType<typeof compileDslDocument>,
  evaluation: ReturnType<typeof evaluateCompiled>
) => {
  expect(evaluation.errors).toEqual([]);
  expect(evaluation.geometryValueErrors).toEqual([]);
  const copy2 = compiled.moduleMaterialization?.executionStatements.find(entry =>
    entry.origin?.kind === "moduleBody" &&
    entry.origin.sourceDocumentId === issue1702Library.documentId &&
    entry.statement.name === "copy2"
  );
  const upperStatementIndex = compiled.statements.findIndex(statement =>
    statement.kind === "element" && statement.name === "upper"
  );
  const unrelatedStatementIndex = compiled.statements.findIndex(statement =>
    statement.kind === "element" && statement.name === "unrelated"
  );
  const upper = compiled.sourceElementsByStatementIndex.get(upperStatementIndex);
  const unrelated = compiled.sourceElementsByStatementIndex.get(unrelatedStatementIndex);
  expect(copy2).toBeDefined();
  expect(upper).toBeDefined();
  expect(unrelated).toBeDefined();
  expect(copy2 && evaluation.computedGeometry.get(copy2.runtimeElementId)).toMatchObject({
    start: { x: 0, y: 0 },
    end: { x: 5, y: 0 }
  });
  expect(upper && evaluation.computedGeometry.get(upper.id)).toMatchObject({
    kind: "line",
    start: { x: 5, y: 0 },
    end: { x: 5, y: 10 }
  });
  expect(unrelated && evaluation.computedGeometry.get(unrelated.id)).toMatchObject({
    kind: "line",
    start: { x: 30, y: 30 },
    end: { x: 40, y: 30 }
  });
};

beforeAll(() => {
  execFileSync(
    "cargo",
    ["build", "--quiet", "--manifest-path", `${process.cwd()}/rust-evaluator/Cargo.toml`, "--example", "evaluate_fixture"],
    { cwd: process.cwd(), stdio: "inherit", timeout: 120_000 }
  );
}, 125_000);

  it.each(["bare", "group", "saved", "scaled", "colliding", "uninstantiated"] as const)(
    "#2396 resolves nested public edge owners and their prefixes: %s",
    async mode => {
      const scaled = mode === "scaled" || mode === "colliding";
      const fromSaved = mode === "saved" || scaled;
      const childLength = scaled ? 20 : 10;
      const peerLength = fromSaved ? 13 : 10;
      const child = [
        "module Child() {", "  line Side = segment(start: (0,0), end: (10,0))",
        ...(scaled ? ["  move Side(from: (0,0), to: (0,0), scale: 2)"] : []),
        "  export { side: Side }", "}"
      ].join("\n");
      const call = fromSaved ? "parts::Child" : "Child";
      const selected = mode === "group" ? "Deep::child" : "child";
      const program = [
        "nui 1", ...(fromSaved ? ['import "./child.nui" as parts', 'import "./decoy.nui" as other'] : [child]),
        "module Outer(x: number) {",
        ...(mode === "group" ? ["  namespace Deep {", `    instance child = ${call}()`, "  }"] : [`  instance child = ${call}()`]),
        `  instance peer = ${fromSaved ? "other::Child" : call}()`,
        "  line Boundary = segment(start: (x,-10), end: (x,10))",
        `  const Before: number = ${selected}.side#length`,
        `  edge [${selected}.side#end, Boundary#start](index: 0)`,
        `  const After: number = ${selected}.side#length`,
        "  const PeerLength: number = peer.side#length",
        "  point PeerRead = coordinate(x: PeerLength, y: 0)",
        "  point Mark = coordinate(x: Before, y: After)",
        "  export { boundary: Boundary }", "}",
        ...(mode === "uninstantiated" ? [] : [
          "namespace Result {", "  instance one = Outer(x: 5)", "  instance two = Outer(x: 8)", "}",
          "group ResultGeometry = Result::*", "layout L {", "  place ResultGeometry(at: (0,0))", "}", "svg S(layout:L,layers:[default],margin:0)"
        ])
      ].join("\n");
      const main = rootSource("file:///edge-2396/main.nui", program);
      const library = savedSource("file:///edge-2396/child.nui", "edge-child", "nui 1\n" + (mode === "colliding" ? [0,1,2,3,4].map(n => `const Pad${n}: number = ${n}\n`).join("") : "") + "export " + child);
      const decoy = savedSource("file:///edge-2396/decoy.nui", "edge-decoy", [
        "nui 1", "export module Child() {", "  line Side = segment(start: (0,0), end: (13,0))",
        "  export { side: Side }", "}"
      ].join("\n"));
      const compiled = fromSaved
        ? (await compileImported(main, new Map([[main.documentId + "|./child.nui", library], [main.documentId + "|./decoy.nui", decoy]]), undefined, undefined, true)).compiled
        : compileDslDocument(program, { stagedRootScalarReferenceRoles: true });
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Missing exact nested edge document");
      if (mode === "uninstantiated") {
        expect(compiled.transformationRecipes?.map(recipe => recipe.construction)).toEqual(["edge"]);
        expect(compiled.runtimeTransformationRecipes).toEqual([]);
        return;
      }
      const elements = compiled.document.elements;
      const under = (name: string, parentGroupId: string) =>
        elements.find(element => element.name === name && element.parentGroupId === parentGroupId)!;
      const sides = [["one",5],["two",8]].map(([name, x]) => {
        const outer = elements.find(element => element.name === String(name) && !element.parentGroupId)!;
        const childParent = outer;
        return {
          outer, x: Number(x), side: under("Side", under("child", childParent.id).id),
          peer: under("Side", under("peer", outer.id).id), boundary: under("Boundary", outer.id), mark: under("Mark", outer.id), peerRead: under("PeerRead", outer.id)
        };
      });
      const recipes = compiled.runtimeTransformationRecipes!.filter(recipe => recipe.construction === "edge");
      expect(recipes.map(recipe => recipe.targets.map(t => [t.ownerId, t.endpointKey]))).toEqual(
        sides.map(({ side, boundary }) => [[side.id,"end"],[boundary.id,"start"]])
      );
      if (mode === "colliding") {
        const stages = compiled.runtimeTransformationRecipes!.filter(recipe => recipe.targets.some(t => t.ownerId === sides[0]!.side.id));
        expect(stages.map(recipe => [recipe.construction, recipe.stageName])).toEqual([
          ["move", "$prefix:8"], ["edge", "$prefix:8"]
        ]);
        expect(stages[0]!.id).not.toBe(stages[1]!.id);
      }
      if (fromSaved) for (const { side, boundary, peer } of sides) {
        expect(sourceOwnerForRuntimeElementId(compiled, side.id)?.sourceDocumentId).toBe(library.documentId);
        expect(sourceOwnerForRuntimeElementId(compiled, peer.id)?.sourceDocumentId).toBe(decoy.documentId);
        expect(sourceOwnerForRuntimeElementId(compiled, boundary.id)?.sourceDocumentId).toBe(main.documentId);
      }
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("#2396 requires the provisioned real Rust binary");
      const rust = new RustEvaluationProcess(binary);
      const out = mkdtempSync(join(tmpdir(), "nuinui-edge-2396-"));
      try {
        const evaluate = async (...[geometry, options]: Parameters<NonNullable<Parameters<typeof evaluateOutputPlan>[0]["evaluate"]>>) => {
          const prepared = prepareRustEvaluation(geometry, options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared, async input => await rust.request(input) as EvaluationPayload);
        };
        for (const evaluation of [evaluateCompiled(compiled), await evaluate(elements, buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
        }))]) {
          expect(evaluation.errors).toEqual([]);
          expect(evaluation.geometryValueErrors).toEqual([]);
          for (const { x, side, boundary, peer, mark, peerRead } of sides) {
            expect(evaluation.computedGeometry.get(side.id)).toMatchObject({ kind:"line", start:{x:0,y:0}, end:{x,y:0}, length:x });
            expect(evaluation.computedGeometry.get(boundary.id)).toMatchObject({ kind:"line", start:{x,y:0}, end:{x,y:10}, length:10 });
            expect(evaluation.computedGeometry.get(peer.id)).toMatchObject({ kind:"line", start:{x:0,y:0}, end:{x:peerLength,y:0}, length:peerLength });
            expect(evaluation.computedGeometry.get(peerRead.id)).toMatchObject({ kind:"point", x:peerLength, y:0 });
            expect(evaluation.computedGeometry.get(mark.id)).toMatchObject({ kind:"point", x:childLength, y:x });
          }
        }
        const plan = await evaluateOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluate });
        expect(plan.drawables.map(item => item.name)).toEqual(["Side","Side","Boundary","Side","Side","Boundary"]);
        const file = join(out, "edge.svg");
        expect(await rust.exportOutput({ path: file, payload: plan.rustPayload })).toEqual({ exported: true });
        const svg = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
        expect(svg.querySelector("parsererror")).toBeNull();
        const deltas = [...svg.querySelectorAll("path")].map(path => {
          const p = path.getAttribute("d")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
          expect(p).toHaveLength(4);
          return [Math.round((p[2]! - p[0]!) * 1000) / 1000, Math.round((p[3]! - p[1]!) * 1000) / 1000];
        });
        expect(deltas).toEqual([[5,0],[peerLength,0],[0,-10],[8,0],[peerLength,0],[0,-10]]);
      } finally {
        rust.dispose();
        rmSync(out, { recursive: true, force: true });
      }
    }
  );

  it.each(["private", "missing", "immutable", "parameter", "non-line", "invalid-endpoint", "ambiguous-slot"] as const)(
    "#2396 refuses a coupled edge when the child target is %s",
    form => {
      const selector = form === "parameter" ? "Alias#end" : form === "missing" ? "child.nope#end"
        : form === "private" ? "child.Secret#end" : form === "immutable" ? "child.fixed#end"
          : form === "invalid-endpoint" ? "child.side#length" : form === "ambiguous-slot" ? "child.side#end" : "child.point#end";
      const lines = [
        "nui 1", "module Child() {",
        "  line Secret = segment(start: (0,0), end: (10,0))",
        "  const Fixed: line = segment(start: (0,0), end: (10,0))",
        "  point P = coordinate(x: 2, y: 0)",
        ...(form === "ambiguous-slot" ? [
          "  line Other = segment(start: (0,2), end: (16,2))",
          "  export { side: Secret, side: Other, fixed: Fixed, point: P }"
        ] : ["  export { side: Secret, fixed: Fixed, point: P }"]), "}",
        "module Outer(Alias: line) {", "  instance child = Child()",
        "  line Boundary = segment(start: (5,-10), end: (5,10))",
        `  edge [${selector}, Boundary#start](index: 0)`, "}",
        "line Actual = segment(start: (0,0), end: (10,0))",
        "instance Use = Outer(Alias: Actual)"
      ].join("\n");
      const compiled = compileDslDocument(lines, { stagedRootScalarReferenceRoles: true });
      const codes = compiled.diagnostics.map(diagnostic => diagnostic.code);
      if (form === "ambiguous-slot") {
        expect(codes).toEqual(["module-export-name-duplicate"]);
        expect(compiled.document).toBeNull();
        expect(compiled.runtimeTransformationRecipes ?? []).toEqual([]);
        return;
      }
      if (form === "parameter") {
        expect(codes).toEqual(["module-geometry-parameter-mutation"]);
        const diagnostic = compiled.diagnostics[0]!;
        expect(diagnostic.presentation?.parameters).toEqual({ target: selector });
        expect(diagnostic.physicalSpan?.segments.map(span => lines.slice(span.from, span.to))).toEqual([selector]);
      } else {
        expect(codes).toContain("unresolved-transformation-target");
        expect(codes).toContain("transformation-target-kind-incompatible");
      }
      expect(compiled.document).toBeNull();
      expect(compiled.runtimeTransformationRecipes?.filter(recipe => recipe.construction === "edge") ?? []).toEqual([]);
    }
  );

  it("#2396 does not make a proved child drawable a bare caller name", () => {
    const source = [
      "nui 1", "module Child() {",
      "  line Side = segment(start: (0,0), end: (10,0))", "  export { side: Side }", "}",
      "module Outer() {", "  instance child = Child()",
      "  line Boundary = segment(start: (5,-10), end: (5,10))",
      "  edge [child.side#end, Boundary#start](index: 0)",
      "  edge [Side#end, Boundary#start](index: 0)", "}",
      "instance Use = Outer()"
    ].join("\n");
    const result = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(result.diagnostics.filter(d => d.severity === "error").map(d => [d.code, d.line])).toEqual([
      ["unresolved-transformation-target", 10], ["transformation-target-kind-incompatible", 10]
    ]);
    expect(result.document).toBeNull();
  });

describe("multi-document module runtime", () => {
  it.each([
    ["off-path", "evaluation-path-distance-off-source-point1"],
    ["disabled", "evaluation-geometry-builtin-disabled"],
    ["invalid", "evaluation-geometry-builtin-unavailable"],
    ["captured", null]
  ] as const)("#2392 saved supplied argument retains its receiver and caller prefix: %s", async (form, issueCode) => {
    const library = savedSource("file:///prefix-2392/lib.nui", "prefix-2392-receiver", [
      "nui 1", "export module Receiver(amount: number) {",
      "  line Answer = segment(start: (0,0), end: (amount,0))", "}"
    ].join("\n"));
    const current = rootSource("file:///prefix-2392/main.nui", [
      "nui 1", 'import "./lib.nui" as lib',
      "line L = segment(start: (0,0), end: (100,0))",
      `point P = coordinate(x: ${form === "invalid" ? "1 / 0" : "120"}, y: ${form === "off-path" ? "5" : "0"}${form === "disabled" ? ", enabled: false" : ""})`,
      "point Q = coordinate(x: 170, y: 0)",
      "move L(from: (0,0), to: (100,0))",
      "instance Use = lib::Receiver(amount: pathDistance(path: L, point1: P, point2: Q))",
      "move L(from: (0,0), to: (200,0))",
      "instance Control = lib::Receiver(amount: pathDistance(path: L, point1: L#start, point2: L#end))"
    ].join("\n"));
    const { compiled, graph, context, semantics } = await compileImported(
      current, new Map([[current.documentId + "|./lib.nui", library]]), undefined, undefined, true
    );
    if (form === "disabled") {
      expect(graph.valid).toBe(false);
      expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code: "retired-activity-element-enabled", severity: "error" }));
      return;
    }
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Missing saved prefix graph");
    const elements = compiled.document.elements;
    const definition = semantics.analysesByDocument.get(library.documentId)!.definitions.find(item => item.name === "Receiver")!;
    const binding = (name: string) => moduleParameterScalarBindingIdFor(context.runtimePathForInstance([],
      compiled.moduleSemanticAnalysis!.instances.find(instance => instance.name === name)!), definition.statementId, "0");
    const answer = (name: string) => elements.find(item => item.name === "Answer" && item.parentGroupId === elements.find(e => e.name === name)!.id)!;
    const id = (name: string) => elements.find(item => item.name === name)!.id;
    const inputOptions = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, inputOptions);
    expect(prepared.rustEligible).toBe(true);
    const wire = prepared.input.bindingVersions!;
    const versions = wire.versions.filter(version => version.bindingId === binding("Use") && version.initializer);
    expect(versions).toHaveLength(1);
    const resultOf = (name: string) => wire.versions.find(version => version.bindingId === binding(name) && version.initializer);
    expect(binding("Use")).not.toBe(binding("Control"));
    const lineTarget = (prefix: string) => ({
      kind: "geometryReference", expectedGeometryType: "path",
      target: { statementId: id("L"), statementIndex: 0, geometryType: "line", stagePath: [prefix] }
    });
    expect(versions[0]).toMatchObject({
      bindingId: binding("Use"), sourceOrder: 4,
      initializer: {
        kind: "call", name: "pathDistance", args: [
          lineTarget("$prefix:5"),
          { kind: "geometryReference", expectedGeometryType: "point",
            target: { statementId: id("P"), statementIndex: 1, geometryType: "point", stagePath: ["final"] } },
          { kind: "geometryReference", expectedGeometryType: "point",
            target: { statementId: id("Q"), statementIndex: 2, geometryType: "point", stagePath: ["final"] } }
        ]
      }
    });
    expect(resultOf("Control")).toMatchObject({
      bindingId: binding("Control"), sourceOrder: 7,
      initializer: { kind: "call", args: [
        lineTarget("$prefix:7"),
        ...(["start", "end"] as const).map(pointKey => ({
          kind: "geometryReference", expectedGeometryType: "point",
          target: { statementId: id("L"), statementIndex: 0, geometryType: "point", pointKey, stagePath: ["$prefix:7"] }
        }))
      ] }
    });
    const rust = exactRustProcessFor2392();
    try {
      const ts = evaluateCompiled(compiled);
      const real = await evaluatePreparedRust(prepared, async wire => await rust.request(wire) as EvaluationPayload);
      for (const result of [ts, real]) {
        expect(result.computedGeometry.get(id("L"))).toMatchObject({
          start: { x: 300, y: 0 }, end: { x: 400, y: 0 }
        });
        expect(result.computedScalarBindings?.get(binding("Control"))).toMatchObject({ status: "ok", value: { kind: "number", value: 100 } });
        expect(result.computedGeometry.get(answer("Control").id)).toMatchObject({ kind: "line", length: 100 });
        if (issueCode) {
          expect(result.computedScalarBindings?.get(binding("Use"))).toMatchObject({ status: "error", issueCode });
          expect(result.computedGeometry.has(answer("Use").id)).toBe(false);
          // Off-path reports the named parameter; unavailable dependencies
          // report the canonical receiver BindingId, in both engines.
          expect(result.errors.filter(error => error.elementId === answer("Use").id))
            .toEqual([expect.objectContaining({
              elementName: "Answer", missingDependencyId: form === "off-path" ? "amount" : binding("Use")
            })]);
          expect(result.errors.some(error => error.elementId === answer("Control").id)).toBe(false);
        } else {
          expect(result.errors).toEqual([]);
          expect(result.computedScalarBindings?.get(binding("Use"))).toMatchObject({ status: "ok", value: { kind: "number", value: 50 } });
          expect(result.computedGeometry.get(answer("Use").id)).toMatchObject({ kind: "line", length: 50 });
        }
      }
    } finally {
      rust.dispose();
    }
  });

  it("#2392 distinguishes lexical defaults, caller shadowing and omitted or explicit none", async () => {
    const library = savedSource("file:///defaults-2392/library.nui", "scope-defaults-2392", [
      "nui 1", "const seed: number = 3",
      "export module Measure(amount: number = seed, bonus: number?) {",
      "  line Edge = segment(start: (0,0), end: (amount + 2 + (bonus ?? 0),0))",
      "  export { Edge }", "}"
    ].join("\n"));
    const main = rootSource("file:///defaults-2392/main.nui", [
      "nui 1", 'import "./library.nui" as lib', "const seed: number = 20",
      "instance Default = lib::Measure()", "instance Omitted = lib::Measure(amount: seed)",
      "instance Empty = lib::Measure(amount: seed, bonus: none)",
      "instance Filled = lib::Measure(amount: seed, bonus: 4)"
    ].join("\n"));
    const { compiled, graph } = await compileImported(main, new Map([[main.documentId + "|./library.nui", library]]), undefined, undefined, true);
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Missing current default/optional graph");
    const rust = exactRustProcessFor2392();
    try {
      const elements = compiled.document.elements;
      const prepared = prepareRustEvaluation(elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      expect(prepared.rustEligible).toBe(true);
      for (const result of [
        evaluateCompiled(compiled), await evaluatePreparedRust(prepared, async wire => await rust.request(wire) as EvaluationPayload)
      ]) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
        for (const [name, length] of [["Default",5],["Omitted",22],["Empty",22],["Filled",26]] as const) {
          const instance = elements.find(element => element.name === name)!;
          const edge = elements.find(element => element.parentGroupId === instance.id && element.name === "Edge")!;
          expect(result.computedGeometry.get(edge.id), name).toMatchObject({ kind: "line", length });
        }
      }
    } finally {
      rust.dispose();
    }
  });

  it.each([
    ["saved inline", 50], ["saved const", 50], ["local inline", 50],
    ["endpoint", 70], ["addition", 55], ["mixed property", 60]
  ] as const)("#2392 verifies #2395 A caller geometry and actual SVG: %s", async (form, length) => {
    const receiver = ["module Measured(n: number) {", "  namespace Draw {",
      "    line Answer = segment(start: (0,0), end: (n,0))", "  }", "}"];
    const call = "pathDistance(path: face.guide, point1: face.left, point2: face.right)";
    const argument = form === "saved const" ? "Metric"
      : form === "endpoint" ? call.replace("face.left", "face.guide#start")
      : form === "addition" ? call + " + 5"
      : form === "mixed property" ? call + " + face.guide#length / 10"
      : call;
    const main = rootSource("file:///pathdistance-2392/main.nui", [
      "nui 1", 'import "./measured.nui" as saved', ...(form === "local inline" ? receiver : []), "module Geometry() {",
      "  line A = segment(start: (0,0), end: (100,0))",
      "  point B = coordinate(x: 20, y: 0)", "  point C = coordinate(x: 70, y: 0)",
      "  export { guide: A, left: B, right: C }", "}", "instance face = Geometry()",
      ...(form === "saved const" ? [`const Metric: number = ${call}`] : []),
      "namespace Result {",
      `  instance Use = ${form === "local inline" ? "" : "saved::"}Measured(n: ${argument})`,
      "}", "group ResultGeometry = Result::*", "layout L {", "  place ResultGeometry(at: (0,0))", "}", "svg S(layout:L,layers:[default],margin:0)"
    ].join("\n"));
    const saved = savedSource("file:///pathdistance-2392/measured.nui", "pathdistance-saved-2392", [
      "nui 1", "export " + receiver[0], ...receiver.slice(1)
    ].join("\n"));
    const { compiled, graph, context, semantics } = await compileImported(
      main, new Map([[main.documentId + "|./measured.nui", saved]]), undefined, undefined, true
    );
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Missing current Measure graph");
    const elements = compiled.document.elements;
    const definition = semantics.analysesByDocument.get(form === "local inline" ? main.documentId : saved.documentId)!.definitions.find(def => def.name === "Measured")!;
    const instance = compiled.moduleSemanticAnalysis!.instances.find(candidate => candidate.name === "Use")!;
    const bindingId = moduleParameterScalarBindingIdFor(context.runtimePathForInstance([], instance), definition.statementId, "0");
    const face = elements.find(element => element.name === "face")!;
    const callerIds = ["A", "B", "C"].map(name => elements.find(element => element.name === name && element.parentGroupId === face.id)!.id);
    const answer = elements.find(element => element.name === "Answer")!;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const owners = (prepared.input.bindingVersions?.versions ?? []).filter(item => item.bindingId === bindingId && item.initializer);
    expect(owners).toHaveLength(1);
    if (form === "saved inline" || form === "local inline") {
      expect(owners[0]?.initializer).toMatchObject({
        kind: "call", name: "pathDistance", args: callerIds.map((statementId, index) => ({
          kind: "geometryReference", expectedGeometryType: index === 0 ? "path" : "point", target: { statementId }
        }))
      });
    }
    if (form === "endpoint") {
      expect(owners[0]?.initializer).toMatchObject({
        kind: "call", name: "pathDistance", args: [
          { kind: "geometryReference", target: { statementId: callerIds[0] } },
          { kind: "geometryReference", expectedGeometryType: "point", target: { statementId: callerIds[0], pointKey: "start" } },
          { kind: "geometryReference", target: { statementId: callerIds[2] } }
        ]
      });
    }
    const rust = exactRustProcessFor2392();
    const out = mkdtempSync(join(tmpdir(), "nuinui-measure-"));
    try {
      const transport = async (input: typeof prepared.input) => await rust.request(input) as EvaluationPayload;
      for (const result of [evaluateCompiled(compiled), await evaluatePreparedRust(prepared, transport)]) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
        expect(result.computedScalarBindings?.get(bindingId)).toMatchObject({ status: "ok", value: { kind: "number", value: length } });
        expect(result.computedGeometry.get(answer.id)).toMatchObject({ kind: "line", length });
      }
      const plan = await evaluateOutputPlan({
        compiledDocument: compiled, output: compiled.document.svgOutputs[0]!,
        evaluate: async (source, opts) => evaluatePreparedRust(prepareRustEvaluation(source, opts), transport)
      });
      expect(plan.drawables.map(drawable => drawable.name)).toEqual(["Answer"]);
      const path = join(out, "actual.svg");
      expect(await rust.exportOutput({ path, payload: plan.rustPayload })).toEqual({ exported: true });
      const svg = new DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml");
      expect(svg.querySelector("parsererror")).toBeNull();
      expect(svg.querySelectorAll("path")).toHaveLength(1);
      const points = (svg.querySelector("path")?.getAttribute("d")?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      expect(points).toHaveLength(4);
      expect(points[2]! - points[0]!).toBeCloseTo(length, 5);
      expect(points[3]).toBe(points[1]);
    } finally {
      rust.dispose();
      rmSync(out, { recursive: true, force: true });
    }
  });

  it.each(["inline", "const", "literal", "materialized from"] as const)(
    "#2392 copies the closed outline using the %s caller angle and exports it",
    async form => {
      const source = [
        "nui 1", 'import "./copy.nui" as lib', "namespace Source {",
        "  point Origin = coordinate(x: 0, y: 0)",
        "  line A = segment(start: (1,2), end: (11,2))",
        "  line B = segment(start: (11,2), end: (11,12))",
        "  line C = segment(start: (11,12), end: (1,2))", "}",
        "point Destination = coordinate(x: 20, y: 30)",
        "module AxisOwner() {", "  line Axis = segment(start: (0,0), end: (-10,0))", "  export { axis: Axis }", "}",
        "instance Turn = AxisOwner()",
        ...(form === "const" ? ["const Angle: number = Turn.axis#startAngleDeg - 90"] : []),
        "namespace Result {",
        `  instance Use = lib::CopyEar(origin: Source::Origin, destination: Destination, turn: ${form === "const" ? "Angle" : form === "literal" ? "90" : "Turn.axis#startAngleDeg - 90"}, first: Source::A, second: Source::B, third: Source::C)`,
        "}", "group ResultGeometry = Result::*", "layout L {", "  place ResultGeometry(at: (0,0))", "}", "svg S(layout:L, layers:[default], margin:0)"
      ].join("\n");
      const main = rootSource("file:///copy-ear-2392/main.nui", source);
      const lib = savedSource("file:///copy-ear-2392/copy.nui", "copy-ear-2392-v1", [
        "nui 1", "export module CopyEar(origin: point, destination: point, turn: number, first: path, second: path, third: path) {",
        "  namespace Inside {", "    layer Helper",
        ...(form === "materialized from" ? [
          "    path FirstPath in Helper = from(source: first)",
          "    path SecondPath in Helper = from(source: second)",
          "    path ThirdPath in Helper = from(source: third)"
        ] : []),
        `    transformCopy Copied in Helper(startPoint: origin, endPoint: destination, angleDeg: turn, parts: [${form === "materialized from" ? "outer: FirstPath, inner: SecondPath, base: ThirdPath" : "outer: first, inner: second, base: third"}])`,
        "    line Outline = join(paths: [Copied.outer, Copied.inner, Copied.base], closed: true)", "  }", "}"
      ].join("\n"));
      const { compiled, graph } = await compileImported(main, new Map([[`${main.documentId}|./copy.nui`, lib]]), undefined, undefined, true);
      expect(graph.valid).toBe(true);
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Missing exact CopyEar graph");
      const rust = exactRustProcessFor2392();
      const out = mkdtempSync(join(tmpdir(), "nuinui-copyear-"));
      try {
        const evaluate = async (...[elements, options]: Parameters<NonNullable<Parameters<typeof evaluateOutputPlan>[0]["evaluate"]>>) => {
          const prepared = prepareRustEvaluation(elements, options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared, async wire => await rust.request(wire) as EvaluationPayload);
        };
        const elements = compiled.document.elements;
        const outline = elements.find(element => element.name === "Outline");
        expect(outline).toBeDefined();
        for (const result of [
          evaluateCompiled(compiled),
          await evaluate(elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex }))
        ]) {
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors).toEqual([]);
          const geometry = result.computedGeometry.get(outline!.id);
          expect(geometry).toMatchObject({ kind: "joinedPath", closed: true });
          if (geometry?.kind !== "joinedPath") throw new Error("Missing copied triangle");
          expect(geometry.segments).toHaveLength(3);
          const points = [[18,31],[18,41],[8,41],[18,31]] as const;
          for (const [i, edge] of geometry.segments.entries()) {
            expect(edge.start).toMatchObject({ x: expect.closeTo(points[i]![0], 8), y: expect.closeTo(points[i]![1], 8) });
            expect(edge.end).toMatchObject({ x: expect.closeTo(points[i+1]![0], 8), y: expect.closeTo(points[i+1]![1], 8) });
          }
          expect(Math.hypot(geometry.segments[0]!.end.x - geometry.segments[0]!.start.x,
            geometry.segments[0]!.end.y - geometry.segments[0]!.start.y)).toBeCloseTo(10, 8);
        }
        const plan = await evaluateOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluate });
        expect(plan.drawables.map(drawable => drawable.name)).toEqual(["Outline"]);
        const path = join(out, "actual.svg");
        expect(await rust.exportOutput({ path, payload: plan.rustPayload })).toEqual({ exported: true });
        const svg = new DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml");
        expect(svg.querySelector("parsererror")).toBeNull();
        const strokes = [...svg.querySelectorAll("path")].map(path => {
          const coordinates = (path.getAttribute("d")?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
          expect(coordinates).toHaveLength(4);
          return coordinates;
        });
        expect(strokes).toHaveLength(3);
        expect(strokes.map(([x1, y1, x2, y2]) => [
          Math.round((x2! - x1!) * 1000) / 1000, Math.round((y2! - y1!) * 1000) / 1000
        ])).toEqual([[0, -10], [-10, 0], [10, 10]]);
        expect(strokes.map(stroke => stroke.slice(2))).toEqual([strokes[1]!.slice(0, 2), strokes[2]!.slice(0, 2), strokes[0]!.slice(0, 2)]);
      } finally {
        rust.dispose();
        rmSync(out, { recursive: true, force: true });
      }
    }
  );

  it.each(["property", "builtin"] as const)(
    "#2392 lowers a supplied %s in the actual root and nested lexical callers",
    async (kind) => {
      const source = (width: number) => kind === "property"
        ? [`  line Guide = segment(start: (0, 0), end: (${width}, 0))`, "  export { Guide }"]
        : [`  arc Guide = arc(center: (0, 0), radius: ${width}, start: 0, end: 90, direction: @counterclockwise)`, "  export { Guide }"];
      const argument = (owner: string) => kind === "property"
        ? `${owner}.Guide#length + 2`
        : `pathDistance(path: ${owner}.Guide, point1: ${owner}.Guide#start, point2: ${owner}.Guide#end) + 2`;
      const doc = (name: string, lines: string[]) => savedSource(
        `file:///issue-2392/${name}.nui`, `caller-${name}-${kind}`, ["nui 1", ...lines].join("\n")
      );
      const sink = doc("sink", [
        "export module Sink(amount: number) {",
        ...source(31).filter(line => !line.includes("export")),
        "  line Result = segment(start: (0, 0), end: (amount, 0))",
        "  export { Result }", "}"
      ]);
      const makers = doc("makers", [7, 11].flatMap((width, index) => [
        `export module Maker${index}() {`, ...source(width), "}"
      ]));
      const parents = doc("parents", [
        'import "./sink.nui" as SinkLib', 'import "./makers.nui" as Makers',
        ...[0, 1].flatMap(index => [
          `export module Parent${index}() {`,
          `  instance Input = Makers::Maker${index}()`,
          `  instance Receiver = SinkLib::Sink(amount: ${argument("Input")})`,
          "  line Result = segment(start: (0, 0), end: (Receiver.Result#length, 0))",
          "  export { Result }", "}"
        ])
      ]);
      const root = rootSource("file:///issue-2392/main.nui", [
        "nui 1", 'import "./sink.nui" as SinkLib', 'import "./makers.nui" as Makers', 'import "./parents.nui" as Parents',
        "instance Input = Makers::Maker0()",
        `instance Receiver = SinkLib::Sink(amount: ${argument("Input")})`,
        "instance A = Parents::Parent0()",
        "instance B = Parents::Parent1()",
        "point Root = coordinate(x: Receiver.Result#length, y: 0)",
        "point Nested = coordinate(x: A.Result#length, y: B.Result#length)"
      ].join("\n"));
      const { compiled, graph } = await compileImported(root, new Map([
        [`${root.documentId}|./sink.nui`, sink], [`${root.documentId}|./makers.nui`, makers],
        [`${root.documentId}|./parents.nui`, parents],
        [`${parents.documentId}|./sink.nui`, sink], [`${parents.documentId}|./makers.nui`, makers]
      ]));
      expect(graph.valid).toBe(true);
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("missing saved-graph compilation");
      const first = kind === "property" ? 9 : 7 * Math.PI / 2 + 2;
      const second = kind === "property" ? 13 : 11 * Math.PI / 2 + 2;
      const rust = exactRustProcessFor2392();
      let results;
      try {
        const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
        }));
        expect(prepared.rustEligible).toBe(true);
        results = [evaluateCompiled(compiled), await evaluatePreparedRust(prepared, async wire => await rust.request(wire) as EvaluationPayload)];
      } finally {
        rust.dispose();
      }
      for (const [index, result] of results.entries()) {
        const engine = index === 0 ? "TypeScript" : "real Rust";
        expect(result.errors, engine).toEqual([]);
        expect(result.geometryValueErrors, engine).toEqual([]);
        for (const [name, x, y] of [["Root", first, 0], ["Nested", first, second]] as const) {
          const element = compiled.document.elements.find(candidate => candidate.name === name);
          expect(element, name).toBeDefined();
          expect(result.computedGeometry.get(element!.id), `${engine} ${name}`).toMatchObject({
            kind: "point", x: expect.closeTo(x, 8), y: expect.closeTo(y, 8)
          });
        }
      }
    }
  );

  it("renames an instance Style in the root without touching a saved Module's homonymous Style", async () => {
    const text = [
      "nui 1", 'import "./lib.nui" as lib', "style Ink {", "  color: muted,", "}",
      "instance Visible[Ink] = lib::Shape()"
    ].join("\n");
    const main = rootSource("file:///1776-rename/main.nui", text);
    const library = savedSource("file:///1776-rename/lib.nui", "lexical-style-v1", [
      "nui 1", "export module Shape() {", "  style Ink {", "    width: 3px,", "  }",
      "  point Mark[Ink] = coordinate(x: 1, y: 2)", "}"
    ].join("\n"));
    const { compiled, graph } = await compileImported(main, new Map([[`${main.documentId}|./lib.nui`, library]]));
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    const declaration = text.indexOf("style Ink") + "style ".length;
    const use = text.indexOf("Visible[Ink]") + "Visible[".length;
    const result = planDslRenameEditsResult({
      source: { normalizedSource: text, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled }
    }, use + 1, "OuterInk");
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.plan.edits).toEqual(
      [declaration, use].map(from => ({ from, to: from + 3, expectedText: "Ink", newText: "OuterInk" }))
    );
  });

  it("keeps geometry and palettes independently swappable across saved Module documents", async () => {
    const shape = (length: number) => [
      "nui 1", "export module Shape() {",
      `  line Edge = segment(start: (0, 0), end: (${length}, 0))`, "  export { Edge: Edge }", "}"
    ].join("\n");
    const palette = (color: string) => [
      "nui 1", "export module Paint(edge: line) {",
      "  style Ink {", `    color: ${color},`, "    width: 2px,", "  }",
      "  line Drawn[Ink] = segment(start: edge#start, end: edge#end)", "}"
    ].join("\n");
    const materializedMain = rootSource("file:///1776/main.nui", [
      "nui 1", 'import "./short.nui" as short', 'import "./long.nui" as long',
      'import "./brown.nui" as brown', 'import "./blue.nui" as blue',
      "instance Short = short::Shape()", "instance Long = long::Shape()",
      "instance ShortBrown = brown::Paint(edge: Short.Edge)",
      "instance ShortBlue = blue::Paint(edge: Short.Edge)",
      "instance LongBrown = brown::Paint(edge: Long.Edge)",
      "instance LongBlue = blue::Paint(edge: Long.Edge)"
    ].join("\n"));
    const dependencies = new Map([
      ["short", shape(10)], ["long", shape(25)], ["brown", palette("#6F2F00")], ["blue", palette("#144BFF")]
    ].map(([name, source]) => [
      `${materializedMain.documentId}|./${name}.nui`, savedSource(`file:///1776/${name}.nui`, `${name}-v1`, source!)
    ] as const));
    const { graph, compiled } = await compileImported(materializedMain, dependencies, undefined, undefined, true);
    expect(graph.diagnostics).toEqual([]);
    expect(compiled.diagnostics).toEqual([]);
    const elements = compiled.document!.elements;
    const inkDefinitions = compiled.document!.modifiers!.filter(style => style.name === "Ink");
    expect(inkDefinitions).toHaveLength(2);
    expect(new Set(inkDefinitions.map(style => style.sourceIdentity)).size).toBe(2);
    for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(result.errors).toEqual([]);
      const resolutions = effectiveDrawingModifierResolutionsFromResult(result);
      for (const [name, length, hex] of [
        ["ShortBrown", 10, "#6f2f00"], ["ShortBlue", 10, "#144bff"],
        ["LongBrown", 25, "#6f2f00"], ["LongBlue", 25, "#144bff"]
      ] as const) {
        const instance = elements.find(element => element.name === name)!;
        const drawn = elements.find(element => element.name === "Drawn" && element.parentGroupId === instance.id)!;
        const style = inkDefinitions.find(style => style.color?.kind === "fixed" && style.color.hex === hex)!;
        expect(result.computedGeometry.get(drawn.id)).toMatchObject({
          kind: "line", start: { x: 0, y: 0 }, end: { x: length, y: 0 }
        });
        expect(result.effectiveDrawingModifierStrokes?.get(drawn.id)).toEqual({ widthPx: 2, style: "solid", color: { kind: "fixed", hex } });
        expect(resolutions.get(drawn.id)?.color.winner).toEqual({
          ownerElementId: drawn.id, modifierName: "Ink", modifierSourceIdentity: style.sourceIdentity
        });
      }
    }
  }, 125_000);

  it("changes only the two import paths when swapping a shape and a palette around a shared saved Helper", async () => {
    const snapshot = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof snapshot !== "string" || !isAbsolute(snapshot)) {
      throw new Error("#1776 requires the provisioned Rust stdio snapshot executable");
    }
    const binary = realpathSync(snapshot);
    const stats = statSync(binary);
    const fromCheckout = relative(realpathSync(process.cwd()), binary);
    const outsideCheckout = isAbsolute(fromCheckout) || fromCheckout.startsWith(`..${sep}`);
    if (!outsideCheckout || !stats.isFile() || (stats.mode & 0o111) === 0 || (stats.mode & 0o222) !== 0) {
      throw new Error("#1776 requires an immutable executable snapshot outside the checkout");
    }
    const exchange = (frame: Record<string, unknown>) => {
      const response = JSON.parse(execFileSync(binary, [], {
        input: JSON.stringify({ id: 17, ...frame }) + "\n", encoding: "utf8", timeout: 10_000
      }).trim()) as { id: number; payload: unknown; error?: string };
      expect(response.id).toBe(17);
      expect(response.error).toBeUndefined();
      return response.payload;
    };
    const rootId = "file:///1776-swap/main.nui";
    const file = (name: string) => `file:///1776-swap/${name}.nui`;
    const sourceForm = [
      "nui 1", 'import "./SHAPE.nui" as shape', 'import "./PALETTE.nui" as palette',
      "instance Face = shape::Shape()",
      "namespace Printed {", "  instance Palette = palette::Paint(edge: Face.Edge)", "}",
      "group PrintedGeometry = Printed::*", "layout Sheet {", "  place PrintedGeometry(at: (0, 0))", "}",
      "svg Vector(layout: Sheet, layers: [default], margin: 0)",
      "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 0)"
    ].join("\n");
    const shape = (length: number) => [
      "nui 1", "export module Shape() {",
      `  line Edge = segment(start: (2, 3), end: (${length}, 3))`, "  export { Edge: Edge }", "}"
    ].join("\n");
    const palette = (stroke: string, fill: string) => [
      "nui 1", 'import "./helper.nui" as helper', "export module Paint(edge: line) {",
      "  style Ink {", `    color: ${stroke},`, `    fill: ${fill},`,
      "    width: 6px,", "    lineType: dashed,", "    fillOpacity: 0.75,", "  }",
      "  instance Renderer[Ink] = helper::Draw(edge: edge)", "}"
    ].join("\n");
    const helper = [
      "nui 1", "export module Draw(edge: line) {", "  style Ink {", "    width: 2px,", "  }",
      "  line Contour[Ink] = polyline(points: [edge#start, edge#end, (2, 13)], closed: true)", "}"
    ].join("\n");
    const saved = new Map<string, DependencySavedSourceSnapshot>();
    for (const [owner, name, source] of [
      [rootId, "normal", shape(12)], [rootId, "alternate", shape(25)],
      [rootId, "brown", palette("#6F2F00", "#F2AF68")],
      [rootId, "green", palette("#34743C", "#A2D66B")],
      [file("brown"), "helper", helper], [file("green"), "helper", helper]
    ] as const) {
      saved.set(`${owner}|./${name}.nui`, savedSource(file(name), `${name}-v1`, source));
    }
    const cache = new SavedDocumentArtifactCache();
    const caseIds = new Map<string, { helper: string; palette: string }>();
    let sourceRevision = 0;
    for (const [shapePath, palettePath, endX, strokeHex, fillHex] of [
      ["normal", "brown", 12, "#6f2f00", "#f2af68"],
      ["normal", "green", 12, "#34743c", "#a2d66b"],
      ["alternate", "brown", 25, "#6f2f00", "#f2af68"],
      ["alternate", "green", 25, "#34743c", "#a2d66b"]
    ] as const) {
      const source = sourceForm.replace("./SHAPE.nui", `./${shapePath}.nui`).replace("./PALETTE.nui", `./${palettePath}.nui`);
      const current = { ...rootSource(rootId, source), sourceRevision: ++sourceRevision };
      const { graph, context, compiled } = await compileImported(current, saved, cache, undefined, true);
      expect(graph.diagnostics).toEqual([]);
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("expected current valid source");
      const id = (filename: string, line: number) => {
        const owner = documentIdFromHost(file(filename));
        const declaration = context.documentFor(owner)?.sourceLexicalNamespace.styleDeclarations.find(item => item.statement.line === line);
        if (!declaration) throw new Error(`Missing source style ${filename}:${line}`);
        return `source-style:${owner.length}:${owner}${declaration.statementId.length}:${declaration.statementId}`;
      };
      const helperId = id("helper", 3), paletteId = id(palettePath, 4);
      const previous = caseIds.get(palettePath);
      if (previous) expect({ helper: helperId, palette: paletteId }).toEqual(previous);
      caseIds.set(palettePath, { helper: helperId, palette: paletteId });

      const renderer = compiled.document.elements.find(item => item.name === "Renderer")!;
      const contour = compiled.document.elements.find(item => item.name === "Contour" && item.parentGroupId === renderer.id)!;
      expect(renderer.modifierSourceIdentities).toEqual([paletteId]);
      expect(contour.modifierSourceIdentities).toEqual([helperId]);
      const ts = evaluateCompiled(compiled);
      const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      expect(prepared.rustEligible).toBe(true);
      const rust = await evaluatePreparedRust(prepared, async input => exchange({ input }) as EvaluationPayload);
      const rustPlans = new Map<OutputPlan["kind"], OutputPlan>();
      for (const evaluation of [ts, rust]) {
        expect(evaluation.errors).toEqual([]);
        const geometry = evaluation.computedGeometry.get(contour.id);
        expect(geometry).toMatchObject({
          kind: "polyline", closed: true, segments: [
            { start: { x: 2, y: 3 }, end: { x: endX, y: 3 } },
            { start: { x: endX, y: 3 }, end: { x: 2, y: 13 } },
            { start: { x: 2, y: 13 }, end: { x: 2, y: 3 } }
          ]
        });
        expect(evaluation.effectiveVisibleElementIds).toContain(contour.id);
        if (evaluation === ts) {
          if (geometry?.kind !== "polyline") throw new Error("missing Canvas contour");
          const strokes: unknown[] = [];
          let dash: number[] = [];
          const calls: unknown[] = [];
          const ctx = {
            lineWidth: 0, strokeStyle: "",
            clearRect: () => {}, fillRect: () => {},
            beginPath: () => { calls.length = 0; },
            moveTo: (x: number, y: number) => { calls.push(["M", x, y]); },
            lineTo: (x: number, y: number) => { calls.push(["L", x, y]); },
            setLineDash: (value: number[]) => { dash = [...value]; },
            stroke: () => { strokes.push([ctx.strokeStyle, ctx.lineWidth, dash, [...calls]]); }
          };
          renderCanvasGeometry({
            ctx: ctx as unknown as CanvasRenderingContext2D,
            size: { width: 100, height: 100 }, viewport: { panX: 0, panY: 0, zoom: 1 },
            lines: [], arcs: [], curves: [], offsetLines: [], points: [], polylines: [geometry],
            visibleElementIds: new Set(evaluation.effectiveVisibleElementIds),
            selectedElementIdSet: new Set(), selectedElementId: null,
            ...(evaluation.effectiveDrawingModifierStrokes ? { effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes } : {}),
            canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
            showCanvasPoints: false, isPointPickActive: false, isLinePickActive: false, isNumericReferencePickActive: false
          });
          expect(strokes).toEqual([[strokeHex, 2, [6, 4], [["M", 52, 47], ["L", 50 + endX, 47], ["L", 52, 37], ["L", 52, 47]]]]);
        }
        expect(evaluation.effectiveDrawingModifierStrokes?.get(contour.id)).toEqual({
          widthPx: 2, style: "dashed", color: { kind: "fixed", hex: strokeHex }
        });
        const paletteWinner = { ownerElementId: renderer.id, modifierName: "Ink", modifierSourceIdentity: paletteId };
        expect(effectiveDrawingModifierResolutionsFromResult(evaluation).get(contour.id)).toMatchObject({
          widthPx: { value: 2, winner: { ownerElementId: contour.id, modifierName: "Ink", modifierSourceIdentity: helperId } },
          lineType: { value: "dashed", winner: paletteWinner },
          color: { value: { kind: "fixed", hex: strokeHex }, winner: paletteWinner },
          fill: { value: { kind: "fixed", hex: fillHex }, winner: paletteWinner },
          fillOpacity: { value: 0.75, winner: paletteWinner }
        });
        expect(compiled.document.svgOutputs).toHaveLength(1);
        expect(compiled.document.printOutputs).toHaveLength(1);
        for (const output of [...compiled.document.svgOutputs, ...compiled.document.printOutputs]) {
          const plan = buildOutputPlan({ compiledDocument: compiled, evaluation, output });
          const drawables = plan.drawables;
          expect(drawables).toHaveLength(1);
          expect(drawables[0]).toMatchObject({
            name: "Contour", kind: "polyline", closed: true,
            stroke: { widthMm: 2 * PX_TO_MM, colorHex: strokeHex, style: "dashed" },
            fill: { colorHex: fillHex, opacity: 0.75 }
          });
          if (evaluation === rust) {
            rustPlans.set(plan.kind, plan);
            const directory = mkdtempSync(join(tmpdir(), "nuinui-1776-output-"));
            try {
              const path = join(directory, plan.kind === "svg" ? "pattern.svg" : "pattern.pdf");
              expect(exchange({ exportOutput: { path, payload: plan.rustPayload } })).toEqual({ exported: true });
              if (plan.kind === "svg") {
                const markup = new DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml");
                expect(markup.querySelector("parsererror")).toBeNull();
                const paths = [...markup.querySelectorAll("path")];
                expect(paths).toHaveLength(1);
                const node = paths[0]!;
                expect(node.getAttribute("d")).toBe(`M 0.265 10.265 L ${endX - 2}.265 10.265 L 0.265 0.265 L 0.265 10.265 Z`);
                expect(node.getAttribute("fill")).toBe(fillHex);
                expect(node.getAttribute("fill-opacity")).toBe("0.75");
                expect(node.getAttribute("stroke")).toBe(strokeHex);
                expect(node.getAttribute("stroke-width")).toBe("0.529");
                expect(node.getAttribute("stroke-dasharray")).toBe("4 3");
              } else {
                const pdf = parsePdf(readFileSync(path));
                expect(pdf.pages).toHaveLength(1);
                const { ops, object } = pdf.pages[0]!;
                const paints = ops.flatMap((op, index) => op.op === "B" ? [index] : []);
                expect(paints).toHaveLength(1);
                const paint = paints[0]!;
                const pathOps = ops.slice(paint - 5, paint);
                expect(pathOps.map(op => op.op)).toEqual(["m", "l", "l", "l", "h"]);
                const pt = 72 / 25.4;
                const [originX, originY] = pathOps[0]!.args.map(Number);
                for (const [index, [x, y]] of [[0, 0], [endX - 2, 0], [0, 10], [0, 0]].entries()) {
                  const [actualX, actualY] = pathOps[index]!.args.map(Number);
                  expect(actualX! - originX!).toBeCloseTo(x! * pt, 2);
                  expect(actualY! - originY!).toBeCloseTo(y! * pt, 2);
                }
                const setupAt = ops.slice(0, paint - 5).map(op => op.op).lastIndexOf("q");
                expect(setupAt).toBeGreaterThanOrEqual(0);
                const setup = ops.slice(setupAt + 1, paint - 5);
                const argsFor = (operator: string) => {
                  const matches = setup.filter(op => op.op === operator);
                  expect(matches).toHaveLength(1);
                  return matches[0]!.args;
                };
                const rgb = (hex: string) => [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
                for (const [name, color] of [["rg", fillHex], ["RG", strokeHex]] as const) {
                  const args = argsFor(name);
                  for (const [index, value] of rgb(color).entries()) expect(Number(args[index])).toBeCloseTo(value, 3);
                }
                expect(argsFor("w")).toEqual([1.5]);
                expect(argsFor("d")).toEqual([[11.339, 8.504], 0]);
                const state = argsFor("gs")[0];
                expect(state).toBe("/GSFill0_75");
                const resource = /\/GSFill0_75 (\d+) 0 R/.exec(object);
                expect(pdf.objects.get(Number(resource?.[1]))).toMatch(/\/ca 0\.75\b/);
                expect(ops[paint + 1]?.op).toBe("Q");
              }
            } finally {
              rmSync(directory, { force: true, recursive: true });
            }
          }
        }
      }
      const requests: Extract<VscodeToExtensionMessage, { type: "outputPreviewPlanRequest" }>[] = [];
      const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 800, 600)
      );
      const view = render(createElement(OutputPreviewApp, { api: { postMessage: (message) => {
        if (message.type === "outputPreviewPlanRequest") requests.push(message);
      } } }));
      const post = (data: unknown) => act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(data)) }));
      });
      try {
        post({ type: "replaceTextDocument", sourceText: source, documentVersion: sourceRevision, hostDocumentUri: rootId });
        post({
          type: "multiDocumentGraphPublication", status: "current", hostDocumentUri: rootId,
          documentVersion: sourceRevision, graph: vscodeMultiDocumentGraphSnapshot(graph, sourceRevision),
          canvasRuntime: projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: sourceRevision }),
          outputPreview: { sequence: sourceRevision, sourceEditing: serializeSourceEditingDocument(compiled) }
        });
        for (const kind of ["print", "svg"] as const) {
          const output = kind === "print" ? compiled.document.printOutputs[0]! : compiled.document.svgOutputs[0]!;
          const outputKey = `${kind}:${output.id}`;
          const select = view.getByRole("combobox");
          fireEvent.change(select, { target: { value: outputKey } });
          const request = await waitFor(() => {
            const match = requests.filter(candidate => candidate.outputKey === outputKey).at(-1);
            if (!match) throw new Error(`Output Preview did not request ${outputKey}`);
            return match;
          });
          post({
            type: "outputPreviewPlanResult", requestId: request.requestId,
            graphAuthority: request.graphAuthority, plan: rustPlans.get(kind)
          });
          await waitFor(() => {
            const plane = view.getByLabelText("Output preview");
            const paths = [...plane.querySelectorAll('path[data-output-preview-layer="geometry"]')];
            expect(paths).toHaveLength(2);
            const [fillPath, strokePath] = paths;
            expect(fillPath!.getAttribute("fill")).toBe(fillHex);
            expect(fillPath!.getAttribute("fill-opacity")).toBe("0.75");
            expect(strokePath!.getAttribute("stroke")).toBe(strokeHex);
            expect(strokePath!.getAttribute("stroke-dasharray")).toBe("6 4");
            const data = fillPath!.getAttribute("d")!;
            expect(data.match(/[MLZ]/g)).toEqual(["M", "L", "L", "L", "Z"]);
            const coords = (path: string) => path.trim().split(/\s+/).filter(value => /^[+-]?[\d.]/.test(value)).map(Number);
            const [x1, y1, x2, y2, x3, y3, x4, y4] = coords(data) as [number, number, number, number, number, number, number, number];
            const zoom = (y1 - y3) / 10;
            expect(zoom).toBeGreaterThan(0);
            expect(x2 - x1).toBeCloseTo((endX - 2) * zoom, 4);
            expect(y2).toBeCloseTo(y1, 4);
            expect(x3).toBeCloseTo(x1, 4);
            expect([x4, y4]).toEqual([x1, y1]);
            expect(coords(strokePath!.getAttribute("d")!)).toEqual([x1, y1, x2, y2, x2, y2, x3, y3, x3, y3, x1, y1]);
            expect(Number(strokePath!.getAttribute("stroke-width"))).toBeCloseTo((2 * 25.4 / 96) * zoom, 4);
          });
        }
      } finally {
        view.unmount();
        bounds.mockRestore();
      }
    }
    expect(caseIds.get("brown")?.helper).toBe(caseIds.get("green")?.helper);
    expect(caseIds.get("brown")?.palette).not.toBe(caseIds.get("green")?.palette);
  }, 125_000);

  it("compiles and evaluates a fully-qualified Module export edge target (#1702)", async () => {
    const { compiled } = await compileIssue1702Edge("body_front::seam::corner.copy2#end");
    const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
    expect(errors, JSON.stringify(compiled.diagnostics, null, 2)).toEqual([]);
    expect(compiled.document).not.toBeNull();
    if (!compiled.document) return;
    issue1702TargetOwner(compiled, issue1702Library.documentId, "body_front::seam::corner.copy2#end");
    assertIssue1702Geometry(compiled, evaluateCompiled(compiled));
    assertIssue1702Geometry(compiled, evaluateCompiledWithRust(compiled));
  });

  it("keeps the short Module export edge selector as a working control (#1702)", async () => {
    const { compiled } = await compileIssue1702Edge("corner.copy2#end");
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
    if (!compiled.document) return;
    issue1702TargetOwner(compiled, issue1702Library.documentId, "corner.copy2#end");
    assertIssue1702Geometry(compiled, evaluateCompiled(compiled));
    assertIssue1702Geometry(compiled, evaluateCompiledWithRust(compiled));
  });

  it("preserves lexical shadowing, distinct same-name instances, and absolute Module qualification (#1702)", async () => {
    for (const selector of [
      "body_front::seam::corner.copy2#end",
      "corner.copy2#end",
      "::body_front::seam::corner.copy2#end"
    ]) {
      const { compiled } = await compileIssue1702ShadowEdge(selector);
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error"), selector).toEqual([]);
      expect(compiled.document).not.toBeNull();
      if (!compiled.document || !compiled.moduleMaterialization) continue;
      const { instance, entry } = issue1702TargetOwner(compiled, issue1702Library.documentId, selector);
      const copyEntries = compiled.moduleMaterialization.executionStatements.filter(candidate =>
        candidate.origin?.kind === "moduleBody" &&
        candidate.origin.sourceDocumentId === issue1702Library.documentId &&
        candidate.sourceStatementId === entry.sourceStatementId
      );
      expect(copyEntries).toHaveLength(3);
      expect(new Set(copyEntries.map(candidate => candidate.instancePath.join("/"))).size).toBe(3);
      expect(entry.instancePath).toEqual([instance.statementId]);
      const unrelatedIndex = compiled.statements.findIndex(statement =>
        statement.kind === "element" && statement.name === "unrelated"
      );
      const upperIndex = compiled.statements.findIndex(statement =>
        statement.kind === "element" && statement.name === "upper"
      );
      const unrelated = compiled.sourceElementsByStatementIndex.get(unrelatedIndex)!;
      const upper = compiled.sourceElementsByStatementIndex.get(upperIndex)!;
      for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.geometryValueErrors).toEqual([]);
        expect(evaluation.computedGeometry.get(entry.runtimeElementId)).toMatchObject({
          start: { x: 0, y: 0 },
          end: { x: 5, y: 0 }
        });
        expect(evaluation.computedGeometry.get(upper.id)).toMatchObject({
          start: { x: 5, y: 0 },
          end: { x: 5, y: 10 }
        });
        expect(evaluation.computedGeometry.get(unrelated.id)).toMatchObject({
          start: { x: 30, y: 30 },
          end: { x: 40, y: 30 }
        });
        for (const sibling of copyEntries.filter(candidate => candidate.runtimeElementId !== entry.runtimeElementId)) {
          expect(evaluation.computedGeometry.get(sibling.runtimeElementId)).toMatchObject({
            start: { x: 0, y: 0 },
            end: { x: 10, y: 0 }
          });
        }
      }
    }
  });

  it("compiles an edge selector produced from a fully-qualified Reference Pick candidate (#1671)", async () => {
    const root = rootSource("issue-1702-pick-root", `nui 1\nimport "./copy2_lib.nui" as lib\nnamespace body_front {\n  line unrelated = segment(start: (30, 30), end: (40, 30))\n  namespace seam {\n    line upper = segment(start: (5, -10), end: (5, 10))\n    instance corner = lib::Copy2()\n    // Reference Pick edge insertion point\n  }\n}`);
    const dependencies = new Map([[`${root.documentId}|./copy2_lib.nui`, issue1702Library]]);
    const picked = await compileImported(root, dependencies, undefined, undefined, true);
    expect(picked.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(picked.compiled.document).not.toBeNull();
    if (!picked.compiled.document) return;
    const pickEvaluation = evaluateCompiled(picked.compiled);
    const candidate = referencePickCandidates({ compiled: picked.compiled, evaluation: pickEvaluation, target: null, stagedAuthoredMembers: true })
      .find(item => item.options.some(option =>
        option.kind === "point" &&
        option.reference.base === "body_front::seam::corner::copy2" &&
        option.reference.pointKey === "end"
      ));
    const endpoint = candidate?.options.find(option =>
      option.kind === "point" && option.reference.base === "body_front::seam::corner::copy2" && option.reference.pointKey === "end"
    );
    expect(endpoint?.kind).toBe("point");
    if (!endpoint || endpoint.kind !== "point") return;
    const selector = referencePickAuthoredText(endpoint.reference, undefined, true);
    expect(parseDslAuthoredGeometryOperandReference(selector)).not.toBeNull();
    expect(selector).toBe("body_front::seam::corner.copy2#end");
    const rootWithEdge = rootSource("issue-1702-pick-root", root.normalizedSource.replace(
      "    // Reference Pick edge insertion point",
      `    edge [\n      ${selector},\n      upper#start\n    ](index: 0)`
    ));
    const { compiled } = await compileImported(rootWithEdge, dependencies, undefined, undefined, true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
    if (!compiled.document) return;
    issue1702TargetOwner(compiled, issue1702Library.documentId, selector);
    assertIssue1702Geometry(compiled, evaluateCompiled(compiled));
    assertIssue1702Geometry(compiled, evaluateCompiledWithRust(compiled));
  });

  it("rejects invalid, ambiguous, private, and missing qualified Module export paths (#1702)", async () => {
    const expectRejectedEdge = (compiled: ReturnType<typeof compileDslDocument>) => {
      const edgeIndex = compiled.statements.findIndex(statement =>
        statement.kind === "transformation" && statement.construction === "edge"
      );
      expect(edgeIndex).toBeGreaterThanOrEqual(0);
      expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error"),
        JSON.stringify(compiled.diagnostics, null, 2)).toBe(true);
      expect(compiled.transformationRecipes?.some(recipe =>
        recipe.sourceStatementIndex === edgeIndex && recipe.construction === "edge"
      )).not.toBe(true);
      expect(compiled.runtimeTransformationRecipes?.some(recipe =>
        recipe.sourceStatementIndex === edgeIndex && recipe.construction === "edge"
      )).not.toBe(true);
    };

    const invalid = await compileIssue1702Edge("body_front::missing::corner.copy2#end");
    const invalidParsed = parseDslAuthoredGeometryOperandReference("body_front::missing::corner.copy2#end");
    expect(invalidParsed).not.toBeNull();
    expect(invalid.compiled.diagnostics.some(diagnostic => diagnostic.code === "unresolved-transformation-target")).toBe(true);
    expectRejectedEdge(invalid.compiled);

    for (const selector of ["corner::copy2#end", "corner.copy2.end"]) {
      const legacy = await compileIssue1702Edge(selector);
      expectRejectedEdge(legacy.compiled);
    }

    const ambiguousRoot = rootSource("issue-1702-ambiguous-root", `nui 1\nimport "./copy2_lib.nui" as lib\nnamespace body_front {\n  namespace seam {\n    instance corner = lib::Copy2()\n  }\n}\nnamespace body_front {\n  namespace seam {\n    instance corner = lib::Copy2()\n  }\n}\nline upper = segment(start: (5, -10), end: (5, 10))\nedge [body_front::seam::corner.copy2#end, upper#start](index: 0)`);
    const ambiguous = await compileImported(ambiguousRoot, new Map([[
      `${ambiguousRoot.documentId}|./copy2_lib.nui`,
      issue1702Library
    ]]), undefined, undefined, true);
    const ambiguousEdgeIndex = ambiguous.compiled.statements.findIndex(statement =>
      statement.kind === "transformation" && statement.construction === "edge"
    );
    const ambiguousPath = resolveSourceLexicalPath(ambiguous.compiled.sourceLexicalNamespace!, ambiguousEdgeIndex, {
      absolute: false,
      segments: ["body_front", "seam", "corner"]
    });
    expect(ambiguousPath.kind).toBe("ambiguous");
    expect(ambiguous.compiled.diagnostics.some(diagnostic => diagnostic.code === "source-namespace-collision")).toBe(true);
    expectRejectedEdge(ambiguous.compiled);

    const privateLibrary = savedSource("issue-1702-private-library", "sha256:issue-1702-private-library", `nui 1\nexport module Public() {\n  line Visible = segment(start: (0, 0), end: (10, 0))\n  line Private = segment(start: (0, 10), end: (10, 10))\n  export { Visible: Visible }\n}`);
    const privateRoot = (selector: string, id: string) => rootSource(id, `nui 1\nimport "./private_lib.nui" as lib\nnamespace G {\n  line upper = segment(start: (5, -10), end: (5, 10))\n  instance corner = lib::Public()\n  edge [${selector}, upper#start](index: 0)\n}`);
    for (const [selector, id] of [["corner.Private#end", "issue-1702-private-root"], ["corner.Missing#end", "issue-1702-missing-root"]]) {
      const rootForExport = privateRoot(selector, id);
      const compiled = await compileImported(rootForExport, new Map([[
        `${rootForExport.documentId}|./private_lib.nui`,
        privateLibrary
      ]]), undefined, undefined, true);
      expect(
        compiled.compiled.diagnostics.some(diagnostic => diagnostic.code === "unresolved-transformation-target"),
        `${selector}: ${JSON.stringify(compiled.compiled.diagnostics, null, 2)}`
      ).toBe(true);
      expectRejectedEdge(compiled.compiled);
    }
  });

  it("evaluates the imported exported-line edge owner in TS and Rust (#1670)", async () => {
    const library = savedSource("edge-export-library", "sha256:issue-1670-edge-export-library", [
      "nui 1",
      "",
      "export module ExportLine() {",
      "  line side = segment(",
      "    start: (0, 0),",
      "    end: (10, 0),",
      "  )",
      "  export { side: side }",
      "}"
    ].join("\n"));
    const root = rootSource("edge-export-root", [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "",
      "point unrelated = coordinate(x: 100, y: 100)",
      "",
      "line bottom = segment(",
      "  start: (5, -10),",
      "  end: (5, 10),",
      ")",
      "",
      "instance concave_notch = lib::ExportLine()",
      "",
      "edge [",
      "  concave_notch.side#end,",
      "  bottom#start",
      "](index: 0)"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./edge_export_lib.nui`, library]]), undefined, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.code === "transformation-target-kind-incompatible")).toEqual([]);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const evaluationOptions = buildEvaluationOptions({
      compiledDocument: {
        ...compiled,
        document: compiled.document,
        statementMap: compiled.statementMap,
        majorVersion: compiled.majorVersion
      },
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    });
    const ts = evaluateCompiled(compiled);
    const rust = evaluationPayloadToResult(evaluateWithRustOptions(
      process.cwd(),
      compiled.document.elements,
      evaluationOptions
    ));
    const side = compiled.document.elements.find(element => element.name === "side");
    const bottom = compiled.document.elements.find(element => element.name === "bottom");
    const unrelated = compiled.document.elements.find(element => element.name === "unrelated");

    expect(side).toBeDefined();
    expect(bottom).toBeDefined();
    expect(unrelated).toBeDefined();
    for (const evaluation of [ts, rust]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors).toEqual([]);
      expect(side && evaluation.computedGeometry.get(side.id)).toMatchObject({
        kind: "line",
        start: { x: 0, y: 0 },
        end: { x: 5, y: 0 }
      });
      expect(bottom && evaluation.computedGeometry.get(bottom.id)).toMatchObject({
        kind: "line",
        start: { x: 5, y: 0 },
        end: { x: 5, y: 10 }
      });
      expect(unrelated && evaluation.computedGeometry.get(unrelated.id)).toMatchObject({
        kind: "point",
        x: 100,
        y: 100
      });
    }
  });

  it("projects root Layer declarations for the Issue #1621 imported-instance fixture", async () => {
    const library = savedSource("file:///workspace/modules/layer_probe.nui", "sha256:issue-1621-layer-probe", `nui 1

export module Probe(x: number) {
  point marker = coordinate(x: x, y: 0)
}
`);
    const rootText = (instanceLine: string) => `nui 1

import "../modules/layer_probe.nui" as probe

layer seam_layer

${instanceLine}
`;
    const activeRoot = rootSource("file:///workspace/patterns/f12-mini.nui", rootText("instance N = probe::Probe(x: 10)"));
    const dependencies = new Map([[`${activeRoot.documentId}|../modules/layer_probe.nui`, library]]);
    const active = await compileImported(activeRoot, dependencies);
    expect(active.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(active.compiled.document?.elements.some((element) => element.name === "marker")).toBe(true);

    const activeSnapshot = projectVscodeMultiDocumentCanvasRuntime({
      graph: active.graph,
      compiled: active.compiled,
      graphRevision: 42
    });
    expect(activeSnapshot).not.toBeNull();
    expect(activeSnapshot?.rootDocumentId).toBe(activeRoot.documentId);
    expect(activeSnapshot?.rootSourceRevision).toBe(activeRoot.sourceRevision);
    // This is the earliest graph-to-Canvas source boundary: Fixture A's empty
    // root Layer must travel beside its imported Module materialization.
    expect(activeSnapshot?.modulePresentation.layerSourceDocuments).toContainEqual(expect.objectContaining({
      documentId: activeRoot.documentId,
      declarations: [expect.objectContaining({ name: "seam_layer" })]
    }));
    const serializedPresentation = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(activeSnapshot!)));
    expect(serializedPresentation).toMatchObject({
      graphRevision: 42,
      rootDocumentId: activeRoot.documentId,
      rootSourceRevision: activeRoot.sourceRevision
    });
    expect(serializedPresentation.layerSourceDocuments).toEqual(activeSnapshot?.modulePresentation.layerSourceDocuments);

    const staleRoot = { ...activeRoot, sourceRevision: activeRoot.sourceRevision - 1 };
    const stale = await compileImported(staleRoot, dependencies);
    expect(projectVscodeMultiDocumentCanvasRuntime({
      graph: active.graph,
      compiled: stale.compiled,
      graphRevision: 42
    })).toBeNull();

    const activeContext = active.compiled.moduleRuntimeContext!;
    const revisionMismatchContext: NonNullable<typeof active.compiled.moduleRuntimeContext> = {
      ...activeContext,
      documentFor: (documentId) => {
        const runtimeDocument = activeContext.documentFor(documentId);
        if (
          documentId !== activeContext.rootDocumentId ||
          !runtimeDocument ||
          runtimeDocument.source.kind !== "root-current"
        ) return runtimeDocument;
        return {
          ...runtimeDocument,
          source: {
            ...runtimeDocument.source,
            sourceRevision: active.graph.rootSource.sourceRevision + 1
          }
        };
      }
    };
    const revisionMismatchCompiled = {
      ...active.compiled,
      moduleRuntimeContext: revisionMismatchContext
    };
    expect(active.graph.valid).toBe(true);
    expect(revisionMismatchContext.valid).toBe(true);
    expect(revisionMismatchContext.graph).toBe(active.graph);
    expect(revisionMismatchContext.rootDocumentId).toBe(active.graph.rootDocumentId);
    const mismatchedRootSource = revisionMismatchContext.documentFor(revisionMismatchContext.rootDocumentId)?.source;
    expect(mismatchedRootSource?.kind).toBe("root-current");
    if (mismatchedRootSource?.kind !== "root-current") throw new Error("Expected the graph root source snapshot");
    expect(mismatchedRootSource.sourceRevision).not.toBe(active.graph.rootSource.sourceRevision);
    expect(projectVscodeMultiDocumentCanvasRuntime({
      graph: active.graph,
      compiled: revisionMismatchCompiled,
      graphRevision: 42
    })).toBeNull();

    const controlRoot = rootSource(
      "file:///workspace/patterns/f12-mini.nui",
      rootText("// instance N = probe::Probe(x: 10)")
    );
    const control = await compileImported(controlRoot, dependencies);
    expect(projectVscodeMultiDocumentCanvasRuntime({
      graph: control.graph,
      compiled: control.compiled,
      graphRevision: 43
    })).toBeNull();
    const controlPresentation = projectCanvasLayerPresentation({
      compiledDocument: control.compiled,
      elements: control.compiled.document!.elements,
      evaluation: evaluateCompiled(control.compiled)
    });
    expect(controlPresentation.layers.map((layer) => layer.name)).toEqual(["default", "seam_layer"]);
  });

  it("keeps Fixture B root and imported memberships independent through JSON transport", async () => {
    const rootText = `nui 1

import "../modules/layer_probe.nui" as probe

layer seam_layer

point root_marker in seam_layer = coordinate(
  x: 0,
  y: 20,
)

point root_default = coordinate(
  x: -10,
  y: 20,
)

instance N = probe::Probe(x: 11)
`;
    const root = {
      ...rootSource("file:///workspace/patterns/f12-mini.nui", rootText),
      sourceRevision: 7
    };
    const library = savedSource("file:///workspace/modules/layer_probe.nui", "sha256:issue-1621-fixture-b", `nui 1

export module Probe(x: number) {
  layer module_layer

  point marker in module_layer = coordinate(
    x: x,
    y: 0,
  )
}
`);
    const fixture = await compileImported(root, new Map([[`${root.documentId}|../modules/layer_probe.nui`, library]]));
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const snapshot = projectVscodeMultiDocumentCanvasRuntime({
      graph: fixture.graph,
      compiled: fixture.compiled,
      graphRevision: 71
    });
    expect(snapshot).not.toBeNull();
    expect(snapshot?.rootSourceRevision).toBe(7);
    const runtime = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot!)));
    const rootSourceDocument = runtime.layerSourceDocuments.find((sourceDocument) =>
      sourceDocument.documentId === root.documentId
    );
    const importedSourceDocument = runtime.layerSourceDocuments.find((sourceDocument) =>
      sourceDocument.documentId === library.documentId
    );
    expect(rootSourceDocument?.declarations.map((declaration) => declaration.name)).toEqual(["seam_layer"]);
    expect(importedSourceDocument?.declarations.map((declaration) => declaration.name)).toEqual(["module_layer"]);

    const rootMarker = runtime.elements.find((element) => element.name === "root_marker")!;
    const rootDefault = runtime.elements.find((element) => element.name === "root_default")!;
    const importedMarker = runtime.elements.find((element) => element.name === "marker")!;
    const unmappedImportedMarker = { ...importedMarker, id: "runtime-unmapped-imported-marker", name: "unmapped_marker" };
    expect(rootSourceDocument?.membershipsByElementId).toContainEqual([
      rootMarker.id,
      expect.objectContaining({ layerName: "seam_layer" })
    ]);
    expect(rootSourceDocument?.membershipsByElementId).toContainEqual([
      rootDefault.id,
      expect.objectContaining({ layerName: "default" })
    ]);
    expect(importedSourceDocument?.membershipsBySourceStatementId).toContainEqual([
      expect.any(String),
      expect.objectContaining({ layerName: "module_layer" })
    ]);

    const lastGoodRoot = compileDslDocument(
      "nui 1\nlayer previous_last_good\npoint Old = coordinate(x: 0, y: 0)"
    );
    expect(runtime.revealMaterialization).toBeDefined();
    const revealMaterialization = runtime.revealMaterialization!;
    const importedMarkerOrigin = revealMaterialization.originByRuntimeElementId.get(importedMarker.id)!;
    const projectionMaterialization = {
      ...revealMaterialization,
      originByRuntimeElementId: new Map([
        ...revealMaterialization.originByRuntimeElementId,
        [unmappedImportedMarker.id, {
          ...importedMarkerOrigin,
          sourceDocumentId: documentIdFromHost("file:///workspace/modules/unmapped_layer_probe.nui")
        }]
      ])
    };
    const basePresentation = projectCanvasLayerPresentation({
      compiledDocument: lastGoodRoot,
      sourceDocuments: runtime.layerSourceDocuments,
      moduleMaterialization: projectionMaterialization,
      elements: [...runtime.elements, unmappedImportedMarker],
      evaluation: evaluateCompiled(fixture.compiled)
    });
    expect(basePresentation.layers.map((layer) => layer.name)).toEqual(["default", "seam_layer", "module_layer"]);
    expect(revealMaterialization.rootDocumentId).toBe(runtime.rootDocumentId);
    const layerFor = (name: string) => basePresentation.layers.find((layer) => layer.name === name)!;
    const drawableIds = new Set([rootMarker.id, rootDefault.id, importedMarker.id, unmappedImportedMarker.id]);
    expect(basePresentation.unmappedModuleDrawableIds.has(unmappedImportedMarker.id)).toBe(true);
    expect(canvasLayerVisibleElementIds(drawableIds, {
      ...basePresentation,
      hiddenLayerIds: new Set([layerFor("default").id])
    })).toEqual(new Set([rootMarker.id, importedMarker.id]));
    expect(canvasLayerVisibleElementIds(drawableIds, {
      ...basePresentation,
      hiddenLayerIds: new Set([layerFor("seam_layer").id])
    })).toEqual(new Set([rootDefault.id, importedMarker.id]));
    expect(canvasLayerVisibleElementIds(drawableIds, {
      ...basePresentation,
      hiddenLayerIds: new Set([layerFor("module_layer").id])
    })).toEqual(new Set([rootMarker.id, rootDefault.id]));

    const implicitLibrary = savedSource("file:///workspace/modules/layer_probe.nui", "sha256:issue-1621-implicit-default", `nui 1

export module Probe(x: number) {
  point marker = coordinate(x: x, y: 0)
}
`);
    const implicitFixture = await compileImported(root, new Map([[`${root.documentId}|../modules/layer_probe.nui`, implicitLibrary]]));
    const implicitSnapshot = projectVscodeMultiDocumentCanvasRuntime({
      graph: implicitFixture.graph,
      compiled: implicitFixture.compiled,
      graphRevision: 72
    });
    expect(implicitSnapshot).not.toBeNull();
    const implicitRuntime = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(implicitSnapshot!)));
    const implicitSources = implicitRuntime.layerSourceDocuments;
    expect(implicitRuntime.revealMaterialization?.rootDocumentId).toBe(implicitRuntime.rootDocumentId);
    const implicitPresentation = projectCanvasLayerPresentation({
      compiledDocument: lastGoodRoot,
      sourceDocuments: implicitSources,
      moduleMaterialization: implicitRuntime.revealMaterialization,
      elements: implicitRuntime.elements,
      evaluation: evaluateCompiled(implicitFixture.compiled)
    });
    expect(implicitPresentation.layers.map((layer) => layer.name)).toEqual(["default", "seam_layer"]);
    const implicitRootDefault = implicitRuntime.elements.find((element) => element.name === "root_default")!;
    const implicitRootMarker = implicitRuntime.elements.find((element) => element.name === "root_marker")!;
    const implicitImportedMarker = implicitRuntime.elements.find((element) => element.name === "marker")!;
    const defaultLayer = implicitPresentation.layers.find((layer) => layer.name === "default")!;
    expect(canvasLayerVisibleElementIds(new Set([
      implicitRootDefault.id,
      implicitRootMarker.id,
      implicitImportedMarker.id
    ]), {
      ...implicitPresentation,
      hiddenLayerIds: new Set([defaultLayer.id])
    })).toEqual(new Set([implicitRootMarker.id]));
  });

  it("picks imported Module endpoints from the completed invocation without comparing different documents' source indexes (#1567)", async () => {
    const library = savedSource("pick-library", "sha256:pick-library", `nui 1
const padding: number = 9
export module M(width: number) {
 line Out = segment(start: (0, 0), end: (width, 0))
 move Out(from: (0, 0), to: (10, 0))
 reverse Out()
  export { Out: Out }
}`);
    const root = rootSource("pick-root", `nui 1
import "./library.nui" as lib
instance Use = lib::M(width: 100)
point P = from(source: Use.Out#end)`);
    const cache = new SavedDocumentArtifactCache();
    const { compiled, graph } = await compileImported(root, new Map([["pick-root|./library.nui", library]]), cache, undefined, true);
    expect(compiled.diagnostics).toEqual([]);
    const target = queryDslReferencePickTarget({ source: root, position: root.normalizedSource.indexOf("Use.Out#end"),
      semantic: { sourceRevision: root.sourceRevision, sourceText: root.normalizedSource, compiled } })!;
    const ts = evaluateCompiled(compiled);
    const rust = evaluationPayloadToResult(evaluateWithRustOptions(process.cwd(), compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: 1 }, evaluationLimitIndex: undefined })));
    expect(referencePickCandidates({ compiled: { ...compiled, moduleRuntimeContext: undefined }, evaluation: ts, target, stagedAuthoredMembers: true })
      .flatMap(candidate => candidate.options).some(option => option.reference.base === "Use::Out")).toBe(false);
    for (const evaluation of [ts, rust]) {
      expect(evaluation.errors).toEqual([]);
      const candidate = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true }).find(candidate => candidate.options.some(option => option.reference.base === "Use::Out"))!;
      expect(candidate.options).toContainEqual(expect.objectContaining({ reference: { base: "Use::Out", pointKey: "end", authoredMember: { receiver: "Use", name: "Out" } }, point: expect.objectContaining({ x: 10, y: 0 }) }));
      const point = compiled.document!.elements.find(element => element.name === "P")!;
      expect(evaluation.computedGeometry.get(point.id)).toMatchObject({ x: 10, y: 0 });
      expect(sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap! }, candidate.elementId)?.sourceDocumentId).toBe(library.documentId);
    }
    const changedLibrary = savedSource("pick-library", "sha256:pick-library-edited", library.normalizedSource.replace("to: (10, 0)", "to: (20, 0)"));
    const { compiled: changed } = await compileImported(root, new Map([["pick-root|./library.nui", changedLibrary]]), cache,
      graph.nodes.get(root.documentId)!.artifact.statementIdByStatementIndex, true);
    expect(evaluateCompiled(changed).computedGeometry.get(changed.document!.elements.find(element => element.name === "P")!.id))
      .toMatchObject({ x: 20, y: 0 });
    const position = root.normalizedSource.indexOf("Use.Out#end");
    const currentTarget = queryDslReferencePickTarget({ source: root, position,
      semantic: { sourceRevision: root.sourceRevision, sourceText: root.normalizedSource, compiled: changed } })!;
    expect(currentTarget.sourceAnchor.statementId).toBe(target.sourceAnchor.statementId);
    const uri = "file:///pick-root.nui";
    for (const [current, status] of [[compiled, "started"], [changed, "stale"]] as const) {
      const started = startVscodeReferencePickCanvasSession({ source: root, compiled: current, evaluation: ts, evaluationIsCurrent: false,
        authoritativeDocumentUri: uri, authoritativeDocumentVersion: 1,
        request: { type: "referencePickStartRequest", requestId: 1, documentUri: uri, documentVersion: 1,
          normalizedSourceOffset: position, targetProof: referencePickTargetProofFor(root.normalizedSource, currentTarget)! },
        candidateSnapshot: { source: root, compiled, evaluation: ts } });
      expect(started.result.status).toBe(status);
    }
  });
  it("#1789 offers a proven imported Module export to a target in another group", async () => {
    const library = savedSource("issue-1789-library", "sha256:issue-1789-library", `nui 1
export module M() {
  line Out = segment(start: (0, 0), end: (60, 0))
  point Mark = coordinate(x: 15, y: 12)
  line Private = segment(start: (0, 10), end: (60, 10))
  export { Out: Out, Mark: Mark }
}`);
    const root = rootSource("issue-1789-root", `nui 1
import "./pick_lib.nui" as lib
instance Top = lib::M()
namespace G {
  instance I = lib::M()
}
namespace H {
  instance Same = lib::M()
  line Base = segment(start: (0, 30), end: (60, 30))
  path Probe = from(source: Base)
  point TargetEnd = from(source: Base#end)
}
namespace Later {
  instance Future = lib::M()
}`);
    const deps = new Map([[`${root.documentId}|./pick_lib.nui`, library]]);
    const { compiled } = await compileImported(root, deps, undefined, undefined, true);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluateCompiled(compiled);
    expect(evaluation.errors).toEqual([]);
    const edited = rootSource("issue-1789-root", root.normalizedSource.replace("source: Base", "source: G::I.Out"));
    const { compiled: manual } = await compileImported(edited, deps, undefined, undefined, true);
    expect(manual.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluatedManual = evaluateCompiled(manual);
    expect(evaluatedManual.errors).toEqual([]);
    const probe = manual.document!.elements.find(element => element.name === "Probe");
    expect(probe).toBeDefined();
    expect(evaluatedManual.computedGeometry.get(probe!.id))
      .toBeDefined();

    const position = root.normalizedSource.indexOf("source: Base") + "source: ".length;
    const target = queryDslReferencePickTarget({ source: root, position,
      semantic: { sourceRevision: root.sourceRevision, compiled } });
    expect(target).not.toBeNull();
    const browse = referencePickCandidates({ compiled, evaluation, target: null, stagedAuthoredMembers: true }).flatMap(candidate => candidate.options);
    expect(browse.some(option => option.reference.base === "G::I::Out")).toBe(true);
    const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
    const bases = candidates.flatMap(candidate => candidate.options.map(option => option.reference.base));
    expect(bases).toEqual(expect.arrayContaining(["Top::Out", "Same::Out"]));
    const crossGroup = candidates.filter(candidate =>
      candidate.options.some(option => option.reference.base === "G::I::Out"));
    expect(crossGroup).toHaveLength(1);
    expect(bases.some(base => base.endsWith("::Private") || base.includes("Future"))).toBe(false);
    expect(browse.some(option => option.reference.base === "Later::Future::Out")).toBe(true);
    const pointTarget = queryDslReferencePickTarget({ source: root, position: root.normalizedSource.indexOf("Base#end"),
      semantic: { sourceRevision: root.sourceRevision, compiled } });
    expect(pointTarget).not.toBeNull();
    const pointCandidates = referencePickCandidates({ compiled, evaluation, target: pointTarget, stagedAuthoredMembers: true }).flatMap(c => c.options);
    expect(pointCandidates).toContainEqual(expect.objectContaining({
      reference: { base: "G::I::Out", pointKey: "end", authoredMember: { receiver: "G::I", name: "Out" } }, point: expect.objectContaining({ x: 60, y: 0 })
    }));
    expect(pointCandidates).toContainEqual(expect.objectContaining({
      reference: { base: "G::I::Mark", authoredMember: { receiver: "G::I", name: "Mark" } }, point: expect.objectContaining({ x: 15, y: 12 })
    }));
    const origin = compiled.moduleMaterialization!.originByRuntimeElementId.get(crossGroup[0]!.elementId);
    const expected = resolveSourceLexicalPath(compiled.sourceLexicalNamespace!, target!.sourceAnchor.statementIndex,
      { absolute: false, segments: ["G", "I"] });
    expect(expected.kind).toBe("resolved");
    if (expected.kind !== "resolved") throw new Error("legal instance path not resolved");
    expect(origin?.instancePath.at(-1)).toBe(expected.declaration.statementId);
    expect(sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap! }, crossGroup[0]!.elementId)?.sourceDocumentId)
      .toBe(library.documentId);
    const proof = referencePickTargetProofFor(root.normalizedSource, target!)!;
    const uri = "file:///issue-1789-root.nui";
    const opened = startVscodeReferencePickCanvasSession({
      source: root, compiled, evaluation, authoritativeDocumentUri: uri,
      authoritativeDocumentVersion: 1, evaluationIsCurrent: true,
      request: { type: "referencePickStartRequest", requestId: 1789, documentUri: uri, documentVersion: 1,
        normalizedSourceOffset: position, targetProof: proof }
    });
    expect(opened.result.status).toBe("started");
    if (!opened.session || opened.result.status !== "started") throw new Error("Pick did not start");
    const hit = opened.session.candidates.find(candidate => candidate.elementId === crossGroup[0]!.elementId);
    const option = hit?.options.find(option => option.kind === "geometry" && option.reference.base === "G::I::Out");
    if (!hit || !option) throw new Error("cannot select the exact cross-group export");
    const draft = selectVscodeReferencePickCanvasDraft(opened.session, referencePickHoverForCanvasOption(hit, option));
    const { result } = confirmVscodeReferencePickCanvasSession(draft);
    if (result?.resultKind !== "geometry") throw new Error("Pick did not confirm a geometry reference");
    expect(result.references).toEqual([{ base: "G::I::Out", authoredMember: { receiver: "G::I", name: "Out" } }]);
    const plan = planVscodeReferencePickSourceEdit({
      source: root, compiled, normalizedSourceOffset: position, targetProof: proof,
      references: result.references, allowedCandidateReferences: opened.result.candidateReferences
    });
    expect(plan?.range).toEqual({ from: position, to: position + "Base".length });
    const confirmed = root.normalizedSource.slice(0, plan!.range.from) + plan!.replacement +
      root.normalizedSource.slice(plan!.range.to);
    expect(confirmed).toEqual(edited.normalizedSource);
    const { compiled: recompiled } = await compileImported(rootSource("issue-1789-root", confirmed), deps, undefined, undefined, true);
    expect(recompiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const resultingProbe = recompiled.document!.elements.find(element => element.name === "Probe")!;
    expect(evaluateCompiled(recompiled).computedGeometry.get(resultingProbe.id)).toMatchObject({
      start: { x: 0, y: 0 }, end: { x: 60, y: 0 }
    });
  });

  it("Browse qualifies imported Module exports from named groups without changing target-bound paths (#1671)", async () => {
    const library = savedSource("pick-group-library", "sha256:pick-group-library", `nui 1
export module M() {
  line Out = segment(start: (0, 0), end: (20, 0))
  line Private = segment(start: (0, 10), end: (20, 10))
  export { Out: Out }
}`);
    const root = rootSource("pick-group-root", `nui 1
import "./pick_group_lib.nui" as lib
instance Root = lib::M()
namespace G1 {
  instance I = lib::M()
  const Proof: line = I.Out
  line Use = offset(sources: [I.Out], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)
  line Ordinary = segment(start: (0, 30), end: (20, 30))
}
namespace G2 {
  instance I = lib::M()
  line Ordinary = segment(start: (0, 40), end: (20, 40))
}
layer HiddenLayer
instance Hidden in HiddenLayer = lib::M()
if (false) {
 instance Disabled = lib::M()
}`);
    const { compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./pick_group_lib.nui`, library]]), undefined, undefined, true
    );
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
    if (!compiled.document || !compiled.moduleMaterialization || !compiled.sourceLexicalNamespace) return;
    const evaluation = evaluateCompiled(compiled);
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.geometryValueErrors).toEqual([]);

    const initial = projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true});
    const hiddenLayer=initial.layers.find(layer=>layer.name==="HiddenLayer")!;
    const visible = projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true,viewOverrides:new Map([[hiddenLayer.id,{rowId:hiddenLayer.id,sourceVisible:true,visible:false}]])});
    const viewEvaluation={...evaluation,effectiveVisibleElementIds:effectiveCanvasVisibleElementIds({elements:compiled.document.elements,evaluation,canvasLayerPresentation:visible})};
    const candidates = referencePickCandidates({ compiled, evaluation:viewEvaluation, target: null, stagedAuthoredMembers: true });
    const names = candidates.flatMap(candidate => candidate.options.map(option => option.reference.base));
    expect(names).toContain("Root::Out");
    expect(names).toContain("G1::I::Out");
    expect(names).toContain("G2::I::Out");
    expect(names).not.toContain("I::Out");
    expect(candidates.flatMap(candidate => candidate.options.map(option =>
      referencePickAuthoredText(option.reference, undefined, true)))).toEqual(expect.arrayContaining([
      "Root.Out", "G1::I.Out", "G2::I.Out", "G1::Ordinary", "G2::Ordinary"
    ]));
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
    const rootCandidate = candidateFor("Root::Out");
    expect(g1).toBeDefined();
    expect(g2).toBeDefined();
    expect(rootCandidate).toBeDefined();
    if (!g1 || !g2 || !rootCandidate) return;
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
    expect(compiled.moduleMaterialization.originByRuntimeElementId.get(rootCandidate.elementId)?.instancePath.at(-1)).toBe(rootInstanceId);
    expect(g1.elementId).not.toBe(g2.elementId);
    expect(g1.options).toContainEqual(expect.objectContaining({ reference: { base: "G1::I::Out", pointKey: "end", authoredMember: { receiver: "G1::I", name: "Out" } } }));

    const position = root.normalizedSource.indexOf("sources: [I.Out]") + "sources: [".length;
    const target = queryDslReferencePickTarget({
      source: root,
      position,
      semantic: { sourceRevision: root.sourceRevision, sourceText: root.normalizedSource, compiled }
    });
    expect(target).not.toBeNull();
    if (!target) return;
    const targetBoundReferences = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true })
      .flatMap(candidate => candidate.options.map(option => option.reference.base));
    expect(targetBoundReferences).toContain("I::Out");
    expect(referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true }).flatMap(candidate =>
      candidate.options.map(option => referencePickAuthoredText(option.reference, undefined, true))
    )).toContain("I.Out");
  });
  it("preserves definition-local prefix captures through imported Module instances (#1567)", async () => {
    const library = savedSource("prefix-library", "sha256:prefix-library", `nui 1
export module Prefix(width: number) {
  line L = segment(start: (0, 0), end: (width, 0))
  const original: line = L
  const originals: line[] = [L]
  move L(from: L#start, to: (10, 0))
  const shifted: line = L
  const shifts: line[] = [L]
  reverse L()
  line Original = from(source: original)
  line Shifted = from(source: shifted)
  line ArrayOriginal = from(source: originals[0])
  line ArrayShifted = from(source: shifts[0])
  export { original: original, shifted: shifted, Original: Original, Shifted: Shifted, ArrayOriginal: ArrayOriginal, ArrayShifted: ArrayShifted }
}`);
    const root = rootSource("prefix-root", `nui 1
import "./library.nui" as lib
instance First = lib::Prefix(width: 100)
instance Second = lib::Prefix(width: 50)
module CaptureConsumer(paths: line[], points: point[]) {
  line Copied = from(source: paths[0])
  line Points = polyline(points: points, closed: false)
}
instance OriginalCopy = CaptureConsumer(paths: [First.original], points: [First.original#start, First.original#end])
instance ShiftedCopy = CaptureConsumer(paths: [Second.shifted], points: [Second.shifted#start, Second.shifted#end])
line Caller = segment(start: (0, 0), end: (2, 0))
move Caller(from: First.original#start, to: Second.shifted#end)
const callerCapture: line = Caller
line CallerPreview = from(source: callerCapture)
`);
    const { compiled } = await compileImported(root, new Map([["prefix-root|./library.nui", library]]), undefined, undefined, true);
    expect(compiled.diagnostics).toEqual([]);
    const result = evaluateCompiled(compiled);
    const rust = evaluationPayloadToResult(evaluateWithRustOptions(process.cwd(), compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: 1 }, evaluationLimitIndex: undefined
    })));
    expect(rust.errors).toEqual([]);
    expect([...rust.computedGeometry].sort()).toEqual([...result.computedGeometry].sort());
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(rust.geometryValueErrors).toEqual([]);
    for (const name of ["Caller", "CallerPreview"]) {
      const element = compiled.document!.elements.find(element => element.name === name)!;
      expect(result.computedGeometry.get(element.id)).toMatchObject({ start: { x: 60, y: 0 }, end: { x: 62, y: 0 } });
    }
    const originals = compiled.document!.elements.filter(element => element.name === "Original");
    const shifted = compiled.document!.elements.filter(element => element.name === "Shifted");
    expect(originals.map(element => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ start: expect.objectContaining({ x: 0, y: 0 }), end: expect.objectContaining({ x: 100, y: 0 }) }),
      expect.objectContaining({ start: expect.objectContaining({ x: 0, y: 0 }), end: expect.objectContaining({ x: 50, y: 0 }) })
    ]);
    expect(shifted.map(element => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ start: expect.objectContaining({ x: 10, y: 0 }), end: expect.objectContaining({ x: 110, y: 0 }) }),
      expect.objectContaining({ start: expect.objectContaining({ x: 10, y: 0 }), end: expect.objectContaining({ x: 60, y: 0 }) })
    ]);
    for (const [name, starts, ends] of [["ArrayOriginal", 0, [100, 50]], ["ArrayShifted", 10, [110, 60]]] as const) {
      const members = compiled.document!.elements.filter(element => element.name === name);
      members.forEach((element, index) => expect(result.computedGeometry.get(element.id)).toMatchObject({ start: { x: starts, y: 0 }, end: { x: ends[index], y: 0 } }));
    }
    for (const [instanceName, start, end] of [["OriginalCopy", 0, 100], ["ShiftedCopy", 10, 60]] as const) {
      const instance = compiled.document!.elements.find(element => element.name === instanceName)!;
      for (const name of ["Copied", "Points"]) {
        const element = compiled.document!.elements.find(element => element.parentGroupId === instance.id && element.name === name)!;
        expect(result.computedGeometry.get(element.id)).toMatchObject({ start: { x: start, y: 0 }, end: { x: end, y: 0 } });
      }
    }
    for (const [target, incompatible] of [
      ["paths: [First.original]", "paths: [First::original]"],
      ["First.original#start", "First.original.start"],
      ["paths: [First.original]", "paths: [First.original#start]"],
      ["paths: [First.original]", "paths: [First.Missing]"]
    ] as const) {
      const invalid = { ...root, normalizedSource: root.normalizedSource.replace(target, incompatible) };
      const { compiled: rejected } = await compileImported(invalid, new Map([["prefix-root|./library.nui", library]]), undefined, undefined, true);
      expect(rejected.document, incompatible).toBeNull();
      expect(rejected.diagnostics.some(d => d.severity === "error"), incompatible).toBe(true);
    }
  });

  it("keeps typed knot numbers on exact saved drawable Bézier occurrences (#2731)", async () => {
    const body = `export module Shape(h: number) {
  curve Wire = bezier(start: (0, 0), end: (10, 0), startAngle: 20, startLength: h,
    endAngle: .startAngle, endLength: .startLength, intermediates: [
      knot(point: (4, 2), angle: 15, incoming: .startLength, outgoing: .incoming),
      knot(point: (7, -3), angle: 30, incoming: h + 0.5, outgoing: .incoming + 0.1),
    ])
  export { Wire }
}`;
    const importer = rootSource("saved-knot-root", `nui 1
import "./knots.nui" as lib
example {
  instance A = lib::Shape(h: 3.1)
  instance B = lib::Shape(h: 4.2)
  point Used = from(source: B.Wire#end)
}`);
    const dependency = savedSource("saved-knot-provider", "sha256:saved-knot-provider", `nui 1\n${body}`);
    const deps = new Map([["saved-knot-root|./knots.nui", dependency]]);
    const local = rootSource("local-knot-root", importer.normalizedSource
      .replace('import "./knots.nui" as lib', body).replaceAll("lib::Shape", "Shape"));
    const { compiled: localCompiled } = await compileImported(local, new Map(), undefined, undefined, true);
    const { compiled, context, graph } = await compileImported(importer, deps, undefined, undefined, true);
    expect(localCompiled.diagnostics).toEqual([]);
    expect(compiled.diagnostics).toEqual([]);
    const shapeIds = (doc: typeof compiled) => doc.document?.elements.flatMap(el =>
      el.type === "bezierCurve" ? el.intermediatePoints.map(knot => knot.id) : []) ?? [];
    const savedIds = shapeIds(compiled);
    expect(new Set(savedIds).size).toBe(4);
    expect(savedIds.every(id => id.startsWith("saved-bezier-knot:"))).toBe(true);
    const artifact = graph.nodes.get(importer.documentId)!.artifact;
    const replay = compileDslDocument(importer.normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: importer.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true
    });
    expect(shapeIds(replay)).toEqual(savedIds);

    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    try {
      for (const doc of [localCompiled, compiled]) {
        if (!doc.document || !doc.statementMap || doc.majorVersion === null) throw new Error("missing model");
        const opts = buildEvaluationOptions({
          compiledDocument: { ...doc, document: doc.document, statementMap: doc.statementMap, majorVersion: doc.majorVersion },
          evaluationLimitIndex: doc.document.evaluationLimitIndex
        });
        for (const result of [evaluateCompiled(doc), evaluationPayloadToResult(await rust.evaluate(doc.document.elements, opts))]) {
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors ?? []).toEqual([]);
          expect([...result.computedGeometry.values()].find(shape => shape.name === "Used"))
            .toMatchObject({ kind: "point", x: 10, y: 0 });
          const curves = [...result.computedGeometry.values()].filter(shape => shape.kind === "bezierCurve");
          expect(curves.map(curve => ("intermediateHandleParameters" in curve && Array.isArray(curve.intermediateHandleParameters)
            ? curve.intermediateHandleParameters : []).map(knot =>
            [knot.incomingHandleLength, knot.outgoingHandleLength]))).toEqual([
            [[3.1, 3.1], [3.6, 3.7]], [[4.2, 4.2], [4.7, 4.8]]
          ]);
        }
      }
    } finally {
      await rust.dispose();
    }
  });

  it("lowers named Bezier knots using imported record values and Module point parameters (#1537)", async () => {
    const library = savedSource("knot-library", "sha256:knot-library", `nui 1
export record Handles(angle: number, incoming: number, outgoing: number)
export module Shape(p: point, h: Handles) {
  const Curve: path = bezier(start: (1, 2), end: (12, 3), startAngle: 0, startLength: 2, endAngle: 90, endLength: 3, intermediates: [knot(point: p, angle: h.angle, incoming: h.incoming, outgoing: h.outgoing)])
  export { Curve: Curve }
}`);
    const root = rootSource("knot-root", `nui 1
import "./knots.nui" as lib
point B = coordinate(x: 5, y: 7)
const h: lib::Handles = lib::Handles(angle: 90, incoming: 2, outgoing: 4)
instance Use = lib::Shape(p: B, h: h)
path Rendered = from(source: Use.Curve)`);
    const { compiled } = await compileImported(root, new Map([["knot-root|./knots.nui", library]]), undefined, undefined, true);
    expect(compiled.diagnostics).toEqual([]);
    const evaluation = evaluateCompiled(compiled);
    expect(evaluation.errors).toEqual([]);
    const geometry = [...evaluation.computedGeometry.values()].find(geometry => geometry.name === "Rendered");
    expect(geometry).toMatchObject({ kind: "bezierCurve", segments: [{ control2: { x: 5, y: 5 } }, { control1: { x: 5, y: 11 } }] });
  });

  it("evaluates imported Module pure Bezier feature-point exports through geometry values", async () => {
    const library = savedSource("feature-library", "sha256:feature-library", [
      "nui 1",
      "export module Feature() {",
      "  const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "  const Extreme: point = bezierExtremePoint(source: Curve, direction: 90)",
      "  const Bulge: point = bezierBulgePoint(source: Curve)",
      "  export { Extreme: Extreme, Bulge: Bulge }",
      "}"
    ].join("\n"));
    const root = rootSource("feature-root", [
      "nui 1",
      "import \"./feature-library.nui\" as lib",
      "instance use = lib::Feature()",
      "const Extreme: point = use.Extreme",
      "const Bulge: point = use.Bulge",
      "line Use = segment(start: Extreme, end: Bulge)"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./feature-library.nui`, library]]), undefined, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])].filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(values).toHaveLength(3);
    expect(values.filter((entry) => entry.value.kind === "point")).toHaveLength(2);
    for (const entry of values.filter((candidate) => candidate.value.kind === "point")) {
      expect(entry.value).toMatchObject({ x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) });
      expect(entry.value).not.toHaveProperty("elementId");
      expect(entry.value).not.toHaveProperty("name");
    }
    const use = compiled.document?.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({
      kind: "line",
      start: { x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) },
      end: { x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) }
    });
  });

  it("evaluates imported geometry value-for collections with coordinate members per module instance", async () => {
    const library = savedSource("map-library", "sha256:map-library", [
      "nui 1",
      "export module MapPoints(input: point[]) {",
      "  const mapped: point[] = for item in input { coordinate(x: item#x + 1, y: item#y - 1) }",
      "  export { mapped: mapped }",
      "}"
    ].join("\n"));
    const root = rootSource("map-root", [
      "nui 1",
      "import \"./map-library.nui\" as lib",
      "const first: point[] = [(1, 2), (3, 4)]",
      "const second: point[] = [(10, 20), (30, 40)]",
      "instance A = lib::MapPoints(input: first)",
      "instance B = lib::MapPoints(input: second)",
      "line UseA = segment(start: A.mapped[0], end: A.mapped[1])",
      "line UseB = segment(start: B.mapped[0], end: B.mapped[1])"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./map-library.nui`, library]]), undefined, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const useA = compiled.document?.elements.find((element) => element.name === "UseA");
    const useB = compiled.document?.elements.find((element) => element.name === "UseB");
    expect(useA && result.computedGeometry.get(useA.id)).toMatchObject({
      kind: "line",
      start: { x: 2, y: 1 },
      end: { x: 4, y: 3 }
    });
    expect(useB && result.computedGeometry.get(useB.id)).toMatchObject({
      kind: "line",
      start: { x: 11, y: 19 },
      end: { x: 31, y: 39 }
    });
    const mappedValues = [...(result.computedGeometryValues?.values() ?? [])].filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(mappedValues).toHaveLength(4);
    expect(new Set(mappedValues.map((entry) => entry.occurrence.instancePath.join("/"))).size).toBe(2);
  });

  it("materializes imported bodies with caller values and defining-document defaults", async () => {
    const library = savedSource("library", "sha256:library", [
      "nui 1",
      "const libraryDefault: number = 41",
      "export module Panel(width: number = libraryDefault) {",
      "  point P = coordinate(x: width, y: 2)",
      "}"
    ].join("\n"));
    const root = rootSource("root", [
      "nui 1",
      "import \"./library.nui\" as lib",
      "const callerWidth: number = 60",
      "instance explicit = lib::Panel(width: callerWidth)",
      "instance defaulted = lib::Panel()"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph);
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
    expect(compiled.moduleRuntimeContext).toBe(context);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const points = compiled.document.elements.filter((element) => element.name === "P");
    expect(points).toHaveLength(2);
    expect(points.map((point) => result.computedGeometry.get(point.id))).toEqual([
      expect.objectContaining({ kind: "point", x: 60, y: 2 }),
      expect.objectContaining({ kind: "point", x: 41, y: 2 })
    ]);

    const origins = points.map((point) => compiled.moduleMaterialization!.originByRuntimeElementId.get(point.id)!);
    expect(origins.every((origin) => origin.sourceDocumentId === library.documentId)).toBe(true);
    expect(origins.every((origin) => origin.source?.kind === "dependency-saved")).toBe(true);
    const ownershipDocument = { ...compiled, document: compiled.document, statementMap: compiled.statementMap };
    const owner = sourceOwnerForRuntimeElementId(ownershipDocument, points[0]!.id);
    expect(owner?.sourceDocumentId).toBe(library.documentId);
    expect(owner?.source?.kind === "dependency-saved" ? owner.source.savedSourceFingerprint : undefined).toBe(library.savedSourceFingerprint);
    expect(owner?.sourceLocation?.range).toEqual(origins[0]!.sourceLocation!.range);
    expect(new Set(points.map((point) => point.id)).size).toBe(2);

    const runtimeSnapshot = projectVscodeMultiDocumentCanvasRuntime({
      graph,
      compiled,
      graphRevision: 12
    });
    expect(runtimeSnapshot).not.toBeNull();
    expect(runtimeSnapshot?.graphRevision).toBe(12);
    expect(runtimeSnapshot?.preparedRustEvaluation.rustEligible).toBe(true);
    expect(runtimeSnapshot?.preparedRustEvaluation.input.elements.some((element) => element.name === "P")).toBe(true);
    expect(runtimeSnapshot?.modulePresentation.origins.some((origin) => origin.kind === "moduleBody")).toBe(true);

    const staleOrigin = {
      ...origins[0]!,
      source: { kind: "dependency-saved" as const, documentId: library.documentId, savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:stale") },
      sourceLocation: {
        ...origins[0]!.sourceLocation!,
        source: { kind: "dependency-saved" as const, documentId: library.documentId, savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:stale") }
      }
    };
    const staleOrigins = new Map(compiled.moduleMaterialization!.originByRuntimeElementId);
    staleOrigins.set(points[0]!.id, staleOrigin);
    const staleCompiled = {
      ...compiled,
      moduleMaterialization: { ...compiled.moduleMaterialization!, originByRuntimeElementId: staleOrigins }
    };
    expect(sourceOwnerForRuntimeElementId({ ...staleCompiled, statementMap: compiled.statementMap }, points[0]!.id)).toBeNull();
    const missingProofOrigins = new Map(compiled.moduleMaterialization!.originByRuntimeElementId);
    missingProofOrigins.set(points[0]!.id, { ...origins[0]!, sourceIdentity: undefined });
    const missingProofCompiled = {
      ...compiled,
      moduleMaterialization: { ...compiled.moduleMaterialization!, originByRuntimeElementId: missingProofOrigins }
    };
    expect(sourceOwnerForRuntimeElementId({ ...missingProofCompiled, statementMap: compiled.statementMap }, points[0]!.id)).toBeNull();
    const staleRangeOrigins = new Map(compiled.moduleMaterialization!.originByRuntimeElementId);
    staleRangeOrigins.set(points[0]!.id, {
      ...origins[0]!,
      sourceLocation: { ...origins[0]!.sourceLocation!, range: { from: 0, to: 1 } }
    });
    const staleRangeCompiled = {
      ...compiled,
      moduleMaterialization: { ...compiled.moduleMaterialization!, originByRuntimeElementId: staleRangeOrigins }
    };
    expect(sourceOwnerForRuntimeElementId({ ...staleRangeCompiled, statementMap: compiled.statementMap }, points[0]!.id)).toBeNull();
  });

  it("resolves an imported Module caller through Canvas Reveal source ownership", async () => {
    const library = savedSource("reveal-library", "sha256:reveal-library", [
      "nui 1",
      "export module Panel(value: number) {",
      "  point P = coordinate(x: value, y: 0)",
      "}"
    ].join("\n"));
    const root = rootSource("reveal-root", [
      "nui 1",
      "import \"./library.nui\" as lib",
      "const untouched: number = 0",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./library.nui`, library]])
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.moduleRuntimeContext).toBe(context);
    expect(compiled.moduleMaterialization?.executionStatements.some((entry) =>
      entry.type === "moduleInstance" &&
      entry.sourceStatementIndex === 3 &&
      entry.origin?.sourceDocumentId === root.documentId &&
      entry.origin.moduleDefinitionDocumentId === library.documentId
    )).toBe(true);
    const materializedPoint = compiled.document?.elements.find((element) => element.name === "P");
    expect(materializedPoint).toBeDefined();
    expect(materializedPoint && compiled.moduleMaterialization?.originByRuntimeElementId.get(materializedPoint.id)).toMatchObject({
      sourceDocumentId: library.documentId,
      sourceStatementIndex: 2
    });

    const source = {
      normalizedSource: root.normalizedSource,
      sourceRevision: root.sourceRevision
    };
    const unrelatedRootResult = queryDslCanvasRevealSourceTarget({
      source,
      compiled,
      position: root.normalizedSource.indexOf("untouched") + 2
    });
    expect(unrelatedRootResult).toEqual({ status: "failed", reason: "no-target" });

    const importedCallerResult = queryDslCanvasRevealSourceTarget({
      source,
      compiled,
      position: root.normalizedSource.indexOf("Direct") + 2
    });

    expect(importedCallerResult).toEqual({
      status: "resolved",
      target: {
        kind: "statement-owner",
        sourceStatementIndex: 3
      }
    });
  });

  it("evaluates imported optional coalescing per repeated and colliding instance identity", async () => {
    const optionalModuleSource = [
      "nui 1",
      "export module Optional(value: number?) {",
      "  if ((value ?? 0) > 0) {",
      "    const marker: number = (value ?? 0) + 1",
      "    point P = coordinate(x: marker, y: 0)",
      "  }",
      "}"
    ].join("\n");
    const first = savedSource("optional-first", "sha256:optional-first", optionalModuleSource);
    const second = savedSource("optional-second", "sha256:optional-second", optionalModuleSource);
    const parsedDependency = parseDsl(optionalModuleSource);
    const collidingIds = new Map(parsedDependency.statements.map((_, index) => [index, `collision:optional:${index}`] as const));
    const cache = new SavedDocumentArtifactCache();
    cache.set(analyzeMultiDocumentSource(first, {
      declarationContributors: [moduleDeclarationContributor],
      statementIdByStatementIndex: collidingIds, stagedAuthoredEndpoint: true
    }), true);
    cache.set(analyzeMultiDocumentSource(second, {
      declarationContributors: [moduleDeclarationContributor],
      statementIdByStatementIndex: collidingIds, stagedAuthoredEndpoint: true
    }), true);
    const root = rootSource("optional-root", [
      "nui 1",
      "import \"./optional-first.nui\" as first",
      "import \"./optional-second.nui\" as second",
      "instance absent = first::Optional()",
      "instance supplied = first::Optional(value: 4)",
      "instance other = second::Optional(value: 7)"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([
        [`${root.documentId}|./optional-first.nui`, first],
        [`${root.documentId}|./optional-second.nui`, second]
      ]),
      cache, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(context.qualifiesRuntimePaths).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const points = compiled.document?.elements.filter((element) => element.name === "P") ?? [];
    expect(points).toHaveLength(3);
    expect(points.map((point) => result.computedGeometry.get(point.id))).toEqual([
      undefined,
      expect.objectContaining({ kind: "point", x: 5, y: 0 }),
      expect.objectContaining({ kind: "point", x: 8, y: 0 })
    ]);
    const moduleInstances = compiled.moduleMaterialization?.executionStatements.filter((entry) => entry.type === "moduleInstance") ?? [];
    expect(moduleInstances).toHaveLength(3);
    expect(new Set(moduleInstances.map((entry) => JSON.stringify(entry.runtimeInstancePath))).size).toBe(3);
    expect(moduleInstances.map((entry) => entry.origin?.sourceDocumentId)).toEqual([
      root.documentId,
      root.documentId,
      root.documentId
    ]);
    expect(points.map((point) => compiled.moduleMaterialization!.originByRuntimeElementId.get(point.id)?.sourceDocumentId)).toEqual([
      first.documentId,
      first.documentId,
      second.documentId
    ]);
  });

  it("resolves imported geometry bodies against the caller's exact source geometry", async () => {
    const library = savedSource("geometry-library", "sha256:geometry-library", [
      "nui 1",
      "export module Shift(input: point) {",
      "  point P = offset(from: input, dx: 3, dy: 4)",
      "}"
    ].join("\n"));
    const root = rootSource("geometry-root", [
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "import \"./geometry-library.nui\" as lib",
      "instance use = lib::Shift(input: Base)"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./geometry-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph);
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "P");
    expect(point).toBeDefined();
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 13, y: 24 });
  });

  it("uses a typed dynamic geometry-array index across an imported Module boundary", async () => {
    const library = savedSource("dynamic-array-library", "sha256:dynamic-array-library", [
      "nui 1",
      "export module Shift(input: path) {",
      "  line Shifted = offset(sources: [input], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n"));
    const root = rootSource("dynamic-array-root", [
      "nui 1",
      "const index: number = 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "const lines: line[] = [A, B]",
      "const paths: path[] = lines",
      "import \"./dynamic-array-library.nui\" as lib",
      "instance use = lib::Shift(input: paths[index])"
    ].join("\n"));
    const { compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./dynamic-array-library.nui`, library]])
    );

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const shifted = compiled.document?.elements.find((element) => element.name === "Shifted");
    expect(shifted).toBeDefined();
    expect(shifted && result.computedGeometry.get(shifted.id)).toMatchObject({
      kind: "offsetLine",
      start: { x: 0, y: 11 },
      end: { x: 10, y: 11 }
    });
  });

  it("lowers imported geometry-array parameters in the defining document", async () => {
    const library = savedSource("array-library", "sha256:array-library", [
      "nui 1",
      "export module Outline(paths: path[]) {",
      "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n"));
    const root = rootSource("array-root", [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "import \"./array-library.nui\" as lib",
      "instance use = lib::Outline(paths: [A, B, A])"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./array-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph);
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const copy = compiled.document.elements.find((element) => element.name === "Copy");
    expect(copy?.type).toBe("offsetLine");
    if (!copy || copy.type !== "offsetLine") return;
    const a = compiled.document.elements.find((element) => element.name === "A")!;
    const b = compiled.document.elements.find((element) => element.name === "B")!;
    expect(copy.baseLineIds).toEqual([a.id, b.id, a.id]);
  });

  it.each([["A.Missing[0]", "Missing"], ["A[0]", "[0]"]] as const)(
    "#2320 refuses unsupported inline geometry argument %s at an imported callee",
    async (member, diagnosticText) => {
      const library = savedSource("array-suffix-library", "sha256:array-suffix-library", [
        "nui 1",
        "export module Outline(paths: path[]) {",
        "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
        "}"
      ].join("\n"));
      const root = rootSource("array-suffix-root", [
        "nui 1",
        "line A = segment(start: (0, 0), end: (10, 0))",
        'import "./array-suffix-library.nui" as lib',
        `instance use = lib::Outline(paths: [${member}])`
      ].join("\n"));
      const { compiled } = await compileImported(root, new Map([[`${root.documentId}|./array-suffix-library.nui`, library]]));
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.some(diagnostic => diagnostic.code === "geometry-array-invalid-member" &&
        diagnostic.physicalSpan?.segments.some(segment => root.normalizedSource.slice(segment.from, segment.to) === diagnosticText))).toBe(true);
    }
  );

  it("keeps nested imported module transitions in their defining documents", async () => {
    const helper = savedSource("nested-helper", "sha256:nested-helper", [
      "nui 1",
      "export module Shift(input: point) {",
      "  point P = offset(from: input, dx: 3, dy: 4)",
      "}"
    ].join("\n"));
    const library = savedSource("nested-library", "sha256:nested-library", [
      "nui 1",
      "import \"./nested-helper.nui\" as helper",
      "export module Outer(input: point) {",
      "  instance Child = helper::Shift(input: input)",
      "}"
    ].join("\n"));
    const root = rootSource("nested-root", [
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "import \"./nested-library.nui\" as lib",
      "instance use = lib::Outer(input: Base)"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./nested-library.nui`, library],
        [`${library.documentId}|./nested-helper.nui`, helper]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph);
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.moduleMaterialization?.executionStatements
      .filter((entry) => entry.origin?.kind === "moduleBody")
      .some((entry) => entry.origin?.sourceDocumentId === helper.documentId)).toBe(true);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "P");
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 13, y: 24 });
  });

  it("uses the root Canvas caller for a nested dependency body (#1669)", async () => {
    const helper = savedSource("qualified-helper", "sha256:qualified-helper", [
      "nui 1",
      "export module Shift(input: point) {",
      "  point P = offset(from: input, dx: 3, dy: 4)",
      "}"
    ].join("\n"));
    const library = savedSource("qualified-library", "sha256:qualified-library", [
      "nui 1",
      "import \"./qualified-helper.nui\" as helper",
      "export module Outer(input: point) {",
      "  instance Child = helper::Shift(input: input)",
      "}"
    ].join("\n"));
    const root = rootSource("qualified-root", [
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "import \"./qualified-library.nui\" as lib",
      "instance use = lib::Outer(input: Base)",
      "instance second = lib::Outer(input: Base)"
    ].join("\n"));
    const { compiled } = await compileImported(root, new Map([
      [`${root.documentId}|./qualified-library.nui`, library],
      [`${library.documentId}|./qualified-helper.nui`, helper]
    ]));
    if (!compiled.document) throw new Error("expected compiled document");

    const [moduleBody, secondBody] = compiled.document.elements.filter((element) => element.name === "P");
    const moduleInstance = compiled.document.elements.find((element) => element.name === "use");
    expect(moduleBody).toBeDefined();
    expect(secondBody).toBeDefined();
    expect(moduleInstance).toBeDefined();
    if (!moduleBody || !secondBody || !moduleInstance) throw new Error("missing runtime identities");

    const bodyTarget = queryDslCanvasSourceDefinitionQualified({
      source: root,
      compiled,
      runtimeElementId: moduleBody.id
    });
    expect(bodyTarget).toEqual({
      source: {
        kind: "root-current",
        documentId: root.documentId,
        sourceRevision: root.sourceRevision
      },
      sourceStatementIndex: 3,
      range: {
        from: root.normalizedSource.indexOf("Outer"),
        to: root.normalizedSource.indexOf("Outer") + "Outer".length
      }
    });

    const secondTarget = queryDslCanvasSourceDefinitionQualified({ source: root, compiled, runtimeElementId: secondBody.id });
    const secondFrom = root.normalizedSource.lastIndexOf("Outer");
    expect(secondTarget).toEqual({
      source: { kind: "root-current", documentId: root.documentId, sourceRevision: root.sourceRevision },
      sourceStatementIndex: 4,
      range: { from: secondFrom, to: secondFrom + "Outer".length }
    });
    const material = compiled.moduleMaterialization!;
    const origin = material.originByRuntimeElementId.get(moduleBody.id);
    const bodyEntry = material.executionStatements.find((entry) => entry.runtimeElementId === moduleBody.id);
    if (!origin || !bodyEntry) throw new Error("missing nested body provenance");
    expect(bodyEntry.origin).toBe(origin);
    expect(origin.instancePath).toHaveLength(2);
    const caller = origin.instancePath[0]!;
    expect(origin.instancePath[1]).not.toBe(caller);

    // Keep both references to the corrupted origin in sync, but preserve the
    // authored execution entry and runtime path as independent evidence.
    for (const instancePath of [[caller, caller], [caller], [...origin.instancePath, caller]]) {
      const mismatchedOrigin = { ...origin, instancePath };
      const mismatched = {
        ...material,
        originByRuntimeElementId: new Map(material.originByRuntimeElementId).set(moduleBody.id, mismatchedOrigin),
        executionStatements: material.executionStatements.map((entry) =>
          entry === bodyEntry ? { ...entry, origin: mismatchedOrigin } : entry
        )
      };
      expect(queryDslCanvasSourceDefinitionQualified({
        source: root,
        compiled: { ...compiled, moduleMaterialization: mismatched },
        runtimeElementId: moduleBody.id
      }), `authored instance path ${JSON.stringify(instancePath)}`).toBeNull();
    }
    const tampered = new Map(material.sourceExecutionPositionByRuntimeElementId).set(moduleBody.id, 4);
    expect(queryDslCanvasSourceDefinitionQualified({
      source: root,
      compiled: { ...compiled, moduleMaterialization: { ...material, sourceExecutionPositionByRuntimeElementId: tampered } },
      runtimeElementId: moduleBody.id
    })).toBeNull();
    expect(queryDslCanvasSourceDefinitionQualified({
      source: { ...root, sourceRevision: root.sourceRevision + 1 }, compiled, runtimeElementId: moduleBody.id
    })).toBeNull();

    const instanceTarget = queryDslCanvasSourceDefinitionQualified({
      source: root,
      compiled,
      runtimeElementId: moduleInstance.id
    });
    expect(instanceTarget).toEqual({
      source: {
        kind: "root-current",
        documentId: root.documentId,
        sourceRevision: root.sourceRevision
      },
      sourceStatementIndex: 3,
      range: {
        from: root.normalizedSource.indexOf("use"),
        to: root.normalizedSource.indexOf("use") + 3
      }
    });
  });

  it("evaluates scalar exports through imported instances", async () => {
    const library = savedSource("scalar-library", "sha256:scalar-library", [
      "nui 1",
      "export module Measure(input: number) {",
      "  const value: number = input + 1",
      "  export { value: value }",
      "}"
    ].join("\n"));
    const root = rootSource("scalar-root", [
      "nui 1",
      "const callerValue: number = 9",
      "import \"./scalar-library.nui\" as lib",
      "instance use = lib::Measure(input: callerValue)",
      "const result: number = use.value",
      "point Result = coordinate(x: result, y: 0)"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${root.documentId}|./scalar-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      stagedRootScalarReferenceRoles: true,
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;
    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "Result");
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 10, y: 0 });
  });

  it("indexes an exported collection through a cross-document Module occurrence", async () => {
    const library = savedSource("indexed-collection-library", "sha256:indexed-collection-library", [
      "nui 1",
      "export module Collection() {",
      "  const values: number[] = [3, 8]",
      "  export { values: values }",
      "}"
    ].join("\n"));
    const root = rootSource("indexed-collection-root", [
      "nui 1",
      "import \"./indexed-collection-library.nui\" as lib",
      "instance use = lib::Collection()",
      "const result: number = use.values[1]",
      "point Result = coordinate(x: result, y: 0)"
    ].join("\n"));
    const compiled = await compileImported(root, new Map([[`${root.documentId}|./indexed-collection-library.nui`, library]]), undefined, undefined, true);
    expect(compiled.graph.valid).toBe(true);
    expect(compiled.semantics.valid).toBe(true);
    expect(compiled.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.compiled.document || !compiled.compiled.statementMap || compiled.compiled.majorVersion === null) return;
    const result = evaluateElements(
      compiled.compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: {
          ...compiled.compiled,
          document: compiled.compiled.document,
          statementMap: compiled.compiled.statementMap,
          majorVersion: compiled.compiled.majorVersion
        },
        evaluationLimitIndex: compiled.compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.compiled.document.elements.find((element) => element.name === "Result");
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 8, y: 0 });
  });

  it("#1890 carries the defining document of public geometry through deferred member references", async () => {
    const libraryText = (x: number) => [
      "nui 1",
      "export module Marker() {",
      `  point Tip = coordinate(x: ${x}, y: 4)`,
      `  line Edge = segment(start: (${x}, 0), end: (${x + 3}, 0))`,
      "  const Value: line = Edge",
      "  export { Tip: Tip, Edge: Edge, Value: Value }",
      "}"
    ].join("\n");
    const first = savedSource("issue-1890-first", "sha256:1890-first", libraryText(1));
    const second = savedSource("issue-1890-second", "sha256:1890-second", libraryText(10));
    const collidingIds = new Map([
      [0, "1890:version"], [1, "1890:module"], [2, "1890:tip"], [3, "1890:edge"], [4, "1890:value"]
    ]);
    const cache = new SavedDocumentArtifactCache();
    for (const dependency of [first, second]) {
      cache.set(analyzeMultiDocumentSource(dependency, {
        declarationContributors: [moduleDeclarationContributor],
        statementIdByStatementIndex: collidingIds, stagedAuthoredEndpoint: true
      }), true);
    }
    const root = rootSource("issue-1890-root", [
      "nui 1",
      'import "./first.nui" as left',
      'import "./second.nui" as right',
      "instance A = left::Marker()",
      "instance B = right::Marker()",
      "point FromTip = offset(from: A.Tip, dx: 1, dy: 0)",
      "point FromEdge = offset(from: B.Edge#start, dx: 1, dy: 0)",
      "const size: number = A.Edge#length + B.Edge#length",
      "const Plain: line = B.Edge",
      "const Captured: line = A.Value"
    ].join("\n"));
    const { graph, semantics, compiled } = await compileImported(root, new Map([
      [`${root.documentId}|./first.nui`, first], [`${root.documentId}|./second.nui`, second]
    ]), cache, undefined, true);
    expect(graph.valid).toBe(true);
    expect(semantics.valid, JSON.stringify(semantics.diagnostics)).toBe(true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isLastGoodDslDocument(compiled)).toBe(true);
    const analysis = compiled.moduleSemanticAnalysis!;
    const rootIds = graph.nodes.get(root.documentId)!.artifact.statementIdByStatementIndex;
    const referenceAt = (statementIndex: number) =>
      analysis.rootGeometryReferencesByStatementId.get(rootIds.get(statementIndex)!)?.[0]?.reference.target;
    const expected = (documentId: typeof first.documentId, localIdentity: string) => ({ documentId, localIdentity });
    const instance = (name: string) => analysis.instances.find(candidate => candidate.name === name);
    expect(instance("A")?.callee?.definitionIdentity).toEqual(expected(first.documentId, "1890:module"));
    expect(instance("B")?.callee?.definitionIdentity).toEqual(expected(second.documentId, "1890:module"));
    expect.soft(referenceAt(5)).toMatchObject({
      kind: "deferredModuleExport", exportName: "Tip", exportedIdentity: expected(first.documentId, "1890:tip")
    });
    expect.soft(referenceAt(6)).toMatchObject({
      kind: "deferredModuleExport", exportName: "Edge", pointKey: "start", exportedIdentity: expected(second.documentId, "1890:edge")
    });
    const properties = analysis.rootScalarExpressionsByStatementId.get(rootIds.get(7)!)?.expression.geometryProperties;
    expect.soft(properties?.map(property => property.target)).toMatchObject([
      { kind: "deferredModuleExportProperty", property: "length", exportedIdentity: expected(first.documentId, "1890:edge") },
      { kind: "deferredModuleExportProperty", property: "length", exportedIdentity: expected(second.documentId, "1890:edge") }
    ]);
    for (const [name, exportName, documentId, localIdentity] of [
      ["Plain", "Edge", second.documentId, "1890:edge"],
      ["Captured", "Value", first.documentId, "1890:value"]
    ] as const) {
      expect.soft(analysis.geometryValues.find(value => value.name === name)?.initializer?.target).toMatchObject({
        kind: "deferredModuleExport", exportName, exportedIdentity: expected(documentId, localIdentity)
      });
    }
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })]
    });
    for (const [prefix, defining] of [["A", first], ["B", second]] as const) {
      const use = `${prefix}.Edge#length`;
      const position = root.normalizedSource.indexOf(use) + prefix.length + 1;
      const declaration = defining.normalizedSource.indexOf("Edge: Edge");
      expect(defining.normalizedSource.slice(declaration, declaration + 10)).toBe("Edge: Edge");
      const result = queryMultiDocumentDefinition({ index, documentId: root.documentId, position });
      expect(result?.target).toMatchObject({
        source: { documentId: defining.documentId },
        range: { from: declaration, to: declaration + "Edge".length }
      });
    }
  });

  it("resolves imported geometry exports and geometry-property reads", async () => {
    const library = savedSource("geometry-export-library", "sha256:geometry-export-library", [
      "nui 1",
      "export module Geometry() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  line L = segment(start: (0, 0), end: (3, 0))",
      "  export { P: P, L: L }",
      "}"
    ].join("\n"));
    const root = rootSource("geometry-export-root", [
      "nui 1",
      "import \"./geometry-export-library.nui\" as lib",
      "instance use = lib::Geometry()",
      "const result: number = use.P#x + use.L#length",
      "point Result = coordinate(x: result, y: 0)"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${root.documentId}|./geometry-export-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      stagedRootScalarReferenceRoles: true,
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "Result");
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 6, y: 0 });
  });

  it("consumes imported pure division-point exports without drawable identity", async () => {
    const library = savedSource("division-library", "sha256:division-library", [
      "nui 1",
      "export module Division(source: path) {",
      "  const Mid: point = between(start: source#start, end: source#end, ratio: 0.5)",
      "  const FromEnd: point = onLine(from: source#end, distance: 25)",
      "  export { Mid: Mid, FromEnd: FromEnd }",
      "}"
    ].join("\n"));
    const root = rootSource("division-root", [
      "nui 1",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "import \"./division-library.nui\" as lib",
      "instance use = lib::Division(source: Base)",
      "line Use = segment(start: use.Mid, end: use.FromEnd)"
    ].join("\n"));
    const { compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./division-library.nui`, library]]), undefined, undefined, true
    );

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;
    const result = evaluateCompiled(compiled);

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const use = compiled.document.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({
      kind: "line",
      start: { x: 50, y: 0 },
      end: { x: 75, y: 0 }
    });
    const pureValues = [...(result.computedGeometryValues?.values() ?? [])];
    expect(pureValues).toHaveLength(2);
    expect(pureValues.map((entry) => entry.value)).toEqual([
      { kind: "point", x: 50, y: 0 },
      { kind: "point", x: 75, y: 0 }
    ]);
    expect(pureValues.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
  });

  it("consumes imported pure intersection exports through a root geometry consumer", async () => {
    const library = savedSource("intersection-library", "sha256:intersection-library", [
      "nui 1",
      "export module Cross(first: path, second: path) {",
      "  const Local: point = intersection(line1: first, line2: second, index: 0, extensions: false)",
      "  const Output: point = Local",
      "  export { Output: Output }",
      "}"
    ].join("\n"));
    const root = rootSource("intersection-root", [
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "import \"./intersection-library.nui\" as lib",
      "instance use = lib::Cross(first: Horizontal, second: Vertical)",
      "const Point: point = use.Output",
      "line Use = segment(start: Point, end: (75, 0))"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./intersection-library.nui`, library]]), undefined, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const importedValues = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(importedValues.map((entry) => entry.value)).toEqual([
      { kind: "point", x: 50, y: 0 },
      { kind: "point", x: 50, y: 0 }
    ]);
    expect(importedValues.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    const use = compiled.document?.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({
      kind: "line",
      start: { x: 50, y: 0 },
      end: { x: 75, y: 0 }
    });
  });

  it("consumes imported pure tangentOffset values with local and exported modes", async () => {
    const library = savedSource("tangent-library", "sha256:tangent-library", [
      "nui 1",
      "export module Tangent(line: path, base: point) {",
      "  const LocalAngle: point = tangentOffset(line: line, base: base, angle: 90, distance: 2)",
      "  const Convex: point = tangentOffset(line: line, base: base, curveSide: @convex, distance: 1)",
      "  const DefaultAngle: point = tangentOffset(line: line, base: base, distance: 2)",
      "  export { Convex: Convex, DefaultAngle: DefaultAngle }",
      "}"
    ].join("\n"));
    const root = rootSource("tangent-root", [
      "nui 1",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const Base: point = coordinate(x: 5, y: 7.5)",
      "import \"./tangent-library.nui\" as lib",
      "instance use = lib::Tangent(line: Curve, base: Base)",
      "const Convex: point = use.Convex",
      "const DefaultAngle: point = use.DefaultAngle",
      "line Use = segment(start: DefaultAngle, end: Convex)"
    ].join("\n"));
    const { graph, semantics, context, compiled } = await compileImported(
      root,
      new Map([[`${root.documentId}|./tangent-library.nui`, library]]), undefined, undefined, true
    );

    expect(graph.valid).toBe(true);
    expect(semantics.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const importedValues = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(importedValues).toHaveLength(3);
    expect(importedValues.map((entry) => entry.value)).toEqual(expect.arrayContaining([
      { kind: "point", x: 5, y: 9.5 },
      { kind: "point", x: 5, y: 8.5 },
      { kind: "point", x: 7, y: 7.5 }
    ]));
    expect(importedValues.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    const use = compiled.document?.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({
      kind: "line",
      start: { x: 7, y: 7.5 },
      end: { x: 5, y: 8.5 }
    });
  });

  it("keeps imported record values, record parameters, and record exports in the defining document", async () => {
    const library = savedSource("record-library", "sha256:record-library", [
      "nui 1",
      "record Pair(x: number)",
      "module Inner(input: Pair) {",
      "  const output: Pair = input",
      "  export { output: output }",
      "}",
      "export module Outer(input: number) {",
      "  const local: Pair = Pair(x: input)",
      "  instance child = Inner(input: local)",
      "  const result: Pair = child.output",
      "  export { result: result }",
      "}"
    ].join("\n"));
    const root = rootSource("record-root", [
      "nui 1",
      "import \"./record-library.nui\" as lib",
      "instance use = lib::Outer(input: 7)",
      "const result: number = use.result.x",
      "point Result = coordinate(x: result, y: 0)"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${root.documentId}|./record-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      stagedRootScalarReferenceRoles: true,
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;

    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "Result");
    expect(point && result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 7, y: 0 });
  });

  it("qualifies colliding dependency statement identities while preserving repeated instances", async () => {
    const dependencyA = savedSource("collision-a", "sha256:collision-a", [
      "nui 1",
      "export module Shape() {",
      "  point P = coordinate(x: 1, y: 0)",
      "}"
    ].join("\n"));
    const dependencyB = savedSource("collision-b", "sha256:collision-b", [
      "nui 1",
      "export module Shape() {",
      "  point P = coordinate(x: 2, y: 0)",
      "}"
    ].join("\n"));
    const collidingIds = new Map([[0, "collision:version"], [1, "collision:module"], [2, "collision:point"]]);
    const cache = new SavedDocumentArtifactCache();
    cache.set(analyzeMultiDocumentSource(dependencyA, {
      declarationContributors: [moduleDeclarationContributor],
      statementIdByStatementIndex: collidingIds, stagedAuthoredEndpoint: true
    }), true);
    cache.set(analyzeMultiDocumentSource(dependencyB, {
      declarationContributors: [moduleDeclarationContributor],
      statementIdByStatementIndex: collidingIds, stagedAuthoredEndpoint: true
    }), true);
    const root = rootSource("collision-root", [
      "nui 1",
      "import \"./collision-a.nui\" as first",
      "import \"./collision-b.nui\" as second",
      "instance a = first::Shape()",
      "instance b = second::Shape()"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true,
      cache,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./collision-a.nui`, dependencyA],
        [`${root.documentId}|./collision-b.nui`, dependencyB]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      stagedRootScalarReferenceRoles: true,
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const points = compiled.document?.elements.filter((element) => element.name === "P") ?? [];
    expect(points).toHaveLength(2);
    expect(new Set(points.map((point) => point.id)).size).toBe(2);
    expect(points.map((point) => compiled.moduleMaterialization!.originByRuntimeElementId.get(point.id)?.sourceDocumentId)).toEqual([
      dependencyA.documentId,
      dependencyB.documentId
    ]);
    expect(context.qualifiesRuntimePaths).toBe(true);
  });

  it("does not leak dependency roots and separates Layer view from conditional activity", async () => {
    const library = savedSource("activity-library", "sha256:activity-library", [
      "nui 1",
      "point PrivateRoot = coordinate(x: 99, y: 99)",
      "module NotReachable() {",
      "  point HiddenRoot = coordinate(x: 88, y: 88)",
      "}",
      "export module Shape() {",
      "  point P = coordinate(x: 1, y: 2)",
      "}"
    ].join("\n"));
    const root = rootSource("activity-root", [
      "nui 1",
      "import \"./activity-library.nui\" as lib",
      "instance shown = lib::Shape()",
      "layer HiddenLayer", "instance hidden in HiddenLayer = lib::Shape()",
      "if (false) {", "  instance disabled = lib::Shape()", "}"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./activity-library.nui`, library]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph);
    const context = createModuleRuntimeContext(graph, semantics);
    const rootNode = graph.nodes.get(root.documentId)!;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.elements.some((element) => ["PrivateRoot", "HiddenRoot"].includes(element.name))).toBe(false);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) return;
    const result = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({
        compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
        evaluationLimitIndex: compiled.document.evaluationLimitIndex
      })
    );
    expect(result.errors).toEqual([]);
    const initial=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation:result,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true});
    const hiddenLayer=initial.layers.find(layer=>layer.name==="HiddenLayer")!;
    const hidden=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation:result,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true,viewOverrides:new Map([[hiddenLayer.id,{rowId:hiddenLayer.id,sourceVisible:true,visible:false}]])});
    const visible=effectiveCanvasVisibleElementIds({elements:compiled.document.elements,evaluation:result,canvasLayerPresentation:hidden});
    for (const name of ["shown", "hidden", "disabled"]) {
      const instance = compiled.document.elements.find(element=>element.name===name)!;
      const point = compiled.document.elements.find(element=>element.name==="P"&&element.parentGroupId===instance.id)!;
      expect(result.computedGeometry.has(point.id)).toBe(name!=="disabled");
      if(name!=="disabled") expect(visible.has(point.id)).toBe(name==="shown");
    }
    const disabled = compiled.document.elements.find((element) => element.name === "disabled")!;
    const disabledPoint = compiled.document.elements.find((element) => element.name === "P" && element.parentGroupId === disabled.id)!;
    expect(result.computedGeometry.has(disabledPoint.id)).toBe(false);
  });
});

describe("#1813 declaration operands in two Module instances (C)", () => {
  it.each(["extract", "transformCopy"].flatMap(kind =>
    ["L", "CopiedL"].flatMap(part => [false, true].map(imported => [kind, part, imported] as const))
  ))("%s part %s imported=%s", async (kind, part, imported) => {
    const module = `${imported ? "export " : ""}module Shape(width: number) {
  line L = segment(start: (0, 0), end: (width, 0))
  ${kind === "extract"
    ? `extract C(source: L, parts: [${part}: start..end])`
    : `transformCopy C(startPoint: (0, 0), endPoint: (20, 0), parts: [${part}: L])`}
  move C::${part}(from: (0, 0), to: (0, width))
}`;
    const calls = `instance First = ${imported ? "lib::" : ""}Shape(width: 10)
instance Second = ${imported ? "lib::" : ""}Shape(width: 15)`;
    const root = rootSource("issue-1813-root", `nui 1\n${imported ? 'import "./shape.nui" as lib' : module}\n${calls}`);
    const library = savedSource("issue-1813-library", "sha256:issue-1813-library", `nui 1\n${module}`);
    const { compiled } = await compileImported(root, imported
      ? new Map([[ `${root.documentId}|./shape.nui`, library ]])
      : new Map());
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const execution = compiled.moduleMaterialization!.executionStatements;
    const originals = execution.filter(row => row.statement.kind === "element" && row.statement.name === "L" && !row.statement.extractPart);
    const members = execution.filter(row => row.statement.kind === "element" && row.statement.extractPart);
    expect(originals).toHaveLength(2);
    expect(members).toHaveLength(2);
    expect(new Set(originals.map(row => row.sourceStatementId)).size).toBe(1);
    expect(new Set(members.map(row => row.sourceStatementId)).size).toBe(1);
    expect(originals[0]!.sourceStatementId).not.toBe(members[0]!.sourceStatementId);
    for (const member of members) {
      const original = originals.find(row => row.instancePath[0] === member.instancePath[0]);
      expect(original).toBeDefined();
      const sourceDocument = imported ? library.documentId : root.documentId;
      expect(member.origin?.sourceDocumentId).toBe(sourceDocument);
      expect(original!.origin?.sourceDocumentId).toBe(sourceDocument);
      const value = compiled.geometryValueProgram?.find(entry =>
        entry.sourceStatementId === member.sourceStatementId &&
        entry.occurrence.instancePath.every((id, index) => id === (member.runtimeInstancePath ?? member.instancePath)[index])
      );
      expect(value?.construction).toMatchObject({ source: { target: { statementId: original!.runtimeElementId } } });
    }

    const reference = evaluateCompiled(compiled);
    const rust = evaluateCompiledWithRust(compiled);
    for (const evaluation of [reference, rust]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      const ids = new Set<string>();
      for (const width of [10, 15]) {
        const geometry = [...evaluation.computedGeometry.values()];
        const original = geometry.find(g => g.kind === "line" && g.end.x === width);
        const member = geometry.find(g => "start" in g && g.start?.y === width);
        const dx = kind === "extract" ? 0 : 20;
        expect(original).toMatchObject({ start: { x: 0, y: 0 }, end: { x: width, y: 0 } });
        expect(member).toMatchObject({ start: { x: dx, y: width }, end: { x: dx + width, y: width } });
        ids.add(original!.elementId);
        ids.add(member!.elementId);
      }
      expect(ids.size).toBe(4);
    }
  });
});

describe("#1815 geometry collection construction", () => {
  const edges = `line A = segment(start: (0, 0), end: (50, 0))
line B = segment(start: (50, 0), end: (50, 30))`;
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 125_000);
  afterAll(() => { rust?.dispose(); });

  const compile = async (body: string, scope: string, flag: boolean) => {
    const libraryText = `nui 1
export module Draft(flag: boolean) {
  ${body.replaceAll("\n", "\n  ")}
}`;
    const root = rootSource("issue-1815-root", scope === "Root"
      ? `nui 1\nconst flag: boolean = ${flag}\n${body}`
      : `${scope === "imported" ? 'nui 1\nimport "./draft.nui" as lib' : libraryText}
instance First = ${scope === "imported" ? "lib::" : ""}Draft(flag: ${flag})
instance Second = ${scope === "imported" ? "lib::" : ""}Draft(flag: ${!flag})`);
    const { compiled } = await compileImported(root, scope === "imported"
      ? new Map([[`${root.documentId}|./draft.nui`, savedSource("issue-1815-library", "sha256:issue-1815", libraryText)]])
      : new Map(), undefined, undefined, true);
    return compiled;
  };

  const evaluate = async (compiled: ReturnType<typeof compileDslDocument>, engine: string) => {
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
      throw new Error("expected a compiled document");
    }
    if (engine === "TypeScript") return evaluateCompiled(compiled);
    const options = buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    });
    return evaluationPayloadToResult(await rust.evaluate(compiled.document.elements, options));
  };

  const cases = ["TypeScript", "Rust"].flatMap(engine =>
    ["Root", "local", "imported"].flatMap(scope =>
      ["conditional true", "conditional false", "fixed", "inline"].map(form => ({ engine, scope, form }))
    )
  );
  const point = (x: number, y: number) => ({ x, y });
  const edge = (start: ReturnType<typeof point>, end: ReturnType<typeof point>) => ({ kind: "line", start, end });

  it.each(cases)("$engine $scope $form drawable join and offset", async ({ engine, scope, form }) => {
    const flag = form !== "conditional false";
    const argument = form === "inline" ? "[A, B]" : "paths";
    const declaration = form === "fixed" ? "const paths: path[] = [A, B]"
      : form === "inline" ? "" : "const paths: path[] = if (flag) { [A, B] } else { [A] }";
    const compiled = await compile(`${edges}
${declaration}
line Joined = join(paths: ${argument}, closed: false)
line Offset = offset(sources: ${argument}, distance: 10, side: @left, closed: false)`, scope, flag);
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    const elements = compiled.document!.elements;
    for (const [instance, selected] of scope === "Root" ? [[undefined, flag]] as const
      : [["First", flag], ["Second", !flag]] as const) {
      const parentId = elements.find(element => element.name === instance)?.id;
      const geometry = (name: string) => result.computedGeometry.get(
        elements.find(element => element.name === name && (element.parentGroupId ?? undefined) === parentId)!.id
      );
      const both = form === "fixed" || form === "inline" || selected;
      expect(geometry("Joined")).toMatchObject({
        kind: "joinedPath", length: both ? 80 : 50, start: point(0, 0), end: both ? point(50, 30) : point(50, 0),
        segments: both ? [edge(point(0, 0), point(50, 0)), edge(point(50, 0), point(50, 30))]
          : [edge(point(0, 0), point(50, 0))]
      });
      expect(geometry("Offset")).toMatchObject({
        kind: "offsetLine", length: both ? 60 : 50, start: point(0, 10), end: both ? point(40, 30) : point(50, 10),
        segments: both ? [edge(point(0, 10), point(40, 10)), edge(point(40, 10), point(40, 30))]
          : [edge(point(0, 10), point(50, 10))]
      });
    }
  });

  it.each(cases)("$engine $scope $form pure join", async ({ engine, scope, form }) => {
    const flag = form !== "conditional false";
    const argument = form === "inline" ? "[A, B]" : "paths";
    const declaration = form === "fixed" ? "const paths: line[] = [A, B]"
      : form === "inline" ? "" : "const paths: path[] = if (flag) { [A, B] } else { [A] }";
    const compiled = await compile(`${edges}
${declaration}
const joined: path = join(paths: ${argument}, closed: false)
point Read = coordinate(x: joined#length, y: joined#end#y)`, scope, flag);
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const joined = [...result.computedGeometryValues!.values()].flatMap(({ occurrence, value }) =>
      value.kind === "joinedPath" ? [{ occurrence, value }] : []
    );
    const lengths = form === "fixed" || form === "inline"
      ? scope === "Root" ? [80] : [80, 80]
      : scope === "Root" ? [flag ? 80 : 50] : [50, 80];
    expect(joined.map(entry => entry.value.length).sort((a, b) => a - b)).toEqual(lengths);
    for (const { value } of joined) {
      const both = value.length === 80;
      expect(value).toMatchObject({
        start: point(0, 0), end: both ? point(50, 30) : point(50, 0),
        segments: both ? [edge(point(0, 0), point(50, 0)), edge(point(50, 0), point(50, 30))]
          : [edge(point(0, 0), point(50, 0))]
      });
      expect(value).not.toHaveProperty("elementId");
    }
    expect(new Set(joined.map(entry => JSON.stringify(entry.occurrence))).size).toBe(lengths.length);
    expect([...result.computedGeometry.values()].flatMap(value =>
      value.kind === "point" && value.name === "Read" ? [[value.x, value.y]] : []
    ).sort((a, b) => a[0]! - b[0]!)).toEqual(lengths.map(length => [length, length === 80 ? 30 : 0]));
  });

  it.each(["TypeScript", "Rust"].flatMap(engine =>
    ["offset", "polyline"].flatMap(kind => ["conditional", "fixed", "inline"].map(form => ({ engine, kind, form })))
  ))("$engine pure $kind with $form collection", async ({ engine, kind, form }) => {
    const members = kind === "offset" ? "[A, B]" : "[(0, 0), (50, 0), (50, 30)]";
    const single = kind === "offset" ? "[A]" : "[(0, 0), (50, 0)]";
    const source = form === "conditional" ? `if (flag) { ${members} } else { ${single} }` : members;
    const input = form === "inline" ? members : "members";
    const compiled = await compile(`${edges}
${form === "inline" ? "" : `const members: ${kind === "offset" ? "path" : "point"}[] = ${source}`}
const path: path = ${kind === "offset"
  ? `offset(sources: ${input}, distance: 10, side: @left, closed: false)`
  : `polyline(points: ${input}, closed: false)`}
point Read = coordinate(x: path#length, y: 0)`, "local", true);
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const lengths = kind === "offset" ? [60, 60] : [80, 80];
    if (form === "conditional") lengths[0] = 50;
    expect([...result.computedGeometry.values()].flatMap(value =>
      value.kind === "point" && value.name === "Read" ? [value.x] : []
    ).sort((a, b) => a - b)).toEqual(lengths);
  });
  it.each(["TypeScript", "Rust"])("%s preserves selected stage, immutable members, order, aliases and matched branches", async engine => {
    const compiled = await compile(`line A = segment(start: (0, 0), end: (50, 0))
const B: line = segment(start: (50, 0), end: (50, 30))
line Disabled = segment(start: (0, 0), end: (0, 25))
const choiceValue: choice(use, skip) = @use
const lines: line[] = match choiceValue { @use => [A, B] @skip => [Disabled] }
move A(from: (0, 0), to: (0, 20))
const alias: path[] = lines
const selected: path = alias[1]
point Inspect = coordinate(x: alias.length, y: selected#length)
module Consume(paths: path[]) {
  const forwarded: path[] = paths
  line Joined = join(paths: forwarded, closed: false)
  line Offset = offset(sources: forwarded, distance: 10, side: @left, closed: false)
  const joined: path = join(paths: forwarded, closed: false)
  point Read = coordinate(x: joined#length, y: joined#end#y)
}
instance Instance = Consume(paths: alias)`, "Root", true);
    const drawableA = compiled.document!.elements.find(element => element.name === "A")!.id;
    for (const name of ["Joined", "Offset"]) {
      const owner = compiled.document!.elements.find(element => element.name === name)!.id;
      expect(compiled.typedDependencyGraph?.directByEndpointId.get(`element:${owner}`)).toContainEqual(expect.objectContaining({
        requiredness: "conditional",
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: drawableA, stagePath: ["base"] })
      }));
    }
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const geometry = (name: string) => [...result.computedGeometry.values()].find(value => value.name === name);
    expect(geometry("A")).toMatchObject({ start: point(0, 20), end: point(50, 20) });
    expect(geometry("Inspect")).toMatchObject({ x: 2, y: 30 });
    expect(geometry("Read")).toMatchObject({ x: 80, y: 30 });
    expect(geometry("Joined")).toMatchObject({
      length: 80, segments: [edge(point(0, 0), point(50, 0)), edge(point(50, 0), point(50, 30))]
    });
    expect(geometry("Offset")).toMatchObject({
      length: 60, segments: [edge(point(0, 10), point(40, 10)), edge(point(40, 10), point(40, 30))]
    });
    expect(geometry("Joined")).toMatchObject({ pathIds: [drawableA] });
    expect(geometry("Offset")).toMatchObject({ baseLineIds: [drawableA] });
  });

  it.each(["TypeScript", "Rust"])("%s preserves reversed orientation and duplicate members", async engine => {
    const compiled = await compile(`${edges}
line Back = segment(start: (50, 30), end: (50, 0))
const paths: path[] = if (flag) { [Back, A, A] } else { [A] }
line Joined = join(paths: paths, closed: false)`, "Root", true);
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    const joined = [...result.computedGeometry.values()].find(value => value.name === "Joined");
    const id = (name: string) => compiled.document!.elements.find(element => element.name === name)!.id;
    expect(joined).toMatchObject({
      length: 130, start: point(50, 30), end: point(50, 0), pathIds: [id("Back"), id("A"), id("A")],
      segments: [edge(point(50, 30), point(50, 0)), edge(point(50, 0), point(0, 0)), edge(point(0, 0), point(50, 0))]
    });
  });

  it.each(["TypeScript", "Rust"].flatMap(engine => [false, true].map(disconnected => ({ engine, disconnected }))))(
    "$engine preserves per-instance Join orientation and diagnostics (disconnected=$disconnected)",
    async ({ engine, disconnected }) => {
      const compiled = await compile(`line A = segment(start: (0, 0), end: (10, 0))
line B = segment(start: (10, 0), end: (20, 0))
line Gap = segment(start: (30, 0), end: (40, 0))
const paths: path[] = if (flag) { [A, B] } else { [B, ${disconnected ? "Gap" : "A"}] }
line Joined = join(paths: paths, closed: false)
const joined: path = join(paths: paths, closed: false)`, "local", true);
      const result = await evaluate(compiled, engine);
      const joinedId = (group: string) => {
        const elements = compiled.document!.elements;
        const parent = elements.find(element => element.name === group)!;
        return elements.find(element => element.name === "Joined" && element.parentGroupId === parent.id)!.id;
      };
      const forward = {
        kind: "joinedPath", length: 20, closed: false, start: point(0, 0), end: point(20, 0),
        segments: [edge(point(0, 0), point(10, 0)), edge(point(10, 0), point(20, 0))]
      };
      const reverse = {
        kind: "joinedPath", length: 20, closed: false, start: point(20, 0), end: point(0, 0),
        segments: [edge(point(20, 0), point(10, 0)), edge(point(10, 0), point(0, 0))]
      };
      expect(result.computedGeometry.get(joinedId("First"))).toMatchObject(forward);
      const values = [...result.computedGeometryValues!.values()];
      if (disconnected) {
        expect(result.computedGeometry.get(joinedId("Second"))).toBeUndefined();
        expect(result.errors).toEqual([expect.objectContaining({
          elementId: joinedId("Second"), elementName: "Joined", message: expect.stringContaining("chain end")
        })]);
        expect(result.geometryValueErrors).toEqual([expect.objectContaining({ message: expect.stringMatching(/not continuous/i) })]);
        expect(values).toHaveLength(1);
        expect(values[0]!.value).toMatchObject(forward);
        expect(values[0]!.occurrence.instancePath).not.toEqual(result.geometryValueErrors![0]!.occurrence.instancePath);
      } else {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
        expect(result.computedGeometry.get(joinedId("Second"))).toMatchObject(reverse);
        expect(values).toHaveLength(2);
        for (const expected of [forward, reverse]) {
          const actual = values.find(({ value }) => value.kind === "joinedPath" && value.start?.x === expected.start.x);
          expect(actual?.value).toMatchObject(expected);
        }
        expect(values[0]!.occurrence.instancePath).not.toEqual(values[1]!.occurrence.instancePath);
      }
    }
  );

  it.each(["TypeScript", "Rust"])("%s distinguishes empty and unavailable selected inputs", async engine => {
    const compiled = await compile(`${edges}
line Disabled = segment(start: (0, 0), end: (0, 1 / 0))
const paths: path[] = if (flag) { [] } else { [Disabled, B] }
line Joined = join(paths: paths, closed: false)
line Offset = offset(sources: paths, distance: 10, side: @left, closed: false)
const joined: path = join(paths: paths, closed: false)`, "local", true);
    const result = await evaluate(compiled, engine);
    const errorFor = (parent: string, name: string) => {
      const elements = compiled.document!.elements;
      const parentId = elements.find(element => element.name === parent)!.id;
      const id = elements.find(element => element.name === name && element.parentGroupId === parentId)!.id;
      expect(result.computedGeometry.get(id)).toBeUndefined();
      return result.errors.find(error => error.elementId === id);
    };
    expect(errorFor("First", "Joined")?.message).toContain("paths は空");
    expect(errorFor("First", "Offset")?.message).toContain("基準線");
    const disabled = compiled.document!.elements.find(element =>
      element.name === "Disabled" && element.parentGroupId === compiled.document!.elements.find(parent => parent.name === "Second")!.id
    )!;
    expect(errorFor("Second", "Joined")?.missingDependencyId).toBe(disabled.id);
    expect(errorFor("Second", "Offset")?.missingDependencyId).toBe(disabled.id);
    expect(result.geometryValueErrors?.map(error => error.message)).toEqual(expect.arrayContaining([
      expect.stringMatching(/empty|at least one/i), expect.stringMatching(/unavailable|invalid/i)
    ]));
    expect(result.geometryValueErrors).toHaveLength(2);
  });

  it.each(["TypeScript", "Rust"])("%s preserves conditional point[] polyline and collection reads", async engine => {
    const compiled = await compile(`${edges}
const paths: path[] = if (flag) { [A, B] } else { [B] }
const vertices: point[] = if (flag) { [A#start, A#end, B#end] } else { [A#start, B#end] }
const selected: path = paths[0]
point Measure = coordinate(x: paths.length, y: selected#length)
line Outline = polyline(points: vertices, closed: false)`, "local", true);
    const result = await evaluate(compiled, engine);
    expect(result.errors).toEqual([]);
    const elements = compiled.document!.elements;
    for (const [instance, count, selectedLength] of [["First", 2, 50], ["Second", 1, 30]] as const) {
      const parentId = elements.find(element => element.name === instance)!.id;
      const geometry = (name: string) => result.computedGeometry.get(
        elements.find(element => element.name === name && element.parentGroupId === parentId)!.id
      );
      expect(geometry("Measure")).toMatchObject({ x: count, y: selectedLength });
      const outline = geometry("Outline");
      expect(outline).toMatchObject({ kind: "polyline", start: point(0, 0), end: point(50, 30) });
      if (outline?.kind !== "polyline") throw new Error("expected polyline");
      expect(outline.segments).toHaveLength(count);
      expect(outline.length).toBeCloseTo(count === 2 ? 80 : Math.hypot(50, 30));
    }
  });

});

describe("#1760 example authoring and dependency evaluation", () => {
  const boundsFor = (compiled: ReturnType<typeof compileDslDocument>, result: ReturnType<typeof evaluateCompiled>, name: string) => {
    expect(result.errors).toEqual([]);
    return compiled.document!.elements.filter(element => element.name === name).map(element => {
      const geometry = result.computedGeometry.get(element.id);
      if (!geometry || !("start" in geometry) || !geometry.start || !("end" in geometry) || !geometry.end) {
        throw new Error(`Missing endpoints for ${name}`);
      }
      return [geometry.start.x, geometry.start.y, geometry.end.x, geometry.end.y];
    });
  };

  it("evaluates current example instances through the resolved Rust payload", () => {
    const compiled = compileFreshCanonicalText(exampleLibrary, true).currentCompiled;
    expect(compiled.diagnostics).toEqual([]);
    for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(boundsFor(compiled, evaluation, "BC")).toEqual([[60, 0, 30, 30], [90, 0, 45, 30]]);
    }
  }, 20_000);

  it("moves the independent example line while leaving its source line in place", () => {
    const compiled = compileFreshCanonicalText([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "example {",
      "  line Copy = from(source: Base)",
      "  move Copy(from: (0, 0), to: (0, 30))",
      "}"
    ].join("\n")).currentCompiled;
    expect(compiled.diagnostics).toEqual([]);
    for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(boundsFor(compiled, evaluation, "Base")).toEqual([[0, 0, 100, 0]]);
      expect(boundsFor(compiled, evaluation, "Copy")).toEqual([[0, 30, 100, 30]]);
    }
  }, 20_000);

  it("loads and evaluates the direct example through MCP", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nui-1760-mcp-"));
    const path = join(directory, "authored.nui");
    const rust = createRustStdioParityClient(process.cwd());
    try {
      writeFileSync(path, exampleLibrary);
      const snapshot = await loadFreshNuiDocumentSnapshot(path, "document_evaluate", true);
      expect(snapshot.compileStatus).toBe("valid");
      const ids = snapshot.currentCompiled.document!.elements.filter(element => element.name === "BC").map(element => element.id);
      const load = vi.fn(loadFreshNuiDocumentSnapshot);
      const result = await evaluateNuiDocument(path, { requestedElementIds: ids }, {
        transport: rust.evaluateInput, loadSnapshot: load, stagedRootScalarReferenceRoles: true
      });
      expect(load.mock.calls.map(call => call.slice(1))).toEqual([["document_evaluate", true], ["document_evaluate", true]]);
      expect(result.sourceIdentity).toEqual(snapshot.sourceIdentity);
      expect(result.status).toBe("evaluated");
      expect(result.evaluation?.errors).toEqual([]);
      expect(result.evaluation?.computedGeometry?.map(geometry => {
        if (geometry.kind !== "line" || !geometry.start || !geometry.end) throw new Error("MCP geometry must be a line");
        return [geometry.start.x, geometry.start.y, geometry.end.x, geometry.end.y];
      })).toEqual([[60, 0, 30, 30], [90, 0, 45, 30]]);
    } finally {
      rust.dispose();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 20_000);

  it.each([
    ["valid example", exampleLibrary],
    ["example-only missing argument", exampleLibrary.replace("base: Origin, width: 60", "base: Origin")],
    ["example-only undefined reference", exampleLibrary.replace("base: Origin, width: 60", "base: Missing, width: 60")],
    ["example-only type error", exampleLibrary.replace("width: 60", 'width: "wide"')],
    ["example-only evaluation error", exampleLibrary.replace("width: 60", "width: 60 / 0")],
    ["example-only syntax error", exampleLibrary.replace("  layer Trial", "  unknownStatement")],
  ])("isolates a %s through direct and transitive imports", async (_label, library) => {
    const sourceLibrary = savedSource("library", "library-content", library);
    const sourceFacade = savedSource("facade", "facade-content", exampleFacade);
    const dependencies = new Map([
      ["direct|./library.nui", sourceLibrary], ["transitive|./facade.nui", sourceFacade], ["facade|./library.nui", sourceLibrary]
    ]);
    for (const root of [
      rootSource("direct", exampleImporter),
      rootSource("transitive", exampleImporter.replace("./library.nui", "./facade.nui"))
    ]) {
      const { graph, compiled } = await compileImported(root, dependencies, undefined, undefined, true);
      expect(graph.valid).toBe(true);
      const savedNames = graph.nodes.get(sourceLibrary.documentId)!.artifact.parsed.statements.map(statement => statement.name);
      for (const name of ["Origin", "Sample", "Other", "Trial"]) expect(savedNames).not.toContain(name);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.document?.elements.map(element => element.name)).not.toContain("Origin");
      expect(boundsFor(compiled, evaluateCompiledWithRust(compiled), "BC")).toEqual([[180, 0, 140, 30]]);
    }
  }, 20_000);

  it("rejects a dependency with unknown example boundaries or broken public Source", async () => {
    const root = rootSource("direct", exampleImporter);
    for (const library of [
      exampleLibrary.trimEnd().slice(0, -1),
      exampleLibrary.replace("line BC = segment(start: B", "line BC = segment(start: Missing")
    ]) {
      const dependency = savedSource("library", "invalid-library", library);
      const { context, compiled } = await compileImported(root, new Map([["direct|./library.nui", dependency]]), undefined, undefined, true);
      expect(context.valid).toBe(false);
      expect(compiled.document).toBeNull();
    }
  });
});

it("#1760 preserves a same-root Module definition owner through Canvas transport and patches it once", async () => {
  const source = [
    "nui 1", 'import "./library.nui" as lib',
    "module Local() {", "  point Handle = coordinate(x: 10, y: 5)", "}",
    "example {",
    "  point Origin = coordinate(x: 100, y: 100)",
    "  instance Imported = lib::Triangle(base: Origin, width: 15)",
    "  instance One = Local()", "  instance Two = Local()", "}"
  ].join("\n");
  const deps = new Map([["root|./library.nui", savedSource("library", "library-content", exampleLibrary)]]);
  const { graph, compiled } = await compileImported(rootSource("root", source), deps, undefined, undefined, true);
  const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 1760 });
  expect(runtime).not.toBeNull();
  const transported = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(runtime))).sourceEditing?.compiled;
  if (!transported || !isLastGoodDslDocument(transported)) throw new Error("missing exact Canvas source editing authority");
  const point = transported.document.elements.find(item => item.type === "freePoint" && item.name === "Handle");
  if (!point || point.type !== "freePoint") throw new Error("missing local materialized point");
  expect(sourceOwnerForRuntimeElementId(transported, point.id)).toMatchObject({ kind: "moduleBody", sourceDocumentId: "root" });
  const imported = transported.document.elements.find(item => item.name === "A")!;
  expect(sourceOwnerForRuntimeElementId(transported, imported.id)).toBeNull();
  const patch = buildModuleModelPatch({
    doc: transported, docText: source, sourceText: source, diagnostics: [], bindingIssueDiagnostics: []
  }, {
    ...transported.document, elements: transported.document.elements.map(item => item.id === point.id ? { ...point, x: 19 } : item)
  });
  if (patch.status !== "ready") throw new Error(JSON.stringify(patch));
  expect(patch.splices).toHaveLength(1);
  const edited = applyLineSplices(source, patch.splices);
  expect(edited).toBe(source.replace("x: 10, y: 5", "x: 19, y: 5"));
  const revised = await compileImported(rootSource("root", edited), deps, undefined, undefined, true);
  const evaluation = evaluateCompiledWithRust(revised.compiled);
  expect(evaluation.errors).toEqual([]);
  expect(revised.compiled.document!.elements.filter(item => item.name === "Handle").map(item => {
    const geometry = evaluation.computedGeometry.get(item.id);
    return geometry?.kind === "point" ? [geometry.x, geometry.y] : null;
  })).toEqual([[19, 5], [19, 5]]);
}, 20_000);

it("#1760 lowers a generated parameter target at its caller's execution position in both evaluators", () => {
  const compiled = compileFreshCanonicalText(generatedInput).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  const element = compiled.document!.elements.find(item => item.name === "Use")!;
  for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(element.id)).toMatchObject({
      start: { x: 0, y: 3 }, end: { x: 20, y: 3 }
    });
  }
}, 20_000);

it("example Style resolves at the caller without leaking to saved imported Module geometry", async () => {
  const source = [
    "nui 1", 'import "./lib.nui" as lib',
    "style Guide {", "  width: 0.8px,", "}",
    "example [Guide] {",
    "  point GuidePoint = coordinate(x: 2, y: 3)",
    "  instance Sample = lib::Panel()",
    "}"
  ].join("\n");
  const main = rootSource("file:///example-style/main.nui", source);
  const library = savedSource("file:///example-style/lib.nui", "example-style-v1", [
    "nui 1", "export module Panel() {",
    "  line Outline = segment(start: (0, 0), end: (5, 0))", "}",
    "example [Missing] {",
    "  point Extra = coordinate(x: 10, y: 10)",
    "}"
  ].join("\n"));
  const { compiled, graph } = await compileImported(main, new Map([[`${main.documentId}|./lib.nui`, library]]));
  expect(graph.valid).toBe(true);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("missing exact example Style compilation");
  const doc = compiled.document;
  expect(doc.elements.map(element => element.name)).not.toContain("Extra");
  const helper = doc.elements.find(element => element.name === "GuidePoint")!;
  const outline = doc.elements.find(element => element.name === "Outline")!;
  expect(helper.exampleDrawingStyle?.modifierSourceIdentities).toEqual([doc.modifiers!.find(style => style.name === "Guide")!.sourceIdentity]);
  expect(outline.exampleDrawingStyle).toBeUndefined();
  const injected = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof injected !== "string") throw new Error("missing production Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: injected });
  try {
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: doc.evaluationLimitIndex });
    const results = [evaluateCompiled(compiled), evaluationPayloadToResult(await rust.evaluate(doc.elements, options))];
    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(result.effectiveDrawingModifierStrokes?.get(helper.id)).toMatchObject({
        color: { kind: "themeRole", role: "muted" }, widthPx: 0.8, style: "solid"
      });
      expect(result.computedGeometry.get(outline.id)).toMatchObject({ kind: "line", length: 5 });
      expect(result.effectiveDrawingModifierStrokes?.get(outline.id)).toBeUndefined();
    }
  } finally { await rust.dispose(); }
  const use = source.indexOf("[Guide]") + 1, declaration = source.indexOf("style Guide") + "style ".length;
  const rename = planDslRenameEditsResult({ source: { normalizedSource: source, sourceRevision: 1 },
    semantic: { sourceRevision: 1, compiled } }, use, "Trial");
  expect(rename.status).toBe("ok");
  if (rename.status === "ok") expect(rename.plan.edits).toEqual([declaration, use].map(from => ({
    from, to: from + "Guide".length, expectedText: "Guide", newText: "Trial"
  })));
}, 120000);

it("#2320 keeps authored members tied to the saved Module definition and caller instance", async () => {
  const root = rootSource("reference-role-root", [
    "nui 1",
    'import "./library.nui" as saved',
    "module Marker() {",
    "  line Edge = segment(start: (0, 0), end: (4, 0))",
    "  const Width: number = 7",
    "  export { Edge: Edge, Width: Width }",
    "}",
    "instance Local = Marker()",
    "instance External = saved::Marker()",
    "point Use = coordinate(x: Local.Edge#length, y: External.Edge#length)",
    "point Values = coordinate(x: Local.Width, y: External.Width)",
    "line Join = segment(start: Local.Edge#end, end: External.Edge#end)",
    "const externalWidth: number = External.Width"
  ].join("\n"));
  const library = savedSource("reference-role-library", "reference-role-library-r1", [
    "nui 1",
    "export module Marker() {",
    "  line Edge = segment(start: (0, 0), end: (29, 0))",
    "  const Width: number = 31",
    "  line Hidden = segment(start: (0, 0), end: (99, 0))",
    "  export { Edge: Edge, Width: Width }",
    "}"
  ].join("\n"));
  const { compiled } = await compileImported(root, new Map([[root.documentId + "|./library.nui", library]]), undefined, undefined, true);
  expect(compiled.diagnostics).toEqual([]);
  const use = compiled.statements.findIndex(statement => statement.name === "Use");
  const runtime = compiled.moduleGeometryRuntime;
  if (!runtime?.resolveRootAuthoredDrawableMember) throw new Error("Missing compiled authored member lookup");
  const resolve = (path: string, member: string) =>
    runtime.resolveRootAuthoredDrawableMember!(use, parseDslReferenceToken(path), member);
  const local = resolve("Local", "Edge");
  const external = resolve("External", "Edge");
  expect(local).not.toBeNull();
  expect(external).not.toBeNull();
  expect(external).not.toBe(local);
  const origins = compiled.moduleMaterialization?.originByRuntimeElementId;
  expect(origins?.get(local!)?.sourceDocumentId).toBe(root.documentId);
  expect(origins?.get(external!)?.sourceDocumentId).toBe(library.documentId);
  expect(resolve("External", "Hidden")).toBeNull();
  expect(resolve("External::Edge", "anything")).toBeNull();
  for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(local!)).toMatchObject({ kind: "line", end: { x: 4, y: 0 } });
    expect(evaluation.computedGeometry.get(external!)).toMatchObject({ kind: "line", end: { x: 29, y: 0 } });
    const useId = compiled.sourceElementsByStatementIndex.get(use)?.id;
    expect(useId).toBeDefined();
    expect(evaluation.computedGeometry.get(useId!)).toMatchObject({ kind: "point", x: 4, y: 29 });
    const valuesId = compiled.document!.elements.find(element => element.name === "Values")?.id;
    expect(evaluation.computedGeometry.get(valuesId!)).toMatchObject({ kind: "point", x: 7, y: 31 });
    const join = compiled.document!.elements.find(element => element.name === "Join")!;
    expect(evaluation.computedGeometry.get(join.id)).toMatchObject({ kind: "line", start: { x: 4, y: 0 }, end: { x: 29, y: 0 } });
    const scalar = compiled.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "externalWidth");
    expect(evaluation.computedScalarBindings?.get(scalar!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 31 } });
  }
});

it("#2320 resolves authored nested public geometry in the exact saved defining graph", async () => {
  const root = rootSource("authored-export-root", [
    "nui 1",
    'import "./owner.nui" as saved',
    "module Part() {",
    "  line Edge = segment(start: (0, 0), end: (4, 0))",
    "  export { Edge: Edge }",
    "}",
    "instance Use = saved::Owner()"
  ].join("\n"));
  const library = savedSource("authored-export-owner", "authored-export-owner-r1", [
    "nui 1",
    'import "./part.nui" as child',
    "export module Owner() {",
    "  instance Nested = child::Part()",
    "  const Measured: number = Nested.Edge#length + 1",
    "  export { Measured: Measured }",
    "}"
  ].join("\n"));
  const part = savedSource("authored-export-part", "authored-export-part-r1", [
    "nui 1",
    "export module Part() {",
    "  line Edge = segment(start: (0, 0), end: (29, 0))",
    "  line Hidden = segment(start: (0, 0), end: (91, 0))",
    "  export { Edge: Edge }",
    "}"
  ].join("\n"));
  const { graph, compiled, semantics } = await compileImported(root, new Map([
    [root.documentId + "|./owner.nui", library],
    [library.documentId + "|./part.nui", part]
  ]), undefined, undefined, true);
  expect(graph.valid).toBe(true);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a complete materialized graph");
  const use = compiled.moduleSemanticAnalysis!.instances.find(instance => instance.name === "Use")!;
  const owner = semantics.analysesByDocument.get(library.documentId)!.definitions.find(definition => definition.name === "Owner")!;
  const measured = owner.localScalars.find(entry => entry.name === "Measured")!;
  expect(measured.initializer?.geometryProperties).toMatchObject([{
    target: { kind: "deferredModuleExportProperty", exportName: "Edge", property: "length", exportedIdentity: { documentId: part.documentId } }
  }]);
  const binding = moduleScalarBindingIdFor([use.statementId], owner.statementId, measured.statementId);
  for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: 30 } });
  }
});

it("#2320 carries authored endpoint recipes through a saved Module graph without reusing an old parse", async () => {
  const root = rootSource("authored-recipe-root", [
    "nui 1",
    'import "./library.nui" as saved',
    "instance M = saved::Maker()",
    "line Use = segment(start: (0, 0), end: M.Edge#end)"
  ].join("\n"));
  const library = savedSource("authored-recipe-library", "authored-recipe-library-r1", [
    "nui 1",
    "export module Maker() {",
    "  line Edge = segment(start: (0, 0), end: (10, 0))",
    "  line Guide = segment(start: (12, 0), end: (21, 0))",
    "  extend Edge#end(to: Guide#end)",
    "  export { Edge: Edge }",
    "}"
  ].join("\n"));
  const dependencies = new Map([[root.documentId + "|./library.nui", library]]);
  const cache = new SavedDocumentArtifactCache();
  const legacyLibrary = savedSource("authored-recipe-library", "authored-recipe-library-old-spelling",
    library.normalizedSource.replace("extend Edge#end(to: Guide#end)", "extend Edge.end(to: Guide.end)"));
  const legacyDependencies = new Map([[root.documentId + "|./library.nui", legacyLibrary]]);
  const previous = await compileImported(root, legacyDependencies, cache, undefined, true);
  // The dot is grammatically a member separator. The current saved
  // artifact is rejected semantically because Edge is not a member owner.
  const invalid = expect.objectContaining({
    code: "module-semantic-invalid",
    presentation: {
      key: "diagnostic.reference-separator-geometry-property",
      parameters: { reference: "Guide.end", correction: "Guide#end" }
    },
    location: expect.objectContaining({ source: expect.objectContaining({
      documentId: library.documentId,
      savedSourceFingerprint: legacyLibrary.savedSourceFingerprint
    }) })
  });
  expect(previous.semantics.diagnostics).toContainEqual(invalid);
  expect(previous.compiled.diagnostics).toContainEqual(expect.objectContaining({
    severity: "error", code: "module-semantic-invalid",
    location: expect.objectContaining({source:expect.objectContaining({documentId:library.documentId,savedSourceFingerprint:legacyLibrary.savedSourceFingerprint})})
  }));
  expect(previous.compiled.diagnostics.some(row=>row.code==="module-unresolved-callee")).toBe(false);
  expect(previous.compiled.document).toBeNull();
  expect(cache.get(library.documentId, legacyLibrary.savedSourceFingerprint, true)?.source)
    .toEqual(legacyLibrary);
  const { graph, compiled } = await compileImported(root, dependencies, cache, undefined, true);
  expect(graph.nodes.get(library.documentId)!.artifact.parsed.diagnostics).toEqual([]);
  expect(graph.valid).toBe(true);
  expect(compiled.diagnostics).toEqual([]);
  const edge = compiled.document!.elements.find(element => element.name === "Edge")!;
  const use = compiled.document!.elements.find(element => element.name === "Use")!;
  expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(edge.id)?.sourceDocumentId).toBe(library.documentId);
  expect(compiled.runtimeTransformationRecipes?.some(recipe =>
    recipe.targets.some(target => target.ownerId === edge.id && target.endpointKey === "end"))).toBe(true);
  for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(edge.id)).toMatchObject({ kind: "line", end: { x: 21, y: 0 } });
    expect(evaluation.computedGeometry.get(use.id)).toMatchObject({ kind: "line", end: { x: 21, y: 0 } });
  }
  const legacyAgain = await compileImported(root, legacyDependencies, cache, undefined, true);
  expect(legacyAgain.semantics.diagnostics).toContainEqual(invalid);
  expect(legacyAgain.compiled.diagnostics).toEqual(previous.compiled.diagnostics);
});

it.each(["mapped", "direct"] as const)("#2391/#2398 shares a saved %s palette across consumers through Canvas, real SVG and PDF", async form => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Expected immutable Rust stdio fixture");
  const path = realpathSync(binary);
  const mode = statSync(path).mode;
  if ((mode & 0o111) === 0 || (mode & 0o222) !== 0) throw new Error("Expected read-only executable");
  const exchange = (input: Record<string, unknown>) => {
    const response = JSON.parse(execFileSync(path, [], {
      input: JSON.stringify({ id: 2391, ...input }) + "\n", encoding: "utf8", timeout: 10_000
    }).trim()) as { id: number; payload: unknown; error?: string };
    expect(response.id).toBe(2391);
    expect(response.error).toBeUndefined();
    return response.payload;
  };
  const rootId = "file:///palette-2391/main.nui";
  const paletteId = "file:///palette-2391/palette.nui";
  const consumerId = "file:///palette-2391/consumer.nui";
  const consumer = (kind: string, origin: number, exported = false) => [
    `${exported ? "export " : ""}module ${kind}() {`, "  instance Palette = paletteLib::ThreadPalette()",
    "  const DMC14: string = \"#001122\"",
    "  style Hair {", "    width: 0px,", "    fill: Palette.DMC14,", "  }",
    "  style Edge {", "    width: 2px,", "    color: Palette.DMC300,", "  }",
    `  line Closed[Hair] = polyline(points: [(${origin},0),(${origin+10},0),(${origin+10},10)], closed: true)`,
    `  line Stroke[Edge] = segment(start: (${origin},0), end: (${origin+10},0))`, "}"
  ];
  const savedConsumer = ["nui 1", 'import "./palette.nui" as paletteLib', ...consumer("ExpressionColor", 22, true)].join("\n");
  const source = ["nui 1", 'import "./palette.nui" as paletteLib', 'import "./consumer.nui" as savedFace',
    ...consumer("FaceColor", 0),
    "module IndependentPalette() {", '  const Same: string = "#124578"',
    "  export { DMC14: Same }", "}",
    "instance Independent = IndependentPalette()",
    "style OtherPaint {", "  width: 0px,", "  fill: Independent.DMC14,", "}",
    "style DirectPaint {", "  width: 0px,", "  fill: #a81747,", "}",
    "instance Thread = paletteLib::ThreadPalette()",
    "style ThirdPaint {", "  width: 0px,", "  fill: Thread.DMC761,", "}",
    "namespace Printed {", "  instance Face = FaceColor()", "  instance Expression = savedFace::ExpressionColor()",
    "  line Other[OtherPaint] = polyline(points: [(42,0),(52,0),(52,10)], closed: true)",
    "  line Direct[DirectPaint] = polyline(points: [(62,0),(72,0),(72,10)], closed: true)",
    "  line Third[ThirdPaint] = polyline(points: [(82,0),(92,0),(92,10)], closed: true)", "}",
    "group PrintedGeometry = Printed::*", "layout Sheet {", "  place PrintedGeometry(at: (0, 0))", "}",
    "svg Vector(layout: Sheet, layers: [default], margin: 0)",
    "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 0)"
  ].join("\n");
  const paint = (fill: string, choice: "valid" | "missing" | "computed" | "optional" = "valid") => {
    const colors = [
      ...(choice === "missing" ? [] : [["DMC14", choice === "optional" ? "string?" : "string",
        choice === "computed" ? '("#D0FBB2" + "")' : JSON.stringify(fill)]]),
      ["DMC300", "string", '"#6F2F00"'],
      ["DMC761", "string", '"#FFC9C9"'],
      ...Array.from({ length: 63 }, (_, index) => [
        `Tone${String(index).padStart(2, "0")}`, "string",
        JSON.stringify(`#${(0x258036 + index * 0x503).toString(16).padStart(6, "0")}`)
      ])
    ];
    return ["nui 1", "export module ThreadPalette() {", ...(form === "direct"
      ? ["  export {", ...colors.map(([name, type, literal]) => `    const ${name}: ${type} = ${literal}`), "  }"]
      : [...colors.map(([name, type, literal]) => `  const ${name}Value: ${type} = ${literal}`),
        `  export { ${colors.map(([name]) => `${name}: ${name}Value`).join(", ")} }`]), "}"].join("\n");
  };
  const cache = new SavedDocumentArtifactCache();
  const out = mkdtempSync(join(tmpdir(), "nui-2391-color-"));
  const dependencyMap = (savedPalette: DependencySavedSourceSnapshot) => new Map([
    [rootId + "|./palette.nui", savedPalette],
    [consumerId + "|./palette.nui", savedPalette],
    [rootId + "|./consumer.nui", savedSource(consumerId, "consumer-v1", savedConsumer)]
  ]);
  const original = savedSource(paletteId, "palette-1", paint("#d0fbb2"));
  const changed = savedSource(paletteId, "palette-2", paint("#fe9821"));
  try {
    for (const [savedPalette, fill, rgb, revision] of [
      [original, "#d0fbb2", [208, 251, 178], 1],
      [changed, "#fe9821", [254, 152, 33], 2]
    ] as const) {
      const { graph, semantics, compiled } = await compileImported(
        { ...rootSource(rootId, source), sourceRevision: revision },
        dependencyMap(savedPalette),
        cache, undefined, true
      );
      expect(graph.nodes.get(savedPalette.documentId)?.artifact.source).toEqual(savedPalette);
      const catalog = semantics.analysesByDocument.get(savedPalette.documentId)?.definitions.find(item => item.name === "ThreadPalette");
      expect(catalog?.exports.map(item => item.name)).toEqual(["DMC14", "DMC300", "DMC761",
        ...Array.from({ length: 63 }, (_, index) => `Tone${String(index).padStart(2, "0")}`)]);
      const savedStatements = graph.nodes.get(savedPalette.documentId)?.artifact.parsed.statements ?? [];
      for (const [index, entry] of (catalog?.exports ?? []).entries()) {
        const authored = savedStatements[entry.exportedStatementIndex];
        expect(authored?.kind).toBe("typedDeclaration");
        if (authored?.kind === "typedDeclaration" && index >= 3) {
          expect(authored.initializer).toBe(JSON.stringify(`#${(0x258036 + (index - 3) * 0x503).toString(16).padStart(6, "0")}`));
        }
      }
      expect(graph.diagnostics).toEqual([]);
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Expected current saved palette graph");
      const { elements } = compiled.document;
      const strokes = elements.filter(element => element.name === "Stroke");
      const closed = elements.filter(element => element.name === "Closed");
      expect(strokes).toHaveLength(2);
      expect(closed).toHaveLength(2);
      const ts = evaluateCompiled(compiled);
      const prepared = prepareRustEvaluation(elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      expect(prepared.rustEligible).toBe(true);
      const rust = await evaluatePreparedRust(prepared, async input => exchange({ input }) as EvaluationPayload);
      const previewPlans = new Map<OutputPlan["kind"], OutputPlan>();
      for (const evaluation of [ts, rust]) {
        const canvasStrokes: unknown[] = [];
        const canvas = {
          lineWidth: 0, strokeStyle: "", clearRect: () => {}, fillRect: () => {}, beginPath: () => {},
          moveTo: () => {}, lineTo: () => {}, setLineDash: () => {},
          stroke: () => canvasStrokes.push([canvas.strokeStyle, canvas.lineWidth])
        };
        const lines = strokes.map(stroke => evaluation.computedGeometry.get(stroke.id)).filter(shape => shape?.kind === "line");
        const polylines = elements.filter(element => ["Closed", "Other", "Direct", "Third"].includes(element.name ?? ""))
          .map(element => evaluation.computedGeometry.get(element.id)).filter(shape => shape?.kind === "polyline");
        expect(lines).toHaveLength(2);
        expect(polylines).toHaveLength(5);
        const visibleElementIds = new Set(evaluation.effectiveVisibleElementIds);
        expect(polylines.every(item => item.closed && visibleElementIds.has(item.elementId))).toBe(true);
        const renderWith = (effectiveDrawingModifierStrokes: typeof evaluation.effectiveDrawingModifierStrokes) => renderCanvasGeometry({
          ctx: canvas as unknown as CanvasRenderingContext2D,
          size: { width: 100, height: 100 }, viewport: { panX: 0, panY: 0, zoom: 1 },
          lines, arcs: [], curves: [], offsetLines: [], points: [], polylines,
          visibleElementIds, selectedElementIdSet: new Set(), selectedElementId: null,
          ...(effectiveDrawingModifierStrokes ? { effectiveDrawingModifierStrokes } : {}),
          canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
          showCanvasPoints: false, isPointPickActive: false, isLinePickActive: false, isNumericReferencePickActive: false
        });
        renderWith(evaluation.effectiveDrawingModifierStrokes);
        expect(canvasStrokes).toEqual([["#6f2f00", 2], ["#6f2f00", 2]]);
        // Prove the same path is actually traversed by the renderer: forcing a
        // single ordinary outline produces one extra stroke on that geometry.
        const pathId = closed[0]!.id;
        const stroke = evaluation.effectiveDrawingModifierStrokes?.get(pathId);
        if (!stroke) throw new Error("Expected the evaluated suppressed stroke");
        const enabled = new Map(evaluation.effectiveDrawingModifierStrokes);
        enabled.set(pathId, { ...stroke, widthPx: 3, color: { kind: "fixed", hex: "#137137" } });
        canvasStrokes.length = 0;
        renderWith(enabled);
        expect(canvasStrokes).toHaveLength(3);
        expect(canvasStrokes).toContainEqual(["#137137", 3]);
        expect(evaluation.errors).toEqual([]);
        const resolutions = effectiveDrawingModifierResolutionsFromResult(evaluation);
        for (const item of closed) expect(resolutions.get(item.id)).toMatchObject({
          widthPx: { value: 0 }, fill: { value: { kind: "fixed", hex: fill } }
        });
        for (const item of strokes) expect(evaluation.effectiveDrawingModifierStrokes?.get(item.id)).toMatchObject({
          widthPx: 2, color: { kind: "fixed", hex: "#6f2f00" }
        });
        for (const output of [...compiled.document.svgOutputs, ...compiled.document.printOutputs]) {
          const plan = buildOutputPlan({ compiledDocument: compiled, evaluation, output });
          expect(plan.drawables.filter(item => item.name === "Closed")).toMatchObject([
            { stroke: { widthMm: 0 }, fill: { colorHex: fill } },
            { stroke: { widthMm: 0 }, fill: { colorHex: fill } }
          ]);
          expect(plan.drawables.filter(item => item.name === "Stroke")).toMatchObject([
            { stroke: { colorHex: "#6f2f00" } }, { stroke: { colorHex: "#6f2f00" } }
          ]);
          for (const [name, colorHex] of [["Other", "#124578"], ["Direct", "#a81747"], ["Third", "#ffc9c9"]]) {
            expect(plan.drawables.filter(item => item.name === name)).toMatchObject([{ stroke: { widthMm: 0 }, fill: { colorHex } }]);
          }
          if (evaluation !== rust) continue;
          previewPlans.set(plan.kind, plan);
          const destination = join(out, `palette-${revision}.${plan.kind === "svg" ? "svg" : "pdf"}`);
          expect(exchange({ exportOutput: { path: destination, payload: plan.rustPayload } })).toEqual({ exported: true });
          if (plan.kind === "svg") {
            const svg = new DOMParser().parseFromString(readFileSync(destination, "utf8"), "image/svg+xml");
            expect(svg.querySelector("parsererror")).toBeNull();
            expect(svg.querySelectorAll(`path[fill="${fill}"][stroke="none"]`)).toHaveLength(2);
            expect(svg.querySelectorAll('path[stroke="#6f2f00"]')).toHaveLength(2);
            expect(svg.querySelectorAll('path[fill="#124578"][stroke="none"]')).toHaveLength(1);
            expect(svg.querySelectorAll('path[fill="#a81747"][stroke="none"]')).toHaveLength(1);
            expect(svg.querySelectorAll('path[fill="#ffc9c9"][stroke="none"]')).toHaveLength(1);
          } else {
            const pdf = parsePdf(readFileSync(destination));
            expect(pdf.pages).toHaveLength(1);
            const ops = pdf.pages[0]!.ops;
            const assertPaint = (paint: "rg" | "RG", channels: readonly number[], count = 2) => {
              const colors = ops.filter(op => op.op === paint && channels.every((value, i) =>
                Math.abs(Number(op.args[i]) - value / 255) < 0.001));
              expect(colors).toHaveLength(count);
            };
            assertPaint("rg", rgb);
            assertPaint("RG", [111, 47, 0]);
            assertPaint("rg", [18, 69, 120], 1);
            assertPaint("rg", [168, 23, 71], 1);
            assertPaint("rg", [255, 201, 201], 1);
            expect(ops.filter(op => op.op === "f")).toHaveLength(5);
          }
        }
      }
      const requests: Extract<VscodeToExtensionMessage, { type: "outputPreviewPlanRequest" }>[] = [];
      const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
      const view = render(createElement(OutputPreviewApp, { api: { postMessage: message => {
        if (message.type === "outputPreviewPlanRequest") requests.push(message);
      } } }));
      const post = (data: unknown) => act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(data)) }));
      });
      try {
        post({ type: "replaceTextDocument", sourceText: source, documentVersion: revision, hostDocumentUri: rootId });
        post({
          type: "multiDocumentGraphPublication", status: "current", hostDocumentUri: rootId, documentVersion: revision,
          graph: vscodeMultiDocumentGraphSnapshot(graph, revision),
          canvasRuntime: projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: revision }),
          outputPreview: { sequence: revision, sourceEditing: serializeSourceEditingDocument(compiled) }
        });
        for (const kind of ["print", "svg"] as const) {
          const output = kind === "print" ? compiled.document.printOutputs[0]! : compiled.document.svgOutputs[0]!;
          const outputKey = `${kind}:${output.id}`;
          fireEvent.change(view.getByRole("combobox"), { target: { value: outputKey } });
          const request = await waitFor(() => {
            const match = requests.filter(item => item.outputKey === outputKey).at(-1);
            if (!match) throw new Error(`Expected exact preview request for ${outputKey}`);
            return match;
          });
          post({ type: "outputPreviewPlanResult", requestId: request.requestId,
            graphAuthority: request.graphAuthority, plan: previewPlans.get(kind) });
          await waitFor(() => {
            const plane = view.getByLabelText("Output preview");
            expect(plane.querySelectorAll(`path[data-output-preview-layer="geometry"][fill="${fill}"]`)).toHaveLength(2);
            expect(plane.querySelectorAll('path[data-output-preview-layer="geometry"][stroke="#6f2f00"]')).toHaveLength(2);
          });
        }
      } finally {
        view.unmount();
        bounds.mockRestore();
      }
    }
    for (const [fingerprint, savedText, code] of [
      ["palette-invalid", paint("#nothex"), "style-const-invalid-color"],
      ["palette-deleted", paint("#fe9821", "missing"), "style-const-unresolved"],
      ["palette-computed", paint("#d0fbb2", "computed"), "style-const-not-literal"],
      ["palette-optional", paint("#d0fbb2", "optional"), "style-const-unresolved"]
    ] as const) {
      const failure = await compileImported(
        { ...rootSource(rootId, source), sourceRevision: 3 },
        dependencyMap(savedSource(paletteId, fingerprint, savedText)), cache, undefined, true
      );
      const savedFrom = savedConsumer.indexOf("Palette.DMC14");
      expect(failure.graph.valid).toBe(true);
      expect(failure.compiled.document).toBeNull();
      expect(failure.compiled.diagnostics.filter(item => item.severity === "error")).toHaveLength(2);
      const imported = failure.compiled.diagnostics.find(item => item.location?.source.documentId === consumerId);
      expect(imported).toMatchObject({ code, exactSpanOnly: true, location: {
        source: { kind: "dependency-saved", documentId: consumerId, savedSourceFingerprint: "consumer-v1" },
        range: { from: savedFrom, to: savedFrom + "Palette.DMC14".length }
      } });
      expect(imported?.physicalSpan).toBeUndefined();
      const rootFrom = source.indexOf("Palette.DMC14");
      expect(failure.compiled.diagnostics.find(item => item.physicalSpan)).toMatchObject({
        code, physicalSpan: { sourceRevision: 3, segments: [{ from: rootFrom, to: rootFrom + "Palette.DMC14".length }] }
      });
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 30_000);

describe("#2780 direct record constructor public string arguments", () => {
  const rootId = "file:///record-2780/main.nui";
  const paletteId = "file:///record-2780/palette.nui";
  const palette = (mode: "required" | "optional" | "number" | "private" | "unknown", external: boolean) => [
    `${external ? "export " : ""}module PaletteSource(seed: string) {`,
    `  const Value: ${mode === "optional" ? "string?" : mode === "number" ? "number" : "string"} = ${mode === "number" ? "7" : "seed"}`,
    ...(mode === "private" ? [] : [`  export { ${mode === "unknown" ? "Other" : "Ink"}: Value }`]), "}"
  ].join("\n");
  const sourceFor = (external: boolean, group: boolean, mode: Parameters<typeof palette>[0] = "required", shadow = false) => {
    const setup = [
      `instance Left = ${external ? "lib::" : ""}PaletteSource(seed: "#123456")`,
      `instance Right = ${external ? "lib::" : ""}PaletteSource(seed: "#562413")`
    ];
    const record = "const Colors: PaletteFields = PaletteFields(first: Left.Ink, second: Right.Ink)";
    const drawables = ["instance A = Note(value: Colors.first, position: (1, 1))",
      "instance B = Note(value: Colors.second, position: (20, 1))"];
    return [
      "nui 1", external ? 'import "./palette.nui" as lib' : palette(mode, false),
      "record PaletteFields(first: string, second: string)",
      "module Note(value: string, position: point) {",
      '  text Answer = label(anchor: position, text: "${value}")', "}",
      ...setup, ...(!group ? [record] : []),
      "namespace Drawing {", ...(shadow ? ['  const Left: string = "shadow"'] : []),
      ...(group ? [`  ${record}`] : []), ...drawables.map(line => `  ${line}`), "}",
      "group DrawingGeometry = Drawing::*", "layout Sheet {", "  place DrawingGeometry(at: (0, 0))", "}",
      "svg Vector(layout: Sheet, layers: [default], margin: 0)"
    ].join("\n");
  };
  const deps = (mode: Parameters<typeof palette>[0], fingerprint = "current") =>
    new Map([[`${rootId}|./palette.nui`, savedSource(paletteId, fingerprint, ["nui 1", palette(mode, true)].join("\n"))]]);

  it.each([[false, false], [false, true], [true, false], [true, true]] as const)(
    "keeps distinct instance values (saved import %s, Group %s) through real evaluation and formal SVG", async (external, group) => {
      const { compiled } = await compileImported(rootSource(rootId, sourceFor(external, group)),
        external ? deps("required") : new Map(), undefined, undefined, true);
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the current compiled document");
      const labels = (evaluation: ReturnType<typeof evaluateCompiled>) =>
        [...evaluation.computedGeometry.values()].flatMap(shape => shape.kind === "text" ? [shape.text] : []);
      const expected = ["#123456", "#562413"];
      expect(labels(evaluateCompiled(compiled))).toEqual(expected);
      const rust = exactRustProcessFor2392();
      const out = mkdtempSync(join(tmpdir(), "nui-2780-"));
      try {
        const evaluate = async (elements: Parameters<typeof prepareRustEvaluation>[0], options: Parameters<typeof prepareRustEvaluation>[1]) =>
          evaluatePreparedRust(prepareRustEvaluation(elements, options), async input => await rust.request(input) as EvaluationPayload);
        const live = await evaluate(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
        expect(live.errors).toEqual([]);
        expect(labels(live)).toEqual(expected);
        const plan = await evaluateOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluate });
        expect(plan.drawables.flatMap(item => item.kind === "text" ? [item.text] : [])).toEqual(expected);
        const path = join(out, "actual.svg");
        expect(await rust.exportOutput({ path, payload: plan.rustPayload })).toEqual({ exported: true });
        const svg = new DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml");
        expect([...svg.querySelectorAll("text")].map(node => node.textContent)).toEqual(expected);
      } finally {
        rust.dispose();
        rmSync(out, { recursive: true, force: true });
      }
    }
  );

  it.each(["optional", "number", "private", "unknown"] as const)(
    "does not accept a %s public backing as a required string", async mode => {
      const { compiled } = await compileImported(rootSource(rootId, sourceFor(true, true)), deps(mode), undefined, undefined, true);
      expect(isLastGoodDslDocument(compiled)).toBe(false);
      expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "scalar-type-mismatch" })]));
    }
  );

  it("does not fall through a nearer same-name binding to a valid saved instance", async () => {
    const { compiled } = await compileImported(rootSource(rootId, sourceFor(true, true, "required", true)),
      deps("required"), undefined, undefined, true);
    expect(isLastGoodDslDocument(compiled)).toBe(false);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "scalar-type-mismatch" })]));
  });

  it("does not reuse a valid old import after the saved loader reports a stale dependency", async () => {
    const root = rootSource(rootId, sourceFor(true, true));
    const cache = new SavedDocumentArtifactCache();
    const before = await compileImported(root, deps("required"), cache, undefined, true);
    expect(isLastGoodDslDocument(before.compiled)).toBe(true);
    const next = { ...root, sourceRevision: 2 };
    const graph = await buildMultiDocumentImportGraph({
      root: next, stagedAuthoredEndpoint: true, cache,
      loader: { async loadSavedDependency() { return { status: "failed", reason: "stale" }; } },
      declarationContributors: [moduleDeclarationContributor]
    });
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const context = createModuleRuntimeContext(graph, semantics);
    expect(context.valid).toBe(false);
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: next.sourceRevision, stagedRootScalarReferenceRoles: true, moduleRuntimeContext: context
    });
    expect(isLastGoodDslDocument(compiled)).toBe(false);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "scalar-type-mismatch" })]));
  });
});

describe("#2779 record fields supply one fixed color to labels and concrete Module styles", () => {
  const rootId = "file:///record-2779/main.nui";
  const paletteId = "file:///record-2779/colors.nui";
  const colors = ["#123456", "#582713"] as const;
  const pattern = (value: string, saved: boolean, consumer: "both" | "direct" | "module" | "nested" = "both") => [
    "nui 1", ...(saved ? ['import "./colors.nui" as saved'] : []),
    "record ColorSet(ink: string)",
    "module Sample(ink: string) {", "  style Paint {", "    fill: ink,", "    width: 0px,", "  }",
    "  line Patch[Paint] = polyline(points: [(20,0),(30,0),(30,10)], closed: true)", "}",
    "namespace Drawing {", ...(saved ? ["  instance Palette = saved::PaletteSource()"] : []),
    `  const Colors: ColorSet = ColorSet(ink: ${value})`,
    ...(consumer !== "module" ? ["  style Ink {", "    color: Colors.ink,", "  }"] : []),
    `  text Caption${consumer !== "module" ? "[Ink]" : ""} = label(anchor: (0, 0), text: "\${Colors.ink}", size: 4)`,
    ...(consumer === "nested" ? ["  namespace Detail {"] : []),
    ...(consumer !== "direct" ? ["  instance Painted = Sample(ink: Colors.ink)"] : []),
    ...(consumer === "nested" ? ["  }"] : []), "}", "group DrawingGeometry = Drawing::*", "layout Sheet {", "  place DrawingGeometry(at: (0, 0))", "}", "svg Vector(layout: Sheet, layers: [default], margin: 0)",
    "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 0)"
  ].join("\n");
  const dependencies = (hex: string, type = "string", exposed = true) =>
    new Map([[`${rootId}|./colors.nui`, savedSource(paletteId, `${hex}-${type}-${exposed}`, [
      "nui 1", "export module PaletteSource() {", `  const Hue: ${type} = "${hex}"`,
      ...(exposed ? ["  export { Ink: Hue }"] : []), "}"
    ].join("\n"))]]);

  const namedDependencies = new Map([[`${rootId}|./colors.nui`, savedSource(paletteId, "record-names", [
    "nui 1", "export module PaletteSource() {", "  export {",
    '    const DMC300: string = "#123456"',
    '    const SameRGB: string = "#123456"',
    '    const DMC301: string = "#582713"',
    "  }", "}"
  ].join("\n"))]]);

  it.each(["literal", "saved-value", "saved-source-name", "saved-defaults", "saved-default-refresh"] as const)("changes the Canvas label and Module fill together, including SVG/PDF (%s)", async mode => {
    const saved = mode !== "literal";
    const defaults = mode === "saved-defaults" || mode === "saved-default-refresh";
    const provenance = mode === "saved-source-name" || defaults;
    const rust = exactRustProcessFor2392();
    const out = mkdtempSync(join(tmpdir(), "nui-2779-"));
    const cache = new SavedDocumentArtifactCache();
    let lastRoot: ReturnType<typeof rootSource> | undefined;
    try {
      const cases = mode === "saved-source-name"
        ? [[colors[0], "DMC300"], [colors[0], "SameRGB"], [colors[1], "DMC301"]] as const
        : mode === "saved-defaults"
          ? [[colors[0], "DMC300"], ["#334455", "DMC301"], [colors[0], "Unnamed"]] as const
          : colors.map(hex => [hex, mode === "saved-default-refresh" ? "DMC300" : "Ink"] as const);
      for (const [i, [hex, slot]] of cases.entries()) {
        const text = provenance ? slot : hex;
        let source = pattern(saved ? `Palette.${slot}` : `"${hex}"`, saved, mode === "literal" ? "nested" : "both");
        if (defaults) {
          const defaultValue = slot === "Unnamed" ? '"#123456"' : "Palette.DMC300";
          source = source
            .replace("record ColorSet(ink: string)", [
              "instance Palette = saved::PaletteSource()",
              `record ColorSet(ink: string = ${defaultValue})`,
              "module AlternatePalette() {", "  export {",
              '    const DMC300: string = "#112233"', '    const DMC301: string = "#334455"',
              "  }", "}"
            ].join("\n"))
            .replace("  instance Palette = saved::PaletteSource()", "  instance Palette = AlternatePalette()");
          if (slot !== "DMC301") source = source.replace(`ColorSet(ink: Palette.${slot})`, "ColorSet()");
        }
        const labeled = provenance
          ? source.replace('text: "${Colors.ink}"', 'text: sourceName(Colors.ink) ?? "Unnamed"') : source;
        const root = { ...rootSource(rootId, labeled), sourceRevision: i + 1 };
        const savedValues = mode === "saved-default-refresh"
          ? new Map([[`${rootId}|./colors.nui`, savedSource(paletteId, `refresh-${hex}`, [
              "nui 1", "export module PaletteSource() {", "  export {",
              `    const DMC300: string = "${hex}"`, "  }", "}"
            ].join("\n"))]])
          : provenance ? namedDependencies : saved ? dependencies(hex) : new Map();
        lastRoot = root;
        const { graph, compiled } = await compileImported(root, savedValues, cache, undefined, true);
        expect(compiled.diagnostics).toEqual([]);
        if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the current compiled document");
        const run = async (elements: Parameters<typeof prepareRustEvaluation>[0], options: Parameters<typeof prepareRustEvaluation>[1]) =>
          evaluatePreparedRust(prepareRustEvaluation(elements, options), async input => await rust.request(input) as EvaluationPayload);
        const evaluated = await run(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
        expect(evaluated.errors).toEqual([]);
        if (provenance) {
          const ts = evaluateElements(compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
          expect(ts.errors).toEqual([]);
          expect([...ts.computedGeometry.values()].filter(shape => shape.kind === "text").map(shape => shape.text)).toEqual([text]);
        }
        const caption = [...evaluated.computedGeometry.values()].find(shape => shape.kind === "text");
        const patch = [...evaluated.computedGeometry.values()].find(shape => shape.kind === "polyline" && shape.name === "Patch");
        if (caption?.kind !== "text" || patch?.kind !== "polyline") throw new Error("Expected Caption and Patch in the evaluated geometry");
        const textPaints: Array<[string, string]> = [];
        const fills: Array<[string, string]> = [];
        const noop = () => undefined;
        const canvas = { save: noop, restore: noop, scale: noop, translate: noop, rotate: noop,
          clearRect: noop, fillRect: noop, setTransform: noop, setLineDash: noop, strokeText: noop,
          beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, stroke: noop, globalAlpha: 1,
          fillStyle: "", fillText(text: string) { textPaints.push([text, this.fillStyle]); },
          fill(rule: string) { fills.push([rule, this.fillStyle]); } };
        renderCanvasGeometry({
          ctx: canvas as unknown as CanvasRenderingContext2D, size: { width: 100, height: 100 },
          viewport: { panX: 0, panY: 0, zoom: 1 }, lines: [], arcs: [], curves: [], offsetLines: [], points: [],
          texts: [{ text: caption, screen: { x: 5, y: 5 }, fontSizePx: 4 }],
          polylines: [patch], showCanvasFills: true, canvasFills: projectCanvasFills(evaluated),
          effectiveDrawingModifierStrokes: evaluated.effectiveDrawingModifierStrokes,
          visibleElementIds: new Set(evaluated.effectiveVisibleElementIds), selectedElementIdSet: new Set(), selectedElementId: null,
          canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false }, showCanvasPoints: false,
          isPointPickActive: false, isLinePickActive: false, isNumericReferencePickActive: false
        });
        expect(textPaints).toEqual([[text, hex]]);
        expect(fills).toEqual([["nonzero", hex]]);

        const index = buildMultiDocumentSemanticOccurrenceIndex({
          graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })]
        });
        const use = root.normalizedSource.indexOf("color: Colors.ink") + "color: Colors.".length;
        const field = root.normalizedSource.indexOf("record ColorSet(ink") + "record ColorSet(".length;
        expect(queryMultiDocumentDefinition({ index, documentId: root.documentId, position: use + 1 })).toMatchObject({
          reference: { range: { from: use, to: use + 3 } },
          target: { source: { documentId: root.documentId }, range: { from: field, to: field + 3 } }
        });
        for (const output of [compiled.document.svgOutputs[0]!, compiled.document.printOutputs[0]!]) {
          const plan = await evaluateOutputPlan({ compiledDocument: compiled, output, evaluate: run });
          const plannedCaptions = plan.drawables.filter(item => item.name === "Caption");
          const plannedPatches = plan.drawables.filter(item => item.name === "Patch");
          expect(plannedCaptions).toHaveLength(1);
          expect(plannedPatches).toHaveLength(1);
          expect(plannedCaptions[0]).toMatchObject({ kind: "text", text, colorHex: hex });
          expect(plannedPatches[0]).toMatchObject({ kind: "polyline", fill: { colorHex: hex, opacity: 1 } });
          const destination = join(out, `paint-${i}.${plan.kind === "svg" ? "svg" : "pdf"}`);
          expect(await rust.exportOutput({ path: destination, payload: plan.rustPayload })).toEqual({ exported: true });
          if (plan.kind === "svg") {
            const svg = new DOMParser().parseFromString(readFileSync(destination, "utf8"), "image/svg+xml");
            expect(svg.querySelector(`text[fill="${hex}"]`)?.textContent).toBe(text);
            expect(svg.querySelector(`path[fill="${hex}"]`)).not.toBeNull();
          } else {
            const pdf = parsePdf(readFileSync(destination));
            const renderedLabels = pdf.pages.flatMap(page => page.ops).flatMap(op =>
              op.op === "TJ" && Array.isArray(op.args[0])
                ? [op.args[0].filter((token): token is string => typeof token === "string")
                    .map(token => String.fromCodePoint(Number.parseInt(token.slice(1, -1), 16))).join("")]
                : []);
            expect(renderedLabels).toContain(text);
            const rgb = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
            expect(pdf.pages.flatMap(page => page.ops).filter(op => op.op === "rg" &&
              rgb.every((value, j) => Math.abs(Number(op.args[j]) - value) < 0.001)).length).toBeGreaterThanOrEqual(2);
          }
        }
      }
      if (mode === "saved-default-refresh") {
        if (!lastRoot) throw new Error("Expected the refreshed root");
        const removed = await compileImported({ ...lastRoot, sourceRevision: lastRoot.sourceRevision + 1 },
          dependencies(colors[1], "string", false), cache, undefined, true);
        expect(isLastGoodDslDocument(removed.compiled)).toBe(false);
        const defaultLine = lastRoot.normalizedSource.split("\n").findIndex(row => row.includes("ink: string = Palette.DMC300")) + 1;
        expect(removed.compiled.diagnostics.some(row => row.severity === "error" && row.line === defaultLine)).toBe(true);
      }
    } finally {
      rust.dispose();
      rmSync(out, { recursive: true, force: true });
    }
  });



  it("validates a bad defining-scope default even when a caller supplies a valid override", async () => {
    const source = pattern("Palette.DMC301", true).replace("record ColorSet(ink: string)",
      "instance Palette = saved::PaletteSource()\nrecord ColorSet(ink: string = Palette.Hidden)");
    const { compiled } = await compileImported(rootSource(rootId, source), namedDependencies, undefined, undefined, true);
    expect(isLastGoodDslDocument(compiled)).toBe(false);
    const line = source.split("\n").findIndex(row => row.includes("Palette.Hidden")) + 1;
    expect(compiled.diagnostics.some(row => row.severity === "error" && row.line === line)).toBe(true);
  });


  it("does not extend provenance to a bare scalar alias used as a default", async () => {
    const source = [
      "nui 1", 'const Tone: string = "#123456"', "record Swatch(ink: string = Tone)",
      "const Colors: Swatch = Swatch()", 'text Caption = label(text: "${Colors.ink}", anchor: (0,0), size: 3)'
    ].join("\n");
    const ok = await compileImported(rootSource(rootId, source), new Map(), undefined, undefined, true);
    expect(ok.compiled.diagnostics).toEqual([]);
    const unsupported = await compileImported(rootSource(rootId,
      source.replace('text: "${Colors.ink}"', 'text: sourceName(Colors.ink) ?? "Unnamed"')),
      new Map(), undefined, undefined, true);
    expect(unsupported.compiled.diagnostics.some(row => row.code === "source-name-unresolved")).toBe(true);
  });

  it.each([1,5])("keeps lexical owners and distinguishes anonymous record fields from invalid reads at depth %s", async depth => {
    const root = [
      "nui 1", "record Swatch(ink: string)", 'const Outer: string = "shared"',
      "const Colors: Swatch = Swatch(ink: Outer)",
      "namespace First {",
      '  text FromRoot = label(text: sourceName(Colors.ink) ?? "Unnamed", anchor: (0,0), size: 3)',
      "}",
      "namespace Second {", ...Array.from({length:depth-1},(_,n)=>`namespace Nested${n} {`),
      '  const Local: string = "shared"', "  const Alias: string = Local",
      "  const Colors: Swatch = Swatch(ink: Alias)",
      '  const Origin: string = sourceName(Colors.ink) ?? "Unnamed"',
      "  text FromAlias = label(text: Origin, anchor: (10,0), size: 3)",
      '  const Literal: Swatch = Swatch(ink: "shared")',
      '  const Computed: Swatch = Swatch(ink: "sh" + "ared")',
      '  text FromLiteral = label(text: sourceName(Literal.ink) ?? "Unnamed", anchor: (20,0), size: 3)',
      '  text FromComputed = label(text: sourceName(Computed.ink) ?? "Unnamed", anchor: (30,0), size: 3)',
      ...Array.from({length:depth-1},()=>"}"), "}"
    ].join("\n");
    const { compiled } = await compileImported(rootSource(rootId, root), new Map(), undefined, undefined, true);
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the current compiled document");
    const rust = exactRustProcessFor2392();
    try {
      const result = await evaluatePreparedRust(prepareRustEvaluation(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })),
      async input => await rust.request(input) as EvaluationPayload);
      const expected = [["FromRoot", "Outer"], ["FromAlias", "Local"], ["FromLiteral", "Unnamed"], ["FromComputed", "Unnamed"]];
      for (const evaluation of [evaluateCompiled(compiled), result]) {
        expect(evaluation.errors).toEqual([]);
        expect([...evaluation.computedGeometry.values()].flatMap(shape => shape.kind === "text"
          ? [[shape.name, shape.text]] : [])).toEqual(expected);
      }
    } finally {
      rust.dispose();
    }
    const invalidCases = [
      root.replace("sourceName(Literal.ink)", "sourceName(Literal.missing)"),
      root.replace('const Outer: string = "shared"', "const Outer: string = Loop\nconst Loop: string = Outer")
    ];
    for (const invalidSource of invalidCases) {
      const { compiled: invalid } = await compileImported(rootSource(rootId, invalidSource), new Map(), undefined, undefined, true);
      expect(isLastGoodDslDocument(invalid)).toBe(false);
      expect(invalid.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    }
  });

  it("does not report the old color name when a saved public slot disappears", async () => {
    const cache = new SavedDocumentArtifactCache();
    const source = pattern("Palette.DMC300", true)
      .replace('text: "${Colors.ink}"', 'text: sourceName(Colors.ink) ?? "Unnamed"');
    const root = rootSource(rootId, source);
    const good = await compileImported(root, namedDependencies, cache, undefined, true);
    expect(good.compiled.diagnostics).toEqual([]);
    expect(isLastGoodDslDocument(good.compiled)).toBe(true);
    const bad = await compileImported({ ...root, sourceRevision: root.sourceRevision + 1 },
      dependencies(colors[0], "string", false), cache, undefined, true);
    expect(isLastGoodDslDocument(bad.compiled)).toBe(false);
    expect(bad.compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  });

  it.each([
    ["direct", '"#123"', "style-const-invalid-color"],
    ["module", '"#123"', "style-const-invalid-color"],
    ["direct", '"foreground"', "style-const-invalid-color"],
    ["module", '"foreground"', "style-const-invalid-color"],
    ["direct", '"#" + "123456"', "style-const-not-literal"],
    ["module", '"#" + "123456"', "style-const-not-literal"]
  ] as const)("refuses a non-fixed authored field through only the %s consumer (%s)", async (consumer, value, code) => {
    const source = pattern(value, false, consumer);
    const { compiled } = await compileImported(rootSource(rootId, source), new Map(), undefined, undefined, true);
    expect(isLastGoodDslDocument(compiled)).toBe(false);
    const authoredPaint = consumer === "direct" ? "    color: Colors.ink," : "  instance Painted = Sample(ink: Colors.ink)";
    const line = source.split("\n").indexOf(authoredPaint) + 1;
    expect(line).toBeGreaterThan(0);
    expect(compiled.diagnostics.filter(item => item.severity === "error").map(item => [item.code, item.line]))
      .toEqual([[code, line]]);
  });

  it("does not fall back to an earlier saved color when the public slot is removed", async () => {
    const cache = new SavedDocumentArtifactCache();
    const root = rootSource(rootId, pattern("Palette.Ink", true));
    const before = await compileImported(root, dependencies(colors[0]), cache, undefined, true);
    expect(isLastGoodDslDocument(before.compiled)).toBe(true);
    const after = await compileImported({ ...root, sourceRevision: 2 }, dependencies(colors[1], "string", false), cache, undefined, true);
    expect(isLastGoodDslDocument(after.compiled)).toBe(false);
  });
});

describe("#2814 conditional named copy values", () => {
  const body = (disabled: boolean, inside: boolean) => [
    "module Copy(on: boolean = false) {",
    "  line Outside = segment(start: (0, 0), end: (10, 0))",
    "  if (on) {", "    namespace G {",
    disabled ? "      arc Inside = arc(center: (0, 10), radius: 0, start: 0, end: 90, direction: @counterclockwise)" : "      line Inside = segment(start: (0, 10), end: (10, 10))",
    `      transformCopy T(startPoint: (0, 0), endPoint: (40, 0), parts: [item: ${inside ? "Inside" : "Outside"}])`,
    "    }", "  }", "}"
  ].join("\n");
  const instances = ["instance Off = Copy()", "instance On = Copy(on: true)"].join("\n");
  const projectedLines = (evaluation: ReturnType<typeof evaluateCompiled>) => [...evaluation.computedGeometry.values()]
    .flatMap(geometry => {
      if (geometry.kind !== "line" && geometry.kind !== "offsetLine") return [];
      if (!geometry.start || !geometry.end) throw Error(`Expected endpoints for ${geometry.name}`);
      return [[geometry.name, geometry.start.x, geometry.start.y, geometry.end.x, geometry.end.y]];
    });

  it.each([true, false])("only produces the active instance's copy (inside source: %s)", inside => {
    const currentCompiled = compileDslDocument(["nui 1", body(false, inside), instances].join("\n"), { stagedRootScalarReferenceRoles: true });
    expect(currentCompiled.diagnostics).toEqual([]);
    for (const result of [evaluateCompiled(currentCompiled), evaluateCompiledWithRust(currentCompiled)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(projectedLines(result)).toEqual([
        ["Outside", 0, 0, 10, 0], ["Outside", 0, 0, 10, 0], ["Inside", 0, 10, 10, 10],
        ["item", 40, inside ? 10 : 0, 50, inside ? 10 : 0]
      ]);
    }
  });

  it("uses both the outer and inner branch for a copy in else", () => {
    const source = [
      "nui 1",
      "module Copy(use_group: boolean, bypass: boolean) {",
      "  line Outside = segment(start: (0, 0), end: (10, 0))",
      "  if (use_group) {",
      "    if (bypass) {", "      point Marker = coordinate(x: 20, y: 0)", "    } else {",
      "      namespace G {", "        line Inside = segment(start: (0, 10), end: (10, 10))",
      "        transformCopy T(startPoint: (0, 0), endPoint: (40, 0), parts: [item: Inside])",
      "      }", "    }", "  }", "}",
      "instance SkipOuter = Copy(use_group: false, bypass: false)",
      "instance SkipElse = Copy(use_group: true, bypass: true)",
      "instance Active = Copy(use_group: true, bypass: false)"
    ].join("\n");
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toEqual([]);
    for (const result of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(projectedLines(result)).toEqual([
        ["Outside", 0, 0, 10, 0], ["Outside", 0, 0, 10, 0], ["Outside", 0, 0, 10, 0],
        ["Inside", 0, 10, 10, 10], ["item", 40, 10, 50, 10]
      ]);
    }
  });

  it("does not suppress a genuinely unavailable input in the active copy", () => {
    const currentCompiled = compileDslDocument(["nui 1", body(true, true), instances].join("\n"), { stagedRootScalarReferenceRoles: true });
    expect(currentCompiled.diagnostics).toEqual([]);
    for (const result of [evaluateCompiled(currentCompiled), evaluateCompiledWithRust(currentCompiled)]) {
      expect(result.errors.map(error => error.elementName)).toEqual(["Inside","item"]);
      expect(result.geometryValueErrors).toHaveLength(1);
      expect(result.geometryValueErrors?.[0]?.message).toContain("transformCopy");
      // Unlike the retired gate, a genuinely invalid active body fails the
      // entire Module instance. Its non-executed sibling remains intact.
      const elements=currentCompiled.document!.elements;
      const off=elements.find(e=>e.name==="Off")!;
      const on=elements.find(e=>e.name==="On")!;
      const outsideFor=(owner:string)=>elements.find(e=>e.name==="Outside"&&e.parentGroupId===owner)!;
      expect(result.computedGeometry.has(outsideFor(off.id).id)).toBe(true);
      expect(result.computedGeometry.has(outsideFor(on.id).id)).toBe(false);
      expect(projectedLines(result)).toEqual([["Outside", 0, 0, 10, 0]]);
    }
  });

  it("does not release the inactive saved Module copy during formal output", async () => {
    const uri = "file:///fixtures/2814/root.nui";
    const savedUri = "file:///fixtures/2814/copy.nui";
    const root = rootSource(uri, [
      "nui 1", 'import "./copy.nui" as lib', "namespace Pattern {",
      "  instance Off = lib::Copy()", "  instance On = lib::Copy(on: true)", "}",
      "group PatternGeometry = Pattern::*", "layout Sheet {", "  place PatternGeometry(at: (0, 0))", "}",
      "svg Vector(layout: Sheet, layers: [default], margin: 0)"
    ].join("\n"));
    const deps = new Map([[uri + "|./copy.nui", savedSource(savedUri, "copy-2814", "nui 1\nexport " + body(false, true))]]);
    const { compiled } = await compileImported(root, deps, undefined, undefined, true);
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("Missing saved graph");
    const compiledDocument = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
    for (const evaluation of [evaluateCompiled(compiled), evaluateCompiledWithRust(compiled)]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors).toEqual([]);
      const plan = buildOutputPlan({ compiledDocument, output: compiledDocument.document.svgOutputs[0]!, evaluation });
      expect(plan.drawables.map(row => row.name)).toEqual(["Outside", "Outside", "Inside", "item"]);
      expect(plan.drawables.flatMap(row => row.kind === "offsetLine" && row.name === "item"
        ? row.segments.flatMap(segment => segment.kind === "line" ? [segment.end.x - segment.start.x] : []) : [])).toEqual([10]);
    }
  });
});

it("#2845 changes only the closing edge of the authored polyline, not a same-named saved neighbor", async () => {
  const uri = "file:///fixtures/2845/root.nui";
  const root = rootSource(uri, [
    "nui 1", 'import "./lib.nui" as lib', "instance Other = lib::Neighbor()",
    "module Ear() {", "  namespace Seam {", "    namespace Box {",
    "      point A = coordinate(x: 0, y: 0)", "      point B = coordinate(x: 10, y: 0)",
    "      point C = coordinate(x: 10, y: 10)", "      point D = coordinate(x: 0, y: 10)",
    "      line Border = polyline(points: [A, B, C, D], closed: true)",
    "    }", "  }", "}", "example {", "  instance Own = Ear()", "}"
  ].join("\n"));
  const library = savedSource("file:///fixtures/2845/lib.nui", "neighbor-2845", [
    "nui 1", "export module Neighbor() {",
    "  line Border = polyline(points: [(20, 20), (30, 20), (25, 30)], closed: true)", "}"
  ].join("\n"));
  const dependencies = new Map([[`${uri}|./lib.nui`, library]]);
  const cache = new SavedDocumentArtifactCache();
  const initial = await compileImported(root, dependencies, cache);
  const closed = initial.compiled;
  const start = root.normalizedSource.indexOf("closed: true") + "closed: ".length;
  const intent = queryDslSourceValueStepIntent({
    source: root, semantic: { compiled: closed, sourceRevision: root.sourceRevision },
    selections: [{ start, end: start + 4 }], direction: -1
  });
  expect(intent.kind).toBe("edit");
  if (intent.kind !== "edit") throw new Error("missing Step plan for closed polyline");
  const { from, to, newText } = intent.plan.edit;
  const openRoot = {
    ...root, sourceRevision: root.sourceRevision + 1,
    normalizedSource: root.normalizedSource.slice(0, from) + newText + root.normalizedSource.slice(to)
  };
  const { compiled: open } = await compileImported(
    openRoot, dependencies, cache, initial.graph.nodes.get(root.documentId)?.artifact.statementIdByStatementIndex
  );
  const reverse = queryDslSourceValueStepIntent({
    source: openRoot, semantic: { compiled: open, sourceRevision: openRoot.sourceRevision },
    selections: [{ start: from, end: from + newText.length }], direction: 1
  });
  expect(reverse).toMatchObject({ kind: "edit", plan: { edit: {
    from, to: from + "false".length, expectedText: "false", newText: "true"
  } } });
  expect(closed.diagnostics).toEqual([]);
  expect(open.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(closed) || !isLastGoodDslDocument(open)) throw new Error("missing exact polyline graph");
  const targetIds = closed.document.elements.filter(element => element.name === "Border" &&
    sourceOwnerForRuntimeElementId(closed, element.id)?.source?.kind === "root-current").map(element => element.id);
  expect(targetIds).toHaveLength(1);
  const id = targetIds[0]!;
  const importedId = closed.document.elements.find(element => element.name === "Border" &&
    sourceOwnerForRuntimeElementId(closed, element.id)?.source?.kind === "dependency-saved")?.id;
  expect(importedId).toBeDefined();
  const injected = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof injected !== "string") throw new Error("missing production Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: injected });
  try {
    const evaluateRust = async (doc: typeof closed) => evaluationPayloadToResult(await rust.evaluate(
      doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex })
    ));
    for (const [before, after] of [
      [evaluateCompiled(closed), evaluateCompiled(open)], [await evaluateRust(closed), await evaluateRust(open)]
    ] as const) {
      expect(before.errors).toEqual([]);
      expect(after.errors).toEqual([]);
      const closedBorder = before.computedGeometry.get(id);
      const openBorder = after.computedGeometry.get(id);
      if (closedBorder?.kind !== "polyline" || openBorder?.kind !== "polyline") throw new Error("missing exact Border");
      expect(closedBorder.closed).toBe(true);
      expect(before.computedGeometry.get(importedId!)).toMatchObject({
        kind: "polyline", closed: true, start: { x: 20, y: 20 }
      });
      expect(openBorder.closed).toBe(false);
      const corners = [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }
      ];
      const position = ({ x, y }: { x: number; y: number }) => ({ x, y });
      expect(openBorder.segments.map(segment => [position(segment.start), position(segment.end)])).toEqual([
        [corners[0], corners[1]], [corners[1], corners[2]], [corners[2], corners[3]]
      ]);
      expect(closedBorder.segments.slice(0, 3)).toEqual(openBorder.segments);
      expect(closedBorder.segments.slice(3)).toMatchObject([{ start: corners[3], end: corners[0] }]);
      const others = (result: typeof before) => [...result.computedGeometry].filter(([elementId]) => elementId !== id);
      expect(others(after)).toEqual(others(before));
    }
  } finally {
    await rust.dispose();
  }
});

describe("#2893 explicit absence of optional geometry occurrences", () => {
  const verify = async (source: string, library?: string) => {
    const main = rootSource("optional-geometry-root", source);
    const dependency = library === undefined ? new Map() : new Map([
      [`${main.documentId}|./lib.nui`, savedSource("optional-geometry-library", "optional-geometry-saved", library)]
    ]);
    const { compiled, graph } = await compileImported(main, dependency, undefined, undefined, true);
    expect(graph.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    const formal = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(formal)) throw new Error("missing formal geometry value compilation");
    const options = buildEvaluationOptions({ compiledDocument: formal, evaluationLimitIndex: formal.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(formal.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const injected = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof injected !== "string") throw new Error("missing production Rust stdio snapshot");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: injected });
    try {
      return [evaluateElements(formal.document.elements, options),
        evaluationPayloadToResult(await rust.evaluate(formal.document.elements, options))];
    } finally { await rust.dispose(); }
  };

  it("propagates root point and path absence through aliases and lazily coalesces", async () => {
    const results = await verify([
      "nui 1",
      "const Nothing: point? = none",
      "const Alias: point? = Nothing",
      "const AliasTwice: point? = Alias",
      "const AbsentPath: path? = none",
      "const PathAlias: path? = AbsentPath",
      "const PathTwice: path? = PathAlias",
      "const Present: point? = coordinate(x: 3, y: 4)",
      "const PresentAlias: point? = Present",
      "const PresentPath: path? = segment(start: (0, 0), end: (5, 0))",
      "const PresentPathAlias: path? = PresentPath",
      "const Selected: point = AliasTwice ?? coordinate(x: 9,y:8)",
      "const Keep: point = PresentAlias ?? coordinate(x: 1 / 0,y:8)",
      "point Read = coordinate(x: Nothing?#x ?? 99,y:1)",
      "point ReadAlias = from(source:Selected)",
      "point ReadPresent = from(source:Keep)",
      "point ReadPath = coordinate(x: PathTwice?#length ?? 17,y:1)",
      "point ReadPresentPath = coordinate(x: PresentPathAlias?#length ?? 17,y:1)"
    ].join("\n"));
    for (const result of results) {
      expect(result.geometryValueErrors).toEqual([]);
      expect(result.errors).toEqual([]);
      const byName = (name: string) => [...result.computedGeometry.values()].find(value => value.name === name);
      expect(byName("Read")).toMatchObject({ kind: "point", x: 99, y: 1 });
      expect(byName("ReadAlias")).toMatchObject({ kind: "point", x: 9, y: 8 });
      expect(byName("ReadPresent")).toMatchObject({ kind: "point", x: 3, y: 4 });
      expect(byName("ReadPath")).toMatchObject({ kind: "point", x: 17, y: 1 });
      expect(byName("ReadPresentPath")).toMatchObject({ kind: "point", x: 5, y: 1 });
      expect(result.computedGeometryValues?.size).toBe(6);
    }
    expect(results[1]).toEqual(results[0]);
  }, 120000);

  it("does not treat an evaluated failure as absence for either coalescing form", async () => {
    const results = await verify([
      "nui 1",
      "const Failed: point? = if (true) { coordinate(x: 1 / 0, y: 8) }",
      "const Alias: point? = Failed",
      "const Selected: point = Alias ?? coordinate(x: 9,y:8)",
      "const Absent: point? = if (false) { coordinate(x: 1 / 0,y:8) }",
      "const Other: point = Absent ?? coordinate(x: 11,y:12)",
      "point Read = coordinate(x: Failed?#x ?? 99,y:1)",
      "point ReadAlias = from(source:Selected)",
      "point ReadOther = from(source:Other)"
    ].join("\n"));
    for (const result of results) {
      const byName = (name: string) => [...result.computedGeometry.values()].find(value => value.name === name);
      expect(byName("Read")).toBeUndefined();
      expect(byName("ReadAlias")).toBeUndefined();
      expect(byName("ReadOther")).toMatchObject({ kind: "point", x: 11, y: 12 });
      expect(result.geometryValueErrors?.length).toBeGreaterThan(0);
      expect([...result.computedGeometryValues?.values() ?? []].some(value =>
        value.value.kind === "point" && value.value.x === 9)).toBe(false);
    }
    expect(results[1]).toEqual(results[0]);
  }, 120000);

  it.each([false, true].flatMap(imported => [false, true].map(reverse => ({ imported, reverse }))))(
    "isolates normal export absence per instance (saved=$imported reverse=$reverse)", async ({ imported, reverse }) => {
      const definition = [
        "module Piece(flag: boolean, X: number) {",
        "  point Always = coordinate(x: X, y: 4)",
        "  const Maybe: point? = if (flag) { Always }",
        "  line Edge = segment(start: (0, 0), end: (X, 0))",
        "  const MaybePath: path? = if (flag) { Edge }",
        "  export { tip: Maybe, outline: MaybePath }",
        "}"
      ].join("\n");
      const callee = imported ? "lib::Piece" : "Piece";
      const source = [
        "nui 1", imported ? 'import "./lib.nui" as lib' : definition,
        `instance A = ${callee}(flag: ${!reverse}, X: 10)`,
        `instance B = ${callee}(flag: ${reverse}, X: 20)`,
        "const AP: point? = A.tip",
        "const BP: point? = B.tip",
        "const AliasA: point? = AP",
        "const AliasB: point? = BP",
        "const RA: point = AliasA ?? coordinate(x: 99,y:8)",
        "const RB: point = AliasB ?? coordinate(x: 99,y:8)",
        "const APath: path? = A.outline",
        "const BPath: path? = B.outline",
        "const AliasPathA: path? = APath",
        "const AliasPathB: path? = BPath",
        "const PathA: path = AliasPathA ?? segment(start: (0,0),end: (99,0))",
        "const PathB: path = AliasPathB ?? segment(start: (0,0),end: (99,0))",
        "point ReadA = from(source:RA)",
        "point ReadB = from(source:RB)",
        "line ReadPathA = segment(start: PathA#start,end: PathA#end)",
        "line ReadPathB = segment(start: PathB#start,end: PathB#end)"
      ].join("\n");
      const results = await verify(source, imported ? "nui 1\nexport " + definition : undefined);
      for (const result of results) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
        const byName = (name: string) => [...result.computedGeometry.values()].find(value => value.name === name);
        expect(byName("ReadA")).toMatchObject({ kind: "point", x: reverse ? 99 : 10, y: reverse ? 8 : 4 });
        expect(byName("ReadB")).toMatchObject({ kind: "point", x: reverse ? 20 : 99, y: reverse ? 4 : 8 });
        expect(byName("ReadPathA")).toMatchObject({ kind: "line", length: reverse ? 99 : 10 });
        expect(byName("ReadPathB")).toMatchObject({ kind: "line", length: reverse ? 20 : 99 });
      }
      expect(results[1]).toEqual(results[0]);
    }, 120000);
});

describe("#2910 required geometry input publication",()=>{
  it.each([false,true].flatMap(imported=>[false,true].map(shorthand=>({imported,shorthand}))))("named point and independent placement $imported $shorthand",async({imported,shorthand})=>{
    const published=shorthand?"base":"print_origin";
    const moduleBody=["export module Back(base:point) {","point End=offset(from:base,dx:10,dy:5)","line Edge=segment(start:base,end:End)",
      shorthand?"export {base,tip:End}":"export {print_origin:base,tip:End}","}"].join("\n");
    const source=["nui 1",...(imported?['import "./lib.nui" as lib']:[moduleBody]),
      "point P=coordinate(x:10,y:20)","point Q=coordinate(x:50,y:60)",
      "instance A="+(imported?"lib::":"")+"Back(base:P)","namespace Outer {","namespace Inner {",
      "instance B="+(imported?"lib::":"")+"Back(base:Q)","}","}",
      "group G=Outer::*","point ReadA=offset(from:A."+published+",dx:1,dy:2)",
      "point ReadB=offset(from:Outer::Inner::B."+published+",dx:1,dy:2)",
      "layout L {","place A(origin:A."+published+",at:(100,110))",
      "place G(origin:Outer::Inner::B."+published+",at:(130,150),angle:90)","}",
      "svg S(layout:L,layers:[default])","print Paper(layout:L,layers:[default],paper:a4,overlap:10)"].join("\n");
    const root=rootSource("2910-origin-root",source),lib=savedSource("2910-origin-lib","2910-a","nui 1\n"+moduleBody);
    const {compiled,graph}=await compileImported(root,new Map(imported?[[root.documentId+"|./lib.nui",lib]]:[]),undefined,undefined,true);
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing actual direct export build");
    const doc=compiled.document,p=doc.elements.find(e=>e.name==="P")!,q=doc.elements.find(e=>e.name==="Q")!;
    expect(doc.layouts[0]!.placements.map(place=>place.origin)).toEqual([{kind:"point",pointId:p.id},{kind:"point",pointId:q.id}]);
    expect(doc.elements.filter(e=>e.name===published)).toEqual([]);
    const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled})]});
    const defining=imported?lib:root;
    const aliasAt=defining.normalizedSource.indexOf("export {"+published)+"export {".length;
    for(const spelling of ["A."+published,"Outer::Inner::B."+published]){
      for(let at=source.indexOf(spelling);at>=0;at=source.indexOf(spelling,at+spelling.length)){
        const position=at+spelling.length-published.length;
        expect(queryMultiDocumentDefinition({index,documentId:root.documentId,position})?.target).toMatchObject({source:{documentId:defining.documentId},range:{from:aliasAt,to:aliasAt+published.length}});
      }
    }
    const bin=inject("rustStdioParityBinaryPath" as never) as unknown as string,rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});
    try{
      const evaluation=evaluationPayloadToResult(await rust.evaluate(doc.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.get(p.id)).toMatchObject({x:10,y:20});expect(evaluation.computedGeometry.get(q.id)).toMatchObject({x:50,y:60});
      expect([...evaluation.computedGeometry.values()].find(g=>g.name==="ReadA")).toMatchObject({x:11,y:22});
      expect([...evaluation.computedGeometry.values()].find(g=>g.name==="ReadB")).toMatchObject({x:51,y:62});
      const outputDir=mkdtempSync(join(tmpdir(),"nui-2910-output-")),exporter=exactRustProcessFor2392();
      try{
      const helperBody=moduleBody.replace(shorthand?"export {base,tip:End}":"export {print_origin:base,tip:End}",
        "point Marker=from(source:base)\nexport {"+published+":Marker,tip:End}");
      const helperSource=imported?source:source.replace(moduleBody,helperBody);
      const helperRoot=rootSource("2910-origin-root",helperSource),helperLib=savedSource("2910-origin-lib","2910-b","nui 1\n"+helperBody);
      const helper=(await compileImported(helperRoot,new Map(imported?[[helperRoot.documentId+"|./lib.nui",helperLib]]:[]),undefined,undefined,true)).compiled;
      expect(helper.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      if(!isLastGoodDslDocument(helper))throw Error("Missing independent existing origin");
      expect(helper.document.elements.length).toBe(doc.elements.length+2);
      const control=evaluationPayloadToResult(await rust.evaluate(helper.document.elements,buildEvaluationOptions({compiledDocument:helper,evaluationLimitIndex:undefined})));
      expect(control.errors).toEqual([]);
      for(const output of [...doc.svgOutputs,...doc.printOutputs]){
        const plan=buildOutputPlan({compiledDocument:compiled,evaluation,output}),edges=plan.drawables.filter(drawable=>drawable.name==="Edge");
        expect(edges).toHaveLength(2);
        expect(edges[0]).toMatchObject({kind:"line",start:{x:100,y:110},end:{x:110,y:115}});
        expect(edges[1]).toMatchObject({kind:"line",start:{x:130,y:150},end:{x:125,y:160}});
        const helperOutput=(plan.kind==="svg"?helper.document.svgOutputs:helper.document.printOutputs)[0]!;
        const helperPlan=buildOutputPlan({compiledDocument:helper,evaluation:control,output:helperOutput});
        expect(helperPlan.drawables.map(item=>({...item,elementId:"compare"}))).toEqual(plan.drawables.map(item=>({...item,elementId:"compare"})));
        const path=join(outputDir,plan.kind==="svg"?"actual.svg":"actual.pdf"),alternate=join(outputDir,plan.kind==="svg"?"control.svg":"control.pdf");
        expect(await exporter.exportOutput({path,payload:plan.rustPayload})).toEqual({exported:true});
        expect(await exporter.exportOutput({path:alternate,payload:helperPlan.rustPayload})).toEqual({exported:true});
        const bytes=readFileSync(path),expectedBytes=readFileSync(alternate);
        if(plan.kind==="svg"){
          const paths=(data:Buffer)=>[...new DOMParser().parseFromString(data.toString(),"image/svg+xml").querySelectorAll("path")].map(e=>e.getAttribute("d"));
          expect(paths(bytes)).toHaveLength(2);expect(paths(bytes)).toEqual(paths(expectedBytes));
        }else expect(parsePdf(bytes).pages.map(p=>p.ops)).toEqual(parsePdf(expectedBytes).pages.map(p=>p.ops));
      }
      }finally{await exporter.dispose();rmSync(outputDir,{recursive:true,force:true});}
    }finally{await rust.dispose();}
  },60000);
});

it.each(["move","mirrorMove"] as const)("#2910 exported input never grants mutation %s",async kind=>{
 const operation=kind==="move"?"move A.out(from:(0,0),to:(7,9))":"mirrorMove A.out(axis1:(0,0),axis2:(0,10))";
 const source=["nui 1","module M(base:point) {","point End=offset(from:base,dx:10,dy:5)","export { out:base }","}","point P=coordinate(x:5,y:6)","instance A=M(base:P)",operation].join("\n");
 const c=(await compileImported(rootSource("readonly-input-root",source),new Map(),undefined,undefined,true)).compiled;
 expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);
 expect(c.document).toBeNull();
});
it("#2910 saved same-name colliding module statement IDs",async()=>{
 const definition=["nui 1","export module Back(base:point) {","point End=offset(from:base,dx:10,dy:5)","line Edge=segment(start:base,end:End)","export { origin:base }","}"].join("\n");
 const one=savedSource("same-name-one","f1",definition),two=savedSource("same-name-two","f2",definition.replace("dx:10","dx:20"));
 const cache=new SavedDocumentArtifactCache();
 for(const lib of [one,two]){
   const ids=new Map(parseDsl(lib.normalizedSource).statements.map((_,i)=>[i,"same:"+i]));
   cache.set(analyzeMultiDocumentSource(lib,{declarationContributors:[moduleDeclarationContributor],statementIdByStatementIndex:ids,stagedAuthoredEndpoint:true}),true);
 }
 const source=["nui 1",'import "./one.nui" as one','import "./two.nui" as two',"point P=coordinate(x:10,y:20)","point Q=coordinate(x:50,y:60)",
  "instance A=one::Back(base:P)","instance B=two::Back(base:Q)","layout L {","place A(origin:A.origin,at:(100,110))","place B(origin:B.origin,at:(130,150))","}","svg Out(layout:L,layers:[default])"].join("\n");
 const root=rootSource("same-name-root",source),{compiled:c,graph}=await compileImported(root,new Map([[root.documentId+"|./one.nui",one],[root.documentId+"|./two.nui",two]]),cache,undefined,true);
 expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 if(!isLastGoodDslDocument(c))throw Error("no combined graph");
 const analysis=c.moduleSemanticAnalysis!;
 const ids=analysis.instances.map(x=>x.callee?.definitionIdentity);
 expect(ids[0]?.localIdentity).toBe(ids[1]?.localIdentity);
 expect(ids.map(x=>x?.documentId)).toEqual([one.documentId,two.documentId]);
 const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled:c})]});
 for(const [name,lib] of [["A",one],["B",two]] as const){
   const pos=source.indexOf(name+".origin")+name.length+1;
   expect(queryMultiDocumentDefinition({index,documentId:root.documentId,position:pos})?.target).toMatchObject({source:{documentId:lib.documentId}});
 }
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
 try{
   const ev=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
   expect(ev.errors).toEqual([]);
   const output=buildOutputPlan({compiledDocument:c,evaluation:ev,output:c.document.svgOutputs[0]!});
   expect(output.drawables.filter(e=>e.name==="Edge")).toMatchObject([{start:{x:100,y:110},end:{x:110,y:115}},{start:{x:130,y:150},end:{x:150,y:155}}]);
 }finally{await rust.dispose();}
});

it.each(["line","path"].flatMap(kind=>[false,true].flatMap(imported=>[false,true].map(shorthand=>({kind,imported,shorthand})))))("#2910 geometry $kind $imported $shorthand",async ({kind,imported,shorthand})=>{
  const pub=shorthand?"input":"out";
  const declaration=["export module Send(input:"+kind+") {","export { "+(shorthand?"input":"out:input")+" }","}"].join("\n");
  const root=rootSource("geom-direct-input",["nui 1",...(imported?['import "./lib.nui" as lib']:[declaration]),"line P=segment(start:(1,2),end:(11,2))",kind==="line"?"line Q=segment(start:(30,40),end:(30,45))":"curve Q=bezier(start:(30,40),end:(40,40),startAngle:90,startLength:3,endAngle:270,endLength:3)",
    "instance A="+(imported?"lib::":"")+"Send(input:P)","instance B="+(imported?"lib::":"")+"Send(input:Q)",
    "point UseA=coordinate(x:A."+pub+"#length,y:1)","point UseB=coordinate(x:B."+pub+"#length,y:2)",
    "line StartEnd=segment(start:A."+pub+"#start,end:B."+pub+"#end)",
    "line Shift=offset(sources:[B."+pub+"],distance:1,side:@left,closed:false,suppressTrimWarnings:false)",
    "line Direct=offset(sources:[Q],distance:1,side:@left,closed:false,suppressTrimWarnings:false)"].join("\n"));
  const library=savedSource("geom-lib","geom-lib-1","nui 1\n"+declaration);
  const {compiled:c,graph}=await compileImported(root,new Map(imported?[[root.documentId+"|./lib.nui",library]]:[]),undefined,undefined,true);
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid geometry");
  const pubIndex=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled:c})]});
  const defining=imported?library:root;
  const aliasAt=defining.normalizedSource.indexOf("export { "+pub)+"export { ".length;
  const use=root.normalizedSource.indexOf("A."+pub)+2;
  expect(queryMultiDocumentDefinition({index:pubIndex,documentId:root.documentId,position:use})?.target).toMatchObject({source:{documentId:defining.documentId},range:{from:aliasAt,to:aliasAt+pub.length}});
  expect(c.document.elements.filter(e=>e.name===pub)).toEqual([]);
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const v=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined})));
    expect(v.errors).toEqual([]);
    const find=(name:string)=>[...v.computedGeometry.values()].find(e=>e.name===name);
    expect(find("UseA")).toMatchObject({kind:"point",x:10,y:1});
    const q=find("Q");
    if(q?.kind!=="line"&&q?.kind!=="bezierCurve")throw Error("invalid path");
    expect(find("UseB")).toMatchObject({kind:"point",x:q.length,y:2});
    expect(find("StartEnd")).toMatchObject({kind:"line",start:{x:1,y:2},end:kind==="line"?{x:30,y:45}:{x:40,y:40}});
    const shift = find("Shift"), direct = find("Direct");
    if (shift?.kind !== "offsetLine" || direct?.kind !== "offsetLine") throw Error("missing independent offset");
    // Construction-generated endpoint ids belong to each *different*
    // drawable. Normalize only those owner prefixes, not their geometry
    // or the identity of the original source path.
    const shape = (value: typeof shift) => JSON.stringify(value, (key, field: unknown) => {
      if (typeof field !== "string") return field;
      if (key === "elementId" && (field === value.elementId || field.startsWith(value.elementId + ":")))
        return "offset" + field.slice(value.elementId.length);
      if (key === "name" && (field === value.name || field.startsWith(value.name + ".")))
        return "offset" + field.slice(value.name.length);
      return field;
    });
    expect(shape(shift)).toBe(shape(direct));
    if (kind === "line") expect(shift).toMatchObject({ start: { x: 29, y: 40 }, end: { x: 29, y: 45 } });
    expect(find("P")).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:11,y:2}});
  }finally{await rust.dispose();}
});
it.each(["line","path"])("#2910 geometry rejects mutation through exported %s input",async kind=>{
 const source=["nui 1","module M(input:"+kind+") {","export { out:input }","}","line P=segment(start:(1,2),end:(11,2))","instance A=M(input:P)","move A.out(from:(0,0),to:(1,2))"].join("\n");
 const c=(await compileImported(rootSource("readonly-line",source),new Map(),undefined,undefined,true)).compiled;
 expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);expect(c.document).toBeNull();
});
it("#2910 geometry preserves line/path interfaces, path input cannot be forwarded as line",async()=>{
 const source=["nui 1","module M(input:path) {","export { out:input }","}","module Need(input:line) {","line R=from(source:input)","}","line P=segment(start:(1,2),end:(11,2))","instance A=M(input:P)","instance B=Need(input:A.out)"].join("\n");
 const control = (await compileImported(rootSource("interface-line", source.replace("module M(input:path)", "module M(input:line)")), new Map(), undefined, undefined, true)).compiled;
 expect(control.diagnostics.filter(d => d.severity === "error")).toEqual([]);
 if (!isLastGoodDslDocument(control)) throw Error("expected valid line forwarding control");
 const c=(await compileImported(rootSource("interface-line",source),new Map(),undefined,undefined,true)).compiled;
 expect(c.diagnostics.filter(d => d.severity === "error").map(d => d.code)).toContain("module-geometry-type-mismatch");
 expect(c.document).toBeNull();
});

it.each(["literal", "immutable", "derived"] as const)("#2910 %s point input stays a value, not a layout origin", async form => {
  const value = form === "literal" ? "(5,6)" : form === "immutable" ? "Value" : "Line#start";
  const text = [
    "nui 1", "module M(base:point) {", "  point End=offset(from:base,dx:10,dy:5)",
    "  line Edge=segment(start:base,end:End)", "  export { out:base }", "}",
    "const Value:point=coordinate(x:5,y:6)", "line Line=segment(start:(5,6),end:(15,6))",
    "instance A=M(base:" + value + ")", "point Read=offset(from:A.out,dx:1,dy:2)"
  ].join("\n");
  const c = (await compileImported(rootSource("origin-value", text), new Map(), undefined, undefined, true)).compiled;
  expect(c.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(c)) throw Error("missing validated point value");
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  try {
    const v = evaluationPayloadToResult(await rust.evaluate(c.document.elements, buildEvaluationOptions({
      compiledDocument: c, evaluationLimitIndex: undefined
    })));
    expect(v.errors).toEqual([]);
    expect([...v.computedGeometry.values()].find(g => g.name === "Read")).toMatchObject({ x: 6, y: 8 });
    expect(c.document.elements.filter(e => e.name === "out")).toEqual([]);
  } finally { await rust.dispose(); }
  const invalid = (await compileImported(rootSource("origin-value",
    text + "\nlayout L {\nplace A(origin:A.out,at:(10,20))\n}"), new Map(), undefined, undefined, true)).compiled;
  expect(invalid.diagnostics.filter(d => d.severity === "error").map(d => d.code)).toEqual(["place-origin-unresolved"]);
  expect(invalid.document).toBeNull();
});

it.each(["point?", "line?", "path?", "number?", "number=3", "line[]"] as const)("#2910 excludes optional/default or not-yet-approved collection input %s", async type => {
  const text = ["nui 1", "module M(input:" + type + ") {", "  export { out:input }", "}"].join("\n");
  const compiled = (await compileImported(rootSource("out-of-scope-input", text), new Map(), undefined, undefined, true)).compiled;
  expect(compiled.diagnostics.map(d => d.code)).toContain("module-export-reference-ineligible");
  expect(compiled.document).toBeNull();
});

it.each(["group-independent","different-instance","private","duplicate"] as const)("#2910 current layout origin contract %s",async mode=>{
  const source=["nui 1","module M(base:point) {","point End=offset(from:base,dx:10,dy:5)","line Edge=segment(start:base,end:End)",
    mode==="duplicate"?"export {out:base,again:base}":"export {out:base}","}","point P=coordinate(x:10,y:20)","point Q=coordinate(x:50,y:60)",
    "instance A=M(base:P)","instance B=M(base:Q)","group OnlyB=[B]",
    "layout L {",mode==="group-independent"?"place OnlyB(origin:A.out,at:(100,110))":
      mode==="different-instance"?"place B(origin:A.out,at:(100,110))":"place A(origin:A.base,at:(100,110))","}","svg S(layout:L,layers:[default])"].join("\n");
  const {compiled}=await compileImported(rootSource("2910-ownership",source),new Map(),undefined,undefined,true);
  if(mode!=="group-independent"){
    expect(compiled.diagnostics.map(d=>d.code)).toContain(mode==="duplicate"?"module-export-target-duplicate":"place-origin-unresolved");return;
  }
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing independent geometry set origin");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const evaluation=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    const plan=buildOutputPlan({compiledDocument:compiled,evaluation,output:compiled.document.svgOutputs[0]!});
    expect(plan.drawables.filter(row=>row.name==="Edge")).toMatchObject([{start:{x:140,y:150},end:{x:150,y:155}}]);
  }finally{await rust.dispose();}
});

it.each(["point","line","path"] as const)("#2910 direct inputs stay usable from calculation-only instance %s",async kind=>{
  const input=kind==="point"?"P":"Edge";
  const source=["nui 1","module M(input:"+kind+") {","export {out:input}","}",
    "point P=coordinate(x:10,y:20)","line Edge=segment(start:P,end:(20,30))",
    "const instance A=M(input:"+input+")",
    kind==="point"?"point Read=offset(from:A.out,dx:1,dy:2)":"point Read=offset(from:A.out#start,dx:1,dy:2)"].join("\n");
  const {compiled}=await compileImported(rootSource("2910-calculation-instance",source),new Map(),undefined,undefined,true);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing calculation-only direct public input");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const value=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(value.errors).toEqual([]);expect([...value.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:11,y:22});
    expect(compiled.document.elements.filter(row=>row.name==="out")).toEqual([]);
  }finally{await rust.dispose();}
},60000);

it.each(["number","boolean","string"].flatMap(kind=>[false,true].flatMap(imported=>[false,true].map(shorthand=>({kind,imported,shorthand})))))(
  "#2910 primitive direct input $kind $imported $shorthand",async({kind,imported,shorthand})=>{
    const values=kind==="number"?["3","8"]:kind==="boolean"?["true","false"]:['"alpha"','"beta"'];
    const expectedValues=kind==="number"?[3,8]:kind==="boolean"?[true,false]:["alpha","beta"];
    const published=shorthand?"input":"out";
    const declaration=["export module Relay(input:"+kind+") {","export {"+(shorthand?"input":"out:input")+"}","}"].join("\n");
    const source=["nui 1",...(imported?['import "./lib.nui" as lib']:[declaration]),
      "instance A="+(imported?"lib::":"")+"Relay(input:"+values[0]+")",
      "instance B="+(imported?"lib::":"")+"Relay(input:"+values[1]+")",
      "const X:"+kind+"=A."+published,"const Y:"+kind+"=B."+published,
      kind==="number"?"point Read=coordinate(x:X,y:Y)":kind==="boolean"?"point Read=coordinate(x:if(X){3}else{8},y:if(Y){3}else{8})":"text Read=label(text:X,anchor:(0,0),size:3)"].join("\n");
    const root=rootSource("2910-scalar-root",source),lib=savedSource("2910-scalar-lib","2910-scalar-a","nui 1\n"+declaration);
    const {compiled,graph}=await compileImported(root,new Map(imported?[[root.documentId+"|./lib.nui",lib]]:[]),undefined,undefined,true);
    expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled)||!compiled.moduleRuntimeContext)throw Error("Expected direct primitive publication");
    const context=compiled.moduleRuntimeContext,index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled})]});
    const defining=imported?lib:root,exportAt=defining.normalizedSource.indexOf("export {"+published)+"export {".length;
    for(const receiver of ["A","B"]){
      const at=source.indexOf(receiver+"."+published)+2;
      expect(queryMultiDocumentDefinition({index,documentId:root.documentId,position:at})?.target).toMatchObject({source:{documentId:defining.documentId},range:{from:exportAt,to:exportAt+published.length}});
    }
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      for(const [i,name] of ["A","B"].entries()){
        const instance=compiled.moduleSemanticAnalysis!.instances.find(row=>row.name===name)!;
        const definition=context.definitionFor(instance.callee?.definitionIdentity)!;
        const path=context.runtimePathForInstance([],instance);
        const binding=moduleParameterScalarBindingIdFor(path,definition.statementId,"0");
        const slot=definition.exports.find(row=>row.name===published)!;
        expect(slot.sourceSlot?.directParameter?.parameterIndex).toBe(0);
        expect(result.computedScalarBindings?.get(binding)).toMatchObject({status:"ok",value:{kind,value:expectedValues[i]}});
        expect(result.computedScalarBindings?.has(moduleScalarBindingIdFor(path,definition.statementId,slot.exportedStatementId))).toBe(false);
        const consumer=compiled.bindingAnalysis?.catalog.bindingsById.values();
        const named=[...consumer??[]].find(row=>row.name===(i===0?"X":"Y"));
        expect(named).toBeDefined();expect(result.computedScalarBindings?.get(named!.id)).toMatchObject({status:"ok",value:{kind,value:expectedValues[i]}});
      }
    }finally{await rust.dispose();}
  },60000);

it.each([false,true])("#2910 mixed direct geometry and primitive with nested forwarding, calculationOnly=%s",async calculationOnly=>{
  const source=["nui 1","module Relay(p:point,n:number) {","export {point_out:p,number_out:n}","}",
    "module Outer(base:point,size:number) {",(calculationOnly?"const ":"")+"instance Inner=Relay(p:base,n:size)",
    "const Value:number=Inner.number_out+1","point PointRead=offset(from:Inner.point_out,dx:Value,dy:0)","export {value:Value,point_out:PointRead}","}",
    "point P=coordinate(x:10,y:20)","instance A=Outer(base:P,size:3)","instance B=Outer(base:P,size:8)",
    "point R=coordinate(x:A.value,y:B.value)","point R2=offset(from:A.point_out,dx:0,dy:2)"].join("\n");
  const {compiled}=await compileImported(rootSource("2910-mixed",source),new Map(),undefined,undefined,true);
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing nested direct binding");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);expect([...result.computedGeometry.values()].find(row=>row.name==="R")).toMatchObject({x:4,y:9});
    expect([...result.computedGeometry.values()].find(row=>row.name==="R2")).toMatchObject({x:14,y:22});
  }finally{await rust.dispose();}
},60000);

it("#2910 direct primitive public value inspection resolves actual input binding",async()=>{
  const {queryDslEvaluationResult}=await import("@nuinuicad/nui-language");
  const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::M(n:3)","const X:number=A.out","point P=coordinate(x:X,y:0)"].join("\n");
  const root=rootSource("2910-inspection",source),lib=savedSource("2910-inspection-lib","2910-inspection-a",
    "nui 1\nexport module M(n:number) {\nexport {out:n}\n}");
  const {compiled,context}=await compileImported(root,new Map([[root.documentId+"|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing scalar source inspection");
  const instance=compiled.moduleSemanticAnalysis!.instances.find(row=>row.name==="A")!,definition=context.definitionFor(instance.callee?.definitionIdentity)!;
  const bindingId=moduleParameterScalarBindingIdFor(context.runtimePathForInstance([],instance),definition.statementId,"0");
  const query=queryDslEvaluationResult(compiled,{line:3,character:source.split("\n")[3]!.lastIndexOf("out")+1});
  expect(query?.moduleExport?.bindingId).toBe(bindingId);
  expect(query?.moduleExport?.versionId).toBe(compiled.bindingVersions?.versionIdsByBindingId.get(bindingId)?.[0]);
});

it.each(["style","record"] as const)("#2910 direct string keeps specialized const-only boundary %s",async mode=>{
  const source=["nui 1","module Palette(seed:string) {","export {Ink:seed}","}",
    'instance A=Palette(seed:"#123456")',...(mode==="record"?["record Colors(first:string)","const C:Colors=Colors(first:A.Ink)"]:
      ["style S {","color: A.Ink","}","line Edge [S]=segment(start:(0,0),end:(1,1))"])].join("\n");
  const {compiled}=await compileImported(rootSource("2910-special",source),new Map(),undefined,undefined,true);
  expect(compiled.diagnostics.some(row=>row.severity==="error")).toBe(true);
});

it.each(["record","number[]","point[]"].flatMap(kind=>[false,true].flatMap(imported=>[false,true].flatMap(shorthand=>[false,true].map(calculationOnly=>({kind,imported,shorthand,calculationOnly}))))))(
  "#2910 limited direct record/collection $kind $imported $shorthand $calculationOnly",async({kind,imported,shorthand,calculationOnly})=>{
    const type=kind==="record"?"Pair":kind,pub=shorthand?"input":"out";
    const declaration=[...(kind==="record"?["export record Pair(value:number)"]:[]),"export module Relay(input:"+type+") {",
      "export {"+(shorthand?"input":"out:input")+"}","}"].join("\n");
    const recordType=imported?"lib::Pair":"Pair";
    const inputs=kind==="record"?[recordType+"(value:3)",recordType+"(value:8)"]:kind==="number[]"?["[3,5]","[8,9,10]"]:["[P,Q]","[R,P,Q]"];
    const source=["nui 1",...(imported?['import "./lib.nui" as lib']:[declaration]),
      "point P=coordinate(x:3,y:4)","point Q=coordinate(x:5,y:6)","point R=coordinate(x:8,y:9)",
      (calculationOnly?"const ":"")+"instance A="+(imported?"lib::":"")+"Relay(input:"+inputs[0]+")",(calculationOnly?"const ":"")+"instance B="+(imported?"lib::":"")+"Relay(input:"+inputs[1]+")",
      ...(kind==="record"?["point Read=coordinate(x:A."+pub+".value,y:B."+pub+".value)"]:
        kind==="number[]"?["point Read=coordinate(x:A."+pub+"[0],y:B."+pub+"[0])","point Count=coordinate(x:A."+pub+".length,y:B."+pub+".length)",
          (calculationOnly?"const ":"")+"instance Empty="+(imported?"lib::":"")+"Relay(input:[])","point EmptyCount=coordinate(x:Empty."+pub+".length,y:0)"]:
        ["point Read=coordinate(x:A."+pub+"[0]#x,y:B."+pub+"[0]#x)","point Count=coordinate(x:A."+pub+".length,y:B."+pub+".length)",
          (calculationOnly?"const ":"")+"instance Empty="+(imported?"lib::":"")+"Relay(input:[])","point EmptyCount=coordinate(x:Empty."+pub+".length,y:0)"])].join("\n");
    const root=rootSource("2910-aggregate-root",source),lib=savedSource("2910-aggregate-lib","2910-aggregate-a","nui 1\n"+declaration);
    const {compiled,graph}=await compileImported(root,new Map(imported?[[root.documentId+"|./lib.nui",lib]]:[]),undefined,undefined,true);
    expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Expected direct aggregate input");
    const defining=imported?lib:root,exportAt=defining.normalizedSource.indexOf("export {"+pub)+"export {".length;
    const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled})]});
    for(const name of kind==="record"?["A","B"]:["A","B","Empty"]){
      const accesses=[...source.matchAll(new RegExp(name+"\\."+pub+"(?=\\[|\\.)","g"))];
      expect(accesses.length).toBeGreaterThan(0);
      for(const access of accesses){
        const at=access.index!+name.length+1;
        expect(queryMultiDocumentDefinition({index,documentId:root.documentId,position:at})?.target).toMatchObject({source:{documentId:defining.documentId},range:{from:exportAt,to:exportAt+pub.length}});
      }
    }
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:3,y:8});
      if(kind!=="record"){
        expect([...result.computedGeometry.values()].find(row=>row.name==="Count")).toMatchObject({x:2,y:3});
        expect([...result.computedGeometry.values()].find(row=>row.name==="EmptyCount")).toMatchObject({x:0,y:0});
      }
      if(kind==="record"){
        const {moduleRecordParameterScalarBindingIdFor,moduleRecordParameterScalarDeclarationVersionIdFor}=await import("@nuinuicad/nui-language");
        const context=compiled.moduleRuntimeContext!;
        for(const [name,value] of [["A",3],["B",8]] as const){
          const instance=compiled.moduleSemanticAnalysis!.instances.find(row=>row.name===name)!;
          const def=context.definitionFor(instance.callee?.definitionIdentity)!;
          const slot=def.exports.find(row=>row.name===pub)!;
          if(slot.kind!=="record")throw Error("Missing nominal public slot");
          const path=context.runtimePathForInstance([],instance),field=slot.definition.fields[0]!.identity;
          const binding=moduleRecordParameterScalarBindingIdFor(path,def.statementId,0,field);
          const version=moduleRecordParameterScalarDeclarationVersionIdFor(path,def.statementId,0,field);
          expect(result.computedScalarBindings?.get(binding)).toMatchObject({status:"ok",value:{kind:"number",value}});
          expect(compiled.bindingVersions?.versionIdsByBindingId.get(binding)).toContain(version);
          expect(compiled.bindingVersions?.versionsById.has(version)).toBe(true);
        }
      }
      if(kind!=="record"){
        const {moduleCollectionValueIdFor}=await import("@nuinuicad/nui-language");
        const context=compiled.moduleRuntimeContext!;
        for(const name of ["A","B","Empty"]){
          const instance=compiled.moduleSemanticAnalysis!.instances.find(row=>row.name===name)!;
          const definition=context.definitionFor(instance.callee?.definitionIdentity)!;
          const slot=definition.exports.find(row=>row.name===pub)!;
          const path=context.runtimePathForInstance([],instance);
          const actual=moduleCollectionValueIdFor(path,definition.statementId+":parameter:0");
          const synthetic=moduleCollectionValueIdFor(path,slot.exportedStatementId);
          const scalarIds=compiled.scalarProgram?.collectionValues?.map(row=>row.valueId)??[];
          expect(scalarIds).not.toContain(synthetic);
          expect(compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId?.has(synthetic)).not.toBe(true);
          if(name!=="Empty")expect(scalarIds.includes(actual)||compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId?.has(actual)).toBe(true);
        }
      }
      expect(compiled.document.elements.filter(row=>row.name===pub)).toEqual([]);
    }finally{await rust.dispose();}
  },60000);

it.each(["Pair","number[]","point[]"].flatMap(type=>[false,true].map(imported=>({type,imported}))))(
  "#2910 direct input rejects wrong nominal/element $type $imported",async({type,imported})=>{
    const lib=["nui 1",...(type==="Pair"?["export record Pair(value:number)"]:[]),
      "export module Relay(input:"+type+") {","export {out:input}","}"].join("\n");
    const wrong=type==="Pair"?"Other(value:3)":type==="number[]"?"[P]":"[3]";
    const source=["nui 1",...(imported?['import "./lib.nui" as lib']:[lib.slice("nui 1\n".length)]),
      ...(type==="Pair"?["record Other(value:number)"]:[]),"point P=coordinate(x:3,y:4)",
      "instance A="+(imported?"lib::":"")+"Relay(input:"+wrong+")",
      "point Read=coordinate(x:A.out"+(type==="Pair"?".value":type==="number[]"?"[0]":"[0]#x")+",y:0)"].join("\n");
    const root=rootSource("2910-aggregate-wrong",source),saved=savedSource("2910-aggregate-wrong-lib","2910-aggregate-wrong-a",lib);
    const {compiled}=await compileImported(root,new Map(imported?[[root.documentId+"|./lib.nui",saved]]:[]),undefined,undefined,true);
    expect(compiled.diagnostics.some(row=>row.severity==="error")).toBe(true);
  });

it.each(["number[]?","point[]?","line[]","boolean[]","number[]=[1]"])(
  "#2910 direct aggregate retains unsupported contract %s",async type=>{
    const source=["nui 1","module M(input:"+type+") {","export {out:input}","}"].join("\n");
    const {compiled}=await compileImported(rootSource("2910-aggregate-excluded",source),new Map(),undefined,undefined,true);
    expect(compiled.diagnostics.some(row=>row.severity==="error")).toBe(true);
  });

it("#2910 direct aggregate public reads retain named caller bindings and ordered input aliases",async()=>{
  const source=["nui 1","record Pair(value:number)","module Relay(record_input:Pair, numbers:number[], points:point[]) {",
    "export {record_out:record_input,numbers_out:numbers,points_out:points}","}",
    "point P=coordinate(x:3,y:4)","point Q=coordinate(x:8,y:9)",
    "const R:Pair=Pair(value:13)","const S:Pair=Pair(value:18)",
    "const N:number[]=[3,8]","const M:number[]=[8,3,4]","const X:point[]=[P,Q]","const Y:point[]=[Q,P]",
    "const instance A=Relay(record_input:R,numbers:N,points:X)","instance B=Relay(record_input:S,numbers:M,points:Y)",
    "point Read=coordinate(x:A.record_out.value,y:B.record_out.value)",
    "point Read2=coordinate(x:A.numbers_out[1],y:B.numbers_out[1])",
    "point Read3=coordinate(x:A.points_out[1]#x,y:B.points_out[1]#x)",
    "point Count=coordinate(x:A.numbers_out.length,y:B.numbers_out.length)"].join("\n");
  const {compiled}=await compileImported(rootSource("2910-aggregate-named",source),new Map(),undefined,undefined,true);
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Expected named caller inputs");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);
    for(const [name,x,y] of [["Read",13,18],["Read2",8,3],["Read3",8,3],["Count",2,3]] as const)
      expect([...result.computedGeometry.values()].find(row=>row.name===name)).toMatchObject({x,y});
  }finally{await rust.dispose();}
},60000);

it("#2910 direct Record publication cannot substitute same-named Record from another document",async()=>{
  const root=rootSource("2910-same-record-root",["nui 1",'import "./lib.nui" as lib',"record Pair(value:number)",
    "instance A=lib::Relay(input:Pair(value:3))","point Read=coordinate(x:A.out.value,y:0)"].join("\n"));
  const saved=savedSource("2910-same-record-lib","2910-same-record-a",
    "nui 1\nexport record Pair(value:number)\nexport module Relay(input:Pair) {\nexport {out:input}\n}");
  const {compiled}=await compileImported(root,new Map([[root.documentId+"|./lib.nui",saved]]),undefined,undefined,true);
  expect(compiled.diagnostics.some(row=>row.severity==="error")).toBe(true);
});

it("#2910 nested namespace receivers select the exact public point collection slot",async()=>{
  const lib="nui 1\nexport module Relay(points:point[]) {\nexport {out:points}\n}";
  const source=["nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:3,y:4)","point Q=coordinate(x:8,y:9)",
    "namespace N {","namespace Inner {","namespace Deep {","instance A=lib::Relay(points:[P])","}","}","}",
    "instance A=lib::Relay(points:[Q])","point Read=coordinate(x:N::Inner::Deep::A.out[0]#x,y:A.out[0]#x)"].join("\n");
  const root=rootSource("2910-nested-collection",source),saved=savedSource("2910-nested-collection-lib","2910-nested-collection-a",lib);
  const {compiled,graph}=await compileImported(root,new Map([[root.documentId+"|./lib.nui",saved]]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing nested collection receiver");
  const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:root,compiled})]});
  for(const at of [source.indexOf("A.out")+2,source.lastIndexOf("A.out")+2]){
    const resolved=queryMultiDocumentDefinition({index,documentId:root.documentId,position:at})?.target;
    expect(resolved).toMatchObject({source:{documentId:saved.documentId},range:{from:lib.indexOf("out:"),to:lib.indexOf("out:")+3}});
  }
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const result=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})));
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({x:3,y:8});
  }finally{await rust.dispose();}
},60000);

it("#3105 preserves typed coordinate array members across saved Module and nested caller occurrences",async()=>{
  const relay=savedSource("3105-relay","rev-a",[
    "nui 1",
    "export module Relay(input:point[]) {",
    "const local:point[]=input",
    "export {out:local}",
    "}"
  ].join("\n"));
  const caller=savedSource("3105-caller","rev-b",[
    "nui 1",'import "./relay.nui" as relay',
    "export module Host(n:number) {",
    "instance A=relay::Relay(input:[(n,n*2),(n+4,n*3)])",
    "point Sample=coordinate(x:A.out[1]#x,y:A.out[0]#y)",
    "export {Sample}",
    "}"
  ].join("\n"));
  const source=[
    "nui 1",'import "./host.nui" as host','import "./relay.nui" as relay',
    "const n:number=97",
    "instance One=host::Host(n:13)",
    "instance Two=host::Host(n:7)",
    "const instance Direct=relay::Relay(input:[(n,n+2)])",
    "point Marker=coordinate(x:One.Sample#x,y:Two.Sample#y)",
    "point DirectMarker=coordinate(x:Direct.out[0]#x,y:Direct.out[0]#y)"
  ].join("\n");
  const root=rootSource("3105-root",source);
  const {compiled}=await compileImported(root,new Map([
    [root.documentId+"|./host.nui",caller],
    [root.documentId+"|./relay.nui",relay],
    [caller.documentId+"|./relay.nui",relay]
  ]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical saved Module graph");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    const ts=evaluateElements(compiled.document.elements,options);
    const native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,options));
    for(const result of [ts,native]){
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors??[]).toEqual([]);
      expect([...result.computedGeometry.values()].find(g=>g.name==="Marker")).toMatchObject({kind:"point",x:17,y:14});
      expect([...result.computedGeometry.values()].find(g=>g.name==="DirectMarker")).toMatchObject({kind:"point",x:97,y:99});
      expect([...result.computedGeometry.values()].filter(g=>g.name==="Sample")).toHaveLength(2);
    }
  }finally{await rust.dispose();}
},60000);

it.each([false,true])("#3034 nested earlier scalar defaults and ordinary geometry reads retain real evaluation (saved=%s)",async saved=>{
  const moduleText=[
    "nui 1", (saved?"export ":"")+"module Pattern() {",
    "  point P=coordinate(x:1,y:2)",
    "  module Read(A:number=2,X:number=A+1) {",
    "    point Out=coordinate(x:X,y:0)",
    "  }",
    "  instance Default=Read()",
    "  instance Explicit=Read(X:5)",
    "  point Normal=coordinate(x:P#x,y:0)",
    "}",
    ...(!saved?["instance One=Pattern()"]:[])
  ].join("\n");
  const library=savedSource("file:///3034/lib.nui","3034-saved",moduleText);
  const caller=rootSource("file:///3034/root.nui",saved?[
    "nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:99,y:99)","instance One=lib::Pattern()"
  ].join("\n"):moduleText);
  const {compiled,graph}=await compileImported(caller,saved?new Map([[caller.documentId+"|./lib.nui",library]]):new Map(),undefined,undefined,true);
  expect(graph.valid).toBe(true);
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Expected valid default graph");
  const rust=exactRustProcessFor2392();
  try{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const native=await evaluatePreparedRust(prepared,async wire=>await rust.request(wire) as EvaluationPayload);
    const reference=evaluateCompiled(compiled);
    const read=(result:typeof reference)=>{
      expect(result.errors).toEqual([]);
      const byName=(name:string)=>[...result.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name===name)
        .map(row=>row.kind==="point"?[row.elementId,row.x,row.y]:null);
      expect(byName("Out").map(row=>row?.slice(1)).sort()).toEqual([[3,0],[5,0]]);
      expect(byName("Normal").map(row=>row?.slice(1))).toEqual([[1,0]]);
      return [...byName("Out"),...byName("Normal")];
    };
    expect(read(native)).toEqual(read(reference));
  }finally{rust.dispose();}
});

it.each([
  ["Guide::P","<?>","Guide",null],["Guide::P","Top","Guide",null],
  ["::Guide::P","<?>","Guide",5],["Guide::P","<?>","Different",5],["::Guide::P","Top","Guide",6]
] as const)("#2982 actual Rust and TS preserve the independent geometry (%s/%s/%s)",async(reference,start,name,expected)=>{
  const text=["nui 1","module M() {","  point Top=coordinate(x:0,y:0)","  point Bottom=coordinate(x:0,y:10)",
    "  namespace Guide {","    point P=between(start: Top,end: Bottom,ratio:0.7)","  }","  namespace Colored {",
    `    line ${name}=polar(start: ${start},angle:0,length:10)`,`    point Mark=between(start: Top,end: ${reference},ratio:1)`,"  }","}",
    "example {",'  import "./lib.nui" as settings',"  const Opt:settings::Options=settings::Options()","  instance I=M()","}",""].join("\n");
  const root=rootSource("file:///2982/main.nui",text),lib=savedSource("file:///2982/lib.nui","v1","nui 1\nexport record Options(value:number=7)\n");
  const {compiled}=await compileImported(root,new Map([[root.documentId+"|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.diagnostics.some(row=>row.code==="record-type-undefined"||row.code==="record-constructor-undefined")).toBe(false);
  if(expected===null){
    expect(compiled.document).toBeNull();expect(compiled.unassignedReferenceDraft).toBeUndefined();
    expect(compileFormalOutputFor(compiled).document).toBeNull();
    return;
  }
  const executable=start==="<?>"?compiled.unassignedReferenceDraft?.compiled:compiled;
  expect(executable?.document?.elements).toHaveLength(expected);
  if(start==="<?>"){
    expect(compiled.document).toBeNull();
    expect(compileFormalOutputFor(compiled).document).toBeNull();
    const position=text.indexOf("<?>");
    const target=queryDslReferencePickTarget({source:root,position,semantic:{sourceRevision:root.sourceRevision,compiled}});
    expect(target).toMatchObject({expectedGeometryInterface:"point",range:{from:position,to:position+3}});
    const proof=target&&referencePickTargetProofFor(text,target);
    expect(proof).toBeDefined();
    const evaluation=evaluateCompiled(executable!);
    const started=startVscodeReferencePickCanvasSession({
      request:{type:"referencePickStartRequest",mode:"target-bound",requestId:2982,documentUri:String(root.documentId),documentVersion:1,normalizedSourceOffset:position,targetProof:proof!},
      authoritativeDocumentUri:String(root.documentId),authoritativeDocumentVersion:1,source:root,compiled,evaluation,
      evaluationIsCurrent:false,candidateSnapshot:{source:root,compiled:executable!,evaluation},requireCandidates:true
    });
    expect(started.result.status).toBe("started");
    if(started.result.status==="started")expect(started.result.candidateReferences).toContainEqual({base:"Top"});
  }
  for(const result of [evaluateCompiled(executable!),evaluateCompiledWithRust(executable!)]){
    expect(result.errors).toEqual([]);
    const names=[...result.computedGeometry.values()].map(row=>row.name);
    expect(names).toContain("Mark");
    expect(names).toContain("P");
    expect(names).toContain("Top");
    expect(names).toContain("Bottom");
    expect(names.includes(name)).toBe(start!=="<?>");
  }
});

import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, sourceOwnerForRuntimeElementId, staticSourceOwnerForStatement } from "@nuinuicad/nui-language";
import {
  canvasRuntimePresentationFor, deserializeSourceEditingDocument, serializeSourceEditingDocument,
  projectVscodeMultiDocumentCanvasRuntime
} from "./multiDocumentRuntimeTransport";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { buildIssue1651ImportedModuleCanvasEditFixture } from "./testSupport/issue1651ImportedModuleCanvasEditFixture";

describe("multi-document snapshot ownership transport", () => {
  it("keeps separate same-name Style ranges, placements and runtime bindings after JSON transport", () => {
    const source = [
      "nui 1", "style Ink {", "  width: 1px,", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }",
      "  point Inner[Ink] = coordinate(x: 0, y: 0)", "}",
      "point Outer[Ink] = coordinate(x: 1, y: 0)"
    ].join("\n");
    const current = compileDslDocument(source);
    expect(current.diagnostics).toEqual([]);
    const serialized = serializeSourceEditingDocument(current);
    if (!serialized) throw new Error("expected valid Style source transport");
    const { compiled, sourceText } = deserializeSourceEditingDocument(JSON.parse(JSON.stringify(serialized)), undefined);
    expect(sourceText).toBe(source);
    const declarations = current.sourceLexicalNamespace!.styleDeclarations;
    expect(declarations.map(declaration => compiled.statementMap.statementRangeById.get(declaration.statementId)?.range))
      .toEqual([{ startLine: 2, endLine: 4 }, { startLine: 6, endLine: 8 }]);
    expect(compiled.document.sourceStylePlacements).toEqual(current.document?.sourceStylePlacements);
    const expected = compiled.document.modifiers!.map(style => style.sourceIdentity);
    expect(expected.every(Boolean)).toBe(true);
    expect(new Set(expected).size).toBe(2);
    for (const [name, index] of [["Outer", 0], ["Inner", 1]] as const) {
      expect(compiled.document.elements.find(item => item.name === name)?.modifierSourceIdentities).toEqual([expected[index]]);
    }
  });

  it("carries only exact compiler-verified runtime Source ownership with graph and dependency identity", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const graph = fixture.compiled.moduleRuntimeContext?.graph;
    if (!graph) throw new Error("Issue 1651 fixture is missing its authoritative graph");
    const snapshot = projectVscodeMultiDocumentCanvasRuntime({
      graph,
      compiled: fixture.compiled,
      graphRevision: fixture.publication.graph.revision
    });
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    const presentation = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot)));
    const imported = presentation.elements.find((element) => element.name === "Imported")!;
    const root = presentation.elements.find((element) => element.name === "A")!;
    const importedOwner = sourceOwnerForRuntimeElementId(fixture.compiled, imported.id)!;
    const rootOwner = sourceOwnerForRuntimeElementId(fixture.compiled, root.id)!;
    const ownership = presentation.sourceOwnership!;
    if (importedOwner.source?.kind !== "dependency-saved" ||
        importedOwner.sourceLocation?.source.kind !== "dependency-saved") {
      throw new Error("Imported owner did not retain its saved dependency identity");
    }
    const importedOwnerSource = importedOwner.source;
    const importedLocationSource = importedOwner.sourceLocation.source;

    expect(ownership).toMatchObject({
      rootDocumentId: fixture.publication.graph.rootDocumentId,
      graphRevision: fixture.publication.graph.revision,
      rootSourceRevision: fixture.publication.graph.rootSource.sourceRevision,
      dependencySourceIdentities: fixture.publication.graph.dependencyFingerprints
    });
    expect(ownership.owners.find((owner) => owner.runtimeElementId === imported.id)).toMatchObject({
      runtimeElementId: importedOwner.runtimeElementId,
      kind: importedOwner.kind,
      sourceStatementId: importedOwner.sourceStatementId,
      sourceStatementIndex: importedOwner.sourceStatementIndex,
      sourceDocumentId: String(importedOwner.sourceDocumentId),
      sourceIdentity: {
        documentId: String(importedOwner.sourceIdentity?.documentId),
        localIdentity: importedOwner.sourceIdentity?.localIdentity
      },
      source: {
        kind: importedOwnerSource.kind,
        documentId: String(importedOwnerSource.documentId),
        savedSourceFingerprint: String(importedOwnerSource.savedSourceFingerprint)
      },
      sourceLocation: {
        source: {
          kind: importedLocationSource.kind,
          documentId: String(importedLocationSource.documentId),
          savedSourceFingerprint: String(importedLocationSource.savedSourceFingerprint)
        },
        range: importedOwner.sourceLocation.range
      }
    });
    expect(ownership.owners.find((owner) => owner.runtimeElementId === root.id)).toMatchObject({
      runtimeElementId: rootOwner.runtimeElementId,
      kind: rootOwner.kind,
      sourceStatementId: rootOwner.sourceStatementId,
      sourceStatementIndex: rootOwner.sourceStatementIndex,
      statement: {
        statementIndex: rootOwner.statement.statementIndex,
        sourceRevision: rootOwner.statement.sourceRevision,
        range: rootOwner.statement.range
      }
    });
    expect(presentation.sourceEditing?.compiled.moduleRuntimeContext).toBeUndefined();
    expect(presentation.sourceEditing?.sourceText).toBe(fixture.source);
  });
});

it("#2257 round-trips the two same-Layer but distinct instance selectors as plain snapshot metadata", () => {
  const source = [
    "nui 1", "module Piece() {", "  layer Seam",
    "  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  export { layer seam: layer Seam }", "}",
    "namespace Front {", "  instance A = Piece()", "  instance B = Piece()", "}",
    "layout L {", "  place Front(at: (0, 0))", "}",
    "svg S(layout: L, layers: [Front::A.seam, Front::B.seam], margin: 0)"
  ].join("\n");
  const current = compileDslDocument(source);
  expect(current.diagnostics).toEqual([]);
  const serialized = serializeSourceEditingDocument(current);
  if (!serialized) throw new Error("expected compiled public Layer transport");
  const { compiled, sourceText } = deserializeSourceEditingDocument(JSON.parse(JSON.stringify(serialized)), undefined);
  const outputs = compiled.document.svgOutputs;
  expect(sourceText).toBe(source);
  expect(outputs[0]!.layers).toEqual(current.document!.svgOutputs[0]!.layers);
  const [a, b] = outputs[0]!.layers;
  expect(a!.publicLayer?.layerStatementId).toBeTruthy();
  expect(a!.publicLayer?.layerStatementId).toBe(b!.publicLayer?.layerStatementId);
  expect(a!.publicLayer?.instancePath).not.toEqual(b!.publicLayer?.instancePath);
  expect([a, b].map(layer => source.slice(layer!.sourceSpan.start, layer!.sourceSpan.end)))
    .toEqual(["Front::A.seam", "Front::B.seam"]);
});

it("#2403 transports only the caller name gate and keeps actual public and private Module identities", async () => {
  const rootId = documentIdFromHost("file:///patterns/root.nui");
  const libraryId = documentIdFromHost("file:///patterns/piece.nui");
  const library = [
    "nui 1", "layer all LibraryOnly(visible: false)", "layer all Seam(visible: false)",
    "module Under() {", "  layer Seam(visible: false)",
    "  line PrivateEdge in Seam = segment(start: (0, 2), end: (20, 2))", "}",
    "export module Piece() {", "  layer Seam(visible: true)",
    "  line Edge in Seam = segment(start: (0, 3), end: (20, 3))",
    "  instance Inner = Under()", "  export { layer Alias: layer Seam }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./piece.nui" as lib', "layer Seam(visible: false)", "layer Alias(visible: true)",
    "point RootSeam in Seam = coordinate(x: 1, y: 1)", "point RootAlias in Alias = coordinate(x: 2, y: 2)",
    "instance A = lib::Piece()", "instance B = lib::Piece()", "layer A.Alias(visible: false)",
    "layer all Seam(visible: true)", "layer all Alias(visible: false)"
  ].join("\n");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 31 },
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency(importer, path) {
      return importer === rootId && path === "./piece.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: libraryId, normalizedSource: library,
          savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:2403-piece") } }
        : { status: "failed", reason: "missing" };
    } }
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 31,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected an authoritative source compile");
  const transport = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 70 });
  if (!transport) throw new Error("expected an authoritative Canvas graph transport");
  const snapshot = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(transport)));
  expect(snapshot.layerSourceDocuments.find(doc => doc.documentId === rootId)?.namedVisibility).toEqual([
    { name: "Seam", visibility: true }, { name: "Alias", visibility: false }
  ]);
  const dependency = snapshot.layerSourceDocuments.find(doc => doc.documentId === libraryId);
  expect(dependency).toBeDefined();
  expect(dependency?.namedVisibility).toBeUndefined();
  expect(snapshot.sourceEditing?.compiled.document.sourceNamedLayerVisibilitySettings)
    .toEqual(compiled.document.sourceNamedLayerVisibilitySettings);
  const evaluation = evaluateElementsReference(snapshot.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: snapshot.evaluationLimitIndex
  }));
  expect(evaluation.errors).toEqual([]);
  const presentation = projectCanvasLayerPresentation({
    rootDocumentId: snapshot.rootDocumentId, sourceDocuments: snapshot.layerSourceDocuments,
    elements: snapshot.elements, moduleMaterialization: snapshot.moduleMaterialization, evaluation, sourceVisibility: true
  });
  const runtimeRows = snapshot.elements.filter(element => ["RootSeam", "RootAlias", "Edge", "PrivateEdge"].includes(element.name ?? ""));
  expect(runtimeRows).toHaveLength(6);
  expect(canvasLayerVisibleElementIds(new Set(runtimeRows.map(row => row.id)), presentation))
    .toEqual(new Set(runtimeRows.filter(row => row.name !== "RootAlias").map(row => row.id)));
  const seam = presentation.namedGroups?.find(group => group.name === "Seam");
  expect(seam?.rows).toHaveLength(5);
  expect(new Set(seam?.rows.map(row => row.id)).size).toBe(5);
  // Five runtime rows, but only three authored destinations. Private and
  // aliased public rows retain the same provenance through graph transport.
  const definitions = seam?.rows.flatMap(row => row.definition ? [row.definition] : []) ?? [];
  expect(definitions).toHaveLength(5);
  expect(new Set(definitions.map(item => JSON.stringify([item.documentId, item.statementId]))).size).toBe(3);
  expect(definitions.every(({ documentId, nameRange }) =>
    (documentId === libraryId ? library : source).slice(nameRange.from, nameRange.to) === "Seam")).toBe(true);

  expect(seam?.rows.find(row => row.label === "A.Alias" || row.label === "::A.Alias"))
    .toMatchObject({ sourceVisible: false, effectiveSourceVisible: true, hasPublicOverride: true });
  const privateRows = seam?.rows.filter(row => row.sourceTarget === undefined) ?? [];
  expect(privateRows.map(row => row.label)).toEqual(expect.arrayContaining([
    expect.stringMatching(/^A::Inner .* Seam$/), expect.stringMatching(/^B::Inner .* Seam$/)
  ]));
  expect(presentation.namedGroups?.some(group => group.name === "LibraryOnly")).toBe(false);
});

it("#2970 reconstructs the Host's exact lexical owner at arbitrary depth using transported Source IDs", () => {
  const source = ["nui 1", ...["A","B","C","D","E"].map(name=>`namespace ${name} {`),
    "point P = coordinate(x: 1, y: 2)", ...Array.from({length:5},()=>"}")].join("\n");
  const before=compileDslDocument(source,{namespaceTransition:true});
  expect(before.diagnostics).toEqual([]);
  const serialized=serializeSourceEditingDocument(before);
  if(!serialized)throw new Error("Missing exact Source snapshot");
  const {compiled}=deserializeSourceEditingDocument(JSON.parse(JSON.stringify(serialized)),undefined);
  expect(compiled.namespaceTransition).toBe(true);
  const id=before.document!.elements.find(element=>element.name==="P")!.id;
  const owner=sourceOwnerForRuntimeElementId(compiled,id);
  expect(owner?.sourceStatementId).toBe(sourceOwnerForRuntimeElementId({...before,statementMap:before.statementMap!},id)?.sourceStatementId);
  const scope=staticSourceOwnerForStatement(compiled.sourceLexicalNamespace!,owner!.sourceStatementIndex);
  expect(scope?.boundary.kind).toBe("root");
  expect(scope?.scopes).toHaveLength(5);
});

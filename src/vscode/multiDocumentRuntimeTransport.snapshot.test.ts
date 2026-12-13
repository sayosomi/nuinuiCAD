import { describe, expect, it } from "vitest";
import { compileDslDocument, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import {
  canvasRuntimePresentationFor, deserializeSourceEditingDocument, serializeSourceEditingDocument,
  projectVscodeMultiDocumentCanvasRuntime
} from "./multiDocumentRuntimeTransport";
import { buildIssue1651ImportedModuleCanvasEditFixture } from "./testSupport/issue1651ImportedModuleCanvasEditFixture";

describe("multi-document snapshot ownership transport", () => {
  it("keeps separate same-name Style ranges, placements and runtime bindings after JSON transport", () => {
    const source = [
      "nui 1", "style Ink {", "  width: 1px,", "}",
      "group Front {", "  style Ink {", "    width: 2px,", "  }",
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
    "group Front {", "  instance A = Piece()", "  instance B = Piece()", "}",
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

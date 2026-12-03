import { describe, expect, it } from "vitest";
import {
  buildMultiDocumentImportGraph,
  type MultiDocumentSavedSourceLoader,
  type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";
import {
  documentIdFromHost,
  savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import {
  buildMultiDocumentSemanticOccurrenceIndex,
  planMultiDocumentRename,
  queryMultiDocumentDefinition,
  queryMultiDocumentReferences,
  type MultiDocumentRenameDocumentProof,
  type MultiDocumentSemanticDocumentView
} from "@nuinuicad/nui-language/workspace";
import { moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";

const rootSource = (id: string, source: string, sourceRevision = 1): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost(id),
  normalizedSource: source,
  sourceRevision
});

const savedSource = (
  id: string,
  fingerprint: string,
  source: string
): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  normalizedSource: source,
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint)
});

const loaderFrom = (
  table: ReadonlyMap<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>
): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, relativePath) {
    const result = table.get(`${importerDocumentId}|${relativePath}`);
    if (!result) return { status: "failed", reason: "missing" };
    return "kind" in result
      ? { status: "loaded", snapshot: result }
      : result;
  }
});

const libraryText = [
  "nui 1",
  "export module Pocket() {",
  "}"
].join("\n");

const facadeText = [
  "nui 1",
  "import \"./library.nui\" as library",
  "export library::Pocket"
].join("\n");

const buildFixture = async () => {
  const librarySaved = savedSource("library", "sha256:library", libraryText);
  const facadeRoot = rootSource("facade", facadeText, 4);
  const facadeGraph = await buildMultiDocumentImportGraph({
    root: facadeRoot,
    loader: loaderFrom(new Map([
      [`${facadeRoot.documentId}|./library.nui`, librarySaved]
    ])),
    declarationContributors: [moduleDeclarationContributor]
  });
  const libraryRoot = rootSource("library", libraryText, 7);
  const savedLibraryNode = facadeGraph.nodes.get(librarySaved.documentId)!;
  const savedModuleIndex = savedLibraryNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "moduleDefinition");
  const savedModuleId = savedLibraryNode.artifact.statementIdByStatementIndex.get(savedModuleIndex)!;
  const libraryGraph = await buildMultiDocumentImportGraph({
    root: libraryRoot,
    loader: loaderFrom(new Map()),
    declarationContributors: [moduleDeclarationContributor],
    rootStatementIdByStatementIndex: new Map([[savedModuleIndex, savedModuleId]])
  });
  return {
    librarySaved,
    facadeRoot,
    facadeGraph,
    libraryRoot,
    libraryGraph,
    facadeIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: facadeGraph }),
    libraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryGraph })
  };
};

const sourceSlice = (
  source: string,
  range: { from: number; to: number }
) => source.slice(range.from, range.to);

const exactOccurrenceProof: MultiDocumentRenameDocumentProof = ({ source, occurrences, newName }) => ({
  status: "ok",
  edits: occurrences.map((occurrence) => ({
    from: occurrence.location.range.from,
    to: occurrence.location.range.to,
    expectedText: source.normalizedSource.slice(
      occurrence.location.range.from,
      occurrence.location.range.to
    ),
    newText: newName
  }))
});

const buildMarkerIdentityFixture = async () => {
  const librarySourceText = [
    "nui 1",
    "export module Marker() {",
    "}"
  ].join("\n");
  const mainSourceText = [
    "nui 1",
    'import "./library.nui" as lib',
    "export lib::Marker"
  ].join("\n");
  const librarySaved = savedSource("marker-library", "sha256:marker-library", librarySourceText);
  const mainRoot = rootSource("marker-main", mainSourceText, 1);
  const mainGraph = await buildMultiDocumentImportGraph({
    root: mainRoot,
    loader: loaderFrom(new Map([[`${mainRoot.documentId}|./library.nui`, librarySaved]])),
    declarationContributors: [moduleDeclarationContributor]
  });
  const savedNode = mainGraph.nodes.get(librarySaved.documentId)!;
  const savedIds = savedNode.artifact.authoredStatementIds ?? savedNode.artifact.statementIdByStatementIndex;
  const conflictingIds = new Map([...savedIds].map(([index, id]) => [index, `conflict:${id}`]));
  const libraryRoot = rootSource("marker-library", librarySourceText, 4);
  const buildLibraryRoot = (ids: ReadonlyMap<number, string>) => buildMultiDocumentImportGraph({
    root: libraryRoot,
    loader: loaderFrom(new Map()),
    declarationContributors: [moduleDeclarationContributor],
    rootStatementIdByStatementIndex: ids
  });
  const conflictingLibraryGraph = await buildLibraryRoot(conflictingIds);
  const matchingLibraryGraph = await buildLibraryRoot(savedIds);
  return {
    librarySourceText,
    mainSourceText,
    librarySaved,
    mainRoot,
    mainGraph,
    conflictingLibraryGraph,
    matchingLibraryGraph,
    mainIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: mainGraph }),
    conflictingLibraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: conflictingLibraryGraph }),
    matchingLibraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: matchingLibraryGraph })
  };
};

describe("multi-document language queries", () => {
  it("returns a document-qualified Definition target for a flattened re-export member", async () => {
    const fixture = await buildFixture();
    const referenceOffset = facadeText.lastIndexOf("Pocket") + 1;
    const result = queryMultiDocumentDefinition({
      index: fixture.facadeIndex,
      documentId: fixture.facadeRoot.documentId,
      position: referenceOffset
    });

    expect(result).not.toBeNull();
    expect(result!.target.source).toMatchObject({
      kind: "dependency-saved",
      documentId: fixture.librarySaved.documentId,
      savedSourceFingerprint: fixture.librarySaved.savedSourceFingerprint
    });
    expect(sourceSlice(libraryText, result!.target.range)).toBe("Pocket");
    expect(sourceSlice(facadeText, result!.reference.range)).toBe("Pocket");
  });

  it("maps Definition into an open dirty target only when that current view re-proves the same identity", async () => {
    const fixture = await buildFixture();
    const publicIdentity = fixture.facadeGraph.nodes
      .get(fixture.librarySaved.documentId)!
      .publicApi.publicEntriesByName.get("Pocket")!.identity;
    const dirtyText = [
      "nui 1",
      "",
      "export module Pocket() {",
      "}"
    ].join("\n");
    const dirtyLibrary = rootSource("library", dirtyText, 12);
    const dirtyNameFrom = dirtyText.indexOf("Pocket");
    const dirtyView: MultiDocumentSemanticDocumentView = {
      source: dirtyLibrary,
      valid: true,
      occurrences: [{
        kind: "declaration",
        identity: publicIdentity,
        range: { from: dirtyNameFrom, to: dirtyNameFrom + "Pocket".length }
      }]
    };
    const dirtyIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: fixture.facadeGraph,
      documentViews: [dirtyView]
    });
    const referenceOffset = facadeText.lastIndexOf("Pocket") + 1;
    const mapped = queryMultiDocumentDefinition({
      index: dirtyIndex,
      documentId: fixture.facadeRoot.documentId,
      position: referenceOffset
    });

    expect(mapped?.target.source).toMatchObject({
      kind: "root-current",
      documentId: dirtyLibrary.documentId,
      sourceRevision: dirtyLibrary.sourceRevision
    });
    expect(mapped?.target.range).toEqual({
      from: dirtyNameFrom,
      to: dirtyNameFrom + "Pocket".length
    });

    const unprovedIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: fixture.facadeGraph,
      documentViews: [{ source: dirtyLibrary, valid: true, occurrences: [] }]
    });
    expect(queryMultiDocumentDefinition({
      index: unprovedIndex,
      documentId: fixture.facadeRoot.documentId,
      position: referenceOffset
    })).toBeNull();
  });

  it("uses complete reverse discovery for public References and dedupes repeated candidate roots", async () => {
    const fixture = await buildFixture();
    const declarationOffset = libraryText.indexOf("Pocket") + 1;

    expect(queryMultiDocumentReferences({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: declarationOffset,
      reverseImporters: { status: "incomplete" }
    })).toBeNull();

    const result = queryMultiDocumentReferences({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: declarationOffset,
      reverseImporters: {
        status: "complete",
        indexes: [fixture.facadeIndex, fixture.facadeIndex]
      }
    });

    expect(result).not.toBeNull();
    expect(sourceSlice(libraryText, result!.declaration.range)).toBe("Pocket");
    expect(result!.references).toHaveLength(1);
    expect(result!.references[0]!.source.documentId).toBe(fixture.facadeRoot.documentId);
    expect(sourceSlice(facadeText, result!.references[0]!.range)).toBe("Pocket");
  });

  it("keeps import-alias Rename importer-local while still editing its re-export alias occurrence", async () => {
    const fixture = await buildFixture();
    const aliasDeclaration = facadeText.indexOf("library", facadeText.indexOf(" as "));
    const result = planMultiDocumentRename({
      index: fixture.facadeIndex,
      documentId: fixture.facadeRoot.documentId,
      position: aliasDeclaration + 1,
      newName: "lib",
      proveDocument: exactOccurrenceProof
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.documents).toHaveLength(1);
    expect(result.plan.documents[0]!.source.documentId).toBe(fixture.facadeRoot.documentId);
    expect(result.plan.documents[0]!.edits).toHaveLength(2);
    expect(result.plan.documents[0]!.edits.map((edit) => edit.expectedText)).toEqual([
      "library",
      "library"
    ]);
  });

  it("plans a public Rename across declaration and reverse importer as one all-or-nothing edit set", async () => {
    const fixture = await buildFixture();
    const declarationOffset = libraryText.indexOf("Pocket") + 1;
    const result = planMultiDocumentRename({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: declarationOffset,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.facadeIndex] },
      proveDocument: exactOccurrenceProof
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.documents).toHaveLength(2);
    expect(new Set(result.plan.documents.map((document) => document.source.documentId))).toEqual(
      new Set([fixture.libraryRoot.documentId, fixture.facadeRoot.documentId])
    );
    expect(result.plan.documents.flatMap((document) => document.edits).map((edit) => edit.expectedText)).toEqual([
      "Pocket",
      "Pocket"
    ]);
  });

  it("rejects the entire public Rename when any candidate document cannot prove safe edits", async () => {
    const fixture = await buildFixture();
    const declarationOffset = libraryText.indexOf("Pocket") + 1;
    const rejectingProof: MultiDocumentRenameDocumentProof = (input) =>
      input.source.documentId === fixture.facadeRoot.documentId
        ? { status: "rejected", reason: "candidate changed" }
        : exactOccurrenceProof(input);
    const result = planMultiDocumentRename({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: declarationOffset,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.facadeIndex] },
      proveDocument: rejectingProof
    });

    expect(result).toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
  });

  it.each([
    ["declaration", "forward"],
    ["declaration", "reverse"],
    ["usage", "forward"],
    ["usage", "reverse"]
  ] as const)(
    "rejects References with conflicting same-source identities from the %s origin (%s candidate order)",
    async (origin, candidateOrder) => {
      const fixture = await buildMarkerIdentityFixture();
      expect(fixture.mainGraph.valid).toBe(true);
      expect(fixture.conflictingLibraryGraph.valid).toBe(true);
      expect([...(
        fixture.conflictingLibraryGraph.nodes.get(fixture.librarySaved.documentId)!.artifact.statementIdByStatementIndex
      )]).not.toEqual([...(fixture.mainGraph.nodes.get(fixture.librarySaved.documentId)!.artifact.authoredStatementIds ??
        fixture.mainGraph.nodes.get(fixture.librarySaved.documentId)!.artifact.statementIdByStatementIndex)]);
      const declarationOffset = fixture.librarySourceText.indexOf("Marker") + 1;
      const usageOffset = fixture.mainSourceText.lastIndexOf("Marker") + 1;
      const index = origin === "declaration" ? fixture.conflictingLibraryIndex : fixture.mainIndex;
      const documentId = origin === "declaration" ? fixture.librarySaved.documentId : fixture.mainRoot.documentId;
      const position = origin === "declaration" ? declarationOffset : usageOffset;
      const candidates = origin === "declaration"
        ? [fixture.mainIndex, fixture.conflictingLibraryIndex]
        : [fixture.conflictingLibraryIndex, fixture.mainIndex];
      if (candidateOrder === "reverse") candidates.reverse();
      const result = queryMultiDocumentReferences({
        index,
        documentId,
        position,
        reverseImporters: { status: "complete", indexes: candidates }
      });

      expect(result).toBeNull();
    }
  );

  it.each([
    ["declaration", "forward"],
    ["declaration", "reverse"],
    ["usage", "forward"],
    ["usage", "reverse"]
  ] as const)(
    "rejects Rename before proof when authorities conflict from the %s origin (%s candidate order)",
    async (origin, candidateOrder) => {
      const fixture = await buildMarkerIdentityFixture();
      const proofCalls: string[] = [];
      const candidates = [fixture.mainIndex, fixture.conflictingLibraryIndex];
      if (candidateOrder === "reverse") candidates.reverse();
      const result = planMultiDocumentRename({
        index: origin === "declaration" ? fixture.conflictingLibraryIndex : fixture.mainIndex,
        documentId: origin === "declaration" ? fixture.librarySaved.documentId : fixture.mainRoot.documentId,
        position: origin === "declaration"
          ? fixture.librarySourceText.indexOf("Marker") + 1
          : fixture.mainSourceText.lastIndexOf("Marker") + 1,
        newName: "MarkerNew",
        reverseImporters: { status: "complete", indexes: candidates },
        proveDocument: (input) => {
          proofCalls.push(String(input.source.documentId));
          return exactOccurrenceProof(input);
        }
      });

      expect(result.status).toBe("rejected");
      expect(proofCalls).toEqual([]);
    }
  );

  it("keeps References and exact two-token Rename complete with matching identity authorities from both origins", async () => {
    const fixture = await buildMarkerIdentityFixture();
    const declarationOffset = fixture.librarySourceText.indexOf("Marker") + 1;
    const usageOffset = fixture.mainSourceText.lastIndexOf("Marker") + 1;
    const declarationReferences = queryMultiDocumentReferences({
      index: fixture.matchingLibraryIndex,
      documentId: fixture.librarySaved.documentId,
      position: declarationOffset,
      reverseImporters: { status: "complete", indexes: [fixture.mainIndex] }
    });
    const usageReferences = queryMultiDocumentReferences({
      index: fixture.mainIndex,
      documentId: fixture.mainRoot.documentId,
      position: usageOffset,
      reverseImporters: { status: "complete", indexes: [fixture.matchingLibraryIndex] }
    });
    expect(declarationReferences).not.toBeNull();
    expect(declarationReferences?.references).toHaveLength(1);
    expect(usageReferences).not.toBeNull();
    expect(usageReferences?.references).toHaveLength(1);

    const renamePlans = [] as Extract<ReturnType<typeof planMultiDocumentRename>, { status: "ok" }>["plan"][];
    for (const [index, documentId, position, reverse] of [
      [fixture.matchingLibraryIndex, fixture.librarySaved.documentId, declarationOffset, fixture.mainIndex],
      [fixture.mainIndex, fixture.mainRoot.documentId, usageOffset, fixture.matchingLibraryIndex]
    ] as const) {
      const result = planMultiDocumentRename({
        index,
        documentId,
        position,
        newName: "MarkerNew",
        reverseImporters: { status: "complete", indexes: [reverse] },
        proveDocument: exactOccurrenceProof
      });
      expect(result.status).toBe("ok");
      if (result.status !== "ok") continue;
      expect(result.plan.documents).toHaveLength(2);
      expect(result.plan.documents.flatMap((document) => document.edits.map((edit) => edit.expectedText)))
        .toEqual(["Marker", "Marker"]);
      renamePlans.push(result.plan);
    }

    const acceptedPlan = renamePlans[0]!;
    expect(acceptedPlan.documents.map((document) => [
      String(document.source.documentId),
      document.edits.map((edit) => [edit.expectedText, edit.newText])
    ])).toEqual([
      [String(fixture.librarySaved.documentId), [["Marker", "MarkerNew"]]],
      [String(fixture.mainRoot.documentId), [["Marker", "MarkerNew"]]]
    ]);
    const updatedLibraryText = applyPlannedEdits(fixture.librarySourceText, acceptedPlan.documents
      .find((document) => document.source.documentId === fixture.librarySaved.documentId)!.edits);
    const updatedMainText = applyPlannedEdits(fixture.mainSourceText, acceptedPlan.documents
      .find((document) => document.source.documentId === fixture.mainRoot.documentId)!.edits);
    expect(updatedLibraryText).toBe(fixture.librarySourceText.replace("Marker", "MarkerNew"));
    expect(updatedMainText).toBe(fixture.mainSourceText.replace("Marker", "MarkerNew"));

    const updatedLibrary = savedSource("marker-library", "sha256:marker-library-renamed", updatedLibraryText);
    const updatedMain = rootSource("marker-main", updatedMainText, 2);
    const updatedGraph = await buildMultiDocumentImportGraph({
      root: updatedMain,
      loader: loaderFrom(new Map([[`${updatedMain.documentId}|./library.nui`, updatedLibrary]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(updatedGraph.valid).toBe(true);
    expect(updatedGraph.diagnostics).toEqual([]);
    expect(updatedGraph.nodes.get(updatedLibrary.documentId)?.publicApi.publicEntriesByName.has("MarkerNew")).toBe(true);
  });
});

const applyPlannedEdits = (
  source: string,
  edits: readonly { from: number; to: number; expectedText: string; newText: string }[]
) => [...edits]
  .sort((left, right) => right.from - left.from || right.to - left.to)
  .reduce((current, edit) => {
    if (current.slice(edit.from, edit.to) !== edit.expectedText) throw new Error("rename plan did not match the fixture token");
    return current.slice(0, edit.from) + edit.newText + current.slice(edit.to);
  }, source);

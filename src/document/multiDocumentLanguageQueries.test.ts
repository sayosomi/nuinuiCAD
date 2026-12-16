import { describe, expect, it } from "vitest";
import {
  buildMultiDocumentImportGraph,
  SavedDocumentArtifactCache,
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
  queryMultiDocumentImportFileTarget,
  queryMultiDocumentImportFileReferences,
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
  const sharedSourceText = [
    "nui 1",
    "point Anchor = coordinate(x: 0, y: 0)",
    "point Guide = coordinate(x: 10, y: 0)"
  ].join("\n");
  const librarySourceText = [
    "nui 1",
    'import "./shared.nui" as shared',
    "export module Marker() {",
    "}"
  ].join("\n");
  const mainSourceText = [
    "nui 1",
    'import "./library.nui" as lib',
    "export lib::Marker"
  ].join("\n");
  const librarySaved = savedSource("marker-library", "sha256:marker-library", librarySourceText);
  const sharedSaved = savedSource("marker-shared", "sha256:marker-shared", sharedSourceText);
  const mainRoot = rootSource("marker-main", mainSourceText, 1);
  const mainGraph = await buildMultiDocumentImportGraph({
    root: mainRoot,
    loader: loaderFrom(new Map([
      [`${mainRoot.documentId}|./library.nui`, librarySaved],
      [`${librarySaved.documentId}|./shared.nui`, sharedSaved]
    ])),
    declarationContributors: [moduleDeclarationContributor]
  });
  const savedNode = mainGraph.nodes.get(librarySaved.documentId)!;
  const savedIds = savedNode.artifact.authoredStatementIds ?? savedNode.artifact.statementIdByStatementIndex;
  const conflictingIds = new Map([...savedIds].map(([index, id]) => [index, `conflict:${id}`]));
  const sharedSavedNode = mainGraph.nodes.get(sharedSaved.documentId)!;
  const sharedIds = sharedSavedNode.artifact.authoredStatementIds ?? sharedSavedNode.artifact.statementIdByStatementIndex;
  const conflictingSharedIds = new Map([...sharedIds].map(([index, id]) => [index, `conflict:${id}`]));
  const prefixedIds = (ids: ReadonlyMap<number, string>, prefix: string) =>
    new Map([...ids].map(([index, id]) => [index, `${prefix}:${id}`]));
  const libraryRoot = rootSource("marker-library", librarySourceText, 4);
  const buildLibraryRoot = (
    ids: ReadonlyMap<number, string>,
    sharedStatementIds: ReadonlyMap<number, string> = sharedIds
  ) => buildMultiDocumentImportGraph({
    root: libraryRoot,
    loader: loaderFrom(new Map([[`${libraryRoot.documentId}|./shared.nui`, sharedSaved]])),
    declarationContributors: [moduleDeclarationContributor],
    rootStatementIdByStatementIndex: ids,
    savedDependencyStatementIdsForDocument: (source) =>
      source.documentId === sharedSaved.documentId ? sharedStatementIds : undefined
  });
  const conflictingLibraryGraph = await buildLibraryRoot(conflictingIds);
  const matchingLibraryGraph = await buildLibraryRoot(savedIds);
  const conflictingSharedSavedLibraryGraph = await buildLibraryRoot(savedIds, conflictingSharedIds);
  const sharedRoot = rootSource("marker-shared", sharedSourceText, 5);
  const buildSharedRoot = (source: RootCurrentSourceSnapshot, ids: ReadonlyMap<number, string>) =>
    buildMultiDocumentImportGraph({
      root: source,
      loader: loaderFrom(new Map()),
      declarationContributors: [moduleDeclarationContributor],
      rootStatementIdByStatementIndex: ids
    });
  const conflictingSharedRootGraph = await buildSharedRoot(sharedRoot, conflictingSharedIds);
  const matchingSharedRootGraph = await buildSharedRoot(sharedRoot, sharedIds);
  const differentDocumentSharedGraph = await buildSharedRoot(
    rootSource("marker-shared-other", sharedSourceText, 6),
    prefixedIds(sharedIds, "other-document")
  );
  const changedSharedSourceText = `${sharedSourceText}\n// changed authored source`;
  const changedSharedSourceGraph = await buildSharedRoot(
    rootSource("marker-shared", changedSharedSourceText, 7),
    prefixedIds(sharedIds, "changed-source")
  );
  return {
    librarySourceText,
    mainSourceText,
    sharedSourceText,
    librarySaved,
    sharedSaved,
    mainRoot,
    mainGraph,
    conflictingLibraryGraph,
    matchingLibraryGraph,
    conflictingSharedSavedLibraryGraph,
    conflictingSharedRootGraph,
    matchingSharedRootGraph,
    differentDocumentSharedGraph,
    changedSharedSourceGraph,
    mainIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: mainGraph }),
    conflictingLibraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: conflictingLibraryGraph }),
    matchingLibraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: matchingLibraryGraph }),
    conflictingSharedSavedLibraryIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: conflictingSharedSavedLibraryGraph }),
    conflictingSharedRootIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: conflictingSharedRootGraph }),
    matchingSharedRootIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: matchingSharedRootGraph }),
    differentDocumentSharedIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: differentDocumentSharedGraph }),
    changedSharedSourceIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: changedSharedSourceGraph })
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

  it("#2141 prioritizes inside hits before shortest range and refuses equal-priority identity ties", async () => {
    const { facadeIndex, facadeRoot, librarySaved } = await buildFixture();
    const from = facadeText.lastIndexOf("Pocket");
    const position = from + 2;
    const inside = facadeIndex.occurrences.find(occurrence =>
      occurrence.kind === "reference" && occurrence.location.source.documentId === facadeRoot.documentId &&
      occurrence.location.range.from === from
    )!;
    expect(inside.location.range).toEqual({ from, to: from + "Pocket".length });
    const declarations = facadeIndex.occurrences.filter(occurrence => occurrence.kind === "declaration");
    const declaration = declarations.find(occurrence => occurrence.location.source.documentId === librarySaved.documentId)!;
    // A second source-backed identity with a separate declaration, in the same
    // graph, makes selecting the wrong hit observably different from refusal.
    const competingIdentity = { ...declaration.identity, localIdentity: "caret-competitor" };
    const competingDeclaration = {
      ...declaration,
      identity: competingIdentity,
      location: { ...declaration.location, range: { from: 0, to: 3 } }
    };
    const terminal = {
      ...inside, identity: competingIdentity,
      location: { ...inside.location, range: { from, to: position } }
    };
    const tied = { ...terminal, location: inside.location };
    const query = (...references: typeof inside[]) => queryMultiDocumentDefinition({
      index: { ...facadeIndex, occurrences: [...declarations, competingDeclaration, ...references] },
      documentId: facadeRoot.documentId,
      position
    });

    expect(query(terminal)?.target).toEqual(competingDeclaration.location);
    expect(query(terminal, inside)?.target).toEqual(declaration.location);
    expect(query(inside, terminal)?.target).toEqual(declaration.location);
    expect(query(tied)?.target).toEqual(competingDeclaration.location);
    expect(query(inside, tied)).toBeNull();
    expect(query(tied, inside)).toBeNull();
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
      loader: loaderFrom(new Map([
        [`${updatedMain.documentId}|./library.nui`, updatedLibrary],
        [`${updatedLibrary.documentId}|./shared.nui`, fixture.sharedSaved]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(updatedGraph.valid).toBe(true);
    expect(updatedGraph.diagnostics).toEqual([]);
    expect(updatedGraph.nodes.get(updatedLibrary.documentId)?.publicApi.publicEntriesByName.has("MarkerNew")).toBe(true);
  });

  it("preserves References and exact Rename for matching root-current and dependency-saved shared identities", async () => {
    const fixture = await buildMarkerIdentityFixture();
    const savedSharedIds = fixture.mainGraph.nodes.get(fixture.sharedSaved.documentId)!.artifact.authoredStatementIds ??
      fixture.mainGraph.nodes.get(fixture.sharedSaved.documentId)!.artifact.statementIdByStatementIndex;
    const currentSharedIds = fixture.matchingSharedRootGraph.nodes.get(fixture.sharedSaved.documentId)!.artifact.authoredStatementIds ??
      fixture.matchingSharedRootGraph.nodes.get(fixture.sharedSaved.documentId)!.artifact.statementIdByStatementIndex;
    expect([...savedSharedIds]).toEqual([...currentSharedIds]);

    const usageOffset = fixture.mainSourceText.lastIndexOf("Marker") + 1;
    const references = queryMultiDocumentReferences({
      index: fixture.mainIndex,
      documentId: fixture.mainRoot.documentId,
      position: usageOffset,
      reverseImporters: { status: "complete", indexes: [fixture.matchingSharedRootIndex] }
    });
    const rename = planMultiDocumentRename({
      index: fixture.mainIndex,
      documentId: fixture.mainRoot.documentId,
      position: usageOffset,
      newName: "MarkerNew",
      reverseImporters: { status: "complete", indexes: [fixture.matchingSharedRootIndex] },
      proveDocument: exactOccurrenceProof
    });

    expect(references).not.toBeNull();
    expect(references?.references).toHaveLength(1);
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") return;
    expect(rename.plan.documents).toHaveLength(2);
    expect(rename.plan.documents.flatMap((document) => document.edits.map((edit) => [edit.expectedText, edit.newText])))
      .toEqual([["Marker", "MarkerNew"], ["Marker", "MarkerNew"]]);
  });

  it.each([
    ["saved owners with the same fingerprint", "saved-saved", "declaration", "forward"],
    ["saved owners with the same fingerprint", "saved-saved", "declaration", "reverse"],
    ["saved owners with the same fingerprint", "saved-saved", "usage", "forward"],
    ["saved owners with the same fingerprint", "saved-saved", "usage", "reverse"],
    ["root-current and dependency-saved owners", "root-saved", "declaration", "forward"],
    ["root-current and dependency-saved owners", "root-saved", "declaration", "reverse"],
    ["root-current and dependency-saved owners", "root-saved", "usage", "forward"],
    ["root-current and dependency-saved owners", "root-saved", "usage", "reverse"]
  ] as const)(
    "rejects References and Rename before proof when an unrelated shared dependency conflicts between %s (%s order, %s origin)",
    async (ownerRelation, ownerKind, origin, candidateOrder) => {
      const fixture = await buildMarkerIdentityFixture();
      const sharedArtifact = (graph: typeof fixture.mainGraph) => graph.nodes.get(fixture.sharedSaved.documentId)!.artifact;
      const mainSharedArtifact = sharedArtifact(fixture.mainGraph);
      const conflictingIndex = ownerKind === "saved-saved"
        ? fixture.conflictingSharedSavedLibraryIndex
        : fixture.conflictingSharedRootIndex;
      const conflictingGraph = ownerKind === "saved-saved"
        ? fixture.conflictingSharedSavedLibraryGraph
        : fixture.conflictingSharedRootGraph;
      const conflictingSharedArtifact = conflictingGraph.nodes.get(fixture.sharedSaved.documentId)!.artifact;
      const selectedLibraryArtifact = fixture.matchingLibraryGraph.nodes.get(fixture.librarySaved.documentId)!.artifact;
      const mainLibraryArtifact = fixture.mainGraph.nodes.get(fixture.librarySaved.documentId)!.artifact;

      expect(fixture.mainGraph.valid).toBe(true);
      expect(conflictingGraph.valid).toBe(true);
      expect([...(
        selectedLibraryArtifact.authoredStatementIds ?? selectedLibraryArtifact.statementIdByStatementIndex
      )]).toEqual([...(mainLibraryArtifact.authoredStatementIds ?? mainLibraryArtifact.statementIdByStatementIndex)]);
      expect(mainSharedArtifact.source.documentId).toBe(fixture.sharedSaved.documentId);
      expect(mainSharedArtifact.source.normalizedSource).toBe(fixture.sharedSourceText);
      expect(conflictingSharedArtifact.source.documentId).toBe(fixture.sharedSaved.documentId);
      expect(conflictingSharedArtifact.source.normalizedSource).toBe(fixture.sharedSourceText);
      expect([...(
        mainSharedArtifact.authoredStatementIds ?? mainSharedArtifact.statementIdByStatementIndex
      )]).not.toEqual([...(conflictingSharedArtifact.authoredStatementIds ??
        conflictingSharedArtifact.statementIdByStatementIndex)]);
      if (ownerKind === "saved-saved") {
        expect(mainSharedArtifact.source.kind).toBe("dependency-saved");
        expect(conflictingSharedArtifact.source.kind).toBe("dependency-saved");
        if (mainSharedArtifact.source.kind === "dependency-saved" &&
          conflictingSharedArtifact.source.kind === "dependency-saved") {
          expect(mainSharedArtifact.source.savedSourceFingerprint)
            .toBe(conflictingSharedArtifact.source.savedSourceFingerprint);
        }
      } else {
        expect(mainSharedArtifact.source.kind).toBe("dependency-saved");
        expect(conflictingSharedArtifact.source.kind).toBe("root-current");
      }

      const selectedIndex = origin === "declaration" ? fixture.matchingLibraryIndex : fixture.mainIndex;
      const selectedDocumentId = origin === "declaration" ? fixture.librarySaved.documentId : fixture.mainRoot.documentId;
      const selectedPosition = origin === "declaration"
        ? fixture.librarySourceText.indexOf("Marker") + 1
        : fixture.mainSourceText.lastIndexOf("Marker") + 1;
      const candidates = origin === "declaration"
        ? [fixture.mainIndex, conflictingIndex]
        : [fixture.matchingLibraryIndex, conflictingIndex];
      if (candidateOrder === "reverse") candidates.reverse();

      const references = queryMultiDocumentReferences({
        index: selectedIndex,
        documentId: selectedDocumentId,
        position: selectedPosition,
        reverseImporters: { status: "complete", indexes: candidates }
      });
      const proofCalls: string[] = [];
      const rename = planMultiDocumentRename({
        index: selectedIndex,
        documentId: selectedDocumentId,
        position: selectedPosition,
        newName: "MarkerNew",
        reverseImporters: { status: "complete", indexes: candidates },
        proveDocument: (input) => {
          proofCalls.push(String(input.source.documentId));
          return exactOccurrenceProof(input);
        }
      });

      expect.soft(references, ownerRelation).toBeNull();
      expect.soft(rename.status, ownerRelation).toBe("rejected");
      expect.soft(proofCalls, ownerRelation).toEqual([]);
    }
  );

  it.each([
    ["a different canonical document", "different-document"],
    ["a different normalized source", "different-source"]
  ] as const)("preserves complete References and exact Rename across %s", async (_control, controlKind) => {
    const fixture = await buildMarkerIdentityFixture();
    const controlIndex = controlKind === "different-document"
      ? fixture.differentDocumentSharedIndex
      : fixture.changedSharedSourceIndex;
    const usageOffset = fixture.mainSourceText.lastIndexOf("Marker") + 1;
    const references = queryMultiDocumentReferences({
      index: fixture.mainIndex,
      documentId: fixture.mainRoot.documentId,
      position: usageOffset,
      reverseImporters: { status: "complete", indexes: [controlIndex] }
    });
    const proofCalls: string[] = [];
    const rename = planMultiDocumentRename({
      index: fixture.mainIndex,
      documentId: fixture.mainRoot.documentId,
      position: usageOffset,
      newName: "MarkerNew",
      reverseImporters: { status: "complete", indexes: [controlIndex] },
      proveDocument: (input) => {
        proofCalls.push(String(input.source.documentId));
        return exactOccurrenceProof(input);
      }
    });

    expect(fixture.mainGraph.valid).toBe(true);
    expect(controlIndex.valid).toBe(true);
    expect(references).not.toBeNull();
    expect(references?.references).toHaveLength(1);
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") return;
    expect(rename.plan.documents).toHaveLength(2);
    expect(rename.plan.documents.flatMap((document) => document.edits.map((edit) => [edit.expectedText, edit.newText])))
      .toEqual([["Marker", "MarkerNew"], ["Marker", "MarkerNew"]]);
    expect(proofCalls).toHaveLength(2);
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

describe("#2131 import file targets", () => {
  const aText = 'nui 1\nimport "./lib/notch.nui" as lib';
  const bText = 'nui 1\nimport "../lib/notch.nui" as other';
  const cText = 'nui 1\nimport "./notch.nui" as other';
  const library = savedSource("fixture/library", "library-v1", libraryText);
  const unrelated = savedSource("fixture/other/library", "same-content", libraryText);
  const a = "fixture/a", b = "fixture/sub/b", c = "fixture/other/c";
  const cache = new SavedDocumentArtifactCache();
  const load = loaderFrom(new Map([
    [`${a}|./lib/notch.nui`, library],
    [`${b}|../lib/notch.nui`, library],
    [`${c}|./notch.nui`, unrelated]
  ]));
  const indexFor = async (
    id: string, text: string, revision = 1, loader = load,
    savedDependencyStatementIdsForDocument?: (source: DependencySavedSourceSnapshot) => ReadonlyMap<number, string> | undefined
  ) =>
    buildMultiDocumentSemanticOccurrenceIndex({ graph: await buildMultiDocumentImportGraph({
      root: rootSource(id, text, revision),
      cache, loader, savedDependencyStatementIdsForDocument,
      declarationContributors: [moduleDeclarationContributor]
    }) });
  const originA = { from: 13, to: 30 };
  const locate = (index: Awaited<ReturnType<typeof indexFor>>, position: number, pathOnly = false) =>
    queryMultiDocumentImportFileTarget({ index, documentId: documentIdFromHost(a), position, pathOnly });

  it("uses the exact quoted path and declaration spans, including terminal caret positions", async () => {
    const index = await indexFor(a, aText);
    const alias = aText.lastIndexOf("lib");
    for (const position of [originA.from, originA.from + 4, originA.to]) {
      expect(locate(index, position)).toMatchObject({
        kind: "resolved", token: "path", origin: { range: originA }, target: library
      });
    }
    for (const position of [alias, alias + 1, alias + 3]) {
      expect(locate(index, position)).toMatchObject({
        kind: "resolved", token: "alias", origin: { range: { from: alias, to: alias + 3 } }, target: library
      });
      expect(locate(index, position, true)).toEqual({ kind: "not-import-token" });
    }
    expect(locate(index, 7)).toEqual({ kind: "not-import-token" });
    expect(locate(await indexFor(a, aText, 1, loaderFrom(new Map())), originA.from)).toEqual({ kind: "unavailable" });
    const dirtyTarget = rootSource(String(library.documentId), libraryText + "\n// not saved", 2);
    const withDirty = { ...index, sourceByDocument: new Map(index.sourceByDocument).set(library.documentId, dirtyTarget) };
    expect(locate(withDirty, originA.from)).toEqual({ kind: "unavailable" });
    const id = documentIdFromHost(a);
    const node = index.graph.nodes.get(id)!;
    const ambiguous = {
      ...index, graph: { ...index.graph, nodes: new Map(index.graph.nodes).set(id, { ...node, imports: [...node.imports, ...node.imports] }) }
    };
    expect(locate(ambiguous, originA.from)).toEqual({ kind: "unavailable" });
  });

  it("returns each direct path range when two local aliases import the same file", async () => {
    const secondLine = 'import "./lib/notch.nui" as another';
    const duplicate = await indexFor(a, `${aText}\n${secondLine}`);
    const locations = queryMultiDocumentImportFileReferences({
      index: duplicate, documentId: documentIdFromHost(a), position: originA.from,
      reverseImporters: { status: "complete", indexes: [duplicate] }
    });
    expect(locations?.map(location => location.range)).toEqual([
      originA, { from: aText.length + 8, to: aText.length + 25 }
    ]);
  });

  it("deduplicates direct file edges and uses the exact preferred current importer, with no saved resurrection", async () => {
    const aIndex = await indexFor(a, aText);
    const bIndex = await indexFor(b, bText);
    const cIndex = await indexFor(c, cText);
    // A transitive importer sees B's saved graph; file mode has to prefer B's actual live artifact.
    const savedB = savedSource(b, "b-original", bText);
    const d = "fixture/d";
    const bArtifact = bIndex.graph.nodes.get(savedB.documentId)!.artifact;
    const dIndex = await indexFor(d, 'nui 1\nimport "./sub/b.nui" as transitive', 1, loaderFrom(new Map([
      [`${d}|./sub/b.nui`, savedB], [`${b}|../lib/notch.nui`, library]
    ])), source => source.documentId === savedB.documentId ? bArtifact.statementIdByStatementIndex : undefined);
    const selected = { index: aIndex, documentId: documentIdFromHost(a), position: originA.from };
    const query = (indexes: typeof aIndex[]) => queryMultiDocumentImportFileReferences({
      ...selected, reverseImporters: { status: "complete", indexes }
    });
    const bPath = { from: 13, to: 31 };
    expect(query([dIndex, bIndex, cIndex, bIndex])?.map(row => [String(row.source.documentId), row.range])).toEqual([
      [a, originA], [b, bPath]
    ]);
    const shift = "// shifted\n";
    const shifted = await indexFor(b, shift + bText, 2);
    expect(query([dIndex, shifted, cIndex])?.map(row => [String(row.source.documentId), row.range])).toEqual([
      [a, originA], [b, { from: bPath.from + shift.length, to: bPath.to + shift.length }]
    ]);
    const removed = await indexFor(b, "nui 1\n// removed", 3);
    expect(query([dIndex, removed, cIndex])?.map(row => String(row.source.documentId))).toEqual([a]);
    const sourceOnly = { ...dIndex, sourceByDocument: new Map(dIndex.sourceByDocument).set(
      documentIdFromHost(b), rootSource(b, "nui 1\n// changed without current graph", 4)
    ) };
    expect(query([sourceOnly, cIndex])).toBeNull();
    expect(queryMultiDocumentImportFileReferences({ ...selected, reverseImporters: { status: "incomplete" } })).toBeNull();
  });
});

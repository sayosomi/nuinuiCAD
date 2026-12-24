import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslReferenceToken, planDslRenameEditsResult, queryDslFormatting } from "@nuinuicad/nui-language";
import { resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentSource,
  buildMultiDocumentImportGraph,
  createGraphExternalNamespaceResolver,
  MultiDocumentGraphCoordinator,
  SavedDocumentArtifactCache,
  type MultiDocumentImportGraph,
  type MultiDocumentDeclarationContributor,
  type MultiDocumentSavedSourceLoader,
  type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";
import type { ModuleDocumentationMetadata } from "@nuinuicad/nui-language";
import {
  documentIdFromHost,
  savedSourceFingerprintFromHost,
  type DocumentId,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";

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

describe("multi-document import graph", () => {
  it("keeps one first identity authority per exact document source and releases it with its owners", () => {
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const source = rootSource("identity-owner", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    const otherDocument = rootSource("identity-other", source.normalizedSource);
    const changedSource = rootSource("identity-owner", `${source.normalizedSource}\npoint B = coordinate(x: 1, y: 0)`);
    const firstMap = new Map([[0, "first-version"]]);
    const laterMap = new Map([[0, "later-version"]]);
    const otherMap = new Map([[0, "other-document"]]);
    const changedMap = new Map([[0, "changed-source"]]);

    const first = cache.retainRootIdentityAuthority(source, firstMap);
    const sameSource = cache.retainRootIdentityAuthority(source, laterMap);
    const other = cache.retainRootIdentityAuthority(otherDocument, otherMap);
    const changed = cache.retainRootIdentityAuthority(changedSource, changedMap);
    expect(first.statementIds).toBe(firstMap);
    expect(sameSource.statementIds).toBe(firstMap);
    expect(cache.authoredStatementIdsForExactSource(source.documentId, source.normalizedSource)).toBe(firstMap);
    expect(cache.authoredStatementIdsForExactSource(otherDocument.documentId, otherDocument.normalizedSource)).toBe(otherMap);
    expect(cache.authoredStatementIdsForExactSource(changedSource.documentId, changedSource.normalizedSource)).toBe(changedMap);

    first.release();
    expect(cache.authoredStatementIdsForExactSource(source.documentId, source.normalizedSource)).toBe(firstMap);
    sameSource.release();
    expect(cache.authoredStatementIdsForExactSource(source.documentId, source.normalizedSource)).toBeUndefined();
    expect(cache.authoredStatementIdsForExactSource(otherDocument.documentId, otherDocument.normalizedSource)).toBe(otherMap);
    other.release();
    changed.release();
    expect(cache.authoredStatementIdsForExactSource(otherDocument.documentId, otherDocument.normalizedSource)).toBeUndefined();
    expect(cache.authoredStatementIdsForExactSource(changedSource.documentId, changedSource.normalizedSource)).toBeUndefined();
  });

  it("shares normalized-source identity without substituting exact saved-fingerprint freshness", async () => {
    const mainText = 'nui 1\nimport "./library.nui" as lib';
    const libraryText = "nui 1\nexport module Pocket() {\n}";
    const changedLibraryText = `${libraryText}\n// changed saved bytes`;
    const main = rootSource("freshness-main", mainText, 1);
    const firstSaved = savedSource("freshness-library", "sha256:first", libraryText);
    const secondSavedSameSource = savedSource("freshness-library", "sha256:second", libraryText);
    const changedSaved = savedSource("freshness-library", "sha256:third", changedLibraryText);
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const build = (snapshot: DependencySavedSourceSnapshot, revision: number) => buildMultiDocumentImportGraph({
      root: rootSource("freshness-main", mainText, revision),
      cache,
      stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${main.documentId}|./library.nui`, snapshot]])),
      declarationContributors: [moduleDeclarationContributor]
    });

    const first = await build(firstSaved, 1);
    const sameSourceNewFingerprint = await build(secondSavedSameSource, 2);
    const changedSource = await build(changedSaved, 3);
    const firstArtifact = first.nodes.get(firstSaved.documentId)!.artifact;
    const secondArtifact = sameSourceNewFingerprint.nodes.get(secondSavedSameSource.documentId)!.artifact;
    const changedArtifact = changedSource.nodes.get(changedSaved.documentId)!.artifact;

    expect(firstArtifact).not.toBe(secondArtifact);
    expect(firstArtifact.source).toMatchObject({ savedSourceFingerprint: firstSaved.savedSourceFingerprint });
    expect(secondArtifact.source).toMatchObject({ savedSourceFingerprint: secondSavedSameSource.savedSourceFingerprint });
    expect(changedArtifact.source).toMatchObject({ savedSourceFingerprint: changedSaved.savedSourceFingerprint });
    expect([...(
      firstArtifact.authoredStatementIds ?? firstArtifact.statementIdByStatementIndex
    )]).toEqual([...(secondArtifact.authoredStatementIds ?? secondArtifact.statementIdByStatementIndex)]);
    expect([...(
      secondArtifact.authoredStatementIds ?? secondArtifact.statementIdByStatementIndex
    )]).not.toEqual([...(changedArtifact.authoredStatementIds ?? changedArtifact.statementIdByStatementIndex)]);
    expect(cache.get(firstSaved.documentId, firstSaved.savedSourceFingerprint, true)).toBe(firstArtifact);
    expect(cache.get(secondSavedSameSource.documentId, secondSavedSameSource.savedSourceFingerprint, true)).toBe(secondArtifact);
    expect(cache.get(firstSaved.documentId, firstSaved.savedSourceFingerprint)).toBe(firstArtifact);
    expect(cache.get(changedSaved.documentId, changedSaved.savedSourceFingerprint, true)).toBe(changedArtifact);
  });

  it("shares the preseeded saved artifact and exact root identity across omitted and explicit staging arguments", async () => {
    const root = rootSource("single-cache-root", 'nui 1\nimport "./library.nui" as lib');
    const saved = savedSource("single-cache-library", "sha256:seed", "nui 1\nexport module Marker() {\n}");
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const rootIndex = analyzeMultiDocumentSource(root).parsed.statements.findIndex(statement => statement.kind === "import");
    const savedIndex = analyzeMultiDocumentSource(saved).parsed.statements.findIndex(statement => statement.kind === "moduleDefinition");
    expect(rootIndex).toBeGreaterThanOrEqual(0);
    expect(savedIndex).toBeGreaterThanOrEqual(0);
    const suppliedRoot = new Map([[rootIndex, "seed-root-import"]]);
    const suppliedSaved = new Map([[savedIndex, "seed-library-module"]]);
    const rootLease = cache.retainRootIdentityAuthority(root, suppliedRoot);
    const savedArtifact = analyzeMultiDocumentSource(saved, {
      statementIdByStatementIndex: suppliedSaved, declarationContributors: [moduleDeclarationContributor]
    });
    cache.set(savedArtifact);
    expect(cache.get(saved.documentId, saved.savedSourceFingerprint, true)).toBe(savedArtifact);

    const coordinator = new MultiDocumentGraphCoordinator<ModuleDocumentationMetadata>();
    const result = await coordinator.rebuild({
      root, cache, stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, saved]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(result.status).toBe("current");
    if (result.status !== "current") throw new Error("Expected the current root graph");
    const { graph } = result;
    expect(graph.valid).toBe(true);
    const rootArtifact = graph.nodes.get(root.documentId)!.artifact;
    expect((rootArtifact.authoredStatementIds ?? rootArtifact.statementIdByStatementIndex).get(rootIndex)).toBe("seed-root-import");
    expect(graph.nodes.get(saved.documentId)?.artifact).toBe(savedArtifact);
    expect(cache.authoredStatementIdsForExactSource(saved.documentId, saved.normalizedSource)?.get(savedIndex)).toBe("seed-library-module");
    expect(coordinator.invalidateSavedDependency(saved.documentId)).toEqual([root.documentId]);
    expect(coordinator.graphForRoot(root.documentId)).toBeUndefined();
    expect(cache.authoredStatementIdsForExactSource(root.documentId, root.normalizedSource, true)).toBe(suppliedRoot);
    expect(cache.authoredStatementIdsForExactSource(saved.documentId, saved.normalizedSource, true)?.get(savedIndex)).toBe("seed-library-module");
    rootLease.release();
    expect(cache.authoredStatementIdsForExactSource(root.documentId, root.normalizedSource, true)).toBeUndefined();
  });

  it("releases an unowned root authority after a dependency build fails", async () => {
    const root = rootSource("failed-root-authority", 'nui 1\nimport "./missing.nui" as missing');
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const graph = await buildMultiDocumentImportGraph({
      root,
      cache,
      loader: loaderFrom(new Map()),
      declarationContributors: [moduleDeclarationContributor]
    });

    expect(graph.valid).toBe(false);
    expect(cache.authoredStatementIdsForExactSource(root.documentId, root.normalizedSource)).toBeUndefined();
  });

  it("preserves authored example IDs through saved and formal-output projections", async () => {
    const libraryText = [
      "nui 1",
      "export module Marker() {",
      "}",
      "example {",
      "  instance Sample = Marker()",
      "}",
      "point Hem = coordinate(x: 10, y: 0)"
    ].join("\n");
    const mainText = ["nui 1", 'import "./library.nui" as lib', "export lib::Marker"].join("\n");
    const librarySaved = savedSource("projection-library", "sha256:projection-library", libraryText);
    const main = rootSource("projection-main", mainText, 1);
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const importer = await buildMultiDocumentImportGraph({
      root: main,
      cache,
      loader: loaderFrom(new Map([[`${main.documentId}|./library.nui`, librarySaved]])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const savedNode = importer.nodes.get(librarySaved.documentId)!;
    const savedAuthoredIds = savedNode.artifact.authoredStatementIds!;
    const authoredRoot = await buildMultiDocumentImportGraph({
      root: rootSource("projection-library", libraryText, 2),
      cache,
      loader: loaderFrom(new Map()),
      declarationContributors: [moduleDeclarationContributor]
    });
    const authoredNode = authoredRoot.nodes.get(librarySaved.documentId)!;
    const authoredIds = authoredNode.artifact.statementIdByStatementIndex;
    const formalRoot = await buildMultiDocumentImportGraph({
      root: rootSource("projection-library", libraryText, 3),
      rootPurpose: "formal-output",
      cache,
      loader: loaderFrom(new Map()),
      declarationContributors: [moduleDeclarationContributor],
      rootStatementIdByStatementIndex: authoredIds
    });
    const formalArtifact = formalRoot.nodes.get(librarySaved.documentId)!.artifact;
    const markerIndex = authoredNode.artifact.parsed.statements.findIndex((statement) => statement.name === "Marker");
    const hemIndex = authoredNode.artifact.parsed.statements.findIndex((statement) => statement.name === "Hem");
    const sampleIndex = authoredNode.artifact.parsed.statements.findIndex((statement) => statement.name === "Sample");
    const formalMarkerIndex = formalArtifact.parsed.statements.findIndex((statement) => statement.name === "Marker");
    const formalHemIndex = formalArtifact.parsed.statements.findIndex((statement) => statement.name === "Hem");

    expect(importer.valid).toBe(true);
    expect(authoredRoot.valid).toBe(true);
    expect(formalRoot.valid).toBe(true);
    expect(formalRoot.rootPurpose).toBe("formal-output");
    expect(authoredRoot.rootPurpose).toBeUndefined();
    expect(importer.rootPurpose).toBeUndefined();
    expect(sampleIndex).toBeGreaterThanOrEqual(0);
    expect(savedAuthoredIds.has(sampleIndex)).toBe(true);
    expect(formalArtifact.parsed.statements.some((statement) => statement.kind === "example")).toBe(false);
    expect([...savedAuthoredIds]).toEqual([...authoredIds]);
    expect([...formalArtifact.authoredStatementIds!]).toEqual([...authoredIds]);
    expect(formalMarkerIndex).toBeGreaterThanOrEqual(0);
    expect(formalHemIndex).toBeGreaterThanOrEqual(0);
    expect(formalArtifact.statementIdByStatementIndex.get(formalMarkerIndex)).toBe(authoredIds.get(markerIndex));
    expect(formalArtifact.statementIdByStatementIndex.get(formalHemIndex)).toBe(authoredIds.get(hemIndex));
  });

  it.each(["file", "module", "example"] as const)("keeps formal graph authority distinct from authoring drafts for %s numeric parameters", async owner => {
    const receiver = ["point A = coordinate(x:0,y:0)", "point B = coordinate(x:3,y:4)",
      "point Out = coordinate(x:distance(A,<?>),y:2)"];
    const text = ["nui 1", "point Keep = coordinate(x:9,y:8)",
      ...(owner === "module" ? ["module Shape() {", ...receiver, "}", "instance Sample = Shape()"] :
        owner === "example" ? ["example {", ...receiver, "}"] : receiver), ""].join("\n");
    const root = rootSource("formal-parameter", text);
    const compile = async (rootPurpose: "authoring" | "formal-output") => {
      const graph = await buildMultiDocumentImportGraph({ root, rootPurpose, loader: loaderFrom(new Map()),
        declarationContributors: [moduleDeclarationContributor] });
      const node = graph.nodes.get(graph.rootDocumentId)!;
      // No sourcePurpose override: the graph's canonical purpose governs this compiler entry.
      return compileDslDocument(text, {
        preparsed: node.artifact.parsed, assignedStatementIds: node.artifact.statementIdByStatementIndex,
        sourceRevision: root.sourceRevision, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
    };
    expect((await compile("authoring")).unassignedReferenceDraft?.parameterMeasurementSource).toBeDefined();
    const formal = await compile("formal-output");
    expect(formal.unassignedReferenceDraft).toBeUndefined();
    if (owner === "example") {
      expect(formal.document?.elements.map(element => element.name)).toEqual(["Keep"]);
    } else {
      expect(formal.document).toBeNull();
      expect(formal.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    }
  });

  it("keeps retained saved identities aligned with a reopened root while preserving exact-cache reuse", async () => {
    const libraryText = [
      "nui 1",
      "",
      "export module Marker(base: point) {",
      "  point Tip = offset(from: base, dx: 10, dy: 0)",
      "  export { Tip: Tip }",
      "}"
    ].join("\n");
    const mainText = [
      "nui 1",
      'import "./library.nui" as lib',
      "",
      "point A = coordinate(x: 0, y: 0)",
      "instance B = lib::Marker(base: A)",
      "point C = offset(from: B.Tip, dx: 0, dy: 10)"
    ].join("\n");
    const librarySaved = savedSource("identity-library", "sha256:identity-library", libraryText);
    const libraryRoot = rootSource("identity-library", libraryText, 7);
    const mainRoot = rootSource("identity-main", mainText, 1);
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const liveGraphs = new Map<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>();
    const idsForExactSource = (source: DependencySavedSourceSnapshot) => {
      for (const graph of liveGraphs.values()) {
        const node = graph.nodes.get(source.documentId);
        if (node?.artifact.source.normalizedSource === source.normalizedSource) {
          return node.artifact.authoredStatementIds ?? node.artifact.statementIdByStatementIndex;
        }
      }
      return undefined;
    };
    const build = (
      root: RootCurrentSourceSnapshot,
      selectedCache: SavedDocumentArtifactCache<ModuleDocumentationMetadata>,
      rootIds?: ReadonlyMap<number, string>
    ) => buildMultiDocumentImportGraph({
      root,
      cache: selectedCache,
      stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./library.nui`, librarySaved]
      ])),
      declarationContributors: [moduleDeclarationContributor],
      savedDependencyStatementIdsForDocument: idsForExactSource,
      ...(rootIds ? { rootStatementIdByStatementIndex: rootIds } : {})
    });
    const authoredIds = (graph: MultiDocumentImportGraph<ModuleDocumentationMetadata>, documentId: DocumentId) => {
      const artifact = graph.nodes.get(documentId)!.artifact;
      return artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex;
    };
    const statementId = (
      graph: MultiDocumentImportGraph<ModuleDocumentationMetadata>,
      documentId: DocumentId,
      name: string
    ) => {
      const artifact = graph.nodes.get(documentId)!.artifact;
      const index = artifact.parsed.statements.findIndex((statement) => statement.name === name);
      expect(index).toBeGreaterThanOrEqual(0);
      return (artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex).get(index);
    };

    const firstMain = await build(mainRoot, cache);
    liveGraphs.set("main", firstMain);
    const firstSavedArtifact = firstMain.nodes.get(librarySaved.documentId)!.artifact;
    expect(firstMain.valid).toBe(true);
    expect(firstMain.nodes.get(librarySaved.documentId)!.valid).toBe(true);

    // Closing the only importer retires its live root graph but leaves the exact saved cache entry.
    liveGraphs.delete("main");
    const openedLibrary = await build(libraryRoot, cache);
    liveGraphs.set("library", openedLibrary);
    expect(openedLibrary.valid).toBe(true);

    const reopenedMain = await build(rootSource("identity-main", mainText, 2), cache);
    const reopenedSavedArtifact = reopenedMain.nodes.get(librarySaved.documentId)!.artifact;
    expect(reopenedMain.valid).toBe(true);
    expect(reopenedMain.nodes.get(librarySaved.documentId)!.valid).toBe(true);
    expect(reopenedSavedArtifact).toBe(firstSavedArtifact);
    expect(cache.get(librarySaved.documentId, librarySaved.savedSourceFingerprint, true)).toBe(firstSavedArtifact);

    // The fresh-cache control proves the supplied exact-source authority produces matching maps.
    const freshCache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const freshControl = await build(
      rootSource("identity-main", mainText, 3),
      freshCache,
      authoredIds(openedLibrary, libraryRoot.documentId)
    );
    expect(freshControl.valid).toBe(true);
    expect([...authoredIds(freshControl, librarySaved.documentId)]).toEqual(
      [...authoredIds(openedLibrary, libraryRoot.documentId)]
    );

    const idsFrom = (
      graphs: ReadonlyMap<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>,
      source: DependencySavedSourceSnapshot
    ) => {
      for (const graph of graphs.values()) {
        const node = graph.nodes.get(source.documentId);
        if (node?.artifact.source.normalizedSource === source.normalizedSource) {
          return node.artifact.authoredStatementIds ?? node.artifact.statementIdByStatementIndex;
        }
      }
      return undefined;
    };
    const buildControl = (
      root: RootCurrentSourceSnapshot,
      controlCache: SavedDocumentArtifactCache<ModuleDocumentationMetadata>,
      graphs: ReadonlyMap<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>,
      rootIds?: ReadonlyMap<number, string>
    ) => buildMultiDocumentImportGraph({
      root,
      cache: controlCache,
      stagedAuthoredEndpoint: true,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, librarySaved]])),
      declarationContributors: [moduleDeclarationContributor],
      savedDependencyStatementIdsForDocument: (source) => idsFrom(graphs, source),
      ...(rootIds ? { rootStatementIdByStatementIndex: rootIds } : {})
    });
    const libraryFirstCache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const libraryFirstGraphs = new Map<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>();
    const libraryFirstRoot = await buildControl(libraryRoot, libraryFirstCache, libraryFirstGraphs);
    libraryFirstGraphs.set("library", libraryFirstRoot);
    const libraryFirstMain = await buildControl(mainRoot, libraryFirstCache, libraryFirstGraphs);
    expect(libraryFirstRoot.valid).toBe(true);
    expect(libraryFirstMain.valid).toBe(true);
    expect([...authoredIds(libraryFirstRoot, libraryRoot.documentId)]).toEqual(
      [...authoredIds(libraryFirstMain, librarySaved.documentId)]
    );

    const mainFirstCache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const mainFirstGraphs = new Map<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>();
    const mainFirstMain = await buildControl(mainRoot, mainFirstCache, mainFirstGraphs);
    mainFirstGraphs.set("main", mainFirstMain);
    const mainFirstLibraryIds = idsFrom(mainFirstGraphs, librarySaved)!;
    const mainFirstRoot = await buildControl(libraryRoot, mainFirstCache, mainFirstGraphs, mainFirstLibraryIds);
    expect(mainFirstMain.valid).toBe(true);
    expect(mainFirstRoot.valid).toBe(true);
    expect([...authoredIds(mainFirstMain, librarySaved.documentId)]).toEqual(
      [...authoredIds(mainFirstRoot, libraryRoot.documentId)]
    );

    expect.soft(statementId(reopenedMain, librarySaved.documentId, "Marker")).toBe(
      statementId(openedLibrary, libraryRoot.documentId, "Marker")
    );
    expect.soft(statementId(reopenedMain, librarySaved.documentId, "Tip")).toBe(
      statementId(openedLibrary, libraryRoot.documentId, "Tip")
    );
    // This is the regression oracle: the complete authored map belongs to one exact source authority.
    expect.soft([...authoredIds(reopenedMain, librarySaved.documentId)]).toEqual(
      [...authoredIds(openedLibrary, libraryRoot.documentId)]
    );
  });

  it("shares the first root identity authority with a dependency built before root publication", async () => {
    const baseText = "nui 1\n";
    const libraryText = [
      "nui 1",
      'import "./base.nui" as base',
      "export module Marker() {",
      "}"
    ].join("\n");
    const mainText = [
      "nui 1",
      'import "./library.nui" as lib',
      "instance B = lib::Marker()"
    ].join("\n");
    const baseSaved = savedSource("overlap-base", "sha256:overlap-base", baseText);
    const librarySaved = savedSource("overlap-library", "sha256:overlap-library", libraryText);
    const libraryRoot = rootSource("overlap-library", libraryText, 1);
    const mainRoot = rootSource("overlap-main", mainText, 1);
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    const liveGraphs = new Map<string, MultiDocumentImportGraph<ModuleDocumentationMetadata>>();
    let signalLoaderEntered!: () => void;
    const loaderEntered = new Promise<void>((resolve) => { signalLoaderEntered = resolve; });
    let releaseLoader!: () => void;
    const loaderGate = new Promise<void>((resolve) => { releaseLoader = resolve; });
    let gateFirstLibraryRead = true;
    const loader: MultiDocumentSavedSourceLoader = {
      async loadSavedDependency(importerDocumentId, relativePath) {
        if (importerDocumentId === libraryRoot.documentId && relativePath === "./base.nui") {
          if (gateFirstLibraryRead) {
            gateFirstLibraryRead = false;
            signalLoaderEntered();
            await loaderGate;
          }
          return { status: "loaded", snapshot: baseSaved };
        }
        if (importerDocumentId === mainRoot.documentId && relativePath === "./library.nui") {
          return { status: "loaded", snapshot: librarySaved };
        }
        return { status: "failed", reason: "missing" };
      }
    };
    const idsForExactSource = (source: DependencySavedSourceSnapshot) => {
      for (const graph of liveGraphs.values()) {
        const node = graph.nodes.get(source.documentId);
        if (node?.artifact.source.normalizedSource === source.normalizedSource) {
          return node.artifact.authoredStatementIds ?? node.artifact.statementIdByStatementIndex;
        }
      }
      return undefined;
    };
    const libraryBuild = buildMultiDocumentImportGraph({
      root: libraryRoot,
      cache,
      loader,
      declarationContributors: [moduleDeclarationContributor],
      savedDependencyStatementIdsForDocument: idsForExactSource
    });
    await loaderEntered;
    const mainGraph = await buildMultiDocumentImportGraph({
      root: mainRoot,
      cache,
      loader,
      declarationContributors: [moduleDeclarationContributor],
      savedDependencyStatementIdsForDocument: idsForExactSource
    });
    liveGraphs.set("main", mainGraph);
    releaseLoader();
    const libraryGraph = await libraryBuild;
    liveGraphs.set("library", libraryGraph);

    const libraryIds = libraryGraph.nodes.get(libraryRoot.documentId)!.artifact.statementIdByStatementIndex;
    const dependencyIds = mainGraph.nodes.get(librarySaved.documentId)!.artifact.authoredStatementIds ??
      mainGraph.nodes.get(librarySaved.documentId)!.artifact.statementIdByStatementIndex;
    expect(libraryGraph.valid).toBe(true);
    expect(mainGraph.valid).toBe(true);
    expect([...dependencyIds]).toEqual([...libraryIds]);
  });

  it("requires nui 1 independently for the current root and every saved dependency", async () => {
    const invalidRoot = rootSource("invalid-root", "nui 4\n");
    const invalidRootGraph = await buildMultiDocumentImportGraph({
      root: invalidRoot,
      loader: loaderFrom(new Map())
    });
    expect(invalidRootGraph.valid).toBe(false);
    expect(invalidRootGraph.nodes.get(invalidRoot.documentId)?.artifact.syntaxValid).toBe(false);

    const root = rootSource("root-version", [
      "nui 1",
      "import \"./middle.nui\" as middle"
    ].join("\n"));
    const middle = savedSource("middle-version", "sha256:middle-version", [
      "nui 1",
      "import \"./legacy.nui\" as legacy"
    ].join("\n"));
    const legacy = savedSource("legacy-version", "sha256:legacy-version", "nui 4\n");
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./middle.nui`, middle],
        [`${middle.documentId}|./legacy.nui`, legacy]
      ]))
    });

    expect(graph.valid).toBe(false);
    expect(graph.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        importerDocumentId: root.documentId,
        targetDocumentId: middle.documentId,
        status: "failed",
        failureReason: "invalid-dependency"
      }),
      expect.objectContaining({
        importerDocumentId: middle.documentId,
        targetDocumentId: legacy.documentId,
        status: "failed",
        failureReason: "invalid-source"
      })
    ]));
    expect(graph.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "import-invalid-source",
        message: expect.stringContaining("nui 1"),
        presentation: { key: "diagnostic.import-invalid-source", parameters: { path: "./legacy.nui" } }
      }),
      expect.objectContaining({
        code: "import-invalid-dependency",
        presentation: { key: "diagnostic.import-invalid-dependency", parameters: { path: "./middle.nui" } }
      })
    ]));
  });

  it("builds source-ordered saved dependency edges and resolves import public members through the lexical owner", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./library.nui\" as library",
      "const after: number = 0"
    ].join("\n"));
    const library = savedSource("library", "sha256:library", [
      "nui 1",
      "export module Pocket() {",
      "}"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./library.nui`, library]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });

    expect(graph.valid).toBe(true);
    expect(graph.nodes.get(root.documentId)?.imports).toEqual([
      expect.objectContaining({ alias: "library", targetDocumentId: library.documentId, status: "resolved" })
    ]);
    expect(graph.dependencyFingerprints.get(library.documentId)).toBe(library.savedSourceFingerprint);

    const rootNode = graph.nodes.get(root.documentId)!;
    const lookup = resolveSourceLexicalPath(
      rootNode.artifact.sourceLexicalNamespace,
      2,
      parseDslReferenceToken("library::Pocket"),
      { externalNamespaceResolver: createGraphExternalNamespaceResolver(graph, root.documentId) }
    );
    expect(lookup).toMatchObject({
      kind: "external",
      member: {
        name: "Pocket",
        value: {
          name: "Pocket",
          family: "module",
          identity: { documentId: library.documentId }
        }
      }
    });
  });

  it("does not make transitive imports public without an explicit re-export", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./middle.nui\" as middle",
      "const after: number = 0"
    ].join("\n"));
    const middle = savedSource("middle", "sha256:middle", [
      "nui 1",
      "import \"./leaf.nui\" as leaf",
      "export module MiddleOnly() {",
      "}"
    ].join("\n"));
    const leaf = savedSource("leaf", "sha256:leaf", [
      "nui 1",
      "module LeafOnly() {",
      "}"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./middle.nui`, middle],
        [`${middle.documentId}|./leaf.nui`, leaf]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    const resolver = createGraphExternalNamespaceResolver(graph, root.documentId);
    const namespace = graph.nodes.get(root.documentId)!.artifact.sourceLexicalNamespace;

    expect(resolveSourceLexicalPath(namespace, 2, parseDslReferenceToken("middle::MiddleOnly"), {
      externalNamespaceResolver: resolver
    }).kind).toBe("external");
    expect(resolveSourceLexicalPath(namespace, 2, parseDslReferenceToken("middle::LeafOnly"), {
      externalNamespaceResolver: resolver
    })).toEqual({ kind: "undefined" });
  });

  it("flattens an explicit parsed file re-export to the original semantic identity", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "const after: number = 0"
    ].join("\n"));
    const facade = savedSource("facade", "sha256:facade", [
      "nui 1",
      "import \"./leaf.nui\" as leaf",
      "export leaf::Pocket"
    ].join("\n"));
    const leaf = savedSource("leaf", "sha256:leaf", [
      "nui 1",
      "export module Pocket() {",
      "}"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./facade.nui`, facade],
        [`${facade.documentId}|./leaf.nui`, leaf]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });

    expect(graph.valid).toBe(true);
    const facadeEntry = graph.nodes.get(facade.documentId)?.publicApi.publicEntriesByName.get("Pocket");
    expect(facadeEntry).toMatchObject({
      name: "Pocket",
      identity: { documentId: leaf.documentId },
    });
    expect(facadeEntry?.reExportPath).toHaveLength(1);
  });

  it.each([
    ["top-level pair", ["A", "B"], false, false, "A -> B -> A"],
    ["Example to top-level", ["A", "B"], true, false, "A -> B -> A"],
    ["Example to two top-level dependencies", ["A", "B", "C"], true, false, "A -> B -> C -> A"],
    ["Example self-loop", ["A"], true, false, "A -> A"],
    ["two Example-only imports", ["A", "B"], true, true, null]
  ] as const)("#2751 displays the ordered cycle for %s", async (_, ids, rootExample, allExamples, expectedChain) => {
    const imports = ids.map((_, i) => `import "./${ids[(i + 1) % ids.length]}.nui" as next`);
    const sources = ids.map((_, i) => i === 0 ? rootExample : allExamples).map((example, i) =>
      ["nui 1", ...(example ? ["example {", `  ${imports[i]}`, "}"] : [imports[i]])].join("\n"));
    const root = rootSource(ids[0]!, sources[0]!);
    const dependencies = ids.map((id, i) => savedSource(id, `sha256:${id}`, sources[i]!));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map(ids.map((id, i) => {
        const next = (i + 1) % ids.length;
        return [`${id}|./${ids[next]}.nui`, dependencies[next]!];
      })))
    });

    const cycleDiagnostics = graph.diagnostics.filter(({ code }) => code === "import-cycle");
    expect(graph.valid).toBe(expectedChain === null);
    if (expectedChain === null) {
      expect(graph.edges.map(({ status }) => status)).toEqual(["resolved"]);
      expect(cycleDiagnostics).toEqual([]);
      return;
    }
    expect(graph.edges.map(({ importerDocumentId, targetDocumentId, status, failureReason }) =>
      [importerDocumentId, targetDocumentId, status, failureReason])).toEqual(ids.map((id, i) =>
      [id, ids[(i + 1) % ids.length], "cycle", "cycle"]));
    expect(cycleDiagnostics).toEqual(graph.edges.map(edge => ({
      code: "import-cycle",
      message: `import cycleを検出しました: ${expectedChain}`,
      presentation: { key: "diagnostic.import-cycle", parameters: { chain: expectedChain } },
      location: edge.importLocation,
      relatedLocations: graph.edges.filter(peer => peer !== edge).map(peer => peer.importLocation)
    })));
  });

  it("reports structured load failures on the importing statement", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./missing.nui\" as missing",
      "import \"./secret.nui\" as secret"
    ].join("\n"));
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./missing.nui`, { status: "failed" as const, reason: "missing" as const }],
        [`${root.documentId}|./secret.nui`, { status: "failed" as const, reason: "unreadable" as const }]
      ]))
    });

    expect(graph.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "import-missing",
      "import-unreadable"
    ]);
    expect(graph.diagnostics.map((diagnostic) => diagnostic.presentation)).toEqual([
      { key: "diagnostic.import-missing", parameters: { path: "./missing.nui" } },
      { key: "diagnostic.import-unreadable", parameters: { path: "./secret.nui" } }
    ]);
    expect(graph.edges.map((edge) => edge.failureReason)).toEqual(["missing", "unreadable"]);
    expect(graph.valid).toBe(false);
  });

  it("reuses only the exact DocumentId+fingerprint artifact and never falls back after a changed dependency becomes invalid", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./library.nui\" as library"
    ].join("\n"));
    const valid = savedSource("library", "sha256:v1", [
      "nui 1",
      "export module Pocket() {",
      "}"
    ].join("\n"));
    const invalid = savedSource("library", "sha256:v2", "nui 3\n");
    const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
    let dependencyContributionCount = 0;
    const countingContributor: MultiDocumentDeclarationContributor<ModuleDocumentationMetadata> = (context) => {
      if (context.source.kind === "dependency-saved") dependencyContributionCount += 1;
      return moduleDeclarationContributor(context);
    };

    const first = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, valid]])),
      cache,
      declarationContributors: [countingContributor]
    });
    const second = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, valid]])),
      cache,
      declarationContributors: [countingContributor]
    });
    const changed = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./library.nui`, invalid]])),
      cache,
      declarationContributors: [countingContributor]
    });

    expect(first.valid).toBe(true);
    expect(second.valid).toBe(true);
    expect(dependencyContributionCount).toBe(2);
    expect(cache.size).toBe(2);
    expect(changed.valid).toBe(false);
    expect(changed.diagnostics).toEqual([
      expect.objectContaining({ code: "import-invalid-source" })
    ]);
    expect(changed.nodes.get(valid.documentId)?.artifact.source).toEqual(invalid);
    expect(changed.nodes.get(valid.documentId)?.valid).toBe(false);
    expect(changed.edges[0]).toMatchObject({status:"failed",failureReason:"invalid-source"});
  });

  it("fails closed when one graph observes two fingerprints for the same DocumentId", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./left.nui\" as left",
      "import \"./right.nui\" as right"
    ].join("\n"));
    const left = savedSource("left", "sha256:left", [
      "nui 1",
      "import \"./shared.nui\" as shared"
    ].join("\n"));
    const right = savedSource("right", "sha256:right", [
      "nui 1",
      "import \"./shared.nui\" as shared"
    ].join("\n"));
    const sharedV1 = savedSource("shared", "sha256:shared-v1", "nui 1\n");
    const sharedV2 = savedSource("shared", "sha256:shared-v2", "nui 1\n");
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./left.nui`, left],
        [`${root.documentId}|./right.nui`, right],
        [`${left.documentId}|./shared.nui`, sharedV1],
        [`${right.documentId}|./shared.nui`, sharedV2]
      ]))
    });

    expect(graph.valid).toBe(false);
    expect(graph.dependencyFingerprints.get(sharedV1.documentId)).toBe(sharedV1.savedSourceFingerprint);
    expect(graph.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "import-load-stale" })
    ]));
    expect(graph.edges.find(
      (edge) => edge.importerDocumentId === right.documentId && edge.alias === "shared"
    )).toMatchObject({ status: "failed", failureReason: "stale" });
  });

  it("#1846 stops remaining dependency reads on a slower superseded build", async () => {
    const root = rootSource("root", [
      "nui 1",
      'import "./library.nui" as library',
      'import "./second.nui" as second'
    ].join("\n"));
    const oldDependency = savedSource("library", "sha256:old", "nui 1\n");
    const newDependency = savedSource("library", "sha256:new", "nui 1\n");
    const secondDependency = savedSource("second", "sha256:second", "nui 1\n");
    let releaseOld!: (result: SavedDependencyLoadResult) => void;
    const oldFirstRead = new Promise<SavedDependencyLoadResult>(resolve => { releaseOld = resolve; });
    let enterOld!: () => void;
    const oldEntered = new Promise<void>(resolve => { enterOld = resolve; });
    const oldReadPaths: string[] = [];
    const slowLoader: MultiDocumentSavedSourceLoader = {
      async loadSavedDependency(_importer, path) {
        oldReadPaths.push(path);
        if (path === "./library.nui") {
          enterOld();
          return oldFirstRead;
        }
        return { status: "loaded", snapshot: secondDependency };
      }
    };
    const coordinator = new MultiDocumentGraphCoordinator();
    const oldBuild = coordinator.rebuild({ root, loader: slowLoader });
    try {
      await oldEntered;
      const newBuild = await coordinator.rebuild({
        root,
        loader: loaderFrom(new Map([
          [`${root.documentId}|./library.nui`, newDependency],
          [`${root.documentId}|./second.nui`, secondDependency]
        ]))
      });
      expect(newBuild.status).toBe("current");
      expect(coordinator.graphForRoot(root.documentId)?.valid).toBe(true);
    } finally {
      releaseOld({ status: "loaded", snapshot: oldDependency });
      await oldBuild;
    }
    expect(await oldBuild).toEqual({ status: "stale" });
    expect(coordinator.graphForRoot(root.documentId)?.dependencyFingerprints.get(newDependency.documentId)).toBe(
      newDependency.savedSourceFingerprint
    );
    expect(oldReadPaths).toEqual(["./library.nui"]);
  });

  it("invalidates exactly the active roots that transitively contain a changed saved dependency", async () => {
    const shared = savedSource("shared", "sha256:shared", "nui 1\n");
    const unrelated = rootSource("unrelated", "nui 1\n");
    const roots = ["root-a", "root-b"].map((id) => rootSource(id, [
      "nui 1",
      "import \"./shared.nui\" as shared"
    ].join("\n")));
    const coordinator = new MultiDocumentGraphCoordinator();

    for (const root of roots) {
      await coordinator.rebuild({
        root,
        loader: loaderFrom(new Map([[`${root.documentId}|./shared.nui`, shared]]))
      });
    }
    await coordinator.rebuild({
      root: unrelated,
      loader: loaderFrom(new Map())
    });

    const affected = coordinator.invalidateSavedDependency(shared.documentId);
    expect(new Set(affected)).toEqual(new Set(roots.map((root) => root.documentId)));
    expect(roots.every((root) => coordinator.graphForRoot(root.documentId) === undefined)).toBe(true);
    expect(coordinator.graphForRoot(unrelated.documentId)).toBeDefined();
  });

  it("tracks a loaded invalid dependency so a later saved change invalidates its active root", async () => {
    const root = rootSource("root", [
      "nui 1",
      "import \"./invalid.nui\" as invalid"
    ].join("\n"));
    const invalid = savedSource("invalid", "sha256:invalid-v1", "nui 3\n");
    const coordinator = new MultiDocumentGraphCoordinator();

    const result = await coordinator.rebuild({
      root,
      loader: loaderFrom(new Map([[`${root.documentId}|./invalid.nui`, invalid]]))
    });

    expect(result.status).toBe("current");
    expect(result.status === "current" && result.graph.valid).toBe(false);
    expect(coordinator.graphForRoot(root.documentId)).toBeDefined();
    expect(coordinator.invalidateSavedDependency(invalid.documentId)).toEqual([root.documentId]);
    expect(coordinator.graphForRoot(root.documentId)).toBeUndefined();
  });
});

describe("#2351 example-only authored import graph", () => {
  const moduleWithExample = (member: string, alias: string, path: string, rootImport = "") => [
    "nui 1", ...(rootImport ? [rootImport] : []), `export module ${member}() {`, "}",
    "example {", `  import "${path}" as ${alias}`, "}"
  ].join("\n");

  it("retains exact direct edges while formal and third-root graphs never read omitted examples", async () => {
    const a = moduleWithExample("A", "other", "./b.nui");
    const b = moduleWithExample("B", "other", "./a.nui");
    const table = new Map([
      ["pair-a|./b.nui", savedSource("pair-b", "sha256:b", b)],
      ["pair-b|./a.nui", savedSource("pair-a", "sha256:a", a)],
      ["third|./a.nui", savedSource("pair-a", "sha256:a", a)]
    ]);
    for (const [id, source, purpose, expected] of [
      ["pair-a", a, "authoring", [["pair-a", "./b.nui", "pair-b"]]],
      ["pair-b", b, "authoring", [["pair-b", "./a.nui", "pair-a"]]],
      ["pair-a", a, "formal-output", []], ["pair-b", b, "formal-output", []],
      ["third", 'nui 1\nimport "./a.nui" as only\ninstance i = only::A()', "authoring", [["third", "./a.nui", "pair-a"]]]
    ] as const) {
      const root = rootSource(id, source, 5);
      const read: string[][] = [];
      const loader = loaderFrom(table);
      const graph = await buildMultiDocumentImportGraph({ root, rootPurpose: purpose, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: (from, path) => { read.push([from, path]); return loader.loadSavedDependency(from, path); } } });
      expect(graph.diagnostics).toEqual([]);
      expect(graph.valid, id + "/" + purpose).toBe(true);
      expect(read).toEqual(expected.map(([from, path]) => [from, path]));
      expect(graph.edges.map(edge => [edge.importerDocumentId, edge.importPath, edge.targetDocumentId])).toEqual(expected);
      expect([...graph.dependencyFingerprints.keys()]).toEqual(expected.map(edge => edge[2]));
      expect([...graph.nodes.keys()]).toEqual([id, ...expected.map(edge => edge[2])]);
      for (const edge of graph.edges) {
        const node = graph.nodes.get(edge.importerDocumentId)!;
        const importOwner = node.artifact.parsed.statements.findIndex(statement => statement.kind === "import");
        expect(edge.importIdentity).toEqual({ documentId: node.documentId, localIdentity: node.artifact.statementIdByStatementIndex.get(importOwner) });
        expect(source.slice(edge.aliasLocation.range.from, edge.aliasLocation.range.to)).toBe(id === "third" ? "only" : "other");
        const dependency = graph.nodes.get(edge.targetDocumentId!)!;
        expect(dependency.artifact.authoredStatementIds!.size).toBeGreaterThan(dependency.artifact.statementIdByStatementIndex.size);
        const definition = dependency.artifact.parsed.statements.findIndex(statement => statement.kind === "moduleDefinition");
        expect(dependency.artifact.statementIdByStatementIndex.get(definition)).toBe(dependency.artifact.authoredStatementIds!.get(1));
      }
    }
  });
});

describe("#2351 scoped aliases and deliberate traversal boundaries", () => {
  const rootLib = savedSource("formal-lib", "sha256:formal", "nui 1\nexport module Shared() {\n}\nmodule Private() {\n}");
  const demoLib = savedSource("demo-lib", "sha256:demo", "nui 1\nexport module Shared() {\n}");
  const table = new Map([
    ["scope|./formal.nui", rootLib], ["scope|./demo.nui", demoLib]
  ]);
  const rootImport = 'import "./formal.nui" as alias';
  const example = ['example {', '  namespace G {', '    instance Demo = alias::Shared()', "  }", '  import "./demo.nui" as alias', "}"];
  const build = async (source: string, purpose: "authoring" | "formal-output" = "authoring",
    values: ReadonlyMap<string, DependencySavedSourceSnapshot> = table) => {
    const root = rootSource("scope", source, 6);
    const loader = loaderFrom(values);
    const reads: string[] = [];
    const graph = await buildMultiDocumentImportGraph({ root, rootPurpose: purpose, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: (from, path) => { reads.push(`${from}|${path}`); return loader.loadSavedDependency(from, path); } } });
    return { graph, node: graph.nodes.get(root.documentId)!, reads };
  };

  it.each([false, true])("root re-export and example child use distinct source identities (example first=%s)", async first => {
    const source = ["nui 1", ...(first ? [...example, rootImport] : [rootImport, ...example]),
      "export alias::Shared", "instance Visible = alias::Shared()"].join("\n");
    const { graph, node, reads } = await build(source);
    expect(graph.valid).toBe(true);
    expect(reads).toEqual(first ? ["scope|./demo.nui", "scope|./formal.nui"] : ["scope|./formal.nui", "scope|./demo.nui"]);
    expect(node.publicApi.publicEntriesByName.get("Shared")).toMatchObject({
      identity: { documentId: rootLib.documentId, localIdentity: graph.nodes.get(rootLib.documentId)!.artifact.statementIdByStatementIndex.get(1) }
    });
    const resolve = createGraphExternalNamespaceResolver(graph, node.documentId);
    const sites = node.artifact.parsed.statements;
    const distinct = new Set<string>();
    for (const [name, expectedId] of [["Visible", rootLib.documentId], ["Demo", demoLib.documentId]] as const) {
      const index = sites.findIndex(statement => statement.name === name);
      const lookup = resolveSourceLexicalPath(node.artifact.sourceLexicalNamespace, index, parseDslReferenceToken("alias::Shared"), {
        externalNamespaceResolver: resolve
      });
      if (lookup.kind !== "external") throw new Error("missing canonical import declaration");
      expect(lookup.member.value).toMatchObject({ identity: { documentId: expectedId } });
      const edge = node.imports.find(edge => edge.targetDocumentId === expectedId)!;
      expect(lookup.namespace.statementId).toBe(edge.importIdentity.localIdentity);
      distinct.add(lookup.namespace.statementId);
    }
    expect(distinct.size).toBe(2);

    const formal = await build(source, "formal-output");
    expect(formal.graph.valid).toBe(true);
    expect(formal.reads).toEqual(["scope|./formal.nui"]);
    expect(formal.node.publicApi.publicEntriesByName.get("Shared")?.identity.documentId).toBe(rootLib.documentId);
  });

  it.each([false, true])("keeps a root re-export bound during a local F2 candidate recompile (example first=%s)", async first => {
    const source = ["nui 1", ...(first ? [...example, rootImport] : [rootImport, ...example]),
      "export alias::OnlyRoot", "point Seed = coordinate(x: 0, y: 0)",
      "point Result = offset(from: Seed, dx: 1, dy: 2)"].join("\n");
    const values = new Map(table).set("scope|./formal.nui", {
      ...rootLib, normalizedSource: rootLib.normalizedSource + "\nexport module OnlyRoot() {\n}"
    });
    const { graph, node } = await build(source, "authoring", values);
    const definition = node.publicApi.publicEntriesByName.get("OnlyRoot");
    expect(definition?.identity.documentId).toBe(rootLib.documentId);
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const compiled = compileDslDocument(source, {
      preparsed: node.artifact.parsed, assignedStatementIds: node.artifact.statementIdByStatementIndex,
      sourceRevision: 6, moduleRuntimeContext: context
    });
    expect(compiled.diagnostics).toEqual([]);
    const result = planDslRenameEditsResult({
      source: { normalizedSource: source, sourceRevision: 6 },
      semantic: { sourceRevision: 6, compiled }
    }, source.lastIndexOf("Seed") + 1, "Anchor");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("missing local rename plan");
    expect(result.plan.edits).toEqual([source.indexOf("Seed"), source.lastIndexOf("Seed")].map(from => ({
      from, to: from + 4, expectedText: "Seed", newText: "Anchor"
    })));
  });

  it("preserves lexical owners and authored import spans through formatting", async () => {
    const source = ["nui 1", "example {", ' import "./demo.nui" as alias',
      " instance Demo = alias::Shared()", "}", rootImport, "instance Main = alias::Shared()"].join("\n");
    const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
    const formatted = [...edits].sort((left, right) => right.range.from - left.range.from)
      .reduce((value, edit) => value.slice(0, edit.range.from) + edit.newText + value.slice(edit.range.to), source);
    expect(formatted).toContain('\n  import "./demo.nui" as alias\n');
    expect(formatted).toContain(`\n${rootImport}\n`);
    expect(queryDslFormatting({ normalizedSource: formatted, options: { tabSize: 2, insertSpaces: true } })).toEqual([]);
    const { graph, node } = await build(formatted);
    expect(graph.valid).toBe(true);
    expect(node.artifact.imports.map((directive) => ({
      name: formatted.slice(directive.aliasLocation.range.from, directive.aliasLocation.range.to),
      path: directive.importPath,
      nested: !!node.artifact.parsed.statements[directive.statementIndex]?.enclosing
    }))).toEqual([
      { name: "alias", path: "./demo.nui", nested: true },
      { name: "alias", path: "./formal.nui", nested: false }
    ]);
    expect(node.imports.map(edge => edge.targetDocumentId)).toEqual([demoLib.documentId, rootLib.documentId]);
  });

  it("does not expose an example-only alias at root, in another Module, or through a file re-export", async () => {
    const source = ["nui 1", ...example, "export alias::Shared", "module WithoutAlias() {",
      "  instance InModule = alias::Shared()", "}", "instance Outside = alias::Shared()"].join("\n");
    const { graph, node, reads } = await build(source);
    expect(reads).toEqual(["scope|./demo.nui"]);
    expect(graph.valid).toBe(false);
    const from = source.indexOf("export alias::Shared") + "export ".length;
    expect(node.publicApi.diagnostics).toContainEqual(expect.objectContaining({
      code: "invalid-reexport-target", location: expect.objectContaining({ range: { from, to: from + "alias::Shared".length } })
    }));
    expect(node.publicApi.publicEntriesByName.has("Shared")).toBe(false);
    for (const name of ["InModule", "Outside"]) {
      const index = node.artifact.parsed.statements.findIndex(statement => statement.name === name);
      expect(resolveSourceLexicalPath(node.artifact.sourceLexicalNamespace, index, parseDslReferenceToken("alias::Shared"), {
        externalNamespaceResolver: createGraphExternalNamespaceResolver(graph, node.documentId)
      })).toEqual({ kind: "undefined" });
    }
  });

  it.each(["missing", "invalid"] as const)("only direct authoring reads the %s example dependency", async broken => {
    const text = ["nui 1", rootImport, ...example].join("\n");
    const inputs = new Map([["scope|./formal.nui", rootLib]]);
    if (broken === "invalid") inputs.set("scope|./demo.nui", { ...demoLib, normalizedSource: "nui 1\nmodule Broken() {" });
    const direct = await build(text, "authoring", inputs);
    expect(direct.reads).toEqual(["scope|./formal.nui", "scope|./demo.nui"]);
    expect(direct.graph.valid).toBe(false);
    expect(direct.graph.edges.at(-1)).toMatchObject({ alias: "alias", status: "failed",
      failureReason: broken === "invalid" ? "invalid-source" : "missing" });
    const formal = await build(text, "formal-output", inputs);
    expect(formal.reads).toEqual(["scope|./formal.nui"]);
    expect(formal.graph.valid).toBe(true);
    expect([...formal.graph.dependencyFingerprints]).toEqual([[rootLib.documentId, rootLib.savedSourceFingerprint]]);
    const downstream = rootSource("downstream", 'nui 1\nimport "./scope.nui" as r');
    const old = savedSource("scope", "sha256:scope", text);
    const loads: string[] = [];
    const loader = loaderFrom(new Map([...inputs, ["downstream|./scope.nui", old]]));
    const third = await buildMultiDocumentImportGraph({ root: downstream, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: (from, path) => { loads.push(`${from}|${path}`); return loader.loadSavedDependency(from, path); } } });
    expect(third.valid).toBe(true);
    expect(loads).toEqual(["downstream|./scope.nui", "scope|./formal.nui"]);
  });

  it("refuses structurally unproved and duplicate examples without loading their directives", async () => {
    for (const scope of ["example {\n  import \"./demo.nui\" as demo",
      [...example, ...example].join("\n")]) {
      const text = ["nui 1", rootImport, scope].join("\n");
      for (const purpose of ["authoring", "formal-output"] as const) {
        const { graph, reads } = await build(text, purpose);
        expect(graph.valid).toBe(false);
        expect(reads).toEqual(["scope|./formal.nui"]);
        expect(graph.edges.map(edge => edge.targetDocumentId)).toEqual([rootLib.documentId]);
      }
    }
  });

  it("rejects a duplicate alias inside the example, preserves a private root re-export and rejects traversed cycles", async () => {
    const duplicate = await build(["nui 1", "example {", 'import "./demo.nui" as d', 'import "./demo.nui" as d', "}"].join("\n"));
    expect(duplicate.graph.valid).toBe(false);
    expect(duplicate.node.sourceDiagnostics).toContainEqual(expect.objectContaining({ code: "source-namespace-collision" }));
    const privateTarget = await build(["nui 1", ...example, rootImport, "export alias::Private"].join("\n"));
    expect(privateTarget.node.publicApi.diagnostics).toContainEqual(expect.objectContaining({ code: "private-reexport-target" }));

    const cycleRoot = 'nui 1\nexample {\n  import "./demo.nui" as demo\n}';
    for (const self of [false, true]) {
      const back = self ? savedSource("scope", "sha256:self", cycleRoot) :
        savedSource("demo-lib", "sha256:back", 'nui 1\nimport "./scope.nui" as back');
      const targets = new Map([["scope|./demo.nui", back], ["demo-lib|./scope.nui", savedSource("scope", "sha256:self", cycleRoot)]]);
      const { graph, reads } = await build(cycleRoot, "authoring", targets);
      expect(graph.valid).toBe(false);
      expect(reads).toEqual(self ? ["scope|./demo.nui"] : ["scope|./demo.nui", "demo-lib|./scope.nui"]);
      expect(graph.edges.map(edge => edge.status)).toEqual(self ? ["cycle"] : ["cycle", "cycle"]);
      expect(graph.diagnostics.map(row => row.code)).toEqual(self ? ["import-cycle"] : ["import-cycle", "import-cycle"]);
    }
  });
});

it("#2351 keeps same-target aliases separate, with one saved artifact and no repeated parse/contributor pass", async () => {
  const source = ["nui 1", 'import "./shared.nui" as ordinary', "example {", '  import "./shared.nui" as scoped', "}"].join("\n");
  const root = rootSource("count", source);
  const saved = savedSource("shared", "sha256:shared", "nui 1\nexport module Shared() {\n}");
  const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
  const visits: string[] = [];
  const reads: string[] = [];
  const base = { root, cache, declarationContributors: [(input => {
    visits.push(input.source.documentId);
    return moduleDeclarationContributor(input);
  }) as MultiDocumentDeclarationContributor<ModuleDocumentationMetadata>],
  loader: { loadSavedDependency: async (id: DocumentId, path: string) => {
    reads.push(`${id}|${path}`);
    return { status: "loaded" as const, snapshot: saved };
  } } };
  const authoring = await buildMultiDocumentImportGraph(base);
  expect(authoring.valid).toBe(true);
  expect(visits).toEqual(["count", "shared"]);
  expect(reads).toEqual(["count|./shared.nui", "count|./shared.nui"]);
  expect(authoring.nodes.size).toBe(2);
  expect(authoring.dependencyFingerprints.size).toBe(1);
  expect(authoring.edges.map(edge => edge.alias)).toEqual(["ordinary", "scoped"]);
  expect(new Set(authoring.edges.map(edge => edge.importIdentity.localIdentity)).size).toBe(2);
  reads.length = 0;
  visits.length = 0;
  const formal = await buildMultiDocumentImportGraph({ ...base, rootPurpose: "formal-output",
    rootStatementIdByStatementIndex: authoring.nodes.get(root.documentId)!.artifact.statementIdByStatementIndex });
  expect(formal.valid).toBe(true);
  expect(visits).toEqual(["count"]);
  expect(reads).toEqual(["count|./shared.nui"]);
  expect(formal.edges.map(edge => edge.importIdentity)).toEqual([authoring.edges[0]!.importIdentity]);
  expect(formal.dependencyFingerprints).toEqual(authoring.dependencyFingerprints);
});

it("uses one public grammar and exact saved artifact / root identity for every entry", async () => {
  const root = rootSource("phase-root", 'nui 1\nimport "./library.nui" as lib\ninstance P = lib::Piece()');
  const saved = savedSource("phase-library", "same", [
    "nui 1", "export module Piece() {", "namespace N {", "point A = coordinate(x: 1, y: 2)",
    "}", "export { Public: ::N::A }", "}"
  ].join("\n"));
  const cache = new SavedDocumentArtifactCache<ModuleDocumentationMetadata>();
  const build = (namespaceTransition?: true) => buildMultiDocumentImportGraph({
    root, cache, namespaceTransition, declarationContributors: [moduleDeclarationContributor],
    loader: loaderFrom(new Map([[root.documentId + "|./library.nui", saved]]))
  });
  const legacy = await build();
  const transition = await build(true);
  expect(legacy.valid).toBe(true);
  expect(transition.valid).toBe(true);
  expect((await build()).valid).toBe(true);
  const oldArtifact = cache.get(saved.documentId, saved.savedSourceFingerprint);
  const newArtifact = cache.get(saved.documentId, saved.savedSourceFingerprint, true, true);
  expect(oldArtifact).toBeDefined();
  expect(newArtifact).toBeDefined();
  expect(oldArtifact).toBe(newArtifact);
  expect(oldArtifact?.parsed.namespaceTransition).toBe(true);
  expect(newArtifact?.parsed.namespaceTransition).toBe(true);
  expect(newArtifact?.sourceLexicalNamespace.namespaceTransition).toBe(true);
  expect(cache.authoredStatementIdsForExactSource(saved.documentId, saved.normalizedSource)).toBe(
    cache.authoredStatementIdsForExactSource(saved.documentId, saved.normalizedSource, true, true));
  const artifact = transition.nodes.get(root.documentId)!.artifact;
  const runtime = createModuleRuntimeContext(transition, analyzeMultiDocumentModuleSemantics(transition));
  const mismatch = compileDslDocument(root.normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, moduleRuntimeContext: runtime
  });
  expect(mismatch.document).not.toBeNull();
  expect(mismatch.diagnostics).toEqual([]);
});

describe("#3012 exact ordinary blank graph admission",()=>{
  const prefix="nui 1\npoint A=coordinate(x:0,y:0)\n";
  const blank=prefix+"line Segment=segment(start:,end:A)";
  const build=(source:string,rootPurpose:"authoring"|"formal-output"="authoring",saved:ReadonlyMap<string,DependencySavedSourceSnapshot>=new Map())=>
    buildMultiDocumentImportGraph({root:rootSource("ordinary-blank",source),rootPurpose,
      declarationContributors:[moduleDeclarationContributor],loader:loaderFrom(saved)});
  it("keeps an authored typed blank diagnostic and exact withheld projection, never a public compiled value",async()=>{
    const graph=await build(blank);
    expect(graph.valid).toBe(true);
    const root=graph.nodes.get(graph.rootDocumentId)!;
    expect(root.sourceDiagnostics).toContainEqual(expect.objectContaining({code:"missing-attribute-value",severity:"error"}));
    const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    const compiled=compileDslDocument(blank,{preparsed:root.artifact.parsed,sourceRevision:graph.rootSource.sourceRevision,
      assignedStatementIds:root.artifact.statementIdByStatementIndex,moduleRuntimeContext:context});
    expect(compiled.document).toBeNull();
    expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
    const slot=[...(compiled.graphUnassignedReferenceTargets?.values()??[])].flat()[0];
    const offset=blank.indexOf("start:")+6;
    expect(slot).toMatchObject({label:"start",range:{from:offset,to:offset},role:"geometry",geometryInterface:"point"});
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({code:"unassigned-geometry-reference",severity:"error"}));
  });
  it("admits only exact typed numeric authoring blanks, never unrelated errors or saved/formal blanks",async()=>{
    const numeric=prefix+"point P=coordinate(x:,y:0)";
    const authored=await build(numeric);
    expect(authored.valid).toBe(true);
    const root=authored.nodes.get(authored.rootDocumentId)!;
    const context=createModuleRuntimeContext(authored,analyzeMultiDocumentModuleSemantics(authored));
    const compiled=compileDslDocument(numeric,{preparsed:root.artifact.parsed,sourceRevision:authored.rootSource.sourceRevision,
      assignedStatementIds:root.artifact.statementIdByStatementIndex,moduleRuntimeContext:context});
    expect(compiled.document).toBeNull();
    expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
    expect([...(compiled.graphUnassignedReferenceTargets?.values()??[])].flat()).toMatchObject([{label:"x",numericVacancy:true,role:"numericPropertyBase"}]);
    expect((await build(numeric,"formal-output")).valid).toBe(false);
    const savedNumeric=savedSource("saved-number-blank","saved-number-blank-v1",numeric);
    expect((await build('nui 1\nimport "./lib.nui" as lib',"authoring",new Map([["ordinary-blank|./lib.nui",savedNumeric]]))).valid).toBe(false);
    expect((await build(blank+"\npoint B=coordinate(x:1 y:2)")).valid).toBe(false);
    expect((await build(blank,"formal-output")).valid).toBe(false);
    const dependency=savedSource("saved-blank","saved-blank-v1",blank);
    const graph=await build('nui 1\nimport "./lib.nui" as lib', "authoring",new Map([["ordinary-blank|./lib.nui",dependency]]));
    expect(graph.valid).toBe(false);
  });
});

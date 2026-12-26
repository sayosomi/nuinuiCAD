import { describe, expect, it, vi } from "vitest";
import {
  getDefiningModuleSemanticOccurrenceIndexBuilderForTest
} from "../../packages/nui-language/test-support/mockMultiDocumentSemanticOccurrenceIndex";
import {
  analyzeAuthoredModuleSemanticsForLint,
  analyzeMultiDocumentLintDiagnostics,
  provenUnusedMultiDocumentImports,
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  buildMultiDocumentSemanticOccurrenceIndex,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  SavedDocumentArtifactCache,
  sourceIdentityOf,
  type DependencySavedSourceSnapshot,
  type MultiDocumentSavedSourceLoader,
  type RootCurrentSourceSnapshot,
  type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";

const rootSource = (id: string, source: string, sourceRevision = 1): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost(id),
  normalizedSource: source,
  sourceRevision
});

const savedSource = (id: string, fingerprint: string, source: string): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint),
  normalizedSource: source
});

const loaderFrom = (
  table: ReadonlyMap<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>
): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, relativePath) {
    const result = table.get(`${importerDocumentId}|${relativePath}`);
    if (!result) return { status: "failed", reason: "missing" };
    return "kind" in result ? { status: "loaded", snapshot: result } : result;
  }
});

const buildFixture = async (
  source: string,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>,
  id = "lint-root"
) => {
  const root = rootSource(id, source, 2);
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: loaderFrom(dependencies),
    declarationContributors: [moduleDeclarationContributor]
  });
  return { root, graph, analysis: analyzeMultiDocumentModuleSemantics(graph) };
};

const library = (id = "lint-library") => savedSource(id, `sha256:${id}`, [
  "nui 1",
  "export module Pocket() {",
  "}"
].join("\n"));

const dependencyMap = (
  rootId: string,
  entries: Readonly<Record<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>>
) => new Map(Object.entries(entries).map(([relativePath, result]) => [`${rootId}|${relativePath}`, result] as const));

const lintFor = async (
  source: string,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>,
  id = "lint-root"
) => {
  const fixture = await buildFixture(source, dependencies, id);
  return { ...fixture, diagnostics: analyzeMultiDocumentLintDiagnostics({ graph: fixture.graph, moduleAnalysis: fixture.analysis }) };
};

it("#2351 resolves the used and unused example-local imports before lint", async () => {
  const id = "example-local-lint";
  const source = [
    "nui 1",
    "example {",
    '  import "./used.nui" as localUsed',
    '  import "./spare.nui" as localSpare',
    "  instance Test = localUsed::Pocket()",
    "}"
  ].join("\n");
  const { graph, diagnostics } = await lintFor(source, dependencyMap(id, {
    "./used.nui": library("example-local-used"),
    "./spare.nui": library("example-local-spare")
  }), id);
  expect(graph.diagnostics).toEqual([]);
  const from = source.indexOf("localSpare");
  expect(diagnostics).toEqual([expect.objectContaining({
    code: "unused-import", severity: "warning",
    location: { source: { kind: "root-current", documentId: id, sourceRevision: 2 },
      range: { from, to: from + "localSpare".length } }
  })]);
});


it.each(["dependency", "formal-output"].flatMap(purpose =>
  [false, true].map(used => ({ purpose, used }))))(
  "#2351 keeps omitted example lint local ($purpose, omitted alias used=$used)",
  async ({ purpose, used }) => {
    const outsideId = "projected-caller";
    const previewHostId = "projected-preview-host";
    const peerId = "projected-peer";
    const local = [
      "nui 1", 'import "./spare.nui" as LocalSpare', 'import "./peer.nui" as PeerLib',
      "export module Visible() {", "}", "instance LocalPeer = PeerLib::Peer()",
      "example {", '  import "./preview.nui" as PreviewLib',
      ...(used ? ["  instance Example = PreviewLib::Pocket()"] : []), "}"
    ].join("\n");
    const peer = ["nui 1", 'import "./peerSpare.nui" as PeerSpare', "export module Peer() {", "}"].join("\n");
    const outside = ["nui 1", 'import "./host.nui" as HostLib', "instance Caller = HostLib::Visible()"].join("\n");
    const deps = new Map([
      [outsideId + "|./host.nui", savedSource(previewHostId, "sha256:preview-host", local)],
      [previewHostId + "|./spare.nui", library("unused-retained")],
      [previewHostId + "|./peer.nui", savedSource(peerId, "sha256:peer", peer)],
      [previewHostId + "|./preview.nui", library("preview-only-omitted")],
      [peerId + "|./peerSpare.nui", library("peer-spare")]
    ]);
    const dependency = purpose === "dependency";
    const root = dependency ? rootSource(outsideId, outside, 2) : rootSource(previewHostId, local, 2);
    const baseLoader = loaderFrom(deps);
    const load = vi.spyOn(baseLoader, "loadSavedDependency");
    const graph = await buildMultiDocumentImportGraph({
      root, loader: baseLoader, declarationContributors: [moduleDeclarationContributor],
      rootPurpose: dependency ? "authoring" : "formal-output"
    });
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    expect(graph.valid).toBe(true);
    expect(analysis.valid).toBe(true);
    const node = graph.nodes.get(documentIdFromHost(previewHostId))!;
    expect(node.imports.map(edge => edge.alias)).toEqual(["LocalSpare", "PeerLib"]);
    expect(load.mock.calls.map(call => call[1]).sort()).toEqual([
      ...(dependency ? ["./host.nui"] : []), "./peer.nui", "./peerSpare.nui", "./spare.nui"
    ]);
    expect(graph.dependencyFingerprints.has(documentIdFromHost("preview-only-omitted"))).toBe(false);
    const proof = analyzeAuthoredModuleSemanticsForLint(graph, analysis, node.documentId);
    expect(proof.status).toBe(used ? "incomplete" : "available");
    const owner = dependency
      ? { kind: "dependency-saved", documentId: previewHostId, savedSourceFingerprint: "sha256:preview-host" }
      : { kind: "root-current", documentId: previewHostId, sourceRevision: 2 };
    const warning = (text: string, alias: string, source: unknown) => {
      const from = text.indexOf(alias);
      expect(from).toBeGreaterThan(0);
      return expect.objectContaining({
        code: "unused-import", severity: "warning",
        location: { source, range: { from, to: from + alias.length } }
      });
    };
    const diagnostics = analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis });
    expect(diagnostics).toHaveLength(used ? 1 : 2);
    expect(diagnostics).toEqual(expect.arrayContaining([
      warning(peer, "PeerSpare", { kind: "dependency-saved", documentId: peerId, savedSourceFingerprint: "sha256:peer" }),
      ...(used ? [] : [warning(local, "LocalSpare", owner)])
    ]));
  }
);

describe("multi-document unused-import lint diagnostics", () => {

  it.each(["authoring", "dependency", "formal-output"] as const)(
    "#2263 S1 checks complete authored import usage in %s",
    async (purpose) => {
      const id = "issue2262-normal";
      const mainId = "issue2262-main";
      const normal = [
        "nui 1",
        'import "./lib.nui" as bangLib',
        'import "./other.nui" as unused',
        "export module Expression() {",
        "  line L = segment(start: (0, 0), end: (10, 0))",
        "}",
        "example {",
        "  namespace face {",
        "    instance bang = bangLib::Bang()",
        "  }",
        "}"
      ].join("\n");
      const main = [
        "nui 1",
        'import "./normal.nui" as faceParts',
        "instance expression = faceParts::Expression()"
      ].join("\n");
      const lib = savedSource("issue2262-lib", "sha256:lib", [
        "nui 1",
        "export module Bang() {",
        "  line L = segment(start: (0, 0), end: (30, 20))",
        "}"
      ].join("\n"));
      const deps = new Map([
        [`${id}|./lib.nui`, lib],
        [`${id}|./other.nui`, library("issue2262-other")],
        [`${mainId}|./normal.nui`, savedSource(id, "sha256:normal", normal)]
      ]);
      const root = purpose === "dependency"
        ? rootSource(mainId, main, 2)
        : rootSource(id, normal, 2);
      const graph = await buildMultiDocumentImportGraph({
        root,
        loader: loaderFrom(deps),
        declarationContributors: [moduleDeclarationContributor],
        rootPurpose: purpose === "formal-output" ? "formal-output" : "authoring"
      });
      const analysis = analyzeMultiDocumentModuleSemantics(graph);
      expect(graph.valid).toBe(true);
      expect(analysis.valid).toBe(true);
      const node = graph.nodes.get(documentIdFromHost(id))!;
      expect(node.artifact.parsed.statements.some(s => s.kind === "example"))
        .toBe(purpose === "authoring");
      const from = normal.indexOf("unused");
      const source = purpose === "dependency"
        ? { kind: "dependency-saved", documentId: id, savedSourceFingerprint: "sha256:normal" }
        : { kind: "root-current", documentId: id, sourceRevision: 2 };
      const diagnostics = analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis });
      // This checks canonical whole-document lint semantics even for projected
      // graphs. Independently trace whether formal-output warnings are exposed.
      expect(diagnostics).toEqual([expect.objectContaining({
        severity: "warning",
        code: "unused-import",
        presentation: {
          key: "diagnostic.unused-import",
          parameters: { name: "unused" }
        },
        location: { source, range: { from, to: from + "unused".length } }
      })]);
    }
  );

  it("#2263 S1 controls actual authoring usage when the example is removed and restored", async () => {
    const withoutExample = ["nui 1", 'import "./lib.nui" as bangLib', 'import "./other.nui" as unused'].join("\n");
    const withExample = [withoutExample, "example {", "  instance Sample = bangLib::Pocket()", "}"].join("\n");
    const dependencies = dependencyMap("lint-root", { "./lib.nui": library(), "./other.nui": library("other") });
    for (const [source, aliases] of [
      [withExample, ["unused"]], [withoutExample, ["bangLib", "unused"]], [withExample, ["unused"]]
    ] as const) {
      const { graph, analysis, diagnostics } = await lintFor(source, dependencies);
      expect(graph.valid).toBe(true);
      expect(analysis.valid).toBe(true);
      expect(diagnostics.map(item => item.presentation?.parameters?.name)).toEqual(aliases);
    }
  });

  it("#1841 instruments the real explicit builder and keeps automatic re-export lint independent", async () => {
    const source = [
      "nui 1",
      'import "./library.nui" as used',
      'import "./other.nui" as unused',
      "export used::Pocket"
    ].join("\n");
    const { graph, analysis } = await buildFixture(source, dependencyMap("lint-root", {
      "./library.nui": library(), "./other.nui": library("other-library")
    }));
    expect(buildMultiDocumentSemanticOccurrenceIndex).toBe(await getDefiningModuleSemanticOccurrenceIndexBuilderForTest());
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph });
    expect(index.valid).toBe(true);
    expect(builds).toHaveBeenCalledTimes(1);
    const from = source.indexOf("unused");
    const expected = [expect.objectContaining({
      severity: "warning", code: "unused-import",
      location: {
        source: { kind: "root-current", documentId: "lint-root", sourceRevision: 2 },
        range: { from, to: from + "unused".length }
      }
    })];
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis, occurrenceIndex: index })).toEqual(expected);
    expect(builds).toHaveBeenCalledTimes(1);
    builds.mockClear();
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis })).toEqual(expected);
    console.info("#1841 automatic lint builder calls", builds.mock.calls.length);
    expect(builds).toHaveBeenCalledTimes(0);
  });

  it("warns once for a resolved import with no semantic alias use and spans only the alias", async () => {
    const source = ["nui 1", "import \"./library.nui\" as library"].join("\n");
    const result = await lintFor(source, dependencyMap("lint-root", { "./library.nui": library() }));
    const aliasStart = source.lastIndexOf("library");

    expect(result.graph.valid).toBe(true);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      severity: "warning",
      code: "unused-import",
      presentation: { key: "diagnostic.unused-import", parameters: { name: "library" } },
      location: {
        source: { kind: "root-current", documentId: "lint-root", sourceRevision: 2 },
        range: {
          from: aliasStart,
          to: aliasStart + "library".length
        }
      }
    });
  });

  it("suppresses the warning for a valid imported Module call at root and inside a Module body", async () => {
    const rootCall = await lintFor([
      "nui 1",
      "import \"./library.nui\" as library",
      "instance use = library::Pocket()"
    ].join("\n"), dependencyMap("lint-root", { "./library.nui": library() }));
    expect(rootCall.diagnostics).toEqual([]);

    const nestedCall = await lintFor([
      "nui 1",
      "import \"./library.nui\" as library",
      "module Outer() {",
      "  instance use = library::Pocket()",
      "}"
    ].join("\n"), dependencyMap("lint-root", { "./library.nui": library() }));
    expect(nestedCall.diagnostics).toEqual([]);
  });

  it("counts a valid re-export as use of only its exact local import", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Pocket"
    ].join("\n");
    const result = await lintFor(source, dependencyMap("lint-root", { "./library.nui": library() }));
    expect(result.diagnostics).toEqual([]);
  });

  it("warns only unused aliases when multiple imports are mixed", async () => {
    const source = [
      "nui 1",
      "import \"./used.nui\" as used",
      "import \"./unused.nui\" as unused",
      "instance use = used::Pocket()"
    ].join("\n");
    const result = await lintFor(source, dependencyMap("lint-root", {
      "./used.nui": library("lint-used"),
      "./unused.nui": library("lint-unused")
    }));
    expect(result.diagnostics.map((diagnostic) => diagnostic.presentation.parameters?.name)).toEqual(["unused"]);
  });

  it("keeps re-export-chain usage document-local and does not invent transitive use", async () => {
    const facade = savedSource("lint-facade", "sha256:lint-facade", [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Pocket"
    ].join("\n"));
    const source = ["nui 1", "import \"./facade.nui\" as facade"].join("\n");
    const result = await lintFor(source, new Map([
      [`lint-root|./facade.nui`, facade],
      [`lint-facade|./library.nui`, library()]
    ]));

    expect(result.diagnostics.map((diagnostic) => [diagnostic.location.source.documentId, diagnostic.presentation.parameters?.name])).toEqual([
      ["lint-root", "facade"]
    ]);
  });

  it("proves imported Record types and constructors against their exact aliases", async () => {
    const record = (id: string) => savedSource(id, `sha256:${id}`, "nui 1\nexport record Settings(width: number)");
    const source = [
      "nui 1",
      'import "./first.nui" as used',
      'import "./second.nui" as unused',
      "const optional: used::Settings? = none",
      "const settings: used::Settings = used::Settings(width: 10)"
    ].join("\n");
    const result = await lintFor(source, dependencyMap("lint-root", {
      "./first.nui": record("record-first"), "./second.nui": record("record-second")
    }));
    const from = source.indexOf("unused");
    expect(result.analysis.valid).toBe(true);
    const unused = provenUnusedMultiDocumentImports({graph:result.graph,moduleAnalysis:result.analysis});
    const directives = result.graph.nodes.get(result.graph.rootDocumentId)!.artifact.imports;
    expect(unused).toHaveLength(1);
    expect(unused[0]).toBe(directives.find(directive=>directive.alias==="unused"));
    expect(result.diagnostics).toEqual([expect.objectContaining({
      severity: "warning", code: "unused-import",
      location: {
        source: { kind: "root-current", documentId: "lint-root", sourceRevision: 2 },
        range: { from, to: from + "unused".length }
      }
    })]);
  });

  it("rejects a supplied index from a different graph and stale root and saved source identities", async () => {
    const source = 'nui 1\nimport "./library.nui" as library';
    const dependencies = dependencyMap("lint-root", { "./library.nui": library() });
    const { graph, analysis } = await buildFixture(source, dependencies);
    const other = await buildFixture(source, dependencies);
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph });
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis, occurrenceIndex: index })).toHaveLength(1);
    expect(provenUnusedMultiDocumentImports({graph,moduleAnalysis:analysis,occurrenceIndex:index})[0]).toBe(graph.nodes.get(graph.rootDocumentId)!.artifact.imports[0]);
    expect(provenUnusedMultiDocumentImports({graph,moduleAnalysis:other.analysis,occurrenceIndex:index})).toEqual([]);
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: other.analysis })).toEqual([]);
    expect(analyzeMultiDocumentLintDiagnostics({
      graph, moduleAnalysis: analysis, occurrenceIndex: buildMultiDocumentSemanticOccurrenceIndex({ graph: other.graph })
    })).toEqual([]);
    for (const [id, snapshot] of index.sourceByDocument) {
      const sourceByDocument = new Map(index.sourceByDocument);
      sourceByDocument.set(id, snapshot.kind === "root-current"
        ? { ...snapshot, sourceRevision: snapshot.sourceRevision + 1 }
        : { ...snapshot, savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:stale") });
      expect(analyzeMultiDocumentLintDiagnostics({
        graph, moduleAnalysis: analysis, occurrenceIndex: { ...index, sourceByDocument }
      })).toEqual([]);
      expect(provenUnusedMultiDocumentImports({ graph, moduleAnalysis:analysis, occurrenceIndex:{...index,sourceByDocument} })).toEqual([]);
    }
  });

  it("fails closed for missing, stale, cyclic, and invalid re-export proof", async () => {
    const missing = await lintFor(
      ["nui 1", "import \"./missing.nui\" as missing"].join("\n"),
      new Map()
    );
    expect(missing.graph.valid).toBe(false);
    expect(missing.diagnostics).toEqual([]);

    const unreadable = await lintFor(
      ["nui 1", "import \"./unreadable.nui\" as unreadable"].join("\n"),
      dependencyMap("lint-root", { "./unreadable.nui": { status: "failed", reason: "unreadable" } })
    );
    expect(unreadable.graph.valid).toBe(false);
    expect(unreadable.diagnostics).toEqual([]);

    const root = rootSource("lint-stale-root", [
      "nui 1",
      "import \"./a.nui\" as first",
      "import \"./b.nui\" as second"
    ].join("\n"));
    const staleGraph = await buildMultiDocumentImportGraph({
      root,
      loader: loaderFrom(new Map([
        [`${root.documentId}|./a.nui`, savedSource("same-library", "sha256:first", libraryText("First"))],
        [`${root.documentId}|./b.nui`, savedSource("same-library", "sha256:second", libraryText("Second"))]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(staleGraph.valid).toBe(false);
    expect(analyzeMultiDocumentLintDiagnostics({ graph: staleGraph })).toEqual([]);

    const cycleRoot = rootSource("lint-cycle-root", ["nui 1", "import \"./cycle.nui\" as cycle"].join("\n"));
    const cycle = savedSource("lint-cycle", "sha256:cycle", ["nui 1", "import \"./root.nui\" as root"].join("\n"));
    const cycleGraph = await buildMultiDocumentImportGraph({
      root: cycleRoot,
      loader: loaderFrom(new Map([
        [`${cycleRoot.documentId}|./cycle.nui`, cycle],
        [`${cycle.documentId}|./root.nui`, savedSource("lint-cycle-root", "sha256:cycle-root", cycleRoot.normalizedSource)]
      ])),
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(cycleGraph.valid).toBe(false);
    expect(analyzeMultiDocumentLintDiagnostics({ graph: cycleGraph })).toEqual([]);

    const invalidReExport = await lintFor([
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Missing"
    ].join("\n"), dependencyMap("lint-root", { "./library.nui": library() }));
    expect(invalidReExport.graph.valid).toBe(false);
    expect(invalidReExport.diagnostics).toEqual([]);

    const privateLibrary = savedSource("lint-private-library", "sha256:lint-private-library", [
      "nui 1",
      "module Private() {",
      "}"
    ].join("\n"));
    const privateReExport = await lintFor([
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Private"
    ].join("\n"), dependencyMap("lint-root", { "./library.nui": privateLibrary }));
    expect(privateReExport.graph.valid).toBe(false);
    expect(privateReExport.diagnostics).toEqual([]);

    const unresolvedMember = await lintFor([
      "nui 1",
      "import \"./library.nui\" as library",
      "instance use = library::Missing()"
    ].join("\n"), dependencyMap("lint-root", { "./library.nui": library() }));
    expect(unresolvedMember.graph.valid).toBe(true);
    expect(unresolvedMember.analysis.valid).toBe(false);
    expect(unresolvedMember.diagnostics).toEqual([]);
  });

  it("fails closed when the supplied semantic proof is invalid or stale", async () => {
    const source = ["nui 1", "import \"./library.nui\" as library"].join("\n");
    const fixture = await buildFixture(source, dependencyMap("lint-root", { "./library.nui": library() }));
    expect(analyzeMultiDocumentLintDiagnostics({
      graph: fixture.graph,
      moduleAnalysis: { ...fixture.analysis, valid: false }
    })).toEqual([]);
    expect(analyzeMultiDocumentLintDiagnostics({
      graph: fixture.graph,
      occurrenceIndex: {
        ...({ graph: fixture.graph, valid: false, sourceByDocument: new Map(), occurrences: [] })
      }
    })).toEqual([]);
  });
});

const libraryText = (name: string) => [
  "nui 1",
  `export module ${name}() {`,
  "}"
].join("\n");

const proof2350Library = "nui 1\nexport record Pair(x: number)";
const proof2350Cases = [
  ["coalesce", "maybe ?? for item in pairs { ctorLib::Pair(x: item.x + 1) }"],
  ["direct", "for item in pairs {\n    ctorLib::Pair(x: item.x + 1)\n  }"],
  ["unused-constructor", "for item in pairs {\n    typeLib::Pair(x: item.x + 1)\n  }"],
  ["two-branches", "if (true) {\n    for item in pairs { ctorLib::Pair(x: item.x + 1) }\n  } else {\n    for item in pairs { typeLib::Pair(x: item.x + 2) }\n  }"]
] as const;
const proof2350Source = (initializer: string) => [
  "nui 1",
  'import "./lib.nui" as typeLib',
  'import "./lib.nui" as ctorLib',
  'import "./lib.nui" as unusedLib',
  "export module Anchor() {", "}", "example {",
  "  const pairs: typeLib::Pair[] = [typeLib::Pair(x: 1)]",
  "  const maybe: typeLib::Pair[]? = none",
  "  const mapped: typeLib::Pair[] = " + initializer,
  "}"
].join("\n");
const proof2350Importer = [
  "nui 1", 'import "./normal.nui" as normal',
  'import "./lib.nui" as importerUnused', "instance a = normal::Anchor()"
].join("\n");

it.each(proof2350Cases)("#2350 authored proof probe core %s", async (name, initializer) => {
  const text = proof2350Source(initializer);
  const root = rootSource("proof-normal", text, 2);
  const importer = rootSource("proof-importer", proof2350Importer, 2);
  const lib = savedSource("proof-lib", "sha256:proof-lib", proof2350Library);
  const normal = savedSource("proof-normal", "sha256:proof-normal", text);
  const loader = loaderFrom(new Map([
    ["proof-normal|./lib.nui", lib], ["proof-importer|./lib.nui", lib], ["proof-importer|./normal.nui", normal]
  ]));
  const cache = new SavedDocumentArtifactCache();
  const common = { loader, cache, declarationContributors: [moduleDeclarationContributor] };
  const authored = await buildMultiDocumentImportGraph({ ...common, root });
  const authoredNode = authored.nodes.get(root.documentId)!;
  const artifact = authoredNode.artifact;
  const assigned = artifact.statementIdByStatementIndex;
  const formal = await buildMultiDocumentImportGraph({ ...common, root, rootPurpose: "formal-output",
    rootStatementIdByStatementIndex: assigned });
  const saved = await buildMultiDocumentImportGraph({ ...common, root: importer,
    savedDependencyStatementIdsForDocument: snapshot =>
      snapshot.documentId === normal.documentId && snapshot.normalizedSource === normal.normalizedSource &&
        snapshot.savedSourceFingerprint === normal.savedSourceFingerprint ? assigned : undefined });
  expect(authored.rootSource).toBe(root);
  expect(formal.rootSource).toBe(root);
  expect(saved.rootSource).toBe(importer);
  const record = authored.nodes.get(lib.documentId)?.artifact.sourceLexicalNamespace.recordSemanticAnalysis
    ?.definitionsByStatementIndex.get(1);
  expect(record).toMatchObject({ name: "Pair" });
  for (const [mode, graph] of [["authoring", authored], ["formal", formal], ["saved", saved]] as const) {
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    expect(graph.valid).toBe(true);
    expect(analysis.valid).toBe(true);
    expect(graph.diagnostics).toEqual([]);
    expect(analysis.diagnostics).toEqual([]);
    const node = graph.nodes.get(root.documentId)!;
    const a = node.artifact;
    expect(node.valid).toBe(true);
    expect(a.source).toEqual(mode === "saved" ? normal : root);
    expect(graph.nodes.get(lib.documentId)?.artifact.source).toEqual(lib);
    expect(a.imports.map(directive => [
      directive.alias, directive.identity.documentId, directive.identity.localIdentity, directive.aliasLocation.range
    ])).toEqual(["typeLib", "ctorLib", "unusedLib"].map((alias, i) => {
      const from = text.indexOf(" as " + alias) + 4;
      return [alias, root.documentId, assigned.get(i + 1), { from, to: from + alias.length }];
    }));
    expect(node.imports.map(edge => edge.targetDocumentId)).toEqual(Array(3).fill(lib.documentId));
    const lint = analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis });
    const expectedUnused = [
      ...(mode === "saved" ? ["importerUnused"] : []),
      ...(name === "coalesce" ? [] : name === "unused-constructor" ? ["ctorLib", "unusedLib"] : ["unusedLib"])
    ];
    expect.soft(lint.map(row => row.presentation.parameters?.name)).toEqual(expectedUnused);
    for (const alias of expectedUnused) {
      const independent = alias === "importerUnused";
      const observedText = independent ? proof2350Importer : text;
      const from = observedText.indexOf(" as " + alias) + 4;
      expect.soft(lint.find(row => row.presentation.parameters?.name === alias)).toMatchObject({
        code: "unused-import", severity: "warning", location: {
        source: sourceIdentityOf(independent ? importer : mode === "saved" ? normal : root),
        range: { from, to: from + alias.length }
      } });
    }

    const index = artifact.parsed.statements.findIndex(statement => statement.name === "mapped");
    expect(index).toBeGreaterThan(0);
    const id = assigned.get(index);
    expect(id).toBeTruthy();
    const rootBodies = analysis.analysesByDocument.get(root.documentId)!.mappedRecordCollectionBodies;
    if (mode !== "authoring") {
      expect(a.authoredStatementIds).toEqual(assigned);
      expect([...a.statementIdByStatementIndex.values()]).not.toContain(id);
      expect(a.parsed.statements.some(statement => statement.name === "mapped")).toBe(false);
      expect(rootBodies).toEqual([]);
      if (mode === "saved") {
        const instance = analysis.analysesByDocument.get(importer.documentId)?.instances[0];
        expect(instance?.name).toBe("a");
        expect(instance?.calleeResolution).toBe("resolved");
        expect(instance?.callee?.definitionIdentity).toEqual({
          documentId: root.documentId, localIdentity: assigned.get(4)
        });
      }
      continue;
    }
    const collection = a.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(id!);
    expect(collection).toMatchObject({ statementId: id, statementIndex: index, name: "mapped", ownerModuleDefinitionStatementIndex: null });
    const value = collection?.value;
    if (!value) throw new Error("missing authored collection value");
    type Value = typeof value;
    type MapSite = Extract<Value, { kind: "map" }>;
    const mapSites = (v: Value): MapSite[] => {
      switch (v.kind) {
        case "map": return [v];
        case "coalesce": return [...mapSites(v.left), ...mapSites(v.right)];
        case "if": return [...mapSites(v.thenValue), ...mapSites(v.elseValue)];
        case "match": return v.arms.flatMap(arm => mapSites(arm.value));
        default: return [];
      }
    };
    expect(value.kind).toBe(name === "coalesce" ? "coalesce" : name === "two-branches" ? "if" : "map");
    const sites = mapSites(value);
    const statement = a.parsed.statements[index]!;
    const authoredText = a.parsed.logicalStatementByRangeFrom.get(statement.documentRange.from)!.logicalText;
    const constructors = name === "two-branches" ? ["ctorLib", "typeLib"] :
      [name === "unused-constructor" ? "typeLib" : "ctorLib"];
    expect(sites).toHaveLength(constructors.length);
    expect(new Set(sites.map(site => JSON.stringify(site.bodySpan))).size).toBe(constructors.length);
    for (const [i, site] of sites.entries()) {
      const constructor = constructors[i]!;
      const expected = `${constructor}::Pair(x: item.x + ${i + 1})`;
      const start = authoredText.indexOf(expected);
      expect(start).toBeGreaterThan(0);
      expect(site.bodySpan).toEqual({ start, end: start + expected.length });
      expect(site.sourceElementType).toMatchObject({ kind: "record", identity: record!.statementId });
      expect(site.resultElementType).toMatchObject({ kind: "record", identity: record!.statementId });
      const checked = rootBodies.filter(body => body.statementId === id && body.statementIndex === index &&
        body.sourceTypeIdentity === record!.statementId && body.resultTypeIdentity === record!.statementId &&
        body.expression.span.start === start && body.expression.span.end === start + expected.length);
      // Base's coalesce shape is valid but has no checked map body. A future
      // collector must withhold the affected node's unused conclusion here.
      if (name === "coalesce") expect(checked).toEqual([]);
      else expect(checked).toEqual([expect.objectContaining({ binderId: site.binderId,
        expression: expect.objectContaining({ kind: "constructor", constructor: expect.objectContaining({
          name: `${constructor}::Pair`, targetTypeIdentity: record!.statementId
        }) })
      })]);
    }
    expect(rootBodies).toHaveLength(name === "coalesce" ? 0 : constructors.length);
    if (name === "two-branches") expect(rootBodies[0]!.binderId).toBe(rootBodies[1]!.binderId);
  }
});

const adapter2350Graphs = async (text: string, revision = 2, fingerprint = "sha256:adapter-normal") => {
  const authoredRoot = rootSource("adapter-normal", text, revision);
  const importer = rootSource("adapter-importer", proof2350Importer, revision);
  const normal = savedSource("adapter-normal", fingerprint, text);
  const lib = savedSource("adapter-lib", "sha256:adapter-lib", proof2350Library);
  const baseLoader = loaderFrom(new Map([
    ["adapter-normal|./lib.nui", lib], ["adapter-importer|./lib.nui", lib], ["adapter-importer|./normal.nui", normal]
  ]));
  const loader = { loadSavedDependency: vi.fn(baseLoader.loadSavedDependency) };
  const common = { loader, cache: new SavedDocumentArtifactCache(), declarationContributors: [moduleDeclarationContributor] };
  const authoring = await buildMultiDocumentImportGraph({ ...common, root: authoredRoot });
  const ids = authoring.nodes.get(normal.documentId)!.artifact.statementIdByStatementIndex;
  const formal = await buildMultiDocumentImportGraph({ ...common, root: authoredRoot, rootPurpose: "formal-output",
    rootStatementIdByStatementIndex: ids });
  const saved = await buildMultiDocumentImportGraph({ ...common, root: importer,
    savedDependencyStatementIdsForDocument: snapshot => snapshot === normal ? ids : undefined });
  return { authoring, formal, saved, authoredRoot, normal, importer, lib, loader, ids };
};

it.each(proof2350Cases)("#2350 authored adapter preserves checked bodies and exact authored identity: %s", async (name, initializer) => {
  const text = proof2350Source(initializer) + "\nconst retained: number = 17";
  const { authoring, formal, saved, authoredRoot, normal, importer, lib, loader, ids } = await adapter2350Graphs(text);
  const authoredNode = authoring.nodes.get(normal.documentId)!;
  const authoredIndex = authoredNode.artifact.parsed.statements.findIndex(s => s.name === "mapped");
  const statementId = ids.get(authoredIndex);
  expect(statementId).toBeTruthy();
  const nominal = authoring.nodes.get(lib.documentId)?.artifact.sourceLexicalNamespace.recordSemanticAnalysis
    ?.definitionsByStatementIndex.get(1)?.statementId;
  expect(nominal).toBeTruthy();
  const logicalText = authoredNode.artifact.parsed.logicalStatementByRangeFrom
    .get(authoredNode.artifact.parsed.statements[authoredIndex]!.documentRange.from)!.logicalText;
  const constructors = name === "two-branches" ? ["ctorLib", "typeLib"] :
    [name === "unused-constructor" ? "typeLib" : "ctorLib"];
  const expected = constructors.map((constructor, index) => {
    const call = `${constructor}::Pair(x: item.x + ${index + 1})`;
    const start = logicalText.indexOf(call);
    expect(start).toBeGreaterThan(0);
    return { name: `${constructor}::Pair`, start, end: start + call.length };
  });
  const loads = loader.loadSavedDependency.mock.calls.slice();
  for (const [mode, graph] of [["authoring", authoring], ["projected", formal], ["projected", saved]] as const) {
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    expect(graph.valid).toBe(true);
    expect(analysis.valid).toBe(true);
    const node = graph.nodes.get(normal.documentId)!;
    const artifact = node.artifact;
    const original = analysis.analysesByDocument.get(normal.documentId)!;
    if (mode === "projected") {
      expect(artifact.parsed.statements.some(s => s.name === "mapped")).toBe(false);
      expect(original.mappedRecordCollectionBodies).toEqual([]);
    }
    const found = analyzeAuthoredModuleSemanticsForLint(graph, analysis, normal.documentId);
    expect(found.status).toBe("available");
    if (found.status !== "available") throw new Error("missing exact authored analysis");
    expect(found.mode).toBe(mode);
    expect(found.source).toBe(graph === saved ? normal : authoredRoot);
    expect(found.parsed.sourceMap).toBe(artifact.parsed.sourceMap);
    expect(found.statementIdByStatementIndex.get(authoredIndex)).toBe(statementId);
    expect(found.parsed.statements[authoredIndex]?.name).toBe("mapped");
    expect(found.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(statementId!))
      .toMatchObject({ statementId, statementIndex: authoredIndex, name: "mapped", ownerModuleDefinitionStatementIndex: null });
    if (mode === "authoring") {
      expect(found.analysis).toBe(original);
      expect(found.sourceLexicalNamespace).toBe(artifact.sourceLexicalNamespace);
      expect(artifact.authoredLintSource).toBeUndefined();
    } else {
      expect(found.parsed).toBe(artifact.authoredLintSource?.parsed);
      const retained = found.parsed.statements.findIndex(s => s.name === "retained");
      const projected = artifact.parsed.statements.findIndex(s => s.name === "retained");
      expect(retained).toBeGreaterThan(projected);
      expect(found.statementIdByStatementIndex.get(retained)).toBe(artifact.statementIdByStatementIndex.get(projected));
    }
    const bodies = found.analysis.mappedRecordCollectionBodies;
    expect(bodies).toHaveLength(name === "coalesce" ? 0 : expected.length);
    if (name !== "coalesce") {
      for (const { name: constructor, start, end } of expected) {
        const matches = bodies.filter(body => body.expression.span.start === start && body.expression.span.end === end);
        expect(matches).toEqual([expect.objectContaining({
          statementId, statementIndex: authoredIndex, sourceTypeIdentity: nominal, resultTypeIdentity: nominal,
          expression: expect.objectContaining({ kind: "constructor",
            constructor: expect.objectContaining({ name: constructor, targetTypeIdentity: nominal }) })
        })]);
      }
    }
    if (name === "two-branches") expect(bodies[0]!.binderId).toBe(bodies[1]!.binderId);
    expect(analyzeAuthoredModuleSemanticsForLint(graph, analysis, normal.documentId)).toBe(found);
    expect(graph.nodes.get(normal.documentId)?.artifact).toBe(artifact);
    expect(analysis.analysesByDocument.get(normal.documentId)).toBe(original);
    if (graph === saved) {
      const independent = analyzeAuthoredModuleSemanticsForLint(graph, analysis, importer.documentId);
      expect(independent).toMatchObject({ status: "available", mode: "authoring", analysis: analysis.root });
      expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis })).toContainEqual(
        expect.objectContaining({ presentation: expect.objectContaining({ parameters: { name: "importerUnused" } }) })
      );
    }
  }
  expect(loader.loadSavedDependency.mock.calls).toEqual(loads);
});

it("#2350 authored adapter rejects stale proofs and memoizes the invalid omitted node only", async () => {
  const text = proof2350Source("for item in pairs { ctorLib::Unknown(x: item.x) }");
  const { saved, formal, normal, importer } = await adapter2350Graphs(text);
  const analysis = analyzeMultiDocumentModuleSemantics(saved);
  expect(saved.valid).toBe(true);
  expect(analysis.valid).toBe(true);
  const invalid = analyzeAuthoredModuleSemanticsForLint(saved, analysis, normal.documentId);
  expect(invalid.status).toBe("incomplete");
  expect(analyzeAuthoredModuleSemanticsForLint(saved, analysis, normal.documentId)).toBe(invalid);
  expect(analyzeAuthoredModuleSemanticsForLint(saved, analysis, importer.documentId).status).toBe("available");
  expect(analyzeAuthoredModuleSemanticsForLint(formal, analysis, normal.documentId).status).toBe("unavailable");
  expect(analyzeAuthoredModuleSemanticsForLint(saved, { ...analysis }, normal.documentId).status).toBe("unavailable");
  const other = await adapter2350Graphs(text, 3, "sha256:replacement");
  expect(analyzeAuthoredModuleSemanticsForLint(other.saved, analysis, normal.documentId).status).toBe("unavailable");
  const analyzed = analyzeMultiDocumentModuleSemantics(other.saved);
  expect(analyzeAuthoredModuleSemanticsForLint(saved, analyzed, normal.documentId).status).toBe("unavailable");
});

it("#2350 authored adapter retains nothing for a projected no-import example and reuses no-example analysis", async () => {
  const empty = rootSource("adapter-empty", "nui 1\nexample {\n  const test: number = 7\n}");
  const graph = await buildMultiDocumentImportGraph({ root: empty, rootPurpose: "formal-output", loader: loaderFrom(new Map()) });
  expect(graph.valid).toBe(true);
  expect(graph.nodes.get(empty.documentId)?.artifact.authoredLintSource).toBeUndefined();
  const result = analyzeMultiDocumentModuleSemantics(graph);
  expect(analyzeAuthoredModuleSemanticsForLint(graph, result, empty.documentId).status).toBe("unavailable");
  const fixture = await buildFixture('nui 1\nimport "./test.nui" as test', dependencyMap("lint-root", { "./test.nui": library() }));
  const node = fixture.graph.nodes.get(fixture.root.documentId)!;
  expect(node.artifact.authoredLintSource).toBeUndefined();
  const available = analyzeAuthoredModuleSemanticsForLint(fixture.graph, fixture.analysis, fixture.root.documentId);
  expect(available.status).toBe("available");
  if (available.status === "available") expect(available.analysis).toBe(fixture.analysis.root);
});

it("#2350 authored adapter reuses defining Module and Record default objects of the saved graph", async () => {
  const source = ["nui 1", 'import "./lib.nui" as saved', "example {",
    "  instance Example = saved::Use(s: saved::Options())", "}", "const keep: number = 1"].join("\n");
  const root = rootSource("adapter-default-root", source, 9);
  const lib = savedSource("adapter-default-lib", "sha256:defaults", [
    "nui 1", "const offset: number = 5", "export record Options(width: number = offset + 2)",
    "export module Use(s: Options) {", "  point Mark = coordinate(x: s.width, y: 0)", "}"
  ].join("\n"));
  const loader = { loadSavedDependency: vi.fn(loaderFrom(dependencyMap(String(root.documentId), { "./lib.nui": lib })).loadSavedDependency) };
  const graph = await buildMultiDocumentImportGraph({ root, rootPurpose: "formal-output",
    loader, declarationContributors: [moduleDeclarationContributor] });
  expect(graph.valid).toBe(true);
  const analysis = analyzeMultiDocumentModuleSemantics(graph);
  expect(analysis.valid).toBe(true);
  expect(analysis.root?.instances).toEqual([]);
  const defining = analysis.analysesByDocument.get(lib.documentId)!;
  const defaults = [...defining.recordDefaults?.values() ?? []];
  expect(defaults).toHaveLength(1);
  const definition = defining.definitions.find(item => item.name === "Use")!;
  const view = analyzeAuthoredModuleSemanticsForLint(graph, analysis, root.documentId);
  expect(view.status).toBe("available");
  if (view.status !== "available") throw new Error("missing exact authored Module");
  expect(view.analysis.instances).toHaveLength(1);
  const instance = view.analysis.instances[0]!;
  expect(instance.name).toBe("Example");
  expect(instance.callee?.definition).toBe(definition);
  expect(instance.callee?.definitionIdentity).toEqual(definition.identity);
  expect(instance.parameterBindings[0]?.value).toMatchObject({
    kind: "record", reference: { constructor: { name: "saved::Options",
      fields: [expect.objectContaining({ fieldName: "width", defaultOrigin: expect.anything() })] } }
  });
  expect(analysis.analysesByDocument.get(lib.documentId)).toBe(defining);
  expect(loader.loadSavedDependency).toHaveBeenCalledTimes(1);
  expect(analyzeAuthoredModuleSemanticsForLint(graph, analysis, root.documentId)).toBe(view);
});

it("#2350 role receipts distinguish field, array parameter, constructor, facade and unused aliases", async () => {
  const id = "roles";
  const text = [
    "nui 1",
    'import "./facade.nui" as fieldLib',
    'import "./lib.nui" as parameterLib',
    'import "./lib.nui" as typeLib',
    'import "./lib.nui" as ctorLib',
    'import "./lib.nui" as unusedLib',
    "record Wrapper(items: fieldLib::Pair?[])",
    "module Consume(values: parameterLib::Pair[]?) {",
    "}",
    "const pair: typeLib::Pair = ctorLib::Pair(x: 3)"
  ].join("\n");
  const lib = savedSource("roles-lib", "sha256:roles-lib", proof2350Library);
  const facade = savedSource("roles-facade", "sha256:roles-facade", [
    "nui 1", 'import "./lib.nui" as forwardLib', "export forwardLib::Pair"
  ].join("\n"));
  const { graph, analysis, diagnostics } = await lintFor(text, new Map([
    [id + "|./facade.nui", facade], [id + "|./lib.nui", lib], ["roles-facade|./lib.nui", lib]
  ]), id);
  expect(graph.diagnostics).toEqual([]);
  expect(analysis.diagnostics).toEqual([]);
  expect(analysis.valid).toBe(true);
  const from = text.indexOf("unusedLib");
  expect(diagnostics).toEqual([expect.objectContaining({
    code: "unused-import", severity: "warning",
    location: { source: sourceIdentityOf(graph.rootSource), range: { from, to: from + "unusedLib".length } },
    presentation: { key: "diagnostic.unused-import", parameters: { name: "unusedLib" } }
  })]);
});

it("#2350 unproved Record carry withholds only its own saved node", async () => {
  const source = [
    "nui 1", 'import "./lib.nui" as carryLib', 'import "./lib.nui" as otherAlias',
    "export module Anchor() {", "}",
    "const seed: carryLib::Pair = carryLib::Pair(x: 1)",
    "for i in range(min: 0, max: 0, step: 1) carry a: carryLib::Pair[] = [seed] {",
    "  next a = [seed]",
    "}"
  ].join("\n");
  const { saved } = await adapter2350Graphs(source);
  const analysis = analyzeMultiDocumentModuleSemantics(saved);
  expect(saved.diagnostics).toEqual([]);
  expect(analysis.diagnostics).toEqual([]);
  expect(analysis.valid).toBe(true);
  const node = [...saved.nodes.values()].find(value => value.artifact.source.normalizedSource === source);
  const authoredCarry = node?.artifact.parsed.statements.find(statement =>
    statement.kind === "element" && !!statement.forCarries?.length);
  expect(authoredCarry).toMatchObject({ forCarries: [{ name: "a", valueType: { kind: "array",
    elementType: { kind: "record", name: "carryLib::Pair" } } }] });
  expect(analyzeMultiDocumentLintDiagnostics({ graph: saved, moduleAnalysis: analysis })
    .map(row => [row.location.source.documentId, row.presentation.parameters?.name]))
    .toEqual([[saved.rootDocumentId, "importerUnused"]]);
});

it("#2350 replayed Record default is owned by its saved defining document, never a caller alias", async () => {
  const root = [
    "nui 1", 'import "./wrapper.nui" as wrapper', 'import "./lib.nui" as defaultCtor',
    "const actual: wrapper::Wrapper = wrapper::Wrapper()"
  ].join("\n");
  const wrapper = [
    "nui 1", 'import "./lib.nui" as defaultType', 'import "./lib.nui" as defaultCtor',
    'import "./lib.nui" as unusedDefinitionAlias',
    "export record Wrapper(value: defaultType::Pair = defaultCtor::Pair(x: 42))"
  ].join("\n");
  const lib = savedSource("defaults-lib", "sha256:defaults-lib", proof2350Library);
  const { graph, analysis, diagnostics } = await lintFor(root, new Map([
    ["defaults-root|./wrapper.nui", savedSource("wrapper", "sha256:wrapper", wrapper)],
    ["defaults-root|./lib.nui", lib], ["wrapper|./lib.nui", lib]
  ]), "defaults-root");
  expect(graph.diagnostics).toEqual([]);
  expect(analysis.diagnostics).toEqual([]);
  expect(analysis.valid).toBe(true);
  expect(analysis.analysesByDocument.get(documentIdFromHost("wrapper"))?.recordDefaults?.size).toBe(1);
  expect(diagnostics.map(row => [row.location.source.documentId, row.presentation.parameters?.name])).toEqual([
    ["defaults-root", "defaultCtor"], ["wrapper", "unusedDefinitionAlias"]
  ]);
});

it("#2350 checks both authored match-arm map sites with the same binder", async () => {
  const source = proof2350Source(
    "match selector { @left => for item in pairs { ctorLib::Pair(x: item.x + 1) } @right => for item in pairs { typeLib::Pair(x: item.x + 2) } }"
  ).replace("  const mapped:", "  const selector: choice(left, right) = @left\n  const mapped:");
  const { saved, authoring, formal, normal, authoredRoot, importer } = await adapter2350Graphs(source);
  for (const graph of [authoring, formal, saved]) {
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    const view = analyzeAuthoredModuleSemanticsForLint(graph, analysis, normal.documentId);
    expect(graph.diagnostics).toEqual([]);
    expect(analysis.diagnostics).toEqual([]);
    expect(view.status).toBe("available");
    if (view.status !== "available") throw new Error("missing exact authored map");
    expect(view.mode).toBe(graph === authoring ? "authoring" : "projected");
    expect(view.source).toBe(graph === saved ? normal : authoredRoot);
    const rows = view.analysis.mappedRecordCollectionBodies;
    expect(rows).toHaveLength(2);
    expect(rows[0]?.binderId).toBe(rows[1]?.binderId);
    expect(rows[0]?.expression.span).not.toEqual(rows[1]?.expression.span);
    const expectedAliases = graph === saved ? ["importerUnused", "unusedLib"] : ["unusedLib"];
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis })).toEqual(expectedAliases.map(alias => {
      const own = alias === "importerUnused";
      const text = own ? proof2350Importer : source;
      const authority = own ? importer : graph === saved ? normal : authoredRoot;
      const from = text.indexOf(" as " + alias) + 4;
      return expect.objectContaining({
        code: "unused-import", severity: "warning",
        presentation: { key: "diagnostic.unused-import", parameters: { name: alias } },
        location: { source: sourceIdentityOf(authority), range: { from, to: from + alias.length } }
      });
    }));
  }
});

it("#2350 checks an uninstantiated Module's Record map without borrowing a root body", async () => {
  const source = [
    "nui 1",
    'import "./lib.nui" as typeLib',
    'import "./lib.nui" as ctorLib',
    'import "./lib.nui" as unusedLib',
    "export module Anchor() {",
    "  const pairs: typeLib::Pair[] = [typeLib::Pair(x: 1)]",
    "  const mapped: typeLib::Pair[] = for item in pairs { ctorLib::Pair(x: item.x + 1) }",
    "}"
  ].join("\n");
  const { saved, authoring, normal } = await adapter2350Graphs(source);
  for (const graph of [authoring, saved]) {
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    expect(analysis.diagnostics).toEqual([]);
    const semantic = analysis.analysesByDocument.get(normal.documentId)!;
    expect(semantic.instances).toEqual([]);
    expect(semantic.mappedRecordCollectionBodies).toEqual([]);
    expect(semantic.definitions[0]?.mappedRecordCollectionBodies).toHaveLength(1);
    expect(analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis })
      .map(row => row.presentation.parameters?.name))
      .toEqual(graph === authoring ? ["unusedLib"] : ["importerUnused", "unusedLib"]);
  }
});

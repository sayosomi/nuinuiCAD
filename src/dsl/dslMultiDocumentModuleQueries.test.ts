import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslModuleExportDocumentationHoverTarget, queryDslCompletion, type DslCompletionQueryResult } from "@nuinuicad/nui-language";
import { queryDslSignatureHelp, type DslSignatureHelpQueryResult } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  moduleDeclarationContributor
} from "@nuinuicad/nui-language/workspace";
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
import { moduleSemanticIdentityKey, type ResolvedModuleExport, type ModuleDocumentationMetadata } from "@nuinuicad/nui-language";

const rootSource = (source: string): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost("query-root"),
  normalizedSource: source,
  sourceRevision: 1
});

const savedSource = (
  id: string,
  fingerprint: string,
  source: string
): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint),
  normalizedSource: source
});

const loaderFrom = (
  entries: ReadonlyMap<string, DependencySavedSourceSnapshot>
): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, validatedRelativePath): Promise<SavedDependencyLoadResult> {
    const snapshot = entries.get(`${importerDocumentId}|${validatedRelativePath}`);
    return snapshot ? { status: "loaded", snapshot } : { status: "failed", reason: "missing" };
  }
});

const compileImported = async (
  source: string,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot>
) => {
  const root = rootSource(source);
  const graph = await buildMultiDocumentImportGraph({
    root,
    stagedAuthoredEndpoint: true,
    loader: loaderFrom(dependencies),
    declarationContributors: [moduleDeclarationContributor]
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const context = createModuleRuntimeContext(graph, semantics);
  const rootNode = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    stagedRootScalarReferenceRoles: true,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context
  });
  return { compiled, context };
};

const edgeExportLibrarySource = [
  "nui 1",
  "",
  "export module ExportLine() {",
  "  line side = segment(",
  "    start: (0, 0),",
  "    end: (10, 0),",
  "  )",
  "  export { side: side }",
  "}"
].join("\n");

const edgeExportLibraryWithPaddingSource = [
  "nui 1",
  "",
  "export module ExportLine() {",
  "  point padding = coordinate(x: 100, y: 100)",
  "  line side = segment(",
  "    start: (0, 0),",
  "    end: (10, 0),",
  "  )",
  "  export { side: side }",
  "}"
].join("\n");

const edgeExportFlatRootSource = [
  "nui 1",
  'import "./edge_export_lib.nui" as lib',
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
].join("\n");

const edgeExportRootSource = [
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
].join("\n");

const statementIndexForName = (
  statements: readonly { readonly name?: string }[],
  name: string
) => statements.findIndex(statement => statement.name === name);

const importedEdgeOwnerEvidence = async (source: string, libraryText = edgeExportLibrarySource) => {
  const library = savedSource(
    "query-edge-export-library",
    `sha256:query-edge-export-library:${libraryText.includes("point padding") ? "padding" : "plain"}`,
    libraryText
  );
  const { compiled, context } = await compileImported(source, new Map([
    [`${documentIdFromHost("query-root")}|./edge_export_lib.nui`, library]
  ]));
  const rootDocument = context.documentFor(context.rootDocumentId)!;
  const libraryDocument = context.documentFor(library.documentId)!;
  const definition = libraryDocument.moduleSemanticAnalysis.definitions.find(candidate => candidate.name === "ExportLine");
  const exported = definition?.exports.find(candidate => candidate.kind === "geometry" && candidate.name === "side");
  const materializedEntries = compiled.moduleMaterialization?.executionStatements ?? [];
  const typeForOwnerId = (ownerId: string) => {
    const entry = materializedEntries.find(candidate =>
      candidate.sourceStatementId === ownerId || candidate.runtimeElementId === ownerId
    );
    const sourceElement = [...compiled.sourceElementsByStatementIndex.values()].find(element => element.id === ownerId);
    const documentElement = compiled.document?.elements.find(element => element.id === ownerId);
    return entry?.type ?? sourceElement?.type ?? documentElement?.type ?? null;
  };
  const ownerEvidenceFor = (target: { source: string; ownerId: string }) => {
    const instanceName = /^([^.]+)\.side#/.exec(target.source)?.[1] ?? null;
    const instanceStatementIndex = instanceName === null
      ? -1
      : statementIndexForName(rootDocument.statements, instanceName);
    const instanceStatementId = instanceStatementIndex < 0
      ? undefined
      : rootDocument.statementIdByStatementIndex.get(instanceStatementIndex);
    const entry = exported && instanceStatementId
      ? materializedEntries.find(candidate =>
        candidate.origin?.kind === "moduleBody" &&
        candidate.sourceStatementId === exported.exportedStatementId &&
        candidate.instancePath.length === 1 &&
        candidate.instancePath[0] === instanceStatementId
      )
      : undefined;
    const rootOwnerStatementIndex = [...rootDocument.statementIdByStatementIndex.entries()]
      .find(([, statementId]) => statementId === target.ownerId)?.[0] ?? null;
    return {
      source: target.source,
      ownerId: target.ownerId,
      resolvedElementType: typeForOwnerId(target.ownerId),
      rootOwnerStatementIndex,
      instanceName,
      instanceStatementIndex,
      entry: entry ? {
        sourceStatementId: entry.sourceStatementId,
        sourceStatementIndex: entry.sourceStatementIndex,
        runtimeElementId: entry.runtimeElementId,
        type: entry.type,
        instancePath: entry.instancePath,
        runtimeIdentity: entry.runtimeIdentity,
        documentProvenance: {
          rootDocumentId: rootDocument.documentId,
          rootSourceIdentity: rootDocument.sourceIdentity,
          importedDocumentId: libraryDocument.documentId,
          importedSourceIdentity: libraryDocument.sourceIdentity,
          sourceDocumentId: entry.origin?.sourceDocumentId,
          sourceIdentity: entry.origin?.sourceIdentity,
          source: entry.origin?.source,
          moduleDefinitionDocumentId: entry.origin?.moduleDefinitionDocumentId,
          moduleDefinitionIdentity: entry.origin?.moduleDefinitionIdentity
        }
      } : null
    };
  };
  const sourceRecipe = compiled.transformationRecipes?.find(recipe =>
    recipe.construction === "edge" && recipe.targets.some(target => target.source.includes(".side#"))
  );
  const runtimeRecipe = compiled.runtimeTransformationRecipes?.find(recipe =>
    recipe.construction === "edge" && recipe.targets.some(target => target.source.includes(".side#"))
  );
  const namedIndices = ["unrelated", "spacer", "bottom", "concave_notch", "first", "second"];
  const namedStatementIndex = (name: string) => {
    const index = statementIndexForName(rootDocument.statements, name);
    return index < 0 ? null : index;
  };
  return {
    rootDocumentId: rootDocument.documentId,
    rootSourceIdentity: rootDocument.sourceIdentity,
    rootStatementIndices: Object.fromEntries(namedIndices.map(name => [name, namedStatementIndex(name)])),
    rootStatementIdsByIndex: Object.fromEntries(rootDocument.statementIdByStatementIndex),
    importedDocumentId: libraryDocument.documentId,
    importedSourceIdentity: libraryDocument.sourceIdentity,
    exportedStatementIndex: exported?.exportedStatementIndex ?? null,
    exportedStatementId: exported?.exportedStatementId ?? null,
    exportedIdentity: exported?.exportedIdentity ?? null,
    entrySourceProjectionStatementId: exported
      ? libraryDocument.statementIdByStatementIndex.get(exported.exportedStatementIndex) ?? null
      : null,
    diagnostics: compiled.diagnostics
      .filter(diagnostic => diagnostic.code === "transformation-target-kind-incompatible")
      .map(diagnostic => diagnostic.code),
    sourceRecipeTargets: (sourceRecipe?.targets ?? []).map(ownerEvidenceFor),
    runtimeRecipeTargets: (runtimeRecipe?.targets ?? []).map(ownerEvidenceFor),
    sourceTargets: (sourceRecipe?.targets ?? []).filter(target => target.source.includes(".side#"))
      .map(ownerEvidenceFor),
    runtimeTargets: (runtimeRecipe?.targets ?? []).filter(target => target.source.includes(".side#"))
      .map(ownerEvidenceFor)
  };
};

const compactImportedEdgeOwnerEvidence = (
  result: Awaited<ReturnType<typeof importedEdgeOwnerEvidence>>
) => ({
  rootDocumentId: result.rootDocumentId,
  rootSourceIdentity: result.rootSourceIdentity,
  rootStatementIndices: result.rootStatementIndices,
  rootStatementIdsByIndex: result.rootStatementIdsByIndex,
  importedDocumentId: result.importedDocumentId,
  importedSourceIdentity: result.importedSourceIdentity,
  exportedStatementIndex: result.exportedStatementIndex,
  exportedStatementId: result.exportedStatementId,
  exportedIdentity: result.exportedIdentity,
  entrySourceProjectionStatementId: result.entrySourceProjectionStatementId,
  diagnostics: result.diagnostics,
  sourceRecipeTargets: result.sourceRecipeTargets.map(target => ({
    source: target.source,
    ownerId: target.ownerId,
    resolvedElementType: target.resolvedElementType,
    rootOwnerStatementIndex: target.rootOwnerStatementIndex
  })),
  runtimeRecipeTargets: result.runtimeRecipeTargets.map(target => ({
    source: target.source,
    ownerId: target.ownerId,
    resolvedElementType: target.resolvedElementType
  })),
  sourceTargets: result.sourceTargets.map(target => ({
    source: target.source,
    ownerId: target.ownerId,
    resolvedElementType: target.resolvedElementType,
    rootOwnerStatementIndex: target.rootOwnerStatementIndex,
    instanceName: target.instanceName,
    entry: target.entry && {
      sourceStatementId: target.entry.sourceStatementId,
      sourceStatementIndex: target.entry.sourceStatementIndex,
      runtimeElementId: target.entry.runtimeElementId,
      type: target.entry.type,
      instancePath: target.entry.instancePath,
      documentProvenance: target.entry.documentProvenance
    }
  })),
  runtimeTargets: result.runtimeTargets.map(target => ({
    source: target.source,
    ownerId: target.ownerId,
    resolvedElementType: target.resolvedElementType,
    entryRuntimeElementId: target.entry?.runtimeElementId ?? null
  }))
});

const compileLocal = (source: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
  return compileDslDocument(source, {
    preparsed: parsed,
    sourceRevision: 1,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `query-local:${index}`]))
  });
};

const completionAt = (
  source: string,
  compiled: ReturnType<typeof compileDslDocument>,
  marker: string,
  offset = marker.length
): DslCompletionQueryResult | null => {
  const position = source.indexOf(marker) + offset;
  return queryDslCompletion({
    source: { normalizedSource: source, sourceRevision: 1 },
    position,
    semantic: { sourceRevision: 1, compiled }
  });
};

const signatureAt = (
  source: string,
  compiled: ReturnType<typeof compileDslDocument>,
  marker: string,
  offset = marker.length
): DslSignatureHelpQueryResult | null => {
  const position = source.indexOf(marker) + offset;
  return queryDslSignatureHelp({
    source: { normalizedSource: source, sourceRevision: 1 },
    position,
    semantic: {
      sourceRevision: 1,
      sourceText: source,
      compiled
    }
  });
};

const panelSource = [
  "nui 1",
  "export module Panel(value: number, side: choice(left, right)?, count: number = 2) {",
  "  point Public = coordinate(x: value, y: 0)",
  "  const amount: number = value",
  "  export { Public: Public, amount: amount }",
  "}"
].join("\n");

const documentedPanelSource = [
  "nui 1",
  "/// @ja",
  "/// パネルを生成する。",
  "/// @en",
  "/// Creates a panel.",
  "export module Panel(",
  "  /// @ja",
  "  /// 値。",
  "  /// @en",
  "  /// Input value.",
  "  value: number,",
  "  /// @ja",
  "  /// 側。",
  "  /// @en",
  "  /// Panel side.",
  "  side: choice(left, right)?,",
  "  count: number = 2",
  ") {",
  "  point Public = coordinate(x: value, y: 0)",
  "  const amount: number = value",
  "  export {",
  "    /// @ja",
  "    /// 公開点。",
  "    /// @en",
  "    /// Public point.",
  "    Public: Public,",
  "    /// @ja",
  "    /// 金額。",
  "    /// @en",
  "    /// Amount.",
  "    amount: amount,",
  "  }",
  "}"
].join("\n");

const directRoot = (callee: string) => [
  "nui 1",
  "import \"./library.nui\" as lib",
  "const width: number = 10",
  `instance use = ${callee}${callee.endsWith("Panel") ? "(value: 1)" : "()"}`
].join("\n");

describe("multi-document Module completion and Signature Help", () => {
  it("transports direct imported Module definition and parameter documentation", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1, ",
      ")"
    ].join("\n");
    const library = savedSource("query-documented-library", "sha256:query-documented-library", documentedPanelSource);
    const { compiled } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    expect(compiled.moduleSemanticAnalysis?.instances.find((instance) => instance.name === "use")?.callee?.documentation)
      .toMatchObject({
        definition: {
          variants: [
            { locale: "ja", markdown: "パネルを生成する。" },
            { locale: "en", markdown: "Creates a panel." }
          ]
        }
      });

    const completion = completionAt(source, compiled, "lib::Pa");
    const argumentCompletion = completionAt(source, compiled, "lib::Panel(value: 1, ");
    const signature = signatureAt(source, compiled, "lib::Panel(value: 1, ");

    expect(completion?.candidates.find((candidate) => candidate.label === "Panel")).toMatchObject({
      documentation: {
        variants: [
          { locale: "ja", markdown: "パネルを生成する。" },
          { locale: "en", markdown: "Creates a panel." }
        ]
      }
    });
    expect(argumentCompletion?.candidates.find((candidate) => candidate.label === "side")).toMatchObject({
      documentation: {
        variants: [
          { locale: "ja", markdown: "側。" },
          { locale: "en", markdown: "Panel side." }
        ]
      }
    });
    expect(signature?.signatures[0]?.authoredDocumentation).toEqual({
      variants: [
        { locale: "ja", markdown: "パネルを生成する。" },
        { locale: "en", markdown: "Creates a panel." }
      ]
    });
    expect(signature?.signatures[0]?.parameters.find((parameter) => parameter.name === "value")).toMatchObject({
      authoredDocumentation: {
        variants: [
          { locale: "ja", markdown: "値。" },
          { locale: "en", markdown: "Input value." }
        ]
      }
    });
    expect(signature?.signatures[0]?.parameters.find((parameter) => parameter.name === "side")).toMatchObject({
      authoredDocumentation: {
        variants: [
          { locale: "ja", markdown: "側。" },
          { locale: "en", markdown: "Panel side." }
        ]
      }
    });
  });

  it("#1967 transports exact public-entry documentation through a facade", async () => {
    const source = [
      "nui 1", 'import "./facade.nui" as lib', "instance use = lib::Panel()",
      "const copied: number = use.Amount", "const quiet: number = use.Quiet"
    ].join("\n");
    const library = savedSource("slot-doc-library", "sha256:slot-doc-library", [
      "nui 1", "export module Panel() {", "  /// @en", "  /// Internal only.",
      "  const hidden: number = 11", "  const unused: number = 12", "  export {",
      "    /// @ja", "    /// 金額。", "    /// @en", "    /// Public amount.",
      "    Amount: hidden, Quiet: unused", "  }", "}"
    ].join("\n"));
    const facade = savedSource("slot-doc-facade", "sha256:slot-doc-facade",
      'nui 1\nimport "./library.nui" as lib\nexport lib::Panel');
    const { compiled } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./facade.nui`, facade],
      [`${facade.documentId}|./library.nui`, library]
    ]));
    const documentation = {
      variants: [{ locale: "ja", markdown: "金額。" }, { locale: "en", markdown: "Public amount." }]
    };
    expect(completionAt(source, compiled, "use.Am")?.candidates.find(candidate => candidate.label === "Amount")?.documentation)
      .toEqual(documentation);
    expect(completionAt(source, compiled, "use.Qu")?.candidates.find(candidate => candidate.label === "Quiet")?.documentation)
      .toBeUndefined();
    const from = source.indexOf("use.Amount") + "use.".length;
    const sourceSnapshot = { normalizedSource: source, sourceRevision: 1 };
    const semantic = { sourceRevision: 1, compiled };
    expect(queryDslModuleExportDocumentationHoverTarget({ source: sourceSnapshot, position: from + 1, semantic }))
      .toEqual({ range: { from, to: from + "Amount".length }, documentation });
    expect(queryDslModuleExportDocumentationHoverTarget({ source: { ...sourceSnapshot, sourceRevision: 2 }, position: from + 1, semantic }))
      .toBeNull();
    expect(queryDslModuleExportDocumentationHoverTarget({ source: sourceSnapshot, position: from - 2, semantic })).toBeNull();
  });

  it("transports imported scalar and geometry export documentation", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1)",
      "const copied: number = use.amount",
      "point copiedPoint = offset(from: use.Public, dx: 1, dy: 0)"
    ].join("\n");
    const library = savedSource("query-documented-export-library", "sha256:query-documented-export-library", documentedPanelSource);
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const definition = context.analysisFor(library.documentId)?.definitions.find((candidate) => candidate.name === "Panel");
    expect(definition?.identity).toBeTruthy();
    expect(context.moduleDocumentationFor(definition?.identity)).toMatchObject({
      sourceSlots: [
        expect.objectContaining({ blockStatementId: expect.any(String), entryIndex: 0 }),
        expect.objectContaining({ blockStatementId: expect.any(String), entryIndex: 1 })
      ]
    });

    const scalar = completionAt(source, compiled, "use.am");
    const geometry = completionAt(source, compiled, "use.Pu");

    expect(scalar?.candidates.find((candidate) => candidate.label === "amount")).toMatchObject({
      documentation: {
        variants: [
          { locale: "ja", markdown: "金額。" },
          { locale: "en", markdown: "Amount." }
        ]
      }
    });
    expect(geometry?.candidates.find((candidate) => candidate.label === "Public")).toMatchObject({
      documentation: {
        variants: [
          { locale: "ja", markdown: "公開点。" },
          { locale: "en", markdown: "Public point." }
        ]
      }
    });
  });

  it("preserves original documentation through a facade re-export", async () => {
    const library = savedSource("query-facade-documented-library", "sha256:query-facade-documented-library", documentedPanelSource);
    const facade = savedSource("query-documented-facade", "sha256:query-documented-facade", [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Panel"
    ].join("\n"));
    const directSource = [
      directRoot("lib::Panel"),
      "const copied: number = use.amount"
    ].join("\n");
    const facadeSource = [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "instance use = facade::Panel(value: 1)",
      "const copied: number = use.amount"
    ].join("\n");
    const direct = await compileImported(directSource, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const throughFacade = await compileImported(facadeSource, new Map([
      [`${documentIdFromHost("query-root")}|./facade.nui`, facade],
      [`${facade.documentId}|./library.nui`, library]
    ]));

    const directCompletion = completionAt(directSource, direct.compiled, "lib::Pa");
    const facadeCompletion = completionAt(facadeSource, throughFacade.compiled, "facade::Pa");
    const directExportCompletion = completionAt(directSource, direct.compiled, "use.am");
    const facadeExportCompletion = completionAt(facadeSource, throughFacade.compiled, "use.am");
    const directSignature = signatureAt(directSource, direct.compiled, "lib::Panel(value: 1");
    const facadeSignature = signatureAt(facadeSource, throughFacade.compiled, "facade::Panel(value: 1");

    expect(facadeCompletion?.candidates.find((candidate) => candidate.label === "Panel")?.documentation)
      .toEqual(directCompletion?.candidates.find((candidate) => candidate.label === "Panel")?.documentation);
    expect(facadeSignature?.signatures[0]?.authoredDocumentation)
      .toEqual(directSignature?.signatures[0]?.authoredDocumentation);
    expect(facadeSignature?.signatures[0]?.parameters[0]?.authoredDocumentation)
      .toEqual(directSignature?.signatures[0]?.parameters[0]?.authoredDocumentation);

    const directExport = directExportCompletion?.candidates.find((candidate) => candidate.label === "amount");
    const facadeExport = facadeExportCompletion?.candidates.find((candidate) => candidate.label === "amount");
    const facadeDefinition = throughFacade.context.analysisFor(library.documentId)?.definitions.find((definition) => definition.name === "Panel");
    const facadeExportIdentity = facadeDefinition?.exports.find((entry) => entry.name === "amount")?.sourceSlot;
    expect(facadeExportIdentity?.entryIndex).toBe(1);
    expect(directExport).toMatchObject({
      identity: expect.any(String),
      documentation: {
        variants: [
          { locale: "ja", markdown: "金額。" },
          { locale: "en", markdown: "Amount." }
        ]
      }
    });
    expect(facadeExportIdentity).toBeDefined();
    if (!facadeExportIdentity) return;
    expect(facadeExport).toMatchObject({
      identity: `module-export-slot:${JSON.stringify([library.documentId, facadeDefinition!.statementId, 1])}`,
      documentation: directExport?.documentation
    });
  });

  it("keeps a valid imported Module candidate when saved documentation is removed", async () => {
    const source = directRoot("lib::Panel");
    const withDocumentation = savedSource("query-documentation-revision", "sha256:with-documentation", documentedPanelSource);
    const withoutDocumentation = savedSource("query-documentation-revision", "sha256:without-documentation", panelSource);
    const first = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, withDocumentation]
    ]));
    const second = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, withoutDocumentation]
    ]));

    expect(completionAt(source, first.compiled, "lib::Pa")?.candidates.find((candidate) => candidate.label === "Panel"))
      .toMatchObject({ documentation: expect.any(Object) });
    expect(completionAt(source, second.compiled, "lib::Pa")?.candidates.find((candidate) => candidate.label === "Panel"))
      .toMatchObject({ kind: "module", label: "Panel" });
    expect(completionAt(source, second.compiled, "lib::Pa")?.candidates.find((candidate) => candidate.label === "Panel")?.documentation)
      .toBeUndefined();
  });

  it("completes a direct imported Module with defining-document identity", async () => {
    const source = directRoot("lib::Panel");
    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const result = completionAt(source, compiled, "lib::Pa");
    const definition = context.analysisFor(library.documentId)?.definitions.find((candidate) => candidate.name === "Panel");

    expect(result?.category).toBe("moduleCallee");
    expect(result?.candidates.filter((candidate) => candidate.label === "Panel")).toEqual([
      expect.objectContaining({
        kind: "module",
        identity: moduleSemanticIdentityKey(definition!.identity!)
      })
    ]);
  });

  it("completes a re-exported Module using the original defining identity", async () => {
    const facade = savedSource("query-facade", "sha256:query-facade", [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Panel"
    ].join("\n"));
    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const source = [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "instance use = facade::Panel(value: 1)"
    ].join("\n");
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./facade.nui`, facade],
      [`${facade.documentId}|./library.nui`, library]
    ]));
    const result = completionAt(source, compiled, "facade::Pa");
    const signature = signatureAt(source, compiled, "facade::Panel(value: 1");
    const definition = context.analysisFor(library.documentId)?.definitions.find((candidate) => candidate.name === "Panel");

    expect(result?.category).toBe("moduleCallee");
    expect(result?.candidates.filter((candidate) => candidate.label === "Panel")).toEqual([
      expect.objectContaining({ identity: moduleSemanticIdentityKey(definition!.identity!) })
    ]);
    expect(signature?.signatures[0]?.identity).toBe(`module:${moduleSemanticIdentityKey(definition!.identity!)}`);
  });

  it("uses imported Module parameter metadata for labels and Signature Help", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "const width: number = 1",
      "instance use = lib::Panel(value: width, ",
      ")"
    ].join("\n");
    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const value = completionAt(source, compiled, "value: ");
    const labels = completionAt(source, compiled, "lib::Panel(value: width, ");
    const signature = signatureAt(source, compiled, "lib::Panel(value: width, ");
    const activeSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1, side: @left, count: 2)"
    ].join("\n");
    const { compiled: activeCompiled } = await compileImported(activeSource, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const activeSignature = signatureAt(activeSource, activeCompiled, "side: ");
    const definition = context.analysisFor(library.documentId)?.definitions.find((candidate) => candidate.name === "Panel");
    const expectedIdentity = moduleSemanticIdentityKey(definition!.identity!);

    expect(labels?.category).toBe("moduleArgumentLabel");
    expect(labels?.candidates.map((candidate) => candidate.label)).toEqual(["side", "count"]);
    expect(value?.category).toBe("moduleArgumentValue");
    expect(value?.candidates.map((candidate) => candidate.label)).toContain("width");
    expect(signature?.signatures[0]).toMatchObject({
      identity: `module:${expectedIdentity}`,
      name: "Panel",
      callingStyle: "module"
    });
    expect(signature?.signatures[0]?.parameters).toEqual([
      expect.objectContaining({ name: "value", type: "number", optional: false }),
      expect.objectContaining({
        name: "side",
        type: "choice(left, right)",
        optional: true,
        allowedValues: ["left", "right"]
      }),
      expect.objectContaining({ name: "count", type: "number", defaultValue: "2" })
    ]);
    expect(activeSignature?.activeParameter).toBe(1);
  });

  it("completes imported Module instance members from defining exports", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1)",
      "const copied: number = use.amount",
      "point copiedPoint = offset(from: use.Public, dx: 1, dy: 0)"
    ].join("\n");
    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const result = completionAt(source, compiled, "use.am");
    const geometry = completionAt(source, compiled, "use.Pu");
    const definition = context.analysisFor(library.documentId)?.definitions.find((candidate) => candidate.name === "Panel");
    const amount = definition?.exports.find((entry) => entry.name === "amount");
    const publicGeometry = definition?.exports.find((entry) => entry.name === "Public");
    expect(amount?.sourceSlot).toMatchObject({ entryIndex: 1, targetStatementId: amount?.exportedStatementId });
    expect(publicGeometry?.sourceSlot).toMatchObject({ entryIndex: 0, targetStatementId: publicGeometry?.exportedStatementId });

    expect(result?.category).toBe("elementParameter");
    expect(result?.replacementRange).toEqual({ from: source.indexOf("use.amount") + "use.".length, to: source.indexOf("use.amount") + "use.amount".length });
    expect(result?.candidates).toEqual([
      expect.objectContaining({
        kind: "binding",
        label: "amount",
        identity: `module-export-slot:${JSON.stringify([library.documentId, definition!.statementId, 1])}`
      })
    ]);
    expect(geometry?.replacementRange).toEqual({ from: source.indexOf("use.Public") + "use.".length, to: source.indexOf("use.Public") + "use.Public".length });
    expect(geometry?.candidates).toEqual([
      expect.objectContaining({
        kind: "geometry",
        label: "Public",
        identity: `module-export-slot:${JSON.stringify([library.documentId, definition!.statementId, 0])}`
      })
    ]);
  });

  it("completes imported exported geometry arrays from the defining document", async () => {
    const library = savedSource("query-array-library", "sha256:query-array-library", [
      "nui 1",
      "export module Maker() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line L = segment(start: A, end: B)",
      "  const edges: line[] = [L]",
      "  export { edges: edges }",
      "}"
    ].join("\n"));
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Maker()",
      "const copy: path[] = use.edges"
    ].join("\n");
    const { compiled, context } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const result = completionAt(source, compiled, "use.");
    const arrayValue = context.documentFor(library.documentId)?.sourceLexicalNamespace.geometryArraySemanticAnalysis?.values.find((value) => value.name === "edges");
    const definition = context.analysisFor(library.documentId)?.definitions.find(entry => entry.name === "Maker");
    expect(arrayValue?.statementId).toBeDefined();
    expect(definition?.exports.find(entry => entry.name === "edges")?.sourceSlot)
      .toMatchObject({ entryIndex: 0, targetStatementId: arrayValue?.statementId });

    expect(result?.category).toBe("elementParameter");
    expect(result?.replacementRange).toEqual({ from: source.indexOf("use.edges") + "use.".length, to: source.indexOf("use.edges") + "use.edges".length });
    expect(result?.candidates).toEqual([
      expect.objectContaining({
        kind: "binding",
        label: "edges",
        identity: `module-export-slot:${JSON.stringify([library.documentId, definition!.statementId, 0])}`
      })
    ]);
  });

  it("does not expose private, missing, or wrong-family imported candidates", async () => {
    const library = savedSource("query-library", "sha256:query-library", [
      "nui 1",
      "export module Public() {",
      "}",
      "module Hidden() {",
      "}",
      "export profile Wrong() {",
      "}"
    ].join("\n"));
    for (const typed of ["Hidden", "Missing", "Wrong"]) {
      const source = directRoot(`lib::${typed}`);
      const { compiled } = await compileImported(source, new Map([
        [`${documentIdFromHost("query-root")}|./library.nui`, library]
      ]));
      const result = completionAt(source, compiled, `lib::${typed.slice(0, 2)}`);

      expect(result?.category).toBe("moduleCallee");
      expect(result?.candidates.map((candidate) => candidate.label)).toEqual([]);
    }
  });

  it("fails closed for ambiguous or stale imported Module semantics", async () => {
    const ambiguousLibrary = savedSource("query-library", "sha256:query-library", [
      "nui 1",
      "export module Panel() {",
      "}",
      "export module Panel() {",
      "}"
    ].join("\n"));
    const ambiguousSource = directRoot("lib::Panel");
    const ambiguous = await compileImported(ambiguousSource, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, ambiguousLibrary]
    ]));
    expect(completionAt(ambiguousSource, ambiguous.compiled, "lib::Pa")?.candidates).toEqual([]);

    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const source = directRoot("lib::Panel");
    const { compiled } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const staleSource = directRoot("lib::P");
    const stale = queryDslCompletion({
      source: { normalizedSource: staleSource, sourceRevision: 2 },
      position: staleSource.indexOf("lib::P") + "lib::P".length,
      semantic: { sourceRevision: 1, compiled }
    });

    expect(stale?.category).toBe("moduleCallee");
    expect(stale?.candidates).toEqual([]);

    const invalidSource = directRoot("lib::Panel");
    const invalid = await compileImported(invalidSource, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, savedSource("query-invalid-library", "sha256:query-invalid-library", "nui 3\n")]
    ]));
    expect(completionAt(invalidSource, invalid.compiled, "lib::Pa")?.candidates).toEqual([]);

    const cyclicSource = directRoot("lib::Panel");
    const cyclicLibrary = savedSource("query-cyclic-library", "sha256:query-cyclic-library", [
      "nui 1",
      "import \"./root.nui\" as root",
      "export module Panel() {",
      "}"
    ].join("\n"));
    const cyclicRoot = savedSource("query-root", "sha256:query-cyclic-root", cyclicSource);
    const cyclic = await compileImported(cyclicSource, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, cyclicLibrary],
      [`${cyclicLibrary.documentId}|./root.nui`, cyclicRoot]
    ]));
    expect(completionAt(cyclicSource, cyclic.compiled, "lib::Pa")?.candidates).toEqual([]);
  });

  it("keeps bare Module completion local-only when imports are present", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "module Local() {",
      "}",
      "instance use = Local"
    ].join("\n");
    const library = savedSource("query-library", "sha256:query-library", panelSource);
    const { compiled } = await compileImported(source, new Map([
      [`${documentIdFromHost("query-root")}|./library.nui`, library]
    ]));
    const result = completionAt(source, compiled, "instance use = Lo", "instance use = Lo".length);

    expect(result?.category).toBe("moduleCallee");
    expect(result?.candidates.map((candidate) => candidate.label)).toContain("Local");
    expect(result?.candidates.map((candidate) => candidate.label)).not.toContain("Panel");
  });

  it("preserves same-file Module completion and Signature Help", () => {
    const source = [
      "nui 1",
      "module Local(value: number) {",
      "}",
      "instance use = Local(value: 1)"
    ].join("\n");
    const compiled = compileLocal(source);
    const completion = completionAt(source, compiled, "instance use = Lo", "instance use = Lo".length);
    const signature = signatureAt(source, compiled, "Local(value: 1");

    expect(completion?.candidates.map((candidate) => candidate.label)).toContain("Local");
    expect(signature?.signatures[0]).toMatchObject({ name: "Local", callingStyle: "module" });
    expect(signature?.signatures[0]?.parameters[0]).toMatchObject({ name: "value", type: "number" });
  });
});

describe("imported exported line edge owner identity", () => {
  it("uses the imported source owner for F, H, and H with library padding", async () => {
    const evidence = await Promise.all([
      importedEdgeOwnerEvidence(edgeExportFlatRootSource),
      importedEdgeOwnerEvidence(edgeExportRootSource),
      importedEdgeOwnerEvidence(edgeExportRootSource, edgeExportLibraryWithPaddingSource)
    ]);

    expect(evidence.map(result => result.exportedStatementIndex)).toEqual([2, 2, 3]);
    expect(evidence.map(result => result.rootStatementIndices)).toEqual([
      { unrelated: null, spacer: null, bottom: 2, concave_notch: 3, first: null, second: null },
      { unrelated: 2, spacer: null, bottom: 3, concave_notch: 4, first: null, second: null },
      { unrelated: 2, spacer: null, bottom: 3, concave_notch: 4, first: null, second: null }
    ]);
    expect(evidence.map(result => result.diagnostics)).toEqual([[], [], []]);
    expect(evidence.map(result => result.sourceRecipeTargets.map(target => target.resolvedElementType))).toEqual([
      ["line", "line"],
      ["line", "line"],
      ["line", "line"]
    ]);
    expect(evidence.map(result => result.sourceRecipeTargets[1]?.source)).toEqual([
      "bottom#start",
      "bottom#start",
      "bottom#start"
    ]);
    expect(evidence.map(result => result.sourceRecipeTargets[1]?.ownerId)).toEqual(evidence.map(result => {
      const bottomIndex = result.rootStatementIndices.bottom;
      return bottomIndex === null ? null : result.rootStatementIdsByIndex[String(bottomIndex)];
    }));
    expect(evidence.every(result =>
      result.exportedIdentity?.documentId === result.importedDocumentId &&
      result.exportedIdentity?.localIdentity === result.exportedStatementId &&
      result.entrySourceProjectionStatementId === result.exportedStatementId &&
      result.sourceTargets[0]?.entry?.sourceStatementId === result.exportedStatementId &&
      result.sourceTargets[0]?.entry?.documentProvenance.sourceDocumentId === result.importedDocumentId &&
      result.sourceTargets[0]?.entry?.documentProvenance.sourceIdentity?.documentId === result.importedDocumentId &&
      result.sourceTargets[0]?.entry?.documentProvenance.sourceIdentity?.localIdentity === result.exportedStatementId
    )).toBe(true);

    const baseEvidence = JSON.stringify(evidence.map(compactImportedEdgeOwnerEvidence), null, 2);
    expect(
      evidence.map(result => result.sourceTargets[0]?.ownerId),
      `BASE FAIL: source edge owner must be the imported export's sourceStatementId. Full owner, type, index, runtime, and document evidence:\n${baseEvidence}`
    ).toEqual(evidence.map(result => result.sourceTargets[0]?.entry?.sourceStatementId));
    expect(evidence.map(result => result.sourceTargets[0]?.resolvedElementType)).toEqual(["line", "line", "line"]);
    expect(evidence.map(result => result.runtimeTargets[0]?.ownerId)).toEqual(
      evidence.map(result => result.runtimeTargets[0]?.entry?.runtimeElementId)
    );
    expect(evidence.map(result => result.runtimeTargets[0]?.resolvedElementType)).toEqual(["line", "line", "line"]);
  });

  it("keeps the imported owner stable across root declarations and separates same-name exports per instance", async () => {
    const rootWithAdditionalDeclaration = [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "",
      "point unrelated = coordinate(x: 100, y: 100)",
      "point spacer = coordinate(x: 200, y: 200)",
      "line bottom = segment(start: (5, -10), end: (5, 10))",
      "instance concave_notch = lib::ExportLine()",
      "edge [concave_notch.side#end, bottom#start](index: 0)"
    ].join("\n");
    const rootWithTwoInstances = [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "",
      "point unrelated = coordinate(x: 100, y: 100)",
      "line bottom = segment(start: (5, -10), end: (5, 10))",
      "instance first = lib::ExportLine()",
      "instance second = lib::ExportLine()",
      "edge [first.side#end, second.side#start](index: 0)"
    ].join("\n");
    const [flat, shifted, multiple] = await Promise.all([
      importedEdgeOwnerEvidence(edgeExportFlatRootSource),
      importedEdgeOwnerEvidence(rootWithAdditionalDeclaration),
      importedEdgeOwnerEvidence(rootWithTwoInstances)
    ]);

    expect([flat, shifted, multiple].map(result => result.exportedStatementIndex)).toEqual([2, 2, 2]);
    expect(shifted.rootStatementIndices).toMatchObject({ unrelated: 2, spacer: 3, bottom: 4 });
    expect(multiple.rootStatementIndices).toMatchObject({ unrelated: 2, bottom: 3, first: 4, second: 5 });
    const fullEvidence = JSON.stringify(
      [flat, shifted, multiple].map(compactImportedEdgeOwnerEvidence),
      null,
      2
    );
    const sourceTargets = [flat, shifted, multiple].flatMap(result => result.sourceTargets);
    expect(
      sourceTargets.map(target => target.ownerId),
      `BASE FAIL: root declarations or repeated same-name exports redirected the source owner:\n${fullEvidence}`
    ).toEqual(sourceTargets.map(target => target.entry?.sourceStatementId));
    expect(sourceTargets.map(target => target.resolvedElementType)).toEqual(["line", "line", "line", "line"]);
    expect(multiple.sourceTargets.map(target => target.instanceName)).toEqual(["first", "second"]);
    expect(multiple.sourceTargets[0]?.entry?.sourceStatementId).toBe(multiple.sourceTargets[1]?.entry?.sourceStatementId);
    expect(multiple.runtimeTargets.map(target => target.ownerId)).toEqual(
      multiple.runtimeTargets.map(target => target.entry?.runtimeElementId)
    );
    expect(new Set(multiple.runtimeTargets.map(target => target.ownerId)).size).toBe(2);
    expect(multiple.runtimeTargets.map(target => target.resolvedElementType)).toEqual(["line", "line"]);
  });

  it("preserves the A/G/D group-scope edge controls", async () => {
    const groupA = [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "namespace A {",
      "  point unrelated = coordinate(x: 100, y: 100)",
      "  line bottom = segment(start: (5, -10), end: (5, 10))",
      "  instance one = lib::ExportLine()",
      "  edge [one.side#end, bottom#start](index: 0)",
      "}"
    ].join("\n");
    const groupG = [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "namespace G {",
      "  point unrelated = coordinate(x: 100, y: 100)",
      "  line bottom = segment(start: (5, -10), end: (5, 10))",
      "  instance concave_notch = lib::ExportLine()",
      "  edge [concave_notch.side#end, bottom#start](index: 0)",
      "}"
    ].join("\n");
    const groupD = [
      "nui 1",
      'import "./edge_export_lib.nui" as lib',
      "namespace Outer {",
      "  point unrelated = coordinate(x: 100, y: 100)",
      "  namespace D {",
      "    line bottom = segment(start: (5, -10), end: (5, 10))",
      "    instance one = lib::ExportLine()",
      "    edge [one.side#end, bottom#start](index: 0)",
      "  }",
      "}"
    ].join("\n");
    const evidence = await Promise.all([groupA, groupG, groupD].map(source => importedEdgeOwnerEvidence(source)));

    expect(evidence.map(result => result.diagnostics)).toEqual([[], [], []]);
    expect(evidence.map(result => result.sourceTargets[0]?.ownerId)).toEqual(
      evidence.map(result => result.sourceTargets[0]?.entry?.sourceStatementId)
    );
    expect(evidence.map(result => result.runtimeTargets[0]?.ownerId)).toEqual(
      evidence.map(result => result.runtimeTargets[0]?.entry?.runtimeElementId)
    );
    expect(evidence.map(result => result.sourceRecipeTargets.map(target => target.resolvedElementType))).toEqual([
      ["line", "line"],
      ["line", "line"],
      ["line", "line"]
    ]);
    expect(evidence.map(result => result.sourceRecipeTargets[1]?.ownerId)).toEqual(evidence.map(result => {
      const bottomIndex = result.rootStatementIndices.bottom;
      return bottomIndex === null ? null : result.rootStatementIdsByIndex[String(bottomIndex)];
    }));
  });
});

it("#3054 same-spelled local and saved Modules retain exact definition, parameter, and public documentation identities",async()=>{
 const moduleText=(tag:string,count:number,exported:boolean)=>[
   "/// @ja","/// "+tag+" 定義","/// @en","/// "+tag+" definition",
   (exported?"export ":"")+"module Panel(",
   " /// @en"," /// "+tag+" value"," value:number,",
   " /// @en"," /// "+tag+" side"," side:choice(left, right)?,",
   " /// @en"," /// "+tag+" count"," count:number="+count,") {",
   " point Point=coordinate(x:value,y:count)"," const N:number=count",
   " const Rec:Data=Data(n:count)"," const List:number[]=[count,value]"," const Spare:number=0",
   " export {"," /// @en"," /// "+tag+" geometry"," Mark:Point,",
   " /// @en"," /// "+tag+" scalar"," Amount:N,",
   " /// @en"," /// "+tag+" record"," RecordValue:Rec,",
   " /// @en"," /// "+tag+" collection"," Values:List,",
   " // ordinary comment (not docs)"," Quiet:Spare"," }","}"
 ].join("\n");
 const libs=new Map([
   ["query-root|./a.nui",savedSource("a","a-v1","nui 1\nexport record Data(n:number)\n"+moduleText("A",2,true))],
   ["query-root|./b.nui",savedSource("b","b-v1","nui 1\nexport record Data(n:number)\n"+moduleText("B",3,true))]
 ]);
 const source=["nui 1",'import "./a.nui" as a','import "./b.nui" as b',"record Data(n:number)","namespace LocalSpace {",
   moduleText("Local",4,false),"}",
   "instance ia=a::Panel(value:1, count:7, )","instance ib=b::Panel(value:2, count:8, )","instance il=LocalSpace::Panel(value:3, count:9, )",
   ...[["ia","a::Data"],["ib","b::Data"],["il","Data"]].flatMap(([instance,type])=>[
    "point G"+instance+"=offset(from: "+instance+".Mark,dx:1,dy:0)",
    "const N"+instance+": number = "+instance+".Amount",
    "const R"+instance+": "+type+" = "+instance+".RecordValue",
    "const V"+instance+": number[] = "+instance+".Values",
    "const Q"+instance+": number = "+instance+".Quiet"
   ])
 ].join("\n");
 const {compiled,context}=await compileImported(source,libs);
 expect(context.valid,JSON.stringify(compiled.diagnostics)).toBe(true);
 const exportApplicability={
  geometry:"existing typed geometry completion and public Hover",
  scalar:"existing typed binding completion and public Hover",
  record:"whole-record completion checked in separate applicable fixture; graph eligibility separate #3056; public Hover",
  collection:"geometry collection completion checked in separate applicable fixture; scalar collection eligibility separate #3058; public Hover"
 } as const satisfies Record<ResolvedModuleExport["kind"],string>;
 const documentationTargets={
  definition:"callee completion/Signature Help; no new callee Hover",
  parameters:"argument label completion/Signature Help; no new parameter-label Hover",
  exports:"legacy declaration-backed public member docs only; ordinary private declaration docs do not leak",
  sourceSlots:"authored public-slot completion where eligible and existing public member Hover"
 } as const satisfies Record<keyof ModuleDocumentationMetadata,string>;
 for(const id of ["a","b"]){
  const definition=context.analysisFor(documentIdFromHost(id))!.definitions[0]!;
  expect([...new Set(definition.exports.map(row=>row.kind))].sort()).toEqual(Object.keys(exportApplicability).sort());
  const metadata=context.moduleDocumentationFor(definition.identity)!;
  expect(Object.keys(metadata).sort()).toEqual(Object.keys(documentationTargets).sort());
  expect(metadata.sourceSlots?.map(row=>row.entryIndex)).toEqual([0,1,2,3]);
  expect(metadata.exports).toEqual([]); // no legacy declaration-backed public docs are authored
 }
 const semantic={compiled,sourceRevision:1,sourceText:source},snapshot={normalizedSource:source,sourceRevision:1};
 const doc=(text:string)=>({variants:[{locale:"en",markdown:text}]});
 const signatureIds=new Set<string>();
 for(const [instance,callee,tag,count] of [["ia","a::Panel","A",2],["ib","b::Panel","B",3],["il","LocalSpace::Panel","Local",4]] as const){
  const position=source.indexOf("instance "+instance+"=")+("instance "+instance+"="+callee+"(").length;
  const call=source.slice(position,source.indexOf(")",position)),active=position+call.indexOf("count:")+7;
  const signature=queryDslSignatureHelp({source:snapshot,position:active,semantic});
  expect(signature?.activeParameter,instance).toBe(2);
  const variant=signature?.signatures[0];
  if(!variant)throw new Error("Expected module signature variant");
  expect(variant.authoredDocumentation).toEqual({variants:[{locale:"ja",markdown:tag+" 定義"},{locale:"en",markdown:tag+" definition"}]});
  expect(variant.parameters.map(p=>p.name)).toEqual(["value","side","count"]);
  expect(variant.parameters[2]).toMatchObject({type:"number",defaultValue:String(count),authoredDocumentation:doc(tag+" count")});
  expect(variant.parameters[1]).toMatchObject({type:"choice(left, right)",optional:true,allowedValues:["left","right"],authoredDocumentation:doc(tag+" side")});
  signatureIds.add(variant.identity);
  const completion=queryDslCompletion({stagedAuthoredReferenceRoles:true,source:snapshot,position:position+call.length,semantic});
  const args=completion?.candidates.filter(c=>c.kind==="argumentName")??[];
  expect(args.map(c=>c.label),instance).toEqual(["side"]);
  expect(args[0]?.documentation).toEqual(doc(tag+" side"));
  const calleeCompletion=queryDslCompletion({stagedAuthoredReferenceRoles:true,source:snapshot,position:position-3,semantic});
  const calleeCandidate=calleeCompletion?.candidates.find(c=>c.label==="Panel"||c.label===callee);
  if(tag!=="Local")expect(calleeCandidate?.documentation,instance+" callee").toEqual(variant.authoredDocumentation);
  else expect(calleeCandidate).toBeUndefined(); // qualified local callee completion is not offered by the existing graph lane
  for(const [member,role] of [["Mark","geometry"],["Amount","scalar"],["RecordValue","record"],["Values","collection"],["Quiet",""]] as const){
   const from=source.indexOf(instance+"."+member)+instance.length+1;
   const result=queryDslCompletion({stagedAuthoredReferenceRoles:true,source:snapshot,position:role==="record"||role==="collection"?from:from+2,semantic});
   const candidate=result?.candidates.find(c=>c.label===member);
   const hover=queryDslModuleExportDocumentationHoverTarget({source:snapshot,position:from+1,semantic});
   if(role){
    // #3056 supplies local nominal Record completion. Saved whole-record
    // and scalar-array eligibility are distinct from the public Hover proof.
    // When completion is available, it must retain the exact slot docs.
    if(role==="collection"||(role==="record"&&tag!=="Local"))expect(candidate,instance+"."+member).toBeUndefined();
    else expect(candidate?.documentation,instance+"."+member).toEqual(doc(tag+" "+role));
    expect(hover,instance+"."+member).toEqual({range:{from,to:from+member.length},documentation:doc(tag+" "+role)});
   }else{
    expect(candidate,instance+"."+member).toBeDefined();
    expect(candidate?.documentation).toBeUndefined();expect(hover).toBeNull();
   }
  }
 }
 expect(signatureIds.size).toBe(3);
 // A context bearing the same local declaration ID is not evidence for
 // another saved document. Withhold the defining graph and insert a
 // misleading local pointer to prove that no description can leak.
 const analysis=compiled.moduleSemanticAnalysis!;
 const local=analysis.definitions.find(row=>row.name==="Panel")!;
 const foreign=analysis.instances.find(row=>row.name==="ia")!;
 const forged={...foreign,callee:{...foreign.callee!,definition:local,definitionStatementId:local.statementId,
   definitionIdentity:{documentId:foreign.callee!.definitionIdentity!.documentId,localIdentity:local.statementId}}};
 const mismatched={...compiled,moduleRuntimeContext:undefined,moduleSemanticAnalysis:{...analysis,
   instancesByStatementId:new Map([...analysis.instancesByStatementId,[foreign.statementId,forged]])}};
 const at=source.indexOf("instance ia=a::Panel(value:1, count:7, )")+"instance ia=a::Panel(value:1, ".length;
 expect(queryDslSignatureHelp({source:snapshot,position:at,semantic:{...semantic,compiled:mismatched}})).toBeNull();
 const stale={...snapshot,sourceRevision:2};
 expect(queryDslSignatureHelp({source:stale,position:at,semantic})).toBeNull();
});

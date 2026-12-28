import { describe, expect, it } from "vitest";
import { compileDslDocument, createDslSemanticOccurrenceIndex, queryDslGeometryHoverTarget, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  planDslRenameEdits,
  planDslRenameEditsResult,
  queryDslRenameTarget,
  type DslRenameSnapshot
} from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  SavedDocumentArtifactCache
} from "@nuinuicad/nui-language/workspace";
import type { DependencySavedSourceSnapshot } from "@nuinuicad/nui-language/workspace";
import { moduleSemanticStableFingerprint, validateRenameReferenceStability } from "@nuinuicad/nui-language/document";

const compile = (source: string, sourceRevision = 7, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `rename-test:${index}`]))
  });
};

const snapshot = (source: string, sourceRevision = 7, authored?: true): DslRenameSnapshot => ({
  source: { normalizedSource: source, sourceRevision },
  semantic: { sourceRevision, compiled: compile(source, sourceRevision, authored) }
});

const at = (source: string, token: string, offset = 0) => source.indexOf(token) + offset;

const applyEdits = (source: string, edits: readonly { from: number; to: number; newText: string }[]) =>
  [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((text, edit) => `${text.slice(0, edit.from)}${edit.newText}${text.slice(edit.to)}`, source);

it("#2040 renames only the chosen declaration and the exact qualified segment", () => {
  const lines = [
    "nui 1", "style Outline {", "  width: 2px,", "}", "layer Outline",
    "line Outline[Outline] in Outline = segment(start: (0, 0), end: (30, 0))",
    "line Copy = segment(start: Outline#start, end: (0, 10))",
    "namespace Detail {", "  layer Outline", "}",
    "layout L {", "}", "svg Preview(layout: L, layers: [Detail::Outline, ::Outline])"
  ];
  const source = lines.join("\n");
  const cases = [
    ["style Outline", 6, "Ink", [[1, "style Ink {"], [5, lines[5].replace("[Outline]", "[Ink]")]]],
    ["in Outline", 3, "Seam", [[4, "layer Seam"], [5, lines[5].replace("in Outline", "in Seam")], [12, lines[12].replace(", ::Outline", ", ::Seam")]]],
    ["start: Outline#start", 7, "Edge", [[5, lines[5].replace("line Outline", "line Edge")], [6, lines[6].replace("Outline#start", "Edge#start")]]],
    ["Detail::Outline", 0, "Details", [[7, "namespace Details {"], [12, lines[12].replace("Detail::Outline", "Details::Outline")]]],
    ["Detail::Outline", 8, "LocalLayer", [[8, "  layer LocalLayer"], [12, lines[12].replace("Detail::Outline", "Detail::LocalLayer")]]]
  ] as const;
  for (const [token, within, replacement, replacements] of cases) {
    const result = planDslRenameEditsResult(snapshot(source), at(source, token, within + 1), replacement);
    expect(result.status, token + " → " + replacement).toBe("ok");
    if (result.status !== "ok") continue;
    const expected = [...lines];
    for (const [line, text] of replacements) expected[line] = text;
    expect(applyEdits(source, result.plan.edits)).toBe(expected.join("\n"));
  }
});

it("#2165 edits only the selected Layer declaration and its const and drawable references", () => {
  const source = [
    "nui 1", "layer Ink", "point Origin = coordinate(x: 3, y: 4)",
    "const Anchor: point in Ink = Origin",
    "line Edge in Ink = segment(start: (0, 0), end: Anchor)",
    "namespace Side {", "  layer Ink", "  const Pin: point in Ink = coordinate(x: 1, y: 2)", "}"
  ].join("\n");
  const atClause = source.indexOf("in Ink") + 4;
  const result = planDslRenameEditsResult(snapshot(source), atClause, "Seam");
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.plan.edits).toHaveLength(3);
  const actual = applyEdits(source, result.plan.edits);
  expect(actual).toBe(source.replace("layer Ink", "layer Seam").replace("Anchor: point in Ink", "Anchor: point in Seam")
    .replace("Edge in Ink", "Edge in Seam"));
  expect(compile(actual).diagnostics).toEqual([]);
});

const geometryWithoutNames = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(geometryWithoutNames);
  if (value instanceof Map) return new Map([...value].map(([key, entry]) => [key, geometryWithoutNames(entry)]));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== "name")
    .map(([key, entry]) => [key, geometryWithoutNames(entry)]));
};

type TypedRenameCase = {
  label: string;
  source: string;
  expectedSource: string;
  oldName: string;
  newName: string;
  sourceReference: string;
  expectedReference: string;
};

const qualifiedTypedRenameCases: readonly TypedRenameCase[] = [
  {
    label: "A group-qualified reference",
    source: [
      "nui 1",
      "namespace Front {",
      "  const dart_close_angle: number = 15",
      "}",
      "const outside_angle: number = Front::dart_close_angle + 30"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "namespace Front {",
      "  const chest_dart_angle: number = 15",
      "}",
      "const outside_angle: number = Front::chest_dart_angle + 30"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "Front::dart_close_angle",
    expectedReference: "Front::chest_dart_angle"
  },
  {
    label: "B absolute root without a shadow",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const chest_dart_angle: number = 15",
      "namespace Inside {",
      "  const outside_angle: number = ::chest_dart_angle + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "::dart_close_angle",
    expectedReference: "::chest_dart_angle"
  },
  {
    label: "C absolute root with a same-named group shadow",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const chest_dart_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::chest_dart_angle + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "::dart_close_angle",
    expectedReference: "::chest_dart_angle"
  },
  {
    label: "C renamed to test",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const test: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::test + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "test",
    sourceReference: "::dart_close_angle",
    expectedReference: "::test"
  }
];

const unrelatedModuleSource = [
  "module Unrelated() {",
  "  const marker: number = 1",
  "  export { marker: marker }",
  "}"
].join("\n");

const qualifiedTypedRenameCasesWithModule = qualifiedTypedRenameCases.map((testCase) => ({
  ...testCase,
  withUnrelatedModule: true,
  label: `${testCase.label} with unrelated Module`,
  source: testCase.source.replace("nui 1\n", `nui 1\n${unrelatedModuleSource}\n`),
  expectedSource: testCase.expectedSource.replace("nui 1\n", `nui 1\n${unrelatedModuleSource}\n`)
}));

const typedIdentityAt = (compiled: CompiledDslDocument, kind: "declaration" | "reference", from: number, to: number) =>
  createDslSemanticOccurrenceIndex(compiled).occurrences.find((occurrence) =>
    occurrence.kind === kind && occurrence.from === from && occurrence.to === to && occurrence.identity.kind === "typed"
  )?.identity;

const assertIndependentTypedRenameOracle = (
  source: string,
  expectedSource: string,
  oldName: string,
  newName: string,
  sourceReferences: readonly string[],
  expectedReferences: readonly string[]
) => {
  const before = compile(source);
  const expected = compile(expectedSource);
  expect(before.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(expected.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  const target = before.bindingAnalysis?.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === oldName);
  expect(target).toBeDefined();
  if (!target) return;
  const renamedTarget = expected.bindingAnalysis?.catalog.bindings.find((binding) =>
    binding.kind === "typed" && binding.name === newName && binding.statementIndex === target.statementIndex
  );
  expect(renamedTarget?.id).toBe(target.id);

  const nextSourceReferenceIndex = new Map<string, number>();
  const nextExpectedReferenceIndex = new Map<string, number>();
  for (const [index, reference] of sourceReferences.entries()) {
    const sourceReferenceFrom = source.indexOf(reference, nextSourceReferenceIndex.get(reference) ?? 0);
    nextSourceReferenceIndex.set(reference, sourceReferenceFrom + reference.length);
    const from = sourceReferenceFrom + reference.length - oldName.length;
    expect(typedIdentityAt(before, "reference", from, from + oldName.length)).toEqual({ kind: "typed", bindingId: target.id });
    const expectedReference = expectedReferences[index]!;
    const expectedReferenceFrom = expectedSource.indexOf(expectedReference, nextExpectedReferenceIndex.get(expectedReference) ?? 0);
    nextExpectedReferenceIndex.set(expectedReference, expectedReferenceFrom + expectedReference.length);
    const expectedFrom = expectedReferenceFrom + expectedReference.length - newName.length;
    expect(typedIdentityAt(expected, "reference", expectedFrom, expectedFrom + newName.length)).toEqual({ kind: "typed", bindingId: target.id });
  }

  const beforeDeclarationIds = createDslSemanticOccurrenceIndex(before).occurrences
    .filter((occurrence) => occurrence.kind === "declaration" && occurrence.identity.kind === "typed")
    .map((occurrence) => occurrence.identity.kind === "typed" ? occurrence.identity.bindingId : "");
  const expectedDeclarationIds = createDslSemanticOccurrenceIndex(expected).occurrences
    .filter((occurrence) => occurrence.kind === "declaration" && occurrence.identity.kind === "typed")
    .map((occurrence) => occurrence.identity.kind === "typed" ? occurrence.identity.bindingId : "");
  expect(expectedDeclarationIds).toEqual(beforeDeclarationIds);
  return { before, expected, target };
};

const evaluatedScalarBindings = (compiled: CompiledDslDocument) => {
  if (!compiled.document || !compiled.statementMap) throw new Error("expected a compiled document");
  return evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
};

const importedElementRenameLibrary = {
  kind: "dependency-saved" as const,
  documentId: documentIdFromHost("file:///workspace/modules/library.nui"),
  normalizedSource: "nui 1\nexport module Panel() {\n}",
  savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1680-library")
} satisfies DependencySavedSourceSnapshot;

const importedElementRenameSource = [
  "nui 1",
  'import "../modules/library.nui" as lib',
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "line Segment = segment(start: A, end: B)",
  "instance top = lib::Panel()",
  "point Unused = coordinate(x: 25, y: 0)"
].join("\n");

const importedElementRenameSnapshot = async (
  source: string,
  sourceRevision = 7,
  priorCompiled?: CompiledDslDocument,
  cache = new SavedDocumentArtifactCache()
): Promise<{
  graph: Awaited<ReturnType<typeof buildMultiDocumentImportGraph>>;
  cache: SavedDocumentArtifactCache;
  moduleAnalysis: ReturnType<typeof analyzeMultiDocumentModuleSemantics>;
  moduleContext: ReturnType<typeof createModuleRuntimeContext>;
  compiled: CompiledDslDocument;
  renameSnapshot: DslRenameSnapshot;
}> => {
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost("file:///workspace/patterns/rename.nui"),
    normalizedSource: source,
    sourceRevision
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    cache,
    loader: {
      async loadSavedDependency(importerDocumentId, relativePath) {
        return importerDocumentId === root.documentId && relativePath === "../modules/library.nui"
          ? { status: "loaded" as const, snapshot: importedElementRenameLibrary }
          : { status: "failed" as const, reason: "missing" as const };
      }
    },
    declarationContributors: [moduleDeclarationContributor],
    ...(priorCompiled?.statementMap?.statementIdByStatementIndex
      ? { rootStatementIdByStatementIndex: priorCompiled.statementMap.statementIdByStatementIndex }
      : {})
  });
  const moduleAnalysis = analyzeMultiDocumentModuleSemantics(graph);
  const moduleContext = createModuleRuntimeContext(graph, moduleAnalysis);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing graph-aware imported root artifact");
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: moduleContext
  });
  return {
    graph,
    cache,
    moduleAnalysis,
    moduleContext,
    compiled,
    renameSnapshot: {
      source: { normalizedSource: source, sourceRevision },
      semantic: { sourceRevision, compiled }
    }
  };
};

const importedElementRenameSourceWithoutInstance = importedElementRenameSource
  .split("\n")
  .filter((line) => !line.startsWith("instance top = "))
  .join("\n");

const importedElementRenameSourceWithoutImportOrInstance = importedElementRenameSourceWithoutInstance
  .split("\n")
  .filter((line) => !line.startsWith("import "))
  .join("\n");

const importedExtractRenameLibrary = {
  kind: "dependency-saved" as const,
  documentId: documentIdFromHost("file:///workspace/rename-lib.nui"),
  normalizedSource: [
    "nui 1",
    "export module Helper() {",
    "  point P = coordinate(x: 0, y: 0)",
    "  export { P: P }",
    "}"
  ].join("\n"),
  savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1711-library")
} satisfies DependencySavedSourceSnapshot;

const importedExtractRenameSource = [
  "nui 1",
  'import "./rename-lib.nui" as lib',
  "instance test = lib::Helper()",
  "line L = segment(start: (0, 0), end: (100, 0))",
  "extract E(source: L, parts: [part: start..end])"
].join("\n");

const importedExtractRenameSnapshot = async (
  source: string,
  sourceRevision = 7,
  priorCompiled?: CompiledDslDocument,
  cache = new SavedDocumentArtifactCache()
): Promise<{
  graph: Awaited<ReturnType<typeof buildMultiDocumentImportGraph>>;
  cache: SavedDocumentArtifactCache;
  compiled: CompiledDslDocument;
  renameSnapshot: DslRenameSnapshot;
}> => {
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost("file:///workspace/rename-test.nui"),
    normalizedSource: source,
    sourceRevision
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    cache,
    loader: {
      async loadSavedDependency(importerDocumentId, relativePath) {
        return importerDocumentId === root.documentId && relativePath === "./rename-lib.nui"
          ? { status: "loaded" as const, snapshot: importedExtractRenameLibrary }
          : { status: "failed" as const, reason: "missing" as const };
      }
    },
    declarationContributors: [moduleDeclarationContributor],
    ...(priorCompiled?.statementMap?.statementIdByStatementIndex
      ? { rootStatementIdByStatementIndex: priorCompiled.statementMap.statementIdByStatementIndex }
      : {})
  });
  const moduleAnalysis = analyzeMultiDocumentModuleSemantics(graph);
  const moduleContext = createModuleRuntimeContext(graph, moduleAnalysis);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing graph-aware imported extract root artifact");
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: moduleContext
  });
  return {
    graph,
    cache,
    compiled,
    renameSnapshot: {
      source: { normalizedSource: source, sourceRevision },
      semantic: { sourceRevision, compiled }
    }
  };
};

const renameIdentityAt = (compiled: CompiledDslDocument, from: number, to: number) =>
  createDslSemanticOccurrenceIndex(compiled).occurrences.find((occurrence) =>
    occurrence.from === from && occurrence.to === to
  )?.identity;

const extractPartIdentity = (compiled: CompiledDslDocument) => {
  const statementIndex = compiled.statements.findIndex((statement) =>
    statement.kind === "element" && statement.extractPart !== undefined
  );
  return statementIndex < 0 ? null : {
    statementId: compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex),
    elementId: compiled.statementMap?.elementIdByStatementIndex.get(statementIndex)
  };
};

describe("host-neutral DSL rename query", () => {
  it("keeps no-import and import-only extract rename controls passing", async () => {
    const controls = [
      {
        label: "no import",
        source: importedExtractRenameSource
          .split("\n")
          .filter((line) => !line.startsWith("import ") && !line.startsWith("instance "))
          .join("\n")
      },
      {
        label: "import only",
        source: importedExtractRenameSource.split("\n").filter((line) => !line.startsWith("instance ")).join("\n")
      }
    ];

    for (const control of controls) {
      const fixture = await importedExtractRenameSnapshot(control.source);
      expect(fixture.graph.valid, control.label).toBe(true);
      expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), control.label).toEqual([]);
      const offset = control.source.indexOf("extract E") + "extract ".length;
      const result = planDslRenameEditsResult(fixture.renameSnapshot, offset, "Renamed");
      expect(result.status, control.label).toBe("ok");
      if (result.status !== "ok") continue;
      expect(result.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText]), control.label).toEqual([
        [offset, offset + 1, "E", "Renamed"]
      ]);
    }
  });

  it("renames the exact Issue 1711 extract declaration in its saved imported Module graph", async () => {
    const fixture = await importedExtractRenameSnapshot(importedExtractRenameSource);
    const compiled = fixture.compiled;
    const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find(
      (candidate) => candidate.kind === "extract" && candidate.name === "E"
    );
    const declarationFrom = importedExtractRenameSource.indexOf("extract E") + "extract ".length;
    const declarationIdentity = declaration && renameIdentityAt(compiled, declarationFrom, declarationFrom + 1);

    expect(fixture.graph.valid).toBe(true);
    expect(compiled.moduleRuntimeContext?.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(declaration).toBeDefined();
    expect(declarationIdentity).toEqual({ kind: "source", statementId: declaration?.statementId });
    expect(extractPartIdentity(compiled)).toMatchObject({
      statementId: expect.any(String),
      elementId: expect.any(String)
    });
    expect(queryDslRenameTarget(fixture.renameSnapshot, declarationFrom)).toMatchObject({ oldName: "E" });
    expect(compiled.moduleSemanticAnalysis?.instances).toHaveLength(1);
    expect(compiled.moduleSemanticAnalysis?.instances[0]?.calleeResolution).toBe("resolved");
    expect(moduleSemanticStableFingerprint(compiled)).toBeTruthy();

    const candidateSource = importedExtractRenameSource.replace("extract E(", "extract Renamed(");
    const result = planDslRenameEditsResult(fixture.renameSnapshot, declarationFrom, "Renamed");
    expect(result.status, JSON.stringify(result)).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText])).toEqual([
      [declarationFrom, declarationFrom + 1, "E", "Renamed"]
    ]);
    const plannedCandidateSource = applyEdits(importedExtractRenameSource, result.plan.edits);
    expect(plannedCandidateSource).toBe(candidateSource);

    const candidateFixture = await importedExtractRenameSnapshot(
      plannedCandidateSource,
      compiled.spans.sourceMap.sourceRevision + 1,
      compiled,
      fixture.cache
    );
    const candidate = candidateFixture.compiled;
    expect(candidateFixture.graph.valid).toBe(true);
    expect(candidate.moduleRuntimeContext?.valid).toBe(true);
    expect(candidate.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(candidate.statementMap?.statementIdByStatementIndex).toEqual(compiled.statementMap?.statementIdByStatementIndex);
    expect(candidate.statementMap?.elementIdByStatementIndex).toEqual(compiled.statementMap?.elementIdByStatementIndex);
    expect(extractPartIdentity(candidate)).toEqual(extractPartIdentity(compiled));
    expect(renameIdentityAt(candidate, declarationFrom, declarationFrom + "Renamed".length)).toEqual(declarationIdentity);
    expect(moduleSemanticStableFingerprint(candidate)).toBe(moduleSemanticStableFingerprint(compiled));
    expect(candidate.moduleSemanticAnalysis?.instances.map((instance) => [
      instance.statementId,
      instance.calleeResolution,
      instance.callee?.definitionStatementId
    ])).toEqual(compiled.moduleSemanticAnalysis?.instances.map((instance) => [
      instance.statementId,
      instance.calleeResolution,
      instance.callee?.definitionStatementId
    ]));
    expect(candidate.moduleRuntimeContext?.graph.dependencyFingerprints)
      .toEqual(compiled.moduleRuntimeContext?.graph.dependencyFingerprints);
    expect(candidate.moduleRuntimeContext?.graph.rootSource).toMatchObject({
      normalizedSource: candidateSource,
      sourceRevision: compiled.spans.sourceMap.sourceRevision + 1
    });
    const beforeGraph = compiled.moduleRuntimeContext?.graph;
    const afterGraph = candidate.moduleRuntimeContext?.graph;
    expect(afterGraph?.nodes.get(importedExtractRenameLibrary.documentId)?.artifact.source)
      .toBe(beforeGraph?.nodes.get(importedExtractRenameLibrary.documentId)?.artifact.source);
    const beforeImports = beforeGraph?.nodes.get(beforeGraph.rootDocumentId)?.artifact.imports;
    const afterImports = afterGraph?.nodes.get(afterGraph.rootDocumentId)?.artifact.imports;
    expect(afterImports?.map((item) => [item.identity.localIdentity, item.alias, item.importPath]))
      .toEqual(beforeImports?.map((item) => [item.identity.localIdentity, item.alias, item.importPath]));
    expect(afterGraph?.edges.map((edge) => [edge.importIdentity.localIdentity, edge.targetDocumentId, edge.status]))
      .toEqual(beforeGraph?.edges.map((edge) => [edge.importIdentity.localIdentity, edge.targetDocumentId, edge.status]));
  });

  it("renames an extract head and its resolved reference from either token with one identity", async () => {
    const source = `${importedExtractRenameSource}\nreverse E::part()`;
    const fixture = await importedExtractRenameSnapshot(source);
    const compiled = fixture.compiled;
    const declarationFrom = source.indexOf("extract E") + "extract ".length;
    const referenceFrom = source.lastIndexOf("E::part");
    const declarationIdentity = renameIdentityAt(compiled, declarationFrom, declarationFrom + 1);
    const referenceIdentity = renameIdentityAt(compiled, referenceFrom, referenceFrom + 1);

    expect(fixture.graph.valid).toBe(true);
    expect(compiled.moduleRuntimeContext?.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(declarationIdentity).toEqual({ kind: "source", statementId: expect.any(String) });
    expect(referenceIdentity).toEqual(declarationIdentity);
    expect(queryDslRenameTarget(fixture.renameSnapshot, declarationFrom)).toMatchObject({ oldName: "E", sourceRevision: 7 });
    expect(queryDslRenameTarget(fixture.renameSnapshot, referenceFrom)).toMatchObject({ oldName: "E", sourceRevision: 7 });

    const fromDeclaration = planDslRenameEditsResult(fixture.renameSnapshot, declarationFrom, "Renamed");
    const fromReference = planDslRenameEditsResult(fixture.renameSnapshot, referenceFrom, "Renamed");
    expect([fromDeclaration.status, fromReference.status], JSON.stringify([fromDeclaration, fromReference]))
      .toEqual(["ok", "ok"]);
    if (fromDeclaration.status !== "ok" || fromReference.status !== "ok") return;
    expect(fromReference.plan.target).toMatchObject({ oldName: "E", sourceRevision: compiled.spans.sourceMap.sourceRevision });
    expect(fromDeclaration.plan.target).toMatchObject({ oldName: "E", sourceRevision: compiled.spans.sourceMap.sourceRevision });
    expect(fromReference.plan.edits).toEqual(fromDeclaration.plan.edits);
    expect(fromDeclaration.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText])).toEqual([
      [declarationFrom, declarationFrom + 1, "E", "Renamed"],
      [referenceFrom, referenceFrom + 1, "E", "Renamed"]
    ]);
    const candidateSource = applyEdits(source, fromDeclaration.plan.edits);
    expect(candidateSource).toBe(source
      .replace("extract E(", "extract Renamed(")
      .replace("reverse E::part()", "reverse Renamed::part()"));
    expect(candidateSource).toContain("Renamed::part()");
    expect(candidateSource).toContain("parts: [part: start..end]");

    const candidateFixture = await importedExtractRenameSnapshot(
      candidateSource,
      compiled.spans.sourceMap.sourceRevision + 1,
      compiled,
      fixture.cache
    );
    const candidate = candidateFixture.compiled;
    const renamedDeclarationFrom = candidateSource.indexOf("extract Renamed") + "extract ".length;
    const renamedReferenceFrom = candidateSource.lastIndexOf("Renamed::part");
    expect(candidateFixture.graph.valid).toBe(true);
    expect(candidate.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(candidate.statementMap?.statementIdByStatementIndex).toEqual(compiled.statementMap?.statementIdByStatementIndex);
    expect(candidate.statementMap?.elementIdByStatementIndex).toEqual(compiled.statementMap?.elementIdByStatementIndex);
    expect(extractPartIdentity(candidate)).toEqual(extractPartIdentity(compiled));
    expect(renameIdentityAt(candidate, renamedDeclarationFrom, renamedDeclarationFrom + "Renamed".length))
      .toEqual(declarationIdentity);
    expect(renameIdentityAt(candidate, renamedReferenceFrom, renamedReferenceFrom + "Renamed".length))
      .toEqual(declarationIdentity);
    expect(moduleSemanticStableFingerprint(candidate)).toBe(moduleSemanticStableFingerprint(compiled));
  });

  it("allows a Layer name and safely qualifies capture but rejects ordinary same-scope collision during imported extract rename", async () => {
    const layerSource = `${importedExtractRenameSource}\nlayer Renamed`;
    const layerFixture = await importedExtractRenameSnapshot(layerSource);
    const offset = layerSource.indexOf("extract E") + "extract ".length;
    expect(layerFixture.graph.valid).toBe(true);
    expect(layerFixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const renamed = planDslRenameEditsResult(layerFixture.renameSnapshot, offset, "Renamed");
    if (renamed.status !== "ok") throw new Error("Cross-namespace rename rejected");
    expect(applyEdits(layerSource, renamed.plan.edits)).toBe(layerSource
      .replace("extract E(", "extract Renamed(")
      .replace("reverse E::part()", "reverse Renamed::part()"));

    const collisionSource = `${importedExtractRenameSource}\nconst Renamed: number = 99`;
    const collisionFixture = await importedExtractRenameSnapshot(collisionSource);
    expect(collisionFixture.graph.valid).toBe(true);
    expect(collisionFixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(planDslRenameEditsResult(collisionFixture.renameSnapshot, offset, "Renamed").status).toBe("rejected");

    const captureSource = [
      importedExtractRenameSource,
      "namespace Inner {",
      "  line Local = segment(start: (0, 0), end: (20, 0))",
      "  extract Renamed(source: Local, parts: [part: start..end])",
      "  reverse E::part()",
      "}"
    ].join("\n");
    const captureFixture = await importedExtractRenameSnapshot(captureSource);
    const captureCompiled = captureFixture.compiled;
    const declarationFrom = captureSource.indexOf("extract E") + "extract ".length;
    const referenceFrom = captureSource.lastIndexOf("E::part");
    expect(captureFixture.graph.valid).toBe(true);
    expect(captureCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(renameIdentityAt(captureCompiled, referenceFrom, referenceFrom + 1)).toEqual(
      renameIdentityAt(captureCompiled, declarationFrom, declarationFrom + 1)
    );

    const capturedSource = captureSource
      .replace("extract E(", "extract Renamed(")
      .replace("reverse E::part()", "reverse Renamed::part()");
    const capturedFixture = await importedExtractRenameSnapshot(
      capturedSource,
      captureCompiled.spans.sourceMap.sourceRevision + 1,
      captureCompiled,
      captureFixture.cache
    );
    const capturedReferenceFrom = capturedSource.lastIndexOf("Renamed::part");
    expect(capturedFixture.graph.valid).toBe(true);
    expect(capturedFixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(renameIdentityAt(capturedFixture.compiled, capturedReferenceFrom, capturedReferenceFrom + "Renamed".length))
      .not.toEqual(renameIdentityAt(captureCompiled, declarationFrom, declarationFrom + 1));
    expect(moduleSemanticStableFingerprint(capturedFixture.compiled))
      .toBe(moduleSemanticStableFingerprint(captureCompiled));
    const qualified=planDslRenameEditsResult(captureFixture.renameSnapshot,declarationFrom,"Renamed");
    expect(qualified.status).toBe("ok");
    if(qualified.status!=="ok")throw Error(qualified.rejection.reason);
    expect(applyEdits(captureSource,qualified.plan.edits)).toBe(captureSource.replace("extract E(","extract Renamed(").replace("reverse E::part()","reverse ::Renamed::part()"));
  });

  it("allows ordinary element Rename with a current imported Module context", async () => {
    const fixture = await importedElementRenameSnapshot(importedElementRenameSource);

    expect(fixture.graph.valid).toBe(true);
    expect(fixture.moduleAnalysis.valid).toBe(true);
    expect(fixture.moduleContext.valid).toBe(true);
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.compiled.moduleRuntimeContext?.graph).toBe(fixture.graph);
    expect(fixture.compiled.moduleMaterialization).toBeTruthy();

    const candidateSource = importedElementRenameSource
      .replace("point A =", "point StartPoint =")
      .replace("start: A", "start: StartPoint");
    const candidateFixture = await importedElementRenameSnapshot(candidateSource, 8, fixture.compiled, fixture.cache);
    const candidate = candidateFixture.compiled;
    expect(candidate.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(candidate.spans.sourceMap.source).toBe(candidateSource);
    expect(candidate.spans.sourceMap.sourceRevision).toBe(8);
    expect(candidate.sourceLexicalNamespace).toBeTruthy();
    expect(candidate.moduleSemanticAnalysis).toBeTruthy();
    expect(candidate.moduleRuntimeContext?.valid).toBe(true);
    expect(candidate.moduleRuntimeContext?.graph.valid).toBe(true);
    expect(candidate.statementMap?.elementIdByStatementIndex).toEqual(fixture.compiled.statementMap?.elementIdByStatementIndex);
    expect(candidate.statementMap?.statementIdByStatementIndex).toEqual(fixture.compiled.statementMap?.statementIdByStatementIndex);
    const beforeGraph = fixture.compiled.moduleRuntimeContext?.graph;
    const afterGraph = candidate.moduleRuntimeContext?.graph;
    const graphEdges = (graph: NonNullable<typeof beforeGraph>) => graph.edges.map((edge) => ({
      importerDocumentId: edge.importerDocumentId,
      importIdentity: edge.importIdentity.localIdentity,
      importPath: edge.importPath,
      alias: edge.alias,
      targetDocumentId: edge.targetDocumentId,
      status: edge.status
    }));
    expect(beforeGraph).toBeDefined();
    expect(afterGraph).toBeDefined();
    if (!beforeGraph || !afterGraph) return;
    expect(afterGraph.rootSource.normalizedSource).toBe(candidateSource);
    expect(afterGraph.rootSource.sourceRevision).toBe(8);
    expect(graphEdges(afterGraph)).toEqual(graphEdges(beforeGraph));
    expect(afterGraph.nodes.get(importedElementRenameLibrary.documentId)?.artifact.source.normalizedSource)
      .toBe(importedElementRenameLibrary.normalizedSource);
    const rootTarget = fixture.compiled.document?.elements.find((element) => element.name === "A");
    const rootTargetStatement = rootTarget && fixture.compiled.statementMap?.byElementId.get(rootTarget.id);
    const rootTargetStatementId = rootTargetStatement && fixture.compiled.statementMap?.statementIdByStatementIndex?.get(rootTargetStatement.statementIndex);
    const beforeNamespaceDeclaration = rootTargetStatementId && fixture.compiled.sourceLexicalNamespace?.allDeclarations
      .find((declaration) => declaration.statementId === rootTargetStatementId);
    const afterNamespaceDeclaration = rootTargetStatementId && candidate.sourceLexicalNamespace?.allDeclarations
      .find((declaration) => declaration.statementId === rootTargetStatementId);
    expect(beforeNamespaceDeclaration).toMatchObject({ kind: "geometry", name: "A" });
    expect(afterNamespaceDeclaration).toMatchObject({ kind: "geometry", name: "StartPoint" });
    expect(candidate.document?.elements.find((element) => element.id === rootTarget?.id)?.name).toBe("StartPoint");
    expect(validateRenameReferenceStability({ before: fixture.compiled, after: candidate })).toEqual({ verdict: "ok" });
    expect(moduleSemanticStableFingerprint(fixture.compiled)).toBeTruthy();
    expect(moduleSemanticStableFingerprint(candidate)).toBe(moduleSemanticStableFingerprint(fixture.compiled));
    expect(candidate.moduleSemanticAnalysis?.instances.map((instance) => [
      instance.statementId,
      instance.calleeResolution,
      instance.callee?.definitionStatementId
    ])).toEqual(fixture.compiled.moduleSemanticAnalysis?.instances.map((instance) => [
      instance.statementId,
      instance.calleeResolution,
      instance.callee?.definitionStatementId
    ]));
    expect(candidate.moduleRuntimeContext?.graph.dependencyFingerprints)
      .toEqual(fixture.compiled.moduleRuntimeContext?.graph.dependencyFingerprints);
    const beforeEvaluation = evaluatedScalarBindings(fixture.compiled);
    const afterEvaluation = evaluatedScalarBindings(candidate);
    expect(afterEvaluation.errors).toEqual(beforeEvaluation.errors);
    expect(geometryWithoutNames(afterEvaluation.computedGeometry)).toEqual(geometryWithoutNames(beforeEvaluation.computedGeometry));

    const declarationFrom = at(importedElementRenameSource, "A =");
    const referenceFrom = at(importedElementRenameSource, "start: A") + "start: ".length;
    const occurrences = createDslSemanticOccurrenceIndex(fixture.compiled).occurrences;
    const declarationOccurrence = occurrences.find((occurrence) => occurrence.kind === "declaration" && occurrence.from === declarationFrom);
    const referenceOccurrence = occurrences.find((occurrence) => occurrence.kind === "reference" && occurrence.from === referenceFrom);
    expect(declarationOccurrence?.identity).toEqual(referenceOccurrence?.identity);
    expect(declarationOccurrence?.identity).toMatchObject({ kind: "element", elementId: rootTarget?.id });

    const declarationResult = planDslRenameEditsResult(
      fixture.renameSnapshot,
      declarationFrom,
      "StartPoint"
    );
    const referenceResult = planDslRenameEditsResult(fixture.renameSnapshot, referenceFrom, "StartPoint");
    expect(declarationResult.status).toBe("ok");
    expect(referenceResult.status).toBe("ok");
    if (declarationResult.status !== "ok" || referenceResult.status !== "ok") return;
    expect(declarationResult.plan.target.oldName).toBe("A");
    expect(referenceResult.plan.target.oldName).toBe("A");
    expect(declarationResult.plan.edits).toEqual(referenceResult.plan.edits);
    expect(declarationResult.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText])).toEqual([
      [declarationFrom, declarationFrom + 1, "A", "StartPoint"],
      [referenceFrom, referenceFrom + 1, "A", "StartPoint"]
    ]);
    expect(applyEdits(importedElementRenameSource, declarationResult.plan.edits)).toBe(candidateSource);

    const unusedFrom = at(importedElementRenameSource, "Unused =");
    const unusedResult = planDslRenameEditsResult(fixture.renameSnapshot, unusedFrom, "FreePoint");
    expect(unusedResult.status).toBe("ok");
    if (unusedResult.status !== "ok") return;
    expect(unusedResult.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText])).toEqual([
      [unusedFrom, unusedFrom + "Unused".length, "Unused", "FreePoint"]
    ]);
    const unusedCandidateSource = applyEdits(importedElementRenameSource, unusedResult.plan.edits);
    const unusedCandidate = await importedElementRenameSnapshot(unusedCandidateSource, 8, fixture.compiled, fixture.cache);
    expect(unusedCandidate.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("does not edit comments, string contents, or unrelated same-named geometry in an imported Module root", async () => {
    const source = [
      importedElementRenameSource,
      "// A in a comment",
      'const label: string = "A"',
      "namespace Other {",
      "  point A = coordinate(x: 100, y: 20)",
      "}"
    ].join("\n");
    const fixture = await importedElementRenameSnapshot(source);
    expect(fixture.graph.valid).toBe(true);
    expect(fixture.moduleContext.valid).toBe(true);
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const from = at(source, "A =");
    const result = planDslRenameEditsResult(fixture.renameSnapshot, from, "StartPoint");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.edits.map((edit) => [source.slice(edit.from, edit.to), edit.newText])).toEqual([
      ["A", "StartPoint"],
      ["A", "StartPoint"]
    ]);
    const renamed = applyEdits(source, result.plan.edits);
    expect(renamed).toContain('import "../modules/library.nui" as lib');
    expect(renamed).toContain("instance top = lib::Panel()");
    expect(renamed).toContain("// A in a comment");
    expect(renamed).toContain('const label: string = "A"');
    expect(renamed).toContain("point A = coordinate(x: 100, y: 20)");
  });

  it("keeps ordinary element Rename controls valid without imports and with an import only", async () => {
    const noImport = snapshot(importedElementRenameSourceWithoutImportOrInstance);
    const noImportResult = planDslRenameEditsResult(
      noImport,
      at(importedElementRenameSourceWithoutImportOrInstance, "A ="),
      "StartPoint"
    );
    expect(noImportResult.status).toBe("ok");

    const importOnly = await importedElementRenameSnapshot(importedElementRenameSourceWithoutInstance);
    expect(importOnly.graph.valid).toBe(true);
    expect(importOnly.moduleContext.valid).toBe(true);
    expect(importOnly.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(importOnly.compiled.moduleMaterialization).toBeUndefined();
    const importOnlyResult = planDslRenameEditsResult(
      importOnly.renameSnapshot,
      at(importedElementRenameSourceWithoutInstance, "A ="),
      "StartPoint"
    );
    expect(importOnlyResult.status).toBe("ok");

    const ordinaryUnused = planDslRenameEditsResult(
      noImport,
      at(importedElementRenameSourceWithoutImportOrInstance, "Unused ="),
      "FreePoint"
    );
    expect(ordinaryUnused.status).toBe("ok");
  });

  it("renames statement-for carries through next and escaped references", () => {
    const source = [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = i",
      "}",
      "const result: number = total"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "total"), "sum");
    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["total", "total", "total"]);
    expect(applyEdits(source, plan!.edits)).toContain("next sum = i");
    expect(applyEdits(source, plan!.edits)).toContain("const result: number = sum");
  });

  it("renames a typed declaration from either its declaration or reference", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + 1"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const declaration = queryDslRenameTarget(baseSnapshot, at(source, "width"));
    const referenceStart = at(source, "= width") + "= ".length;
    const reference = queryDslRenameTarget(baseSnapshot, referenceStart);
    expect(declaration?.range).toEqual({ from: at(source, "width"), to: at(source, "width") + 5 });
    expect(reference?.range).toEqual({ from: referenceStart, to: referenceStart + "width".length });
    const plan = planDslRenameEdits(baseSnapshot, at(source, "= width") + "= ".length, "横幅");
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["width", "width"]);
    expect(plan?.edits.every((edit) => edit.newText === "横幅")).toBe(true);
  });

  it.each([
    {
      source: "nui 1\n\nconst zoom_ratio: number = 2\nconst SA: number = 7 * zoom_ratio",
      before: "zoom_ratio",
      after: "ZOOM_RATIO",
      expected: "nui 1\n\nconst ZOOM_RATIO: number = 2\nconst SA: number = 7 * ZOOM_RATIO"
    },
    {
      source: "nui 1\nconst length: number = 12\npoint B = coordinate(x: length + 5, y: 0)",
      before: "length",
      after: "width",
      expected: "nui 1\nconst width: number = 12\npoint B = coordinate(x: width + 5, y: 0)"
    },
    {
      source: "nui 1\nconst printScale: number = 120\nlayout Main (scale: printScale) {\n}",
      before: "printScale",
      after: "outputScale",
      expected: "nui 1\nconst outputScale: number = 120\nlayout Main (scale: outputScale) {\n}"
    },
    {
      source: "nui 1\nconst length: number = 12\n\npoint P = coordinate(\n  x: length,\n  y: 0\n)",
      before: "length",
      after: "width",
      expected: "nui 1\nconst width: number = 12\n\npoint P = coordinate(\n  x: width,\n  y: 0\n)"
    }
  ])("preserves exact Source when renaming $before in its authored context", ({ source, before, after, expected }) => {
    const state = snapshot(source);
    const declarationStart = source.indexOf(before);
    const referenceStart = source.lastIndexOf(before);
    expect(referenceStart).toBeGreaterThan(declarationStart);
    const expectedEdits = [declarationStart, referenceStart].map(from => ({
      from, to: from + before.length, expectedText: before, newText: after
    }));
    for (const cursor of [declarationStart, referenceStart, referenceStart + 3, referenceStart + before.length - 1]) {
      const plan = planDslRenameEdits(state, cursor, after);
      expect(plan).not.toBeNull();
      expect([...plan!.edits].sort((left, right) => left.from - right.from)).toEqual(expectedEdits);
      expect(applyEdits(source, plan!.edits)).toBe(expected);
    }
  });

  it("renames the exact bound choice property reference without touching the property label", () => {
    const source = [
      "nui 1",
      "const side: choice(right, left) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line AB = segment(start: A, end: B)",
      "line Off = offset(sources: [AB], distance: 3, side: side)"
    ].join("\n");
    const state = snapshot(source);
    const reference = source.lastIndexOf("side");
    const plan = planDslRenameEdits(state, reference, "offsetSide");
    expect(plan).not.toBeNull();
    expect([...plan!.edits].sort((a, b) => a.from - b.from)).toEqual(
      [source.indexOf("side"), reference].map(from => ({
        from, to: from + 4, expectedText: "side", newText: "offsetSide"
      }))
    );
    expect(applyEdits(source, plan!.edits)).toBe(
      source.replace("const side:", "const offsetSide:").replace("side: side)", "side: offsetSide)")
    );
    expect(queryDslRenameTarget(state, 0)).toBeNull();
  });

  it("renames a named broad-path array consumed by Join", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line First = segment(start: A, end: B)",
      "const parts: path[] = [First]",
      "line Joined = join(paths: parts, closed: false)"
    ].join("\n");
    const result = planDslRenameEditsResult(snapshot(source), at(source, "paths: parts") + "paths: ".length, "outlineParts");

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["parts", "parts"]);
    expect(compile(applyEdits(source, result.plan.edits)).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("renames a value-for binder only within its mapped body", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "const doubled: number[] = for item in values { item * 2 }"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const binderFrom = source.indexOf("item in");
    const bodyReferenceFrom = source.indexOf("{ item") + "{ ".length;
    const target = queryDslRenameTarget(baseSnapshot, binderFrom);
    expect(target?.oldName).toBe("item");
    const plan = planDslRenameEditsResult(baseSnapshot, bodyReferenceFrom, "value");
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") return;
    expect(plan.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["item", "item"]);
    expect(plan.plan.edits.every((edit) => edit.newText === "value")).toBe(true);
    expect(compile(applyEdits(source, plan.plan.edits)).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("renames a geometry value-for binder and its property references only within the mapped body", () => {
    const source = [
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x, y: item#y) }"
    ].join("\n");
    const plan = planDslRenameEditsResult(snapshot(source, 7, true), at(source, "item#x") + 1, "pointValue");
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") return;
    expect(plan.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["item", "item", "item"]);
    expect(plan.plan.edits.every((edit) => edit.newText === "pointValue")).toBe(true);
    expect(compile(applyEdits(source, plan.plan.edits), 7, true).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("renames a nominal-record value-for binder and its field references only within the mapped body", () => {
    const source = [
      "nui 1",
      "record Pair(",
      "  x: number,",
      "  label: string,",
      ")",
      "const first: Pair = Pair(x: 1, label: \"🧵item\")",
      "const pairs: Pair[] = [first]",
      "const item: number = 7",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + first.x, label: item.label) }",
      "const outside: number = item"
    ].join("\n");
    const before = snapshot(source);
    const position = at(source, "item.x") + 1;
    const plan = planDslRenameEditsResult(before, position, "pair");
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") return;
    expect(plan.plan.edits).toEqual(["item in", "item.x", "item.label"].map(token => ({
      from: at(source, token), to: at(source, token) + "item".length, expectedText: "item", newText: "pair"
    })));
    const renamed = applyEdits(source, plan.plan.edits);
    expect(renamed).toBe(source.replace("for item in", "for pair in").replace("item.x", "pair.x").replace("item.label", "pair.label"));
    const after = compile(renamed);
    expect(after.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const mappedBody = (compiled: CompiledDslDocument) =>
      (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.mappedRecordCollectionBodies[0];
    const original = mappedBody(before.semantic!.compiled!);
    expect(original?.sourceTypeIdentity).toBeDefined();
    expect(mappedBody(after)).toMatchObject({
      binderId: original?.binderId,
      sourceTypeIdentity: original?.sourceTypeIdentity,
      resultTypeIdentity: original?.resultTypeIdentity
    });
    expect(planDslRenameEditsResult(before, position, "first")).toMatchObject({
      status: "rejected",
      rejection: { reason: "reference-resolution-change" }
    });
  });

  it("renames a geometry value-for binder used by a builtin operand without touching ordinary geometry", () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { if (distance(item, Origin) > 0) { item } else { coordinate(x: 0, y: 0) } }",
      "point item = coordinate(x: 99, y: 99)"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const plan = planDslRenameEditsResult(baseSnapshot, at(source, "distance(item") + "distance(".length, "value");
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") return;
    expect(plan.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["item", "item", "item"]);
    expect(plan.plan.edits.every((edit) => edit.newText === "value")).toBe(true);
    const renamed = applyEdits(source, plan.plan.edits);
    expect(renamed).toContain("distance(value, Origin)");
    expect(renamed).toContain("point item = coordinate(x: 99, y: 99)");
    expect(renamed).toContain("point Origin = coordinate");
    expect(compile(renamed).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const originReferenceStart = at(source, ", Origin") + 2;
    const originPlan = planDslRenameEditsResult(baseSnapshot, originReferenceStart, "Anchor");
    expect(originPlan.status).toBe("ok");
    if (originPlan.status !== "ok") return;
    expect(originPlan.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["Origin", "Origin"]);
    const renamedOrigin = applyEdits(source, originPlan.plan.edits);
    expect(renamedOrigin).toContain("distance(item, Anchor)");
    expect(renamedOrigin).toContain("point Anchor = coordinate");
    expect(renamedOrigin).toContain("for item in points");
    expect(compile(renamedOrigin).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("rejects a geometry value-for rename that would capture an ordinary builtin operand", () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { if (distance(item, Origin) > 0) { item } else { coordinate(x: 0, y: 0) } }"
    ].join("\n");
    const plan = planDslRenameEditsResult(snapshot(source), at(source, "distance(item") + "distance(".length, "Origin");
    expect(plan.status).toBe("rejected");
    if (plan.status !== "rejected") return;
    expect(plan.rejection).toMatchObject({
      reason: "reference-resolution-change",
      family: "typed",
      referencedName: "Origin"
    });
  });

  it("rejects a geometry value-for rename that would capture an ordinary geometry name", () => {
    const source = [
      "nui 1",
      "point other = coordinate(x: 9, y: 9)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { coordinate(x: other#x, y: item#y) }"
    ].join("\n");
    const plan = planDslRenameEditsResult(snapshot(source, 7, true), at(source, "item in"), "other");
    expect(plan.status).toBe("rejected");
    if (plan.status !== "rejected") return;
    expect(plan.rejection).toMatchObject({
      reason: "reference-resolution-change",
      family: "typed",
      referencedName: "other"
    });
  });

  it("renames a root immutable geometry alias without touching its backing geometry", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const P: point = A",
      "point Use = offset(from: P, dx: 1, dy: 0)"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "from: P") + "from: ".length, "Renamed");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["P", "P"]);
    expect(plan?.edits.every((edit) => edit.newText === "Renamed")).toBe(true);
    expect(plan?.edits.some((edit) => source.slice(edit.from, edit.to) === "A")).toBe(false);
  });

  it("renames a root geometry value-if condition through the ordinary scalar identity", () => {
    const source = [
      "nui 1",
      "const flag: boolean = true",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = if (flag) { A } else { B }"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "if (flag") + "if (".length, "enabled");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["flag", "flag"]);
    expect(applyEdits(source, plan!.edits)).toContain("if (enabled)");
  });

  it("renames a collection value-if condition through the ordinary scalar identity", () => {
    const source = [
      "nui 1",
      "const flag: boolean = true",
      "const leftValues: number[] = [1, 2]",
      "const rightValues: number[] = [3]",
      "const selected: number[] = if (flag) { leftValues } else { rightValues }"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "if (flag") + "if (".length, "enabled");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["flag", "flag"]);
    expect(applyEdits(source, plan!.edits)).toContain("if (enabled)");
  });

  it("renames a root geometry value-match scrutinee through the choice identity", () => {
    const source = [
      "nui 1",
      "const side: choice(left, right) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = match side { @left => A @right => B }"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "match side") + "match ".length, "whichSide");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["side", "side"]);
    expect(applyEdits(source, plan!.edits)).toContain("match whichSide");
  });

  it("renames a constructed geometry declaration through its ordinary identity", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const L: line = segment(start: A, end: B)",
      "const Copy: line = L"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "= L") + "= ".length, "Renamed");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["L", "L"]);
    expect(plan?.edits.every((edit) => edit.newText === "Renamed")).toBe(true);
  });

  it("returns a structured typed same-scope collision while preserving the null wrapper", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + 5"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const result = planDslRenameEditsResult(baseSnapshot, at(source, "= width") + "= ".length, "result");

    expect(result).toEqual({
      status: "rejected",
      rejection: { reason: "same-scope-collision", conflictingName: "result", conflictingLine: 3 }
    });
    expect(planDslRenameEdits(baseSnapshot, at(source, "= width") + "= ".length, "result")).toBeNull();
  });

  it.each(["A-B", "A+B", "A*B", "A/B", "A%B", "A^B", "A??B"])("#2178 refuses drawable rename to %s without a plan", name => {
    const source = ["nui 1", "point A = coordinate(x: 0, y: 0)", "point B = offset(from: A, dx: 1, dy: 0)"].join("\n");
    const state = snapshot(source);
    const atName = source.indexOf("A =");
    expect(queryDslRenameTarget(state, atName)).not.toBeNull();
    expect(planDslRenameEditsResult(state, atName, name)).toMatchObject({ status: "rejected", rejection: { reason: "invalid-name" } });
    expect(planDslRenameEdits(state, atName, name)).toBeNull();
    expect(planDslRenameEdits(state, atName, "手芸_1")).not.toBeNull();
  });

  it("returns a structured invalid-name rejection from the typed analyzer", () => {
    const source = "nui 1\nconst width: number = 10";

    expect(planDslRenameEditsResult(snapshot(source), at(source, "width"), "")).toEqual({
      status: "rejected",
      rejection: { reason: "invalid-name", message: "名前は空にできません。" }
    });
  });

  it("qualifies a typed reference instead of rejecting a safely repairable capture", () => {
    const source = [
      "nui 1",
      "const outer: number = 1",
      "namespace G {",
      "  const inner: number = 2",
      "  const use: number = outer",
      "}"
    ].join("\n");

    const result = planDslRenameEditsResult(snapshot(source), at(source, "= outer") + "= ".length, "inner");

    expect(result.status).toBe("ok");
    if(result.status!=="ok")throw Error(result.rejection.reason);
    expect(applyEdits(source,result.plan.edits)).toBe(source.replace("const outer:","const inner:").replace("= outer","= ::inner"));
  });

  const qualifiedTypedRenameVariants = [
    ...qualifiedTypedRenameCases.map((testCase) => ({ ...testCase, withUnrelatedModule: false })),
    ...qualifiedTypedRenameCasesWithModule
  ];

  it.each(qualifiedTypedRenameVariants)("preserves only the terminal leaf for $label", (testCase) => {
    const oracle = assertIndependentTypedRenameOracle(
      testCase.source,
      testCase.expectedSource,
      testCase.oldName,
      testCase.newName,
      [testCase.sourceReference],
      [testCase.expectedReference]
    );
    if (!oracle) throw new Error("expected an independent typed Rename oracle");

    if (testCase.withUnrelatedModule && testCase.label.startsWith("A")) {
      const outside = oracle.expected.bindingAnalysis?.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "outside_angle");
      expect(outside && evaluatedScalarBindings(oracle.expected).computedScalarBindings?.get(outside.id)).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 45 }
      });
    }
    if (testCase.withUnrelatedModule && testCase.label.startsWith("C absolute")) {
      const shadowStart = testCase.expectedSource.indexOf("const chest_dart_angle: number = 99") + "const ".length;
      const shadow = typedIdentityAt(oracle.expected, "declaration", shadowStart, shadowStart + "chest_dart_angle".length);
      expect(shadow).toMatchObject({ kind: "typed" });
      if (shadow?.kind === "typed") expect(shadow.bindingId).not.toBe(oracle.target.id);
    }

    const declarationFrom = testCase.source.indexOf("const " + testCase.oldName) + "const ".length;
    const result = planDslRenameEditsResult(snapshot(testCase.source), declarationFrom, testCase.newName);
    const observed = result.status === "ok"
      ? {
          status: result.status,
          rejection: null,
          edits: result.plan.edits.map((edit) => ({
            from: edit.from,
            to: edit.to,
            oldText: testCase.source.slice(edit.from, edit.to),
            newText: edit.newText
          })).sort((left, right) => left.from - right.from),
          candidateSource: applyEdits(testCase.source, result.plan.edits)
        }
      : { status: result.status, rejection: result.rejection, edits: [], candidateSource: null };
    const declarationStart = declarationFrom;
    const referenceStart = testCase.source.indexOf(testCase.sourceReference) + testCase.sourceReference.length - testCase.oldName.length;
    const expectedEdits = [
      { from: declarationStart, to: declarationStart + testCase.oldName.length, oldText: testCase.oldName, newText: testCase.newName },
      { from: referenceStart, to: referenceStart + testCase.oldName.length, oldText: testCase.oldName, newText: testCase.newName }
    ].sort((left, right) => left.from - right.from);

    expect(observed).toEqual({ status: "ok", rejection: null, edits: expectedEdits, candidateSource: testCase.expectedSource });

  });

  it("renames nested qualified and unqualified uses of one binding while preserving unrelated text", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  namespace Inner {",
      "    const dart_close_angle: number = 15",
      "    const inside_use: number = dart_close_angle + 1",
      "  }",
      "}",
      "const first_use: number = Front::Inner::dart_close_angle + 2",
      "const second_use: number = Front::Inner::dart_close_angle + 3",
      "// @Front::Inner::dart_close_angle in a comment stays authored",
      "const note: string = \"@Front::Inner::dart_close_angle\"",
      "namespace Other {",
      "  const dart_close_angle: number = 99",
      "}"
    ].join("\n");
    const expectedSource = [
      "nui 1",
      "namespace Front {",
      "  namespace Inner {",
      "    const chest_dart_angle: number = 15",
      "    const inside_use: number = chest_dart_angle + 1",
      "  }",
      "}",
      "const first_use: number = Front::Inner::chest_dart_angle + 2",
      "const second_use: number = Front::Inner::chest_dart_angle + 3",
      "// @Front::Inner::dart_close_angle in a comment stays authored",
      "const note: string = \"@Front::Inner::dart_close_angle\"",
      "namespace Other {",
      "  const dart_close_angle: number = 99",
      "}"
    ].join("\n");
    const references = ["= dart_close_angle", "Front::Inner::dart_close_angle", "Front::Inner::dart_close_angle"];
    const expectedReferences = ["= chest_dart_angle", "Front::Inner::chest_dart_angle", "Front::Inner::chest_dart_angle"];
    assertIndependentTypedRenameOracle(source, expectedSource, "dart_close_angle", "chest_dart_angle", references, expectedReferences);

    const declarationFrom = source.indexOf("const dart_close_angle") + "const ".length;
    const result = planDslRenameEditsResult(snapshot(source), declarationFrom, "chest_dart_angle");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    let referenceSearchFrom = 0;
    const expectedReferenceEdits = references.map((reference) => {
      const start = source.indexOf(reference, referenceSearchFrom);
      referenceSearchFrom = start + reference.length;
      return { from: start + reference.length - "dart_close_angle".length, to: start + reference.length, oldText: "dart_close_angle", newText: "chest_dart_angle" };
    });
    expect(result.plan.edits.map((edit) => ({
      from: edit.from,
      to: edit.to,
      oldText: source.slice(edit.from, edit.to),
      newText: edit.newText
    }))).toEqual([
      { from: declarationFrom, to: declarationFrom + "dart_close_angle".length, oldText: "dart_close_angle", newText: "chest_dart_angle" },
      ...expectedReferenceEdits
    ].sort((left, right) => left.from - right.from));
    expect(applyEdits(source, result.plan.edits)).toBe(expectedSource);
  });

  it("keeps qualified separators outside the target range", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  point Shoulder = coordinate(x: 0, y: 0)",
      "}",
      "point Use = offset(from: Front::Shoulder, dx: 1, dy: 0)"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const group = queryDslRenameTarget(baseSnapshot, at(source, "Front::Shoulder"));
    const shoulder = queryDslRenameTarget(baseSnapshot, at(source, "Front::Shoulder") + "Front::".length);
    expect(group?.oldName).toBe("Front");
    expect(shoulder?.oldName).toBe("Shoulder");
    expect(group?.range).toEqual({ from: at(source, "Front::Shoulder"), to: at(source, "Front::Shoulder") + "Front".length });
    expect(shoulder?.range.from).toBe(at(source, "Front::Shoulder") + "Front::".length);
  });

  it("projects an element rename without changing comments or unrelated text", () => {
    const source = [
      "nui 1",
      "// Base in a comment",
      "point Base = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point Use = offset(",
      "  from: Base,",
      "  dx: 1,",
      "  dy: 0,",
      ")",
      "point BaseCopy = coordinate(x: 2, y: 0)"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "from: Base") + "from: ".length, "Renamed");
    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => edit.expectedText)).toEqual(["Base", "Base"]);
    expect(plan?.edits.every((edit) => edit.newText === "Renamed")).toBe(true);
    expect(plan?.edits.some((edit) => source.slice(edit.from, edit.to) === "BaseCopy")).toBe(false);
  });

  it("projects element-side geometry properties from numeric expressions", () => {
    const source = [
      "nui 1",
      "// A in a comment",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point B = coordinate(",
      "  x: A#x + 10,",
      "  y: 0,",
      ")",
      "point ACopy = coordinate(x: 2, y: 0)",
      'text Label = label(text: "A", anchor: none, size: 3)'
    ].join("\n");
    const referenceStart = at(source, "A#x");
    const before = snapshot(source, 7, true);
    const target = queryDslRenameTarget(before, referenceStart);
    expect(target).toEqual({
      sourceRevision: 7,
      oldName: "A",
      range: { from: referenceStart, to: referenceStart + 1 }
    });
    expect(queryDslRenameTarget(before, referenceStart + 2)).toBeNull();
    const compiled = before.semantic?.compiled;
    const declarationIndex = compiled?.statements.findIndex((statement) => statement.kind === "element" && statement.name === "A");
    expect(queryDslGeometryHoverTarget({ ...before, position: referenceStart })).toEqual({
      range: target!.range,
      elementId: compiled?.statementMap?.elementIdByStatementIndex.get(declarationIndex!)
    });

    const plan = planDslRenameEdits(before, referenceStart, "Renamed");
    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => edit.expectedText)).toEqual(["A", "A"]);
    expect(plan?.edits.every((edit) => edit.newText === "Renamed")).toBe(true);
    expect(plan?.edits.every((edit) => edit.from > source.indexOf("// A"))).toBe(true);
    expect(source.slice(plan!.edits[0].from, plan!.edits[0].to)).toBe("A");
    const renamed = applyEdits(source, plan!.edits);
    expect(renamed).toBe(source.replace("point A =", "point Renamed =").replace("A#x", "Renamed#x"));
    const after = compile(renamed, 7, true);
    expect(after.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(after.statementMap?.statementIdByStatementIndex).toEqual(before.semantic?.compiled?.statementMap?.statementIdByStatementIndex);
    expect(after.statementMap?.elementIdByStatementIndex).toEqual(before.semantic?.compiled?.statementMap?.elementIdByStatementIndex);
    expect(planDslRenameEditsResult(before, referenceStart, "ACopy").status).toBe("rejected");
  });

  it("projects qualified numeric geometry-property segments independently", () => {
    const source = [
      "nui 1",
      "namespace Group {",
      "  point A = coordinate(",
      "    x: 0,",
      "    y: 0,",
      "  )",
      "}",
      "point B = coordinate(",
      "  x: Group::A#x + 10,",
      "  y: 0,",
      ")"
    ].join("\n");
    const baseSnapshot = snapshot(source, 7, true);
    const referenceStart = at(source, "Group::A#x");
    const group = queryDslRenameTarget(baseSnapshot, referenceStart);
    const elementStart = referenceStart + "Group::".length;
    const element = queryDslRenameTarget(baseSnapshot, elementStart);
    expect(group?.oldName).toBe("Group");
    expect(group?.range).toEqual({ from: referenceStart, to: referenceStart + "Group".length });
    expect(element?.oldName).toBe("A");
    expect(element?.range).toEqual({ from: elementStart, to: elementStart + 1 });
    expect(queryDslRenameTarget(baseSnapshot, referenceStart + "Group::A".length + 1)).toBeNull();

    const groupPlan = planDslRenameEdits(baseSnapshot, referenceStart, "RenamedGroup");
    expect(groupPlan).not.toBeNull();
    expect(groupPlan?.edits.map((edit) => edit.expectedText)).toEqual(["Group", "Group"]);
    const elementPlan = planDslRenameEdits(baseSnapshot, elementStart, "RenamedA");
    expect(elementPlan).not.toBeNull();
    expect(elementPlan?.edits.map((edit) => edit.expectedText)).toEqual(["A", "A"]);
    for (const plan of [groupPlan!, elementPlan!]) {
      expect(compile(applyEdits(source, plan.edits), 7, true).diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    }
  });

  it("compares canonical authored geometry dependencies even when the values are equal", () => {
    const source = [
      "nui 1", "point A = coordinate(x: 4, y: 0)",
      "point B = coordinate(x: 4, y: 0)", "point Use = coordinate(x: A#x, y: 0)"
    ].join("\n");
    const before = compile(source, 7, true);
    const accepted = compile(source.replace("point A", "point Renamed").replace("A#x", "Renamed#x"), 7, true);
    const changed = compile(source.replace("A#x", "B#x"), 7, true);
    expect(validateRenameReferenceStability({ before, after: accepted })).toEqual({ verdict: "ok" });
    expect(validateRenameReferenceStability({ before, after: changed })).toMatchObject({
      verdict: "rejected", reason: "resolution-change", detail: {
        changes: [expect.objectContaining({ line: 4, form: "expression",
          before: expect.objectContaining({ elementId: "rename-test:1" }),
          after: expect.objectContaining({ elementId: "rename-test:2" })
        })]
      }
    });
  });

  it("renames the element path of a qualified choice geometry property", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "}",
      "const direction: choice(counterclockwise, clockwise) = Outer::A#direction"
    ].join("\n");
    const baseSnapshot = snapshot(source, 7, true);
    const referenceStart = at(source, "Outer::A#direction");
    const elementStart = referenceStart + "Outer::".length;
    const target = queryDslRenameTarget(baseSnapshot, elementStart);
    const plan = planDslRenameEdits(baseSnapshot, elementStart, "RenamedArc");

    expect(target?.oldName).toBe("A");
    expect(target?.range).toEqual({ from: elementStart, to: elementStart + 1 });
    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["A", "A"]);
    expect(plan?.edits.every((edit) => source.slice(edit.from, edit.to) !== "direction")).toBe(true);
    expect(applyEdits(source, plan!.edits)).toContain("Outer::RenamedArc#direction");
    expect(queryDslRenameTarget(baseSnapshot, referenceStart + "Outer::A#".length + 1)).toBeNull();
  });

  it("qualifies only the captured ordinary reference in a semantic fallback rename", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "namespace Nested {",
      "  arc Taken = arc(center: (0, 0), radius: 20, start: 10, end: 90, direction: @clockwise)",
      "  line Use = offset(sources: [A], distance: 5, side: @right, closed: false, suppressTrimWarnings: false)",
      "}",
      "const direction: choice(counterclockwise, clockwise) = A#direction"
    ].join("\n");
    const referenceStart = at(source, "A#direction");
    const result = planDslRenameEditsResult(snapshot(source, 7, true), referenceStart, "Taken");

    expect(result.status).toBe("ok");
    if(result.status!=="ok")throw Error(result.rejection.reason);
    expect(applyEdits(source,result.plan.edits)).toBe(source.replace("arc A =","arc Taken =").replace("sources: [A]","sources: [::Taken]").replace("A#direction","Taken#direction"));
  });

  it("#2991 still rejects an outer Module input that cannot be named after lexical capture",()=>{
    const source=["nui 1","point P=coordinate(x:8,y:9)","module Maker(New:point) {","namespace Inner {","point Old=coordinate(x:0,y:0)","point Use=offset(from:New,dx:1,dy:2)","point Own=offset(from:Old,dx:1,dy:2)","}","}","instance Shape=Maker(New:P)"].join("\n");
    const before=snapshot(source);
    expect(planDslRenameEditsResult(before,at(source,"Old=coordinate")+1,"New")).toMatchObject({status:"rejected",rejection:{reason:"reference-resolution-change"}});
  });

  it("starts element rename from derived endpoint geometry properties", () => {
    const source = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point B = coordinate(",
      "  x: 10,",
      "  y: 0,",
      ")",
      "line AB = segment(",
      "  start: A,",
      "  end: B,",
      ")",
      "point Use = coordinate(",
      "  x: AB#start#x + 1,",
      "  y: 0,",
      ")"
    ].join("\n");
    const baseSnapshot = snapshot(source, 7, true);
    const referenceStart = at(source, "AB#start#x");
    expect(queryDslRenameTarget(baseSnapshot, referenceStart)?.oldName).toBe("AB");
    expect(queryDslRenameTarget(baseSnapshot, referenceStart + "AB#".length)).toBeNull();
    expect(queryDslRenameTarget(baseSnapshot, referenceStart + "AB#start#".length)).toBeNull();
    const plan = planDslRenameEdits(baseSnapshot, referenceStart, "RenamedLine");
    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => edit.expectedText)).toEqual(["AB", "AB"]);
    expect(compile(applyEdits(source, plan!.edits), 7, true).diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
  });

  it("starts rename from layout and place numeric geometry properties", () => {
    const source = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "group G = [A]",
      "layout Sheet(",
      "  scale: 1+A#x,",
      ") {",
      "  place G(",
      "    at: (3+A#x, 4+A#x),",
      "    angle: 5+A#x,",
      "    mirror: false,",
      "  )",
      "}"
    ].join("\n");
    const scaleReference = source.indexOf("A#x", source.indexOf("scale:"));
    const placeReference = source.indexOf("A#x", source.indexOf("place"));
    const xReference = source.indexOf("3+A#x") + "3+".length;
    const yReference = source.indexOf("4+A#x") + "4+".length;
    const angleReference = source.indexOf("A#x", source.indexOf("angle:"));
    for (const referenceStart of [scaleReference, placeReference, xReference, yReference, angleReference]) {
      expect(queryDslRenameTarget(snapshot(source, 7, true), referenceStart)?.oldName).toBe("A");
    }
  });

  it("routes module definitions, parameters, instances, and call labels through module semantics", () => {
    const source = [
      "nui 1",
      "module Measure(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Call = Measure(width: 10)"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const definition = planDslRenameEdits(baseSnapshot, at(source, "Measure"), "MeasureLine");
    const parameter = planDslRenameEdits(baseSnapshot, at(source, "width: number"), "length");
    expect(definition?.edits.length).toBe(2);
    expect(parameter?.edits.length).toBe(3);
  });

  it("renames nominal record types, values, fields, and record Module parameters safely", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "record Other(x: number, label: string)",
      'const input: Pair = Pair(x: 1, label: "root")',
      'const other: Other = Other(x: 2, label: "other")',
      "const alias: Pair = input",
      "module Inner(input: Pair) {",
      "  const copy: Pair = input",
      "  const member: number = input.x",
      "  const output: Pair = copy",
      "  export { output: output }",
      "}",
      "instance Use = Inner(input)",
      "const exported: number = Use.output.x"
    ].join("\n");
    const current = snapshot(source, 7, true);

    const typePlan = planDslRenameEdits(current, at(source, "record Pair") + "record ".length, "Duo");
    expect(typePlan).not.toBeNull();
    expect(typePlan?.edits.every((edit) => source.slice(edit.from, edit.to) === "Pair")).toBe(true);
    expect(typePlan?.edits.some((edit) => source.slice(edit.from, edit.to) === "Other")).toBe(false);

    const valueReferenceOffset = source.indexOf("input", source.indexOf("const alias"));
    const valuePlan = planDslRenameEdits(current, valueReferenceOffset, "config");
    expect(valuePlan).not.toBeNull();
    expect(valuePlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      "input", "input", "input"
    ]);
    expect(valuePlan?.edits.find((edit) => edit.from === source.indexOf("Inner(input)") + "Inner(".length)?.newText).toBe("input: config");

    const fieldPlan = planDslRenameEdits(current, at(source, "x: number"), "amount");
    expect(fieldPlan).not.toBeNull();
    expect(fieldPlan?.edits.every((edit) => source.slice(edit.from, edit.to) === "x")).toBe(true);
    expect(fieldPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["x", "x", "x", "x"]);
    const afterField = applyEdits(source, fieldPlan!.edits);
    expect(afterField).toContain("Use.output.amount");
    expect(compile(afterField, 8, true).diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);

    const parameterOffset = source.indexOf("input", source.indexOf("module Inner"));
    const parameterPlan = planDslRenameEdits(current, parameterOffset + 1, "source");
    expect(parameterPlan).not.toBeNull();
    const renamed = applyEdits(source, parameterPlan!.edits);
    expect(renamed).toContain("module Inner(source: Pair)");
    expect(renamed).toContain("source.x");
    expect(renamed).toContain("Inner(source: input)");

    expect(planDslRenameEditsResult(current, at(source, "record Pair") + "record ".length, "Other")).toEqual({
      status: "rejected",
      rejection: { reason: "same-scope-collision", conflictingName: "Other", conflictingLine: 3 }
    });
    expect(planDslRenameEditsResult(current, at(source, "x: number"), "label")).toEqual({
      status: "rejected",
      rejection: { reason: "same-scope-collision", conflictingName: "label", conflictingLine: 2 }
    });
  });

  const namespaceOccupants = ["layer Taken", "style Taken {", "  width: 2px,", "}",
    "line Painted[Taken] in Taken = segment(start: (0, 0), end: (8, 0))"];
  it.each([
    { family: "Style", identityKind: "modifier", body: [
      "layer Taken", "point Taken = coordinate(x: 6, y: 4)",
      "style Old {", "  width: 2px,", "}",
      "style Blocker {", "  width: 3px,", "}",
      "line Mark[Old] = segment(start: Taken, end: (10, 0))"
    ] },
    { family: "Layer", identityKind: "source", body: [
      "style Taken {", "  width: 2px,", "}", "point Taken = coordinate(x: 6, y: 4)",
      "layer Old", "layer Blocker", "line Mark[Taken] in Old = segment(start: Taken, end: (10, 0))"
    ] },
    { family: "ordinary geometry", identityKind: "element", body: [
      ...namespaceOccupants, "point Old = coordinate(x: 1, y: 2)",
      "point Blocker = coordinate(x: 5, y: 6)",
      "line Mark = segment(start: Old, end: (10, 0))"
    ] },
    { family: "Module", identityKind: "module", body: [
      ...namespaceOccupants, "module Old() {", "  point PointA = coordinate(x: 1, y: 2)", "}",
      "module Blocker() {", "  point PointB = coordinate(x: 5, y: 6)", "}", "instance Call = Old()"
    ] },
    { family: "Module parameter", identityKind: "module", body: [
      "module Measure(Old: number, Blocker: number) {",
      ...namespaceOccupants.map(line => "  " + line),
      "  point Mark = coordinate(x: Old, y: Blocker)", "}",
      "instance Call = Measure(Old: 10, Blocker: 20)"
    ] },
    { family: "Record type", identityKind: "recordType", body: [
      ...namespaceOccupants, "record Old(amount: number)", "record Blocker(amount: number)",
      "const Input: Old = Old(amount: 10)", "const Result: number = Input.amount"
    ] },
    { family: "Record value", identityKind: "recordValue", body: [
      ...namespaceOccupants, "record Config(amount: number)",
      "const Old: Config = Config(amount: 10)", "const Blocker: Config = Config(amount: 12)",
      "const Result: number = Old.amount"
    ] },
    { family: "carry", identityKind: "typed", body: [
      ...namespaceOccupants, "const Blocker: number = 10",
      "for i in range(min: 0, max: 0, step: 1) carry Old: number = 0 {",
      "  next Old = i", "}", "const Result: number = Old"
    ] }
  ])("#2040 $family rename accepts an occupied different namespace but rejects a real collision",
    ({ family, identityKind, body }) => {
      const source = ["nui 1", ...body].join("\n");
      const original = snapshot(source, 7, true);
      expect(original.semantic!.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const oldOffsets = Array.from(source.matchAll(/\bOld\b/gu), match => match.index);
      const occurrenceAt = (compiled: CompiledDslDocument, from: number, length: number) =>
        createDslSemanticOccurrenceIndex(compiled).occurrences.find(item =>
          item.from === from && item.to === from + length && item.identity.kind === identityKind);
      const initial = occurrenceAt(original.semantic!.compiled!, oldOffsets[0]!, 3);
      expect(initial?.kind).toBe("declaration");
      expect(oldOffsets).toHaveLength(identityKind === "module" && body[0]?.startsWith("module Measure") ? 3 :
        ["recordType", "typed"].includes(identityKind) ? 3 : 2);
      const result = planDslRenameEditsResult(original, oldOffsets[0]!, "Taken");
      if (!initial || result.status !== "ok") throw new Error(JSON.stringify({ initial, result }));
      expect(result.plan.edits).toEqual(oldOffsets.map(from => ({
        from, to: from + 3, expectedText: "Old", newText: "Taken"
      })));
      const nextSource = applyEdits(source, result.plan.edits);
      expect(nextSource).toBe(source.replace(/\bOld\b/gu, "Taken"));
      const next = compile(nextSource, 7, true);
      expect(next.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      let identity = initial.identity.kind === "modifier" ? { ...initial.identity, name: "Taken" } : initial.identity;
      if (family === "carry") {
        const owner = original.semantic!.compiled!.statements.findIndex(statement => {
          const { from, to } = statement.documentRange;
          return from <= oldOffsets[0]! && to > oldOffsets[0]! &&
            source.slice(from, to).includes(" carry Old: number = 0");
        });
        expect(owner).toBeGreaterThanOrEqual(0);
        expect(initial.identity).toEqual({ kind: "typed", bindingId: `binding:rename-test:${owner}:carry:0` });
        identity = { kind: "typed", bindingId: `binding:rename-test:${owner}:carry:0` };
      }
      expect(oldOffsets.map((from, offset) => occurrenceAt(next, from + offset * 2, 5)?.identity))
        .toEqual(oldOffsets.map(() => identity));
      const collision = planDslRenameEditsResult(original, oldOffsets[0]!, "Blocker");
      expect(collision).toMatchObject({
        status: "rejected",
        rejection: { reason: "same-scope-collision", conflictingName: "Blocker" }
      });
    }
  );

  it("renames an optional record member without touching the optional chaining operator", () => {
    const source = [
      "nui 1",
      "record Pair(label: string)",
      "const input: Pair? = none",
      "const output: string? = input?.label"
    ].join("\n");
    const plan = planDslRenameEdits(snapshot(source), at(source, "input?.label") + "input?.".length, "caption");

    expect(plan).not.toBeNull();
    expect(plan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["label", "label"]);
    expect(plan?.edits.every((edit) => edit.newText === "caption")).toBe(true);
    expect(plan?.edits.some((edit) => source.slice(edit.from, edit.to).includes("?."))).toBe(false);
  });

  describe("#2329 ordinary typed binding rename", () => {
    const source = "nui 1\nconst base: number = 1\nconst result: number = base";
    const declaration = source.indexOf("base");
    const reference = source.lastIndexOf("base");
    const renamed = "nui 1\nconst renamedBase: number = 1\nconst result: number = renamedBase";

    it.each([["declaration", declaration], ["reference", reference]] as const)(
      "succeeds without edits from the same-name %s target", (_origin, from) => {
        const original = snapshot(source);
        const target = { sourceRevision: 7, oldName: "base", range: { from, to: from + 4 } };
        expect(queryDslRenameTarget(original, from)).toEqual(target);
        const occurrence = createDslSemanticOccurrenceIndex(original.semantic!.compiled!).occurrences.find(item =>
          item.from === from && item.to === from + 4 && item.identity.kind === "typed"
        );
        expect(occurrence?.identity).toEqual({ kind: "typed", bindingId: "binding:rename-test:1" });
        const expected = { sourceRevision: 7, target, edits: [] };
        expect(planDslRenameEditsResult(original, from, "base")).toEqual({ status: "ok", plan: expected });
        expect(planDslRenameEdits(original, from, "base")).toEqual(expected);
      }
    );

    it("succeeds without edits for a binding without references", () => {
      const only = "nui 1\nconst base: number = 1";
      expect(planDslRenameEditsResult(snapshot(only), only.indexOf("base"), "base"))
        .toMatchObject({ status: "ok", plan: { sourceRevision: 7, edits: [] } });
    });

    it("preserves exact edits and resolved reference identity for a different name", () => {
      const actual = planDslRenameEditsResult(snapshot(source), reference, "renamedBase");
      if (actual.status !== "ok") throw new Error("expected a rename plan");
      expect(actual.plan.edits).toEqual([declaration, reference].map(from => ({
        from, to: from + 4, expectedText: "base", newText: "renamedBase"
      })));
      const updated = applyEdits(source, actual.plan.edits);
      expect(updated).toBe(renamed);
      const compiled = compile(updated);
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      expect(createDslSemanticOccurrenceIndex(compiled).occurrences).toContainEqual(expect.objectContaining({
        kind: "reference", from: renamed.lastIndexOf("renamedBase"), to: renamed.length,
        identity: { kind: "typed", bindingId: "binding:rename-test:1" }
      }));
    });

    it("does not use a same-name request to accept stale, mismatched, or invalid Source", () => {
      const original = snapshot(source);
      expect(planDslRenameEditsResult({
        ...original, source: { ...original.source, sourceRevision: 8 }
      }, declaration, "base")).toMatchObject({ status: "rejected" });
      expect(planDslRenameEditsResult({
        ...original, source: { ...original.source, normalizedSource: source + "\n// current change" }
      }, declaration, "base")).toMatchObject({ status: "rejected" });
      expect(planDslRenameEditsResult(original, 0, "base")).toMatchObject({ status: "rejected" });
      const fatal = source + "\npoint Broken = coordinate(";
      expect(planDslRenameEditsResult(snapshot(fatal), declaration, "base")).toMatchObject({ status: "rejected" });
    });
  });

  it("fails closed for stale, fatal and unresolved snapshots; admits exact iteration binder rename", () => {
    const source = ["nui 1", "point A = coordinate(x: 0, y: 0)"].join("\n");
    const stale = snapshot(source, 7);
    expect(queryDslRenameTarget({ ...stale, source: { ...stale.source, sourceRevision: 8 } }, 6)).toBeNull();
    expect(queryDslRenameTarget({
      ...stale,
      semantic: { ...stale.semantic!, sourceText: `${source} ` }
    }, 6)).toBeNull();

    const brokenSource = ["nui 1", "point A = offset(from: Missing, dx: 1, dy: 0)"].join("\n");
    expect(queryDslRenameTarget(snapshot(brokenSource), at(brokenSource, "Missing"))).toBeNull();

    const iterationSource = [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const binder = at(iterationSource, "i in");
    expect(planDslRenameEdits(snapshot(iterationSource), binder, "j")?.edits).toEqual([
      {from:binder,to:binder+1,expectedText:"i",newText:"j"}
    ]);
  });

  it("uses UTF-16 offsets when a surrogate pair precedes a Japanese identifier", () => {
    const source = [
      "nui 1",
      "// 😀",
      "point 前身頃 = coordinate(x: 0, y: 0)"
    ].join("\n");
    const offset = source.indexOf("前身頃");
    const target = queryDslRenameTarget(snapshot(source), offset + 1);
    expect(target?.range).toEqual({ from: offset, to: offset + "前身頃".length });
  });

  it("renames an ordinary source element in a document with materialized Module elements", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + 5",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "point 使用点 = offset(from: 前身頃, dx: 10, dy: 0)",
      "const 前身頃X: number = 前身頃#x",
      "module Measure(input: point) {",
      "  point P = offset(from: input, dx: 10, dy: 0)",
      "}",
      "instance Call = Measure(input: 前身頃)"
    ].join("\n");
    const baseSnapshot = snapshot(source, 7, true);
    const declarationOffset = at(source, "前身頃 =");
    const referenceOffset = at(source, "from: 前身頃") + "from: ".length;

    const declarationPlan = planDslRenameEdits(baseSnapshot, declarationOffset, "後身頃");
    const referencePlan = planDslRenameEdits(baseSnapshot, referenceOffset, "後身頃");

    expect(declarationPlan).not.toBeNull();
    expect(referencePlan).not.toBeNull();
    expect(declarationPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      "前身頃",
      "前身頃",
      "前身頃",
      "前身頃"
    ]);
    expect(declarationPlan?.edits.map((edit) => edit.newText)).toEqual(["後身頃", "後身頃", "後身頃", "後身頃"]);
    expect(referencePlan?.edits).toEqual(declarationPlan?.edits);
    expect(declarationPlan?.edits.every((edit) => !source.slice(edit.from, edit.to).includes("#x"))).toBe(true);

    const widthPlan = planDslRenameEdits(baseSnapshot, at(source, "= width") + "= ".length, "renamedWidth");
    expect(widthPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["width", "width"]);
  });

  it("renames qualified module-backed element segments without projecting aggregate candidates", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  point Shoulder = coordinate(x: 0, y: 20)",
      "}",
      "point QualifiedUse = offset(",
      "  from: Front::Shoulder,",
      "  dx: 10,",
      "  dy: 0,",
      ")",
      "module Measure(input: point) {",
      "  point P = offset(from: input, dx: 1, dy: 0)",
      "}",
      "instance Call = Measure(input: QualifiedUse)"
    ].join("\n");
    const baseSnapshot = snapshot(source);
    const qualifiedReference = at(source, "Front::Shoulder");
    const frontOffset = qualifiedReference;
    const shoulderOffset = qualifiedReference + "Front::".length;

    const frontPlan = planDslRenameEdits(baseSnapshot, frontOffset, "Bodice");
    expect(frontPlan).not.toBeNull();
    expect(frontPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["Front", "Front"]);
    expect(frontPlan?.edits.map((edit) => edit.newText)).toEqual(["Bodice", "Bodice"]);

    const shoulderFromReference = planDslRenameEdits(baseSnapshot, shoulderOffset, "NeckPoint");
    const shoulderFromDeclaration = planDslRenameEdits(baseSnapshot, at(source, "Shoulder ="), "NeckPoint");
    for (const shoulderPlan of [shoulderFromReference, shoulderFromDeclaration]) {
      expect(shoulderPlan).not.toBeNull();
      expect(shoulderPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["Shoulder", "Shoulder"]);
      expect(shoulderPlan?.edits.map((edit) => edit.expectedText)).toEqual(["Shoulder", "Shoulder"]);
      expect(shoulderPlan?.edits.map((edit) => edit.newText)).toEqual(["NeckPoint", "NeckPoint"]);
      expect(shoulderPlan?.edits.every((edit) => source.slice(edit.from, edit.to) !== "Front::Shoulder")).toBe(true);
    }
    expect(shoulderFromReference?.edits).toEqual(shoulderFromDeclaration?.edits);
  });

  it("preserves ordinary same-scope collisions in a document with materialized Module elements", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 0)",
      "module Measure(input: point) {",
      "  point P = offset(from: input, dx: 10, dy: 0)",
      "}",
      "instance Call = Measure(input: A)"
    ].join("\n");
    const baseSnapshot = snapshot(source);

    const result = planDslRenameEditsResult(baseSnapshot, at(source, "A ="), "B");

    expect(result).toEqual({
      status: "rejected",
      rejection: {
        reason: "same-scope-collision",
        conflictingName: "B",
        conflictingLine: 3
      }
    });
    expect(planDslRenameEdits(baseSnapshot, at(source, "A ="), "B")).toBeNull();
  });

  it("returns a structured collision for an ordinary element without Module materialization", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 0)"
    ].join("\n");

    expect(planDslRenameEditsResult(snapshot(source), at(source, "A ="), "B")).toEqual({
      status: "rejected",
      rejection: {
        reason: "same-scope-collision",
        conflictingName: "B",
        conflictingLine: 3
      }
    });
  });

  it("returns a structured Module parameter collision", () => {
    const source = [
      "nui 1",
      "module Measure(width: number, length: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Call = Measure(width: 10, length: 20)"
    ].join("\n");

    expect(planDslRenameEditsResult(snapshot(source), at(source, "width: number"), "length")).toEqual({
      status: "rejected",
      rejection: { reason: "same-scope-collision", conflictingName: "length", conflictingLine: 2 }
    });
  });

  it("renames multiline layout/layer outputs and qualified placement paths", () => {
    const source = [
      "nui 1",
      "layer OutputLayer",
      "namespace Outer {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 0, y: 0)",
      "    group Geometry = [Origin]",
      "  }",
      "}",
      "layout Layout {",
      "  place Outer::Inner::Geometry(",
      "    origin: Outer::Inner::Origin,",
      "    at: (0, 0),",
      "  )",
      "}",
      "print PrintOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      "  paper: a4,",
      "  overlap: 0,",
      ")",
      "svg SvgOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      ")"
    ].join("\n");
    const baseSnapshot = snapshot(source);

    const layoutDeclaration = source.indexOf("Layout") + 1;
    const layoutReference = source.indexOf("layout: Layout") + "layout: ".length;
    const layoutSvgReference = source.indexOf("layout: Layout", layoutReference) + "layout: ".length;
    const layoutFromDeclaration = planDslRenameEdits(baseSnapshot, layoutDeclaration, "RenamedLayout");
    const layoutFromPrint = planDslRenameEdits(baseSnapshot, layoutReference, "RenamedLayout");
    const layoutFromSvg = planDslRenameEdits(baseSnapshot, layoutSvgReference, "RenamedLayout");
    expect(layoutFromDeclaration).not.toBeNull();
    expect(layoutFromPrint?.edits).toEqual(layoutFromDeclaration?.edits);
    expect(layoutFromSvg?.edits).toEqual(layoutFromDeclaration?.edits);
    expect(layoutFromDeclaration?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      "Layout",
      "Layout",
      "Layout"
    ]);

    const layerDeclaration = source.indexOf("OutputLayer") + 1;
    const layerReference = source.indexOf("layers: [OutputLayer") + "layers: [".length;
    const layerSvgReference = source.indexOf("layers: [OutputLayer", layerReference) + "layers: [".length;
    const layerFromDeclaration = planDslRenameEdits(baseSnapshot, layerDeclaration, "RenamedLayer");
    const layerFromPrint = planDslRenameEdits(baseSnapshot, layerReference, "RenamedLayer");
    const layerFromSvg = planDslRenameEdits(baseSnapshot, layerSvgReference, "RenamedLayer");
    expect(layerFromDeclaration).not.toBeNull();
    expect(layerFromPrint?.edits).toEqual(layerFromDeclaration?.edits);
    expect(layerFromSvg?.edits).toEqual(layerFromDeclaration?.edits);
    expect(layerFromDeclaration?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      "OutputLayer",
      "OutputLayer",
      "OutputLayer"
    ]);

    const innerDeclaration = source.indexOf("Inner") + 1;
    const innerReference = source.indexOf("Outer::Inner") + "Outer::".length;
    const innerOriginReference = source.indexOf("Outer::Inner::Origin") + "Outer::".length;
    const innerFromDeclaration = planDslRenameEdits(baseSnapshot, innerDeclaration, "RenamedInner");
    const innerFromTarget = planDslRenameEdits(baseSnapshot, innerReference, "RenamedInner");
    const innerFromOrigin = planDslRenameEdits(baseSnapshot, innerOriginReference, "RenamedInner");
    expect(innerFromDeclaration).not.toBeNull();
    expect(innerFromTarget?.edits).toEqual(innerFromDeclaration?.edits);
    expect(innerFromOrigin?.edits).toEqual(innerFromDeclaration?.edits);
    expect(innerFromDeclaration?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      "Inner",
      "Inner",
      "Inner"
    ]);

    const originDeclaration = source.indexOf("Origin") + 1;
    const originReference = source.indexOf("Outer::Inner::Origin") + "Outer::Inner::".length;
    const originFromDeclaration = planDslRenameEdits(baseSnapshot, originDeclaration, "RenamedOrigin");
    const originFromReference = planDslRenameEdits(baseSnapshot, originReference, "RenamedOrigin");
    expect(originFromDeclaration).not.toBeNull();
    expect(originFromReference?.edits).toEqual(originFromDeclaration?.edits);
    expect(originFromDeclaration?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["Origin", "Origin", "Origin"]);
  });

  it("renames print and SVG declarations and rejects same-scope source collisions", () => {
    const source = [
      "nui 1",
      "namespace Existing {",
      "}",
      "group ExistingGeometry = Existing::*",
      "layout Layout {",
      "  place ExistingGeometry(at: (0, 0))",
      "}",
      "print PrintOutput(layout: Layout, layers: [default], paper: a4, overlap: 0)",
      "svg SvgOutput(layout: Layout, layers: [default])"
    ].join("\n");
    const baseSnapshot = snapshot(source);

    const printPlan = planDslRenameEdits(baseSnapshot, source.indexOf("PrintOutput") + 1, "RenamedPrint");
    const svgPlan = planDslRenameEdits(baseSnapshot, source.indexOf("SvgOutput") + 1, "RenamedSvg");
    expect(printPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["PrintOutput"]);
    expect(svgPlan?.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["SvgOutput"]);
    expect(planDslRenameEdits(baseSnapshot, source.indexOf("Layout") + 1, "Existing")).toBeNull();
  });
});

it("#2141 renames a proven reference at the exact terminal including EOF, without changing the edit range", () => {
  const source = "nui 1\nconst Width: number = 12\nconst Copy: number = Width";
  const before = snapshot(source);
  const start = source.lastIndexOf("Width");
  const end = source.length;
  const target = queryDslRenameTarget(before, start);
  expect(target?.range).toEqual({ from: start, to: end });
  expect(queryDslRenameTarget(before, end)).toEqual(target);
  expect(queryDslRenameTarget(before, end + 1)).toBeNull();
  const plan = planDslRenameEdits(before, end, "Breadth");
  expect(plan).not.toBeNull();
  expect(applyEdits(source, plan!.edits)).toBe("nui 1\nconst Breadth: number = 12\nconst Copy: number = Breadth");
});

describe("#1678 same-call references follow declaration-wide Rename", () => {
  it.each([
    "module Sample(width: number, height: number) {\n  point Probe = coordinate(x: width, y: height)\n  export { Probe: Probe }\n}\ninstance use = Sample(width: 100, height: if (.width > 0) { .width * 0.5 } else { 0 })",
    "record Dimensions(width: number, height: number)\nconst Size: Dimensions = Dimensions(width: 100, height: .width * 0.5)\npoint Probe = coordinate(x: Size.width, y: Size.height)"
  ])("renames the local use, authored label and declaration: %s", body => {
    const source = "nui 1\n" + body;
    const before = snapshot(source);
    const offset = source.indexOf(".width") + 2;
    const fromUse = queryDslRenameTarget(before, offset);
    expect(fromUse).not.toBeNull();
    if (!fromUse) return;
    const edits = planDslRenameEdits(before, offset, "length");
    expect(edits).not.toBeNull();
    if (!edits) return;
    const after = applyEdits(source, edits.edits);
    expect(after).toContain("length: number");
    expect(after).toContain("length: 100");
    expect(after).toContain(".length * 0.5");
    if (body.includes("if (")) expect(after).toContain("if (.length > 0)");
    expect(compile(after).diagnostics).toEqual([]);
  });
});

it("#2320 renames an authored public geometry member without touching same-named lexical geometry", () => {
  const source = [
    "nui 1", "namespace G {", " line Edge = segment(start: (0, 0), end: (7, 0))", "}",
    "module Maker() {", " line Edge = segment(start: (0, 0), end: (10, 0))", "  export { Edge: Edge }", "}",
    "instance M = Maker()", "point P = coordinate(x: M.Edge#length, y: G::Edge#length)",
    "line Q = segment(start: (0, 0), end: M.Edge#end)"
  ].join("\n");
  const sourceRevision = 7;
  const compileAuthored = (text: string) => {
    const preparsed = parseDslSnapshot({ normalizedSource: text, sourceRevision });
    return compileDslDocument(text, { preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-rename-${index}`])) });
  };
  const compiled = compileAuthored(source);
  expect(compiled.diagnostics).toEqual([]);
  const caret = at(source, "M.Edge#length", 4);
  const before = { source: { normalizedSource: source, sourceRevision }, semantic: { sourceRevision, compiled } };
  expect(planDslRenameEditsResult(before, caret, "Edge")).toMatchObject({ status: "ok", plan: { edits: [] } });
  expect(planDslRenameEditsResult({ ...before, source: { ...before.source, sourceRevision: sourceRevision + 1 } },
    caret, "Boundary").status).toBe("rejected");
  const plan = planDslRenameEditsResult(before, caret, "Boundary");
  expect(plan.status).toBe("ok");
  if (plan.status !== "ok") throw new Error("Expected a complete authored rename plan");
  expect(plan.plan.edits).toHaveLength(3);
  const next = applyEdits(source, plan.plan.edits);
  expect(next).toBe(source.replace("Edge: Edge", "Boundary: Edge").replaceAll("M.Edge#", "M.Boundary#"));
  const after = compileAuthored(next);
  expect(after.diagnostics).toEqual([]);
  expect(moduleSemanticStableFingerprint(after)).toBe(moduleSemanticStableFingerprint(compiled));
});

it("#2320 preserves root element identity and authored endpoint/property selectors through F2 planning", () => {
  const source = [
    "nui 1",
    "// preserve this comment",
    "line L = segment(start: (0, 0), end: (3, 4))",
    "point Start = offset(from: L#start, dx: 1, dy: 0)",
    "point End = offset(from: L#end, dx: 2, dy: 0)",
    "point Measure = coordinate(x: L#length, y: 0)",
    "namespace Shadow {",
    "  line L = segment(start: (0, 0), end: (10, 0))",
    "  point Other = coordinate(x: L#length, y: 0)",
    "}"
  ].join("\n");
  const before = snapshot(source, 7, true);
  const plan = planDslRenameEditsResult(before, at(source, "line L", 5), "Seam");
  if (plan.status !== "ok") throw new Error(JSON.stringify(plan));
  expect(plan.plan.edits.map(edit => source.slice(edit.from, edit.to))).toEqual(["L", "L", "L", "L"]);
  const next = applyEdits(source, plan.plan.edits);
  expect(next).toBe(source
    .replace("line L = segment(start: (0, 0), end: (3, 4))", "line Seam = segment(start: (0, 0), end: (3, 4))")
    .replace("from: L#start", "from: Seam#start")
    .replace("from: L#end", "from: Seam#end")
    .replace("point Measure = coordinate(x: L#length", "point Measure = coordinate(x: Seam#length"));
  const compiledBefore = compile(source, 7, true);
  const compiledAfter = compile(next, 8, true);
  expect(compiledAfter.diagnostics).toEqual([]);
  expect(validateRenameReferenceStability({ before: compiledBefore, after: compiledAfter })).toEqual({ verdict: "ok" });
  expect(compiledAfter.document?.elements.find(element => element.name === "Seam")?.id)
    .toBe(compiledBefore.document?.elements.find(element => element.name === "L")?.id);
  const exact = compiledAfter as LastGoodDslDocument;
  const result = evaluateElements(exact.document.elements, buildEvaluationOptions({ compiledDocument: exact, evaluationLimitIndex: exact.document.evaluationLimitIndex }));
  expect(result.errors).toEqual([]);
  const geometry = (name: string) => result.computedGeometry.get(exact.document.elements.find(element => element.name === name)!.id);
  expect(geometry("Start")).toMatchObject({ kind: "point", x: 1, y: 0 });
  expect(geometry("End")).toMatchObject({ kind: "point", x: 5, y: 4 });
  expect(geometry("Measure")).toMatchObject({ kind: "point", x: 5, y: 0 });
  expect(geometry("Other")).toMatchObject({ kind: "point", x: 10, y: 0 });
});

it("#1967 keeps the public export slot rename separate from its authored target and refuses public collisions", () => {
  const source = [
    "nui 1", "module Maker() {", "  namespace Inner {",
    "    line Edge = segment(start: (0, 0), end: (10, 0))",
    "    line Second = segment(start: (0, 0), end: (8, 0))", "  }",
    "  export { PublicEdge: Inner::Edge, Occupied: Inner::Second }", "}", "instance M = Maker()",
    "point P = coordinate(x: M.PublicEdge#length, y: 0)",
    "line Q = segment(start: (0, 0), end: M.PublicEdge#end)"
  ].join("\n");
  const state = snapshot(source, 39, true);
  if (!state.semantic?.compiled) throw new Error("expected current Module export snapshot");
  expect(state.semantic.compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const publicFrom = [at(source, "PublicEdge:"), at(source, "M.PublicEdge#length", 2), at(source, "M.PublicEdge#end", 2)];
  const internalFrom = [at(source, "Edge ="), at(source, "Inner::Edge", "Inner::".length)];
  for (const position of publicFrom) {
    const plan = planDslRenameEdits(state, position, "Visible");
    expect(plan?.edits).toEqual(publicFrom.map(from => ({
      from, to: from + "PublicEdge".length, expectedText: "PublicEdge", newText: "Visible"
    })));
    expect(planDslRenameEdits(state, position, "Occupied")).toBeNull();
    const otherNamespace = planDslRenameEdits(state, position, "Second");
    expect(otherNamespace?.edits.map(edit => edit.from)).toEqual(publicFrom);
    const candidate = applyEdits(source, plan!.edits);
    expect(compile(candidate, 40, true).diagnostics.filter(row => row.severity === "error")).toEqual([]);
  }
  for (const position of internalFrom) {
    const plan = planDslRenameEdits(state, position, "Inside");
    expect(plan?.edits).toEqual(internalFrom.map(from => ({
      from, to: from + "Edge".length, expectedText: "Edge", newText: "Inside"
    })));
    const candidate = applyEdits(source, plan!.edits);
    expect(compile(candidate, 40, true).diagnostics.filter(row => row.severity === "error")).toEqual([]);
  }
});

it("#2257 renames the public Layer slot, backing Layer and same-name line independently", () => {
  const source = [
    "nui 1", "module Piece() {", "  layer Seam",
    "  line Seam = segment(start: (0, 0), end: (20, 0))",
    "  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  layer Spare",
    "  export { layer publicSeam: layer Seam, publicLine: Seam, layer taken: layer Spare }", "}",
    "namespace Placed {", "  instance A = Piece()", "}", "group PlacedGeometry = Placed::*", "layout L {", "  place PlacedGeometry(at: (0, 0))", "}",
    "svg S(layout: L, layers: [Placed::A.publicSeam], margin: 0)",
    "svg S2(layout: L, layers: [::Placed::A.publicSeam], margin: 1)"
  ].join("\n");
  const state = snapshot(source, 39, true);
  expect(state.semantic?.compiled?.diagnostics).toEqual([]);
  const publicFroms = [
    at(source, "publicSeam:"), at(source, ".publicSeam", 1),
    at(source, "layers: [::Placed::A.publicSeam", "layers: [::Placed::A.".length)
  ];
  for (const [oldName, newName, froms] of [
    ["publicSeam", "PublicChanged", publicFroms],
    ["Seam", "LayerChanged", [at(source, "  layer Seam", 8), at(source, "in Seam", 3), at(source, "layer Seam, publicLine", 6)]],
    ["Seam", "LineChanged", [at(source, "  line Seam", 7), at(source, "publicLine: Seam", 12)]]
  ] as const) {
    for (const position of froms) {
      const plan = planDslRenameEdits(state, position, newName);
      expect(plan?.edits, newName).toEqual(froms.map(from => ({
        from, to: from + oldName.length, expectedText: oldName, newText: newName
      })));
      expect(compile(applyEdits(source, plan!.edits), 40, true).diagnostics).toEqual([]);
    }
  }
  const layerCollision = planDslRenameEdits(state, at(source, "publicSeam:"), "taken");
  expect(layerCollision).toBeNull();
  const layerToOrdinary = planDslRenameEdits(state, at(source, "publicSeam:"), "publicLine");
  expect(layerToOrdinary?.edits).toEqual(publicFroms.map(from => ({
    from, to: from + 10, expectedText: "publicSeam", newText: "publicLine"
  })));
  const lineToLayer = planDslRenameEdits(state, at(source, "publicLine:"), "publicSeam");
  expect(lineToLayer?.edits).toEqual([{
    from: at(source, "publicLine:"), to: at(source, "publicLine:") + 10,
    expectedText: "publicLine", newText: "publicSeam"
  }]);
  for (const [plan, name] of [[layerToOrdinary, "publicLine"], [lineToLayer, "publicSeam"]] as const) {
    const current = compile(applyEdits(source, plan!.edits), 40, true);
    expect(current.diagnostics.filter(row => row.severity === "error")).toEqual([]);
    const definition = current.moduleSemanticAnalysis?.definitions.find(item => item.name === "Piece");
    const id = (kind: string) => current.statementMap?.statementIdByStatementIndex?.get(
      current.statements.findIndex(row => row.kind === kind && row.name === "Seam"));
    expect(id("element")).toBeTruthy();
    expect(id("layerDeclaration")).toBeTruthy();
    expect(definition?.sourceExportEntries?.slice(0, 2).map(slot =>
      [slot.name, slot.entryIndex, slot.targetStatementId])).toEqual([
      [name, 0, id("layerDeclaration")], [name, 1, id("element")]
    ]);
  }
});

it("#2257 F2 on a public Layer receiver edits the instance and its own selector without changing its proof", () => {
  const source = [
    "nui 1", "module Piece() {", "  layer Seam",
    "  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  export { layer visible: layer Seam }", "}",
    "namespace Placed {", "  instance A = Piece()", "  instance B = Piece()", "}",
    "group PlacedGeometry = Placed::*", "layout L {", "  place PlacedGeometry(at: (0, 0))", "}",
    "svg S(layout: L, layers: [Placed::A.visible, Placed::B.visible], margin: 0)"
  ].join("\n");
  const compiled = compile(source, 39, true);
  const state = snapshot(source, 39, true);
  const declaration = at(source, "instance A", "instance ".length);
  const receiver = at(source, "Placed::A.visible", "Placed::".length);
  for (const from of [declaration, receiver]) {
    const plan = planDslRenameEdits(state, from, "RenamedA");
    expect(plan?.edits).toEqual([declaration, receiver].map(index => ({
      from: index, to: index + 1, expectedText: "A", newText: "RenamedA"
    })));
    const candidate = applyEdits(source, plan!.edits);
    expect(candidate).toContain("[Placed::RenamedA.visible, Placed::B.visible]");
    const after = compile(candidate, 40, true);
    expect(after.diagnostics).toEqual([]);
    const describe = (doc: typeof compiled) => doc.document?.svgOutputs[0]?.layers.map(layer => {
      const proof = layer.publicLayer!;
      return { ...proof, selector: layer.reference };
    });
    const before = describe(compiled);
    expect(before?.map(row => row.selector)).toEqual(["Placed::A.visible", "Placed::B.visible"]);
    expect(before?.[0]?.receiverStatementId).not.toBe(before?.[1]?.receiverStatementId);
    expect(before?.[0]?.layerStatementId).toBe(before?.[1]?.layerStatementId);
    expect(describe(after)).toEqual([
      { ...before![0], selector: "Placed::RenamedA.visible" }, before![1]
    ]);
    expect(moduleSemanticStableFingerprint(after)).toBe(moduleSemanticStableFingerprint(compiled));
  }
});

it("#2310 renames a visibility binding without renaming the Layer with the same spelling", () => {
  const source = [
    "nui 1", "const Gate: boolean = false", "layer Gate", "const Read: boolean = Gate",
    "namespace G {", "  const Gate: boolean = true", "  const Local: boolean = Gate",
    "  const Outer: boolean = ::Gate", "}", "const Tail: boolean = Gate"
  ].join("\n");
  const state = snapshot(source, 41, true);
  expect(state.semantic?.compiled?.diagnostics).toEqual([]);
  const root = [
    at(source, "const Gate", "const ".length),
    at(source, "const Read: boolean = Gate", "const Read: boolean = ".length),
    at(source, "boolean = ::Gate", "boolean = ::".length),
    at(source, "const Tail: boolean = Gate", "const Tail: boolean = ".length)
  ];
  for (const from of root) {
    const plan = planDslRenameEdits(state, from + 1, "Show");
    expect(plan?.edits).toEqual(root.map(offset => ({
      from: offset, to: offset + 4, expectedText: "Gate", newText: "Show"
    })));
    const candidate = applyEdits(source, plan!.edits);
    expect(candidate).toContain("const Read: boolean = Show");
    expect(candidate).toContain("  const Local: boolean = Gate");
    expect(compile(candidate, 42, true).diagnostics).toEqual([]);
  }
});

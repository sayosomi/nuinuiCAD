import { expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, SavedDocumentArtifactCache, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

const rootId = documentIdFromHost("file:///spell-graph/root.nui");
const libId = documentIdFromHost("file:///spell-graph/lib.nui");
const otherId = documentIdFromHost("file:///spell-graph/other.nui");
const text = (callee: string) => [
  "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
  `instance Cut = ${callee}() // keep`,
  "point Probe = offset(from:Cut.P,dx:0,dy:0)"
].join("\n");

const compile = async (normalizedSource: string, cache = new SavedDocumentArtifactCache(), missing = false) => {
  const source = { sourceRevision: 5, normalizedSource };
  const graph = await buildMultiDocumentImportGraph({
    root: { ...source, kind: "root-current", documentId: rootId }, cache,
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
    loader: {
      async loadSavedDependency(_importer, path) {
        if (missing && path === "./lib.nui") return { status: "failed", reason: "missing" };
        const other = path === "./other.nui";
        return {
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: other ? otherId : libId,
            savedSourceFingerprint: savedSourceFingerprintFromHost(other ? "spell-other-1" : "spell-lib-1"),
            normalizedSource: ["nui 1", "export module Piece() {",
              `  point P = coordinate(x:${other ? 90 : 7},y:2)`, "  export { P }", "}"].join("\n")
          }
        };
      }
    }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 5, moduleRuntimeContext: runtime, stagedRootScalarReferenceRoles: true
  });
  return { compiled, source, runtime, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { callee: "lib::Piece", direction: "expand", newText: "::lib::Piece" },
  { callee: "::lib::Piece", direction: "shorten", newText: "lib::Piece" }
] as const)("keeps the exact saved callee and authored import: $direction", async ({ callee, direction, newText }) => {
  const input = text(callee);
  const from = input.indexOf(callee);
  const cache = new SavedDocumentArtifactCache();
  const { source, compiled, query } = await compile(input, cache);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + callee.length, expectedText: callee, newText });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(newText));
  const identity = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const instance = candidate.moduleSemanticAnalysis?.instances.find(value => value.name === "Cut");
    const imported = instance?.authoredCalleeImport;
    expect(imported).toMatchObject({ statementIndex: 1, memberName: "Piece" });
    expect(candidate.statements[imported!.statementIndex]).toMatchObject({ kind: "import", alias: "lib" });
    const result = instance?.callee?.definitionIdentity;
    expect(result?.documentId).toBe(libId);
    return result;
  };
  expect(identity((await compile(changed, cache)).compiled)).toEqual(identity(compiled));
  const other = await compile(text("other::Piece"), cache);
  expect(other.compiled.moduleSemanticAnalysis?.instances[0]?.callee?.definitionIdentity?.documentId).toBe(otherId);
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: other.compiled.moduleRuntimeContext }, from + 1))
    .toEqual({});
});

it("does not offer the edit when the saved dependency is unavailable", async () => {
  const input = text("lib::Piece");
  const { runtime, query } = await compile(input, new SavedDocumentArtifactCache(), true);
  expect(runtime.valid).toBe(false);
  expect(query(input.indexOf("lib::Piece") + 1)).toEqual({});
});

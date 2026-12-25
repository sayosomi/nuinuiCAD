import { expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferenceSpellingEdits } from "../index";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "../workspace-entry";

const library = `nui 1
export module Piece(x: number) {
  point Tip = coordinate(x: x, y: 0)
  export { Tip }
}
module Private() {
}`;
const root = `nui 1
import "./first.nui" as First
import "./second.nui" as Second
module Trace(part: instance First::Piece) {
  line Edge = segment(start: (0, 0), end: part.Tip)
}
namespace Parts {
  const instance Base = First::Piece(x: 5) // keep
}
instance Result = Trace(part: Parts::Base)`;

async function compile(normalizedSource: string) {
  const source = { normalizedSource, sourceRevision: 1 };
  const documentId = documentIdFromHost("root.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { ...source, kind: "root-current", documentId },
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(_, path) {
        return { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost(path),
          savedSourceFingerprint: savedSourceFingerprintFromHost("same-content"), normalizedSource: library
        } };
      }
    }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  const semantics = analyzeMultiDocumentModuleSemantics(graph);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, moduleRuntimeContext: createModuleRuntimeContext(graph, semantics)
  });
  return { compiled, source, semantics };
}

it("preserves saved definition identity and nominal view through both callee spelling edits", async () => {
  for (const direction of ["expand", "shorten"] as const) {
    const callee = direction === "expand" ? "First::Piece" : "::First::Piece";
    const newText = direction === "expand" ? "::First::Piece" : "First::Piece";
    const text = root.replace("= First::Piece", "= " + callee);
    const { compiled, source } = await compile(text);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const base = compiled.moduleSemanticAnalysis?.instances.find(i => i.name === "Base");
    expect(base?.callee?.definitionIdentity?.documentId).toBe("./first.nui");
    const from = text.lastIndexOf(callee);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction]).toEqual({
      from, to: from + callee.length, expectedText: callee, newText
    });
  }
});

it.each([
  ["Second::Piece(x: 5)", "module-instance-view-invalid-argument"],
  ["First::Piece(x: true)", "module-scalar-type-mismatch"],
  ["First::Private()", "module-unresolved-callee"]
])("rejects invalid saved call %s", async (call, code) => {
  const { semantics } = await compile(root.replace("First::Piece(x: 5)", call));
  expect(semantics.root?.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code }));
});

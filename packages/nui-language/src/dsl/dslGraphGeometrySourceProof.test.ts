import { describe, expect, it } from "vitest";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "../workspace-entry";
import { compileDslDocument } from "./dslDocument";
import { proveGraphLineRead } from "./dslGraphGeometrySourceProof";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";

const provider = [
  "nui 1",
  "export module Direct(n: number) {",
  "  line B = segment(start: (0, 0), end: (n, 0))",
  "  export { B: B }",
  "}",
  "export module Wrapper(n: number) {",
  "  instance Child = Direct(n: n)",
  "  const Forward: line = Child.B",
  "  export { B: Forward }",
  "}"
].join("\n");

const fixture = async () => {
  const source = [
    "nui 1",
    'import "./provider.nui" as defs',
    "instance A = defs::Direct(n: 5)",
    "instance B = defs::Wrapper(n: 13)",
    "line Axis = segment(start: (0, 0), end: (9, 12))",
    "const ALength: number = A.B#length",
    "const BLength: number = B.B#length",
    "const Distance: number = distance(Axis#start, B.B#end)"
  ].join("\n");
  const documentId = documentIdFromHost("file:///proof/main.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", sourceRevision: 1, normalizedSource: source, documentId },
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///proof/provider.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("proof-provider"), normalizedSource: provider
    } }) }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  const compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  const declaration = (name: string) => {
    const index = compiled.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === name);
    const id = artifact.statementIdByStatementIndex.get(index)!;
    const version = compiled.bindingVersions!.versionsById.get(id)!;
    if (version.kind !== "declare" || !version.initializer) throw new Error("missing canonical declaration");
    return { id, node: version.initializer };
  };
  const direct = declaration("ALength");
  const nested = declaration("BLength");
  const distance = declaration("Distance");
  if (direct.node.kind !== "geometryProperty" || nested.node.kind !== "geometryProperty" || distance.node.kind !== "call") {
    throw new Error("missing canonical geometry nodes");
  }
  const argument = compiled.moduleSemanticAnalysis!.rootScalarExpressionsByStatementId.get(distance.id)!
    .expression.geometryBuiltinArguments[1]!;
  return { compiled, direct: { id: direct.id, node: direct.node }, nested: { id: nested.id, node: nested.node },
    distance, argument };
};

describe("Graph selected line authority", () => {
  it("joins a selected authored span and lowered node to the exact direct or nested prefix", async () => {
    const { compiled, direct, nested, distance, argument } = await fixture();
    const a = proveGraphLineRead(compiled, direct.id, direct.node, { kind: "property", span: direct.node.propertySpan });
    const b = proveGraphLineRead(compiled, nested.id, nested.node, { kind: "property", span: nested.node.propertySpan });
    const d = proveGraphLineRead(compiled, distance.id, distance.node, { kind: "builtinArgument", slot: 1, span: argument.span });
    expect(a?.selectedModuleInstanceIds).toEqual([a?.callerInstanceId]);
    expect(b?.selectedModuleInstanceIds).toHaveLength(2);
    expect(b?.selectedModuleInstanceIds[0]).toBe(b?.callerInstanceId);
    expect(a?.elementId).not.toBe(b?.elementId);
    expect(d?.elementId).toBe(b?.elementId);
    expect(d?.selectedModuleInstanceIds).toEqual(b?.selectedModuleInstanceIds);
  });

  it("refuses different nodes, spans, argument roles and backing substituted in the compiler table projection", async () => {
    const { compiled, direct, nested, distance, argument } = await fixture();
    const selection = { kind: "property" as const, span: nested.node.propertySpan };
    expect(proveGraphLineRead(compiled, nested.id, direct.node, selection)).toBeNull();
    expect(proveGraphLineRead(compiled, nested.id, nested.node, { ...selection, span: nested.node.elementNameSpan })).toBeNull();
    expect(proveGraphLineRead(compiled, distance.id, distance.node, { kind: "builtinArgument", slot: 0, span: argument.span })).toBeNull();
    expect(proveGraphLineRead({
      ...compiled, statementMap: { ...compiled.statementMap!, sourceRevision: 2 }
    }, nested.id, nested.node, selection)).toBeNull();
    const runtime = compiled.moduleGeometryRuntime!;
    expect(proveGraphLineRead({
      ...compiled, moduleGeometryRuntime: { ...runtime, compiledLineExport: (path, name) => {
        const entry = runtime.compiledLineExport?.(path, name);
        return entry && { ...entry, elementId: direct.node.elementId! };
      } }
    }, nested.id, nested.node, selection)).toBeNull();
  });
});

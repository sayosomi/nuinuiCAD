import { describe, expect, it } from "vitest";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "../workspace-entry";
import { compileDslDocument } from "./dslDocument";
import { proveGraphLineRead } from "./dslGraphGeometrySourceProof";
import { queryDslEvaluationResult, readDslEvaluationResult } from "./dslEvaluationResultQuery";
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
  "}",
  "export module Alias(input: line) {",
  "  const Forward: line = input",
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
    "const Distance: number = distance(Axis#start, B.B#end)",
    "instance First = defs::Alias(input: Axis)",
    "instance Second(enabled: false) = defs::Alias(input: Axis)",
    "const FirstLength: number = First.B#length",
    "const SecondLength: number = Second.B#length",
    "const Control: number = 17 + 23"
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
  const first = declaration("FirstLength");
  const second = declaration("SecondLength");
  if (direct.node.kind !== "geometryProperty" || nested.node.kind !== "geometryProperty" || distance.node.kind !== "call" ||
      first.node.kind !== "geometryProperty" || second.node.kind !== "geometryProperty") {
    throw new Error("missing canonical geometry nodes");
  }
  const argument = compiled.moduleSemanticAnalysis!.rootScalarExpressionsByStatementId.get(distance.id)!
    .expression.geometryBuiltinArguments[1]!;
  return { compiled, direct: { id: direct.id, node: direct.node }, nested: { id: nested.id, node: nested.node },
    source, distance, argument, first: { id: first.id, node: first.node }, second: { id: second.id, node: second.node } };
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

  it("preserves a distinct caller receipt even when a disabled caller shares an active root backing", async () => {
    const { compiled, first, second } = await fixture();
    const prove = (use: typeof first, doc = compiled) => proveGraphLineRead(doc, use.id, use.node, {
      kind: "property", span: use.node.propertySpan
    });
    const a = prove(first);
    const b = prove(second);
    const index = compiled.statements.findIndex(s => s.kind === "element" && s.name === "Axis");
    const sourceId = compiled.statementMap!.statementIdByStatementIndex!.get(index);
    expect(a?.backingSource).toEqual({ documentId: "file:///proof/main.nui", localIdentity: sourceId });
    expect(b?.backingSource).toEqual(a?.backingSource);
    expect(b?.stagePath).toEqual(["final"]);
    expect(b?.elementId).toBe(a?.elementId);
    expect(a?.selectedModuleInstanceIds).toEqual([a?.callerInstanceId]);
    expect(b?.selectedModuleInstanceIds).toEqual([b?.callerInstanceId]);
    expect(b?.callerInstanceId).not.toBe(a?.callerInstanceId);
    expect(proveGraphLineRead(compiled, second.id, first.node, {
      kind: "property", span: first.node.propertySpan
    })).toBeNull();
    const runtime = compiled.moduleGeometryRuntime!;
    expect(prove(second, {
      ...compiled, moduleGeometryRuntime: { ...runtime, compiledLineExport: (path, name) => {
        const entry = runtime.compiledLineExport?.(path, name);
        return entry && { ...entry, stagePath: ["base"] };
      } }
    })).toBeNull();
    const materialization = compiled.moduleMaterialization!;
    const elementIdBySourceStatementIndex = new Map(materialization.elementIdBySourceStatementIndex);
    elementIdBySourceStatementIndex.delete(index);
    expect(prove(second, {
      ...compiled, moduleMaterialization: { ...materialization, elementIdBySourceStatementIndex }
    })).toBeNull();
  });

  it("selects actual Graph Source roles but does not request evaluation or publish an owner value", async () => {
    const { compiled, source } = await fixture();
    const at = (declaration: string, token: string, doc = compiled) => {
      const lines = source.split("\n");
      const line = lines.findIndex(row => row.startsWith(`const ${declaration}:`));
      return queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) + Math.min(1, token.length - 1) });
    };
    const direct = at("ALength", "length");
    const nested = at("BLength", "length");
    const builtin = at("Distance", "distance");
    expect(direct?.graphLineRead?.selectedModuleInstanceIds).toHaveLength(1);
    expect(nested?.graphLineRead?.selectedModuleInstanceIds).toHaveLength(2);
    expect(builtin?.graphLineRead?.selectedModuleInstanceIds).toEqual(nested?.graphLineRead?.selectedModuleInstanceIds);
    expect(builtin?.expression).toBe("distance(Axis#start, B.B#end)");
    expect(builtin?.graphLineRead?.selection).toMatchObject({ kind: "builtinArgument", slot: 1 });
    expect(builtin?.selector).toBeUndefined();
    expect(at("Distance", "B.B#end")).toBeNull();
    expect(at("BLength", "B.B")).toBeNull();
    const first = at("FirstLength", "length");
    const second = at("SecondLength", "length");
    expect(first?.graphLineRead?.elementId).toBe(second?.graphLineRead?.elementId);
    expect(first?.graphLineRead?.callerInstanceId).not.toBe(second?.graphLineRead?.callerInstanceId);
    expect(second?.graphLineRead?.selectedModuleInstanceIds).toEqual([second?.graphLineRead?.callerInstanceId]);
    expect(readDslEvaluationResult(first!, {
      get computedScalarBindings(): never { throw new Error("legacy binding publication must not be consulted"); }
    })).toBeNull();
    const stale = { ...compiled, statementMap: { ...compiled.statementMap!, sourceRevision: 2 } };
    expect(at("ALength", "length", stale)).toBeNull();
    const runtimeProjection = compiled.moduleGeometryRuntime!;
    const wrongCaller = {
      ...compiled, moduleGeometryRuntime: { ...runtimeProjection, compiledLineExport: (
        _path: readonly string[], name: string
      ) => runtimeProjection.compiledLineExport?.(
        compiled.moduleMaterialization!.runtimeIdentityByElementId.get(direct!.graphLineRead!.callerInstanceId)!.path, name
      ) }
    };
    expect(at("SecondLength", "length", wrongCaller)).toBeNull();

    let projectionCalls = 0;
    const runtime = compiled.moduleGeometryRuntime!;
    const counted = {
      ...compiled, moduleGeometryRuntime: { ...runtime, compiledLineExport: (...args: Parameters<NonNullable<typeof runtime.compiledLineExport>>) => {
        projectionCalls++;
        return runtime.compiledLineExport?.(...args);
      } }
    };
    expect(at("ALength", "ALength", counted)?.graphLineRead).toBeUndefined();
    const arithmetic = at("Control", "+", counted);
    expect(arithmetic?.selector).toBeDefined();
    expect(arithmetic?.graphLineRead).toBeUndefined();
    expect(projectionCalls).toBe(0);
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

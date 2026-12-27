import { describe, expect, it } from "vitest";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "../workspace-entry";
import { compileDslDocument } from "./dslDocument";
import { proveGraphLineRead,proveGraphPublicLengthRead } from "./dslGraphGeometrySourceProof";
import { queryDslEvaluationResult,queryDslGraphPublicValueEvaluationResult, readDslEvaluationResult } from "./dslEvaluationResultQuery";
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
    "instance Second = defs::Alias(input: Axis)",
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

  it("preserves a distinct caller receipt when two callers share an active root backing", async () => {
    const { compiled, first, second } = await fixture();
    const prove = (use: typeof first, doc = compiled) => proveGraphPublicLengthRead(doc,use.id,use.node);
    const a=prove(first),b=prove(second);
    expect(a).toBeDefined();expect(b).toBeDefined();
    expect(b?.callerInstanceId).not.toBe(a?.callerInstanceId);
    expect(b?.occurrence.sourceStatementId).toBe(a?.occurrence.sourceStatementId);
    expect(b?.occurrence.instancePath).not.toEqual(a?.occurrence.instancePath);
    const index=compiled.statements.findIndex(s=>s.kind==="element"&&s.name==="Axis");
    const backing=compiled.statementMap!.elementIdByStatementIndex.get(index);
    for(const proof of [a,b]){
      const entry=compiled.geometryValueProgram?.find(row=>JSON.stringify(row.occurrence)===JSON.stringify(proof!.occurrence));
      expect(entry?.construction).toMatchObject({kind:"reference",target:{statementId:backing,geometryType:"line",stagePath:["final"]}});
    }
    expect(proveGraphPublicLengthRead(compiled,second.id,first.node)).toBeNull();
    const runtime=compiled.moduleGeometryRuntime!;
    expect(prove(second,{...compiled,moduleGeometryRuntime:{...runtime,resolvePublishedGeometryInput:(...args)=>{
      const entry=runtime.resolvePublishedGeometryInput?.(...args);
      return entry&&{...entry,input:{kind:"drawable",elementId:backing!,geometryType:"line",stagePath:["base"]}};
    }}})).toBeNull();
    const materialization=compiled.moduleMaterialization!;
    const elementIdBySourceStatementIndex=new Map(materialization.elementIdBySourceStatementIndex);
    elementIdBySourceStatementIndex.delete(index);
    expect(prove(second,{...compiled,moduleMaterialization:{...materialization,elementIdBySourceStatementIndex}})).toBeNull();
    const statementMap=compiled.statementMap!;
    const elementIdByStatementIndex=new Map(statementMap.elementIdByStatementIndex);
    elementIdByStatementIndex.delete(index);
    expect(prove(second,{...compiled,statementMap:{...statementMap,elementIdByStatementIndex}})).toBeNull();
  });

  it("selects actual Graph Source roles without publishing an owner value", async () => {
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
    expect(builtin?.selector?.targetPath).toEqual([]);
    expect(at("Distance", "B.B#end")).toBeNull();
    expect(at("BLength", "B.B")).toBeNull();
    const publicAt=(declaration:string,doc=compiled)=>{
      const lines=source.split("\n"),line=lines.findIndex(row=>row.startsWith(`const ${declaration}:`));
      return queryDslGraphPublicValueEvaluationResult(doc,{line,character:lines[line]!.indexOf("length")+1});
    };
    const first=publicAt("FirstLength"),second=publicAt("SecondLength");
    if(first?.kind!=="scalar"||second?.kind!=="scalar")throw Error("No exact public value read");
    expect(at("FirstLength","length")).toBeNull();
    expect(first.target.graphPublicLengthRead?.callerInstanceId).not.toBe(second.target.graphPublicLengthRead?.callerInstanceId);
    expect(second.target.selectedModuleInstanceIds).toEqual([second.instanceId]);
    expect(second.target.selector).toBeUndefined();
    expect(readDslEvaluationResult(first.target,{})).toBeNull();
    const stale={...compiled,statementMap:{...compiled.statementMap!,sourceRevision:2}};
    expect(at("ALength","length",stale)).toBeNull();expect(publicAt("SecondLength",stale)).toBeNull();
    const runtimeProjection=compiled.moduleGeometryRuntime!;
    const wrongCaller={...compiled,moduleGeometryRuntime:{...runtimeProjection,resolvePublishedGeometryInput:(...args:Parameters<NonNullable<typeof runtimeProjection.resolvePublishedGeometryInput>>)=>{
      const result=runtimeProjection.resolvePublishedGeometryInput?.(...args);
      return result&&{...result,instancePath:first.target.graphPublicLengthRead!.occurrence.instancePath};
    }}};
    expect(publicAt("SecondLength",wrongCaller)).toBeNull();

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

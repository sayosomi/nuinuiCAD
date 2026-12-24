// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw Error("expected exact production Rust stdio");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
});
afterAll(() => rust?.dispose());

const text = [
  "nui 1", "module Piece() {", "  line dart = segment(start:(0,0),end:(10,0))",
  "  transformCopy open(startPoint:(0,0),endPoint:(20,0),parts:[upper:dart,Other:dart])",
  "  move [open.upper](from:(0,0),to:(0,5))",
  "  point Axis1 = coordinate(x:0,y:0)", "  point Axis2 = coordinate(x:0,y:30)",
  "  line Ref = mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[open.upper])",
  "  const L: number = open.upper#length", "}", "instance Use = Piece()"
].join("\n");

it.each(["NewUpper", "dart"] as const)("preserves generated part identity and real Rust geometry when renamed to %s", async newName => {
  const source = { normalizedSource: text, sourceRevision: 1 };
  const parsed = parseDslSnapshot(source, true);
  const ids = new Map(parsed.statements.map((_, i) => [i, "generated-rename:" + i]));
  const before = compileDslDocument(text, { preparsed: parsed, assignedStatementIds: ids, sourceRevision: 1, stagedRootScalarReferenceRoles: true });
  expect(before.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(before)) throw Error("before must compile");
  const froms = [text.indexOf("upper:dart"), text.indexOf("move [open.upper") + "move [open.".length,
    text.indexOf("baseLines:[open.upper") + "baseLines:[open.".length, text.indexOf("= open.upper#length") + "= open.".length];
  const plan = planDslRenameEditsResult({ source, semantic: { sourceRevision: 1, compiled: before } }, froms[0]! + 1, newName);
  expect(plan).toMatchObject({ status: "ok", plan: { edits: froms.map(from => ({ from, to: from + 5, expectedText: "upper", newText: newName })) } });
  if (plan.status !== "ok") throw Error(JSON.stringify(plan));
  const edited = plan.plan.edits.reduceRight((next, edit) => next.slice(0, edit.from) + edit.newText + next.slice(edit.to), text);
  expect(edited).toContain("line dart =");
  expect(edited).toContain("Other:dart");
  const after = compileDslDocument(edited, { assignedStatementIds: before.statementMap.statementIdByStatementIndex,
    sourceRevision: 2, stagedRootScalarReferenceRoles: true });
  expect(after.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(after)) throw Error("after must compile");
  const partIndex = before.statements.findIndex(statement => statement.kind === "element" && statement.extractPart && statement.name === "upper");
  const partId = before.statementMap.statementIdByStatementIndex?.get(partIndex);
  const runtimeId = [...before.moduleMaterialization?.originByRuntimeElementId ?? []]
    .find(([, origin]) => origin.sourceStatementId === partId)?.[0];
  expect(runtimeId).toBeDefined();
  const observed = [];
  // Only the intended generated member and its own nested segment labels
  // may be renamed. Runtime IDs, every coordinate, and unrelated names stay.
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (!value || typeof value !== "object") return value;
    const object = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(object).map(([key, entry]) => [
      key, key === "name" && typeof entry === "string" && typeof object.elementId === "string" &&
          (object.elementId === runtimeId || object.elementId.startsWith(runtimeId + ":")) &&
          (entry === newName || entry.startsWith(newName + "."))
        ? "upper" + entry.slice(newName.length) : normalize(entry)
    ]));
  };
  for (const doc of [before, after]) {
    const prepared = prepareRustEvaluation(doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect(result?.errors).toEqual([]);
    const shapes = [...result!.computedGeometry.entries()].map(([id, geometry]) => [id, doc === after ? normalize(geometry) : geometry]);
    expect(shapes.length).toBeGreaterThanOrEqual(4);
    observed.push(shapes);
  }
  expect(observed[1]).toEqual(observed[0]);
}, 25_000);

it("preserves real Rust geometry for a local parameter rename with identical saved Module IDs", async () => {
  const rootId=documentIdFromHost("root"), libraryId=documentIdFromHost("library");
  const library="nui 1\nexport module Maker(centerEnd:point) {\n  point RemoteOut=offset(from:centerEnd,dx:7,dy:4)\n  export { RemoteOut }\n}";
  const original=["nui 1",'import "./library.nui" as lib',"module Maker(centerEnd:point) {",
    "  point LocalOut=offset(from:centerEnd,dx:1,dy:2)","  export { LocalOut }","}",
    "module Caller() {","  point Center=coordinate(x:10,y:20)","  namespace G {",
    "    instance Local=Maker(centerEnd: ::Center)","    instance Remote=lib::Maker(centerEnd: ::Center)","  }","}","instance Use=Caller()"
  ].join("\n");
  const ids=new Map(parseDslSnapshot({normalizedSource:original,sourceRevision:1},true).statements.map((_,i)=>[i,i===2?"same-definition":"rename-root:"+i]));
  const libraryIds=new Map(parseDslSnapshot({normalizedSource:library,sourceRevision:1},true).statements.map((_,i)=>[i,i===1?"same-definition":"rename-library:"+i]));
  const compile=async (normalizedSource:string,sourceRevision:number)=>{
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource,sourceRevision};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,
      declarationContributors:[moduleDeclarationContributor],rootStatementIdByStatementIndex:ids,
      savedDependencyStatementIdsForDocument:()=>libraryIds,
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,
        normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("exact-library")}})}});
    const root=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(normalizedSource,{preparsed:root.parsed,sourceRevision,assignedStatementIds:root.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected production document");
    return {source,compiled};
  };
  const before=await compile(original,1);
  const froms=[...original.matchAll(/\bcenterEnd\b/g)].map(match=>match.index!).slice(0,3);
  const plan=planDslRenameEditsResult({source:before.source,semantic:{sourceRevision:1,compiled:before.compiled}},froms[2]!+1,"LocalEnd");
  expect(plan).toMatchObject({status:"ok",plan:{edits:froms.map(from=>({from,to:from+9,expectedText:"centerEnd",newText:"LocalEnd"}))}});
  if(plan.status!=="ok")throw Error("rename rejected");
  const edited=plan.plan.edits.reduceRight((next,edit)=>next.slice(0,edit.from)+edit.newText+next.slice(edit.to),original);
  expect(edited).toContain("lib::Maker(centerEnd: ::Center)");
  const after=await compile(edited,2);
  const observations=[];
  for(const {compiled} of [before,after]){
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
    expect(result?.errors).toEqual([]);
    const points=[...result!.computedGeometry.values()].filter(g=>g.kind==="point");
    expect(points).toEqual(expect.arrayContaining([
      expect.objectContaining({name:"LocalOut",x:11,y:22}),
      expect.objectContaining({name:"RemoteOut",x:17,y:24})
    ]));
    observations.push([...result!.computedGeometry.entries()]);
  }
  expect(observations[1]).toEqual(observations[0]);
},25000);

it("keeps Module point carry identity and the actual evaluated geometry unchanged after F2",async()=>{
  const original=[
    "nui 1","module M(seed:point) {",
    "  for i in range(min:0,max:0,step:1) carry last:point=seed {",
    "    line Edge=segment(start:last,end:(10,0))","    next last=Edge#end","  }",
    "  line CarryResult=segment(start:last,end:(0,0))","}",
    "point SeedA=coordinate(x:2,y:3)","point SeedB=coordinate(x:9,y:7)",
    "instance A=M(seed:SeedA)","instance B=M(seed:SeedB)"
  ].join("\n");
  const source={normalizedSource:original,sourceRevision:1},parsed=parseDslSnapshot(source,true);
  const ids=new Map(parsed.statements.map((_,i)=>[i,"carry-rename:"+i]));
  const before=compileDslDocument(original,{preparsed:parsed,assignedStatementIds:ids,sourceRevision:1,stagedRootScalarReferenceRoles:true});
  expect(before.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(before))throw Error("expected before");
  const ranges=[...original.matchAll(/\blast\b/g)].map(match=>({from:match.index!,to:match.index!+4}));
  const plan=planDslRenameEditsResult({source,semantic:{sourceRevision:1,compiled:before}},ranges[0]!.from+1,"Renamed");
  expect(plan).toMatchObject({status:"ok",plan:{edits:ranges.map(range=>({...range,expectedText:"last",newText:"Renamed"}))}});
  if(plan.status!=="ok")throw Error("expected valid carry rename");
  const edited=plan.plan.edits.reduceRight((next,edit)=>next.slice(0,edit.from)+edit.newText+next.slice(edit.to),original);
  const after=compileDslDocument(edited,{assignedStatementIds:ids,sourceRevision:2,stagedRootScalarReferenceRoles:true});
  expect(after.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(after))throw Error("expected after");
  const observations=[];
  for(const compiled of [before,after]){
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
    expect(result?.errors).toEqual([]);
    const lines=[...result!.computedGeometry.values()].filter(g=>g.name==="CarryResult");
    expect(lines).toHaveLength(2);
    for(const line of lines) expect(line).toMatchObject({start:{x:10,y:0},end:{x:0,y:0}});
    observations.push([...result!.computedGeometry.entries()]);
  }
  expect(observations[1]).toEqual(observations[0]);
},25000);

import { afterAll, beforeAll, expect, it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,parseDslSnapshot,queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust,prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor, runtimeDiagnosticsFor } from "./evaluationParitySupport";

let native: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => { native = createRustStdioParityClient(process.cwd()); }, 45_000);
afterAll(() => native?.dispose());

async function observe(source: string, name: string) {
  const fixture = fixtureFromSource(source, true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const opts = optionsFor(fixture);
  return [evaluateElementsReferencePayload(fixture.elements, opts), await native.evaluate(fixture.elements, opts)].map(payload => {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    return fixture.elements.filter(element => element.name === name).flatMap(element => {
      const occurrences = result.forGroupGeneratedRows.filter(row => row.templateElementId === element.id);
      const ids = occurrences.length ? occurrences.map(row => row.generatedElementId) : [element.id];
      return ids.map(id => {
        const geometry = result.computedGeometry.get(id);
        if (geometry?.kind === "point") return geometry.x;
        if (geometry?.kind === "line") return geometry.end.x;
        throw new Error(`Missing evaluated geometry for ${name}: ${id}`);
      });
    });
  });
}

it.each(["I", "::I"])("evaluates #2117's fixed generated compound index with %s", async alias => {
  const source = [
    "nui 1", "const I: number = 0", "for i in range(min:0,max:1,step:1) {", "  namespace G {",
    // The second candidate is 20mm; choosing the wrong occurrence can no
    // longer masquerade as a correct spelling for the selected ordinal 0.
    "    line Mark = segment(start:(0,i),end:(10 + 10 * i,i))",
    `    const Read: number = Mark[${alias} + 0]#length // preserve`,
    "    point Consumer = coordinate(x:Read,y:0)", "  }", "}"
  ].join("\n");
  expect(await observe(source, "Consumer")).toEqual([[10, 10], [10, 10]]);
});

it.each(["cfg", "Band::cfg"])("evaluates #2117's exact locally shadowing Module collection %s", async alias => {
  const source = [
    "nui 1", "const cfg: number[] = [99, 98]", "module Outer() {", "  namespace Band {",
    "    const cfg: number[] = [7, 8]", "    const i: number = 0",
    `    const V: number = ${alias}[i+0] // preserve`, "    point Probe = coordinate(x: V, y: 0)",
    "  }", "}", "instance Draw = Outer()"
  ].join("\n");
  expect(await observe(source, "Probe")).toEqual([[7], [7]]);
});

it.each(["dx", "Band::dx"])("preserves both #2117 recipe outcomes with %s", async alias => {
  const source = [
    "nui 1", "module Piece(gate: boolean) {", "  namespace Band {",
    "    const dx: number = 3", "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(if (gate) { ${alias} } else { 40 },0))`, "  }", "}",
    "instance Left = Piece(gate:true)", "instance Right = Piece(gate:false)"
  ].join("\n");
  expect(await observe(source, "Edge")).toEqual([[15, 52], [15, 52]]);
});

it("preserves saved declaration, distinct instance and native geometry through both spelling commands", async()=>{
  const rootId=documentIdFromHost("file:///spell-rust/root.nui");
  const libId=documentIdFromHost("file:///spell-rust/lib.nui"), otherId=documentIdFromHost("file:///spell-rust/other.nui");
  const library=(dx:number)=>["nui 1","export module Piece(Base:point) {",
    `  point P=offset(from:Base,dx:${dx},dy:3)`,"  export { P }","}"].join("\n");
  const text=["nui 1",'import "./lib.nui" as lib','import "./other.nui" as other',
    "point First=coordinate(x:10,y:20)","point Second=coordinate(x:50,y:60)",
    "instance Left=lib::Piece(Base: First) // callee",
    "instance Right=other::Piece(Base: Second)",
    "point ReadLeft=offset(from: Left.P,dx:1,dy:2) // receiver",
    "point ReadRight=offset(from: Right.P,dx:1,dy:2)"].join("\n");
  const ids=(normalizedSource:string,prefix:string)=>new Map(parseDslSnapshot({normalizedSource,sourceRevision:1},true)
    .statements.map((_,i)=>[i,prefix+i]));
  const rootIds=ids(text,"spelling-root:");
  // Equal document-local IDs deliberately collide across libraries.
  const savedIds=ids(library(7),"spelling-saved:");
  const compile=async(normalizedSource:string,sourceRevision:number)=>{
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource,sourceRevision};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,
      declarationContributors:[moduleDeclarationContributor],rootStatementIdByStatementIndex:rootIds,
      savedDependencyStatementIdsForDocument:()=>savedIds,
      loader:{loadSavedDependency:async(_importer,path)=>{
        const remote=path==="./other.nui",documentId=remote?otherId:libId;
        return {status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId,
          normalizedSource:library(remote?70:7),savedSourceFingerprint:savedSourceFingerprintFromHost(remote?"other-v1":"lib-v1")}};
      }}});
    const artifact=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
      sourceRevision,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected current production document");
    expect(compiled.moduleSemanticAnalysis?.instances.map(i=>[i.name,i.callee?.definitionIdentity?.documentId]))
      .toEqual([["Left",libId],["Right",otherId]]);
    return {source,compiled,graph};
  };
  const observe=async(input:Awaited<ReturnType<typeof compile>>)=>{
    const {compiled}=input;
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,request=>native.evaluateInput(request));
    expect(result?.errors).toEqual([]);
    const shapes=[...result!.computedGeometry.entries()];
    expect(shapes.map(([,geometry])=>geometry)).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:"point",name:"ReadLeft",x:18,y:25}),
      expect.objectContaining({kind:"point",name:"ReadRight",x:121,y:65})
    ]));
    return shapes;
  };
  const initial=await compile(text,1),before=await observe(initial);
  let current=initial;
  // Choose exact authored tokens by independent line fragments, never the
  // reference spelling engine's output or a semantic identity lookup.
  for(const [fragment,oldText,newText,direction] of [
    ["Left=lib::Piece","lib::Piece","::lib::Piece","expand"],
    ["from: Left.P","Left","::Left","expand"],
    ["from: ::Left.P","::Left","Left","shorten"],
    ["Left=::lib::Piece","::lib::Piece","lib::Piece","shorten"]
  ] as const){
    const input=current.source.normalizedSource,from=input.indexOf(fragment)+fragment.indexOf(oldText);
    const edit=queryDslReferenceSpellingEdits(current.source,current.compiled,from+1)[direction];
    expect(edit).toEqual({from,to:from+oldText.length,expectedText:oldText,newText});
    const changed=input.slice(0,from)+newText+input.slice(from+oldText.length);
    current=await compile(changed,current.source.sourceRevision+1);
    expect(await observe(current)).toEqual(before);
  }
  expect(current.source.normalizedSource).toBe(text);
},25_000);

it.each([
  ["curve Result=bezier(start:P,end:Q,intermediates:[knot(point:R,angle: N,incoming:2,outgoing:3)])","angle: N","N"],
  ["transformCopy Result(startPoint:P,endPoint:Q,scale: N,parts:[One:Edge,Two:Cross])","scale: N","N"],
  ["if (true) {\nfor i in range(min:1,max:2,step:1) {\npoint Result=offset(from:P,dx: N,dy:i)\n}\n}","dx: N","N"],
  ["const D: number = pathDistance(path: Edge,point1:P,point2:Q)\npoint Result=coordinate(x:D,y:0)","pathDistance(path: Edge","Edge"],
])("#2985 preserves exact native geometry after qualifying %s",async(body,marker,name)=>{
  const initial=["nui 1","namespace Box {","const N: number = 2",
    "point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)",
    "line Edge=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)",body,"}"].join("\n");
  const from=initial.lastIndexOf(marker)+marker.length-name.length;
  const build=(normalizedSource:string)=>{
    const source={normalizedSource,sourceRevision:1};
    const parsed=parseDslSnapshot(source,true,true);
    const compiled=compileDslDocument(normalizedSource,{sourceRevision:1,preparsed:parsed,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"construction:"+i])),
      assignedIntermediateIds:new Map(parsed.statements.flatMap((s,i)=>s.kind==="element"&&s.construction==="bezier"
        ? [[i,["construction:knot:0"]] as const]:[])),
      stagedRootScalarReferenceRoles:true,namespaceTransition:true});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    expect(isLastGoodDslDocument(compiled)).toBe(true);
    return {source,compiled};
  };
  const observe=async({compiled}:ReturnType<typeof build>)=>{
    if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,request=>native.evaluateInput(request));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.size).toBeGreaterThan(5);
    return [...result.computedGeometry.entries()];
  };
  const before=build(initial);
  const alternate="::Box::"+name;
  const edit=queryDslReferenceSpellingEdits(before.source,before.compiled,from+1).expand;
  expect(edit).toEqual({from,to:from+name.length,expectedText:name,newText:alternate});
  const after=build(initial.slice(0,from)+alternate+initial.slice(from+name.length));
  expect(queryDslReferenceSpellingEdits(after.source,after.compiled,from+7).shorten?.newText).toBe(name);
  expect(await observe(after)).toEqual(await observe(before));
});

it.each([
  ["group Set=[Part::Origin,Piece]\nlayout Page {\nplace Set(at:(2,3))\n}","[Part::Origin","Part::Origin","::Part::Origin"],
  ["group Set=Part::*\napply Set(layer: Draft,style: Ink)","=Part","Part","::Part"],
  ["group Set=[Piece]\napply Set(layer: Draft,style: Ink)","[Piece","Piece","::Piece"],
  ["apply Piece(layer: Draft,style: Ink)","apply Piece","Piece","::Piece"],
  ["apply Piece(layer: Draft,style: Ink)","layer: Draft","Draft","::Draft"],
  ["apply Piece(layer: Draft,style: Ink)","style: Ink","Ink","::Ink"],
  ["module Alias() {\npoint B=coordinate(x:1,y:2)\nexport { Q: B }\n}\ninstance M=Alias()\npoint Probe=offset(from:M.Q,dx:3,dy:4)","Q: B","B","::B"],
  ["module Reader(Input: instance Part::Maker) {\npoint Probe=offset(from:Input.A,dx:3,dy:4)\n}\ninstance M=Part::Maker()\ninstance R=Reader(Input:M)","instance Part::Maker","Part::Maker","::Part::Maker"],
  ["reverse E()","reverse E","E","::E"],
  ["move E(from: P,to:(10,1))","from: P","P","::P"],
  ["for i in range(min: N,max:3,step:1) {\npoint Temp=coordinate(x:i,y:0)\n}","min: N","N","::N"],
])("#2985 S2 preserves native geometry and source selection identity: %s",async(body,marker,oldText,newText)=>{
  const initial=["nui 1","layer Draft","style Ink {","width: 2px,","}",
    "namespace Part {","point Origin=coordinate(x:0,y:0)","line L=segment(start:Origin,end:(8,2))",
    "module Maker() {","point A=coordinate(x:7,y:8)","export { A }","}","}",
    "group Piece=Part::*","const N:number=2","point P=coordinate(x:0,y:0)","line E=segment(start:P,end:(10,0))",
    body].join("\n");
  const from=initial.lastIndexOf(marker)+marker.length-oldText.length;
  const build=(normalizedSource:string)=>{
    const source={normalizedSource,sourceRevision:1},parsed=parseDslSnapshot(source,true,true);
    const compiled=compileDslDocument(normalizedSource,{sourceRevision:1,preparsed:parsed,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"structured:"+i])),
      stagedRootScalarReferenceRoles:true,namespaceTransition:true});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
    return {source,compiled};
  };
  const observe=async({compiled}:ReturnType<typeof build>)=>{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,request=>native.evaluateInput(request));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.size).toBeGreaterThan(3);
    const ns=compiled.sourceLexicalNamespace;
    const selections=[...(ns?.geometrySetPlans??[])].map(([id,plan])=>[id,plan.members]);
    const applies=[...(ns?.geometrySetApplyPlans??[])].map(([id,plan])=>[id,plan.operands.map(x=>[x.role,x.declarationStatementId])]);
    return {geometry:[...result.computedGeometry.entries()],selections,applies};
  };
  const before=build(initial);
  expect(queryDslReferenceSpellingEdits(before.source,before.compiled,from+oldText.lastIndexOf("::")+2).expand)
    .toEqual({from,to:from+oldText.length,expectedText:oldText,newText});
  const after=build(initial.slice(0,from)+newText+initial.slice(from+oldText.length));
  expect(queryDslReferenceSpellingEdits(after.source,after.compiled,from+newText.lastIndexOf("::")+2).shorten?.newText).toBe(oldText);
  expect(await observe(after)).toEqual(await observe(before));
});

it.each([false,true])("#2985 S3 preserves distinct saved instance origins across nested forwarding (namespace=%s)",async(nested)=>{
  const rootId=documentIdFromHost("file:///spell-forward/root.nui");
  const libId=documentIdFromHost("file:///spell-forward/lib.nui");
  const otherId=documentIdFromHost("file:///spell-forward/other.nui");
  const library=(x:number)=>["nui 1","export module Wrap() {","instance Next=Mid()","export { A: Next.A }","}",
    "module Mid() {","instance Inner=Shape()","export { A: Inner.A }","}",
    "module Shape() {",`point A=coordinate(x:${x},y:4)`,"export { A: A }","}"].join("\n");
  const body=["instance Cut=lib::Wrap()","instance Other=other::Wrap()","point Read=offset(from: Cut.A,dx:1,dy:0)",
    "point Decoy=offset(from: Other.A,dx:1,dy:0)"];
  const text=["nui 1",'import "./lib.nui" as lib','import "./other.nui" as other',
    ...(nested?["namespace First {","namespace Second {","namespace Third {",...body,"}","}","}"]:body)].join("\n");
  const ids=(normalizedSource:string,prefix:string)=>new Map(parseDslSnapshot({normalizedSource,sourceRevision:1},true,true).statements.map((_,i)=>[i,prefix+i]));
  const rootIds=ids(text,"forward-root:"),savedIds=ids(library(3),"forward-saved:");
  const compile=async(normalizedSource:string,sourceRevision:number)=>{
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource,sourceRevision};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,namespaceTransition:true,
      rootStatementIdByStatementIndex:rootIds,savedDependencyStatementIdsForDocument:()=>savedIds,
      declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_importer,path)=>{
        const remote=path==="./other.nui",documentId=remote?otherId:libId;
        return {status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId,
          normalizedSource:library(remote?90:3),savedSourceFingerprint:savedSourceFingerprintFromHost(remote?"other-v1":"lib-v1")}};
      }}});
    const artifact=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(normalizedSource,{sourceRevision,preparsed:artifact.parsed,
      assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
      moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected current source");
    return {source,compiled};
  };
  const observe=async({compiled}:Awaited<ReturnType<typeof compile>>)=>{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,request=>native.evaluateInput(request));
    expect(result.errors).toEqual([]);
    const shapes=[...result.computedGeometry.entries()];
    expect(shapes.map(([,geometry])=>geometry)).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:"point",name:"Read",x:4,y:4}),
      expect.objectContaining({kind:"point",name:"Decoy",x:91,y:4})
    ]));
    const byName=compiled.document.elements.find(e=>e.name==="Read"&&e.type==="offsetPoint");
    if(byName?.type!=="offsetPoint"||byName.fromPoint?.mode!=="reference")throw Error("missing Read anchor");
    const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(byName.fromPoint.pointId);
    expect(origin?.sourceDocumentId).toBe(libId);
    expect(origin?.instancePath.length).toBe(3);
    return shapes;
  };
  const before=await compile(text,1),expected=await observe(before);
  const from=text.indexOf("Cut.A"),long=nested?"::First::Second::Third::Cut":"::Cut";
  expect(queryDslReferenceSpellingEdits(before.source,before.compiled,from+1).expand)
    .toEqual({from,to:from+3,expectedText:"Cut",newText:long});
  const expanded=await compile(text.slice(0,from)+long+text.slice(from+3),2);
  expect(await observe(expanded)).toEqual(expected);
  const short=queryDslReferenceSpellingEdits(expanded.source,expanded.compiled,from+long.length-1).shorten;
  expect(short).toEqual({from,to:from+long.length,expectedText:long,newText:"Cut"});
  const restored=await compile(expanded.source.normalizedSource.slice(0,from)+"Cut"+expanded.source.normalizedSource.slice(short!.to),3);
  expect(restored.source.normalizedSource).toBe(text);
  expect(await observe(restored)).toEqual(expected);
},25_000);

it("#2985 preserves root recipe and range geometry with a saved dependency",async()=>{
  const rootId=documentIdFromHost("file:///spell-header/root.nui"),libId=documentIdFromHost("file:///spell-header/lib.nui");
  const library="nui 1\nexport module Decoy() {\npoint A=coordinate(x:90,y:91)\n}\n";
  const text=["nui 1",'import "./lib.nui" as lib',"instance Other=lib::Decoy()","const N:number=2",
    "point P=coordinate(x:0,y:0)","line E=segment(start:P,end:(10,0))","reverse E()","move E(from: P,to:(10,1))",
    "for i in range(min: N,max:3,step:1) {","point Temp=coordinate(x:i,y:7)","}"].join("\n");
  const ids=(normalizedSource:string,prefix:string)=>new Map(parseDslSnapshot({normalizedSource,sourceRevision:1},true,true).statements.map((_,i)=>[i,prefix+i]));
  const rootIds=ids(text,"header-root:"),savedIds=ids(library,"header-lib:");
  const build=async(normalizedSource:string,sourceRevision:number)=>{
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource,sourceRevision};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,namespaceTransition:true,
      rootStatementIdByStatementIndex:rootIds,savedDependencyStatementIdsForDocument:()=>savedIds,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId:libId,
        normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("header-lib-v1")}})}});
    const artifact=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(normalizedSource,{sourceRevision,preparsed:artifact.parsed,
      assignedStatementIds:artifact.statementIdByStatementIndex,namespaceTransition:true,stagedRootScalarReferenceRoles:true,
      moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
    return {source,compiled};
  };
  const observe=async({compiled}:Awaited<ReturnType<typeof build>>)=>{
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const result=await evaluatePreparedRust(prepared,request=>native.evaluateInput(request));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.size).toBeGreaterThan(3);
    return [...result.computedGeometry.entries()];
  };
  let current=await build(text,1);
  const expected=await observe(current);
  for(const [marker,name,direction] of [
    ["reverse E","E","expand"],["from: P","P","expand"],["min: N","N","expand"],
    ["reverse ::E","::E","shorten"],["from: ::P","::P","shorten"],["min: ::N","::N","shorten"]
  ] as const){
    const raw=current.source.normalizedSource;
    const from=raw.indexOf(marker)+marker.length-name.length;
    const newText=direction==="expand"?"::"+name:name.slice(2);
    expect(queryDslReferenceSpellingEdits(current.source,current.compiled,from+name.length)[direction])
      .toEqual({from,to:from+name.length,expectedText:name,newText});
    current=await build(raw.slice(0,from)+newText+raw.slice(from+name.length),current.source.sourceRevision+1);
    expect(await observe(current)).toEqual(expected);
  }
  expect(current.source.normalizedSource).toBe(text);
},25_000);

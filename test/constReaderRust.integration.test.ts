// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, geometryConstructionReferenceInventory, verifyGeometryConstConversionSemantics } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { evaluateElements } from "../src/geometry/evaluate";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { constReaderCases, constReaderFixture, drawableRequiredReaderRoles, supplementalReaderRoles } from "../packages/nui-language/test-support/constReaderRoleLedger";
import { proveGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
import type { EvaluationResult } from "../src/geometry/evaluationTypes";
let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
 const path=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof path!=="string")throw Error("expected real Rust stdio binary");
 rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:path});
},125_000);
afterAll(()=>rust?.dispose());

const scopeCases=constReaderCases.flatMap(entry=>["root","module"].map(scope=>[...entry,scope as "root"|"module"] as const));
const earned=new Set<string>();
it("#3039 pairs the independent role roster with the canonical compiler inventory",()=>{
 const canonical=geometryConstructionReferenceInventory().map(row=>row.id).sort();
 const authored=constReaderCases.map(row=>row[0]).filter(role=>!supplementalReaderRoles.has(role)).sort();
 expect(authored).toEqual(canonical);
 expect(new Set(constReaderCases.map(row=>row[0])).size).toBe(constReaderCases.length);
 expect(authored.filter(role=>drawableRequiredReaderRoles.has(role))).toEqual([...drawableRequiredReaderRoles].sort());
});
// Runtime IDs and source ownership deliberately differ when an authored
// drawable becomes a geometry value. Compare the evaluated shape and ordered
// segments, not the unrelated random IDs, while proving no extra drawable.
const shape=(value:unknown):unknown=>{
 if(Array.isArray(value))return value.map(shape);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([key])=>!["elementId","sourceElementId","id","parentGroupId","startPointId","endPointId","centerPointId","baseLineIds","pathIds","intermediatePointIds","intermediateSlotIds","slotId","name"].includes(key)).map(([key,entry])=>[key,shape(entry)]));
 return value;
};
const geometryRoster=(r:EvaluationResult,excludedName:string,role:string)=>[...r.computedGeometry.values()]
 .filter(entry=>entry.name!==excludedName).map(entry=>{
   if(role==="path.from.source"&&entry.name==="Probe"&&entry.kind==="bezierCurve"){
     // The materialized path has a generic path interface, not authored
     // Bézier handles. Compare actual cubic geometry, and the public
     // start/end angle values via the separate ReadAngles consumer.
     return [entry.name,{kind:entry.kind,segments:shape(entry.segments),length:entry.length}] as const;
   }
   return [entry.name,shape(entry)] as const;
 }).sort((a,b)=>a[0].localeCompare(b[0]));
const previews=(r:EvaluationResult)=>[...r.mirrorCopyPreviews??[]].map(([,preview])=>shape(preview));

it.each(scopeCases)("#3039 native and TS const input consumer %s (%s, %s, %s)",async(role,producer,consumer,scope)=>{
 const compile=(immutable:boolean)=>compileFreshCanonicalText(constReaderFixture(producer,consumer,immutable,scope),true,true);
 const before=compile(false),after=compile(true);
 expect(before.diagnostics,role).toEqual([]);
 if(drawableRequiredReaderRoles.has(role)){
   expect(after.diagnostics.some(item=>item.severity==="error"),role).toBe(true);
   expect(after.diagnostics.map(item=>item.message).join("\n")).toContain("mutation target");
   earned.add(role+":"+scope);return;
 }
 expect(after.diagnostics,role).toEqual([]);
 const evaluate=async(c:typeof before,kind:"native"|"reference")=>{
   const options=buildEvaluationOptions({compiledDocument:c.doc,evaluationLimitIndex:undefined});
   if(kind==="reference")return evaluateElements(c.doc.document.elements,options);
   const prepared=prepareRustEvaluation(c.doc.document.elements,options);
   expect(prepared.rustEligible,role+":"+scope).toBe(true);
   return evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
 };
 for(const kind of ["native","reference"] as const){
   const old=await evaluate(before,kind),next=await evaluate(after,kind);
   expect(old.errors,kind).toEqual([]);
   expect(next.errors,kind).toEqual([]);
   expect(old.geometryValueErrors??[],kind).toEqual([]);
   expect(next.geometryValueErrors??[],kind).toEqual([]);
   expect([...old.computedGeometry.values()].some(entry=>entry.name===producer)).toBe(true);
   expect([...next.computedGeometry.values()].some(entry=>entry.name===producer)).toBe(false);
   expect(geometryRoster(next,producer,role)).toEqual(geometryRoster(old,producer,role));
   if(role==="path.from.source"){
     const read=[...next.computedGeometry.values()].find(entry=>entry.name==="ReadAngles");
     expect(read).toMatchObject({kind:"point",x:90,y:270});
   }
   expect(previews(next)).toEqual(previews(old));
 }
 earned.add(role+":"+scope);
});
afterAll(()=>expect([...earned].sort()).toEqual(scopeCases.map(([role,,,scope])=>role+":"+scope).sort()));

const propertyFamilies=[
 {drawable:"arc",type:"path",construction:"arc(center: (2,3),radius:5,start:0,end:90)",
  properties:[["radius",5],["length",5*Math.PI/2],["startAngleDeg",90],["endAngleDeg",0],["sweepAngleDeg",90],["startRadiusAngleDeg",0],["endRadiusAngleDeg",90],
    ["centerPoint#x",2],["centerPoint#y",3],["start#x",7],["start#y",3],["end#x",2],["end#y",8]]},
 {drawable:"curve",type:"path",construction:"bezier(start:(0,0),end:(10,0),startAngle:0,startLength:2,endAngle:180,endLength:3,intermediates:[knot(point:(5,4),angle:0,incoming:1,outgoing:2)])",
  properties:[["startHandleLength",2],["endHandleLength",3],["startAngleDeg",0],["endAngleDeg",0],["intermediatePoints[1]#x",5],["intermediatePoints[1]#y",4],
    ["intermediatePoints[1]#incomingHandleLength",1],["intermediatePoints[1]#outgoingHandleLength",2],["intermediatePoints[1]#incomingHandleAngleDeg",180],["intermediatePoints[1]#outgoingHandleAngleDeg",0],
    ["start#x",0],["end#x",10]]}
] as const;
it.each(["root","module"].flatMap(scope=>["const Lower:line","line Lower"].map(consumer=>[scope,consumer] as const)))(
 "#2959 preserves the authored numeric and geometry input slots through both conversions: %s %s",async(scope,consumer)=>{
  const body=["point Tip=coordinate(x:3,y:5)","line Upper=polar(start:Tip,angle:150+10,length:10)",
    consumer+"=polar(start:Upper#input#start,angle:-Upper#input#angle,length:10)",
    "point End=coordinate(x:Lower#end#x,y:Lower#end#y)"].join("\n");
  const source="nui 1\n"+(scope==="root"?body:"module M(){\n"+body+"\n}\ninstance I=M()\ninstance J=M()");
  const original=await graphDocument(source);
  const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,source.indexOf("Upper"),"to-const");
  if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
  expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
  const changed=plan.change.proposedSource;
  const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:2},plan.change.candidate,
    changed.indexOf("Upper"),"to-drawable");
  if(back.status!=="candidate")throw Error(JSON.stringify(back));
  expect(back.change.proposedSource).toBe(source);
  expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 });
it("#2959 reflects private constructor inputs in two saved Module instances without exporting them",async()=>{
 const rootId=documentIdFromHost("file:///tmp/2959-root.nui"),libraryId=documentIdFromHost("file:///tmp/2959-lib.nui");
 const library=["nui 1","export module Pattern(turn: number, shift:number) {",
   "namespace Draft {","point Tip=coordinate(x:shift,y:5)",
   "const Upper:path=polar(start:Tip,angle:turn,length:10)",
   "const Lower:path=polar(start:Upper#input#start,angle:-Upper#input#angle,length:10)","}",
   "path Draw=from(source:Draft::Lower)","export { Draw, Shape: Draft::Lower }","}"].join("\n");
 const source=["nui 1",'import "./2959-lib.nui" as Lib',
   "instance I=Lib::Pattern(turn:160,shift:3)","instance J=Lib::Pattern(turn:30,shift:20)"].join("\n");
 const compile=async(text:string)=>{
  const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
    root:{kind:"root-current",documentId:rootId,normalizedSource:text,sourceRevision:1},
    loader:{async loadSavedDependency(){return {status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,
      savedSourceFingerprint:savedSourceFingerprintFromHost("2959-exact-saved"),normalizedSource:library}};}}});
  const semantics=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  const runtime=createModuleRuntimeContext(graph,semantics);
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(text,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
    assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime,stagedRootScalarReferenceRoles:true});
  return {semantics,runtime,compiled};
 };
 const {semantics,runtime,compiled}=await compile(source);
 expect(semantics.diagnostics).toEqual([]);
 expect(runtime.valid).toBe(true);
 expect(compiled.diagnostics).toEqual([]);
 if(!compiled.document)throw Error("Missing saved graph document");
 const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
 const prepared=prepareRustEvaluation(compiled.document.elements,options);
 expect(prepared.rustEligible).toBe(true);
 for(const result of [await evaluatePreparedRust(prepared,rust.evaluateInput),evaluateElements(compiled.document.elements,options)]){
   expect(result.errors).toEqual([]);
   const points=[...result.computedGeometry.values()].filter(row=>row.name==="Draw");
   expect(points).toHaveLength(2);
   for(const [shift,angle] of [[3,160],[20,30]]){
     const draw=points.find(row=>row.kind==="line"&&row.start.x===shift);
     if(draw?.kind!=="line")throw Error("Missing per-instance geometry");
     expect(draw.end.x).toBeCloseTo(shift+10*Math.cos(-angle*Math.PI/180),10);
     expect(draw.end.y).toBeCloseTo(5+10*Math.sin(-angle*Math.PI/180),10);
   }
 }
 const forbidden=await compile(source+"\nconst Bad:number=I.Shape#input#angle");
 expect(forbidden.semantics.valid&&forbidden.compiled.diagnostics.every(d=>d.severity!=="error")).toBe(false);
});
it.each(propertyFamilies.flatMap(family=>["root","module"].map(scope=>[family,scope] as const)))(
 "#3039 preserves the concrete constructor's public numeric properties for %s %s",async(family,scope)=>{
 const body=(immutable:boolean)=>[
   `${immutable?"const Subject: "+family.type:family.drawable+" Subject"} = ${family.construction}`,
   ...family.properties.map(([property],index)=>`point R${index} = coordinate(x: Subject#${property},y:0)`)
 ].join("\n");
 const compile=(immutable:boolean)=>compileFreshCanonicalText(scope==="root"?"nui 1\n"+body(immutable):
   "nui 1\nmodule Shape(){\n"+body(immutable)+"\n}\nexample {\n instance I = Shape()\n}",true,true);
 for(const immutable of [false,true]){
   const current=compile(immutable);
   expect(current.diagnostics).toEqual([]);
   const options=buildEvaluationOptions({compiledDocument:current.doc,evaluationLimitIndex:undefined});
   const prepared=prepareRustEvaluation(current.doc.document.elements,options);
   expect(prepared.rustEligible).toBe(true);
   const native=await evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
   for(const result of [native,evaluateElements(current.doc.document.elements,options)]){
     expect(result.errors).toEqual([]);
     expect(result.geometryValueErrors??[]).toEqual([]);
     for(const [index,[property,value]] of family.properties.entries()){
       const point=[...result.computedGeometry.values()].find(entry=>entry.name==="R"+index);
       if(point?.kind!=="point")throw Error("missing "+property);
       expect(point.x,property).toBeCloseTo(value,8);
     }
   }
 }
});

const graphDocument=async(source:string)=>{
 const rootId=documentIdFromHost("file:///tmp/constReaderRoot.nui");
 const graph=await buildMultiDocumentImportGraph({namespaceTransition:true,declarationContributors:[moduleDeclarationContributor],
   root:{kind:"root-current",documentId:rootId,normalizedSource:source,sourceRevision:1},
   loader:{async loadSavedDependency(){throw Error("unexpected import")}}});
 const runtime=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
 expect(runtime.valid).toBe(true);
 const artifact=graph.nodes.get(rootId)!.artifact;
 return compileDslDocument(source,{namespaceTransition:true,sourceRevision:1,preparsed:artifact.parsed,
   assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:runtime,stagedRootScalarReferenceRoles:true});
};
it.each(scopeCases.filter(([role])=>!drawableRequiredReaderRoles.has(role)))(
 "#3039 registered compiler/native roundtrip for read-only role %s (%s, %s, %s)",async(role,producer,consumer,scope)=>{
  const source=constReaderFixture(producer,consumer,false,scope);
  const original=await graphDocument(source);
  const caret=source.indexOf(" "+producer+" =")+1;
  expect(caret,role).toBeGreaterThan(0);
  const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,caret,"to-const");
  if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
  expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true),role).toEqual({status:"proven"});
  const changed=plan.change.proposedSource;
  const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:2},plan.change.candidate,
    changed.indexOf(" "+producer+":")+1,"to-drawable");
  if(back.status!=="candidate")throw Error(JSON.stringify(back));
  expect(back.change.proposedSource).toBe(source);
  expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true),role).toEqual({status:"proven"});
 });
it.each(propertyFamilies.flatMap(family=>["root","module"].map(scope=>[family,scope] as const)))(
 "#3039 refactor preserves concrete property readers in both directions %s %s",async(family,scope)=>{
 const body=[`${family.drawable} Subject = ${family.construction}`,...family.properties.map(([property],index)=>
   `point R${index} = coordinate(x: Subject#${property},y:0)`)].join("\n");
 const moduleBody=body.replace("center: (2,3)","center: (shift+2,3)")
   .replace("start:(0,0),end:(10,0)","start:(shift,0),end:(shift+10,0)")
   .replace("point:(5,4)","point:(shift+5,4)");
 const source=scope==="root"?"nui 1\n"+body:"nui 1\nmodule Shape(shift: number){\n"+moduleBody+"\n}\nexample {\n instance I = Shape(shift:0)\n instance J = Shape(shift:30)\n}";
 const original=scope==="module"?await graphDocument(source):compileFreshCanonicalText(source,true,true).doc;
 const before=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:original.spans.sourceMap.sourceRevision},original,source.indexOf("Subject"),"to-const");
 if(before.status!=="candidate")throw Error(JSON.stringify(before));
 expect(before.change.pairs).toHaveLength(scope==="root"?1:2);
 expect(await proveGeometryConstConversion(before.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const candidate=before.change.candidate,changed=before.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:candidate.spans.sourceMap.sourceRevision},candidate,changed.indexOf("Subject"),"to-drawable");
 expect(back.status).toBe("candidate");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
});

it("#3039 retains definition-local layer and style across two differently placed Module occurrences",async()=>{
 const source=[
   "nui 1","layer Caller","module Shape(shift:number){","layer Draft","style Guide {","width: 2px,","}",
   "arc Subject[Guide] in Draft=arc(center:(shift,0),radius:5,start:0,end:90)",
   "point Read=coordinate(x:Subject#start#x,y:Subject#radius)","}",
   "example {","instance I in Caller=Shape(shift:0)","instance J=Shape(shift:30)","}"
 ].join("\n");
 const original=await graphDocument(source);
 expect(original.diagnostics).toEqual([]);
 const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,source.indexOf("Subject"),"to-const");
 if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
 expect(plan.change.proposedSource).toContain("const Subject: path[Guide] in Draft");
 expect(plan.change.pairs).toHaveLength(2);
 expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const back=verifyGeometryConstConversionSemantics({normalizedSource:plan.change.proposedSource,sourceRevision:2},plan.change.candidate,
   plan.change.proposedSource.indexOf("Subject"),"to-drawable");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
});

it.each(["root","module"] as const)("#3039 proves forwarded endpoint identities through nested joined paths (%s)",async scope=>{
 const body=[
   "point Subject=coordinate(x:0,y:0)",
   "curve Reader=bezier(start:Subject,end:(5,0),startAngle:0,startLength:2,endAngle:0,endLength:2)",
   "line Tail=segment(start:(5,0),end:(10,0))",
   "line Joined=join(paths:[Reader,Tail])",
   "line Last=segment(start:(10,0),end:(15,0))",
   "line Nested=join(paths:[Joined,Last])",
   "point Inspect=coordinate(x:Nested#length,y:Nested#start#x)"
 ].join("\n");
 const source=scope==="root"?"nui 1\n"+body:"nui 1\nmodule M(){\n"+body+"\n}\ninstance I=M()";
 const original=scope==="root"?compileFreshCanonicalText(source,true,true).doc:await graphDocument(source);
 const before=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:original.spans.sourceMap.sourceRevision},original,source.indexOf("Subject"),"to-const");
 if(before.status!=="candidate")throw Error(JSON.stringify(before));
 expect(await proveGeometryConstConversion(before.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const changed=before.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:before.change.candidate.spans.sourceMap.sourceRevision},
   before.change.candidate,changed.indexOf("Subject"),"to-drawable");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 let calls=0;
 expect((await proveGeometryConstConversion(before.change,async input=>{
   const payload=await rust.evaluateInput(input);
   if(++calls===2){
     const nested=payload.computedGeometry.find(row=>row.name==="Nested");
     if(nested?.kind!=="joinedPath")throw Error("missing Nested");
     nested.segments[0]!.start.elementId="wrong-owner";
   }
   return payload;
 },()=>true)).status).toBe("rejected");
});

it("#3039 preserves a foreign Module occurrence prerequisite and a transformation pivot",async()=>{
 const source=[
  "nui 1","module Provider(){","line Guide=segment(start:(0,0),end:(8,0))","const Len:number=Guide#length","export { Len }","}",
  "module Shape(length:number){","line Guide=segment(start:(0,0),end:(20,0))",
  "point Subject=onLine(from:Guide#start,distance:length)",
  "line Edge=segment(start:(0,0),end:(4,0))","move Edge(from:Subject,angleDeg:90)",
  "point Read=coordinate(x:Subject#x,y:0)","}",
  "instance P=Provider()","instance I=Shape(length:P.Len)"
 ].join("\n");
 const original=await graphDocument(source);expect(original.diagnostics).toEqual([]);
 const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,source.indexOf("Subject"),"to-const");
 if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
 expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const changed=plan.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:2},plan.change.candidate,changed.indexOf("Subject"),"to-drawable");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
});

it.each(["root","module"] as const)("#3039 joins each selected Bezier knot to its exact compiled stable slot (%s)",async scope=>{
 const body=[
  "point Subject=coordinate(x:5,y:4)","point Other=coordinate(x:7,y:2)",
  "curve Reader=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:2,endAngle:180,endLength:3,intermediates:[knot(point:Subject,angle:0,incoming:1,outgoing:2),knot(point:Other,angle:0,incoming:2,outgoing:1)])",
  "point Read=coordinate(x:Reader#intermediatePoints[1]#x,y:Reader#intermediatePoints[2]#x)"
 ].join("\n");
 const source=scope==="root"?"nui 1\n"+body:"nui 1\nmodule M(){\n"+body+"\n}\ninstance I=M()\ninstance J=M()";
 const original=scope==="root"?compileFreshCanonicalText(source,true,true).doc:await graphDocument(source);
 const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:original.spans.sourceMap.sourceRevision},
   original,source.indexOf("Subject"),"to-const");
 if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
 expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const changed=plan.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:plan.change.candidate.spans.sourceMap.sourceRevision},
   plan.change.candidate,changed.indexOf("Subject"),"to-drawable");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 let calls=0;
 expect((await proveGeometryConstConversion(plan.change,async input=>{
   const payload=await rust.evaluateInput(input);
   if(++calls===2){
     const curve=payload.computedGeometry.find(row=>row.name==="Reader");
     if(curve?.kind!=="bezierCurve")throw Error("missing reader");
     const wrong=curve.elementId+":intermediate:"+curve.intermediateSlotIds[1];
     curve.segments[0]!.endPointId=wrong;
     curve.segments[0]!.end.elementId=wrong;
   }
   return payload;
 },()=>true)).status).toBe("rejected");
});

it.each([["AB","AB#start"],["Guide","Guide#end"],["Circle1","Circle1#center"]] as const)(
 "#3039 preserves derived point inputs %s %s across drawable/const",async(producer,reference)=>{
 for(const scope of ["root","module"] as const){
   const source=constReaderFixture(producer,`point Reader=offset(from:${reference},dx:3,dy:4)\nline Endpoint=segment(start:${reference},end:(15,15))`,false,scope);
   const original=await graphDocument(source);
   expect(original.diagnostics).toEqual([]);
   const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,source.indexOf(" "+producer+" =")+1,"to-const");
   if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
   expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
   const changed=plan.change.proposedSource;
   const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:2},plan.change.candidate,
     changed.indexOf(" "+producer+":")+1,"to-drawable");
   if(back.status!=="candidate")throw Error(JSON.stringify(back));
   expect(back.change.proposedSource).toBe(source);
   expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 }
});

it("#3039 preserves exact from() shared vertex identity before and after a source roundtrip",async()=>{
 const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
   "line Subject=polyline(points:[B,A,B])","path Copy=from(source:Subject)","path Again=from(source:Copy)"].join("\n");
 const original=await graphDocument(source);
 const plan=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:1},original,source.indexOf("Subject"),"to-const");
 if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
 expect(await proveGeometryConstConversion(plan.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const changed=plan.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:2},plan.change.candidate,
   changed.indexOf("Subject"),"to-drawable");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 const frames:Awaited<ReturnType<typeof rust.evaluateInput>>[]=[];
 expect(await proveGeometryConstConversion(back.change,async input=>{
   const payload=await rust.evaluateInput(input);frames.push(payload);return payload;
 },()=>true)).toEqual({status:"proven"});
 const copied=frames[1]?.computedGeometry.find(row=>row.name==="Copy");
 const sourcePoint=frames[1]?.computedGeometry.find(row=>row.name==="B");
 if(copied?.kind!=="polyline"||sourcePoint?.kind!=="point")throw Error("missing materialized route");
 expect([copied.start,copied.segments[0]!.start,copied.segments[1]!.end,copied.end].map(point=>point.elementId))
   .toEqual(Array(4).fill(copied.elementId+":"+sourcePoint.elementId));
});

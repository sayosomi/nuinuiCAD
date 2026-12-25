// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { geometryConstructionReferenceInventory, verifyGeometryConstConversionSemantics } from "@nuinuicad/nui-language";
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

it.each(propertyFamilies.flatMap(family=>["root"].map(scope=>[family,scope] as const)))(
 "#3039 refactor preserves concrete property readers in both directions %s %s",async(family,scope)=>{
 const body=[`${family.drawable} Subject = ${family.construction}`,...family.properties.map(([property],index)=>
   `point R${index} = coordinate(x: Subject#${property},y:0)`)].join("\n");
 const source=scope==="root"?"nui 1\n"+body:"nui 1\nmodule Shape(){\n"+body+"\n}\nexample {\n instance I = Shape()\n}";
 const original=compileFreshCanonicalText(source,true,true).doc;
 const before=verifyGeometryConstConversionSemantics({normalizedSource:source,sourceRevision:original.spans.sourceMap.sourceRevision},original,source.indexOf("Subject"),"to-const");
 if(before.status!=="candidate")throw Error(JSON.stringify(before));
 expect(await proveGeometryConstConversion(before.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
 const candidate=before.change.candidate,changed=before.change.proposedSource;
 const back=verifyGeometryConstConversionSemantics({normalizedSource:changed,sourceRevision:candidate.spans.sourceMap.sourceRevision},candidate,changed.indexOf("Subject"),"to-drawable");
 expect(back.status).toBe("candidate");
 if(back.status!=="candidate")throw Error(JSON.stringify(back));
 expect(back.change.proposedSource).toBe(source);
 expect(await proveGeometryConstConversion(back.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
});

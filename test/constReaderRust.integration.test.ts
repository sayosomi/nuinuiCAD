// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { geometryConstructionReferenceInventory } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { evaluateElements } from "../src/geometry/evaluate";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { constReaderCases, constReaderFixture, drawableRequiredReaderRoles, supplementalReaderRoles } from "../packages/nui-language/test-support/constReaderRoleLedger";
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

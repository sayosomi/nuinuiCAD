// @vitest-environment node
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildRecordImport} from "./issue1439Support";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import type {EvaluationPayload} from "../src/geometry/evaluationPayload";

type ExportKind="alias"|"direct"|"drawable";
const provider=(kind:ExportKind)=>[
 "nui 1","export module Provider(incoming: line, denom: number) {",
 ...(kind==="alias"?["  const Forwarded: line = incoming"]:kind==="drawable"?["  line Forwarded = from(source: incoming)"]:[]),
 "  point Bad = coordinate(x: 1 / denom, y: 0)",
 `  export { B: ${kind==="direct"?"incoming":"Forwarded"}, Bad }`,"}"
].join("\n");
const backing="line Backing = segment(start: (0,0), end: (0,5))";
const move="move Backing(from: (0,0), to: (0,0), scale: 2)";
const lengths=["const FirstLength: number = First.B#length","const SecondLength: number = Second.B#length",
 "point FirstProbe = coordinate(x: FirstLength, y: 0)","point SecondProbe = coordinate(x: SecondLength, y: 0)"];
const root=(first:number,second:number,options:{constant?:boolean;demand?:boolean;lazy?:boolean;prefix?:boolean;move?:"before"|"after";badBacking?:boolean}={})=>[
 "nui 1",'import "./provider.nui" as defs',
 options.badBacking?"line Backing = segment(start: (0,0), end: (0,1 / 0))":backing,
 ...(options.prefix?["point EarlyProbe = coordinate(x: Second.B#length, y: 0)"]:[]),
 ...(options.move==="before"?[move]:[]),
 `${options.constant?"const ":""}instance First = defs::Provider(incoming: Backing, denom: ${first})`,
 `${options.constant?"const ":""}instance Second = defs::Provider(incoming: Backing, denom: ${second})`,
 ...(options.move==="after"?[move]:[]),...lengths,
 ...(options.demand?["point BadProbe = from(source: Second.Bad)"]:[]),
 ...(options.lazy?["point LazyProbe = coordinate(x: if (false) { Second.Bad#x } else { 12 }, y: 0)"]:[])
].join("\n");
describe("#2555 public instance occurrence and its backing geometry",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
 },120000);
 afterAll(()=>rust?.dispose());
 const evaluate=async(kind:ExportKind,source:string,limit?:number)=>{
  const {compiled,errors}=await buildRecordImport(source,{"provider.nui":provider(kind)},undefined,true);
  expect(errors).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid graph");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:limit??compiled.document.evaluationLimitIndex});
  const results=[evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)];
  const point=(payload:EvaluationPayload,name:string)=>{
   const row=payload.computedGeometry.find(item=>item.kind==="point"&&item.name===name);
   return row?.kind==="point"?[row.x,row.y]:null;
  };
  const scalar=(payload:EvaluationPayload,name:string)=>{
   const binding=compiled.bindingAnalysis?.catalog.bindings.find(item=>item.name===name);
   if(!binding)throw Error("missing authored binding "+name);
   const evaluation=payload.computedScalarBindings?.find(row=>row.bindingId===binding.id)?.evaluation;
   return evaluation?.status==="ok"&&evaluation.value.kind==="number"?evaluation.value.value:null;
  };
  return {compiled,results,point,scalar};
 };
 for(const kind of ["alias","direct","drawable"] as const){
  for(const [first,second,expectedFirst,expectedSecond] of [[1,1,5,5],[0,1,null,5],[1,0,5,null]] as const)it(`${kind} ordinary ${first}/${second}`,async()=>{
   const r=await evaluate(kind,root(first,second));
   for(const payload of r.results){
    expect(r.point(payload,"FirstProbe")).toEqual(expectedFirst===null?null:[expectedFirst,0]);
    expect(r.point(payload,"SecondProbe")).toEqual(expectedSecond===null?null:[expectedSecond,0]);
    expect(r.scalar(payload,"FirstLength")).toBe(expectedFirst);
    expect(r.scalar(payload,"SecondLength")).toBe(expectedSecond);
    expect(payload.errors.length===0).toBe(first===1&&second===1);
   }
  });
  it(`${kind} const-demanded failure vs unselected branch`,async()=>{
   for(const demand of [false,true]){
    const r=await evaluate(kind,root(1,0,{constant:true,demand,lazy:true}));
    for(const payload of r.results){
     expect(r.point(payload,"FirstProbe")).toEqual([5,0]);
     expect(r.point(payload,"SecondProbe")).toEqual(demand?null:[5,0]);
     expect(r.scalar(payload,"SecondLength")).toBe(demand?null:5);
     expect(r.point(payload,"LazyProbe")).toEqual([12,0]);
     expect(payload.errors.length===0).toBe(!demand);
    }
   }
  });
  it(`${kind} excluded instance prefix and failed backing`,async()=>{
   const r=await evaluate(kind,root(1,1,{prefix:true}),2);
   for(const payload of r.results){
    expect(r.point(payload,"EarlyProbe")).toBeNull();
    expect(r.scalar(payload,"FirstLength")).toBeNull();
    expect(r.scalar(payload,"SecondLength")).toBeNull();
   }
   const invalid=await evaluate(kind,root(1,1,{badBacking:true}));
   for(const payload of invalid.results){
    expect(invalid.point(payload,"FirstProbe")).toBeNull();
    expect(invalid.point(payload,"SecondProbe")).toBeNull();
   }
  });
  for(const stage of ["before","after"] as const)it(`${kind} preserves the actual invocation-stage backing ${stage}`,async()=>{
   const r=await evaluate(kind,root(1,1,{move:stage}));
   for(const payload of r.results){
    expect(payload.errors).toEqual([]);
    expect(r.scalar(payload,"FirstLength")).toBe(stage==="before"?10:5);
    expect(r.scalar(payload,"SecondLength")).toBe(stage==="before"?10:5);
   }
  });
 }
 for(const kind of ["alias","direct"] as const)it(`${kind} property bindings address distinct authored value occurrences`,async()=>{
  const r=await evaluate(kind,root(1,1));
  const actual=["FirstLength","SecondLength"].map(name=>{
   const binding=r.compiled.bindingAnalysis!.catalog.bindings.find(item=>item.name===name)!;
   const initializer=r.compiled.scalarProgram?.statements.find(statement=>statement.bindingId===binding.id)?.declaration.initializer;
   expect(initializer?.kind).toBe("geometryProperty");
   return initializer?.kind==="geometryProperty"?initializer.geometryValueOccurrence:undefined;
  });
  const entries=r.compiled.geometryValueProgram?.filter(entry=>entry.construction.kind==="reference"&&entry.occurrence.instancePath.length===1)??[];
  expect(entries).toHaveLength(2);
  expect(entries[0]?.occurrence.sourceStatementId).toBe(entries[1]?.occurrence.sourceStatementId);
  expect(entries[0]?.occurrence.instancePath).not.toEqual(entries[1]?.occurrence.instancePath);
  expect(actual[0]).not.toEqual(actual[1]);
  expect(actual).toEqual(expect.arrayContaining(entries.map(entry=>entry.occurrence)));
 });
 for(const kind of ["alias","direct"] as const)it(`${kind} uses the same occurrence for required point coordinate and line endpoint properties`,async()=>{
  for(const geometry of ["point","line"] as const){
   const library=["nui 1",`export module Provider(incoming: ${geometry}, denom: number) {`,
    ...(kind==="alias"?[`const Forwarded: ${geometry} = incoming`]:[]),
    "point Bad = coordinate(x: 1 / denom, y: 0)",`export { B: ${kind==="alias"?"Forwarded":"incoming"}, Bad }`,"}"].join("\n");
   const property=geometry==="point"?"#x":"#start#x";
   const source=["nui 1",'import "./provider.nui" as defs',
    geometry==="point"?"point Backing = coordinate(x: 2,y: 3)":"line Backing = segment(start: (2,3), end: (2,8))",
    "instance First = defs::Provider(incoming: Backing, denom: 1)",
    "instance Second = defs::Provider(incoming: Backing, denom: 0)",
    `const FirstRead:number = First.B${property}`,`const SecondRead:number = Second.B${property}`,
    "point FirstProbe = coordinate(x: FirstRead,y:0)","point SecondProbe = coordinate(x: SecondRead,y:0)"].join("\n");
   const {compiled,errors}=await buildRecordImport(source,{"provider.nui":library},undefined,true);
   expect(errors).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("invalid typed public property");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.computedGeometry.find(row=>row.name==="FirstProbe")).toMatchObject({kind:"point",x:2,y:0});
    expect(payload.computedGeometry.find(row=>row.name==="SecondProbe")).toBeUndefined();
   }
  }
 });

});

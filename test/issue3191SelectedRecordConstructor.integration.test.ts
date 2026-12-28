import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";

describe("#3191 selected Record constructor field lowering",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
   const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
   if(typeof binary!=="string")throw Error("missing native evaluator");
   rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const cases=[
   ["fixed direct","Arr[0]","Arr[1]",19,59],
   ["dynamic direct","Arr[I+1]","Arr[I]",59,19],
   ["geometry index","Arr[Index#x]","Arr[1-Index#x]",59,19],
   ["selected aliases","L","H",59,19],
   ["mixed","Arr[0]","A(n:59)",19,59],
   ["nested literal","A(n:19)","A(n:59)",19,59]
 ] as const;
 for(const scope of ["root","example","module"] as const)for(const [label,left,right,x,y] of cases)
 it(`${scope} ${label}`,async()=>{
   const body=["point Index=coordinate(x:1,y:0)","const I:number=0","const Arr:A[]=[A(n:19),A(n:59)]",
     ...(label==="selected aliases"?["const L:A=Arr[I+1]","const H:A=Arr[I]"]:[]),
     `const S:B=B(left:${left},right:${right})`,"const Alias:B=S","point R=coordinate(x:Alias.left.n,y:S.right.n)"];
   const src=["nui 1","record A(n:number)","record B(left:A,right:A)",...(scope==="root"?body:[scope==="module"?"module M(){":"example {",...body,"}",...(scope==="module"?["instance One=M()","instance Two=M()"]:[])])].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   expect(f.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
   const prepared=prepareRustEvaluation(f.elements,opts);
   const projections=prepared.input.bindingVersions?.collectionValues?.filter(value=>value.kind==="recordField")??[];
   if((scope!=="module"&&label==="fixed direct")||label==="dynamic direct"||label==="geometry index"){
     expect(projections.length).toBeGreaterThan(0);
     expect(projections.every(value=>value.kind==="recordField"&&value.field.type.kind==="number")).toBe(true);
   }
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluateInput(prepared.input)]){
     expect(payload.errors).toEqual([]);
     expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual(Array.from({length:scope==="module"?2:1},()=>[x,y]));
   }
 });
 for(const scope of ["root","example","module"] as const)for(const bad of ["-1","2","0.5"] as const)it(`${scope} invalid index ${bad}`,async()=>{
   const body=["const Arr:A[]=[A(n:19),A(n:59)]",`const S:B=B(left:Arr[${bad}],right:Arr[0])`,"point R=coordinate(x:S.left.n,y:S.right.n)"];
   const source=["nui 1","record A(n:number)","record B(left:A,right:A)",...(scope==="root"?body:[scope==="module"?"module M(){":"example {",...body,"}",...(scope==="module"?["instance One=M()"]:[])])].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.kind==="point"&&g.name==="R")).toBe(false);
   }
 });
 for(const scope of ["root","example","module"] as const)for(const kind of ["wrong nominal","unresolved optional"] as const)it(`${scope} rejects ${kind}`,()=>{
   const bad=kind==="wrong nominal"?["const Arr:C[]=[C(n:19)]"]:
     ["const Arr:A?[]=[none]"];
   const body=[...bad,`const S:B=B(left:Arr[0],right:A(n:59))`,"point R=coordinate(x:S.left.n,y:S.right.n)"];
   const source=["nui 1","record A(n:number)","record B(left:A,right:A)",...(kind==="wrong nominal"?["record C(n:number)"]:[]),...(scope==="root"?body:[scope==="module"?"module M(){":"example {",...body,"}",...(scope==="module"?["instance One=M()"]:[])])].join("\n");
   expect(()=>fixtureFromSource(source,true,true)).toThrow(/module-record-reference-invalid/);
 });
});

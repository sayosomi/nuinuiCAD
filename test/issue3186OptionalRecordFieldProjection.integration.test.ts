import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3186 optional nested Record field selection",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});},120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const direct of [true,false])for(const computed of [false,true])it(`${scope} direct=${direct} dynamic=${computed}`,async()=>{
   const index0=computed?"I":"0",index1=computed?"I + 1":"1";
   const body=["const C:P[]=[P(q:Q(n:23)),P(q:none)]","const I:number=0",...(direct?[]:[`const First:P=C[${index0}]`,`const Second:P=C[${index1}]`]),`point R=coordinate(x:${direct?`C[${index0}]`:"First"}.q?.n ?? 0,y:${direct?`C[${index1}]`:"Second"}.q?.n ?? 41)`];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const sourceForm of ["alias","conditional"] as const)for(const direct of [true,false])it(`${sourceForm} dynamic selected optional field direct=${direct}`,async()=>{
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)","const B:P[]=[P(q:Q(n:23)),P(q:none)]","const C:P[]=[P(q:Q(n:67)),P(q:none)]",sourceForm==="alias"?"const Choice:P[]=B":"const Choice:P[]=if(false){C}else{B}","const I:number=0",...(direct?[]:["const First:P=Choice[I]","const Second:P=Choice[I+1]"]),`point R=coordinate(x:${direct?"Choice[I]":"First"}.q?.n ?? 0,y:${direct?"Choice[I+1]":"Second"}.q?.n ?? 41)`].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const access of ["C[0].q.n","C[0]?.q","C[0].q?.missing","C[0].n?.n","C[true].q?.n"] as const)it(`refuse invalid guarded record read ${access}`,()=>{
   const raw=["nui 1","record Q(n:number)","record P(q:Q?,n:number)","const C:P[]=[P(q:Q(n:23),n:3)]",`point R=coordinate(x:${access} ?? 41,y:0)`].join("\n");
   expect(()=>fixtureFromSource(raw,true,true)).toThrow();
 });
 for(const scope of ["root","example","module"] as const)for(const direct of [true,false])for(const binder of [true,false])it(`${scope} map direct=${direct} binder=${binder}`,async()=>{
   const body=[`const B:P[]=[P(q:${binder?"Q(n:23)":"none"}),P(q:none)]`,`const C:P[]=for p in B {P(q:${binder?"p.q":"Q(n:23)"})}`,"const I:number=0",...(direct?[]:["const First:P=C[I]","const Second:P=C[I+1]"]),`point R=coordinate(x:${direct?"C[I]":"First"}.q?.n ?? 0,y:${direct?"C[I+1]":"Second"}.q?.n ?? 41)`];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:binder?41:23});
   }
 });
 for(const direct of [true,false])for(const binder of [true,false])it(`saved mapped independent actuals direct=${direct} binder=${binder}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?)"].join("\n");
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){",`const B:t::P[]=[t::P(q:${binder?"t::Q(n:N)":"none"}),t::P(q:none)]`,`const C:t::P[]=for p in B {t::P(q:${binder?"p.q":"t::Q(n:N)"})}`,"const I:number=0",...(direct?[]:["const First:t::P=C[I]","const Second:t::P=C[I+1]"]),`point R=coordinate(x:${direct?"C[I]":"First"}.q?.n ?? 0,y:${direct?"C[I+1]":"Second"}.q?.n ?? 41)`,"export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,binder?41:23],[67,binder?41:67]]);
   }
 });
 for(const scope of ["root","example","module"] as const)for(const select of [true,false])it(`${scope} computed self optional selection=${select}`,async()=>{
   const body=select?["const C:P[]=[P(q:Q(n:23)),P(q:none)]","const First:P=C[0]","const Second:P=C[1]"]:
    ["const First:P=P(q:Q(n:23))","const Second:P=P(q:none)"];
   const raw=["nui 1","record Q(n:number)","record P(q:Q?){const value:number=self.q?.n ?? 41}",...(scope==="root"?[...body,"point R=coordinate(x:First.value,y:Second.value)"]:[scope==="module"?"module Scan(){":"example {",...body,"point R=coordinate(x:First.value,y:Second.value)","}",...(scope==="module"?["instance A=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="R")).toMatchObject({x:23,y:41});
   }
 });
 for(const mode of ["direct","fixed","dynamic","mapped"] as const)it(`saved computed self optional ${mode}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?){const value:number=self.q?.n ?? 41}"].join("\n");
   const body=mode==="direct"?["const First:t::P=t::P(q:t::Q(n:N))","const Second:t::P=t::P(q:none)"]:
    ["const C:t::P[]=[t::P(q:t::Q(n:N)),t::P(q:none)]",...(mode==="mapped"?["const M:t::P[]=for p in C {p}"]:[]),"const I:number=0",
     `const First:t::P=${mode==="mapped"?"M":"C"}[${mode==="fixed"?"0":"I"}]`,`const Second:t::P=${mode==="mapped"?"M":"C"}[${mode==="fixed"?"1":"I+1"}]`];
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){",...body,"point R=coordinate(x:First.value,y:Second.value)","export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,41],[67,41]]);
   }
 });
 for(const access of ["self.q.n","self.q?.missing","self.n?.n"] as const)it(`refuse invalid computed self read ${access}`,()=>{
   const raw=["nui 1","record Q(n:number)",`record P(q:Q?,n:number){const value:number=${access} ?? 41}`,"const First:P=P(q:Q(n:23),n:3)","point R=coordinate(x:First.value,y:0)"].join("\n");
   expect(()=>fixtureFromSource(raw,true,true)).toThrow();
 });
 for(const direct of [true,false])it(`saved independent actuals direct=${direct}`,async()=>{
   const types=["nui 1","export record Q(n:number)","export record P(q:Q?)"].join("\n");
   const lib=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){","const C:t::P[]=[t::P(q:t::Q(n:N)),t::P(q:none)]",...(direct?[]:["const First:t::P=C[0]","const Second:t::P=C[1]"]),`point R=coordinate(x:${direct?"C[0]":"First"}.q?.n ?? 0,y:${direct?"C[1]":"Second"}.q?.n ?? 41)`,"export {R}","}"].join("\n");
   const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(N:23)","instance B=lib::Scan(N:67)"].join("\n");
   const graph=await buildRecordImport(source,{"lib.nui":lib,"types.nui":types},undefined,true);expect(graph.errors).toEqual([]);
   const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
   const opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(c.document.elements,opts),await rust.evaluate(c.document.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="R").map(g=>g.kind==="point"?[g.x,g.y]:null)).toEqual([[23,41],[67,41]]);
   }
 });
});

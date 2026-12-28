import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";
describe("#3195 public singleton Record field index",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
 afterAll(()=>rust?.dispose());
 const provider=["nui 1","export record Leaf(nums:number[])","export record Pack(xs:number[],node:Leaf)","export module Factory(N:number){","const Choice:Pack[]=[Pack(xs:[2,3],node:Leaf(nums:[4,5])),Pack(xs:[N,N+1],node:Leaf(nums:[N+2,N+3]))]","const Single:Pack=Pack(xs:[N+4,N+5],node:Leaf(nums:[N+6,N+7]))","export {Choice,Single}","}"].join("\n");
 const pre=["nui 1",'import "./provider.nui" as lib',"const I:number=1","const J:number=0","instance A=lib::Factory(N:7)","instance B=lib::Factory(N:19)","const Ordinary:lib::Pack=lib::Pack(xs:[31,32],node:lib::Leaf(nums:[33,34]))"];
 const extra=["const Alias:lib::Pack[]=A.Choice","const Alias2:lib::Pack[]=Alias"];
 const inputs:[string,number|null][]=[
 ["A.Choice[I].xs[J]",7],["B.Choice[I].xs[J + 1]",20],["A.Choice[J].node.nums[I]",5],["A.Choice[I].node.nums[J + 1]",10],
 ["Alias2[I].node.nums[J]",9],["Ordinary.xs[I]",32],["Ordinary.node.nums[I]",34],
 ["A.Single.xs[I]",12],["A.Single.node.nums[I]",14],["A.Single.xs[1]",12],["A.Single.node.nums[1]",14],["B.Single.xs[I]",24],["B.Single.node.nums[I]",26],
 ["A.Public.xs[I]",12],["B.Public.node.nums[I-1]",25],["A.Public.node.nums[0]",13],
 ["B.Single.xs[J+1]",24],["A.Single.xs[false]",null],["A.Single.node.missing[I]",null],["B.Single.xs[I+10]",null],
 ["A.Choice[true].xs[0]",null],["A.Choice[I].xs[false]",null],["A.Choice[1.5].xs[0]",null],["A.Choice[I].xs[0.2]",null],
 ["A.Choice[I].missing[J]",null],["A.Choice[J+10].xs[I]",null]
 ];
 for(const saved of [true,false]) for(const [expr,expected] of inputs) for(const throughConst of [true,false]) it(expr+" const="+throughConst+" saved="+saved,async()=>{
  const selectedProvider=expr.includes(".Public.")?provider.replace("export {Choice,Single}","export {Choice,Public:Single}"):provider;
  const header=saved?pre:[...selectedProvider.split("\n"),...pre.slice(2).map(line=>line.replaceAll("lib::",""))];
  const raw=[...header,...extra.map(line=>saved?line:line.replaceAll("lib::","")),...(throughConst?[`const Scalar:number=${expr}`]:[]),`point Result=coordinate(x:${throughConst?"Scalar":expr},y:100)`].join("\n");
  const {compiled,errors}=await buildRecordImport(raw,saved?{"provider.nui":selectedProvider}:{},undefined,true);
  if(expected===null&&errors.length){expect(errors.some(e=>e.severity==="error")).toBe(true);return;}
  expect(errors).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid graph");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const p of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   if(expected===null){expect(p.errors.length).toBeGreaterThan(0);expect(p.computedGeometry.some(g=>g.name==="Result")).toBe(false);}
   else {expect(p.errors).toEqual([]);expect(p.computedGeometry.find(g=>g.name==="Result")).toMatchObject({x:expected,y:100});}
  }
 });

 for(const scope of ["root","example","module"] as const)
   for(const bindingName of ["A","B"] as const)for(const inner of ["I","1"])for(const throughConst of [false,true])it(`scalar match binder cannot capture public Record ${scope} ${bindingName} ${inner} const=${throughConst}`,async()=>{
   const provider=["nui 1","export record Pack(xs:number[])","export module Factory(){","const Data:Pack=Pack(xs:[8,9])","export {Public:Data}","}"].join("\n");
   const expression=`match Opt {none=>0 some ${bindingName}=>${bindingName}.Public.xs[${inner}]}`;
   const body=["instance A=lib::Factory()","instance B=lib::Factory()","const Opt:number?=3","const I:number=1",
    ...(throughConst?[`const V:number=${expression}`]:[]),`point Result=coordinate(x:${throughConst?"V":expression},y:100)`];
   const root=["nui 1",'import "./provider.nui" as lib',...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance M=Pattern()"]:[])])].join("\n");
   const graph=await buildRecordImport(root,{"provider.nui":provider},undefined,true);
   expect(graph.errors.some(error=>error.severity==="error")).toBe(true);
 });

  for (const consumer of ["example","module","saved"] as const)
    for (const [expression, expected] of [
      ["A.Single.xs[I]",12], ["B.Single.node.nums[1]",26],
      ["A.Public.node.nums[I]",14], ["B.Public.xs[1]",24],
    ] as const)
      for (const throughConst of [false,true])
        it(`scoped consumer ${consumer} ${expression} const=${throughConst}`,async()=>{
          const selectedProvider=expression.includes(".Public.")
            ?provider.replace("export {Choice,Single}","export {Choice,Public:Single}"):provider;
          const body=["const I:number=1","instance A=lib::Factory(N:7)","instance B=lib::Factory(N:19)",
            ...(throughConst?[`const Value:number=${expression}`]:[]),
            `point Result=coordinate(x:${throughConst?"Value":expression}+Shift,y:100)`];
          const pattern=["nui 1",'import "./provider.nui" as lib',"export module Consumer(Shift:number){",...body,"}"].join("\n");
          const raw=(consumer==="saved"
            ?["nui 1",'import "./consumer.nui" as c',"instance One=c::Consumer(Shift:0)","instance Two=c::Consumer(Shift:100)"]
            :["nui 1",'import "./provider.nui" as lib',...(consumer==="example"
              ?["example {","const Shift:number=0",...body,"}"]
              :["module Consumer(Shift:number){",...body,"}","instance One=Consumer(Shift:0)","instance Two=Consumer(Shift:100)"])]).join("\n");
          const {compiled,errors}=await buildRecordImport(raw,{"provider.nui":selectedProvider,...(consumer==="saved"?{"consumer.nui":pattern}:{})},undefined,true);
          expect(errors).toEqual([]);
          if(!isLastGoodDslDocument(compiled))throw Error("invalid graph");
          const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
          for(const p of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
            expect(p.errors).toEqual([]);
            expect(p.computedGeometry.filter(g=>g.name==="Result").map(g=>"x" in g?g.x:null).sort((a,b)=>Number(a)-Number(b)))
              .toEqual(consumer==="example"?[expected]:[expected,expected+100]);
          }
        });
  // The shared scalar owner also serves existing optional Record access. Exercise
  // both the previously working const path and the direct drawing expression.
  for (const scope of ["local", "saved", "ordinary"] as const)
    for (const present of [true, false])
      for (const throughConst of [true, false])
        for (const array of [false, true])
          it(`optional Record scalar owner ${scope} present=${present} const=${throughConst} array=${array}`,async()=>{
            const declaration=`record Pack(xs:${array?"number[]":"number"},other:number=5)`;
            const value=present?`Pack(xs:${array?"[7,8]":"7"})`:"none";
            const lib=["nui 1",declaration,"export module Factory(){",`const P:Pack?=${value}`,"export {Public:P}","}"].join("\n");
            const receiver=scope==="ordinary"?"P":"A.Public";
            const access=`${receiver}?.xs${array?"[1]":""} ?? 0`;
            const source=(scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance A=lib::Factory()"]:
              scope==="local"?[lib,"instance A=Factory()"]:["nui 1",declaration,`const P:Pack?=${value}`])
              .concat(throughConst?[`const V:number=${access}`]:[],[`point Result=coordinate(x:${throughConst?"V":access},y:100)`]).join("\n");
            const {compiled,errors}=await buildRecordImport(source,scope==="saved"?{"lib.nui":lib}:{},undefined,true);
            if(array){
              expect(errors.some(error=>error.severity==="error")).toBe(true);
              expect(isLastGoodDslDocument(compiled)).toBe(false);
              return;
            }
            expect(errors).toEqual([]);
            if(!isLastGoodDslDocument(compiled))throw Error("invalid graph");
            const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
            for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
              expect(result.errors).toEqual([]);
              expect(result.computedGeometry.find(g=>g.name==="Result")).toMatchObject({x:present?7:0,y:100});
            }
          });

});

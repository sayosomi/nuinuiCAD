import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource, optionsFor, createRustStdioParityClient} from "./evaluationParitySupport";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
const source=(scope:"root"|"example"|"module",lines:string[])=>["nui 1","record Pack(xs:number[],value:number)",...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3155 Record match constructor lexical frame",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing native binary");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  },120000);
  afterAll(()=>rust?.dispose());
  for(const scope of ["root","example","module"] as const)for(const outer of [false,true])for(const selected of ["7","none"])it(`${scope} outer=${outer} selected=${selected}`,async()=>{
    const f=fixtureFromSource(source(scope,[...(outer?["const N:number=90"]:[]),
      "const Items:Pack[]=[Pack(xs:[2,3],value:3)]",`const K:number?=${selected}`,
      "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true);
    const opts=optionsFor(f);
    for(const ts of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(ts.errors).toEqual([]);
    expect(ts.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:selected==="none"?3:7,y:selected==="none"?3:8});
    }
  });
  for(const scope of ["root","example","module"] as const)it(`unselected constructor stays lazy and nested shadowing is lexical: ${scope}`,async()=>{
    const f=fixtureFromSource(source(scope,[
      "const N:number=90","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const K:number?=7","const J:number?=11",
      "const Choice:Pack[]=match K { none=>[Pack(xs:[1/0,0],value:1/0)] some N=>match J { none=>[Pack(xs:[N,N+1],value:N)] some N=>[Pack(xs:[N,N+1],value:N)] } }",
      "point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true);
    const opts=optionsFor(f);
    for(const ts of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(ts.errors).toEqual([]);
    expect(ts.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:11,y:12});
    }
  });

  it("saved Module constructor captures the per-instance match frame",async()=>{
    const lib=["nui 1","record Pack(xs:number[],value:number)","export module Scan(K:number?){",
      "const N:number=90","const Items:Pack[]=[Pack(xs:[2,3],value:3)]",
      "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])","export {Result}","}"].join("\n");
    const root=["nui 1",'import "./lib.nui" as lib',"instance First=lib::Scan(K:7)","instance Second=lib::Scan(K:11)","instance Third=lib::Scan(K:none)"].join("\n");
    const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("invalid saved source");
    const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[])).toEqual([[7,8],[11,12],[3,3]]);
    }
  });

  for(const scope of ["root","example","module"] as const)it(`wrong type and out-of-arm binding cannot use a same named scalar: ${scope}`,()=>{
    const outside=source(scope,["const K:number?=7","const Items:Pack[]=[Pack(xs:[2,3],value:3)]",
      "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:N,y:0)"]);
    expect(()=>fixtureFromSource(outside,true,true)).toThrow(/未定義|invalid|failed to compile/);
    const wrong=source(scope,["const N:number=90","const K:string?=\"bad\"","const Items:Pack[]=[Pack(xs:[2,3],value:3)]",
      "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:Choice[0].value,y:0)"]);
    expect(()=>fixtureFromSource(wrong,true,true)).toThrow(/型|invalid|failed to compile/);
  });

  it("same-spelled external Record types do not share constructor authority",async()=>{
    const external=["nui 1","export record Pack(xs:number[],value:number)"].join("\n");
    const {errors}=await buildRecordImport(["nui 1",'import "./a.nui" as a','import "./b.nui" as b',
      "const K:number?=7","const Items:a::Pack[]=[a::Pack(xs:[2,3],value:3)]",
      "const Choice:a::Pack[]=match K {none=>Items some N=>[b::Pack(xs:[N,N+1],value:N)]}",
      "point Result=coordinate(x:Choice[0].value,y:0)"].join("\n"),{"a.nui":external,"b.nui":external},undefined,true);
    expect(errors.length).toBeGreaterThan(0);
  });

  for(const scope of ["root","example","module"] as const)for(const shadow of [true,false])it(`collection binder in inline constructor ${scope} shadow=${shadow}`,async()=>{
    const f=fixtureFromSource(source(scope,[...(shadow?["const N:number[]=[90,91]"]:[]),"const K:number[]?=[7,8]","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:N,value:N[0])]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:7,y:8});
    }
  });
  for(const scope of ["root","example","module"] as const)for(const present of [true,false])it(`whole collection alias and length ${scope} present=${present}`,async()=>{
    const f=fixtureFromSource(source(scope,["const N:number[]=[90,91,92]",`const K:number[]?=${present?"[7,8]":"none"}`,"const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:N,value:N.length)]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:present?2:3,y:present?8:3});
    }
  });
  for(const scope of ["root","example","module"] as const)it(`projected collection members and nested scalar shadow ${scope}`,async()=>{
    const f=fixtureFromSource(source(scope,["const N:number[]=[90,91]","const K:number[]?=[7,8]","const J:number?=3","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N[0],N[1]],value:match J {none=>N[0] some N=>N})]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:3,y:8});
    }
  });
  it("saved optional collection field binder retains per-instance values",async()=>{
    const lib=["nui 1","record Pack(xs:number[],value:number)","export module Scan(K:number[]?){","const N:number[]=[90,91]","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:N,value:N[0])]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])","export {Result}","}"].join("\n");
    const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(K:[7,8])","instance B=lib::Scan(K:[11,12])","instance C=lib::Scan(K:none)"].join("\n");
    const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("invalid saved graph");
    const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[])).toEqual([[7,8],[11,12],[3,3]]);
    }
  });
  for(const scope of ["root","example","module"] as const)it(`collection binder rejects scalar use and incompatible element type ${scope}`,()=>{
    const prefix=["const N:number=90","const K:string[]?=[\"bad\"]","const Items:Pack[]=[Pack(xs:[2,3],value:3)]"];
    expect(()=>fixtureFromSource(source(scope,[...prefix,"const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:N,value:N)]}","point Result=coordinate(x:Choice[0].value,y:0)"]),true,true)).toThrow(/failed to compile/);
  });
  for(const scope of ["root","example","module"] as const)it(`scalar shadow must not capture outer collection ${scope}`,()=>{
   expect(()=>fixtureFromSource(source(scope,["const N:number[]=[90,91]","const J:number?=11","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match J {none=>Items some N=>[Pack(xs:[1,2],value:N[0])]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true)).toThrow(/module-collection-index-type/);
  });
  for(const scope of ["root","example","module"] as const)it(`nested collection and scalar binder coexist in projected field ${scope}`,async()=>{
   const f=fixtureFromSource(source(scope,["const K:number[]?=[7,8]","const J:number?=11","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Choice:Pack[]=match K {none=>Items some N=>match J {none=>Items some M=>[Pack(xs:[M,N[1]],value:M+N[0])]}}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]),true,true),opts=optionsFor(f);
   const ts=evaluateElementsReferencePayload(f.elements,opts);
   const native=await rust.evaluate(f.elements,opts);
   for(const payload of [ts,native]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:18,y:8});
   }
  });
  for(const scope of ["root","example","module"] as const)it(`inner scalar shadow blocks indexing and collection length ${scope}`,()=>{
   const prefix=["const K:number[]?=[7,8]","const J:number?=11","const Items:Pack[]=[Pack(xs:[2,3],value:3)]"];
   for(const expression of ["N[0]","N.length"]){
    expect(()=>fixtureFromSource(source(scope,[...prefix,`const Choice:Pack[]=match K {none=>Items some N=>match J {none=>Items some N=>[Pack(xs:[1,2],value:${expression})]}}`,"point Result=coordinate(x:Choice[0].value,y:0)"]),true,true)).toThrow(/failed to compile/);
   }
  });
  for(const scope of ["root","example","module"] as const)for(const field of ["scalar","array"])it(`scalar binder cannot read outer collection length ${scope} ${field}`,()=>{
   const constructor=field==="scalar"?"Pack(xs:[1,2],value:N.length)":"Pack(xs:[1,N.length],value:N)";
   const raw=source(scope,["const N:number[]=[90,90,90]","const J:number?=11","const Items:Pack[]=[Pack(xs:[2,3],value:3)]",`const Choice:Pack[]=match J {none=>Items some N=>[${constructor}]}`,"point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"]);
   expect(()=>fixtureFromSource(raw,true,true)).toThrow(/parity source failed to compile/);
  });
});

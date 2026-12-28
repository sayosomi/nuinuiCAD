import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const wrap = (scope:"root"|"example", statements:readonly string[]) => [
  "nui 1","record R(v:number)",...(scope==="example"?["example {"]:[]),
  "const N:number=0",...statements,...(scope==="example"?["}"]:[])
].join("\n");
const loop = (mode:"direct"|"alias"|"copy"="direct", seed=0) => [
  `for j in Items carry total:number=${seed} {`,
  ...(mode==="alias"?["const Copy:R=j"]:[]),
  ...(mode==="copy"?["const Value:number=j.v"]:[]),
  `point Follow=coordinate(x:${mode==="alias"?"Copy.v":mode==="copy"?"Value":"j.v"},y:total)`,
  `next total=total+${mode==="alias"?"Copy.v":mode==="copy"?"Value":"j.v"}`,
  "}", "point Final=coordinate(x:total,y:0)"
];
const branch = (condition:boolean) => `const Items:R[]=if(${condition}){[R(v:3+N),R(v:7+N)]}else{[R(v:9+N)]}`;
const samples = [
  { name:"if true direct", statements:[branch(true),...loop()], values:[3,7] },
  { name:"if false member alias", statements:[branch(false),...loop("alias")], values:[9] },
  { name:"ordinary whole-array alias", statements:["const A:R[]=[R(v:3+N),R(v:7+N)]","const Items:R[]=A",...loop("copy")], values:[3,7] },
  { name:"nested whole-array aliases", statements:["const A:R[]=[R(v:3+N),R(v:7+N)]","const Alias:R[]=A","const Items:R[]=Alias",...loop("direct")], values:[3,7] },
  { name:"both branches share an authored array", statements:["const A:R[]=[R(v:3+N)]","const Items:R[]=if(false){A}else{A}",...loop("alias")], values:[3] },
  { name:"selected branch aliases and whole-array alias", statements:["const A:R[]=[R(v:3+N),R(v:7+N)]","const B:R[]=[R(v:9+N)]","const Selected:R[]=if(false){A}else{B}","const Items:R[]=Selected",...loop()], values:[9] },
  { name:"coalesce selected optional collection", statements:["const Maybe:R[]?=if(true){[R(v:3+N),R(v:7+N)]}","const Items:R[]=Maybe ?? [R(v:9+N)]",...loop()], values:[3,7] },
  { name:"coalesce absent fallback", statements:["const Maybe:R[]?=none","const Items:R[]=Maybe ?? [R(v:9+N)]",...loop()], values:[9] },
  { name:"match captured some", statements:["const Opt:number?=if(true){N+3}","const Items:R[]=match Opt { none=>[R(v:9+N)] some V=>[R(v:V),R(v:V+4)] }",...loop("alias")], values:[3,7] },
  { name:"match none", statements:["const Opt:number?=none","const Items:R[]=match Opt { none=>[R(v:9+N)] some V=>[R(v:V),R(v:V+4)] }",...loop()], values:[9] },
  { name:"unselected poison", statements:["const Items:R[]=if(true){[R(v:3+N)]}else{[R(v:1/0)]}",...loop()], values:[3] },
] as const;
const point = (out:ReturnType<typeof evaluateElementsReferencePayload>, name:string) => out.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[[g.x,g.y]]:[]);
describe("#3331 ordered selected Record array frames",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>,binary:string;
  beforeAll(()=>{
    const b=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof b!=="string")throw Error("missing immutable Rust evaluator");
    binary=b;rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:b});
  });
  afterAll(()=>rust?.dispose());
  const inputs=(scope:"root"|"example",statements:readonly string[])=>{
    const f=fixtureFromSource(wrap(scope,statements),true,true),options=optionsFor(f);
    return {f,options,prepared:prepareRustEvaluation(f.elements,options)};
  };
  for(const scope of ["root","example"] as const){
    for(const sample of samples)it(`${scope}: ${sample.name}`,async()=>{
      const {f,options,prepared}=inputs(scope,sample.statements);
      expect(prepared.rustEligible).toBe(true);
      const owner=f.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="Items");
      if(owner?.type!=="forGroup")throw Error("missing source owner");
      expect(owner.recordIterationFrame?.typeIdentity).toBeTruthy();
      expect(owner.iterationRecordProjection?.typeIdentity).toBe(owner.recordIterationFrame?.typeIdentity);
      expect(options.bindingVersions?.recordIterationSourceAuthority?.some(a=>a.ownerElementId===owner.id&&a.sourceValueId===owner.iterationSourceValueId)).toBe(true);
      let total=0;const expected=sample.values.map(v=>{const row=[v,total];total+=v;return row;});
      for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
        expect(result.errors).toEqual([]);expect(point(result,"Follow")).toEqual(expected);expect(point(result,"Final")).toEqual([[total,0]]);
      }
    });
    it(`${scope}: empty selected branch preserves incoming seed`,async()=>{
      const {f,options,prepared}=inputs(scope,["const Items:R[]=if(false){[R(v:1/0)]}else{[]}",...loop("direct",5)]);
      for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
        expect(result.errors).toEqual([]);expect(point(result,"Follow")).toEqual([]);expect(point(result,"Final")).toEqual([[5,0]]);
      }
    });
    it(`${scope}: selected poisoned field is an error, not another selected member`,async()=>{
      const {f,options,prepared}=inputs(scope,["const Items:R[]=if(true){[R(v:1/0)]}else{[R(v:9)]}",...loop()]);
      for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
        expect(result.errors.length).toBeGreaterThan(0);expect(point(result,"Follow")).toEqual([]);expect(point(result,"Final")).toEqual([]);
      }
    });
  }
  for (const scope of ["root","example"] as const) {
    for (const selected of ["literal","true","false"] as const) it(`${scope}: whole Record alias preserves the full nested nominal field path (${selected})`,async()=>{
      const first="[Outer(inner:Inner(v:3),other:Inner(v:100)),Outer(inner:Inner(v:7),other:Inner(v:200))]";
      const other="[Outer(inner:Inner(v:9),other:Inner(v:400))]";
      const statements=[`const Items:Outer[]=${selected==="literal"?first:`if(${selected}){${first}}else{${other}}`}`,
        "for j in Items carry total:number=0 {","const Copy:Outer=j",
        "point Follow=coordinate(x:Copy.inner.v,y:total+Copy.other.v)",
        "next total=total+Copy.inner.v","}","point Final=coordinate(x:total,y:0)"];
      const source=["nui 1","record Inner(v:number)","record Outer(inner:Inner,other:Inner)",
        ...(scope==="example"?["example {"]:[]),...statements,...(scope==="example"?["}"]:[])].join("\n");
      const f=fixtureFromSource(source,true,true),options=optionsFor(f),prepared=prepareRustEvaluation(f.elements,options);
      expect(prepared.rustEligible).toBe(true);
      for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
        expect(result.errors).toEqual([]);
        expect(point(result,"Follow")).toEqual(selected==="false"?[[9,400]]:[[3,100],[7,203]]);
        expect(point(result,"Final")).toEqual([[selected==="false"?9:10,0]]);
      }
    });
  }
  it("a qualified namespace alias and an Example consumer retain the file-root source",async()=>{
    const source=["nui 1","record R(v:number)","namespace Data {",
      "const A:R[]=[R(v:3),R(v:7)]","const Items:R[]=A","}","example {",
      ...loop().map(line=>line.replace("for j in Items","for j in Data::Items")),"}"].join("\n");
    const f=fixtureFromSource(source,true,true),options=optionsFor(f),prepared=prepareRustEvaluation(f.elements,options);
    expect(prepared.rustEligible).toBe(true);
    for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(point(result,"Follow")).toEqual([[3,0],[7,3]]);expect(point(result,"Final")).toEqual([[10,0]]);
    }
  });
  it("selected required Record uses its typed number, boolean, string and choice fields",async()=>{
    const source=["nui 1","record Mixed(v:number,flag:boolean,label:string,mode:choice(first,second))",
      'const Items:Mixed[]=if(true){[Mixed(v:3,flag:true,label:"first",mode:@first),Mixed(v:7,flag:false,label:"second",mode:@second)]}else{[]}',
      "for j in Items carry total:number=0 {",
      'point Follow=coordinate(x:if(j.flag){j.v}else{j.v+1},y:if(j.label=="first"){total}else{total+10})',
      'next total=total+match j.mode { @first=>j.v @second=>j.v+1 }',
      "}","point Final=coordinate(x:total,y:0)"].join("\n");
    const f=fixtureFromSource(source,true,true),options=optionsFor(f),prepared=prepareRustEvaluation(f.elements,options);
    expect(prepared.rustEligible).toBe(true);
    for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors).toEqual([]);expect(point(result,"Follow")).toEqual([[3,0],[8,13]]);expect(point(result,"Final")).toEqual([[11,0]]);
    }
  });
  it("a wrong nominal Record in the unselected branch cannot be admitted",()=>{
    expect(()=>fixtureFromSource(wrap("root",[
      "record Other(v:number)", "const Items:R[]=if(true){[R(v:3)]}else{[Other(v:9)]}", ...loop()
    ]),true,true)).toThrow();
  });
  it("static aliased source still requires its canonical member receipt and authority",async()=>{
    const {prepared}=inputs("root",["const A:R[]=[R(v:3+N),R(v:7+N)]","const Items:R[]=A",...loop()]);
    const native=new RustEvaluationProcess(binary,{scheduleReceipt:true});
    try{
      expect((await native.requestWithWireReceipt(prepared.input,{})).payload.errors).toEqual([]);
      const input=structuredClone(prepared.input), owner=input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="Items");
      if(owner?.type!=="forGroup"||!owner.recordIterationFrame||owner.recordIterationFrame.selectedLeaves)throw Error("missing static alias frame");
      owner.recordIterationFrame.memberValueIds=[...owner.recordIterationFrame.memberValueIds].reverse();
      await expect(native.requestWithWireReceipt(input,{})).rejects.toThrow(/Record iteration frame|binding-version|binding-versions|payload-invalid/);
    }finally{native.dispose();}
  });
  it("ordered selected source owner cannot be forged",async()=>{
    const {prepared}=inputs("root",[branch(true),...loop()]);
    const native=new RustEvaluationProcess(binary,{scheduleReceipt:true});
    try{
      expect((await native.requestWithWireReceipt(prepared.input,{})).payload.errors).toEqual([]);
      const alter=async(change:(input:typeof prepared.input)=>void)=>{
        const input=structuredClone(prepared.input);change(input);
        await expect(native.requestWithWireReceipt(input,{})).rejects.toThrow(/Record iteration frame|binding-version|binding-versions|payload-invalid/);
      };
      const owner=(input:typeof prepared.input)=>{
        const e=input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="Items");
        if(e?.type!=="forGroup"||!e.recordIterationFrame?.selectedLeaves)throw Error("missing ordered selected proof");
        return e;
      };
      await alter(input=>{delete owner(input).recordIterationFrame;input.bindingVersions!.recordIterationSourceAuthority=[];});
      await alter(input=>{const frame=owner(input).recordIterationFrame!;frame.selectedLeaves=frame.selectedLeaves!.map(leaf=>({...leaf,literalOrdinal:leaf.literalOrdinal+1}));});
      await alter(input=>{owner(input).recordIterationFrame!.typeIdentity="foreign";});
      await alter(input=>{input.bindingVersions!.recordIterationSourceAuthority![0]!.memberSources=[];});
    }finally{native.dispose();}
  });
});

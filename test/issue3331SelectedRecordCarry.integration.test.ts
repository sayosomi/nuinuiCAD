import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { buildRecordImport } from "./issue1439Support";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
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

describe("#3397 required static Record array aliases", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>, binary: string;
  beforeAll(() => {
    const supplied = inject("rustStdioParityBinaryPath");
    if (typeof supplied !== "string" || !supplied) throw Error("missing immutable Rust evaluator");
    binary = supplied;
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust.dispose());
  const header = ["nui 1", "record Field(v:number)", "record R(left:Field,right:Field)"];
  const body = (mode: "literal" | "alias" | "chain" | "selected" | "empty", carry: boolean) => [
    `const A:R[]=${mode === "empty" ? "[]" : "[R(left:Field(v:N+3),right:Field(v:100)),R(left:Field(v:N+7),right:Field(v:200))]"}`,
    ...(mode === "literal" ? [] : [mode === "selected" ? "const B:R[]=if(false){[R(left:Field(v:1/0),right:Field(v:9))]}else{A}" : "const B:R[]=A"]),
    ...(mode === "chain" ? ["const C:R[]=B"] : []),
    `for j in ${mode === "literal" ? "A" : mode === "chain" ? "C" : "B"}${carry?" carry sum:number=0":""} {`,
    "const Copy:R=j",
    `point Read=coordinate(x:Copy.left.v,y:Copy.right.v${carry?"+sum":""})`,
    ...(carry?["next sum=sum+Copy.left.v"]:[]),
    "}",
    ...(carry?["point Final=coordinate(x:sum,y:0)"]:[])
  ];
  const verify = async (
    elements: ReturnType<typeof fixtureFromSource>["elements"], opts: ReturnType<typeof optionsFor>,
    values: readonly number[], mode: "literal" | "alias" | "chain" | "selected" | "empty", carry: boolean
  ) => {
    const prepared = prepareRustEvaluation(elements, opts);
    expect(prepared.rustEligible).toBe(true);
    const loops = elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(values.length);
    const frames = loops.map(owner => {
      const frame = owner.recordIterationFrame;
      expect(frame).toBeDefined();
      if (!frame) throw Error("missing actual Record frame");
      expect(frame.sourceValueId).toBe(owner.iterationSourceValueId);
      expect(frame.typeIdentity).toBe(owner.iterationElementValueType?.kind === "record" ? owner.iterationElementValueType.identity : null);
      if (mode === "selected") expect(frame.selectedLeaves?.length).toBeGreaterThan(0);
      else {
        expect(frame.selectedLeaves).toBeUndefined();
        expect(frame.literalValueId).toBeDefined();
        if (mode !== "literal") expect(frame.literalValueId).not.toBe(frame.sourceValueId);
        const source = opts.scalarProgram?.collectionValues?.find(row => row.valueId === frame.literalValueId);
        if (source?.kind !== "literal") throw Error("missing canonical literal roster");
        expect(source.members.map(member => member.kind === "recordReference" ? member.targetValueId : null))
          .toEqual(frame.memberValueIds);
        expect(frame.memberOrigins).toEqual(mode === "empty" ? [] : ["inline","inline"]);
      }
      const authority = prepared.input.bindingVersions?.recordIterationSourceAuthority?.find(a => a.ownerElementId === owner.id);
      expect(authority).toMatchObject({ sourceValueId: frame.sourceValueId, typeIdentity:frame.typeIdentity,
        memberValueIds:frame.memberValueIds, memberOrigins:frame.memberOrigins });
      return frame;
    });
    expect(new Set(frames.map(frame => frame.sourceValueId)).size).toBe(frames.length);
    for (const result of [evaluateElementsReferencePayload(elements, opts), await rust.evaluateInput(prepared.input)]) {
      expect(result.errors).toEqual([]);
      const expected = mode === "empty" ? [] : values.flatMap(n => [[n+3,100],[n+7,200+(carry?n+3:0)]]);
      expect(point(result,"Read")).toEqual(expected);
      expect(point(result,"Final")).toEqual(carry ? values.map(n => [mode === "empty" ? 0 : 2*n+10,0]) : []);
    }
    return prepared;
  };
  for (const scope of ["root", "example", "local", "saved"] as const) {
    for (const mode of ["literal","alias","chain","empty"] as const) for (const carry of [false,true]) {
      it(`${scope}: ${mode} carry=${carry} uses actual full nominal Record fields`, async () => {
        if (scope === "saved") {
          const definition = [...header,"export module M(N:number){",...body(mode,carry),"}"].join("\n");
          const {compiled,errors}=await buildRecordImport([
            "nui 1",'import "./a.nui" as a','import "./b.nui" as b',
            "instance One=a::M(N:0)","instance Two=b::M(N:100)"
          ].join("\n"),{"a.nui":definition,"b.nui":definition},undefined,true);
          expect(errors).toEqual([]);
          if(!isLastGoodDslDocument(compiled))throw Error("missing saved graph");
          await verify(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}),[0,100],mode,carry);
        } else {
          const statements=scope==="root"?["const N:number=0",...body(mode,carry)]
            :scope==="example"?["example {","const N:number=0",...body(mode,carry),"}"]
            :["module M(N:number){",...body(mode,carry),"}","instance One=M(N:0)","instance Two=M(N:100)"];
          const fixture=fixtureFromSource([...header,...statements].join("\n"),true,true);
          expect(fixture.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
          await verify(fixture.elements,optionsFor(fixture),scope==="local"?[0,100]:[0],mode,carry);
        }
      });
    }
  }
  it("preserves a genuinely selected source, including an unselected invalid expression",async()=>{
    const fixture=fixtureFromSource([...header,"const N:number=0",...body("selected",false)].join("\n"),true,true);
    await verify(fixture.elements,optionsFor(fixture),[0],"selected",false);
  });
  it("takes the exact namespace-owned source, never the same-spelled outer array",async()=>{
    const fixture=fixtureFromSource([
      ...header,"const N:number=0","const A:R[]=[R(left:Field(v:999),right:Field(v:999))]",
      "namespace Data {",...body("chain",false),"}"
    ].join("\n"),true,true);
    await verify(fixture.elements,optionsFor(fixture),[0],"chain",false);
  });
  it("retains same-valued named members, their distinct owners, and duplicate ordinals",async()=>{
    const fixture=fixtureFromSource([
      ...header,"const P:R=R(left:Field(v:3),right:Field(v:7))","const Q:R=R(left:Field(v:3),right:Field(v:7))",
      "const A:R[]=[P,Q,P]","const B:R[]=A","const C:R[]=B",
      "for j in C {","point Read=coordinate(x:j.left.v,y:j.right.v)","}"
    ].join("\n"),true,true);
    const opts=optionsFor(fixture),prepared=prepareRustEvaluation(fixture.elements,opts);
    const owner=fixture.elements.find(element=>element.type==="forGroup");
    if(owner?.type!=="forGroup"||!owner.recordIterationFrame) throw Error("missing static frame");
    const frame=owner.recordIterationFrame;
    expect(frame.selectedLeaves).toBeUndefined();
    expect(frame.memberOrigins).toEqual(["named","named","named"]);
    expect(frame.memberValueIds[0]).toBe(frame.memberValueIds[2]);
    expect(frame.memberValueIds[0]).not.toBe(frame.memberValueIds[1]);
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluateInput(prepared.input)]){
      expect(payload.errors).toEqual([]);
      expect(point(payload,"Read")).toEqual([[3,7],[3,7],[3,7]]);
    }
  });
  it("native rejects a forged generic alias frame source or roster",async()=>{
    const fixture=fixtureFromSource([...header,"const N:number=0",...body("chain",false)].join("\n"),true,true);
    const opts=optionsFor(fixture),prepared=prepareRustEvaluation(fixture.elements,opts);
    const native=new RustEvaluationProcess(binary,{scheduleReceipt:true});
    try{
      expect((await native.requestWithWireReceipt(prepared.input,{})).payload.errors).toEqual([]);
      for(const change of ["roster","source","missing"] as const){
        const input=structuredClone(prepared.input),owner=input.elements.find(element=>element.type==="forGroup");
        if(owner?.type!=="forGroup"||!owner.recordIterationFrame) throw Error("missing static frame");
        if(change==="roster") owner.recordIterationFrame.memberValueIds=[...owner.recordIterationFrame.memberValueIds].reverse();
        else if(change==="source") owner.recordIterationFrame.sourceValueId=owner.recordIterationFrame.literalValueId!;
        else {delete owner.recordIterationFrame;input.bindingVersions!.recordIterationSourceAuthority=[];}
        await expect(native.requestWithWireReceipt(input,{})).rejects.toThrow(/Record iteration frame|binding-version|binding-versions|payload-invalid/);
      }
    }finally{native.dispose();}
  });
  it("rejects implicit optional-array unwrap and missing lexical source",()=>{
    const suffix=["for j in B {","point Read=coordinate(x:j.left.v,y:0)","}"];
    for(const declaration of [
      ["const A:R[]?=none","const B:R[]=A"],
      ["namespace Hidden {","const A:R[]=[]","}","const B:R[]=A"]
    ]) expect(()=>fixtureFromSource([...header,...declaration,...suffix].join("\n"),true,true)).toThrow();
  });
  it("rejects an array alias with a different nominal element type",()=>{
    expect(()=>fixtureFromSource([
      ...header,"record Other(left:Field,right:Field)",
      "const A:Other[]=[Other(left:Field(v:3),right:Field(v:7))]",
      "const B:R[]=A","for j in B {","point Read=coordinate(x:j.left.v,y:0)","}"
    ].join("\n"),true,true)).toThrow("array-assignability-mismatch");
  });
});

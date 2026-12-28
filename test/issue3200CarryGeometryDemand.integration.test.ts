import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3200 immutable geometry dependencies at the expansion boundary",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module","saved"] as const)
  for(const before of [true,false])
   for(const kind of ["carry","alias","binder","conditional"] as const)it(`${scope} ${kind} independent drawing=${before}`,async()=>{
    const body=["const A:point=coordinate(x:23+N,y:41)","const B:point=coordinate(x:31+N,y:47)","const C:point[]=[A,B]",
      ...(before?["point Before=from(source:C[0])"]:[]),
      `for i in range(min:0,max:1,step:1)${kind==="binder"?"":" carry Index:number=0"} {`,
      ...(kind==="alias"||kind==="conditional"?["const Copy:number=Index"]:[]),
      ...(kind==="conditional"?["const L:point[]=[A]","const M:point[]=[B]","const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])"]:[`point Result=from(source:C[${kind==="alias"?"Copy":kind==="carry"?"Index":"i"}])`]),
      ...(kind==="binder"?[]:["next Index=Index+1"]),"}"];
    let elements,opts;
    if(scope==="saved"){
     const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n");
     const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
     const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
     expect(graph.errors).toEqual([]);const c=graph.compiled;
     if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
     elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
    }else{
     const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
     const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
    }
    const expected=scope==="module"||scope==="saved"?[[23,41],[31,47],[123,41],[131,47]]:[[23,41],[31,47]];
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[]),engine).toEqual(expected);
    }
   });
 for(const scope of ["root","example"] as const)
  for(const selected of [false,true])it(`${scope} conditional external const and lazy inline branch selected=${selected}`,async()=>{
   const body=["const A:point=coordinate(x:23,y:41)","const L:point[]=[A]",`for i in range(min:0,max:0,step:1) carry Index:number=${selected?1:0} {`,"const Copy:number=Index","const Choice:point[]=if(Copy==0){L}else{[(1/0,47)]}","point Result=from(source:Choice[0])","next Index=Index+1","}"];
   const f=fixtureFromSource((scope==="root"?["nui 1",...body]:["nui 1","example {",...body,"}"]).join("\n"),true,true);
   const opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name.endsWith("Result"))).toBe(false);}
    else{expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);}
   }
  });
 for(const before of [true,false])for(const selected of [false,true])it(`loop preparation does not introduce a cycle: B before=${before} selected=${selected}`,async()=>{
   const b="const B:point=coordinate(x:Result[0]#x,y:47)";
   const raw=["nui 1","const A:point=coordinate(x:23,y:41)",...(before?[b]:[]),"const L:point[]=[A]","const M:point[]=[B]",
    `for i in range(min:0,max:0,step:1) carry Index:number=${selected?1:0} {`,"const Copy:number=Index","const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])","next Index=Index+1","}",...(!before?[b]:[])].join("\n");
   const f=fixtureFromSource(raw,true,true);const opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name.endsWith("Result"))).toBe(false);}
    else{expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);}
   }
  });

  for (const scope of ["root","example","module"] as const) for (const after of [0,1,2,0.5]) it(`${scope} final scalar carry selects exactly the final member: ${after}`, async () => {
    const body = [
      "const A:point=coordinate(x:23+N,y:41)", "const B:point=coordinate(x:31+N,y:47)",
      "const C:point[]=[A,B]",
      "for i in range(min:0,max:0,step:1) carry Index:number=0 {",
      "const Copy:number=Index", "point Result=from(source:C[Copy])",
      `next Index=${after}`, "}",
      "const FinalIndex:number=Index", "point Final=from(source:C[FinalIndex])"
    ];
    const raw = (scope==="root"?["nui 1","const N:number=0",...body]
      :scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]
      :["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
    const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
    const offsets=scope==="module"?[0,100]:[0];
    for (const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const) {
      const read = (name:string) => payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[[g.x,g.y]]:[]);
      // A failed static Module occurrence is atomically unavailable. Root
      // and Example retain successfully evaluated earlier generated members.
      if (scope!=="module"||after===0||after===1) expect.soft(read("Result"),engine).toEqual(offsets.map(n=>[n+23,41]));
      if (after===0||after===1) {
        expect.soft(payload.errors,engine).toEqual([]);
        expect.soft(read("Final"),engine).toEqual(offsets.map(n=>after===0?[n+23,41]:[n+31,47]));
      } else {
        expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
        expect.soft(read("Final"),engine).toEqual([]);
      }
    }
  });
  it.each([0,1])("calculation-only Module retains actual selected member and leaves unrelated const untouched (%s)",async selected=>{
    const source=[
      "nui 1","module T(good:number,bad:number,unused:number){",
      "const A:point=coordinate(x:good,y:41)","const B:point=coordinate(x:bad,y:47)",
      "const Unrelated:point=coordinate(x:unused,y:99)","const C:point[]=[A,B]",
      `for i in range(min:0,max:0,step:1) carry Index:number=${selected} {`,
      "const Copy:number=Index","point Result=from(source:C[Copy])","next Index=Index","}",
      "const Out:number=Result[0]#x","export {Out}","}",
      "instance I=T(good:23,bad:1/0,unused:1/0)","point Reader=coordinate(x:I.Out,y:0)"
    ].join("\n");
    const compiled=compileFreshCanonicalText(source,true,true).doc;
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw Error("missing compiled graph");
    const elements=compiled.document.elements;
    const id=elements.find(row=>row.name==="I")!.id;
    const opts={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id])};
    for (const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const) {
      const reader=payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Reader");
      if(selected===0) {
        expect.soft(payload.errors,engine).toEqual([]);
        expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
        expect.soft(reader,engine).toMatchObject({x:23,y:0});
      } else {
        expect.soft(reader,engine).toBeUndefined();
        expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
      }
      // The unrelated authored declaration is not a preparation candidate.
      const unrelated=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="unused"&&compiled.typedDependencyGraph!.moduleBindingOwnerById!.get(b.id)===id);
      expect(unrelated).toBeDefined();
      expect.soft(payload.computedScalarBindingVersions?.some(entry=>entry.bindingId===unrelated!.id)??false,engine).toBe(false);
    }
  });
  it("ordinary frame preparation and sparse member demand coexist in one evaluation", async () => {
    const source = [
      "nui 1","module T(N:number){",
      "const A:point=coordinate(x:23+N,y:41)","const B:point=coordinate(x:31+N,y:47)","const C:point[]=[A,B]",
      "for i in range(min:0,max:0,step:1) carry Index:number=0{","const Copy:number=Index","point Result=from(source:C[Copy])","next Index=1","}",
      "const FinalIndex:number=Index","point Final=from(source:C[FinalIndex])","}",
      "instance One=T(N:0)","instance Two=T(N:100)",
      "module S(good:number,bad:number){",
      "const A:point=coordinate(x:good,y:0)","const B:point=coordinate(x:bad,y:0)","const C:point[]=[A,B]",
      "for i in range(min:0,max:0,step:1) carry Index:number=0{","const Copy:number=Index","point Selected=from(source:C[Copy])","next Index=Index","}",
      "const Out:number=Selected[0]#x","export {Out}","}",
      "instance I=S(good:13,bad:1/0)","point Reader=coordinate(x:I.Out,y:0)"
    ].join("\n");
    const f=fixtureFromSource(source,true,true),id=f.elements.find(e=>e.name==="I")!.id;
    const opts={...optionsFor(f),calculationOnlyModuleIds:new Set([id])};
    for (const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const) {
      expect.soft(payload.errors,engine).toEqual([]);
      expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
      const read=(name:string)=>payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[[g.x,g.y]]:[]);
      expect.soft(read("Result"),engine).toEqual([[23,41],[123,41]]);
      expect.soft(read("Final"),engine).toEqual([[31,47],[131,47]]);
      expect.soft(read("Reader"),engine).toEqual([[13,0]]);
    }
  });

  for (const location of ["local","saved"] as const) for(const selectedPoison of [false,true]) it(`nested sparse ${location} concrete calls, selected poison=${selectedPoison}`,async()=>{
    const body=["module S(left:number,right:number,ordinal:number){",
      "const A:point=coordinate(x:left,y:41)","const B:point=coordinate(x:right,y:47)","const C:point[]=[A,B]",
      "for i in range(min:0,max:0,step:1) carry Index:number=ordinal{","const Copy:number=Index",
      "point Result=from(source:C[Copy])","next Index=Index","}","const Out:number=Result[0]#x","export {Out}","}"];
    const callee=location==="saved"?"lib::S":"S";
    const source=["nui 1",...(location==="saved"?['import "./lib.nui" as lib']:body),
      "module Outer(left:number,right:number,ordinal:number){",`instance Inner=${callee}(left:left,right:right,ordinal:ordinal)`,
      "const Alias:number=Inner.Out","export {Alias}","}",
      "module Top(left:number,right:number,ordinal:number){","instance Child=Outer(left:left,right:right,ordinal:ordinal)",
      "const Through:number=Child.Alias","export {Through}","}",
      "instance First=Outer(left:23,right:1/0,ordinal:0)",
      `instance Second=Top(left:1/0,right:${selectedPoison?"1/0":"67"},ordinal:1)`,
      `instance Ordinary=${callee}(left:101,right:102,ordinal:0)`,
      "point ReaderA=coordinate(x:First.Alias,y:0)","point ReaderB=coordinate(x:Second.Through,y:0)"].join("\n");
    const compiled=location==="saved"?(await buildRecordImport(source,{"lib.nui":["nui 1","export "+body[0],...body.slice(1)].join("\n")},undefined,true)).compiled
      :compileFreshCanonicalText(source,true,true).doc;
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("missing nested scope");
    const elements=compiled.document.elements;
    const first=elements.find(e=>e.name==="First")!.id,second=elements.find(e=>e.name==="Second")!.id;
    const ordinary=elements.find(e=>e.name==="Ordinary")!.id;
    const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const paths=(id:string)=>snapshots.find(snapshot=>snapshot.instanceId===id)!.instancePath;
    const opts={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([first,second])};
    const templates=elements.filter(e=>e.name==="Result");
    expect(templates).toHaveLength(3);
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
      const point=(name:string)=>payload.computedGeometry.find(g=>g.kind==="point"&&g.name===name);
      expect.soft(point("ReaderA"),engine).toMatchObject({x:23,y:0});
      if(selectedPoison){expect.soft(point("ReaderB"),engine).toBeUndefined();expect.soft(payload.errors.length,engine).toBeGreaterThan(0);}
      else{expect.soft(point("ReaderB"),engine).toMatchObject({x:67,y:0});expect.soft(payload.errors,engine).toEqual([]);expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);}
      for(const [id,expected] of [[first,[23,41]],[second,selectedPoison?null:[67,47]],[ordinary,[101,41]]] as const){
        const snapshot=snapshots.find(s=>s.instanceId===id)!;
        const template=templates.find(t=>snapshot.descendantIds.includes(t.id))!;
        const rows=payload.forGroupGeneratedRows?.filter(row=>row.templateElementId===template.id)??[];
        const actual=rows.flatMap(row=>{
          const g=payload.computedGeometry.find(v=>v.elementId===row.generatedElementId);
          if(g?.kind!=="point")return [];
          expect.soft(row.occurrencePath.map(step=>step.iterationIndex),engine).toEqual([0]);
          expect.soft(payload.calculationOnlyElementIds?.includes(g.elementId)??false,engine).toBe(id!==ordinary);
          return [[g.x,g.y]];
        });
        expect.soft(actual,engine).toEqual(expected?[expected]:[]);
        const values=(payload.computedGeometryValues??[]).filter(value=>paths(id).every((part,i)=>value.occurrence.instancePath[i]===part))
          .flatMap(value=>value.value.kind==="point"?[[value.value.x,value.value.y]]:[]);
        expect.soft(values,engine).toEqual(id===ordinary?[[101,41],[102,47]]:expected?[expected]:[]);
      }
      const ownedPoisonBindings=compiled.bindingAnalysis!.catalog.bindings.filter(b=>(b.name==="right"||b.name==="left")&&
        (payload.computedScalarBindingVersions??[]).some(v=>v.bindingId===b.id&&v.evaluation.status!=="ok"));
      if(!selectedPoison)expect.soft(ownedPoisonBindings,engine).toEqual([]);
    }
  });

  for(const location of ["local","saved"] as const)for(const selected of [0,1])it(`nested sparse ${location} selected cycle=${selected===1}`,async()=>{
    const body=["module S(good:number){","const A:point=coordinate(x:good,y:41)",
      "const B:point=coordinate(x:Result[0]#x,y:47)","const L:point[]=[A]","const M:point[]=[B]",
      `for i in range(min:0,max:0,step:1) carry Index:number=${selected}{`,"const Copy:number=Index",
      "const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])","next Index=Index","}",
      "const Out:number=Result[0]#x","export {Out}","}"];
    const callee=location==="saved"?"lib::S":"S";
    const source=["nui 1",...(location==="saved"?['import "./lib.nui" as lib']:body),
      "module Outer(good:number){",`instance Inner=${callee}(good:good)`,"const Alias:number=Inner.Out","export {Alias}","}",
      "instance I=Outer(good:23)","point Reader=coordinate(x:I.Alias,y:0)"].join("\n");
    const compiled=location==="saved"?(await buildRecordImport(source,{"lib.nui":["nui 1","export "+body[0],...body.slice(1)].join("\n")},undefined,true)).compiled
      :compileFreshCanonicalText(source,true,true).doc;
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("missing nested cycle scope");
    const elements=compiled.document.elements,id=elements.find(e=>e.name==="I")!.id;
    const opts={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id])};
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
      const result=payload.computedGeometry.find(g=>g.name.endsWith("Result"));
      const reader=payload.computedGeometry.find(g=>g.name==="Reader");
      if(selected===0){
        expect.soft(payload.errors,engine).toEqual([]);
        expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
        expect.soft(result,engine).toMatchObject({x:23,y:41});
        expect.soft(reader,engine).toMatchObject({x:23,y:0});
      }else{
        expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
        expect.soft(result,engine).toBeUndefined();
        expect.soft(reader,engine).toBeUndefined();
      }
    }
  });

});

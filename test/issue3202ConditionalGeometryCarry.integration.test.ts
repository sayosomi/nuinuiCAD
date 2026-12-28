import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {conditionalCarrySourceCases} from "./conditionalCarrySourceCases";

describe("#3202 shared conditional geometry collection carry producer",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module","saved"] as const)
  for(const alias of [false,true])
   for(const kind of ["if","match","coalesce"] as const)
    for(const count of [0,1,2])
    for(const drawable of [true,false])it(`${scope} ${kind} count=${count} alias=${alias} drawable=${drawable}`,async()=>{
     const point=(name:string,x:number,y:number)=>`${drawable?"point "+name:"const "+name+":point"}=coordinate(x:${x}+N,y:${y})`;
     const select=kind==="if"?"if(i==0){M}else{L}":kind==="match"?"match side { @left => M @right => L }":"Maybe ?? L";
     const body=[point("A",23,41),point("B",31,47),"const L:point[]=[A]","const M:point[]=[B]",...(kind==="match"?[`const Sides:choice(left,right)[]=${count===0?"[]":count===1?"[@left]":"[@left,@right]"}`,"for side in Sides carry Q:point[]=L {"]:count===0?["const Indices:number[]=[]","for i in Indices carry Q:point[]=L {"]:[`for i in range(min:0,max:${count-1},step:1) carry Q:point[]=L {`]),
      "point Incoming=from(source:Q[0])",...(kind==="coalesce"?["const Maybe:point[]?=if(i==0){M}"]:[]),...(alias?[`const Choice:point[]=${select}`]:[]),"next Q="+(alias?"Choice":select),"}","const K:number=0","point Result=from(source:Q[K])"];
     let elements,opts;
     if(scope==="saved"){
      const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n"),root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
      const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
     }else{
      const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
      const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
     }
     const two=scope==="module"||scope==="saved",x=count===1?31:23,y=count===1?47:41;
     for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual(two?[[x,y],[x+100,y]]:[[x,y]]);
      const incoming=count===0?[]:count===1?[[23,41]]:[[23,41],[31,47]];
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Incoming")?[[g.x,g.y]]:[])).toEqual(two?[...incoming,...incoming.map(([a,b])=>[a!+100,b])]:incoming);
     }
    });
 for(const scope of ["root","example","module","saved"] as const)for(const index of ["0","1","0.5"])it(`${scope} initializer and negative index ${index}`,async()=>{
  const body=["const A:point=coordinate(x:23+N,y:41)","const B:point=coordinate(x:31+N,y:47)","const L:point[]=[A]","const M:point[]=[B]","const Indices:number[]=[]","const Initial:point[]=if(N==0){L}else{M}","for i in Indices carry Q:point[]=Initial {","next Q=if(i==0){M}else{L}","}",`const K:number=${index}`,"point Result=from(source:Q[K])"];
  let elements,opts;
  if(scope==="saved"){
   const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n"),root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
   const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
  }else{
   const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
  }
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   const points=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[]);
   if(index==="0"){expect(payload.errors).toEqual([]);expect(points).toEqual(scope==="module"||scope==="saved"?[[23,41],[131,47]]:[[23,41]]);}
   else{expect(points).toEqual([]);expect(payload.errors.length).toBeGreaterThan(0);}
  }
 });
 for(const scope of ["root","example","module","saved","const"] as const)for(const kind of ["inline-lazy","inline-poison","selected-member","match-binder"] as const)it(`${scope} ${kind} owns exact anonymous coordinate`,async()=>{
  const body=["const L:point[]=[(3+N,4)]",`for i in range(min:0,max:${kind==="match-binder"?1:0},step:1) carry Q:point[]=L {`,
   ...(kind==="match-binder"?["const K:number?=if(i==0){9}","next Q=match K {none=>Q some Bound=>[(N+Bound,8)]}"]:[
    kind==="selected-member"?"next Q=if(i==0){[(7+N,8),(1/0,9)]}else{L}":`next Q=if(i==${kind==="inline-poison"?1:0}){[(7+N,8)]}else{[(1/0,9)]}`]),"}","point Result=from(source:Q[0])"];
  let elements,opts;
  if(scope==="saved"){
   const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n"),root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
   const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
  }else{
   const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:scope==="const"?["nui 1","module T(N:number){",...body,"export {Result}","}","const instance One=T(N:0)","const instance Two=T(N:100)","point ReadOne=from(source:One.Result)","point ReadTwo=from(source:Two.Result)"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
  }
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   const points=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[]);
   if(kind==="inline-poison"){expect(points).toEqual([]);expect(payload.errors.length).toBeGreaterThan(0);}
   else{const x=kind==="match-binder"?9:7;expect(payload.errors).toEqual([]);expect(points).toEqual(scope==="root"||scope==="example"?[[x,8]]:[[x,8],[x+100,8]]);if(scope==="const")expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&/^Read/.test(g.name)?[[g.x,g.y]]:[])).toEqual([[x,8],[x+100,8]]);}
  }
 });
 for(const scope of ["root","example","module","saved"] as const)it(`${scope} conditional initializer alias and direct next own distinct immutable phase identities`,async()=>{
  const body=[
   "const L:point[]=[(23+N,41)]","const M:point[]=[(31+N,47)]",
   "const InitialFirst:point[]=if(true){L}else{M}","const InitialSecond:point[]=if(false){L}else{M}",
   "for i in range(min:0,max:1,step:1) carry First:point[]=InitialFirst carry Second:point[]=InitialSecond {",
   "const K:number=0","point BeforeFirst=from(source:First[K])","point BeforeSecond=from(source:Second[K])",
   "next First=if(i==0){[(11+N+i,12)]}else{Second}",
   "next Second=if(i==0){[(21+N+i,22)]}else{First}","}",
   "const FinalIndex:number=0","point FinalFirst=from(source:First[FinalIndex])","point FinalSecond=from(source:Second[FinalIndex])"
  ];
  let elements,opts;
  if(scope==="saved"){
   const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n"),root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
   const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
  }else{
   const source=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
   const f=fixtureFromSource(source,true,true);elements=f.elements;opts=optionsFor(f);
  }
  const plans=[...opts.bindingVersions?.immutableForGroups?.values()??[]].filter(p=>p.geometryCollectionCarries?.length);
  const two=scope==="module"||scope==="saved";
  expect(plans).toHaveLength(two?2:1);
  const phaseIds=new Set<string>();
  for(const plan of plans){
   expect(plan.geometryCollectionCarries).toHaveLength(2);
   for(const carry of plan.geometryCollectionCarries!){
    for(const [phase,source] of [["initializer",carry.initializer],["next",carry.next]] as const){
     expect(source.kind).toBe("value");
     if(source.kind!=="value")throw Error("missing phase-backed collection source");
     expect(phaseIds.has(source.valueId)).toBe(false);
     phaseIds.add(source.valueId);
     expect(opts.geometryCollectionNodesByValueId?.get(source.valueId)?.kind,`${phase} actual collection producer`).toBe("if");
    }
   }
  }
  const expected=(pts:readonly (readonly [number,number])[])=>two?[...pts,...pts.map(([x,y])=>[x+100,y])]:pts;
  for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
   const read=(name:string)=>payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[[g.x,g.y]]:[]);
   expect.soft(payload.errors,engine).toEqual([]);
   expect.soft(read("BeforeFirst"),engine).toEqual(expected([[23,41],[11,12]]));
   expect.soft(read("BeforeSecond"),engine).toEqual(expected([[31,47],[21,22]]));
   expect.soft(read("FinalFirst"),engine).toEqual(expected([[21,22]]));
   expect.soft(read("FinalSecond"),engine).toEqual(expected([[11,12]]));
  }
 });

 for(const scope of ["root","example","module","saved"] as const)for(const negative of [false,true])it(`${scope} selected empty next is a real zero-member snapshot (read=${negative})`,async()=>{
  const body=["const L:point[]=[(3+N,4)]","for i in range(min:0,max:0,step:1) carry Q:point[]=L {",
   "next Q=if(i==0){[]}else{L}","}","point Size=coordinate(x:Q.length,y:0)",...(negative?["const K:number=0","point Result=from(source:Q[K])"]:[])];
  let elements,opts;
  if(scope==="saved"){
   const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n"),root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
   const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(graph.errors).toEqual([]);const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
  }else{
   const source=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
   const f=fixtureFromSource(source,true,true);elements=f.elements;opts=optionsFor(f);
  }
  const two=scope==="module"||scope==="saved";
  for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
   const size=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Size"?[[g.x,g.y]]:[]);
   if(negative){
    expect.soft(payload.errors,engine).toHaveLength(two?2:1);
    expect.soft(payload.errors.every(e=>e.message.includes("evaluation-collection-index-invalid")),engine).toBe(true);
    expect.soft(payload.computedGeometry.some(g=>g.name==="Result"),engine).toBe(false);
    if(!two)expect.soft(size,engine).toEqual([[0,0]]);
   }else{
    expect.soft(payload.errors,engine).toEqual([]);
    expect.soft(size,engine).toEqual(two?[[0,0],[0,0]]:[[0,0]]);
   }
  }
 });
 for(const scope of ["root","example","module"] as const)for(const branch of ["Wrong","Missing"] as const)it(`${scope} invalid inactive next branch ${branch} is not a valid typed producer`,()=>{
  const body=["point A=coordinate(x:0,y:0)","line B=segment(start:(0,0),end:(1,1))","const L:point[]=[A]","const Wrong:line[]=[B]",
   "for i in range(min:0,max:0,step:1) carry Q:point[]=L {",`next Q=if(i==0){L}else{${branch}}`,"}","point Result=from(source:Q[0])"];
  const source=(scope==="root"?["nui 1",...body]:scope==="example"?["nui 1","example {",...body,"}"]:["nui 1","module T(){",...body,"}","instance One=T()"]).join("\n");
  const result=compileFreshCanonicalText(source,true,true);
  expect(result.diagnostics.filter(d=>d.severity==="error")).toContainEqual(expect.objectContaining({code:branch==="Wrong"?"geometry-array-assignability-mismatch":"geometry-array-reference-undefined"}));
 });

 for(const scope of ["root","example","module","saved"] as const)for(const form of ["if-direct","if-alias","match-direct","coalesce-direct","conditional-initializer"] as const)it(`#3202 Source phase authority ${scope}/${form}`,async()=>{
   const fixture=conditionalCarrySourceCases(scope,form),source=fixture.source;
   const fresh=compileFreshCanonicalText(source,true,true);
   expect(fresh.diagnostics).toEqual([]);
   const compiled=fresh.doc;
   const index=createDslSemanticOccurrenceIndex(compiled),revision=compiled.spans.sourceMap.sourceRevision;
   const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
   const phases=compiled.sourceCarryCollectionValues??[];
   expect(phases).toHaveLength(2);
   expect(phases.map(phase=>phase.statementId.split(":").at(-1))).toEqual(["initializer","next"]);
   expect(phases[0]!.statementId.slice(0,-":initializer".length)).toBe(phases[1]!.statementId.slice(0,-":next".length));
   const analysis=compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
   for(const phase of phases){
     if(phase.value?.kind==="if"||phase.value?.kind==="match"||phase.value?.kind==="coalesce"){
       expect(analysis?.valuesByStatementId.get(phase.statementId)).toBe(phase);
       expect(analysis?.valuesByStatementIndex.get(phase.statementIndex)).not.toBe(phase);
     }
   }
   const at=({from,to}:{from:number;to:number})=>index.occurrences.filter(row=>row.from===from&&row.to===to);
   const verify=async(text:string)=>{
     const c=scope==="saved"?(await buildRecordImport(fixture.root,{"lib.nui":text},undefined,true)).compiled:compileFreshCanonicalText(text,true,true).doc;
     expect(c.diagnostics).toEqual([]);
     if(!isLastGoodDslDocument(c))throw Error("Missing renamed canonical source");
     const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
     for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
       expect(payload.errors).toEqual([]);
       const coordinates=(name:string)=>payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[[g.x,g.y]]:[]);
       expect(coordinates("Result")).toEqual(fixture.expected);
       expect(coordinates("Incoming")).toEqual(fixture.incoming);
     }
   };
   await verify(source);
   for(const target of fixture.targets){
     const [decl,...refs]=target.ranges;
     const declaration=at(decl!);
     expect(declaration).toHaveLength(1);
     for(const ref of refs){
       expect(at(ref)).toEqual([expect.objectContaining({kind:"reference",identity:declaration[0]!.identity})]);
       expect(queryDslDefinition({...query,position:ref.from+1})?.declarationRange).toEqual(decl);
     }
     expect(queryDslReferences({...query,position:decl!.from+1})?.referenceRanges).toEqual(refs);
     const edits=target.ranges.map(range=>({...range,expectedText:target.name,newText:target.name+"Renamed"}));
     for(const range of target.ranges){
       const plan=planDslRenameEditsResult(query,range.from+1,target.name+"Renamed");
       expect(plan.status).toBe("ok");
       if(plan.status==="ok")expect(plan.plan.edits).toEqual(edits);
     }
     const renamed=[...edits].reverse().reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
     await verify(renamed);
   }
   // A runtime phase must not forge a second declaration at the next LHS.
   const carry=fixture.range("carry Q:point[]","Q"),next=fixture.range("next Q=","Q");
   expect(at(carry)).toHaveLength(1);
   expect(at(next)).toEqual([expect.objectContaining({kind:"reference",identity:at(carry)[0]!.identity})]);
 });

 it("does not extend statement-for header grammar to inline block-valued initializers",()=>{
   const fixture=conditionalCarrySourceCases("root","conditional-initializer");
   const raw=fixture.source.replace("carry Q:point[]=Initial {","carry Q:point[]=if(N==0){Seed}else{Following} {");
   const result=compileFreshCanonicalText(raw,true,true);
   expect(result.status).toBe("fatal");
   expect(result.diagnostics).toContainEqual(expect.objectContaining({code:"trailing-token-after-block"}));
 });

});

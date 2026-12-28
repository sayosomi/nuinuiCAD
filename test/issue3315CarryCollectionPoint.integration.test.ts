import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

type Scope="root"|"example"|"module"|"saved";
type Collection="line"|"path";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>(scope==="root"?["nui 1","const N:number=0",...body]:
 scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
 scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
 ["nui 1","export module T(N:number){",...body,"}"]).join("\n");
const bodyFor=(type:Collection,carry:boolean)=>[
 "line A=segment(start:(N+3,4),end:(N+5,4))",`const Seed:${type}[]=[A]`,
 "line B=segment(start:(N+7,8),end:(N+9,8))",`const Following:${type}[]=[B]`,
 ...(carry?[`for i in range(min:0,max:0,step:1) carry Q:${type}[]=Seed {`,"next Q=Following","}"]:[`const Q:${type}[]=[B]`]),
 "line Result=segment(start:Q[0]#start,end:Q[0]#end)"
];
describe("#3315 carry collection derived point inputs",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected exact native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const compile=async(scope:Scope,body:readonly string[])=>{
   const source=wrap(scope,body);
   const c=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(c.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(c))throw Error("Expected formal document");
   const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   return {c,elements,opts,wire:buildRustEvaluationInput(elements,opts)};
 };
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["line","path"] as const)for(const carry of [false,true])it(`${scope} ${type} ${carry?"carry":"ordinary"} selected endpoints`,async()=>{
   const {c,elements,opts,wire}=await compile(scope,bodyFor(type,carry));
   const resultElements=elements.filter(e=>e.name==="Result"),two=scope==="module"||scope==="saved";
   expect(resultElements).toHaveLength(two?2:1);
   if(carry)for(const result of resultElements)for(const [parameter,pointKey] of [["startPoint","start"],["endPoint","end"]] as const){
     if(two)expect.soft(c.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId.get(result.id)?.get(parameter)).toMatchObject({kind:"collectionIndex",target:{pointKey,elementInterfaceType:type,expectedGeometryKind:"point"}});
     expect.soft(opts.geometryInputTargetsByElementId?.get(result.id)?.get(parameter)).toMatchObject({kind:"collectionIndex",pointKey});
     expect.soft(wire.geometryInputTargets?.find(row=>row.elementId===result.id)?.parameters.find(row=>row.parameterKey===parameter)?.target).toMatchObject({kind:"collectionIndex",pointKey});
   }
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluateInput(wire)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const actual=payload.computedGeometry.filter(g=>g.name==="Result").map(g=>g.kind==="line"?[g.start.x,g.start.y,g.end.x,g.end.y]:[]);
     expect.soft(actual,engine).toEqual(two?[[7,8,9,8],[107,8,109,8]]:[[7,8,9,8]]);
   }
 });
 const read=async(scope:Scope,rows:readonly string[],expected:Record<string,readonly number[][]>)=>{
   const {elements,opts,wire}=await compile(scope,rows);
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluateInput(wire)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     for(const [name,coordinates] of Object.entries(expected)){
       const found=payload.computedGeometry.filter(g=>g.name===name||g.name.endsWith("] "+name)).map(g=>g.kind==="line"?[g.start.x,g.start.y,g.end.x,g.end.y]:g.kind==="point"?[g.x,g.y]:[]);
       expect.soft(found.sort((a,b)=>a[0]!-b[0]!),engine+" "+name).toEqual([...coordinates].sort((a,b)=>a[0]!-b[0]!));
     }
   }
 };
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} dynamic index and incoming/next/final stage aliases`,async()=>{
   const rows=[
     "namespace Left {","line A=segment(start:(N+3,4),end:(N+5,4))",`const Items:${type}[]=[A,A]`,"}",
     "namespace Right {","line B=segment(start:(N+7,8),end:(N+9,8))",
     `const Base:${type}=B`,"move B(from:(0,0),to:(10,20))",`const Shifted:${type}=B`,
     "move B(from:(0,0),to:(100,200))",`const Items:${type}[]=[Base,Shifted]`,"}",
     `for i in range(min:0,max:1,step:1) carry Q:${type}[]=Left::Items {`,
     "line Incoming=segment(start:Q[i]#start,end:Q[i]#end)","next Q=Right::Items","}",
     `const Alias:${type}[]=Q`,"const K:number=1","line Result=segment(start:Alias[K]#start,end:Alias[K]#end)"
   ];
   const ns=scope==="module"||scope==="saved"?[0,100]:[0];
   await read(scope,rows,{Incoming:ns.flatMap(n=>[[n+3,4,n+5,4],[n+17,28,n+19,28]]),Result:ns.map(n=>[n+17,28,n+19,28])});
 });

 // Independently reproduced mapped selections and mixed line/curve stage
 // paths, retaining the selected geometry rather than a current declaration.
 for(const scope of ["root","example","module","saved"] as const) {
   const ns=scope==="module"||scope==="saved"?[0,100]:[0];
   const pair=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))","const Seed:path[]=[A,B]"];
   it(`${scope} mapped incoming and committed path endpoints`,async()=>{
     await read(scope,[...pair,"for i in range(min:0,max:1,step:1) carry Q:path[]=Seed {",
       "const Mapped:path[]=for item in Q { item }","line Incoming=segment(start:Q[i]#start,end:Q[i]#end)",
       "next Q=Mapped","}","const K:number=1","line Result=segment(start:Q[K]#start,end:Q[K]#end)"],
       {Incoming:ns.flatMap(n=>[[n+3,4,n+5,4],[n+7,8,n+9,8]]),Result:ns.map(n=>[n+7,8,n+9,8])});
   });
   it(`${scope} ordinary mapped dynamic endpoint preserves direct consumer`,async()=>{
     await read(scope,[...pair,"const Mapped:path[]=for item in Seed { item }","const K:number=1",
       "line Result=segment(start:Mapped[K]#start,end:Mapped[K]#end)"],{Result:ns.map(n=>[n+7,8,n+9,8])});
   });
   it(`${scope} mixed line and curve array preserves selected captured stage`,async()=>{
     await read(scope,["line A=segment(start:(N+3,4),end:(N+5,4))",
       "curve B=bezier(start:(N+7,8),end:(N+9,9),startAngle:30,startLength:2,endAngle:150,endLength:2)",
       "const Prior:path=B","move B(from:(0,0),to:(10,20))","const Shifted:path=B",
       "move B(from:(0,0),to:(100,200))","const Seed:path[]=[A]","const Next:path[]=[Prior,Shifted]",
       "for i in range(min:0,max:0,step:1) carry Q:path[]=Seed {","next Q=Next","}",
       "const K:number=1","line Result=segment(start:Q[K]#start,end:Q[K]#end)"],
       {Result:ns.map(n=>[n+17,28,n+19,29])});
   });
 }

 for(const scope of ["root","module","saved"] as const)it(`${scope} generated drawable and const geometry member capture`,async()=>{
   const rows=["const Base:line=segment(start:(N+3,4),end:(N+5,4))","const Seed:line[]=[Base]",
     "for i in range(min:0,max:1,step:1) carry Q:line[]=Seed {",
     "line Incoming=segment(start:Q[0]#start,end:Q[0]#end)",
     "line Generated=segment(start:(N+7+i*10,8),end:(N+9+i*10,8))",
     "const Next:line[]=[Generated]","next Q=Next","}",
     "line Result=segment(start:Q[0]#start,end:Q[0]#end)"];
   const ns=scope==="root"?[0]:[0,100];
   await read(scope,rows,{Incoming:ns.flatMap(n=>[[n+3,4,n+5,4],[n+7,8,n+9,8]]),Result:ns.map(n=>[n+17,8,n+19,8])});
 });
 for(const scope of ["root","module","saved"] as const)for(const bad of ["#middle","#noSuchProperty"])it(`${scope} rejects authored invalid property ${bad}`,async()=>{
   const rows=bodyFor("line",true);rows[rows.length-1]=`line Result=segment(start:Q[0]${bad},end:Q[0]#end)`;
   const source=wrap(scope,rows);
   const fresh=compileFreshCanonicalText(source,true,true);
   expect(fresh.diagnostics.some(d=>d.severity==="error")).toBe(true);
   const c=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:fresh.doc;
   if(!isLastGoodDslDocument(c))return;
   const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   expect(elements.some(e=>e.name==="Result")).toBe(false);
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
   }
 });
 for(const scope of ["root","module","saved"] as const)for(const selected of [false,true])it(`${scope} ${selected?"selected":"unselected"} poison slot`,async()=>{
   const rows=bodyFor("line",true);
   rows.splice(3,0,"const Bad:line=segment(start:(1/0,8),end:(9,8))");
   rows[4]="const Following:line[]=[B,Bad]";
   rows[rows.length-1]=`line Result=segment(start:Q[${selected?1:0}]#start,end:Q[${selected?1:0}]#end)`;
   const {elements,opts,wire}=await compile(scope,rows);
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(wire)]){
     if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);}
     else{expect(payload.errors).toEqual([]);expect(payload.geometryValueErrors??[]).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="Result")).toHaveLength(scope==="root"?1:2);}
   }
 });
 for(const scope of ["root","module","saved"] as const)for(const index of ["2","0.5","-1"])it(`${scope} rejects index ${index}`,async()=>{
   const rows=bodyFor("path",true);rows[rows.length-1]=`line Result=segment(start:Q[${index}]#start,end:Q[${index}]#end)`;
   const {elements,opts,wire}=await compile(scope,rows);
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(wire)]){
     expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
   }
 });
 for(const scope of ["root","example","module","saved"] as const)it(`${scope} scalar geometry carry endpoint control`,async()=>{
   const rows=["line A=segment(start:(N+3,4),end:(N+5,4))","line B=segment(start:(N+7,8),end:(N+9,8))",
     "for i in range(min:0,max:0,step:1) carry Q:line=A {","next Q=B","}","line Result=segment(start:Q#start,end:Q#end)"];
   await read(scope,rows,{Result:(scope==="module"||scope==="saved"?[0,100]:[0]).map(n=>[n+7,8,n+9,8])});
 });
 for(const scope of ["root","example","module","saved"] as const)it(`${scope} exact Source identity and rename at both endpoints`,async()=>{
   const rows=bodyFor("line",true),source=wrap(scope,rows),fresh=compileFreshCanonicalText(source,true,true);
   expect(fresh.diagnostics).toEqual([]);
   const compiled=fresh.doc,revision=compiled.spans.sourceMap.sourceRevision;
   const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
   const index=createDslSemanticOccurrenceIndex(compiled);
   const declAt=source.indexOf("carry Q")+6;
   const refA=source.indexOf("Q[0]#start"),refB=source.indexOf("Q[0]#end"),nextAt=source.indexOf("next Q")+5;
   const span=(from:number)=>({from,to:from+1}),ranges=[declAt,nextAt,refA,refB].map(span);
   const owner=index.occurrences.filter(o=>o.from===declAt&&o.to===declAt+1);
   expect(owner).toHaveLength(1);
   for(const ref of [refA,refB]){
     expect(index.occurrences.filter(o=>o.from===ref&&o.to===ref+1)).toEqual([expect.objectContaining({kind:"reference",identity:owner[0]!.identity})]);
     expect(queryDslDefinition({...query,position:ref})?.declarationRange).toEqual(span(declAt));
   }
   expect(queryDslReferences({...query,position:declAt})?.referenceRanges).toEqual([span(nextAt),span(refA),span(refB)]);
   const edits=ranges.map(range=>({...range,expectedText:"Q",newText:"Selected"}));
   for(const position of [declAt,refA,refB]){
     const plan=planDslRenameEditsResult(query,position,"Selected");
     expect(plan.status).toBe("ok");
     if(plan.status==="ok")expect(plan.plan.edits).toEqual(edits);
   }
   await read(scope,rows.map(row=>row.replace(/\bQ\b/g,"Selected")),{Result:(scope==="module"||scope==="saved"?[0,100]:[0]).map(n=>[n+7,8,n+9,8])});
 });
 it("rejects malformed native point selector and stage without a selector",async()=>{
   const {wire}=await compile("root",bodyFor("line",true));
   const params=wire.geometryInputTargets!.flatMap(row=>row.parameters);
   const target=params.find(p=>p.parameterKey==="startPoint")!.target;
   if(Array.isArray(target)||target.kind!=="collectionIndex")throw Error("Missing typed selector");
   for(const malformed of [{...target,pointKey:"center"},{...target,pointKey:null},{...target,pointKey:12},{...target,pointKey:undefined,stagePath:["input"]}]){
     const input=JSON.parse(JSON.stringify(wire));
     const param=input.geometryInputTargets.flatMap((row:{parameters:unknown[]})=>row.parameters).find((p:{parameterKey:string})=>p.parameterKey==="startPoint");
     param.target=malformed;
     await expect(rust.evaluateInput(input)).rejects.toThrow(/pointKey|stagePath/);
   }
 });

});

import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

type Scope="root"|"example"|"module"|"saved";
type Collection="point"|"line"|"path";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>(scope==="root"?["nui 1","const N:number=0",...body]:
 scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
 scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
 ["nui 1","export module T(N:number){",...body,"}"]).join("\n");
const bodyFor=(type:Collection,ns=false,index="0",empty=false)=>{
 const geometry=(name:string,x:number,y:number)=>type==="point"?`point ${name}=coordinate(x:N+${x},y:${y})`:
   `line ${name}=segment(start:(N+${x},${y}),end:(N+${x+2},${y}))`;
 const seed=ns?"Left::Items":"Seed",next=ns?"Right::Items":"Following";
 const rows=[...(ns?["namespace Left {"]:[]),geometry("A",3,4),`const ${ns?"Items":"Seed"}:${type}[]=[A]`,...(ns?["}","namespace Right {"]:[]),
   geometry("B",7,8),`const ${ns?"Items":"Following"}:${type}[]=[B]`,...(ns?["}"]:[]),
   ...(empty?["const Empty:number[]=[]"]:[]),`for i in ${empty?"Empty":"range(min:0,max:0,step:1)"} carry Q:${type}[]=${seed} {`,
   `next Q=${next}`,"}",...(index==="K"?["const K:number=0"]:[]),
   type==="point"?`point Result=from(source:Q[${index}])`:
    type==="line"?`line Result=from(source:Q[${index}])`:
    `line Result=offset(sources:[Q[${index}]],distance:1,side:@left,closed:false,suppressTrimWarnings:false)`];
 return rows;
};

describe("#3314 canonical Module geometry carry input targets",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected exact native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const compile=async(scope:Scope,source:string)=>{
   const c=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(c.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(c))throw Error("Expected formal document");
   const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   return {c,elements,opts};
 };
 const verify=async(scope:Scope,type:Collection,source:string,empty=false)=>{
   const {c,elements,opts}=await compile(scope,source),two=scope==="module"||scope==="saved";
   const results=elements.filter(e=>e.name==="Result");
   expect(results).toHaveLength(two?2:1);
   const carries=[...opts.bindingVersions?.immutableForGroups?.values()??[]].flatMap(plan=>plan.geometryCollectionCarries??[]);
   expect(carries).toHaveLength(two?2:1);
   const ids=new Set(carries.map(c=>c.collectionValueId));
   expect(ids.size).toBe(carries.length);
   const wire=buildRustEvaluationInput(elements,opts);
   const parameter=type==="path"?"baseLineIds":"source";
   for(const result of results){
     if(two){
       const sourceTarget=c.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId.get(result.id)?.get(parameter);
       const item=Array.isArray(sourceTarget)?sourceTarget[0]:sourceTarget;
       expect.soft(item).toMatchObject({kind:"collectionIndex",target:{kind:"collectionIndex",elementInterfaceType:type,expectedGeometryKind:type==="point"?"point":"line"},members:[]});
       expect.soft(item&&"currentPath" in item?item.currentPath:undefined).toHaveLength(1);
       if(item?.kind==="collectionIndex"){
         expect.soft(item.target.carrySource).toMatchObject({bindingId:expect.any(String),ownerStatementId:expect.any(String),ownerStatementIndex:expect.any(Number)});
         expect.soft(item.target.collectionValueId).toBe("carry-collection:"+item.target.carrySource?.bindingId);
       }
     }
     const parameterTarget=opts.geometryInputTargetsByElementId?.get(result.id)?.get(parameter);
     const lowered=Array.isArray(parameterTarget)?parameterTarget[0]:parameterTarget;
     expect.soft(lowered).toMatchObject({kind:"collectionIndex",collectionLength:null,targetSourceOrder:-1});
     if(lowered?.kind==="collectionIndex")expect.soft(ids.delete(lowered.collectionValueId)).toBe(true);
     const wireTarget=wire.geometryInputTargets?.find(row=>row.elementId===result.id)?.parameters.find(row=>row.parameterKey===parameter)?.target;
     const wireIndex=Array.isArray(wireTarget)?wireTarget[0]:wireTarget;
     expect.soft(wireIndex).toMatchObject({kind:"collectionIndex",collectionValueId:lowered?.kind==="collectionIndex"?lowered.collectionValueId:undefined});
   }
   expect.soft(ids.size).toBe(0);
   const x=empty?3:7,y=empty?4:8;
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluateInput(wire)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const actual=payload.computedGeometry.filter(g=>g.name==="Result").map(g=>g.kind==="point"?{kind:g.kind,x:g.x,y:g.y}:
       g.kind==="line"||g.kind==="offsetLine"?{kind:g.kind,start:g.start?{x:g.start.x,y:g.start.y}:null,end:g.end?{x:g.end.x,y:g.end.y}:null}:g.kind);
     expect.soft(actual,engine).toEqual((two?[0,100]:[0]).map(n=>type==="point"?{kind:"point",x:x+n,y}:
       {kind:type==="line"?"line":"offsetLine",start:{x:x+n,y:y+(type==="path"?1:0)},end:{x:x+n+2,y:y+(type==="path"?1:0)}}));
   }
 };
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["point","line","path"] as const)it(`${scope} ${type} direct consumer`,async()=>{
   await verify(scope,type,wrap(scope,bodyFor(type)));
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} qualified dynamic index and empty initializer`,async()=>{
   await verify(scope,type,wrap(scope,bodyFor(type,true,"K",true)),true);
 });
 const readResult=async(scope:Scope,source:string,expected:readonly number[][],name="Result")=>{
   const {elements,opts}=await compile(scope,source);
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toEqual([]);
     const result=payload.computedGeometry.filter(g=>g.name.endsWith(name)).map(g=>g.kind==="point"?[g.x,g.y]:
       (g.kind==="line"||g.kind==="offsetLine")&&g.start&&g.end?[g.start.x,g.start.y,g.end.x,g.end.y]:[]);
     expect(result).toEqual(expected);
   }
 };
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} actual incoming snapshot and dynamic selected ordinal`,async()=>{
   const rows=bodyFor(type,false,"K");
   const next=rows.indexOf("next Q=Following");
   rows.splice(next,0,type==="line"?"line Incoming=from(source:Q[0])":"line Incoming=offset(sources:[Q[0]],distance:1,side:@left,closed:false,suppressTrimWarnings:false)");
   const following=rows.findIndex(row=>row.startsWith("const Following:"));
   rows.splice(following,0,"line C=segment(start:(N+11,12),end:(N+13,12))");
   rows[following+1]=`const Following:${type}[]=[B,C]`;
   rows[rows.indexOf("const K:number=0")]="const K:number=if(N==0){0}else{1}";
   const source=wrap(scope,rows),dy=type==="path"?1:0;
   await readResult(scope,source,[[7,8+dy,9,8+dy],[111,12+dy,113,12+dy]]);
   await readResult(scope,source,[[3,4+dy,5,4+dy],[103,4+dy,105,4+dy]],"Incoming");
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} const alias snapshot and stage change`,async()=>{
   const rows=bodyFor(type);
   rows.splice(rows.findIndex(row=>row.startsWith("const Following:")),0,
    "const Alias:line=B","move B(from:(0,0),to:(2,0),angleDeg:0)");
   rows[rows.findIndex(row=>row.startsWith("const Following:"))]=`const Following:${type}[]=[Alias]`;
   const source=wrap(scope,rows);
   await verify(scope,type,source);
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)for(const index of ["1","0.5","-1"] as const)it(`${scope} ${type} invalid index ${index} stays rejected`,async()=>{
   const {elements,opts}=await compile(scope,wrap(scope,bodyFor(type,false,index)));
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toHaveLength(2);
     expect(payload.errors.every(e=>e.message.includes("evaluation-collection-index-invalid"))).toBe(true);
     expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
   }
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)for(const selected of [false,true])it(`${scope} ${type} ${selected?"selected":"unselected"} poison`,async()=>{
   const rows=bodyFor(type,false,selected?"1":"0");
   rows.splice(rows.findIndex(row=>row.startsWith("const Following:")),0,"const Bad:line=segment(start:(1/0,8),end:(9,8))");
   rows[rows.findIndex(row=>row.startsWith("const Following:"))]=`const Following:${type}[]=[B,Bad]`;
   const {elements,opts}=await compile(scope,wrap(scope,rows));
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);}
     else{expect(payload.errors).toEqual([]);expect(payload.computedGeometry.filter(g=>g.name==="Result")).toHaveLength(2);}
   }
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} exact carry Source identity and rename`,async()=>{
   const source=wrap(scope,bodyFor(type,true)),fresh=compileFreshCanonicalText(source,true,true);
   expect(fresh.diagnostics).toEqual([]);
   const compiled=fresh.doc,revision=compiled.spans.sourceMap.sourceRevision;
   const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
   const index=createDslSemanticOccurrenceIndex(compiled);
   const range=(context:string,name:string)=>{const at=source.indexOf(context)+context.indexOf(name);return {from:at,to:at+name.length};};
   const decl=range("namespace Right {\nline B=segment(start:(N+7,8),end:(N+9,8))\nconst Items:","Items"),
     ref=range("next Q=Right::Items","Items");
   const at=({from,to}:{from:number;to:number})=>index.occurrences.filter(o=>o.from===from&&o.to===to);
   expect(at(decl)).toHaveLength(1);
   expect(at(ref)).toEqual([expect.objectContaining({kind:"reference",identity:at(decl)[0]!.identity})]);
   expect(queryDslDefinition({...query,position:ref.from+1})?.declarationRange).toEqual(decl);
   expect(queryDslReferences({...query,position:decl.from+1})?.referenceRanges).toEqual([ref]);
   const edits=[decl,ref].map(range=>({...range,expectedText:"Items",newText:"Selected"}));
   for(const position of [decl.from+1,ref.from+1]){
     const plan=planDslRenameEditsResult(query,position,"Selected");
     expect(plan.status).toBe("ok");
     if(plan.status==="ok")expect(plan.plan.edits).toEqual(edits);
   }
   const renamed=[...edits].reverse().reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
   expect(renamed).toContain("carry Q:"+type+"[]=Left::Items");
   await verify(scope,type,source);
   await verify(scope,type,renamed);
 });

 // Ordinary authored collection endpoint geometry is a positive control.
 // Dynamic carry endpoint projection is a distinct pre-existing runtime
 // selector boundary, verified separately against the protected baseline.
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} ordinary array derived endpoint control`,async()=>{
   const rows=bodyFor(type);
   const loop=rows.findIndex(row=>row.startsWith("for i"));
   rows.splice(loop,3,`const Q:${type}[]=[B]`);
   rows[rows.length-1]="line Result=segment(start:Q[0]#start,end:Q[0]#end)";
   await readResult(scope,wrap(scope,rows),scope==="module"||scope==="saved"?[[7,8,9,8],[107,8,109,8]]:[[7,8,9,8]]);
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} typed carry endpoint Source selector preserved`,async()=>{
   const rows=bodyFor(type);
   rows[rows.length-1]="line Result=segment(start:Q[0]#start,end:Q[0]#end)";
   const {c,elements}=await compile(scope,wrap(scope,rows));
   for(const element of elements.filter(e=>e.name==="Result")){
     const inputs=c.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId.get(element.id);
     expect(inputs?.get("startPoint")).toMatchObject({kind:"collectionIndex",target:{pointKey:"start",elementInterfaceType:type,expectedGeometryKind:"point"}});
     expect(inputs?.get("endPoint")).toMatchObject({kind:"collectionIndex",target:{pointKey:"end",elementInterfaceType:type,expectedGeometryKind:"point"}});
   }
 });
 for(const scope of ["module","saved"] as const)for(const selected of [true,false])it(`${scope} path list with ordinary sibling and ${selected?"valid":"invalid"} selected ordinal`,async()=>{
   const rows=bodyFor("path");
   rows.splice(rows.length-1,0,"line C=segment(start:(N+9,8),end:(N+11,8))");
   rows[rows.length-1]=`line Result=offset(sources:[Q[${selected?0:1}],C],distance:1,side:@left,closed:false,suppressTrimWarnings:false)`;
   const source=wrap(scope,rows),{elements,opts}=await compile(scope,source);
   for(const element of elements.filter(e=>e.name==="Result")){
     expect(opts.geometryInputTargetsByElementId?.get(element.id)?.get("baseLineIds")).toEqual([
       expect.objectContaining({kind:"collectionIndex"}),expect.objectContaining({kind:"drawable"})]);
   }
   if(selected)await readResult(scope,source,[[7,9,11,9],[107,9,111,9]]);
   else for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toHaveLength(2);
     expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
   }
 });
 for(const type of ["point","line","path"] as const)it(`incompatible ${type} carry input type remains rejected`,()=>{
   const rows=bodyFor(type);
   rows[rows.length-1]=type==="point"?"line Result=from(source:Q[0])":"point Result=from(source:Q[0])";
   const result=compileFreshCanonicalText(wrap("module",rows),true,true);
   expect(result.diagnostics).toContainEqual(expect.objectContaining({code:"module-geometry-type-mismatch"}));
 });

});

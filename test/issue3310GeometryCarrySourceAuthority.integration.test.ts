import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {buildRecordImport} from "./issue1439Support";

type Scope="root"|"example"|"module"|"saved";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>(scope==="root"?["nui 1","const N:number=0",...body]
  :scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]
  :scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]
  :["nui 1","export module T(N:number){",...body,"}"]).join("\n");

const token=(source:string,context:string,name:string)=>{
  const offset=source.indexOf(context),relative=context.indexOf(name);
  if(offset<0||relative<0||source.indexOf(context,offset+1)>=0)throw Error("ambiguous fixture context "+context);
  return {from:offset+relative,to:offset+relative+name.length};
};
const apply=(source:string,edits:readonly {from:number;to:number;newText:string}[])=>[...edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);

describe("#3310 canonical geometry collection carry source operands",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected immutable Rust executable");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const checkSource=(source:string,decl:ReturnType<typeof token>,referenceRange:ReturnType<typeof token>|readonly ReturnType<typeof token>[],newName:string)=>{
   const refs=Array.isArray(referenceRange)?referenceRange:[referenceRange as ReturnType<typeof token>];
   const {doc:compiled,diagnostics}=compileFreshCanonicalText(source,true,true);
   expect(diagnostics).toEqual([]);
   const query={source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},semantic:{sourceRevision:compiled.spans.sourceMap.sourceRevision,compiled}};
   const index=createDslSemanticOccurrenceIndex(compiled);
   const at=(range:ReturnType<typeof token>)=>index.occurrences.filter(row=>row.from===range.from&&row.to===range.to);
   const declaration=at(decl);
   expect(declaration).toHaveLength(1);
   for(const ref of refs){
     const reference=at(ref);
     expect(reference).toHaveLength(1);
     expect(reference[0]).toMatchObject({kind:"reference",identity:declaration[0]!.identity});
     expect(queryDslDefinition({...query,position:ref.from+1})?.declarationRange).toEqual(decl);
   }
   expect(queryDslReferences({...query,position:decl.from+1})?.referenceRanges).toEqual(refs);
   const edits=[decl,...refs].map(range=>({...range,expectedText:source.slice(range.from,range.to),newText:newName}));
   for(const position of [decl,...refs].map(range=>range.from+1)){
      const rename=planDslRenameEditsResult(query,position,newName);
      expect(rename.status).toBe("ok");
      if(rename.status!=="ok")throw Error("missing canonical rename");
      expect(rename.plan.edits).toEqual(edits);
      expect(apply(source,rename.plan.edits)).toBe(apply(source,edits));
   }
   return apply(source,edits);
 };
 const verify=async(scope:Scope,source:string,expected:readonly (readonly [number,number])[],name="Result",line=false)=>{
   const compiled=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(compiled.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("Expected evaluatable source");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const points=payload.computedGeometry.flatMap(g=>g.name!==name?[]:line&&(g.kind==="line"||g.kind==="offsetLine")&&g.start&&g.end?[[g.start.x,g.start.y],[g.end.x,g.end.y]]:!line&&g.kind==="point"?[[g.x,g.y]]:[]);
     expect.soft(points,engine).toEqual(expected);
   }
 };
 for(const scope of ["root","example","module","saved"] as const)for(const selected of ["Initial","Following"] as const)it(`${scope} exact geometry carry source ${selected}`,async()=>{
   const source=wrap(scope,["const Initial:point[]=[(N+3,4)]","const Following:point[]=[(N+7,8)]","for i in range(min:0,max:0,step:1) carry Q:point[]=Initial {","next Q=Following","}","point Result=from(source:Q[0])"]);
   const expected=scope==="module"||scope==="saved"?[[7,8],[107,8]] as const:[[7,8]] as const;
   await verify(scope,source,expected);
   const decl=token(source,`const ${selected}:`,selected),ref=token(source,selected==="Initial"?"=Initial {":"next Q=Following",selected);
   const compiled=compileFreshCanonicalText(source,true,true).doc;
   const phases=compiled.sourceCarryCollectionValues??[];
   expect(phases.map(phase=>({phase:phase.statementId.split(":").at(-1),type:phase.type,value:phase.value?.kind}))).toEqual([
      {phase:"initializer",type:{kind:"geometryArray",elementType:"point"},value:"alias"},
      {phase:"next",type:{kind:"geometryArray",elementType:"point"},value:"alias"}
   ]);
   expect(phases[0]!.statementId.slice(0,-":initializer".length)).toBe(phases[1]!.statementId.slice(0,-":next".length));
   const after=checkSource(source,decl,ref,`${selected}Renamed`);
   await verify(scope,after,expected);
 });
 it("exact namespace owners remain distinct through the carry initializer and next",async()=>{
   const source=wrap("root",["namespace Left {","const Items:point[]=[(3,4)]","}","namespace Right {","const Items:point[]=[(7,8)]","}","for i in range(min:0,max:0,step:1) carry Q:point[]=Left::Items {","next Q=Right::Items","}","point Result=from(source:Q[0])"]);
   await verify("root",source,[[7,8]]);
   const decl=token(source,"namespace Left {\nconst Items:","Items"),ref=token(source,"=Left::Items {","Items");
   const after=checkSource(source,decl,ref,"Seed");
   expect(after).toContain("next Q=Right::Items");
   await verify("root",after,[[7,8]]);
 });
 it("coordinate literal members retain the exact geometry references",async()=>{
   const source=wrap("root",["point Seed=coordinate(x:3,y:4)","point Following=coordinate(x:7,y:8)","for i in range(min:0,max:0,step:1) carry Q:point[]=[Seed] {","next Q=[Following]","}","point Result=from(source:Q[0])"]);
   await verify("root",source,[[7,8]]);
   const after=checkSource(source,token(source,"point Following","Following"),token(source,"next Q=[Following]","Following"),"FollowingRenamed");
   await verify("root",after,[[7,8]]);
 });
 for(const type of ["line","path"] as const)for(const name of ["Initial","Following"] as const)it(`root ${type}[] carry phase ${name}`,async()=>{
   const source=wrap("root",["line A=segment(start:(3,4),end:(5,4))","line B=segment(start:(7,8),end:(9,8))",
      `const Initial:${type}[]=[A]`,`const Following:${type}[]=[B]`,
      `for i in range(min:0,max:0,step:1) carry Q:${type}[]=Initial {`,"next Q=Following","}",
      type==="line"?"line Result=from(source:Q[0])":"line Result=offset(sources:[Q[0]],distance:1,side:@left,closed:false,suppressTrimWarnings:false)"]);
   const expected=type==="line"?[[7,8],[9,8]] as const:[[7,9],[9,9]] as const;
   await verify("root",source,expected,"Result",true);
   const after=checkSource(source,token(source,`const ${name}:`,name),token(source,name==="Initial"?"=Initial {":"next Q=Following",name),`${name}Renamed`);
   await verify("root",after,expected,"Result",true);
 });
 it("Module collection parameter alias is resolved to its authored parameter and named call sites",async()=>{
   const source=["nui 1","module T(First:point[],Second:point[]){","for i in range(min:0,max:0,step:1) carry Q:point[]=First {",
      "next Q=Second","}","point Result=from(source:Q[0])","}","const A:point[]=[(3,4)]","const B:point[]=[(7,8)]","const C:point[]=[(107,8)]",
      "instance One=T(First:A,Second:B)","instance Two=T(First:A,Second:C)"].join("\n");
   await verify("module",source,[[7,8],[107,8]]);
   const after=checkSource(source,token(source,"Second:point","Second"),[token(source,"next Q=Second","Second"),token(source,"Second:B","Second"),token(source,"Second:C","Second")],"Renamed");
   await verify("module",after,[[7,8],[107,8]]);
 });
 it("both authored phases preserve same source identity and the carry has a separate identity",async()=>{
   const source=wrap("module",["const Seed:point[]=[(N+7,8)]","for i in range(min:0,max:0,step:1) carry Q:point[]=Seed {","next Q=Seed","}","point Result=from(source:Q[0])"]);
   await verify("module",source,[[7,8],[107,8]]);
   const after=checkSource(source,token(source,"const Seed:","Seed"),[token(source,"=Seed {","Seed"),token(source,"next Q=Seed","Seed")],"Renamed");
   const renamedCarry=checkSource(after,token(after,"carry Q:","Q"),[token(after,"next Q=","Q"),token(after,"source:Q[0]","Q")],"Carry");
   await verify("module",renamedCarry,[[7,8],[107,8]]);
 });
 it("unresolved, incompatible and stale operand sites cannot claim a valid Source target",()=>{
   const source=wrap("root",["const Initial:point[]=[(3,4)]","const Following:point[]=[(7,8)]","const Wrong:number[]=[9]",
       "for i in range(min:0,max:0,step:1) carry Q:point[]=Initial {","next Q=Following","}","point Result=from(source:Q[0])"]);
   const valid=compileFreshCanonicalText(source,true,true).doc,rev=valid.spans.sourceMap.sourceRevision;
   const query={source:{normalizedSource:source,sourceRevision:rev},semantic:{sourceRevision:rev,compiled:valid}};
   const decl=token(source,"const Following:","Following"),ref=token(source,"next Q=Following","Following");
   expect(planDslRenameEditsResult(query,decl.from+1,"Initial").status).toBe("rejected");
   const stale={...query,source:{...query.source,sourceRevision:rev+1}};
   expect(queryDslDefinition({...stale,position:ref.from+1})).toBeNull();
   expect(queryDslReferences({...stale,position:ref.from+1})).toBeNull();
   expect(planDslRenameEditsResult(stale,ref.from+1,"Renamed").status).toBe("rejected");
   for(const invalid of ["Missing","Wrong"]){
      const broken=source.replace("next Q=Following",`next Q=${invalid}`),compiled=compileFreshCanonicalText(broken,true,true).doc;
      const revision=compiled.spans.sourceMap.sourceRevision;
      const brokenQuery={source:{normalizedSource:broken,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
      const invalidRange=token(broken,`next Q=${invalid}`,invalid);
      expect(queryDslDefinition({...brokenQuery,position:invalidRange.from+1})).toBeNull();
      expect(queryDslReferences({...brokenQuery,position:invalidRange.from+1})).toBeNull();
      expect(planDslRenameEditsResult(brokenQuery,invalidRange.from+1,"Renamed").status).toBe("rejected");
   }
 });
 it("generic collection operands and own carry identity are preserved",async()=>{
   const source=wrap("module",["const Initial:number[]=[N+3]","const Following:number[]=[N+7]","for i in range(min:0,max:0,step:1) carry Q:number[]=Initial {","next Q=Following","}","point Result=coordinate(x:Q[0],y:8)"]);
   await verify("module",source,[[7,8],[107,8]]);
   const after=checkSource(source,token(source,"const Following:","Following"),token(source,"next Q=Following","Following"),"FollowingRenamed");
   await verify("module",after,[[7,8],[107,8]]);
 });
});

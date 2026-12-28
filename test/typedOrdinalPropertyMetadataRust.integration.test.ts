import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createDslSemanticOccurrenceIndex,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRecordImport} from "./issue1439Support";
let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());
const expressions=[
  "distance(Origin,Mark[Guide#length])",
  "distance(Origin,Mark[A.L#length])",
  "distance(Origin,Stroke[A.L#length]#end)",
  "Mark[Guide#length]#x",
  "distance(Origin,Mark[1])",
] as const;
const makeSource=(scope:string,expression:string,mode:string)=>{
  const pre=["nui 1","module M(){","line L=segment(start:(0,0),end:(1,0))","export { L }","}"];
  const body=["instance A=M()","point Origin=coordinate(x:0,y:0)","line Guide=segment(start:(0,0),end:(1,0))",
    "for i in range(min:0,max:1,step:1){","point Mark=coordinate(x:i*10,y:0)","line Stroke=segment(start:(i*10,-1),end:(i*10,0))","}",
    ...(mode==="const"?[`const D:number=${expression}`,"point Read=coordinate(x:D,y:0)"]:
      mode==="inline"?[`point Read=coordinate(x:${expression},y:0)`]:
      mode==="carrySeed"?[`for j in range(min:0,max:0,step:1) carry D:number=${expression} {`,"next D=D","}","point Read=coordinate(x:D,y:0)"]:
      ["for j in range(min:0,max:1,step:1) carry D:number=0 {",`next D=D+${expression}`,"}","point Read=coordinate(x:D,y:0)"])];
  return [...pre,...(scope==="root"?body:[scope==="module"?"module C(){":"example {",...body,"}",...(scope==="module"?["instance C1=C()"]:[])])].join("\n");
};
it.each(["root","example","module"].flatMap(scope=>["const","inline","carrySeed","carryNext"].flatMap(mode=>
  expressions.map(expression=>({scope,mode,expression})))))("#3274 $scope/$mode $expression",async({scope,mode,expression})=>{
  const f=fixtureFromSource(makeSource(scope,expression,mode),true,true),options=optionsFor(f);
  for(const output of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(output.errors).toEqual([]);
    const read=output.computedGeometry.find(row=>row.name==="Read");
    expect(read).toMatchObject({kind:"point",x:mode==="carryNext"?20:10,y:0});
  }
});
it.each(["root","example","module"].flatMap(scope=>["A.L#length+1","Guide#length/2","-Guide#length"].map(index=>({scope,index}))))(
"#3274 $scope preserves invalid ordinal rejection for $index",async({scope,index})=>{
  const f=fixtureFromSource(makeSource(scope,`distance(Origin,Mark[${index}])`,"const"),true,true),options=optionsFor(f);
  for(const output of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(output.errors.length).toBeGreaterThan(0);
    expect(output.computedGeometry.find(row=>row.name==="Read")).toBeUndefined();
  }
});


it.each(["root","example","module"])("#3274 $scope still rejects unknown properties inside owned geometry operands",scope=>{
  expect(()=>fixtureFromSource(makeSource(scope,"distance(Origin,Mark[A.L#unknown])","const"),true,true)).toThrow();
});

const expectRead=async(source:string,x:number|readonly number[],saved?:Record<string,string>)=>{
 const compiled=saved?(await buildRecordImport(source,saved,undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Expected valid compiled document");
 const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
 for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
  expect(output.errors).toEqual([]);
  const expected=typeof x==="number"?[x]:x;
  expect(output.computedGeometry.filter(row=>row.name==="Read").map(row=>row.kind==="point"?{kind:row.kind,x:row.x,y:row.y}:row.kind)).toEqual(expected.map(x=>({kind:"point",x,y:0})));
 }
};
for(const scope of ["root","example","module"] as const)it.each([
 "distance(Origin,Mark[Stroke[Guide#length]#length])",
 "distance(Origin,Mark[Indices[Guide#length]])",
 "distance(Origin,Mark[distance(Origin,Mark[Guide#length])/10])"
])(`#3274 ${scope} nested authored index %s`,async expression=>{
 const source=makeSource(scope,expression,"const").replace("line Guide=segment(start:(0,0),end:(1,0))","line Guide=segment(start:(0,0),end:(1,0))\nconst Indices:number[]=[0,1]");
 await expectRead(source,10);
});
it.each(["const","inline","carrySeed","carryNext"] as const)("#3274 saved Module exact public and local child metadata %s",async mode=>{
 const library=makeSource("module","distance(Origin,Mark[A.L#length])",mode)
   .replace("module M(){","module M(N:number){").replace("end:(1,0))","end:(N+1,0))")
   .replace("instance A=M()","instance A=M(N:N)").replace("range(min:0,max:1,step:1)","range(min:0,max:2,step:1)")
   .replace("module C(){","export module C(N:number){").replace("\ninstance C1=C()","");
 const source=["nui 1",'import "./lib.nui" as lib',"instance One=lib::C(N:0)","instance Two=lib::C(N:1)"].join("\n");
 await expectRead(source,mode==="carryNext"?[20,40]:[10,20],{"lib.nui":library});
});
it.each(["root","example","module"] as const)("#3274 exact nested Source span and same-name namespace control %s",async scope=>{
 const source=makeSource(scope,"distance(Origin,Mark[Guide#length])","const").replace("line Guide=segment(start:(0,0),end:(1,0))",
  "namespace Unrelated {\nline Guide=segment(start:(0,0),end:(2,0))\n}\nline Guide=segment(start:(0,0),end:(1,0))");
 const compiled=compileFreshCanonicalText(source,true,true).doc;
 expect(compiled.diagnostics).toEqual([]);
 const declarationFrom=source.indexOf("line Guide=segment(start:(0,0),end:(1,0))")+5,refFrom=source.indexOf("Mark[Guide")+5;
 const decl={from:declarationFrom,to:declarationFrom+5},ref={from:refFrom,to:refFrom+5},idx=createDslSemanticOccurrenceIndex(compiled);
 const binding=idx.occurrences.find(o=>o.from===decl.from&&o.to===decl.to&&o.kind==="declaration");
 expect(binding).toBeDefined();
 expect(idx.occurrences.filter(o=>o.from===ref.from&&o.to===ref.to)).toEqual([expect.objectContaining({identity:binding!.identity,kind:"reference"})]);
 const revision=compiled.spans.sourceMap.sourceRevision;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 expect(queryDslDefinition({...query,position:ref.from+1})?.declarationRange).toEqual(decl);
 expect(queryDslReferences({...query,position:decl.from+1})?.referenceRanges).toEqual([ref]);
 const edits=[decl,ref].map(range=>({...range,expectedText:"Guide",newText:"Measure"}));
 for(const position of [decl.from+1,ref.from+1]){
  const plan=planDslRenameEditsResult(query,position,"Measure");
  expect(plan.status).toBe("ok");
  if(plan.status==="ok")expect(plan.plan.edits).toEqual(edits);
 }
 const after=source.slice(0,ref.from)+"Measure"+source.slice(ref.to);
 const renamed=after.slice(0,decl.from)+"Measure"+after.slice(decl.to);
 expect(renamed).toContain("line Guide=segment(start:(0,0),end:(2,0))");
 await expectRead(source,10);
 await expectRead(renamed,10);
});

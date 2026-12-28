import {describe,expect,it} from "vitest";
import {createDslSemanticOccurrenceIndex, queryDslDefinition, queryDslReferences, planDslRenameEditsResult, queryDslIterationBinderHoverTarget, queryDslCompletion, compileDslDocument, parseDslSnapshot} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText} from "@nuinuicad/nui-language/document";

const compile=(body:string[])=>compileFreshCanonicalText(["nui 1",...body].join("\n"),true,true);
describe("#2163 nested statement-for iteration declarations",()=>{
  for(const middle of [[],["namespace Nested {"],["if (true) {"]] as const)it(`rejects unused duplicate binder across ${middle[0]??"direct"}`,()=>{
    const result=compile(["for i in range(min:0,max:1,step:1) {",...middle,"for i in range(min:0,max:1,step:1) {","point Mark=coordinate(x:0,y:0)","}",...middle.map(()=>"}"),"}"]);
    const diagnostics=result.diagnostics.filter(d=>d.code==="nested-iteration-binder-duplicate");
    expect(diagnostics).toHaveLength(1);
    const source=result.sourceText;
    const inner=source.lastIndexOf("for i")+4;
    expect(diagnostics[0]).toMatchObject({severity:"error",line:middle.length+3,physicalSpan:{segments:[{from:inner,to:inner+1}]},relatedInformation:[{physicalSpan:{segments:[{from:10,to:11}]}}]});
    expect(result.status).toBe("fatal");
  });
  it("keeps a value-for binder and an ordinary local name in their existing lexical roles",()=>{
    const result=compile(["const Values:number[]=[1,2]","for i in range(min:0,max:1,step:1) {","const Copy:number[]=for i in Values {i}","namespace Local {","const i:number=9","point A=coordinate(x:i,y:0)","}","}"]);
    expect(result.diagnostics.filter(d=>d.code==="nested-iteration-binder-duplicate")).toEqual([]);
  });
  it("keeps independent sibling and different nested binder names legal",()=>{
    const result=compile(["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {","point A=coordinate(x:i,y:j)","}","}","for i in range(min:0,max:1,step:1) {","point B=coordinate(x:i,y:0)","}"]);
    expect(result.diagnostics).toEqual([]);
  });
});

it("#2163 typechecks an actual root scalar loop member without a geometry property fallback",()=>{
 const result=compile(["for k in range(min:-100,max:100,step:100) {","point Mark=coordinate(x:k,y:4)","}","const V:number=Mark[0].loop.k","point Read=coordinate(x:V,y:0)"]);
 expect(result.diagnostics).toEqual([]);
 expect(result.status).toBe("valid");
 const compiled=result.doc;
 const source=result.sourceText;
 const use=source.indexOf(".loop.k")+6;
 const revision=compiled.spans.sourceMap.sourceRevision;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 expect(compiled.scalarProgram?.statements.map(row=>row.declaration.initializer)).toContainEqual(expect.objectContaining({kind:"loopMember",type:{kind:"number"},index:expect.objectContaining({kind:"numberLiteral",value:0}),source:expect.objectContaining({binderName:"k"})}));
 const occurrence=createDslSemanticOccurrenceIndex(compiled).occurrences.find(o=>o.from===use && o.to===use+1);
 expect(occurrence?.identity).toMatchObject({kind:"typed",bindingId:expect.stringContaining("binding:iteration:")});
 expect(queryDslDefinition({...query,position:use})?.declarationRange).toEqual({from:10,to:11});
 for(const position of [use,use+1])expect(queryDslIterationBinderHoverTarget({...query,position})).toMatchObject({range:{from:use,to:use+1},markdown:expect.stringContaining("k: number")});
 expect(queryDslIterationBinderHoverTarget({...query,position:use-3})).toBeNull();
 expect(queryDslReferences({...query,position:10})?.referenceRanges).toContainEqual({from:use,to:use+1});
 const rename=planDslRenameEditsResult(query,use,"iter");
 expect(rename).toMatchObject({status:"ok"});
 if(rename.status==="ok") expect(rename.plan.edits).toEqual([10,source.indexOf("x:k")+2,use].map(from=>({from,to:from+1,expectedText:"k",newText:"iter"})));
});

it("#2163 Module-local scalar source uses the declared binder and dynamic ordinal",()=>{
 const result=compile(["module M(N:number) {","for k in range(min:0,max:1,step:1) {","point Mark=coordinate(x:k,y:N)","}","const I:number=1","const V:number=Mark[I].loop.k","point Read=coordinate(x:V,y:N)","}","instance A=M(N:0)","instance B=M(N:100)"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.k")+6,decl=source.indexOf("for k")+4;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 expect(queryDslDefinition({...query,position:use})?.declarationRange).toEqual({from:decl,to:decl+1});
 for(const position of [use,use+1])expect(queryDslIterationBinderHoverTarget({...query,position})).toMatchObject({range:{from:use,to:use+1},markdown:expect.stringContaining("k: number")});
 expect(queryDslReferences({...query,position:decl})?.referenceRanges).toContainEqual({from:use,to:use+1});
 const rename=planDslRenameEditsResult(query,use,"iter");
 expect(rename).toMatchObject({status:"ok"});
 if(rename.status==="ok") expect(rename.plan.edits).toEqual([decl,source.indexOf("x:k")+2,use].map(from=>({from,to:from+1,expectedText:"k",newText:"iter"})));
 expect(compiled.scalarProgram?.statements.map(row=>row.declaration.initializer)).toEqual(expect.arrayContaining([expect.objectContaining({kind:"loopMember",type:{kind:"number"},index:expect.objectContaining({kind:"reference",bindingId:expect.stringContaining("module-binding:")})})]));
 const indexUse=source.indexOf("Mark[I]")+5,indexDecl=source.indexOf("const I:")+6;
 expect(queryDslDefinition({...query,position:indexUse})?.declarationRange).toEqual({from:indexDecl,to:indexDecl+1});
});

it("#2163 renames only the selected ancestor binder and rejects a nested-name collision",()=>{
 const result=compile(["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {","point Mark=coordinate(x:i,y:j)","}","}","for i in range(min:0,max:1,step:1) {","point Other=coordinate(x:i,y:0)","}","const V:number=Mark[2].loop.i","const W:number=Other[0].loop.i"]);
 expect(result.diagnostics).toEqual([]);
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 const use=source.indexOf(".loop.i")+6;
 const expected=[source.indexOf("for i")+4,source.indexOf("x:i")+2,use];
 for(const position of expected){
   const rename=planDslRenameEditsResult(query,position,"outer");
   expect(rename).toMatchObject({status:"ok"});
   if(rename.status==="ok")expect(rename.plan.edits).toEqual(expected.map(from=>({from,to:from+1,expectedText:"i",newText:"outer"})));
   expect(planDslRenameEditsResult(query,position,"j").status).toBe("rejected");
 }
 expect(queryDslDefinition({...query,position:source.lastIndexOf(".loop.i")+6})?.declarationRange).toEqual({from:source.lastIndexOf("for i")+4,to:source.lastIndexOf("for i")+5});
});


it("#2163 completion exposes only the exact generated template's ancestor slots",()=>{
 const result=compile(["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {","point Mark=coordinate(x:i,y:j)","}","}","for k in range(min:0,max:1,step:1) {","point Other=coordinate(x:k,y:0)","}","const V:number=Mark[2].loop.i","const W:number=Other[0].loop.k"]);
 expect(result.diagnostics).toEqual([]);
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled},stagedAuthoredReferenceRoles:true as const};
 const complete=(marker:string)=>queryDslCompletion({...query,position:source.indexOf(marker)+marker.length});
 expect(complete("Mark[2].")?.candidates.map(c=>c.label)).toEqual(["loop"]);
 expect(complete("Mark[2].loop.")?.candidates.map(c=>c.label)).toEqual(["j","i"]);
 expect(complete("Other[0].loop.")?.candidates.map(c=>c.label)).toEqual(["k"]);
 expect(complete("Mark[2].loop.")?.replacementRange).toEqual({from:source.indexOf("Mark[2].loop.i")+13,to:source.indexOf("Mark[2].loop.i")+14});
});

it("#2163 source completion proves an incomplete Module-local ordinal, not external or stale lookalikes",()=>{
 const base=["nui 1","module M(N:number) {","const I:number=0","for item in range(min:0,max:1,step:1) {","point Mark=coordinate(x:item,y:N)","}","const V:number=Mark[I].loop.","}","instance A=M(N:0)","const Outside:number=Mark[0].loop."].join("\n");
 const sourceRevision=7;
 const source={normalizedSource:base,sourceRevision};
 const parse=parseDslSnapshot(source,true);
 const compiled=compileDslDocument(base,{preparsed:parse,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(parse.statements.map((_,i)=>[i,`loop-completion:${i}`]))});
 const semantic={sourceRevision,compiled};
 const query={source,semantic,stagedAuthoredReferenceRoles:true as const};
 const inside=base.indexOf("Mark[I].loop.")+"Mark[I].loop.".length;
 const outside=base.indexOf("Mark[0].loop.")+"Mark[0].loop.".length;
 expect(queryDslCompletion({...query,position:inside})?.candidates.map(c=>c.label)).toEqual(["item"]);
 expect(queryDslCompletion({...query,position:outside})?.candidates.map(c=>c.label)??[]).toEqual([]);
 expect(queryDslCompletion({...query,semantic:{...semantic,sourceRevision:6},position:inside})?.candidates.map(c=>c.label)??[]).not.toContain("item");
});

it.each([
 ["point",["const Items:point[]=[(1,2),(10,20)]"],"Mark[1].loop.item#x"],
 ["record",["record Pair(x:number)","const A:Pair=Pair(x:7)","const Items:Pair[]=[A]"],"Mark[0].loop.item.x"]
] as const)("#2163 typed scalar projection from the actual selected %s binder",(family,setup,operand)=>{
 const result=compile([...setup,"for item in Items {","point Mark=coordinate(x:1,y:2)","}",`const V:number=${operand}`]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.item")+6,decl=source.indexOf("for item")+4;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 expect(queryDslDefinition({...query,position:use})?.declarationRange).toEqual({from:decl,to:decl+4});
 if(family==="record"){
   const field=source.indexOf("Pair(x:number)")+5;
   expect(queryDslDefinition({...query,position:source.length-1})?.declarationRange).toEqual({from:field,to:field+1});
 }
});


it.each(["root","module"] as const)("#2163 %s geometry binder rename includes the ordinary lexical use and selected occurrence",scope=>{
 const body=["const Items:point[]=[(1,2),(10,20)]","for item in Items {","point Mark=from(source:item)","}","const V:number=Mark[1].loop.item#x"];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.item")+6,decl=source.indexOf("for item")+4,lexical=source.indexOf("source:item")+7;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 const rename=planDslRenameEditsResult(query,use,"entry");
 expect(rename).toMatchObject({status:"ok"});
 if(rename.status==="ok")expect(rename.plan.edits).toEqual([decl,lexical,use].map(from=>({from,to:from+4,expectedText:"item",newText:"entry"})));
});

it.each(["root","module"] as const)("#2163 %s record binder rename includes the ordinary field use and selected occurrence",scope=>{
 const root=["record Pair(x:number)","const A:Pair=Pair(x:7)","const Items:Pair[]=[A]"];
 const body=["for item in Items {","point Mark=coordinate(x:item.x,y:0)","}","const V:number=Mark[0].loop.item.x"];
 const result=compile(scope==="root"?[...root,...body]:["record Pair(x:number)","module M() {",...root.slice(1),...body,"}","instance A=M()"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const compiled=result.doc,source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.item")+6,decl=source.indexOf("for item")+4,lexical=source.indexOf("x:item")+2;
 const query={source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}};
 const rename=planDslRenameEditsResult(query,use,"entry");
 expect(rename).toMatchObject({status:"ok"});
 if(rename.status==="ok")expect(rename.plan.edits).toEqual([decl,lexical,use].map(from=>({from,to:from+4,expectedText:"item",newText:"entry"})));
});

it.each([
 ["boolean","[false,true]","boolean",""],
 ["string",'["","abc"]',"string",""],
 ["number?","[none,7]","number"," ?? 42"],
 ["point?","[none,Seed]","number","?#x ?? 42"]
] as const)("#2163 compiler retains exact %s binder type and guarded use",(sourceType,values,resultType,suffix)=>{
 const result=compile([...(sourceType==="point?"?["point Seed=coordinate(x:1,y:2)"]:[]),`const Items:${sourceType}[]=${values}`,"for item in Items {","point Mark=coordinate(x:1,y:2)","}",`const V:${resultType}=Mark[1].loop.item${suffix}`]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it.each(["root","module"] as const)("#2163 %s selected whole point is a distinct typed geometry source target",scope=>{
 const body=["const Items:point[]=[(1,2),(10,20)]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","point Read=from(source:Mark[1].loop.item)"];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 const compiled=result.currentCompiled;
 const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
 const targets=[...analysis?.rootGeometryReferencesByStatementId.values()??[],...analysis?.definitions.flatMap(def=>def.bodyStatements.map(b=>b.geometryReferences))??[]].flatMap(sites=>sites.map(s=>s.reference.target));
 expect(targets).toContainEqual(expect.objectContaining({kind:"loopMemberGeometry",interfaceType:"point",source:expect.objectContaining({binderName:"item",projectedType:{kind:"point"}})}));
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.item")+6,decl=source.indexOf("for item")+4;
 expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled},position:use})?.declarationRange).toEqual({from:decl,to:decl+4});
});

it.each(["point","line","path"] as const)("#2163 whole %s immutable selected binder retains its exact geometry interface",kind=>{
 const seeds=["point A=coordinate(x:1,y:2)","point B=coordinate(x:10,y:20)","line L=segment(start:A,end:B)","const P:path=L"];
 const name=kind==="point"?"A":kind==="line"?"L":"P";
 const result=compile([...seeds,`const Items:${kind}[]=[${name}]`,"for item in Items {","point Mark=coordinate(x:0,y:0)","}",`const Read:${kind}=Mark[0].loop.item`]);
 const compiled=result.currentCompiled;
 const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
 const value=analysis?.geometryValues.find(v=>v.statementIndex===compiled.statements.findIndex(s=>s.name==="Read"));
 expect(value?.initializer?.target).toMatchObject({kind:"loopMemberGeometry",interfaceType:kind,source:{binderName:"item",projectedType:{kind}}});
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it.each(["root","module"] as const)("#2163 %s optional whole point binder remains optional until coalesce",scope=>{
 const body=["point Seed=coordinate(x:1,y:2)","const Items:point?[]=[none,Seed]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","const Read:point=Mark[1].loop.item ?? Seed"];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 const compiled=result.currentCompiled;
 const value=(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.geometryValues.find(v=>v.statementIndex===compiled.statements.findIndex(s=>s.name==="Read"));
 expect(value?.valueExpression).toMatchObject({kind:"coalesce",left:{kind:"reference",reference:{target:{kind:"loopMemberGeometry",source:{projectedType:{kind:"optional",valueType:{kind:"point"}}}}}}});
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it.each(["root","module"] as const)("#2163 %s whole nominal Record binder retains its exact selected occurrence source",scope=>{
 const root=["record Pair(x:number)"];
 const body=["const A:Pair=Pair(x:7)","const Items:Pair[]=[A]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","const I:number=0","const Read:Pair=Mark[I].loop.item"];
 const result=compile(scope==="root"?[...root,...body]:[...root,"module M() {",...body,"}","instance A=M()"]);
 const compiled=result.currentCompiled,analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
 const value=[...analysis?.rootRecordValuesByStatementId.values()??[],...analysis?.definitions.flatMap(d=>d.recordValues)??[]].find(v=>v.value.name==="Read");
 const target=value?.valueExpression?.kind==="reference"?value.valueExpression.reference.target:value?.target;
 expect(target).toMatchObject({kind:"loopMemberRecord",source:{binderName:"item",projectedType:{kind:"record",name:"Pair",identity:expect.any(String)}}});
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const source=result.sourceText,revision=compiled.spans.sourceMap.sourceRevision;
 const use=source.indexOf(".loop.item")+6,decl=source.indexOf("for item")+4;
 expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled},position:use})?.declarationRange).toEqual({from:decl,to:decl+4});
 const ordinal=source.indexOf("Mark[I]")+5,ordinalDecl=source.indexOf("const I:")+6;
 expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled},position:ordinal})?.declarationRange).toEqual({from:ordinalDecl,to:ordinalDecl+1});
});

it.each(["root","module"] as const)("#2163 %s optional selected nominal Record is resolved through actual coalesce",scope=>{
 const root=["record Pair(x:number)","record Other(x:number)"];
 const body=["const A:Pair=Pair(x:7)","const Items:Pair?[]=[none,A]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","const Read:Pair=Mark[1].loop.item ?? A"];
 const result=compile(scope==="root"?[...root,...body]:[...root,"module M() {",...body,"}","instance A=M()"]);
 const compiled=result.currentCompiled,analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
 const value=[...analysis?.rootRecordValuesByStatementId.values()??[],...analysis?.definitions.flatMap(d=>d.recordValues)??[]].find(v=>v.value.name==="Read");
 expect(value?.valueExpression).toMatchObject({kind:"coalesce",left:{kind:"reference",reference:{target:{kind:"loopMemberRecord",source:{projectedType:{kind:"optional",valueType:{kind:"record",name:"Pair"}}}}}}});
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const wrong=compile(scope==="root"?[...root,...body.slice(0,-1),"const Read:Other=Mark[1].loop.item"]:[...root,"module M() {",...body.slice(0,-1),"const Read:Other=Mark[1].loop.item","}","instance A=M()"]);
 expect(wrong.diagnostics.some(d=>d.severity==="error")).toBe(true);
});

it.each([
 "Mark[0].loop.missing",
 "Mark[true].loop.i",
 "Alias.loop.i",
 "Own.loop.i",
 "Mark[0].loop",
 "Mark[0]#x.loop.i"
])("#2163 actual compiler refuses unproved loop member %s",operand=>{
 const result=compile(["for i in range(min:0,max:0,step:1) {","point Mark=coordinate(x:i,y:0)","}","const Alias:point=Mark[0]","point Own=from(source:Mark[0])",`const V:number=${operand}`]);
 expect(result.diagnostics.some(d=>d.severity==="error")).toBe(true);
 expect(result.status).toBe("fatal");
});

it("#2163 does not reserve the name loop in ordinary nominal fields or public export names",()=>{
 const result=compile(["record Pair(loop:number)","const A:Pair=Pair(loop:7)","const V:number=A.loop",
  "module M() {","const loop:number=4","export {loop}","}","instance I=M()","const W:number=I.loop"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it("#2163 rejects outside access to a Module's private generated binder",()=>{
 const result=compile(["module M() {","for i in range(min:0,max:0,step:1) {","point Mark=coordinate(x:i,y:0)","}","point Public=from(source:Mark[0])","export {Public}","}","instance I=M()","const V:number=I.Public.loop.i"]);
 expect(result.diagnostics.some(d=>d.severity==="error")).toBe(true);
});

it.each(["root","module"] as const)("#2163 %s direct construction argument consumes the typed scalar loop member",scope=>{
 const body=["for k in range(min:-100,max:100,step:100) {","point Mark=coordinate(x:k,y:4)","}","point Read=coordinate(x:Mark[2].loop.k,y:0)"];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const compiled=result.currentCompiled,analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
 const sites=[...analysis?.rootElementScalarExpressionsByStatementId.values()??[],...analysis?.definitions.flatMap(d=>d.bodyStatements.map(b=>b.scalarExpressions))??[]].flat();
 expect(sites.some(site=>site.expression.loopMemberReferences?.some(r=>r.target.binderName==="k"&&r.target.projectedType.kind==="number"))).toBe(true);
 const runtimeNodes=[...compiled.numericBindings?.values()??[],...compiled.materializedNumericBindings?.map(row=>row.binding)??[]].map(row=>row.typedExpression).filter(node=>node?.kind==="loopMember");
 expect(runtimeNodes).toContainEqual(expect.objectContaining({runtime:expect.objectContaining({templateElementId:expect.any(String),binderOwnerElementId:expect.any(String),binderId:expect.any(String),executionOwnerElementId:expect.any(String)})}));

});

it("#2163 choice binder keeps exact options",()=>{
 const result=compile(["const Items:choice(left,right)[]=[@right,@left]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","const V:choice(left,right)=Mark[0].loop.item"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it.each(["root","module"] as const)("#2163 %s direct interpolation consumes typed selected binder",scope=>{
 const body=["for k in range(min:-100,max:100,step:100) {","point Mark=coordinate(x:k,y:4)","}",'text Read=label(text:"${Mark[2].loop.k}", anchor:none)'];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});
it("#2163 root direct condition consumes typed selected boolean binder",()=>{
 const result=compile(["const Items:boolean[]=[false,true]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","if (Mark[1].loop.item) {","point Read=coordinate(x:1,y:0)","}"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
});

it.each(["root","module"] as const)("#2163 %s measurement consumes a whole selected geometry binder",scope=>{
 const body=["const Items:point[]=[(1,2),(10,20)]","for item in Items {","point Mark=coordinate(x:0,y:0)","}","point Origin=coordinate(x:0,y:0)","const V:number=distance(Mark[1].loop.item,Origin)"];
 const result=compile(scope==="root"?body:["module M() {",...body,"}","instance A=M()"]);
 expect(result.diagnostics).toEqual([]);expect(result.status).toBe("valid");
 const typed=result.doc.scalarProgram?.statements.map(row=>row.declaration.initializer).filter(node=>node.kind==="call");
 expect(typed).toContainEqual(expect.objectContaining({kind:"call",name:"distance",args:[expect.objectContaining({kind:"geometryReference",target:expect.objectContaining({kind:"loopMemberGeometry",source:expect.objectContaining({binderName:"item"}),runtime:expect.objectContaining({templateElementId:expect.any(String),binderOwnerElementId:expect.any(String),binderId:expect.any(String)})})}),expect.objectContaining({kind:"geometryReference"})]}));
});

it("#2163 completion filters whole nominal Record binder by actual requested type",()=>{
 const result=compile(["record Pair(x:number)","const A:Pair=Pair(x:7)","const Items:Pair[]=[A]","for i in range(min:0,max:0,step:1) {","for item in Items {","point Mark=coordinate(x:i,y:0)","}","}","const Read:Pair=Mark[0].loop.item"]);
 expect(result.diagnostics).toEqual([]);
 const compiled=result.doc,source=result.sourceText,sourceRevision=compiled.spans.sourceMap.sourceRevision;
 const query={source:{normalizedSource:source,sourceRevision},semantic:{sourceRevision,compiled},stagedAuthoredReferenceRoles:true as const,position:source.indexOf(".loop.")+6};
 expect(queryDslCompletion(query)?.candidates.map(c=>c.label)).toEqual(["item"]);
});

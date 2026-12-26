import {expect,inject,it} from "vitest";
import {isAbsolute} from "node:path";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../geometry/evaluationEngine";
import {evaluationPayloadToResult} from "../geometry/evaluationPayload";
import {createRustStdioParityClient} from "../../test/evaluationParitySupport";
import {buildRustEvaluationInput} from "../geometry/rustEvaluationInput";
import {compileDslDocument,createModuleRuntimeContext,planDslRenameEditsResult,queryDslDefinition,queryDslReferences} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";

const fixture=async(raw:string,library?:string)=>{
  const source={normalizedSource:raw,sourceRevision:1};
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///2983/main.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_id,path)=>library&&path==="./lib.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///2983/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("v1"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(raw,{preparsed:artifact.parsed,sourceRevision:1,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  return {source,semantic:{sourceRevision:source.sourceRevision,compiled}};
};

it.each([false,true])("#2983 local optional binder navigation and rename (Module=%s)",async module=>{
  const body=["const Input:number?=2","const Value:number=match Input { none => 0 some Item => Item+1 }","point Result=coordinate(x:Value,y:0)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const declaration=raw.indexOf("some Item")+5,use=raw.lastIndexOf("Item"),declarationRange={from:declaration,to:declaration+4};
  expect.soft(queryDslDefinition({...query,position:use+1})?.declarationRange).toEqual(declarationRange);
  expect.soft(queryDslReferences({...query,position:use+1})).toMatchObject({declarationRange,referenceRanges:[{from:use,to:use+4}]});
  expect.soft(planDslRenameEditsResult(query,use+1,"Width")).toMatchObject({status:"ok",plan:{edits:[
    {from:declaration,to:declaration+4,newText:"Width",expectedText:"Item"},{from:use,to:use+4,newText:"Width",expectedText:"Item"}]}});
});

it("#2983 invalid nested optional match must produce a diagnostic instead of throwing",async()=>{
  const raw=["nui 1","module Pattern(Optional:number?) {","  const Values:number[]=[4,5,6]","  namespace Moved {","    point P=coordinate(x:0,y:2)",
    "    point Result=coordinate(x:if(P#input#x==0){(-Values[P#x])}else{match (if(P#x==1){Optional}else{none}) {none=>P#x some Bound=>Bound+P#y}},y:P#input#x)","  }","}","instance One=Pattern(Optional:1)",""].join("\n");
  await expect(fixture(raw)).resolves.toBeDefined();
});

const evaluated=async(compiled:ReturnType<typeof compileDslDocument>)=>{
  if(!isLastGoodDslDocument(compiled))throw Error("Expected compiled");
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing Rust executable");
  const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    return [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(buildRustEvaluationInput(elements,options))].map(payload=>{
      const result=evaluationPayloadToResult(payload);expect(result.errors).toEqual([]);
      return [...result.computedGeometry.values()].flatMap(row=>row.kind==="point"&&row.name==="Result"?[[row.x,row.y]]:[]);
    });
  }finally{await rust.dispose();}
};

it.each([false,true])("#2983 distinguishes nested and captured optional binders (Module=%s)",async module=>{
  const body=["const Input:number?=2","const Other:number?=3","const Outer:number=100",
    "const Value:number=match Input { none=>0 some Item=>Item+(match Other { none=>0 some Item=>Item+Outer }) }",
    "point Result=coordinate(x:Value,y:0)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const all=[...raw.matchAll(/\bItem\b/g)].map(row=>row.index!);
  expect(all).toHaveLength(4);
  for(const [decl,use] of [[all[0]!,all[1]!],[all[2]!,all[3]!]]){
    expect(queryDslReferences({...query,position:use+1})).toMatchObject({declarationRange:{from:decl,to:decl+4},referenceRanges:[{from:use,to:use+4}]});
    expect(planDslRenameEditsResult(query,use+1,"Outer").status).toBe("rejected");
    const rename=planDslRenameEditsResult(query,use+1,"Selected");
    expect(rename.status).toBe("ok");
    if(rename.status==="ok"){
      const edited=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
      expect(await evaluated((await fixture(edited)).semantic.compiled)).toEqual([[[105,0]],[[105,0]]]);
    }
  }
  expect(await evaluated(query.semantic.compiled)).toEqual([[[105,0]],[[105,0]]]);
});

it.each(["Values[Bound]","Items[Bound].xs[Bound]","Mark[Bound]#x"] as const)("#2983 Module numeric index reads the optional binder: %s",async expression=>{
  const raw=["nui 1","record Pack(xs:number[])","module Pattern(Optional:number?) {","  const Values:number[]=[4,5,6]",
    "  const Items:Pack[]=[Pack(xs:[2,3]),Pack(xs:[7,8])]",
    "  for i in range(min:0,max:2,step:1) {","    point Mark=coordinate(x:i+10,y:0)","  }",
    `  point Result=coordinate(x:match Optional {none=>0 some Bound=>${expression}},y:0)`,"}","instance One=Pattern(Optional:1)",""].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const declaration=raw.indexOf("some Bound")+5,uses=[...raw.matchAll(/\bBound\b/g)].slice(1).map(row=>({from:row.index!,to:row.index!+5}));
  expect.soft(queryDslReferences({...query,position:declaration+1})).toMatchObject({declarationRange:{from:declaration,to:declaration+5},referenceRanges:uses});
  for(const range of uses)expect.soft(queryDslDefinition({...query,position:range.from+1})?.declarationRange).toEqual({from:declaration,to:declaration+5});
  expect.soft(planDslRenameEditsResult(query,declaration+1,"Selected")).toMatchObject({status:"ok",plan:{edits:[{from:declaration,to:declaration+5,newText:"Selected",expectedText:"Bound"},...uses.map(range=>({...range,newText:"Selected",expectedText:"Bound"}))]}});
  // #3120: even the binder-free Items[1].xs[1] fails on the unchanged
  // main. Keep both authored occurrences under the Source oracle here;
  // the independent Record-field evaluator defect has its own contract.
  if(expression.startsWith("Items"))return;
  const expected=expression.startsWith("Values")?5:11;
  expect(await evaluated(query.semantic.compiled)).toEqual([[[expected,0]],[[expected,0]]]);
});

it.each(["Values[1]", "Mark[1]#x"] as const)("#2983 constant index control: %s",async expression=>{
  const raw=["nui 1","record Pack(xs:number[])","module Pattern(Optional:number?) {","  const Values:number[]=[4,5,6]",
    "  const Items:Pack[]=[Pack(xs:[2,3]),Pack(xs:[7,8])]",
    "  for i in range(min:0,max:2,step:1) {","    point Mark=coordinate(x:i+10,y:0)","  }",
    `  point Result=coordinate(x:match Optional {none=>0 some Bound=>${expression}},y:0)`,"}","instance One=Pattern(Optional:1)",""].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const expected=expression.startsWith("Values")?5:11;
  expect(await evaluated(query.semantic.compiled)).toEqual([[[expected,0]],[[expected,0]]]);
});

it.each([false,true])("#2983 local selector is lazy and per instance (Module=%s)",async module=>{
  const body=["const Maybe:number?=none","for i in range(min:0,max:2,step:1) {","  point Mark=coordinate(x:i+10,y:0)","}","point Result=coordinate(x:match Maybe {none=>7 some Index=>Mark[Index]#x},y:0)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  expect(await evaluated(query.semantic.compiled)).toEqual([[[7,0]],[[7,0]]]);
});

it.each([
  ["const Choice:Pack=match Input {none=>Pack(xs:[0,0]) some Item=>Pack(xs:[Item,Item+1])}", "Choice.xs[0]"],
  ["const Choice:Num=match Input {none=>Num(value:0) some Item=>Num(value:Item+1)}", "Choice.value"],
  ["const Choice:number[]?=match Input {none=>none some Item=>if(Item>0){[Item+1]}else{[0]}}","(Choice ?? [0])[0]"],
  ["const Source:number[]?=[2,3]\n  const Choice:number=match Source {none=>0 some Item=>Item[1]+Item.length}","Choice"]
] as const)("#2983 authored value match binder in Module: %s", async (expression, read)=>{
  const raw=["nui 1","record Pack(xs:number[])","record Num(value:number)","module Pattern(Input:number?) {", "  "+expression,
    ...(read.startsWith("(")?["  const Resolved:number[]=Choice ?? [0]","  point Result=coordinate(x:Resolved[0],y:0)"]:["  point Result=coordinate(x:"+read+",y:0)"]),
    "}","instance One=Pattern(Input:2)",""].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const [declaration,...uses]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
  expect(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:uses});
  for(const range of uses)expect(queryDslDefinition({...query,position:range.from+1})?.declarationRange).toEqual(declaration);
  const rename=planDslRenameEditsResult(query,declaration!.from+1,"Selected");
  expect(rename).toMatchObject({status:"ok",plan:{edits:[declaration!,...uses].map(range=>({...range,newText:"Selected",expectedText:"Item"}))}});
  if(rename.status==="ok"){
    const edited=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
    const value=read==="Choice"?5:read==="Choice.xs[0]"?2:3;
    expect(await evaluated(query.semantic.compiled)).toEqual([[[value,0]],[[value,0]]]);
    expect(await evaluated((await fixture(edited)).semantic.compiled)).toEqual([[[value,0]],[[value,0]]]);
  }
});

it.each([false,true])("#2983 optional Record binder (Module=%s)",async module=>{
  const body=["const Original:Num?=Num(value:2)","const Chosen:Num=match Original {none=>Num(value:0) some Item=>Item}","point Result=coordinate(x:Chosen.value,y:0)"];
  const raw=["nui 1","record Num(value:number)",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const [declaration,use]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
  expect.soft(queryDslDefinition({...query,position:use!.from+1})?.declarationRange).toEqual(declaration);
  expect.soft(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:[use]});
  expect.soft(planDslRenameEditsResult(query,declaration!.from+1,"Selected")).toMatchObject({status:"ok"});
  expect(await evaluated(query.semantic.compiled)).toEqual([[[2,0]],[[2,0]]]);
});

it.each([false,true])("#2983 optional Record member retains binder and field identity (Module=%s)",async module=>{
  const body=["const Original:Num?=Num(value:2)","const Chosen:Num=match Original {none=>Num(value:0) some Item=>Num(value:Item.value+1)}","point Result=coordinate(x:Chosen.value,y:0)"];
  const raw=["nui 1","record Num(value:number)",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const [declaration,use]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
  expect(queryDslDefinition({...query,position:use!.from+1})?.declarationRange).toEqual(declaration);
  const fieldDecl=raw.indexOf("value:number"),fieldUse=raw.indexOf("Item.value")+5;
  expect(queryDslDefinition({...query,position:fieldUse+1})?.declarationRange).toEqual({from:fieldDecl,to:fieldDecl+5});
  const rename=planDslRenameEditsResult(query,declaration!.from+1,"Selected");expect(rename.status).toBe("ok");
  if(rename.status==="ok"){
    expect(rename.plan.edits).toEqual([declaration!,use!].map(range=>({...range,newText:"Selected",expectedText:"Item"})));
    const edited=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
    expect(await evaluated((await fixture(edited)).semantic.compiled)).toEqual([[[3,0]],[[3,0]]]);
  }
  expect(await evaluated(query.semantic.compiled)).toEqual([[[3,0]],[[3,0]]]);
});

it.each([false,true])("#2983 optional geometry collection receiver identity (Module=%s)",async module=>{
  const body=["const Source:point[]?=[(2,0),(3,0)]","const Value:number=match Source {none=>0 some Item=>Item[1]#x+Item.length}","point Result=coordinate(x:Value,y:0)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const [declaration,...uses]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
  expect.soft(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:uses});
  for(const use of uses)expect.soft(queryDslDefinition({...query,position:use.from+1})?.declarationRange).toEqual(declaration);
  const renamed=planDslRenameEditsResult(query,declaration!.from+1,"Selected");
  expect(renamed.status).toBe("ok");
  if(renamed.status==="ok"){
    expect(renamed.plan.edits).toEqual([declaration!,...uses].map(range=>({...range,newText:"Selected",expectedText:"Item"})));
    const edited=[...renamed.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
    expect(await evaluated((await fixture(edited)).semantic.compiled)).toEqual([[[5,0]],[[5,0]]]);
  }
  expect(await evaluated(query.semantic.compiled)).toEqual([[[5,0]],[[5,0]]]);
});

it.each([true,false])("#2983 optional geometry collection runtime length and lazy none (%s)",async present=>{
  const raw=["nui 1",`const On:boolean=${present}`,"const Source:point[]?=if(On){[(2,0),(3,0)]}else{none}","const Value:number=match Source {none=>7 some Item=>Item[1]#x+Item.length}","point Result=coordinate(x:Value,y:0)",""].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  expect(await evaluated(query.semantic.compiled)).toEqual([[[present?5:7,0]],[[present?5:7,0]]]);
});

it.each([false,true])("#2983 nested projected index resolves both enclosing match binders (Module=%s)", async module=>{
 const body=["const A:number?=1","const B:number?=2","for i in range(min:0,max:4,step:1){","  point Mark=coordinate(x:i,y:0)","}","point Result=coordinate(x:match A {none=>0 some Item=>Mark[match B {none=>Item some Inner=>Inner+Item}]#x},y:0)"];
 const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
 const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 for(const name of ["Item","Inner"]){
   const [declaration,...uses]=[...raw.matchAll(new RegExp("\\b"+name+"\\b","g"))].map(row=>({from:row.index!,to:row.index!+name.length}));
   expect(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:uses});
   for(const use of uses)expect(queryDslDefinition({...query,position:use.from+1})?.declarationRange).toEqual(declaration);
   expect(planDslRenameEditsResult(query,declaration!.from+1,"Selected"+name).status).toBe("ok");
 }
 expect(await evaluated(query.semantic.compiled)).toEqual([[[3,0]],[[3,0]]]);
});

it.each([false,true])("#2983 geometry builtin selected index inherits match scope (Module=%s)",async module=>{
 const body=["const Input:number?=1","point Base=coordinate(x:0,y:0)","for i in range(min:0,max:3,step:1){","  point Mark=coordinate(x:i+10,y:0)","}","point Result=coordinate(x:match Input {none=>0 some Item=>distance(Base,Mark[Item])},y:0)"];
 const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
 const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const [declaration,use]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
 expect(queryDslDefinition({...query,position:use!.from+1})?.declarationRange).toEqual(declaration);
 expect(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:[use]});
 expect(planDslRenameEditsResult(query,declaration!.from+1,"Selected").status).toBe("ok");
 expect(await evaluated(query.semantic.compiled)).toEqual([[[11,0]],[[11,0]]]);
});

it.each([false,true])("#2983 invalid nonoptional match retains diagnostic and cannot navigate to outer name (Module=%s)",async module=>{
 const body=["const A:number=1","const Item:number=9","point Result=coordinate(x:match A {none=>0 some Item=>Item+1},y:Item)"];
 const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
 const query=await fixture(raw);
 expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).not.toHaveLength(0);
 const invalid=raw.indexOf("Item+1");
 expect(queryDslDefinition({...query,position:invalid+1})).toBeNull();
 expect(planDslRenameEditsResult(query,invalid+1,"Selected").status).toBe("rejected");
});

it.each([false,true])("#2983 nested collection literal includes the outer binder in either arm (Module=%s)",async module=>{
 const body=["const A:number?=1","const B:number?=none","const Item:number=99","const Choice:number[]=match A {none=>[0] some Item=>match B {none=>[Item] some Index=>[Item+Index]}}","point Result=coordinate(x:Choice[0],y:Item)"];
 const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
 const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const [outer,declaration,...rest]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
 const uses=rest.slice(0,2),outside=rest[2]!;
 for(const use of uses)expect(queryDslDefinition({...query,position:use.from+1})?.declarationRange).toEqual(declaration);
 expect(queryDslDefinition({...query,position:outside.from+1})?.declarationRange).toEqual(outer);
 expect(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:uses});
 const rename=planDslRenameEditsResult(query,declaration!.from+1,"Selected");expect(rename.status).toBe("ok");
 if(rename.status==="ok"){
   expect(rename.plan.edits).toEqual([declaration!,...uses].map(range=>({...range,newText:"Selected",expectedText:"Item"})));
   const edited=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
   expect(await evaluated((await fixture(edited)).semantic.compiled)).toEqual([[[1,99]],[[1,99]]]);
 }
 expect(await evaluated(query.semantic.compiled)).toEqual([[[1,99]],[[1,99]]]);
});

it.each([false,true])("#2983 self construction input alongside local binder (Module=%s)",async module=>{
 const body=["const A:number?=1","for i in range(min:0,max:3,step:1){","  point Mark=coordinate(x:0,y:i+10)","}","point Result=coordinate(x:0,y:match A {none=>0 some Item=>Mark[Result#input#x+Item]#y})"];
 const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
 const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const [declaration,use]=[...raw.matchAll(/\bItem\b/g)].map(row=>({from:row.index!,to:row.index!+4}));
 expect(queryDslDefinition({...query,position:use!.from+1})?.declarationRange).toEqual(declaration);
 expect(queryDslReferences({...query,position:declaration!.from+1})).toMatchObject({declarationRange:declaration,referenceRanges:[use]});
 expect(planDslRenameEditsResult(query,declaration!.from+1,"Selected").status).toBe("ok");
 // #3125: Root self-input selector execution has a binder-independent failure on
 // unchanged main; Module is the valid runtime control here.
 if(module)expect(await evaluated(query.semantic.compiled)).toEqual([[[0,11]],[[0,11]]]);
});


it.each(["supplied","defaulted","required"] as const)("#2983 authored local match slots in two Module parameter initializers (%s)",async mode=>{
  const defaulted=mode!=="supplied";
  const expr="match Input {none=>0 some Item=>Item+1}";
  const raw=defaulted
    ? ["nui 1",`module Pattern(Input:number?${mode==="required"?"":"=2"},x:number=${expr},y:number=${expr}) {`,"point Result=coordinate(x:x,y:y)","}",mode==="required"?"instance One=Pattern(Input:2)":"instance One=Pattern()"].join("\n")
    : ["nui 1","const Input:number?=2","module Pattern(x:number,y:number) {","point Result=coordinate(x:x,y:y)","}",`instance One=Pattern(x:${expr},y:${expr})`].join("\n");
  const query=await fixture(raw); expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const positions=[...raw.matchAll(/\bItem\b/g)].map(row=>row.index!);
  expect(positions).toHaveLength(4);
  for(const [declaration,use] of [[positions[0]!,positions[1]!],[positions[2]!,positions[3]!]]){
    const range={from:declaration,to:declaration+4},reference={from:use,to:use+4};
    expect(queryDslDefinition({...query,position:use+1})?.declarationRange).toEqual(range);
    expect(queryDslReferences({...query,position:use+1})).toMatchObject({declarationRange:range,referenceRanges:[reference]});
    expect(planDslRenameEditsResult(query,use+1,"Renamed")).toMatchObject({status:"ok",plan:{edits:[{...range,expectedText:"Item",newText:"Renamed"},{...reference,expectedText:"Item",newText:"Renamed"}]}});
  }
  expect(await evaluated(query.semantic.compiled)).toEqual([[[3,3]],[[3,3]]]);
});

it("#2983 saved dependency and default argument match identity",async()=>{
  const raw=["nui 1",'import "./lib.nui" as lib',"instance Seed=lib::Producer()","module Pattern(Input:number?,x:number=match Input {none=>0 some Item=>Item+1}) {","const Out:number=x","export {Out}","}","instance One=Pattern(Input:Seed.Seed)","point Marker=coordinate(x:One.Out,y:0)"].join("\n");
  const library=["nui 1","export module Producer() {","const Seed:number=2","export {Seed}","}"].join("\n");
  const query=await fixture(raw,library);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const declaration=raw.indexOf("some Item")+5,use=raw.indexOf("Item+1");
  expect(queryDslDefinition({...query,position:use+1})?.declarationRange).toEqual({from:declaration,to:declaration+4});
  expect(planDslRenameEditsResult(query,use+1,"Selected").status).toBe("ok");
});

it.each(["scalar","geometry"] as const)("#2983 Module value-for %s body match binder shares authored identity",async kind=>{
  const source=kind==="scalar"?["const xs:number[]=[1,2]","const ys:number[]=for v in xs {match Input {none=>0 some Item=>Item+v}}","point Result=coordinate(x:ys[0],y:0)"]:
    ["const xs:point[]=[(1,0),(2,0)]","const ys:point[]=for v in xs {coordinate(x:match Input {none=>0 some Item=>Item+v#x},y:0)}","point Result=coordinate(x:ys[0]#x,y:0)"];
  const raw=["nui 1","module Pattern() {","const Input:number?=2",...source,"}","instance One=Pattern()"].join("\n");
  const query=await fixture(raw);expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const declaration=raw.indexOf("some Item")+5,use=raw.indexOf("Item+v");
  const range={from:declaration,to:declaration+4},reference={from:use,to:use+4};
  expect(queryDslDefinition({...query,position:use+1})?.declarationRange).toEqual(range);
  expect(queryDslReferences({...query,position:use+1})).toMatchObject({declarationRange:range,referenceRanges:[reference]});
  expect(planDslRenameEditsResult(query,use+1,"Renamed")).toMatchObject({status:"ok",plan:{edits:[{...range,expectedText:"Item",newText:"Renamed"},{...reference,expectedText:"Item",newText:"Renamed"}]}});
  expect(await evaluated(query.semantic.compiled)).toEqual([[[3,0]],[[3,0]]]);
});

const matchFixture="match Input {none=>0 some Item=>Item+1}";
const ownerFixtures=[
 ["record default",[`const Input:number?=2`,`record Pack(x:number=${matchFixture})`,`const P:Pack=Pack()`,`point Result=coordinate(x:P.x,y:0)`]],
 ["record computed",["const Input:number?=2","record Pack(x:number) {","const y:number=match Input {none=>0 some Item=>Item+self.x}","}","const P:Pack=Pack(x:1)","point Result=coordinate(x:P.y,y:0)"]],
 ["nested record default",["record Inner(x:number)","const Input:number?=2",`record Pack(v:Inner=Inner(x:${matchFixture}))`,"const P:Pack=Pack()","point Result=coordinate(x:P.v.x,y:0)"]],
 ["record argument",["record Pack(x:number)","const Input:number?=2","module Nested(r:Pack) {","const X:number=r.x","export {X}","}",`instance N=Nested(r:Pack(x:${matchFixture}))`,"point Result=coordinate(x:N.X,y:0)"]],
 ["root range",["const Input:number?=2",`for i in range(min:0,max:${matchFixture},step:1) {`,"point Mark=coordinate(x:i,y:0)","}","point Result=coordinate(x:Mark[3]#x,y:0)"]],
 ["root if",["const Input:number?=2","if (match Input {none=>false some Item=>Item>1}) {","point Mark=coordinate(x:3,y:0)","}","point Result=coordinate(x:3,y:0)"]],
 ["root carry next",["const Input:number?=2","for i in range(min:0,max:0,step:1) carry Total:number=0 {",`next Total=${matchFixture}`,"}","point Result=coordinate(x:Total,y:0)"]],
 ["Module carry next",["module Pattern() {","const Input:number?=2","for i in range(min:0,max:0,step:1) carry Total:number=0 {",`next Total=${matchFixture}`,"}","point Result=coordinate(x:Total,y:0)","}","instance One=Pattern()"]],
 ["root carry initializer",["const Input:number?=2",`for i in range(min:0,max:0,step:1) carry Total:number=(${matchFixture}) {`,"next Total=Total","}","point Result=coordinate(x:Total,y:0)"]],
 ["root geometry recipe tuple",["const Input:number?=2","line L=segment(start:(0,0),end:(1,0))",`move L(from:(0,0),to:(${matchFixture},0))`,"point Result=from(source:L#start)"]]
] as const;
it.each(ownerFixtures)("#2983 existing typed owner %s publishes local identity",async (_label,body)=>{
 const raw=["nui 1",...body].join("\n"),query=await fixture(raw);
 expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const declaration=raw.indexOf("some Item")+5,use=raw.lastIndexOf("Item");
 const range={from:declaration,to:declaration+4},reference={from:use,to:use+4};
 expect.soft(queryDslDefinition({...query,position:use+1})?.declarationRange).toEqual(range);
 expect.soft(queryDslReferences({...query,position:use+1})).toMatchObject({declarationRange:range,referenceRanges:[reference]});
 expect.soft(planDslRenameEditsResult(query,use+1,"Renamed")).toMatchObject({status:"ok",plan:{edits:[{...range,expectedText:"Item",newText:"Renamed"},{...reference,expectedText:"Item",newText:"Renamed"}]}});
 expect(await evaluated(query.semantic.compiled)).toEqual([[[3,0]],[[3,0]]]);
});

it.each([false,true,"exported"] as const)("#3155 navigation and rename visit inline Record constructor within the collection frame (Module=%s)",async module=>{
  const body=["const Item:number=90","const Input:number?=7","const A:Pack[]=[Pack(xs:[1,2],value:2)]",
    "const B:Pack[]=match Input {none=>A some Item=>[Pack(xs:[Item,Item+1],value:Item)]}",
    "point Result=coordinate(x:B[0].value,y:B[0].xs[1])"];
  const raw=["nui 1","record Pack(xs:number[],value:number)",...(module?[module==="exported"?"export module Pattern(){":"module Pattern(){",...body,"}","instance One=Pattern()"]:body)].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const all=[...raw.matchAll(/\bItem\b/g)].map(row=>row.index!);
  const declarationRange={from:all[1]!,to:all[1]!+4},referenceRanges=all.slice(2).map(from=>({from,to:from+4}));
  for(const range of referenceRanges){
    expect(queryDslDefinition({...query,position:range.from+1})?.declarationRange).toEqual(declarationRange);
    expect(queryDslReferences({...query,position:range.from+1})).toMatchObject({declarationRange,referenceRanges});
  }
  expect(planDslRenameEditsResult(query,all[2]!+1,"Selected")).toMatchObject({status:"ok",plan:{edits:[declarationRange,...referenceRanges].map(range=>({...range,newText:"Selected",expectedText:"Item"}))}});
});

it.each([false,true] as const)("#3155 collection binder declaration, whole alias and index share Source identity (Module=%s)",async module=>{
 const body=["const N:number[]=[90,91]","const K:number[]?=[7,8]","const Items:Pack[]=[Pack(xs:[2,3],value:3)]",
  "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:N,value:N[0])]}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"];
 const raw=["nui 1","record Pack(xs:number[],value:number)",...(module?["module Pattern(){",...body,"}","instance One=Pattern()"]:body)].join("\n");
 const query=await fixture(raw);
 expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 const all=[...raw.matchAll(/\bN\b/g)].map(row=>row.index!);
 const declarationRange={from:all[1]!,to:all[1]!+1},referenceRanges=all.slice(2).map(from=>({from,to:from+1}));
 for(const range of referenceRanges){
  expect(queryDslDefinition({...query,position:range.from})?.declarationRange).toEqual(declarationRange);
  expect(queryDslReferences({...query,position:range.from})).toMatchObject({declarationRange,referenceRanges});
 }
 expect(planDslRenameEditsResult(query,all[2]!,"Selected")).toMatchObject({status:"ok",plan:{edits:[declarationRange,...referenceRanges].map(range=>({...range,newText:"Selected",expectedText:"N"}))}});
});

it.each(["root","example","module"] as const)("#3162 map source binds to the optional collection arm (%s)",async scope=>{
  const body=["const Item:P[]=[P(v:90)]","const A:P[]=[P(v:3)]","const B:P[]=[P(v:11)]","const K:P[]?=if(true){B}",
    "const C:P[]=match K {none=>A some Item=>for p in Item {P(v:p.v)}}","point Result=coordinate(x:C[0].v,y:0)"];
  const raw=["nui 1","record P(v:number)",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const query=await fixture(raw);
  expect(query.semantic.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const all=[...raw.matchAll(/\bItem\b/g)].map(row=>row.index!);
  const declarationRange={from:all[1]!,to:all[1]!+4},referenceRanges=[{from:all[2]!,to:all[2]!+4}];
  expect(queryDslDefinition({...query,position:all[2]!+1})?.declarationRange).toEqual(declarationRange);
  expect(queryDslReferences({...query,position:all[2]!+1})).toMatchObject({declarationRange,referenceRanges});
  expect(planDslRenameEditsResult(query,all[2]!+1,"Selected")).toMatchObject({status:"ok",plan:{edits:[declarationRange,...referenceRanges].map(range=>({...range,newText:"Selected",expectedText:"Item"}))}});
});

import { expect,inject,it } from "vitest";
import { isAbsolute } from "node:path";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildRustEvaluationInput } from "../geometry/rustEvaluationInput";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument,createModuleRuntimeContext,queryMoveElementSource,queryMoveElementDestinations,planMoveElementReferenceProof,queryDslDefinition,queryDslReferences,planDslRenameEditsResult,queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";

const compileModule=async(raw:string,library?:string,allowExistingErrors=false)=>{
  const source={normalizedSource:raw,sourceRevision:31};
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///reader-move/root.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_importer,path)=>library&&path==="./lib.nui"?
      {status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///reader-move/lib.nui"),
        normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("move-readers-v1")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(raw,{preparsed:artifact.parsed,sourceRevision:31,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  if(!allowExistingErrors)expect(compiled.diagnostics.filter(row=>row.severity==="error"),raw).toEqual([]);
  return {source,compiled};
};

const values = async (compiled: ReturnType<typeof compileDslDocument>) => {
  if(!isLastGoodDslDocument(compiled))throw Error("Missing evaluated author document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const elements=compiled.document.elements;
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing independent Rust binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    return [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(buildRustEvaluationInput(elements,options))].map(payload=>{
      const result=evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      return [...result.computedGeometry.values()].flatMap(row=>row.kind==="point"&&row.name==="Result"?[[row.x,row.y]]:[]);
    });
  }finally{await rust.dispose();}
};

it.each(["root","module","saved"] as const)("#3035 binds each carried value to its declaration and moves its reader: %s",async scope=>{
  const rows=["namespace Origin {",
    `  for i in range(min:0,max:1,step:1) carry Sum:number=${scope==="saved"?"Start":"0"} carry Other:number=10 {`,
    "    next Sum=Sum+1", "    next Other=Other+2", "  }",
    "  point Result=coordinate(x: Sum,y: Other)", "}", "namespace Dest {", "}", "namespace Elsewhere {",
    "  for j in range(min:0,max:0,step:1) carry Sum:number=99 carry Other:number=88 {",
    "    next Sum=Sum+3", "    next Other=Other+7", "  }", "}"];
  const library=scope==="saved"?["nui 1","export module Numbers() {"," const Private:number=0"," export {Initial:Private}","}"].join("\n"):undefined;
  const raw=["nui 1",...(scope==="saved"?['import "./lib.nui" as Lib',"instance Seed=Lib::Numbers()"]:[]),
    ...(scope==="root"?rows:[scope==="saved"?"module Pattern(Start:number) {":"module Pattern() {",...rows.map(row=>"  "+row),"}",
      ...(scope==="saved"?["instance One=Pattern(Start:Seed.Initial)","instance Two=Pattern(Start:10)"]:["instance One=Pattern()","instance Two=Pattern()"])]),""].join("\n");
  const {source,compiled}=await compileModule(raw,library);
  const query={source,semantic:{sourceRevision:source.sourceRevision,compiled}};
  const expected=scope==="root"?[[2,14]]:scope==="saved"?[[2,14],[12,14]]:[[2,14],[2,14]];
  expect(await values(compiled)).toEqual([expected,expected]);
  for(const name of ["Sum","Other"]){
    const declaration=raw.indexOf("carry "+name)+6;
    const next=raw.indexOf("next "+name)+5;
    const rhs=raw.indexOf("="+name+"+")+1;
    const final=raw.indexOf((name==="Sum"?"x: ":"y: ")+name)+3;
    const declarationRange={from:declaration,to:declaration+name.length};
    for(const position of [next,rhs,final])expect.soft(queryDslDefinition({...query,position:position+1})?.declarationRange,`${name}:${position}`).toEqual(declarationRange);
    expect.soft(queryDslReferences({...query,position:final+1})?.referenceRanges).toEqual([next,rhs,final].map(from=>({from,to:from+name.length})));
    expect(planDslRenameEditsResult(query,final+1,name==="Sum"?"Other":"Sum").status).toBe("rejected");
    const rename=planDslRenameEditsResult(query,final+1,name+"Renamed");
    expect.soft(rename.status).toBe("ok");
    if(rename.status==="ok"){
      expect.soft(rename.plan.edits).toEqual([declaration,next,rhs,final].map(from=>({from,to:from+name.length,expectedText:name,newText:name+"Renamed"})));
      const renamed=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
      expect(await values((await compileModule(renamed,library)).compiled)).toEqual([expected,expected]);
    }
    const expand=queryDslReferenceSpellingEdits(source,compiled,final+1).expand;
    const qualified=(scope==="root"?"::":"")+"Origin::"+name;
    expect(expand?.newText).toBe(qualified);
    const expanded=raw.slice(0,expand!.from)+expand!.newText+raw.slice(expand!.to);
    const expandedFixture=await compileModule(expanded,library);
    const shorten=queryDslReferenceSpellingEdits(expandedFixture.source,expandedFixture.compiled,final+qualified.length-1).shorten;
    expect(shorten?.newText).toBe(name);
    expect(await values(expandedFixture.compiled)).toEqual([expected,expected]);
  }
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result")+1)!;
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.at(-1)==="Dest")!;
  const reasons:string[]=[]; const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>reasons.push(reason));
  if(scope==="root") {expect(reasons).toEqual(["dependent-operation"]);expect(plan).toBeNull();}
  else {
    expect(reasons).toEqual([]);expect(plan?.candidateSource.normalizedSource??"").toContain("coordinate(x: Origin::Sum,y: Origin::Other)");
    expect(await values(plan!.candidate)).toEqual([expected,expected]);
  }
});


it.each([false,true])("#3035 separate immutable geometry and collection carry source identities (Module=%s)",async module=>{
  const body=["const Seed:point=coordinate(x:3,y:4)","const Empty:number[]=[]",
    "for i in Empty carry Pos:point=Seed carry Items:number[]=[8] {",
    "  next Pos=Pos", "  next Items=Items", "}","const X:number=Pos#x", "const Y:number=Items[0]", "point Result=coordinate(x: X,y: Y)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body)].join("\n");
  const {source,compiled}=await compileModule(raw);
  const query={source,semantic:{sourceRevision:source.sourceRevision,compiled}};
  expect(await values(compiled)).toEqual([[[3,8]],[[3,8]]]);
  for(const name of ["Pos","Items"]){
    const decl=raw.indexOf("carry "+name)+6;
    const next=raw.indexOf("next "+name)+5;const rhs=raw.indexOf("="+name,next)+1;
    const last=raw.lastIndexOf(name);const expected={from:decl,to:decl+name.length};
    for(const from of [next,rhs,last])expect.soft(queryDslDefinition({...query,position:from+1})?.declarationRange,name+":"+from).toEqual(expected);
    expect.soft(queryDslReferences({...query,position:decl+1})?.referenceRanges).toEqual([next,rhs,last].map(from=>({from,to:from+name.length})));
    const rename=planDslRenameEditsResult(query,last+1,name+"After");
    expect(rename.status).toBe("ok");
    if(rename.status==="ok"){
      expect(rename.plan.edits).toEqual([decl,next,rhs,last].map(from=>({from,to:from+name.length,expectedText:name,newText:name+"After"})));
      const renamed=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
      expect(await values((await compileModule(renamed)).compiled)).toEqual([[[3,8]],[[3,8]]]);
    }
  }
});

it.each([false,true])("#3035 empty carry keeps its initial value and authored RHS (Module=%s)",async module=>{
  const body=["const Empty:number[]=[]","namespace Origin {","for i in Empty carry Total:number=7 {"," next Total=Total+i","}",
    "point Result=coordinate(x: Total,y:0)","}"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body)].join("\n");
  const {source,compiled}=await compileModule(raw);
  const query={source,semantic:{sourceRevision:source.sourceRevision,compiled}};
  const decl=raw.indexOf("carry Total")+6, lhs=raw.indexOf("next Total")+5, rhs=raw.indexOf("=Total+")+1, final=raw.lastIndexOf("Total");
  const declarationRange={from:decl,to:decl+5};
  expect(queryDslReferences({...query,position:final+1})).toMatchObject({declarationRange,referenceRanges:[lhs,rhs,final].map(from=>({from,to:from+5}))});
  expect(await values(compiled)).toEqual([[[7,0]],[[7,0]]]);
});

it.each([false,true])("#3035 nested carry references preserve lexical declaration identity (Module=%s)",async module=>{
  const body=["for i in range(min:0,max:1,step:1) carry Outer:number=0 {",
    "  for j in range(min:0,max:1,step:1) carry Inner:number=Outer {",
    "    next Inner=Inner+1","  }","  next Outer=Outer+Inner","}","point Result=coordinate(x:Outer,y:0)"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body)].join("\n");
  const {source,compiled}=await compileModule(raw);const query={source,semantic:{sourceRevision:source.sourceRevision,compiled}};
  for(const name of ["Outer","Inner"]){
    const all=[...raw.matchAll(new RegExp("\\b"+name+"\\b","g"))].map(row=>({from:row.index!,to:row.index!+name.length}));
    const [declarationRange,...referenceRanges]=all;
    for(const ref of referenceRanges)expect(queryDslDefinition({...query,position:ref.from+1})?.declarationRange).toEqual(declarationRange);
    expect(queryDslReferences({...query,position:declarationRange!.from+1})).toMatchObject({declarationRange,referenceRanges});
  }
  expect(await values(compiled)).toEqual([[[6,0]],[[6,0]]]);
});

it("#3035 moves a namespace containing a qualified carried reference without changing either Module occurrence",async()=>{
  const raw=["nui 1","module Pattern() {","  namespace Origin {",
    "    for i in range(min:0,max:1,step:1) carry Sum:number=0 {","      next Sum=Sum+1","    }","  }",
    "  namespace Dest {","    point Marker=coordinate(x:100,y:100)","  }","  namespace Reader {","    point Result=coordinate(x: Origin::Sum,y:0)","  }",
    "}","instance One=Pattern()","instance Two=Pattern()",""].join("\n");
  const {source,compiled}=await compileModule(raw);const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Reader")+11)!;
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.at(-1)==="Dest")!;
  const refusal:string[]=[];const moved=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);expect(moved?.candidateSource.normalizedSource).toContain("coordinate(x: Origin::Sum,y:0)");
  expect(await values(compiled)).toEqual([[[2,0],[2,0]],[[2,0],[2,0]]]);
  expect(await values(moved!.candidate)).toEqual([[[2,0],[2,0]],[[2,0],[2,0]]]);
});

it("#3035 preserves a shadowed outer carry when moving its reader namespace",async()=>{
  const raw=["nui 1","module Pattern() {",
    "  for i in range(min:0,max:1,step:1) carry Sum:number=0 {","    next Sum=Sum+1","  }",
    "  namespace Dest {","    for j in range(min:0,max:1,step:1) carry Sum:number=50 {","      next Sum=Sum+1","    }","  }",
    "  namespace Reader {","    point Result=coordinate(x: Sum,y:0)","  }","}",
    "instance One=Pattern()","instance Two=Pattern()",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Reader")+11)!;
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.at(-1)==="Dest")!;
  const refusal:string[]=[];
  const moved=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);
  expect(moved?.candidateSource.normalizedSource).toContain("coordinate(x: ::Sum,y:0)");
  expect(await values(compiled)).toEqual([[[2,0],[2,0]],[[2,0],[2,0]]]);
  expect(await values(moved!.candidate)).toEqual([[[2,0],[2,0]],[[2,0],[2,0]]]);
  const staleReasons:string[]=[];
  expect(planMoveElementReferenceProof({...source,sourceRevision:source.sourceRevision+1},compiled,target,dest.id,reason=>staleReasons.push(reason))).toBeNull();
  expect(staleReasons).toEqual(["stale"]);
});

it.each([false,true])("#3035 geometry and collection carry receiver spelling (Module=%s)",async module=>{
  const body=["namespace Origin {","  const Seed:point=coordinate(x:3,y:4)","  const Empty:number[]=[]",
    "  for i in Empty carry Pos:point=Seed carry Items:number[]=[8] {","    next Pos=Pos","    next Items=Items","  }",
    "  const X:number=Pos#x","  const Y:number=Items[0]","  const Alias:number[]=Items","  point Result=coordinate(x: X,y: Y)","}"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const {source,compiled}=await compileModule(raw);
  for(const [name,at] of [["Pos",raw.indexOf("Pos#x")],["Items",raw.indexOf("Items[0]")],["Items",raw.lastIndexOf("Items")]] as const){
    const expected=(module?"":"::")+"Origin::"+name;
    const edit=queryDslReferenceSpellingEdits(source,compiled,at+1).expand;
    expect.soft(edit?.newText).toBe(expected);
    if(!edit)continue;
    const changed=raw.slice(0,edit.from)+edit.newText+raw.slice(edit.to);
    const next=await compileModule(changed);
    expect(queryDslReferenceSpellingEdits(next.source,next.compiled,at+expected.length-1).shorten?.newText).toBe(name);
    expect(await values(next.compiled)).toEqual([[[3,8]],[[3,8]]]);
  }
});

it.each([false,true])("#3035 collection alias qualification refuses a shadowing carry (Module=%s)",async module=>{
  const body=["namespace Origin {","  const Empty:number[]=[]","  for i in Empty carry Items:number[]=[8] {","    next Items=Items","  }","}",
    "namespace Dest {","  const Empty:number[]=[]","  for j in Empty carry Items:number[]=[99] {","    next Items=Items","  }",
    "  const Alias:number[]="+(module?"Origin::Items":"::Origin::Items"),"  const Y:number=Alias[0]","  point Result=coordinate(x: 0,y: Y)","}"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()"]:body),""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const at=raw.lastIndexOf("Items");
  const edit=queryDslReferenceSpellingEdits(source,compiled,at+1).shorten;
  expect(edit?.newText).not.toBe("Items");
  if(edit){
    const next=await compileModule(raw.slice(0,edit.from)+edit.newText+raw.slice(edit.to));
    expect(await values(next.compiled)).toEqual([[[0,8]],[[0,8]]]);
  }
  expect(await values(compiled)).toEqual([[[0,8]],[[0,8]]]);
});

it.each([false,true])("#3035 collection carry used as subsequent for source is included in canonical edits (Module=%s)",async module=>{
  const body=["namespace Origin {","  const Empty:number[]=[]",
    "  for i in Empty carry Items:number[]=[8] carry Other:number[]=[99] {",
    "    next Items=Items","    next Other=Other","  }",
    "  for j in Items {","    point Result=coordinate(x:5,y:0)","  }","}"];
  const raw=["nui 1",...(module?["module Pattern() {",...body.map(row=>"  "+row),"}","instance One=Pattern()","instance Two=Pattern()"]:body)].join("\n");
  const {source,compiled}=await compileModule(raw);
  const query={source,semantic:{sourceRevision:source.sourceRevision,compiled}};
  const decl=raw.indexOf("carry Items")+6, next=raw.indexOf("next Items")+5;
  const rhs=raw.indexOf("=Items",next)+1, loop=raw.indexOf("in Items")+3;
  const declarationRange={from:decl,to:decl+5};
  const referenceRanges=[next,rhs,loop].map(from=>({from,to:from+5}));
  expect.soft(queryDslDefinition({...query,position:loop+1})?.declarationRange).toEqual(declarationRange);
  expect.soft(queryDslReferences({...query,position:decl+1})?.referenceRanges).toEqual(referenceRanges);
  for(const caret of [decl,loop]){
    const rename=planDslRenameEditsResult(query,caret+1,"Values");
    expect.soft(rename.status).toBe("ok");
    if(rename.status!=="ok")continue;
    expect.soft(rename.plan.edits).toEqual([declarationRange,...referenceRanges].map(range=>({...range,expectedText:"Items",newText:"Values"})));
    if(rename.plan.edits.length!==4)continue;
    const renamed=[...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),raw);
    const candidate=(await compileModule(renamed)).compiled;
    if(!module)expect(await values(candidate)).toEqual(await values(compiled));
  }
});

it("#3035 geometry carry direct operand reuses the supported root immutable geometry slot",async()=>{
  const raw=["nui 1","namespace Origin {","  const Seed:point=coordinate(x:3,y:4)",
    "  const Empty:number[]=[]","  for i in Empty carry Pos:point=Seed {","    next Pos=Pos","  }",
    "  point Result=from(source: Pos)","}"].join("\n");
  const {source,compiled}=await compileModule(raw);
  const at=raw.lastIndexOf("Pos");
  const expand=queryDslReferenceSpellingEdits(source,compiled,at+1).expand;
  expect(expand?.newText).toBe("::Origin::Pos");
  const expanded=raw.slice(0,expand!.from)+expand!.newText+raw.slice(expand!.to);
  const candidate=await compileModule(expanded);
  expect(queryDslReferenceSpellingEdits(candidate.source,candidate.compiled,at+expand!.newText.length-1).shorten?.newText).toBe("Pos");
  expect(await values(candidate.compiled)).toEqual(await values(compiled));
});

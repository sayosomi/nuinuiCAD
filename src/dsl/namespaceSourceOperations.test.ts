import { compileCanonicalText,compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { expect,it } from "vitest";
import { compileDslDocument,queryDslDefinition,queryDslReferences,queryDslRenameTarget,planDslRenameEditsResult,queryDslReferenceSpellingEdits,verifyGeometryConstConversionSemantics,parseDslSnapshot,queryDslSourceGeometryReferenceCopy,planCoordinateOffsetConversion,queryDslCompletion,dslCompletionInsertionTextFor,queryDslFormatting,queryMoveElementSource,queryMoveElementDestinations,planMoveElementReferenceProof,queryDslEvaluationResult,queryDslGeometryReferenceRetargetTarget,planDslGeometryReferenceRetargetEditsResult } from "@nuinuicad/nui-language";

const fixture=(depth:number)=>{
  const names=Array.from({length:depth},(_,i)=>"N"+i),path=names.length?names.join("::")+"::":"";
  const text=["nui 1","point P=coordinate(x:99,y:0)",...names.map(name=>"namespace "+name+" {"),
    ...(depth?["point P=coordinate(x:1,y:2)"]:[]),"line Edge=segment(start:P,end:(10,2))",
    ...names.map(()=>"}"),"group Selected=["+path+"Edge]","line Reader=segment(start: "+path+"Edge#end,end:(20,3))"].join("\n");
  return {text,path};
};
it.each([0,1,2,4,5].flatMap(depth=>["definition","references","rename","spelling"].map(operation=>({depth,operation}))))("canonical $operation at lexical depth $depth",({depth,operation})=>{
  const {text,path}=fixture(depth),source={normalizedSource:text,sourceRevision:1};
  const compiled=compileDslDocument(text,{sourceRevision:1,namespaceTransition:true});
  expect(compiled.diagnostics).toEqual([]);
  const semantic={sourceRevision:1,sourceText:text,compiled};
  const declaration=text.indexOf("line Edge")+5, group=text.indexOf(path+"Edge]",text.indexOf("group Selected"))+path.length,
    reader=text.lastIndexOf(path+"Edge#end")+path.length;
  const def=queryDslDefinition({source,position:reader+2,semantic});
  const refs=queryDslReferences({source,position:declaration+2,semantic});
  const target=queryDslRenameTarget({source,semantic},declaration+2);
  const plan=planDslRenameEditsResult({source,semantic},declaration+2,"Seam");
  const spelling=queryDslReferenceSpellingEdits(source,compiled,reader+1);
  switch(operation){
    case "definition":expect(def?.declarationRange).toEqual({from:declaration,to:declaration+4});break;
    case "references":expect(refs?.referenceRanges).toEqual([{from:group,to:group+4},{from:reader,to:reader+4}]);break;
    case "rename":{
      expect(target?.oldName).toBe("Edge");expect(plan.status).toBe("ok");
      if(plan.status!=="ok")throw Error("rename rejected");
      expect(plan.plan.edits).toEqual([declaration,group,reader].map(from=>({from,to:from+4,expectedText:"Edge",newText:"Seam"})));
      const candidate=plan.plan.edits.reduceRight((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
      const after=compileDslDocument(candidate,{sourceRevision:2,namespaceTransition:true,assignedStatementIds:compiled.statementMap?.statementIdByStatementIndex,assignedElementIds:compiled.statementMap?.elementIdByStatementIndex});
      expect(after.diagnostics).toEqual([]);
      expect(after.document?.elements.find(element=>element.name==="Seam")?.id)
        .toBe(compiled.document?.elements.find(element=>element.name==="Edge")?.id);
      break;
    }
    case "spelling":expect(spelling.expand).toEqual({from:reader-path.length,to:reader+4,expectedText:path+"Edge",newText:"::"+path+"Edge"});break;
  }
});


it("retains the exact internal mode through a fatal edited revision and recovery, without changing public defaults",()=>{
  const {text}=fixture(5);
  const initial=compileFreshCanonicalText(text,true,true);
  expect(initial.status).toBe("valid");
  expect(initial.doc.namespaceTransition).toBe(true);
  const bad=compileCanonicalText(initial,text.replace("line Edge=", "line Edge=<?>"));
  expect(bad.status).toBe("fatal");
  expect(bad.currentCompiled.namespaceTransition).toBe(true);
  expect(bad.doc).toBe(initial.doc);
  const recovered=compileCanonicalText(bad,text);
  expect(recovered.status).toBe("valid");
  expect(recovered.doc.namespaceTransition).toBe(true);
  expect(recovered.doc.document.elements.find(element=>element.name==="Edge")?.id)
    .toBe(initial.doc.document.elements.find(element=>element.name==="Edge")?.id);
  expect(compileFreshCanonicalText(text).status).toBe("fatal");
});


it("rejects an unsafe compact operand expansion without extending its authored range",()=>{
  const {text,path}=fixture(5);
  const compact=text.replace("start: "+path+"Edge","start:"+path+"Edge");
  const compiled=compileDslDocument(compact,{namespaceTransition:true,sourceRevision:2});
  expect(compiled.diagnostics).toEqual([]);
  const from=compact.lastIndexOf(path+"Edge#end")+path.length;
  expect(queryDslReferenceSpellingEdits({normalizedSource:compact,sourceRevision:2},compiled,from+1).expand).toBeUndefined();
});

it("renames namespace and geometry-set declarations as source symbols, not runtime containers",()=>{
  const {text}=fixture(5);
  const raw=text+"\ngroup Composite=[Selected]\ngroup Wild=N0::*";
  const source={normalizedSource:raw,sourceRevision:3};
  const compiled=compileDslDocument(raw,{namespaceTransition:true,sourceRevision:3});
  expect(compiled.diagnostics).toEqual([]);
  const semantic={sourceRevision:3,sourceText:raw,compiled};
  const ns=raw.indexOf("namespace N0")+10,group=raw.indexOf("group Selected")+6;
  for(const [at,name,expected] of [[ns,"Pattern", [...raw.matchAll(/N0/g)].map(match=>match.index)],
    [group,"Finish",[group,raw.lastIndexOf("Selected")]]] as const){
    const plan=planDslRenameEditsResult({source,semantic},at+1,name);
    expect(plan.status).toBe("ok");
    if(plan.status!=="ok")throw Error("source rename failed");
    expect(plan.plan.edits.map(edit=>edit.from)).toEqual(expected);
    const changed=plan.plan.edits.reduceRight((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),raw);
    const after=compileDslDocument(changed,{namespaceTransition:true,sourceRevision:4});
    expect(after.diagnostics).toEqual([]);
  }
  expect(planDslRenameEditsResult({source,semantic},ns+1,"P").status).toBe("rejected");
  expect(planDslRenameEditsResult({source,semantic},group+1,"P").status).toBe("rejected");
});

it("does not turn an ordinary const/drawable conversion into an implicit wildcard-set change",()=>{
  const base="nui 1\nnamespace N {\npoint A=coordinate(x:1,y:2)\n}\nnamespace O {\npoint B=coordinate(x:3,y:4)\n}\ngroup G=N::*";
  const compile=(text:string)=>{
    const source={normalizedSource:text,sourceRevision:8};
    const preparsed=parseDslSnapshot(source,true,true);
    return{source,compiled:compileDslDocument(text,{namespaceTransition:true,sourceRevision:8,preparsed,
      assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"const-proof:"+i]))})};
  };
  const input=compile(base);
  expect(input.compiled.diagnostics).toEqual([]);
  const used=verifyGeometryConstConversionSemantics(input.source,input.compiled,base.indexOf("point A")+6,"to-const");
  expect(used.status).toBe("rejected");
  const separate=verifyGeometryConstConversionSemantics(input.source,input.compiled,base.indexOf("point B")+6,"to-const");
  expect(separate.status).toBe("candidate");
  const constText=base.replace("point A=","const A:point=");
  const value=compile(constText);
  expect(value.compiled.diagnostics).toEqual([]);
  expect(verifyGeometryConstConversionSemantics(value.source,value.compiled,constText.indexOf("const A")+6,"to-drawable").status).toBe("rejected");
});

it("copies compiler-proved reference spellings in arbitrary namespace and Module roots",()=>{
  const text=["nui 1","point P=coordinate(x:99,y:0)","module M() {",
    "point P=coordinate(x:1,y:2)",...Array.from({length:5},(_,i)=>"namespace N"+i+" {"),
    "point P=coordinate(x:3,y:4)","point Use=offset(from: ::P,dx:0,dy:0)",
    ...Array(5).fill("}"),"}","instance Check=M()"].join("\n");
  const source={normalizedSource:text,sourceRevision:3};
  const compiled=compileDslDocument(text,{namespaceTransition:true,sourceRevision:3});
  expect(compiled.diagnostics).toEqual([]);
  const use=text.indexOf("::P")+2;
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,use)).toEqual([{text:"::P",kind:"full"}]);
  const declaration=text.indexOf("point P=coordinate(x:3")+6;
  const choices=queryDslSourceGeometryReferenceCopy(source,compiled,declaration);
  expect(choices[0]).toEqual({text:"::N0::N1::N2::N3::N4::P",kind:"full"});
  expect(choices).toContainEqual({text:"P",kind:"equivalent"});
});

it.each([0,1,5])("keeps symbolic point conversions and set selection at namespace depth %i",depth=>{
  const text=["nui 1","point Base=coordinate(x:10,y:20)",...Array.from({length:depth},(_,i)=>"namespace N"+i+" {"),
    "point Target=coordinate(x: ::Base#x + 3,y: ::Base#y + 4)",
    "point Reader=offset(from: Target,dx:1,dy:0)",...Array(depth).fill("}"),
    "group Selected=["+(depth?Array.from({length:depth},(_,i)=>"N"+i).join("::")+"::":"")+"Target]"].join("\n");
  const source={normalizedSource:text,sourceRevision:4};
  const compiled=compileDslDocument(text,{namespaceTransition:true,sourceRevision:4});
  expect(compiled.diagnostics).toEqual([]);
  const caret=text.indexOf("point Target")+6;
  const forward=planCoordinateOffsetConversion(source,compiled,caret,caret,"to-offset");
  expect(forward.status).toBe("planned");
  if(forward.status!=="planned")throw Error("point conversion rejected");
  const next=forward.plan.candidate.spans.sourceMap.source;
  expect(next).toContain("offset(from: ::Base, dx: 3,dy: 4)");
  const after=forward.plan.candidate;
  expect(after.namespaceTransition).toBe(true);
  const reverse=planCoordinateOffsetConversion({normalizedSource:next,sourceRevision:after.spans.sourceMap.sourceRevision},after,caret,caret,"to-coordinate");
  expect(reverse.status).toBe("planned");
});

it("completes exact qualified geometry through an arbitrary namespace path",()=>{
  const names=Array.from({length:5},(_,i)=>"N"+i),path=names.join("::")+"::";
  const text=["nui 1",...names.map(name=>"namespace "+name+" {"),
    "point P=coordinate(x:3,y:4)","line NotPoint=segment(start:(0,0),end:(1,0))",
    ...names.map(()=>"}"),"point Use=offset(from: "+path+"P,dx:0,dy:0)"].join("\n");
  const source={normalizedSource:text,sourceRevision:2};
  const compiled=compileDslDocument(text,{namespaceTransition:true,sourceRevision:2});
  expect(compiled.diagnostics).toEqual([]);
  const position=text.lastIndexOf(path+"P")+"N0::".length;
  const result=queryDslCompletion({source,position,semantic:{sourceRevision:2,compiled}});
  const candidate=result?.candidates.find(candidate=>candidate.label==="N1::N2::N3::N4::P");
  expect(candidate).toBeDefined();
  if(!result || !candidate) throw Error("missing completion");
  const range=result.replacementRange;

  const inserted=text.slice(0,range.from)+dslCompletionInsertionTextFor(candidate,result.category,range,text)+text.slice(range.to);
  expect(inserted).toBe(text);
  expect(compileDslDocument(inserted,{namespaceTransition:true}).diagnostics).toEqual([]);
  expect(result?.candidates.some(candidate=>candidate.label.includes("NotPoint"))).toBe(false);
});


it("formats nested namespaces without changing qualified references or membership",()=>{
  const {text,path}=fixture(5);
  const input=text.replace("line Edge=", "// keep comment\nline Edge=");
  const edits=queryDslFormatting({normalizedSource:input,options:{tabSize:2,insertSpaces:true}});
  const formatted=edits.reduceRight((value,edit)=>value.slice(0,edit.range.from)+edit.newText+value.slice(edit.range.to),input);
  expect(formatted).toContain("          // keep comment");
  expect(formatted).toContain("          line Edge");
  expect(formatted).toContain(path+"Edge#end");
  expect(compileDslDocument(formatted,{namespaceTransition:true}).diagnostics).toEqual([]);
});

it.each([0,1,5])("inspects the exact numeric binding at lexical depth %i",depth=>{
  const text=["nui 1","const Total:number=99",...Array.from({length:depth},(_,i)=>"namespace N"+i+" {"),
    ...(depth?["const Total:number=12"]:[]),"const Read:number=Total+3",...Array(depth).fill("}")].join("\n");
  const compiled=compileFreshCanonicalText(text,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  const line=text.split("\n").findIndex(line=>line.includes("const Read"));
  const target=queryDslEvaluationResult(compiled,{line,character:7});
  expect(target).not.toBeNull();
  expect(target?.expression).toBe("Total+3");
});

it.each(["none","wildcard","explicit"] as const)("moves a drawable through deep lexical scopes, preserving membership=%s", selected=>{
  const text=["nui 1",...Array.from({length:5},(_,i)=>"namespace N"+i+" {"),
    "point P=coordinate(x:1,y:2)",...Array(5).fill("}"),"namespace Destination {","point Q=coordinate(x:3,y:4)","}","line Reader=segment(start: N0::N1::N2::N3::N4::P,end:(9,8))",
    ...(selected==="wildcard"?["group Selected=N0::N1::N2::N3::N4::*"]:selected==="explicit"?["group Selected=[N0::N1::N2::N3::N4::P]"]:[])].join("\n");
  const source={normalizedSource:text,sourceRevision:1},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{sourceRevision:1,namespaceTransition:true,preparsed:parsed,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"move:"+i]))});
  expect(compiled.diagnostics).toEqual([]);
  const target=queryMoveElementSource(source,compiled,text.indexOf("point P")+6);
  expect(target).not.toBeNull();
  const destination=queryMoveElementDestinations(compiled,target!).find(row=>row.path.at(-1)==="Destination");
  expect(destination).toBeDefined();
  const reasons:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,destination!.id,reason=>reasons.push(reason));
  if(selected==="wildcard") expect(plan).toBeNull();
  else {
    expect(reasons).toEqual([]);
    expect(plan?.candidateSource.normalizedSource).toContain("::Destination::P");
    if(selected==="explicit")expect(plan?.candidateSource.normalizedSource).toContain("group Selected=[::Destination::P]");
  }
});

it.each([false,true])("bulk reference replacement verifies source-only namespace and refuses implicit membership change=%s",selected=>{
  const path="N0::N1::N2::N3::N4::";
  const text=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)",
    ...Array.from({length:5},(_,i)=>"namespace N"+i+" {"),"point C=coordinate(x:10,y:0)",...Array(5).fill("}"),
    "line Segment=segment(start: A,end:B)","line Another=segment(start: A,end:(4,7))",
    ...(selected?["group Selected=[A]"]:[])].join("\n");
  const compiled=compileFreshCanonicalText(text,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  const source={normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},snapshot={source,semantic:{sourceRevision:source.sourceRevision,sourceText:text,compiled}};
  const at=text.indexOf("start: A")+7,target=queryDslGeometryReferenceRetargetTarget(snapshot,at);
  if(selected){expect(target).toBeNull();return;}
  expect(target).not.toBeNull();
  const chosen=target?.candidates.find(row=>row.name==="C");
  expect(chosen).toBeDefined();
  const plan=planDslGeometryReferenceRetargetEditsResult(snapshot,at,chosen!.identity);
  expect(plan.status).toBe("ok");
  if(plan.status==="ok")expect(plan.plan.edits.map(edit=>edit.newText)).toEqual([path+"C",path+"C"]);
});

it("direct Module backing F2 relocation keeps canonical identity with an unrelated namespace",()=>{
  const source=["nui 1","namespace N {","point Extra=coordinate(x:0,y:0)","}","module Values() {","export {",
    "const Flag:boolean=true,","const Cap:number=7,","const OtherPoints:number[]=[1,4],","const Points:number[]=[3,7],",
    "const Count:number=Points.length","}","}","instance Use=Values()","point Read=coordinate(x:Use.Points.length,y:Use.Count)"].join("\n");
  const state=compileFreshCanonicalText(source,true,true),compiled=state.doc;
  const id=(document:typeof compiled,name:string)=>document.statementMap?.statementIdByStatementIndex?.get(document.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name===name));
  const revision=compiled.spans.sourceMap.sourceRevision;
  const plan=planDslRenameEditsResult({source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled}},source.indexOf("Points:number[]=[3,7]")+1,"NewPoints");
  expect(plan.status).toBe("ok");
  if(plan.status!=="ok")throw Error("rename rejected");
  const next=[...plan.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
  const after=compileCanonicalText(state,next);
  expect(after.status).toBe("valid");expect(id(compiled,"Points")).toBeDefined();
  expect(id(after.doc,"NewPoints")).toBe(id(compiled,"Points"));
  expect(["Flag","Cap","OtherPoints","Count"].map(name=>id(after.doc,name))).toEqual(["Flag","Cap","OtherPoints","Count"].map(name=>id(compiled,name)));
});

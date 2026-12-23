import { compileCanonicalText,compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { expect,it } from "vitest";
import { compileDslDocument,queryDslDefinition,queryDslReferences,queryDslRenameTarget,planDslRenameEditsResult,queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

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

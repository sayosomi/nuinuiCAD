import { describe, expect, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, queryDslDefinition, queryDslReferences, planDslRenameEditsResult
} from "@nuinuicad/nui-language";

const snapshot = (source: string) => {
  const sourceRevision = 1;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  const compiled = compileDslDocument(source, {
    preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `collection-argument:${index}`]))
  });
  return { source: { normalizedSource: source, sourceRevision }, semantic: { sourceRevision, sourceText: source, compiled } };
};
const errors = (source: ReturnType<typeof snapshot>) => source.semantic.compiled.diagnostics.filter(item => item.severity === "error");
const range = (from: number, name: string) => ({ from, to: from + name.length });
const apply = (source: string, edits: readonly {from:number;to:number;newText:string}[]) =>
  [...edits].sort((a,b)=>b.from-a.from).reduce((text, edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);

describe("#3103 Module collection argument source occurrences", () => {
  it.each([
    ["point[]", "point P=coordinate(x:13,y:0)", "P"],
    ["line[]", "line P=segment(start:(0,0),end:(10,0))", "P"],
    ["path[]", "line P=segment(start:(0,0),end:(10,0))", "P"],
    ["number[]", "", "13"],
    ["boolean[]", "", "true"],
    ["string[]", "", '"hello"'],
    ["choice(left,right)[]", "", "@left"],
    ["number?[]", "", "none"],
    ["Packet[]", "record Packet(value:number)\nconst P:Packet=Packet(value:13)", "P"],
    ["number[]?", "", "13"]
  ])("tracks exact %s argument identity for two instances", (type, ingredients, member) => {
    const source = `nui 1
${ingredients}
module Relay(input:${type}) {
  const Alias:${type}=input
}
const items:${type}=[${member}]
instance A=Relay(input:items)
instance B=Relay(input:items)`;
    const state = snapshot(source), definition = range(source.indexOf("const items")+6,"items");
    const argumentsAt = [...source.matchAll(/input:items/g)].map(match=>range(match.index+6,"items"));
    expect(errors(state)).toEqual([]);
    for(const argument of argumentsAt) expect(queryDslDefinition({...state,position:argument.from+1})).toMatchObject({
      declarationRange:definition, referenceRange:argument
    });
    expect(queryDslReferences({...state,position:definition.from+1})).toMatchObject({
      declarationRange:definition,referenceRanges:argumentsAt
    });
    const result=planDslRenameEditsResult(state,definition.from+1,"renamed");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")return;
    const changed=apply(source,result.plan.edits);
    expect(changed).toBe(source.replace("const items:","const renamed:").replaceAll("input:items","input:renamed"));
    expect(errors(snapshot(changed))).toEqual([]);
  });

  it.each([["number[]","[13]"],["point[]","[(13,0)]"],["number[]?","[13]"]])("keeps namespace segments, shorthand label and caller value roles distinct for %s",(type,initializer)=>{
    const source=`nui 1
module Relay(items:${type}) {
  const Alias:${type}=items
}
namespace N {
  const items:${type}=${initializer}
  instance A=Relay(items)
}
instance B=Relay(items: ::N::items)`;
    const state=snapshot(source), declared=range(source.indexOf("const items")+6,"items");
    const shorthand=range(source.indexOf("Relay(items)",source.indexOf("instance A"))+"Relay(".length,"items");
    const qualified=range(source.lastIndexOf("items"),"items");
    expect(errors(state)).toEqual([]);
    expect(queryDslDefinition({...state,position:qualified.from+1})).toMatchObject({declarationRange:declared,referenceRange:qualified});
    expect(queryDslReferences({...state,position:declared.from+1})).toMatchObject({referenceRanges:[shorthand,qualified]});
    const result=planDslRenameEditsResult(state,declared.from+1,"renamed");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")return;
    const changed=apply(source,result.plan.edits);
    expect(changed).toContain(`const renamed:${type}`);
    expect(changed).toMatch(/Relay\(items:\s*renamed\)/);
    expect(changed).toContain("::N::renamed");
    expect(changed).toContain(`module Relay(items:${type})`);
    expect(errors(snapshot(changed))).toEqual([]);
  });

  it("includes forwarded collection parameters without capturing the callee parameter label",()=>{
    const source=`nui 1
module Relay(input:number[]) {
  const Alias:number[]=input
}
module Outer(items:number[]) {
  instance A=Relay(input:items)
  const Alias:number[]=items
}
instance B=Outer(items:[13])`;
    const state=snapshot(source), decl=range(source.indexOf("Outer(items")+"Outer(".length,"items");
    const forwarded=range(source.indexOf("input:items")+6,"items");
    expect(errors(state)).toEqual([]);
    expect(queryDslDefinition({...state,position:forwarded.from+1})).toMatchObject({declarationRange:decl});
    const result=planDslRenameEditsResult(state,decl.from+1,"numbers");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")return;
    const changed=apply(source,result.plan.edits);
    expect(changed).toBe(source.replace("Outer(items","Outer(numbers").replace("input:items","input:numbers").replace("[]=items","[]=numbers").replace("Outer(items:[13])","Outer(numbers:[13])"));
    expect(errors(snapshot(changed))).toEqual([]);
  });

  it.each(["point","line","path"].flatMap(type=>["none","geometry"].flatMap(value=>[false,true].map(namespace=>({type,value,namespace})))))
  ("tracks the authored optional $type value in literal collection arguments ($value, namespace=$namespace)",({type,value,namespace})=>{
    const primitive=type==="point"?"point P=coordinate(x:13,y:0)":"line P=segment(start:(0,0),end:(13,0))";
    const source=[
      "nui 1",primitive,
      "module Relay(input:"+type+"?[]) {",
      " const Alias:"+type+"?[]=input",
      " export {out:Alias}","}",
      ...(namespace?["namespace N {"]:[]),
      "const v:"+type+"?="+(value==="none"?"none":"P"),
      ...(namespace?["}"]:[]),
      "instance A=Relay(input:["+(namespace?"::N::":"")+"v])",
      "instance B=Relay(input:["+(namespace?"::N::":"")+"v])",
      "point Marker=coordinate(x:A.out.length,y:B.out.length)"
    ].join("\n");
    const state=snapshot(source);
    expect(errors(state)).toEqual([]);
    const declaration=range(source.indexOf("const v")+6,"v");
    const members=[...source.matchAll(/v\]/g)].map(match=>range(match.index,"v"));
    expect(members).toHaveLength(2);
    for(const member of members)expect.soft(queryDslDefinition({...state,position:member.from})).toMatchObject({
      declarationRange:declaration,referenceRange:member
    });
    expect.soft(queryDslReferences({...state,position:declaration.from})).toMatchObject({
      declarationRange:declaration,referenceRanges:members
    });
    for(const offset of [declaration.from,members[0]!.from]){
      const rename=planDslRenameEditsResult(state,offset,"renamed");
      expect.soft(rename.status).toBe("ok");
      if(rename.status==="ok"){
        const changed=apply(source,rename.plan.edits);
        expect(changed).toBe(source.replace("const v:","const renamed:").replaceAll("v]","renamed]"));
        expect(errors(snapshot(changed))).toEqual([]);
      }
    }
  });

  it("indexes literal scalar and geometry member references without creating a declaration for literals",()=>{
    const source=`nui 1
module Relay(numbers:number[],points:point[]) {
  const Numbers:number[]=numbers
  const Points:point[]=points
}
const value:number=13
point P=coordinate(x:3,y:4)
instance A=Relay(numbers:[value,17],points:[P,(3,4)])`;
    const state=snapshot(source);
    expect(errors(state)).toEqual([]);
    for(const [name,decl,member] of [
      ["value",source.indexOf("const value")+6,source.indexOf("[value")+1],
      ["P",source.indexOf("point P")+6,source.indexOf("[P,")+1]
    ] as const){
      expect(queryDslDefinition({...state,position:member})).toMatchObject({declarationRange:range(decl,name)});
      expect(queryDslReferences({...state,position:decl})).toMatchObject({referenceRanges:[range(member,name)]});
    }
    expect(queryDslDefinition({...state,position:source.indexOf(",17")+1})).toBeNull();
    const pointBinding=state.semantic.compiled.moduleSemanticAnalysis?.instances[0]?.parameterBindings[1];
    expect(pointBinding?.value).toBeNull();
    expect(pointBinding?.sourceGeometryCollectionReferences).toHaveLength(1);
    expect(pointBinding?.sourceGeometryCollectionReferences?.[0]?.resolution).toBe("resolved");
    const renamedPoint=planDslRenameEditsResult(state,source.indexOf("point P")+6,"Renamed");
    expect(renamedPoint.status).toBe("ok");
    if(renamedPoint.status==="ok"){
      const changed=apply(source,renamedPoint.plan.edits);
      expect(changed).toContain("points:[Renamed,(3,4)]");
      expect(errors(snapshot(changed))).toEqual([]);
    }
  });
  it("indexes a valid public geometry collection argument by the public slot, not the homonymous caller declaration",()=>{
    const source=`nui 1
module Relay(input:point[]) {
  const Alias:point[]=input
  export {out:Alias}
}
module Producer() {
  const values:point[]=[(1,2)]
  export {items:values}
}
const items:point[]=[(9,9)]
instance P=Producer()
instance A=Relay(input:P.items)
instance B=Relay(input:items)
point Marker=coordinate(x:A.out[0]#x,y:B.out[0]#x)`;
    const state=snapshot(source);
    expect(errors(state)).toEqual([]);
    const slot=range(source.indexOf("items:values"),"items"), member=range(source.indexOf("P.items")+2,"items");
    const local=range(source.indexOf("const items")+6,"items"), localArg=range(source.lastIndexOf("input:items")+6,"items");
    expect(queryDslDefinition({...state,position:member.from+1})).toMatchObject({declarationRange:slot,referenceRange:member});
    expect(queryDslReferences({...state,position:slot.from+1})).toMatchObject({referenceRanges:[member]});
    expect(queryDslReferences({...state,position:local.from+1})).toMatchObject({referenceRanges:[localArg]});
    for(const position of [slot.from+1,member.from+1]){
      const rename=planDslRenameEditsResult(state,position,"published");
      expect(rename.status,JSON.stringify(rename)).toBe("ok");
      if(rename.status==="ok"){
        expect(rename.plan.edits.map(({from,to})=>({from,to}))).toEqual([slot,member]);
        const changed=apply(source,rename.plan.edits);
        expect(errors(snapshot(changed))).toEqual([]);
      }
    }
  });

  it("keeps a valid public geometry literal member and its receiver linked to exact source identities",()=>{
    const source=`nui 1
module Relay(input:point[]) {
  const Alias:point[]=input
  export {out:Alias}
}
module Producer() {
  point val=coordinate(x:13,y:0)
  export {value:val}
}
const value:number=99
instance p=Producer()
instance A=Relay(input:[p.value])
point Marker=coordinate(x:A.out[0]#x,y:value)`;
    const state=snapshot(source);
    expect(errors(state)).toEqual([]);
    const slot=range(source.indexOf("value:val"),"value"), member=range(source.indexOf("p.value")+2,"value");
    const local=range(source.indexOf("const value")+6,"value"), localRead=range(source.lastIndexOf("value"),"value");
    expect(queryDslDefinition({...state,position:member.from+1})).toMatchObject({declarationRange:slot,referenceRange:member});
    expect(queryDslReferences({...state,position:slot.from+1})).toMatchObject({referenceRanges:[member]});
    expect(queryDslReferences({...state,position:local.from+1})).toMatchObject({referenceRanges:[localRead]});
    const receiver=range(source.indexOf("instance p")+9,"p"), use=range(source.indexOf("p.value"),"p");
    expect(queryDslDefinition({...state,position:use.from})).toMatchObject({declarationRange:receiver,referenceRange:use});
    for(const position of [slot.from+1,member.from+1]){
      const rename=planDslRenameEditsResult(state,position,"published");
      expect(rename.status,JSON.stringify(rename)).toBe("ok");
      if(rename.status==="ok"){
        expect(rename.plan.edits.map(({from,to})=>({from,to}))).toEqual([slot,member]);
        expect(errors(snapshot(apply(source,rename.plan.edits)))).toEqual([]);
      }
    }
    const binding=state.semantic.compiled.moduleSemanticAnalysis?.instances[1]?.parameterBindings[0];
    expect(binding?.value).toBeNull();
    expect(binding?.sourceGeometryCollectionReferences?.[0]?.target?.kind).toBe("deferredModuleExport");
  });

  it("does not invent a public member occurrence for a private or unknown inline geometry reference",()=>{
    for (const name of ["hidden","missing"]) {
      const source=`nui 1
module Relay(input:point[]) {
 const Alias:point[]=input
}
module Producer() {
  point hidden=coordinate(x:13,y:0)
}
instance p=Producer()
instance A=Relay(input:[p.${name}])`;
      const state=snapshot(source);
      const member=source.indexOf("p."+name)+2;
      expect(queryDslDefinition({...state,position:member+1})).toBeNull();
      const privateDecl=source.indexOf("point hidden")+6;
      expect(queryDslReferences({...state,position:privateDecl+1})?.referenceRanges??[]).toEqual([]);
    }
  });

});

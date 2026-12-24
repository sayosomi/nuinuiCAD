import { describe, expect, it } from "vitest";
import { identifierStructuredProofs, identifierAdditionalStructuredProofs, identifierIndexedAndLocalProofs } from "../../test-support/identifierConstructionProofs";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslReferenceSpellingEdits } from "./dslReferenceSpellingQuery";
import { createDslSemanticOccurrenceIndex,dslSemanticReferenceOccurrenceAt,dslSemanticIdentityKey } from "./dslSemanticOccurrenceIndex";

const fixtures=[...identifierStructuredProofs,...identifierAdditionalStructuredProofs,...identifierIndexedAndLocalProofs];
const prepare=(fixtureId:string)=>{
  const fixture=fixtures.find(item=>item.id===fixtureId)!;
  return fixture.base+"\n"+fixture.source.replace(/(?<!:):(?=[A-Z])/g,": ");
};
const compile=(normalizedSource:string)=>{
  const source={normalizedSource,sourceRevision:28},parsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(normalizedSource,{sourceRevision:28,preparsed:parsed,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"structured:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  return {source,compiled,index:createDslSemanticOccurrenceIndex(compiled)};
};
const rangeAt=(text:string,line:number,token:string,ordinal=0)=>{
  const lines=text.split("\n"),row=lines[line-1]!;
  let at=-1;
  for(let i=0;i<=ordinal;i++){at=row.indexOf(token,at+1);expect(at).toBeGreaterThanOrEqual(0);}
  const from=lines.slice(0,line-1).join("\n").length+1+at;
  return {from,to:from+token.length};
};

type Witness=readonly [id:string,line:number,token:string,long:string,ordinal?:number];
const witnesses:readonly Witness[]=[
  ["structure.namespace-sets-output",9,"Origin","::Part::Origin"],
  ["structure.namespace-sets-output",15,"Spacing","::Spacing"],
  ["structure.namespace-sets-output",16,"All","::All"],
  ["structure.namespace-sets-output",16,"Part::Origin","::Part::Origin"],
  ["structure.namespace-sets-output",16,"Spacing","::Spacing"],
  ["structure.namespace-sets-output",18,"Page","::Page"],
  ["structure.namespace-sets-output",18,"Draft","::Draft"],
  ["structure.namespace-sets-output",18,"Spacing","::Spacing"],
  ["structure.namespace-sets-output",19,"Page","::Page"],
  ["structure.namespace-sets-output",19,"Draft","::Draft"],
  ["structure.namespace-sets-output",19,"Spacing","::Spacing"],
  ["structure.module-record-export",12,"Data","::Data"],
  ["structure.module-record-export",12,"Origin","::Origin"],
  ["structure.scalar-control-and-collection",6,"Series","::Series"],
  ["structure.scalar-control-and-collection",6,"Count","::Count"],
  ["structure.scalar-control-and-collection",7,"Count","::Count"],
  ["structure.scalar-control-and-collection",8,"Optional","::Optional"],
  ["structure.scalar-control-and-collection",8,"Count","::Count",1],
  ["structure.scalar-control-and-collection",9,"Mode","::Mode"],
  ["structure.scalar-control-and-collection",10,"Flag","::Flag"],
  ["structure.scalar-control-and-collection",10,"Matched","::Matched"],
  ["structure.scalar-control-and-collection",12,"Origin","::Origin"],
  ["structure.scalar-control-and-collection",12,"Count","::Count",1],
  ["structure.carry",6,"Sum","::Sum"],
  ["structure.qualified-values-properties",5,"Start","::Area::Start"],
  ["structure.qualified-values-properties",5,"Ratio","::Ratio"],
  ["structure.qualified-values-properties",7,"Area::Edge","::Area::Edge"],
  ["structure.qualified-values-properties",8,"Area::Edge","::Area::Edge"],
  ["structure.qualified-values-properties",16,"Data","::Data"],
  ["structure.qualified-values-properties",17,"Maybe","::Maybe"],
  ["structure.qualified-values-properties",18,"Area::Edge","::Area::Edge"],
  ["structure.public-layer-and-direct-const",11,"Shape","::Shape"],
  ["structure.public-layer-and-direct-const",13,"Page","::Page"],
  ["structure.extract-style-layer",10,"Rail","::Rail"],
  ["structure.extract-style-layer",10,"A","::A"],
  ["structure.extract-style-layer",10,"B","::B"],
  ["structure.extract-style-layer",11,"A","::A"],
  ["structure.extract-style-layer",12,"Mirror","::Mirror"],
  ["structure.collection-for",3,"Values","::Values"],
  ["structure.collection-for",6,"Values","::Values"],
  ["structure.indexed-record-field",5,"Items","::Items"],
  ["structure.indexed-record-field",5,"Index","::Index",1],
  ["structure.record-default",3,"Initial","::Initial"],
  ["structure.record-default",5,"Initial","::Initial"]
];
const terminalOffset=(path:string)=>{
  const separator=path.lastIndexOf("::");
  return separator<0?Math.min(1,path.length-1):separator+2;
};
describe("reference spelling: independent structured authored witnesses",()=>{
  for(const [id,line,token,long,ordinal] of witnesses)it(`${id}:${line} ${token} #${ordinal??0}`,()=>{
    const text=prepare(id),range=rangeAt(text,line,token,ordinal);
    const initial=compile(text);
    const offset=range.from+Math.max(0,terminalOffset(token));
    const result=queryDslReferenceSpellingEdits(initial.source,initial.compiled,offset);
    expect(result.expand).toEqual({...range,expectedText:token,newText:long});
    const edited=text.slice(0,range.from)+long+text.slice(range.to);
    const expanded=compile(edited),position=range.from+terminalOffset(long);
    expect(queryDslReferenceSpellingEdits(expanded.source,expanded.compiled,position).shorten).toEqual({
      from:range.from,to:range.from+long.length,expectedText:long,newText:token
    });
    const left=dslSemanticReferenceOccurrenceAt(initial.compiled,initial.index,offset);
    const right=dslSemanticReferenceOccurrenceAt(expanded.compiled,expanded.index,position);
    expect(left?.kind).toBe("reference");expect(right?.kind).toBe("reference");
    expect(dslSemanticIdentityKey(right!.identity)).toBe(dslSemanticIdentityKey(left!.identity));
  });
});

// #2985: pure namespace/geometry set/apply accept both authorings, but
// existing spelling commands do not admit these positions. Drawing
// bracket/suffix attributes are different: their grammar accepts bare names.
const selectionBase=["nui 1","layer Draft","style Ink {"," width: 2px,","}",
  "namespace Part {"," point Origin=coordinate(x:0,y:0)"," line Outline=segment(start:Origin,end:(20,0))","}",
  "group Piece = Part::*"].join("\n");
describe("independent structured unsupported versus invalid spelling witnesses",()=>{
  it.each([
    ["group More = [Part::Origin]","Part::Origin","::Part::Origin"],
    ["group More = Part::*","Part","::Part"],
    ["group More = [Piece]","Piece","::Piece"],
    ["apply Piece(layer: Draft,style: Ink)","Piece","::Piece"],
    ["apply Piece(layer: Draft,style: Ink)","Draft","::Draft"],
    ["apply Piece(layer: Draft,style: Ink)","Ink","::Ink"]
  ])("tracks legal but non-admitted spelling under #2985: %s/%s", (statement,short,long)=>{
    const original=selectionBase+"\n"+statement,from=selectionBase.length+1+statement.indexOf(short);
    const plain=compile(original),qualified=compile(original.slice(0,from)+long+original.slice(from+short.length));
    const left=from+terminalOffset(short),right=from+terminalOffset(long);
    const a=dslSemanticReferenceOccurrenceAt(plain.compiled,plain.index,left),b=dslSemanticReferenceOccurrenceAt(qualified.compiled,qualified.index,right);
    expect(a?.kind).toBe("reference");expect(b?.kind).toBe("reference");
    expect(dslSemanticIdentityKey(b!.identity)).toBe(dslSemanticIdentityKey(a!.identity));
    expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,left)).toEqual({});
    expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,right)).toEqual({});
  });
  it.each([
    ["Ink","::Ink"],["Draft","::Draft"]
  ])("has no independent complete path in a drawing attribute selector: %s",(short,long)=>{
    const statement="point Read[Ink] in Draft=coordinate(x:0,y:1)";
    const original=selectionBase+"\n"+statement,from=selectionBase.length+1+statement.indexOf(short);
    const {source,compiled}=compile(original);
    expect(queryDslReferenceSpellingEdits(source,compiled,from+1)).toEqual({});
    const invalid=original.slice(0,from)+long+original.slice(from+short.length);
    expect(compileDslDocument(invalid).diagnostics.some(item=>item.severity==="error")).toBe(true);
  });
});

it.each([
  ["P","::P",["point P=coordinate(x:1,y:2)"]],
  ["Box::P","::Box::P",["namespace Box {"," point P=coordinate(x:1,y:2)","}"]]
] as const)("distinguishes existing same-name shorthand from legal qualified export target %s (#2985)",(short,long,body)=>{
  const text=["nui 1","module M() {",...body,` export { Q: ${short} }`,"}","instance Use=M()"].join("\n");
  const from=text.lastIndexOf(short);
  const plain=compile(text),qualified=compile(text.slice(0,from)+long+text.slice(from+short.length));
  const slot=(input:ReturnType<typeof compile>)=>input.compiled.moduleSemanticAnalysis!.definitions[0]!.sourceExportEntries![0]!;
  const old=slot(plain),next=slot(qualified);
  expect(old.name).toBe("Q");expect(next.name).toBe("Q");expect(next.targetStatementId).toBe(old.targetStatementId);
  expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,from+terminalOffset(short))).toEqual({});
  expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+terminalOffset(long))).toEqual({});
});

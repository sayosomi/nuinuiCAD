import { describe, expect, it } from "vitest";
import { authoredInventory } from "../../test-support/identifierAuthoredInventory";
import { structuredLedger } from "../../test-support/identifierRoleLedgerRows";
import { expectedStructuredContexts,expectedStructuredEditWitnesses } from "../../test-support/referenceSpellingDirectionContract";
import { structuredSpellingEvidence, structuredRegressionWitnesses } from "../../test-support/referenceSpellingStructuredLedger";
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
  ["structure.scalar-control-and-collection",10,"Count","::Count"],
  ["structure.scalar-control-and-collection",10,"Picked","::Picked"],
  ["structure.scalar-control-and-collection",10,"ChoiceValue","::ChoiceValue"],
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
  ["structure.indexed-record-field",5,"Index","::Index"],
  ["structure.indexed-record-field",5,"Index","::Index",1],
  ["structure.record-default",3,"Initial","::Initial"],
  ["structure.record-default",5,"Initial","::Initial"]
];
const checkStructuredEditWitnesses=(actual:readonly Witness[])=>{
  const actualKeys=actual.map(([id,line,token,long,ordinal])=>JSON.stringify([id,line,token,long,ordinal??0])).sort();
  const expectedKeys=expectedStructuredEditWitnesses.map(input=>JSON.stringify(input)).sort();
  if(new Set(actualKeys).size!==actualKeys.length||JSON.stringify(actualKeys)!==JSON.stringify(expectedKeys))
    throw new Error("Structured edit witness coverage drift");
};
it("requires every exact authored edit witness, including separate receiver/field indexes",()=>{
  checkStructuredEditWitnesses(witnesses);
  expect(()=>checkStructuredEditWitnesses(witnesses.filter(([id,line,token,,ordinal])=>
    !(id==="structure.indexed-record-field"&&line===5&&token==="Index"&&ordinal===1))))
    .toThrow("Structured edit witness coverage drift");
});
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
  ])("preserves legal structured spelling under #2985: %s/%s", (statement,short,long)=>{
    const original=selectionBase+"\n"+statement,from=selectionBase.length+1+statement.indexOf(short);
    const plain=compile(original),qualified=compile(original.slice(0,from)+long+original.slice(from+short.length));
    const left=from+terminalOffset(short),right=from+terminalOffset(long);
    const a=dslSemanticReferenceOccurrenceAt(plain.compiled,plain.index,left),b=dslSemanticReferenceOccurrenceAt(qualified.compiled,qualified.index,right);
    expect(a?.kind).toBe("reference");expect(b?.kind).toBe("reference");
    expect(dslSemanticIdentityKey(b!.identity)).toBe(dslSemanticIdentityKey(a!.identity));
    expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,left).expand).toEqual({from,to:from+short.length,expectedText:short,newText:long});
    expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,right).shorten).toEqual({from,to:from+long.length,expectedText:long,newText:short});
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
  expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,from+terminalOffset(short)).expand).toEqual({from,to:from+short.length,expectedText:short,newText:long});
  expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+terminalOffset(long)).shorten).toEqual({from,to:from+long.length,expectedText:long,newText:short});
});

it("distinguishes a fixed import re-export component and carry assignment from path references",()=>{
  const parse=(text:string)=>parseDslSnapshot({normalizedSource:text,sourceRevision:1},true);
  const reExport=(path:string)=>'nui 1\nimport "./lib.nui" as lib\nexport '+path;
  expect(parse(reExport("lib::Piece")).diagnostics).toEqual([]);
  expect(parse(reExport("::lib::Piece")).diagnostics.map(d=>d.code)).toContain("invalid-file-reexport");
  const next=(name:string)=>"nui 1\nfor i in range(min:0,max:1,step:1) carry Sum:number=0 {\nnext "+name+"=Sum+1\n}";
  expect(parse(next("Sum")).diagnostics).toEqual([]);
  expect(parse(next("::Sum")).diagnostics.some(d=>d.severity==="error")).toBe(true);
  const outputBase=["nui 1","const N:number=2","point P=coordinate(x:0,y:0)","group Part=[P]",
    "layout Page {","place Part(at:(0,0))","}"].join("\n");
  for(const statement of ["print Printed(layout:Page,layers:[default],paper:a4,overlap:0,scale:N)",
    "svg Exported(layout:Page,layers:[default],margin:0,scale:N)"]){
    expect(compileDslDocument(outputBase+"\n"+statement).diagnostics.some(d=>d.severity==="error"&&d.message.includes("scale"))).toBe(true);
  }
});

it("preserves legal instance-view qualified Module reference (#2985)",()=>{
  const short="Box::Maker",long="::Box::Maker";
  const text=["nui 1","namespace Box {"," module Maker() {"," }","}",
    `module Reader(Input: instance ${short}) {`,"}"].join("\n");
  const from=text.lastIndexOf(short),plain=compile(text),qualified=compile(text.slice(0,from)+long+text.slice(from+short.length));
  const identity=(input:ReturnType<typeof compile>)=>input.compiled.moduleSemanticAnalysis!.definitions.find(d=>d.name==="Reader")!.parameters[0]!.instanceViewType;
  expect(identity(plain)).toEqual({definitionStatementId:"structured:2"});
  expect(identity(qualified)).toEqual(identity(plain));
  expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,from+terminalOffset(short)).expand).toEqual({from,to:from+short.length,expectedText:short,newText:long});
  expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+terminalOffset(long)).shorten).toEqual({from,to:from+long.length,expectedText:long,newText:short});
});

it.each([
  ["reverse E()","E","::E"],
  ["move E(from: P,to:(10,1))","P","::P"],
  ["for i in range(min: N,max:3,step:1) {\npoint Temp=coordinate(x:i,y:0)\n}","N","::N"]
])("records legal file-root recipe/range reference outside existing named-scope proof: %s", (statement,short,long)=>{
  const base="nui 1\nconst N:number=2\npoint P=coordinate(x:0,y:0)\nline E=segment(start:P,end:(10,0))";
  const text=base+"\n"+statement,from=base.length+1+statement.indexOf(short);
  const plain=compile(text),qualified=compile(text.slice(0,from)+long+text.slice(from+short.length));
  const left=from+terminalOffset(short),right=from+terminalOffset(long);
  const a=dslSemanticReferenceOccurrenceAt(plain.compiled,plain.index,left),b=dslSemanticReferenceOccurrenceAt(qualified.compiled,qualified.index,right);
  expect(a?.kind).toBe("reference");expect(b?.kind).toBe("reference");
  expect(dslSemanticIdentityKey(b!.identity)).toBe(dslSemanticIdentityKey(a!.identity));
  expect(queryDslReferenceSpellingEdits(plain.source,plain.compiled,left).expand).toEqual({from,to:from+short.length,expectedText:short,newText:long});
  expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,right).shorten).toEqual({from,to:from+long.length,expectedText:long,newText:short});
});

it("#3325 sewing operands do not yet offer path edits", () => {
  const text = "nui 1\nline Base=segment(start:(0,0),end:(10,0))\npanel P(outline:[rim: ::Base])";
  const {source,compiled} = compile(text);
  const result = queryDslReferenceSpellingEdits(source, compiled, text.lastIndexOf("Base"));
  expect(result.expand).toBeFalsy();
  expect(result.shorten).toBeFalsy();
});

const structuredInventory=()=>authoredInventory().filter(row=>!/^(argument|builtin|generated|common|keyword)\./.test(row.id));
const identityProjectionReason=(role:{id:string;shape:string})=>{
  if(role.shape==="metadata")return "physical span/parser metadata; no independent path";
  if(role.shape==="schema")return "schema data; reference leaf has its own role";
  if(role.shape==="declaration")return "new/local declaration, not a use-site reference";
  if(role.id.startsWith("lexical.")||role.id.startsWith("semantic.")||role.id.startsWith("module."))
    return "canonical declaration identity classification, not a separately authored path";
  return null;
};
const witnessIds=new Set([...witnesses.map(([id])=>"structured:"+id),
  "structured:sewing-operand","structured:qualified-export","structured:selection","structured:instance-view","structured:root-recipe","registry:construction-builtin"]);
const checkStructuredCoverage=(rows:readonly {id:string;shape:string}[],evidence:typeof structuredSpellingEvidence,proofs:ReadonlySet<string>)=>{
  const expected=structuredLedger.map(([id,shape])=>({id,shape}));
  const sort=(list:readonly {id:string;shape:string}[])=>[...list].sort((a,b)=>a.id.localeCompare(b.id));
  if(JSON.stringify(sort(rows))!==JSON.stringify(sort(expected)))throw new Error("Structured authored census drift");
  // Roles in the construction registry can have additional distinct
  // structured owner contexts (e.g. a static Module's shorten-only slot).
  const known=new Set(authoredInventory().map(r=>r.id)),seen=new Set<string>(),keys=new Set<string>();
  const actualContextKeys=evidence.flatMap(entry=>entry.roles.flatMap(role=>[
    JSON.stringify([entry.owner,role,"shorten",entry.shorten.kind]),
    JSON.stringify([entry.owner,role,"expand",entry.expand.kind])
  ])).sort();
  const expectedContextKeys=expectedStructuredContexts.flatMap(([owner,shorten,expand,roles])=>roles.flatMap(role=>[
    JSON.stringify([owner,role,"shorten",shorten]),JSON.stringify([owner,role,"expand",expand])
  ])).sort();
  if(JSON.stringify(actualContextKeys)!==JSON.stringify(expectedContextKeys))throw new Error("Structured context/direction coverage drift");
  for(const entry of evidence){
    for(const role of entry.roles){
      if(!known.has(role))throw new Error("Unknown structured role: "+role);
      const key=role+"|"+entry.owner;
      if(keys.has(key))throw new Error("Duplicate structured owner disposition: "+key);
      keys.add(key);seen.add(role);
    }
    for(const direction of ["shorten","expand"] as const){
      const disposition=entry[direction];
      if(!disposition)throw new Error("Missing structured direction");
      if(disposition.kind==="not-a-path"){
        if(!disposition.reason)throw new Error("Missing non-path reason");
      }else{
        if(!proofs.has(disposition.evidence))throw new Error("Missing structured witness: "+disposition.evidence);
      }
    }
  }
  for(const row of rows)if(!seen.has(row.id)&&!identityProjectionReason(row))
    throw new Error("Unclassified structured role: "+row.id);
};
it("has explicit direction/context coverage and non-path rationale for the independent structured authored census",()=>{
  const proofs=new Set(witnessIds);
  // Root Node test validates the exact retained regression witness names.
  // The core build remains independent of Node filesystem types.
  for(const entry of structuredSpellingEvidence)for(const direction of ["shorten","expand"] as const){
    const disposition=entry[direction];
    if(disposition.kind==="proved"&&disposition.evidence.endsWith(".test.ts")){
      const witnesses=structuredRegressionWitnesses[disposition.evidence];
      expect(witnesses?.length).toBeGreaterThan(0);
      proofs.add(disposition.evidence);
    }
  }
  const rows=structuredInventory();
  checkStructuredCoverage(rows,structuredSpellingEvidence,proofs);
  expect(()=>checkStructuredCoverage([...rows,{id:"statement.future.reference",shape:"reference"}],structuredSpellingEvidence,proofs)).toThrow("Structured authored census drift");
  expect(()=>checkStructuredCoverage(rows,structuredSpellingEvidence.filter(entry=>!entry.roles.includes("statement.geometrySet.member-reference")),proofs)).toThrow("Structured context/direction coverage drift");
  const missingSavedPrint=structuredSpellingEvidence.map(entry=>entry.owner==="saved Module public Layer receiver"
    ? {...entry,roles:entry.roles.filter(role=>role!=="statement.print.layers")}:entry);
  expect(()=>checkStructuredCoverage(rows,missingSavedPrint,proofs)).toThrow("Structured context/direction coverage drift");
  const missingStaticDirection=structuredSpellingEvidence.map(entry=>entry.owner==="saved static Module intersection line1"
    ? {...entry,expand:entry.shorten}:entry);
  expect(()=>checkStructuredCoverage(rows,missingStaticDirection,proofs)).toThrow("Structured context/direction coverage drift");
  const missingProof=new Set(proofs);missingProof.delete("structured:instance-view");
  expect(()=>checkStructuredCoverage(rows,structuredSpellingEvidence,missingProof)).toThrow("Missing structured witness");
});

describe("#2985 S2 exact structured owner and capture boundaries",()=>{
  it("qualifies a wildcard from five nested namespaces without capturing a shadowed namespace",()=>{
    const text=["nui 1","namespace A {","namespace B {","namespace C {","namespace D {","namespace E {",
      "namespace Shape {","point P=coordinate(x:1,y:2)","}",
      "namespace Inner {","namespace Shape {","point P=coordinate(x:90,y:99)","}",
      "group Outer=::A::B::C::D::E::Shape::*","}","}","}","}","}","}"].join("\n");
    const original=compile(text);
    const token="::A::B::C::D::E::Shape";
    const from=text.lastIndexOf(token);
    const edit=queryDslReferenceSpellingEdits(original.source,original.compiled,from+token.lastIndexOf("::")+2).shorten;
    expect(edit?.newText).toBe("E::Shape");
    const after=compile(text.slice(0,from)+edit!.newText+text.slice(edit!.to));
    const a=original.compiled.sourceLexicalNamespace!.geometrySetPlans!,b=after.compiled.sourceLexicalNamespace!.geometrySetPlans!;
    expect([...a.values()].map(p=>p.members)).toEqual([...b.values()].map(p=>p.members));
  });
  it("does not turn the default Layer sentinel into a lexical declaration",()=>{
    const text=selectionBase+"\napply Piece(layer: default)";
    const {source,compiled}=compile(text);
    expect(queryDslReferenceSpellingEdits(source,compiled,text.lastIndexOf("default")+1)).toEqual({});
  });
  it("refuses a stale geometry selection or an invalid cycle",()=>{
    const initial=selectionBase+"\ngroup Read=[Piece]";
    const {source,compiled}=compile(initial),from=initial.lastIndexOf("Piece");
    expect(queryDslReferenceSpellingEdits(source,compiled,from+1).expand?.newText).toBe("::Piece");
    expect(queryDslReferenceSpellingEdits({...source,normalizedSource:initial.replace("Read","Next")},compiled,from+1)).toEqual({});
    const bad=selectionBase+"\ngroup A=[B]\ngroup B=[A]";
    const raw={normalizedSource:bad,sourceRevision:28};
    const parsed=parseDslSnapshot(raw,true);
    const invalid=compileDslDocument(bad,{sourceRevision:28,preparsed:parsed,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"invalid:"+i]))});
    expect(invalid.diagnostics.some(d=>d.severity==="error")).toBe(true);
    expect(queryDslReferenceSpellingEdits(raw,invalid,bad.indexOf("[B]")+1)).toEqual({});
  });
  it("keeps a compact-colon apply operand unchanged rather than producing malformed syntax",()=>{
    const text=selectionBase+"\napply Piece(layer:Draft)";
    const {source,compiled}=compile(text);
    expect(queryDslReferenceSpellingEdits(source,compiled,text.lastIndexOf("Draft")+1)).toEqual({});
  });
});

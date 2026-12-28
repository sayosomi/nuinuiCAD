import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,parseDslSnapshot} from "@nuinuicad/nui-language";
import {buildRecordImport} from "./issue1439Support";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {projectVscodeModuleDiagnostics} from "../vscode-extension/src/moduleMultiDocumentHost";
import {resolveSourceLexicalDeclaration} from "../packages/nui-language/src/dsl/sourceLexicalNamespaceIndex";

const definition=(mixed=false)=>["record Q(p:point"+(mixed?",n:number":"")+")","module M(arg:Q){"," const V:Q=arg"," export {V:V}","}"].join("\n");
const independent="point Independent=coordinate(x:83,y:59)\npoint Read=from(source:Independent)";
const sourceFor=(saved:boolean,body:string,mixed=false)=>[
 "nui 1",saved?'import "./provider.nui" as lib':definition(mixed),
 body.replaceAll("Q",saved?"lib::Q":"Q").replaceAll("M(",saved?"lib::M(":"M("),independent
].join("\n");
const savedFor=(saved:boolean,mixed=false)=>saved?{"provider.nui":"nui 1\n"+definition(mixed).replace("record Q","export record Q").replace("module M","export module M")}:{};
const compileLocal=(source:string)=>{
 const preparsed=parseDslSnapshot({normalizedSource:source,sourceRevision:1},true,true);
 return compileDslDocument(source,{preparsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
   assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3216:${i}`]))});
};
const cases=[
 {name:"bare",body:"instance I=M(arg:B)\nconst B:Q=I.V",tokens:["I.V","V","arg","B"]},
 {name:"consumer",body:"instance I=M(arg:B)\nconst B:Q=I.V\npoint R=from(source:B.p)",tokens:["I.V","V","arg","B"]},
 {name:"mutual",body:"instance I=M(arg:C)\ninstance J=M(arg:B)\nconst B:Q=I.V\nconst C:Q=J.V",tokens:["I.V","J.V","V","arg","B","C"]},
 {name:"three",body:"instance I=M(arg:D)\ninstance J=M(arg:B)\ninstance K=M(arg:C)\nconst B:Q=I.V\nconst C:Q=J.V\nconst D:Q=K.V",tokens:["I.V","J.V","K.V","V","arg","B","C","D"]},
 {name:"partial",body:"instance I=M(arg:B)\nconst B:Q=I.V\nconst A:Q=Q(p:coordinate(x:23,y:41))\ninstance J=M(arg:A)\nconst C:Q=J.V\npoint R=from(source:B.p)\npoint S=from(source:C.p)",tokens:["I.V","V","arg","B"]},
 {name:"mixed",body:"instance I=M(arg:B)\nconst B:Q=I.V\npoint Scalar=coordinate(x:B.n,y:0)\npoint R=from(source:B.p)",tokens:["I.V","V","arg","B"],mixed:true},
] as const;

describe("#3216 direct mandatory Record aliases across actual Module calls",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("missing native evaluator");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const checkIndependent=(compiled:ReturnType<typeof compileDslDocument>)=>{
  const ns=compiled.sourceLexicalNamespace!;
  const read=ns.allDeclarations.find(row=>row.name==="Read")!;
  expect(resolveSourceLexicalDeclaration(ns,read.statementIndex,"Independent")).toMatchObject({kind:"resolved",declaration:{name:"Independent",kind:"geometry"}});
 };
 for(const variant of cases){
  it(`direct local ${variant.name} rejects before runtime and retains partial declarations`,()=>{
   const source=sourceFor(false,variant.body,"mixed" in variant&&variant.mixed);
   const compiled=compileLocal(source);
   expect(compiled.document).toBeNull();
   const rows=compiled.diagnostics.filter(d=>d.code==="dependency-cycle");
   expect(rows.map(d=>source.slice(d.physicalSpan!.segments[0]!.from,d.physicalSpan!.segments[0]!.to)).sort()).toEqual([...variant.tokens].sort());
   expect(rows.every(row=>row.exactSpanOnly&&row.relatedInformation?.length)).toBe(true);
   expect(compiled.moduleSemanticAnalysis?.rootRecordValuesByStatementId.size).toBeGreaterThan(0);
   checkIndependent(compiled);
  });
  for(const saved of [false,true])it(`workspace saved=${saved} ${variant.name} exact source ranges and related locations`,async()=>{
   const mixed="mixed" in variant&&variant.mixed;
   const source=sourceFor(saved,variant.body,mixed),files=savedFor(saved,mixed);
   const {graph,compiled,analysis}=await buildRecordImport(source,files,undefined,true);
   expect(compiled.document).toBeNull();
   expect(analysis.valid).toBe(false);
   expect(compiled.diagnostics.filter(d=>d.code==="dependency-cycle")).toHaveLength(variant.tokens.length);
   const rows=projectVscodeModuleDiagnostics({graph,compiled},true).filter(d=>d.code==="dependency-cycle");
   const slice=(location:typeof rows[number]["location"])=>{
    const raw=location.source.kind==="dependency-saved"?files["provider.nui"]!:source;
    if(location.source.kind==="dependency-saved")expect(location.source.documentId).toBe("/issue1439/provider.nui");
    return raw.slice(location.range.from,location.range.to);
   };
   expect(rows.map(d=>slice(d.location)).sort()).toEqual([...variant.tokens].sort());
   expect(rows.every(d=>d.relatedInformation?.length)).toBe(true);
   for(const d of rows) expect(d.relatedInformation?.every(r=>variant.tokens.includes(slice(r.location) as never))).toBe(true);
   checkIndependent(compiled);
  });
 }
 for(const saved of [false,true])for(const forward of [false,true])it(`same public names separate actual calls saved=${saved} forward=${forward}`,async()=>{
  const values=["const A:Q=Q(p:coordinate(x:23,y:41))","const D:Q=Q(p:coordinate(x:31,y:42))"];
  const calls=["instance I=M(arg:A)","instance J=M(arg:D)","const B:Q=I.V","const C:Q=J.V"];
  const source=sourceFor(saved,[...(forward?[...calls,...values]:[...values,...calls]),"point R=from(source:B.p)","point S=from(source:C.p)"].join("\n"));
  const {compiled,errors}=await buildRecordImport(source,savedFor(saved),undefined,true);
  expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing compiled result");
  const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const result of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y]]:[])).toEqual([["R",23,41],["S",31,42],["Independent",83,59],["Read",83,59]]);
  }
 });
 it("alias chain through two authored Module values and a caller alias",()=>{
  const raw=sourceFor(false,"instance I=M(arg:B)\nconst B:Q=C\nconst C:Q=I.V")
    .replace("const V:Q=arg","const W:Q=arg\n const V:Q=W");
  const compiled=compileLocal(raw);
  expect(compiled.document).toBeNull();
  const rows=compiled.diagnostics.filter(d=>d.code==="dependency-cycle");
  expect(rows.map(d=>raw.slice(d.physicalSpan!.segments[0]!.from,d.physicalSpan!.segments[0]!.to)).sort())
    .toEqual(["I.V","V","W","arg","B","C"].sort());
 });
 it("does not treat an unselected Record control-flow branch as mandatory",()=>{
  const raw=sourceFor(false,"instance I=M(arg:B)\nconst B:Q=I.V")
    .replace("const V:Q=arg","const V:Q=if(false){arg}else{Q(p:coordinate(x:1,y:2))}");
  const compiled=compileLocal(raw);
  expect(compiled.diagnostics.filter(d=>d.code==="dependency-cycle")).toEqual([]);
 });
 it("ordinary direct local noncycle through the same canonical call",async()=>{
  const raw=sourceFor(false,"const A:Q=Q(p:coordinate(x:23,y:41))\ninstance I=M(arg:A)\nconst B:Q=I.V\npoint R=from(source:B.p)");
  const fixture=fixtureFromSource(raw,true,true),opts=optionsFor(fixture);
  for(const result of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y]]:[])).toContainEqual(["R",23,41]);
  }
 });
});

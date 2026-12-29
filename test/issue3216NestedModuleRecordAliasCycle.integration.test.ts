import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,resolveSourceLexicalDeclaration} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor} from "@nuinuicad/nui-language/workspace";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildRecordImport} from "./issue1439Support";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {projectVscodeModuleDiagnostics} from "../vscode-extension/src/moduleMultiDocumentHost";

const inner="module Inner(arg:Q){\n const V:Q=arg\n export {V:V}\n}";
const outer="module Outer(arg:Q){\n instance Child=Inner(arg:arg)\n const V:Q=Child.V\n export {V:V}\n}";
const deep="module Deep(arg:Q){\n instance Child=Outer(arg:arg)\n const V:Q=Child.V\n export {V:V}\n}";
const parameterless=outer.replace("Outer(arg:Q)","Outer()").replace("Inner(arg:arg)","Inner(arg:V)");
const definition=(mixed=false,tail=outer)=>["record Q(p:point"+(mixed?",n:number":"")+")",inner,tail].join("\n");
const independent="point Independent=coordinate(x:83,y:59)\npoint Read=from(source:Independent)";
const qualify=(source:string,saved:boolean)=>saved?source.replaceAll("Q","lib::Q").replaceAll("Outer(","lib::Outer(").replaceAll("Deep(","lib::Deep("):source;
const fixture=(saved:boolean,body:string,definitions=definition())=>{
 const source=["nui 1",saved?'import "./provider.nui" as lib':definitions,qualify(body,saved),independent].join("\n");
 const files:Record<string,string>=saved?{"provider.nui":"nui 1\n"+definitions.replace("record Q","export record Q").replace("module Outer","export module Outer").replace("module Deep","export module Deep")}:{};
 return {source,files};
};
const compileLocal=(source:string)=>{
 const preparsed=parseDslSnapshot({normalizedSource:source,sourceRevision:1},true,true);
 return compileDslDocument(source,{preparsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
  assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3216-nested:${i}`]))});
};
const cycles=[
 {name:"bare",body:"instance I=Outer(arg:B)\nconst B:Q=I.V",tokens:["I.V","B","V","Child.V","arg","V","arg"]},
 {name:"consumer",body:"instance I=Outer(arg:B)\nconst B:Q=I.V\npoint R=from(source:B.p)",tokens:["I.V","B","V","Child.V","arg","V","arg"]},
 {name:"partial",body:"instance I=Outer(arg:B)\nconst B:Q=I.V\nconst A:Q=Q(p:coordinate(x:23,y:41))\ninstance J=Outer(arg:A)\nconst C:Q=J.V\npoint S=from(source:C.p)",tokens:["I.V","B","V","Child.V","arg","V","arg"]},
 {name:"separate SCCs",body:"instance I=Outer(arg:B)\nconst B:Q=I.V\ninstance J=Outer(arg:C)\nconst C:Q=J.V",tokens:["I.V","B","J.V","C","V","Child.V","arg","V","arg"]},
 {name:"mutual",body:"instance I=Outer(arg:C)\ninstance J=Outer(arg:B)\nconst B:Q=I.V\nconst C:Q=J.V",tokens:["I.V","B","J.V","C","V","Child.V","arg","V","arg"]},
 {name:"namespace same names",body:"namespace Left {\n instance I=Outer(arg:B)\n const B:Q=I.V\n}\nnamespace Right {\n instance I=Outer(arg:B)\n const B:Q=I.V\n}",tokens:["I.V","B","I.V","B","V","Child.V","arg","V","arg"]},
 {name:"three-depth",body:"instance I=Deep(arg:B)\nconst B:Q=I.V\npoint R=from(source:B.p)",tokens:["I.V","B","V","Child.V","arg","V","Child.V","arg","V","arg"],defs:definition(false,outer+"\n"+deep)},
 {name:"parameterless",body:"instance I=Outer()\nconst B:Q=I.V\npoint R=from(source:B.p)",tokens:["Child.V","V","arg","V"],defs:definition(false,parameterless)},
 {name:"mixed",body:"instance I=Outer(arg:B)\nconst B:Q=I.V\npoint R=from(source:B.p)\npoint Scalar=coordinate(x:B.n,y:0)",tokens:["I.V","B","V","Child.V","arg","V","arg"],defs:definition(true)},
] as const;
type Location=ReturnType<typeof projectVscodeModuleDiagnostics>[number]["location"];
const locationText=(location:Location,source:string,files:Record<string,string>)=>{
 const raw=location.source.kind==="dependency-saved"?files[location.source.documentId.split("/").at(-1)!]:source;
 expect(raw).toBeDefined();
 return raw!.slice(location.range.from,location.range.to);
};

describe("#3216 mandatory Record dependencies through nested actual calls",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("missing native evaluator");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const checkIndependent=(compiled:ReturnType<typeof compileDslDocument>)=>{
  const ns=compiled.sourceLexicalNamespace!,read=ns.allDeclarations.find(row=>row.name==="Read")!;
  expect(resolveSourceLexicalDeclaration(ns,read.statementIndex,"Independent")).toMatchObject({kind:"resolved",declaration:{name:"Independent",kind:"geometry"}});
 };
 for(const variant of cycles)for(const saved of [false,true])it(`saved=${saved} ${variant.name}: exact authored edges before runtime`,async()=>{
  const {source,files}=fixture(saved,variant.body,"defs" in variant?variant.defs:undefined);
  const {graph,compiled,analysis}=await buildRecordImport(source,files,undefined,true);
  expect(compiled.document).toBeNull();expect(analysis.valid).toBe(false);
  expect(compiled.diagnostics.filter(d=>d.code==="dependency-cycle")).toHaveLength(variant.tokens.length);
  const rows=projectVscodeModuleDiagnostics({graph,compiled},true).filter(d=>d.code==="dependency-cycle");
  const text=(location:Location)=>locationText(location,source,files);
  expect(rows.map(d=>text(d.location)).sort()).toEqual([...variant.tokens].sort());
  expect(rows.every(d=>d.relatedInformation?.length)).toBe(true);
  if(variant.name==="separate SCCs"||variant.name==="mutual"){
   const shared=rows.find(row=>text(row.location)==="Child.V")!;
   const related=shared.relatedInformation!.map(r=>text(r.location));
   expect(related).toEqual(expect.arrayContaining(["I.V","J.V","B","C"]));
   const i=rows.find(row=>text(row.location)==="I.V")!;
   const iRelated=i.relatedInformation!.map(r=>text(r.location));
   if(variant.name==="separate SCCs"){
    expect(iRelated).toContain("B");expect(iRelated).not.toContain("J.V");expect(iRelated).not.toContain("C");
    expect(shared.message).toContain(" ; ");
   }else expect(iRelated).toEqual(expect.arrayContaining(["J.V","B","C"]));
  }
  if(variant.name==="namespace same names"){
   const roots=rows.filter(row=>text(row.location)==="I.V");
   expect(roots).toHaveLength(2);
   const related=rows.find(row=>text(row.location)==="Child.V")!.relatedInformation!;
   expect(related.filter(r=>text(r.location)==="I.V").map(r=>r.location.range.from).sort()).toEqual(roots.map(r=>r.location.range.from).sort());
   for(const root of roots)expect(root.relatedInformation?.some(r=>text(r.location)==="I.V")).toBe(false);
  }
  if(variant.name==="partial")expect(rows.flatMap(row=>[row.location,...row.relatedInformation!.map(r=>r.location)]).map(text)).not.toContain("J.V");
  checkIndependent(compiled);
 });
 for(const variant of cycles.filter(v=>["consumer","separate SCCs","parameterless","mixed"].includes(v.name)))it(`direct local ${variant.name}: exact partial authority`,()=>{
  const {source}=fixture(false,variant.body,"defs" in variant?variant.defs:undefined),compiled=compileLocal(source);
  expect(compiled.document).toBeNull();checkIndependent(compiled);
  const rows=compiled.diagnostics.filter(row=>row.code==="dependency-cycle");
  const slice=(physical:NonNullable<typeof rows[number]["physicalSpan"]>)=>source.slice(physical.segments[0]!.from,physical.segments[0]!.to);
  expect(rows.map(d=>slice(d.physicalSpan!)).sort()).toEqual([...variant.tokens].sort());
  if(variant.name==="separate SCCs"){
   const child=rows.find(d=>slice(d.physicalSpan!)==="Child.V")!;
   expect(child.relatedInformation?.map(r=>slice(r.physicalSpan))).toEqual(expect.arrayContaining(["I.V","J.V","B","C"]));
   const i=rows.find(d=>slice(d.physicalSpan!)==="I.V")!;
   expect(i.relatedInformation?.map(r=>slice(r.physicalSpan))).not.toContain("J.V");
  }
 });
 for(const saved of [false,true])for(const forward of [false,true])it(`independent nested calls exact TS/Rust saved=${saved} forward=${forward}`,async()=>{
  const values=["const A:Q=Q(p:coordinate(x:23,y:41))","const D:Q=Q(p:coordinate(x:31,y:42))"];
  const calls=["instance I=Outer(arg:A)","instance J=Outer(arg:D)","const B:Q=I.V","const C:Q=J.V"];
  const {source,files}=fixture(saved,[...(forward?[...calls,...values]:[...values,...calls]),"point R=from(source:B.p)","point S=from(source:C.p)"].join("\n"));
  const {compiled,errors}=await buildRecordImport(source,files,undefined,true);
  expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing compiled result");
  const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const result of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y]]:[])).toEqual([["R",23,41],["S",31,42],["Independent",83,59],["Read",83,59]]);
  }
 });
 it("actual saved Outer→separately saved Inner with document-qualified related Source",async()=>{
  const files={
   "inner.nui":"nui 1\nexport record Q(p:point)\n"+inner.replace("module Inner","export module Inner"),
   "outer.nui":'nui 1\nimport "./inner.nui" as inner\n'+outer.replace("module Outer","export module Outer").replaceAll(":Q",":inner::Q").replace("=Inner(","=inner::Inner("),
  };
  const source='nui 1\nimport "./outer.nui" as lib\nimport "./inner.nui" as types\ninstance I=lib::Outer(arg:B)\nconst B:types::Q=I.V\n'+independent;
  const {graph,compiled}=await buildRecordImport(source,files,undefined,true);
  expect(compiled.document).toBeNull();
  const rows=projectVscodeModuleDiagnostics({graph,compiled},true).filter(d=>d.code==="dependency-cycle");
  expect(rows.map(row=>locationText(row.location,source,files)).sort()).toEqual([...cycles[0]!.tokens].sort());
  const root=rows.find(row=>locationText(row.location,source,files)==="I.V")!;
  expect(root.relatedInformation?.map(r=>r.location.source.documentId)).toEqual(expect.arrayContaining(["/issue1439/inner.nui","/issue1439/outer.nui","/issue1439/root.nui"]));
 });
 it("legal numeric Record direct parameter export is an actual slot, not an alias declaration",async()=>{
  const source=["nui 1","record Q(n:number)","module Inner(arg:Q){"," export {V:arg}","}",outer,"instance I=Outer(arg:B)","const B:Q=I.V",independent].join("\n");
  const {graph,compiled}=await buildRecordImport(source,{},undefined,true);
  expect(compiled.document).toBeNull();
  const rows=projectVscodeModuleDiagnostics({graph,compiled},true).filter(d=>d.code==="dependency-cycle");
  expect(rows.map(row=>locationText(row.location,source,{})).sort()).toEqual(["I.V","B","V","Child.V","arg","arg"].sort());
 });
 it("selected-independent Record conditional branch and nominal mismatch are not admitted as mandatory edges",async()=>{
  const conditional=definition().replace("const V:Q=Child.V","const V:Q=if(false){Child.V}else{Q(p:coordinate(x:23,y:41))}");
  const {source,files}=fixture(false,"instance I=Outer(arg:B)\nconst B:Q=I.V",conditional);
  const normal=await buildRecordImport(source,files,undefined,true);
  expect(normal.errors).toEqual([]);
  expect(normal.compiled.diagnostics.filter(row=>row.code==="dependency-cycle")).toEqual([]);
  const mismatch=await buildRecordImport(source.replace("record Q(p:point)","record Q(p:point)\nrecord Other(p:point)").replace("const B:Q=I.V","const B:Other=Other(p:coordinate(x:31,y:42))"),files,undefined,true);
  expect(mismatch.errors.some(row=>row.code==="module-record-reference-invalid")).toBe(true);
  expect(mismatch.errors.some(row=>row.code==="dependency-cycle")).toBe(false);
 });
 for(const kind of ["valid","partial","mismatch"] as const)it(`nested same nominal names in distinct saved documents: ${kind}`,async()=>{
  const provider="nui 1\n"+definition().replace("record Q","export record Q").replace("module Outer","export module Outer");
  const files={"left.nui":provider,"right.nui":provider};
  const source=['nui 1','import "./left.nui" as L','import "./right.nui" as R',
    ...(kind==="partial"?["instance I=L::Outer(arg:B)","const B:L::Q=I.V"]:["const A:L::Q=L::Q(p:coordinate(x:23,y:41))","instance I=L::Outer(arg:"+(kind==="mismatch"?"D":"A")+")","const B:L::Q=I.V"]),
    "const D:R::Q=R::Q(p:coordinate(x:31,y:42))","instance J=R::Outer(arg:D)","const C:R::Q=J.V",
    "point ReadL=from(source:B.p)","point ReadR=from(source:C.p)",independent].join("\n");
  const {graph,compiled,errors}=await buildRecordImport(source,files,undefined,true);
  const rows=projectVscodeModuleDiagnostics({graph,compiled},true).filter(d=>d.code==="dependency-cycle");
  if(kind==="partial"){
   expect(compiled.document).toBeNull();
   expect(rows.map(row=>locationText(row.location,source,files)).sort()).toEqual([...cycles[0]!.tokens].sort());
   expect(rows.flatMap(row=>[row.location,...row.relatedInformation!.map(r=>r.location)]).some(loc=>loc.source.documentId.endsWith("right.nui"))).toBe(false);
  }else if(kind==="mismatch"){
   expect(errors.some(e=>e.code==="module-record-reference-invalid")).toBe(true);expect(rows).toEqual([]);
  }else{
   expect(errors).toEqual([]);expect(rows).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing compiled result");
   const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const result of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.name,g.x,g.y]]:[])).toEqual([["ReadL",23,41],["ReadR",31,42],["Independent",83,59],["Read",83,59]]);
   }
  }
 });
 it("uninstantiated parameterless template is not an actual call graph root",async()=>{
  // Semantic receipt only: the previous compiler's cyclic field projection
  // can hang if explicitly instantiated. Never evaluate the absent instance.
  const source="nui 1\n"+definition(false,parameterless)+"\n"+independent;
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("/3216/unused.nui"),normalizedSource:source,sourceRevision:1},
    stagedAuthoredEndpoint:true,loader:{async loadSavedDependency(){return {status:"failed",reason:"missing"};}},declarationContributors:[moduleDeclarationContributor]});
  const analysis=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  expect(graph.valid).toBe(true);expect(analysis.valid).toBe(true);
  expect(analysis.diagnostics.filter(d=>d.code==="dependency-cycle")).toEqual([]);
 });
});

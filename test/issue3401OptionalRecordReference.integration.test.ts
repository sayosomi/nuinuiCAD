// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildRecordImport } from "./issue1439Support";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing real Rust stdio artifact");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());
const text=(lines:readonly string[])=>["nui 1",...lines].join("\n");
const optionalKey="diagnostic.module-optional-value-required";
const shapes=[
  {shape:"empty",definition:"record Leaf()",constructor:"Leaf()"},
  {shape:"array",definition:"record Leaf(values:number[])",constructor:"Leaf(values:[17,23])"},
  {shape:"geometry",definition:"record Leaf(p:point)",constructor:"Leaf(p:coordinate(x:17,y:23))"},
  {shape:"scalar",definition:"record Leaf(v:number)",constructor:"Leaf(v:17)"}
] as const;
const scopes=["root","example","module","saved"] as const;
const evaluate=async(c:LastGoodDslDocument,expected:readonly (readonly number[])[])=>{
  const options=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const result of [evaluateElementsReferencePayload(c.document.elements,options),await rust.evaluate(c.document.elements,options)]){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Safe")?[[g.x,g.y]]:[])).toEqual(expected);
  }
};
const cases=shapes.flatMap(shape=>scopes.flatMap(scope=>[false,true].flatMap(present=>[false,true].map(optional=>({...shape,scope,present,optional})))))
  // The pre-existing root/Example scalar optional-field backing limitation
  // is outside required-input admission; do not make it a new positive.
  .filter(({shape,scope,optional})=>!(shape==="scalar"&&optional&&(scope==="root"||scope==="example")));
it.each(cases)("$scope $shape present=$present optional-wrapper=$optional admits by declared wrapper only",async({definition,constructor,scope,present,optional})=>{
  const headers=[definition,`record Box(next:Leaf${optional?"?":""})`];
  const body=[`const Maybe:Leaf?=${present?constructor:"none"}`,"const B:Box=Box(next:Maybe)",`point Safe=coordinate(x:${scope==="module"||scope==="saved"?"X":"41"},y:59)`];
  const moduleBody=[...headers,"export module M(X:number){",...body,"}"];
  const source=scope==="root"?text([...headers,...body]):scope==="example"?text([...headers,"example {",...body,"}"]):
    scope==="module"?text([...moduleBody,"instance One=M(X:41)","instance Two=M(X:47)"]):
      text(['import "./lib.nui" as lib',"instance One=lib::M(X:41)","instance Two=lib::M(X:47)","point Independent=coordinate(x:3,y:4)"]);
  const saved=text(moduleBody);
  const graph=scope==="saved"?await buildRecordImport(source,{"lib.nui":saved},undefined,true):null;
  const c=graph?.compiled??compileFreshCanonicalText(source,true,true).currentCompiled;
  if(optional){
    expect(c.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(c))throw Error("missing valid document");
    await evaluate(c,scope==="module"||scope==="saved"?[[41,59],[47,59]]:[[41,59]]);
    return;
  }
  expect(c.document).toBeNull();
  const actualSource=graph?saved:source;
  const start=actualSource.indexOf("Box(next:Maybe)")+"Box(next:".length;
  const errors=c.diagnostics.filter(d=>d.presentation?.key===optionalKey);
  expect(errors).toHaveLength(1);
  if(graph){
    expect(errors[0]?.code).toBe("module-semantic-invalid");
    expect(errors[0]?.location?.source).toMatchObject({kind:"dependency-saved",documentId:"/issue1439/lib.nui"});
    expect(errors[0]?.location?.range).toEqual({from:start,to:start+5});
    expect(c.statements.some(s=>s.name==="Independent")).toBe(true);
  }else{
    expect(errors[0]?.code).toBe("module-record-reference-invalid");
    expect(errors[0]?.physicalSpan?.segments).toEqual([{from:start,to:start+5}]);
    expect(c.statements.some(s=>s.name==="Safe")).toBe(true);
  }
});

it.each(shapes.flatMap(s=>[false,true].flatMap(present=>[false,true].map(overridden=>({...s,present,overridden})))))("$shape required default present=$present overridden=$overridden is checked at its definition",({definition,constructor,present,overridden})=>{
  const source=text([definition,`const Maybe:Leaf?=${present?constructor:"none"}`,"record Box(next:Leaf=Maybe)",
    `const B:Box=Box(${overridden?`next:${constructor}`:""})`,"point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const start=source.indexOf("next:Leaf=Maybe")+"next:Leaf=".length;
  const errors=c.diagnostics.filter(d=>d.presentation?.key===optionalKey);
  expect(errors).toHaveLength(1);
  expect(errors[0]?.physicalSpan?.segments).toEqual([{from:start,to:start+5}]);
  expect(c.statements.some(s=>s.name==="Safe")).toBe(true);
});

it.each([false,true])("valid optional default, explicit required value and optional alias present=%s",async present=>{
  const source=text(["record Leaf()",`const Maybe:Leaf?=${present?"Leaf()":"none"}`,"record Optional(next:Leaf?=Maybe)",
    "record Required(next:Leaf)","const R:Leaf=Leaf()","const B:Required=Required(next:R)","const A:Optional=Optional()",
    "const Override:Optional=Optional(next:R)","const Copy:Leaf?=Maybe","point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid document");
  await evaluate(c,[[41,59]]);
});

it.each([false,true].flatMap(present=>[false,true].flatMap(optional=>[false,true].map(saved=>({present,optional,saved})))))("Module actual optional=$optional present=$present saved=$saved",async({present,optional,saved})=>{
  const definition=["export record Leaf(v:number)",`export module Read(V:Leaf${optional?"?":""},X:number){`,"point Safe=coordinate(x:X,y:59)","}"];
  const type=saved?"lib::Leaf":"Leaf";
  const call=saved?"lib::Read":"Read";
  const source=text([...(saved?['import "./lib.nui" as lib']:definition),`const Maybe:${type}?=${present?`${type}(v:17)`:"none"}`,
    `instance One=${call}(V:Maybe,X:41)`,`instance Two=${call}(V:Maybe,X:47)`,"point Independent=coordinate(x:3,y:4)"]);
  const graph=saved?await buildRecordImport(source,{"lib.nui":text(definition)},undefined,true):null;
  const c=graph?.compiled??compileFreshCanonicalText(source,true,true).currentCompiled;
  if(optional){
    expect(c.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(c))throw Error("missing valid Module actual");
    await evaluate(c,[[41,59],[47,59]]);
  }else{
    expect(c.document).toBeNull();
    const errors=c.diagnostics.filter(d=>d.presentation?.key===optionalKey);
    expect(errors).toHaveLength(2);
    expect(errors.map(d=>d.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join("")??(d.location&&source.slice(d.location.range.from,d.location.range.to)))).toEqual(["Maybe","Maybe"]);
    expect(c.statements.some(s=>s.name==="Independent")).toBe(true);
  }
});

it.each(scopes.flatMap(scope=>[false,true].flatMap(present=>["if","match"].map(form=>({scope,present,form})))))("$scope required whole $form rejects optional reference even if unselected present=$present",async({scope,present,form})=>{
  const headers=["record Leaf(v:number)"];
  const body=[`const Maybe:Leaf?=${present?"Leaf(v:17)":"none"}`,"const N:number?=none",
    form==="if"?"const X:Leaf=if(false){Maybe}else{Leaf(v:23)}":"const X:Leaf=match N {none=>Leaf(v:23) some V=>Maybe}","point Safe=coordinate(x:41,y:59)"];
  const moduleBody=[...headers,"export module M(){",...body,"}"];
  const source=scope==="root"?text([...headers,...body]):scope==="example"?text([...headers,"example {",...body,"}"]):
    scope==="module"?text([...moduleBody,"instance One=M()","instance Two=M()"]):text(['import "./lib.nui" as lib',"instance One=lib::M()","instance Two=lib::M()"]);
  const saved=text(moduleBody);
  const graph=scope==="saved"?await buildRecordImport(source,{"lib.nui":saved},undefined,true):null;
  const c=graph?.compiled??compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const authored=graph?compileFreshCanonicalText(saved,true,true).currentCompiled:c;
  const actualSource=graph?saved:source;
  const errors=authored.diagnostics.filter(d=>d.code==="record-reference-not-record");
  expect(errors).toHaveLength(1);
  expect(errors[0]?.physicalSpan?.segments.map(s=>actualSource.slice(s.from,s.to)).join("")).toBe("Maybe");
  expect([...authored.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.values()??[]].find(v=>v.name==="X")?.valueExpression).toBeNull();
  expect(authored.statements.some(s=>s.name==="Safe")).toBe(true);
  if(graph)expect(graph.graph.diagnostics.some(d=>d.code==="import-invalid-source")).toBe(true);
});

it.each([false,true])("optional whole branches, explicit narrowing and coalesce preserve actual values present=%s",async present=>{
  const source=text(["record Leaf(v:number)",`const Maybe:Leaf?=${present?"Leaf(v:17)":"none"}`,"const N:number?=none",
    "const A:Leaf?=if(true){Maybe}else{none}","const B:Leaf?=match N {none=>Maybe some V=>none}",
    "const C:Leaf=match Maybe {none=>Leaf(v:23) some V=>V}","const D:Leaf=Maybe??Leaf(v:23)",
    "point Safe=coordinate(x:(A?.v??99)+(B?.v??99),y:C.v+D.v)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid guarded document");
  await evaluate(c,[[present?34:198,present?34:46]]);
});

it("mapped whole bare optional result is rejected, but the existing bare coalesce operand admission is preserved",()=>{
  const common=["record Leaf(v:number)","const M:Leaf?=Leaf(v:17)","const Items:Leaf[]=[Leaf(v:3)]"];
  const invalid=compileFreshCanonicalText(text([...common,"const B:Leaf[]=for j in Items {M}","point Safe=coordinate(x:41,y:59)"]),true,true).currentCompiled;
  expect(invalid.document).toBeNull();
  expect(invalid.diagnostics.some(d=>d.presentation?.key===optionalKey)).toBe(true);
  // This is an existing compiler-admission control, not a claim about the
  // separately unsupported mapped coalesce consumer runtime.
  const valid=compileFreshCanonicalText(text([...common,"const B:Leaf[]=for j in Items {M??Leaf(v:23)}","point Safe=coordinate(x:41,y:59)"]),true,true).currentCompiled;
  expect(valid.diagnostics).toEqual([]);
  expect(isLastGoodDslDocument(valid)).toBe(true);
});

it.each([
  ["indexed",["record Leaf(v:number)","const A:Leaf?[]=[Leaf(v:17)]","const Items:Leaf[]=[Leaf(v:3)]","const B:Leaf[]=for j in Items {A[0]??Leaf(v:23)}"]],
  ["public",["record Leaf(v:number)","module M(){","const V:Leaf?=Leaf(v:17)","export {V}","}","instance I=M()","const Items:Leaf[]=[Leaf(v:3)]","const B:Leaf[]=for j in Items {I.V??Leaf(v:23)}"]],
  ["parameter",["record Leaf(v:number)","module M(P:Leaf?){","const Items:Leaf[]=[Leaf(v:3)]","const B:Leaf[]=for j in Items {P??Leaf(v:23)}","}","instance I=M(P:Leaf(v:17))"]]
] as const)("does not widen the existing mapped %s optional selection",(_name,lines)=>{
  const c=compileFreshCanonicalText(text([...lines,"point Safe=coordinate(x:41,y:59)"]),true,true).currentCompiled;
  expect(c.document).toBeNull();
  expect(c.diagnostics.some(d=>d.code==="module-record-reference-invalid")).toBe(true);
  expect(c.diagnostics.some(d=>d.code==="coalesce-type-mismatch")).toBe(true);
});

it("same-spelled namespace values retain their exact wrapper and owner",async()=>{
  const prefix=["record Leaf()","record Box(next:Leaf)","namespace Left {","const Maybe:Leaf?=Leaf()","}","namespace Right {","const Maybe:Leaf=Leaf()","}"];
  const good=compileFreshCanonicalText(text([...prefix,"const B:Box=Box(next:Right::Maybe)","point Safe=coordinate(x:41,y:59)"]),true,true).currentCompiled;
  expect(good.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(good))throw Error("missing exact required namespace owner");
  await evaluate(good,[[41,59]]);
  const source=text([...prefix,"const B:Box=Box(next:Left::Maybe)","point Safe=coordinate(x:41,y:59)"]);
  const bad=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(bad.document).toBeNull();
  expect(bad.diagnostics.filter(d=>d.presentation?.key===optionalKey).map(d=>d.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join(""))).toEqual(["Left::Maybe"]);
});

it("wrong nominal identity is rejected independently of the optional wrapper",async()=>{
  const files={"left.nui":text(["export record Leaf()"]),"right.nui":text(["export record Leaf()"])};
  const prefix=['import "./left.nui" as left','import "./right.nui" as right',"record Box(next:left::Leaf)","const Maybe:right::Leaf?=none"];
  const result=await buildRecordImport(text([...prefix,"const B:Box=Box(next:Maybe)","point Safe=coordinate(x:41,y:59)"]),files,undefined,true);
  expect(result.compiled.document).toBeNull();
  expect(result.errors.some(d=>d.presentation?.key==="diagnostic.module-record-invalid-reference")).toBe(true);
  expect(result.errors.some(d=>d.presentation?.key===optionalKey)).toBe(false);
});

it("required scalar field has no invalid projected leaf and keeps independent partial Source and last-good geometry",async()=>{
  const good=text(["record Leaf(v:number)","record Box(next:Leaf)","const Maybe:Leaf?=Leaf(v:17)","const R:Leaf=Leaf(v:17)","const B:Box=Box(next:R)","point Safe=coordinate(x:41,y:59)"]);
  const base=compileFreshCanonicalText(good,true,true);
  expect(base.diagnostics).toEqual([]);
  const safeId=base.doc.document.elements.find(e=>e.name==="Safe")?.id;
  const bad=good.replace("Box(next:R)","Box(next:Maybe)");
  const rejected=compileCanonicalText(base,bad);
  expect(rejected.status).toBe("fatal");
  expect(rejected.sourceText).toBe(bad);
  expect(rejected.currentCompiled.document).toBeNull();
  const b=[...rejected.currentCompiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.values()??[]].find(v=>v.name==="B");
  expect(b).toBeDefined();
  expect(rejected.currentCompiled.moduleSemanticAnalysis?.rootRecordValuesByStatementId.get(b!.statementId)?.fields[0]?.valueExpression).toEqual({kind:"record",expression:null});
  expect(rejected.currentCompiled.bindingVersions?.versions.filter(v=>v.bindingId.includes(b!.statementId))??[]).toEqual([]);
  expect(rejected.doc.document.elements.find(e=>e.name==="Safe")?.id).toBe(safeId);
  await evaluate(rejected.doc,[[41,59]]);
  const repaired=compileCanonicalText(rejected,good);
  expect(repaired.diagnostics).toEqual([]);
  expect(repaired.doc.document.elements.find(e=>e.name==="Safe")?.id).toBe(safeId);
  await evaluate(repaired.doc,[[41,59]]);
});

it.each([false,true].flatMap(present=>[false,true].map(optional=>({present,optional}))))("local nested Module argument optional=$optional present=$present",async({present,optional})=>{
  const source=text(["record Leaf(v:number)",`module Consume(V:Leaf${optional?"?":""},X:number){`,"point Safe=coordinate(x:X,y:59)","}",
    "module Outer(X:number){",`const Maybe:Leaf?=${present?"Leaf(v:17)":"none"}`,"instance Inner=Consume(V:Maybe,X:X)","}",
    "instance One=Outer(X:41)","instance Two=Outer(X:47)","point Independent=coordinate(x:3,y:4)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  if(optional){
    expect(c.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(c))throw Error("missing valid nested Module actual");
    await evaluate(c,[[41,59],[47,59]]);
  }else{
    expect(c.document).toBeNull();
    const errors=c.diagnostics.filter(d=>d.presentation?.key===optionalKey);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join("")).toBe("Maybe");
    expect(c.statements.some(s=>s.name==="Independent")).toBe(true);
  }
});

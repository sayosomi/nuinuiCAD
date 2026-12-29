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
const shapes=[
  {name:"empty",definition:"record Leaf()",constructor:"Leaf()"},
  {name:"array",definition:"record Leaf(values:number[])",constructor:"Leaf(values:[11,13])"},
  {name:"geometry",definition:"record Leaf(p:point)",constructor:"Leaf(p:coordinate(x:11,y:12))"},
  {name:"scalar",definition:"record Leaf(v:number)",constructor:"Leaf(v:11)"}
] as const;
const scopes=["root","example","module","saved"] as const;
const text=(lines:readonly string[])=>["nui 1",...lines].join("\n");
const code="none-requires-optional-type";
const key=`diagnostic.${code}`;
const evaluate=async(c:LastGoodDslDocument,expected:readonly (readonly number[])[])=>{
  const options=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const result of [evaluateElementsReferencePayload(c.document.elements,options),await rust.evaluate(c.document.elements,options)]){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Safe")?[[g.x,g.y]]:[])).toEqual(expected);
  }
};
const cases=shapes.flatMap(shape=>scopes.flatMap(scope=>["field","whole"].flatMap(form=>[false,true].map(optional=>({shape:shape.name,definition:shape.definition,scope,form,optional})))));
it.each(cases)("$scope $shape $form optional=$optional admits only the declared optional wrapper",async({definition,scope,form,optional})=>{
  const headers=[definition,...(form==="field"?[`record Box(next:Leaf${optional?"?":""})`]:[])];
  const value=form==="field"?"const B:Box=Box(next:none)":`const B:Leaf${optional?"?":""}=none`;
  const body=[value,`point Safe=coordinate(x:${scope==="module"||scope==="saved"?"X":"41"},y:59)`];
  const moduleBody=[...headers,"export module M(X:number){",...body,"}"];
  const source=scope==="root"?text([...headers,...body]):scope==="example"?text([...headers,"example {",...body,"}"]):
    scope==="module"?text([...moduleBody,"instance One=M(X:41)","instance Two=M(X:47)"]):
      text(['import "./lib.nui" as lib',"instance One=lib::M(X:41)","instance Two=lib::M(X:47)","point Independent=coordinate(x:3,y:4)"]);
  const savedSource=text(moduleBody);
  const graph=scope==="saved"?await buildRecordImport(source,{"lib.nui":savedSource},undefined,true):null;
  const c=graph?.compiled??compileFreshCanonicalText(source,true,true).currentCompiled;
  if(optional){
    expect(c.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(c))throw Error("missing valid document");
    await evaluate(c,scope==="module"||scope==="saved"?[[41,59],[47,59]]:[[41,59]]);
    return;
  }
  // A saved fatal declaration is rejected before graph execution. The
  // canonical saved Source itself must still carry the exact literal range.
  expect(c.document).toBeNull();
  if(graph){
    expect(c.statements.some(s=>s.name==="Independent")).toBe(true);
    const local=compileFreshCanonicalText(savedSource,true,true).currentCompiled;
    const literal=local.diagnostics.filter(d=>d.code===code&&d.presentation?.key===key);
    expect(literal).toHaveLength(1);
    expect(literal[0]?.physicalSpan?.segments.map(s=>savedSource.slice(s.from,s.to)).join("")).toBe("none");
    expect(local.document).toBeNull();
    expect(local.statements.some(s=>s.name==="Safe")).toBe(true);
    if(form==="field"){
      const imported=c.diagnostics.filter(d=>d.code==="module-semantic-invalid"&&d.presentation?.key===key);
      expect(imported).toHaveLength(1);
      expect(imported[0]?.location?.source).toMatchObject({kind:"dependency-saved",documentId:"/issue1439/lib.nui"});
      const range=imported[0]?.location?.range;
      expect(range&&savedSource.slice(range.from,range.to)).toBe("none");
    }else{
      expect(graph.graph.diagnostics.some(d=>d.code==="import-invalid-source")).toBe(true);
      expect(c.diagnostics.some(d=>d.code==="module-unresolved-callee")).toBe(true);
    }
  }else{
    const literal=c.diagnostics.filter(d=>d.code===code&&d.presentation?.key===key);
    expect(literal).toHaveLength(1);
    expect(literal[0]?.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join("")).toBe("none");
    expect(c.statements.some(s=>s.name==="Safe")).toBe(true);
  }
});

it.each(shapes)("$name required constructor and optional omission/default retain their source behavior",async({definition,constructor})=>{
  const source=text([definition,"record Required(next:Leaf)","record Optional(next:Leaf?=none)",`const L:Leaf=${constructor}`,
    "const Direct:Required=Required(next:L)","const Copy:Required=Direct","const Omitted:Optional=Optional()","const Explicit:Optional=Optional(next:none)",
    "point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid document");
  await evaluate(c,[[41,59]]);
});

it.each([
  {definition:"record Box(next:Leaf)",initializer:"Box()",code:"record-constructor-missing-field"},
  {definition:"record Box(next:Leaf)",initializer:"Box(next:Other())",code:"module-record-reference-invalid"},
  {definition:"record Box(next:Leaf)",initializer:"Box(next:17)",code:"module-record-reference-invalid"},
  {definition:"record Box(next:Leaf=none)",initializer:"Box(next:Leaf())",code:"record-field-default-type-mismatch"}
])("retains the original invalid constructor diagnostic $initializer",({definition,initializer,code})=>{
  const c=compileFreshCanonicalText(text(["record Leaf()","record Other()",definition,`const B:Box=${initializer}`,"point Safe=coordinate(x:41,y:59)"]),true,true).currentCompiled;
  expect(c.document).toBeNull();
  expect(c.diagnostics.some(d=>d.code===code)).toBe(true);
});

it("a rejected required none retains the exact independent Source and last-good geometry; repair preserves its identity",async()=>{
  const good=text(["record Leaf(v:number)","record Box(next:Leaf)","const B:Box=Box(next:Leaf(v:11))","point Safe=coordinate(x:41,y:59)"]);
  const base=compileFreshCanonicalText(good,true,true);
  expect(base.diagnostics).toEqual([]);
  const safeId=base.doc.document.elements.find(e=>e.name==="Safe")?.id;
  const bad=good.replace("next:Leaf(v:11)","next:none");
  const rejected=compileCanonicalText(base,bad);
  expect(rejected.status).toBe("fatal");
  expect(rejected.sourceText).toBe(bad);
  expect(rejected.currentCompiled.document).toBeNull();
  expect(rejected.currentCompiled.statements.some(s=>s.name==="Safe")).toBe(true);
  expect(rejected.doc.document.elements.find(e=>e.name==="Safe")?.id).toBe(safeId);
  await evaluate(rejected.doc,[[41,59]]);
  const repaired=compileCanonicalText(rejected,good);
  expect(repaired.diagnostics).toEqual([]);
  expect(repaired.doc.document.elements.find(e=>e.name==="Safe")?.id).toBe(safeId);
  await evaluate(repaired.doc,[[41,59]]);
});

it.each([
  ["nested constructor",["record Leaf()","record Box(next:Leaf)","record Outer(mid:Box)","const B:Outer=Outer(mid:Box(next:none))"]],
  ["inline Module argument",["record Leaf()","record Box(next:Leaf)","module M(B:Box){","point Inner=coordinate(x:1,y:2)","}","instance I=M(B:Box(next:none))"]],
  ["unselected constructor",["record Leaf()","record Box(next:Leaf)","const B:Box=if(false){Box(next:none)}else{Box(next:Leaf())}"]],
  ["unselected scalar constructor",["record Leaf(v:number)","record Box(next:Leaf)","const B:Box=if(false){Box(next:none)}else{Box(next:Leaf(v:2))}"]]
] as const)("validates the exact literal in a %s before evaluating the value",(_name,lines)=>{
  const source=text([...lines,"point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const errors=c.diagnostics.filter(d=>d.code===code&&d.presentation?.key===key);
  expect(errors).toHaveLength(1);
  expect(errors[0]?.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join("")).toBe("none");
  expect(c.statements.some(s=>s.name==="Safe")).toBe(true);
});

it("different saved nominal identities with identical field shapes remain distinct",async()=>{
  const files={"left.nui":text(["export record Leaf()"]),"right.nui":text(["export record Leaf()"])};
  const prefix=['import "./left.nui" as left','import "./right.nui" as right',"record Box(next:left::Leaf)","record Optional(next:left::Leaf?)"];
  const good=await buildRecordImport(text([...prefix,"const R:Box=Box(next:left::Leaf())","const Maybe:Optional=Optional(next:none)","point Safe=coordinate(x:41,y:59)"]),files,undefined,true);
  expect(good.errors).toEqual([]);
  if(!isLastGoodDslDocument(good.compiled))throw Error("missing valid imported document");
  await evaluate(good.compiled,[[41,59]]);
  const bad=await buildRecordImport(text([...prefix,"const R:Box=Box(next:right::Leaf())","point Safe=coordinate(x:41,y:59)"]),files,undefined,true);
  expect(bad.compiled.document).toBeNull();
  expect(bad.errors.some(d=>d.code==="module-record-reference-invalid")).toBe(true);
  expect(bad.errors.some(d=>d.presentation?.key===key)).toBe(false);
});

it.each([false,true])("existing explicit whole optional coalesce and ordinary scalar read present=%s",async present=>{
  const source=text(["record Leaf(v:number)",`const Maybe:Leaf?=${present?"Leaf(v:17)":"none"}`,
    "const Required:Leaf=Maybe ?? Leaf(v:23)","point Safe=coordinate(x:Required.v,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid coalesce document");
  await evaluate(c,[[present?17:23,59]]);
});

it.each(["field","whole"] as const)("invalid %s none is not a semantic value or a scalar producer",form=>{
  const source=text(["record Leaf(v:number)","record Box(next:Leaf)",form==="field"?"const B:Box=Box(next:none)":"const B:Leaf=none","point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const value=[...c.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.values()??[]].find(v=>v.name==="B");
  expect(value).toBeDefined();
  expect(value?.valueExpression).toBeNull();
  if(form==="field"){
    const field=c.moduleSemanticAnalysis?.rootRecordValuesByStatementId.get(value!.statementId)?.fields[0];
    expect(field?.expectedType.kind).toBe("record");
    expect(field?.valueExpression).toBeNull();
  }else{
    expect(value?.constructor).toBeNull();
  }
  expect(c.bindingVersions?.versions.filter(v=>v.bindingId.includes(value!.statementId))??[]).toEqual([]);
  expect(c.statements.some(s=>s.name==="Safe")).toBe(true);
});

const dynamicRequiredForms=[
  {name:"if selected none",declarations:[],expression:"if(true){none}else{Leaf(v:17)}"},
  {name:"if unselected none",declarations:[],expression:"if(false){none}else{Leaf(v:17)}"},
  {name:"match none",declarations:["const V:number?=none"],expression:"match V {none=>none some N=>Leaf(v:N)}"},
  {name:"nested unselected none",declarations:[],expression:"if(true){if(false){none}else{Leaf(v:17)}}else{Leaf(v:23)}"},
  {name:"coalesce inactive right none",declarations:["const M:Leaf?=Leaf(v:17)"],expression:"M ?? none"},
  {name:"coalesce selected right none",declarations:["const M:Leaf?=none"],expression:"M ?? none"}
];
it.each(scopes.flatMap(scope=>dynamicRequiredForms.map(form=>({...form,scope}))))("$scope required Record $name is statically rejected at the authored none",async({scope,declarations,expression})=>{
  const headers=["record Leaf(v:number)"];
  const body=[...declarations,`const X:Leaf=${expression}`,"point Safe=coordinate(x:41,y:59)"];
  const moduleBody=[...headers,"export module M(){",...body,"}"];
  const source=scope==="root"?text([...headers,...body]):scope==="example"?text([...headers,"example {",...body,"}"]):
    scope==="module"?text([...moduleBody,"instance One=M()","instance Two=M()"]):
      text(['import "./lib.nui" as lib',"instance One=lib::M()","instance Two=lib::M()","point Independent=coordinate(x:3,y:4)"]);
  const savedSource=text(moduleBody);
  const graph=scope==="saved"?await buildRecordImport(source,{"lib.nui":savedSource},undefined,true):null;
  const c=graph?.compiled??compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const authored=graph?compileFreshCanonicalText(savedSource,true,true).currentCompiled:c;
  const authoredSource=graph?savedSource:source;
  expect(authored.document).toBeNull();
  const errors=authored.diagnostics.filter(d=>d.code===code&&d.presentation?.key===key);
  expect(errors).toHaveLength(1);
  const expressionStart=authoredSource.indexOf(`const X:Leaf=${expression}`)+"const X:Leaf=".length;
  const literalOffset=expression.startsWith("match")?expression.indexOf("=>none")+2:expression.indexOf("none");
  expect(errors[0]?.physicalSpan?.segments).toEqual([{from:expressionStart+literalOffset,to:expressionStart+literalOffset+4}]);
  expect(authored.statements.some(s=>s.name==="Safe")).toBe(true);
  const value=[...authored.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.values()??[]].find(v=>v.name==="X");
  expect(value?.valueExpression).toBeNull();
  expect(authored.bindingVersions?.versions.filter(v=>v.bindingId.includes(value!.statementId))??[]).toEqual([]);
  if(graph){
    expect(graph.graph.diagnostics.some(d=>d.code==="import-invalid-source")).toBe(true);
    expect(c.statements.some(s=>s.name==="Independent")).toBe(true);
  }
});

it.each([false,true])("optional whole if and match retain none for both actuals present=%s",async present=>{
  const source=text(["record Leaf(v:number)",`const V:number?=${present?"17":"none"}`,`const Flag:boolean=${present}`,
    "const A:Leaf?=if(Flag){Leaf(v:17)}else{none}","const B:Leaf?=match V {none=>none some N=>Leaf(v:N)}",
    "point Safe=coordinate(x:A?.v??99,y:B?.v??59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("missing valid optional branch document");
  await evaluate(c,[[present?17:99,present?17:59]]);
});

it("literal-none coalesce left is still not inferred by the Record frontend",()=>{
  const source=text(["record Leaf(v:number)","const X:Leaf=none ?? Leaf(v:23)","point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  expect(c.diagnostics.map(d=>d.code)).toEqual(["coalesce-type-mismatch"]);
});

it("a bad branch does not suppress a different constructor error or the other none literal",()=>{
  const source=text(["record Leaf(v:number)","const X:Leaf=if(true){none}else{if(false){none}else{Leaf(w:17)}}","point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const errors=c.diagnostics.filter(d=>d.code===code);
  expect(errors).toHaveLength(2);
  expect(errors.map(d=>d.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join(""))).toEqual(["none","none"]);
  expect(errors[0]?.physicalSpan?.segments).not.toEqual(errors[1]?.physicalSpan?.segments);
  expect(c.diagnostics.some(d=>d.code==="record-constructor-unknown-field")).toBe(true);
  expect(c.diagnostics.some(d=>d.code==="record-constructor-missing-field")).toBe(true);
});

it("coalesce right remains required even when the result is assigned to an optional Record",()=>{
  const source=text(["record Leaf(v:number)","const M:Leaf?=Leaf(v:17)","const X:Leaf?=M ?? none","point Safe=coordinate(x:41,y:59)"]);
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.document).toBeNull();
  const errors=c.diagnostics.filter(d=>d.code===code);
  expect(errors).toHaveLength(1);
  expect(errors[0]?.physicalSpan?.segments.map(s=>source.slice(s.from,s.to)).join("")).toBe("none");
});

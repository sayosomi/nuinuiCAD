// @vitest-environment node
import { afterAll, beforeAll, expect, it, inject } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { moduleRecordCollectionBinderFieldIdForPath } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildRecordImport } from "./issue1439Support";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Expected immutable real Rust binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());
const checked=(source:string)=>{
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Expected compiled document");
  return c;
};
const prepare=(c:LastGoodDslDocument)=>{
  const options=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(c.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {options,prepared};
};
const evaluate=async(c:LastGoodDslDocument)=>{
  const {options,prepared}=prepare(c);
  return [evaluateElementsReferencePayload(c.document.elements,options),await rust.evaluateInput(prepared.input)];
};
type Scope="root"|"example"|"module"|"saved";
type Outer="none"|"range"|"record";
type Carry="none"|"outer"|"inner"|"both";
const matrix: {scope:Scope;outer:Outer;carry:Carry;alias:boolean}[]=[];
for(const outer of ["none","range","record"] as const)for(const carry of ["none","outer","inner","both"] as const)for(const alias of [false,true]){
  if(outer==="none"&&(carry==="outer"||carry==="both"))continue;
  matrix.push({scope:"root",outer,carry,alias});
  if(outer!=="none"&&carry==="inner")matrix.push({scope:"example",outer,carry,alias});
  if(outer!=="none"&&(carry==="none"||carry==="outer")&&(!alias||outer==="record"))
    for(const scope of ["example","module","saved"] as const)matrix.push({scope,outer,carry,alias});
}
const headers=["nui 1","record R(v:number)"];
it.each(matrix)("$scope $outer $carry alias=$alias uses the actual inner frame",async({scope,outer,carry,alias})=>{
  const outerCarry=carry==="outer"||carry==="both",innerCarry=carry==="inner"||carry==="both";
  const read=alias?"Copy.v":"k.v";
  const stage2=outer!=="none"&&carry==="inner";
  const ordinate=outer==="record"?"j.v":outer==="range"?"j":"0";
  const block=["const A:R[]=[R(v:11),R(v:13)]","const B:R[]=[R(v:21),R(v:23)]",
    ...(outer==="none"?[]:[`for j in ${outer==="range"?"range(min:0,max:1,step:1)":"A"}${outerCarry?" carry sum:number=0":""} {`]),
    `for k in B${innerCarry?" carry inner:number=0":""} {`,...(alias?["const Copy:R=k"]:[]),
    `point Read=coordinate(x:${read},y:${ordinate})`,
    ...(stage2?[`point Incoming=coordinate(x:inner,y:${ordinate})`]:[]),
    ...(innerCarry?[`next inner=inner+${read}`]:[]),"}",
    ...(outer==="none"?[]:[...(stage2?[`point Final=coordinate(x:inner,y:${ordinate})`]:[]),...(outerCarry?[`next sum=sum+${outer==="record"?"j.v":"j"}`]:[]),"}"]),"point Independent=coordinate(x:91,y:92)"];
  const c=scope==="saved"?(await buildRecordImport('nui 1\nimport "./lib.nui" as lib\ninstance One=lib::M()\ninstance Two=lib::M()',
    {"lib.nui":[...headers,"export module M(){",...block,"}"].join("\n")},undefined,true)).compiled:
    checked([...headers,...(scope==="root"?block:[scope==="example"?"example {":"module M(){",...block,"}",
      ...(scope==="module"?["instance One=M()","instance Two=M()"]:[])])].join("\n"));
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Expected canonical document");
  const expected=(outer==="none"?[0]:outer==="range"?[0,1]:[11,13]).flatMap(y=>[[21,y],[23,y]]);
  const expectedRows=scope==="module"||scope==="saved"?[...expected,...expected]:expected;
  const {prepared}=prepare(c);
  const results=await evaluate(c);
  for(const payload of results){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[])).toEqual(expectedRows);
    const rows=payload.forGroupGeneratedRows?.filter(row=>row.elementName.endsWith("Read"))??[];
    expect(rows).toHaveLength(expectedRows.length);
    expect(new Set(rows.map(row=>row.generatedElementId)).size).toBe(expectedRows.length);
    if(stage2){
      const ys=outer==="range"?[0,1]:[11,13];
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Incoming")?[[g.x,g.y]]:[]))
        .toEqual(ys.flatMap(y=>[[0,y],[21,y]]));
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Final")?[[g.x,g.y]]:[]))
        .toEqual(ys.map(y=>[44,y]));
      const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="k");
      const parent=prepared.input.elements.find(e=>e.id===child?.parentGroupId);
      if(child?.type!=="forGroup"||parent?.type!=="forGroup")throw Error("missing actual iteration owners");
      expect(prepared.input.bindingVersions?.forGroupOwners.map(owner=>owner.elementId)).toEqual([parent.id,child.id]);
      expect(prepared.input.bindingVersions?.forGroupOwners.find(owner=>owner.elementId===child.id))
        .toMatchObject({requiredDirectParentOwnerStatementId:parent.id});
      expect(rows.map(row=>row.occurrencePath)).toEqual([0,1].flatMap(i=>[0,1].map(j=>[
        {templateForGroupId:parent.id,iterationIndex:i},{templateForGroupId:child.id,iterationIndex:j}
      ])));
      const final=payload.forGroupGeneratedRows?.filter(row=>row.elementName.endsWith("Final"))??[];
      expect(final.map(row=>row.occurrencePath)).toEqual([0,1].map(i=>[{templateForGroupId:parent.id,iterationIndex:i}]));
    }
  }
  if((scope==="root"||scope==="example")&&outer!=="none"&&!innerCarry){
    const inner=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="k");
    const parent=prepared.input.elements.find(e=>e.id===inner?.parentGroupId);
    const readElement=prepared.input.elements.find(e=>e.name==="Read");
    if(inner?.type!=="forGroup"||parent?.type!=="forGroup"||!readElement)throw Error("missing nested owner");
    const projection=inner.iterationRecordProjection!;
    const path=[{recordStatementId:projection.typeIdentity,fieldIndex:0}];
    const bindingId=moduleRecordCollectionBinderFieldIdForPath([],`binding:iteration:${inner.id}`,path);
    expect(projection.fields).toEqual([{...path[0],fieldPath:path,type:{kind:"number"},bindingId}]);
    expect(inner.recordIterationFrame).toMatchObject({typeIdentity:projection.typeIdentity,sourceValueId:inner.iterationSourceValueId,
      memberValueIds:[expect.any(String),expect.any(String)]});
    expect(prepared.input.bindingVersions?.recordIterationSourceAuthority?.some(authority=>authority.ownerElementId===inner.id&&authority.sourceValueId===inner.iterationSourceValueId)).toBe(true);
    expect(prepared.input.bindingVersions?.forGroupOwners.some(owner=>owner.elementId===inner.id)).toBe(false);
    expect(prepared.input.bindingVersions?.forGroupOwners.some(owner=>owner.elementId===parent.id)).toBe(outerCarry);
    expect(prepared.input.scalarExpressionPayload?.numericBindings.find(row=>row.elementId===readElement.id&&row.parameterKey==="x")?.typedExpression)
      .toMatchObject({kind:"reference",bindingId,type:{kind:"number"}});
    for(const result of results){
      const rows=result.forGroupGeneratedRows?.filter(row=>row.templateElementId===readElement.id)??[];
      expect(rows.map(row=>row.occurrencePath)).toEqual([0,1].flatMap(i=>[0,1].map(j=>[
        {templateForGroupId:parent.id,iterationIndex:i},{templateForGroupId:inner.id,iterationIndex:j}
      ])));
    }
  }
});

it("same-valued sibling frames retain their distinct nested nominal field paths",async()=>{
  const c=checked(["nui 1","record Inner(v:number)","record A(left:Inner,right:Inner)","record B(left:Inner,right:Inner)",
    "const ItemsA:A[]=[A(left:Inner(v:7),right:Inner(v:7))]","const ItemsB:B[]=[B(left:Inner(v:7),right:Inner(v:9))]",
    "for i in range(min:0,max:1,step:1) {","for j in ItemsA {","const Copy:A=j",
    "point First=coordinate(x:Copy.left.v,y:Copy.right.v)","}","for j in ItemsB {","const Copy:B=j",
    "point Second=coordinate(x:Copy.left.v,y:Copy.right.v)","}","}"].join("\n"));
  const {prepared}=prepare(c);
  const ids=new Set<string>();
  for(const name of ["First","Second"]){
    const read=prepared.input.elements.find(e=>e.name===name)!;
    const loop=prepared.input.elements.find(e=>e.id===read.parentGroupId);
    if(loop?.type!=="forGroup")throw Error("no sibling frame");
    const projection=loop.iterationRecordProjection!;
    expect(projection.fields).toHaveLength(2);
    expect(projection.fields[0]!.fieldIndex).toBe(projection.fields[1]!.fieldIndex);
    expect(projection.fields[0]!.fieldPath).not.toEqual(projection.fields[1]!.fieldPath);
    for(const [index,key] of ["x","y"].entries()){
      const bindingId=projection.fields[index]!.bindingId; ids.add(bindingId);
      expect(prepared.input.scalarExpressionPayload?.numericBindings.find(row=>row.elementId===read.id&&row.parameterKey===key)?.typedExpression).toMatchObject({kind:"reference",bindingId});
    }
  }
  expect(ids.size).toBe(4);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("First")?[[g.x,g.y]]:[])).toEqual([[7,7],[7,7]]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Second")?[[g.x,g.y]]:[])).toEqual([[7,9],[7,9]]);
  }
});

it.each([false,true])("empty static frame or inactive outer does not evaluate poison, emptyOuter=%s",async emptyOuter=>{
  const c=checked(["nui 1","record R(v:number)",`const A:R[]=${emptyOuter?"[]":"[R(v:1)]"}`,`const B:R[]=${emptyOuter?"[R(v:3)]":"[]"}`,
    "for i in A {","for j in B {","const Copy:R=j","point Read=coordinate(x:Copy.v/0,y:i.v)","}","}","point Independent=coordinate(x:9,y:10)"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.some(g=>g.name.endsWith("Read"))).toBe(false);
    expect(result.computedGeometry.find(g=>g.name==="Independent")).toMatchObject({x:9,y:10});
  }
});

it.each(["missing-parent","self-parent","wrong-field","wrong-frame","duplicate-field"])("native rejects a forged nested %s proof",async change=>{
  const c=checked(["nui 1","record R(v:number)","const Items:R[]=[R(v:21),R(v:23)]","for i in range(min:0,max:1,step:1) {","for j in Items {","point Read=coordinate(x:j.v,y:i)","}","}"].join("\n"));
  const {prepared}=prepare(c);
  expect((await rust.evaluateInput(prepared.input)).errors).toEqual([]);
  const input=structuredClone(prepared.input);
  const inner=input.elements.find(e=>e.type==="forGroup"&&e.variableName==="j");
  if(inner?.type!=="forGroup"||!inner.iterationRecordProjection||!inner.recordIterationFrame)throw Error("missing canonical frame");
  if(change==="missing-parent")inner.parentGroupId="missing-parent";
  if(change==="self-parent")inner.parentGroupId=inner.id;
  if(change==="wrong-field")inner.iterationRecordProjection.fields=inner.iterationRecordProjection.fields.map(field=>({...field,fieldIndex:field.fieldIndex+1}));
  if(change==="wrong-frame")inner.recordIterationFrame.memberValueIds=[...inner.recordIterationFrame.memberValueIds].reverse();
  if(change==="duplicate-field")inner.iterationRecordProjection.fields=[...inner.iterationRecordProjection.fields,...inner.iterationRecordProjection.fields];
  await expect(rust.evaluateInput(input)).rejects.toThrow(/payload-invalid|Record iteration frame/i);
});

it.each(["wrong-type","wrong-field","outside","duplicate-alias"])("compiler rejects invalid nested %s reference",negative=>{
  const body=negative==="wrong-type"?["const Copy:Other=j","point Invalid=coordinate(x:Copy.v,y:0)"]:
    negative==="wrong-field"?["const Copy:R=j","point Invalid=coordinate(x:Copy.wrong,y:0)"]:
      negative==="duplicate-alias"?["const Copy:R=j","const Copy:R=j","point Invalid=coordinate(x:Copy.v,y:0)"]:["const Copy:R=j"];
  const source=["nui 1","record R(v:number)","record Other(v:number)","const Items:R[]=[R(v:21)]","for i in range(min:0,max:1,step:1) {","for j in Items {",...body,"}","}",
    ...(negative==="outside"?["point Invalid=coordinate(x:Copy.v,y:0)"]:[])].join("\n");
  const c=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);
});

it("native rejects a sibling parent substitution when it loses the actual outer nominal field owner",async()=>{
  const c=checked(["nui 1","record R(v:number)","const A:R[]=[R(v:11)]","const B:R[]=[R(v:21)]",
    "for i in A {","point First=coordinate(x:i.v,y:0)","}","for i in A {","for j in B {",
    "point Read=coordinate(x:j.v,y:i.v)","}","}"].join("\n"));
  const {prepared}=prepare(c);
  expect((await rust.evaluateInput(prepared.input)).errors).toEqual([]);
  const input=structuredClone(prepared.input);
  const parent=input.elements.find(e=>e.type==="forGroup"&&e.variableName==="i");
  const child=input.elements.find(e=>e.type==="forGroup"&&e.variableName==="j");
  if(parent?.type!=="forGroup"||child?.type!=="forGroup"||child.parentGroupId===parent.id)throw Error("missing sibling owner");
  child.parentGroupId=parent.id;
  await expect(rust.evaluateInput(input)).rejects.toThrow(/payload-invalid|inactive owner/i);
});

it.each([
  "const A:R[]=if(true){[R(v:11)]}else{[R(v:13)]}",
  "const A:R?[]=[R(v:11),none]"
])("does not extend nested Record projection to selected or optional outer collection (%s)",outer=>{
  const c=checked(["nui 1","record R(v:number)",outer,"const B:R[]=[R(v:21)]","for i in A {","for j in B {",
    "point Read=coordinate(x:j.v,y:0)","}","}"].join("\n"));
  const child=c.document.elements.find(e=>e.type==="forGroup"&&e.variableName==="j");
  if(child?.type!=="forGroup")throw Error("missing inner template");
  expect(child.iterationRecordProjection).toBeUndefined();
});

it.each([false,true])("required static parent without numeric projection has exact cardinality authority, empty=%s",async empty=>{
  const lines=["nui 1","record Parent(label:string)","record Other(label:string)","record R(v:number)",
    `const A:Parent[]=${empty?"[]":'[Parent(label:"a"),Parent(label:"a")]'}`,
    'const Decoy:Parent[]=[Parent(label:"a")]','const B:R[]=[R(v:21),R(v:23)]',
    'const Wrong:Other[]=[Other(label:"a")]',
    "for i in A {","for j in B {","const Copy:R=j","point Read=coordinate(x:Copy.v,y:0)","}","}",
    "for i in Decoy {","point Other=coordinate(x:99,y:0)","}"];
  const c=checked(lines.join("\n"));
  const {prepared,options}=prepare(c);
  const parent=prepared.input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="A");
  const decoy=prepared.input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="Decoy");
  const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.parentGroupId===parent?.id);
  if(parent?.type!=="forGroup"||decoy?.type!=="forGroup"||child?.type!=="forGroup")throw Error("missing exact parent/child");
  const nominal=parent.iterationElementValueType?.kind==="record"?parent.iterationElementValueType.identity:null;
  const parentSource=prepared.input.bindingVersions?.collectionValues?.find(node=>node.valueId===parent.iterationSourceValueId);
  const decoySource=prepared.input.bindingVersions?.collectionValues?.find(node=>node.valueId===decoy.iterationSourceValueId);
  expect(nominal).toBeTruthy();
  expect(parentSource).toMatchObject({kind:"literal",members:empty?[]:[
    {kind:"recordReference",typeIdentity:nominal,origin:"inline"},{kind:"recordReference",typeIdentity:nominal,origin:"inline"}]});
  expect(decoySource).toMatchObject({kind:"literal",members:[{kind:"record",typeIdentity:nominal}]});
  expect(parent.iterationRecordProjection).toBeUndefined();
  const frame=parent.recordIterationFrame,authority=prepared.input.bindingVersions?.recordIterationSourceAuthority?.find(a=>a.ownerElementId===parent.id);
  if(!frame||!authority||parentSource?.kind!=="literal")throw Error("missing genuine cardinality frame");
  const ids=parentSource.members.map(m=>{if(m.kind!=="recordReference")throw Error("missing real member reference");return m.targetValueId;});
  expect(frame).toMatchObject({sourceValueId:parent.iterationSourceValueId,literalValueId:parent.iterationSourceValueId,
    typeIdentity:nominal,sourceOrder:parent.iterationSourceOrder,memberValueIds:ids,consumerValueIds:[],
    memberOrigins:empty?[]:["inline","inline"],explicitNoneOrdinals:[],absentMemberOrdinals:[]});
  expect(authority).toMatchObject({ownerElementId:parent.id,source:"A",sourceValueId:parent.iterationSourceValueId,
    sourceOrder:parent.iterationSourceOrder,typeIdentity:nominal,memberValueIds:ids,memberOrigins:frame.memberOrigins});
  expect(authority.memberSources.map(row=>row.valueId).sort()).toEqual([...ids].sort());
  expect(decoy.recordIterationFrame).toBeUndefined(); // pre-existing nonnested lane unchanged
  expect(child.recordIterationFrame).toBeTruthy();
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[])).toEqual(empty?[]:[[21,0],[23,0],[21,0],[23,0]]);
    expect(result.forGroupGeneratedRows?.filter(row=>row.elementName.endsWith("Read")).map(row=>row.occurrencePath)).toEqual(empty?[]:[0,1].flatMap(i=>[0,1].map(j=>[
      {templateForGroupId:parent.id,iterationIndex:i},{templateForGroupId:child.id,iterationIndex:j}
    ])));
  }
  const alternate=checked(lines.map(line=>line==="for i in A {"?"for i in Decoy {":line).join("\n"));
  for(const result of await evaluate(alternate)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[])).toEqual([[21,0],[23,0]]);
  }
  for(const change of ["source","order","missing-frame","missing-authority","missing-both","foreign-authority","wrong-nominal"] as const){
    const forged=structuredClone(prepared.input);
    const owner=forged.elements.find(e=>e.id===parent.id);
    if(owner?.type!=="forGroup"||!forged.bindingVersions||!forged.bindingVersions.recordIterationSourceAuthority)throw Error("missing parent authority");
    if(change==="source")owner.iterationSourceValueId=decoy.iterationSourceValueId;
    if(change==="order")owner.iterationSourceOrder=decoy.iterationSourceOrder;
    if(change==="missing-frame"||change==="missing-both")delete owner.recordIterationFrame;
    if(change==="missing-authority"||change==="missing-both")forged.bindingVersions.recordIterationSourceAuthority=
      forged.bindingVersions.recordIterationSourceAuthority.filter(a=>a.ownerElementId!==parent.id);
    if(change==="foreign-authority")forged.bindingVersions.recordIterationSourceAuthority=forged.bindingVersions.recordIterationSourceAuthority.map(a=>
      a.ownerElementId===parent.id?{...a,sourceValueId:decoy.iterationSourceValueId!,sourceOrder:decoy.iterationSourceOrder!}:a);
    if(change==="wrong-nominal"){
      const source=forged.bindingVersions.collectionValues?.find(row=>row.kind==="literal"&&row.members.some(m=>m.kind==="record"&&m.typeIdentity!==nominal));
      const member=source?.kind==="literal"?source.members.find(m=>m.kind==="record"&&m.typeIdentity!==nominal):undefined;
      if(owner.iterationElementValueType?.kind!=="record"||member?.kind!=="record")throw Error("missing alternate nominal");
      owner.iterationElementValueType={...owner.iterationElementValueType,identity:member.typeIdentity};
    }
    await expect(rust.evaluateInput(forged)).rejects.toThrow(/payload-invalid|control-owner|Record iteration frame/i);
    const tsElements=c.document.elements.map(e=>e.id===parent.id?owner:e);
    const tsOptions={...options,bindingVersions:{...options.bindingVersions!,recordIterationSourceAuthority:forged.bindingVersions.recordIterationSourceAuthority}};
    const rejected=evaluateElementsReferencePayload(tsElements,tsOptions);
    expect(rejected.errors.length).toBeGreaterThan(0);
    expect(rejected.computedGeometry.some(g=>g.name.endsWith("Read"))).toBe(false);
  }
});

it("ordered required Record parent without numeric projection uses ordinary cardinality",async()=>{
  const c=checked(["nui 1","record Outer(label:string)","record R(v:number)",'const A:Outer[]=[Outer(label:"a"),Outer(label:"b")] ',"const B:R[]=[R(v:21),R(v:23)]",
    "for i in A carry count:number=0 {","for j in B {","point Read=coordinate(x:j.v,y:count)","}","next count=count+1","}","point Final=coordinate(x:count,y:0)"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[])).toEqual([[21,0],[23,0],[21,1],[23,1]]);
    expect(result.computedGeometry.find(g=>g.name==="Final")).toMatchObject({x:2,y:0});
  }
});

it.each(["inner","parent"] as const)("native does not admit a nested frame via an authored whole-array %s alias",async which=>{
  const source=["nui 1","record R(v:number)","const A:R[]=[R(v:11),R(v:13)]","const B:R[]=[R(v:21),R(v:23)]",
    `const Alias:R[]=${which==="inner"?"B":"A"}`,"for i in A {","for j in B {","const Copy:R=j",
    "point Read=coordinate(x:Copy.v,y:i.v)","}","}"];
  const c=checked(source.join("\n"));
  const {prepared}=prepare(c);
  const direct=await rust.evaluateInput(prepared.input);
  expect(direct.errors).toEqual([]);
  expect(direct.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[])).toEqual([[21,11],[23,11],[21,13],[23,13]]);
  const input=structuredClone(prepared.input);
  const owner=input.elements.find(e=>e.type==="forGroup"&&e.variableName===(which==="inner"?"j":"i"));
  if(owner?.type!=="forGroup"||!owner.recordIterationFrame)throw Error("missing direct literal frame");
  const authority=input.bindingVersions?.recordIterationSourceAuthority?.find(row=>row.ownerElementId===owner.id);
  const alias=input.bindingVersions?.collectionValues?.find(row=>row.kind==="alias"&&row.targetValueId===owner.iterationSourceValueId);
  if(!authority||!alias)throw Error("missing authored alias or detached authority");
  expect(owner.recordIterationFrame.literalValueId).toBe(owner.iterationSourceValueId);
  expect(owner.recordIterationFrame.sourceValueId).toBe(owner.iterationSourceValueId);
  owner.iterationSource="Alias";
  owner.iterationSourceValueId=alias.valueId;
  owner.recordIterationFrame.sourceValueId=alias.valueId;
  authority.source="Alias";
  authority.sourceValueId=alias.valueId;
  expect(owner.recordIterationFrame.literalValueId).not.toBe(alias.valueId);
  await expect(rust.evaluateInput(input)).rejects.toThrow(/payload-invalid|control-owner/i);
  const authored=checked(source.map(line=>line===(which==="inner"?"for j in B {":"for i in A {")?
    (which==="inner"?"for j in Alias {":"for i in Alias {"):line).join("\n"));
  const child=authored.document.elements.find(e=>e.type==="forGroup"&&e.variableName==="j");
  if(child?.type!=="forGroup")throw Error("missing authored inner");
  expect(child.iterationRecordProjection).toBeUndefined();
  expect(child.recordIterationFrame).toBeUndefined();
});

it("many sibling leaves reuse one exact parent roster, without merging occurrence or field owners",async()=>{
  const count=40;
  const c=checked(["nui 1","record Parent(label:string)","record R(v:number)",
    'const A:Parent[]=[Parent(label:"a"),Parent(label:"b")]','const B:R[]=[R(v:21),R(v:23)]',"for i in A {",
    ...Array.from({length:count},(_,index)=>["for j in B {","const Copy:R=j",`point Read${index}=coordinate(x:Copy.v,y:${index})`,"}"]).flat(),"}"].join("\n"));
  const {prepared}=prepare(c);
  const loops=prepared.input.elements.filter(e=>e.type==="forGroup"&&e.variableName==="j");
  expect(loops).toHaveLength(count);
  expect(new Set(loops.map(loop=>loop.parentGroupId)).size).toBe(1);
  const fieldIds=loops.flatMap(loop=>loop.type==="forGroup"?loop.iterationRecordProjection?.fields.map(field=>field.bindingId)??[]:[]);
  expect(fieldIds).toHaveLength(count);
  expect(new Set(fieldIds).size).toBe(count);
  for(const payload of await evaluate(c)){
    expect(payload.errors).toEqual([]);
    const reads=payload.computedGeometry.flatMap(g=>g.kind==="point"&&/Read\d+$/.test(g.name)?[[g.x,g.y]]:[]);
    expect(reads).toEqual(Array.from({length:2},()=>Array.from({length:count},(_,index)=>[[21,index],[23,index]]).flat()).flat());
    const rows=payload.forGroupGeneratedRows?.filter(row=>/Read\d+$/.test(row.elementName))??[];
    expect(rows).toHaveLength(count*4);
    expect(new Set(rows.map(row=>row.generatedElementId)).size).toBe(count*4);
  }
});

const localPrimitiveCases=[false,true].flatMap(empty=>[false,true].flatMap(outerCarry=>
  [false,true].flatMap(example=>[false,true].map(rootRead=>({empty,outerCarry,example,rootRead})))));
it.each(localPrimitiveCases)("no-carry Record child with local primitive retains parent cardinality: $empty/$outerCarry/$example/$rootRead",async({empty,outerCarry,example,rootRead})=>{
  const root=["nui 1","record Leaf(v:number)","record Box(next:Leaf?)","const O:Box=Box(next:Leaf(v:7))",
    ...(rootRead?["const RootRead:number=O.next?.v??99"]:[]),"record Parent(label:string)","record R(v:number)"];
  const body=[`const A:Parent[]=${empty?"[]":'[Parent(label:"a"),Parent(label:"b")]'}`,
    'const Decoy:Parent[]=[Parent(label:"a")]','const B:R[]=[R(v:21),R(v:23)]',
    "for i in A"+(outerCarry?" carry count:number=0":"")+" {","for j in B {","const Copy:R=j",
    "const LocalRead:number=Copy.v","point Nested=coordinate(x:LocalRead,y:"+(rootRead?"RootRead":"7")+")","}",
    ...(outerCarry?["next count=count+1"]:[]),"}"];
  const c=checked([...root,...(example?["example {",...body,"}"]:body),
    "const After:number="+(rootRead?"RootRead":"7")+"+2","point Ordinary=coordinate(x:After,y:0)",
    "point Independent=coordinate(x:91,y:92)"].join("\n"));
  const {options,prepared}=prepare(c);
  const parent=prepared.input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="A");
  const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.parentGroupId===parent?.id);
  if(parent?.type!=="forGroup"||child?.type!=="forGroup"||!parent.recordIterationFrame||!child.recordIterationFrame||
      !child.iterationRecordProjection)throw Error("missing actual direct parent/child frame");
  expect(child.carries).toEqual([]);
  expect(options.moduleForGroupExecutionOwnerByElementId?.has(child.id)??false).toBe(false);
  const owner=options.forGroupMutationOwnerByElementId?.get(child.id);
  expect(owner).toMatchObject({elementId:child.id,ownerStatementId:child.id,scopeId:`for:${child.id}`});
  expect(prepared.input.bindingVersions?.forGroupOwners.find(row=>row.elementId===child.id)).toMatchObject({
    elementId:child.id,ownerStatementId:child.id,iterationBindingId:`binding:iteration:${child.id}`});
  expect(parent.recordIterationFrame.memberValueIds).toHaveLength(empty?0:2);
  expect(parent.recordIterationFrame.consumerValueIds).toEqual([]);
  expect(parent.recordIterationFrame.sourceValueId).toBe(parent.iterationSourceValueId);
  expect(parent.recordIterationFrame.literalValueId).toBe(parent.iterationSourceValueId);
  const authority=prepared.input.bindingVersions?.recordIterationSourceAuthority?.find(a=>a.ownerElementId===parent.id);
  expect(authority).toMatchObject({source:"A",sourceValueId:parent.iterationSourceValueId,sourceOrder:parent.iterationSourceOrder,
    memberValueIds:parent.recordIterationFrame.memberValueIds});
  expect(authority?.memberSources).toHaveLength(empty?0:2);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Nested")?[[g.x,g.y]]:[]))
      .toEqual(empty?[]:[[21,7],[23,7],[21,7],[23,7]]);
    expect(result.computedGeometry.find(g=>g.name==="Ordinary")).toMatchObject({x:9,y:0});
    expect(result.computedGeometry.find(g=>g.name==="Independent")).toMatchObject({x:91,y:92});
  }
  if(!outerCarry&&!rootRead){
    const decoy=c.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find(v=>v.name==="Decoy");
    if(!decoy)throw Error("missing genuine same-nominal Decoy");
    for(const change of ["stale-order","wrong-source","missing-frame","missing-authority","missing-both",
      "wrong-source-and-missing-both","wrong-authority-owner","replaced-child-owner","missing-child-owner",
      "replaced-child-owner-and-missing-both","missing-child-owner-and-missing-both",
      "missing-carries","null-carries","object-carries","string-carries","fake-carries"] as const){
      const altered=structuredClone(prepared.input);
      const a=altered.elements.find(e=>e.id===parent.id);
      if(a?.type!=="forGroup"||!a.recordIterationFrame||!altered.bindingVersions?.recordIterationSourceAuthority)
        throw Error("missing parent receipt");
      const nested=altered.elements.find(e=>e.id===child.id);
      if(nested?.type!=="forGroup")throw Error("missing actual inner owner");
      let authorities=altered.bindingVersions.recordIterationSourceAuthority;
      let owners=options.forGroupMutationOwnerByElementId;
      if(change==="stale-order")a.recordIterationFrame={...a.recordIterationFrame,sourceOrder:a.recordIterationFrame.sourceOrder+1};
      if(change==="wrong-source"||change==="wrong-source-and-missing-both")a.iterationSourceValueId=decoy.statementId;
      if(change==="missing-frame"||change==="missing-both"||change==="wrong-source-and-missing-both")delete a.recordIterationFrame;
      if(change==="missing-authority"||change==="missing-both"||change==="wrong-source-and-missing-both")
        authorities=authorities.filter(row=>row.ownerElementId!==parent.id);
      if(change==="wrong-authority-owner")authorities=authorities.map(row=>row.ownerElementId===parent.id?{...row,ownerElementId:child.id}:row);
      if(change==="replaced-child-owner"||change==="replaced-child-owner-and-missing-both"){
        const donor=altered.bindingVersions.forGroupOwners.find(row=>row.elementId===parent.id);
        const raw=owners?.get(parent.id);
        if(!donor||!raw)throw Error("missing genuine differing root owner");
        altered.bindingVersions.forGroupOwners=altered.bindingVersions.forGroupOwners.map(row=>row.elementId===child.id?{...donor,elementId:child.id}:row);
        owners=new Map(owners).set(child.id,raw);
      }
      if(change==="missing-child-owner"||change==="missing-child-owner-and-missing-both"){
        altered.bindingVersions.forGroupOwners=altered.bindingVersions.forGroupOwners.filter(row=>row.elementId!==child.id);
        const byOwner=new Map(owners);byOwner.delete(child.id);owners=byOwner;
      }
      if(change==="replaced-child-owner-and-missing-both"||change==="missing-child-owner-and-missing-both"){
        a.iterationSourceValueId=decoy.statementId;
        delete a.recordIterationFrame;
        authorities=authorities.filter(row=>row.ownerElementId!==parent.id);
      }
      if(change.endsWith("-carries")){
        // These malformed raw markers do not create validated immutable state.
        expect(options.bindingVersions?.immutableForGroups?.get(child.id)?.carries.length??0).toBe(0);
        if(change==="missing-carries")delete nested.carries;
        else Reflect.set(nested,"carries",change==="null-carries"?null:change==="object-carries"?{}:
          change==="string-carries"?"x":[{name:"fake",typeText:"number",initializer:"0"}]);
        a.iterationSourceValueId=decoy.statementId;
        delete a.recordIterationFrame;
        authorities=authorities.filter(row=>row.ownerElementId!==parent.id);
      }
      altered.bindingVersions.recordIterationSourceAuthority=authorities;
      await expect(rust.evaluateInput(altered)).rejects.toThrow(/payload-invalid|control-owner|Record iteration frame/i);
      const ts=evaluateElementsReferencePayload(c.document.elements.map(e=>e.id===parent.id?a:e.id===child.id?nested:e),{
        ...options,bindingVersions:{...options.bindingVersions!,recordIterationSourceAuthority:authorities},forGroupMutationOwnerByElementId:owners});
      expect(ts.errors.length).toBeGreaterThan(0);
      expect(ts.computedGeometry.some(g=>g.name.endsWith("Nested"))).toBe(false);
    }
  }
});

it.each([false,true])("ordered local child rejects a genuine foreign carry plan or authored ancestor substitution, empty=%s",async empty=>{
  const lines=["nui 1","record Parent(label:string)","record R(v:number)",
    `const A:Parent[]=${empty?"[]":'[Parent(label:"a"),Parent(label:"b")]'}`,
    'const Decoy:Parent[]=[Parent(label:"a")]','const B:R[]=[R(v:21),R(v:23)]',
    "for z in range(min:0,max:0,step:1) carry donor:number=0 {","const DonorLocal:number=donor",
    "point Spare=coordinate(x:DonorLocal,y:0)","next donor=donor+1","}",
    "for i in A {","for j in B {","const Copy:R=j","const LocalRead:number=Copy.v",
    "point Nested=coordinate(x:LocalRead,y:7)","}","}",
    "module M(){","const X:R[]=[R(v:5)]","for t in X {","const Local:number=t.v",
    "point MP=coordinate(x:Local,y:0)","}","}","instance One=M()"];
  const c=checked(lines.join("\n")),{prepared,options}=prepare(c);
  const parent=prepared.input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="A");
  const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.iterationSource==="B");
  const donor=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="z");
  const decoy=c.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find(v=>v.name==="Decoy");
  const moduleOwner=[...(options.moduleForGroupExecutionOwnerByElementId?.values()??[])][0];
  if(parent?.type!=="forGroup"||child?.type!=="forGroup"||donor?.type!=="forGroup"||!decoy||!moduleOwner)
    throw Error("missing genuine distinct owner controls");
  const base=await evaluate(c);
  for(const result of base){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Nested")?[[g.x,g.y]]:[]))
      .toEqual(empty?[]:[[21,7],[23,7],[21,7],[23,7]]);
    expect(result.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("Spare")&&g.x===0)).toBe(true);
    expect(result.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("MP")&&g.x===5)).toBe(true);
  }
  for(const change of ["carry-plan","missing-parent","wrong-parent","module-owner"] as const){
    const input=structuredClone(prepared.input),p=input.elements.find(e=>e.id===parent.id),b=input.elements.find(e=>e.id===child.id);
    if(p?.type!=="forGroup"||b?.type!=="forGroup"||!input.bindingVersions?.recordIterationSourceAuthority)throw Error("missing source authority");
    p.iterationSourceValueId=decoy.statementId;delete p.recordIterationFrame;
    const authorities=input.bindingVersions.recordIterationSourceAuthority.filter(row=>row.ownerElementId!==p.id);
    input.bindingVersions.recordIterationSourceAuthority=authorities;
    let plans=options.bindingVersions?.immutableForGroups,owners=options.forGroupMutationOwnerByElementId,modules=options.moduleForGroupExecutionOwnerByElementId;
    if(change==="carry-plan"){
      const genuine=plans?.get(donor.id);
      if(!genuine||!input.bindingVersions.immutableForGroups)throw Error("missing actual donor plan");
      expect(genuine.carries.length).toBe(1);
      input.bindingVersions.immutableForGroups=input.bindingVersions.immutableForGroups.map(plan=>
        plan.ownerStatementId===donor.id?{...plan,ownerStatementId:child.id}:plan);
      const altered=new Map(plans);altered.delete(donor.id);altered.set(child.id,{...genuine,ownerStatementId:child.id,executionOwner:undefined});plans=altered;
    }
    if(change==="missing-parent")delete b.parentGroupId;
    if(change==="wrong-parent")b.parentGroupId=donor.id;
    if(change==="module-owner"){
      const genuine=input.bindingVersions.forGroupOwners.find(row=>row.elementId===moduleOwner.elementId);
      if(!genuine)throw Error("missing actual Module owner");
      input.bindingVersions.forGroupOwners=input.bindingVersions.forGroupOwners.map(row=>row.elementId===child.id?{...genuine,elementId:child.id}:row);
      owners=new Map(owners).set(child.id,moduleOwner);modules=new Map(modules).set(child.id,moduleOwner);
    }
    await expect(rust.evaluateInput(input)).rejects.toThrow(/payload-invalid|control-owner|Record iteration frame/i);
    const ts=evaluateElementsReferencePayload(c.document.elements.map(e=>e.id===p.id?p:e.id===b.id?b:e),{
      ...options,bindingVersions:{...options.bindingVersions!,recordIterationSourceAuthority:authorities,immutableForGroups:plans},
      forGroupMutationOwnerByElementId:owners,moduleForGroupExecutionOwnerByElementId:modules});
    expect(ts.errors.length).toBeGreaterThan(0);
    expect(ts.computedGeometry.some(g=>g.name.endsWith("Nested"))).toBe(false);
  }
});

it.each([false,true])("ordered child under static string-only Record parent retains cardinality, empty=%s",async empty=>{
  const c=checked(["nui 1","record Parent(label:string)","record R(v:number)",
    `const A:Parent[]=${empty?"[]":'[Parent(label:"a"),Parent(label:"b")]'}`,
    "const B:R[]=[R(v:21),R(v:23)]",
    "for i in A {","for k in B carry inner:number=0 {",
    "point Read=coordinate(x:k.v,y:inner)","next inner=inner+k.v","}",
    "point Final=coordinate(x:inner,y:7)","}","point Independent=coordinate(x:91,y:92)"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Read")?[[g.x,g.y]]:[]))
      .toEqual(empty?[]:[[21,0],[23,21],[21,0],[23,21]]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Final")?[[g.x,g.y]]:[]))
      .toEqual(empty?[]:[[44,7],[44,7]]);
    expect(result.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("Independent")&&g.x===91)).toBe(true);
  }
});

it("ordered Record carry child rejects wrong or absent enclosing execution owner",async()=>{
  const c=checked(["nui 1","record R(v:number)","const B:R[]=[R(v:21),R(v:23)]",
    "for donor in range(min:3,max:4,step:1) carry spare:number=0 {",
    "point Spare=coordinate(x:spare,y:donor)","next spare=spare+donor","}",
    "for i in range(min:0,max:1,step:1) {","for k in B carry inner:number=0 {",
    "point Read=coordinate(x:k.v,y:inner)","next inner=inner+k.v","}",
    "point Final=coordinate(x:inner,y:i)","}"].join("\n"));
  const {prepared,options}=prepare(c),base=await evaluate(c);
  for(const result of base)expect(result.errors).toEqual([]);
  const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="k");
  const parent=prepared.input.elements.find(e=>e.id===child?.parentGroupId);
  const donor=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="donor");
  if(child?.type!=="forGroup"||parent?.type!=="forGroup"||donor?.type!=="forGroup")throw Error("missing actual owners");
  for(const change of ["missing-owner","missing-parent","wrong-parent","wrong-proof","missing-proof","missing-edge-and-proof","wrong-order"] as const){
    const input=structuredClone(prepared.input),b=input.elements.find(e=>e.id===child.id);
    if(b?.type!=="forGroup"||!input.bindingVersions?.immutableForGroups)throw Error("missing actual native owner proof");
    if(change==="missing-owner"){
      input.bindingVersions.forGroupOwners=input.bindingVersions.forGroupOwners.filter(o=>o.elementId!==parent.id);
      input.bindingVersions.immutableForGroups=input.bindingVersions.immutableForGroups.filter(p=>p.ownerStatementId!==parent.id);
    }
    if(change==="missing-parent"||change==="missing-edge-and-proof")delete b.parentGroupId;
    if(change==="missing-proof"||change==="missing-edge-and-proof"){
      const joined=input.bindingVersions.forGroupOwners.find(o=>o.elementId===child.id)!;
      input.bindingVersions.forGroupOwners=input.bindingVersions.forGroupOwners.map(o=>{
        if(o!==joined)return o;
        const stripped={...o};delete stripped.requiredDirectParentOwnerStatementId;
        return stripped;
      });
    }
    if(change==="wrong-parent")b.parentGroupId=donor.id;
    if(change==="wrong-proof")input.bindingVersions.forGroupOwners=input.bindingVersions.forGroupOwners.map(o=>
      o.elementId===child.id?{...o,requiredDirectParentOwnerStatementId:donor.id}:o);
    if(change==="wrong-order"){
      const childOrder=input.bindingVersions.elementSourceOrders.find(o=>o.elementId===child.id);
      if(!childOrder)throw Error("missing actual child order");
      input.bindingVersions.elementSourceOrders=input.bindingVersions.elementSourceOrders.map(o=>o.elementId===parent.id?{...o,sourceOrder:childOrder.sourceOrder}:o);
    }
    await expect(rust.evaluateInput(input),change).rejects.toThrow(/payload-invalid|control-owner|inactive owner/i);
    let tsOptions=options;
    if(change==="missing-owner"){
      const owners=new Map(options.forGroupMutationOwnerByElementId);owners.delete(parent.id);
      const plans=new Map(options.bindingVersions?.immutableForGroups);plans.delete(parent.id);
      tsOptions={...options,forGroupMutationOwnerByElementId:owners,
        bindingVersions:{...options.bindingVersions!,immutableForGroups:plans}};
    }
    if(change==="missing-proof"||change==="missing-edge-and-proof"){
      const owners=new Map(options.forGroupMutationOwnerByElementId),plans=new Map(options.bindingVersions?.immutableForGroups);
      const joined={...owners.get(child.id)!},plan=plans.get(child.id)!;
      const strippedExecution={...plan.executionOwner!};
      delete joined.requiredDirectParentOwnerStatementId;
      delete strippedExecution.requiredDirectParentOwnerStatementId;
      owners.set(child.id,joined);plans.set(child.id,{...plan,executionOwner:strippedExecution});
      tsOptions={...options,forGroupMutationOwnerByElementId:owners,bindingVersions:{...options.bindingVersions!,immutableForGroups:plans}};
    }
    if(change==="wrong-proof"){
      const owners=new Map(options.forGroupMutationOwnerByElementId);
      const original=owners.get(child.id)!;
      owners.set(child.id,{...original,requiredDirectParentOwnerStatementId:donor.id});
      tsOptions={...options,forGroupMutationOwnerByElementId:owners};
    }
    if(change==="wrong-order")tsOptions={...options,
      scalarExecutionPositionByElementId:new Map(options.scalarExecutionPositionByElementId).set(parent.id,
        options.scalarExecutionPositionByElementId!.get(child.id)!)};
    const ts=evaluateElementsReferencePayload(c.document.elements.map(e=>e.id===b.id?b:e),tsOptions);
    expect(ts.errors.length,change).toBeGreaterThan(0);
    expect(ts.computedGeometry.some(g=>g.name.endsWith("Read")),change).toBe(false);
  }
});

it.each(["range","record"] as const)("empty ordered Record child retains seed for each %s parent",async outer=>{
  const c=checked(["nui 1","record R(v:number)","const B:R[]=[]","const A:R[]=[R(v:11),R(v:13)]",
    `for i in ${outer==="range"?"range(min:0,max:1,step:1)":"A"} {`,
    "for k in B carry inner:number=7 {","point Poison=coordinate(x:k.v/0,y:inner)","next inner=inner+k.v","}",
    `point Final=coordinate(x:inner,y:${outer==="range"?"i":"i.v"})`,"}"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.some(g=>g.name.endsWith("Poison"))).toBe(false);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Final")?[[g.x,g.y]]:[]))
      .toEqual(outer==="range"?[[7,0],[7,1]]:[[7,11],[7,13]]);
  }
});

it.each([false,true].flatMap(example=>["geometry","collection","geometryCollection"].flatMap(kind=>
  (["solo","scalar-first","scalar-last"] as const).map(mode=>({example,kind,mode})))))(
  "ordered Record $kind carry ownership, example=$example mode=$mode",async({example,kind,mode})=>{
    const scalar=["for j in A carry s:number=0 {","point P=coordinate(x:j.v,y:s)","next s=s+j.v","}"];
    const carried=kind==="geometry"?["for k in A carry held:point=Seed {","point Q=coordinate(x:k.v,y:held#x)","next held=Seed","}"]:
      kind==="collection"?["for k in A carry held:number[]=[5] {","point Q=coordinate(x:k.v,y:held[0])","next held=[5]","}"]:
      ["for k in A carry held:point[]=Points {","point Current=from(source:held[0])","point Q=coordinate(x:k.v,y:Current#x)","next held=Points","}"];
    const block=["const A:R[]=[R(v:21),R(v:23)]","const Seed:point=coordinate(x:5,y:6)",
      "const Points:point[]=[Seed]","for i in range(min:0,max:1,step:1) {",
      ...(mode==="solo"?carried:mode==="scalar-last"?[...carried,...scalar]:[...scalar,...carried]),"}"];
    const c=checked(["nui 1","record R(v:number)",...(example?["example {",...block,"}"]:block)].join("\n"));
    const {prepared}=prepare(c);
    const owners=prepared.input.bindingVersions?.forGroupOwners??[];
    const parent=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="i");
    const children=prepared.input.elements.filter(e=>e.type==="forGroup"&&(e.variableName==="j"||e.variableName==="k"));
    expect(children).toHaveLength(mode==="solo"?1:2);
    expect(children.map(child=>owners.find(owner=>owner.elementId===child.id)?.requiredDirectParentOwnerStatementId)).toEqual(children.map(()=>parent?.id));
    for(const result of await evaluate(c)){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("P")?[[g.x,g.y]]:[]))
        .toEqual(mode==="solo"?[]:[[21,0],[23,21],[21,0],[23,21]]);
      expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Q")?[[g.x,g.y]]:[]))
        .toEqual([[21,5],[23,5],[21,5],[23,5]]);
    }
  });

it.each([false,true])("lexical namespace is transparent to actual Record carry parent, example=%s",async example=>{
  const block=["const A:R[]=[R(v:21),R(v:23)]","for i in range(min:0,max:1,step:1) {",
    "namespace N {","for k in A carry s:number=0 {","point P=coordinate(x:k.v,y:s)",
    "next s=s+i+k.v","}","}","}"];
  const c=checked(["nui 1","record R(v:number)",...(example?["example {",...block,"}"]:block)].join("\n"));
  const {prepared}=prepare(c);
  const parent=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="i");
  const child=prepared.input.elements.find(e=>e.type==="forGroup"&&e.variableName==="k");
  expect(child?.parentGroupId).toBe(parent?.id);
  expect(prepared.input.bindingVersions?.forGroupOwners.find(owner=>owner.elementId===child?.id)?.requiredDirectParentOwnerStatementId).toBe(parent?.id);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("P")?[[g.x,g.y]]:[]))
      .toEqual([[21,0],[23,21],[21,0],[23,22]]);
  }
});

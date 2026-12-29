// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { recordScalarBindingIdForPath } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { buildRecordImport } from "./issue1439Support";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Expected real Rust stdio");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
});
afterAll(() => rust?.dispose());

const checked = (source: string) => {
  const c = compileFreshCanonicalText(source, true, true).currentCompiled;
  expect(c.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(c)) throw Error("Expected canonical document");
  return c;
};
const evaluate = async (c: LastGoodDslDocument) => {
  const options = buildEvaluationOptions({ compiledDocument: c, evaluationLimitIndex: undefined });
  return [evaluateElementsReferencePayload(c.document.elements, options), await rust.evaluate(c.document.elements, options)];
};
const bindingAt = (c: LastGoodDslDocument, name: string, key: string) => {
  const id = c.document.elements.find(element => element.name === name)?.id;
  const binding = c.materializedNumericBindings?.find(row => row.elementId === id && row.binding.parameterKey === key)?.binding.typedExpression;
  if (binding?.kind !== "reference" || !binding.bindingId) throw Error(`Missing canonical field reference ${name}.${key}`);
  expect(c.bindingAnalysis?.catalog.bindings.filter(row => row.id === binding.bindingId)).toHaveLength(1);
  return binding.bindingId;
};

it.each([false, true].flatMap(alias => [31, 83].flatMap(right => [false, true].map(nested => ({ alias, right, nested })))))(
  "qualified field IDs are independent of spelling/value ($alias $right $nested)", async ({ alias, right, nested }) => {
    const leftPath = nested ? "L::Inner" : "L";
    const rightPath = nested ? "R::Inner" : "R";
    const declarations = (value: number) => [`const B:Q=Q(n:${value})`, ...(alias ? ["const A:Q=B"] : [])];
    const receiver = alias ? "A" : "B";
    const c = checked(["nui 1", "record Q(n:number)", "namespace L {", ...(nested ? ["namespace Inner {"] : []),
      ...declarations(31), ...(nested ? ["}"] : []), "}",
      "namespace R {", ...(nested ? ["namespace Inner {"] : []), ...declarations(right),
      `point Both=coordinate(x: ${leftPath}::${receiver}.n,y:${receiver}.n)`,
      `point Absolute=coordinate(x: ::${leftPath}::${receiver}.n,y: ::${rightPath}::${receiver}.n)`,
      `const Scalar:number=${leftPath}::${receiver}.n`, "point ScalarRead=coordinate(x:Scalar,y:0)",
      ...(nested ? ["}"] : []), "}"].join("\n"));
    const record = [...c.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId.values()].find(d => d.name === "Q")!;
    const producers = [...c.sourceLexicalNamespace!.recordSemanticAnalysis!.valuesByStatementId.values()].filter(v => v.name === "B");
    expect(producers).toHaveLength(2);
    const expected = producers.map(v => recordScalarBindingIdForPath(v.statementId, [record.fields[0]!.identity]));
    expect(expected[0]).not.toBe(expected[1]);
    for (const consumer of ["Both", "Absolute"]) {
      expect([bindingAt(c, consumer, "x"), bindingAt(c, consumer, "y")]).toEqual(expected);
      const consumerId = c.document.elements.find(element => element.name === consumer)!.id;
      const edges = c.typedDependencyGraph!.edges.filter(edge => edge.from.id === consumerId && edge.to.kind === "binding");
      expect(new Set(edges.map(edge => edge.to.id))).toEqual(new Set(expected));
    }
    const scalar = c.bindingAnalysis!.catalog.bindings.find(b => b.name === "Scalar")!;
    expect(c.scalarProgram!.statements.find(row => row.bindingId === scalar.id)?.declaration.initializer)
      .toMatchObject({ kind: "reference", bindingId: expected[0] });
    for (const payload of await evaluate(c)) {
      expect(payload.errors).toEqual([]);
      for (const name of ["Both", "Absolute"]) expect(payload.computedGeometry.find(g => g.name === name)).toMatchObject({x:31,y:right});
      expect(payload.computedGeometry.find(g => g.name === "ScalarRead")).toMatchObject({x:31,y:0});
    }
  }
);

it("qualified Root use cannot borrow the same-named Root producer", async () => {
  const c = checked(["nui 1","record Q(n:number)","const A:Q=Q(n:99)","namespace N {","const A:Q=Q(n:31)","}",
    "point Read=coordinate(x:N::A.n,y:A.n)"].join("\n"));
  expect(bindingAt(c,"Read","x")).not.toBe(bindingAt(c,"Read","y"));
  for (const result of await evaluate(c)) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:31,y:99});
  }
});

it.each([false,true])("whole Record exported aliases retain exact instance fields, saved=%s", async saved => {
  const factory = ["module Factory(N:number){","const Data:Q=Q(n:N)","export {Data}","}"];
  const type = saved ? "lib::Q" : "Q", module = saved ? "lib::Factory" : "Factory";
  const source = ["nui 1",...(saved ? ['import "./lib.nui" as lib'] : ["record Q(n:number)",...factory]),
    `instance One=${module}(N:31)`,`instance Two=${module}(N:83)`,
    "namespace L {",`const Tail:${type}=A`,`const A:${type}=One.Data`,"}",
    "namespace R {",`const A:${type}=Two.Data`,`const Tail:${type}=A`,
    "point Read=coordinate(x:L::Tail.n,y:Tail.n)","point AliasRead=coordinate(x:L::A.n,y:A.n)","point Direct=coordinate(x:One.Data.n,y:Two.Data.n)","}"].join("\n");
  const c = saved ? (await buildRecordImport(source, {"lib.nui":["nui 1","export record Q(n:number)",...factory.map((line,index)=>index===0?"export "+line:line)].join("\n")},undefined,true)).compiled
    : checked(source);
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
  const expected=[bindingAt(c,"Direct","x"),bindingAt(c,"Direct","y")];
  expect(expected[0]).not.toBe(expected[1]);
  expect([bindingAt(c,"Read","x"),bindingAt(c,"Read","y")]).toEqual(expected);
  expect([bindingAt(c,"AliasRead","x"),bindingAt(c,"AliasRead","y")]).toEqual(expected);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    for(const name of ["Read","AliasRead","Direct"])expect(result.computedGeometry.find(g=>g.name===name)).toMatchObject({x:31,y:83});
  }
});

it("separates nominal Record fields from geometry and preserves guarded optional values", async () => {
  const source = ["nui 1","record LeftType(n:number,p:point)","record RightType(n:number,p:point)",
    "namespace L {","const A:LeftType=LeftType(n:31,p:coordinate(x:7,y:4))","}",
    "namespace R {","const A:RightType=RightType(n:83,p:coordinate(x:11,y:6))",
    "point Read=coordinate(x:L::A.n,y:A.n)","point Copy=from(source:L::A.p)",
    "const Maybe:RightType?=none","point Safe=coordinate(x:Maybe?.n??17,y:0)",
    "const Selected:RightType=if(true){A}else{RightType(n:1/0,p:coordinate(x:1/0,y:0))}",
    "point Lazy=coordinate(x:Selected.n,y:0)","}"].join("\n");
  const c=checked(source);
  expect(bindingAt(c,"Read","x")).not.toBe(bindingAt(c,"Read","y"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    for(const [name,x,y] of [["Read",31,83],["Copy",7,4],["Safe",17,0],["Lazy",83,0]] as const){
      expect(result.computedGeometry.find(g=>g.name===name)).toMatchObject({x,y});
    }
  }
});

it.each(["L::A.missing","L::A?.n","L::Missing.n"] as const)("rejects invalid qualified field use %s without a shadow fallback",operand=>{
  const c=compileFreshCanonicalText(["nui 1","record Q(n:number)","namespace L {","const A:Q?=none","}",
    "namespace R {","const A:Q=Q(n:83)",`point Read=coordinate(x:${operand},y:0)`,"}"].join("\n"),true,true).currentCompiled;
  expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);
});

it.each([31,83])("forward and qualified alias chains preserve the original producer even at equal values (%s)", async right => {
  const c=checked(["nui 1","record Q(n:number)", "const A:Q=L::B",
    "namespace L {","const Head:Q=B","const B:Q=Q(n:31)","const Tail:Q=Head","}",
    "namespace R {","const Head:Q=B", "const B:Q=Q(n:"+right+")","const Tail:Q=Head",
    "const Rel:Q=L::Tail","const Abs:Q=::L::Tail",
    "point Read=coordinate(x:Rel.n,y:Tail.n)",
    "point Direct=coordinate(x:Abs.n,y:B.n)", "}",
    "point RootRead=coordinate(x:A.n,y:0)"].join("\n"));
  const analysis=c.sourceLexicalNamespace!.recordSemanticAnalysis!;
  const field=[...analysis.definitionsByStatementId.values()][0]!.fields[0]!.identity;
  const values=[...analysis.valuesByStatementId.values()];
  const producers=values.filter(v=>v.name==="B");
  const expected=producers.map(v=>recordScalarBindingIdForPath(v.statementId,[field]));
  expect(expected[0]).not.toBe(expected[1]);
  for(const edge of analysis.recordAliasDependencies!){
    const source=analysis.valuesByStatementId.get(edge.from)!;
    const target=analysis.valuesByStatementId.get(edge.to)!;
    expect(source.reference).toMatchObject({targetValueStatementId:target.statementId,targetTypeIdentity:target.typeIdentity,valueType:target.declaredValueType});
    expect(c.bindingAnalysis!.catalog.bindings.some(b=>b.id===recordScalarBindingIdForPath(source.statementId,[field]))).toBe(false);
  }
  for(const name of ["Read","Direct"]){
    expect([bindingAt(c,name,"x"),bindingAt(c,name,"y")]).toEqual(expected);
    const id=c.document.elements.find(e=>e.name===name)!.id;
    expect(new Set(c.typedDependencyGraph!.edges.filter(e=>e.from.id===id&&e.to.kind==="binding").map(e=>e.to.id))).toEqual(new Set(expected));
  }
  expect(bindingAt(c,"RootRead","x")).toBe(expected[0]);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    for(const name of ["Read","Direct"])expect(result.computedGeometry.find(g=>g.name===name)).toMatchObject({x:31,y:right});
    expect(result.computedGeometry.find(g=>g.name==="RootRead")).toMatchObject({x:31,y:0});
  }
});

it.each([false,true])("required alias rejects optional producer, forward=%s",forward=>{
  const lines=["const A:Q=B","const B:Q?=none"];
  const c=compileFreshCanonicalText(["nui 1","record Q(n:number)",...(forward?lines:lines.reverse())].join("\n"),true,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.code==="record-reference-not-record")).toHaveLength(1);
});

it.each([false,true])("required alias rejects distinct nominal types, forward=%s",forward=>{
  const lines=["const A:Q=B","const B:R=R(n:31)"];
  const c=compileFreshCanonicalText(["nui 1","record Q(n:number)","record R(n:number)",...(forward?lines:lines.reverse())].join("\n"),true,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.code==="record-nominal-type-mismatch")).toHaveLength(1);
});

it.each([false,true])("preserves explicit optional guard, present=%s",async present=>{
  const c=checked(["nui 1","record Q(n:number)","const A:Q?=B",`const B:Q?=${present?"Q(n:31)":"none"}`,
    "point Read=coordinate(x:A?.n??7,y:0)"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:present?31:7,y:0});
  }
});

it("long mandatory alias chain shares one producer, without a new scalar initializer",async()=>{
  const names=Array.from({length:128},(_,i)=>"Alias"+i);
  const c=checked(["nui 1","record Q(n:number)",...names.map((name,i)=>`const ${name}:Q=${names[i+1]??"Source"}`),
    "const Source:Q=Q(n:31)","point Read=coordinate(x:Alias0.n,y:0)"].join("\n"));
  const analysis=c.sourceLexicalNamespace!.recordSemanticAnalysis!;
  const source=[...analysis.valuesByStatementId.values()].find(v=>v.name==="Source")!;
  const field=[...analysis.definitionsByStatementId.values()][0]!.fields[0]!.identity;
  expect(analysis.recordAliasDependencies).toHaveLength(names.length);
  expect(bindingAt(c,"Read","x")).toBe(recordScalarBindingIdForPath(source.statementId,[field]));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:31,y:0});
  }
});

it("Example uses the same producer identity for required forward aliases",async()=>{
  const c=checked(["nui 1","record Q(n:number)","example {","namespace N {","const A:Q=B",
    "const B:Q=Q(n:31)","const Tail:Q=A","point Read=coordinate(x:Tail.n,y:0)","}","}"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:31,y:0});
  }
});

it("aliases of selected conditional Record retain lazy branch evaluation",async()=>{
  const c=checked(["nui 1","record Q(n:number)","const Alias:Q=Selected",
    "const Selected:Q=if(true){B}else{Q(n:1/0)}","const B:Q=Q(n:31)",
    "point Read=coordinate(x:Alias.n,y:0)"].join("\n"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:31,y:0});
  }
});

it.each([false,true])("ordinary required forward aliases inside two Module instances remain independent, saved=%s",async saved=>{
  const factory=["module Factory(N:number){","namespace Local {","const Alias:Q=Data","const Data:Q=Q(n:N)",
    "const Tail:Q=Alias","point P=coordinate(x:Tail.n,y:0)","}","export {Out:Local::P}","}"];
  const source=["nui 1",...(saved?['import "./lib.nui" as lib']:["record Q(n:number)",...factory]),
    `instance One=${saved?"lib::":""}Factory(N:31)`,`instance Two=${saved?"lib::":""}Factory(N:83)`,
    "point Read=coordinate(x:One.Out#x,y:Two.Out#x)"].join("\n");
  const c=saved?(await buildRecordImport(source,{"lib.nui":["nui 1","export record Q(n:number)",
    ...factory.map((line,i)=>i===0?"export "+line:line)].join("\n")},undefined,true)).compiled:checked(source);
  expect(c.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing Module document");
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({x:31,y:83});
  }
});

it.each([3,9])("iteration aliases use each executable frame's full nominal field path even at equal values (%s)",async right=>{
  const source=["nui 1","record Inner(v:number)","record Outer(inner:Inner,other:Inner)",
    "const Copy:Outer=Outer(inner:Inner(v:99),other:Inner(v:88))",
    "const A:Outer[]=[Outer(inner:Inner(v:3),other:Inner(v:31))]",
    `const B:Outer[]=if(false){[Outer(inner:Inner(v:1/0),other:Inner(v:0))]}else{[Outer(inner:Inner(v:${right}),other:Inner(v:31))]}`,
    "for j in A carry totalA:number=0 {","const Copy:Outer=j",
    "point LeftRead=coordinate(x:Copy.inner.v,y:Copy.other.v)","next totalA=totalA+Copy.inner.v","}",
    "for j in B carry totalB:number=0 {","const Copy:Outer=j",
    "point RightRead=coordinate(x:Copy.inner.v,y:Copy.other.v)","next totalB=totalB+Copy.inner.v","}",
    "point Ordinary=coordinate(x:Copy.inner.v,y:Copy.other.v)"].join("\n");
  const c=checked(source);
  const records=c.sourceLexicalNamespace!.recordSemanticAnalysis!;
  const aliases=[...records.valuesByStatementId.values()].filter(value=>value.name==="Copy");
  const frames=c.document.elements.flatMap(element=>element.type==="forGroup"&&element.iterationRecordProjection?[element]:[]);
  expect(frames).toHaveLength(2);
  const exact=frames.map(frame=>{
    const alias=aliases.find(value=>value.reference?.iterationStatementId===frame.id);
    expect(alias?.typeIdentity).toBe(frame.iterationRecordProjection!.typeIdentity);
    const fields=frame.iterationRecordProjection!.fields;
    expect(fields).toHaveLength(2);
    expect(fields[0]?.fieldIndex).toBe(fields[1]?.fieldIndex);
    expect(fields[0]?.fieldPath).not.toEqual(fields[1]?.fieldPath);
    return fields.map(field=>field.bindingId);
  });
  expect(new Set(exact.flat()).size).toBe(4);
  expect([bindingAt(c,"LeftRead","x"),bindingAt(c,"LeftRead","y")]).toEqual(exact[0]);
  expect([bindingAt(c,"RightRead","x"),bindingAt(c,"RightRead","y")]).toEqual(exact[1]);
  const ordinary=[bindingAt(c,"Ordinary","x"),bindingAt(c,"Ordinary","y")];
  expect(ordinary.every(id=>!exact.flat().includes(id))).toBe(true);
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    for(const [name,x,y] of [["LeftRead",3,31],["RightRead",right,31],["Ordinary",99,88]] as const)
      expect(result.computedGeometry.find(g=>g.name.endsWith(name))).toMatchObject({x,y});
  }
});

it("an empty selected iteration cannot publish a same-spelled outer Record as a frame member",async()=>{
  const c=checked(["nui 1","record R(v:number)","const Copy:R=R(v:99)",
    "const Items:R[]=if(false){[R(v:1/0)]}else{[]}","for j in Items {","const Copy:R=j",
    "point Inactive=coordinate(x:Copy.v,y:0)","}","point Ordinary=coordinate(x:Copy.v,y:0)"].join("\n"));
  const frame=c.document.elements.find(element=>element.type==="forGroup");
  if(frame?.type!=="forGroup")throw Error("Expected frame");
  expect(bindingAt(c,"Inactive","x")).toBe(frame.iterationRecordProjection!.fields[0]!.bindingId);
  expect(bindingAt(c,"Ordinary","x")).not.toBe(bindingAt(c,"Inactive","x"));
  for(const result of await evaluate(c)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.some(g=>g.name.endsWith("Inactive"))).toBe(false);
    expect(result.computedGeometry.find(g=>g.name==="Ordinary")).toMatchObject({x:99,y:0});
  }
});

it("a wrong nominal field on a frame alias cannot borrow a same-spelled outer Record",()=>{
  const c=compileFreshCanonicalText(["nui 1","record R(v:number)","record Other(wrong:number)",
    "const Copy:Other=Other(wrong:99)","const Items:R[]=[R(v:3)]","for j in Items {","const Copy:R=j",
    "point Invalid=coordinate(x:Copy.wrong,y:0)","}"].join("\n"),true,true).currentCompiled;
  expect(c.diagnostics.some(d=>d.severity==="error")).toBe(true);
  expect(c.document).toBeNull();
});

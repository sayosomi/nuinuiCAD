import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
});
afterAll(async () => { await rust?.dispose(); });

const relay = [
  "module Relay(input:point[]) {",
  "const Alias:point[]=input",
  "export {out:Alias}",
  "}"
].join("\n");

const cases = [
  {
    label: "ordinary coordinate point operand",
    body: "const val:number=13\nline Edge=segment(start:(val,0),end:(20,0))\npoint Marker=offset(from:Edge#start,dx:0,dy:0)",
    expected: [13, 0]
  },
  {
    label: "named array coordinate literal control",
    body: "const items:point[]=[(13,0)]\npoint Marker=coordinate(x:items[0]#x,y:items[0]#y)",
    expected: [13, 0]
  },
  {
    label: "forward numeric binding follows the ordinary coordinate rule",
    body: "const items:point[]=[(Later,0)]\nconst Later:number=2\npoint Marker=coordinate(x:items[0]#x,y:0)",
    expected: [2, 0]
  },
  {
    label: "coordinate geometry property and measurement builtin",
    body: "point P=coordinate(x:3,y:4)\npoint Q=coordinate(x:6,y:8)\nconst items:point[]=[(P#x+2,distance(P,Q))]\npoint Marker=coordinate(x:items[0]#x,y:items[0]#y)",
    expected: [5, 5]
  },
  {
    label: "same typed coordinate builtin in a Module argument",
    body: relay+"\npoint P=coordinate(x:3,y:4)\npoint Q=coordinate(x:6,y:8)\ninstance A=Relay(input:[(P#x+2,distance(P,Q))])\npoint Marker=coordinate(x:A.out[0]#x,y:A.out[0]#y)",
    expected: [5, 5]
  },
  {
    label: "named array coordinate expression",
    body: "const val:number=13\nconst items:point[]=[(val*2, val+1)]\npoint Marker=coordinate(x:items[0]#x,y:items[0]#y)",
    expected: [26, 14]
  },
  {
    label: "named point in an inline Module array control",
    body: relay+"\nconst val:number=13\npoint P=coordinate(x:val,y:0)\ninstance A=Relay(input:[P])\npoint Marker=coordinate(x:A.out[0]#x,y:A.out[0]#y)",
    expected: [13, 0]
  },
  {
    label: "inline Module array coordinate expression",
    body: relay+"\nconst val:number=13\ninstance A=Relay(input:[(val,0)])\npoint Marker=coordinate(x:A.out[0]#x,y:A.out[0]#y)",
    expected: [13, 0]
  },
  {
    label: "namespace coordinate and same-spelling scalar",
    body: "const val:number=99\nnamespace N {\nconst val:number=13\nconst items:point[]=[(val,::val)]\n}\npoint Marker=coordinate(x:N::items[0]#x,y:N::items[0]#y)",
    expected: [13, 99]
  },
  {
    label: "caller parameter in two Module occurrences",
    body: relay+"\nmodule Host(n:number) {\ninstance A=Relay(input:[(n,n*2)])\npoint Sample=coordinate(x:A.out[0]#x,y:A.out[0]#y)\nexport {Sample}\n}\ninstance One=Host(n:13)\ninstance Two=Host(n:7)\npoint Marker=coordinate(x:One.Sample#x,y:Two.Sample#y)",
    expected: [13, 14]
  },
  {
    label: "coordinate member used as whole point input",
    body: "const val:number=13\nconst items:point[]=[(val,2)]\npoint Marker=offset(from:items[0],dx:1,dy:3)",
    expected: [14, 5]
  },
  {
    label: "coordinate member used by a whole array polyline",
    body: "const val:number=13\nconst items:point[]=[(val,2),(val+5,2)]\nline Edge=polyline(points:items,closed:false)\npoint Marker=offset(from:Edge#start,dx:1,dy:3)",
    expected: [14, 5]
  },
  {
    label: "mapped point collection reads the typed literal member",
    body: "const val:number=13\nconst items:point[]=[(val,2)]\nconst mapped:point[]=for p in items { coordinate(x:p#x+1,y:p#y) }\npoint Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)",
    expected: [14, 2]
  },
  {
    label: "ordinary inline polyline coordinate expressions",
    body: "const val:number=13\nline Edge=polyline(points:[(val,2),(val+5,2)],closed:false)\npoint Marker=offset(from:Edge#start,dx:1,dy:3)",
    expected: [14, 5]
  },
  {
    label: "inline polyline coordinates inside a Module caller",
    body: "module Host(n:number) {\nline Edge=polyline(points:[(n,2),(n+5,2)],closed:false)\npoint P=offset(from:Edge#start,dx:1,dy:3)\nexport {P}\n}\ninstance H=Host(n:13)\npoint Marker=from(source:H.P)",
    expected: [14, 5]
  },
  {
    label: "calculation-only Module instance with coordinate collection input",
    body: relay+"\nconst val:number=13\nconst instance A=Relay(input:[(val,2)])\npoint Marker=coordinate(x:A.out[0]#x,y:A.out[0]#y)",
    expected: [13, 2]
  },
  {
    label: "unread coordinate argument of a calculation-only instance remains unused",
    body: relay+"\nconst zero:number=0\nconst instance A=Relay(input:[(13/zero,2)])\npoint Marker=coordinate(x:13,y:2)",
    expected: [13, 2]
  },
  {
    label: "unselected coordinate expression branch is not evaluated",
    body: "const val:number=13\nconst zero:number=0\nconst items:point[] = if (true) { [(val,2)] } else { [(val/zero,3)] }\npoint Marker=coordinate(x:items[0]#x,y:items[0]#y)",
    expected: [13, 2]
  },
  {
    label: "coordinate order and repeated members in a dynamic selection",
    body: relay+"\nconst val:number=13\nconst i:number=1\ninstance A=Relay(input:[(val,0),(val+2,4),(val,0)])\npoint Marker=coordinate(x:A.out[i]#x,y:A.out[i]#y)",
    expected: [15, 4]
  }
];

it.each(cases)("uses typed point coordinates: $label", async ({body, expected}) => {
  const compiled=compileFreshCanonicalText("nui 1\n"+body,true).currentCompiled;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled)) throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const ts=evaluateElementsReference(compiled.document.elements,options);
  const native=evaluationPayloadToResult(await rust.evaluate(compiled.document.elements,options));
  for(const result of [ts,native]){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect([...result.computedGeometry.values()].find(g=>g.name==="Marker")).toMatchObject({kind:"point",x:expected[0],y:expected[1]});
  }
});

it.each([
  ["undefined scalar", "const items:point[]=[(Missing,0)]\npoint Marker=coordinate(x:items[0]#x,y:0)"],
  ["non-number component", "const value:string=\"bad\"\nconst items:point[]=[(value,0)]\npoint Marker=coordinate(x:items[0]#x,y:0)"],
  ["line collection type mismatch", "const val:number=2\nconst items:line[]=[(val,0)]"],
  ["inline argument undefined scalar", relay+"\ninstance A=Relay(input:[(Missing,0)])"],
  ["implicit Module outer capture", "const val:number=2\nmodule Host() {\nconst items:point[]=[(val,0)]\npoint Marker=coordinate(x:items[0]#x,y:0)\n}\ninstance H=Host()"]
])("reports invalid coordinate member: %s", (_label,body)=>{
  const compiled=compileFreshCanonicalText("nui 1\n"+body,true).currentCompiled;
  expect(compiled.diagnostics.some(d=>d.severity==="error")).toBe(true);
});

it("reports a selected invalid coordinate rather than silently reading the other member",async()=>{
  const source="nui 1\nconst val:number=13\nconst zero:number=0\nconst items:point[] = if (false) { [(val,2)] } else { [(val/zero,3)] }\npoint Marker=coordinate(x:items[0]#x,y:items[0]#y)";
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const result of [evaluateElementsReference(c.document.elements,o),evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]){
    expect(result.errors.length+(result.geometryValueErrors?.length??0)).toBeGreaterThan(0);
    expect([...result.computedGeometry.values()].some(g=>g.name==="Marker")).toBe(false);
  }
});

it.each([
  ["expression", "(i+4,2)"],
  ["literal control", "(4,2)"],
  ["named point control", "P"]
])("uses local point collection in the current iteration: %s",async(label,member)=>{
  const source=["nui 1","for i in range(min:0,max:1,step:1) {",
    ...(label==="named point control"?["point P=coordinate(x:i+4,y:2)"]:[]),
    "const local:point[]=["+member+"]",
    "point Marker=coordinate(x:local[0]#x,y:local[0]#y)","}"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    expect(result.errors,engine).toEqual([]);
    expect(result.geometryValueErrors??[],engine).toEqual([]);
    const markers=[...result.computedGeometry.values()].flatMap(g=>g.kind==="point"&&g.name.endsWith("Marker")?[[g.x,g.y]]:[]);
    expect(markers,engine).toEqual([[4,2],[label==="literal control"?4:5,2]]);
  }
});

it.each([["expression","(i+4,2)",5],["literal control","(4,2)",4]] as const)("captures a collection at the carry producer frame: %s",async(_label,member,expected)=>{
  const source=["nui 1","const initial:point[]=[(1,2)]",
    "for i in range(min:0,max:1,step:1) carry items:point[]=initial {",
    "const local:point[]=["+member+"]","next items=local","}",
    "const final:point=items[0]","point Marker=from(source:final)"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const result of [evaluateElementsReference(c.document.elements,o),evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect([...result.computedGeometry.values()].find(g=>g.name==="Marker")).toMatchObject({kind:"point",x:expected,y:2});
  }
});

it("captures only the selected optional coordinate collection branch",async()=>{
  const source=[
    "nui 1","const initial:point[]=[(1,2)]","const zero:number=0",
    "for i in range(min:0,max:1,step:1) carry items:point[]=initial {",
    "const present:point[]?=[(i+4,2)]",
    "const local:point[]=present ?? [(i/zero,3)]",
    "next items=local","}",
    "const final:point=items[0]","point Marker=from(source:final)"
  ].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    expect(result.errors,engine).toEqual([]);
    expect(result.geometryValueErrors??[],engine).toEqual([]);
    expect([...result.computedGeometry.values()].find(g=>g.name==="Marker"),engine).toMatchObject({kind:"point",x:5,y:2});
  }
});

it.each([
  ["property", "point Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)"],
  ["point operand", "point Marker=offset(from:mapped[0],dx:0,dy:0)"]
])("materializes only the selected loop-local input to a mapped point collection: %s",async(_label,marker)=>{
  const local="const local:point[]=[(i+4,2)]";
  const source=["nui 1","for i in range(min:0,max:1,step:1) {",
    local,
    "const mapped:point[]=for p in local { coordinate(x:p#x+1,y:p#y) }",
    marker,"}"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    expect(result.errors,engine).toEqual([]);
    expect(result.geometryValueErrors??[],engine).toEqual([]);
    expect([...result.computedGeometry.values()].flatMap(g=>g.kind==="point"&&g.name.endsWith("Marker")?[[g.x,g.y]]:[]),engine).toEqual([[5,2],[6,2]]);
  }
});

it("resolves a conditional coordinate collection using the current iteration binding",async()=>{
  const source=["nui 1","for i in range(min:0,max:1,step:1) {",
    "const local:point[]=if (i==0) {[(i+4,2)]} else {[(i+4,2),(i+8,3)]}",
    "point Marker=coordinate(x:local[0]#x,y:local[0]#y)","}"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    expect(result.errors,engine).toEqual([]);
    expect(result.geometryValueErrors??[],engine).toEqual([]);
    expect([...result.computedGeometry.values()].flatMap(g=>g.kind==="point"&&g.name.endsWith("Marker")?[[g.x,g.y]]:[]),engine).toEqual([[4,2],[5,2]]);
  }
});


it.each([["unused invalid member",0,"(1,2)","(i+4,2),(i/zero,3)",true],["selected invalid member",1,"(1,2),(2,3)","(i+4,2),(i/zero,3)",false],["invalid member before selected valid member",1,"(1,2),(2,3)","(i/zero,3),(i+4,2)",true]] as const)("preserves member-specific failure across carry capture: %s",async(_label,index,initial,members,expectedValid)=>{
  const source=["nui 1","const zero:number=0","const initial:point[]=["+initial+"]",
    "for i in range(min:0,max:1,step:1) carry items:point[]=initial {",
    "const local:point[]=["+members+"]","next items=local","}",
    "const final:point=items["+index+"]","point Marker=from(source:final)"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    expect(result.errors.filter(e=>e.message.includes("carry next collection")),engine).toEqual([]);
    const geometry=[...result.computedGeometry.values()];
    if(expectedValid){
      expect(result.errors,engine).toEqual([]);
      expect(result.geometryValueErrors??[],engine).toEqual([]);
      expect(geometry.find(g=>g.name==="Marker"),engine).toMatchObject({kind:"point",x:5,y:2});
    }else{
      expect(geometry.find(g=>g.name==="Marker"),engine).toBeUndefined();
      expect(result.errors.length+(result.geometryValueErrors?.length??0),engine).toBeGreaterThan(0);
    }
  }
});

it.each([
  ["selected point", "point Marker=offset(from:items[0],dx:0,dy:0)", true],
  ["selected property", "point Marker=coordinate(x:items[0]#x,y:items[0]#y)", true],
  ["whole collection", "line Marker=polyline(points:items,closed:false)", false]
] as const)("requests only the operands of a %s consumer",async(_label,consumer,expectedValid)=>{
  const source=["nui 1","const zero:number=0","const val:number=13",
    "const items:point[]=[(val,2),(val/zero,3)]",consumer].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const o=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,o)],["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,o))]] as const){
    const marker=[...result.computedGeometry.values()].find(g=>g.name==="Marker");
    if(expectedValid){
      expect(result.errors,engine).toEqual([]);
      expect(result.geometryValueErrors??[],engine).toEqual([]);
      expect(marker,engine).toMatchObject({kind:"point",x:13,y:2});
    }else{
      expect(marker,engine).toBeUndefined();
      expect(result.errors.length+(result.geometryValueErrors?.length??0),engine).toBeGreaterThan(0);
    }
  }
});

it.each(["10 + 10*inner", "if(outer==1){10}else{10+10*inner}"])(
  "retains completed ordinary frame diagnostics without carrying a failed lazy value into the next frame: %s",async height=>{
  const source=["nui 1","for outer in range(min:0,max:2,step:1) {",
    " line Base=segment(start:(10,10),end:(110,10))"," point Cut=coordinate(x:50,y:10)",
    " for inner in range(min:0,max:1,step:1) {",`  point Bound=coordinate(x:70,y:${height})`,
    "  extract E(source:Base,parts:[lower:start..Cut,upper:Bound..end])"," }","}"].join("\n");
  const c=compileFreshCanonicalText(source,true).currentCompiled;
  expect(c.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(c))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined});
  const expected=Array.from({length:3},(_,outer)=>[0,1].map(inner=>({path:[outer,inner],failed:inner===1&&(height.startsWith("10")||outer!==1)}))).flat();
  for(const [engine,result] of [["TS",evaluateElementsReference(c.document.elements,options)],
    ["Rust",evaluationPayloadToResult(await rust.evaluate(c.document.elements,options))]] as const){
    const rows=(result.forGroupGeneratedRows??[]).filter(row=>row.elementName.endsWith(" upper"));
    expect(rows.map(row=>({path:row.occurrencePath.map(step=>step.iterationIndex),failed:!result.computedGeometry.has(row.generatedElementId)})),engine).toEqual(expected);
    expect(result.errors.length,engine).toBe(expected.filter(row=>row.failed).length);
    expect(result.geometryValueErrors?.map(error=>error.extract),engine).toEqual(expected.filter(row=>row.failed).map(()=>({code:"off-source",boundary:"left"})));
  }
});

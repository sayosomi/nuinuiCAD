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

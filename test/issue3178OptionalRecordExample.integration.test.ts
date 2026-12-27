import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { buildRecordImport } from "./issue1439Support";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";

const header = ["nui 1", "record Pair(x:number)"];
const members = ["const A:Pair=Pair(x:7)", "const B:Pair=Pair(x:23)", "const Inputs:Pair?[]=[A,none,B]"];
const body = (source: string, carry: boolean) => carry ? [
  "const fallback:Pair=Pair(x:99)",
  `for item in ${source} carry total:number=0 {`,
  "const typed:Pair?=item", "const chosen:Pair=typed ?? fallback",
  "point Mark=coordinate(x:chosen.x,y:item?.x ?? 99)",
  "const dx:number=chosen.x", "next total=total+dx", "}",
  "point Total=coordinate(x:total,y:0)"
] : [`for item in ${source} {`, "point Mark=coordinate(x:0,y:item?.x ?? 99)", "}"];

describe("#3178 optional Record guarded field uses the exact iteration frame", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing native stdio binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());
  const verify = async (lines: string[], expected: number[][]) => {
    const fixture = fixtureFromSource(lines.join("\n"), true, true), options = optionsFor(fixture);
    const results = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)];
    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.flatMap(g => g.kind === "point" ? [[g.x,g.y]] : [])).toEqual(expected);
    }
  };
  for (const carry of [false,true]) for (const location of ["root","example-local","example-outer","module-local","module-input"] as const) it(`${location}, carry=${carry}`, async () => {
    const decl = carry ? members : ["const Inputs:Pair?[]=[Pair(x:7),none,Pair(x:23)]"];
    const local = body(location === "module-input" ? "items" : "Inputs", carry);
    const lines = location === "root" ? [...decl,...local] : location === "example-local" ? ["example {",...decl,...local,"}"] : location === "example-outer" ? [...decl,"example {",...local,"}"] : location === "module-local" ? ["module Scan(){",...decl,...local,"}","instance One=Scan()","instance Two=Scan()"] : [...decl,"module Scan(items:Pair?[]){",...local,"}","instance One=Scan(items:Inputs)","instance Two=Scan(items:Inputs)"];
    const expected = carry ? [[7,7],[99,99],[23,23],[129,0]] : [[0,7],[0,99],[0,23]];
    await verify([...header,...lines], location.startsWith("module") ? [...expected,...expected] : expected);
  });
  for (const [name,values,expected] of [["empty","[]",[]],["explicit none","[none]",[[0,99]]],["reordered","[Pair(x:23),none,Pair(x:7)]",[[0,23],[0,99],[0,7]]]] as const) it(`Example ${name}`, async () => {
    await verify([...header,"example {",`const Inputs:Pair?[]=${values}`,...body("Inputs",false),"}"], expected.map(p=>[...p]));
  });
  for (const outer of [false,true]) it(`static nested namespace in Example (outer source=${outer})`, async () => {
    const names=["namespace First {","namespace Second {","namespace Third {","namespace Fourth {","namespace Fifth {"];
    const decl=["const Inputs:Pair?[]=[Pair(x:7),none,Pair(x:23)]"];
    await verify([...header,"example {",...(outer?decl:[]),...names,...(outer?[]:decl),...body("Inputs",false),...names.map(()=>"}"),"}"],[[0,7],[0,99],[0,23]]);
  });
  for(const mode of ["root","sibling-root","example-local","example-outer"] as const)for(const carry of [false,true])it(`qualified namespace source ${mode} carry=${carry}`,async()=>{
    const decl=["namespace Source {","const Inputs:Pair?[]=[Pair(x:7),none,Pair(x:23)]","}"];
    const read=body("Source::Inputs",carry);
    const lines=mode==="root"?[...decl,...read]:mode==="sibling-root"?[...decl,"namespace Use {",...read,"}"]:
      mode==="example-local"?["example {",...decl,"namespace Use {",...read,"}","}"]:[...decl,"example {",...read,"}"];
    await verify([...header,...lines],carry?[[7,7],[99,99],[23,23],[129,0]]:[[0,7],[0,99],[0,23]]);
  });
  for (const carry of [false,true]) it(`saved Module instances preserve different member order, carry=${carry}`, async () => {
    const lib = ["nui 1","export record Pair(x:number)","export module Scan(items:Pair?[]){",...body("items",carry),"}"].join("\n");
    const root = ["nui 1",'import "./lib.nui" as lib',"const A:lib::Pair=lib::Pair(x:7)","const B:lib::Pair=lib::Pair(x:23)","const Left:lib::Pair?[]=[A,none,B]","const Right:lib::Pair?[]=[B,A,none]","instance One=lib::Scan(items:Left)","instance Two=lib::Scan(items:Right)"].join("\n");
    const {compiled,errors} = await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw Error("missing executable graph");
    const elements=compiled.document.elements, options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for (const result of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual(carry ? [[7,7],[99,99],[23,23],[129,0],[23,23],[7,7],[99,99],[129,0]] : [[0,7],[0,99],[0,23],[0,23],[0,7],[0,99]]);
    }
  });
  for (const [name,decl,expression] of [
    ["unknown field","const Inputs:Pair?[]=[Pair(x:7),none]","item?.missing ?? 99"],
    ["unsafe optional","const Inputs:Pair?[]=[Pair(x:7),none]","item.x"],
    ["nonoptional guard","const Inputs:Pair[]=[Pair(x:7)]","item?.x ?? 99"],
    ["wrong nominal","const Inputs:Pair?[]=[Other(x:7)]","item?.x ?? 99"]
  ]) it(`rejects ${name} in Example`,()=>{
    const source=[...header,"record Other(x:number)","example {",decl,"for item in Inputs {",`point Mark=coordinate(x:0,y:${expression})`,"}","}"].join("\n");
    expect(()=>fixtureFromSource(source,true,true)).toThrow();
  });
});

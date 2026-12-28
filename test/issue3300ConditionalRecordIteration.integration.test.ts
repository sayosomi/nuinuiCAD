import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";
import { buildRecordImport } from "./issue1439Support";

type Point = readonly [number, number];
type Scope = "root" | "example" | "static" | "generated";
type Use = "direct" | "alias";
const header = ["nui 1", "record R(v:number)"];
const loop = (use: Use, y: string) => [
  "for j in Items{",
  ...(use === "alias" ? ["const Copy:R=j"] : []),
  `point Follow=coordinate(x:${use === "alias" ? "Copy" : "j"}.v,y:${y})`,
  "}"
];
const literal = ["const Items:R[]=[R(v:3),R(v:7)]"];
const chosen = ["const Items:R[]=if(X==1){[R(v:3),R(v:7)]}else{[R(v:9)]}"];
const aliases = [
  "const A:R[]=[R(v:3),R(v:7)]", "const B:R[]=[R(v:9)]",
  "const Selected:R[]=if(X==1){A}else{B}", "const Items:R[]=Selected"
];
const empty = ["const Items:R[]=if(X==1){[R(v:3)]}else{[]}"];
const match = ["const Flag:number?=if(X==1){5}", "const Items:R[]=match Flag {none=>[] some V=>[R(v:V+2)]}"];
const poison = ["const Items:R[]=if(X>0){[R(v:X+3)]}else{[R(v:1/0)]}"];
const wrap = (scope: Scope, source: readonly string[], use: Use, x = 1) => {
  const local = [...source, ...loop(use, scope === "root" || scope === "example" ? "100" : "X")];
  return [...header, ...(scope === "root" ? [`const X:number=${x}`, ...local]
    : scope === "example" ? ["example {", `const X:number=${x}`, ...local, "}"]
    : ["module M(X:number){", ...local, "}",
      ...(scope === "static" ? ["instance A=M(X:1)", "instance B=M(X:2)"]
        : ["for i in range(min:1,max:2,step:1){", "instance A=M(X:i)", "}"])])].join("\n");
};

describe("#3300 selected Record array iteration uses the actual nominal member frame", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing immutable Rust stdio binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  const verify = async (
    elements: ReturnType<typeof fixtureFromSource>["elements"],
    options: ReturnType<typeof optionsFor>,
    expected: readonly Point[],
    authoredNominal?: string
  ) => {
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    // Every compiled for-group must retain its semantically resolved source
    // array and nominal Record identity; neither field names nor coordinates
    // may substitute for that authority.
    const nodes = new Set(options.scalarProgram?.collectionValues?.map(node => node.valueId));
    const loops = elements.flatMap(element => element.type === "forGroup" && element.iterationSource ? [element] : []);
    expect(loops.length).toBeGreaterThan(0);
    for (const element of loops) {
      expect.soft(element.iterationElementValueType).toMatchObject({ kind: "record", identity: authoredNominal ?? expect.any(String) });
      expect.soft(nodes.has(element.iterationSourceValueId!)).toBe(true);
    }
    const observe = (result: ReturnType<typeof evaluateElementsReferencePayload>, label: string) => {
      expect.soft(result.errors, label + " errors").toEqual([]);
      expect.soft(result.computedGeometry.flatMap(geometry =>
        geometry.kind === "point" && geometry.name?.endsWith("Follow") ? [[geometry.x, geometry.y]] : []), label + " selected members")
        .toEqual(expected);
      expect.soft(result.forGroupGeneratedRows?.filter(row => row.elementName.endsWith("Follow")).length ?? 0, label + " generated count")
        .toBe(expected.length);
    };
    observe(evaluateElementsReferencePayload(elements, options), "TS");
    observe(await rust.evaluateInput(prepared.input), "Rust");
  };
  const verifySource = async (source: string, expected: readonly Point[]) => {
    const f = fixtureFromSource(source, true, true);
    const definition=f.compiled?.doc.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1);
    expect(definition?.statementId).toBeTruthy();
    await verify(f.elements, optionsFor(f), expected, definition!.statementId);
  };

  // Literal controls distinguish selected-control failure from ordinary
  // nominal scalar field support. Example-local required Record literals
  // also expose the root static projection owner bug, independently of if.
  it.each([
    ["root", "direct", [[3,100],[7,100]]],
    ["root", "alias", [[3,100],[7,100]]],
    ["example", "direct", [[3,100],[7,100]]],
    ["static", "direct", [[3,1],[7,1],[3,2],[7,2]]],
    ["generated", "alias", [[3,1],[7,1],[3,2],[7,2]]]
  ] as const)("direct literal %s %s", async (scope, use, expected) => {
    await verifySource(wrap(scope, literal, use), expected);
  });

  it.each([
    ["root", "direct", chosen, 1, [[3,100],[7,100]]],
    ["root", "direct", chosen, 2, [[9,100]]],
    ["root", "alias", aliases, 1, [[3,100],[7,100]]],
    ["root", "alias", empty, 2, []],
    ["root", "alias", match, 1, [[7,100]]],
    ["example", "alias", chosen, 1, [[3,100],[7,100]]],
    ["example", "direct", match, 1, [[7,100]]],
    ["example", "direct", poison, 1, [[4,100]]],
    ["static", "direct", chosen, 1, [[3,1],[7,1],[9,2]]],
    ["static", "alias", aliases, 1, [[3,1],[7,1],[9,2]]],
    ["static", "alias", poison, 1, [[4,1],[5,2]]],
    ["generated", "direct", chosen, 1, [[3,1],[7,1],[9,2]]],
    ["generated", "alias", match, 1, [[7,1]]],
    ["generated", "direct", empty, 1, [[3,1]]]
  ] as const)("selected source %s %s %#", async (scope, use, source, x, expected) => {
    await verifySource(wrap(scope, source, use, x), expected);
  });

  it("nested generated Module chooses each outer iteration's array independently", async () => {
    await verifySource([
      ...header, "module M(X:number){", "for n in range(min:1,max:2,step:1){",
      "const Items:R[]=if(n==1){[R(v:X+3)]}else{[]}", ...loop("alias", "X"), "}", "}",
      "for i in range(min:1,max:2,step:1){", "instance A=M(X:i)", "}"
    ].join("\n"), [[4,1],[5,2]]);
  });

  it.each(["direct", "alias"] as const)("saved Module two instances select separate local branches (%s)", async use => {
    const lib = [...header, "export module M(X:number){", ...chosen, ...loop(use,"X"), "}"].join("\n");
    const root = ["nui 1", 'import "./lib.nui" as lib', "instance A=lib::M(X:1)", "instance B=lib::M(X:2)"].join("\n");
    const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled)) throw Error("missing executable graph");
    await verify(compiled.document.elements, buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}), [[3,1],[7,1],[9,2]]);
  });

  it("saved Module parameters read the selected caller array, not an unselected alias", async () => {
    const lib = ["nui 1", "export record R(v:number)", "export module M(Items:R[],X:number){", ...loop("alias","X"), "}"].join("\n");
    const root = [
      "nui 1", 'import "./lib.nui" as lib',
      "const A:lib::R[]=[lib::R(v:3),lib::R(v:7)]", "const B:lib::R[]=[lib::R(v:9)]",
      "const First:lib::R[]=if(true){A}else{B}", "const Second:lib::R[]=if(false){A}else{B}",
      "instance A1=lib::M(Items:First,X:1)", "instance B1=lib::M(Items:Second,X:2)"
    ].join("\n");
    const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled)) throw Error("missing executable graph");
    await verify(compiled.document.elements, buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}), [[3,1],[7,1],[9,2]]);
  });

  it("a selected invalid member is not replaced by another branch or a fabricated scalar", async () => {
    const f=fixtureFromSource([
      ...header, "module M(X:number){", ...poison, ...loop("direct","X"), "}", "instance A=M(X:0)"
    ].join("\n"),true,true);
    const options=optionsFor(f),prepared=prepareRustEvaluation(f.elements,options);
    expect(prepared.rustEligible).toBe(true);
    for(const result of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluateInput(prepared.input)]){
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.computedGeometry.filter(geometry=>geometry.kind==="point"&&geometry.name?.endsWith("Follow"))).toEqual([]);
    }
  });

  it("rejects wrong nominal members even in a nonselected branch", () => {
    expect(()=>fixtureFromSource([
      ...header, "record Other(v:number)", "const Items:R[]=if(true){[R(v:3)]}else{[Other(v:9)]}",
      ...loop("direct","100")
    ].join("\n"),true,true)).toThrow();
  });
});

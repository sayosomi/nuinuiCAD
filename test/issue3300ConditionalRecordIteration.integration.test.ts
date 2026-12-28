import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { inspectRuntimePublication } from "../src/geometry/runtimePublicationEvidence";
import { nativeFrameLedger } from "../src/geometry/nativeFrameLedger";
import { nativeRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";
import { parseNativeScheduleReceipt } from "../src/node/nativeScheduleReceipt";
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
  let nativeBinary:string;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing immutable Rust stdio binary");
    nativeBinary=binary;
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

  it.each([
    {name:"optional whole-array coalesce",source:["const Maybe:R[]?=if(X==1){[R(v:3)]}","const Items:R[]=Maybe ?? [R(v:9)]"],expected:[[3,1],[9,2]]},
    {name:"explicit none whole-array fallback",source:["const Maybe:R[]?=none","const Items:R[]=Maybe ?? [R(v:X+3)]"],expected:[[4,1],[5,2]]},
    {name:"named nominal alias members",source:["const A:R=R(v:X+3)","const Alias:R=A","const B:R=R(v:X+10)","const Items:R[]=if(X==1){[Alias]}else{[B]}"],expected:[[4,1],[12,2]]},
    {name:"both branch aliases share a declaration",source:["const A:R[]=[R(v:X+3)]","const Items:R[]=if(X==1){A}else{A}"],expected:[[4,1],[5,2]]}
  ])("$name retains selected declaration identity",async({source,expected})=>{
    await verifySource(wrap("generated",source,"alias"),expected);
  });

  it.each(["root","example","static","generated"] as const)("native selected source receipt rejects same-sized unselected leaf in %s",async scope=>{
    const f=fixtureFromSource(wrap(scope,["const Items:R[]=if(X==1){[R(v:3)]}else{[R(v:9)]}"],"direct"),true,true);
    const compiled=f.compiled!.doc,prepared=prepareRustEvaluation(f.elements,optionsFor(f));
    const native=new RustEvaluationProcess(nativeBinary,{scheduleReceipt:true});
    try{
      const wire=await native.requestWithWireReceipt(prepared.input,{});
      const receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
      expect(wire.payload.errors).toEqual([]);
      if(!receipt||decoded.status!=="decoded")throw Error("Missing selected Record schedule receipt");
      expect(receipt.status).toBe("complete");
      const census=(journal:typeof receipt)=>nativeRuntimePublicationCensus(compiled,prepared,decoded.result,undefined,true,journal);
      expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
      expect(census(receipt).status).toBe("static-census");
      const swapped=structuredClone(receipt),enter=swapped.events.find(event=>event.kind==="loopEnter"&&event.selectedRecordSource);
      if(enter?.kind!=="loopEnter"||!enter.selectedRecordSource)throw Error("Missing selected leaf");
      const loop=f.elements.find(element=>element.id===enter.templateForGroupId);
      if(loop?.type!=="forGroup")throw Error("Missing selected loop");
      const other=loop.recordIterationFrame?.selectedLeaves?.find(leaf=>leaf.literalValueId!==enter.selectedRecordSource!.literalValueId);
      if(!other)throw Error("Missing other candidate");
      enter.selectedRecordSource={literalValueId:other.literalValueId,memberValueIds:[...other.memberValueIds]};
      expect(parseNativeScheduleReceipt(swapped)).toBeDefined();
      expect(census(swapped).status).not.toBe("static-census");
      const omitted=structuredClone(receipt),missing=omitted.events.find(event=>event.kind==="loopEnter"&&event.selectedRecordSource);
      if(missing?.kind!=="loopEnter")throw Error("Missing leaf");
      delete missing.selectedRecordSource;
      expect(nativeFrameLedger(prepared.input,omitted,compiled.bindingVersions,undefined,decoded.result)).toBeUndefined();
    }finally{native.dispose();}
  });

  it("native request rejects missing, foreign, wrong nominal and reordered selected source authority",async()=>{
    const f=fixtureFromSource(wrap("generated",chosen,"alias"),true,true);
    const prepared=prepareRustEvaluation(f.elements,optionsFor(f));
    const native=new RustEvaluationProcess(nativeBinary,{scheduleReceipt:true});
    try{
      expect((await native.requestWithWireReceipt(prepared.input,{})).payload.errors).toEqual([]);
      const tryReject=async(change:(input:typeof prepared.input)=>void)=>{
        const input=structuredClone(prepared.input);
        change(input);
        await expect(native.requestWithWireReceipt(input,{})).rejects.toThrow(/Record iteration frame|binding-version|binding-versions|payload-invalid/);
      };
      const owner=(input:typeof prepared.input)=>{
        const loop=input.elements.find(element=>element.type==="forGroup"&&element.recordIterationFrame?.selectedLeaves);
        if(loop?.type!=="forGroup"||!loop.recordIterationFrame?.selectedLeaves)throw Error("Missing selected loop proof");
        return loop;
      };
      await tryReject(input=>{delete owner(input).recordIterationFrame;input.bindingVersions!.recordIterationSourceAuthority=[];});
      await tryReject(input=>{const frame=owner(input).recordIterationFrame!;frame.selectedLeaves=[...frame.selectedLeaves!].reverse();});
      await tryReject(input=>{const frame=owner(input).recordIterationFrame!;frame.selectedLeaves=frame.selectedLeaves!.map(leaf=>({...leaf,literalOrdinal:leaf.literalOrdinal+1}));});
      await tryReject(input=>{const frame=owner(input).recordIterationFrame!;frame.typeIdentity="foreign-nominal";});
      await tryReject(input=>{const source=input.bindingVersions!.recordIterationSourceAuthority![0]!;source.memberSources=[];});
      await tryReject(input=>{const source=input.bindingVersions!.recordIterationSourceAuthority![0]!;source.selectedLeaves=source.selectedLeaves!.map(leaf=>({...leaf,declarationValueId:"foreign-owner"}));});
    }finally{native.dispose();}
  });

  it("rejects wrong nominal members even in a nonselected branch", () => {
    expect(()=>fixtureFromSource([
      ...header, "record Other(v:number)", "const Items:R[]=if(true){[R(v:3)]}else{[Other(v:9)]}",
      ...loop("direct","100")
    ].join("\n"),true,true)).toThrow();
  });
});

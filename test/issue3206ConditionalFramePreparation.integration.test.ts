import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRecordImport } from "./issue1439Support";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { resolveTypedDependencyGraphRuntime, typedDependencyControllerCandidates } from "@nuinuicad/nui-language";

type Scope = "root" | "example" | "module" | "saved";
type Mode = "carry" | "alias" | "binder";
type Branch = "cycle" | "poison" | "literal";
const sourceOf = (lines: readonly string[]) => ["nui 1",...lines].join("\n");
const loop = (mode:Mode, collection="L", index=0) => [
  `for i in range(min:0,max:0,step:1)${mode==="binder"?"":` carry Index:number=${index}`} {`,
  ...(mode==="alias"?["const Copy:number=Index"]:[]),
  `point Result=from(source:${collection}[${mode==="alias"?"Copy":mode==="carry"?"Index":"i"}])`,
  ...(mode==="binder"?[]:["next Index=Index+1"]),"}"
];
const casesFor = (scope:Scope,mode:Mode,branch:Branch,bad:boolean,before:boolean,geometryAlias=false) => {
  const x=branch==="literal"?"23":`if(Gate#x==1){23}else{${branch==="cycle"?"Result[0]#x":"1/0"}}`;
  const body=["point Gate=coordinate(x:G,y:0)",`const A:point=coordinate(x:${x},y:41)`,
    ...(geometryAlias?["const Alias:point=A","const L:point[]=[Alias]"]:["const L:point[]=[A]"]),
    ...(before?["point Independent=coordinate(x:19,y:0)"]:[]),...loop(mode)];
  const calls=["instance One=T(G:1)",`instance Two=T(G:${bad?0:1})`];
  if(scope==="saved")return {source:sourceOf(['import "./lib.nui" as lib',...calls.map(c=>c.replace("=T(","=lib::T("))]),
    saved:{"lib.nui":sourceOf(["export module T(G:number){",...body,"}"])}};
  const lines=scope==="root"?[`const G:number=${bad?0:1}`,...body]:
    scope==="example"?["example {",`const G:number=${bad?0:1}`,...body,"}"]:["module T(G:number){",...body,"}",...calls];
  return {source:sourceOf(lines),saved:{}};
};
const compile = async (source:string,saved:Record<string,string>={}) => {
  if(Object.keys(saved).length){
    const graph=await buildRecordImport(source,saved,undefined,true);
    expect(graph.errors).toEqual([]);
    const doc=graph.compiled;
    if(!isLastGoodDslDocument(doc))throw Error(JSON.stringify(doc.diagnostics));
    return {elements:doc.document.elements,opts:buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex})};
  }
  const f=fixtureFromSource(source,true,true);
  expect(f.compiled?.doc.diagnostics).toEqual([]);
  return {elements:f.elements,opts:optionsFor(f)};
};
const rootSource=sourceOf(["point Gate=coordinate(x:1,y:0)",
  "const A:point=coordinate(x:if(Gate#x==1){23}else{Result[0]#x},y:41)","const L:point[]=[A]",...loop("alias")]);

describe.each(["TS","Rust"] as const)("#3206 %s", engine => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    if(engine!=="Rust")return;
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing native stdio");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  const evaluate=async (source:string,saved:Record<string,string>={})=>{
    const {elements,opts}=await compile(source,saved);
    return engine==="TS"?evaluateElementsReferencePayload(elements,opts):await rust.evaluate(elements,opts);
  };
  for(const scope of ["root","example","module","saved"] as const)
    for(const mode of ["carry","alias","binder"] as const)for(const branch of ["cycle","poison","literal"] as const)
      for(const bad of [false,true])for(const before of [false,true])it(`${scope} ${mode} ${branch} bad=${bad} preceding=${before}`,async()=>{
        const {source,saved}=casesFor(scope,mode,branch,bad,before);
        const payload=await evaluate(source,saved);
        const failed=bad&&branch!=="literal",multiple=scope==="module"||scope==="saved";
        const count=multiple?(failed?1:2):failed?0:1;
        const points=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[]);
        expect(points).toEqual(Array.from({length:count},()=>[23,41]));
        if(!failed){expect(payload.errors).toEqual([]);expect(payload.geometryValueErrors??[]).toEqual([]);}
        else if(branch==="cycle")expect(payload.errors.some(e=>e.code==="dependency-cycle")).toBe(true);
        else {expect(payload.errors.length).toBeGreaterThan(0);expect(payload.errors.some(e=>e.code==="dependency-cycle")).toBe(false);}
        if(before&&!multiple)expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Independent")).toMatchObject({x:19,y:0});
      });
  for(const scope of ["root","example"] as const)for(const bad of [false,true])it(`${scope} actual geometry alias feedback path bad=${bad}`,async()=>{
    const {source,saved}=casesFor(scope,"alias","cycle",bad,false,true);
    const payload=await evaluate(source,saved);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual(bad?[]:[[23,41]]);
    expect(payload.errors.some(e=>e.code==="dependency-cycle")).toBe(bad);
    if(!bad)expect(payload.errors).toEqual([]);
  });
  for(const x of [0,1])for(const y of [0,1])it(`independent nested producer guards x=${x} y=${y}`,async()=>{
    const source=sourceOf([`point Gate=coordinate(x:${x},y:${y})`,
      "const A:point=coordinate(x:if(Gate#x==1){if(Gate#y==1){23}else{Result[0]#x}}else{31},y:if(Gate#y==1){if(Gate#x==1){41}else{Result[0]#y}}else{47})",
      "const L:point[]=[A]",...loop("alias")]);
    const payload=await evaluate(source);
    const expected=x===y?[x===1?[23,41]:[31,47]]:[];
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual(expected);
    if(x===y){expect(payload.errors).toEqual([]);expect(payload.geometryValueErrors??[]).toEqual([]);}else expect(payload.errors.some(e=>e.code==="dependency-cycle")).toBe(true);
  });
  it("a canonical loop-local scalar binding can witness the same external geometry preparation",async()=>{
    const source=rootSource.replace("point Result=from(source:L[Copy])","const X:number=A#x\npoint Result=coordinate(x:X,y:41)");
    const {opts}=await compile(source);
    expect(opts.typedDependencyGraph?.conditionalFramePreparations).toEqual([
      expect.objectContaining({readerEndpointId:expect.stringMatching(/^binding:/)})
    ]);
    const payload=await evaluate(source);
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);
  });
  it("a future authored producer remains unavailable before its source position",async()=>{
    const declaration="const A:point=coordinate(x:if(Gate#x==1){23}else{Result[0]#x},y:41)";
    const source=rootSource.replace(declaration+"\n","")+"\n"+declaration;
    const {opts}=await compile(source);
    expect(opts.typedDependencyGraph?.conditionalFramePreparations).toBeUndefined();
    const payload=await evaluate(source);
    expect(payload.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("Result"))).toBe(false);
    expect(payload.errors.length).toBeGreaterThan(0);
  });
  it("an unresolved producer controller never releases a speculative frame",async()=>{
    const source=rootSource.replace("x:1,y:0","x:1/0,y:0");
    const payload=await evaluate(source);
    expect(payload.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("Result"))).toBe(false);
    expect(payload.errors.length).toBeGreaterThan(0);
    expect(payload.dependencyActivationSelections??[]).toEqual([]);
  });
  it("statically unselected feedback retains the ordinary preparation route",async()=>{
    const source=rootSource.replace("Gate#x==1","true");
    const {opts}=await compile(source);
    expect(opts.typedDependencyGraph?.conditionalFramePreparations).toBeUndefined();
    const payload=await evaluate(source);
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);
  });
  for(const chosen of [0,1])it(`preserves the selected collection path rather than forcing a feedback branch (selected=${chosen})`,async()=>{
    const source=sourceOf(["point Gate=coordinate(x:1,y:0)",
      "const A:point=coordinate(x:if(Gate#x==1){23}else{Result[0]#x},y:41)",
      "const B:point=coordinate(x:Result[0]#x,y:47)","const L:point[]=[A]","const M:point[]=[B]",
      `for i in range(min:0,max:0,step:1) carry Index:number=${chosen} {`,
      "const Copy:number=Index","const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])",
      "next Index=Index+1","}"]);
    const payload=await evaluate(source);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual(chosen===0?[[23,41]]:[]);
    if(chosen===0)expect(payload.errors).toEqual([]);else expect(payload.errors.length).toBeGreaterThan(0);
  });
});

describe("#3206 canonical scheduling-only projection",()=>{
  it("unresolved guards do not admit, selected no-feedback branch prepares, opposite stays cyclic",async()=>{
    const {elements,opts}=await compile(rootSource);
    const graph=opts.typedDependencyGraph!;
    const candidate=graph.conditionalFramePreparations?.[0];
    expect(graph.conditionalFramePreparations).toHaveLength(1);
    if(!candidate)throw Error("missing candidate");
    const owner=elements.find(e=>e.type==="forGroup")!,reader=elements.find(e=>e.name==="Result")!;
    expect(candidate).toMatchObject({ownerElementId:owner.id,readerEndpointId:`element:${reader.id}`});
    expect(graph.edges.some(e=>e.from.id===owner.id && e.to.kind==="geometry-value")).toBe(false);
    const controllers=typedDependencyControllerCandidates(graph,new Map());
    const controller=controllers.find(c=>c.sourceEndpointId===candidate.producerEndpointId);
    expect(controllers).toHaveLength(1);
    if(!controller)throw Error("missing actual producer controller");
    const project=(branch?:string)=>resolveTypedDependencyGraphRuntime(graph,branch?new Map([[controller.controllerId,branch]]):new Map());
    const order=(branch?:string)=>project(branch).dependencyOrder;
    const ownerId=`element:${owner.id}`,producerId=candidate.producerEndpointId;
    expect(order().indexOf(ownerId)).toBeLessThan(order().indexOf(producerId));
    expect(order("then").indexOf(producerId)).toBeLessThan(order("then").indexOf(ownerId));
    expect(project("then").cycles).toEqual([]);
    expect(project("else").cycles.length).toBeGreaterThan(0);
    expect(buildRustEvaluationInput(elements,opts).scalarExpressionPayload?.conditionalDependencyGraph?.conditionalFramePreparations).toEqual([candidate]);
  });
});

describe("#3206 Rust native preparation authority",()=>{
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing native stdio");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  it("accepts only the current reader, producer and ordered owner, not a forged or duplicate candidate",async()=>{
    const source=rootSource+"\nfor j in range(min:0,max:0,step:1) carry Other:number=0 {\npoint OtherPoint=coordinate(x:Other,y:0)\nnext Other=Other+1\n}";
    const {elements,opts}=await compile(source);
    const input=buildRustEvaluationInput(elements,opts);
    const graph=input.scalarExpressionPayload?.conditionalDependencyGraph;
    const candidate=graph?.conditionalFramePreparations?.[0];
    if(!graph||!candidate)throw Error("missing native candidate");
    const payload=await rust.evaluateInput(input);
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);
    const sibling=elements.find(e=>e.type==="forGroup"&&e.id!==candidate.ownerElementId)!;
    const gate=elements.find(e=>e.name==="Gate")!;
    const rows=[
      [{...candidate,ownerElementId:sibling.id}],
      [{...candidate,ownerElementId:gate.id}],
      [{...candidate,readerEndpointId:`element:${gate.id}`}],
      [{...candidate,producerEndpointId:"geometry-value:missing"}],
      [candidate,candidate]
    ];
    for(const invalid of rows){
      const forged=structuredClone(input);
      forged.scalarExpressionPayload!.conditionalDependencyGraph!.conditionalFramePreparations=invalid;
      await expect(rust.evaluateInput(forged)).rejects.toThrow(/conditional frame preparation/);
    }
    const omitted=structuredClone(input);
    delete omitted.scalarExpressionPayload!.conditionalDependencyGraph!.conditionalFramePreparations;
    const unresolved=await rust.evaluateInput(omitted);
    expect(unresolved.computedGeometry.some(g=>g.kind==="point"&&g.name.endsWith("Result"))).toBe(false);
    expect(unresolved.errors.length).toBeGreaterThan(0);
  });
});

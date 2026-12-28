import { isAbsolute } from "node:path";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw Error("Missing immutable native evaluation binary");
  rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
});
afterAll(() => rust?.dispose());

type Scope = "root" | "example";
const sourceFor = (scope:Scope, body:readonly string[]) =>
  (scope==="root"?["nui 1",...body]:["nui 1","example {",...body,"}"]).join("\n");
const fixture = (scope:Scope, body:readonly string[]) => {
  const doc=compileFreshCanonicalText(sourceFor(scope,body),true,true).currentCompiled;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(doc))throw Error("Expected exact current compiled source");
  const elements=doc.document.elements;
  const options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {elements,options,prepared};
};

for(const scope of ["root","example"] as const)for(const type of ["point","line","path"] as const)
  for(const phase of ["nested","final","zero"] as const)it(`#3353 ${scope} ${type}[] ${phase} exact collection ordinal and incoming/final phase`,async()=>{
    for(const mode of ["direct","alias","ordinary"] as const)for(const bodyKind of ["fixed","binder"] as const){
      const definitions=type==="point"?["point A=coordinate(x:17,y:29)","point B=coordinate(x:43,y:61)"]
        :["line LA=segment(start:(17,29),end:(19,31))","line LB=segment(start:(43,61),end:(47,67))",
          ...(type==="path"?["path A=from(source:LA)","path B=from(source:LB)"]:[])];
      const a=type==="line"?"LA":"A",b=type==="line"?"LB":"B";
      const list=[...definitions,`const Seed:${type}[]=[${a},${a}]`,`const Later:${type}[]=[${b}]`];
      const iterate=[...(mode==="alias"?[`const Items:${type}[]=Held`]:[]),
        `for member in ${mode==="direct"?"Held":mode==="alias"?"Items":"Seed"} {`,
        bodyKind==="fixed"?"point Mark=coordinate(x:83,y:97)":`${type} Mark=from(source:member)`,"}"];
      const outer=phase==="zero"?["const Empty:number[]=[]",`for i in Empty carry Held:${type}[]=Seed {`]
        :[`for i in range(min:0,max:${phase==="nested"?1:0},step:1) carry Held:${type}[]=Seed {`];
      const body=[...list,...outer,...phase==="nested"?iterate:[],"next Held=Later","}",...phase!=="nested"?iterate:[]];
      const {elements,options,prepared}=fixture(scope,body);
      const loops=elements.filter(element=>element.type==="forGroup");
      expect(loops).toHaveLength(2);
      const [outerLoop,inner]=loops;
      const mark=elements.find(element=>element.name==="Mark")!;
      const plan=options.bindingVersions?.immutableForGroups?.get(outerLoop!.id);
      expect(plan?.geometryCollectionCarries).toHaveLength(1);
      const carry=plan!.geometryCollectionCarries![0]!;
      expect(carry).toMatchObject({declaredType:{kind:"array",elementType:{kind:type}},bindingId:`binding:${outerLoop!.id}:carry:0`,
        collectionValueId:`carry-collection:binding:${outerLoop!.id}:carry:0`});
      expect(inner).toMatchObject({iterationElementValueType:{kind:type}});
      if(mode==="direct")expect(inner!.iterationSourceValueId).toBe(carry.collectionValueId);
      else expect(inner!.iterationSourceValueId).not.toBe(carry.collectionValueId);
      expect(prepared.input.elements.find(element=>element.id===inner!.id)).toMatchObject({
        iterationSourceValueId:inner!.iterationSourceValueId,iterationElementValueType:{kind:type}});
      if(bodyKind==="binder"){
        const target=prepared.input.geometryInputTargets?.find(row=>row.elementId===mark.id)?.parameters.find(row=>row.parameterKey==="source")?.target;
        expect(target).toMatchObject({kind:"collectionIndex",collectionValueId:inner!.iterationSourceValueId,
          index:{kind:"reference",bindingId:`binding:iteration:${inner!.id}`,type:{kind:"number"}}});
        if(mode==="direct")expect(target).toMatchObject({collectionLength:null,members:[]});
      }

      // Equal-valued seed slots at ordinal 0/1 are independent occurrences.
      // The second outer frame reads Later; zero iterations keep Seed.
      const useSeed=(ordinal:number)=>mode==="ordinary"||phase==="zero"||phase==="nested"&&ordinal===0;
      const outerOrdinals=phase==="nested"?[0,1]:[0];
      const expected=outerOrdinals.flatMap(ordinal=>{
        const seed=useSeed(ordinal),members=seed?[0,1]:[0];
        return members.map(member=>{
          const path=[...(phase==="nested"?[{templateForGroupId:outerLoop!.id,iterationIndex:ordinal}]:[]),
            {templateForGroupId:inner!.id,iterationIndex:member}];
          const runtimeLoop=phase==="nested"?`${inner!.id}@${outerLoop!.id}:${ordinal}`:inner!.id;
          return {id:`${mark.id}@${runtimeLoop}:${member}`,path,
            coords:bodyKind==="fixed"?[83,97]:type==="point"?(seed?[17,29]:[43,61]):(seed?[17,29,19,31]:[43,61,47,67])};
        });
      });
      for(const [engine,payload]of [["TS",evaluateElementsReferencePayload(elements,options)],["Rust",await rust.evaluateInput(prepared.input)]] as const){
        const label=JSON.stringify({engine,scope,type,phase,mode,bodyKind});
        expect(payload.errors,label).toEqual([]);
        expect(payload.geometryValueErrors??[],label).toEqual([]);
        const generated=payload.forGroupGeneratedRows?.filter(row=>row.templateElementId===mark.id)??[];
        expect(generated.map(row=>({id:row.generatedElementId,path:row.occurrencePath})),label).toEqual(expected.map(({id,path})=>({id,path})));
        const actual=payload.computedGeometry.filter(row=>row.name.endsWith("Mark")).map(row=>({id:row.elementId,
          coords:row.kind==="point"?[row.x,row.y]:row.kind==="line"?[row.start?.x,row.start?.y,row.end?.x,row.end?.y]:null}));
        expect(actual,label).toEqual(expected.map(({id,coords})=>({id,coords})));
        expect(new Set(actual.map(row=>row.id)).size,label).toBe(expected.length);
      }
    }
  });

for(const scope of ["root","example"] as const)it(`#3353 ${scope} empty and ordinary numeric carry controls, invalid source/type/order fail closed`,async()=>{
  const cases=[
    {name:"empty",body:["const Seed:point[]=[]","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}","for p in H {","point Mark=from(source:p)","}"],outcome:"empty"},
    {name:"numeric",body:["const Seed:number[]=[13,21]","const Later:number[]=[41]","for i in range(min:0,max:1,step:1) carry H:number[]=Seed {","for n in H {","point Mark=coordinate(x:n,y:9)","}","next H=Later","}"],outcome:"numeric"},
    {name:"wrong next",body:["const Seed:point[]=[(13,21)]","const Bad:number[]=[4]","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Bad","}","for p in H {","point Mark=from(source:p)","}"],outcome:"diagnostic"},
    {name:"wrong binder",body:["const Seed:point[]=[(13,21)]","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}","for p in H {","line Mark=from(source:p)","}"],outcome:"diagnostic"},
    {name:"unknown",body:["for p in Missing {","point Mark=coordinate(x:1,y:2)","}"],outcome:"error"},
    {name:"scalar geometry",body:["const Seed:point=coordinate(x:13,y:21)","for i in range(min:0,max:0,step:1) carry H:point=Seed {","next H=Seed","}","for p in H {","point Mark=coordinate(x:1,y:2)","}"],outcome:"error"},
    {name:"forward carry",body:["const Seed:point[]=[(13,21)]","for p in H {","point Mark=coordinate(x:1,y:2)","}","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}"],outcome:"error"},
    {name:"forward binder",body:["const Seed:point[]=[(13,21)]","for p in H {","point Mark=from(source:p)","}","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}"],outcome:"error"},
    {name:"ambiguous carry",body:["const Seed:point[]=[(13,21)]","for i in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}","for j in range(min:0,max:0,step:1) carry H:point[]=Seed {","next H=Seed","}","for p in H {","point Mark=from(source:p)","}"],outcome:"diagnostic"}
  ];
  for(const cell of cases){
    if(cell.outcome==="diagnostic"){
      const doc=compileFreshCanonicalText(sourceFor(scope,cell.body),true,true).currentCompiled;
      expect(doc.diagnostics.some(d=>d.severity==="error"),cell.name).toBe(true);
      continue;
    }
    const {elements,options,prepared}=fixture(scope,cell.body);
    for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
      const points=payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.name.endsWith("Mark")?[[row.x,row.y]]:[]);
      expect(points,cell.name).toEqual(cell.outcome==="numeric"?[[13,9],[21,9],[41,9]]:[]);
      if(cell.outcome==="error")expect(payload.errors.length,cell.name).toBeGreaterThan(0);
      else expect(payload.errors,cell.name).toEqual([]);
    }
  }
});

it.each(["root","example"] as const)("#3353 %s distinct same-name lexical carry owners",async scope=>{
  const part=(namespace:string,x:number,y:number)=>[
    `namespace ${namespace} {`,`const Seed:point[]=[(${x},${y})]`,
    "for i in range(min:0,max:0,step:1) carry Held:point[]=Seed {",
    "for p in Held {","point Mark=from(source:p)","}","next Held=Seed","}","}"
  ];
  const {elements,options,prepared}=fixture(scope,[...part("A",13,21),...part("B",41,51)]);
  const loops=elements.filter(element=>element.type==="forGroup");
  const [outerA,innerA,outerB,innerB]=loops;
  expect(loops).toHaveLength(4);
  for(const [outer,inner] of [[outerA,innerA],[outerB,innerB]]){
    const owner=options.bindingVersions?.immutableForGroups?.get(outer!.id)?.geometryCollectionCarries?.[0];
    expect(owner?.collectionValueId).toBe(inner!.iterationSourceValueId);
  }
  expect(innerA!.iterationSourceValueId).not.toBe(innerB!.iterationSourceValueId);
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
    expect(payload.errors).toEqual([]);
    const points=payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.name.endsWith("Mark")?[[row.x,row.y]]:[]);
    expect(points).toEqual([[13,21],[41,51]]);
  }
});

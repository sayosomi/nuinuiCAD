// @vitest-environment node
import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {getParameterValue} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText,commitModelBridge,geometryDragSourceProofFor} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluatePreparedRust,prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {movePointElementByDeltaInElements,moveBezierHandleByDeltaInElements} from "../src/model/elementDragTransforms";
import {valueOperationArgumentLedger} from "../packages/nui-language/test-support/valueOperationArgumentLedger";
let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
 const path=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof path!=="string")throw Error("expected real Rust binary");
 rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:path});
},125_000);
afterAll(()=>rust?.dispose());
const prefix="nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 100, y: 0)\npoint C = coordinate(x: 50, y: 20)\nline Rail = segment(start: A, end: B)\n";
const curve="curve Target = bezier(start: A, end: B, startAngle: 0, startLength: 20, endAngle: 180, endLength: 30, intermediates: [knot(point: C, angle: 0, incoming: 10, outgoing: 20)])";
const pointCases=[
 ["point.coordinate","point Target = coordinate(x: 3, y: 4)",["x","y"]],
 ["point.offset","point Target = offset(from: A, dx: 3, dy: 4)",["dx","dy"]],
 ["point.polar","point Target = polar(from: A, angle: 30, distance: 10)",["angle","distance"]],
 ["point.between","point Target = between(start: A, end: B, distance: 30)",["distance"]],
 ["point.between","point Target = between(start: A, end: B, ratio: 0.3)",["ratio"]],
 ["point.tangentOffset","point Target = tangentOffset(line: Rail, base: A, angle: 90, distance: 10)",["angle","distance"]]
] as const;
const curveCases=[
 ["start",["startAngle","startLength"]],
 ["end",["endAngle","endLength"]],
 ["intermediateIncoming",["intermediate:{knot}:handleAngleDeg","intermediate:{knot}:incomingHandleLength"]],
 ["intermediateOutgoing",["intermediate:{knot}:handleAngleDeg","intermediate:{knot}:outgoingHandleLength"]]
] as const;
const earned=new Set<string>();
const exercise=async (role:string,statement:string,fields:readonly string[],handle?:typeof curveCases[number][0])=>{
 const consumer=handle?"point Follower = onLine(from: Target#start, ratio: 0.5)":"point Follower = offset(from: Target, dx: 2, dy: 3)";
 const source=prefix+statement+" // keep target\n"+consumer;
 const current=compileFreshCanonicalText(source,true,true);
 expect(current.diagnostics).toEqual([]);
 const elements=current.doc.document.elements;
 const target=elements.find(e=>e.name==="Target")!;
 expect(target).toBeDefined();
 const evaluate=async (doc:typeof current.doc)=>{
   const options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined});
   const prepared=prepareRustEvaluation(doc.document.elements,options);
   expect(prepared.rustEligible).toBe(true);
   const result=await evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
   expect(result.errors).toEqual([]);
   return result;
 };
 const before=await evaluate(current.doc);
 const id=target.type==="bezierCurve"?target.intermediatePoints[0]?.id:undefined;
 const keys=fields.map(field=>{
   const row=valueOperationArgumentLedger.find(r=>r.id===role+"/"+field);
   expect(row).toBeDefined();
   return row!.parameterKey.replace("{knot}",id??"");
 });
 expect(geometryDragSourceProofFor(current.doc,"root")(target,keys)).toBe(true);
 const moved=handle?moveBezierHandleByDeltaInElements(elements,target.id,{dx:7,dy:5,role:handle,intermediatePointId:id,baseEvaluation:before}):
 movePointElementByDeltaInElements(elements,target.id,{dx:7,dy:5,baseEvaluation:before,dragCompiledDocument:current.doc});
 expect(moved).not.toBeNull();
 const next=moved!.find(e=>e.id===target.id)!;
 for(const key of keys)expect(getParameterValue(next,key),key).not.toEqual(getParameterValue(target,key));
 const result=commitModelBridge(current,{...current.doc.document,elements:moved!});
 expect(result.status).toBe("committed");
 if(result.status!=="committed")throw Error(JSON.stringify(result));
 expect(result.value.sourceText.startsWith(prefix)).toBe(true);
 expect(result.value.sourceText).toContain("keep target");
 expect(result.value.sourceText).toContain(consumer);
 expect(result.splices.length).toBeGreaterThan(0);
 expect(result.value.diagnostics).toEqual([]);
 const evaluated=await evaluate(result.value.doc);
 expect(evaluated.computedGeometry.get(target.id)).not.toEqual(before.computedGeometry.get(target.id));
 const follower=elements.find(e=>e.name==="Follower")!;
 expect(evaluated.computedGeometry.get(follower.id)).not.toEqual(before.computedGeometry.get(follower.id));
 for(const item of elements.filter(e=>e.id!==target.id&&e.id!==follower.id))expect(evaluated.computedGeometry.get(item.id)).toEqual(before.computedGeometry.get(item.id));
 for(const field of fields)earned.add(role+"/"+field+"/"+(handle?"bezier-drag":"point-drag"));
};
it.each(pointCases)("#2949 actual Rust point drag and exact source patch %s",async(role,statement,fields)=>exercise(role,statement,fields));
it.each(curveCases)("#2949 actual Rust Bézier handle drag and exact source patch %s",async(handle,fields)=>exercise("curve.bezier",curve,fields,handle));
afterAll(()=>{
 const expected=valueOperationArgumentLedger.flatMap(row=>["point-drag","bezier-drag"].flatMap(op=>row.operations[op as "point-drag"|"bezier-drag"].evidence==="rust-"+op?[row.id+"/"+op]:[]));
 expect([...earned].sort()).toEqual(expected.sort());
});

it("#2949 tangent drag uses compiler-selected pre-rotation rail instead of its final drawing",async()=>{
 const source=prefix+"point Target = tangentOffset(line: Rail, base: A, angle: 90, distance: 10)\nmove Rail(from: (0, 0), to: (0, 0), angleDeg: 90)";
 const current=compileFreshCanonicalText(source,true,true);
 expect(current.diagnostics).toEqual([]);
 const elements=current.doc.document.elements;
 const target=elements.find(e=>e.name==="Target")!,rail=elements.find(e=>e.name==="Rail")!;
 const evaluate=async(doc:typeof current.doc)=>{
   const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
   expect(prepared.rustEligible).toBe(true);
   const result=await evaluatePreparedRust(prepared,input=>rust.evaluateInput(input));
   expect(result.errors).toEqual([]);return result;
 };
 const before=await evaluate(current.doc);
 expect(current.doc.geometryInputTargetsByElementId?.get(target.id)?.get("baseLineId")).toMatchObject({kind:"drawable",elementId:rail.id,stagePath:["base"]});
 expect(before.computedGeometry.get(target.id)).toMatchObject({kind:"point",y:10});
 const moved=movePointElementByDeltaInElements(elements,target.id,{dx:5,dy:0,baseEvaluation:before,dragCompiledDocument:current.doc});
 expect(moved).not.toBeNull();
 const next=moved!.find(e=>e.id===target.id)!;
 expect(getParameterValue(next,"tangentAngleDeg")).toBeCloseTo(63.43494882292201,8);
 const commit=commitModelBridge(current,{...current.doc.document,elements:moved!});
 if(commit.status!=="committed")throw Error(JSON.stringify(commit));
 const after=await evaluate(commit.value.doc);
 const point=after.computedGeometry.get(target.id);
 expect(point?.kind).toBe("point");
 if(point?.kind!=="point")throw Error("missing point");
 expect(point.x).toBeCloseTo(5,8);expect(point.y).toBeCloseTo(10,8);
 const forgedTarget={kind:"drawable" as const,elementId:rail.id,geometryType:"line" as const,stagePath:["$prefix:99999"]};
 const forgedMap=new Map(current.doc.geometryInputTargetsByElementId);
 forgedMap.set(target.id,new Map([["baseLineId",forgedTarget]]));
 const runtime=current.doc.moduleGeometryRuntime;
 const runtimeMap=new Map(runtime?.geometryInputTargetsByRuntimeElementId);
 runtimeMap.set(target.id,new Map([["baseLineId",forgedTarget]]));
 const forged={...current.doc,geometryInputTargetsByElementId:forgedMap,...(runtime?{moduleGeometryRuntime:{...runtime,geometryInputTargetsByRuntimeElementId:runtimeMap}}:{})};
 expect(movePointElementByDeltaInElements(elements,target.id,{dx:5,dy:0,baseEvaluation:before,dragCompiledDocument:forged})).toBeNull();
});

import { describe, expect, it, vi } from "vitest";
import type { EvaluationPayload } from "./evaluationPayload";
import { evaluationPayloadToResult } from "./evaluationPayload";
import { prepareRustEvaluation } from "./rustEvaluationRunner";
import {
  compareObservedRuntimeReplay, compareRuntimeReplay, decodeRuntimePublicationWithLegacyCardinality,
  inspectRuntimePublication, validateDecodedRuntimePublication, observeRuntimePublication, replayCurrentPreparedRuntime, runtimePublicationFields
} from "./runtimePublicationEvidence";
import { equalFinite, isRuntimePublicationData } from "./runtimePublicationEquality";
import { evaluateConditionExpressionWithTrace } from "../scalars/conditionEvaluationTrace";

const payload = (): EvaluationPayload => ({
  computedGeometry: [{ kind: "point", elementId: "p", name: "P", x: 0, y: 2 }],
  evaluatedElementIds: ["p"], effectiveVisibleElementIds: ["p"], effectiveEnabledElementIds: ["p"],
  evaluationLimitIndex: 1, errors: [], warnings: []
});
const point = () => prepareRustEvaluation([{ id: "p", name: "P", type: "freePoint", activity: "visible", x: 0, y: 2 }]);
const observe = (request: object, prepared = point(), raw = payload(), current = () => true) => {
  const result = observeRuntimePublication(request, prepared, raw, current);
  if (result.status !== "observed") throw Error(result.status);
  return result.observation;
};

describe("runtime publication evidence (consistency, not edit authority)", () => {
  it("covers the full typed wire and result field inventory, including scalar versions and modifier inspection", () => {
    expect(Object.keys(runtimePublicationFields)).toHaveLength(31);
    expect(runtimePublicationFields.generatedOccurrenceInputInspectionResult).toEqual({role:"inspection",collection:"scalar",validation:"specialized-decoder"});
    expect(runtimePublicationFields.calculationOnlyElementIds).toEqual({ role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive" });
    expect(runtimePublicationFields.computedScalarBindingVersions).toEqual({ role: "value", collection: "map", wireIdentity: "versionId", validation: "specialized-decoder" });
    expect(runtimePublicationFields.effectiveDrawingModifierResolutions.role).toBe("inspection");
    expect(runtimePublicationFields.labelPresentation.role).toBe("presentation");
    expect(inspectRuntimePublication(payload()).status).toBe("decoded");
  });

  it("admits only a bounded, structurally exact selected generated occurrence receipt",()=>{
    const selector={addresses:[{consumerTemplateId:"consumer",parameterKey:"startPoint",targetMemberIndex:0,targetTemplateId:"target"}]};
    const row={addressIndex:0,runtimeConsumerId:"consumer",consumerOccurrencePath:[],status:"resolved",
      generatedElementId:"generated",targetOccurrencePath:[{templateForGroupId:"loop",iterationIndex:1}]};
    const valid={selector,status:"complete",rows:[row]};
    expect(inspectRuntimePublication({...payload(),generatedOccurrenceInputInspectionResult:valid}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),generatedOccurrenceInputInspectionResult:{...valid,selector:{addresses:[{...selector.addresses[0]!,targetMemberIndex:1}]}}}).status).toBe("decoded");
    for(const invalid of [{...valid,rows:[row,row]},{...valid,status:"partial"},{...valid,rows:[{...row,addressIndex:1}]},
      {...valid,rows:[{...row,targetOccurrencePath:[]}]},{...valid,rows:[{...row,status:"unavailable"}]},
      {...valid,selector:{addresses:[{...selector.addresses[0]!,targetMemberIndex:-1}]}}]){
      expect(inspectRuntimePublication({...payload(),generatedOccurrenceInputInspectionResult:invalid}).status).toBe("malformed-publication");
    }
  });

  it("publishes only strict exact consumed kernel input evidence",()=>{
    const row={elementId:"p",kind:"polar" as const,angleDeg:450,distance:-10,origin:{x:0,y:0},originElementId:"o"};
    const raw={...payload(),consumedGeometryInputs:[row]};
    const decoded=inspectRuntimePublication(raw);
    expect(decoded.status).toBe("decoded");
    expect(evaluationPayloadToResult(raw).consumedGeometryInputs).toEqual(new Map([["p",row]]));
    expect(inspectRuntimePublication({...raw,consumedGeometryInputs:[row,row]})).toEqual({status:"duplicate-publication",field:"consumedGeometryInputs"});
    for(const invalid of [{...row,distance:Infinity},{...row,origin:{x:0,y:NaN}},{...row,elementId:"missing"},{...row,unproved:true}]) {
      expect(inspectRuntimePublication({...raw,consumedGeometryInputs:[invalid]}).status).toBe("malformed-publication");
    }
    expect(validateDecodedRuntimePublication({...evaluationPayloadToResult(raw),consumedGeometryInputs:new Map([["wrong",row]])})).toEqual({status:"malformed-publication",field:"consumedGeometryInputs"});
    const start=payload().computedGeometry[0] as Extract<EvaluationPayload["computedGeometry"][number],{kind:"point"}>;
    const line={kind:"line" as const,elementId:"p",name:"L",startPointId:null,endPointId:null,
      start,end:{...start,x:10},length:10,startAngleDeg:0,endAngleDeg:0,startTangentAngleDeg:0,endTangentAngleDeg:0};
    expect(inspectRuntimePublication({...raw,computedGeometry:[line]})).toEqual({status:"malformed-publication",field:"consumedGeometryInputs"});
  });

  it("validates all decoded collection domains and rejects non-wire data before projection",()=>{
    const result=evaluationPayloadToResult(payload());
    expect(validateDecodedRuntimePublication(result)).toEqual({status:"valid-decoded-publication"});
    const inherited=Object.create(payload());
    expect(inspectRuntimePublication(inherited)).toEqual({status:"malformed-publication"});
    const getter=vi.fn(()=>{throw Error("must not read inherited field");});
    const proto=Object.defineProperty(payload(),"errors",{get:getter,enumerable:true});
    expect(inspectRuntimePublication(Object.create(proto))).toEqual({status:"malformed-publication"});
    expect(getter).not.toHaveBeenCalled();
    const hidden=payload();Object.defineProperty(hidden,"warnings",{enumerable:false});
    expect(inspectRuntimePublication(hidden)).toEqual({status:"malformed-publication"});
    const metadata=Object.defineProperty({x:0},"hidden",{value:"not wire"});
    expect(isRuntimePublicationData(metadata)).toBe(false);

    for(const [field,policy] of Object.entries(runtimePublicationFields)){
      if(policy.collection==="scalar")continue;
      const malformed={...result,[field]:policy.collection==="ordered"?new Map():[]};
      expect(validateDecodedRuntimePublication(malformed)).toEqual({status:"malformed-publication",field});
    }
    const point=result.computedGeometry.get("p")!;
    expect(validateDecodedRuntimePublication({...result,computedGeometry:new Map([["p",{...point,untrusted:Symbol("x")} as never]])}))
      .toEqual({status:"malformed-publication",field:"computedGeometry"});
    const cyclic:Record<string,unknown>={};cyclic.self=cyclic;
    expect(isRuntimePublicationData(cyclic)).toBe(false);
    expect(isRuntimePublicationData({get bad(){throw Error("must not read");}})).toBe(false);
    expect(isRuntimePublicationData({fn:()=>0})).toBe(false);
    expect(isRuntimePublicationData(new class extends Map<string,unknown>{}())).toBe(false);
    const shared={x:0};expect(isRuntimePublicationData([shared,shared])).toBe(true);
  });

  it.each(["computedGeometry", "evaluatedElementIds", "effectiveVisibleElementIds", "effectiveEnabledElementIds"] as const)(
    "rejects duplicate %s before Map/Set may hide it", (field) => {
      const raw = payload(), rows = raw[field];
      Object.assign(raw, { [field]: [...rows, ...rows] });
      expect(inspectRuntimePublication(raw)).toEqual({ status: "duplicate-publication", field });
      expect(() => decodeRuntimePublicationWithLegacyCardinality(raw)).toThrow("Duplicate structured Pick publication");
    }
  );

  it("preserves calculation-only occurrence identity and rejects duplicate sparse IDs", () => {
    const raw: EvaluationPayload = { ...payload(), calculationOnlyElementIds: ["p"] };
    expect(inspectRuntimePublication(raw).status).toBe("decoded");
    const decoded = evaluationPayloadToResult(raw);
    expect(decoded.calculationOnlyElementIds).toEqual(new Set(["p"]));
    expect(validateDecodedRuntimePublication(decoded)).toEqual({status:"valid-decoded-publication"});
    expect(inspectRuntimePublication({ ...raw, calculationOnlyElementIds: ["p","p"] }))
      .toEqual({ status: "duplicate-publication", field: "calculationOnlyElementIds" });
  });

  it("requires lossless canonical wire wrappers for every ordinary map channel",()=>{
    const raw:EvaluationPayload={...payload(),
      transformationStageGeometry:[{key:"stage:p",geometry:payload().computedGeometry[0]!}],
      instanceBaseGeometry:[{instanceId:"i",geometry:payload().computedGeometry}],
      effectiveDrawingModifierStrokes:[{elementId:"p",stroke:{widthPx:2,style:"solid",color:{kind:"themeRole",role:"foreground"}}}],
      moduleParameterOccurrences:[{bindingKey:"binding:p",elementId:"p"}]
    };
    expect(inspectRuntimePublication(raw).status).toBe("decoded");
    for(const field of ["transformationStageGeometry","instanceBaseGeometry","effectiveDrawingModifierStrokes","moduleParameterOccurrences"] as const){
      const forged=structuredClone(raw);
      Object.assign(forged[field]![0]!,{forgedOwnerId:"other"});
      expect(inspectRuntimePublication(forged)).toEqual({status:"malformed-publication",field});
      expect(observeRuntimePublication({},point(),forged,()=>true)).toEqual({status:"malformed-publication",field});
    }
    const unordered={...payload(),computedGeometry:[...payload().computedGeometry,{kind:"point" as const,elementId:"q",name:"Q",x:1,y:4}],
      evaluatedElementIds:["p","q"],effectiveVisibleElementIds:["p","q"],effectiveEnabledElementIds:["p","q"]};
    const reversed={...unordered,computedGeometry:[...unordered.computedGeometry].reverse(),evaluatedElementIds:[...unordered.evaluatedElementIds].reverse()};
    const request={},a=observe(request,point(),unordered),b=observe(request,point(),reversed);
    expect(compareObservedRuntimeReplay(a,b)).toEqual({status:"repeatable"});
  });

  it("distinguishes specialized duplicate scalar rows from malformed rows",()=>{
    const binding={bindingId:"binding:x",evaluation:{status:"ok",type:{kind:"number"},value:{kind:"number",value:2}}} as const;
    const version={versionId:"decl:x",statementId:"decl:x",bindingId:"binding:x",status:"inactive-control"} as const;
    expect(inspectRuntimePublication({...payload(),computedScalarBindings:[binding]}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),computedScalarBindings:[binding,binding]}))
      .toEqual({status:"duplicate-publication",field:"computedScalarBindings"});
    expect(inspectRuntimePublication({...payload(),computedScalarBindingVersions:[version]}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),computedScalarBindingVersions:[version,version]}))
      .toEqual({status:"duplicate-publication",field:"computedScalarBindingVersions"});
    expect(inspectRuntimePublication({...payload(),computedScalarBindingVersions:[{...version,versionId:""}]}))
      .toEqual({status:"malformed-publication"});
  });

  it("preserves duplicate classification for specialized condition and modifier maps",()=>{
    const {trace}=evaluateConditionExpressionWithTrace({kind:"booleanLiteral",span:{start:0,end:1},value:true,type:{kind:"boolean"}},
      {lookupBinding:()=>({status:"ok",type:{kind:"boolean"},value:{kind:"boolean",value:true}})});
    const condition={elementId:"condition",trace};
    const modifier={elementId:"p",resolution:{
      visible:{value:true,winner:null},widthPx:{value:2,winner:null},lineType:{value:"solid",winner:null},
      color:{value:{kind:"themeRole",role:"foreground"},winner:null},fill:{value:null,winner:null},
      fillOpacity:{value:1,winner:null},background:{value:{kind:"none"},winner:null}
    }} as const;
    expect(inspectRuntimePublication({...payload(),conditionEvaluationTraces:[condition]}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),conditionEvaluationTraces:[condition,condition]}))
      .toEqual({status:"duplicate-publication",field:"conditionEvaluationTraces"});
    expect(inspectRuntimePublication({...payload(),effectiveDrawingModifierResolutions:[modifier]}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),effectiveDrawingModifierResolutions:[modifier,modifier]}))
      .toEqual({status:"duplicate-publication",field:"effectiveDrawingModifierResolutions"});
  });

  it("classifies missing or duplicate reached dependency branch evidence",()=>{
    const row={controllerId:"controller:scope",branch:"then"};
    expect(inspectRuntimePublication({...payload(),dependencyActivationSelections:[row]}).status).toBe("decoded");
    expect(inspectRuntimePublication({...payload(),dependencyActivationSelections:[row,row]}))
      .toEqual({status:"duplicate-publication",field:"dependencyActivationSelections"});
    expect(inspectRuntimePublication({...payload(),dependencyActivationSelections:[{...row,branch:""}]})).toEqual({status:"malformed-publication"});
    const a=evaluationPayloadToResult({...payload(),dependencyActivationSelections:[row]});
    const b=evaluationPayloadToResult({...payload(),dependencyActivationSelections:[{...row,branch:"else"}]});
    expect(compareRuntimeReplay(a,b)).toEqual({status:"replay-mismatch",fields:["dependencyActivationSelections"]});
  });

  it("rejects missing or empty keys on every decoded map, including instance and stage rows",()=>{
    const geometry=payload().computedGeometry[0];
    expect(inspectRuntimePublication({...payload(),instanceBaseGeometry:[{geometry:[]}]} as unknown as EvaluationPayload))
      .toEqual({status:"malformed-publication",field:"instanceBaseGeometry"});
    expect(inspectRuntimePublication({...payload(),transformationStageGeometry:[{geometry}]} as unknown as EvaluationPayload))
      .toEqual({status:"malformed-publication",field:"transformationStageGeometry"});
    expect(inspectRuntimePublication({...payload(),transformationStageGeometry:[{key:"",geometry}]}))
      .toEqual({status:"malformed-publication",field:"transformationStageGeometry"});
  });

  it("requires a well-shaped finite drawable and mandatory publication fields", () => {
    const raw = payload();
    const invalid = { ...raw.computedGeometry[0], x: Number.NaN } as EvaluationPayload["computedGeometry"][number];
    expect(inspectRuntimePublication({ ...raw, computedGeometry: [invalid] })).toEqual({
      status: "malformed-publication", field: "computedGeometry"
    });
    const missing = { kind: "point", elementId: "p", name: "P", y: 2 } as EvaluationPayload["computedGeometry"][number];
    expect(inspectRuntimePublication({ ...raw, computedGeometry: [missing] })).toEqual({
      status: "malformed-publication", field: "computedGeometry"
    });
    expect(inspectRuntimePublication({ ...raw, evaluationLimitIndex: -1 })).toEqual({
      status: "malformed-publication", field: "evaluationLimitIndex"
    });
    expect(inspectRuntimePublication({ ...raw, errors: undefined } as unknown as EvaluationPayload)).toEqual({
      status: "malformed-publication", field: "errors"
    });
  });

  it("compares ordered effects, keyed rows and exact finite coordinates without cross-kernel tolerance", () => {
    const a = payload(), b = { ...payload(), computedGeometry: [{ kind: "point" as const, elementId: "p", name: "P", x: 1e-12, y: 2 }] };
    expect(compareRuntimeReplay(evaluationPayloadToResult(a), evaluationPayloadToResult(b))).toEqual({
      status: "replay-mismatch", fields: ["computedGeometry"]
    });
    expect(equalFinite(-0, 0)).toBe(false);
    expect(equalFinite(new Map([["a", 1], ["b", 2]]), new Map([["b", 2], ["a", 1]]))).toBe(true);
    expect(equalFinite(["a", "b"], ["b", "a"])).toBe(false);
    expect(compareRuntimeReplay(evaluationPayloadToResult(a), { ...evaluationPayloadToResult(a), computedScalarBindingVersions: new Map() }))
      .toEqual({ status: "replay-mismatch", fields: ["computedScalarBindingVersions"] });
  });

  it("retains request, independently prepared input, raw and decoded snapshots; detects mutation and staleness", () => {
    const request = {}, originalPrepared = point(), raw = payload();
    let current = true;
    const initial = observe(request, originalPrepared, raw, () => current);
    const replay = observe(request, point(), payload());
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "repeatable" });
    expect(compareObservedRuntimeReplay(initial, initial)).toEqual({ status: "stale-request" });
    expect(compareObservedRuntimeReplay(initial, observe({}))).toEqual({ status: "stale-request" });
    originalPrepared.input.evaluationLimitIndex = 0;
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "input-mismatch" });
    delete originalPrepared.input.evaluationLimitIndex;
    raw.computedGeometry.push({ kind: "point", elementId: "q", name: "Q", x: 1, y: 2 });
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "malformed-publication" });
    raw.computedGeometry.pop();
    initial.result.computedGeometry.clear();
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "malformed-publication" });
    current = false;
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "stale-request" });
  });

  it("refuses holes introduced into observed raw or input arrays",()=>{
    const request={},raw=payload(),prepared=point(),original=observe(request,prepared,raw),replay=observe(request);
    delete raw.evaluatedElementIds[0];
    expect(compareObservedRuntimeReplay(original,replay)).toEqual({status:"malformed-publication"});
    raw.evaluatedElementIds[0]="p";
    delete prepared.input.elements[0];
    expect(compareObservedRuntimeReplay(original,replay)).toEqual({status:"input-mismatch"});
    expect(equalFinite(new Array(1),[undefined])).toBe(false);
  });

  it("preserves optional wire absence and rejects unknown publication fields",()=>{
    const request={},original=observe(request);
    const replay=observe(request,point(),{...payload(),computedScalarBindingVersions:[]});
    expect(compareObservedRuntimeReplay(original,replay)).toEqual({status:"replay-mismatch",fields:["computedScalarBindingVersions"]});
    const emptyGeometryValues=observe(request,point(),{...payload(),computedGeometryValues:[]});
    expect(compareObservedRuntimeReplay(original,emptyGeometryValues)).toEqual({status:"replay-mismatch",fields:["computedGeometryValues"]});
    expect(inspectRuntimePublication({...payload(),futureField:[] } as EvaluationPayload)).toEqual({status:"malformed-publication"});
  });

  it("does not treat two consistent forged native frames as authentic", () => {
    const request = {};
    const forged = () => ({ ...payload(), computedGeometry: [{ kind: "point" as const, elementId: "p", name: "P", x: 99, y: 2 }] });
    expect(compareObservedRuntimeReplay(observe(request), observe(request, point(), forged()))).toEqual({
      status: "replay-mismatch", fields: ["computedGeometry"]
    });
    // Consistency alone cannot prove the evaluator obeyed its input. The
    // return value deliberately offers no authorization or authenticity.
    expect(compareObservedRuntimeReplay(observe(request, point(), forged()), observe(request, point(), forged())))
      .toEqual({ status: "repeatable" });
  });

  it("reuses a current reconstructed input once and never evaluates stale or mismatched work", async () => {
    const a = point(), b = point(), evaluate = vi.fn(async () => evaluationPayloadToResult(payload()));
    expect((await replayCurrentPreparedRuntime(a, b, evaluate, () => true, equalFinite)).status).toBe("replayed");
    expect(evaluate).toHaveBeenCalledExactlyOnceWith(b);
    b.input.evaluationLimitIndex = 0;
    expect(await replayCurrentPreparedRuntime(a, b, evaluate, () => true, equalFinite)).toEqual({ status: "input-mismatch" });
    expect(await replayCurrentPreparedRuntime(a, point(), evaluate, () => false, equalFinite)).toEqual({ status: "stale-request" });
    expect(evaluate).toHaveBeenCalledTimes(1);
    let current = true;
    expect(await replayCurrentPreparedRuntime(a, point(), async () => {
      current = false; return evaluationPayloadToResult(payload());
    }, () => current, equalFinite)).toEqual({ status: "stale-request" });
  });
});

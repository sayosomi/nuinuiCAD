import { nativeEditSchedules, type NativeEditSchedule } from "./nativeEditSchedule";
import { cloneWithDestinationIdentity, materializeGeometryValue } from "./materializedEvaluator";
import { derivedPoint } from "../model/pointAnchorsRuntime";
import { geometryValueOccurrenceKey, type GeometryConstConversionSemanticCandidate } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { prepareRustEvaluation, type RustEvaluationTransport, type PreparedRustEvaluation } from "./rustEvaluationRunner";
import { buildOutputPlan } from "../output/outputCore";
import { verifyRuntimeScheduleCensus } from "./runtimeScheduleCensus";
import { retainedRuntimeLabelPresentation } from "./runtimeLabelPresentationRetention";
import { inspectRuntimePublication, runtimePublicationFields } from "./runtimePublicationEvidence";
import { nativeRuntimePublicationCensus, verifyStaticRuntimePublicationCensus, verifyUnconditionalRuntimePublicationSubset,verifyGeneratedRuntimePublicationMembership } from "./runtimePublicationCensus";
import { generatedOccurrenceTemplateIndex, runtimeBindingPublicationPlan } from "./runtimePublicationOwners";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { equalFinite } from "./runtimePublicationEquality";
import { EPSILON } from "./offsetPathMath";
import type { NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import { nativeScheduleTransitionMatches } from "./nativeScheduleTransition";
import { runtimeScalarDiagnostics } from "../scalars/runtimeScalarDiagnostics";
import type { ComputedGeometry, ComputedGeometryValue, EvaluationResult } from "./evaluationTypes";

type Shape = ComputedGeometry | ComputedGeometryValue;
type Point = { x: number; y: number };
const xy = (point: Point | null) => point && [point.x, point.y];

const segments = (items: readonly (
  { start: Point; end: Point; length: number } |
  { start: Point; control1: Point; control2: Point; end: Point; length?: number } |
  { start: Point; center: Point; end: Point; radius: number; sweepAngleDeg: number; startAngleDeg: number; length: number }
)[]) => items.map(item => [
  xy(item.start), xy(item.end),
  "control1" in item ? [xy(item.control1), xy(item.control2)] : null,
  "center" in item ? [xy(item.center), item.radius, item.startAngleDeg, item.sweepAngleDeg] : null,
  item.length ?? null
]);

// This compares the kernel's geometry representation, not samples or names.
// Source/selector identity has already been proved at the compiler boundary.
const shape = (value: Shape, crossRepresentation: boolean): unknown => {
  switch (value.kind) {
    case "point":
      return [value.kind, value.x, value.y];
    case "line":
      return [value.kind, xy(value.start), xy(value.end), value.length, value.startAngleDeg,
        value.endAngleDeg, value.startTangentAngleDeg, value.endTangentAngleDeg];
    case "arcLine":
      return [value.kind, xy(value.center), xy(value.start), xy(value.end), value.radius, value.sweepAngleDeg,
        value.length, value.startAngleDeg, value.endAngleDeg, value.startTangentAngleDeg, value.endTangentAngleDeg];
    case "bezierCurve":
      return [value.kind, segments(value.segments), value.length,
        !crossRepresentation && "startHandleLength" in value
          ? [value.startTangentAngleDeg, value.endTangentAngleDeg, value.startHandleAngleDeg, value.startHandleLength,
            value.endHandleAngleDeg, value.endHandleLength]
          : null];
    case "polyline":
    case "offsetLine":
    case "joinedPath":
      return [value.kind, value.closed, xy(value.start), xy(value.end), segments(value.segments),
        value.length, value.startTangentAngleDeg, value.endTangentAngleDeg,
        "extractionStations" in value ? value.extractionStations ?? null : null];
    default:
      return crossRepresentation ? undefined : value;
  }
};

const equivalent = (a: unknown, b: unknown): boolean => {
  if (typeof a === "number" || typeof b === "number") {
    return typeof a === "number" && typeof b === "number" && Number.isFinite(a) && Number.isFinite(b) &&
      (Object.is(a,b)||(a!==0&&b!==0&&Math.sign(a)===Math.sign(b)&&Math.abs(a-b)<=EPSILON));
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equivalent(v, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = Object.entries(a).filter(([, entry]) => entry !== undefined).sort(([x], [y]) => x.localeCompare(y));
    const right = Object.entries(b).filter(([, entry]) => entry !== undefined).sort(([x], [y]) => x.localeCompare(y));
    return equivalent(left, right);
  }
  return a === b;
};

const runtimeIssues = (
  document: LastGoodDslDocument, result: EvaluationResult, affected: ReadonlySet<number>,
  edit?: GeometryConstConversionSemanticCandidate["header"]
) => {
  const keys: string[] = [];
  const elementOwners = new Map([...document.statementMap.elementIdByStatementIndex].map(([index, id]) => [id, index]));
  const record = (owner: number | undefined, payload: unknown) => {
    const id = owner === undefined ? undefined : document.statementMap.statementIdByStatementIndex?.get(owner);
    if (owner === undefined || !id || affected.has(owner)) return false;
    keys.push(JSON.stringify([id, payload]));
    return true;
  };
  for (const issue of result.errors) {
    if (!record(elementOwners.get(issue.elementId), ["element", issue])) return null;
  }
  for (const warning of result.warnings) {
    if (!record(elementOwners.get(warning.elementId), ["warning", warning])) return null;
  }
  for (const issue of result.geometryValueErrors ?? []) {
    const owner = document.geometryValueProgram?.find(entry =>
      geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(issue.occurrence));
    if (!record(owner?.sourceStatementIndex, ["value", issue])) return null;
  }
  if ([...result.computedScalarBindings?.values() ?? []].some(value => value.status === "error")) {
    if (!document.bindingAnalysis) return null;
    const publication = {
      computedScalarBindings: result.computedScalarBindings,
      bindingAnalysis: document.bindingAnalysis, statements: document.statements, spans: document.spans,
      elementIdByStatementIndex: document.statementMap.elementIdByStatementIndex,
      propertySourcesByOccurrenceKey: document.propertyBindings ?? new Map(),
      occurrenceKeysByBindingId: document.occurrenceKeysByBindingId ?? new Map(),
      numericConsumerReferencesByBindingId: document.numericConsumerReferencesByBindingId,
      elements: document.document.elements,
      freshness: { isSourceDirty: false, isEvaluationStale: false }
    };
    const projected = runtimeScalarDiagnostics({ ...publication, bindingIssueDiagnostics: document.bindingIssueDiagnostics });
    const attributable = new Set(runtimeScalarDiagnostics(publication).map(diagnostic => diagnostic.bindingId));
    for (const [binding, value] of result.computedScalarBindings ?? []) {
      const owner = document.bindingAnalysis.catalog.bindingsById.get(binding)?.statementIndex;
      if (value.status === "error" && (owner === undefined || affected.has(owner) || !attributable.has(binding))) return null;
    }
    for (const diagnostic of projected) {
      const bindingOwner = document.bindingAnalysis.catalog.bindingsById.get(diagnostic.bindingId)?.statementIndex;
      const markedOwner = diagnostic.elementId ? elementOwners.get(diagnostic.elementId) : bindingOwner;
      const span = diagnostic.physicalSpan;
      if (span?.sourceRevision !== document.spans.sourceMap.sourceRevision || !span?.segments.length) return null;
      const mapped = span.segments.map(segment => {
        if (!edit || segment.to <= edit.from) return [segment.from, segment.to];
        if (segment.from < edit.to) return null;
        const delta = edit.newText.length - edit.expectedText.length;
        return [segment.from + delta, segment.to + delta];
      });
      if (mapped.some(segment => segment === null) || !record(markedOwner, ["scalar", diagnostic.bindingId,
        diagnostic.code, diagnostic.severity, diagnostic.propertyKey, diagnostic.presentation,
        diagnostic.runtimeContext, diagnostic.navigationTarget, mapped])) return null;
    }
  }
  return keys.sort();
};

const mapMatches = <K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>, compare: (a: V, b: V) => boolean) =>
  a.size === b.size && [...a].every(([key, value]) => b.has(key) && compare(value, b.get(key)!));

type ProofResult = { status: "proven" } | {
  status: "rejected";
  reason: "stale" | "rust-unavailable" | "runtime-proof-failed";
  changed?: true;
};

export type GeometryConstNativeSchedule = NativeEditSchedule;
export type GeometryConstNativeCustody = (input: PreparedRustEvaluation["input"], payload: Awaited<ReturnType<RustEvaluationTransport>>) => boolean;

export const proveGeometryConstConversion = async (
  plan: GeometryConstConversionSemanticCandidate,
  transport: RustEvaluationTransport,
  isCurrent: () => boolean,
  nativeCustody?: GeometryConstNativeCustody,
  nativeSchedule?: GeometryConstNativeSchedule
): Promise<ProofResult> => {
  const fail = { status: "rejected", reason: "runtime-proof-failed" } as const;
  const preparedFrames=new Map<LastGoodDslDocument,PreparedRustEvaluation>();
  const omittedBindings=new Map<LastGoodDslDocument,ReadonlySet<string>>();
  const unavailableCarries=new Map<LastGoodDslDocument,ReadonlyMap<string,unknown>>();
  const schedules=nativeEditSchedules(nativeSchedule);
  const verifiedSchedules=new Map<LastGoodDslDocument,NativeScheduleReceipt>();
  let scheduledProofUsed=false;
  const evaluate=async(document:LastGoodDslDocument):Promise<EvaluationResult|"rust-unavailable"|"runtime-proof-failed">=>{
    const prepared=prepareRustEvaluation(document.document.elements,buildEvaluationOptions({
      compiledDocument:document,evaluationLimitIndex:document.document.evaluationLimitIndex
    }));
    if(!prepared.rustEligible)return "rust-unavailable";
    preparedFrames.set(document,prepared);
    // Use the shared lossless native transport/census proof instead of
    // silently coalescing duplicate or incomplete runtime publications.
    const payload=await transport(prepared.input);
    const custody=isCurrent()&&nativeCustody?.(prepared.input,payload)===true;
    if(nativeSchedule&&!custody)return "runtime-proof-failed";
    const journal=custody?schedules.observe(prepared.input,payload):undefined;
    const decoded=inspectRuntimePublication(payload);
    if(decoded.status!=="decoded")return "runtime-proof-failed";
    const result=decoded.result;
    const diagnosticFrame=result.errors.length>0||!!result.geometryValueErrors?.length;
    const census=diagnosticFrame?{status:"unsupported-runtime-control" as const}:
      nativeRuntimePublicationCensus(document,prepared,result,undefined,custody,journal?.status==="complete"?journal:undefined);
    if(census.status==="static-census"&&census.census.nativeScheduleCoverage&&journal?.status==="complete")scheduledProofUsed=true;
    if(census.status==="static-census"&&journal?.status==="complete")verifiedSchedules.set(document,journal);
    if(census.status==="input-mismatch"||census.status==="ambiguous-compiler-publication")return "runtime-proof-failed";
    const inventoryMatches=census.status==="static-census"&&!result.errors.length&&!result.geometryValueErrors?.length
      ? verifyStaticRuntimePublicationCensus(census.census,result).status==="static-census-matches"
      : verifyUnconditionalRuntimePublicationSubset(document,prepared,result);
    if(census.status==="static-census"&&census.census.unavailableCarries?.size)
      unavailableCarries.set(document,census.census.unavailableCarries);
    if(census.status==="static-census"&&census.census.omittedBindings)omittedBindings.set(document,census.census.omittedBindings);
    if(!inventoryMatches||!generatedOccurrenceTemplateIndex(document,result)||
      !verifyGeneratedRuntimePublicationMembership(result))return "runtime-proof-failed";
    // Registered production conversion never reruns TypeScript geometry.
    // Exact native input/custody, independently derived compiler rosters and
    // the operation-specific transition are mandatory. A non-native parity
    // or raw transport caller cannot mint that evidence; retain the independent
    // reference witness only for those non-production callers.
    // Diagnostic-bearing frames retain the attributed diagnostic contract and
    // independently checked unconditional subset without a second evaluator.
    if(census.status==="unsupported-runtime-control"&&!diagnosticFrame){
      if(nativeSchedule||verifyRuntimeScheduleCensus(document,prepared,result).status!=="independent-schedule-matches")
        return "runtime-proof-failed";
    }
    return result;
  };
  if(!isCurrent())return {status:"rejected",reason:"stale"};
  let before:EvaluationResult|string,after:EvaluationResult|string;
  try{
    before=await evaluate(plan.before);
    if(!isCurrent())return {status:"rejected",reason:"stale"};
    if(typeof before==="string")return before==="rust-unavailable"?{status:"rejected",reason:"rust-unavailable"}:fail;
    after=await evaluate(plan.candidate);
    if(isCurrent()&&!schedules.current())return fail;
  }catch{return {status:"rejected",reason:isCurrent()?"rust-unavailable":"stale"};}
  if(!isCurrent())return {status:"rejected",reason:"stale"};
  if(typeof after==="string")return after==="rust-unavailable"?{status:"rejected",reason:"rust-unavailable"}:fail;
  if(scheduledProofUsed){
    const first=verifiedSchedules.get(plan.before),second=verifiedSchedules.get(plan.candidate);
    if(first&&second){
      if(!nativeScheduleTransitionMatches(plan,first,second,preparedFrames.get(plan.before)!.input,preparedFrames.get(plan.candidate)!.input))return fail;
    }else{
      // Registered native writes require complete, symmetric custody for any
      // dynamic schedule transition. A raw reference-test transport may
      // still ask for the independent TypeScript oracle.
      if(nativeSchedule||first&&verifyRuntimeScheduleCensus(plan.before,preparedFrames.get(plan.before)!,before).status!=="independent-schedule-matches"||
        second&&verifyRuntimeScheduleCensus(plan.candidate,preparedFrames.get(plan.candidate)!,after).status!=="independent-schedule-matches")return fail;
      scheduledProofUsed=false;
    }
  }
  // Omitted carry slots are compiler-proved sentinels, not executed scalar
  // errors. Retain their exact identities and values across the edit.
  if(!equalFinite(unavailableCarries.get(plan.before),unavailableCarries.get(plan.candidate)))return fail;
  const diagnosticResult=(doc:LastGoodDslDocument,result:EvaluationResult)=>{
    const absent=unavailableCarries.get(doc);
    return absent?{...result,computedScalarBindings:new Map([...result.computedScalarBindings??[]].filter(([id])=>!absent.has(id)))}:result;
  };
  const beforeIssues = runtimeIssues(plan.before, diagnosticResult(plan.before,before), plan.affectedStatementIndices, plan.header);
  const afterIssues = runtimeIssues(plan.candidate, diagnosticResult(plan.candidate,after), plan.affectedStatementIndices);
  if (!beforeIssues || !afterIssues || !equivalent(beforeIssues, afterIssues)) return fail;
  const beforeElements = new Map(before.computedGeometry);
  const afterElements = new Map(after.computedGeometry);
  const beforeValues = new Map(before.computedGeometryValues ?? []);
  const afterValues = new Map(after.computedGeometryValues ?? []);
  const finiteShape = (value: unknown): boolean =>
    Array.isArray(value) ? value.every(finiteShape) :
      value === null || value === undefined || typeof value === "string" || typeof value === "boolean" ||
      typeof value === "number" && Number.isFinite(value);
  const toConst = plan.direction === "to-const";
  const drawableIds = new Set(plan.pairs.map(pair => pair.drawableId));
  for (const { drawableId, valueKey: key } of plan.pairs) {
    const valueKey = key as Parameters<typeof beforeValues.get>[0];
    const drawable = (toConst ? beforeElements : afterElements).get(drawableId);
    const immutable = (toConst ? afterValues : beforeValues).get(valueKey)?.value;
    if (!drawable || !immutable || (toConst ? afterElements : beforeElements).has(drawableId) ||
      (toConst ? beforeValues : afterValues).has(valueKey)) return fail;
    const a = shape(drawable, true), b = shape(immutable, true);
    if (a === undefined || b === undefined) return fail;
    if (!equivalent(a, b)) return finiteShape(a) && finiteShape(b) ? { ...fail, changed: true } : fail;
    (toConst ? beforeElements : afterElements).delete(drawableId);
    (toConst ? afterValues : beforeValues).delete(valueKey);
  }
  let comparableShapeChanged = false;
  const immutableFrame=preparedFrames.get(toConst?plan.candidate:plan.before)!;
  const drawnResult=toConst?before:after;
  const immutableResult=toConst?after:before;
  const pairFor=(target:import("../types/geometry").GeometryInputTarget)=>{
    if(target.kind!=="geometryValue")return undefined;
    return plan.pairs.find(row=>row.valueKey===geometryValueOccurrenceKey(target.occurrence));
  };
  const convertedPointWitness=(pair:{drawableId:string},pointKey?:string)=>{
    const source=drawnResult.computedGeometry.get(pair.drawableId);
    if(!source)return null;
    if(!pointKey)return source.kind==="point"?source:null;
    const point=derivedPoint(source,pointKey);
    return point?{kind:"point" as const,elementId:source.elementId+":"+pointKey,
      name:source.name+"."+pointKey,x:point.x,y:point.y}:null;
  };
  const immutableElements=new Map(immutableFrame.input.elements.map(element=>[element.id,element]));
  const immutableTargets=new Map((immutableFrame.input.geometryInputTargets??[]).map(row=>[row.elementId,row.parameters]));
  const pointPublicationSlots=new Map<string,{slot:string;idField?:string}>([
    ["startPoint",{slot:"start",idField:"startPointId"}],
    ["endPoint",{slot:"end",idField:"endPointId"}],
    ["centerPoint",{slot:"center",idField:"centerPointId"}],
    ["originPoint",{slot:"origin"}],["anchor",{slot:"anchor"}]
  ]);
  const splitPointPublications=new Map<string,{slot:"start"|"end"; ownerId:string; ownerName:string; pointKey?:string; pair:{drawableId:string;valueKey:string}}[]>();
  for(const row of immutableFrame.input.geometryInputTargets??[]){
    const element=immutableElements.get(row.elementId);
    if(element?.type!=="splitLine")continue;
    const point=row.parameters.find(parameter=>parameter.parameterKey==="splitPoint")?.target;
    const base=row.parameters.find(parameter=>parameter.parameterKey==="baseLineId")?.target;
    if(!point||Array.isArray(point)||!("kind" in point)||point.kind!=="geometryValue"||
       !base||Array.isArray(base)||!("kind" in base)||base.kind!=="drawable")continue;
    const pair=pairFor(point);
    if(!pair)continue;
    for(const [owner,slot] of [[element.id,"start"],[base.elementId,"end"]] as const){
      const rows=splitPointPublications.get(owner)??[];
      rows.push({slot,ownerId:element.id,ownerName:element.name,pointKey:point.pointKey,pair});
      splitPointPublications.set(owner,rows);
    }
  }
  const retainedReaderRow=(old:Shape,next:Shape,active=new Set<string>()):boolean=>{
    if(equalFinite(old,next))return true;
    if(!("elementId" in old)||!("elementId" in next)||old.elementId!==next.elementId||old.name!==next.name)return false;
    const drawing=toConst?old:next,constant=toConst?next:old;
    if(active.has(drawing.elementId))return false;
    const readerPath=new Set(active).add(drawing.elementId);
    const a=structuredClone(drawing) as Record<string,unknown>,b=constant as unknown as Record<string,unknown>;
    const parameters=immutableTargets.get(drawing.elementId)??[];
    const lowered=immutableElements.get(drawing.elementId);
    const record=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
    const remapPoint=(p:unknown,q:unknown,keys:readonly string[])=>{
      const x=record(p),y=record(q);
      if(!x||!y||x.kind!=="point"||y.kind!=="point"||
        !keys.some(key=>y.elementId===drawing.elementId+":"+key&&y.name===drawing.name+"."+key))return false;
      if(!equalFinite({...x,elementId:y.elementId,name:y.name},y))return false;
      x.elementId=y.elementId;x.name=y.name;return true;
    };
    // Materialization is an exact value/identity projection, not a new
    // geometry calculation. Prove both source representations and each
    // destination, including chained from() readers. The existing drawable
    // shared-vertex identity is kept, never inferred from equal coordinates.
    if(lowered&&(lowered.type==="materializedPoint"||lowered.type==="materializedLine"||lowered.type==="materializedPath")){
      const target=parameters.find(row=>row.parameterKey==="source")?.target;
      if(target&&!Array.isArray(target)&&"kind" in target&&
         (target.kind==="drawable"||target.kind==="geometryValue")&&!target.pointKey){
        if(target.stagePath&&!(target.stagePath.length===1&&target.stagePath[0]==="final"))return false;
        if(target.kind==="drawable"){
          const left=drawnResult.computedGeometry.get(target.elementId),right=immutableResult.computedGeometry.get(target.elementId);
          if(!left||!right||!retainedReaderRow(toConst?left:right,toConst?right:left,readerPath))return false;
          return equalFinite(drawing,cloneWithDestinationIdentity(lowered,left))&&
            equalFinite(constant,cloneWithDestinationIdentity(lowered,right));
        }
        const pair=pairFor(target),source=pair&&drawnResult.computedGeometry.get(pair.drawableId);
        const value=immutableResult.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value;
        if(!source||!value)return false;
        const projectedDraw=cloneWithDestinationIdentity(lowered,source);
        const projectedValue=materializeGeometryValue(lowered,value);
        // The Rust generic materialized Bezier has no authored handle
        // parameters; its optional wire field may be explicitly null.
        const expectedValue=projectedValue.kind==="bezierCurve"?
          {...projectedValue,intermediateHandleParameters:null}:projectedValue;
        return equalFinite(drawing,projectedDraw)&&(equalFinite(constant,expectedValue)||equalFinite(constant,projectedValue));
      }
    }
    // Split is the one point input that also publishes a modified source
    // endpoint. Reconcile both exact output owners from its typed recipe,
    // retaining every other field of both rows.
    for(const split of splitPointPublications.get(drawing.elementId)??[]){
      const source=convertedPointWitness(split.pair,split.pointKey);
      const oldPoint=record(a[split.slot]),newPoint=record(b[split.slot]);
      const field=split.slot+"PointId";
      if(!source||!oldPoint||!newPoint)continue;
      if(equalFinite(oldPoint,newPoint)&&equalFinite(a[field],b[field]))continue;
      if(!equalFinite(oldPoint,source)||a[field]!==split.pair.drawableId||b[field]!==null||
         newPoint.elementId!==split.ownerId+":splitPoint"||newPoint.name!==split.ownerName+".splitPoint"||
         !equalFinite({...oldPoint,elementId:newPoint.elementId,name:newPoint.name},newPoint))return false;
      a[split.slot]=newPoint;a[field]=null;
    }
    // Polyline points are lowered directly on the compiler-owned element.
    // Match the exact indexed occurrence, including the closing edge.
    if(lowered?.type==="polyline"&&drawing.kind==="polyline"&&constant.kind==="polyline"){
      const left=a.segments as unknown[],right=b.segments as unknown[];
      for(const [index,anchor] of lowered.points.entries()){
        const typed=parameters.find(row=>row.parameterKey===`points:${index}`)?.target;
        const value=anchor.mode==="geometryValue"?anchor:
          typed&&!Array.isArray(typed)&&"kind" in typed&&typed.kind==="geometryValue"?typed:undefined;
        if(!value)continue;
        const pair=plan.pairs.find(row=>row.valueKey===geometryValueOccurrenceKey(value.occurrence));
        if(!pair)continue;
        const source=convertedPointWitness(pair,value.pointKey);
        const key="point"+(index+1);
        const change=(x:Record<string,unknown>,y:Record<string,unknown>,slot:string)=>
          !!source&&equalFinite(x[slot],source)&&remapPoint(x[slot],y[slot],[key]);
        for(const [segment,slot] of [[index,"start"],[index-1<0?left.length-1:index-1,"end"]] as const){
          if(slot==="end"&&index===0&&!lowered.closed||segment>=left.length)continue;
          const x=record(left[segment]),y=record(right[segment]);
          if(!x||!y||!change(x,y,slot))return false;
        }
        if(index===0&&!change(a,b,"start"))return false;
        if(index===lowered.points.length-1&&!lowered.closed&&!change(a,b,"end"))return false;
        if(index===0&&lowered.closed&&!change(a,b,"end"))return false;
      }
    }
    // A path collection forwards the endpoint identities of its ordered
    // source segments. If a retained source was itself a reader of the
    // converted point, its exact slot identity may change downstream too.
    // Prove that source row first and reconcile only its matching segment
    // and orientation; equal coordinates alone are never identity evidence.
    if(lowered?.type==="joinedPath"&&drawing.kind==="joinedPath"&&constant.kind==="joinedPath"){
      const typed=parameters.find(row=>row.parameterKey==="pathIds")?.target;
      const paths=Array.isArray(typed)?typed:lowered.pathIds.map(elementId=>({kind:"drawable" as const,elementId}));
      const left=a.segments as unknown[],right=b.segments as unknown[];
      const pointAt=(shape:Shape,index:number,slot:string)=>{
        const row="segments" in shape?record(shape.segments[index]):record(shape);
        return row?.[slot];
      };
      const forwarded=(oldPoint:unknown,newPoint:unknown,beforePoint:unknown,afterPoint:unknown)=>{
        if(equalFinite(oldPoint,newPoint))return true;
        const x=record(oldPoint),y=record(newPoint);
        if(!x||!y||!equalFinite(x,beforePoint)||!equalFinite(y,afterPoint)||
           !equalFinite({...x,elementId:y.elementId,name:y.name},y))return false;
        x.elementId=y.elementId;x.name=y.name;return true;
      };
      let at=0;
      for(const target of paths){
        const converted=target.kind==="geometryValue"?pairFor(target):undefined;
        const source=converted?drawnResult.computedGeometry.get(converted.drawableId):
          target.kind==="drawable"?drawnResult.computedGeometry.get(target.elementId):
          target.kind==="geometryValue"?drawnResult.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value:undefined;
        if(!source)return false;
        const count="segments" in source?source.segments.length:1;
        if(target.kind==="drawable"){
          const retained=immutableResult.computedGeometry.get(target.elementId);
          if(!retained)return false;
          if(!equalFinite(source,retained)){
            if("stagePath" in target&&target.stagePath&&!(target.stagePath.length===1&&target.stagePath[0]==="final"))return false;
            if(!retainedReaderRow(toConst?source:retained,toConst?retained:source,readerPath))return false;
            const orient=(reverse:boolean)=>{
              const rows=structuredClone(left.slice(at,at+count));
              const head=structuredClone(a.start),tail=structuredClone(a.end);
              const historicSlot=(slot:string)=>!reverse||slot==="center"?slot:slot==="start"?"end":"start";
              const forward=(x:unknown,y:unknown,index:number,slot:string)=>forwarded(x,y,
                pointAt(source,index,historicSlot(slot)),pointAt(retained,index,historicSlot(slot)));
              for(let local=0;local<count;local++){
                const x=record(rows[local]),y=record(right[at+local]);
                if(!x||!y)return null;
                const index=reverse?count-local-1:local;
                for(const slot of ["start","end","center"])if(x[slot]!==undefined&&!forward(x[slot],y[slot],index,slot))return null;
              }
              if(at===0&&!forward(head,b.start,reverse?count-1:0,"start"))return null;
              if(at+count===left.length&&!forward(tail,b.end,reverse?0:count-1,"end"))return null;
              return {rows,head,tail};
            };
            const oriented=orient(false)??orient(true);
            if(!oriented)return false;
            left.splice(at,count,...oriented.rows);
            if(at===0)a.start=oriented.head;
            if(at+count===left.length)a.end=oriented.tail;
          }
        }
        at+=count;
      }
      if(at!==left.length||at!==right.length)return false;
    }
    for(const {parameterKey,target} of parameters){
      if(Array.isArray(target)){
        if(parameterKey!=="pathIds"&&parameterKey!=="baseLineIds")continue;
        const converted=target.map(pairFor);
        if(!converted.some(Boolean))continue;
        if(!Array.isArray(a[parameterKey])||!Array.isArray(b[parameterKey]))return false;
        const removed=new Set(converted.flatMap(pair=>pair?[pair.drawableId]:[]));
        a[parameterKey]=(a[parameterKey] as unknown[]).filter(id=>typeof id!=="string"||!removed.has(id));
        if(parameterKey!=="pathIds"||drawing.kind!=="joinedPath"||constant.kind!=="joinedPath")continue;
        // Join flattens sources in authored order; reversal changes order
        // within a source, not its segment range. Only the converted source
        // range can receive materialized endpoint identities.
        const left=a.segments as unknown[],right=b.segments as unknown[];
        if(!Array.isArray(left)||!Array.isArray(right))return false;
        let at=0;
        for(let i=0;i<target.length;i++){
          const input=target[i]!,pair=converted[i];
          const source=pair?drawnResult.computedGeometry.get(pair.drawableId):
            input.kind==="drawable"?drawnResult.computedGeometry.get(input.elementId):
            input.kind==="geometryValue"?drawnResult.computedGeometryValues?.get(geometryValueOccurrenceKey(input.occurrence))?.value:undefined;
          if(!source)return false;
          const count="segments" in source?source.segments.length:1;
          if(pair){
            const primitive=source.kind==="line"||source.kind==="arcLine";
            const orient=(reversed:boolean)=>{
              const rows=structuredClone(left.slice(at,at+count));
              const head=structuredClone(a.start),tail=structuredClone(a.end);
              const sourceSlot=(slot:string)=>!reversed||slot==="center"?slot:slot==="start"?"end":"start";
              for(let local=0;local<count;local++){
                const x=record(rows[local]),y=record(right[at+local]);if(!x||!y)return null;
                const sourceIndex=reversed?count-local-1:local;
                for(const slot of ["start","end","center"]){
                  const key=primitive?sourceSlot(slot):"segment"+sourceIndex+":"+sourceSlot(slot);
                  if(x[slot]!==undefined&&!equalFinite(x[slot],y[slot])&&!remapPoint(x[slot],y[slot],[key]))return null;
                }
              }
              if(at===0&&!equalFinite(head,b.start)&&!remapPoint(head,b.start,[sourceSlot("start")]))return null;
              if(at+count===left.length&&!equalFinite(tail,b.end)&&!remapPoint(tail,b.end,[sourceSlot("end")]))return null;
              return {rows,head,tail};
            };
            const oriented=orient(false)??orient(true);
            if(!oriented)return false;
            left.splice(at,count,...oriented.rows);
            if(at===0)a.start=oriented.head;
            if(at+count===left.length)a.end=oriented.tail;
          }
          at+=count;
        }
        if(at!==left.length||at!==right.length)return false;
        continue;
      }
      if(!("kind" in target)||target.kind!=="geometryValue")continue;
      const converted=pairFor(target);
      if(!converted)continue;
      const source=drawnResult.computedGeometry.get(converted.drawableId);
      if(!source)return false;
      // Source roles use a record ordinal before materialization; runtime
      // point inputs use the exact stable knot ID. Join either proven
      // representation to the compiled slot, never a similar point/name.
      const knots=lowered?.type==="bezierCurve"?lowered.intermediatePoints.flatMap((point,index)=>
        parameterKey===`intermediate:${point.id}:point`||parameterKey===`intermediates:${index}:point`?
          [{id:point.id,index}]:[]):[];
      if(knots.length>1)return false;
      if(knots.length===1&&drawing.kind==="bezierCurve"&&constant.kind==="bezierCurve"){
        const {id,index}=knots[0]!;
        if(!id||drawing.intermediateSlotIds[index]!==id||constant.intermediateSlotIds[index]!==id)return false;
        const key="intermediate:"+id;
        const point=convertedPointWitness(converted,target.pointKey);
        if(!point)return false;
        const left=a.segments as unknown[],right=b.segments as unknown[];
        for(const [segment,slot] of [[index,"end"],[index+1,"start"]] as const){
          const x=record(left[segment]),y=record(right[segment]),field=slot+"PointId";
          if(!x||!y||x[field]!==converted.drawableId||y[field]!==drawing.elementId+":"+key||
            !equalFinite(x[slot],point)||!remapPoint(x[slot],y[slot],[key]))return false;
          x[field]=y[field];
        }
        a.intermediatePointIds=(a.intermediatePointIds as unknown[]).filter(id=>id!==converted.drawableId);
        continue;
      }
      const publication=pointPublicationSlots.get(parameterKey);
      if(!publication)continue;
      const pair=converted;
      const {slot,idField}=publication;
      if(idField&&(a[idField]!==pair.drawableId||b[idField]!==null))continue;
      const pointWitness=convertedPointWitness(pair,target.pointKey);
      if(!pointWitness)return false;
      const proofOldPoint=(point:unknown)=>equalFinite(point,pointWitness);
      if(idField&&drawing.kind==="bezierCurve"&&constant.kind==="bezierCurve"&&(slot==="start"||slot==="end")){
        const segments=a.segments as unknown[],others=b.segments as unknown[];
        const index=slot==="start"?0:segments.length-1;
        const x=record(segments[index]),y=record(others[index]);
        if(!x||!y||x[idField]!==pair.drawableId||y[idField]!==drawing.elementId+":"+slot||
          !proofOldPoint(x[slot])||!remapPoint(x[slot],y[slot],[slot]))return false;
        x[idField]=y[idField];a[idField]=null;
      }else {
        const oldPoint=record(a[slot]),nextPoint=record(b[slot]);
        const alreadyLocal=oldPoint&&nextPoint&&equalFinite(oldPoint,nextPoint)&&
          nextPoint.elementId===drawing.elementId+":"+slot&&
          equalFinite(nextPoint.x,pointWitness.x)&&equalFinite(nextPoint.y,pointWitness.y);
        if(!alreadyLocal&&!(proofOldPoint(a[slot])&&remapPoint(a[slot],b[slot],[slot])))return false;
        if(idField)a[idField]=null;
      }
    }
    return equalFinite(a,b);
  };
  const compareShape = (x: Shape, y: Shape) => {
    const left = shape(x, false), right = shape(y, false);
    // Runtime owner paths cross saved documents and nested instances; a root
    // statement index is not an identity. Only the exact typed input pair
    // and its recursively proved projection may reconcile a changed row.
    const equal = retainedReaderRow(x,y);
    const supported = (value: Shape) => shape(value, true) !== undefined;
    if (!equal && !equalFinite(left,right) && supported(x) && supported(y) && finiteShape(left) && finiteShape(right)) comparableShapeChanged = true;
    return equal;
  };
  if (!mapMatches(beforeElements, afterElements, (x,y)=>compareShape(x,y)) ||
    !mapMatches(beforeValues, afterValues, (x, y) => compareShape(x.value,y.value))) {
    return comparableShapeChanged ? { ...fail, changed: true } : fail;
  }
  const visible = (result: EvaluationResult) => new Set([...(result.effectiveVisibleElementIds ?? [])].filter(id => !drawableIds.has(id)));
  const enabled = (result: EvaluationResult) => new Set([...(result.effectiveEnabledElementIds ?? [])].filter(id => !drawableIds.has(id)));
  const scalarSuccesses = (result: EvaluationResult) => new Map(
    [...result.computedScalarBindings ?? []].filter(([, value]) => value.status === "ok")
  );
  const scalarBefore=scalarSuccesses(before),scalarAfter=scalarSuccesses(after);
  if(scheduledProofUsed){
    const old=preparedFrames.get(plan.before)!,next=preparedFrames.get(plan.candidate)!;
    if(!!old.input.bindingVersions!==!!next.input.bindingVersions){
      const generic=old.input.bindingVersions?next:old,ordered=old.input.bindingVersions?old:next;
      const genericValues=old.input.bindingVersions?scalarAfter:scalarBefore;
      const orderedResult=old.input.bindingVersions?before:after;
      for(const row of generic.input.scalarProgram?.statements??[]){
        if(row.iterationOwnerBindingId||row.scopeId==="root"||!genericValues.has(row.bindingId))continue;
        const matches=ordered.input.bindingVersions?.versions.filter(version=>version.bindingId===row.bindingId)??[];
        if(matches.length!==1)return fail;
        const version=matches[0]!,control=version.control as {kind?:string;scopeId?:string}|undefined;
        if(control?.kind!=="conditionalBranch"||control.scopeId!==row.scopeId||
          !equalFinite(version.declaredType,row.declaration.declaredType)||!equalFinite(version.initializer,row.declaration.initializer)||
          typeof version.versionId!=="string")return fail;
        const observed=orderedResult.computedScalarBindingVersions?.get(version.versionId);
        if(!observed||observed.status==="executed"&&!equalFinite(observed.evaluation,genericValues.get(row.bindingId))||
          observed.status!=="executed"&&observed.status!=="inactive-control")return fail;
        // A conditional local is not a root binding. Generic evaluation's
        // eager cache publishes it while ordered finalization retires it.
        // Both representations have just been proved from compiler scope
        // and the reached branch, so compare only the persistent root slots.
        genericValues.delete(row.bindingId);
      }
    }
  }
  if (!equivalent([...visible(before)].sort(), [...visible(after)].sort()) ||
    !equivalent([...enabled(before)].sort(), [...enabled(after)].sort())) return fail;
  let comparableScalarChanged = false;
  if (!mapMatches(scalarBefore, scalarAfter, (left, right) => {
    const equal = equalFinite(left,right);
    if (!equal && left.status === "ok" && right.status === "ok" && left.value.kind === right.value.kind &&
        equivalent(left.type, right.type)) {
      const a = left.value, b = right.value;
      if ((a.kind === "number" && b.kind === "number" && Number.isFinite(a.value) && Number.isFinite(b.value) ||
          a.kind === "string" && b.kind === "string" || a.kind === "boolean" && b.kind === "boolean") &&
          !equalFinite(a,b)) comparableScalarChanged = true;
    }
    return equal;
  })) return comparableScalarChanged ? { ...fail, changed: true } : fail;
  // Only the converted declaration's drawable rows may disappear/reappear.
  // All other published channels need explicit ownership and retention, not
  // merely a match of the final geometry roster.
  const withoutConverted=<V>(rows:ReadonlyMap<string,V>|undefined)=>new Map([...rows??[]].filter(([id])=>!drawableIds.has(id)));
  const withoutDrawableIds=(ids:ReadonlySet<string>|undefined)=>new Set([...ids??[]].filter(id=>!drawableIds.has(id)));
  const geometryRows=(old:ReadonlyMap<string,ComputedGeometry>|undefined,next:ReadonlyMap<string,ComputedGeometry>|undefined,removeConverted=false)=>
    mapMatches(removeConverted?withoutConverted(old):old??new Map(),removeConverted?withoutConverted(next):next??new Map(),
      (x,y)=>compareShape(x,y));
  const instanceRows=(old:EvaluationResult["instanceBaseGeometry"],next:EvaluationResult["instanceBaseGeometry"])=>
    mapMatches<string,readonly ComputedGeometry[]>(old??new Map(),next??new Map(),(x,y)=>{
      const prior=new Map(x.map(row=>[row.elementId,row])),later=new Map(y.map(row=>[row.elementId,row]));
      return prior.size===x.length&&later.size===y.length&&geometryRows(prior,later,true)&&
        equalFinite(x.filter(row=>!drawableIds.has(row.elementId)).map(row=>row.elementId),
          y.filter(row=>!drawableIds.has(row.elementId)).map(row=>row.elementId));
    });
  const exact=(key:keyof EvaluationResult)=>equalFinite(before[key],after[key]);
  const expectedLimit=(document:LastGoodDslDocument)=>document.document.evaluationLimitIndex??document.document.elements.length;
  // A pure geometry const activates the existing versioned scalar schedule.
  // Legacy scalar execution publishes values but no history. A mode switch
  // may add/remove only the actual compiler-owned version rows, with values
  // and errors still checked via the retained scalar/diagnostic proof above.
  const versionRowsMatchLinearProgram=(document:LastGoodDslDocument,prepared:PreparedRustEvaluation,result:EvaluationResult)=>{
    const rows=result.computedScalarBindingVersions??new Map<string,NonNullable<EvaluationResult["computedScalarBindingVersions"]> extends ReadonlyMap<string,infer V>?V:never>();
    const omitted=omittedBindings.get(document);
    const program=prepared.input.bindingVersions?.versions.filter(version=>
      typeof version.bindingId!=="string"||!omitted?.has(version.bindingId));
    if(!program)return rows.size===0;
    if(rows.size!==program.length)return false;
    const ids=new Set(program.map(version=>version.versionId));
    return ids.size===program.length&&program.every(version=>{
      if(typeof version.bindingId!=="string"||typeof version.versionId!=="string")return false;
      const canonical=document.bindingVersions?.versionsById.get(version.versionId);
      const owner=runtimeBindingPublicationPlan(document,prepared,version.bindingId),row=rows.get(version.versionId);
      const binding=result.computedScalarBindings?.get(version.bindingId);
      return !!canonical&&!!owner&&owner.linear&&owner.declarationId===version.versionId&&!!row&&
        row.versionId===version.versionId&&row.statementId===version.versionId&&row.bindingId===version.bindingId&&
        row.status===(canonical.initialState.kind==="poisoned"?"poisoned":"executed")&&
        !!binding&&equalFinite(row.evaluation,binding);
    });
  };
  const versionsRetained=()=>{
    const old=preparedFrames.get(plan.before)!,next=preparedFrames.get(plan.candidate)!;
    const a=before.computedScalarBindingVersions??new Map(),b=after.computedScalarBindingVersions??new Map();
    const oldProgram=old.input.bindingVersions?.versions,newProgram=next.input.bindingVersions?.versions;
    const linear=(document:LastGoodDslDocument,prepared:PreparedRustEvaluation)=>
      (prepared.input.bindingVersions?.versions??[]).every(version=>typeof version.versionId==="string"&&
        document.bindingVersions?.versionsById.get(version.versionId)?.control.kind==="linear");
    if(!!oldProgram===!!newProgram){
      if(!equalFinite(a,b))return false;
      // Dynamic existing schedules are retained exactly; the independent
      // static linear program can additionally prove its entire version roster.
      return (!linear(plan.before,old)||versionRowsMatchLinearProgram(plan.before,old,before))&&
        (!linear(plan.candidate,next)||versionRowsMatchLinearProgram(plan.candidate,next,after));
    }
    // With two independently admitted native schedules, the local mode
    // transition is checked by compiler binding identity and actual per-frame
    // values above (root retained scalar results are checked separately).
    if(scheduledProofUsed)return true;
    return versionRowsMatchLinearProgram(plan.before,old,before)&&versionRowsMatchLinearProgram(plan.candidate,next,after);
  };
  const previewsRetained=()=>{
    const old=drawnResult.mirrorCopyPreviews??new Map(),next=immutableResult.mirrorCopyPreviews??new Map();
    // Group array order follows the exact canonical base-line input array.
    if(old.size!==next.size)return false;
      for(const [id,draw] of old){
        const constant=next.get(id);
        if(!constant)return false;
        if(equalFinite(draw,constant))continue;
        const input=immutableTargets.get(id)?.find(row=>row.parameterKey==="baseLineIds")?.target;
        if(!Array.isArray(input)||input.length!==draw.groups.length||input.length!==constant.groups.length)return false;
        for(const [index,target] of input.entries()){
          const a=draw.groups[index]!,b=constant.groups[index]!,pair=pairFor(target);
          if(!pair){if(!equalFinite(a,b))return false;continue;}
          if(a.sourceElementId!==pair.drawableId||b.sourceElementId!=null||
             !equalFinite({...a,sourceElementId:b.sourceElementId},b))return false;
        }
      }
    return true;
  };
  const channels = {
    labelPresentation:()=>retainedRuntimeLabelPresentation(before,after),
    computedGeometry:()=>true, // cross-representation and retained shapes already proved
    computedGeometryValues:()=>true,
    computedScalarBindings:()=>true, // success values and projected diagnostic identity already proved
    errors:()=>true,
    warnings:()=>true,
    geometryValueErrors:()=>true,
    mirrorCopyPreviews:previewsRetained,
    transformationStageGeometry:()=>geometryRows(before.transformationStageGeometry,after.transformationStageGeometry),
    preMutationGeometry:()=>geometryRows(before.preMutationGeometry,after.preMutationGeometry,true),
    consumedGeometryInputs:()=>mapMatches(withoutConverted(drawnResult.consumedGeometryInputs),
      withoutConverted(immutableResult.consumedGeometryInputs),(drawn,immutable)=>{
        if(equalFinite(drawn,immutable))return true;
        // A converted anchor is consumed as an immutable point rather than a
        // drawable identity. Join the exact typed fromPoint slot to the
        // proven conversion pair; all numeric inputs and coordinates stay exact.
        const target=immutableTargets.get(drawn.elementId)?.find(row=>row.parameterKey==="fromPoint")?.target;
        if(!target||Array.isArray(target)||!("kind" in target)||target.kind!=="geometryValue")return false;
        const pair=pairFor(target),point=pair&&convertedPointWitness(pair,target.pointKey);
        if(!point||drawn.originElementId!==point.elementId||immutable.originElementId!==undefined)return false;
        const {originElementId:removed,...retained}=drawn;
        return removed===point.elementId&&equalFinite(retained,immutable);
      }),
    instanceBaseGeometry:()=>instanceRows(before.instanceBaseGeometry,after.instanceBaseGeometry),
    geometryMutationExecutions:()=>exact("geometryMutationExecutions"),
    evaluatedElementIds:()=>equalFinite(withoutDrawableIds(before.evaluatedElementIds),withoutDrawableIds(after.evaluatedElementIds)),
    evaluationLimitIndex:()=>before.evaluationLimitIndex===expectedLimit(plan.before)&&after.evaluationLimitIndex===expectedLimit(plan.candidate),
    effectiveVisibleElementIds:()=>true, // exact retained membership proved above
    calculationOnlyElementIds:()=>equalFinite(withoutDrawableIds(before.calculationOnlyElementIds),withoutDrawableIds(after.calculationOnlyElementIds)),
    effectiveEnabledElementIds:()=>true,
    effectiveDrawingModifierStrokes:()=>equalFinite(withoutConverted(before.effectiveDrawingModifierStrokes),withoutConverted(after.effectiveDrawingModifierStrokes)),
    effectiveDrawingModifierResolutions:()=>equalFinite(withoutConverted(effectiveDrawingModifierResolutionsFromResult(before)),withoutConverted(effectiveDrawingModifierResolutionsFromResult(after))),
    conditionInactiveElementIds:()=>equalFinite(withoutDrawableIds(before.conditionInactiveElementIds),withoutDrawableIds(after.conditionInactiveElementIds)),
    conditionEvaluationTraces:()=>exact("conditionEvaluationTraces"),
    dependencyActivationSelections:()=>exact("dependencyActivationSelections"),
    forGroupGeneratedRows:()=>exact("forGroupGeneratedRows"),
    moduleParameterOccurrences:()=>exact("moduleParameterOccurrences"),
    inspectionResult:()=>exact("inspectionResult"),
    localLoopInspectionResult:()=>exact("localLoopInspectionResult"),
    generatedLegacyRangeInspectionResult:()=>exact("generatedLegacyRangeInspectionResult"),
    generatedOccurrenceInputInspectionResult:()=>exact("generatedOccurrenceInputInspectionResult"),
    moduleLoopInspectionBatchResult:()=>exact("moduleLoopInspectionBatchResult"),
    computedScalarBindingVersions:versionsRetained
  } satisfies Record<keyof typeof runtimePublicationFields,()=>boolean>;
  if(Object.values(channels).some(retained=>!retained()))return comparableShapeChanged?{...fail,changed:true}:fail;
  // Explicit Group/Layout selection has already been proved by the compiler.
  // A changed drawing/constant may not move or restyle any formal paint.
  // Reuse these exact formal-purpose native frames rather than reevaluating
  // each output or inferring a print layout from Canvas visibility.
  const outputs=(document:LastGoodDslDocument,evaluation:EvaluationResult)=>
    [...document.document.svgOutputs,...document.document.printOutputs].map(output=>buildOutputPlan({compiledDocument:document,output,evaluation}));
  try{
    if(!equalFinite(outputs(plan.before,before),outputs(plan.candidate,after)))return fail;
  }catch{return fail;}
  return { status: "proven" };
};

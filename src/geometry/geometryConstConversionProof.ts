import { geometryValueOccurrenceKey, sourceOwnerForRuntimeElementId, type GeometryConstConversionSemanticCandidate } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { prepareRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";
import { buildOutputPlan } from "../output/outputCore";
import { inspectRuntimePublication } from "./runtimePublicationEvidence";
import { staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "./runtimePublicationCensus";
import { generatedOccurrenceTemplateIndex } from "./runtimePublicationOwners";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { equalFinite } from "./runtimePublicationEquality";
import { EPSILON } from "./offsetPathMath";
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

export const proveGeometryConstConversion = async (
  plan: GeometryConstConversionSemanticCandidate,
  transport: RustEvaluationTransport,
  isCurrent: () => boolean
): Promise<ProofResult> => {
  const fail = { status: "rejected", reason: "runtime-proof-failed" } as const;
  const evaluate=async(document:LastGoodDslDocument):Promise<EvaluationResult|"rust-unavailable"|"runtime-proof-failed">=>{
    const prepared=prepareRustEvaluation(document.document.elements,buildEvaluationOptions({
      compiledDocument:document,evaluationLimitIndex:document.document.evaluationLimitIndex
    }));
    if(!prepared.rustEligible)return "rust-unavailable";
    // Use the shared lossless native transport/census proof instead of
    // silently coalescing duplicate or incomplete runtime publications.
    const decoded=inspectRuntimePublication(await transport(prepared.input));
    if(decoded.status!=="decoded")return "runtime-proof-failed";
    const result=decoded.result,census=staticRuntimePublicationCensus(document,prepared);
    if(census.status==="input-mismatch"||census.status==="ambiguous-compiler-publication"||
      (census.status==="static-census"&&!result.errors.length&&!result.geometryValueErrors?.length&&
        verifyStaticRuntimePublicationCensus(census.census,result).status!=="static-census-matches")||
      !generatedOccurrenceTemplateIndex(document,result))return "runtime-proof-failed";
    return result;
  };
  if(!isCurrent())return {status:"rejected",reason:"stale"};
  let before:EvaluationResult|string,after:EvaluationResult|string;
  try{
    before=await evaluate(plan.before);
    if(!isCurrent())return {status:"rejected",reason:"stale"};
    if(typeof before==="string")return before==="rust-unavailable"?{status:"rejected",reason:"rust-unavailable"}:fail;
    after=await evaluate(plan.candidate);
  }catch{return {status:"rejected",reason:isCurrent()?"rust-unavailable":"stale"};}
  if(!isCurrent())return {status:"rejected",reason:"stale"};
  if(typeof after==="string")return after==="rust-unavailable"?{status:"rejected",reason:"rust-unavailable"}:fail;
  const beforeIssues = runtimeIssues(plan.before, before, plan.affectedStatementIndices, plan.header);
  const afterIssues = runtimeIssues(plan.candidate, after, plan.affectedStatementIndices);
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
  const scopedModule = plan.proofScope === "module-static-on-line";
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
    if (scopedModule && JSON.stringify(a) !== JSON.stringify(b)) return fail;
    (toConst ? beforeElements : afterElements).delete(drawableId);
    (toConst ? afterValues : beforeValues).delete(valueKey);
  }
  let comparableShapeChanged = false;
  const comparesAffectedOwner=(document:LastGoodDslDocument,id:string)=>{
    const owner=sourceOwnerForRuntimeElementId(document,id);
    return owner&&plan.affectedStatementIndices.has(owner.sourceStatementIndex);
  };
  const valueOwner=(document:LastGoodDslDocument,id:string)=>document.geometryValueProgram?.find(row=>geometryValueOccurrenceKey(row.occurrence)===id);
  const compareShape = (x: Shape, y: Shape, affected:boolean) => {
    const left = shape(x, false), right = shape(y, false);
    const equal = affected?equivalent(left,right):equalFinite(left,right);
    const supported = (value: Shape) => shape(value, true) !== undefined;
    if (!equal && supported(x) && supported(y) && finiteShape(left) && finiteShape(right)) comparableShapeChanged = true;
    return equal;
  };
  if (!mapMatches(beforeElements, afterElements, (x,y)=>compareShape(x,y,!!comparesAffectedOwner(plan.before,x.elementId))) ||
    !mapMatches(beforeValues, afterValues, (x, y) => {
      const owner=valueOwner(plan.before,geometryValueOccurrenceKey(x.occurrence));
      return compareShape(x.value,y.value,!!owner&&plan.affectedStatementIndices.has(owner.sourceStatementIndex));
    })) {
    return comparableShapeChanged ? { ...fail, changed: true } : fail;
  }
  const visible = (result: EvaluationResult) => new Set([...(result.effectiveVisibleElementIds ?? [])].filter(id => !drawableIds.has(id)));
  const enabled = (result: EvaluationResult) => new Set([...(result.effectiveEnabledElementIds ?? [])].filter(id => !drawableIds.has(id)));
  const scalarSuccesses = (result: EvaluationResult) => new Map(
    [...result.computedScalarBindings ?? []].filter(([, value]) => value.status === "ok")
  );
  if (!equivalent([...visible(before)].sort(), [...visible(after)].sort()) ||
    !equivalent([...enabled(before)].sort(), [...enabled(after)].sort())) return fail;
  let comparableScalarChanged = false;
  if (!mapMatches(scalarSuccesses(before), scalarSuccesses(after), (left, right) => {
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
  if (scopedModule) {
    const exact = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (!mapMatches(beforeElements, afterElements, exact) || !mapMatches(beforeValues, afterValues, exact)) return fail;
  }
  const withoutConverted=<V>(rows:ReadonlyMap<string,V>|undefined)=>new Map([...rows??[]].filter(([id])=>!drawableIds.has(id)));
  // Paint on the converted declaration itself is intentionally removed or
  // reinstated; the actual paint of every other element must stay put.
  if(!equalFinite(withoutConverted(before.effectiveDrawingModifierStrokes),withoutConverted(after.effectiveDrawingModifierStrokes))||
    !equalFinite(withoutConverted(effectiveDrawingModifierResolutionsFromResult(before)),withoutConverted(effectiveDrawingModifierResolutionsFromResult(after)))||
    !equalFinite(before.geometryMutationExecutions,after.geometryMutationExecutions)||
    !equalFinite(before.dependencyActivationSelections,after.dependencyActivationSelections))return fail;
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

import { needsModuleDemandControls } from "./nativeModuleDemandCensus";
import { nativeEditSchedules, type NativeEditSchedule } from "./nativeEditSchedule";
import { moduleDemandGraphWithTemporal,authoredRuntimeSourceOccurrences,exactMaterializedExecutionRoster,sourceOwnerForRuntimeElementId,checkRuntimeDependencyActivationSelections,typedRuntimeImpactClosure,formatPolarConversionNumber as numericLiteral, geometryValueOccurrenceKey, type CoordinateOffsetConversionPlan } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";
import { evaluateElements } from "./evaluate";
import { inspectRuntimePublication } from "./runtimePublicationEvidence";
import { nativeRuntimePublicationCensus,staticRuntimePublicationCensus,verifyStaticRuntimePublicationCensus } from "./runtimePublicationCensus";
import { retainUnrelatedRuntimeDiagnostics } from "./runtimeDiagnosticRetention";
import { generatedOccurrenceTemplateIndex } from "./runtimePublicationOwners";
import { EPSILON } from "./bezierMath";
import type { EvaluationResult } from "./evaluationTypes";

// Only the polar representation admits geometric roundoff. Integer/flag/ID
// fields remain structural (including numeric indices and multiplicities).
const measures = new Set([
  "x", "y", "length", "radius", "totalLength", "distance", "startHandleLength", "endHandleLength",
  "widthMm", "heightMm", "minX", "minY", "maxX", "maxY", "sweepAngleDeg"
]);
const headings = new Set([
  "angleDeg", "startAngleDeg", "endAngleDeg", "startTangentAngleDeg", "endTangentAngleDeg", "startHandleAngleDeg", "endHandleAngleDeg"
]);
const sameMeasure = (a: number, b: number, field: string) => {
  if(measures.has(field)){
    if(Math.abs(a-b)>EPSILON)return false;
    // A tiny actual coordinate/measurement may not disappear or change
    // sides merely because the isolated displacement passed its witness.
    if(a===0&&b===0)return Object.is(a,b);
    if(a!==0)return b!==0&&Math.sign(a)===Math.sign(b);
    return Object.is(a,-0)?b<0:b>0;
  }
  // Angles have circular equivalence; 360 and zero are the same heading.
  return headings.has(field)&&Math.min(Math.abs(a-b),Math.abs(Math.abs(a-b)-360))<=EPSILON;
};
const finitePoint = (value: unknown): value is { x: number; y: number } => {
  const point = value as { x?: unknown; y?: unknown } | undefined;
  return !!point && typeof point.x === "number" && typeof point.y === "number" &&
    Number.isFinite(point.x) && Number.isFinite(point.y);
};
const numericGeometryFields = new Set([
  ...measures, ...headings, "fontSize", "naturalWidthPx", "naturalHeightPx", "sourceDpi", "targetPixelsPerMm", "scale",
  "segmentIndex", "t", "opacity"
]);
const pointGeometryFields = new Set(["start", "end", "center", "anchor", "control1", "control2", "origin"]);
const nullableTangentOwners = new Set(["line", "bezierCurve", "polyline", "offsetLine", "joinedPath"]);

// Rust's JSON transport represents non-finite numbers as null, not Infinity.
// Check the geometry shape, not just equality between the two payloads. Keep
// deliberately absent line/path directions and nullable endpoints distinct
// from numeric components of present vertices and measurements.
const finiteGeometry = (value: unknown): boolean => {
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object") return true;
  if (Array.isArray(value)) return value.every(finiteGeometry);
  const row = value as Record<string, unknown>;
  if ((row.kind === "point" || "x" in row || "y" in row) && !finitePoint(row)) return false;
  return Object.entries(row).every(([key, member]) => {
    if (numericGeometryFields.has(key)) {
      const nullableTangent = (key === "startTangentAngleDeg" || key === "endTangentAngleDeg") &&
        typeof row.kind === "string" && nullableTangentOwners.has(row.kind);
      const nullableLineAngle = (key === "startAngleDeg" || key === "endAngleDeg") && row.kind === "line";
      return Number.isFinite(member) || ((nullableTangent || nullableLineAngle) && member === null);
    }
    if (pointGeometryFields.has(key)) {
      const nullableEndpoint = (key === "start" || key === "end") && (row.kind === "offsetLine" || row.kind === "joinedPath");
      return (key === "anchor" && row.kind === "text" || nullableEndpoint) && member === null || finitePoint(member);
    }
    return finiteGeometry(member);
  });
};

const matches = (left: unknown, right: unknown, geometry = false, field = ""): boolean => {
  if (typeof left === "number" || typeof right === "number") {
    return typeof left === "number" && typeof right === "number" &&
      Number.isFinite(left) && Number.isFinite(right) && (Object.is(left, right) ||
        (geometry && sameMeasure(left, right, field)));
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length && left.every((value, index) => matches(value, right[index], geometry, field));
  }
  if (left instanceof Map || right instanceof Map) {
    return left instanceof Map && right instanceof Map && left.size === right.size &&
      [...left].every(([key, value]) => right.has(key) && matches(value, right.get(key), geometry));
  }
  if (left instanceof Set || right instanceof Set) {
    return left instanceof Set && right instanceof Set && left.size === right.size && [...left].every(key => right.has(key));
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const entries = (value: object) => Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const a = entries(left), b = entries(right);
    return a.length === b.length && a.every(([key, value], i) =>
      key === b[i]?.[0] && matches(value, b[i]?.[1], geometry, key));
  }
  return Object.is(left, right);
};

type PointDelta = { x: number; y: number };

export type ApproximatePolarProof = {
  status: "approximate";
  original: PointDelta;
  rust: PointDelta;
  reference: PointDelta;
  referenceOriginal?:PointDelta;
  baseIntroduced?:true;
};

export type CoordinateOffsetRuntimeProof = "proven" | "stale" | "rust-unavailable" | "runtime-mismatch" | ApproximatePolarProof;

const provePolarDisplacement = async (
  values: NonNullable<CoordinateOffsetConversionPlan["pointPolar"]>, transport: RustEvaluationTransport, isCurrent: () => boolean
): Promise<CoordinateOffsetRuntimeProof> => {
  const { x, y, angle, distance } = values;
  if (![x, y, angle, distance].every(Number.isFinite)) return "runtime-mismatch";
  // A read-only, independent evaluator input, never a drawing or Source edit
  // in the user's document. Using a runtime negative zero (not a JSON -0
  // literal) makes addition reveal both signs of zero as well as all other
  // components. Reparse the same angle and distance text that will be written.
  const witness = compileFreshCanonicalText([
    "nui 1", "const zero: number = 0", "point Origin = coordinate(x: -zero, y: -zero)",
    `point Original = offset(from: Origin, dx: ${numericLiteral(x)}, dy: ${numericLiteral(y)})`,
    `point Candidate = polar(from: Origin, angle: ${numericLiteral(angle)}, distance: ${numericLiteral(distance)})`
  ].join("\n"), true);
  if (witness.status === "fatal" || witness.doc.diagnostics.length || witness.doc.bindingIssueDiagnostics?.length) return "runtime-mismatch";
  const options = buildEvaluationOptions({ compiledDocument: witness.doc, evaluationLimitIndex: undefined });
  const elements = witness.doc.document.elements;
  const prepared = prepareRustEvaluation(elements, options);
  if (!prepared.rustEligible) return "rust-unavailable";
  const extract = (result: EvaluationResult, name: string): PointDelta | null => {
    const id = elements.find(element => element.name === name)?.id;
    const point = id ? result.computedGeometry.get(id) : null;
    return !result.errors.length && !result.warnings.length && point?.kind === "point" &&
      finitePoint(point) ? { x: point.x, y: point.y } : null;
  };
  const rustEvaluation = await evaluatePreparedRust(prepared, transport);
  if (!isCurrent()) return "stale";
  const referenceEvaluation = evaluateElements(elements, options);
  const negativeZero={x:-0,y:-0},xy={x,y};
  const polarRust=extract(rustEvaluation,"Candidate"),polarReference=extract(referenceEvaluation,"Candidate");
  if(!polarRust||!polarReference||![rustEvaluation,referenceEvaluation].every(result=>
    matches(extract(result,"Origin"),negativeZero)&&matches(extract(result,"Original"),xy)))return "runtime-mismatch";
  // Reversing the command reverses which displacement is authoritative.
  // The two evaluators may legitimately differ in the last bit; compare
  // each evaluator's own before/after, never Rust versus TypeScript.
  const original=values.from==="polar"?polarRust:xy;
  const referenceOriginal=values.from==="polar"?polarReference:xy;
  const rust=values.from==="polar"?xy:polarRust,reference=values.from==="polar"?xy:polarReference;
  if(matches(rust,original)&&matches(reference,referenceOriginal))return "proven";
  const acceptable=(before:PointDelta,after:PointDelta)=>(["x","y"] as const).every(key=>{
    const a=before[key],b=after[key];
    if(!sameMeasure(a,b,key))return false;
    if(a===0&&b===0)return Object.is(a,b);
    if(a!==0)return b!==0&&Math.sign(a)===Math.sign(b);
    // A tiny nonzero component may be a confirmed approximation, but never
    // silently discard the sign of the originally zero authored component.
    return Object.is(a,-0)?b<0:b>0;
  });
  return acceptable(original,rust)&&acceptable(referenceOriginal,reference)?
    {status:"approximate",original,rust,reference,...(!matches(original,referenceOriginal)?{referenceOriginal}:{}),
      ...(values.baseIntroduced?{baseIntroduced:true as const}:{})}:"runtime-mismatch";
};
export const proveCoordinateOffsetConversion = async (
  plan: Pick<CoordinateOffsetConversionPlan, "before" | "candidate" | "statementIndex" | "statementId" | "pointPolar">, transport: RustEvaluationTransport, isCurrent: () => boolean, schedule?:NativeEditSchedule
): Promise<CoordinateOffsetRuntimeProof> => {
  const schedules=nativeEditSchedules(schedule);
  const dynamicDocuments=new Set<LastGoodDslDocument>();
  const versionPublicationRequested=new Map<LastGoodDslDocument,boolean>();
  const run=async(compiledDocument:LastGoodDslDocument):Promise<EvaluationResult|"runtime-mismatch"|"rust-unavailable">=>{
    const prepared=prepareRustEvaluation(compiledDocument.document.elements,buildEvaluationOptions({
      compiledDocument,evaluationLimitIndex:compiledDocument.document.evaluationLimitIndex,purpose:"canvas-authoring"
    }));
    if(!prepared.rustEligible)return "rust-unavailable";
    versionPublicationRequested.set(compiledDocument,!!prepared.input.bindingVersions);
    const payload=await transport(prepared.input);
    const decoded=inspectRuntimePublication(payload);
    if(decoded.status!=="decoded")return "runtime-mismatch";
    const result=decoded.result;
    const dynamic=needsModuleDemandControls(prepared.input);
    if(dynamic)dynamicDocuments.add(compiledDocument);
    const journal=dynamic&&isCurrent()?schedules.observe(prepared.input,payload):undefined;
    if(dynamic&&journal?.status!=="complete")return "runtime-mismatch";
    const census=journal?nativeRuntimePublicationCensus(compiledDocument,prepared,result,"canvas-authoring",true,journal):
      staticRuntimePublicationCensus(compiledDocument,prepared,"canvas-authoring");
    if(dynamic&&census.status!=="static-census")return "runtime-mismatch";
    if(census.status==="input-mismatch"||census.status==="ambiguous-compiler-publication")return "runtime-mismatch";
    if(census.status==="static-census"&&!result.errors.length&&!result.geometryValueErrors?.length&&
      verifyStaticRuntimePublicationCensus(census.census,result).status!=="static-census-matches")return "runtime-mismatch";
    // Dynamic template membership still has a canonical compiler owner.
    if(!generatedOccurrenceTemplateIndex(compiledDocument,result))return "runtime-mismatch";
    return result;
  };
  if (!isCurrent()) return "stale";
  try {
    const displacement = plan.pointPolar ? await provePolarDisplacement(plan.pointPolar, transport, isCurrent) : "proven";
    if (typeof displacement === "string" && displacement !== "proven") return displacement;
    const before = await run(plan.before);
    if (!isCurrent()) return "stale";
    if(typeof before==="string")return before;
    const after = await run(plan.candidate);
    if (!isCurrent()) return "stale";
    if(typeof after==="string")return after;
    if(!schedules.current())return "runtime-mismatch";

    const targets=(document:LastGoodDslDocument,result:EvaluationResult)=>{
      const roster=document.moduleRuntimeContext?authoredRuntimeSourceOccurrences(document,plan.statementIndex):undefined;
      if(document.moduleRuntimeContext&&!roster)return null;
      const ids=new Set(roster?.map(row=>row.owner.runtimeElementId)??[]);
      const direct=document.statementMap.elementIdByStatementIndex.get(plan.statementIndex);
      if(!document.moduleRuntimeContext){
        if(direct)ids.add(direct);
        // The same-file local compiler may materialize Modules without a
        // saved Graph. Its forward/reverse execution roster is still the
        // canonical source authority; do not equate absence of Graph with
        // absence of Module occurrences.
        if(document.moduleMaterialization){
          const rows=exactMaterializedExecutionRoster(document.moduleMaterialization,origin=>
            origin.sourceStatementId===plan.statementId&&origin.sourceStatementIndex===plan.statementIndex);
          if(!rows)return null;
          for(const row of rows){
            const owner=sourceOwnerForRuntimeElementId(document,row.runtimeElementId);
            if(owner?.sourceStatementId!==plan.statementId||owner.sourceStatementIndex!==plan.statementIndex||ids.has(row.runtimeElementId))return null;
            ids.add(row.runtimeElementId);
          }
        }
      }
      for(const row of result.forGroupGeneratedRows??[])if(ids.has(row.templateElementId))ids.add(row.generatedElementId);
      return ids;
    };
    const beforeTargets=targets(plan.before,before),afterTargets=targets(plan.candidate,after);
    if(!beforeTargets||!afterTargets||!matches(beforeTargets,afterTargets))return "runtime-mismatch";
    const compilerSeeds=(document:LastGoodDslDocument,ids:ReadonlySet<string>)=>
      document.document.elements.filter(row=>ids.has(row.id)).map(row=>row.id);
    if(!retainUnrelatedRuntimeDiagnostics({compiled:plan.before,result:before},{compiled:plan.candidate,result:after},
      compilerSeeds(plan.before,beforeTargets)))return "runtime-mismatch";
    if(before.errors.some(error=>beforeTargets.has(error.elementId))||after.errors.some(error=>afterTargets.has(error.elementId)))return "runtime-mismatch";
    // A generic native evaluation can publish immutable scalar values
    // without ordered version histories. An indexed geometry operand may
    // switch the same const to ordered evaluation. Compare the unique
    // linear declaration's actual value on both sides; never ignore
    // missing requested history, conditional history or a changed value.
    const historiesMatch=(a:EvaluationResult,b:EvaluationResult)=>{
      const check=(left:EvaluationResult,right:EvaluationResult,other:LastGoodDslDocument,owner:LastGoodDslDocument)=>{
        for(const [id,entry] of left.computedScalarBindingVersions??[]){
          const peer=right.computedScalarBindingVersions?.get(id);
          if(peer){if(!matches(entry,peer))return false;continue;}
          if(versionPublicationRequested.get(other)!==false)return false;
          const old=owner.bindingVersions?.versionsById.get(id),next=other.bindingVersions?.versionsById.get(id);
          if(!old||!next||old.kind!=="declare"||next.kind!=="declare"||old.control.kind!=="linear"||next.control.kind!=="linear"||
            old.bindingId!==next.bindingId||old.bindingId!==entry.bindingId||entry.statementId!==id||
            owner.bindingVersions?.versionIdsByBindingId.get(entry.bindingId)?.length!==1||
            other.bindingVersions?.versionIdsByBindingId.get(entry.bindingId)?.length!==1||
            entry.status!=="executed"||entry.evaluation?.status!=="ok"||
            !matches(entry.evaluation,left.computedScalarBindings?.get(entry.bindingId))||
            !matches(entry.evaluation,right.computedScalarBindings?.get(entry.bindingId)))return false;
        }
        return true;
      };
      return check(a,b,plan.candidate,plan.before)&&check(b,a,plan.before,plan.candidate);
    };
    const partition = (result: EvaluationResult, rewritten: ReadonlySet<string>) => {
      const { computedGeometry, computedGeometryValues, transformationStageGeometry, preMutationGeometry, consumedGeometryInputs,
        mirrorCopyPreviews, instanceBaseGeometry, forGroupGeneratedRows, computedScalarBindings, ...rest } = result;
      // Version histories are checked separately against compiler-owned
      // publication authority by historiesMatch.
      delete rest.computedScalarBindingVersions;
      // Geometry-property expressions can enable empty scalar tables in an
      // otherwise scalar-free graph. Empty and omitted have identical rows;
      // any real binding or history must still match exactly.
      // Construction inputs of the rewritten point are intentionally replaced
      // by a different representation; its actual geometry is proved below.
      // All other consumed input receipts must remain exact, including origin
      // identity and fixed values. An absent table is an empty publication.
      const retainedInputs = new Map([...consumedGeometryInputs ?? []].filter(([id]) => !rewritten.has(id)));
      return { rest: {...rest, computedScalarBindings: computedScalarBindings ?? new Map(), consumedGeometryInputs: retainedInputs}, computedGeometry, computedGeometryValues, transformationStageGeometry, preMutationGeometry,
        mirrorCopyPreviews, instanceBaseGeometry, generated: forGroupGeneratedRows?.map(row => ({
          ...row, elementType: rewritten.has(row.generatedElementId) ? undefined : row.elementType
        })) };
    };
    const a = partition(before, beforeTargets), b = partition(after, afterTargets);
    if (!matches(beforeTargets, afterTargets) || !historiesMatch(before,after)||!matches(a.rest, b.rest) || !matches(a.generated, b.generated)) return "runtime-mismatch";

    const approximate=typeof displacement!=="string";
    const affectedFor=(document:LastGoodDslDocument,result:EvaluationResult,ids:ReadonlySet<string>)=>{
      const graph=document.typedDependencyGraph&&dynamicDocuments.has(document)?moduleDemandGraphWithTemporal(document.typedDependencyGraph):document.typedDependencyGraph;
      if(!graph)return null;
      const activation=checkRuntimeDependencyActivationSelections(graph,result.dependencyActivationSelections??new Map());
      if(activation.status!=="activation-census")return null;
      const impact=typedRuntimeImpactClosure(graph,{elements:compilerSeeds(document,ids)},activation.selections);
      if(impact.status!=="impact")return null;
      const {closure}=impact;
      const affected=new Set([...closure.elements,...closure.values,...closure.stages,...closure.recipes,...closure.moduleOccurrences]);
      for(const row of result.forGroupGeneratedRows??[])if(closure.elements.has(row.templateElementId))affected.add(row.generatedElementId);
      return affected;
    };
    const affected=affectedFor(plan.before,before,beforeTargets),affectedAfter=affectedFor(plan.candidate,after,afterTargets);
    if(!affected||!affectedAfter||!matches(affected,affectedAfter))return "runtime-mismatch";
    const finiteAffected = (result: EvaluationResult, selected: ReadonlySet<string>, owners: ReadonlySet<string>) => {
      const templates=new Set((result.forGroupGeneratedRows??[]).map(row=>row.templateElementId));
      const resolved = [...selected].filter(id => result.computedGeometry.has(id)||
        (!templates.has(id)&&result.evaluatedElementIds?.has(id)));
      return (!approximate || resolved.length > 0) &&
        resolved.every(id => {
          const point = result.computedGeometry.get(id);
          return point?.kind === "point" && finitePoint(point);
        }) &&
        !result.errors.some(problem => owners.has(problem.elementId)) &&
        !result.geometryValueErrors?.some(problem => owners.has(geometryValueOccurrenceKey(problem.occurrence))) &&
        // Even on an unrelated published row, null in a required numeric
        // field cannot prove that the underlying value was exactly preserved.
        // Unrelated *diagnostics* are still allowed when unchanged.
        [...result.computedGeometry.values()].every(finiteGeometry) &&
        [...result.preMutationGeometry?.values() ?? []].every(finiteGeometry) &&
        [...result.transformationStageGeometry?.values() ?? []].every(finiteGeometry) &&
        [...result.computedGeometryValues?.values() ?? []].every(entry => finiteGeometry(entry.value)) &&
        [...result.mirrorCopyPreviews?.values() ?? []].every(finiteGeometry) &&
        [...result.instanceBaseGeometry?.values() ?? []].every(entries => entries.every(finiteGeometry));
    };
    if(!finiteAffected(before,beforeTargets,affected)||!finiteAffected(after,afterTargets,affected))return "runtime-mismatch";
    if(!plan.pointPolar&&!matches(a,b))return "runtime-mismatch";
    // The point-conversion contract preserves geometry in both engines. Each
    // evaluator is compared only against its own before/after frame; ordinary
    // Pick and other Source authoring actions do not use this conversion proof.
    const references=[plan.before,plan.candidate].map(compiledDocument=>evaluateElements(compiledDocument.document.elements,buildEvaluationOptions({
      compiledDocument,evaluationLimitIndex:compiledDocument.document.evaluationLimitIndex,purpose:"canvas-authoring"
    })));
    if(!isCurrent())return "stale";
    const refBefore=references[0]!,refAfter=references[1]!,refBeforeTargets=targets(plan.before,refBefore),refAfterTargets=targets(plan.candidate,refAfter);
    if(!refBeforeTargets||!refAfterTargets||!historiesMatch(refBefore,refAfter)||!matches(refBeforeTargets,refAfterTargets))return "runtime-mismatch";
    const refAffected=affectedFor(plan.before,refBefore,refBeforeTargets),refAffectedAfter=affectedFor(plan.candidate,refAfter,refAfterTargets);
    if(!refAffected||!refAffectedAfter||!matches(refAffected,refAffectedAfter)||
      !finiteAffected(refBefore,refBeforeTargets,refAffected)||!finiteAffected(refAfter,refAfterTargets,refAffectedAfter))return "runtime-mismatch";
    // Roundoff is allowed only on known dependents. Unknown ownership in a
    // staging/value/presentation map means exact comparison, not a blanket
    // tolerance for every field of the whole evaluation.
    const rowMatch = <K, V>(left: ReadonlyMap<K, V> | undefined, right: ReadonlyMap<K, V> | undefined,
      compare: (key: K, value: V, other: V) => boolean) =>
      left === undefined || right === undefined ? left === right :
        left.size === right.size && [...left].every(([key, value]) => right.has(key) && compare(key, value, right.get(key)!));
    const compareFrames=(a:ReturnType<typeof partition>,b:ReturnType<typeof partition>,impact:ReadonlySet<string>)=>{
      const measure=(left:unknown,right:unknown,id:string)=>matches(left,right,approximate&&impact.has(id));
      return matches(a.rest,b.rest)&&matches(a.generated,b.generated)&&
        rowMatch(a.computedGeometry,b.computedGeometry,(id,x,y)=>measure(x,y,id))&&
        rowMatch(a.preMutationGeometry,b.preMutationGeometry,(id,x,y)=>measure(x,y,id))&&
        rowMatch(a.transformationStageGeometry,b.transformationStageGeometry,(_key,x,y)=>measure(x,y,x.elementId))&&
        rowMatch(a.computedGeometryValues,b.computedGeometryValues,(id,x,y)=>measure(x,y,id))&&
        rowMatch(a.mirrorCopyPreviews,b.mirrorCopyPreviews,(id,x,y)=>measure(x,y,id))&&
        rowMatch(a.instanceBaseGeometry,b.instanceBaseGeometry,(_id,x,y)=>x.length===y.length&&
          x.every((geometry,i)=>measure(geometry,y[i],geometry.elementId)));
    };
    return compareFrames(a,b,affected)&&compareFrames(partition(refBefore,refBeforeTargets),partition(refAfter,refAfterTargets),refAffected)?
      displacement:"runtime-mismatch";
  } catch {
    return isCurrent() ? "rust-unavailable" : "stale";
  }
};

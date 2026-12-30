import { runtimeDrawableAtStage } from "./runtimeDrawablePublication";
import type { DslDirectConstructionEvaluationResultTarget, DslOrdinaryLineOperandEvaluationResultTarget, DslMaterializedLinearOperandEvaluationResultTarget, DslMaterializedModulePointOperandEvaluationResultTarget, DslMaterializedPointOperandEvaluationResultTarget, DslSegmentPointOperandEvaluationResultTarget } from "@nuinuicad/nui-language";
import { geometryValueOccurrenceKey, transformationStageKey, type GeometryValueOccurrence, type DslDrawableEvaluationPublicationKind } from "@nuinuicad/nui-language";
import { computedReferencePathValue } from "./numericExpressionsRuntime";
import type { ComputedGeometry, ComputedGeometryValueArcLine, ComputedGeometryValueBezierCurve, ComputedGeometryValueLine, ComputedGeometryValuePolyline, EvaluationResult } from "./evaluationTypes";

type PointResultRow =
  | { field: "coordinates"; value: readonly [number, number] }
  | { field: "x" | "y"; value: number };

const maximumErrors = 20_000;

const pointRows = (x: number, y: number): readonly PointResultRow[] => [
  { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
];

type NumericField = "x" | "y" | "radius" | "startAngleDeg" | "endAngleDeg" | "sweepAngleDeg" |
  "startRadiusAngleDeg" | "endRadiusAngleDeg" | "fontSize" | "angleDeg" | "widthMm" | "heightMm";
type CoordinateField = "coordinates" | "start" | "end" | "center" | "anchor" | "origin";
type XY = { x: number; y: number };
type NumericCellValue = number | null | undefined | (() => number | undefined);
export type GeometryLengthKind = "line" | "arc" | "curve" | "path";
export const geometryLengthKindFor = (kind: string | undefined): GeometryLengthKind | undefined => {
  switch (kind) {
    case "line": return "line";
    case "arcLine": return "arc";
    case "bezierCurve": return "curve";
    case "offsetLine": case "joinedPath": case "polyline": return "path";
    default: return undefined;
  }
};

type ProjectionCell =
  | { field: "length"; value: number; lengthKind: GeometryLengthKind; optional?: never }
  | { field: NumericField; value: NumericCellValue; optional?: true }
  | { field: CoordinateField; value: XY | null | undefined; optional?: true }
  | { field: "closed"; value: boolean; optional?: never }
  | { field: "text"; value: string; optional?: never };

export type DrawableResultRow =
  | { field: "length"; value: number; lengthKind: GeometryLengthKind }
  | { field: CoordinateField; value: readonly [number, number] }
  | { field: NumericField; value: number }
  | { field: "closed"; value: boolean }
  | { field: "text"; value: string };

const maximumSegments = 20_000;
const maximumTextUnits = 1_048_576;

const pointField = (field: CoordinateField, value: XY | null | undefined, optional?: true): ProjectionCell =>
  ({ field, value, optional });
const numberField = (field: NumericField, value: NumericCellValue, optional?: true): ProjectionCell =>
  ({ field, value, optional });

const lengthField = (lengthKind: GeometryLengthKind, value: number): ProjectionCell =>
  ({ field: "length", value, lengthKind });

type ProjectableValuePath = ComputedGeometryValueLine | ComputedGeometryValueArcLine | ComputedGeometryValueBezierCurve | ComputedGeometryValuePolyline;

const pathDirections = (geometry: ComputedGeometry | ProjectableValuePath): ProjectionCell[] => [
  numberField("startAngleDeg", () => computedReferencePathValue(geometry, "startAngleDeg"), true),
  numberField("endAngleDeg", () => computedReferencePathValue(geometry, "endAngleDeg"), true)
];

const projectionFor = (geometry: Exclude<ComputedGeometry, { kind: "point" }> | ProjectableValuePath): ProjectionCell[] | null => {
  switch (geometry.kind) {
    case "line":
      return [lengthField("line", geometry.length), pointField("start", geometry.start),
        pointField("end", geometry.end), ...pathDirections(geometry)];
    case "arcLine":
      return [lengthField("arc", geometry.length), numberField("radius", geometry.radius),
        pointField("center", geometry.center), pointField("start", geometry.start), pointField("end", geometry.end),
        ...pathDirections(geometry), numberField("sweepAngleDeg", geometry.sweepAngleDeg),
        numberField("startRadiusAngleDeg", () => computedReferencePathValue(geometry, "startRadiusAngleDeg"), true),
        numberField("endRadiusAngleDeg", () => computedReferencePathValue(geometry, "endRadiusAngleDeg"), true)];
    case "bezierCurve": {
      const segments = geometry.segments;
      if (segments.length > maximumSegments) return null;
      const mayBeAbsent = segments.length === 0 ? true : undefined;
      return [lengthField("curve", geometry.length), pointField("start", segments[0]?.start, mayBeAbsent),
        pointField("end", segments.at(-1)?.end, mayBeAbsent), ...pathDirections(geometry)];
    }
    case "offsetLine": case "joinedPath": case "polyline": {
      if (geometry.kind !== "joinedPath" && geometry.segments.length > maximumSegments) return null;
      const mayBeAbsent = geometry.kind === "polyline" ? undefined : true;
      return [lengthField("path", geometry.length), pointField("start", geometry.start, mayBeAbsent),
        pointField("end", geometry.end, mayBeAbsent), { field: "closed", value: geometry.closed },
        ...pathDirections(geometry)];
    }
    case "text":
      return [{ field: "text", value: geometry.text }, pointField("anchor", geometry.anchor, true),
        numberField("fontSize", geometry.fontSize), numberField("angleDeg", geometry.angleDeg, true)];
    case "image":
      return [pointField("origin", geometry.origin), numberField("widthMm", geometry.widthMm),
        numberField("heightMm", geometry.heightMm), numberField("angleDeg", geometry.angleDeg)];
  }
};

const validatedRows = (cells: readonly ProjectionCell[]): DrawableResultRow[] | null => {
  const rows: DrawableResultRow[] = [];
  for (const cell of cells) {
    const { field, value, optional } = cell;
    if (value == null && optional) continue;
    switch (field) {
      case "coordinates": case "start": case "end": case "center": case "anchor": case "origin":
        if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
        rows.push({ field, value: [value.x, value.y] });
        break;
      case "length":
        if (!Number.isFinite(cell.value)) return null;
        rows.push({ field, value: cell.value, lengthKind: cell.lengthKind });
        break;
      case "text":
        if (typeof value !== "string" || value.length > maximumTextUnits) return null;
        rows.push({ field, value });
        break;
      case "closed":
        if (typeof value !== "boolean") return null;
        rows.push({ field, value });
        break;
      default: {
        // Evaluate canonical directions only after required direct fields
        // have passed validation; malformed publications cannot fall through.
        const resolved = typeof value === "function" ? value() : value;
        if (resolved == null && optional) break;
        if (typeof resolved !== "number" || !Number.isFinite(resolved)) return null;
        rows.push({ field, value: resolved });
      }
    }
  }
  return rows;
};

const currentEvaluatedDrawable = (
  evaluation: EvaluationResult, elementId: string, allowedKinds: readonly DslDrawableEvaluationPublicationKind[]
): ComputedGeometry | null => {
  const geometry = runtimeDrawableAtStage(evaluation,elementId);
  return geometry && geometry.elementId === elementId && allowedKinds.includes(geometry.kind) &&
    evaluation.evaluatedElementIds?.has(elementId) && evaluation.effectiveEnabledElementIds?.has(elementId) &&
    evaluation.conditionInactiveElementIds && !evaluation.conditionInactiveElementIds.has(elementId)
    ? geometry : null;
};

const currentDrawable = (
  evaluation: EvaluationResult, elementId: string, allowedKinds: readonly DslDrawableEvaluationPublicationKind[]
): ComputedGeometry | null => {
  const geometry = currentEvaluatedDrawable(evaluation, elementId, allowedKinds);
  return geometry && evaluation.errors.length <= maximumErrors &&
    !evaluation.errors.some(error => error.elementId === elementId) ? geometry : null;
};

const rowsForDrawablePublication = (geometry: ComputedGeometry): readonly DrawableResultRow[] | null => {
  if (geometry.kind === "point") {
    return Number.isFinite(geometry.x) && Number.isFinite(geometry.y) ? pointRows(geometry.x, geometry.y) : null;
  }
  const fields = projectionFor(geometry);
  return fields ? validatedRows(fields) : null;
};

export const drawableEvaluationResultRows = (
  evaluation: EvaluationResult, elementId: string, allowedKinds: readonly DslDrawableEvaluationPublicationKind[]
): readonly DrawableResultRow[] | null => {
  const geometry = currentDrawable(evaluation, elementId, allowedKinds);
  return geometry ? rowsForDrawablePublication(geometry) : null;
};

export const directConstructionEvaluationResultRows = (
  evaluation: EvaluationResult, target: DslDirectConstructionEvaluationResultTarget
): readonly DrawableResultRow[] | null => {
  const { elementId, allowedKinds } = target;
  if (!currentDrawable(evaluation, elementId, allowedKinds)) return null;
  const construction = runtimeDrawableAtStage(evaluation,elementId,["base"]);
  return construction?.elementId === elementId && allowedKinds.some(kind => kind === construction.kind)
    ? rowsForDrawablePublication(construction) : null;
};

/** Only the current canonical publication can answer a point-declaration request. */
export const pointEvaluationResultRows = (
  evaluation: EvaluationResult, elementId: string
): readonly PointResultRow[] | null => {
  const point = currentDrawable(evaluation, elementId, ["point"]);
  return point?.kind === "point" && Number.isFinite(point.x) && Number.isFinite(point.y) ? pointRows(point.x, point.y) : null;
};

const drawablePointOperandRows = (evaluation: EvaluationResult, elementId: string, pointId: string, input: XY) => {
  const point = currentEvaluatedDrawable(evaluation, pointId, ["point"]);
  if (evaluation.errors.length > maximumErrors ||
      evaluation.errors.some(error => error.elementId === elementId || error.elementId === pointId)) return null;
  return point?.kind === "point" && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x === input.x && point.y === input.y ? pointRows(point.x, point.y) : null;
};

const successfulPointConstruction = (evaluation: EvaluationResult, elementId: string): boolean => {
  if (!currentDrawable(evaluation, elementId, ["point"])) return false;
  const terminal = runtimeDrawableAtStage(evaluation,elementId,["base"]);
  return terminal?.kind === "point" && terminal.elementId === elementId &&
    Number.isFinite(terminal.x) && Number.isFinite(terminal.y);
};

export const ordinaryLineOperandEvaluationResultRows = (
  evaluation: EvaluationResult, target: DslOrdinaryLineOperandEvaluationResultTarget
): readonly DrawableResultRow[] | null => {
  const { elementId, lineId, lineOccurrence, publicationKind } = target;
  if (!successfulPointConstruction(evaluation, elementId)) return null;
  // The successful consumer proves mandatory input resolution, not line shape.
  if (lineOccurrence) {
    const value = currentOrdinaryGeometryValue(evaluation, lineOccurrence);
    return value?.kind === "line" ? projectedRows(value) : null;
  }
  return drawableEvaluationResultRows(evaluation, lineId, [publicationKind]);
};

const otherConstructionPointOperandRows = (
  evaluation: EvaluationResult, target: Extract<DslSegmentPointOperandEvaluationResultTarget, { consumerForm: string }>
): readonly PointResultRow[] | null => {
  const { consumerForm, elementId, pointId, endpoint } = target;
  if (consumerForm === "offset-point" || consumerForm === "polar-point" || consumerForm === "between-point") {
    if (!currentEvaluatedDrawable(evaluation, elementId, ["point"]) ||
        evaluation.errors.length > maximumErrors ||
        evaluation.errors.some(error => error.elementId === elementId || error.elementId === pointId)) return null;
    const terminal = runtimeDrawableAtStage(evaluation,elementId,["base"]);
    if (terminal?.kind !== "point" || terminal.elementId !== elementId ||
        !Number.isFinite(terminal.x) || !Number.isFinite(terminal.y)) return null;
    // This terminal proves mandatory slot resolution, not the operand's coordinates.
    // Exact slot identity and the required edge were both proven at admission.
    const input = currentEvaluatedDrawable(evaluation, pointId, ["point"]);
    return input?.kind === "point" && Number.isFinite(input.x) && Number.isFinite(input.y)
      ? pointRows(input.x, input.y) : null;
  }
  const kind = consumerForm === "polar" ? "line" : consumerForm === "arc" ? "arcLine" : "bezierCurve";
  if (!currentEvaluatedDrawable(evaluation, elementId, [kind])) return null;
  const construction = runtimeDrawableAtStage(evaluation,elementId,["base"]);
  if (construction?.elementId !== elementId || construction.kind !== kind) return null;
  if (consumerForm === "polar" && construction.kind === "line") {
    // A polar line's nested start is synthetic, distinct from its source ID.
    return construction.startPointId === pointId && construction.start?.kind === "point" &&
      construction.start.elementId === `${elementId}:start`
      ? drawablePointOperandRows(evaluation, elementId, pointId, construction.start) : null;
  }
  if (consumerForm === "arc" && construction.kind === "arcLine") {
    return construction.centerPointId === pointId && construction.center?.kind === "point" &&
      construction.center.elementId === pointId
      ? drawablePointOperandRows(evaluation, elementId, pointId, construction.center) : null;
  }
  if (consumerForm !== "bezier" || construction.kind !== "bezierCurve" || !Array.isArray(construction.segments) ||
      construction.segments.length > maximumSegments ||
      (target.singleSegment!==undefined&&(target.singleSegment!==true||construction.segments.length!==1))) return null;
  const first = endpoint === "start";
  const segment = first ? construction.segments[0] : construction.segments.at(-1);
  const id = first ? "startPointId" : "endPointId";
  const input = segment?.[endpoint];
  return construction[id] === pointId && segment?.[id] === pointId &&
    input?.kind === "point" && input.elementId === pointId
    ? drawablePointOperandRows(evaluation, elementId, pointId, input) : null;
};

const evaluatedSourceEndpoint = (
  evaluation: EvaluationResult, derived: NonNullable<DslSegmentPointOperandEvaluationResultTarget["derived"]>
) => {
  const { sourceId, pointKey, stagePath } = derived;
  const current = currentDrawable(evaluation, sourceId, ["line"]);
  if (current?.kind !== "line") return null;
  const publication=runtimeDrawableAtStage(evaluation,sourceId,stagePath);
  if (publication?.kind !== "line" || publication.elementId !== sourceId) return null;
  const point = publication[pointKey];
  return point?.kind === "point" && Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
};

/** A public member is usable only after its exact current instance
 * published atomically; a seemingly successful child alone is insufficient. */
const currentModuleDrawableInstance=(evaluation:EvaluationResult,instanceId:string):boolean=>
  !!instanceId&&!!evaluation.evaluatedElementIds?.has(instanceId)&&!!evaluation.effectiveEnabledElementIds?.has(instanceId)&&
  !!evaluation.conditionInactiveElementIds&&!evaluation.conditionInactiveElementIds.has(instanceId)&&
  evaluation.errors.length<=maximumErrors&&!evaluation.errors.some(error=>error.elementId===instanceId)&&
  !!evaluation.instanceBaseGeometry?.has(instanceId);

/** Require the exact consumer slot to have used the same current point. The
 * consumer's later shape is not the value of the selected operand. */
export const segmentPointOperandEvaluationResultRows = (
  evaluation: EvaluationResult, target: DslSegmentPointOperandEvaluationResultTarget
): readonly PointResultRow[] | null => {
  if("graphInstanceId" in target&&target.graphInstanceId!==undefined&&!currentModuleDrawableInstance(evaluation,target.graphInstanceId))return null;
  if (target.consumerForm === "onLine-endpoint") {
    if (!successfulPointConstruction(evaluation, target.elementId)) return null;
    const point = evaluatedSourceEndpoint(evaluation, target.derived);
    return point ? pointRows(point.x, point.y) : null;
  }
  if (target.consumerForm === "immutable-line-endpoint") {
    const { elementId, endpoint, lineOccurrence, pointKey } = target;
    const value = currentOrdinaryGeometryValue(evaluation, lineOccurrence);
    if (value?.kind !== "line") return null;
    const point = value[pointKey];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    if (endpoint === "from") return successfulPointConstruction(evaluation, elementId) ? pointRows(point.x, point.y) : null;
    if (!currentDrawable(evaluation, elementId, ["line"])) return null;
    const terminal = runtimeDrawableAtStage(evaluation,elementId,["base"]);
    if (terminal?.kind !== "line" || terminal.elementId !== elementId ||
        (endpoint === "start" ? terminal.startPointId : terminal.endPointId) !== null) return null;
    const input = terminal[endpoint];
    return input?.kind === "point" && input.elementId === `${elementId}:${endpoint}` &&
      input.x === point.x && input.y === point.y ? pointRows(point.x, point.y) : null;
  }
  if (target.consumerForm) return otherConstructionPointOperandRows(evaluation, target);
  const { elementId, endpoint, pointId, occurrence, derived } = target;
  if (!currentEvaluatedDrawable(evaluation, elementId, ["line"])) return null;
  const constructed = runtimeDrawableAtStage(evaluation,elementId,["base"]);
  if (constructed?.elementId !== elementId || constructed.kind !== "line") return null;
  const inputId = endpoint === "start" ? constructed.startPointId : constructed.endPointId;
  const input = constructed[endpoint];
  if (input?.kind !== "point") return null;
  if (occurrence) {
    // The synthetic endpoint fences the successful consumer slot; the exact
    // immutable identity was proved by the compiler's operand override.
    if (inputId !== null || input.elementId !== `${elementId}:${endpoint}` ||
        evaluation.errors.length > maximumErrors || evaluation.errors.some(error => error.elementId === elementId)) return null;
    const point = currentImmutablePoint(evaluation, occurrence);
    return point && point.x === input.x && point.y === input.y ? pointRows(point.x, point.y) : null;
  }
  if (derived) {
    const { sourceId, pointKey, stagePath } = derived;
    if (stagePath[0] === "final" ? (inputId !== sourceId || input.elementId !== `${sourceId}:${pointKey}`)
      : (inputId !== null || input.elementId !== `${elementId}:${endpoint}`)) return null;
    if (evaluation.errors.length > maximumErrors || evaluation.errors.some(error => error.elementId === elementId)) return null;
    const point = evaluatedSourceEndpoint(evaluation, derived);
    return point && point.x === input.x && point.y === input.y ? pointRows(point.x, point.y) : null;
  }
  if (inputId !== pointId || input.elementId !== pointId) return null;
  return drawablePointOperandRows(evaluation, elementId, pointId, input);
};

const isExactRootOccurrence = (occurrence: GeometryValueOccurrence, sourceStatementId: string): boolean =>
  occurrence.sourceStatementId === sourceStatementId && occurrence.instancePath.length === 0 &&
  occurrence.mappedMemberIndex === undefined && occurrence.runtimeGeneration === undefined;

const currentExactGeometryValue = (evaluation: EvaluationResult, occurrence: GeometryValueOccurrence) => {
  if (!occurrence.sourceStatementId || occurrence.mappedMemberIndex !== undefined ||
      occurrence.runtimeGeneration !== undefined) return null;
  const key = geometryValueOccurrenceKey(occurrence);
  const matches = (candidate: GeometryValueOccurrence) => candidate.mappedMemberIndex === undefined &&
    candidate.runtimeGeneration === undefined && geometryValueOccurrenceKey(candidate) === key;
  const entry = evaluation.computedGeometryValues?.get(key);
  if (!entry || !matches(entry.occurrence)) return null;
  const errors = evaluation.geometryValueErrors;
  if (errors && (errors.length > maximumErrors || errors.some(error => matches(error.occurrence)))) return null;
  return entry.value;
};
const currentOrdinaryGeometryValue = (evaluation: EvaluationResult, occurrence: GeometryValueOccurrence) =>
  isExactRootOccurrence(occurrence, occurrence.sourceStatementId) ? currentExactGeometryValue(evaluation, occurrence) : null;

/** The source query must already have proved the unique direct Module occurrence. */
export const graphExampleImmutablePointEvaluationResultRows = (
  evaluation: EvaluationResult, occurrence: GeometryValueOccurrence
): readonly PointResultRow[] | null => {
  if (occurrence.instancePath.length !== 1) return null;
  const point = currentExactGeometryValue(evaluation, occurrence);
  return point?.kind === "point" && Number.isFinite(point.x) && Number.isFinite(point.y) ? pointRows(point.x, point.y) : null;
};

/** The source query proves the owner; the caller has verified the native
 * wire receipt. Read the raw construction-stage field, never a normalized
 * tangent or the post-transformation geometry. */
export const graphExampleBezierStartAngle = (evaluation: EvaluationResult, elementId: string): number | null => {
  if (currentDrawable(evaluation, elementId, ["bezierCurve"])?.kind !== "bezierCurve") return null;
  const base = runtimeDrawableAtStage(evaluation, elementId, ["base"]);
  return base?.kind === "bezierCurve" && Number.isFinite(base.startHandleAngleDeg) ? base.startHandleAngleDeg : null;
};

const currentImmutablePoint = (evaluation: EvaluationResult, occurrence: GeometryValueOccurrence) => {
  const value = currentOrdinaryGeometryValue(evaluation, occurrence);
  return value?.kind === "point" && Number.isFinite(value.x) && Number.isFinite(value.y) ? value : null;
};

export const immutablePointEvaluationResultRows = (
  evaluation: EvaluationResult, occurrence: GeometryValueOccurrence
): readonly PointResultRow[] | null => {
  const point = currentImmutablePoint(evaluation, occurrence);
  return point ? pointRows(point.x, point.y) : null;
};

/** The selected use is available only after its exact consumer ran.
 * The result of the call and the immutable operand are distinct owners. */
export const materializedPointOperandEvaluationResultRows = (
  evaluation: EvaluationResult, target: DslMaterializedPointOperandEvaluationResultTarget | DslMaterializedModulePointOperandEvaluationResultTarget
): readonly PointResultRow[] | null => {
  const final = currentDrawable(evaluation, target.elementId, ["point"]);
  if (final?.kind !== "point" || !Number.isFinite(final.x) || !Number.isFinite(final.y)) return null;
  if ("modulePointId" in target) {
    if(target.graphInstanceId!==undefined&&!currentModuleDrawableInstance(evaluation,target.graphInstanceId))return null;
    const source=currentDrawable(evaluation,target.modulePointId,["point"]);
    const base=runtimeDrawableAtStage(evaluation,target.elementId,["base"]);
    return source?.kind==="point"&&source.elementId!==target.elementId&&base?.kind==="point"&&base.elementId===target.elementId&&
      Number.isFinite(source.x)&&Number.isFinite(source.y)&&source.x===base.x&&source.y===base.y&&source.x===final.x&&source.y===final.y
      ? pointRows(source.x,source.y):null;
  }
  if (target.role !== "construction") return immutablePointEvaluationResultRows(evaluation, target.occurrence);
  const point = runtimeDrawableAtStage(evaluation,target.elementId,["base"]);
  return point?.kind === "point" && point.elementId === target.elementId &&
    Number.isFinite(point.x) && Number.isFinite(point.y) ? pointRows(point.x, point.y) : null;
};

const sameProjectedRows = (a: readonly DrawableResultRow[] | null, b: readonly DrawableResultRow[] | null): boolean =>
  !!a && !!b && a.length === b.length && a.every((row, i) => {
    const other = b[i];
    if (!other || row.field !== other.field) return false;
    if (row.field === "length" && other.field === "length" && row.lengthKind !== other.lengthKind) return false;
    const value = row.value, comparison = other.value;
    return Array.isArray(value) && Array.isArray(comparison)
      ? value.length === comparison.length && value.every((part, index) => Object.is(part, comparison[index]))
      : Object.is(value, comparison);
  });

const pathPublicationKinds = ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"] as const;

const isPathPublication = (geometry: ComputedGeometry): geometry is Extract<ComputedGeometry, {
  kind: typeof pathPublicationKinds[number];
}> => pathPublicationKinds.some(kind => geometry.kind === kind);

const projectedRows = (geometry: Exclude<ComputedGeometry, { kind: "point" }> | ProjectableValuePath) => {
  const fields = projectionFor(geometry);
  return fields && validatedRows(fields);
};

/** Read only the selected direct immutable root publication. Drawable
 * activation/limit flags do not describe immutable geometry values. */
export const immutableLinearEvaluationResultRows = (evaluation:EvaluationResult,
    target:import("@nuinuicad/nui-language").DslImmutableLinearEvaluationResultTarget):readonly DrawableResultRow[]|null=>{
  const value=currentOrdinaryGeometryValue(evaluation,target.occurrence);
  if(!value||value.kind!==target.publicationKind||!Number.isFinite(value.length)||value.length<=0)return null;
  if(target.publicationKind==="bezierCurve"){
    if(value.kind!=="bezierCurve"||!Array.isArray(value.segments)||value.segments.length!==1||!value.segments[0])return null;
    const {start,end,control1,control2}=value.segments[0];
    if(![start,end,control1,control2].every(point=>Number.isFinite(point?.x)&&Number.isFinite(point?.y))||
        start.x===end.x&&start.y===end.y)return null;
  }
  if(target.publicationKind==="arcLine"){
    if(value.kind!=="arcLine"||!Number.isFinite(value.radius)||value.radius<=0||
        !Number.isFinite(value.startAngleDeg)||!Number.isFinite(value.endAngleDeg)||
        value.startAngleDeg<0||value.endAngleDeg>=360||value.endAngleDeg-value.startAngleDeg!==90||
        value.sweepAngleDeg!==90||!Number.isFinite(value.startTangentAngleDeg)||!Number.isFinite(value.endTangentAngleDeg)||
        ![value.center,value.start,value.end].every(point=>Number.isFinite(point?.x)&&Number.isFinite(point?.y)))return null;
  }
  if(target.publicationKind==="polyline"){
    const closed=target.closed===true;
    if((target.closed!==undefined&&!closed)||value.kind!=="polyline"||value.closed!==closed||!Array.isArray(value.segments)||
        !Number.isSafeInteger(target.segmentCount)||target.segmentCount<(closed?3:1)||target.segmentCount>maximumSegments||
        value.segments.length!==target.segmentCount)return null;
    let prior=value.start;
    for(const segment of value.segments){
      if(!segment||!Number.isFinite(segment.length)||segment.length<=0||
          !Number.isFinite(segment.start?.x)||!Number.isFinite(segment.start?.y)||
          !Number.isFinite(segment.end?.x)||!Number.isFinite(segment.end?.y)||
          !prior||segment.start.x!==prior.x||segment.start.y!==prior.y||
          (closed&&segment.start.x===segment.end.x&&segment.start.y===segment.end.y))return null;
      prior=segment.end;
    }
    if(!prior||!value.end||prior.x!==value.end.x||prior.y!==value.end.y||
        (closed&&(!value.start||value.end.x!==value.start.x||value.end.y!==value.start.y)))return null;
  }
  const rows=projectedRows(value);
  return rows?.length===(target.publicationKind==="line"||target.publicationKind==="bezierCurve"?5:target.publicationKind==="arcLine"?10:6)?rows:null;
};

/** Read the exact successful materialization, not its later final shape.
 * A direct drawable read borrows the shape of the destination's construction
 * snapshot, while retaining the source ID and authored read stage in the proof. */
export const materializedLinearOperandEvaluationResultRows = (
  evaluation: EvaluationResult, target: DslMaterializedLinearOperandEvaluationResultTarget
): readonly DrawableResultRow[] | null => {
  const { elementId, role, source } = target;
  const destination=currentDrawable(evaluation,elementId,pathPublicationKinds);
  if (!destination) return null;
  const construction = runtimeDrawableAtStage(evaluation,elementId,["base"]);
  if (!construction || construction.elementId !== elementId || !isPathPublication(construction)) return null;
  if(source.kind==="moduleDrawable"){
    if(role!=="reference"||source.elementId===elementId||source.stagePath.length!==1||
      !currentModuleDrawableInstance(evaluation,source.instanceId)||construction.kind!=="line"||
      destination.kind!=="line"||!projectedRows(destination))return null;
    const current=currentDrawable(evaluation,source.elementId,["line"]);
    const base=runtimeDrawableAtStage(evaluation,source.elementId,["base"]);
    if(current?.kind!=="line"||base?.kind!=="line"||base.elementId!==source.elementId)return null;
    const rows=projectedRows(current),baseRows=projectedRows(base),stage=source.stagePath[0];
    if(rows?.length!==5||baseRows?.length!==5)return null;
    if(!source.recipeStage)return stage==="final"&&sameProjectedRows(rows,baseRows)&&sameProjectedRows(rows,projectedRows(construction))?rows:null;
    const recipeId=source.recipeStage.selectedRecipeId;
    if(stage==="base"?recipeId!==undefined:!recipeId)return null;
    // Collision aliases are only admitted by the exact compiler/graph receipt
    // proof for this moduleDrawable route, not by the generic stage reader.
    const selected=recipeId&&stage==="$recipe-prefix:"+recipeId?
      evaluation.transformationStageGeometry?.get(transformationStageKey(source.elementId,undefined,source.stagePath)):
      runtimeDrawableAtStage(evaluation,source.elementId,source.stagePath);
    if(selected?.kind!=="line"||selected.elementId!==source.elementId)return null;
    const selectedRows=projectedRows(selected);
    return selectedRows?.length===5&&sameProjectedRows(selectedRows,projectedRows(construction))?selectedRows:null;
  }
  if (source.kind === "drawable") {
    if (!source.elementId || source.elementId === elementId || source.stagePath.length !== 1) return null;
    const rows = projectedRows(construction);
    if (!rows) return null;
    const stage = source.stagePath[0]!;
    if (stage !== "base" && stage !== "final") {
      if (!/^\$prefix:\d+$/.test(stage)) return null;
      const publication=runtimeDrawableAtStage(evaluation,source.elementId,source.stagePath);
      if (!publication || !isPathPublication(publication) || publication.kind !== construction.kind ||
          publication.elementId !== source.elementId ||
          !sameProjectedRows(rows, projectedRows(publication))) return null;
    }
    return rows;
  }
  if (construction.kind !== "polyline" && construction.kind !== "arcLine") return null;
  const { occurrence } = source;
  const sourceId = occurrence.sourceStatementId;
  if (!sourceId || !isExactRootOccurrence(occurrence, sourceId)) return null;
  const publication = evaluation.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence));
  if (!publication || !isExactRootOccurrence(publication.occurrence, sourceId) || publication.value.kind !== construction.kind ||
      (publication.value.kind !== "polyline" && publication.value.kind !== "arcLine")) return null;
  const errors = evaluation.geometryValueErrors;
  if (errors && (errors.length > maximumErrors || errors.some(error => isExactRootOccurrence(error.occurrence, sourceId)))) return null;
  const constructionRows = projectedRows(construction);
  const operandRows = projectedRows(publication.value);
  return sameProjectedRows(constructionRows, operandRows) ? (role === "construction" ? constructionRows : operandRows) : null;
};

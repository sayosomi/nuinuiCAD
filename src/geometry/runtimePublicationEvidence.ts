import { parseGeneratedOccurrenceInputInspectionResult } from "./generatedOccurrenceInputInspection";
import { geometryValueOccurrenceKey, type GeometryValueOccurrence } from "@nuinuicad/nui-language";
import { evaluationResultToPayload, evaluationPayloadToResult, isComputedGeometryPublicationShape, isComputedGeometryValuePublicationShape, isMirrorCopyPreviewPublicationShape, isGeneratedOccurrencePublicationShape, isConsumedGeometryInputPublicationShape, ScalarOutputDecodeError, DrawingModifierInspectionDecodeError, type EvaluationPayload } from "./evaluationPayload";
import { equalFinite, isRuntimePublicationData } from "./runtimePublicationEquality";
import type { EvaluationResultWithDrawingModifierInspection } from "../model/drawingModifierInspectionRuntime";
import type { PreparedRustEvaluation } from "./rustEvaluationRunner";
import type { EvaluationResult } from "./evaluationTypes";

/** The publication is not the operation contract. This exhaustive inventory
 * records wire cardinality and the consumer of each native publication.
 * Each future field must be classified rather than silently ignored by a
 * newly written comparison. Map/Set order is not a drawing/evaluation clock. */
type PublicationRole = "geometry" | "value" | "stage" | "runtime-control" | "diagnostic" | "presentation" | "inspection";
type WireRowIdentity="elementId"|"key"|"occurrence"|"instanceId"|"controllerId"|"bindingKey"|"bindingId"|"versionId"|"self";
type PublicationField = {
  role: PublicationRole;
  /** Existing schema owner; finite-wire does not certify the domain shape. */
  validation: "drawable" | "instance-drawables" | "immutable-value" | "mirror-preview" | "generated-occurrences" | "specialized-decoder" | "finite-wire" | "primitive";
  required?: true;
  /** The existing structured Pick decoder already enforces this cardinality. */
  legacyCardinality?: true;
} & ({collection:"map"|"set";wireIdentity:WireRowIdentity}|{collection:"ordered"|"scalar";wireIdentity?:never});
export const runtimePublicationFields = {
  labelPresentation: { role: "presentation", collection: "scalar", validation: "finite-wire" },
  computedGeometry: { role: "geometry", collection: "map", wireIdentity: "elementId", legacyCardinality: true, validation: "drawable", required: true },
  mirrorCopyPreviews: { role: "geometry", collection: "map", wireIdentity: "elementId", legacyCardinality: true, validation: "mirror-preview" },
  transformationStageGeometry: { role: "stage", collection: "map", wireIdentity: "key", legacyCardinality: true, validation: "drawable" },
  computedGeometryValues: { role: "value", collection: "map", wireIdentity: "occurrence", legacyCardinality: true, validation: "immutable-value" },
  geometryValueErrors: { role: "diagnostic", collection: "ordered", validation: "finite-wire" },
  preMutationGeometry: { role: "stage", collection: "map", wireIdentity: "elementId", legacyCardinality: true, validation: "drawable" },
  consumedGeometryInputs: { role: "value", collection: "map", wireIdentity: "elementId", legacyCardinality: true, validation: "specialized-decoder" },
  geometryMutationExecutions: { role: "runtime-control", collection: "ordered", validation: "finite-wire" },
  instanceBaseGeometry: { role: "stage", collection: "map", wireIdentity: "instanceId", legacyCardinality: true, validation: "instance-drawables" },
  errors: { role: "diagnostic", collection: "ordered", validation: "finite-wire", required: true },
  warnings: { role: "diagnostic", collection: "ordered", validation: "finite-wire", required: true },
  evaluatedElementIds: { role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive", required: true },
  evaluationLimitIndex: { role: "runtime-control", collection: "scalar", validation: "primitive", required: true },
  effectiveVisibleElementIds: { role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive", required: true },
  calculationOnlyElementIds: { role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive" },
  effectiveEnabledElementIds: { role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive", required: true },
  effectiveDrawingModifierStrokes: { role: "geometry", collection: "map", wireIdentity: "elementId", legacyCardinality: true, validation: "finite-wire" },
  effectiveDrawingModifierResolutions: { role: "inspection", collection: "map", wireIdentity: "elementId", validation: "specialized-decoder" },
  conditionInactiveElementIds: { role: "runtime-control", collection: "set", wireIdentity: "self", legacyCardinality: true, validation: "primitive" },
  conditionEvaluationTraces: { role: "runtime-control", collection: "map", wireIdentity: "elementId", validation: "specialized-decoder" },
  dependencyActivationSelections: { role: "runtime-control", collection: "map", wireIdentity: "controllerId", validation: "specialized-decoder" },
  forGroupGeneratedRows: { role: "runtime-control", collection: "ordered", validation: "generated-occurrences" },
  moduleParameterOccurrences: { role: "runtime-control", collection: "map", wireIdentity: "bindingKey", legacyCardinality: true, validation: "finite-wire" },
  inspectionResult: { role: "inspection", collection: "scalar", validation: "specialized-decoder" },
  localLoopInspectionResult: { role: "inspection", collection: "scalar", validation: "specialized-decoder" },
  generatedLegacyRangeInspectionResult: { role: "inspection", collection: "scalar", validation: "specialized-decoder" },
  generatedOccurrenceInputInspectionResult: { role: "inspection", collection: "scalar", validation: "specialized-decoder" },
  moduleLoopInspectionBatchResult: { role: "inspection", collection: "scalar", validation: "specialized-decoder" },
  computedScalarBindings: { role: "value", collection: "map", wireIdentity: "bindingId", validation: "specialized-decoder" },
  computedScalarBindingVersions: { role: "value", collection: "map", wireIdentity: "versionId", validation: "specialized-decoder" },
} as const satisfies Record<keyof EvaluationPayload | keyof EvaluationResultWithDrawingModifierInspection, PublicationField>;

type PublicationKey = keyof typeof runtimePublicationFields;
const fields = Object.keys(runtimePublicationFields) as PublicationKey[];
const fieldPolicy = (field: PublicationKey): PublicationField => runtimePublicationFields[field];
const sameCardinality = (raw: EvaluationPayload, result: EvaluationResultWithDrawingModifierInspection, field: PublicationKey) => {
  const wire = raw[field], decoded = result[field];
  return (wire == null ? 0 : Array.isArray(wire) ? wire.length : -1) ===
    (decoded === undefined ? 0 : decoded instanceof Map || decoded instanceof Set ? decoded.size : -2);
};

/** Preserve existing registered Pick admission while moving its decoding
 * boundary to the shared owner. The stricter evidence below is not yet an
 * authorization rule; it has independent failure tests before migration. */
export const decodeRuntimePublicationWithLegacyCardinality = (raw: EvaluationPayload) => {
  const result = evaluationPayloadToResult(raw);
  const required = [raw.computedGeometry, raw.evaluatedElementIds, raw.effectiveEnabledElementIds, raw.effectiveVisibleElementIds];
  if (required.some(rows => !Array.isArray(rows)) || fields.some(field => fieldPolicy(field).legacyCardinality && !sameCardinality(raw, result, field))) {
    throw Error("Duplicate structured Pick publication");
  }
  return result;
};

export type PublicationRefusal =
  | { status: "malformed-publication"; field?: PublicationKey }
  | { status: "duplicate-publication"; field: PublicationKey }
  | { status: "stale-request" }
  | { status: "ineligible-input" }
  | { status: "input-mismatch" }
  | { status: "replay-mismatch"; fields: PublicationKey[] }
  | { status: "evaluation-failed" };

// Strict observations must not silently lose unexpected wire wrapper or
// nested metadata during decode. The existing encoder is the canonical
// inverse, including specialized output schemas. The inventory identifies
// unordered collections, so row order remains deliberately immaterial.
const wireKey=(row:unknown,identity:WireRowIdentity):string|undefined=>{
  if(identity==="self")return typeof row==="string"?row:undefined;
  if(!row||typeof row!=="object"||Array.isArray(row))return undefined;
  const value=Object.getOwnPropertyDescriptor(row,identity)?.value;
  if(identity==="occurrence")return value&&typeof value==="object"?geometryValueOccurrenceKey(value as GeometryValueOccurrence):undefined;
  return typeof value==="string"&&value.length?value:undefined;
};
const losslessWireField=(raw:EvaluationPayload,encoded:EvaluationPayload,field:PublicationKey):boolean=>{
  const policy=fieldPolicy(field),before=raw[field],after=encoded[field];
  // Optional empty channels have two documented wire representations.
  // Same-request replay separately retains raw presence and cardinality.
  if(before===undefined||after===undefined)return before===after||!policy.required&&
    (before===undefined?Array.isArray(after)&&after.length===0:Array.isArray(before)&&before.length===0);
  if(policy.collection==="scalar"||policy.collection==="ordered")return equalFinite(before,after);
  if(!policy.wireIdentity||!Array.isArray(before)||!Array.isArray(after)||before.length!==after.length)return false;
  const index=new Map<string,unknown>();
  for(const row of after){const key=wireKey(row,policy.wireIdentity);if(key===undefined||index.has(key))return false;index.set(key,row);}
  const seen=new Set<string>();
  for(const row of before){const key=wireKey(row,policy.wireIdentity);if(key===undefined||seen.has(key)||!index.has(key)||!equalFinite(row,index.get(key)))return false;seen.add(key);}
  return seen.size===index.size;
};

type DecodedPublication = { status: "decoded"; result: EvaluationResultWithDrawingModifierInspection } | PublicationRefusal;

/** Validate the canonical decoded collection and finite row shapes before
 * any direct result projection. The same schema owner guards both native
 * wire decoding and independently supplied schedule evidence. A map-shaped
 * iterable or duplicate array must never become a Map by normalization. */
export const validateDecodedRuntimePublication=(result:EvaluationResultWithDrawingModifierInspection):{status:"valid-decoded-publication"}|PublicationRefusal=>{
  try{
    if(!result||Object.getPrototypeOf(result)!==Object.prototype||
      Reflect.ownKeys(result).some(key=>typeof key!=="string"||!Object.hasOwn(runtimePublicationFields,key)||
        (!Object.hasOwn(Object.getOwnPropertyDescriptor(result,key)??{},"value")||!Object.getOwnPropertyDescriptor(result,key)?.enumerable)))return {status:"malformed-publication"};
  }catch{return {status:"malformed-publication"};}
  for(const field of fields){
    const {collection,validation,required}=fieldPolicy(field);
    const malformed=()=>({status:"malformed-publication",field} as const);
    try{
      const table=Object.getOwnPropertyDescriptor(result,field)?.value;
      if(table===undefined){if(required)return malformed();continue;}
      if(collection==="map"&&(!(table instanceof Map)||Object.getPrototypeOf(table)!==Map.prototype||Reflect.ownKeys(table).length||
        [...table.keys()].some(key=>typeof key!=="string"||key.length===0)))return malformed();
      if(collection==="set"&&(!(table instanceof Set)||Object.getPrototypeOf(table)!==Set.prototype||Reflect.ownKeys(table).length||
        [...table].some(id=>typeof id!=="string"||!id)))return malformed();
      if(collection==="ordered"&&!Array.isArray(table))return malformed();
      // Reject non-finite values and malformed nested collections before any
      // schedule projector can replace numeric magnitude or rebuild a map.
      if(!isRuntimePublicationData(table))return malformed();
      if(field==="evaluationLimitIndex"&&(typeof table!=="number"||!Number.isSafeInteger(table)||table<0))return malformed();
      if(validation==="drawable"&&(!(table instanceof Map)||[...table.values()].some(row=>!isComputedGeometryPublicationShape(row))))return malformed();
      if(validation==="instance-drawables"&&(!(table instanceof Map)||[...table.values()].some(rows=>
        !Array.isArray(rows)||rows.some(row=>!isComputedGeometryPublicationShape(row)))))return malformed();
      if(validation==="immutable-value"&&(!(result.computedGeometryValues instanceof Map)||[...result.computedGeometryValues.values()].some(row=>
        !row||!isComputedGeometryValuePublicationShape(row.value))))return malformed();
      if(validation==="mirror-preview"&&(!(table instanceof Map)||[...table.values()].some(row=>!isMirrorCopyPreviewPublicationShape(row))))return malformed();
      if(validation==="generated-occurrences"&&!isGeneratedOccurrencePublicationShape(table))return malformed();
      if(field==="generatedOccurrenceInputInspectionResult"&&!parseGeneratedOccurrenceInputInspectionResult(table))return malformed();
      if(field==="consumedGeometryInputs"&&(!(table instanceof Map)||[...table].some(([id,row])=>
        !isConsumedGeometryInputPublicationShape(row)||row.elementId!==id||result.computedGeometry.get(id)?.kind!=="point")))return malformed();
    }catch{return malformed();}
  }
  return {status:"valid-decoded-publication"};
};

/** Audit the complete wire cardinality before any Map/Set may erase rows.
 * Existing specialized parsers still own the schema for their fields.
 * This receipt proves decoding, NOT completeness against compiler owners. */
export const inspectRuntimePublication = (raw: EvaluationPayload): DecodedPublication => {
  try{
    // Read own enumerable data descriptors before any field lookup. Build
    // the decoder input with no prototype so absent optional fields cannot
    // be supplied by inheritance (nor execute an inherited getter).
    if(!raw||Object.getPrototypeOf(raw)!==Object.prototype)return {status:"malformed-publication"};
    const ownRaw=Object.create(null) as EvaluationPayload;
    for(const field of Reflect.ownKeys(raw)){
      if(typeof field!=="string"||!Object.hasOwn(runtimePublicationFields,field))return {status:"malformed-publication"};
      const descriptor=Object.getOwnPropertyDescriptor(raw,field);
      if(!descriptor||!descriptor.enumerable||!Object.hasOwn(descriptor,"value"))return {status:"malformed-publication"};
      Reflect.set(ownRaw,field,descriptor.value);
    }
    for(const field of fields){
      const policy=fieldPolicy(field),value=ownRaw[field];
      if(policy.required&&(value===undefined||policy.collection!=="scalar"&&!Array.isArray(value)))
        return {status:"malformed-publication",field};
      if(value!==undefined&&policy.collection!=="scalar"&&!Array.isArray(value))return {status:"malformed-publication",field};
      if(!isRuntimePublicationData(value,false))return {status:"malformed-publication",field};
    }
    if(!Number.isSafeInteger(ownRaw.evaluationLimitIndex)||ownRaw.evaluationLimitIndex<0)return {status:"malformed-publication",field:"evaluationLimitIndex"};
    const result = evaluationPayloadToResult(ownRaw);
    const schema=validateDecodedRuntimePublication(result);
    if(schema.status!=="valid-decoded-publication")return schema;
    for (const field of fields) {
      const {collection}=fieldPolicy(field);
      if ((collection === "map" || collection === "set") && !sameCardinality(ownRaw, result, field)) {
        return { status: "duplicate-publication", field };
      }
      if (collection === "scalar" && ownRaw[field] !== undefined && result[field] === undefined) {
        return { status: "malformed-publication", field };
      }
    }
    const canonical=evaluationResultToPayload(result);
    for(const field of fields)if(!losslessWireField(ownRaw,canonical,field))return {status:"malformed-publication",field};
    return { status: "decoded", result };
  } catch (error) {
    // Reuse the specialized parser's positive duplicate classification
    // without reimplementing its key or schema rules in this adapter.
    if ((error instanceof ScalarOutputDecodeError || error instanceof DrawingModifierInspectionDecodeError) &&
      error.duplicatePublicationField) return {status:"duplicate-publication",field:error.duplicatePublicationField};
    return { status: "malformed-publication" };
  }
};

/** Exact same-request native replay is a consistency observation, never an
 * authenticity or edit-approval token. A consistently fabricated transport
 * result can repeat; migration must independently prove compiler census and
 * operation semantics before removing any existing admission check. */
export const compareRuntimeReplay = (
  original: EvaluationResultWithDrawingModifierInspection,
  replay: EvaluationResultWithDrawingModifierInspection
): { status: "repeatable" } | Extract<PublicationRefusal, { status: "replay-mismatch" }> => {
  const differences = fields.filter(field => !equalFinite(original[field], replay[field]));
  return differences.length ? { status: "replay-mismatch", fields: differences } : { status: "repeatable" };
};

/** Reuse the Host's independently rebuilt prepared input. The host supplies
 * its own exact graph/input comparison and freshness fence; this function
 * neither recompiles nor substitutes a different evaluation engine. */
export const replayCurrentPreparedRuntime = async (
  original: PreparedRustEvaluation,
  rebuilt: PreparedRustEvaluation,
  evaluate: (prepared: PreparedRustEvaluation) => Promise<EvaluationResult>,
  current: () => boolean,
  sameInput: (a: PreparedRustEvaluation["input"], b: PreparedRustEvaluation["input"]) => boolean
): Promise<{ status: "replayed"; result: EvaluationResult } | PublicationRefusal> => {
  if (!current()) return { status: "stale-request" };
  if (!original.rustEligible || !rebuilt.rustEligible) return { status: "ineligible-input" };
  if (!sameInput(original.input, rebuilt.input)) return { status: "input-mismatch" };
  try {
    const result = await evaluate(rebuilt);
    return current() ? { status: "replayed", result } : { status: "stale-request" };
  } catch {
    return { status: "evaluation-failed" };
  }
};

const observationBrand = Symbol("runtime-publication-observation");
export type RuntimePublicationObservation = {
  readonly [observationBrand]: true;
  readonly request: object;
  readonly result: EvaluationResultWithDrawingModifierInspection;
};
type ObservationRecord = {
  prepared: PreparedRustEvaluation;
  input: PreparedRustEvaluation["input"];
  payload: EvaluationPayload;
  raw: EvaluationPayload;
  snapshot: EvaluationResultWithDrawingModifierInspection;
  current: () => boolean;
};
const observations = new WeakMap<RuntimePublicationObservation, ObservationRecord>();

/** Bind the decoded observation to this request, its prepared input and
 * exact wire data. The owner supplies a request-scoped freshness predicate.
 * The private snapshots make mutation of the input/raw/result detectable;
 * they do not make an arbitrary evaluator callback trustworthy. */
export const observeRuntimePublication = (
  request: object,
  prepared: PreparedRustEvaluation,
  payload: EvaluationPayload,
  current: () => boolean
): { status: "observed"; observation: RuntimePublicationObservation } | PublicationRefusal => {
  if (!current()) return { status: "stale-request" };
  if (!prepared.rustEligible) return { status: "ineligible-input" };
  const decoded = inspectRuntimePublication(payload);
  if (decoded.status !== "decoded") return decoded;
  if (!current()) return { status: "stale-request" };
  try {
    const observation: RuntimePublicationObservation = Object.freeze({
      [observationBrand]: true as const, request, result: decoded.result
    });
    observations.set(observation, {
      prepared, input: structuredClone(prepared.input), payload, raw: structuredClone(payload),
      snapshot: structuredClone(decoded.result), current
    });
    return { status: "observed", observation };
  } catch {
    return { status: "malformed-publication" };
  }
};

export const compareObservedRuntimeReplay = (
  original: RuntimePublicationObservation,
  replay: RuntimePublicationObservation
): { status: "repeatable" } | PublicationRefusal => {
  const before = observations.get(original), after = observations.get(replay);
  if (!before || !after || original === replay || original.request !== replay.request ||
      !before.current() || !after.current()) return { status: "stale-request" };
  if (!before.prepared.rustEligible || !after.prepared.rustEligible) return { status: "ineligible-input" };
  if (!equalFinite(before.prepared.input, before.input) ||
      !equalFinite(after.prepared.input, after.input) || !equalFinite(before.input, after.input)) {
    return { status: "input-mismatch" };
  }
  if (!isRuntimePublicationData(before.payload,false)||!isRuntimePublicationData(after.payload,false)||
      validateDecodedRuntimePublication(original.result).status!=="valid-decoded-publication"||
      validateDecodedRuntimePublication(replay.result).status!=="valid-decoded-publication"||
      !equalFinite(before.payload, before.raw) || !equalFinite(after.payload, after.raw) ||
      !equalFinite(original.result, before.snapshot) || !equalFinite(replay.result, after.snapshot)) {
    return { status: "malformed-publication" };
  }
  // Canonical Map decoding intentionally merges absent and empty optional
  // collections. A same-request replay must retain wire presence as well;
  // later operation contracts decide when absence is independently valid.
  const differences=fields.filter(field=>(before.raw[field]===undefined)!==(after.raw[field]===undefined));
  const replayResult=compareRuntimeReplay(original.result, replay.result);
  if(replayResult.status==="replay-mismatch")differences.push(...replayResult.fields);
  return differences.length?{status:"replay-mismatch",fields:[...new Set(differences)]}:{status:"repeatable"};
};

import type { ComputedOffsetLineSegment } from "../types/geometry";
import { lineTangentAngles, offsetLineEndpointMeasurements } from "./lineMeasurements";
import { normalizeEvaluationPayloadForComparison } from "./evaluationParityNormalization";

/** Existing independent construction-publication arithmetic sanity bound.
 * Never use this as an identity, key census, branch or unchanged-runtime
 * comparison. Exact native witness comparisons remain exact. */
export const finiteArithmeticPublicationMatches = (expected: number, actual: number): boolean =>
  Number.isFinite(expected) &&
  Number.isFinite(actual) &&
  Math.abs(expected - actual) <= Math.max(1e-10, Math.abs(expected) * Number.EPSILON * 4);

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

const derived=(row:Record<string,unknown>):Record<string,unknown>|null=>{
  if(row.kind==="line"&&record(row.start)&&record(row.end)){
    return lineTangentAngles(row.start as {x:number;y:number},row.end as {x:number;y:number});
  }
  if((row.kind==="offsetLine"||row.kind==="joinedPath"||row.kind==="polyline")&&Array.isArray(row.segments)&&row.segments.length){
    const {startTangentAngleDeg,endTangentAngleDeg}=offsetLineEndpointMeasurements(row.segments as ComputedOffsetLineSegment[]);
    return {startTangentAngleDeg,endTangentAngleDeg};
  }
  return null;
};

/** Compare the independently constructed receiver to the native publication.
 * Coordinates have floating point parity tolerance, not identity tolerance.
 * Every expected construction field, including anchors, other numeric
 * fields, and Bézier knot controls, is required. Native may attach extra
 * presentation metadata, which cannot replace a required field. */
export const sameConstructionPublication=(expected:unknown,actual:unknown):boolean=>{
  if(typeof expected==="number")return typeof actual==="number"&&finiteArithmeticPublicationMatches(expected,actual);
  if(Array.isArray(expected))return Array.isArray(actual)&&expected.length===actual.length&&
    expected.every((item,index)=>sameConstructionPublication(item,actual[index]));
  const value=record(expected),native=record(actual);
  if(value){
    if(!native)return false;
    const mismatched=Object.entries(value).filter(([key,item])=>!Object.hasOwn(native,key)||!sameConstructionPublication(item,native[key]));
    if(!mismatched.length)return true;
    // Endpoint angles are ill-conditioned for short primitives:
    // even already-validated endpoint arithmetic can amplify rounding.
    // Check derived measurements against each frame's own primitives,
    // instead of increasing coordinate or angular tolerances.
    if(native.kind!==value.kind)return false;
    try{
      const referenceMetrics=derived(value),actualMetrics=derived(native);
      return !!referenceMetrics&&!!actualMetrics&&mismatched.every(([key,item])=>
        Object.hasOwn(native,key)&&Object.hasOwn(referenceMetrics,key)&&Object.hasOwn(actualMetrics,key)&&
        sameConstructionPublication(referenceMetrics[key],item)&&sameConstructionPublication(actualMetrics[key],native[key]));
    }catch{return false;}
  }
  return expected===actual;
};

/** The existing product parity precision is only a preliminary arithmetic
 * sanity check for an independently recompiled native witness. It is never
 * an exact identity, native publication, or unchanged-runtime proof. */
export const witnessedArithmeticSanityMatches=(expected:unknown,actual:unknown):boolean=>{
  if(typeof expected==="number"||typeof actual==="number"){
    if(typeof expected!=="number"||typeof actual!=="number"||!Number.isFinite(expected)||!Number.isFinite(actual))return false;
    if(Object.is(expected,actual))return true;
    const a=normalizeEvaluationPayloadForComparison(expected),b=normalizeEvaluationPayloadForComparison(actual);
    return typeof a==="number"&&typeof b==="number"&&Number.isFinite(a)&&Number.isFinite(b)&&a===b;
  }
  if(Array.isArray(expected)||Array.isArray(actual))return Array.isArray(expected)&&Array.isArray(actual)&&expected.length===actual.length&&
    expected.every((item,index)=>witnessedArithmeticSanityMatches(item,actual[index]));
  const a=record(expected),b=record(actual);
  if(!a||!b)return expected===actual;
  const keys=Object.keys(a).filter(key=>a[key]!==undefined);
  if(keys.length!==Object.keys(b).filter(key=>b[key]!==undefined).length||keys.some(key=>!Object.hasOwn(b,key)))return false;
  const differences=keys.filter(key=>!witnessedArithmeticSanityMatches(a[key],b[key]));
  if(!differences.length)return true;
  if(a.kind!==b.kind)return false;
  try{
    const referenceMetrics=derived(a),actualMetrics=derived(b);
    if(!referenceMetrics||!actualMetrics)return false;
    // Rust's geometry-angle normalization explicitly maps angles within
    // CIRCLE_EPSILON (1e-9 degrees) of a full turn to zero. This is a
    // representation check on a derived angle, not a scalar DSL comparison.
    const metricMatches=(metric:unknown,publication:unknown)=>sameConstructionPublication(metric,publication)||
      typeof metric==="number"&&publication===0&&(Math.abs(metric)<1e-9||Math.abs(360-metric)<1e-9);
    return differences.every(key=>Object.hasOwn(referenceMetrics,key)&&Object.hasOwn(actualMetrics,key)&&
      metricMatches(referenceMetrics[key],a[key])&&metricMatches(actualMetrics[key],b[key]));
  }catch{return false;}
};

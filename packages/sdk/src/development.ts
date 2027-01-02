// Explicit test/host initialization; never imported by authored drafting modules.
export { createPolylineContourWitness,type PolylineContourWitness,type PolylineContourTransform,polarConversionWitness, initializeGeometryWasm, sweepNativePathReferences, disposeNativePathReferences, nativePathReferenceStats, ordinaryPathCertificateStats } from './binding.ts'
export { ensureOrdinaryPathCertificate, inspectBezierEvidence, inspectArcEvidence, traceSourceCall, tracePresentationCall, traceSourceBinding, traceSourceArrayMap, captureNumericDragPoint, sourceBindingLeaves, runCanvas, canvasGeometry, canvasBodyKeys, compactGroupIndex, canvasGroupCapture } from './geometry.ts'

import { finite } from './binding.ts'
export function finiteStepOperand(value:number){return finite(value,'Step operand')}
export { endpointStepOperands, tangentStepOperands, stationStepOperands, captureStationProducer, stationGeometryKey, runReusableEvaluation, runNumericDragEvaluation, readNumericDragLiteral, serializeTransientGeometry, beginSourceEvaluation, endSourceEvaluation, canvasPairOccurrence, captureLayerPublication, serializeSourceResult, captureColdComputedPoint } from './part-reuse.ts'
export type { StationGeometry, CurveSideStepValues, CurveSideStepTarget, TangentDragTarget, StationDragTarget, StationDragValues, PartTrace, SpreadAngleInvocation, SourceOutput, SourceBindingObservation, BindingReference, SourceUse, SourceInspection, BindingInspection, ComputedBindingReveal, ComputedBindingCandidate, InspectionValue, SourceOccurrence, SourceInvocation, NumericDragTarget, NumericDragValues, PolarDragTarget, PolarDragValues, PolarEvidence, BezierDragTarget, BezierHandle, BezierEvidence, BezierDragValues } from './part-reuse.ts'
export type { SourceRecordShape, CanvasGeometry, CanvasJoinedPrimitive, CanvasPosition, CanvasCubic } from './geometry.ts'
export { demand, finiteStepChoices } from './geometry.ts'
export type { DemandReceipt, DemandWorkEvidence, ColdProbeTarget, ColdProbeReceipt, DemandSourceObservation, AggregateSourceLeaf, AggregateTransformEvidence } from './demand.ts'

export {encodeDemandReceipt,decodeDemandReceipt,encodeColdProbeReceipt,decodeColdProbeReceipt,DEMAND_WIRE_BYTES,DEMAND_WIRE_MAX_UNIQUE_NODES} from './demand-wire.ts'

export {needsDemandPathData,demandPathDataDigest,demandPathSha256} from './demand-path-data.ts'

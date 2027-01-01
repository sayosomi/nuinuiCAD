// Explicit test/host initialization; never imported by authored drafting modules.
export { initializeGeometryWasm, sweepNativePathReferences, disposeNativePathReferences, nativePathReferenceStats, ordinaryPathCertificateStats } from './binding.ts'
export { ensureOrdinaryPathCertificate, inspectBezierEvidence, inspectArcEvidence, traceSourceCall, traceSourceBinding, traceSourceArrayMap, captureNumericDragPoint, sourceBindingLeaves, runCanvas, canvasGeometry, canvasBodyKeys, compactGroupIndex, canvasGroupCapture } from './geometry.ts'

export { captureStationProducer, stationGeometryKey, runReusableEvaluation, runNumericDragEvaluation, readNumericDragLiteral, serializeTransientGeometry, beginSourceEvaluation, endSourceEvaluation, canvasPairOccurrence, serializeSourceResult } from './part-reuse.ts'
export type { StationGeometry, CurveSideStepValues, CurveSideStepTarget, TangentDragTarget, StationDragTarget, StationDragValues, PartTrace, SpreadAngleInvocation, SourceOutput, BindingReference, SourceUse, SourceInspection, BindingInspection, InspectionValue, SourceOccurrence, SourceInvocation, NumericDragTarget, NumericDragValues, PolarDragTarget, PolarDragValues, PolarEvidence, BezierDragTarget, BezierHandle, BezierEvidence, BezierDragValues } from './part-reuse.ts'
export type { CanvasGeometry, CanvasJoinedPrimitive, CanvasPosition, CanvasCubic } from './geometry.ts'

// Explicit test/host initialization; never imported by authored drafting modules.
export { initializeGeometryWasm } from './binding.ts'
export { inspectBezierEvidence, traceSourceCall, traceSourceBinding, traceSourceArrayMap, sourceBindingLeaves, runCanvas, canvasGeometry } from './geometry.ts'

export { runReusableEvaluation, beginSourceEvaluation, endSourceEvaluation, serializeSourceResult } from './part-reuse.ts'
export type { PartTrace, SourceOutput, BindingReference, SourceUse, SourceOccurrence } from './part-reuse.ts'
export type { CanvasGeometry, CanvasPosition, CanvasCubic } from './geometry.ts'

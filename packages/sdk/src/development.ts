// Explicit test/host initialization; never imported by authored drafting modules.
export { initializeGeometryWasm } from './binding.ts'
export { inspectBezierEvidence, traceSourceCall } from './geometry.ts'

export { runReusableEvaluation, beginSourceEvaluation, endSourceEvaluation, serializeSourceResult } from './part-reuse.ts'
export type { PartTrace, SourceOutput } from './part-reuse.ts'

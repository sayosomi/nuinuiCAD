// Explicit test/host initialization; never imported by authored drafting modules.
export { initializeGeometryWasm } from './binding.ts'
export { inspectBezierEvidence } from './geometry.ts'

export { runReusableEvaluation } from './part-reuse.ts'
export type { PartTrace } from './part-reuse.ts'

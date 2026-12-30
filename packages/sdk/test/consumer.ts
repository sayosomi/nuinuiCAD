// Standalone test host. A test copies only the SDK and synthetic examples,
// with no legacy compiler, native process or other project dependencies.
import { readFileSync } from 'node:fs'
import { initializeGeometryWasm, inspectBezierEvidence } from '@nuinuicad/sdk/development'
import { drawMeasuredHand } from '../examples/measure.ts'
const location = process.env.NUI_GEOMETRY_WASM
if (!location) throw new Error('Set NUI_GEOMETRY_WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(location)))
const cases: { x: number; y: number; width: number }[] = JSON.parse(process.argv[2] ?? '[]')
const results = cases.map(input => {
  const result = drawMeasuredHand(input)
  return { ...result, evidence: inspectBezierEvidence(result.hand.curve) }
})
console.log(JSON.stringify(results))

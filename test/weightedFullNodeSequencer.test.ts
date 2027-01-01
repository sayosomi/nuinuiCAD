// @vitest-environment node
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { planWeightedFullNode, readWeightManifest } from '../scripts/ci/weightedFullNodeSequencer'

const root=resolve('/synthetic-full-node')
const spec=(file:string,project='main',pool='forks')=>({moduleId:resolve(root,file),project:{name:project},pool})
const data=(durationsMs:Record<string,number>)=>readWeightManifest({schemaVersion:1,sourceRun:1,sourceTree:'a'.repeat(40),durationsMs})

test('weighted Full Node shards preserve actual specification identity and include unknown and multi-project files',()=>{
  const manifest=data({'a.test.ts':90,'b.test.ts':10,'c.test.ts':20,'unselected.test.ts':500})
  const files=[spec('a.test.ts'),spec('b.test.ts'),spec('c.test.ts'),spec('new.test.ts'),spec('a.test.ts','second'),spec('a.test.ts','main','typecheck')]
  const plan=planWeightedFullNode(files,root,3,manifest)
  const union=plan.flatMap(lane=>lane.files)
  assert.equal(union.length,files.length)
  assert.equal(new Set(union).size,files.length)
  assert(files.every(file=>union.includes(file)))
  assert.equal(plan.reduce((n,lane)=>n+lane.unknown,0),1)
  assert.deepEqual(planWeightedFullNode([...files].reverse(),root,3,manifest),plan)
  assert(plan.every(lane=>lane.files.length))
})

test('weighted Full Node rejects duplicate, outside-root, malformed hints and invalid shard count',()=>{
  const manifest=data({'a.test.ts':90})
  assert.throws(()=>planWeightedFullNode([spec('a.test.ts'),spec('a.test.ts')],root,2,manifest),/Duplicate/)
  assert.throws(()=>planWeightedFullNode([{...spec('a.test.ts'),moduleId:resolve(root,'../outside.test.ts')}],root,1,manifest),/outside root/)
  assert.throws(()=>planWeightedFullNode([spec('a.test.ts')],root,2,manifest),/Invalid Full Node shard count/)
  for(const weights of [{},{'a.test.ts':0},{'a.test.ts':NaN},{'../a.test.ts':1},{'/a.test.ts':1},{'a.test.ts':1.5}]) {
    assert.throws(()=>data(weights),/Invalid Full Node file weight/)
  }
})

test('actual historical Full Node weight roster remains complete in deterministic six-way assignment',()=>{
  const manifest=readWeightManifest(JSON.parse(readFileSync(resolve('scripts/ci/full-node-shard-weights.json'),'utf8')))
  const files=Object.keys(manifest.durationsMs).map(file=>spec(file))
  const plan=planWeightedFullNode(files,root,6,manifest)
  assert.equal(plan.flatMap(lane=>lane.files).length,files.length)
  assert.equal(new Set(plan.flatMap(lane=>lane.files)).size,files.length)
  assert.equal(plan.reduce((n,lane)=>n+lane.unknown,0),0)
  // The algorithm is not a CI time quota: test only its exact greedy bound
  // and membership, independent of whatever timings a runner observes.
  const largest=Math.max(...Object.values(manifest.durationsMs))
  const estimates=plan.map(lane=>lane.weightMs)
  assert(Math.max(...estimates)-Math.min(...estimates)<=largest)
})

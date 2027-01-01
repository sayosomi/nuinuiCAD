import { readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { BaseSequencer } from 'vitest/node'

type RuntimeSpec = { moduleId: string; project: { name: string }; pool: string }
type WeightManifest = { schemaVersion: 1; sourceRun: number; sourceTree: string; durationsMs: Record<string, number> }

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

export function readWeightManifest(value: unknown): WeightManifest {
  if (!value || typeof value !== 'object') throw Error('Invalid Full Node weight manifest')
  const data = value as Partial<WeightManifest>
  if (data.schemaVersion !== 1 || !Number.isSafeInteger(data.sourceRun) || data.sourceRun! <= 0 ||
      typeof data.sourceTree !== 'string' || !/^[0-9a-f]{40}$/.test(data.sourceTree) ||
      !data.durationsMs || typeof data.durationsMs !== 'object' || Array.isArray(data.durationsMs)) {
    throw Error('Invalid Full Node weight manifest identity')
  }
  const rows = Object.entries(data.durationsMs)
  if (!rows.length || rows.some(([file, weight]) => !file || isAbsolute(file) || file.includes('\\') ||
      file.split('/').some(part => !part || part === '.' || part === '..') ||
      !Number.isSafeInteger(weight) || weight < 1)) throw Error('Invalid Full Node file weight')
  return data as WeightManifest
}

// Weight is solely a scheduling hint. Every actual discovered specification
// remains in exactly one shard, including new files and files in other pools.
export function planWeightedFullNode<T extends RuntimeSpec>(
  files: readonly T[], root: string, count: number, manifest: WeightManifest
) {
  if (!Number.isSafeInteger(count) || count < 1 || count > files.length) throw Error('Invalid Full Node shard count')
  const weights = readWeightManifest(manifest).durationsMs
  const observed = Object.values(weights).sort((a,b)=>a-b)
  const fallback = observed[Math.floor((observed.length-1)*0.75)]!
  const seen = new Set<string>()
  const rows = files.map(spec => {
    const path = relative(root,spec.moduleId).split(sep).join('/')
    if (!path || isAbsolute(path) || path.split('/').some(part=>!part || part === '.' || part === '..')) {
      throw Error('Full Node specification outside root')
    }
    const key = JSON.stringify([spec.project.name,spec.pool,path])
    if (seen.has(key)) throw Error('Duplicate Full Node specification: '+key)
    seen.add(key)
    const known = Object.hasOwn(weights,path)
    return {spec,key,weight:known?weights[path]!:fallback,known}
  }).sort((a,b)=>b.weight-a.weight||compare(a.key,b.key))
  const shards = Array.from({length:count},()=>({files:[] as T[],weightMs:0,unknown:0}))
  for (const row of rows) {
    let target=0
    for(let i=1;i<shards.length;i++){
      if(shards[i]!.weightMs<shards[target]!.weightMs ||
         (shards[i]!.weightMs===shards[target]!.weightMs&&shards[i]!.files.length<shards[target]!.files.length))target=i
    }
    const shard=shards[target]!
    shard.files.push(row.spec);shard.weightMs+=row.weight;if(!row.known)shard.unknown++
  }
  if (shards.some(shard=>!shard.files.length)||shards.reduce((n,shard)=>n+shard.files.length,0)!==files.length) {
    throw Error('Incomplete Full Node shard assignment')
  }
  return shards
}

export class WeightedFullNodeSequencer extends BaseSequencer {
  override async shard(files: Parameters<BaseSequencer['shard']>[0]) {
    const {root,shard}=this.ctx.config
    if(!shard||!Number.isSafeInteger(shard.index)||shard.index<1||shard.index>shard.count)throw Error('Invalid Full Node shard index')
    const manifest=readWeightManifest(JSON.parse(readFileSync(resolve(root,'scripts/ci/full-node-shard-weights.json'),'utf8')))
    const plan=planWeightedFullNode(files,root,shard.count,manifest)
    console.log('Full Node balance evidence:',JSON.stringify({
      sourceRun:manifest.sourceRun,sourceTree:manifest.sourceTree,index:shard.index,
      lanes:plan.map(({files,weightMs,unknown})=>({files:files.length,estimatedSuiteMs:weightMs,unknown}))
    }))
    return plan[shard.index-1]!.files
  }
}

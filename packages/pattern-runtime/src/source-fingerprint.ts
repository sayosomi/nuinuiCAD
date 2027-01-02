import { createHash } from 'node:crypto'

export function sourceFingerprint(sources: ReadonlyMap<string,string>):string {
  return createHash('sha256').update(JSON.stringify(
    [...sources.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))).digest('hex')
}

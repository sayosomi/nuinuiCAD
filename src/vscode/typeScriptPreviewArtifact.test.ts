// @vitest-environment node
import {createHash} from 'node:crypto'
import {describe,it,expect} from 'vitest'
import {PreviewArtifactReceiver,PreviewArtifactSender} from './typeScriptPreviewArtifact'
const docA='00000000-0000-4000-8000-000000000001',docB='00000000-0000-4000-8000-000000000002'
const bytes=[0,97,115,109,1,0,0,0]
const digest=async (data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
const sha256=createHash('sha256').update(Uint8Array.from(bytes)).digest('hex')
const key={documentId:docA,sha256}
const request=(generation:number,sourceFingerprint='source'+generation)=>({generation,sourceFingerprint})

describe('ordinary Canvas immutable artifact custody',()=>{
  it('only references bytes after exact ordinary acceptance, one seed after missing custody, and no cross-document acknowledgment',()=>{
    const sender=new PreviewArtifactSender(sha256,bytes)
    expect(sender.offer(request(1))).toBeUndefined()
    expect(sender.ready(docA)).toBe(true)
    const first=sender.offer(request(1))!
    expect(first.seed).toEqual(bytes)
    expect(sender.confirm(request(1,'wrong'),key)).toBe(false)
    expect(sender.confirm(request(2),key)).toBe(false)
    expect(sender.confirm(request(1),{...key,documentId:docB})).toBe(false)
    expect(sender.confirm(request(1),{...key,sha256:'0'.repeat(64)})).toBe(false)
    expect(sender.missing(request(1),key)).toBeUndefined() // no retry of a seed
    sender.invalidate()
    expect(sender.confirm(request(1),key)).toBe(false)
    expect(sender.offer(request(2))?.seed).toEqual(bytes)
    expect(sender.confirm(request(2),key)).toBe(true)
    expect(sender.offer(request(3))).toEqual({key})
    expect(sender.missing(request(3,'wrong'),key)).toBeUndefined()
    expect(sender.missing(request(3),{...key,documentId:docB})).toBeUndefined()
    expect(sender.missing(request(3),key)?.seed).toEqual(bytes)
    expect(sender.missing(request(3),key)).toBeUndefined()
    expect(sender.confirm(request(3),key)).toBe(true)
    sender.invalidate()
    expect(sender.offer(request(4))).toEqual({key})
    expect(sender.ready(docB)).toBe(true)
    expect(sender.ready(docA)).toBe(false) // delayed old document ready
    expect(sender.confirm(request(4),key)).toBe(false)
    expect(sender.offer(request(5))).toEqual({key:{documentId:docB,sha256},seed:bytes})
    expect(sender.rejected(request(5),{documentId:docB,sha256})).toBe(true)
    expect(sender.offer(request(6))?.seed).toEqual(bytes)
  })
  it('requires an actual accepted seed, retires pending proposals on invalidation, and rejects mutated/copied proposals without replacing the exact bytes',async()=>{
    const receiver=new PreviewArtifactReceiver(docA,digest)
    expect(await receiver.resolve({key})).toEqual({kind:'missing'})
    const initial=await receiver.resolve({key,seed:bytes})
    expect(initial.kind).toBe('resolved')
    if(initial.kind!=='resolved')throw Error('seed')
    expect(await receiver.resolve({key})).toEqual({kind:'missing'})
    expect(receiver.accept({...initial.artifact})).toBeUndefined()
    receiver.invalidate()
    expect(receiver.accept(initial.artifact)).toBeUndefined()
    const exact=await receiver.resolve({key,seed:bytes})
    if(exact.kind!=='resolved')throw Error('seed')
    expect(receiver.accept(exact.artifact)).toEqual(key)
    const ref=await receiver.resolve({key})
    if(ref.kind!=='resolved')throw Error('reference')
    ref.artifact.bytes[0]=99
    expect(receiver.accept(ref.artifact)).toBeUndefined()
    const retained=await receiver.resolve({key})
    if(retained.kind!=='resolved')throw Error('reference')
    expect([...retained.artifact.bytes]).toEqual(bytes)
    expect(receiver.accept(retained.artifact)).toEqual(key)
    receiver.invalidate()
    expect((await receiver.resolve({key})).kind).toBe('resolved')
    const otherBytes=[...bytes,1],otherKey={documentId:docA,sha256:await digest(Uint8Array.from(otherBytes))}
    expect(await receiver.resolve({key:otherKey,seed:otherBytes})).toMatchObject({kind:'invalid'})
    receiver.retire()
    expect(await receiver.resolve({key:otherKey,seed:otherBytes})).toMatchObject({kind:'invalid'})
    expect(await receiver.resolve({key})).toEqual({kind:'missing'})
    expect(await new PreviewArtifactReceiver(docB,digest).resolve({key})).toMatchObject({kind:'invalid'})
  })
  it('rejects wrong digest, malformed and replaced bytes, and an obsolete asynchronous seed',async()=>{
    const receiver=new PreviewArtifactReceiver(docA,digest)
    expect(await receiver.resolve({key,seed:[...bytes,1]})).toMatchObject({kind:'invalid'})
    expect(await receiver.resolve({key,seed:[256,...bytes.slice(1)]})).toMatchObject({kind:'invalid'})
    const sparse=[...bytes];delete sparse[0]
    expect(await receiver.resolve({key,seed:sparse})).toMatchObject({kind:'invalid'})
    expect(await receiver.resolve({key:{...key,sha256:'0'.repeat(64)},seed:bytes})).toMatchObject({kind:'invalid'})
    let release:(s:string)=>void=()=>{}
    const delayed=new PreviewArtifactReceiver(docA,()=>new Promise(resolve=>{release=resolve}))
    const pending=delayed.resolve({key,seed:bytes})
    delayed.invalidate();release(sha256)
    expect(await pending).toEqual({kind:'obsolete'})
    expect(await delayed.resolve({key})).toEqual({kind:'missing'})
  })
})

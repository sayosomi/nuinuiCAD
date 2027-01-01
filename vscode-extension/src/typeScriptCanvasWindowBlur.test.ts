import { describe, expect, it } from 'vitest'
import { admitsNumericStart, matchesNumericDrag, nextNumericInteraction, typeScriptCanvasWindowBlurActions } from './typeScriptCanvasWindowBlur'

describe('TS Canvas workbench window focus lifecycle',()=>{
  it('keeps all gesture authority on focus gain',()=>{
    expect(typeScriptCanvasWindowBlurActions(true,{stepPending:true,stepContinuation:true,pointer:'moving'}))
      .toEqual({recoverStep:false,retireContinuation:false,finishPointer:false})
  })
  it.each(['preparing','moving','verifying'] as const)('cancels an unclaimed %s pointer on focus loss',pointer=>{
    expect(typeScriptCanvasWindowBlurActions(false,{stepPending:false,stepContinuation:false,pointer}))
      .toEqual({recoverStep:false,retireContinuation:false,finishPointer:true})
  })
  it('does not revoke a claimed native pointer write',()=>{
    expect(typeScriptCanvasWindowBlurActions(false,{stepPending:false,stepContinuation:false,pointer:'claimed'}))
      .toEqual({recoverStep:false,retireContinuation:false,finishPointer:false})
  })
  it('recovers a pending Step and retires any post-write continuation on focus loss',()=>{
    expect(typeScriptCanvasWindowBlurActions(false,{stepPending:true,stepContinuation:true}))
      .toEqual({recoverStep:true,retireContinuation:true,finishPointer:false})
    expect(typeScriptCanvasWindowBlurActions(false,{stepPending:false,stepContinuation:true}))
      .toEqual({recoverStep:false,retireContinuation:true,finishPointer:false})
  })
})

// Synthetic Host policy evidence. No workbench focus or native editor is driven.
describe('numeric admission before a request exists',()=>{
  it.each(['blur','hide','recreate'])('refuses a held start after %s even with the same evaluation',transition=>{
    const generation=19
    const ready=nextNumericInteraction(0,true,true)
    const held={generation,epoch:ready.epoch,request:1}
    const release=()=>admitsNumericStart(held,generation,current.epoch)
    let current=ready
    expect(release()).toBe(true)
    if(transition!=='recreate'){
      current=nextNumericInteraction(current.epoch,transition!=='blur',transition!=='hide')
      expect(current.enabled).toBe(false)
      expect(typeScriptCanvasWindowBlurActions(current.enabled,{stepPending:false,stepContinuation:false}))
        .toEqual({recoverStep:false,retireContinuation:false,finishPointer:false})
    }
    current=nextNumericInteraction(current.epoch,true,true)
    expect(current.enabled).toBe(true)
    expect(release()).toBe(false)
    const fresh={...held,epoch:current.epoch}
    expect(admitsNumericStart(fresh,generation,current.epoch)).toBe(true)
    // A recreated renderer can reuse the numeric request counter.
    const pending={generation,epoch:current.epoch,id:fresh.request}
    expect(matchesNumericDrag(held,pending)).toBe(false)
    expect(matchesNumericDrag(fresh,pending)).toBe(true)
    expect(matchesNumericDrag({...fresh,request:2},pending)).toBe(false)
  })
  it('requires the exact pending Step and rejects an old pointer while Step waits',()=>{
    const start={generation:2,epoch:3,request:11}
    expect(admitsNumericStart(start,2,3,7)).toBe(false)
    expect(admitsNumericStart({...start,stepRequest:6},2,3,7)).toBe(false)
    expect(admitsNumericStart({...start,stepRequest:7},2,4,7)).toBe(false)
    expect(admitsNumericStart({...start,stepRequest:7},2,3)).toBe(false)
    expect(admitsNumericStart({...start,stepRequest:7},2,3,7)).toBe(true)
  })
})

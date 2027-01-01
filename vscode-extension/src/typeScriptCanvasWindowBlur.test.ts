import { describe, expect, it } from 'vitest'
import { typeScriptCanvasWindowBlurActions } from './typeScriptCanvasWindowBlur'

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

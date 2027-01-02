import {describe,expect,it} from 'vitest'
import {NumericActivationLane,matchesNumericOwnerReply,canSynchronizeNumericEpoch,isCurrentNumericScope,type NumericCanvasScope,type NumericCanvasState} from './typeScriptCanvasActivation'
const scope:NumericCanvasScope={session:'panel-a',generation:5,revision:3,fingerprint:'source-A'}
const before:NumericCanvasState&{scope:NumericCanvasScope}={epoch:1,active:false,enabled:true,scope}
const after:NumericCanvasState={epoch:2,active:true,enabled:true,scope}
const facts={context:true,captured:true,held:true,visible:true,focused:true}
describe('single held native activation intent',()=>{
  it('accepts receipt before first move and after held motion, exactly once',()=>{
    for(const moveFirst of [false,true]){
      const lane=new NumericActivationLane(before)
      if(moveFirst)expect(lane.consume(before,facts)).toBe('wait')
      expect(lane.grant(after,before)).toBe(true)
      expect(lane.grant(after,before)).toBe(false)
      expect(lane.consume(after,{...facts,focused:false})).toBe('wait')
      expect(lane.consume(after,facts)).toBe('consume')
      expect(lane.consume(after,facts)).toBe('refuse')
    }
  })
  it('needs actual inactive predecessor, even when the local down preceded its receipt',()=>{
    const tentative=new NumericActivationLane({...before,active:true})
    expect(tentative.observe(before)).toBe(true)
    expect(tentative.grant(after,before)).toBe(true)
    expect(tentative.consume(after,facts)).toBe('consume')
    const noPredecessor=new NumericActivationLane({...before,active:true})
    expect(noPredecessor.grant(after,before)).toBe(false)
    expect(noPredecessor.observe(before)).toBe(false)
  })
  it('rejects generic enable, skipped epochs, changed Source generation, same-text revision/Undo, or different panel',()=>{
    for(const [next,previous] of [[after,undefined],[{...after,epoch:3},before],[{...after,scope:{...scope,generation:6}},before],[{...after,scope:{...scope,revision:4}},before],[{...after,scope:{...scope,session:'panel-b'}},before]] as const){
      const lane=new NumericActivationLane(before)
      expect(lane.grant(next,previous)).toBe(false)
      expect(lane.grant(after,before)).toBe(false)
    }
  })
  it('never revives a released, lost-capture, hidden, or changed/then-restored contextual pointer',()=>{
    for(const invalid of [{held:false},{captured:false},{visible:false},{context:false}]){
      const lane=new NumericActivationLane(before)
      expect(lane.grant(after,before)).toBe(true)
      expect(lane.consume(after,{...facts,...invalid})).toBe('refuse')
      expect(lane.consume(after,facts)).toBe('refuse')
    }
    for(const cause of ['pointer-up','cancel','blur','selection-restore','mode-restore','trust-loss']){
      const lane=new NumericActivationLane(before)
      lane.retire()
      expect(lane.grant(after,before),cause).toBe(false)
      expect(lane.consume(after,facts),cause).toBe('refuse')
    }
  })
  it('rejects changed inactive scope even if an older identical scope returns',()=>{
    const lane=new NumericActivationLane(before)
    expect(lane.observe({...before,scope:{...scope,revision:4}})).toBe(false)
    expect(lane.observe(before)).toBe(false)
    expect(lane.grant(after,before)).toBe(false)
  })
})

describe('tentative same-active owner confirmation',()=>{
  const active={...before,active:true}
  it('does not grant from generic active observation; exact same-current receipt is single use',()=>{
    const lane=new NumericActivationLane(active)
    expect(lane.canProbeCurrent).toBe(true)
    expect(lane.observe(active)).toBe(true)
    expect(lane.consume(active,facts)).toBe('wait')
    expect(lane.grantCurrent(active)).toBe(true)
    expect(lane.canProbeCurrent).toBe(false)
    expect(lane.grantCurrent(active)).toBe(false)
    expect(lane.consume(active,facts)).toBe('consume')
    expect(lane.consume(active,facts)).toBe('refuse')
  })
  it('actual inactive predecessor wins over an older same-epoch active reply',()=>{
    const lane=new NumericActivationLane(active)
    expect(lane.observe(before)).toBe(true)
    expect(lane.grantCurrent(active)).toBe(false)
    expect(lane.grant(after,before)).toBe(true)
    expect(lane.consume(after,facts)).toBe('consume')
    const replyFirst=new NumericActivationLane(active)
    expect(replyFirst.grantCurrent(active)).toBe(true)
    expect(replyFirst.observe(before)).toBe(false)
    expect(replyFirst.consume(active,facts)).toBe('refuse')
  })
  it('never accepts stale scope, epoch, local release/cancel, or a newer intent',()=>{
    for(const stale of [{...active,epoch:2},{...active,scope:{...scope,revision:4}},{...active,scope:{...scope,session:'different'}}]){
      const lane=new NumericActivationLane(active)
      expect(lane.grantCurrent(stale)).toBe(false)
    }
    for(const invalid of [{held:false},{captured:false},{context:false},{visible:false}]){
      const lane=new NumericActivationLane(active)
      expect(lane.grantCurrent(active)).toBe(true)
      expect(lane.consume(active,{...facts,...invalid})).toBe('refuse')
      expect(lane.grantCurrent(active)).toBe(false)
    }
    expect(matchesNumericOwnerReply(1,2,1,1)).toBe(false)
    expect(matchesNumericOwnerReply(2,2,1,2)).toBe(false)
    expect(matchesNumericOwnerReply(1,undefined,1,1)).toBe(false)
    expect(matchesNumericOwnerReply(2,2,1,1)).toBe(true)
  })
})

it('synchronizes only newer current ordinary observed epoch, never grants or revives a lane',()=>{
  const context={session:scope.session,generation:scope.generation,fingerprint:scope.fingerprint,ordinaryCurrent:true,visible:true,activeDrag:false}
  const current={...before,epoch:2}
  expect(canSynchronizeNumericEpoch(current,1,context)).toBe(true)
  const old=new NumericActivationLane(before)
  old.retire()
  expect(old.grant({...after,epoch:2},before)).toBe(false)
  const next=new NumericActivationLane({...current,scope})
  expect(next.consume(current,facts)).toBe('wait')
  expect(next.grant({...after,epoch:3},current)).toBe(true)
  expect(next.consume({...after,epoch:3},facts)).toBe('consume')
  for(const invalid of [{...current,enabled:false},{...current,epoch:1},{...current,scope:{...scope,session:'other'}},{...current,scope:{...scope,generation:6}},{...current,scope:{...scope,fingerprint:'other'}}]){
    expect(canSynchronizeNumericEpoch(invalid,1,context)).toBe(false)
  }
  expect(canSynchronizeNumericEpoch(current,1,{...context,activeDrag:true})).toBe(false)
  expect(canSynchronizeNumericEpoch(current,1,{...context,visible:false})).toBe(false)
})

it('validates scoped state before disturbing any current intent',()=>{
  const context={session:scope.session,generation:scope.generation,fingerprint:scope.fingerprint,ordinaryCurrent:true}
  expect(isCurrentNumericScope(scope,context)).toBe(true)
  for(const bad of [{...scope,revision:0},{...scope,session:'another'},{...scope,generation:scope.generation-1},{...scope,fingerprint:'other'}]){
    expect(isCurrentNumericScope(bad,context)).toBe(false)
  }
  expect(isCurrentNumericScope(scope,{...context,ordinaryCurrent:false})).toBe(false)
  const lane=new NumericActivationLane(before)
  // Ignoring the wrong-session state before observe preserves the fresh intent.
  if(isCurrentNumericScope({...scope,session:'another'},context))lane.observe({...before,scope:{...scope,session:'another'}})
  expect(lane.grant(after,before)).toBe(true)
  expect(lane.consume(after,facts)).toBe('consume')
})

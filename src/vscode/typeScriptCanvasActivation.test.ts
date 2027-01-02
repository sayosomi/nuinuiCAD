import {describe,expect,it} from 'vitest'
import {NumericActivationLane,type NumericCanvasScope,type NumericCanvasState} from './typeScriptCanvasActivation'
const scope:NumericCanvasScope={session:'panel-a',generation:5,revision:3,fingerprint:'source-A'}
const before:NumericCanvasState&{scope:NumericCanvasScope}={epoch:1,active:false,scope}
const after:NumericCanvasState={epoch:2,active:true,scope}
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

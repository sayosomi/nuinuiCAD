import {describe, expect, it} from 'vitest'
import {authoredNumericSourceRanges,selectedAuthoredNumericSourceRange} from '../src/expression-step'

describe('plain authored numeric Source fallback',()=>{
  const text='const hand = Hand({ base: point(0, 0), width: -18 });\nconst v = 2 + 3.5; const note = "123"; // 42\nconst thing1 = 1e2;'
  const ranges=authoredNumericSourceRanges(text)
  it('indexes source numbers including nested arguments, signed leaves, and scalar expressions only',()=>{
    expect(ranges.map(r=>text.slice(r.start,r.end))).toEqual(['0','0','-18','2','3.5','1e2'])
  })
  it('resolves caret and exact selection without choosing a different number',()=>{
    const a=text.indexOf('0, 0'),b=a+3
    for(const at of [a,b])expect(selectedAuthoredNumericSourceRange(ranges,{start:at,end:at})).toEqual({start:at,end:at+1})
    expect(selectedAuthoredNumericSourceRange(ranges,{start:a,end:a+4})).toBeUndefined()
    const negative=text.indexOf('-18')
    expect(selectedAuthoredNumericSourceRange(ranges,{start:negative+1,end:negative+2})).toBeUndefined()
    expect(selectedAuthoredNumericSourceRange(ranges,{start:negative,end:negative+3})).toEqual({start:negative,end:negative+3})
    for(const fragment of ['Hand','123','42','thing1']){
      const at=text.indexOf(fragment)
      expect(selectedAuthoredNumericSourceRange(ranges,{start:at,end:at})).toBeUndefined()
    }
  })
})

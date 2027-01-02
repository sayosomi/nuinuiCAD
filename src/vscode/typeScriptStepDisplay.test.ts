import {describe,expect,it} from 'vitest'
import {continuesNativeStepDisplay,matchesObservedNumericEdit,sameNativeStepDisplayGraph,type NativeStepDisplayScope} from './typeScriptStepDisplay'

const initial:NativeStepDisplayScope={predecessor:8,generation:9,sourceFingerprint:'a'.repeat(64),documentUri:'file:///fixture.ts',beforeVersion:12,version:13}
describe('native Step visual-only lineage',()=>{
  it('allows only the exact predecessor and consecutive generation/version',()=>{
    expect(continuesNativeStepDisplay(initial,8)).toBe(true)
    const next={...initial,generation:10,beforeVersion:13,version:14}
    expect(continuesNativeStepDisplay(next,9,initial)).toBe(true)
    expect(continuesNativeStepDisplay(next,9)).toBe(false) // old display cannot restart a retired chain
    expect(continuesNativeStepDisplay(next,10,initial)).toBe(false)
    expect(continuesNativeStepDisplay(initial,9,initial)).toBe(false)
  })
  it('rejects changed graph/document, skipped versions, ABA and malformed scopes',()=>{
    const next={...initial,generation:10,beforeVersion:13,version:14}
    for(const change of [
      {sourceFingerprint:'b'.repeat(64)}, {documentUri:'file:///other.ts'}, {beforeVersion:12,version:13}, {beforeVersion:14,version:15},
      {predecessor:9}, {generation:11}, {sourceFingerprint:''}, {documentUri:''}, {version:NaN}, {version:15},
    ])expect(continuesNativeStepDisplay({...next,...change},9,initial)).toBe(false)
    expect(continuesNativeStepDisplay({...initial,beforeVersion:0,version:1},8)).toBe(false)
  })
})


it('recognizes the same exact observed operation in either document listener, not a new version or different edit',()=>{
  const receipt={version:13,rangeOffset:20,rangeLength:1,replacement:'2'}
  const change={rangeOffset:20,rangeLength:1,text:'2'}
  expect(matchesObservedNumericEdit(receipt,13,change,1)).toBe(true)
  expect(matchesObservedNumericEdit(receipt,14,change,1)).toBe(false)
  expect(matchesObservedNumericEdit(receipt,13,{...change,text:'3'},1)).toBe(false)
  expect(matchesObservedNumericEdit(receipt,13,{...change,rangeLength:2},1)).toBe(false)
  expect(matchesObservedNumericEdit(receipt,13,change,2)).toBe(false)
})
it('identical save/watcher graph does not erase a pending display, but changed, missing, duplicate and added dependencies do',()=>{
  const prior=[{path:'entry.ts',text:'old'},{path:'other.ts',text:'fixed'}]
  const next=[{path:'entry.ts',text:'step'},{path:'other.ts',text:'fixed'}]
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',next)).toBe(true)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',[...next].reverse())).toBe(true)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',prior)).toBe(false)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',[next[0]!,{path:'other.ts',text:'external'}])).toBe(false)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',[next[0]!])).toBe(false)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',[next[0]!,next[0]!])).toBe(false)
  expect(sameNativeStepDisplayGraph(prior,'entry.ts','step',[...next,{path:'new.ts',text:'new'}])).toBe(false)
})

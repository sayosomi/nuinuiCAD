import {describe,expect,it} from 'vitest'
import {continuesNativeSourceDisplay,matchesObservedNumericEdit,sameNativeSourceDisplayGraph,matchesNativeHistoryEdit,type NativeSourceDisplayScope} from './typeScriptNativeSourceDisplay'

const initial:NativeSourceDisplayScope={operation:'step',predecessor:8,generation:9,sourceFingerprint:'a'.repeat(64),documentUri:'file:///fixture.ts',beforeVersion:12,version:13}
describe('native Source visual-only lineage',()=>{
  it('allows only the exact predecessor and consecutive generation/version',()=>{
    expect(continuesNativeSourceDisplay(initial,8)).toBe(true)
    const next={...initial,generation:10,beforeVersion:13,version:14}
    expect(continuesNativeSourceDisplay(next,9,initial)).toBe(true)
    expect(continuesNativeSourceDisplay(next,9)).toBe(false) // old display cannot restart a retired chain
    expect(continuesNativeSourceDisplay(next,10,initial)).toBe(false)
    expect(continuesNativeSourceDisplay(initial,9,initial)).toBe(false)
  })
  it('rejects changed graph/document, skipped versions, ABA and malformed scopes',()=>{
    const next={...initial,generation:10,beforeVersion:13,version:14}
    for(const change of [
      {sourceFingerprint:'b'.repeat(64)}, {documentUri:'file:///other.ts'}, {beforeVersion:12,version:13}, {beforeVersion:14,version:15},
      {predecessor:9}, {generation:11}, {sourceFingerprint:''}, {documentUri:''}, {version:NaN}, {version:15},
    ])expect(continuesNativeSourceDisplay({...next,...change},9,initial)).toBe(false)
    expect(continuesNativeSourceDisplay({...initial,beforeVersion:0,version:1},8)).toBe(false)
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
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',next)).toBe(true)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',[...next].reverse())).toBe(true)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',prior)).toBe(false)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',[next[0]!,{path:'other.ts',text:'external'}])).toBe(false)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',[next[0]!])).toBe(false)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',[next[0]!,next[0]!])).toBe(false)
  expect(sameNativeSourceDisplayGraph(prior,'entry.ts','step',[...next,{path:'new.ts',text:'new'}])).toBe(false)
})


it('allows Step → Undo → Redo only through successive native versions; stale ABA and cross-document history cannot revive the old frame',()=>{
  const undo:NativeSourceDisplayScope={...initial,operation:'undo',generation:10,beforeVersion:13,version:14}
  const redo:NativeSourceDisplayScope={...undo,operation:'redo',generation:11,beforeVersion:14,version:15}
  expect(continuesNativeSourceDisplay(undo,9,initial)).toBe(true)
  expect(continuesNativeSourceDisplay(redo,10,undo)).toBe(true)
  expect(continuesNativeSourceDisplay({...redo,beforeVersion:13,version:14},10,undo)).toBe(false)
  expect(continuesNativeSourceDisplay({...redo,documentUri:'file:///other.ts'},10,undo)).toBe(false)
  expect(continuesNativeSourceDisplay(redo,10)).toBe(false)
})
it('proves the whole native history transaction in old UTF-16 coordinates, including disjoint edits in either event order',()=>{
  const before='a😀bc\r\nd'
  const changes=[{rangeOffset:1,rangeLength:2,text:'X'},{rangeOffset:5,rangeLength:2,text:'!'}]
  expect(matchesNativeHistoryEdit(before,'aXbc!d',changes)).toBe(true)
  expect(matchesNativeHistoryEdit(before,'aXbc!d',[...changes].reverse())).toBe(true)
  expect(matchesNativeHistoryEdit('aXbc!d',before,[{rangeOffset:1,rangeLength:1,text:'😀'},{rangeOffset:4,rangeLength:1,text:'\r\n'}])).toBe(true)
  for(const edits of [
    [],[{rangeOffset:-1,rangeLength:2,text:'x'}],[{rangeOffset:2,rangeLength:99,text:'x'}],
    [{rangeOffset:1,rangeLength:3,text:'x'},{rangeOffset:2,rangeLength:1,text:'y'}],
    [{rangeOffset:1,rangeLength:0,text:'x'},{rangeOffset:1,rangeLength:0,text:'y'}],
    [{rangeOffset:1.5,rangeLength:1,text:'x'}],[{rangeOffset:0,rangeLength:0,text:''}],
  ])expect(matchesNativeHistoryEdit(before,'aXbc!d',edits)).toBe(false)
  expect(matchesNativeHistoryEdit(before,'incorrect current bytes',changes)).toBe(false)
})

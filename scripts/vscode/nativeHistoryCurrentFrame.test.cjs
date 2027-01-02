const test=require('node:test')
const assert=require('node:assert/strict')
const {currentNativeHistoryFrame}=require('./nativeHistoryCurrentFrame.cjs')
const geometry=[{kind:'point',path:['other'],point:{x:1,y:2}}]
const prior={type:'rendered',generation:8,geometry}
const scope={session:'same',generation:8,revision:7,fingerprint:'current'}
const state={type:'numericActivationHostState',state:{active:true,enabled:true,scope}}
const input={history:[prior,state],latest:{type:'selection',generation:8,path:null},prior,version:7,session:'same'}
test('activation selection observation does not erase exact accepted history frame',()=>{
  assert.deepEqual(currentNativeHistoryFrame(input),{render:prior,scope})
})
test('historical generation, revision, different session and changed geometry refuse',()=>{
  assert.equal(currentNativeHistoryFrame({...input,history:[{...prior,generation:7},state]}),undefined)
  assert.equal(currentNativeHistoryFrame({...input,version:8}),undefined)
  assert.equal(currentNativeHistoryFrame({...input,session:'replacement'}),undefined)
  assert.equal(currentNativeHistoryFrame({...input,history:[{...prior,geometry:[]},state]}),undefined)
  assert.equal(currentNativeHistoryFrame({...input,history:[prior,{...state,state:{...state.state,active:false}}]}),undefined)
})
test('current newer accepted generation is required rather than old paint',()=>{
  const newer={...prior,generation:9},next={...state,state:{...state.state,scope:{...scope,generation:9}}}
  assert.equal(currentNativeHistoryFrame({...input,history:[prior,next]}),undefined)
  assert.equal(currentNativeHistoryFrame({...input,history:[prior,newer,next],latest:{type:'selection',generation:9}}).render,newer)
})

const {createHistoryGeometry,dragHistoryGeometry,importedHistoryGeometry,conversionHistoryGeometry,foreignHistoryGeometry}=require('./nativeHistoryCurrentFrame.cjs')
test('full independent fixture roster detects stale dependent or missing/extra point rows',()=>{
  const undo=dragHistoryGeometry(-18,2),redo=dragHistoryGeometry(-14.25,-1.5)
  assert.equal(undo.length,6)
  assert.deepEqual(undo[4],redo[4]) // unchanged sibling is not sufficient
  const stale={type:'rendered',generation:9,geometry:[undo[0],redo[1],...undo.slice(2)]}
  const accepted={...state,state:{...state.state,scope:{...scope,generation:9,revision:8}}}
  const args={history:[stale,accepted],latest:stale,prior:{generation:9,geometry:undo},version:8,session:'same'}
  assert.equal(currentNativeHistoryFrame(args),undefined)
  const restored={...stale,geometry:undo}
  assert.deepEqual(currentNativeHistoryFrame({...args,history:[restored,accepted],latest:restored}).render.geometry,undo)
  const created=createHistoryGeometry([{name:'P2',x:10,y:20},{name:'P3',x:30,y:40}])
  assert.equal(created.length,5)
  const extra=createHistoryGeometry([{name:'P2',x:10,y:20},{name:'P3',x:30,y:40},{name:'P4',x:50,y:60}])
  assert.equal(currentNativeHistoryFrame({...args,prior:{generation:9,geometry:created},latest:{...stale,geometry:extra}}),undefined)
  assert.equal(importedHistoryGeometry().length,8)
  assert.equal(conversionHistoryGeometry().length,14)
  const child=foreignHistoryGeometry(12,10),childEdited=foreignHistoryGeometry(17,12)
  assert.equal(child.length,4)
  assert.deepEqual(child.slice(1),childEdited.slice(1))
  assert.notDeepEqual(child[0],childEdited[0])
  assert.deepEqual(child[0].path,['tip'])
})

const {nativeHistoryCreateCandidates,chooseNativeHistoryCreateSamples}=require('./nativeHistoryCurrentFrame.cjs')
test('rapid creation selects three separated physical hits before dispatch, never a covered or unobserved point',()=>{
  const regions=nativeHistoryCreateCandidates(393,750.625)
  const candidates=regions.flat()
  assert.deepEqual([regions[1][0],regions[2][0]],[{x:189,y:360},{x:252,y:435}])
  const inner=candidates.map(p=>({p,canvas:true})),outer=candidates.map(()=>({webview:true}))
  // A legitimate inner Layer panel and independent outer obstruction are
  // both reasons not to use the prospective point, not reasons to hide UI.
  inner[0].canvas=false
  outer[1].webview=false
  assert.deepEqual(chooseNativeHistoryCreateSamples(regions,inner,outer),[regions[0][2],regions[1][0],regions[2][0]])
  inner[2].canvas=false
  assert.equal(chooseNativeHistoryCreateSamples(regions,inner,outer),undefined)
  assert.equal(chooseNativeHistoryCreateSamples(regions,[],outer),undefined)
  assert.equal(chooseNativeHistoryCreateSamples([regions[0],regions[0],regions[0]],regions[0].concat(regions[0],regions[0]).map(p=>({p,canvas:true})),outer.map(()=>({webview:true}))),undefined)
})

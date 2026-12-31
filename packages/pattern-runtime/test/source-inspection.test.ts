// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import type { SourceInspection, BindingInspection, SourceUse } from '@nuinuicad/sdk/development'
import type { SourceSites } from '../src/source-sites.ts'
import { completeBetweenUses, completeFixedConstructionUses } from '../src/fixed-construction-invocation.ts'
import { inspectSourceEvaluation, validSourceInspections, validInspectionSites, validBindingInspections, validBindingInspectionSites } from '../src/source-inspection.ts'

const call={id:'part.ts:10',file:'part.ts',fileHash:'hash',call:{start:10,end:50},operation:'polar',calleeEnd:15,argsStart:16,
  arguments:[
    {role:'angle',type:'number',kind:'expression',key:{start:20,end:25},value:{start:27,end:32}},
    {role:'distance',type:'number',kind:'literal',value:{start:44,end:46}},
  ]} as const
const sites:SourceSites={identity:{projectId:'test',revision:'1',sourceFingerprint:'test',entry:{file:'part.ts',exportName:'view'},dependencies:[]},calls:[call],helpers:[]}
const target={instance:'entry',site:call.id,ordinal:0,projection:'result',frames:[]} as const
const measured:SourceInspection={target,role:'angle',value:{kind:'number',value:-15}}
const secondTarget={...target,ordinal:1} as const
const second:SourceInspection={...measured,target:secondTarget,value:{kind:'number',value:37}}
const outputs=[{...target,path:['a']},{...secondTarget,path:['b']}]
const result:SourceInspection={target,role:'result',value:{kind:'point',point:{x:2,y:3}}}
const receipts=[measured,second,result]
const cursor={file:'part.ts',offset:22,start:22,end:22}
test('query uses authored role and selected occurrence; a partial selection is not a scalar receipt',()=>{
  assert.equal(inspectSourceEvaluation(sites,receipts,cursor,outputs).status,'ambiguous')
  assert.deepEqual(inspectSourceEvaluation(sites,receipts,cursor,outputs,outputs[1]),{status:'ok',rows:[{role:'angle',value:'37',unit:'deg',copy:'37'}],path:['b']})
  assert.deepEqual(inspectSourceEvaluation(sites,receipts,{...cursor,offset:32,start:27,end:32},outputs,outputs[0]),{status:'ok',rows:[{role:'angle',value:'-15',unit:'deg',copy:'-15'}],path:['a']})
  assert.equal(inspectSourceEvaluation(sites,receipts,{...cursor,offset:28,start:27,end:28},outputs,outputs[0]).status,'outside')
  assert.equal(inspectSourceEvaluation(sites,receipts,{...cursor,offset:45,start:45,end:45},outputs).status,'not-executed')
  assert.equal(inspectSourceEvaluation(sites,undefined,cursor,outputs).status,'unavailable')
  assert.equal(inspectSourceEvaluation(sites,[measured],cursor,outputs,outputs[1]).status,'not-executed','selected loop ordinal cannot borrow a singleton receipt')
})
test('malformed, duplicate and oversized inspection ledgers are rejected without numeric coercion',()=>{
  assert.equal(validSourceInspections(receipts),true)
  assert.equal(validInspectionSites(sites,receipts),true)
  assert.equal(validInspectionSites(sites,[measured,measured]),false)
  for(const value of [{kind:'number',value:NaN},{kind:'number',value:'15'},{kind:'point',point:{x:1,y:Infinity}},
    {kind:'path',pathKind:'segment',start:{x:1,y:2},end:{x:3,y:4},length:-1}]){
    assert.equal(validSourceInspections([{...measured,value}]),false)
  }
  assert.equal(validInspectionSites(sites,[{...measured,target:{...target,site:'missing'}}]),false)
  assert.equal(validInspectionSites(sites,[{...measured,value:{kind:'point',point:{x:1,y:2}}}]),false)
  assert.equal(validSourceInspections(new Array(10001).fill(measured)),false)
  assert.equal(validSourceInspections(new Array(1)),false)
  assert.equal(validInspectionSites(sites,new Array(1)),false)
  assert.equal(validSourceInspections([{...measured,target:{...target,frames:new Array(1)}}]),false)
  assert.equal(validSourceInspections(new Array(200).fill({...measured,role:'x'.repeat(16384)})),false)
})

test('selected parent qualifies its own nested child but cannot borrow other parent or unrelated root receipt',()=>{
  const parentDefinition={file:'part.ts',range:{start:100,end:200}}
  const childDefinition={file:'part.ts',range:{start:210,end:250}}
  const parentSite=(id:string)=>({...call,id,operation:'part',arguments:[],definition:parentDefinition})
  const childSite={...call,id:'child',operation:'part',arguments:[],definition:childDefinition}
  const table={...sites,calls:[call,parentSite('first-parent'),parentSite('second-parent'),childSite]}
  const first={site:'first-parent',instance:'first',definition:2,ordinal:0}
  const second={site:'second-parent',instance:'second',definition:3,ordinal:0}
  const child={site:'child',instance:'second/child',definition:4,ordinal:0}
  const childTarget={...target,instance:child.instance,frames:[second,child]}
  const childReceipt={...measured,target:childTarget}
  // Different actual runtime definition IDs still refer to the same
  // authored parent definition in this synthetic authority table.
  const selectedFirst={...target,site:'selected-geometry',instance:first.instance,frames:[first]}
  const selectedSecond={...target,site:'selected-geometry',instance:second.instance,frames:[second]}
  assert.equal(inspectSourceEvaluation(table,[measured,childReceipt],cursor,[],selectedFirst).status,'not-executed')
  assert.equal(inspectSourceEvaluation(table,[measured,childReceipt],cursor,[],selectedSecond).status,'ok')
  assert.equal(inspectSourceEvaluation(table,[childReceipt],cursor,[],selectedFirst).status,'not-executed')
  assert.equal(inspectSourceEvaluation(table,[childReceipt],cursor,[],selectedSecond).status,'ok')
  const recursiveFrame={...first,instance:'first/recursive',ordinal:1}
  const outerTarget={...target,instance:first.instance,frames:[first]}
  const innerTarget={...target,instance:recursiveFrame.instance,frames:[first,recursiveFrame]}
  const outerReceipt={...measured,target:outerTarget},innerReceipt:SourceInspection={...measured,target:innerTarget,value:{kind:'number',value:37}}
  const selectedOuter={...selectedFirst,frames:[first]},selectedInner={...selectedFirst,instance:recursiveFrame.instance,frames:[first,recursiveFrame]}
  assert.equal(inspectSourceEvaluation(table,[outerReceipt],cursor,[],selectedInner).status,'not-executed')
  assert.equal(inspectSourceEvaluation(table,[innerReceipt],cursor,[],selectedOuter).status,'not-executed')
  const outerQuery=inspectSourceEvaluation(table,[outerReceipt,innerReceipt],cursor,[],selectedOuter)
  const innerQuery=inspectSourceEvaluation(table,[outerReceipt,innerReceipt],cursor,[],selectedInner)
  assert.equal(outerQuery.status==='ok'&&outerQuery.rows[0]?.copy,'-15')
  assert.equal(innerQuery.status==='ok'&&innerQuery.rows[0]?.copy,'37')

})


test('binding census preserves unavailable iterations and distinct actual geometry even at identical coordinates',()=>{
  const scalar={id:'part.ts:binding:60',file:'part.ts',fileHash:'hash',name:{start:60,end:61},initializer:{start:64,end:66},arrayLiteral:false,inspection:'number',inspectionName:'n'} as const
  const alias={...scalar,id:'part.ts:binding:70',name:{start:70,end:71},initializer:{start:74,end:76},inspection:'point',inspectionName:'p'} as const
  const table:SourceSites={...sites,bindings:[scalar,alias]}
  const one:BindingInspection={binding:scalar.id,instance:'entry',ordinal:0,frames:[],value:{kind:'number',value:15}}
  const missing:BindingInspection={...one,ordinal:1,value:{kind:'unavailable'}}
  const p0:BindingInspection={...one,binding:alias.id,value:{kind:'point',point:{x:2,y:3}},geometry:target}
  const p1:BindingInspection={...p0,ordinal:1,geometry:secondTarget}
  const selectConst=(name:typeof scalar|typeof alias,receipts:readonly BindingInspection[],selected?:typeof outputs[number])=>inspectSourceEvaluation(table,[],{file:'part.ts',offset:name.name.start,start:name.name.start,end:name.name.end},outputs,selected,receipts)
  assert.equal(validBindingInspectionSites(table,[one,missing,p0,p1]),true)
  assert.equal(selectConst(scalar,[one,missing]).status,'ambiguous')
  assert.deepEqual(selectConst(scalar,[one]),{status:'ok',rows:[{role:'n',value:'15',copy:'15',unit:'none'}]})
  for(const caret of [scalar.name.start,scalar.name.end,scalar.initializer.start,scalar.initializer.end]){
    assert.equal(inspectSourceEvaluation(table,[],{file:'part.ts',offset:caret,start:caret,end:caret},outputs,undefined,[one]).status,'ok')
  }
  assert.equal(selectConst(alias,[p0,p1]).status,'ambiguous')
  assert.equal(selectConst(alias,[p0,p1],outputs[1]).status,'ok')
  assert.equal(selectConst(alias,[p0],outputs[1]).status,'not-executed','a singleton alias receipt cannot borrow another loop ordinal')
  const selected=selectConst(alias,[p0,p1],outputs[1])
  assert.equal(selected.status==='ok'&&selected.path?.join('.'),'b')
  assert.equal(validBindingInspectionSites(table,[missing]),false,'a missing first ordinal is not a complete census')
  assert.equal(validBindingInspectionSites(table,[one,one]),false)
  assert.equal(validBindingInspections(new Array(1)),false)
  assert.equal(validBindingInspections([{...one,frames:new Array(1)}]),false)
  assert.equal(validBindingInspectionSites(table,[{...p0,geometry:{...target,projection:'start'}}]),false)
  assert.equal(validBindingInspectionSites(table,[{...p0,binding:scalar.id}]),false)
  assert.equal(validBindingInspections([{...one,geometry:target}]),false)
})

test('arc and through produce the same path kind but only direct arc owns direction choice',()=>{
  const arcCall={...call,operation:'arc',arguments:[{role:'direction',type:'ArcDirection | undefined',kind:'expression',value:{start:20,end:25}}]} as const
  const throughCall={...arcCall,id:'through',operation:'through',arguments:[]} as const
  const table:SourceSites={...sites,calls:[arcCall,throughCall]}
  const arcValue={kind:'path',pathKind:'arc',start:{x:2,y:0},end:{x:0,y:2},center:{x:0,y:0},radius:2,sweepAngleDeg:90,direction:'counterclockwise',length:Math.PI} as const
  const arcReceipt:SourceInspection={target,role:'result',value:arcValue}
  const directionReceipt:SourceInspection={target,role:'direction',value:{kind:'choice',value:'counterclockwise'}}
  const throughReceipt:SourceInspection={...arcReceipt,target:{...target,site:'through'}}
  assert.equal(validInspectionSites(table,[arcReceipt,directionReceipt,throughReceipt]),true)
  assert.equal(validInspectionSites(table,[{...arcReceipt,value:{...arcValue,pathKind:'bezier'}}]),false)
  const q=inspectSourceEvaluation(table,[arcReceipt,directionReceipt,throughReceipt],{file:'part.ts',offset:22,start:22,end:22},[])
  // Both static cards intentionally overlap here; a single admitted target
  // is necessary before the actual direction can be shown.
  assert.equal(q.status,'outside')
  assert.deepEqual(inspectSourceEvaluation({...table,calls:[arcCall]},[arcReceipt,directionReceipt],{file:'part.ts',offset:22,start:22,end:22},[]),
    {status:'ok',rows:[{role:'direction',value:'counterclockwise',copy:'counterclockwise',unit:'none'}]})
})

test('onLine endpoint choices are role-specific and ratios are unitless',()=>{
  const c={...call,operation:'onLine',arguments:[
    {role:'path',type:'Path',kind:'reference',referenceKind:'path',value:{start:14,end:18}},
    {role:'from',type:'PathEndpoint',kind:'literal',value:{start:20,end:26}},
    {role:'ratio',type:'number',kind:'literal',value:{start:30,end:33}}
  ]} as const
  const table={...sites,calls:[c]}
  const from:SourceInspection={target,role:'from',value:{kind:'choice',value:'end'}}
  const ratio:SourceInspection={target,role:'ratio',value:{kind:'number',value:.5}}
  const path:SourceInspection={target,role:'path',value:{kind:'path',pathKind:'segment',start:{x:0,y:0},end:{x:10,y:0},length:10}}
  const rows=[path,from,ratio,result]
  assert.equal(validInspectionSites(table,rows),true)
  for(const row of rows)assert.equal(validInspectionSites(table,rows.filter(r=>r!==row)),false)
  assert.equal(validInspectionSites(table,[path,{...from,value:{kind:'choice',value:'clockwise'}},ratio,result]),false)
  assert.equal(validInspectionSites({...sites,calls:[{...c,operation:'arc'}]},[from]),false)
  assert.deepEqual(inspectSourceEvaluation(table,rows,{file:'part.ts',offset:20,start:20,end:20},outputs,outputs[0]),{status:'ok',rows:[{role:'from',value:'end',copy:'end',unit:'none'}],path:['a']})
  assert.deepEqual(inspectSourceEvaluation(table,rows,{file:'part.ts',offset:30,start:30,end:30},outputs,outputs[0]),{status:'ok',rows:[{role:'ratio',value:'0.5',copy:'0.5',unit:'none'}],path:['a']})
})

test('scalar measurements own complete invocation receipts and never a drawn occurrence',()=>{
  const c={...call,operation:'distance',arguments:[
    {role:'point1',type:'Point',referenceKind:'point',kind:'reference',value:{start:20,end:25}},
    {role:'point2',type:'Point',referenceKind:'point',kind:'reference',value:{start:30,end:35}},
  ]} as const
  const table={...sites,calls:[c]}
  const scalar={...target,projection:'scalar'} as const
  const values:SourceInspection[]=[
    {target:scalar,role:'point1',value:{kind:'point',point:{x:0,y:0}}},
    {target:scalar,role:'point2',value:{kind:'point',point:{x:3,y:4}}},
    {target:scalar,role:'result',value:{kind:'number',value:5}},
  ]
  assert.equal(validInspectionSites(table,values),true)
  assert.deepEqual(inspectSourceEvaluation(table,values,{file:'part.ts',offset:10,start:10,end:50},[]),{status:'ok',rows:[{role:'result',value:'5',copy:'5',unit:'mm'}]})
  assert.deepEqual(inspectSourceEvaluation({...table,calls:[{...c,operation:'angle'}]},values,{file:'part.ts',offset:10,start:10,end:50},[]),{status:'ok',rows:[{role:'result',value:'5',copy:'5',unit:'deg'}]})
  assert.equal(validInspectionSites(table,values.slice(1)),false)
  assert.equal(validInspectionSites(table,[...values,values[0]!]),false)
  assert.equal(validInspectionSites(table,values.map(r=>({...r,target:{...scalar,ordinal:1}}))),false)
  assert.equal(validInspectionSites(table,values.map(r=>({...r,target:{...scalar,projection:'result'}}))),false)
  assert.equal(validInspectionSites(table,values.map(r=>r.role==='result'?{...r,value:{kind:'point',point:{x:3,y:4}}}:r)),false)
})

test('intersection option receipts are unitless and constrained to native option roles',()=>{
  const c={...call,operation:'intersection',arguments:[
    {role:'index',type:'number',kind:'literal',value:{start:20,end:21}},
    {role:'extensions',type:'true',kind:'literal',value:{start:30,end:34}},
  ]} as const
  const table={...sites,calls:[c]}
  const index:SourceInspection={target,role:'index',value:{kind:'number',value:1}}
  const extensions:SourceInspection={target,role:'extensions',value:{kind:'boolean',value:true}}
  const values=[index,extensions,result]
  assert.equal(validInspectionSites(table,values),true)
  assert.deepEqual(inspectSourceEvaluation(table,values,{file:'part.ts',offset:20,start:20,end:20},outputs,outputs[0]),{status:'ok',rows:[{role:'index',value:'1',copy:'1',unit:'none'}],path:['a']})
  assert.deepEqual(inspectSourceEvaluation(table,values,{file:'part.ts',offset:30,start:30,end:30},outputs,outputs[0]),{status:'ok',rows:[{role:'extensions',value:'true',copy:'true',unit:'none'}],path:['a']})
  assert.equal(validInspectionSites(table,[{...index,value:{kind:'number',value:.5}},extensions,result]),false)
  assert.equal(validInspectionSites(table,[index,{...extensions,value:{kind:'choice',value:'start'}},result]),false)
  assert.equal(validInspectionSites(sites,[extensions]),false)
})

test('offset receipt validates every ordered path, option and actual result; incomplete and foreign roles fail',()=>{
  const offset={...call,id:'offset',operation:'offsetLine',arguments:[
    {role:'sources[0]',type:'Path',kind:'reference',referenceKind:'path',value:{start:20,end:21}},
    {role:'sources[1]',type:'Path',kind:'reference',referenceKind:'path',value:{start:23,end:24}},
    {role:'distance',type:'number',kind:'literal',value:{start:26,end:27}},
    {role:'side',type:'"left" | "right"',kind:'literal',value:{start:28,end:35}},
    {role:'closed',type:'boolean',kind:'literal',value:{start:36,end:40}},
    {role:'suppressTrimWarnings',type:'boolean',kind:'literal',value:{start:42,end:46}},
  ]} as const
  const table={...sites,calls:[offset]},o={...target,site:offset.id}
  const line={kind:'path',pathKind:'segment',start:{x:0,y:0},end:{x:5,y:0},length:5} as const
  const rows:SourceInspection[]=[
    {target:o,role:'sources[0]',value:line},
    {target:o,role:'sources[1]',value:line},
    {target:o,role:'distance',value:{kind:'number',value:2}},
    {target:o,role:'side',value:{kind:'choice',value:'right'}},
    {target:o,role:'closed',value:{kind:'boolean',value:false}},
    {target:o,role:'suppressTrimWarnings',value:{kind:'boolean',value:true}},
    {target:o,role:'result',value:{...line,pathKind:'offsetLine'},offsetSources:[null,null]},
  ]
  assert.equal(validInspectionSites(table,rows),true)
  for(const row of rows)assert.equal(validInspectionSites(table,rows.filter(r=>r!==row)),false)
  assert.equal(validInspectionSites(table,[...rows,{...rows[1]!,role:'sources[3]'}]),false)
  assert.equal(validInspectionSites(table,[...rows,{...rows[1]!,role:'other'}]),false)
  assert.equal(validInspectionSites(table,rows.map(r=>r.role==='side'?{...r,value:{kind:'choice',value:'convex'}}:r)),false)
  assert.equal(validInspectionSites(table,rows.map(r=>r.role==='closed'?{...r,value:{kind:'number',value:1}}:r)),false)
  assert.equal(validInspectionSites(table,rows.map(r=>r.role==='result'?{...r,value:line}:r)),false)
  assert.equal(inspectSourceEvaluation(table,rows,{file:'part.ts',offset:30,start:30,end:30},[{...o,path:['offset']}]).status,'ok')
})

test('between inspection and Point-use rosters retain the explicit mode and both actual operands',()=>{
  const pointValue={kind:'point' as const,point:{x:0,y:0}}
  const resultValue={kind:'point' as const,point:{x:5,y:0}}
  const placement={...call.arguments[1],role:'ratio'}
  const between={...call,operation:'between',arguments:[placement]}
  const pointCall={...call,id:'part.ts:1',operation:'point'}
  const pathCall={...call,id:'part.ts:2',operation:'segment'}
  const table:SourceSites={...sites,calls:[pointCall,pathCall,between]}
  const pointOrigin={...target,site:pointCall.id}
  const pathOrigin={...target,site:pathCall.id}
  const rows:SourceInspection[]=[
    {target,role:'start',value:pointValue},{target,role:'end',value:pointValue},
    {target,role:'ratio',value:{kind:'number',value:.5}},
    {target,role:'result',value:resultValue,betweenSources:[pointOrigin,pointOrigin]}
  ]
  const wrong=rows.map(r=>r.role==='ratio'?{...r,role:'distance'}:r)
  assert.equal(validInspectionSites(table,rows),true)
  assert.equal(validInspectionSites(table,wrong),false)
  const distanceTable:SourceSites={...table,calls:[pointCall,pathCall,{...between,arguments:[{...placement,role:'distance'}]}]}
  assert.equal(validInspectionSites(distanceTable,wrong),true)
  assert.equal(validInspectionSites(distanceTable,rows),false)
  const opaqueTable:SourceSites={...table,calls:[pointCall,pathCall,{...between,arguments:[]}]}
  assert.equal(validInspectionSites(opaqueTable,rows),true)
  assert.equal(validInspectionSites(opaqueTable,wrong),true)
  assert.equal(validInspectionSites(table,rows.filter(r=>r.role!=='start')),false)
  const pair:SourceUse[]=[{target,role:'start',input:pointOrigin},{target,role:'end',input:pointOrigin}]
  assert.equal(completeBetweenUses(table,pair),true)
  assert.equal(completeBetweenUses(table,pair.slice(1)),false)
  assert.equal(completeBetweenUses(table,[...pair,{target,role:'bogus'}]),false)
  assert.equal(completeBetweenUses(table,[...pair,pair[0]!]),false)
  assert.equal(completeBetweenUses(table,[{target,role:'start',input:pathOrigin},pair[1]!]),false)
  assert.equal(completeBetweenUses(opaqueTable,[{target,role:'start'},pair[1]!]),true)
})

test('polar line inspection and use census match its one Point and two numeric roles',()=>{
  const pointCall={...call,id:'part.ts:1',operation:'point'},polar={...call,operation:'polarLine'}
  const table:SourceSites={...sites,calls:[pointCall,polar]}
  const origin={...target,site:pointCall.id}
  const rows:SourceInspection[]=[
    {target,role:'start',value:{kind:'point',point:{x:0,y:0}}},
    {target,role:'angle',value:{kind:'number',value:90}},
    {target,role:'length',value:{kind:'number',value:8}},
    {target,role:'result',value:{kind:'path',pathKind:'segment',start:{x:0,y:0},end:{x:0,y:8},length:8},polarLineSources:[origin]}
  ]
  assert.equal(validInspectionSites(table,rows),true)
  assert.equal(validInspectionSites(table,rows.filter(r=>r.role!=='length')),false)
  assert.equal(validInspectionSites(table,rows.map(r=>r.role==='result'?{...r,polarLineSources:[origin,origin]}:r)),false)
  const use:SourceUse={target,role:'start',input:origin}
  assert.equal(completeFixedConstructionUses(table,[use],'polarLine'),true)
  assert.equal(completeFixedConstructionUses(table,[use,use],'polarLine'),false)
  assert.equal(completeFixedConstructionUses(table,[{...use,role:'end'}],'polarLine'),false)
  assert.equal(completeFixedConstructionUses(table,[{...use,input:target}],'polarLine'),false)
})

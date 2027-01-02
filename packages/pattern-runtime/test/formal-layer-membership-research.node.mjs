// Private compiler-only witness. The canonical occurrence resolver is used
// here as a separate static consumer; symbolic sites are not runtime IDs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {preparePattern,inspectPatternIdentity,inspectFormalLayoutRoot} from '../src/compiler.ts'
import {inspectFormalLayerMembership} from '../src/formal-source.ts'
import {resolveOccurrenceLayers,selectOccurrenceLayerBodies} from '@nuinuicad/nui-language/occurrence-layer'

const sdkRoot=new URL('../../sdk/src/',import.meta.url)
const sdk=new Map(readdirSync(sdkRoot).filter(name=>name.endsWith('.ts')).map(name=>[name,readFileSync(new URL(name,sdkRoot),'utf8')]))
const partEntry={file:'entry.ts',exportName:'Selected'}
const entry={file:'entry.ts',exportName:'view'}
const header="import {canvas,definePart,point,segment,layer,inLayer,defaultLayer,style} from '@nuinuicad/sdk'\n"
const other=`
export const Other=definePart({draw:()=>{
  const cut=layer('cut')
  const edge=segment(point(1/0,0),point(1,1))
  return {drawing:{edge:inLayer(edge,cut)},refs:{edge,layers:{cut}}}
}})
export const view=canvas({draw:()=>Selected({})})`
function fixture({named=false,unused=false,alias=false,defaultValid=false,foreign=false,dynamic=false,styled=false}={}){
  return header+(foreign?"const outside=layer('cut')\n":'')+`export const Selected=definePart({draw:()=>{
  ${named?(dynamic?"const name='cut',cut=layer(name)":"const cut=layer('cut')"):''}
  ${unused?"const unused=layer('unused')":''}
  const a=point(0,0),b=point(12,0)
  const cutting={edge:segment(${defaultValid?'point(1/0,0)':'a'},b)}
  const guide={edge:segment(${defaultValid?'a':'point(1/0,0)'},b)}
  return {drawing:{cutting:${styled?'style(cutting,{widthPx:2})':`inLayer(cutting,${named?'cut':'defaultLayer'})`},guide:inLayer(guide,defaultLayer)},
    refs:{box:{${alias?'cutting:guide':'cutting'},guide}${named?',layers:{cut}':foreign?',layers:{cut:outside}':''}}}
}})`+other
}
const descriptor={kind:'private-svg-layout',selection:['box'],placements:[{id:'one',at:{x:0,y:0},scale:1,angleDeg:0,mirror:false}],marginMm:0}
const snapshot=text=>({projectId:'private-layer-membership',revision:'1',files:[{path:'entry.ts',text}],dependencies:[]})
const inspect=(text,selector,layout=descriptor)=>{
  const input=snapshot(text),identity=inspectPatternIdentity(input,partEntry)
  return inspectFormalLayerMembership(new Map(input.files.map(f=>[f.path,f.text])),sdk,partEntry,layout,identity,selector)
}
const site=(text,needle)=>{const offset=text.indexOf(needle);assert(offset>=0);return 'entry.ts:'+offset}
const sameSpan=(a,b)=>a.start===b.start&&a.end===b.end
function selected(witness){
  // All drawing/producer/application paths come from the same checked
  // compiler walk; this caller does not infer membership from public names.
  const owner=[JSON.stringify(witness.definition)]
  const definitions=witness.declarations.map(c=>({layerIdentity:c.id,layerName:c.layerDeclaration.name,ownerInstancePath:owner}))
  const bodies=witness.leaves.map(leaf=>({id:leaf.site,instancePath:owner,applications:leaf.application?[{
    site:leaf.application.site,
    layer:'builtin' in leaf.application.handle?'source-layer:builtin:default':leaf.application.handle.site,
    instancePath:owner,order:0
  }]:[]}))
  const membership=resolveOccurrenceLayers(bodies,definitions)
  assert(membership)
  const selector='builtin' in witness.selectedHandle?'source-layer:builtin:default':witness.selectedHandle.site
  return selectOccurrenceLayerBodies(membership,[{kind:'identity',value:selector}])
}
function directDependencies(witness,siteId){
  const owned=call=>call&&call.file===witness.definition.file&&
    witness.ownerRange.start<=call.call.start&&call.call.end<=witness.ownerRange.end
  const calls=witness.sourceSites.calls,selected=calls.find(c=>c.id===siteId)
  assert(owned(selected)&&selected.operation==='segment')
  const producers=selected.arguments.map(arg=>{
    let producer
    if(arg.kind==='reference'&&arg.definition){
      const def=arg.definition,binding=witness.sourceSites.bindings.find(b=>b.file===def.file&&sameSpan(b.name,def.range))
      assert(binding?.computed&&'site' in binding.computed&&binding.computed.kind==='point')
      producer=calls.find(c=>c.id===binding.computed.site);assert(producer&&sameSpan(producer.call,binding.initializer))
    }else if(arg.kind==='expression')producer=calls.find(c=>c.file===selected.file&&sameSpan(c.call,arg.value))
    assert(owned(producer)&&producer.operation==='point')
    assert(producer.arguments.every(a=>a.kind==='literal'),'research admits only literal Point operands')
    return producer.id
  })
  return [...new Set([...producers,siteId])].sort()
}
function fieldText(text,slots){
  return slots.map(slot=>{const [,start,end]=/^entry\.ts:(\d+)-(\d+)$/u.exec(slot);return text.slice(Number(start),Number(end))})
}
test('same checked Program proves exact original drawing and public fields, selected declared Layer, and metadata refs separately',async()=>{
  const text=fixture({named:true,unused:true})
  const witness=inspect(text,{kind:'refs',path:['layers','cut']})
  const cut=site(text,"layer('cut')"),unused=site(text,"layer('unused')")
  assert.deepEqual(witness.declarations.map(d=>d.id),[cut,unused])
  assert(witness.sourceSites.calls.some(c=>c.operation==='layer'&&c.layerDeclaration.name==='cut'&&c.id!==cut))
  assert.deepEqual(witness.references.map(r=>[r.kind,r.path,r.handle]),[['refs',['layers','cut'],{site:cut,scope:'local'}]])
  assert.equal(witness.sourceSites.layerPublications,undefined)
  const leaf=witness.leaves[0],producer=site(text,'segment(a,b)')
  assert.deepEqual([leaf.publicPath,leaf.drawingPath,leaf.site],[['box','cutting','edge'],['cutting','edge'],producer])
  assert.deepEqual(fieldText(text,leaf.drawingFieldSlots).slice(1),['cutting:inLayer(cutting,cut)','edge:segment(a,b)'])
  assert.deepEqual(fieldText(text,leaf.publicFieldSlots).slice(1),['box:{cutting,guide}','cutting','edge:segment(a,b)'])
  assert.deepEqual(leaf.application,{site:site(text,'inLayer(cutting,cut)'),path:['cutting'],owner:witness.definition,handle:{site:cut,scope:'local'}})
  assert.deepEqual(selected(witness),[producer])
  assert.deepEqual(directDependencies(witness,producer),[site(text,'point(0,0)'),site(text,'point(12,0)'),producer].sort())
  assert.throws(()=>directDependencies(witness,witness.leaves[1].site),/literal Point/)
  assert.throws(()=>inspect(text),/omission unproven/)
  assert.throws(()=>inspect(text,{kind:'refs',path:['layers','missing']}))
  assert(!witness.leaves.some(l=>l.publicPath.includes('layers')||l.drawingPath.includes('layers')))
  // Existing private formal execution path still rejects Layer completely;
  // ordinary Canvas source analysis does not acquire the private refs proof.
  const input=snapshot(text),ident=inspectPatternIdentity(input,partEntry)
  assert.throws(()=>inspectFormalLayoutRoot(input,partEntry,descriptor,ident),/Unproven formal public drawing selection/)
  const canvasAuthority={...inspectPatternIdentity(input,entry),trusted:true}
  const ordinary=await preparePattern(input,entry,canvasAuthority,{canvasPreview:true})
  assert.equal(ordinary.sourceSites.layerReferencePublications,undefined)
  const selective=await preparePattern(input,entry,canvasAuthority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  assert.equal(selective.selective.presentationSites.layerPublications,undefined)
  assert.equal(selective.selective.sourceObservationSites.layerReferencePublications,undefined)
})
test('default selection uses exact original drawing membership; unused selected declaration versus unrelated root is separate',()=>{
  const absent=fixture()
  const witness=inspect(absent)
  assert.deepEqual(witness.declarations,[])
  assert.deepEqual(witness.references,[])
  assert(witness.sourceSites.calls.some(c=>c.operation==='layer'&&c.layerDeclaration.name==='cut'))
  assert.deepEqual(witness.selectedHandle,{builtin:true})
  assert.deepEqual(selected(witness),witness.leaves.map(l=>l.site))
  assert.throws(()=>inspect(fixture({unused:true})),/omission unproven/)
  const text=fixture({named:true,defaultValid:true}),explicit=inspect(text,{kind:'default'})
  const producer=site(text,'segment(a,b)')
  assert.deepEqual(selected(explicit),[producer])
  assert.deepEqual(directDependencies(explicit,producer),[site(text,'point(0,0)'),site(text,'point(12,0)'),producer].sort())
})
test('same public name can refer to a different actual drawing producer; foreign or incomplete owner is refused',()=>{
  const text=fixture({named:true,alias:true})
  const layout={...descriptor,selection:['box','cutting']}
  const witness=inspect(text,{kind:'refs',path:['layers','cut']},layout)
  const leaf=witness.leaves[0]
  assert.deepEqual([leaf.publicPath,leaf.drawingPath,leaf.site],[['box','cutting','edge'],['guide','edge'],site(text,'segment(point(1/0,0),b)')])
  assert.deepEqual(leaf.application.handle,{builtin:true})
  assert.deepEqual(selected(witness),[],'same path spelling is not the selected named Layer')
  assert.throws(()=>inspect(fixture({foreign:true}),{kind:'refs',path:['layers','cut']}))
  assert.throws(()=>inspect(fixture({named:true,dynamic:true}),{kind:'refs',path:['layers','cut']}))
  assert.throws(()=>inspect(fixture({styled:true})))
  assert.throws(()=>inspect(fixture({named:true}),{kind:'refs',path:['layers','cut']},{...descriptor,selection:['missing']}))
  // Captured metadata and exact source fingerprint remain required.
  const input=snapshot(text),identity=inspectPatternIdentity(input,partEntry)
  assert.throws(()=>inspectFormalLayerMembership(new Map([['entry.ts',text+'\n']]),sdk,partEntry,descriptor,identity,{kind:'default'}))
})

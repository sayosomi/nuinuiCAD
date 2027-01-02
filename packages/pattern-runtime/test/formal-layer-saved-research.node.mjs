import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {prepareSavedLayerResearch,currentSavedLayerResearch} from './formal-layer-saved-research.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'
const sdkRoot=new URL('../../sdk/src/',import.meta.url)
const sdk=new Map(readdirSync(sdkRoot).filter(name=>name.endsWith('.ts')).map(name=>[name,readFileSync(new URL(name,sdkRoot),'utf8')]))
const declaration={kind:'formal-output',id:'selected-layer',root:{file:'entry.ts',exportName:'Selected'},layout:{kind:'private-svg-layout',selection:['box'],placements:[{id:'one',at:{x:12,y:5},scale:1,angleDeg:0,mirror:false}],marginMm:2}}
const named={kind:'refs',path:['layers','cut']},defaults={kind:'default'}
const fixture=(useDefault=false,noNamed=false)=>`import {definePart,point,segment,layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
export const Selected=definePart({draw:()=>{
 ${noNamed?'':"const cut=layer('cut')"}
 const a=point(-0,1),b=point(12,1)
 const selected=segment(a,b)
 ${noNamed?'':"const c=point(1/0,4),d=point(8,4),excluded=segment(c,d)"}
 return {drawing:{cutting:inLayer(${useDefault?'selected':'{edge:selected}'},${useDefault?'defaultLayer':'cut'})${noNamed?'':',excluded:inLayer(excluded,'+(useDefault?'cut':'defaultLayer')+')'}},refs:{box:{cutting:${useDefault?'selected':'{edge:selected}'}${noNamed?'':',excluded'}}${noNamed?'':',layers:{cut}'}}}
}})`
function host(text,selector){
 let saved=true,revision='1',selected=declaration,permit=true
 return {state:()=>({projectId:'saved-layer-research',revision,trusted:true,permitted:permit,selectedOutput:selected,selector,read:()=>({text,saved})}),
  source(value){text=value},select(value){selector=value},dirty(){saved=false},revision(value){revision=value},permit(value){permit=value},layout(value){selected=value}}
}
test('saved Layer research owns the exact checked original Part and signed literal Point roles, with current private designation',async()=>{
 for(const [source,selector,path] of [[fixture(false),named,['cutting','edge']],[fixture(true),defaults,['cutting']],[fixture(true,true),undefined,['cutting']]]){
  const h=host(source,selector),prepared=await prepareSavedLayerResearch(declaration,h.state,sdk)
  assert.equal(prepared.plan.exportEligible,false);assert.deepEqual(prepared.plan.selection.path,path)
  assert.equal(prepared.plan.selection.points.length,2);assert(Object.is(prepared.plan.selection.points[0].x,-0))
  assert.deepEqual(prepared.plan.selection.points.map(({role,x,y})=>[role,x,y]),[['start',-0,1],['end',12,1]])
  assert(prepared.plan.rootSite.startsWith('__nui_formal_layer_research.ts:'));assert.equal(prepared.plan.identity.entry.exportName,'Selected')
  assert.equal(prepared.plan.executionIdentity.entry.exportName,'selected');assert.notEqual(prepared.plan.identity.sourceFingerprint,prepared.plan.executionIdentity.sourceFingerprint)
  assert.equal(await formalPreparationSeal(captureFormalPreparation(prepared.plan).canonical),prepared.seal)
  assert(currentSavedLayerResearch(prepared));assert(!currentSavedLayerResearch({...prepared}))
  h.select(selector===defaults?named:defaults);assert(!currentSavedLayerResearch(prepared))
  h.select(selector);h.source(source+'\n');assert(!currentSavedLayerResearch(prepared))
 }
})
test('saved Layer research refuses named omission or unsupported checked selected scope before any Worker dispatch',async()=>{
 for(const [source,selector,reason] of [
  [fixture(false),undefined,/omission/],
  [fixture(false).replace('point(-0,1)','point(0+0,1)'),named,/literal/],
  [fixture(false).replace('cutting:inLayer({edge:selected},cut)','cutting:inLayer({edge:selected,also:excluded},cut)').replace('excluded:inLayer(excluded,defaultLayer)',''),named,/selection|geometry|public body/]
 ]){
  const h=host(source,selector)
  await assert.rejects(prepareSavedLayerResearch(declaration,h.state,sdk),reason)
 }
 const h=host(fixture(false),named);h.dirty()
 await assert.rejects(prepareSavedLayerResearch(declaration,h.state,sdk),/saved source/)
})

import {describe,expect,it} from 'vitest'
import type {SourceSites} from '../../packages/pattern-runtime/src/source-sites'
import {typeScriptLayerNavigationLocations} from './typeScriptLayerNavigation'

const span={start:10,end:20}
const common={file:'piece.ts',fileHash:'hash',call:span,calleeEnd:14,argsStart:15,arguments:[]}
const sites:SourceSites={
 identity:{projectId:'project',revision:'1',sourceFingerprint:'hash',entry:{file:'entry.ts',exportName:'view'},dependencies:[]},
 helpers:[],
 calls:[
  {...common,id:'def',operation:'layer',layerDeclaration:{name:'cut'}},
  {...common,id:'apply',operation:'inLayer',presentation:{part:span,owner:span,path:['edge'],kind:'body',mode:'inline'}},
  {...common,id:'unproved',operation:'inLayer',presentation:null},
  {...common,id:'geometry',operation:'segment'}
 ]
}
const target=(site:string)=>({site,kind:'call'})

describe('read-only TypeScript Layer navigation location',()=>{
 it('resolves only current exact compiler Layer declaration/assignment ranges',()=>{
  expect(typeScriptLayerNavigationLocations(sites,'definition',[target('def')])).toEqual([{site:'def',file:'piece.ts',range:span}])
  expect(typeScriptLayerNavigationLocations(sites,'assignment',[target('apply')])).toEqual([{site:'apply',file:'piece.ts',range:span}])
 })
 it('refuses mixed, missing, duplicate and forged selection authority',()=>{
  for(const targets of [[target('apply')],[target('def'),target('geometry')],[target('missing')],[target('def'),target('def')],[{...target('def'),file:'other.ts'}],[{site:'def',kind:'definition'}],[]])
    expect(typeScriptLayerNavigationLocations(sites,'definition',targets)).toBeUndefined()
  expect(typeScriptLayerNavigationLocations(sites,'assignment',[target('unproved')])).toBeUndefined()
  expect(typeScriptLayerNavigationLocations(sites,'geometry',[target('geometry')])).toBeUndefined()
 })
})

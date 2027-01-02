import {describe,expect,it} from 'vitest'
import {defaultEffectiveDrawableLayer,resolveOccurrenceLayer,type SourceLayerAssignment} from './effectiveDrawableLayer'
import {defaultEffectiveDrawableLayer as pureDefault,resolveOccurrenceLayer as pureResolve} from './effectiveOccurrenceLayer'
import {resolveOccurrenceLayers,selectOccurrenceLayerBodies} from '@nuinuicad/nui-language/occurrence-layer'
import {DEFAULT_SOURCE_LAYER_ID} from '../dsl/sourceLexicalNamespaceIndex'

const assigned=(id:string,name:string,owner:string[],explicit=true):SourceLayerAssignment=>({layerIdentity:id,layerName:name,ownerInstancePath:owner,explicit})
describe('shared concrete occurrence Layer precedence',()=>{
  it('keeps the same canonical functions and resolves exact identity through the narrow occurrence boundary',()=>{
    expect(defaultEffectiveDrawableLayer).toBe(pureDefault)
    expect(resolveOccurrenceLayer).toBe(pureResolve)
    expect(pureDefault().layerIdentity).toBe(DEFAULT_SOURCE_LAYER_ID)
    const owner=['front'],members=resolveOccurrenceLayers([
      {id:'cut',instancePath:owner,applications:[{site:'cut-application',layer:'local-cut',instancePath:owner,order:0}]},
      {id:'guide',instancePath:owner,applications:[]}
    ],[{layerIdentity:'local-cut',layerName:'cut',ownerInstancePath:owner}])
    expect(members).toBeDefined()
    expect(selectOccurrenceLayerBodies(members!,[{kind:'identity',value:'local-cut'}])).toEqual(['cut'])
    expect(selectOccurrenceLayerBodies(members!,[{kind:'identity',value:DEFAULT_SOURCE_LAYER_ID}])).toEqual(['guide'])
  })
  it('keeps declaration identity separate from same-name instances',()=>{
    const local=assigned('layer:cut:front','cut',['front']),other=assigned('layer:cut:back','cut',['back'])
    const front=resolveOccurrenceLayer(local,[{kind:'part',assignment:other}])
    const back=resolveOccurrenceLayer(other,[{kind:'part',assignment:local}])
    expect(front.layerName).toBe(back.layerName)
    expect(front.layerIdentity).not.toBe(back.layerIdentity)
    expect(front.ownerInstancePath).toEqual(['front'])
    expect(back.ownerInstancePath).toEqual(['back'])
  })
  it('explicit body, nearest assigned Part, nearest assigned Group, builtin default',()=>{
    const body=assigned('body','body',[]),inner=assigned('inner','inner',[]),outer=assigned('outer','outer',[])
    const nearest={kind:'group' as const,assignment:inner},part={kind:'part' as const,assignment:outer}
    expect(resolveOccurrenceLayer(body,[nearest,part]).layerIdentity).toBe('body')
    expect(resolveOccurrenceLayer({...body,explicit:false},[nearest,part]).layerIdentity).toBe('outer')
    expect(resolveOccurrenceLayer(undefined,[nearest,{kind:'group',assignment:outer}]).layerIdentity).toBe('inner')
    expect(resolveOccurrenceLayer(undefined,[{kind:'other',assignment:inner}])).toEqual(defaultEffectiveDrawableLayer())
    expect(defaultEffectiveDrawableLayer().layerIdentity).toBe('source-layer:builtin:default')
  })
})

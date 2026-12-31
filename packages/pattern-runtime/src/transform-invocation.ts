import type { SourceUse, SourceInspection } from '@nuinuicad/sdk/development'
import { isTransform, sourceReferenceKind } from './source-operation.ts'
import { resultReceiptKey } from './scalar-invocation.ts'
import type { SourceSites } from './source-sites.ts'

// Only geometry has use receipts. Optional settings belong to inspections
// when actually consumed, even for an opaque options expression.
export function completeTransformRosters(sites:SourceSites,items:readonly (SourceUse|SourceInspection)[],inspection:boolean):boolean{
  if(!sites.calls.some(c=>isTransform(c.operation)))return true
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const groups=new Map<string,{roles:Set<string>;kind:string;required:string[]}>()
  for(const item of items){
    const {target,role}=item,op=calls.get(target.site)
    if(!op||!isTransform(op))continue
    const kind=sourceReferenceKind(op,target)
    if(!kind||target.projection!=='result')return false
    const required=op==='transform'?['source','from']:['source','axisPoint1','axisPoint2']
    const key=resultReceiptKey(target),result=target.pathKind??kind
    const group=groups.get(key)??{roles:new Set<string>(),kind:result,required}
    if(group.kind!==result||group.roles.has(role))return false
    group.roles.add(role)
    groups.set(key,group)
    const expected=role==='source'||inspection&&role==='result'?kind
      :required.includes(role)||op==='transform'&&role==='to'?'point'
      :inspection&&op==='transform'?(role==='mirrorX'?'boolean':role==='angle'||role==='scale'?'number':undefined):undefined
    if(!expected)return false
    if(inspection!==('value' in item))return false
    if('value' in item){
      if(item.value.kind!==expected||item.value.kind==='path'&&item.value.pathKind!==target.pathKind)return false
    }else{
      const kinds=item.pathKinds
      if(expected==='path'){
        if(!kinds||kinds.input!==result||kinds.result!==result)return false
      }else if(kinds!==undefined)return false
      if(item.input&&sourceReferenceKind(calls.get(item.input.site)??'',item.input)!==expected)return false
    }
  }
  return [...groups.values()].every(g=>g.required.every(role=>g.roles.has(role))&&(!inspection||g.roles.has('result')))
}

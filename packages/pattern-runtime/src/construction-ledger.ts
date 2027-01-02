import type { SourceOutput, SourceUse, SourceInspection, BindingInspection, InspectionValue } from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import {invocationOccurrenceKey} from './source-occurrence.ts'
import {validOffsetInvocationCensus} from './source-inspection.ts'
import {isEndpointOperation,isTransform,isResultProjection} from './source-operation.ts'
import {matchingCornerBindings,matchesPairObject} from './split-invocation.ts'
import {projectedSummary,sameSummary,resultReceiptKey} from './scalar-invocation.ts'

// Pair authority needs both actual result summaries, both consumed operands,
// and the same invocation coordinate. A missing sibling is not an editable
// single-result call. A sibling need not be returned/rendered by the author.
export function matchingConstructionLedgers(sites:SourceSites,census:readonly NonNullable<SourceUse['input']>[]|undefined,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined,privateCenter?:(origin:NonNullable<SourceUse['input']>)=>InspectionValue|undefined):boolean{
  const operations=new Map(sites.calls.filter(c=>c.operation==='split'||isEndpointOperation(c.operation)||isTransform(c.operation)).map(c=>[c.id,c.operation]))
  const ids=new Set(operations.keys())
  const needsCensus=[...operations.values()].some(isEndpointOperation)
  if(needsCensus&&!census||census&&!validOffsetInvocationCensus(census,true))return false
  const anchor=(o:SourceUse['target'])=>o.projection==='center'&&o.splitId!==undefined&&privateCenter?.(o)
    ?invocationOccurrenceKey({site:o.site,instance:o.instance,ordinal:o.ordinal,frames:o.frames,projection:'result'})
    :invocationOccurrenceKey({...o,projection:'result'})
  const declared=new Map((census??[]).map(o=>[anchor(o),o]))
  if(declared.size!==(census?.length??0))return false
  if(!ids.size)return !declared.size
  const rows=(inspections??[]).filter(i=>ids.has(i.target.site))
  const groups=new Map<string,SourceUse[]>()
  for(const use of uses??[])if(ids.has(use.target.site)){
    const key=anchor(use.target),group=groups.get(key)??[]
    group.push(use);groups.set(key,group)
  }
  const byInvocation=new Map<string,SourceInspection[]>()
  for(const row of rows){
    const key=anchor(row.target),group=byInvocation.get(key)??[]
    group.push(row);byInvocation.set(key,group)
  }
  if(groups.size!==byInvocation.size)return false
  const producers=new Map((inspections??[]).filter(r=>isResultProjection(r.target.projection)&&r.role==='result').map(r=>[resultReceiptKey(r.target),r.value]))
  const exactResults=new Map(rows.filter(r=>r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  const exactObject=(o:SourceUse['target'])=>{
    const result=exactResults.get(resultReceiptKey(o)),operation=operations.get(o.site)!
    if(operation==='extendTrim'||isTransform(operation))
      return !!result&&result.target.pathKind===o.pathKind&&result.target.resultKind===o.resultKind
    return o.projection==='center'&&!!privateCenter?.(o)||matchesPairObject(o,result)
  }
  for(const use of uses??[]){
    if(ids.has(use.target.site)&&!exactObject(use.target))return false
    if(use.input&&ids.has(use.input.site)&&!exactObject(use.input))return false
  }
  for(const [key,operands] of groups){
    const group=byInvocation.get(key),op=operations.get(operands[0]!.target.site)
    if(!group||!op)return false
    if(isTransform(op)){
      if(operands.length!==group.filter(r=>r.role!=='result'&&(r.value.kind==='point'||r.value.kind==='path')).length)return false
    }else if(operands.length!==2||group.length!==(op==='corner'?9:op==='edge'?8:4))return false
    if(isEndpointOperation(op)){
      const primary=operands.find(u=>u.role===(op==='edge'||op==='corner'?'line1':'source'))
      if(!primary||!sameSummary(primary.target,declared.get(key)))return false
      if(op==='corner'){
        const args=primary.cornerArguments
        if(!args)return false
        for(const role of ['endpoint1','endpoint2','radius','intersectionIndex'] as const){
          const value=group.find(row=>row.role===role)?.value
          if(!value||!('value' in value)||value.value!==args[role])return false
        }
      }
      declared.delete(key)
    }
    for(const use of operands){
      const row=group.find(r=>r.role===use.role),v=row?.value
      if(!row||!v||!sameSummary(row.target,use.target))return false
      if(isTransform(op)&&(row.emptyOrdinals||use.emptyOrdinals)){
        if(!row.emptyOrdinals||row.emptyOrdinals.length!==use.emptyOrdinals?.length
          ||row.emptyOrdinals.some((ordinal,i)=>ordinal!==use.emptyOrdinals![i]))return false
      }
      if(op==='corner'&&(v.kind!=='path'||v.pathKind!==use.pathKinds?.input))return false
      if(isEndpointOperation(op)){
        const origin=exactResults.get(resultReceiptKey(use.target))?.endpointSources?.[use.role==='target'?1:0]
        if(origin===undefined||!sameSummary(origin,use.input??null))return false
      }
      if(use.input){
        const expected=privateCenter?.(use.input)??projectedSummary(producers.get(resultReceiptKey(use.input)),use.input.projection)
        if(!expected||!sameSummary(expected,v))return false
      }
    }
  }
  if(declared.size)return false
  // Validate each displayed actual construction occurrence against its specific
  // producer summary; never infer a sibling from an equal cut coordinate.
  const summary=(o:SourceOutput|NonNullable<BindingInspection['geometry']>)=>privateCenter?.(o)??projectedSummary(producers.get(resultReceiptKey(o)),o.projection)
  const comparable=(expected:InspectionValue,actual:unknown):boolean=>{
    if(!actual||typeof actual!=='object')return false
    const record=actual as Record<string,unknown>
    if(expected.kind==='point')return sameSummary(expected.point,actual,true)
    if(expected.kind!=='path'||record.kind!==expected.pathKind)return false
    // Path representation may include additional concrete geometry fields.
    return Object.entries(expected).every(([key,v])=>key==='kind'||key==='pathKind'||sameSummary(v,record[key],true))
  }
  for(const output of outputs??[])if(ids.has(output.site)){
    const expected=summary(output)
    if(!groups.has(anchor(output))||!expected||!exactObject(output))return false
    let actual=value
    for(const key of output.path){if(!actual||typeof actual!=='object'||!Object.hasOwn(actual,key))return false;actual=(actual as Record<string,unknown>)[key]}
    if(!comparable(expected,actual))return false
  }
  for(const binding of bindings??[])if(binding.geometry&&ids.has(binding.geometry.site)){
    const expected=summary(binding.geometry)
    if(!expected||!groups.has(anchor(binding.geometry))||!exactObject(binding.geometry)||!sameSummary(expected,binding.value))return false
  }
  return ![...operations.values()].includes('corner')||matchingCornerBindings(sites,operations,outputs??[],bindings??[])
}

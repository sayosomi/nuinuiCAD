import {localNamedBindingValidator} from './source-record-shape.ts'
import { isResultProjection, isTransform, resultProjection, sourceReferenceKind } from './source-operation.ts'
import { sameReferenceOccurrence } from './reference-pick.ts'
import type { BindingInspection, SourceOccurrence, SourceOutput } from '@nuinuicad/sdk/development'
import type { CallSite, Definition, SourceSites } from './source-sites.ts'

export type CanvasSourceTarget = Readonly<{ site: string; kind: 'call' | 'definition' }>
export type CanvasNavigationSelection = Readonly<{
  paths: readonly (readonly string[])[]
  target: CanvasSourceTarget
}>

const pathKey = (path: readonly string[]) => JSON.stringify(path)
const hit = (range: {start:number;end:number}, offset: number) =>
  range.start<=offset&&offset<range.end?'inside':range.start<range.end&&offset===range.end?'terminal':'none'

// Source coordinates come exclusively from the compiler's current, sealed
// source table. Worker receipts name sites; they do not supply source ranges.
export function canvasSourceLocation(sites: SourceSites, target: CanvasSourceTarget): Definition | undefined {
  const call = sites.calls.find(c => c.id === target.site)
  return target.kind === 'definition' ? call?.definition : call ? {file:call.file,range:call.call} : undefined
}

/** Cheap capability query for the selected output only; no instance
 * membership or geometry roster is constructed until the command runs. */
export function nestedInstanceFrame(output:SourceOutput|undefined,isPartSite:(site:string)=>boolean){
  const frames=output?.frames,owner=frames&&frames.length>1?frames.at(-1):undefined
  return owner&&isPartSite(owner.site)?owner:undefined
}

export function createCanvasNavigation(sites: SourceSites, outputs: readonly SourceOutput[], visible: readonly (readonly string[])[], inspections?: readonly BindingInspection[]) {
  const paths = new Set(visible.map(pathKey))
  const byPath = new Map(outputs.filter(output => paths.has(pathKey(output.path))).map(output => [pathKey(output.path), output]))
  const calls = new Map(sites.calls.map(c => [c.id,c]))
  const visibleOutputs = [...byPath.values()]
  const validNamedBinding=localNamedBindingValidator(sites)
  const fromCanvas = (path: readonly string[]): CanvasNavigationSelection | undefined => {
    const output = byPath.get(pathKey(path))
    if (!output || !calls.has(output.site)) return undefined
    return {paths:[output.path],target:{site:output.site,kind:'call'}}
  }

  // A direct immutable typed reference declaration receives actual binding
  // object receipts. Reveal the exact occurrence/aliases of that value, not
  // another equal-coordinate endpoint or an arbitrary expression branch.
  const fromDirectBinding=(file:string,offset:number,previous?:CanvasNavigationSelection):CanvasNavigationSelection|undefined=>{
    const candidates=(sites.bindings??[]).flatMap(binding=>{
      if(binding.file!==file||binding.directReference!==true)return []
      const spans=[binding.name,binding.initializer]
      return spans.filter(span=>hit(span,offset)!=='none').map(span=>({binding,span,hit:hit(span,offset)}))
    })
    if(!candidates.length)return undefined
    const active=candidates.some(c=>c.hit==='inside')?candidates.filter(c=>c.hit==='inside'):candidates
    const minimum=Math.min(...active.map(c=>c.span.end-c.span.start))
    const bindings=active.filter(c=>c.span.end-c.span.start===minimum)
    if(bindings.length!==1)return undefined
    const binding=bindings[0]!.binding
    // Only the accepted inspection ledger can tie a binding execution to
    // its geometry. Every visible alias must carry that execution once.
    const evidence=new Map<string,BindingInspection>()
    const counts=new Map<string,number>()
    const expected=new Map<string,number>()
    const frameKey=(o:Pick<SourceOccurrence,'frames'>)=>o.frames.map(f=>[f.site,f.instance,f.ordinal,f.definition])
    const geometryKey=(o:SourceOccurrence)=>JSON.stringify([o.site,o.instance,o.ordinal,o.member,frameKey(o),o.projection,o.splitId,o.pathKind,o.resultKind])
    const bindingKey=(b:Pick<BindingInspection,'instance'|'ordinal'|'frames'>)=>JSON.stringify([b.instance,b.ordinal,frameKey(b)])
    for(const item of inspections??[]){
      if(item.binding!==binding.id)continue
      const key=bindingKey(item)
      if(evidence.has(key)||!item.geometry||item.value.kind!==binding.inspection)return undefined
      evidence.set(key,item)
      counts.set(item.instance,(counts.get(item.instance)??0)+1)
      const origin=geometryKey(item.geometry)
      expected.set(origin,(expected.get(origin)??0)+1)
    }
    if(!evidence.size)return undefined
    const groups=new Map<string,{origin:SourceOutput;paths:(readonly string[])[]}>()
    for(const output of visibleOutputs){
      const seen=new Set<string>()
      for(const receipt of output.bindings??[]){
        if(receipt.binding!==binding.id||receipt.members.length!==0)continue
        const key=bindingKey(receipt)
        const item=evidence.get(key)
        if(!item?.geometry||seen.has(key)||!calls.has(output.site)
          ||receipt.totalCount!==evidence.size||receipt.count!==counts.get(receipt.instance)
          ||!sameReferenceOccurrence(item.geometry,output))return undefined
        seen.add(key)
        const group=groups.get(key)
        if(group)group.paths.push(output.path)
        else groups.set(key,{origin:output,paths:[output.path]})
      }
      if(seen.size!==(expected.get(geometryKey(output))??0))return undefined
    }
    const prior=new Set(previous?.paths.map(pathKey)??[])
    const all=[...groups.values()]
    const matches=all.length===1?all:all.filter(group=>group.paths.some(path=>prior.has(pathKey(path))))
    return matches.length===1?{paths:matches[0]!.paths,target:{site:matches[0]!.origin.site,kind:'call'}}:undefined
  }

  // The Canvas root Part is the displayed drawing, not an enclosing
  // instance. Select only a concrete nested execution frame, using the
  // full actual parent chain so repeated or coincident Parts stay distinct.
  const owningInstance=(path:readonly string[]):CanvasNavigationSelection|undefined=>{
    const output=byPath.get(pathKey(path)),frames=output?.frames
    const owner=nestedInstanceFrame(output,site=>calls.get(site)?.operation==='part')
    if(!frames||!owner)return undefined
    const members=visibleOutputs.filter(candidate=>candidate.frames.length>=frames.length&&frames.every((frame,i)=>{
      const actual=candidate.frames[i]
      return actual?.site===frame.site&&actual.instance===frame.instance&&actual.ordinal===frame.ordinal&&actual.definition===frame.definition
    })).map(candidate=>candidate.path)
    return members.length?{paths:members,target:{site:owner.site,kind:'call'}}:undefined
  }

  const fromSource = (file: string, offset: number, previous?: CanvasNavigationSelection, selectedRange?: {start:number;end:number}): CanvasNavigationSelection | undefined => {
    if (!Number.isSafeInteger(offset) || offset < 0) return undefined
    // An exact range selected by a current Canvas-to-Source jump can round
    // trip its actual occurrence even if a containing call shares the end.
    // Ordinary Source requests use the active caret and inside/terminal order.
    const priorLocation=previous&&canvasSourceLocation(sites,previous.target)
    if(priorLocation?.file===file&&selectedRange&&selectedRange.start===priorLocation.range.start&&selectedRange.end===priorLocation.range.end
      &&previous?.paths.every(path=>byPath.has(pathKey(path))))return previous
    // A checked public finite member read identifies the actual caller
    // binding, not just the shared child definition or coincident sibling.
    const publicHits=(sites.bindings??[]).flatMap(binding=>binding.file===file&&binding.publicNamed?
      binding.publicNamed.reads.filter(read=>hit(read.range,offset)!=='none').map(read=>({binding,read})):[])
    if(publicHits.length){
      const active=publicHits.some(row=>hit(row.read.range,offset)==='inside')?publicHits.filter(row=>hit(row.read.range,offset)==='inside'):publicHits
      if(active.length!==1)return
      const {binding,read}=active[0]!,groups=new Map<string,{output:SourceOutput;paths:(readonly string[])[]}>()
      for(const output of visibleOutputs)for(const receipt of output.bindings??[]){
        if(receipt.binding!==binding.id||receipt.members.length!==read.members.length||!read.members.every((key,i)=>receipt.members[i]===key))continue
        if(!validNamedBinding(output,receipt))return
        const key=JSON.stringify([receipt.instance,receipt.ordinal,receipt.frames])
        const group=groups.get(key)
        if(group){if(!sameReferenceOccurrence(group.output,output))return;group.paths.push(output.path)}
        else groups.set(key,{output,paths:[output.path]})
      }
      const prior=new Set(previous?.paths.map(pathKey)??[]),all=[...groups.values()],matches=all.length===1?all:all.filter(group=>group.paths.some(path=>prior.has(pathKey(path))))
      if(matches.length!==1)return
      return {paths:matches[0]!.paths,target:{site:matches[0]!.output.site,kind:'call'}}
    }
    // A checked Named property token identifies its exact local captured
    // member, not the enclosing SDK call or another coincident output.
    const namedHits=(sites.bindings??[]).flatMap(binding=>binding.file===file&&binding.sequential?
      binding.sequential.members.flatMap(member=>member.producer?[{binding,member,range:member.key,projection:undefined},
        ...member.reads.map(read=>({binding,member,...read}))].filter(row=>hit(row.range,offset)!=='none'):[]):[])
    if(namedHits.length){
      const inside=namedHits.filter(row=>hit(row.range,offset)==='inside'),active=inside.length?inside:namedHits
      const shortest=Math.min(...active.map(row=>row.range.end-row.range.start))
      const targets=active.filter(row=>row.range.end-row.range.start===shortest)
      if(targets.length!==1)return
      const {binding,member,projection}=targets[0]!,members=projection?[...member.members,projection]:member.members
      const groups=new Map<string,{output:SourceOutput;paths:(readonly string[])[]}>()
      for(const output of visibleOutputs){
        if(!calls.has(output.site))continue
        for(const receipt of output.bindings??[]){
          if(receipt.binding!==binding.id||receipt.members.length!==members.length||!members.every((key,i)=>receipt.members[i]===key))continue
          if(!validNamedBinding(output,receipt))return
          const key=JSON.stringify([receipt.instance,receipt.ordinal,receipt.frames])
          const group=groups.get(key)
          if(group){if(!sameReferenceOccurrence(group.output,output))return;group.paths.push(output.path)}
          else groups.set(key,{output,paths:[output.path]})
        }
      }
      const previousPaths=new Set(previous?.paths.map(pathKey)??[])
      const candidates=[...groups.values()],selected=candidates.length===1?candidates:candidates.filter(group=>group.paths.some(path=>previousPaths.has(pathKey(path))))
      if(selected.length!==1)return
      return {paths:selected[0]!.paths,target:{site:selected[0]!.output.site,kind:'call'}}
    }
    const matches: Array<{call:CallSite;kind:'call'|'definition';size:number;hit:'inside'|'terminal';bindingResultKind?:'point'|'path'}> = []
    for (const call of sites.calls) {
      const callHit=hit(call.call,offset)
      if(call.file===file&&callHit!=='none')matches.push({call,kind:'call',size:call.call.end-call.call.start,hit:callHit})
      const def=call.definition
      if(call.operation==='part'&&def?.file===file){
        const defHit=hit(def.range,offset)
        if(defHit!=='none')matches.push({call,kind:'definition',size:def.range.end-def.range.start,hit:defHit})
      }
    }
    // A directly constructed immutable declaration already has a genuine
    // constructor receipt rather than a duplicate binding receipt. Its
    // checked name token may select that same current result occurrence.
    // Never infer a result from an alias, a name string, or a projected
    // endpoint when the directly declared path itself is not emitted.
    for(const binding of sites.bindings??[]){
      const proof=binding.computed
      if(binding.file!==file||!proof||!('site' in proof))continue
      const nameHit=hit(binding.name,offset)
      if(nameHit==='none')continue
      const call=calls.get(proof.site)
      if(!call||call.operation==='part'||isTransform(call.operation)||call.file!==file||call.fileHash!==binding.fileHash||call.call.start!==binding.initializer.start||call.call.end!==binding.initializer.end)continue
      matches.push({call,kind:'call',size:binding.name.end-binding.name.start,hit:nameHit,bindingResultKind:proof.kind})
    }
    if (!matches.length) return fromDirectBinding(file,offset,previous)
    const strongest=matches.some(m=>m.hit==='inside')?matches.filter(m=>m.hit==='inside'):matches
    const minimum=strongest.reduce((value,m)=>Math.min(value,m.size),Infinity)
    const best=strongest.filter(m=>m.size===minimum)
    const previousPaths=new Set(previous?.paths.map(pathKey)??[])
    const groups=new Map<string,{paths:(readonly string[])[];target:CanvasSourceTarget}>()
    const groupPathSets=new Map<string,Set<string>>()
    for (const {call,kind,bindingResultKind} of best) {
      if(call.operation==='part'){
        for(const output of visibleOutputs){
          for(const frame of output.frames){
            if(frame.site!==call.id)continue
            // Same call site inside a loop can produce several instances.
            // Use the actual frame identity, never array order or coordinates.
            const key=JSON.stringify([call.id,frame.instance])
            let group=groups.get(key)
            let seen=groupPathSets.get(key)
            if(!group||!seen){group={paths:[],target:{site:call.id,kind}};seen=new Set();groups.set(key,group);groupPathSets.set(key,seen)}
            const path=pathKey(output.path)
            if(!seen.has(path)){seen.add(path);group.paths.push(output.path)}
          }
        }
      }else{
        const candidates=visibleOutputs.filter(o=>o.site===call.id&&(!bindingResultKind||isResultProjection(o.projection)&&sourceReferenceKind(call.operation,o)===bindingResultKind))
        // Projection preference is scoped to one actual occurrence. A
        // visible endpoint of a different loop occurrence must not disappear
        // merely because another occurrence displays its entire line.
        const occurrences=new Map<string,SourceOutput[]>()
        for(const output of candidates){
          const key=JSON.stringify([output.instance,output.site,output.ordinal,output.member,resultProjection(output.projection)])
          const group=occurrences.get(key)??[]
          group.push(output);occurrences.set(key,group)
        }
        for(const [occurrenceKey,group] of occurrences){
          if(bindingResultKind){
            // All returned aliases of one canonical constructor result are
            // one source-name scope, like an immutable reference binding.
            // Separate execution instances still require a prior selection.
            groups.set(JSON.stringify(['binding-result',occurrenceKey]),{paths:group.map(o=>o.path),target:{site:call.id,kind:'call'}})
            continue
          }
          const direct=group.filter(o=>isResultProjection(o.projection))
          const current=group.filter(o=>previousPaths.has(pathKey(o.path)))
          for(const output of current.length?current:direct.length?direct:group){
            groups.set(pathKey(output.path),{paths:[output.path],target:{site:call.id,kind:'call'}})
          }
        }
      }
    }
    if(groups.size===1)return groups.values().next().value
    // Round-trip from a displayed, current selection may disambiguate
    // repeated definition/array sites. Without that evidence refuse.
    const matching=[...groups.values()].filter(group=>group.paths.some(path=>previousPaths.has(pathKey(path))))
    return matching.length===1?matching[0]:undefined
  }
  return {fromSource,fromCanvas,owningInstance}
}

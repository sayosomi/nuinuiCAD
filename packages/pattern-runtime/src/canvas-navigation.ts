import { isResultProjection, resultProjection } from './source-operation.ts'
import type { SourceOutput } from '@nuinuicad/sdk/development'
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

export function createCanvasNavigation(sites: SourceSites, outputs: readonly SourceOutput[], visible: readonly (readonly string[])[]) {
  const paths = new Set(visible.map(pathKey))
  const byPath = new Map(outputs.filter(output => paths.has(pathKey(output.path))).map(output => [pathKey(output.path), output]))
  const calls = new Map(sites.calls.map(c => [c.id,c]))
  const visibleOutputs = [...byPath.values()]
  const fromCanvas = (path: readonly string[]): CanvasNavigationSelection | undefined => {
    const output = byPath.get(pathKey(path))
    if (!output || !calls.has(output.site)) return undefined
    return {paths:[output.path],target:{site:output.site,kind:'call'}}
  }

  const fromSource = (file: string, offset: number, previous?: CanvasNavigationSelection, selectedRange?: {start:number;end:number}): CanvasNavigationSelection | undefined => {
    if (!Number.isSafeInteger(offset) || offset < 0) return undefined
    // An exact range selected by a current Canvas-to-Source jump can round
    // trip its actual occurrence even if a containing call shares the end.
    // Ordinary Source requests use the active caret and inside/terminal order.
    const priorLocation=previous&&canvasSourceLocation(sites,previous.target)
    if(priorLocation?.file===file&&selectedRange&&selectedRange.start===priorLocation.range.start&&selectedRange.end===priorLocation.range.end
      &&previous?.paths.every(path=>byPath.has(pathKey(path))))return previous
    const matches: Array<{call:CallSite;kind:'call'|'definition';size:number;hit:'inside'|'terminal'}> = []
    for (const call of sites.calls) {
      const callHit=hit(call.call,offset)
      if(call.file===file&&callHit!=='none')matches.push({call,kind:'call',size:call.call.end-call.call.start,hit:callHit})
      const def=call.definition
      if(call.operation==='part'&&def?.file===file){
        const defHit=hit(def.range,offset)
        if(defHit!=='none')matches.push({call,kind:'definition',size:def.range.end-def.range.start,hit:defHit})
      }
    }
    if (!matches.length) return undefined
    const strongest=matches.some(m=>m.hit==='inside')?matches.filter(m=>m.hit==='inside'):matches
    const minimum=strongest.reduce((value,m)=>Math.min(value,m.size),Infinity)
    const best=strongest.filter(m=>m.size===minimum)
    const previousPaths=new Set(previous?.paths.map(pathKey)??[])
    const groups=new Map<string,{paths:(readonly string[])[];target:CanvasSourceTarget}>()
    const groupPathSets=new Map<string,Set<string>>()
    for (const {call,kind} of best) {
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
        const candidates=visibleOutputs.filter(o=>o.site===call.id)
        // Projection preference is scoped to one actual occurrence. A
        // visible endpoint of a different loop occurrence must not disappear
        // merely because another occurrence displays its entire line.
        const occurrences=new Map<string,SourceOutput[]>()
        for(const output of candidates){
          const key=JSON.stringify([output.instance,output.site,output.ordinal,resultProjection(output.projection)])
          const group=occurrences.get(key)??[]
          group.push(output);occurrences.set(key,group)
        }
        for(const group of occurrences.values()){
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
  return {fromSource,fromCanvas}
}

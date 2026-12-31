import type { InspectionValue, SourceInspection, SourceOccurrence } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'

const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const only=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).every(key=>keys.includes(key))
const point=(value:unknown)=>record(value)&&only(value,['x','y'])&&finite(value.x)&&finite(value.y)
export function validInspectionValue(value:unknown):value is InspectionValue{
  if(!record(value))return false
  if(value.kind==='number')return only(value,['kind','value'])&&finite(value.value)
  if(value.kind==='point')return only(value,['kind','point'])&&point(value.point)
  return value.kind==='path'&&only(value,['kind','pathKind','start','end','length','startAngleDeg','endAngleDeg'])
    &&(value.pathKind==='segment'||value.pathKind==='bezier')&&point(value.start)&&point(value.end)&&finite(value.length)&&value.length>=0
    &&(value.startAngleDeg===undefined||finite(value.startAngleDeg))&&(value.endAngleDeg===undefined||finite(value.endAngleDeg))
}

const boundedText=(value:unknown):value is string=>typeof value==='string'&&value.length<=16384
const ordinal=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
function validTarget(value:unknown):value is SourceOccurrence{
  return record(value)&&only(value,['site','instance','ordinal','projection','frames'])&&boundedText(value.site)&&boundedText(value.instance)
    &&ordinal(value.ordinal)&&value.projection==='result'&&Array.isArray(value.frames)&&value.frames.length<=128
    &&Array.from(value.frames).every(frame=>record(frame)&&only(frame,['site','instance','definition','ordinal'])&&boundedText(frame.site)&&boundedText(frame.instance)
      &&ordinal(frame.definition)&&ordinal(frame.ordinal))
}
export function validSourceInspections(values:unknown):values is readonly SourceInspection[]{
  if(!Array.isArray(values)||values.length>10000)return false
  let chars=0
  return Array.from(values).every((item:unknown)=>{
    if(!record(item)||!only(item,['target','role','value'])||!boundedText(item.role)||!validTarget(item.target)||!validInspectionValue(item.value))return false
    const target=item.target
    chars+=target.site.length+target.instance.length+item.role.length+128+target.frames.reduce((n,frame)=>n+frame.site.length+frame.instance.length,0)
    return chars<=2*1024*1024
  })
}

export function validInspectionSites(sites:SourceSites,values:readonly SourceInspection[]):boolean{
  if(!validSourceInspections(values))return false
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  const seen=new Set<string>()
  for(const item of values){
    const target=item.target,call=target&&calls.get(target.site)
    if(!call||call.operation==='part'||target.projection!=='result'||typeof target.instance!=='string'||!Number.isSafeInteger(target.ordinal)||target.ordinal<0
      ||target.frames.length>128||target.instance!==(target.frames.at(-1)?.instance??'entry')
      ||target.frames.some(frame=>calls.get(frame.site)?.operation!=='part'||!calls.get(frame.site)?.definition))return false
    const key=JSON.stringify([target.instance,target.site,target.ordinal,item.role])
    if(seen.has(key))return false
    seen.add(key)
    if(item.role==='result'){
      if(call.operation==='segment'||call.operation==='bezier'){
        if(item.value.kind!=='path'||item.value.pathKind!==call.operation)return false
      }else if(item.value.kind!=='point')return false
      continue
    }
    const argument=call.arguments.find(argument=>argument.role===item.role)
    // Opaque options may yield real normalized receipt roles, but have no
    // exact authored source slot. Only matching typed slots can be queried.
    if(argument&&((argument.referenceKind==='point'&&item.value.kind!=='point')||(argument.type==='number'&&item.value.kind!=='number')))return false
  }
  return true
}

export type InspectionSelection = Readonly<{file:string;offset:number;start:number;end:number}>
export type InspectionRow = Readonly<{role:string;value:string;unit:'mm'|'deg';copy:string}>
export type InspectionQuery = Readonly<{status:'ok';rows:readonly InspectionRow[];path?:readonly string[]}> |
  Readonly<{status:'outside'|'not-executed'|'ambiguous'|'unavailable'}>

const hit=(range:{start:number;end:number},offset:number)=>range.start<=offset&&offset<range.end
const sameOccurrence=(a:SourceOccurrence,b:SourceOccurrence)=>a.site===b.site&&a.ordinal===b.ordinal&&a.instance===b.instance
  &&JSON.stringify(a.frames)===JSON.stringify(b.frames)
const numberText=(value:number)=>Object.is(value,-0)?'-0':String(value)
const coordinate=(point:{x:number;y:number})=>'('+numberText(point.x)+', '+numberText(point.y)+')'
function rowsFor(role:string,value:InspectionValue):readonly InspectionRow[]{
  const numeric=(role:string,number:number,unit:InspectionRow['unit']='mm'):InspectionRow=>{
    const copy=numberText(number);return {role,value:copy,unit,copy}
  }
  const pointRow=(role:string,point:{x:number;y:number}):InspectionRow=>{
    const copy=coordinate(point);return {role,value:copy,unit:'mm',copy}
  }
  if(value.kind==='number')return [numeric(role,value.value,/(?:^|\.)angle$|(?:start|end)Angle$/u.test(role)?'deg':'mm')]
  if(value.kind==='point')return [pointRow(role,value.point),numeric(role+'.x',value.point.x),numeric(role+'.y',value.point.y)]
  return [numeric('length',value.length),pointRow('start',value.start),pointRow('end',value.end),
    ...(value.startAngleDeg===undefined?[]:[numeric('startAngle',value.startAngleDeg,'deg')]),
    ...(value.endAngleDeg===undefined?[]:[numeric('endAngle',value.endAngleDeg,'deg')])]
}

// Current receipt lookup only. Static spans identify the authored role;
// the executed occurrence (not identical numeric coordinates) owns values.
export function inspectSourceEvaluation(sites:SourceSites,receipts:readonly SourceInspection[]|undefined,selection:InspectionSelection,
  outputs:readonly (SourceOccurrence&{path:readonly string[]})[],selected?:SourceOccurrence):InspectionQuery{
  const {file,offset,start,end}=selection
  if(![offset,start,end].every(Number.isSafeInteger)||start<0||end<start||offset<start||offset>end)return {status:'outside'}
  const exact=(range:{start:number;end:number})=>start!==end&&range.start===start&&range.end===end
  const authored=(range:{start:number;end:number})=>start===end?hit(range,offset):exact(range)
  const calls=sites.calls.filter(call=>call.file===file&&call.operation!=='part')
  const direct=calls.filter(call=>exact(call.call)||hit(call.call,offset))
  const named=sites.bindings?.filter(binding=>binding.file===file&&authored(binding.name))??[]
  const bound=direct.length?[]:calls.filter(call=>named.some(binding=>binding.initializer.start===call.call.start&&binding.initializer.end===call.call.end))
  const terminal=direct.length||bound.length?[]:calls.filter(call=>offset===call.call.end)
  const matching=direct.length?direct:bound.length?bound:terminal
  if(!matching.length)return {status:'outside'}
  const exactCall=matching.filter(call=>exact(call.call)),pool=exactCall.length?exactCall:matching
  const smallest=Math.min(...pool.map(call=>call.call.end-call.call.start))
  const best=pool.filter(call=>call.call.end-call.call.start===smallest)
  if(best.length!==1)return {status:'outside'}
  const call=best[0]!
  const eligible=call.arguments.filter(argument=>argument.type==='number'||argument.referenceKind==='point')
  const roleMatches=exactCall.length||bound.length?[]:eligible.filter(argument=>authored(argument.value)||!!argument.key&&authored(argument.key))
  if(roleMatches.length>1||start!==end&&!exactCall.length&&!bound.length&&!roleMatches.length)return {status:'outside'}
  const role=roleMatches[0]?.role??'result'
  // Opaque object values have no canonical editable/inspectable scalar slot.
  if(role==='result'&&!exactCall.length&&!bound.length&&call.arguments.some(argument=>hit(argument.value,offset)))return {status:'outside'}
  if(!receipts||!validInspectionSites(sites,receipts))return {status:'unavailable'}
  let matches=receipts.filter(receipt=>receipt.target.site===call.id&&receipt.role===role)
  if(!matches.length)return {status:'not-executed'}
  if(selected){
    const same=matches.filter(receipt=>sameOccurrence(receipt.target,selected))
    if(same.length===1)matches=same
    else if(selected.site===call.id){
      // The selected generation of this actual call cannot borrow an
      // argument from a different loop ordinal or part invocation.
      return {status:'not-executed'}
    }else{
      // Compare actual enclosing invocation paths, not just the leaf
      // owner. A selected parent can identify its descendant receipt, but
      // never a child of a different invocation of the same parent.
      type Frame=SourceOccurrence['frames'][number]
      const sameFrame=(a:Frame,b:Frame)=>a.instance===b.instance&&a.site===b.site&&a.definition===b.definition&&a.ordinal===b.ordinal
      const definitions=new Map(sites.calls.filter(call=>call.definition).map(call=>[call.id,call.definition!]))
      const lexicalKey=(frame:Frame)=>{
        const definition=definitions.get(frame.site)
        return definition?JSON.stringify([definition.file,definition.range.start,definition.range.end]):undefined
      }
      // Use the deepest actual frame for each common runtime or lexical
      // part definition. Recursion can repeat that definition along an
      // otherwise identical prefix, so prefix-only matching is insufficient.
      const lastFrames=(frames:SourceOccurrence['frames'])=>{
        const map=new Map<string,{frame:Frame;depth:number}>()
        for(const [index,frame] of frames.entries()){
          const entry={frame,depth:index+1},key=lexicalKey(frame)
          map.set('runtime:'+frame.definition,entry)
          if(key!==undefined)map.set('lexical:'+key,entry)
        }
        return map
      }
      const selectedFrames=lastFrames(selected.frames)
      let requiredDepth=0
      const qualified=matches.flatMap(receipt=>{
        const frames=receipt.target.frames,other=selected.frames
        let common=0
        while(common<frames.length&&common<other.length&&sameFrame(frames[common]!,other[common]!))common++
        let conflictDepth=0
        for(const [key,actual] of lastFrames(frames)){
          const expected=selectedFrames.get(key)
          if(expected&&!sameFrame(actual.frame,expected.frame))conflictDepth=Math.max(conflictDepth,expected.depth)
        }
        if(conflictDepth){
          requiredDepth=Math.max(requiredDepth,conflictDepth)
          return []
        }
        return [{receipt,common}]
      })
      if(!qualified.length)return {status:'not-executed'}
      const depth=Math.max(...qualified.map(item=>item.common))
      // An unrelated root/sibling receipt cannot hide the fact that this
      // selected part did not execute a matching source call.
      if(depth<requiredDepth)return {status:'not-executed'}
      matches=qualified.filter(item=>item.common===depth).map(item=>item.receipt)
    }
  }
  if(matches.length!==1)return {status:'ambiguous'}
  const match=matches[0]!,output=outputs.find(output=>sameOccurrence(output,match.target)&&output.projection==='result')
  return {status:'ok',rows:rowsFor(role,match.value),...(output?{path:output.path}:{})}
}

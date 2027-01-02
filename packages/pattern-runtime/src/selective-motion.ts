import type {DemandReceipt,CanvasGeometry,SourceOutput} from '@nuinuicad/sdk/development'
import {canonicalMotionRoles,motionNumber,observedMotionNumber} from './contracts.ts'
import type {SelectivePlan,SelectiveMotionPlan,SelectiveMotionRole,SelectiveMotionOperand} from './contracts.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'
import {siteAfterEdits,correspondsEdits,indexCallsAfterEdits} from './reference-pick.ts'
import type {ArgumentEdit,ArgumentSite,Span} from './source-sites.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {privateDemandCartesianMotionGraph} from './source-operation.ts'
import type {DrawingStyleProjection,DrawingLayerProjection,DrawingLayerOwners} from './returned-parts.ts'
import {remapDrawingFrames,reviseStyleLayerProjection,reviseStyleLayerOwners} from './style-revision-cache.ts'

const samePath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,index)=>key===b[index])

const sameSpan=(a:Span,b:Span)=>a.start===b.start&&a.end===b.end
const canonicalNumericToken=(text:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)&&Number.isFinite(Number(text))
function metadataShape(arg:ArgumentSite){
  const meta=arg.numericMetadata
  if(!meta||arg.kind!=='expression'||meta.call.start<arg.value.start||meta.call.end>arg.value.end||meta.call.end<=meta.call.start||
    meta.value.range.start<meta.call.start||meta.value.range.end>meta.call.end||meta.value.range.end<=meta.value.range.start||meta.options.start<meta.value.range.end||meta.options.end>meta.call.end||meta.options.end<=meta.options.start||
    !canonicalNumericToken(meta.value.text)||Number(meta.value.text)!==meta.value.value)return false
  const keys=Object.keys(meta.optionLiterals) as (keyof typeof meta.optionLiterals)[]
  if(!keys.length||keys.length>3||keys.some(key=>key!=='step'&&key!=='min'&&key!=='max'))return false
  const spans:Span[]=[]
  for(const key of keys){
    const item=meta.optionLiterals[key]
    if(!item||item.range.start<meta.options.start||item.range.end>meta.options.end||item.range.end<=item.range.start||!canonicalNumericToken(item.text)||Number(item.text)!==item.value||item.value!==meta[key]||spans.some(span=>span.start<item.range.end&&item.range.start<span.end))return false
    spans.push(item.range)
  }
  return (meta.optionLiterals.step?.value??1)===meta.step&&meta.step>0&&meta.min===meta.optionLiterals.min?.value&&meta.max===meta.optionLiterals.max?.value&&(meta.min===undefined||meta.max===undefined||meta.min<=meta.max)
}
function cartesianOperand(arg:ArgumentSite,role:SelectiveMotionRole,original:number):SelectiveMotionOperand|undefined{
  if(arg.role!==role||arg.type!=='number'||arg.shorthand)return
  const meta=arg.numericMetadata
  if(!meta)return arg.kind==='literal'?{role,range:arg.value,original:motionNumber(original)}:undefined
  if(!metadataShape(arg)||!Object.is(Number(meta.value.text),original))return
  return {role,range:meta.value.range,original:motionNumber(original),wrapper:{argument:arg.value,call:meta.call}}
}
function sameOperand(a:SelectiveMotionOperand,b:SelectiveMotionOperand){
  return a.role===b.role&&sameSpan(a.range,b.range)&&a.original===b.original&&!!a.wrapper===!!b.wrapper&&(!a.wrapper||!!b.wrapper&&sameSpan(a.wrapper.argument,b.wrapper.argument)&&sameSpan(a.wrapper.call,b.wrapper.call))
}
// The compiler seals complete original/new bytes. The Worker-side proof also
// compares the actual metadata shape and exact inner/outer source spans
// across the independently compiled candidate, including signed option text.
function sameWrapperAfterEdits(oldArg:ArgumentSite,newArg:ArgumentSite,edits:readonly ArgumentEdit[]){
  const a=oldArg.numericMetadata,b=newArg.numericMetadata
  if(!a||!b)return !a&&!b
  const delta=(position:number)=>edits.filter(edit=>edit.range.end<=position).reduce((sum,edit)=>sum+edit.newText.length-edit.oldText.length,0)
  const span=(old:Span,next:Span)=>next.start===old.start+delta(old.start)&&next.end===old.end+delta(old.end)
  if(!span(oldArg.value,newArg.value)||!span(a.call,b.call)||!span(a.options,b.options))return false
  const keys=Object.keys(a.optionLiterals) as (keyof typeof a.optionLiterals)[]
  return keys.length===Object.keys(b.optionLiterals).length&&keys.every(key=>{const x=a.optionLiterals[key],y=b.optionLiterals[key];return !!x&&!!y&&x.text===y.text&&span(x.range,y.range)})
}

// This verifies only a transient private publication. It cannot certify a
// Source write, and it requires the actual existing observed construction
// and operand rather than just accepting an echoed motion value.
export function validSelectiveMotionFrame(plan:SelectivePlan,receipt:DemandReceipt,values:readonly number[],geometry:readonly CanvasGeometry[]):boolean{
  const motion=plan.motion,sites=plan.sourceObservationSites,observation=receipt.sourceObservation
  if(!motion||!sites||!privateDemandCartesianMotionGraph(sites,!!motion.presentation||!!plan.styleRevision)||!!motion.presentation!==!!plan.presentationSites||!observation||!Array.isArray(motion.operands)||values.length!==motion.operands.length||!values.every(Number.isFinite)||!Array.isArray(motion.path)||!motion.path.length)return false
  const call=sites.calls.find(c=>c.id===motion.site&&c.file===motion.file&&(c.operation==='point'||c.operation==='offset'))
  const frame=plan.sourceUniquePaths?.find(row=>row.site===motion.site)
  if(!call||!frame||!samePath(frame.frames,motion.frames)||!canonicalMotionRoles(motion.operands.map(o=>o.role),call.operation)||
    !!motion.wrapped!==motion.operands.some(o=>!!o.wrapper)||motion.wrapped&&!!plan.presentationSites||
    motion.operands.some(operand=>!call.arguments.some(arg=>{const actual=cartesianOperand(arg,operand.role,observedMotionNumber(operand.original));return !!actual&&sameOperand(actual,operand)})))return false
  const work=receipt.work.filter(row=>row.site===motion.site)
  const outputs=observedSourceOutputs(receipt)?.filter(row=>samePath(row.path,motion.path))??[]
  const drawn=geometry.filter(row=>samePath(row.path,motion.path))
  if(work.length!==1||outputs.length!==1||drawn.length!==1||drawn[0]!.kind!=='point')return false
  const selected=outputs[0]!
  if(selected.site!==motion.site||selected.projection!=='result'||
    !samePath(selected.frames.map(f=>f.site),frame.frames)||!sameReferenceOccurrence(work[0]!.origin,selected))return false
  return motion.operands.every((operand,index)=>{
    const consumed=observation.inspections.filter(row=>row.target.site===motion.site&&row.role===operand.role)
    return consumed.length===1&&sameReferenceOccurrence(consumed[0]!.target,selected)&&
      consumed[0]!.value.kind==='number'&&Object.is(consumed[0]!.value.value,values[index])
  })
}

export type SelectiveCartesianValue=Readonly<{role:SelectiveMotionRole;original:number;value:number}>

// Both before and after must be ordinary private selective publications.
// Verify every permitted operand, including unchanged axes, and the exact
// changed subset. Edited source spans are mapped from original coordinates,
// independently of the canonical role order.
export function verifySelectiveCartesianProposal(before:SelectivePlan,after:SelectivePlan,oldReceipt:DemandReceipt,newReceipt:DemandReceipt,
  edits:readonly ArgumentEdit[],selected:SourceOutput,operands:readonly SelectiveCartesianValue[],oldGeometry:readonly CanvasGeometry[],newGeometry:readonly CanvasGeometry[],allowWrapped=false):boolean{
  const b=before.sourceObservationSites,a=after.sourceObservationSites
  if(before.motion||after.motion||!b||!a||!privateDemandCartesianMotionGraph(b,!!before.styleRevision)||!privateDemandCartesianMotionGraph(a,!!after.styleRevision)||!!before.presentationSites!==!!after.presentationSites||oldReceipt.identity!==JSON.stringify(before.identity)||newReceipt.identity!==JSON.stringify(after.identity)||
    !operands.every(o=>Number.isFinite(o.original)&&Number.isFinite(o.value)))return false
  const sorted=[...edits].sort((x,y)=>x.range.start-y.range.start)
  if(!sorted.length||sorted.length!==operands.filter(o=>!Object.is(o.original,o.value)).length||sorted.some((edit,i)=>i>0&&sorted[i-1]!.range.end>edit.range.start))return false
  const next=siteAfterEdits(b,a,sorted,selected.site)
  const old=observedSourceOutputs(oldReceipt)?.filter(output=>samePath(output.path,selected.path)&&sameReferenceOccurrence(output,selected))
  const current=observedSourceOutputs(newReceipt)?.filter(output=>samePath(output.path,selected.path))
  if(!next||old?.length!==1||current?.length!==1||!correspondsEdits(b,a,sorted,selected,current[0]!))return false
  const oldCall=b.calls.find(c=>c.id===selected.site),newCall=a.calls.find(c=>c.id===next)
  if(!oldCall||!newCall||oldCall.file!==newCall.file||!canonicalMotionRoles(operands.map(o=>o.role),oldCall.operation)||sorted.some(edit=>edit.file!==oldCall.file))return false
  const first:SelectiveMotionOperand[]=[],last:SelectiveMotionOperand[]=[]
  for(const {role,original,value} of operands){
    const oldArg=oldCall.arguments.find(arg=>arg.role===role),newArg=newCall.arguments.find(arg=>arg.role===role)
    if(!oldArg||!newArg)return false
    const firstOperand=cartesianOperand(oldArg,role,original),lastOperand=cartesianOperand(newArg,role,value)
    if(!firstOperand||!lastOperand||!!firstOperand.wrapper!==!!lastOperand.wrapper||firstOperand.wrapper&&!allowWrapped)return false
    const oldRange=firstOperand.range,newRange=lastOperand.range
    const matches=sorted.filter(edit=>edit.range.start===oldRange.start&&edit.range.end===oldRange.end)
    const changed=!Object.is(original,value)
    if(matches.length!==(changed?1:0))return false
    if(sorted.some(edit=>edit.range.start<oldArg.value.end&&edit.range.end>oldArg.value.start&&!matches.includes(edit)))return false
    const shift=sorted.filter(edit=>edit.range.end<=oldRange.start).reduce((delta,edit)=>delta+edit.newText.length-edit.oldText.length,0)
    if(newRange.start!==oldRange.start+shift||newRange.end!==newRange.start+(matches[0]?.newText.length??oldRange.end-oldRange.start)||!sameWrapperAfterEdits(oldArg,newArg,sorted))return false
    if(changed&&firstOperand.wrapper&&(matches[0]!.oldText!==oldArg.numericMetadata!.value.text||matches[0]!.newText!==newArg.numericMetadata!.value.text))return false
    first.push(firstOperand);last.push(lastOperand)
  }
  const motion=(plan:SelectivePlan,site:string,items:readonly SelectiveMotionOperand[]):SelectiveMotionPlan|undefined=>{
    const frames=plan.sourceUniquePaths?.find(row=>row.site===site)
    if(!frames)return
    return {site,path:selected.path,frames:frames.frames,file:oldCall.file,operands:items,...(items.some(o=>o.wrapper)?{wrapped:true as const}:{}),...(plan.presentationSites?{presentation:true as const}:{})}
  }
  const beforeMotion=motion(before,selected.site,first),afterMotion=motion(after,next,last)
  return !!beforeMotion&&!!afterMotion&&
    validSelectiveMotionFrame({...before,motion:beforeMotion},oldReceipt,operands.map(o=>o.original),oldGeometry)&&
    validSelectiveMotionFrame({...after,motion:afterMotion},newReceipt,operands.map(o=>o.value),newGeometry)
}

// A fresh final source run owns its own current presentation. Compare the
// prior actual projections through the exact committed literal edits; this
// is verification only, never a new returned-Part or presentation receipt.
export function sameCartesianPresentationAfterEdits(before:SelectivePlan,after:SelectivePlan,oldReceipt:DemandReceipt,newReceipt:DemandReceipt,edits:readonly ArgumentEdit[],
  prior:{style?:DrawingStyleProjection;layers?:DrawingLayerProjection;owners?:DrawingLayerOwners},
  current:{style?:DrawingStyleProjection;layers?:DrawingLayerProjection;owners?:DrawingLayerOwners}):boolean{
  if(!before.presentationSites&&!after.presentationSites)return !prior.style&&!prior.layers&&!prior.owners&&!current.style&&!current.layers&&!current.owners
  const b=before.sourceObservationSites,a=after.sourceObservationSites
  if(!b||!a||!before.presentationSites||!after.presentationSites||!prior.style||!prior.layers||!prior.owners||!current.style||!current.layers||!current.owners||b.calls.length!==a.calls.length)return false
  const index=indexCallsAfterEdits(a,edits),sites=new Map<string,{site:string;operation:string}>(),seen=new Set<string>()
  for(const row of b.calls){
    const site=index(row)
    if(!site||seen.has(site))return false
    seen.add(site);sites.set(row.id,{site,operation:row.operation})
  }
  const mapped=remapDrawingFrames(oldReceipt.frames,sites)
  if(!mapped||JSON.stringify(mapped.frames)!==JSON.stringify(newReceipt.frames))return false
  const styles=prior.style.styles.map(row=>{
    const site=sites.get(row.site)
    return site?.operation==='style'?{...row,site:site.site}:undefined
  })
  if(styles.some(row=>!row))return false
  const layers=reviseStyleLayerProjection(prior.layers,oldReceipt.frames,mapped)
  return !!layers&&JSON.stringify({bodies:prior.style.bodies,styles})===JSON.stringify(current.style)&&
    JSON.stringify(layers.bodies)===JSON.stringify(current.layers.bodies)&&
    JSON.stringify(layers.layers?.definitions)===JSON.stringify(current.layers.layers?.definitions)&&
    JSON.stringify(layers.layers?.applications)===JSON.stringify(current.layers.layers?.applications)&&
    JSON.stringify(layers.layers?.published)===JSON.stringify(current.layers.layers?.published)&&
    JSON.stringify(reviseStyleLayerOwners(prior.owners,mapped))===JSON.stringify(current.owners)
}

import type { BindingReference, SourceOccurrence, SourceOutput, SourceUse } from '@nuinuicad/sdk/development'
import type { ArgumentEdit, ArgumentSite, CallSite, SourceSites } from './source-sites.ts'

const equalPath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i])
const sameFrame=(a:SourceOccurrence['frames'][number],b:SourceOccurrence['frames'][number])=>
  a.site===b.site&&a.ordinal===b.ordinal&&a.definition===b.definition&&a.instance===b.instance

export function referenceKind(table:SourceSites,output:SourceOutput):ArgumentSite['referenceKind']{
  const operation=table.calls.find(c=>c.id===output.site)?.operation
  if(!operation||operation==='part')return undefined
  if(output.projection!=='result'||['point','offset','polar'].includes(operation))return 'point'
  return ['segment','bezier'].includes(operation)?'path':undefined
}

// A real source binding may appear in a different lexical invocation from
// the edited construction. The compiler proves lexical names separately;
// this half proves that the recorded binding exists in the actual target's
// frame. Repeated declarations within one frame are not silently collapsed.
export function applicableReferenceBindings(table:SourceSites,target:CallSite,role:string,
  selected:SourceOutput,uses:readonly SourceUse[]):readonly BindingReference[]{
  const argument=target.arguments.find(a=>a.role===role)
  if(!argument?.referenceKind||referenceKind(table,selected)!==argument.referenceKind)return []
  const slots=uses.filter(use=>use.target.site===target.id&&use.role===role)
  if(!slots.length||slots.some(use=>!use.input))return []
  return (selected.bindings??[]).filter(binding=>binding.count===1&&slots.every(({target:use})=>
    binding.frames.length<=use.frames.length&&binding.frames.every((frame,i)=>sameFrame(frame,use.frames[i]!))))
}

// Map source IDs through precisely the one proposed edit, not rendered
// coordinate equality or a second parser. Reject loss of an occurrence or
// change of its source role. Repeated frames retain their actual ordinal.
function siteAfterEdit(before:SourceSites,after:SourceSites,edit:ArgumentEdit,site:string):string|undefined{
  const old=before.calls.find(c=>c.id===site)
  if(!old)return undefined
  const delta=old.file===edit.file?edit.newText.length-edit.oldText.length:0
  function move(position:number){
    if(!delta)return position
    if(position<edit.range.start)return position
    if(position>=edit.range.end)return position+delta
    return undefined
  }
  // For a pure insertion, a prior call ending at the insertion boundary
  // has not grown. A following call starting at that position has moved.
  const start=move(old.call.start),end=edit.range.start===edit.range.end&&old.call.end===edit.range.start
    ?old.call.end:move(old.call.end)
  if(start===undefined||end===undefined)return undefined
  const matches=after.calls.filter(c=>c.file===old.file&&c.operation===old.operation&&c.call.start===start&&c.call.end===end)
  return matches.length===1?matches[0]!.id:undefined
}
function corresponds(before:SourceSites,after:SourceSites,edit:ArgumentEdit,old:SourceOccurrence,next:SourceOccurrence){
  return siteAfterEdit(before,after,edit,old.site)===next.site&&old.ordinal===next.ordinal&&old.projection===next.projection
    &&old.frames.length===next.frames.length&&old.frames.every((frame,i)=>{
      const actual=next.frames[i]!
      return siteAfterEdit(before,after,edit,frame.site)===actual.site&&frame.ordinal===actual.ordinal&&frame.definition===actual.definition
    })
}

// The complete proposal must actually consume the selected SDK value, not
// a different object at the same coordinates. If the old target executed
// several times, all those occurrences must still consume the selected
// value. A relative loop binding with multiple distinct values is a
// separate proof, never presumed here.
export function verifyReferenceProposal(before:SourceSites,after:SourceSites,edit:ArgumentEdit,target:CallSite,role:string,
  selected:SourceOutput,oldUses:readonly SourceUse[],newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  if(before.identity.projectId!==after.identity.projectId||before.identity.entry.file!==after.identity.entry.file
    ||before.identity.entry.exportName!==after.identity.entry.exportName
    ||JSON.stringify(before.identity.dependencies)!==JSON.stringify(after.identity.dependencies))return false
  const site=siteAfterEdit(before,after,edit,target.id)
  if(!site||!after.calls.find(c=>c.id===site)?.arguments.some(a=>a.role===role&&a.referenceKind))return false
  if(newOutputs.filter(output=>equalPath(output.path,selected.path)&&corresponds(before,after,edit,selected,output)).length!==1)return false
  const oldSlots=oldUses.filter(use=>use.target.site===target.id&&use.role===role)
  const nextSlots=newUses.filter(use=>use.target.site===site&&use.role===role)
  return oldSlots.length>0&&oldSlots.length===nextSlots.length&&oldSlots.every(old=>{
    if(!old.input)return false
    const matches=nextSlots.filter(next=>corresponds(before,after,edit,old.target,next.target))
    return matches.length===1&&!!matches[0]!.input&&corresponds(before,after,edit,selected,matches[0]!.input!)
  })
}

export type ReferenceDraftHole=Readonly<{target:CallSite;argument:ArgumentSite;cursor:number;whitespace:string}>

// A retained display is eligible only when exactly one previously verified
// reference value has become an empty draft slot. All other files and all
// other source text must be byte-identical. No general stale-graph fallback.
export function referenceDraftHole(table:SourceSites,before:ReadonlyMap<string,string>,current:ReadonlyMap<string,string>,
  file:string,cursor:number):ReferenceDraftHole|undefined{
  const old=before.get(file),next=current.get(file)
  if(old===undefined||next===undefined||old===next||before.size!==current.size
    ||!Number.isSafeInteger(cursor)||[...before].some(([path,text])=>path!==file&&current.get(path)!==text))return undefined
  const matches:ReferenceDraftHole[]=[]
  for(const target of table.calls){
    if(target.file!==file)continue
    for(const argument of target.arguments){
      if(!argument.referenceKind||argument.kind!=='reference')continue
      const {start,end}=argument.value
      const prefix=old.slice(0,start),suffix=old.slice(end)
      if(next.length<prefix.length+suffix.length||!next.startsWith(prefix)||!next.endsWith(suffix))continue
      const whitespace=next.slice(start,next.length-suffix.length)
      if(!/^\s*$/u.test(whitespace)||cursor<start||cursor>start+whitespace.length)continue
      matches.push({target,argument,cursor,whitespace})
    }
  }
  return matches.length===1?matches[0]:undefined
}

export function sameReferenceOccurrence(a:SourceOccurrence,b:SourceOccurrence):boolean{
  return a.instance===b.instance&&a.site===b.site&&a.ordinal===b.ordinal&&a.projection===b.projection
    &&a.frames.length===b.frames.length&&a.frames.every((f,i)=>sameFrame(f,b.frames[i]!))
}

export type FreshReferenceChoice=Readonly<{role:string;selected:SourceOutput}>
// A newly inserted call has no predecessor target roster. The complete
// real Worker must provide a unique new site and an actual consuming slot
// for every pick, and all actual invocations must consume that same
// predecessor geometry. Never accept partially typed synthetic arguments.
export function verifyFreshReferenceProposal(before:SourceSites,after:SourceSites,insertion:ArgumentEdit,
  call:Readonly<{start:number;end:number}>,operation:string,choices:readonly FreshReferenceChoice[],
  newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  if(before.identity.projectId!==after.identity.projectId||before.identity.entry.file!==after.identity.entry.file
    ||before.identity.entry.exportName!==after.identity.entry.exportName
    ||JSON.stringify(before.identity.dependencies)!==JSON.stringify(after.identity.dependencies)
    ||insertion.range.start!==insertion.range.end||insertion.oldText!==''||!choices.length
    ||call.start<insertion.range.start||call.end>insertion.range.start+insertion.newText.length
    ||new Set(choices.map(c=>c.role)).size!==choices.length)return false
  const targets=after.calls.filter(c=>c.file===insertion.file&&c.operation===operation&&c.call.start===call.start&&c.call.end===call.end)
  if(targets.length!==1)return false
  const target=targets[0]!
  return choices.every(({role,selected})=>{
    if(!target.arguments.some(a=>a.role===role&&a.kind==='reference'&&a.referenceKind===referenceKind(before,selected)))return false
    if(newOutputs.filter(output=>equalPath(output.path,selected.path)&&corresponds(before,after,insertion,selected,output)).length!==1)return false
    const slots=newUses.filter(use=>use.target.site===target.id&&use.role===role)
    return slots.length>0&&slots.every(slot=>!!slot.input&&corresponds(before,after,insertion,selected,slot.input))
  })
}

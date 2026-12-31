import type { SourceInvocation, SourceOccurrence } from '@nuinuicad/sdk/development'

export const sameSourceFrame=(a:SourceOccurrence['frames'][number],b:SourceOccurrence['frames'][number])=>
  a.site===b.site&&a.ordinal===b.ordinal&&a.definition===b.definition&&a.instance===b.instance

// A single authored collection call can produce multiple actual geometry
// members. Site and invocation ordinal alone do not identify a member.
export function sameReferenceOccurrence(a:SourceInvocation,b:SourceInvocation):boolean{
  return a.member===b.member&&a.resultKind===b.resultKind&&a.pathKind===b.pathKind&&a.instance===b.instance&&a.site===b.site&&a.ordinal===b.ordinal&&a.projection===b.projection&&a.splitId===b.splitId
    &&a.frames.length===b.frames.length&&a.frames.every((f,i)=>sameSourceFrame(f,b.frames[i]!))
}

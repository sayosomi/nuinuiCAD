// A foreign edit intent is retired; this owner can only navigate. No edit
// closure or reference/gesture replay crosses the document boundary.
export type ForeignCanvasNavigation<Doc,Entry> = Readonly<{
  originCurrent:()=>boolean
  requestCurrent:()=>boolean
  destinationCurrent:(doc:Doc,entry:Entry)=>boolean
  resolve:()=>PromiseLike<Readonly<{doc:Doc;entry:Entry}>|undefined>
  retire:()=>void
  activate:(doc:Doc)=>PromiseLike<boolean>
  open:(doc:Doc,entry:Entry)=>PromiseLike<boolean>
}>
export async function navigateForeignCanvas<Doc,Entry>(host:ForeignCanvasNavigation<Doc,Entry>){
  let retired=false
  const retire=()=>{if(!retired){retired=true;host.retire()}}
  try{
    if(!host.originCurrent()||!host.requestCurrent())return false
    const target=await host.resolve()
    if(!target||!host.originCurrent()||!host.requestCurrent()||!host.destinationCurrent(target.doc,target.entry))return false
    retire()
    if(!host.originCurrent()||!host.destinationCurrent(target.doc,target.entry))return false
    if(!await host.activate(target.doc)||!host.destinationCurrent(target.doc,target.entry))return false
    return await host.open(target.doc,target.entry)
  }catch{return false}
  finally{retire()}
}

// Native handoff has a deliberately small monotonic state machine. A
// previously allowed owner never becomes allowed again after advancing.
export type NavigationOwner='origin'|'targetSource'|'targetCanvas'|'other'
export function createForeignNavigationLease(){
  let phase:'origin'|'sourceTransition'|'targetSource'|'nativeOpen'|'reveal'|'targetCanvas'|'completed'|'retired'='origin'
  const listeners=new Set<()=>void>()
  const retire=()=>{if(phase==='completed'||phase==='retired')return;phase='retired';for(const notify of [...listeners])notify();listeners.clear()}
  const current=()=>phase!=='retired'&&phase!=='completed'
  // The origin's selected roster owns admission until the actual native Source
  // tab transition. After that transition no origin selection can authorize
  // a destination edit, and ordinary origin cleanup must not undo the handoff.
  const requiresOriginSelection=()=>phase==='origin'||phase==='sourceTransition'
  const observe=(owner:NavigationOwner,originSelectionCurrent=true)=>{
    if(!current())return false
    if(requiresOriginSelection()&&!originSelectionCurrent){retire();return false}
    if(phase==='origin'&&owner==='origin'||phase==='sourceTransition'&&owner==='origin'||
      (phase==='targetSource'||phase==='nativeOpen'||phase==='reveal')&&owner==='targetSource'||
      phase==='targetCanvas'&&owner==='targetCanvas')return true
    if(phase==='sourceTransition'&&owner==='targetSource'){phase='targetSource';return true}
    if(phase==='reveal'&&owner==='targetCanvas'){phase='targetCanvas';return true}
    retire();return false
  }
  const startSourceTransition=()=>{if(phase!=='origin'){retire();return false};phase='sourceTransition';return true}
  const beginNativeOpen=()=>{if(phase!=='targetSource'){retire();return false};phase='nativeOpen';return true}
  const beginReveal=()=>{if(phase!=='nativeOpen'){retire();return false};phase='reveal';return true}
  const complete=()=>{if(phase!=='targetCanvas'){retire();return false};phase='completed';listeners.clear();return true}
  return {current,observe,requiresOriginSelection,startSourceTransition,beginNativeOpen,beginReveal,complete,retire,
    phase:()=>phase,
    onRetired(listener:()=>void){if(!current()){listener();return {dispose(){}}};listeners.add(listener);return {dispose(){listeners.delete(listener)}}}}
}

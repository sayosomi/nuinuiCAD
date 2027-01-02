import type {ExecutionResult, ExecutionIdentity} from './contracts.ts'
import type {FormalOutputDeclaration} from './formal-output.ts'
import type {FormalLayoutProof,FormalLayoutInputs,FormalLayoutPath} from './formal-layout.ts'
import {captureFormalPreparation} from './formal-preparation-seal.ts'
import {exactOccurrenceKey,sameSourceFrame} from './source-occurrence.ts'

// Only called after the same PatternSession has consumed the authenticated
// actual Worker receipt. This adds the formal selected-box contract to the
// complete demand receipt; it cannot authenticate a Worker result by itself.
export function formalLayoutInputs(declaration:FormalOutputDeclaration,identity:ExecutionIdentity,proof:FormalLayoutProof,
  result:Extract<ExecutionResult,{status:'success'}>,preparationSeal:string,artifactFingerprint:string):FormalLayoutInputs{
  const invalid=()=>{throw Error('Unproven current formal Layout geometry')}
  const layout=declaration.layout,receipt=result.demand,geometry=result.canvasGeometry
  if(!layout||!receipt||!geometry||geometry.length!==receipt.outputs.length||!proof.leaves.length)return invalid()
  const rootFrames=receipt.frames.filter(f=>f.site===proof.rootCallSite)
  if(rootFrames.length!==1)return invalid()
  const frame=rootFrames[0]!
  const expected=[...proof.leaves,...(proof.origin?[proof.origin]:[])]
  const slots=new Map(expected.map(leaf=>[leaf.slot,leaf])),selected=new Map<string,number>()
  if(slots.size!==expected.length)return invalid()
  for(const [i,row] of geometry.entries()){
    const slot=row.path[0],leaf=slot&&slots.get(slot)
    if(!slot||!leaf)return invalid()
    if(row.path.length===1){
      if(row.kind!==leaf.kind||selected.has(slot))return invalid()
      const occurrence=receipt.outputs[i]!
      if(occurrence.site!==leaf.site||occurrence.instance!==frame.instance||occurrence.projection!=='result'||
        !occurrence.frames.some(f=>sameSourceFrame(f,frame)))return invalid()
      selected.set(slot,i)
    }else{
      // The base validDemand receipt proves physical endpoint/center custody
      // for these nested rows. They are never independent placed geometry.
      if(leaf.kind==='point'||row.kind!=='point'||row.path.length!==2||
        !['start','end',...(leaf.kind==='arc'?['center']:[])].includes(row.path[1]!))return invalid()
    }
  }
  if(selected.size!==slots.size)return invalid()
  const paths:FormalLayoutPath[]=[],actual=new Set<string>()
  for(const leaf of proof.leaves){
    const i=selected.get(leaf.slot)
    if(i===undefined)return invalid()
    const row=geometry[i]!,occurrence=receipt.outputs[i]!
    if(row.kind==='point'||row.kind==='offsetLine'||row.kind==='joinedPath'&&(row.offsetDerived||row.measurement))return invalid()
    const key=exactOccurrenceKey(occurrence)
    // Compiler deduplication was by original immutable constructor node, not
    // coordinates; require the actual same-run distinct occurrence roster.
    if(actual.has(key))return invalid()
    actual.add(key)
    paths.push({leaf,occurrence,geometry:row})
  }
  let origin:FormalLayoutInputs['origin']={position:{x:0,y:0}}
  if(proof.origin){
    const i=selected.get(proof.origin.slot)
    if(i===undefined)return invalid()
    const row=geometry[i]!
    if(row.kind!=='point')return invalid()
    origin={position:{x:row.point.x,y:row.point.y},leaf:proof.origin,occurrence:receipt.outputs[i]!}
  }
  // Own detached immutable data, not the mutable public result or old
  // Canvas data. Snapshot while the actual accepted session is current.
  return captureFormalPreparation({identity,designationId:declaration.id,layout,paths,origin,preparationSeal,artifactFingerprint}).owned
}

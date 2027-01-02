import type {ExecutionAuthority,ExecutionIdentity} from './contracts.ts'
import {authorized} from './contracts.ts'
import type {DrawingStyleProjection,DrawingLayerProjection,DrawingLayerOwners,ReturnedPartSites,ReturnedLayerDefinition} from './returned-parts.ts'
import {sameSourceFrame} from './source-occurrence.ts'
import type {CanvasGeometry,SourceOutput} from '@nuinuicad/sdk/development'
import type {StyleRevisionCertificate} from './style-revision.ts'

// Private host-owned consistency proof for a current compiler artifact. The
// previous geometry still had to originate on the admitted private Worker
// channel. This is not authentication of a malicious trusted compiler.
async function digest(text:string){
  const bytes=new TextEncoder().encode(text)
  const result=await globalThis.crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function verifyStyleRevision(plan:StyleRevisionCertificate,identity:ExecutionIdentity,bundle:string,layerSites?:ReturnedPartSites){
  try{
    if(!/^[0-9a-f]{64}$/.test(plan.geometryKey)||!Array.isArray(plan.styles)||!plan.styles.length||plan.styles.length>10000||!Array.isArray(plan.sites)||plan.sites.length>10000)return false
    const hash=await digest(bundle)
    const layerProof=layerSites?await digest(JSON.stringify(layerSites)):undefined
    return plan.layerProof===layerProof&&hash===plan.artifactHash&&await digest(JSON.stringify([identity,plan.geometryKey,plan.sites,plan.styles,hash,layerProof]))===plan.seal
  }catch{return false}
}
export function sameStyleScope(authority:ExecutionAuthority,identity:ExecutionIdentity){
  return authorized({...authority,revision:identity.revision,sourceFingerprint:identity.sourceFingerprint},identity)
}
function index(plan:StyleRevisionCertificate){
  const keys=new Map<string,StyleRevisionCertificate['styles'][number]>(),sites=new Map<string,StyleRevisionCertificate['styles'][number]>()
  for(const row of plan.styles){
    if(!row||typeof row.site!=='string'||typeof row.key!=='string'||keys.has(row.key)||sites.has(row.site))return
    keys.set(row.key,row);sites.set(row.site,row)
  }
  return {keys,sites}
}
export function compatibleStyleProjection(projection:DrawingStyleProjection,plan:StyleRevisionCertificate){
  const expected=index(plan)
  return !!expected&&projection.styles.every(row=>{
    const source=expected.sites.get(row.site)
    return !!source&&JSON.stringify(row.properties)===JSON.stringify(source.properties)
  })
}
export function reviseStyleProjection(previous:DrawingStyleProjection,old:StyleRevisionCertificate,next:StyleRevisionCertificate):DrawingStyleProjection|undefined{
  if(old.geometryKey!==next.geometryKey)return
  const before=index(old),after=index(next)
  if(!before||!after||before.keys.size!==after.keys.size||[...before.keys.keys()].some(key=>!after.keys.has(key))||!compatibleStyleProjection(previous,old))return
  const styles=previous.styles.map(row=>{
    const prior=before.sites.get(row.site)!,replacement=after.keys.get(prior.key)!
    return Object.freeze({...row,site:replacement.site,properties:Object.freeze({...replacement.properties}),ownerPath:Object.freeze([...row.ownerPath]),path:Object.freeze([...row.path]),members:Object.freeze([...row.members])})
  })
  return Object.freeze({bodies:Object.freeze(previous.bodies.map(body=>Object.freeze({path:Object.freeze([...body.path]),instancePath:Object.freeze([...body.instancePath])}))),styles:Object.freeze(styles)})
}

// Source-offset lengths can change with a Style value even when actual
// geometry is unchanged. Pair carriers include these exact compiler site
// and concrete Part frame identities. Remap them from the prior verified
// frame chain to the new checked compiler correspondence; never publish an
// old site merely because physical coordinates compare equal.
export function reviseStyleGeometry(
  geometry:readonly CanvasGeometry[],frames:readonly SourceOutput['frames'][number][],
  old:StyleRevisionCertificate,next:StyleRevisionCertificate
){
  if(old.geometryKey!==next.geometryKey)return
  const nextSites=new Map(next.sites.map(row=>[row.key,row]))
  if(nextSites.size!==next.sites.length||new Set(next.sites.map(row=>row.site)).size!==next.sites.length||old.sites.length!==next.sites.length)return
  const sites=new Map<string,{site:string;operation:string}>()
  const oldKeys=new Set<string>()
  for(const row of old.sites){
    const current=nextSites.get(row.key)
    if(!current||current.operation!==row.operation||sites.has(row.site)||oldKeys.has(row.key))return
    oldKeys.add(row.key);sites.set(row.site,current)
  }
  const remapped=remapDrawingFrames(frames,sites)
  if(!remapped)return
  const {instances,frames:newFrames}=remapped
  const projected:CanvasGeometry[]=[]
  for(const item of geometry){
    const clone=structuredClone(item)
    if(!('pairOccurrence' in item)){projected.push(clone);continue}
    if(typeof item.pairOccurrence!=='string')return
    let carrier:unknown
    try{carrier=JSON.parse(item.pairOccurrence)}catch{return}
    if(!Array.isArray(carrier)||carrier.length!==6||typeof carrier[1]!=='string'||typeof carrier[2]!=='string')return
    const site=sites.get(carrier[1]),instance=instances.get(carrier[2])
    if(!site||instance===undefined)return
    carrier[1]=site.site;carrier[2]=instance
    projected.push(Object.assign(clone,{pairOccurrence:JSON.stringify(carrier)}))
  }
  return {geometry:projected,frames:newFrames,sites,instances}
}

// Requalify actual emitted Part frames using an independently proved
// authored call-site correspondence. No geometry or Source receipt is minted.
export function remapDrawingFrames(frames:readonly SourceOutput['frames'][number][],sites:ReadonlyMap<string,{site:string;operation:string}>){
  const instances=new Map([['entry','entry']]),newFrames:SourceOutput['frames'][number][]=[]
  for(const frame of frames){
    const site=sites.get(frame.site)
    if(!site||site.operation!=='part'||instances.has(frame.instance))return
    const component=frame.definition+':'+frame.site,suffix='/'+component.length+':'+component+'#'+frame.ordinal
    if(!frame.instance.endsWith(suffix))return
    const parent=instances.get(frame.instance.slice(0,-suffix.length))
    if(parent===undefined)return
    const replacement=frame.definition+':'+site.site,instance=parent+'/'+replacement.length+':'+replacement+'#'+frame.ordinal
    instances.set(frame.instance,instance)
    newFrames.push({...frame,site:site.site,instance})
  }
  return {sites,instances,frames:newFrames}
}

// All metadata came from a previously admitted actual Worker. A Style-only
// source revision may shift call-site offsets, never the authored Layer roster.
// Preserve identity by the same certified correspondence used for geometry.
export function reviseStyleLayerProjection(previous:DrawingLayerProjection,oldFrames:readonly SourceOutput['frames'][number][],revised:NonNullable<ReturnType<typeof remapDrawingFrames>>):DrawingLayerProjection|undefined{
  const bodies=Object.freeze(previous.bodies.map(row=>Object.freeze({path:Object.freeze([...row.path]),instancePath:Object.freeze([...row.instancePath])})))
  if(!previous.layers)return Object.freeze({bodies})
  const {sites,instances,frames}=revised
  const before=new Map(oldFrames.map(f=>[f.instance,f])),after=new Map(frames.map(f=>[f.instance,f]))
  const ids=new Map<string,string>(),nextIds=new Set<string>(),definitions:ReturnedLayerDefinition[]=[]
  const builtin='source-layer:builtin:default'
  for(const row of previous.layers.definitions){
    if(ids.has(row.id))return
    if(row.id===builtin){
      if(row.name!=='default'||row.site!==undefined||row.frames.length)return
      ids.set(row.id,row.id);nextIds.add(row.id);definitions.push(Object.freeze({id:builtin,name:row.name,frames:Object.freeze([])}));continue
    }
    const site=row.site&&sites.get(row.site)
    if(!site||site.operation!=='layer'||row.id!==JSON.stringify([row.site,row.frames.at(-1)?.instance??'entry',0]))return
    const mapped:SourceOutput['frames'][number][]=[]
    for(const frame of row.frames){
      const prior=before.get(frame.instance),instance=instances.get(frame.instance),current=instance&&after.get(instance)
      if(!prior||!sameSourceFrame(prior,frame)||!current)return
      mapped.push(Object.freeze({...current}))
    }
    const id=JSON.stringify([site.site,mapped.at(-1)?.instance??'entry',0])
    if(nextIds.has(id))return
    ids.set(row.id,id);nextIds.add(id);definitions.push(Object.freeze({...row,id,site:site.site,frames:Object.freeze(mapped)}))
  }
  const applications:NonNullable<DrawingLayerProjection['layers']>['applications'][number][]=[]
  for(const row of previous.layers.applications){
    const site=sites.get(row.site),layer=ids.get(row.layer)
    if(!site||site.operation!=='inLayer'||layer===undefined)return
    applications.push(Object.freeze({...row,site:site.site,layer,ownerPath:Object.freeze([...row.ownerPath]),path:Object.freeze([...row.path]),members:Object.freeze([...row.members])}))
  }
  const published:NonNullable<DrawingLayerProjection['layers']>['published'][number][]=[]
  for(const row of previous.layers.published){
    const id=ids.get(row.id);if(id===undefined)return
    published.push(Object.freeze({...row,id,path:Object.freeze([...row.path])}))
  }
  return Object.freeze({bodies,layers:Object.freeze({definitions:Object.freeze(definitions),applications:Object.freeze(applications),published:Object.freeze(published)})})
}

// Requalify concrete emitted Part labels using the same already verified
// frame correspondence as native pair carriers and Layer identities.
export function reviseStyleLayerOwners(previous:DrawingLayerOwners,revised:NonNullable<ReturnType<typeof remapDrawingFrames>>):DrawingLayerOwners|undefined{
  const seen=new Set<string>(),owners:DrawingLayerOwners[number][]=[]
  for(const row of previous){
    const instance=revised.instances.get(row.instance)
    if(!instance||instance==='entry'||seen.has(instance))return
    seen.add(instance);owners.push(Object.freeze({instance,path:Object.freeze([...row.path])}))
  }
  return Object.freeze(owners)
}

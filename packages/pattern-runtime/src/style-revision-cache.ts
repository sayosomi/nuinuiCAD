import type {ExecutionAuthority,ExecutionIdentity} from './contracts.ts'
import {authorized} from './contracts.ts'
import type {DrawingStyleProjection} from './returned-parts.ts'
import type {StyleRevisionCertificate} from './style-revision.ts'

// Private host-owned consistency proof for a current compiler artifact. The
// previous geometry still had to originate on the admitted private Worker
// channel. This is not authentication of a malicious trusted compiler.
async function digest(text:string){
  const bytes=new TextEncoder().encode(text)
  const result=await globalThis.crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function verifyStyleRevision(plan:StyleRevisionCertificate,identity:ExecutionIdentity,bundle:string){
  try{
    if(!/^[0-9a-f]{64}$/.test(plan.geometryKey)||!Array.isArray(plan.styles)||!plan.styles.length||plan.styles.length>10000)return false
    const hash=await digest(bundle)
    return hash===plan.artifactHash&&await digest(JSON.stringify([identity,plan.geometryKey,plan.styles,hash]))===plan.seal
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

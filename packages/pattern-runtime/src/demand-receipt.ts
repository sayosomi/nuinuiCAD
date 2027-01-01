import type { CanvasGeometry, DemandReceipt, SourceOccurrence } from '@nuinuicad/sdk/development'
import type { SelectivePlan } from './contracts.ts'
import { validSpreadAngleCensus, validTarget } from './source-inspection.ts'
import { demandOperands } from './demand-operands.ts'
import { nativeSequence } from './demand-native.ts'
import { validScalarUse } from './scalar-invocation.ts'
import { sourcePathKind, sourceProducesScalar, sourceReferenceKind, validResultKind } from './source-operation.ts'
import { sameReferenceOccurrence, sameSourceFrame } from './source-occurrence.ts'

// This proves work in one admitted generation only. It grants neither
// ordinary source authority nor permission to retain a deferred result.
export function validDemand(plan:SelectivePlan,receipt:DemandReceipt,id:string,geometry:readonly CanvasGeometry[]){
  if(receipt.id!==id||receipt.identity!==JSON.stringify(plan.identity)
    ||!Array.isArray(receipt.inputs)||!Array.isArray(receipt.frames)||!Array.isArray(receipt.work)||!Array.isArray(receipt.reads)
    ||!Array.isArray(receipt.branches)||!Array.isArray(receipt.outputs)||receipt.outputs.length!==geometry.length)return false
  const counts=receipt.counts
  if(!validSpreadAngleCensus(receipt.angles)||!counts||counts.parts!==receipt.frames.length||counts.constructions!==receipt.work.length
    ||counts.attempts!==receipt.work.length)return false
  const calls=new Map(plan.calls.map(site=>[site.id,site]))
  const frames=new Map<string,DemandReceipt['frames'][number]>()
  const parents=new Map<string,string>()
  for(const frame of receipt.frames){
    const site=calls.get(frame.site)
    if(site?.operation!=='part'||!site.definition||!Number.isSafeInteger(frame.definition)||frame.definition<1||frame.ordinal!==0)return false
    const component=frame.definition+':'+frame.site
    const suffix='/'+component.length+':'+component+'#'+frame.ordinal
    const parent=frame.instance.slice(0,-suffix.length)
    if(!frame.instance.endsWith(suffix)||frames.has(frame.instance)||parent!=='entry'&&!frames.has(parent))return false
    frames.set(frame.instance,frame)
    parents.set(frame.instance,parent)
  }
  if(!frames.has(receipt.root))return false
  const slots=new Set(plan.slots),cells=new Map<number,string>()
  const validConsumer=(cell:number)=>cell===0||cells.has(cell)
  const known=(instance:string)=>instance==='entry'||frames.has(instance)
  for(const {cell,consumer,instance,slot} of receipt.reads){
    if(!Number.isSafeInteger(cell)||cell<=0||!validConsumer(consumer)||!known(instance)||!slots.has(slot))return false
    const key=JSON.stringify([instance,slot])
    if(cells.has(cell)&&cells.get(cell)!==key)return false
    cells.set(cell,key)
  }
  for(const {slot,instance,taken,consumer} of receipt.branches){
    if(!slots.has(slot)||!known(instance)||typeof taken!=='boolean'||!validConsumer(consumer))return false
  }
  const work=new Map<string,DemandReceipt['work'][number]>()
  const centers=new Map<string,SourceOccurrence>()
  // Match actual consumed geometry objects, including Path projections,
  // to earlier construction receipts without comparing coordinates.
  function kind(input:SourceOccurrence){
    const producer=work.get(JSON.stringify([input.instance,input.site]))
    if(!producer||!sameReferenceOccurrence({...input,projection:'result'},producer.origin))return
    return sourceReferenceKind(calls.get(input.site)!.operation,input)
  }
  const sequence=nativeSequence()
  const totals=new Map<string,number>()
  for(const row of receipt.work){
    if(!row)return false
    if(calls.get(row.site)?.operation==='extendTrim')totals.set(row.site,(totals.get(row.site)??0)+1)
  }
  let next=0,dispatches=0,angleIndex=0
  for(const row of receipt.work){
    const {site,instance,origin,native,consumer}=row
    const operation=calls.get(site)?.operation
    const roles=operation&&Number.isSafeInteger(row.inputCount)&&demandOperands(operation)?.(row.inputCount,receipt.inputs[next+1]?.role)
    if(!operation||!roles||roles.length!==row.inputCount||!validTarget(origin,true)||!validResultKind(operation,origin)||origin.site!==site||origin.instance!==instance
      ||origin.projection!==(sourceProducesScalar(operation)?'scalar':'result')||origin.ordinal!==0||!validConsumer(consumer)
      ||!Array.isArray(native)||!Array.isArray(row.operands)||row.operands.length!==row.inputCount)return false
    let parent='entry'
    for(const frame of origin.frames){
      const observed=frames.get(frame.instance)
      if(!observed||!sameSourceFrame(frame,observed)||parents.get(frame.instance)!==parent)return false
      parent=frame.instance
    }
    const key=JSON.stringify([instance,site])
    if(parent!==instance||work.has(key))return false
    const paths:string[]=[]
    let authoredCenter:SourceOccurrence|undefined
    const angle=operation==='spreadAngle'?receipt.angles[angleIndex++]:undefined
    let index=0
    for(const [role,expected] of roles){
      const use:DemandReceipt['inputs'][number]|undefined=receipt.inputs[next++]
      if(!use||!validTarget(use.target,true)||use.role!==role||!sameReferenceOccurrence(use.target,origin)
        ||use.cornerArguments||use.invocationCount!==totals.get(site)||use.emptyOrdinals!==undefined)return false
      const {input,numeric}=use
      if(row.operands[index++]!==JSON.stringify([role,input?.instance,input?.site,input?.projection]))return false
      if(expected==='number'){
        if(!angle||!sameReferenceOccurrence(angle.target,origin)||!validScalarUse(use,operation,undefined)
          ||!Object.is(numeric?.operand,role==='length'?angle.length:angle.spread)||!Object.is(numeric?.result,angle.result))return false
        continue
      }
      if(!input||!validTarget(input)||kind(input)!==expected||numeric!==undefined)return false
      const producer=calls.get(input.site)!.operation
      if(sourceProducesScalar(operation)&&!validScalarUse(use,operation,producer))return false
      const inputKind=input.pathKind??sourcePathKind(producer)
      if(expected==='path')paths.push(JSON.stringify([input.instance,input.site]))
      if(operation==='arc'&&role==='center')authoredCenter=input
      if(operation==='commonTangent'&&inputKind!=='arc')return false
      if((operation==='bezierExtremePoint'||operation==='bezierBulgePoint')&&inputKind!=='bezier')return false
      if(operation==='reverse'||operation==='extendTrim'&&role==='source'){
        if(!inputKind||!use.pathKinds||Object.keys(use.pathKinds).length!==2||use.pathKinds.input!==inputKind||use.pathKinds.result!==origin.pathKind||origin.pathKind!==inputKind)return false
      }else if(use.pathKinds!==undefined)return false
    }
    if(!sequence.check(key,operation,origin.pathKind,paths,native))return false
    // Direct arc construction retains its authored Point; through makes a
    // producer-owned center. Raw reversal preserves the source's Point.
    // Other native arc rewrites may construct an as-yet unproven center.
    if((origin.pathKind??sourcePathKind(operation))==='arc'&&origin.projection==='result'){
      const center=operation==='arc'?authoredCenter:
        operation==='through'?{...origin,projection:'center' as const}:
        operation==='reverse'&&native[0]==='reverse'?centers.get(paths[0]!):undefined
      if(center)centers.set(key,center)
    }
    dispatches+=native.length
    work.set(key,row)
  }
  if(counts.dispatches!==dispatches||counts.disposals!==sequence.disposals()
    ||angleIndex!==receipt.angles.length||next!==receipt.inputs.length)return false
  const pending=new Map<string,SourceOccurrence>()
  const displayed=new Set<string>()
  const valid=receipt.outputs.every((output,index)=>{
    const item=geometry[index]
    if(!output||!item)return false
    const {path,bindings,...occurrence}=output
    if(bindings!==undefined||!Array.isArray(path)||!validTarget(occurrence))return false
    const key=JSON.stringify(path)
    if(displayed.has(key)||key!==JSON.stringify(item.path))return false
    displayed.add(key)
    const expected=pending.get(key)
    if(expected){
      if(!sameReferenceOccurrence(expected,occurrence))return false
      pending.delete(key)
    }
    if(kind(output)!==(item.kind==='point'?'point':'path')
      ||item.kind!=='point'&&item.kind!==(output.pathKind??sourcePathKind(calls.get(output.site)!.operation)))return false
    // Path projections are actual returned children of this producer.
    // The same geometry coordinates alone cannot establish endpoint identity.
    if(item.kind!=='point')for(const role of ['start','end'] as const)
      pending.set(JSON.stringify([...path,role]),{...occurrence,projection:role})
    if(item.kind==='arc'){
      const center=centers.get(JSON.stringify([output.instance,output.site]))
      if(!center)return false
      pending.set(JSON.stringify([...path,'center']),center)
    }
    return true
  })
  return valid&&pending.size===0
}

import type { CanvasGeometry, DemandReceipt, SourceOccurrence } from '@nuinuicad/sdk/development'
import type { SelectivePlan } from './contracts.ts'
import { validTarget } from './source-inspection.ts'
import { demandOperands } from './demand-operands.ts'
import { scalarOperandAcceptsProducer, sourcePathKind, sourceProducesScalar, sourceReferenceKind, validResultKind } from './source-operation.ts'
import { sameReferenceOccurrence, sameSourceFrame } from './source-occurrence.ts'

// This proves work in one admitted generation only. It grants neither
// ordinary source authority nor permission to retain a deferred result.
export function validDemand(plan:SelectivePlan,receipt:DemandReceipt,id:string,geometry:readonly CanvasGeometry[]){
  if(receipt.id!==id||receipt.identity!==JSON.stringify(plan.identity)
    ||!Array.isArray(receipt.inputs)||!Array.isArray(receipt.frames)||!Array.isArray(receipt.work)||!Array.isArray(receipt.reads)
    ||!Array.isArray(receipt.branches)||!Array.isArray(receipt.outputs)||receipt.outputs.length!==geometry.length)return false
  const counts=receipt.counts
  if(!counts||counts.parts!==receipt.frames.length||counts.constructions!==receipt.work.length
    ||counts.attempts!==receipt.work.length||counts.dispatches!==receipt.work.length)return false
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
  // Match actual consumed geometry objects, including Path projections,
  // to earlier construction receipts without comparing coordinates.
  function kind(input:SourceOccurrence){
    const producer=work.get(JSON.stringify([input.instance,input.site]))
    if(!producer||!sameReferenceOccurrence({...input,projection:'result'},producer.origin))return
    return sourceReferenceKind(calls.get(input.site)!.operation,input)
  }
  let next=0
  for(const row of receipt.work){
    const {site,instance,origin,native,consumer}=row
    const operation=calls.get(site)?.operation
    const roles=operation&&Number.isSafeInteger(row.inputCount)&&demandOperands(operation)?.(row.inputCount)
    if(!operation||!roles||roles.length!==row.inputCount||!validTarget(origin,true)||!validResultKind(operation,origin)||origin.site!==site||origin.instance!==instance
      ||origin.projection!==(sourceProducesScalar(operation)?'scalar':'result')||origin.ordinal!==0||!validConsumer(consumer)
      ||!Array.isArray(native)||native.length!==1||native[0]!==operation)return false
    let parent='entry'
    for(const frame of origin.frames){
      const observed=frames.get(frame.instance)
      if(!observed||!sameSourceFrame(frame,observed)||parents.get(frame.instance)!==parent)return false
      parent=frame.instance
    }
    const key=JSON.stringify([instance,site])
    if(parent!==instance||work.has(key))return false
    for(const [role,expected] of roles){
      const use=receipt.inputs[next++]
      if(!use?.input||!validTarget(use.input)||!validTarget(use.target,true)||use.role!==role
        ||!sameReferenceOccurrence(use.target,origin)||kind(use.input)!==expected||use.numeric||use.cornerArguments)return false
      const producer=calls.get(use.input.site)!.operation
      if(sourceProducesScalar(operation)&&!scalarOperandAcceptsProducer(operation,role,producer,use.input))return false
      if(operation==='reverse'){
        const inputKind=use.input.pathKind??sourcePathKind(producer)
        if(!inputKind||use.pathKinds?.input!==inputKind||use.pathKinds.result!==origin.pathKind||origin.pathKind!==inputKind)return false
      }else if(use.pathKinds)return false
    }
    work.set(key,row)
  }
  return next===receipt.inputs.length&&receipt.outputs.every((output,index)=>{
    const item=geometry[index]!
    return !output.bindings&&kind(output)===(item.kind==='point'?'point':'path')
      &&(item.kind==='point'||item.kind===(output.pathKind??sourcePathKind(calls.get(output.site)!.operation)))
      &&JSON.stringify(output.path)===JSON.stringify(item.path)
  })
}

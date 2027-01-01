import type { CanvasGeometry, DemandReceipt, SourceOccurrence } from '@nuinuicad/sdk/development'
import type { SelectivePlan } from './contracts.ts'
import { validSpreadAngleCensus, validTarget } from './source-inspection.ts'
import { demandOperands } from './demand-operands.ts'
import { nativeSequence } from './demand-native.ts'
import { validScalarUse } from './scalar-invocation.ts'
import { completeConstructionUseRosters } from './split-invocation.ts'
import { isEndpointOperation, resultProjection, sourcePathKind, sourceProducesScalar, sourceReferenceKind, validResultKind } from './source-operation.ts'
import { sameReferenceOccurrence, sameSourceFrame } from './source-occurrence.ts'

const halves=['near','near.start','near.end','far','far.start','far.end']
const trims=['first','first.start','first.end','second','second.start','second.end']
const edge=[...trims,'intersection']
const corner=[...trims,'arc','arc.start','arc.end','arc.center']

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
  // Match actual consumed geometry objects, including Path projections,
  // to earlier construction receipts without comparing coordinates.
  function kind(input:SourceOccurrence){
    const producer=work.get(JSON.stringify([input.instance,input.site]))
    if(!producer)return
    if(producer.members){
      if(!producer.members.some(member=>sameReferenceOccurrence(input,member)))return
    }else if(!sameReferenceOccurrence({...input,projection:'result'},producer.origin))return
    return sourceReferenceKind(calls.get(input.site)!.operation,input)
  }
  const sequence=nativeSequence()
  let memberId=0
  let next=0,dispatches=0,angleIndex=0
  for(const row of receipt.work){
    if(!row)return false
    const {site,instance,origin,native,consumer}=row
    const operation=calls.get(site)?.operation
    const roles=operation&&Number.isSafeInteger(row.inputCount)&&demandOperands(operation)?.(row.inputCount,receipt.inputs[next+1]?.role)
    const projections=operation==='split'?halves:operation==='edge'?edge:operation==='corner'?corner:undefined
    if(!operation||!roles||roles.length!==row.inputCount||!validTarget(origin,true)||!validResultKind(operation,origin)||origin.site!==site||origin.instance!==instance
      ||origin.projection!==(projections?.[0]??(sourceProducesScalar(operation)?'scalar':'result'))||origin.ordinal!==0||!validConsumer(consumer)
      ||!Array.isArray(native)||!Array.isArray(row.operands)||row.operands.length!==row.inputCount)return false
    const {members}=row
    if(projections){
      if(!Array.isArray(members)||members.length!==projections.length)return false
      for(const [i,projection] of projections.entries()){
        const member=members[i]
        if(!validTarget(member)||member.projection!==projection||member.splitId!==memberId++
          ||!sourceReferenceKind(operation,member)
          ||member.site!==site||member.instance!==instance||member.ordinal!==0
          ||member.frames.length!==origin.frames.length||!member.frames.every((frame,j)=>sameSourceFrame(frame,origin.frames[j]!)))return false
        const expected=i<3||operation==='split'?origin.pathKind:i<6?members[3]?.pathKind:operation==='corner'?'arc':undefined
        if(member.pathKind!==expected)return false
      }
      if(!sameReferenceOccurrence(members[0]!,origin))return false
    }else if(members!==undefined)return false
    let parent='entry'
    for(const frame of origin.frames){
      const observed=frames.get(frame.instance)
      if(!observed||!sameSourceFrame(frame,observed)||parents.get(frame.instance)!==parent)return false
      parent=frame.instance
    }
    const key=JSON.stringify([instance,site])
    if(parent!==instance||work.has(key))return false
    const paths:string[]=[]
    const angle=operation==='spreadAngle'?receipt.angles[angleIndex++]:undefined
    let index=0
    for(const [role,expected] of roles){
      const use:DemandReceipt['inputs'][number]|undefined=receipt.inputs[next++]
      const target=role==='line2'&&members?members[3]!:origin
      if(!use||!validTarget(use.target,true)||use.role!==role||!sameReferenceOccurrence(use.target,target)
        ||(!isEndpointOperation(operation)&&use.invocationCount!==undefined)||use.emptyOrdinals!==undefined)return false
      const {input,numeric}=use
      if(row.operands[index++]!==JSON.stringify([role,input?.instance,input?.site,input?.projection,input?.splitId,use.cornerArguments]))return false
      if(expected==='number'){
        if(!angle||!sameReferenceOccurrence(angle.target,origin)||!validScalarUse(use,operation,undefined)
          ||!Object.is(numeric?.operand,role==='length'?angle.length:angle.spread)||!Object.is(numeric?.result,angle.result))return false
        continue
      }
      if(!input||!validTarget(input)||kind(input)!==expected||numeric!==undefined)return false
      const producer=calls.get(input.site)!.operation
      if(sourceProducesScalar(operation)&&!validScalarUse(use,operation,producer))return false
      const inputKind=input.pathKind??sourcePathKind(producer)
      if(expected==='path')paths.push(JSON.stringify([input.instance,input.site,resultProjection(input.projection)]))
      if(operation==='commonTangent'&&inputKind!=='arc')return false
      if((operation==='bezierExtremePoint'||operation==='bezierBulgePoint')&&inputKind!=='bezier')return false
      if(expected==='path'&&(members||operation==='reverse'||operation==='extendTrim')){
        if(!inputKind||operation==='reverse'&&inputKind!==target.pathKind||!use.pathKinds||Object.keys(use.pathKinds).length!==2||use.pathKinds.input!==inputKind||use.pathKinds.result!==target.pathKind)return false
      }else if(use.pathKinds!==undefined)return false
    }
    if(!sequence.check(projection=>JSON.stringify([instance,site,projection]),operation,origin.pathKind,paths,native))return false
    dispatches+=native.length
    work.set(key,row)
  }
  if(counts.dispatches!==dispatches||counts.disposals!==sequence.disposals()
    ||angleIndex!==receipt.angles.length||next!==receipt.inputs.length)return false
  if(!completeConstructionUseRosters(plan,receipt.inputs)||!Array.isArray(receipt.pairPaths))return false
  let pairIndex=0
  return receipt.outputs.every((output,index)=>{
    if(!output)return false
    const {path,bindings,...occurrence}=output
    if(bindings!==undefined||!validTarget(occurrence))return false
    if(output.splitId!==undefined&&receipt.pairPaths[pairIndex++]!==JSON.stringify([output.path,output.splitId,output.site,output.instance,output.ordinal,output.projection]))return false
    const item=geometry[index]
    if(!item)return false
    if(output.splitId===undefined){
      if('pairOccurrence' in item)return false
    }else if(!('pairOccurrence' in item)||item.pairOccurrence!==JSON.stringify([output.splitId,output.site,output.instance,output.ordinal,output.projection,output.pathKind]))return false
    return kind(output)===(item.kind==='point'?'point':'path')
      &&(item.kind==='point'||item.kind===(output.pathKind??sourcePathKind(calls.get(output.site)!.operation)))
      &&JSON.stringify(path)===JSON.stringify(item.path)
  })&&pairIndex===receipt.pairPaths.length
}

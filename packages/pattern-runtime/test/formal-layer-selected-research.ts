// Trusted test Worker reconciliation, no author execution or host authority.
// The only membership decision is the narrow canonical Language Core resolver.
import {resolveOccurrenceLayers,selectOccurrenceLayerBodies} from '@nuinuicad/nui-language/occurrence-layer'
import type {demand} from '@nuinuicad/sdk/development'
import type {inspectFormalLayerMembership,FormalStaticLayerSelector} from '../src/formal-source.ts'
import type {CallSite,Definition,LayerHandleProof} from '../src/source-sites.ts'

type StaticWitness=ReturnType<typeof inspectFormalLayerMembership>
type Metadata=ReturnType<typeof demand.researchLayerIntents>
type Decision=Parameters<typeof demand.researchSelectedLayerProjection>[2]
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,i)=>key===b[i])
const within=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((key,i)=>key===b[i])
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const requireResearch:(condition:unknown,reason:string)=>asserts condition=(condition,reason)=>{if(!condition)throw Error('Unproved selected research Layer: '+reason)}
// Deliberately narrow same-generation direct root/Point+segment closure.
export function reconcileSelectedLayer(witness:StaticWitness,metadata:Metadata,selector:FormalStaticLayerSelector,rootSite:string,id:string,identity:string):Decision{
  const required:typeof requireResearch=requireResearch
  required(metadata.terminal==='research-deferred-layer-intents'&&metadata.id===id&&metadata.identity===identity&&metadata.owner.site===rootSite&&
    metadata.owner.ordinal===0&&metadata.counts.parts===1&&metadata.counts.constructions===0&&metadata.counts.dispatches===0&&metadata.counts.attempts===0&&
    metadata.targetExecutions===0&&metadata.concreteApplications===0&&metadata.publications===0&&metadata.concreteOperands.length===0&&!witness.origin,'terminal or origin')
  const instance=metadata.owner.instance,owner=witness.definition
  const framePath=[instance]
  const calls=new Map(witness.sourceSites.calls.map(call=>[call.id,call]))
  const own=(call:CallSite|undefined)=>!!call&&call.file===owner.file&&call.call.start>=witness.ownerRange.start&&call.call.end<=witness.ownerRange.end
  const sameDef=(a:Definition,b:Definition)=>a.file===b.file&&a.range.start===b.range.start&&a.range.end===b.range.end
  required(metadata.declarations.length===witness.declarations.length&&metadata.declarationCells.length===metadata.declarations.length&&
    (metadata.counts.layerDeclarations??0)===metadata.declarations.length,'declaration census')
  for(const [index,actual] of metadata.declarations.entries()){
    const expected=witness.declarations[index]!,field=metadata.declarationCells[index]!
    required(actual.site===expected.id&&actual.name===expected.layerDeclaration?.name&&actual.instance===instance&&actual.ordinal===0&&
      equal(actual.frames,[metadata.owner])&&field.instance===instance&&field.executions===1&&field.slot===expected.id+'-'+expected.call.end,'declaration identity')
  }
  const handleId=(handle:LayerHandleProof)=>{
    if('builtin' in handle)return 'source-layer:builtin:default'
    required(handle.scope==='local','foreign Layer')
    const declaration=metadata.declarations.find(row=>row.site===handle.site)
    required(declaration,'missing Layer definition');return declaration.id
  }
  const registered=metadata.registered
  required(registered&&registered.length<=1024&&new Set(registered.map(row=>row.cell)).size===registered.length,'registered memo census')
  const actualCell=(cell:typeof registered[number])=>{
    const actual=registered.find(row=>row.cell===cell.cell)
    return actual&&actual.slot===cell.slot&&actual.instance===instance
  }
  required(metadata.descriptors.length===witness.applications.length&&metadata.operands.length===metadata.descriptors.length,'descriptor census')
  for(const [index,row] of metadata.descriptors.entries()){
    const app=witness.applications[index]!,call=calls.get(app.site),operand=metadata.operands[index]!
    const draw=witness.drawingLeaves.find(leaf=>leaf.application?.site===app.site)
    required(own(call)&&call&&call.presentation&&sameDef(app.owner,owner)&&row.site===app.site&&same(row.path,app.path)&&row.order===call.call.end&&
      row.kind===call.presentation.kind&&draw&&same(row.fieldSlots,draw.drawingFieldSlots.slice(0,row.path.length+1))&&
      row.wrapper.slot===row.fieldSlots.at(-1)&&[row.wrapper,row.target,row.operand].every(actualCell)&&row.wrapper.executions===0&&row.target.executions===0&&
      operand.site===row.site&&operand.instance===instance&&operand.id===handleId(app.handle),'descriptor identity')
  }
  required(metadata.leaves.length===witness.drawingLeaves.length,'drawing census')
  for(const [index,row] of metadata.leaves.entries()){
    const expected=witness.drawingLeaves[index]!,call=calls.get(expected.site)
    required(own(call)&&call&&same(row.path,expected.drawingPath)&&same(row.fieldSlots,expected.drawingFieldSlots)&&row.producerSite===expected.site&&
      actualCell(row.cell)&&row.cell.executions===0&&row.sourceCell&&actualCell(row.sourceCell)&&row.sourceCell.executions===0&&
      row.sourceCell.slot===expected.site+'-'+call.call.end,'drawing alias identity')
  }
  const references=metadata.references,referenceHandles=metadata.referenceHandles
  required(references&&referenceHandles&&references.length===witness.leaves.length&&referenceHandles.length===witness.references.length,'public refs census')
  for(const row of references){
    const expected=witness.leaves.find(leaf=>same(leaf.publicPath,row.path)),drawing=expected&&metadata.leaves.find(leaf=>same(leaf.path,expected.drawingPath!))
    required(expected&&drawing&&row.producerSite===expected.site&&same(row.fieldSlots,expected.publicFieldSlots)&&actualCell(row.cell)&&actualCell(row.sourceCell)&&
      row.sourceCell.cell===drawing.sourceCell?.cell&&row.cell.executions===0&&row.sourceCell.executions===0,'public refs alias identity')
  }
  for(const actual of referenceHandles){
    const expected=witness.references.find(row=>same(row.path,actual.path))
    required(expected&&same(actual.fieldSlots,expected.fieldSlots)&&actual.id===handleId(expected.handle)&&actualCell(actual.cell)&&actual.cell.executions===1,'public Layer ref')
  }
  const metadataCells=new Set([...metadata.declarationCells.map(row=>row.cell),...metadata.descriptors.map(row=>row.operand.cell),...referenceHandles.map(row=>row.cell.cell)])
  required(metadata.reads.every(row=>metadataCells.has(row.cell)&&row.instance===instance&&registered.some(cell=>cell.cell===row.cell&&cell.slot===row.slot))&&
    [...metadataCells].every(cell=>metadata.reads.some(row=>row.cell===cell)),'handle-only actual read census')
  const selectedHandle=selector.kind==='default'?'source-layer:builtin:default':referenceHandles.find(row=>same(row.path,selector.path))?.id
  required(selectedHandle&&selectedHandle===handleId(witness.selectedHandle),'selected Layer identity')
  // Resolve only after independently reconciling every actual registration.
  const definitions=metadata.declarations.map(row=>({layerIdentity:row.id,layerName:row.name,ownerInstancePath:framePath}))
  const bodies=metadata.leaves.map(row=>({id:String(row.cell.cell),instancePath:framePath,applications:metadata.descriptors.flatMap((descriptor,i)=>within(descriptor.path,row.path)?[
    {site:descriptor.site,layer:metadata.operands[i]!.id,instancePath:framePath,order:descriptor.order}
  ]:[])}))
  const memberships=resolveOccurrenceLayers(bodies,definitions)
  required(memberships,'canonical effective Layer')
  const selected=selectOccurrenceLayerBodies(memberships,[{kind:'identity',value:selectedHandle}])
  required(selected.length===1,'single selected geometry')
  const leaf=metadata.leaves.find(row=>String(row.cell.cell)===selected[0])!,ref=references.find(row=>row.sourceCell.cell===leaf.sourceCell?.cell)
  const descriptor=metadata.descriptors.find(row=>within(row.path,leaf.path))
  required(leaf.sourceCell&&ref&&descriptor&&metadata.leaves.filter(row=>within(descriptor.path,row.path)).length===1,'unsupported partial wrapped record')
  // Existing checked role/definition metadata proves both direct prior
  // Point cells. No expression evaluation or guessed geometry dependency.
  const segment=calls.get(leaf.producerSite)
  required(own(segment)&&segment?.operation==='segment'&&segment.arguments.length===2&&segment.arguments.every(arg=>arg.kind==='reference'&&arg.referenceKind==='point'&&arg.definition),'direct segment')
  const sites=[segment.id],cells=[leaf.cell.cell,leaf.sourceCell.cell,descriptor.target.cell]
  for(const role of ['start','end']){
    const argument=segment.arguments.find(arg=>arg.role===role),def=argument?.definition
    required(def,'Point role')
    const binding=witness.sourceSites.bindings?.find(row=>row.file===def.file&&row.name.start===def.range.start&&row.name.end===def.range.end)
    required(binding?.computed&&'site' in binding.computed&&binding.computed.kind==='point','direct Point binding')
    const point=calls.get(binding.computed.site)
    required(own(point)&&point?.operation==='point'&&point.arguments.length===2&&point.arguments.every(arg=>arg.kind==='literal')&&
      binding.initializer.start===point.call.start&&binding.initializer.end===point.call.end&&point.call.end<segment.call.start,'checked Point dependency')
    const registeredPoint=registered.filter(row=>row.instance===instance&&row.slot===point.id+'-'+point.call.end)
    required(registeredPoint.length===1&&registeredPoint[0]!.executions===0,'registered cold Point')
    sites.push(point.id);cells.push(registeredPoint[0]!.cell)
  }
  required(new Set(sites).size===3,'distinct Point dependencies')
  return {path:leaf.path,publicPath:ref.path,handleId:selectedHandle,cells:[...new Set(cells)],sites}
}

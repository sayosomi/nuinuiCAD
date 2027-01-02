import {acceptComputedReveals} from './computed-reveal.ts'
import type {ColdComputedTopology} from './cold-computed-topology.ts'
import {canvasValueAtPath,polylineClosureLower,polylineClosureUpper} from './canvas-geometry.ts'
import type { CanvasGeometry, DemandReceipt, InspectionValue, SourceOccurrence,SourceInvocation,PolylineContourWitness,PolylineContourTransform } from '@nuinuicad/sdk/development'
import {observedMotionNumber,type SelectivePlan,type SelectiveContourPoint} from './contracts.ts'
import { validSpreadAngleCensus, validTarget, validInspectionSites, validBindingInspectionSites } from './source-inspection.ts'
import { arrayLimit, demandOperands, demandTransformRoles, demandTransformOptions } from './demand-operands.ts'
import {validSelectiveGroups} from './demand-group-membership.ts'
import {admittedDemandPartTree,plainPartRangeScope,privatePlainPartRanges} from './demand-part-ranges.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {matchesDemandPathData} from './demand-path-data.ts'
import {validPrivateConstructionInputs} from './demand-construction-inputs.ts'
import { nativeSequence } from './demand-native.ts'
import {endpointPolylineRoster,endpointPolylineMatches,samePolylineVertices} from './demand-polyline-endpoint.ts'
import {validateAggregateDemandRow} from './demand-aggregate-receipt.ts'
import { validScalarUse,matchingScalarLedgers,matchingSpreadAngles,completeScalarRosters,sameSummary } from './scalar-invocation.ts'
import { completeConstructionUseRosters } from './split-invocation.ts'
import { matchingConstructionLedgers } from './construction-ledger.ts'
import { matchingOffsetLedgers } from './offset-invocation.ts'
import { matchingFixedConstructionLedgers } from './fixed-construction-invocation.ts'
import { isEndpointOperation, isTransform, resultProjection, endpointProjection, isResultProjection, sourcePathKind, sourceProducesScalar, scalarMeasurementOperands, scalarInspectionChoices, sourceReferenceKind, validResultKind, privateDemandSourceOperation, privateDemandPresentationOperation, privateDemandPathMembers } from './source-operation.ts'
import { sameReferenceOccurrence, sameSourceFrame, exactOccurrenceKey } from './source-occurrence.ts'
import { drawingStyleProjection, drawingLayerProjection, drawingLayerOwners, exactSelectiveLayerPublications,canvasRangeMembership,type CanvasRangeMembership, type DrawingStyleProjection, type DrawingLayerProjection, type DrawingLayerOwners } from './returned-parts.ts'

const halves=['near','near.start','near.end','far','far.start','far.end']
const trims=['first','first.start','first.end','second','second.start','second.end']
const edge=[...trims,'intersection']
const corner=[...trims,'arc','arc.start','arc.end','arc.center']

// A generated pair center uses the ordinary coordinate shape plus two
// selective-only IDs. Validate both against the ordered roster below.
function validOccurrence(value:SourceOccurrence){
  if(value?.projection!=='center'||value.splitId===undefined)return validTarget(value)
  const {splitId,member,...coordinate}=value
  return Number.isSafeInteger(splitId)&&Number.isSafeInteger(member)&&coordinate.pathKind==='arc'&&validTarget(coordinate)
}

// A binding can never establish a second source of path measurement truth.
// Compare every path-specific value against the actual invocation record.
export function sameDemandPathInspection(actual:InspectionValue|undefined,value:InspectionValue):boolean{
  const samePoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)
  if(actual?.kind!=='path'||value.kind!=='path'||actual.pathKind!==value.pathKind||!samePoint(actual.start,value.start)||!samePoint(actual.end,value.end)
    ||!Object.is(actual.length,value.length)||!Object.is(actual.startAngleDeg,value.startAngleDeg)||!Object.is(actual.endAngleDeg,value.endAngleDeg))return false
  return actual.pathKind!=='arc'||!!actual.center&&!!value.center&&samePoint(actual.center,value.center)
    &&Object.is(actual.radius,value.radius)&&Object.is(actual.sweepAngleDeg,value.sweepAngleDeg)&&actual.direction===value.direction
    &&Object.is(actual.startRadiusAngleDeg,value.startRadiusAngleDeg)&&Object.is(actual.endRadiusAngleDeg,value.endRadiusAngleDeg)
}

// Root and frame census is also independent of the requested terminal.
// Preserve the original drawing validation order at its caller.
function matchesDirectPointResult(operation:'point'|'offset',roles:ReadonlyMap<string,InspectionValue>){
  const result=roles.get('result')
  if(operation==='point'){
    const x=roles.get('x'),y=roles.get('y')
    return x?.kind==='number'&&y?.kind==='number'&&result?.kind==='point'&&Object.is(result.point.x,x.value)&&Object.is(result.point.y,y.value)
  }
  const from=roles.get('from'),dx=roles.get('dx'),dy=roles.get('dy')
  return from?.kind==='point'&&dx?.kind==='number'&&dy?.kind==='number'&&result?.kind==='point'&&Object.is(result.point.x,from.point.x+dx.value)&&Object.is(result.point.y,from.point.y+dy.value)
}

function validateDemandFrames(plan:SelectivePlan,receipt:import('@nuinuicad/sdk/development').DemandWorkEvidence){
  const counts=receipt.counts
  if(!validSpreadAngleCensus(receipt.angles)||!counts||counts.parts!==receipt.frames.length||counts.constructions!==receipt.work.length
    ||counts.attempts!==receipt.work.length||(counts.collectionExtra!==undefined&&(!Number.isSafeInteger(counts.collectionExtra)||counts.collectionExtra<0)))return false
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
  return {counts,calls,frames,parents}
}

// Shared work/slot/operand proof, deliberately independent of emitted
// Canvas rows and presentation. The drawing terminal retains its own
// envelope, frame and Source/geometry validation; no new terminal is
// accepted by extracting this helper.
function validateDemandWork(plan:SelectivePlan,receipt:import('@nuinuicad/sdk/development').DemandWorkEvidence,
  calls:ReadonlyMap<string,SelectivePlan['calls'][number]>,
  frames:ReadonlyMap<string,DemandReceipt['frames'][number]>,
  parents:ReadonlyMap<string,string>,counts:DemandReceipt['counts']){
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
  const transformCounts=new Map<string,number>()
  for(const row of receipt.work)if(row&&isTransform(calls.get(row.site)?.operation??''))transformCounts.set(row.site,(transformCounts.get(row.site)??0)+1)
  const centers=new Map<string,SourceOccurrence>()
  const pathKey=(o:SourceOccurrence)=>JSON.stringify([o.instance,o.site,resultProjection(o.projection),...(isTransform(calls.get(o.site)?.operation??'')&&o.member!==undefined?[o.member]:[])])
  const generated=(o:SourceOccurrence)=>o.projection==='center'&&
    (o.splitId!==undefined||['extendTrim','reverse'].includes(calls.get(o.site)!.operation))
  // Match actual consumed geometry objects, including Path projections,
  // to earlier construction receipts without comparing coordinates.
  function kind(input:SourceOccurrence){
    const producer=work.get(JSON.stringify([input.instance,input.site]))
    if(!producer)return
    if(producer.aggregate){
      if(!producer.aggregate.members.some(member=>sameReferenceOccurrence({...input,projection:'result'},member.output)))return
    }else if(producer.members){
      if(!producer.members.some(member=>sameReferenceOccurrence(input,member)))return
    }else if(!sameReferenceOccurrence({...input,projection:'result'},producer.origin))return
    if(generated(input)){
      if(producer.members)return 'point'
      const center=centers.get(pathKey(input))
      return center&&sameReferenceOccurrence(input,center)?'point':undefined
    }
    return sourceReferenceKind(calls.get(input.site)!.operation,input)
  }
  // Shared Source checks still own every role and invocation. Only after
  // proving a generated Point's exact consumer and object identity do we
  // present it as a value without an ordinary Source reference.
  const roster=receipt.inputs.slice()
  const sequence=nativeSequence()
  let memberId=0
  let next=0,dispatches=0,angleIndex=0,collectionExtra=0
  for(const row of receipt.work){
    if(!row)return false
    const {site,instance,origin,native,consumer}=row
    const operation=calls.get(site)?.operation
    if(!validPrivateConstructionInputs(row,operation,!!plan.sourceObservationSites))return false
    if(plan.sourceObservationSites&&operation==='extract'){
      const stations=row.extractionStations
      if(!stations||Object.keys(stations).length!==2||!['left','right'].every(role=>Object.hasOwn(stations,role)))return false
      for(const station of [stations.left,stations.right])if(!station||Object.keys(station).length!==2||!Object.hasOwn(station,'segmentIndex')||!Object.hasOwn(station,'t')||!Number.isSafeInteger(station.segmentIndex)||station.segmentIndex<0||!Number.isFinite(station.t)||station.t<0||station.t>1)return false
    }else if(Object.hasOwn(row,'extractionStations'))return false
    const observesScalar=!!plan.sourceObservationSites&&!!operation&&sourceProducesScalar(operation)
    if(observesScalar?!Number.isFinite(row.scalarResult):Object.hasOwn(row,'scalarResult'))return false
    if((!plan.sourceObservationSites||!['extendTrim','edge'].includes(operation??''))&&Object.hasOwn(row,'endpointPolylineContours'))return false
    const data=(value:unknown,keys:string[])=>!!value&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>{const d=Object.getOwnPropertyDescriptor(value,key);return !!d&&'value' in d&&d.enumerable})
    if(plan.sourceObservationSites&&operation&&isTransform(operation)&&origin.pathKind==='polyline'&&!row.aggregate){
      const slot=Object.getOwnPropertyDescriptor(row,'transformPolylineTerminal')
      if(!slot?.enumerable||!('value' in slot))return false
      const terminal=row.transformPolylineTerminal
      if(!data(terminal,['closed','end'])||!terminal||typeof terminal.closed!=='boolean'||!data(terminal.end,['x','y'])||!Number.isFinite(terminal.end.x)||!Number.isFinite(terminal.end.y))return false
    }else if(Object.hasOwn(row,'transformPolylineTerminal'))return false
    if((!plan.sourceObservationSites||!row.aggregate)&&Object.hasOwn(row,'aggregatePolylineTerminals'))return false
    if(plan.sourceObservationSites&&operation==='reverse'&&origin.pathKind==='polyline'){
      const slot=Object.getOwnPropertyDescriptor(row,'reversePolylineSeam')
      if(!slot?.enumerable||!('value' in slot))return false
      const seam=row.reversePolylineSeam
      if(!data(seam,['closed','sourceEnd','resultEnd'])||!seam||typeof seam.closed!=='boolean'||![seam.sourceEnd,seam.resultEnd].every(point=>data(point,['x','y'])&&Number.isFinite(point.x)&&Number.isFinite(point.y)))return false
    }else if(Object.hasOwn(row,'reversePolylineSeam'))return false

    if(observesScalar&&operation==='lineAngle'){
      const selectors=row.scalarSelectors
      if(!selectors||Object.keys(selectors).length!==2||!Object.hasOwn(selectors,'endpoint1')||!Object.hasOwn(selectors,'endpoint2')||!['start','end'].includes(selectors.endpoint1)||!['start','end'].includes(selectors.endpoint2))return false
    }else if(Object.hasOwn(row,'scalarSelectors'))return false
    const trans=!!operation&&isTransform(operation)
    const roles=operation&&Number.isSafeInteger(row.inputCount)&&(trans?calls.get(site)?.transformRoles:demandOperands(operation)?.(row.inputCount,receipt.inputs[next+1]?.role))
    if(plan.sourceObservationSites&&operation==='extract'){
      if(!roles)return false
      const literalRoles=['left','right'].filter(role=>!roles.some(([owned])=>owned===role))
      const witnessed=row.constructionChoices??[]
      if(literalRoles.length!==witnessed.length||literalRoles.some((role,index)=>witnessed[index]?.role!==role))return false
    }
    const aggregatePlan=calls.get(site)?.aggregateSource,aggregate=row.aggregate
    if(aggregatePlan||aggregate){
      const occurrence=JSON.stringify([instance,site])
      if(work.has(occurrence)||!validConsumer(consumer))return false
      const checked=validateAggregateDemandRow({row,call:calls.get(site),calls,frames,parents,inputs:receipt.inputs,next,
        invocationCount:transformCounts.get(site),kind,validOccurrence,pathKey,priorCenter:(instance,site)=>centers.get(JSON.stringify([instance,site,'result'])),sequence})
      if(!checked)return false
      if(plan.sourceObservationSites){
        const slot=Object.getOwnPropertyDescriptor(row,'aggregatePolylineTerminals')
        if(!slot?.enumerable||!('value' in slot))return false
        const terminals=row.aggregatePolylineTerminals
        if(!Array.isArray(terminals)||Object.getPrototypeOf(terminals)!==Array.prototype||terminals.length>256||Reflect.ownKeys(terminals).length!==terminals.length+1)return false
        const expected=aggregate?.members?.filter(member=>member.output.pathKind==='polyline')
        if(!expected||expected.length!==terminals.length)return false
        for(let i=0;i<terminals.length;i++){
          const entry=Object.getOwnPropertyDescriptor(terminals,String(i))
          if(!entry?.enumerable||!('value' in entry)||!data(entry.value,['member','terminal']))return false
          const {member,terminal}=entry.value
          if(member!==expected[i]!.output.member||!data(terminal,['closed','end'])||typeof terminal.closed!=='boolean'||!data(terminal.end,['x','y'])||!Number.isFinite(terminal.end.x)||!Number.isFinite(terminal.end.y))return false
        }
      }
      next=checked.next;collectionExtra+=checked.extra
      for(const [key,center] of checked.centers)centers.set(key,center)
      dispatches+=native.length;work.set(occurrence,row);continue
    }
    const projections=operation==='split'?halves:operation==='edge'?edge:operation==='corner'?corner:undefined
    if(!operation||!roles||roles.length!==row.inputCount||trans&&(origin.member!==undefined||sourceReferenceKind(operation,origin)!==roles[0]?.[1])||!validTarget(origin,true)||!validResultKind(operation,origin)||origin.site!==site||origin.instance!==instance
      ||origin.projection!==(projections?.[0]??(sourceProducesScalar(operation)?'scalar':'result'))||origin.ordinal!==0||!validConsumer(consumer)
      ||!Array.isArray(native)||!Array.isArray(row.operands)||row.operands.length!==row.inputCount)return false
    const {members,authoredTransform}=row
    if(trans?(!Array.isArray(authoredTransform)||authoredTransform.length!==roles.length):authoredTransform!==undefined)return false
    if(projections){
      if(!Array.isArray(members)||members.length<projections.length)return false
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
      // nativeSequence independently checks whether this split was already
      // certified. Raw split halves share the original center object.
      let end=projections.length
      if(operation==='edge'||operation==='split'&&native[0]==='ordinaryDerive'){
        for(const path of [members[0]!,members[3]!]){
          if(path.pathKind!=='arc')continue
          const center=members[end++]
          if(!center||!validOccurrence(center)||!sameReferenceOccurrence(center,
            {...path,projection:'center',member:path.splitId!,splitId:memberId++}))return false
        }
      }
      if(members.length!==end)return false
    }else if(members!==undefined)return false
    const endpointPoly=plan.sourceObservationSites?(operation==='extendTrim'&&origin.pathKind==='polyline'?['result']:
      operation==='edge'?(members??[]).filter(m=>['first','second'].includes(m.projection)&&m.pathKind==='polyline').map(m=>m.projection):[]):[]
    if(endpointPoly.length){if(!endpointPolylineRoster(row.endpointPolylineContours,endpointPoly))return false}
    else if(Object.hasOwn(row,'endpointPolylineContours'))return false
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
        ||(trans?use.invocationCount!==transformCounts.get(site):!isEndpointOperation(operation)&&use.invocationCount!==undefined)||use.emptyOrdinals!==undefined)return false
      const {input,numeric}=use
      if(row.operands[index++]!==JSON.stringify([role,input?.instance,input?.site,input?.projection,input?.splitId,use.cornerArguments]))return false
      if(expected==='number'){
        if(!angle||!sameReferenceOccurrence(angle.target,origin)||!validScalarUse(use,operation,undefined)
          ||!Object.is(numeric?.operand,role==='length'?angle.length:angle.spread)||!Object.is(numeric?.result,angle.result))return false
        continue
      }
      if(!input||!validOccurrence(input)||kind(input)!==expected||numeric!==undefined)return false
      if(trans){
        const authored=authoredTransform?.[index-1]
        if(!authored||!validOccurrence(authored)||!sameReferenceOccurrence(authored,input))return false
        const producerSite=calls.get(site)?.transformLocalSources?.[role]
        if(producerSite&&(input.site!==producerSite||input.instance!==instance||input.projection!=='result'))return false
      }
      const producer=calls.get(input.site)!.operation
      if(generated(input)){
        const roleUse={...use}
        delete roleUse.input
        roster[next-1]=roleUse
      }
      if(sourceProducesScalar(operation)&&!validScalarUse(roster[next-1]!,operation,producer))return false
      const inputKind=input.pathKind??sourcePathKind(producer)
      if(expected==='path')paths.push(pathKey(input))
      if(operation==='commonTangent'&&inputKind!=='arc')return false
      if((operation==='bezierExtremePoint'||operation==='bezierBulgePoint')&&inputKind!=='bezier')return false
      if(expected==='path'&&(members||operation==='reverse'||operation==='extendTrim'||trans)){
        if(!inputKind||(operation==='reverse'||trans)&&inputKind!==target.pathKind||!use.pathKinds||Object.keys(use.pathKinds).length!==2||use.pathKinds.input!==inputKind||use.pathKinds.result!==target.pathKind)return false
      }else if(use.pathKinds!==undefined)return false
    }
    if(!sequence.check(projection=>JSON.stringify([instance,site,projection]),operation,origin.pathKind,paths,native))return false
    // Resolve the Point a drawn arc must expose, including raw aliases.
    if(members){
      for(const path of members){
        if(path.pathKind!=='arc'||!['near','far','first','second','arc'].includes(path.projection))continue
        const center=path.projection==='arc'?members[9]:
          operation==='split'&&native[0]==='split'?centers.get(paths[0]!):
          members.find(m=>m.projection==='center'&&m.member===path.splitId)
        if(!center)return false
        centers.set(pathKey(path),center)
      }
    }else if(origin.projection==='result'&&(origin.pathKind??sourcePathKind(operation))==='arc'){
      const center=operation==='arc'?receipt.inputs[next-1]?.input:
        operation==='reverse'&&native[0]==='reverse'?centers.get(paths[0]!):
        {...origin,projection:'center' as const}
      if(!center)return false
      centers.set(pathKey(origin),center)
    }
    dispatches+=native.length
    work.set(key,row)
  }
  if(counts.dispatches!==dispatches||counts.disposals!==sequence.disposals()
    ||angleIndex!==receipt.angles.length||next!==receipt.inputs.length||(counts.collectionExtra??0)!==collectionExtra)return false
  if(!completeConstructionUseRosters(plan,roster))return false
  return {slots,cells,work,centers,pathKey,generated,kind}
}

// Research-only separate selected Layer work terminal; no ordinary
// result admission. The canonical work/slot/native/operand verifier is
// shared unchanged, and the caller still proves exact selected membership.
export function validResearchSelectedLayerWork(plan:SelectivePlan,receipt:import('@nuinuicad/sdk/development').DemandWorkEvidence&{terminal:'research-selected-layer'},id:string,sites:readonly string[]){
  try{
    if(receipt.terminal!=='research-selected-layer'||receipt.id!==id||receipt.identity!==JSON.stringify(plan.identity)||
      sites.length!==3||new Set(sites).size!==3||receipt.frames.length!==1||receipt.work.length!==sites.length||
      receipt.branches.length||receipt.work.some(row=>!sites.includes(row.site)||row.instance!==receipt.root)||new Set(receipt.work.map(row=>row.site)).size!==sites.length)return false
    const frames=validateDemandFrames(plan,receipt)
    return !!frames&&!!validateDemandWork(plan,receipt,frames.calls,frames.frames,frames.parents,frames.counts)
  }catch{return false}
}

// Caller selects the distinct terminal and the exact compiler topology.
// No drawing evidence or SourceOutput is fabricated by this validator.
export function validColdProbe(plan:SelectivePlan,target:ColdComputedTopology,receipt:import('@nuinuicad/sdk/development').ColdProbeReceipt,id:string){
  try{
    const sites=plan.sourceObservationSites
    if(!sites||receipt.terminal!=='cold-computed-point'||receipt.id!==id||receipt.identity!==JSON.stringify(plan.identity)||receipt.target!==target.site||
      receipt.frames.length!==1||receipt.branches.length||receipt.angles.length||receipt.frames[0]!.site!==target.rootSite||receipt.frames[0]!.instance!==receipt.root||
      receipt.counts.layerDeclarations||receipt.counts.collectionExtra||receipt.counts.disposals||receipt.reads.filter(r=>r.consumer===0).length!==1||receipt.reads[0]?.slot!==target.slot||
      receipt.reads.some(r=>r.instance!==receipt.root||!target.slots.includes(r.slot))||new Set(receipt.reads.map(r=>r.slot)).size!==target.slots.length||
      receipt.work.length!==target.producers.length||new Set(receipt.work.map(r=>r.site)).size!==receipt.work.length||receipt.work.some(r=>r.instance!==receipt.root||!target.producers.includes(r.site)||!r.consumer))return
    const cells=new Map<number,string>(),slotCells=new Map<string,number>(),edges=new Map<string,number>()
    for(const row of receipt.reads){
      if(cells.has(row.cell)&&cells.get(row.cell)!==row.slot||slotCells.has(row.slot)&&slotCells.get(row.slot)!==row.cell)return
      cells.set(row.cell,row.slot);slotCells.set(row.slot,row.cell)
      const parent=row.consumer===0?null:cells.get(row.consumer)
      if(parent===undefined)return
      const key=JSON.stringify([parent,row.slot]);edges.set(key,(edges.get(key)??0)+1)
    }
    if(edges.size!==target.reads.length||target.reads.some(row=>edges.get(JSON.stringify([row.consumer,row.slot]))!==row.count)||
      receipt.work.some(row=>target.producerSlots.find(p=>p.site===row.site)?.slot!==cells.get(row.consumer)))return
    const frames=validateDemandFrames(plan,receipt)
    if(!frames||!validateDemandWork(plan,receipt,frames.calls,frames.frames,frames.parents,frames.counts))return
    if(!validInspectionSites(sites,receipt.inspections))return
    const bySite=new Map(receipt.work.map(row=>[row.site,row]))
    const results=new Map<string,InspectionValue>(),rolesBySite=new Map<string,Map<string,InspectionValue>>()
    for(const row of receipt.inspections){
      const work=bySite.get(row.target.site)
      if(!work||!sameReferenceOccurrence(row.target,work.origin))return
      const roles=rolesBySite.get(row.target.site)??new Map<string,InspectionValue>()
      if(roles.has(row.role))return
      roles.set(row.role,row.value);rolesBySite.set(row.target.site,roles)
    }
    for(const row of receipt.work){
      const operation=frames.calls.get(row.site)?.operation,roles=rolesBySite.get(row.site)
      if((operation!=='point'&&operation!=='offset')||!roles||roles.size!==(operation==='point'?3:4)||!matchesDirectPointResult(operation,roles))return
      if(operation==='offset'){
        const use=receipt.inputs.filter(u=>sameReferenceOccurrence(u.target,row.origin)&&u.role==='from')
        if(use.length!==1||!use[0]!.input||!sameSummary(results.get(use[0]!.input.site),roles.get('from')))return
      }
      results.set(row.site,roles.get('result')!)
    }
    const computed=receipt.computed,origin=bySite.get(target.site)?.origin
    if(!origin||computed.binding!==target.binding||!sameReferenceOccurrence(computed.origin,origin))return
    // This terminal intentionally contains no drawn outputs. Validation of
    // the actual target uses the same independent computed geometry rule.
    const overlays=acceptComputedReveals([computed],sites,receipt.inspections,[])
    return overlays?.length===1?overlays[0]:undefined
  }catch{return}
}

// Independent strict selected-tree check. Geometry body paths are the
// actual admitted Canvas rows; their SDK numeric members are not author
// drawing leaves. Do not inspect unrelated/stored/public-only data.
function strictNamedDrawingValue(value:unknown,geometry:readonly CanvasGeometry[]):boolean{
  const bodies=new Set(geometry.map(row=>JSON.stringify(row.path)))
  let budget=100_000
  function visit(current:unknown,path:readonly string[]):boolean{
    if(--budget<0||path.length>128||!current||typeof current!=='object')return false
    if(bodies.has(JSON.stringify(path)))return true
    if(!Array.isArray(current)&&Object.getPrototypeOf(current)!==Object.prototype)return false
    for(const key of Object.keys(current)){
      const field=Object.getOwnPropertyDescriptor(current,key)
      if(!field||!('value' in field)||!visit(field.value,[...path,key]))return false
    }
    return true
  }
  return visit(value,[])
}

// This proves work in one admitted generation only. It grants neither
// ordinary source authority nor permission to retain a deferred result.
export function validDemand(plan:SelectivePlan,receipt:DemandReceipt,id:string,geometry:readonly CanvasGeometry[],value?:unknown,onPresentation?:(projection:DrawingStyleProjection)=>void,onLayers?:(projection:DrawingLayerProjection,owners:DrawingLayerOwners)=>void,onRanges?:(projection:CanvasRangeMembership)=>void,contourWitness?:PolylineContourWitness){
  if(receipt.id!==id||receipt.identity!==JSON.stringify(plan.identity)
    ||!Array.isArray(receipt.inputs)||!Array.isArray(receipt.frames)||!Array.isArray(receipt.work)||!Array.isArray(receipt.reads)
    ||!Array.isArray(receipt.branches)||!Array.isArray(receipt.outputs)||receipt.outputs.length!==geometry.length)return false
  if(plan.sequentialMembers?.length&&!plan.strictNamedDrawing||
    plan.strictNamedDrawing!==undefined&&(plan.strictNamedDrawing!==true||!!plan.motion||!!plan.presentationSites||
      !!plan.layerPresentation||!!plan.sourceGroups?.length||!!plan.styleRevision||!!plan.sourceUniquePaths?.length||
      !strictNamedDrawingValue(value,geometry)))return false
  if((plan.sourceObservationSites!==undefined)!==(receipt.sourceObservation!==undefined)||(plan.sourcePublicPaths!==undefined)!==(receipt.sourceObservation!==undefined)||(plan.sourceUniquePaths!==undefined)!==(receipt.sourceObservation!==undefined))return false
  const layerSites=plan.presentationSites
  const certifiedLayers=!!layerSites?.layerPublications?.length||layerSites?.calls.some(call=>call.operation==='layer'||call.operation==='inLayer')
  if((certifiedLayers&&!plan.layerPresentation)||plan.layerPresentation&&!layerSites)return false
  const frameProof=validateDemandFrames(plan,receipt)
  if(!frameProof)return false
  const {counts,calls,frames,parents}=frameProof
  let validatedPresentation:DrawingStyleProjection|undefined,validatedLayers:DrawingLayerProjection|undefined,validatedLayerOwners:DrawingLayerOwners|undefined,validatedRanges:CanvasRangeMembership|undefined
  if(plan.presentationSites){
    const presentation=receipt.presentation
    if(!presentation)return false
    const tree=admittedDemandPartTree(presentation,receipt,plan.presentationSites,id,value,geometry,frames)
    if(!tree||Object.hasOwn(presentation.returned as object,'groups')!==!!tree.groups||!validSelectiveGroups(plan,receipt,tree,value))return false
    // Ordinary eager evaluation allows executed Styles on undrawn Parts.
    // This selective lane must not claim that an unprojected Part executed
    // its presentation. The parser has already checked census row shapes;
    // require every claimed application to belong to a real emitted owner.
    const style=(presentation.returned as {style?:{census:readonly {owner:DemandReceipt['frames'][number]}[]}}).style
    const emitted=new Set(presentation.parts.map(part=>part.frame.instance))
    if(style?.census.some(row=>!emitted.has(row.owner.instance)))return false
    const definitions=tree.layers?.definitions.filter(row=>row.id!=='source-layer:builtin:default')??[]
    const expectsLayer=plan.layerPresentation===true
    if(tree.layers&&(!expectsLayer||!exactSelectiveLayerPublications(tree,plan.presentationSites))||definitions.length!==(counts.layerDeclarations??0)
      ||definitions.some(row=>!row.frames.length
        ?!row.site||!plan.presentationSites!.rootLayerSites?.includes(row.site)
        :!emitted.has(row.frames.at(-1)!.instance)||row.frames.some(frame=>{
          const exact=frames.get(frame.instance);return !exact||!sameSourceFrame(exact,frame)
        })))return false
    const layer=(presentation.returned as {layer?:{applications:{census:readonly {owner:DemandReceipt['frames'][number]}[]}}}).layer
    if(layer?.applications.census.some(row=>{
      const exact=frames.get(row.owner.instance)
      return !emitted.has(row.owner.instance)||!exact||!sameSourceFrame(exact,row.owner)
    }))return false
    if(plan.sourceGroups?.length)validatedRanges=canvasRangeMembership(tree)
    validatedPresentation=drawingStyleProjection(tree)
    if(tree.layers||plan.sourceObservationSites){validatedLayers=drawingLayerProjection(tree);validatedLayerOwners=drawingLayerOwners(tree)}
  }else if(receipt.presentation!==undefined||counts.layerDeclarations!==undefined||plan.sourceGroups!==undefined)return false
  const expectsPartRanges=!!plan.sourceObservationSites&&!plan.motion&&!plan.presentationSites&&!plan.sourceGroups&&!plan.layerPresentation&&plainPartRangeScope(plan.sourceObservationSites)
  if(expectsPartRanges!==(plan.partRanges===true)||expectsPartRanges!==(receipt.partRanges!==undefined))return false
  if(expectsPartRanges){
    const ranges=privatePlainPartRanges(plan,receipt,id,geometry,value,frames)
    if(!ranges)return false
    validatedRanges=ranges
  }
  const core=validateDemandWork(plan,receipt,calls,frames,parents,counts)
  if(!core||!Array.isArray(receipt.pairPaths))return false
  const {slots,work,centers,pathKey,generated,kind}=core
  let pairIndex=0
  const pending=new Map<string,SourceOccurrence>()
  const displayed=new Set<string>()
  // The private Worker observes authored drawing leaves independently of
  // serialization; matching coordinates alone never establish an alias.
  const aggregateWork=[...work.values()].filter(row=>row.aggregate)
  const aggregateOutputs=new Map<string,SourceOccurrence>()
  if(aggregateWork.length? !Array.isArray(receipt.aggregateOutputs):receipt.aggregateOutputs!==undefined)return false
  for(const row of receipt.aggregateOutputs??[]){
    if(!row||!Array.isArray(row.path)||!row.path.every((item:unknown)=>typeof item==='string')||!validOccurrence(row.output)||
      !work.get(JSON.stringify([row.output.instance,row.output.site]))?.aggregate||!kind(row.output))return false
    const key=JSON.stringify(row.path)
    if(aggregateOutputs.has(key))return false
    aggregateOutputs.set(key,row.output)
  }
  const valid=receipt.outputs.every((output,index)=>{
    if(!output)return false
    const {path,bindings,...occurrence}=output
    if(bindings!==undefined||!validOccurrence(occurrence))return false
    if(output.splitId!==undefined&&receipt.pairPaths[pairIndex++]!==JSON.stringify([output.path,output.splitId,output.site,output.instance,output.ordinal,output.projection]))return false
    const item=geometry[index]
    if(!item||!Array.isArray(path))return false
    if(item.kind!=='point'){
      // The rendered endpoint belongs to this exact displayed occurrence,
      // not merely any same-coordinate member of this or another call.
      const producer=work.get(JSON.stringify([output.instance,output.site]))
      if(!producer)return false
      for(const role of ['start','end'] as const){
        const endpoint=producer.members
          ?producer.members.find(member=>member.projection===output.projection+'.'+role)
          :{...occurrence,projection:role}
        if(!endpoint)return false
        pending.set(JSON.stringify([...path,role]),endpoint)
      }
      if(item.kind==='arc'){
        const center=centers.get(pathKey(output))
        if(!center)return false
        pending.set(JSON.stringify([...path,'center']),center)
      }
    }
    const key=JSON.stringify(path)
    if(displayed.has(key))return false
    displayed.add(key)
    const expected=pending.get(key)
    if(expected){
      if(!sameReferenceOccurrence(expected,output))return false
      pending.delete(key)
    }
    const aggregate=work.get(JSON.stringify([output.instance,output.site]))?.aggregate
    const emitted=aggregateOutputs.get(key)
    if(emitted){
      if(!aggregate||!sameReferenceOccurrence(emitted,output))return false
      aggregateOutputs.delete(key)
    }else if(aggregate&&!expected)return false
    if(output.splitId===undefined){
      if('pairOccurrence' in item)return false
    }else if(!('pairOccurrence' in item)||item.pairOccurrence!==JSON.stringify([output.splitId,output.site,output.instance,output.ordinal,output.projection,output.pathKind]))return false
    return kind(output)===(item.kind==='point'?'point':'path')
      &&(item.kind==='point'||item.kind===(output.pathKind??sourcePathKind(calls.get(output.site)!.operation)))
      &&JSON.stringify(path)===JSON.stringify(item.path)
  })
  // The private packet is only a collection of already-observed bindings,
  // not a complete static or lexical custody proof. Never expose it through
  // PatternSession.sourceContext or treat it as an ordinary Source receipt.
  function validObservationStructure(){
    const sites=plan.sourceObservationSites,packet=receipt.sourceObservation
    if(!sites||!packet)return !sites&&!packet&&plan.sourceArrayLengths===undefined
    if(JSON.stringify(sites.identity)!==JSON.stringify(plan.identity)||sites.calls.length!==plan.calls.length
      ||sites.calls.some(site=>!privateDemandSourceOperation(site.operation)||calls.get(site.id)?.operation!==site.operation)
      ||!Array.isArray(packet.bindings)||packet.bindings.length>10000)return false
    const observedCalls=new Map(sites.calls.map(call=>[call.id,call]))
    const metadata=sites.calls.filter(call=>privateDemandPresentationOperation(call.operation))
    if(metadata.length||plan.presentationSites){
      const presented=plan.presentationSites
      if(!presented||JSON.stringify(presented.identity)!==JSON.stringify(sites.identity)||presented.calls.length!==sites.calls.length||
        JSON.stringify(presented.layerPublications??[])!==JSON.stringify(sites.layerPublications??[]))return false
      const presentationCalls=new Map(presented.calls.map(call=>[call.id,call]))
      if(presentationCalls.size!==sites.calls.length||sites.calls.some(call=>{
        const actual=presentationCalls.get(call.id)
        return !actual||JSON.stringify([actual.operation,actual.file,actual.call,actual.definition,actual.presentation,actual.layerDeclaration,actual.layerOperand])!==JSON.stringify([call.operation,call.file,call.call,call.definition,call.presentation,call.layerDeclaration,call.layerOperand])
      }))return false
      if(metadata.some(call=>(call.operation==='style'||call.operation==='inLayer')&&(!call.presentation||call.presentation.kind==='group'||call.presentation.transformRecord)))return false
    }
    // Single or exactly compiler-proved aggregate role roster; never a synthetic geometry root.
    for(const site of sites.calls)if(isTransform(site.operation)){
      const expected=demandTransformRoles(site),planned=calls.get(site.id)
      if(expected?planned?.aggregateSource||JSON.stringify(expected)!==JSON.stringify(planned?.transformRoles):
        !planned?.aggregateSource?.length||JSON.stringify(demandTransformOptions(site))!==JSON.stringify(planned.aggregateOptions))return false
    }
    const uniqueSites=new Set<string>()
    const workBySite=new Map<string,DemandReceipt['work'][number][]>()
    for(const row of receipt.work){const group=workBySite.get(row.site)??[];group.push(row);workBySite.set(row.site,group)}
    for(const row of plan.sourceUniquePaths??[]){
      if(!row||!calls.has(row.site)||privateDemandPresentationOperation(calls.get(row.site)!.operation)||uniqueSites.has(row.site)||!Array.isArray(row.frames)||row.frames.length>128
        ||row.frames.some(site=>calls.get(site)?.operation!=='part'))return false
      uniqueSites.add(row.site)
      const actual=workBySite.get(row.site)??[]
      if(actual.length>1||actual.some(work=>JSON.stringify(work.origin.frames.map(frame=>frame.site))!==JSON.stringify(row.frames)))return false
    }
    const declared=new Map(sites.bindings?.map(binding=>[binding.id,binding])??[])
    const span=(file:string,start:number,end:number)=>JSON.stringify([file,start,end])
    const definitions=new Map(sites.calls.map(call=>[span(call.file,call.call.start,call.call.end),call]))
    const arrayLengths=new Map<string,import('./contracts.ts').SelectiveArrayLength>()
    const validRange=(value:import('./source-sites.ts').Span)=>!!value&&Number.isSafeInteger(value.start)&&Number.isSafeInteger(value.end)&&value.start>=0&&value.end>value.start
    const contains=(outer:import('./source-sites.ts').Span,inner:import('./source-sites.ts').Span)=>outer.start<=inner.start&&inner.end<=outer.end
    const slotFor=(file:string,value:import('./source-sites.ts').Span)=>file+':'+value.start+'-'+value.end
    if(!Array.isArray(plan.sourceArrayLengths)||plan.sourceArrayLengths.length>10000)return false
    for(const proof of plan.sourceArrayLengths??[]){
      const binding=proof&&declared.get(proof.binding)
      if(!binding||binding.inspection!=='number'||arrayLengths.has(proof.binding)||!Number.isSafeInteger(proof.count)||proof.count<0||proof.count>arrayLimit||
        !validRange(proof.access)||!validRange(proof.receiver)||!validRange(proof.producer)||!contains(binding.initializer,proof.access)||!contains(proof.access,proof.receiver)||
        !Array.isArray(proof.reads)||proof.reads.length>32||proof.reads.some((read:import('./source-sites.ts').Span)=>!validRange(read)||!slots.has(slotFor(binding.file,read)))||
        new Set(proof.reads.map((read:import('./source-sites.ts').Span)=>slotFor(binding.file,read))).size!==proof.reads.length||!slots.has(slotFor(binding.file,proof.producer))||
        !contains(proof.reads.at(-1)??proof.receiver,proof.producer))return false
      arrayLengths.set(proof.binding,proof)
    }
    const arrayReceiverSlots=new Set<string>()
    for(const proof of arrayLengths.values()){const binding=declared.get(proof.binding)!;for(const read of proof.reads)arrayReceiverSlots.add(slotFor(binding.file,read))}
    const arrayReadEdges=new Set<string>()
    const readSlots=new Map<string,{cells:Set<number>;instances:Map<string,number>}>()
    for(const read of receipt.reads){
      if(arrayReceiverSlots.has(read.slot))arrayReadEdges.add(read.consumer+':'+read.cell)
      const group=readSlots.get(read.slot)??{cells:new Set<number>(),instances:new Map<string,number>()}
      // This static observation lane has one lexical memo cell per slot and
      // concrete Part frame. A second ID cannot inflate binding counts.
      const previous=group.instances.get(read.instance)
      if(previous!==undefined&&previous!==read.cell)return false
      group.cells.add(read.cell);group.instances.set(read.instance,read.cell);readSlots.set(read.slot,group)
    }
    const originKey=exactOccurrenceKey
    const byOrigin=new Map<string,import('@nuinuicad/sdk/development').BindingReference[]>()
    const exactFrames=(instance:string,observed:SourceOccurrence['frames'])=>Array.isArray(observed)&&observed.length<=128
      &&instance===(observed.at(-1)?.instance??'entry')&&observed.every((frame,i)=>{
        const exact=frame&&frames.get(frame.instance)
        return !!exact&&sameSourceFrame(exact,frame)&&parents.get(frame.instance)===(observed[i-1]?.instance??'entry')
      })
    const definitionKey=(definition:import('./source-sites.ts').Definition)=>JSON.stringify([definition.file,definition.range.start,definition.range.end])
    const publicKey=(definition:import('./source-sites.ts').Definition,members:readonly string[])=>JSON.stringify([definitionKey(definition),members])
    const publicPaths=new Map<string,import('./contracts.ts').SelectiveSourcePublicPath>()
    const pathsByDefinition=new Map<string,import('./contracts.ts').SelectiveSourcePublicPath[]>()
    for(const row of plan.sourcePublicPaths??[]){
      const key=publicKey(row.definition,row.members)
      if(publicPaths.has(key))return false
      publicPaths.set(key,row)
      const def=definitionKey(row.definition),group=pathsByDefinition.get(def)??[]
      group.push(row);pathsByDefinition.set(def,group)
    }
    const children=new Map<string,SourceOccurrence['frames'][number]>()
    for(const frame of frames.values()){
      const key=JSON.stringify([parents.get(frame.instance),frame.site])
      if(children.has(key))return false
      children.set(key,frame)
    }
    const rowKey=(id:string,instance:string,members:readonly string[])=>JSON.stringify([id,instance,0,members])
    // Resolve authored projection paths to the exact native result occurrence,
    // retaining the pair container only as a name, not a geometry identity.
    const projectionPath=(projection:string)=>projection==='result'?[]:projection.split('.')
    const projectionKey=(projection:string,aggregatePath?:readonly string[])=>JSON.stringify(aggregatePath??projectionPath(projection))
    const projectionsByWork=new Map<DemandReceipt['work'][number],Map<string,SourceOccurrence>>()
    function workProjections(producer:DemandReceipt['work'][number]){
      const existing=projectionsByWork.get(producer)
      if(existing)return existing
      const projected=new Map<string,SourceOccurrence>()
      const operation=calls.get(producer.site)?.operation
      if(producer.aggregate){
        for(const leaf of producer.aggregate.leaves){
          projected.set(JSON.stringify(leaf.path),leaf.output)
          if(kind(leaf.output)==='path')for(const endpoint of privateDemandPathMembers(operation!,leaf.output.pathKind)){
            const occurrence=endpoint==='center'?centers.get(pathKey(leaf.output)):{...leaf.output,projection:endpoint}
            if(occurrence)projected.set(JSON.stringify([...leaf.path,endpoint]),occurrence)
          }
        }
      }else if(['split','edge','corner'].includes(operation??'')&&producer.members){
        for(const member of producer.members){
          if(member.projection==='center')continue
          projected.set(projectionKey(member.projection),member)
          if(isResultProjection(member.projection)&&member.pathKind==='arc'){
            const center=centers.get(pathKey(member))
            if(center)projected.set(projectionKey(member.projection+'.center'),center)
          }
        }
      }else if(producer.origin.projection!=='scalar'&&operation){
        const origin=producer.origin
        projected.set(projectionKey('result'),origin)
        for(const endpoint of privateDemandPathMembers(operation,origin.resultKind??origin.pathKind)){
          const occurrence=endpoint==='center'?centers.get(pathKey(origin)):{...origin,projection:endpoint}
          if(occurrence)projected.set(projectionKey(endpoint),occurrence)
        }
      }
      projectionsByWork.set(producer,projected)
      return projected
    }
    const aliases=new Map((plan.sourceAliases??[]).map(alias=>[alias.binding,alias]))
    if(aliases.size!==(plan.sourceAliases??[]).length||[...aliases.values()].some(alias=>!declared.has(alias.binding)||!calls.has(alias.site)||!privateDemandSourceOperation(calls.get(alias.site)!.operation)||calls.get(alias.site)!.operation==='part'||privateDemandPresentationOperation(calls.get(alias.site)!.operation)||sourceProducesScalar(calls.get(alias.site)!.operation)||alias.fieldSlots!==undefined&&(!Array.isArray(alias.fieldSlots)||!alias.fieldSlots.length||alias.fieldSlots.length>32||alias.fieldSlots.some(slot=>!slots.has(slot)))))return false
    const relativeByWork=new Map<DemandReceipt['work'][number],Map<string,ReadonlyMap<string,SourceOccurrence>>>()
    function aliasProjections(producer:DemandReceipt['work'][number],projection:string,aggregatePath?:readonly string[]){
      const projected=workProjections(producer)
      const prefix=aggregatePath??projectionPath(projection),prefixKey=JSON.stringify(prefix)
      if(!prefix.length)return projected
      const group=relativeByWork.get(producer)??new Map<string,ReadonlyMap<string,SourceOccurrence>>()
      const cached=group.get(prefixKey)
      if(cached)return cached
      const relative=new Map<string,SourceOccurrence>()
      for(const [key,origin] of projected){
        const path=JSON.parse(key) as string[]
        if(prefix.length<=path.length&&prefix.every((part,i)=>part===path[i]))relative.set(JSON.stringify(path.slice(prefix.length)),origin)
      }
      group.set(prefixKey,relative);relativeByWork.set(producer,group)
      return relative
    }
    const recordPaths=new Map<string,import('./contracts.ts').SelectiveSourceRecordPath[]>()
    for(const path of plan.sourceRecordPaths??[]){
      if(!path||!declared.get(path.binding)?.recordLiteral||aliases.has(path.binding)||!calls.has(path.site)||privateDemandPresentationOperation(calls.get(path.site)!.operation)||!Array.isArray(path.members)||!path.members.length||path.members.length>15||
        !Array.isArray(path.fieldSlots)||path.fieldSlots.length<path.members.length||path.fieldSlots.length>32||path.fieldSlots.some(slot=>!slots.has(slot)))return false
      const rows=recordPaths.get(path.binding)??[]
      if(rows.some(row=>JSON.stringify(row.members)===JSON.stringify(path.members)))return false
      rows.push(path);recordPaths.set(path.binding,rows)
    }
    const recordExpected=new Map<string,SourceOccurrence>()
    const expectedKeys=new Set<string>()
    // Require the complete applicable *demanded* set for this narrow proof;
    // do not interpret counts over this set as all static invocation owners.
    for(const binding of declared.values()){
      const call=definitions.get(span(binding.file,binding.initializer.start,binding.initializer.end))
      const readGroup=readSlots.get(binding.file+':'+binding.initializer.start+'-'+binding.initializer.end)
      const alias=aliases.get(binding.id)
      const record=recordPaths.get(binding.id)
      if(!readGroup||!call&&!alias&&!record)continue
      for(const instance of readGroup.instances.keys()){
        if(record){
          for(const path of record){
            if(!path.fieldSlots.every(slot=>readSlots.get(slot)?.instances.has(instance)))continue
            const producer=work.get(JSON.stringify([instance,path.site])),relative=producer&&aliasProjections(producer,path.projection,path.aggregatePath)
            if(!relative?.size)return false
            for(const [projection,origin] of relative){
              if(expectedKeys.size>=10000)return false
              const key=rowKey(binding.id,instance,[...path.members,...JSON.parse(projection) as string[]])
              if(expectedKeys.has(key))return false
              expectedKeys.add(key);recordExpected.set(key,origin)
            }
          }
        }else if(alias){
          if(alias.fieldSlots?.some(slot=>!readSlots.get(slot)?.instances.has(instance)))return false
          const producer=work.get(JSON.stringify([instance,alias.site]))
          if(!producer)return false
          const relative=aliasProjections(producer,alias.projection,alias.aggregatePath)
          if(!relative.size)return false
          for(const projection of relative.keys()){
            if(expectedKeys.size>=10000)return false
            expectedKeys.add(rowKey(binding.id,instance,JSON.parse(projection) as string[]))
          }
        }else if(call?.operation==='part'){
          const child=children.get(JSON.stringify([instance,call.id]))
          if(!child||!call.definition)return false
          for(const path of pathsByDefinition.get(definitionKey(call.definition))??[]){
            if(!path.fieldSlots.every(slot=>readSlots.get(slot)?.instances.has(child.instance)))continue
            const producer=work.get(JSON.stringify([child.instance,path.site]))
            if(!producer)return false
            if(!workProjections(producer).has(projectionKey(path.projection,path.aggregatePath))){
              if(path.projection==='center'||path.projection.endsWith('.center')||path.aggregatePath?.at(-1)==='center')continue
              return false
            }
            if(expectedKeys.size>=10000)return false
            expectedKeys.add(rowKey(binding.id,instance,path.members))
          }
        }else if(call&&!sourceProducesScalar(call.operation)&&!privateDemandPresentationOperation(call.operation)){
          const producer=work.get(JSON.stringify([instance,call.id]))
          if(!producer)return false
          for(const projection of workProjections(producer).keys()){
            if(expectedKeys.size>=10000)return false
            expectedKeys.add(rowKey(binding.id,instance,JSON.parse(projection) as string[]))
          }
        }
      }
    }
    const seen=new Set<string>()
    for(const row of packet.bindings){
      if(!row||!row.binding||!validOccurrence(row.origin)||!kind(row.origin))return false
      const binding=row.binding,site=declared.get(binding.binding)
      if(!site||binding.ordinal!==0||binding.count!==1||!Number.isSafeInteger(binding.totalCount)||binding.totalCount<1
        ||!Array.isArray(binding.members)||binding.members.length>16||binding.members.some((key:unknown)=>typeof key!=='string'||!key||key.length>1024)
        ||!exactFrames(binding.instance,binding.frames))return false
      const slot=site.file+':'+site.initializer.start+'-'+site.initializer.end
      const reads=readSlots.get(slot)
      if(!reads?.instances.has(binding.instance)||reads.cells.size!==binding.totalCount)return false
      const definition=definitions.get(span(site.file,site.initializer.start,site.initializer.end))
      const alias=aliases.get(binding.binding)
      const record=recordPaths.get(binding.binding)
      if(!definition&&!alias&&!record)return false
      const origin=row.origin
      if(record){
        const expected=recordExpected.get(rowKey(binding.binding,binding.instance,binding.members))
        if(!expected||!sameReferenceOccurrence(expected,origin))return false
      }else if(alias){
        if(alias.fieldSlots?.some(slot=>!readSlots.get(slot)?.instances.has(binding.instance)))return false
        const producer=work.get(JSON.stringify([binding.instance,alias.site])),expected=producer&&aliasProjections(producer,alias.projection,alias.aggregatePath).get(JSON.stringify(binding.members))
        if(!expected||!sameReferenceOccurrence(expected,origin))return false
      }else if(definition?.operation==='part'){
        const proof=definition.definition&&publicPaths.get(publicKey(definition.definition,binding.members))
        const child=children.get(JSON.stringify([binding.instance,definition.id]))
        if(!proof||!proof.fieldSlots.length||!child||proof.fieldSlots.some(slot=>!readSlots.get(slot)?.instances.has(child.instance)))return false
        const producer=work.get(JSON.stringify([child.instance,proof.site])),expected=producer&&workProjections(producer).get(projectionKey(proof.projection,proof.aggregatePath))
        if(!expected||!sameReferenceOccurrence(expected,origin))return false
      }else{
        if(!definition)return false
        const producer=work.get(JSON.stringify([binding.instance,definition.id])),expected=producer&&workProjections(producer).get(JSON.stringify(binding.members))
        if(!expected||!sameReferenceOccurrence(expected,origin))return false
      }
      const key=rowKey(binding.binding,binding.instance,binding.members)
      if(seen.has(key)||!expectedKeys.delete(key))return false
      seen.add(key)
      const originId=originKey(origin),references=byOrigin.get(originId)??[]
      references.push(binding);byOrigin.set(originId,references)
    }
    if(expectedKeys.size)return false
    // Actual argument/result values of the positively proved demanded work.
    // Keep inspection separate from write authorization and account for the
    // consumed origin, not an arbitrary equal-coordinate object.
    if(!Array.isArray(packet.inspections)||!Array.isArray(packet.bindingInspections)
      ||!validInspectionSites(sites,packet.inspections,kind)||!validBindingInspectionSites(sites,packet.bindingInspections,kind))return false
    const inspected=new Map<string,Map<string,import('@nuinuicad/sdk/development').InspectionValue>>()
    for(const row of packet.inspections){
      const target=row.target
      if(row.onLinePath!==undefined||row.onLineSource!==undefined||row.tangentMotion!==undefined||row.curveSideInputs!==undefined)return false
      if(target.projection==='scalar'){
        const producer=work.get(JSON.stringify([target.instance,target.site]))
        if(!producer||!sourceProducesScalar(calls.get(target.site)!.operation)||!sameReferenceOccurrence(target,producer.origin))return false
      }else if(!kind(target)||!isResultProjection(target.projection))return false
      const id=originKey(row.target),roles=inspected.get(id)??new Map()
      if(roles.has(row.role))return false
      roles.set(row.role,row.value);inspected.set(id,roles)
    }
    function resultOrigin(origin:SourceOccurrence):SourceOccurrence|undefined{
      const producer=work.get(JSON.stringify([origin.instance,origin.site]))
      if(!producer||producer.origin.projection==='scalar')return
      if(producer.aggregate)return producer.aggregate.members.find(member=>member.output.member===origin.member)?.output
      if(producer.members){
        const member=origin.projection==='center'?producer.members.find(row=>isResultProjection(row.projection)&&row.splitId===origin.member):
          producer.members.find(row=>row.projection===resultProjection(origin.projection))
        return member
      }
      return producer.origin
    }
    const resultFor=(origin:SourceOccurrence)=>{
      const owner=resultOrigin(origin)
      return owner?inspected.get(originKey(owner))?.get('result'):undefined
    }
    const samePoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)
    // Ordered source-role census is shared with the base native-use proof.
    // Map each positively witnessed polyline to its actual input vertices
    // and closure; no second geometry computation or coordinate searching.
    const polylines=new Map<string,{points:readonly {x:number;y:number}[];closed:boolean}>()
    const beziers=new Map<string,readonly {x:number;y:number}[]>()
    const reverseSources=new Map<string,SourceOccurrence>(),transformSources=new Map<string,SourceOccurrence>()
    const endpointSources=new Map<string,SourceOccurrence>(),contourInputs=new Map<string,Map<string,SourceOccurrence>>()
    const groundedPolylines=new Set<string>(),transformedContours=new Set<string>()
    for(const use of receipt.inputs)if(use.input){
      const operation=calls.get(use.target.site)?.operation
      if((operation==='extendTrim'&&use.role==='source')||(operation==='edge'&&['line1','line2'].includes(use.role)))endpointSources.set(originKey(use.target),use.input)
      if(operation==='reverse'&&use.role==='path')reverseSources.set(originKey(use.target),use.input)
      if(operation&&isTransform(operation)&&use.role==='source')transformSources.set(originKey(use.target),use.input)
      const planned=calls.get(use.target.site)
      if(planned?.contourGrounding||planned?.contourTransform){
        const id=originKey(use.target),inputs=contourInputs.get(id)??new Map<string,SourceOccurrence>()
        inputs.set(use.role,use.input);contourInputs.set(id,inputs)
      }
    }
    const transformedPolylines=new Map<string,NonNullable<DemandReceipt['work'][number]['transformPolylineTerminal']>>()
    const reversedPolylines=new Map<string,NonNullable<DemandReceipt['work'][number]['reversePolylineSeam']>>()
    const transformLineage=new Map<string,{source:SourceOccurrence;spec:PolylineContourTransform}>()
    const transformMemo=new Map<string,readonly {x:number;y:number}[]>()
    function exactLocalContourSource(origin:SourceInvocation,source:SourceOccurrence|undefined,site:string){
      return !!source&&source.site===site&&source.instance===origin.instance&&source.projection==='result'&&source.member===undefined&&source.splitId===undefined
    }
    function groundedPoint(origin:SourceInvocation,roles:ReadonlyMap<string,InspectionValue>,role:string,expected:SelectiveContourPoint){
      const input=contourInputs.get(originKey(origin))?.get(role),actual=roles.get(role),producer=input&&resultFor(input)
      const planned={x:observedMotionNumber(expected.x),y:observedMotionNumber(expected.y)}
      if(!input||!exactLocalContourSource(origin,input,expected.site)||calls.get(input.site)?.operation!=='point'||
        actual?.kind!=='point'||producer?.kind!=='point'||!samePoint(actual.point,planned)||!samePoint(producer.point,planned))return
      return [planned.x,planned.y] as const
    }
    function contourSpec(origin:SourceOccurrence,operation:string,roles:ReadonlyMap<string,InspectionValue>):PolylineContourTransform|undefined{
      const proof=calls.get(origin.site)?.contourTransform,source=transformSources.get(originKey(origin))
      // Every option value and Point occurrence comes from the checked
      // authored plan, not self-consistent Worker inspection/choice fields.
      if(!proof||!exactLocalContourSource(origin,source,proof.sourceSite))return
      const point=(role:string,expected:SelectiveContourPoint)=>groundedPoint(origin,roles,role,expected)
      if(operation==='mirrorMove'&&proof.kind==='reflect'){
        const axisPoint1=point('axisPoint1',proof.axisPoint1),axisPoint2=point('axisPoint2',proof.axisPoint2)
        return axisPoint1&&axisPoint2?{kind:'reflect',axisPoint1,axisPoint2}:undefined
      }
      if(operation!=='transform'||proof.kind!=='move')return
      const from=point('from',proof.from),to=proof.to?point('to',proof.to):!roles.has('to')?from:undefined
      const number=(key:'angle'|'scale',fallback:number)=>{
        const authored=proof[key],observed=roles.get(key)
        if(authored===undefined)return observed?undefined:fallback
        const planned=observedMotionNumber(authored)
        return observed?.kind==='number'&&Object.is(observed.value,planned)?planned:undefined
      }
      const angle=number('angle',0),scale=number('scale',1),choice=roles.get('mirrorX')
      if(!from||!to||angle===undefined||scale===undefined||scale<=0||
        (proof.mirrorX===undefined?!!choice:choice?.kind!=='boolean'||choice.value!==proof.mirrorX))return
      return {kind:'move',from,to,angle,scale,mirrorX:proof.mirrorX??false}
    }
    // Full contour evidence is demanded only by a consuming endpoint.
    // Follow the already-validated producer occurrences, memoize within
    // this publication, and never trust a Worker-supplied transformed tail.
    function resolveOpenContour(origin:SourceOccurrence,depth=0,groundedOnly=false):readonly {x:number;y:number}[]|undefined{
      if(depth>128)return
      const id=originKey(origin),known=polylines.get(id)
      if(known)return known.closed||(groundedOnly||transformedContours.has(id))&&!groundedPolylines.has(id)?undefined:known.points
      const transformed=transformLineage.get(id),reverse=reversedPolylines.get(id)
      let result:readonly {x:number;y:number}[]|undefined
      if(transformed&&contourWitness){
        const source=resolveOpenContour(transformed.source,depth+1,true)
        if(!source)return
        // Identical operation inputs at the same proven source occurrence
        // may share one numeric witness. Never merge equal coordinates from
        // independent instances, and preserve the sign of zero in options.
        const key=JSON.stringify([originKey(transformed.source),transformed.spec],(_key,value:unknown)=>Object.is(value,-0)?'-0':value)
        result=transformMemo.get(key)
        if(!result){
          try{result=contourWitness(source,transformed.spec)}catch{return}
          if(result.length!==source.length)return
          transformMemo.set(key,result)
        }
      }else if(reverse&&!reverse.closed){
        const sourceOrigin=reverseSources.get(id),proof=calls.get(origin.site)?.contourGrounding
        if(proof?.kind!=='reverse'||!sourceOrigin||!exactLocalContourSource(origin,sourceOrigin,proof.sourceSite))return
        const source=resolveOpenContour(sourceOrigin,depth+1,true)
        if(source)result=[...source].reverse()
      }
      const summary=resultFor(origin)
      if(!result?.length||summary?.kind!=='path'||summary.pathKind!=='polyline'||!samePoint(summary.start,result[0]!)||!samePoint(summary.end,result.at(-1)!))return
      polylines.set(id,{points:result,closed:false})
      groundedPolylines.add(id)
      if(transformed||reverseSources.get(id)&&transformedContours.has(originKey(reverseSources.get(id)!)))transformedContours.add(id)
      return result
    }
    function checkEndpointPolyline(row:DemandReceipt['work'][number],origin:SourceOccurrence,source:InspectionValue|undefined,result:InspectionValue|undefined,endpoint:InspectionValue|undefined,target:InspectionValue|undefined){
      const witness=row.endpointPolylineContours?.find(w=>w.projection===origin.projection)
      const sourceOrigin=endpointSources.get(originKey(origin))
      if(!witness||!sourceOrigin||!endpointPolylineMatches(witness,source,result,endpoint,target))return false
      // The operand contour must already be proved independently from the
      // actual source occurrence, not inferred from this operation's own
      // witness or summary. Split and unknown derived inputs fail closed.
      const known=resolveOpenContour(sourceOrigin)
      if(!known||!samePolylineVertices(witness.source,known))return false
      const proof=calls.get(origin.site)?.contourGrounding,sourceId=originKey(sourceOrigin),id=originKey(origin),roles=inspected.get(id)
      const grounded=proof?.kind==='endpoint'&&!!roles&&groundedPolylines.has(sourceId)&&exactLocalContourSource(origin,sourceOrigin,proof.sourceSite)&&
        endpoint?.kind==='choice'&&endpoint.value===proof.endpoint&&!!groundedPoint(origin,roles,'target',proof.target)
      // Only the new transformed lineage requires the stronger proof at
      // every subsequent endpoint. Existing direct routes are unchanged.
      if(transformedContours.has(sourceId)&&!grounded)return false
      polylines.set(id,{points:witness.result,closed:false})
      if(transformedContours.has(sourceId))transformedContours.add(id)
      // Existing endpoint projection tolerance is not an exact new source
      // vertex proof. Promote only an exact retained prefix/suffix (the
      // above canonical ordinal proof also requires the full equal run).
      const start=endpoint?.kind==='choice'&&endpoint.value==='start'?known.length-witness.result.length:0
      const retained=start>=0&&samePolylineVertices(witness.result,known.slice(start,start+witness.result.length))
      if(grounded&&retained)groundedPolylines.add(id)
      return true
    }
    function checkTransformedTerminal(origin:SourceOccurrence,terminal:NonNullable<DemandReceipt['work'][number]['transformPolylineTerminal']>|undefined,result:InspectionValue,spec:PolylineContourTransform|undefined){
      if(result.kind!=='path'||result.pathKind!=='polyline')return false
      const sourceOrigin=transformSources.get(originKey(origin))
      if(!terminal||!sourceOrigin)return false
      const id=originKey(sourceOrigin),closed=polylines.get(id)?.closed??reversedPolylines.get(id)?.closed??transformedPolylines.get(id)?.closed??(calls.get(sourceOrigin.site)?.operation==='split'?false:undefined)
      if(closed===undefined||terminal.closed!==closed||!samePoint(result.end,terminal.closed?result.start:terminal.end))return false
      transformedPolylines.set(originKey(origin),terminal)
      if(!terminal.closed&&spec)transformLineage.set(originKey(origin),{source:sourceOrigin,spec})
      return true
    }
    for(const row of receipt.work){
      const roles=inspected.get(originKey(row.origin))
      const operation=calls.get(row.site)?.operation
      if(row.origin.projection==='scalar'){
        const operands=operation&&scalarMeasurementOperands(operation)
        if(!operands||!roles)return false
        const expected=[...Object.keys(operands),...scalarInspectionChoices(operation!),'result']
        const value=roles.get('result')
        if(roles.size!==expected.length||!expected.every(role=>roles.has(role))||value?.kind!=='number'||!Object.is(value.value,row.scalarResult))return false
        for(const role of scalarInspectionChoices(operation!)){
          const selector=roles.get(role),witness=role==='endpoint1'?row.scalarSelectors?.endpoint1:row.scalarSelectors?.endpoint2
          const path=roles.get(role==='endpoint1'?'line1':'line2')
          if(selector?.kind!=='choice'||selector.value!==witness||path?.kind!=='path'||(witness==='start'?path.startAngleDeg:path.endAngleDeg)===undefined)return false
        }
        continue
      }
      if(row.aggregate){
        const call=observedCalls.get(row.site),planned=calls.get(row.site),options=planned?.aggregateOptions
        if(!call||!options||!operation||!isTransform(operation))return false
        const numbers=['angle','scale'].filter(role=>call.arguments.some(argument=>argument.role===role)),choices=call.arguments.some(argument=>argument.role==='mirrorX')?['mirrorX']:[]
        if(JSON.stringify(row.constructionNumbers?.map(number=>number.role)??[])!==JSON.stringify(numbers)||JSON.stringify(row.constructionChoices?.map(choice=>choice.role)??[])!==JSON.stringify(choices))return false
        for(const [i,member] of row.aggregate.members.entries()){
          const map=inspected.get(originKey(member.output)),expected=i===0?['source',...options.map(([role])=>role),...numbers,...choices,'result']:['source','result']
          const source=map?.get('source'),result=map?.get('result')
          if(!map||map.size!==expected.length||!expected.every(role=>map.has(role))||!source||!result||source.kind!==result.kind||
            (member.output.resultKind==='point'?result.kind!=='point':result.kind!=='path'||result.pathKind!==member.output.pathKind)||
            source.kind==='path'&&(result.kind!=='path'||source.pathKind!==result.pathKind))return false
          if(i===0&&(row.constructionNumbers?.some(number=>{const actual=map.get(number.role);return actual?.kind!=='number'||!Object.is(actual.value,number.value)})||
            row.constructionChoices?.some(choice=>{const actual=map.get(choice.role);return actual?.kind!=='boolean'||actual.value!==choice.value})))return false
          if(result.kind==='path'&&result.pathKind==='polyline'&&!checkTransformedTerminal(member.output,row.aggregatePolylineTerminals?.find(row=>row.member===i)?.terminal,result,undefined))return false
        }
        continue
      }
      if(operation==='edge'||operation==='corner'){
        const corner=operation==='corner',first=row.members?.find(member=>member.projection==='first'),second=row.members?.find(member=>member.projection==='second'),third=row.members?.find(member=>member.projection===(corner?'arc':'intersection'))
        const one=first&&inspected.get(originKey(first)),two=second&&inspected.get(originKey(second)),last=third&&inspected.get(originKey(third))
        if(!first||!second||!third||!one||!two||!last||one.size!==(corner?5:4)||two.size!==3||last.size!==1||
          one.get('line1')?.kind!=='path'||two.get('line2')?.kind!=='path'||one.get('endpoint1')?.kind!=='choice'||two.get('endpoint2')?.kind!=='choice'||one.get('intersectionIndex')?.kind!=='number'||corner&&one.get('radius')?.kind!=='number')return false
        if(operation==='edge'){
          if(row.constructionNumbers?.some(number=>{const actual=one.get(number.role);return actual?.kind!=='number'||!Object.is(actual.value,number.value)})
            ||row.constructionChoices?.some(choice=>{const actual=(choice.role==='endpoint1'?one:two).get(choice.role);return actual?.kind!=='choice'||actual.value!==choice.value}))return false
        }
        for(const [member,map] of [[first,one],[second,two]] as const){
          const result=map.get('result');if(result?.kind!=='path'||result.pathKind!==member.pathKind)return false
        }
        const extra=last.get('result')
        if(corner?(extra?.kind!=='path'||extra.pathKind!=='arc'):extra?.kind!=='point')return false
        if(!corner){
          for(const [member,map,role,choice] of [[first,one,'line1','endpoint1'],[second,two,'line2','endpoint2']] as const){
            if(member.pathKind==='polyline'&&!checkEndpointPolyline(row,member,map.get(role),map.get('result'),map.get(choice),extra))return false
          }
        }
        continue
      }
      if(operation==='split'){
        const near=row.members?.find(member=>member.projection==='near'),far=row.members?.find(member=>member.projection==='far')
        const first=near&&inspected.get(originKey(near)),second=far&&inspected.get(originKey(far))
        if(!near||!far||!first||!second||first.size!==3||second.size!==1||first.get('source')?.kind!=='path'||first.get('at')?.kind!=='point')return false
        for(const [member,map] of [[near,first],[far,second]] as const){
          const result=map.get('result')
          if(result?.kind!=='path'||result.pathKind!==member.pathKind)return false
        }
        continue
      }
      if(row.constructionNumbers?.some(number=>{const observed=roles?.get(number.role);return observed?.kind!=='number'||!Object.is(observed.value,number.value)})||row.constructionChoices?.some(choice=>{const observed=roles?.get(choice.role);return observed?.kind!==(typeof choice.value==='boolean'?'boolean':'choice')||observed.value!==choice.value}))return false
      const vertices=operation==='polyline'||operation==='bezier'?demandOperands(operation)?.(row.inputCount):undefined
      const handles=operation==='bezier'&&vertices?['startAngle','startLength','endAngle','endLength',...Array.from({length:vertices.length-2},(_,i)=>['angle','incoming','outgoing'].map(role=>'intermediates['+i+'].'+role)).flat()]:[]
      const constructed=row.constructionNumbers&&operation&&demandOperands(operation)?.(row.inputCount)
      const transformRoles=operation&&isTransform(operation)?calls.get(row.site)?.transformRoles:undefined
      const transformCall=transformRoles&&observedCalls.get(row.site)
      if(transformRoles){
        if(!transformCall||row.origin.member!==undefined||row.aggregate)return false
        const numbers=['angle','scale'].filter(role=>transformCall.arguments.some(argument=>argument.role===role))
        const choices=transformCall.arguments.some(argument=>argument.role==='mirrorX')?['mirrorX']:[]
        if(JSON.stringify(row.constructionNumbers?.map(number=>number.role)??[])!==JSON.stringify(numbers)||
          JSON.stringify(row.constructionChoices?.map(choice=>choice.role)??[])!==JSON.stringify(choices))return false
      }
      const expected=transformRoles?[...transformRoles.map(([role])=>role),...(row.constructionNumbers??[]).map(n=>n.role),...(row.constructionChoices??[]).map(choice=>choice.role),'result']:operation==='extract'?['source','left','right','result']:operation==='reverse'?['path','result']:constructed?[...constructed.map(([role])=>role),...row.constructionNumbers!.map(n=>n.role),...(row.constructionChoices??[]).map(choice=>choice.role),'result']:
        operation==='point'?['x','y','result']:operation==='offset'?['from','dx','dy','result']:operation==='segment'?['start','end','result']:operation==='arc'?['center','radius','startAngle','endAngle','direction','result']:operation==='through'?['point1','point2','point3','startAngle','endAngle','result']:
        vertices?[...vertices.map(([role])=>role),...(operation==='polyline'?['closed']:handles),'result']:[]
      if(!roles||roles.size!==expected.length||!expected.every(role=>roles.has(role)))return false
      // The coordinate/offset/segment kernels preserve signed-zero operands
      // (actual WASM witness). Reconcile the actual results with those exact
      // consumed numbers, never a display value or inferred expression.
      const result=roles.get('result')
      if(operation==='point'||operation==='offset'){
        if(!matchesDirectPointResult(operation,roles))return false
      }else if(operation==='polar'||operation==='between'||operation==='onLine'||operation==='tangentOffset'||operation==='intersection'||operation==='bezierExtremePoint'||operation==='bezierBulgePoint'){
        // The exact materialized option shape and ordinary Source role
        // domain have already been checked. Native use rows below match
        // consumed geometry by its actual occurrence and summary.
        if(result?.kind!=='point')return false
      }else if(operation&&isTransform(operation)){
        const source=roles.get('source')
        if(!source||!result||source.kind!==result.kind||
          (row.origin.resultKind==='point'?result.kind!=='point':result.kind!=='path'||result.pathKind!==row.origin.pathKind)||
          source.kind==='path'&&(result.kind!=='path'||source.pathKind!==result.pathKind))return false
        if(result.kind==='path'&&result.pathKind==='polyline'){
          const terminal=row.transformPolylineTerminal
          if(!checkTransformedTerminal(row.origin,terminal,result,contourSpec(row.origin,operation,roles)))return false
        }
        // Shared transform ledger verifies the consumed actual producer and
        // result. The existing path digest covers native interior data;
        // no TypeScript transform arithmetic or second geometry run.
      }else if(operation==='reverse'){
        const input=roles.get('path')
        if(input?.kind!=='path'||result?.kind!=='path'||input.pathKind!==result.pathKind||!Object.is(input.length,result.length))return false
        if(result.pathKind==='polyline'){
          const seam=row.reversePolylineSeam,source=reverseSources.get(originKey(row.origin))
          if(!seam||!source)return false
          const previous=reversedPolylines.get(originKey(source)),direct=polylines.get(originKey(source)),transformed=transformedPolylines.get(originKey(source))
          // Native closed polylines use the first physical vertex for both
          // nominal endpoints. A near-coincident or signed-zero last vertex
          // is not the same occurrence/value. Preserve the actual native end
          // rather than forcing a nominal swap or doing a second evaluation.
          if(previous){
            if(seam.closed!==previous.closed||!samePoint(seam.sourceEnd,previous.resultEnd))return false
          }else if(transformed){
            if(seam.closed!==transformed.closed||!samePoint(seam.sourceEnd,transformed.end))return false
          }else if(direct){
            const first=direct.points[0]!,last=direct.points.at(-1)!,distance=Math.hypot(last.x-first.x,last.y-first.y)
            if(seam.closed!==direct.closed||!(direct.closed&&distance>=polylineClosureLower&&samePoint(seam.sourceEnd,first)||(!direct.closed||distance<=polylineClosureUpper)&&samePoint(seam.sourceEnd,last)))return false
          }else if(calls.get(source.site)?.operation==='split'){
            // The native split result is an open interval, including a
            // split of a closed polyline. Its actual nominal end is the
            // physical end; the reverse seam still records the native value.
            if(seam.closed||!samePoint(seam.sourceEnd,input.end))return false
          }else return false
          if(!samePoint(seam.resultEnd,input.start)||!samePoint(result.start,seam.sourceEnd)||!samePoint(result.end,seam.closed?result.start:seam.resultEnd))return false
          reversedPolylines.set(originKey(row.origin),seam)
          // Open reverse preserves the complete ordered native vertex
          // sequence. Propagate only independently known contours (including
          // previous endpoint results), not an unproved terminal summary.
          if(direct&&!direct.closed){
            const id=originKey(row.origin),sourceId=originKey(source),proof=calls.get(row.site)?.contourGrounding
            const grounded=proof?.kind==='reverse'&&groundedPolylines.has(sourceId)&&exactLocalContourSource(row.origin,source,proof.sourceSite)
            if(!transformedContours.has(sourceId)||grounded){
              polylines.set(id,{points:[...direct.points].reverse(),closed:false})
              if(grounded){
                groundedPolylines.add(id)
                if(transformedContours.has(sourceId))transformedContours.add(id)
              }
            }
          }
        }else if(!samePoint(input.start,result.end)||!samePoint(input.end,result.start))return false
      }else if(operation==='extendTrim'){
        const source=roles.get('source'),target=roles.get('target'),endpoint=roles.get('endpoint')
        if(source?.kind!=='path'||target?.kind!=='point'||endpoint?.kind!=='choice'||result?.kind!=='path'||source.pathKind!==result.pathKind)return false
        if(result.pathKind==='polyline'&&!checkEndpointPolyline(row,row.origin,source,result,endpoint,target))return false
      }else if(operation==='join'||operation==='extract'||operation==='offsetLine'){
        if(result?.kind!=='path'||result.pathKind!==(operation==='offsetLine'?'offsetLine':'joinedPath')||operation==='join'&&roles.get('closed')?.kind!=='boolean')return false
      }else if(operation==='commonTangent'){
        if(result?.kind!=='path'||result.pathKind!=='segment')return false
      }else if(operation==='polarLine'){
        const start=roles.get('start')
        if(start?.kind!=='point'||roles.get('angle')?.kind!=='number'||roles.get('length')?.kind!=='number'||result?.kind!=='path'||result.pathKind!=='segment'||!samePoint(result.start,start.point))return false
      }else if(operation==='segment'){
        const start=roles.get('start'),end=roles.get('end')
        if(start?.kind!=='point'||end?.kind!=='point'||result?.kind!=='path'||result.pathKind!=='segment'
          ||!samePoint(result.start,start.point)||!samePoint(result.end,end.point))return false
      }else if(operation==='polyline'){
        const closed=roles.get('closed')
        if(!vertices||closed?.kind!=='boolean'||result?.kind!=='path'||result.pathKind!=='polyline'||vertices.length<(closed.value?3:2))return false
        const points:{x:number;y:number}[]=[]
        for(const [role] of vertices){
          const value=roles.get(role)
          if(value?.kind!=='point')return false
          points.push(value.point)
        }
        if(!samePoint(result.start,points[0]!)||!samePoint(result.end,closed.value?points[0]!:points.at(-1)!))return false
        const id=originKey(row.origin),proof=calls.get(row.site)?.contourGrounding
        polylines.set(id,{points,closed:closed.value})
        if(!closed.value&&proof?.kind==='polyline'&&proof.points.length===points.length&&
          proof.points.every((point,i)=>!!groundedPoint(row.origin,roles,'points['+i+']',point)))groundedPolylines.add(id)
      }else if(operation==='bezier'){
        if(!vertices||result?.kind!=='path'||result.pathKind!=='bezier'||handles.some(role=>roles.get(role)?.kind!=='number'))return false
        // SDK consumes knots first, then endpoints. Curve segments are
        // traversed start → knots → end; never infer origin by equal points.
        const points:{x:number;y:number}[]=[]
        const ordered=['start',...vertices.slice(0,-2).map(([role])=>role),'end']
        for(const role of ordered){
          const input=roles.get(role)
          if(input?.kind!=='point')return false
          points.push(input.point)
        }
        if(!samePoint(result.start,points[0]!)||!samePoint(result.end,points.at(-1)!))return false
        beziers.set(originKey(row.origin),points)
      }else if(operation==='arc'||operation==='through'){
        if(result?.kind!=='path'||result.pathKind!=='arc'||!result.center||roles.get('startAngle')?.kind!=='number'||roles.get('endAngle')?.kind!=='number')return false
        if(operation==='arc'){
          const center=roles.get('center'),radius=roles.get('radius'),direction=roles.get('direction')
          if(center?.kind!=='point'||radius?.kind!=='number'||direction?.kind!=='choice'||!samePoint(result.center,center.point)||!Object.is(result.radius,radius.value)||result.direction!==direction.value)return false
        }else if(['point1','point2','point3'].some(role=>roles.get(role)?.kind!=='point')||result.direction!=='counterclockwise')return false
      }else return false
    }
    const actualPoint=(origin:SourceOccurrence)=>{
      const source=resultFor(origin),endpoint=endpointProjection(origin.projection)
      return (origin.projection==='result'||origin.projection==='intersection')&&source?.kind==='point'?source.point:source?.kind==='path'&&endpoint&&(endpoint==='start'||endpoint==='end'||endpoint==='center')?source[endpoint]:undefined
    }
    const privateCenter=(origin:SourceOccurrence)=>{
      if(!generated(origin)||kind(origin)!=='point')return
      const point=actualPoint(origin)
      return point?{kind:'point' as const,point}:undefined
    }
    // Reuse the ordinary shared measurement ledger proof, including each
    // exact consumed projection and numeric spread census. Non-scalar
    // geometry continues through the same prior point proof below.
    if(receipt.work.some(row=>row.origin.projection==='scalar')){
      if(!completeScalarRosters(sites,receipt.inputs,false)||!completeScalarRosters(sites,packet.inspections,true)||!matchingScalarLedgers(receipt.inputs,packet.inspections,privateCenter))return false
      const spreadUses=receipt.inputs.filter(use=>calls.get(use.target.site)?.operation==='spreadAngle')
      const spreadObservations=packet.inspections.filter(row=>calls.get(row.target.site)?.operation==='spreadAngle')
      if(!matchingSpreadAngles(receipt.angles,spreadUses,spreadObservations))return false
    }
    for(const use of receipt.inputs){
      if(use.target.projection==='scalar')continue
      if(!use.input)return false
      const observed=inspected.get(originKey(use.target))?.get(use.role)
      if(observed?.kind==='path'){
        if(kind(use.input)!=='path'||!sameDemandPathInspection(resultFor(use.input),observed))return false
      }else{
        const input=actualPoint(use.input)
        if(!input||observed?.kind!=='point'||!samePoint(input,observed.point))return false
      }
    }
    for(const [index,output] of receipt.outputs.entries()){
      const item=geometry[index]!
      if(item.kind==='point'){
        const point=actualPoint(output)
        if(!point||!samePoint(point,item.point))return false
      }else if(item.kind==='segment'){
        const inspectedPath=resultFor(output)
        if(inspectedPath?.kind!=='path'||inspectedPath.pathKind!=='segment'||!samePoint(inspectedPath.start,item.start)||!samePoint(inspectedPath.end,item.end))return false
        if(calls.get(output.site)?.operation==='commonTangent'||calls.get(output.site)?.operation==='reverse'||calls.get(output.site)?.operation==='extendTrim'||isTransform(calls.get(output.site)?.operation??'')||['split','edge','corner'].includes(calls.get(output.site)?.operation??'')){
          const native=canvasValueAtPath(value,output.path)
          if(!native||typeof native!=='object')return false
          const selected=native as Record<string,unknown>
          if(selected.kind!=='segment'||selected.length!==inspectedPath.length||selected.startAngleDeg!==inspectedPath.startAngleDeg||selected.endAngleDeg!==inspectedPath.endAngleDeg)return false
        }
      }else if(item.kind==='joinedPath'||item.kind==='offsetLine'){
        const path=resultFor(output),row=work.get(JSON.stringify([output.instance,output.site])),operation=calls.get(output.site)?.operation
        if((operation!=='join'&&operation!=='extract'&&operation!=='reverse'&&operation!=='offsetLine'&&operation!=='extendTrim'&&operation!=='split'&&operation!=='edge'&&operation!=='corner'&&!isTransform(operation??''))||path?.kind!=='path'||path.pathKind!==item.kind||!samePoint(path.start,item.start)||!samePoint(path.end,item.end)||
          !Object.is(path.length,item.length)||!Object.is(path.startAngleDeg??null,item.startTangentAngleDeg)||!Object.is(path.endAngleDeg??null,item.endTangentAngleDeg))return false
        if(operation==='join'||operation==='offsetLine'?row?.constructionChoices?.find(choice=>choice.role==='closed')?.value!==item.closed:operation==='extract'&&item.closed)return false
        if(operation==='extract'){
          const selected=canvasValueAtPath(value,output.path)
          if(!selected||typeof selected!=='object'||!row?.extractionStations||!sameSummary(row.extractionStations,(selected as Record<string,unknown>).extractionStations,true))return false
        }
      }else if(item.kind==='polyline'){
        const id=originKey(output),witness=polylines.get(id),path=resultFor(output)
        const reversed=calls.get(output.site)?.operation==='reverse',split=calls.get(output.site)?.operation==='split',transformed=isTransform(calls.get(output.site)?.operation??'')
        if(path?.kind!=='path'||path.pathKind!=='polyline'||!reversed&&!split&&!transformed&&(!witness||item.closed!==witness.closed||item.reverseSum)||
          !samePoint(item.start,path.start)||!samePoint(item.end,path.end)||!Object.is(item.length,path.length)||
          !Object.is(item.startTangentAngleDeg,path.startAngleDeg??null)||!Object.is(item.endTangentAngleDeg,path.endAngleDeg??null))return false
        if(reversed){
          const seam=reversedPolylines.get(id)
          if(!seam||item.closed!==seam.closed||!item.segments.length||!samePoint(item.segments.at(-1)!.end,seam.resultEnd))return false
          if(witness&&(witness.closed||!samePolylineVertices(witness.points,[item.start,...item.segments.map(edge=>edge.end)])))return false
          continue
        }
        if(split){if(item.closed)return false;continue}
        if(transformed){
          const terminal=transformedPolylines.get(id)
          if(!terminal||item.closed!==terminal.closed||!item.segments.length||!samePoint(item.segments.at(-1)!.end,terminal.end))return false
          if(witness&&(witness.closed||!samePolylineVertices(witness.points,[item.start,...item.segments.map(edge=>edge.end)])))return false
          continue
        }
        if(!witness)return false
        const {points,closed}=witness,base=points.length-1
        if(item.segments.length!==base&&(!closed||item.segments.length!==base+1))return false
        for(let i=0;i<base;i++){
          const edge=item.segments[i]!
          if(!samePoint(edge.start,points[i]!)||!samePoint(edge.end,points[i+1]!))return false
        }
        if(closed&&item.segments.length===base+1){
          const edge=item.segments[base]!,last=points.at(-1)!,first=points[0]!
          // The existing Canvas data-plane check handles a native near-
          // closure with no extra edge. A real closing edge cannot be a
          // redundant coincidence (native epsilon, tolerance for f64 hypot).
          if(!samePoint(edge.start,last)||!samePoint(edge.end,first)||Math.hypot(last.x-first.x,last.y-first.y)<polylineClosureLower)return false
        }
      }else if(item.kind==='bezier'){
        const id=originKey(output),points=beziers.get(id),path=resultFor(output)
        const derived=['reverse','extendTrim','split','edge','corner'].includes(calls.get(output.site)?.operation??'')||isTransform(calls.get(output.site)?.operation??'')
        if(path?.kind!=='path'||path.pathKind!=='bezier'||!item.segments.length||!samePoint(path.start,item.segments[0]!.start)||!samePoint(path.end,item.segments.at(-1)!.end))return false
        if(!derived){
          if(!points||item.segments.length!==points.length-1)return false
          for(let i=0;i<item.segments.length;i++){
            const edge=item.segments[i]!
            if(!samePoint(edge.start,points[i]!)||!samePoint(edge.end,points[i+1]!))return false
          }
        }
        // Length and endpoint tangents are actual SDK path measurements in
        // the selected serialized result. This compares the same native
        // result's projections; it never evaluates the curve a second time.
        const serialized=canvasValueAtPath(value,output.path)
        if(!serialized||typeof serialized!=='object')return false
        const selected=serialized as Record<string,unknown>
        if(selected.kind!=='bezier'||selected.length!==path.length||selected.startAngleDeg!==path.startAngleDeg||selected.endAngleDeg!==path.endAngleDeg)return false
      }else if(item.kind==='arc'){
        const path=resultFor(output)
        if(path?.kind!=='path'||path.pathKind!=='arc'||!path.center||!samePoint(path.center,item.center)||!samePoint(path.start,item.start)||!samePoint(path.end,item.end)||
          !Object.is(path.radius,item.radius)||!Object.is(path.length,item.length)||!Object.is(path.sweepAngleDeg,item.sweepAngleDeg))return false
        const selected=canvasValueAtPath(value,output.path)
        if(!selected||typeof selected!=='object')return false
        const arc=selected as Record<string,unknown>
        // Public normalised angle metadata can intentionally omit a tangent
        // at a degenerate arc. Compare the actual selected SDK result, not
        // an invented re-evaluation of native raw presentation angles.
        if(arc.direction!==path.direction||arc.startAngleDeg!==path.startAngleDeg||arc.endAngleDeg!==path.endAngleDeg||
          arc.startRadiusAngleDeg!==path.startRadiusAngleDeg||arc.endRadiusAngleDeg!==path.endRadiusAngleDeg)return false
      }else return false
    }
    // Reuse the ordinary exact fixed-construction source/result contract.
    // Work is independently keyed to the native returned occurrence; the
    // inspection ledger must also carry the corresponding consumed origins.
    for(const operation of ['between','polarLine'] as const){
      const invocations=receipt.work.filter(row=>calls.get(row.site)?.operation===operation).map(row=>row.origin)
      if(invocations.length&&!matchingFixedConstructionLedgers(sites,value,receipt.outputs,receipt.inputs,packet.inspections,packet.bindingInspections,invocations.filter((origin):origin is SourceOccurrence=>origin.projection!=='scalar'),operation,kind,privateCenter))return false
    }
    const offsets=receipt.work.filter(row=>calls.get(row.site)?.operation==='offsetLine').map(row=>row.origin).filter((origin):origin is SourceOccurrence=>origin.projection!=='scalar')
    if(offsets.length&&!matchingOffsetLedgers(sites,value,receipt.outputs,receipt.inputs,packet.inspections,packet.bindingInspections,offsets))return false
    const endpoints=receipt.work.filter(row=>isEndpointOperation(calls.get(row.site)?.operation??'')).map(row=>row.origin).filter((origin):origin is SourceOccurrence=>origin.projection!=='scalar')
    if((endpoints.length||receipt.work.some(row=>calls.get(row.site)?.operation==='split'||isTransform(calls.get(row.site)?.operation??'')))&&!matchingConstructionLedgers(sites,endpoints,value,observedSourceOutputs(receipt),receipt.inputs,packet.inspections,packet.bindingInspections,privateCenter))return false
    const expectedInspections=new Set<string>()
    for(const site of declared.values())if(site.inspection){
      const readGroup=readSlots.get(site.file+':'+site.initializer.start+'-'+site.initializer.end)
      for(const instance of readGroup?.instances.keys()??[])expectedInspections.add(rowKey(site.id,instance,[]))
    }
    for(const binding of packet.bindingInspections){
      const site=declared.get(binding.binding)
      if(!site||binding.ordinal!==0||!exactFrames(binding.instance,binding.frames)||!expectedInspections.delete(rowKey(binding.binding,binding.instance,[])))return false
      if(site.inspection==='point'||site.inspection==='path'){
        const geometry=binding.geometry
        if(!geometry||!kind(geometry)||!byOrigin.get(originKey(geometry))?.some(reference=>reference.binding===binding.binding&&reference.instance===binding.instance&&reference.ordinal===binding.ordinal&&!reference.members.length))return false
        if(site.inspection==='point'){
          const actual=actualPoint(geometry)
          if(!actual||binding.value.kind!=='point'||!samePoint(actual,binding.value.point))return false
        }else{
          if(!sameDemandPathInspection(resultFor(geometry),binding.value))return false
        }
      }else{
        if(binding.geometry)return false
        const arrayLength=arrayLengths.get(binding.binding)
        if(arrayLength){
          if(binding.value.kind!=='number'||!Object.is(binding.value.value,arrayLength.count))return false
          let parent=readSlots.get(slotFor(site.file,site.initializer))?.instances.get(binding.instance)
          if(parent===undefined)return false
          for(const read of arrayLength.reads){
            const child=readSlots.get(slotFor(site.file,read))?.instances.get(binding.instance)
            if(child===undefined||!arrayReadEdges.has(parent+':'+child))return false
            parent=child
          }
        }
        const call=definitions.get(span(site.file,site.initializer.start,site.initializer.end))
        if(call&&sourceProducesScalar(call.operation)){
          const producer=work.get(JSON.stringify([binding.instance,call.id]))
          if(!producer||binding.value.kind!=='number'||!Object.is(binding.value.value,producer.scalarResult))return false
        }
      }
    }
    if(expectedInspections.size)return false
    return true
  }
  const complete=valid&&aggregateOutputs.size===0&&pending.size===0&&pairIndex===receipt.pairPaths.length&&validObservationStructure()&&matchesDemandPathData(receipt,geometry)
  if(complete&&validatedRanges)onRanges?.(validatedRanges)
  if(complete&&validatedPresentation)onPresentation?.(validatedPresentation)
  if(complete&&validatedLayers&&validatedLayerOwners)onLayers?.(validatedLayers,validatedLayerOwners)
  return complete
}

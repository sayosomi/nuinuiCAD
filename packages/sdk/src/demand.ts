import { finite, observeNativeDispatch } from './binding.ts'
import type {ExtractionStations} from './geometry.ts'
import { captureSourceProducer, partDrawings, nonDrawableSelectedMember, selectiveCensus, selectiveFrame, selectiveInstance, selectiveOperands, selectiveOrigin, selectiveUseCount, sourceRecordingActive, recordSourceBinding, researchDeferredLayerOperand, researchDeferredLayerLedger, researchSelectedLayerApplication } from './part-reuse.ts'
import type { SourceOccurrence, SourceInvocation, SourceFrame, SourceOutput, SourceUse, SourceBindingObservation, SourceInspection, BindingInspection, SpreadAngleInvocation } from './part-reuse.ts'

const MAX_EVIDENCE=2*1024*1024
type Cell = {read:()=>unknown}
type Fields = Record<string,Cell>
export type AggregateSourceLeaf=Readonly<{path:readonly string[];kind:'point'|'path';site:string;projection:'result'|'start'|'end'|'center'}>
export type AggregateTransformEvidence=Readonly<{
  leaves:readonly Readonly<{path:readonly string[];source:SourceOccurrence;output:SourceOccurrence}>[]
  members:readonly Readonly<{source:SourceOccurrence;output:SourceOccurrence}>[]
  options:readonly SourceOccurrence[]
}>
type ScalarSelectors=Readonly<{endpoint1:'start'|'end';endpoint2:'start'|'end'}>
type ConstructionNumber=Readonly<{role:string;value:number}>
type ConstructionChoice=Readonly<{role:string;value:string|boolean}>
type ReversePolylineSeam=Readonly<{closed:boolean;sourceEnd:Readonly<{x:number;y:number}>;resultEnd:Readonly<{x:number;y:number}>}>
type EndpointPolylineContour=Readonly<{projection:'result'|'first'|'second';source:readonly Readonly<{x:number;y:number}>[];result:readonly Readonly<{x:number;y:number}>[]}>
type TransformPolylineTerminal=Readonly<{closed:boolean;end:Readonly<{x:number;y:number}>}>
type Work = {endpointPolylineContours?:readonly EndpointPolylineContour[];aggregatePolylineTerminals?:readonly Readonly<{member:number;terminal:TransformPolylineTerminal}>[];transformPolylineTerminal?:TransformPolylineTerminal;reversePolylineSeam?:ReversePolylineSeam;extractionStations?:ExtractionStations;constructionChoices?:readonly ConstructionChoice[];constructionNumbers?:readonly ConstructionNumber[];scalarResult?:number;scalarSelectors?:ScalarSelectors;site:string;instance:string;native:string[];operands:string[];origin:SourceInvocation;members?:SourceOccurrence[];authoredTransform?:SourceOccurrence[];aggregate?:AggregateTransformEvidence;inputCount:number;consumer:number}
type PresentationProof={path:readonly string[];kind:'body'|'part'|'record';transformRecord?:true;order:number;standalone:boolean}
type PendingPresentation={order:number;apply:()=>void}
type MotionLiteral=Readonly<{site:string;operands:readonly Readonly<{role:string;original:number;value:number}>[]}>
type EmittedPart={path:readonly string[];frame:SourceFrame}
type Branch = {slot:string;instance:string;taken:boolean;consumer:number}
// Private observed evidence is not a complete ordinary Source receipt.
export type DemandSourceObservation=Readonly<{pathDataDigest?:string;bindings:readonly SourceBindingObservation[];inspections:readonly SourceInspection[];bindingInspections:readonly BindingInspection[]}>
export type DemandWorkEvidence = {
  counts:{constructions:number;parts:number;attempts:number;dispatches:number;disposals:number;layerDeclarations?:number;collectionExtra?:number}
  angles:readonly SpreadAngleInvocation[]
  id:string;identity:string;root:string
  frames:SourceFrame[];work:Work[];reads:Read[];branches:Branch[]
  inputs:readonly SourceUse[]
}
export type DemandReceipt = DemandWorkEvidence & {
  presentation?:{returned:unknown;parts:readonly EmittedPart[]}
  partRanges?:{returned:unknown;parts:readonly EmittedPart[]}
  pairPaths:readonly string[]
  aggregateOutputs?:readonly Readonly<{path:readonly string[];output:SourceOccurrence}>[]
  outputs:readonly SourceOutput[]
  sourceObservation?:DemandSourceObservation
}
export type ColdProbeTarget=Readonly<{slot:string;rootSite:string;site:string;slots:readonly string[];producers:readonly string[]}>
export type ColdProbeReceipt=DemandWorkEvidence & {terminal:'cold-computed-point';target:ColdProbeTarget['site'];computed:import('./part-reuse.ts').ComputedBindingReveal;inspections:readonly SourceInspection[]}
type ProbeState={target:ColdProbeTarget;phase:'registration'|'read'|'complete';cell?:Cell;instance?:string}
type Read = {slot:string;instance:string;consumer:number;cell:number}
type ResearchCell={slot:string;instance:string;cell:number;executions:number}
type ResearchLayerDescriptor={site:string;fn:(...args:never[])=>unknown;proof:PresentationProof;target:Cell;operand:Cell;wrapper:Cell;underOwner:<T>(run:()=>T)=>T}
type ResearchLiveLeaf={path:readonly string[];cell:Cell;source?:Cell}
type ResearchLayerDecision=Readonly<{path:readonly string[];publicPath:readonly string[];handleId:string;cells:readonly number[];sites:readonly string[]}>
type ResearchLayerPending={root:object;receipt:object;id:string;identity:string;frame:SourceFrame;leaves:ResearchLiveLeaf[];refs:ResearchLiveLeaf[];
  descriptors:ResearchLayerDescriptor[];handles:Map<ResearchLayerDescriptor,object>}
type ResearchLayerState={mode:'metadata'|'ordinary'|'selection';phase:'registration'|'shape'|'handles'|'reconciled'|'selected'|'complete';
  pending?:ResearchLayerPending;cells:WeakMap<Cell,ResearchCell>;byId:Map<number,Cell>;handleCells:WeakSet<Cell>;allowedSites:Set<string>;shells:WeakMap<Cell,()=>object>;geometry:WeakMap<Cell,{producerSite:string;source?:Cell}>;descriptors:Map<Cell,ResearchLayerDescriptor>;allowedReads:Set<Cell>}


// The compiler supplies closures, never source text. Only this module can
// brand a record or a deferred Part. No author property access during
// binding inspection or serialization can initiate a demand.
export function createDemand(context:{
  capture:()=> <T>(read:()=>T)=>T
  pair:(value:object,fn:(...args:never[])=>unknown)=>object[]|undefined
  presentation?:(site:string,fn:(...args:never[])=>unknown,args:never[],proof:PresentationProof)=>unknown
  geometry:(value:object)=>boolean
  pairBindingParts:(value:object)=>readonly (readonly [string,object])[]|undefined
  pathParts:(value:object)=>readonly (readonly ['start'|'end'|'center',object])[]|undefined
  layer:(value:object)=>boolean
  group:(value:object)=>boolean
  endpointPolylineContours?:(fn:(...args:never[])=>unknown,value:unknown)=>readonly EndpointPolylineContour[]|undefined
  transformPolylineTerminal?:(fn:(...args:never[])=>unknown,value:unknown)=>TransformPolylineTerminal|undefined
  reversePolylineSeam?:(fn:(...args:never[])=>unknown,values:unknown[],value:unknown)=>ReversePolylineSeam|undefined
  extractionStations?:(fn:(...args:never[])=>unknown,value:unknown)=>ExtractionStations|undefined
  constructionInputs?:(fn:(...args:never[])=>unknown,values:unknown[])=>Readonly<{numbers:readonly ConstructionNumber[];choices?:readonly ConstructionChoice[]}>|undefined
  scalarSelectors?:(fn:(...args:never[])=>unknown,values:unknown[])=>ScalarSelectors|undefined
  transformOperands?:(fn:(...args:never[])=>unknown,values:unknown[])=>unknown[]|undefined
  drawing:(value:object)=>object
  trace:(site:string,fn:(...args:never[])=>unknown,args:never[])=>unknown
}){
  const observedRecords=new WeakSet<object>()
  const pairs=new WeakSet<object>()
  const aggregateRecords=new WeakSet<object>()
  const arrays=new WeakMap<object,{owner:object;site:string;instance:string;cells:readonly Cell[]}>()
  const records=new WeakMap<object,Fields>()
  const parts=new WeakMap<object,Fields>()
  const publicRecords=new WeakSet<object>()
  // Inspection may observe a completed cell, but never creates a read.
  const observedCells=new WeakMap<Cell,()=>{value:unknown}|undefined>()
  let state:{
    work:Work[];reads:Read[];frames:SourceFrame[];branches:Branch[];probe?:ProbeState;researchLayer?:ResearchLayerState
    next:number;consumer:number;budget:number;remaining:number;root?:object;declaredLayers:number;observeSource:boolean
    attempts:number;dispatches:number;disposals:number;native:string[]|undefined;motion?:MotionLiteral;motionReads:Set<string>
    presentations:Map<string,PendingPresentation[]>;layerDeclarations:Map<string,Cell[]>;drawingRecords:WeakMap<object,object>;pathCenters:Map<string,object>;openPolylineContours:WeakSet<object>;groundedOpenPolylines:WeakSet<object>;transformedOpenPolylines:WeakSet<object>;contourCallAllowed?:true
  }|undefined
  // Charge repeated strings before serialization. Deep frames and repeated
  // reads can exceed the wire limit long before the operation limit.
  function current(chars=0){
    if(!state||!sourceRecordingActive()||--state.budget<0)throw Error('Invalid or excessive selective evaluation')
    if((state.remaining-=chars)<0)throw Error('Selective evidence exceeds limit')
    return state
  }
  function memo(slot:string,compute:()=>unknown):Cell{
    const owner=current(),cell=++owner.next,instance=selectiveInstance()
    const producer=captureSourceProducer(),invoke=context.capture()
    let status:'new'|'active'|'done'|'failed'='new',value:unknown
    const result:Cell={read(){
      if(current(slot.length+instance.length+48)!==owner)throw Error('Stale selective value')
      if(owner.researchLayer&&owner.researchLayer.mode!=='ordinary'&&!((owner.researchLayer.phase==='handles'||owner.researchLayer.phase==='selected')&&owner.researchLayer.allowedReads.has(result)))throw Error('Research Layer metadata cannot read target callbacks')
      if(owner.probe&&(owner.probe.phase!=='read'||owner.probe.instance!==instance||!owner.probe.target.slots.includes(slot)))throw Error('Unapproved cold probe read')
      const consumer=owner.consumer
      owner.reads.push({slot,instance,consumer,cell})
      if(status==='done')return value
      if(status!=='new')throw Error('Cyclic or failed selective value')
      status='active'
      const info=owner.researchLayer?.cells.get(result);if(info)info.executions++
      owner.consumer=cell
      try{
        value=producer(()=>invoke(compute))
        status='done'
        return value
      }catch(error){status='failed';throw error}
      finally{owner.consumer=consumer}
    }}
    if(owner.researchLayer){
      if(owner.researchLayer.byId.size>=4096)throw Error('Research Layer registered cell limit')
      owner.researchLayer.cells.set(result,{slot,instance,cell,executions:0})
      owner.researchLayer.byId.set(cell,result)
    }
    if(owner.probe?.phase==='registration'&&slot===owner.probe.target.slot){
      if(owner.probe.cell||instance==='entry')throw Error('Ambiguous cold probe target')
      owner.probe.cell=result;owner.probe.instance=instance
    }
    if(owner.observeSource)observedCells.set(result,()=>{
      if(state!==owner||!sourceRecordingActive())throw Error('Stale selective binding observation')
      return status==='done'?{value}:undefined
    })
    return result
  }
  function record(fields:Fields){
    const value=Object.freeze({})
    records.set(value,fields)
    return value
  }
  function field(value:object,key:string):unknown{
    current()
    const part=parts.get(value)
    if(part){
      const refs=part.refs?.read()
      if(!refs||typeof refs!=='object'||!records.has(refs))throw Error('Missing selective refs')
      publicRecords.add(refs)
      return field(refs,key)
    }
    const fields=records.get(value)
    if(fields&&Object.hasOwn(fields,key)){
      const item=fields[key]!.read()
      if(publicRecords.has(value)){
        if(item&&typeof item==='object'&&records.has(item))publicRecords.add(item)
        else if(!item||typeof item!=='object'||!context.geometry(item)&&!pairs.has(item)&&!aggregateRecords.has(item))finite(item,'Part ref')
      }
      return item
    }
    if((pairs.has(value)||aggregateRecords.has(value)||context.geometry(value))&&Object.hasOwn(value,key))return Reflect.get(value,key)
    throw Error('Unsupported selective member: '+key)
  }
  function researchRecordCell(slot:string,build:()=>unknown):Cell{
    const owner=current(),research=owner.researchLayer
    if(!research)throw Error('Missing research Layer shell mode')
    const restore=captureSourceProducer(),invoke=context.capture()
    let value:object|undefined
    const shell=()=>restore(()=>invoke(()=>{
      if(current()!==owner)throw Error('Stale research Layer shell')
      if(value)return value
      const result=build()
      if(!result||typeof result!=='object'||!records.has(result))throw Error('Invalid research Layer structural shell')
      value=result;return value
    }))
    // The structural shell constructor is not the memo target callback.
    // Ordinary materialization still reads through the original memo path.
    const cell=memo(slot,shell)
    research.shells.set(cell,shell)
    return cell
  }
  function researchGeometryCell(slot:string,site:string,source:Cell|undefined,compute:()=>unknown){
    const research=current().researchLayer
    if(!research||!site||source&&research.cells.get(source)?.instance!==selectiveInstance())throw Error('Missing research Layer geometry producer')
    const cell=memo(slot,compute)
    research.geometry.set(cell,{producerSite:site,...(source?{source}:{})})
    return cell
  }
  function researchHandleCell(slot:string,compute:()=>unknown){
    const research=current().researchLayer
    if(!research)throw Error('Missing research Layer reference mode')
    const cell=memo(slot,compute);research.handleCells.add(cell);return cell
  }
  function researchLayerField(slot:string,site:string,fn:(...args:never[])=>unknown,target:Cell,operand:Cell,proof:PresentationProof):Cell{
    const owner=current(),research=owner.researchLayer,instance=selectiveInstance()
    if(!research||research.descriptors.size>=1024||instance==='entry'||proof.standalone||proof.transformRecord||!research.cells.has(target)||!research.cells.has(operand))throw Error('Invalid research Layer field')
    const restore=captureSourceProducer(),invoke=context.capture()
    const wrapper=memo(slot,()=>schedulePresentation(site,fn,target,operand,proof))
    research.descriptors.set(wrapper,{site,fn,target,operand,wrapper,proof,underOwner:run=>restore(()=>invoke(run))})
    return wrapper
  }
  function researchLayerIntents(root:object,id:string,identity:string){
    const owner=current(),research=owner.researchLayer
    if(!id||!identity||!research||research.mode==='ordinary'||research.phase!=='registration'||!parts.has(root)||
      owner.frames.length!==1||owner.work.length||owner.reads.length||owner.branches.length||owner.dispatches||partDrawings.has(root))throw Error('Invalid research Layer intent root')
    const frame=selectiveFrame(root),fields=parts.get(root)!
    if(frame.instance!==owner.frames[0]!.instance)throw Error('Invalid research Layer owner')
    const roster:ResearchLayerDescriptor[]=[],seen=new Set<Cell>(),cells:Cell[]=[],leafCells:Cell[]=[]
    const liveLeaves:ResearchLiveLeaf[]=[],liveRefs:ResearchLiveLeaf[]=[],handles=new Map<ResearchLayerDescriptor,object>()
    const refHandles:Array<{path:readonly string[];fieldSlots:readonly string[];cell:Cell}>=[]
    const descriptors:Array<{site:string;path:readonly string[];order:number;kind:PresentationProof['kind'];fieldSlots:readonly string[];wrapper:ResearchCell;target:ResearchCell;operand:ResearchCell}>=[]
    const leaves:Array<{path:readonly string[];fieldSlots:readonly string[];cell:ResearchCell;producerSite:string;sourceCell?:ResearchCell}>=[]
    const leaf=(cell:Cell,path:readonly string[],fieldSlots:readonly string[])=>{
      const producer=research.geometry.get(cell)
      if(!producer)throw Error('Unproved research Layer geometry leaf')
      leafCells.push(cell,...(producer.source?[producer.source]:[]));liveLeaves.push({path:[...path],cell,...(producer.source?{source:producer.source}:{})})
      leaves.push({path:[...path],fieldSlots,cell:{...info(cell)},producerSite:producer.producerSite,
        ...(producer.source?{sourceCell:{...info(producer.source)}}:{})})
    }
    const info=(cell:Cell)=>{
      const value=research.cells.get(cell)
      if(!value||value.instance!==frame.instance)throw Error('Unproved research Layer cell owner')
      return value
    }
    const walk=(cell:Cell,path:readonly string[],ancestors:readonly string[],inside=false)=>{
      current()
      if(path.length>16||seen.has(cell)||seen.size>=1024)throw Error('Unproved research Layer shell path')
      seen.add(cell)
      const field=info(cell),fieldSlots=[...ancestors,field.slot],descriptor=research.descriptors.get(cell)
      if(descriptor){
        if(inside||descriptor.proof.path.length!==path.length||!descriptor.proof.path.every((key,i)=>key===path[i])||
          field.executions||info(descriptor.target).executions||info(descriptor.operand).executions)throw Error('Unproved research Layer descriptor path')
        if(roster.some(row=>row.site===descriptor.site||row.proof.order===descriptor.proof.order))throw Error('Duplicate research Layer descriptor')
        roster.push(descriptor);cells.push(descriptor.wrapper,descriptor.target)
        descriptors.push({site:descriptor.site,path:[...path],order:descriptor.proof.order,kind:descriptor.proof.kind,fieldSlots,
          wrapper:{...field},target:{...info(descriptor.target)},operand:{...info(descriptor.operand)}})
        const shell=research.shells.get(descriptor.target)
        if(descriptor.proof.kind==='record'){
          if(!shell)throw Error('Unproved research Layer target shell')
          const record=records.get(shell());if(!record)throw Error('Missing research Layer target record')
          for(const [key,child] of Object.entries(record))walk(child,[...path,key],fieldSlots,true)
          return
        }
        if(shell||descriptor.proof.kind!=='body')throw Error('Unproved research Layer body')
        leaf(descriptor.target,path,fieldSlots);return
      }
      const shell=research.shells.get(cell)
      if(shell){
        const record=records.get(shell());if(!record)throw Error('Missing research Layer drawing shell')
        for(const [key,child] of Object.entries(record))walk(child,[...path,key],fieldSlots,inside)
        return
      }
      leaf(cell,path,fieldSlots)
    }
    research.phase='shape'
    if(!fields.drawing||!research.shells.has(fields.drawing))throw Error('Missing research Layer drawing shell')
    walk(fields.drawing,[],[])
    if(!roster.length||roster.length!==research.descriptors.size||owner.reads.length||owner.work.length||owner.dispatches)throw Error('Incomplete research Layer descriptor census')
    // Direct structural refs only in this second research cohort. Record
    // actual public alias cell identities without reading geometry.
    const references:Array<{path:readonly string[];fieldSlots:readonly string[];cell:ResearchCell;producerSite:string;sourceCell:ResearchCell}>=[]
    if(research.mode==='selection'){
      const seenRefs=new Set<Cell>()
      const walkRefs=(cell:Cell,path:readonly string[],ancestry:readonly string[])=>{
        if(path.length>16||seenRefs.has(cell)||seenRefs.size>=1024)throw Error('Unproved selected research refs path')
        seenRefs.add(cell);const field=info(cell),fieldSlots=[...ancestry,field.slot]
        const shell=research.shells.get(cell)
        if(shell){
          const record=records.get(shell());if(!record)throw Error('Missing selected research refs shell')
          for(const [key,child] of Object.entries(record))walkRefs(child,[...path,key],fieldSlots)
        }else if(research.handleCells.has(cell))refHandles.push({path:[...path],fieldSlots,cell})
        else{
          const producer=research.geometry.get(cell)
          if(!producer?.source)throw Error('Unproved selected research refs alias')
          leafCells.push(cell,producer.source);liveRefs.push({path:[...path],cell,source:producer.source})
          references.push({path:[...path],fieldSlots,cell:{...field},producerSite:producer.producerSite,sourceCell:{...info(producer.source)}})
        }
      }
      if(!fields.refs||!research.shells.has(fields.refs))throw Error('Missing selected research refs root')
      walkRefs(fields.refs,[],[])
    }
    const declarations=owner.layerDeclarations.get(frame.instance)??[]
    research.allowedReads=new Set([...declarations,...roster.map(row=>row.operand),...refHandles.map(row=>row.cell)])
    research.phase='handles'
    for(const declaration of declarations){info(declaration);const actual=declaration.read();if(!actual||typeof actual!=='object'||!context.layer(actual))throw Error('Invalid research Layer declaration')}
    const operands:ReturnType<typeof researchDeferredLayerOperand>[]=[]
    for(const row of roster.sort((a,b)=>a.proof.order-b.proof.order)){
      row.underOwner(()=>{
        const handle=row.operand.read()
        if(!handle||typeof handle!=='object'||!context.layer(handle))throw Error('Invalid deferred Layer operand')
        handles.set(row,handle);operands.push(researchDeferredLayerOperand(row.site,handle))
      })
    }
    const referenceHandles=refHandles.map(row=>{
      const handle=row.cell.read()
      if(!handle||typeof handle!=='object'||!context.layer(handle))throw Error('Invalid selected research public Layer handle')
      // Observe the actual handle identity in the same captured owner as its
      // field memo. Reuse the actual previously observed handle object.
      const matches=roster.filter(descriptor=>handles.get(descriptor)===handle)
      const identities=new Set(matches.map(descriptor=>operands.find(operand=>operand.site===descriptor.site)!.id))
      if(identities.size!==1)throw Error('Unproved selected research public Layer identity')
      return {path:row.path,fieldSlots:row.fieldSlots,cell:{...info(row.cell)},id:[...identities][0]!}
    })
    const targetExecutions=[...new Set([...cells,...leafCells])].reduce((count,cell)=>count+info(cell).executions,0)
    const ledger=researchDeferredLayerLedger(),census=evidenceCensus(owner.work,owner.frames,owner.attempts,owner.dispatches,owner.disposals,owner.declaredLayers)
    if(targetExecutions||owner.work.length||owner.dispatches||owner.branches.length||
      ledger.concreteApplications||ledger.publications||ledger.declarations.length!==declarations.length||ledger.concreteOperands.length||operands.length!==roster.length||
      ledger.declarations.some(row=>row.instance!==frame.instance||row.ordinal!==0||row.frames.length!==1||
        row.frames[0]!.instance!==frame.instance||row.frames[0]!.definition!==frame.definition||row.frames[0]!.site!==frame.site||row.frames[0]!.ordinal!==frame.ordinal)||
      operands.some((row,i)=>row.instance!==frame.instance||row.site!==roster[i]!.site)||
      owner.presentations.size)throw Error('Research Layer terminal performed target evaluation')
    research.phase=research.mode==='selection'?'reconciled':'complete';research.allowedReads.clear()
    const receipt={terminal:'research-deferred-layer-intents' as const,id,identity,owner:{...frame},descriptors,leaves,
      declarationCells:declarations.map(cell=>({...info(cell)})),...ledger,operands,counts:census.counts,reads:[...owner.reads],targetExecutions,
      ...(research.mode==='selection'?{references,referenceHandles,registered:[...research.byId.values()].map(cell=>({...research.cells.get(cell)!}))}:{})}
    if(JSON.stringify(receipt).length>MAX_EVIDENCE)throw Error('Research Layer metadata exceeds limit')
    if(research.mode==='selection')research.pending={root,receipt,id,identity,frame,leaves:liveLeaves,refs:liveRefs,descriptors:roster,handles}
    return receipt
  }
  function researchSelectedLayerProjection(root:object,metadata:object,decision:ResearchLayerDecision,id:string,identity:string){
    const owner=current(),research=owner.researchLayer,pending=research?.pending
    if(!research||research.mode!=='selection'||research.phase!=='reconciled'||!pending||pending.root!==root||pending.receipt!==metadata||
      pending.id!==id||pending.identity!==identity||owner.work.length||owner.dispatches||partDrawings.has(root))throw Error('Missing same-generation selected Layer registration')
    const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,i)=>key===b[i])
    const contains=(parent:readonly string[],child:readonly string[])=>parent.length<=child.length&&parent.every((key,i)=>key===child[i])
    const leaf=pending.leaves.find(row=>same(row.path,decision.path)),ref=pending.refs.find(row=>same(row.path,decision.publicPath))
    const descriptor=leaf&&pending.descriptors.find(row=>contains(row.proof.path,leaf.path))
    if(!leaf?.source||ref?.source!==leaf.source||!descriptor||pending.leaves.filter(row=>contains(descriptor.proof.path,row.path)).length!==1)
      throw Error('Unproved selected research Layer target or partial record')
    const info=(cell:Cell)=>research.cells.get(cell)
    const allowed=new Set(decision.cells.map(id=>research.byId.get(id)))
    if(allowed.has(undefined)||allowed.size!==decision.cells.length||decision.cells.length>32||!allowed.has(leaf.cell)||!allowed.has(leaf.source)||
      !allowed.has(descriptor.target)||pending.leaves.some(row=>row!==leaf&&(allowed.has(row.cell)||row.source&&allowed.has(row.source)))||
      decision.sites.length!==3||new Set(decision.sites).size!==3||!decision.handleId)throw Error('Unproved selected research Layer dependency')
    research.allowedReads=new Set([...allowed] as Cell[]);research.allowedSites=new Set(decision.sites)
    delete research.pending;research.phase='selected'
    let value:unknown,target:unknown
    const handle=pending.handles.get(descriptor)
    if(!handle)throw Error('Missing same-generation Layer handle')
    descriptor.underOwner(()=>{
      const resolved=descriptor.target.read()
      if(descriptor.proof.kind==='record'){
        target=materialize(resolved,true,0,descriptor.proof.path)
        value=target
        for(const key of leaf.path.slice(descriptor.proof.path.length)){
          if(!value||typeof value!=='object'||!Object.hasOwn(value,key))throw Error('Missing selected Layer record leaf')
          value=(value as Record<string,unknown>)[key]
        }
      }else{target=resolved;value=resolved}
      if(!target||typeof target!=='object'||!value||typeof value!=='object'||!context.geometry(value)||!context.presentation)
        throw Error('Unproved selected Layer concrete target')
      context.presentation(descriptor.site,descriptor.fn,[target as never,handle as never],descriptor.proof)
    })
    const excludedCells=new Set([...pending.leaves.filter(row=>row!==leaf).flatMap(row=>[row.cell,...(row.source?[row.source]:[])]),
      ...pending.descriptors.filter(row=>row!==descriptor).flatMap(row=>[row.target,row.wrapper])])
    const excludedExecutions=[...excludedCells].reduce((count,cell)=>count+(info(cell)?.executions??0),0)
    if(!value||typeof value!=='object'||!target||typeof target!=='object'||research.allowedSites.size||
      owner.work.length!==decision.sites.length||owner.dispatches!==decision.sites.length||owner.presentations.size||excludedExecutions)
      throw Error('Incomplete selected research Layer work')
    const captured=descriptor.underOwner(()=>researchSelectedLayerApplication(descriptor.site,target as object,value as object))
    const ledger=researchDeferredLayerLedger(),census=evidenceCensus(owner.work,owner.frames,owner.attempts,owner.dispatches,owner.disposals,owner.declaredLayers)
    if(captured.origin.site!==research.geometry.get(leaf.cell)?.producerSite||captured.origin.instance!==pending.frame.instance||
      ledger.concreteApplications!==1||ledger.concreteOperands.length!==1||ledger.concreteOperands[0]!.id!==decision.handleId||ledger.publications)
      throw Error('Unproved selected research Layer concrete application')
    research.phase='complete';research.allowedReads.clear()
    return {value,evidence:{terminal:'research-selected-layer' as const,id,identity,root:pending.frame.instance,path:[...leaf.path],
      ...captured,...census,frames:[...owner.frames],work:[...owner.work],reads:[...owner.reads],branches:[...owner.branches],
      operand:ledger.concreteOperands[0]!,authoredOrder:descriptor.proof.order,excludedExecutions}}
  }
  function materialize(value:unknown,drawing:boolean,depth=0,strictPath?:readonly string[]):unknown{
    const owner=current()
    if(depth>128)throw Error('Selective drawing depth exceeded')
    // Validate the actual selected explicit drawing subtree, not every
    // declared/public data field. This is independent of the authored
    // literal or sequential initialization form.
    if(!value||typeof value!=='object'){
      if(drawing&&strictPath)return nonDrawableSelectedMember(strictPath)
      return value
    }
    if(context.geometry(value)||pairs.has(value)||aggregateRecords.has(value))return value
    // Existing branded Layer publications are certified metadata, not
    // author scalar drawing leaves or synthetic geometry.
    if(context.layer(value))return value
    if(context.group(value))return value
    const array=arrays.get(value)
    if(array){
      if(array.owner!==owner)throw Error('Stale selective array')
      const elements=array.cells
      if(!drawing)return Object.freeze(elements.map(item=>materialize(item.read(),false,depth+1)))
      // A drawn dense literal array is the same closed container model as a
      // named record. Read every displayed member in authored order; reuse
      // its actual projected container on aliases, never the private refs.
      const actual=current().drawingRecords.get(value)
      if(actual)return actual
      const projected=Object.freeze(elements.map((item,index)=>materialize(item.read(),true,depth+1,strictPath&&[...strictPath,String(index)])))
      current().drawingRecords.set(value,projected)
      return projected
    }
    const part=parts.get(value)
    if(part&&drawing){
      if(!partDrawings.has(value)){
        const instance=selectiveFrame(value).instance
        // Layer declarations are visible rows in a drawn Part even when
        // unused. Force only those metadata cells, never cold drawings.
        for(const declaration of current().layerDeclarations.get(instance)??[])declaration.read()
        const root=part.drawing!.read()
        if(!root||typeof root!=='object'||!records.has(root))throw Error('Expected selective Part drawing')
        const projected=materialize(root,true,depth+1,strictPath) as object
        // Presentation properties are forced only for a Part entering an
        // actual drawing. Apply explicit authored order, not deferred read order.
        for(const style of (current().presentations.get(instance)??[]).sort((a,b)=>a.order-b.order))style.apply()
        partDrawings.set(value,context.drawing(projected))
      }
      return value
    }
    const fields=records.get(value)
    if(!fields)throw Error('Unsupported selective record')
    if(drawing){
      const actual=current().drawingRecords.get(value)
      if(actual)return actual
      const projected=Object.fromEntries(Object.keys(fields).map(key=>[key,materialize(field(value,key),true,depth+1,strictPath&&[...strictPath,key])]))
      current().drawingRecords.set(value,projected)
      return projected
    }
    return Object.fromEntries(Object.keys(fields).map(key=>[key,materialize(field(value,key),false,depth+1)]))
  }
  function schedulePresentation(site:string,fn:(...args:never[])=>unknown,target:Cell,properties:Cell,proof:PresentationProof){
    const owner=current(),instance=selectiveInstance()
    if(owner.researchLayer&&owner.researchLayer.mode!=='ordinary')throw Error('Research Layer cannot schedule concrete presentation')
    if(owner.probe)throw Error('Cold probe cannot schedule presentation')
    if(instance==='entry'||!context.presentation)throw Error('Missing selective presentation owner')
    const restore=captureSourceProducer(),invoke=context.capture()
    const rows=owner.presentations.get(instance)??[]
    if(rows.some(row=>row.order===proof.order))throw Error('Duplicate selective presentation application')
    const apply=()=>restore(()=>invoke(()=>{
      if(current()!==owner)throw Error('Stale selective presentation')
      const value=target.read()
      if(!value||typeof value!=='object')throw Error('Missing selective presentation target')
      const actual=records.has(value)?owner.drawingRecords.get(value):value
      if(!actual)throw Error('Selective presentation target is not drawn')
      context.presentation!(site,fn,[actual as never,materialize(properties.read(),false) as never],proof)
    }))
    rows.push({order:proof.order,apply});owner.presentations.set(instance,rows)
    if(!proof.standalone)return target.read()
  }
  // Private, optional Source observation passes are intentionally separate
  // from demand execution. Only values already resolved in this transaction
  // are observed. A Part is traversed through declared refs, never drawing.
  function resolvedBindingLeaves(value:object,visit:(object:object,members:readonly string[])=>void):boolean{
    // The first private observation scope is an actual branded Part. Plain
    // record bindings need their own compiler shape proof before admission.
    if(!parts.has(value)&&!context.pairBindingParts(value)&&!observedRecords.has(value))return false
    if(!state?.observeSource||!sourceRecordingActive())throw Error('Selective binding observation outside current evaluation')
    const seen=new Set<object>()
    let count=0
    const peek=(cell:Cell|undefined)=>{
      if(!cell)return
      const observe=observedCells.get(cell)
      if(!observe)throw Error('Unproven selective binding cell')
      return observe()
    }
    function walk(object:object,members:readonly string[]){
      if(++count>1024||members.length>16||seen.has(object))throw Error('Selective binding observation limit')
      if(context.geometry(object)){
        visit(object,members)
        for(const [name,part] of context.pathParts(object)??[])visit(part,[...members,name])
        return
      }
      const pair=context.pairBindingParts(object)
      if(pair){
        seen.add(object)
        try{for(const [key,member] of pair)walk(member,[...members,key])}finally{seen.delete(object)}
        return
      }
      const part=parts.get(object)
      const refs=part?peek(part.refs)?.value:object
      if(!refs||typeof refs!=='object')return
      const fields=records.get(refs)
      if(!fields||part&&!publicRecords.has(refs))return
      seen.add(object)
      try{
        for(const [key,cell] of Object.entries(fields)){
          const observed=peek(cell)?.value
          if(observed&&typeof observed==='object')walk(observed,[...members,key])
        }
      }finally{seen.delete(object)}
    }
    walk(value,[])
    return true
  }
  function evidenceCensus(work:Work[],frames:SourceFrame[],attempts:number,dispatches:number,disposals:number,declaredLayers:number){
    const {angles,parts:partCount,constructions,layerDeclarations,collectionExtra}=selectiveCensus()
    const counts={parts:partCount,constructions,attempts,dispatches,disposals,...(layerDeclarations?{layerDeclarations}:{}),...(collectionExtra?{collectionExtra}:{})}
    if(layerDeclarations!==declaredLayers||counts.parts!==frames.length||counts.constructions!==work.length||attempts!==work.length
      ||dispatches!==work.reduce((n,row)=>n+row.native.length,0)
      ||disposals!==Number(work.some(row=>row.native.includes('nativePathInit'))))
      throw Error('Incomplete selective construction census')
    return {counts,angles}
  }
  return {
    memo,record,field,resolvedBindingLeaves,researchRecordCell,researchGeometryCell,researchHandleCell,researchLayerField,researchLayerIntents,researchSelectedLayerProjection,
    observeRecord(binding:string,value:object){
      if(!current().observeSource||!records.has(value))throw Error('Invalid selective record binding')
      observedRecords.add(value)
      recordSourceBinding(binding,value)
      return value
    },
    index(value:object,index:number){
      const owner=current()
      if(!Number.isSafeInteger(index)||index<0||index>=256)throw Error('Invalid selective array index')
      const array=arrays.get(value)
      if(array&&array.owner!==owner)throw Error('Stale selective array')
      if(array&&Object.hasOwn(array.cells,index))return array.cells[index]!.read()
      if(aggregateRecords.has(value)&&Array.isArray(value)&&Object.hasOwn(value,index))return value[index]
      throw Error('Unsupported selective array index')
    },
    array(site:string,elements:Cell[]){
      const owner=current(),value=Object.freeze({})
      arrays.set(value,{owner,site,instance:selectiveInstance(),cells:Object.freeze(elements)})
      return value
    },
    arrayLength(value:object,site:string,expected:number){
      const owner=current(),array=arrays.get(value)
      if(!array||array.owner!==owner||array.site!==site||array.instance!==selectiveInstance()||
        !Number.isSafeInteger(expected)||expected<0||expected>256||array.cells.length!==expected)throw Error('Unproven selective array length')
      // No element cell is read: the actual immutable container owns its count.
      return array.cells.length
    },
    begin(observeSource=false,motion?:MotionLiteral,probeTarget?:ColdProbeTarget,researchLayerMode?:'metadata'|'ordinary'|'selection'){
      if(researchLayerMode&&(!observeSource||motion||probeTarget))throw Error('Invalid research Layer mode')
      if(probeTarget&&(!observeSource||motion||!probeTarget.slots.includes(probeTarget.slot)||!probeTarget.producers.includes(probeTarget.site)))throw Error('Invalid cold probe target')
      if(state||!sourceRecordingActive()||motion&&(!observeSource||motion.operands.length<1||motion.operands.length>2||new Set(motion.operands.map(o=>o.role)).size!==motion.operands.length||motion.operands.some(o=>!Number.isFinite(o.original)||!Number.isFinite(o.value))))throw Error('Invalid selective generation')
      state={work:[],reads:[],frames:[],branches:[],observeSource,next:0,consumer:0,budget:100000,remaining:MAX_EVIDENCE,attempts:0,dispatches:0,disposals:0,declaredLayers:0,native:undefined,presentations:new Map(),layerDeclarations:new Map(),drawingRecords:new WeakMap(),pathCenters:new Map(),openPolylineContours:new WeakSet(),groundedOpenPolylines:new WeakSet(),transformedOpenPolylines:new WeakSet(),...(motion?{motion:Object.freeze({site:motion.site,operands:Object.freeze(motion.operands.map(o=>Object.freeze({...o})))})}:{}),motionReads:new Set(),...(probeTarget?{probe:{target:probeTarget,phase:'registration' as const}}:{}),...(researchLayerMode?{researchLayer:{mode:researchLayerMode,phase:'registration' as const,cells:new WeakMap(),byId:new Map(),handleCells:new WeakSet(),allowedSites:new Set(),shells:new WeakMap(),geometry:new WeakMap(),descriptors:new Map(),allowedReads:new Set()}}: {})}
      observeNativeDispatch(op=>{
        // Failure cleanup must still reach WASM after a budget error.
        if(state&&!state.native&&op==='nativePathDispose'&&!state.disposals){
          state.disposals++
          return
        }
        const owner=current()
        if(!owner.native||owner.disposals)throw Error('Unattributed selective native dispatch')
        owner.dispatches++
        owner.native.push(op)
      })
    },
    end(){state=undefined;observeNativeDispatch(undefined)},
    // The private demand capability cannot grant station
    // motion authority. Ordinary recording retains full optional path
    // evidence. A future station-motion lane needs its own explicit proof.
    privateDemandActive(){return state!==undefined},
    // Actual private native producers own this generation's complete
    // contour roster. Ordinary execution has no private capability.
    rememberOpenPolylineContour(path:object){if(state?.observeSource&&sourceRecordingActive())state.openPolylineContours.add(path)},
    hasOpenPolylineContour(path:object){return !!state?.observeSource&&sourceRecordingActive()&&state.openPolylineContours.has(path)},
    privateContourCallAllowed(){return state?.contourCallAllowed===true},
    // Stronger proof applies only to new transform-derived contour authority.
    // The previously supported direct endpoint path keeps its old roster.
    rememberGroundedOpenPolyline(path:object,transformed=false){
      if(state?.observeSource&&sourceRecordingActive()){
        state.groundedOpenPolylines.add(path)
        if(transformed)state.transformedOpenPolylines.add(path)
      }
    },
    hasGroundedOpenPolyline(path:object){return !!state?.observeSource&&sourceRecordingActive()&&state.groundedOpenPolylines.has(path)},
    hasTransformedOpenPolyline(path:object){return !!state?.observeSource&&sourceRecordingActive()&&state.transformedOpenPolylines.has(path)},
    motionLiteral(site:string,role:string,original:number){
      const owner=current(),motion=owner.motion
      const operand=motion?.operands.find(o=>o.role===role)
      if(!motion||motion.site!==site||!operand||!Object.is(operand.original,original)||owner.motionReads.has(role))
        throw Error('Invalid selective motion operand')
      owner.motionReads.add(role)
      return operand.value
    },
    register(result:object,register:()=>object){
      const fields=records.get(result)
      if(!fields)return
      current()
      if(!fields.drawing)throw Error('Missing selective drawing')
      const part=register()
      parts.set(part,fields)
      return part
    },
    project(root:object){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary')throw Error('Research Layer metadata cannot project drawing')
      if(state?.probe)throw Error('Cold probe cannot project drawing')
      if(!parts.has(root))throw Error('Expected selective Part')
      current().root=root
      return materialize(root,true,0,[])
    },
    branch(slot:string,value:unknown,nullish=false){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary')throw Error('Research Layer metadata cannot branch')
      if(state?.probe)throw Error('Cold probe cannot branch')
      const instance=selectiveInstance(),owner=current(slot.length+instance.length+48)
      owner.branches.push({slot,instance,taken:nullish?value==null:!!value,consumer:owner.consumer})
      return value
    },
    part(site:string,fn:(...args:never[])=>unknown,arg:Cell){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary'&&(state.researchLayer.phase!=='registration'||selectiveInstance()!=='entry'||state.frames.length))throw Error('Research Layer metadata cannot evaluate nested Part')
      const probe=state?.probe
      if(probe&&(probe.phase!=='registration'||site!==probe.target.rootSite||selectiveInstance()!=='entry'||current().frames.length))throw Error('Unapproved cold probe Part')
      const value=context.trace(site,fn,[arg as never]) as object
      const frame=selectiveFrame(value)
      if(frame.site!==site||!parts.has(value))throw Error('Unproven selective Part')
      current(frame.site.length+frame.instance.length+48).frames.push(frame)
      return value
    },
    group(fn:(...args:never[])=>unknown,arg:unknown){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary')throw Error('Research Layer metadata cannot declare Group')
      if(state?.probe)throw Error('Cold probe cannot declare Group')
      current()
      const value=fn(materialize(arg,false) as never)
      if(!value||typeof value!=='object'||!context.group(value))throw Error('Invalid selective Group handle')
      return value
    },
    layer(site:string,fn:(...args:never[])=>unknown,name:string){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary'&&state.researchLayer.phase!=='handles')throw Error('Research Layer declaration outside handle phase')
      if(state?.probe)throw Error('Cold probe cannot declare Layer')
      const value=context.trace(site,fn,[name as never])
      if(!value||typeof value!=='object'||!context.layer(value))throw Error('Invalid selective Layer handle')
      current().declaredLayers++
      return value
    },
    declareLayer(cell:Cell){
      const owner=current(),instance=selectiveInstance()
      if(owner.researchLayer&&owner.researchLayer.mode!=='ordinary'&&owner.researchLayer.phase!=='registration')throw Error('Research Layer declaration registration outside Part')
      if(owner.probe)throw Error('Cold probe cannot declare Layer')
      // Executable module declarations are metadata (no native dispatch),
      // and their root rows must be present even if never assigned. Type-
      // only imports are erased by the actual bundler and cannot call here.
      if(instance==='entry'){cell.read();return}
      const rows=owner.layerDeclarations.get(instance)??[]
      rows.push(cell);owner.layerDeclarations.set(instance,rows)
    },
    inLayer(site:string,fn:(...args:never[])=>unknown,target:Cell,properties:Cell,proof:PresentationProof){
      return schedulePresentation(site,fn,target,properties,proof)
    },
    style(site:string,fn:(...args:never[])=>unknown,target:Cell,properties:Cell,proof:PresentationProof){
      return schedulePresentation(site,fn,target,properties,proof)
    },
    call(site:string,fn:(...args:never[])=>unknown,args:unknown[],contourCall?:true){
      if(state?.researchLayer&&state.researchLayer.mode!=='ordinary'&&
        (state.researchLayer.phase!=='selected'||!state.researchLayer.allowedSites.delete(site)||selectiveInstance()!==state.frames[0]?.instance))
        throw Error('Research Layer metadata or unapproved selected construction')
      const probe=state?.probe
      if(probe&&(probe.phase!=='read'||selectiveInstance()!==probe.instance||!probe.target.producers.includes(site)))throw Error('Unapproved cold probe construction')
      const values=args.map(arg=>materialize(arg,false))
      const owner=current(),instance=selectiveInstance(),native:string[]=[]
      const first=selectiveUseCount()
      const authoredTransform=context.transformOperands?.(fn,values)?.map(value=>{
        const origin=selectiveOrigin(value,first)
        if(!origin||origin.projection==='scalar')throw Error('Missing authored transform geometry')
        current(JSON.stringify(origin).length)
        return origin
      })
      owner.attempts++
      owner.native=native
      if(contourCall===true)owner.contourCallAllowed=true
      try{
        const value=context.trace(site,fn,values as never[])
        const objects=value&&typeof value==='object'?context.pair(value,fn):undefined
        const members=objects?.map(object=>{
          const member=selectiveOrigin(object,first)
          if(!member||member.splitId===undefined)throw Error('Missing selective member')
          current(JSON.stringify(member).length)
          return member
        })
        if(members)pairs.add(value as object)
        const origin=members?members[0]:selectiveOrigin(value,first)
        if(!origin||origin.site!==site||origin.instance!==instance||!native.length)throw Error('Missing selective construction evidence')
        current(origin.frames.reduce((n,f)=>n+f.site.length+f.instance.length+48,2*(site.length+instance.length)+96))
        if(value&&typeof value==='object'){
          const center=context.pathParts(value)?.find(([role])=>role==='center')?.[1]
          if(center){
            const key=JSON.stringify([instance,site])
            current(key.length)
            owner.pathCenters.set(key,center)
          }
        }
        const operands=selectiveOperands(first)
        current(operands.reduce((n,key)=>n+key.length,0))
        // A scalar result has no geometry object identity. Retain the actual
        // synchronous return once, at its already allocated invocation.
        // Read only materialized selectors; no second native evaluation.
        const scalarResult=owner.observeSource&&origin.projection==='scalar'?finite(value,'selective scalar result'):undefined
        const scalarSelectors=scalarResult===undefined?undefined:context.scalarSelectors?.(fn,values)
        if(scalarResult!==undefined)current(32+(scalarSelectors?48:0))
        const constructionInputs=owner.observeSource?context.constructionInputs?.(fn,values):undefined
        const extractionStations=owner.observeSource?context.extractionStations?.(fn,value):undefined
        if(extractionStations)current(96)
        const reversePolylineSeam=owner.observeSource?context.reversePolylineSeam?.(fn,values,value):undefined
        if(reversePolylineSeam)current(112)
        const endpointPolylineContours=owner.observeSource?context.endpointPolylineContours?.(fn,value):undefined
        if(endpointPolylineContours)current(endpointPolylineContours.reduce((n,row)=>n+96+(row.source.length+row.result.length)*64,0))
        const transformPolylineTerminal=owner.observeSource?context.transformPolylineTerminal?.(fn,value):undefined
        if(transformPolylineTerminal)current(80)
        if(constructionInputs)current(constructionInputs.numbers.reduce((n,row)=>n+row.role.length+32,0)+(constructionInputs.choices?.reduce((n,row)=>n+row.role.length+(typeof row.value==='string'?row.value.length:5)+32,0)??0))
        owner.work.push({site,instance,native,operands,origin,...(endpointPolylineContours?{endpointPolylineContours}:{}),...(transformPolylineTerminal?{transformPolylineTerminal}:{}),...(reversePolylineSeam?{reversePolylineSeam}:{}),...(extractionStations?{extractionStations}:{}),...(constructionInputs?{constructionNumbers:constructionInputs.numbers,...(constructionInputs.choices?{constructionChoices:constructionInputs.choices}:{})}:{}),...(scalarResult===undefined?{}:{scalarResult}),...(scalarSelectors?{scalarSelectors}:{}),...(members?{members}:{}),...(authoredTransform?{authoredTransform}:{}),inputCount:operands.length,consumer:owner.consumer})
        return value
      }finally{owner.native=undefined;delete owner.contourCallAllowed}
    },
    aggregateCall(site:string,fn:(...args:never[])=>unknown,args:unknown[],proof:readonly AggregateSourceLeaf[]){
      if(state?.probe)throw Error('Cold probe cannot aggregate')
      const values=args.map(arg=>materialize(arg,false))
      const owner=current(),instance=selectiveInstance(),native:string[]=[]
      const first=selectiveUseCount(),operands=context.transformOperands?.(fn,values)
      if(!operands||!proof.length||proof.length>256)throw Error('Invalid selective aggregate operands')
      // Observe actual data leaves without invoking author getters or forcing
      // any additional cell. The compiler's closed path roster is checked
      // against the materialized source and again against the actual result.
      function leaves(value:unknown,containers?:object[]){
        const rows:{path:string[];value:object}[]=[],active=new Set<object>()
        function walk(item:unknown,path:string[]){
          current()
          if(!item||typeof item!=='object'||path.length>32||rows.length>=256)throw Error('Invalid aggregate geometry leaf')
          if(context.geometry(item)){rows.push({path,value:item});return}
          if(active.has(item))throw Error('Cyclic aggregate geometry')
          const array=Array.isArray(item),proto=Object.getPrototypeOf(item)
          if(proto!==(array?Array.prototype:Object.prototype))throw Error('Invalid aggregate container')
          const keys=Reflect.ownKeys(item),names=array?Array.from({length:item.length},(_,i)=>String(i)):keys
          if(!names.length||names.length>256||array&&keys.length!==names.length+1)throw Error('Invalid aggregate container members')
          active.add(item)
          containers?.push(item)
          for(const name of names){
            if(typeof name!=='string')throw Error('Invalid aggregate field')
            const slot=Object.getOwnPropertyDescriptor(item,name)
            if(!slot?.enumerable||!('value' in slot))throw Error('Invalid aggregate accessor or hole')
            walk(slot.value,[...path,name])
          }
          active.delete(item)
        }
        walk(value,[])
        return rows
      }
      const source=leaves(operands[0])
      if(source.length!==proof.length)throw Error('Incomplete authored aggregate roster')
      function origin(value:unknown){
        const result=selectiveOrigin(value,first)
        if(!result||result.projection==='scalar')throw Error('Missing aggregate geometry evidence')
        current(JSON.stringify(result).length)
        return result
      }
      const authored=source.map((row,i)=>{
        const expected=proof[i]!,actual=origin(row.value),kind=context.pathParts(row.value)?'path':'point'
        // A retained center's canonical object can itself be a previously
        // constructed collection or pair member. Admit only that exact
        // prior center; other direct leaves retain the original restrictions.
        const matches=expected.projection==='center'
          ?owner.pathCenters.get(JSON.stringify([instance,expected.site]))===row.value
          :actual.site===expected.site&&actual.instance===instance&&actual.projection===expected.projection&&actual.member===undefined&&actual.splitId===undefined
        if(JSON.stringify(row.path)!==JSON.stringify(expected.path)||kind!==expected.kind||!matches)throw Error('Wrong authored aggregate leaf identity')
        return actual
      })
      const options=operands.slice(1).map(origin)
      owner.attempts++
      owner.native=native
      try{
        const result=context.trace(site,fn,values as never[])
        const containers:object[]=[]
        const output=leaves(result,containers)
        if(output.length!==source.length)throw Error('Incomplete transformed aggregate roster')
        const selected=new Map<object,object>(),reverse=new Map<object,object>()
        const rows=source.map((row,i)=>{
          const next=output[i]!
          if(JSON.stringify(row.path)!==JSON.stringify(next.path)||selected.has(row.value)&&selected.get(row.value)!==next.value||reverse.has(next.value)&&reverse.get(next.value)!==row.value)throw Error('Wrong transformed aggregate alias')
          selected.set(row.value,next.value);reverse.set(next.value,row.value)
          return {path:row.path,source:authored[i]!,output:origin(next.value)}
        })
        const projections=new Set<object>()
        for(const [original,copy] of selected){
          const path=context.pathParts(original)
          if(!path)continue
          const transformed=context.pathParts(copy)
          if(!transformed||transformed.length!==path.length)throw Error('Wrong transformed aggregate path kind')
          for(const [role,point] of path){
            if(!selected.has(point))continue
            if(projections.has(point)||selected.get(point)!==transformed.find(row=>row[0]===role)?.[1])throw Error('Wrong aggregate projection owner')
            projections.add(point)
          }
        }
        const members=[...selected].filter(([input])=>!projections.has(input)).map(([input,output],member)=>{
          const a=origin(input),b=origin(output)
          if(b.site!==site||b.instance!==instance||b.member!==member||b.projection!=='result')throw Error('Missing ordered aggregate member receipt')
          return {source:a,output:b}
        })
        if(!members.length||!native.length)throw Error('Missing aggregate native work')
        const root=members[0]!.output,keys=selectiveOperands(first)
        const constructionInputs=owner.observeSource?context.constructionInputs?.(fn,values):undefined
        const terminals=owner.observeSource?[...selected].filter(([input])=>!projections.has(input)).flatMap(([,output],member)=>{
          const terminal=context.transformPolylineTerminal?.(fn,output)
          return terminal?[{member,terminal}]:[]
        }):undefined
        if(terminals)current(terminals.length*96)
        if(constructionInputs)current(constructionInputs.numbers.reduce((n,row)=>n+row.role.length+32,0)+(constructionInputs.choices?.reduce((n,row)=>n+row.role.length+(typeof row.value==='string'?row.value.length:5)+32,0)??0))
        current(keys.reduce((n,key)=>n+key.length,0)+JSON.stringify(rows).length)
        owner.work.push({site,instance,native,operands:keys,origin:root,aggregate:{leaves:rows,members,options},...(terminals?{aggregatePolylineTerminals:terminals}:{}),...(constructionInputs?{constructionNumbers:constructionInputs.numbers,...(constructionInputs.choices?{constructionChoices:constructionInputs.choices}:{})}:{}),inputCount:keys.length,consumer:owner.consumer})
        for(const container of containers)aggregateRecords.add(container)
        return result
      }finally{owner.native=undefined}
    },
    readColdTarget(root:object){
      const owner=current(),probe=owner.probe
      if(!probe||probe.phase!=='registration'||!parts.has(root)||partDrawings.has(root)||owner.frames.length!==1||
        owner.frames[0]!.site!==probe.target.rootSite||owner.frames[0]!.instance!==probe.instance||selectiveFrame(root).instance!==probe.instance||
        !probe.cell||owner.work.length||owner.reads.length||owner.branches.length||owner.dispatches||owner.declaredLayers)throw Error('Invalid cold probe registration')
      owner.root=root;probe.phase='read'
      const result=probe.cell.read()
      if(!result||typeof result!=='object'||!context.geometry(result)||context.pathParts(result))throw Error('Invalid cold probe geometry')
      probe.phase='complete'
      return result
    },
    coldReceipt(id:string,identity:string,capture:Pick<ColdProbeReceipt,'computed'|'inspections'|'inputs'>):ColdProbeReceipt{
      const {computed,inputs,inspections}=capture
      const {root,work,reads,frames,branches,attempts,dispatches,disposals,declaredLayers,probe}=current()
      if(!id||!identity||!root||partDrawings.has(root)||!probe||probe.phase!=='complete'||frames.length!==1||branches.length||
        declaredLayers||disposals||computed.origin.site!==probe.target.site||computed.instance!==probe.instance||
        reads.filter(row=>row.consumer===0).length!==1||reads[0]?.slot!==probe.target.slot||
        new Set(work.map(row=>row.site)).size!==work.length||work.length!==probe.target.producers.length||work.some(row=>!probe.target.producers.includes(row.site)))throw Error('Invalid cold probe terminal')
      const {counts,angles}=evidenceCensus(work,frames,attempts,dispatches,disposals,declaredLayers)
      if(counts.collectionExtra||angles.length)throw Error('Invalid cold probe census')
      return {terminal:'cold-computed-point',id,identity,target:probe.target.site,root:selectiveFrame(root).instance,counts,angles,frames,work,reads,branches,computed,inputs,inspections}
    },
    receipt(id:string,identity:string,outputs:readonly SourceOutput[],inputs:readonly SourceUse[],pairPaths:readonly string[],returned?:unknown,sourceObservation?:DemandSourceObservation,rangeOnly=false):DemandReceipt{
      const {root,work,reads,frames,branches,attempts,dispatches,disposals,declaredLayers}=current()
      if(state?.probe||!root||!id||!partDrawings.has(root)||state?.motion&&state.motionReads.size!==state.motion.operands.length)throw Error('Missing selective root or motion operand')
      const {counts,angles}=evidenceCensus(work,frames,attempts,dispatches,disposals,declaredLayers)
      // Independently observe the actual drawn leaves, before trusting the
      // ordinary serializer output roster. Automatically emitted endpoints
      // are checked separately by the host against their path owner.
      const emitted:EmittedPart[]=[],aggregateOutputs:{path:readonly string[];output:SourceOccurrence}[]=[]
      const aggregateCalls=new Set(work.filter(row=>row.aggregate).map(row=>JSON.stringify([row.instance,row.site])))
      function collect(value:unknown,path:readonly string[],depth=0){
        current()
        if(depth>128||emitted.length>10000)throw Error('Selective presentation limit')
        if(!value||typeof value!=='object'||context.layer(value)||pairs.has(value))return
        if(context.geometry(value)){
          const output=selectiveOrigin(value,0)
          if(output&&output.projection!=='scalar'&&aggregateCalls.has(JSON.stringify([output.instance,output.site]))){
            current(JSON.stringify([path,output]).length)
            aggregateOutputs.push({path,output})
          }
          return
        }
        if(parts.has(value)){
          const frame=selectiveFrame(value),drawing=partDrawings.get(value)
          if(!drawing)throw Error('Missing emitted selective Part')
          emitted.push({path,frame})
          value=drawing
        }
        for(const [key,item] of Object.entries(value as object))collect(item,[...path,key],depth+1)
      }
      if(returned!==undefined||aggregateCalls.size)collect(root,[])
      const receipt={id,identity,counts,angles,root:selectiveFrame(root).instance,frames,work,reads,branches,outputs,inputs,pairPaths,...(aggregateCalls.size?{aggregateOutputs}:{}),...(returned!==undefined?(rangeOnly?{partRanges:{returned,parts:emitted}}:{presentation:{returned,parts:emitted}}):{}),...(sourceObservation?{sourceObservation}:{})}
      return receipt
    },
  }
}

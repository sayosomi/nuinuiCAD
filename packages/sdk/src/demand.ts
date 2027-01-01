import { finite, observeNativeDispatch } from './binding.ts'
import { captureSourceProducer, partDrawings, selectiveCensus, selectiveFrame, selectiveInstance, selectiveOperands, selectiveOrigin, selectiveUseCount, sourceRecordingActive } from './part-reuse.ts'
import type { SourceOccurrence, SourceInvocation, SourceFrame, SourceOutput, SourceUse, SpreadAngleInvocation } from './part-reuse.ts'

const MAX_EVIDENCE=2*1024*1024
type Cell = {read:()=>unknown}
type Fields = Record<string,Cell>
type Work = {site:string;instance:string;native:string[];operands:string[];origin:SourceInvocation;members?:SourceOccurrence[];authoredTransform?:SourceOccurrence[];inputCount:number;consumer:number}
type PresentationProof={path:readonly string[];kind:'body'|'part'|'record';order:number;standalone:boolean}
type PendingPresentation={order:number;apply:()=>void}
type EmittedPart={path:readonly string[];frame:SourceFrame}
type Branch = {slot:string;instance:string;taken:boolean;consumer:number}
export type DemandReceipt = {
  counts:{constructions:number;parts:number;attempts:number;dispatches:number;disposals:number;layerDeclarations?:number}
  angles:readonly SpreadAngleInvocation[]
  id:string;identity:string;root:string
  frames:SourceFrame[];work:Work[];reads:Read[];branches:Branch[]
  presentation?:{returned:unknown;parts:readonly EmittedPart[]}
  pairPaths:readonly string[]
  outputs:readonly SourceOutput[];inputs:readonly SourceUse[]
}
type Read = {slot:string;instance:string;consumer:number;cell:number}

// The compiler supplies closures, never source text. Only this module can
// brand a record or a deferred Part. No author property access during
// binding inspection or serialization can initiate a demand.
export function createDemand(context:{
  capture:()=> <T>(read:()=>T)=>T
  pair:(value:object,fn:(...args:never[])=>unknown)=>object[]|undefined
  presentation?:(site:string,fn:(...args:never[])=>unknown,args:never[],proof:PresentationProof)=>unknown
  geometry:(value:object)=>boolean
  layer:(value:object)=>boolean
  transformOperands?:(fn:(...args:never[])=>unknown,values:unknown[])=>unknown[]|undefined
  drawing:(value:object)=>object
  trace:(site:string,fn:(...args:never[])=>unknown,args:never[])=>unknown
}){
  const pairs=new WeakSet<object>()
  const arrays=new WeakMap<object,readonly Cell[]>()
  const records=new WeakMap<object,Fields>()
  const parts=new WeakMap<object,Fields>()
  const publicRecords=new WeakSet<object>()
  let state:{
    work:Work[];reads:Read[];frames:SourceFrame[];branches:Branch[]
    next:number;consumer:number;budget:number;remaining:number;root?:object;declaredLayers:number
    attempts:number;dispatches:number;disposals:number;native:string[]|undefined
    presentations:Map<string,PendingPresentation[]>;layerDeclarations:Map<string,Cell[]>;drawingRecords:WeakMap<object,object>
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
    return {read(){
      if(current(slot.length+instance.length+48)!==owner)throw Error('Stale selective value')
      const consumer=owner.consumer
      owner.reads.push({slot,instance,consumer,cell})
      if(status==='done')return value
      if(status!=='new')throw Error('Cyclic or failed selective value')
      status='active'
      owner.consumer=cell
      try{
        value=producer(()=>invoke(compute))
        status='done'
        return value
      }catch(error){status='failed';throw error}
      finally{owner.consumer=consumer}
    }}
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
        else if(!item||typeof item!=='object'||!context.geometry(item)&&!pairs.has(item))finite(item,'Part ref')
      }
      return item
    }
    if((pairs.has(value)||context.geometry(value))&&Object.hasOwn(value,key))return Reflect.get(value,key)
    throw Error('Unsupported selective member: '+key)
  }
  function materialize(value:unknown,drawing:boolean,depth=0):unknown{
    current()
    if(depth>128)throw Error('Selective drawing depth exceeded')
    if(!value||typeof value!=='object'||context.geometry(value)||pairs.has(value))return value
    if(context.layer(value))return value
    const elements=arrays.get(value)
    if(elements&&!drawing)return Object.freeze(elements.map(item=>materialize(item.read(),false,depth+1)))
    const part=parts.get(value)
    if(part&&drawing){
      if(!partDrawings.has(value)){
        const instance=selectiveFrame(value).instance
        // Layer declarations are visible rows in a drawn Part even when
        // unused. Force only those metadata cells, never cold drawings.
        for(const declaration of current().layerDeclarations.get(instance)??[])declaration.read()
        const root=part.drawing!.read()
        if(!root||typeof root!=='object'||!records.has(root))throw Error('Expected selective Part drawing')
        const projected=materialize(root,true,depth+1) as object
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
      const projected=Object.fromEntries(Object.keys(fields).map(key=>[key,materialize(field(value,key),true,depth+1)]))
      current().drawingRecords.set(value,projected)
      return projected
    }
    return Object.fromEntries(Object.keys(fields).map(key=>[key,materialize(field(value,key),false,depth+1)]))
  }
  function schedulePresentation(site:string,fn:(...args:never[])=>unknown,target:Cell,properties:Cell,proof:PresentationProof){
    const owner=current(),instance=selectiveInstance()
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
  return {
    memo,record,field,
    array(elements:Cell[]){
      const value=Object.freeze({})
      arrays.set(value,Object.freeze(elements))
      return value
    },
    begin(){
      if(state||!sourceRecordingActive())throw Error('Invalid selective generation')
      state={work:[],reads:[],frames:[],branches:[],next:0,consumer:0,budget:100000,remaining:MAX_EVIDENCE,attempts:0,dispatches:0,disposals:0,declaredLayers:0,native:undefined,presentations:new Map(),layerDeclarations:new Map(),drawingRecords:new WeakMap()}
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
      if(!parts.has(root))throw Error('Expected selective Part')
      current().root=root
      return materialize(root,true)
    },
    branch(slot:string,value:unknown,nullish=false){
      const instance=selectiveInstance(),owner=current(slot.length+instance.length+48)
      owner.branches.push({slot,instance,taken:nullish?value==null:!!value,consumer:owner.consumer})
      return value
    },
    part(site:string,fn:(...args:never[])=>unknown,arg:Cell){
      const value=context.trace(site,fn,[arg as never]) as object
      const frame=selectiveFrame(value)
      if(frame.site!==site||!parts.has(value))throw Error('Unproven selective Part')
      current(frame.site.length+frame.instance.length+48).frames.push(frame)
      return value
    },
    layer(site:string,fn:(...args:never[])=>unknown,name:string){
      const value=context.trace(site,fn,[name as never])
      if(!value||typeof value!=='object'||!context.layer(value))throw Error('Invalid selective Layer handle')
      current().declaredLayers++
      return value
    },
    declareLayer(cell:Cell){
      const owner=current(),instance=selectiveInstance()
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
    call(site:string,fn:(...args:never[])=>unknown,args:unknown[]){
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
        const operands=selectiveOperands(first)
        current(operands.reduce((n,key)=>n+key.length,0))
        owner.work.push({site,instance,native,operands,origin,...(members?{members}:{}),...(authoredTransform?{authoredTransform}:{}),inputCount:operands.length,consumer:owner.consumer})
        return value
      }finally{owner.native=undefined}
    },
    receipt(id:string,identity:string,outputs:readonly SourceOutput[],inputs:readonly SourceUse[],pairPaths:readonly string[],returned?:unknown):DemandReceipt{
      const {root,work,reads,frames,branches,attempts,dispatches,disposals,declaredLayers}=current()
      if(!root||!id||!partDrawings.has(root))throw Error('Missing selective root')
      const {angles,parts:partCount,constructions,layerDeclarations}=selectiveCensus()
      const counts={parts:partCount,constructions,attempts,dispatches,disposals,...(layerDeclarations?{layerDeclarations}:{})}
      if(layerDeclarations!==declaredLayers||counts.parts!==frames.length||counts.constructions!==work.length||attempts!==work.length
        ||dispatches!==work.reduce((n,row)=>n+row.native.length,0)
        ||disposals!==Number(work.some(row=>row.native.includes('nativePathInit'))))
        throw Error('Incomplete selective construction census')
      const emitted:EmittedPart[]=[]
      function collect(value:unknown,path:readonly string[],depth=0){
        current()
        if(depth>128||emitted.length>10000)throw Error('Selective presentation limit')
        if(!value||typeof value!=='object'||context.geometry(value)||context.layer(value)||pairs.has(value))return
        if(parts.has(value)){
          const frame=selectiveFrame(value),drawing=partDrawings.get(value)
          if(!drawing)throw Error('Missing emitted selective Part')
          emitted.push({path,frame})
          value=drawing
        }
        for(const [key,item] of Object.entries(value as object))collect(item,[...path,key],depth+1)
      }
      if(returned!==undefined)collect(root,[])
      const receipt={id,identity,counts,angles,root:selectiveFrame(root).instance,frames,work,reads,branches,outputs,inputs,pairPaths,...(returned!==undefined?{presentation:{returned,parts:emitted}}:{})}
      if(JSON.stringify(receipt).length>MAX_EVIDENCE)throw Error('Selective evidence exceeds limit')
      return receipt
    },
  }
}

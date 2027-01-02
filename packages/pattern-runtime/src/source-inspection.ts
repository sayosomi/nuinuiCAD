import { validStationPath } from './station-drag.ts'
import { completeTransformRosters } from './transform-invocation.ts'
import { matchesPairObject } from './split-invocation.ts'
import { completeOffsetRosters, validOffsetInspection } from './offset-invocation.ts'
import { isTransform, validResultKind, isEndpointChoice, isEndpointOperation, sourceProducesPath, sourceReferenceKind, sourceMatchesPathKind, validInvocationProjection, scalarMeasurementOperands, scalarInspectionChoices, isPairProjection, isResultProjection, resultProjection, operandProjection, hasDynamicPathKind } from './source-operation.ts'
import type { InspectionValue, SourceInspection, SpreadAngleInvocation, SourceOccurrence, SourceInvocation, BindingInspection } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'
import { completeScalarRosters } from './scalar-invocation.ts'

const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const only=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).every(key=>keys.includes(key))
const point=(value:unknown)=>record(value)&&only(value,['x','y'])&&finite(value.x)&&finite(value.y)
export function validInspectionValue(value:unknown):value is InspectionValue{
  if(!record(value))return false
  if(value.kind==='number')return only(value,['kind','value'])&&finite(value.value)
  if(value.kind==='boolean')return only(value,['kind','value'])&&typeof value.value==='boolean'
  if(value.kind==='choice')return only(value,['kind','value'])&&(value.value==='clockwise'||value.value==='counterclockwise'||value.value==='start'||value.value==='end'||value.value==='external'||value.value==='internal'||value.value==='left'||value.value==='right'||value.value==='convex'||value.value==='concave')
  if(value.kind==='point')return only(value,['kind','point'])&&point(value.point)
  if(value.kind!=='path'||!point(value.start)||!point(value.end)||!finite(value.length)||value.length<0
    ||value.startAngleDeg!==undefined&&!finite(value.startAngleDeg)||value.endAngleDeg!==undefined&&!finite(value.endAngleDeg))return false
  const base=['kind','pathKind','start','end','length','startAngleDeg','endAngleDeg']
  if(value.pathKind==='segment'||value.pathKind==='bezier'||value.pathKind==='polyline'||value.pathKind==='joinedPath'||value.pathKind==='offsetLine')return only(value,base)
  return value.pathKind==='arc'&&only(value,[...base,'center','radius','sweepAngleDeg','direction','startRadiusAngleDeg','endRadiusAngleDeg'])
    &&point(value.center)&&finite(value.radius)&&value.radius>0&&finite(value.sweepAngleDeg)&&Math.abs(value.sweepAngleDeg)<=360
    &&(value.direction==='clockwise'||value.direction==='counterclockwise')
    &&!(value.sweepAngleDeg>0&&value.direction!=='counterclockwise'||value.sweepAngleDeg<0&&value.direction!=='clockwise')
    &&(value.startRadiusAngleDeg===undefined||finite(value.startRadiusAngleDeg))&&(value.endRadiusAngleDeg===undefined||finite(value.endRadiusAngleDeg))
}

const boundedText=(value:unknown):value is string=>typeof value==='string'&&value.length<=16384
const ordinal=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
function validFrames(value:unknown):value is SourceOccurrence['frames']{
  return Array.isArray(value)&&value.length<=128&&Array.from(value).every(frame=>record(frame)&&only(frame,['site','instance','definition','ordinal'])
    &&boundedText(frame.site)&&boundedText(frame.instance)&&ordinal(frame.definition)&&ordinal(frame.ordinal))
}
export function validTarget(value:unknown,scalarAllowed=false):value is SourceInvocation{
  return record(value)&&only(value,['site','instance','ordinal','projection','frames','pathKind','splitId','resultKind','member'])&&(value.member===undefined||ordinal(value.member))&&(value.resultKind===undefined||value.resultKind==='point'&&value.projection==='result'&&value.pathKind===undefined)&&(value.pathKind===undefined||sourceMatchesPathKind('reverse',value.pathKind))&&boundedText(value.site)&&boundedText(value.instance)
    &&ordinal(value.ordinal)&&(value.projection==='result'||value.projection==='start'||value.projection==='end'||value.projection==='center'||isPairProjection(value.projection)||scalarAllowed&&value.projection==='scalar'&&value.pathKind===undefined)&&validFrames(value.frames)&&(isPairProjection(value.projection)?ordinal(value.splitId):value.splitId===undefined)
}
type AdmittedKind=(origin:SourceOccurrence)=>'point'|'path'|undefined
function validObservedOrigin(value:unknown,admittedKind?:AdmittedKind):value is SourceOccurrence{
  if(validTarget(value))return true
  if(!admittedKind||!record(value)||value.projection!=='center'||value.pathKind!=='arc'||!ordinal(value.splitId)||!ordinal(value.member))return false
  const base={...value};delete base.splitId;delete base.member
  return validTarget(base)&&admittedKind(value as SourceOccurrence)==='point'
}
export function validSpreadAngleCensus(values:unknown):values is readonly SpreadAngleInvocation[]{
  if(!Array.isArray(values)||values.length>10000)return false
  let chars=0
  const next=new Map<string,number>()
  for(const item of values){
    if(!record(item)||!only(item,['target','length','spread','result']))return false
    const {target,length,spread,result}=item
    if(!validTarget(target,true)||target.projection!=='scalar'||Object.keys(target).length!==5
      ||!finite(length)||length<=0||!finite(spread)||spread<0||spread/length>2||!finite(result)||result<0||result>180)return false
    chars+=target.site.length+target.instance.length+target.frames.reduce((n,f)=>n+f.site.length+f.instance.length+96,0)+256
    if(chars>2*1024*1024)return false
    let parent='entry'
    for(const frame of target.frames){
      const component=frame.definition+':'+frame.site
      if(frame.instance!==parent+'/'+component.length+':'+component+'#'+frame.ordinal)return false
      parent=frame.instance
    }
    if(target.instance!==parent)return false
    const lane=JSON.stringify([target.site,target.instance])
    if(target.ordinal!==(next.get(lane)??0))return false
    next.set(lane,target.ordinal+1)
  }
  return true
}
export function validOffsetInvocationCensus(values:unknown,endpoint=false):values is readonly SourceOccurrence[]{
  if(!Array.isArray(values)||values.length>10000)return false
  let chars=0
  const keys=new Set<string>()
  return Array.from(values).every(o=>{
    if(!validTarget(o)||o.resultKind!==undefined||(endpoint?!sourceMatchesPathKind('edge',o.pathKind)||o.projection!=='first'&&o.projection!=='result':o.projection!=='result'||o.pathKind!==undefined))return false
    chars+=o.site.length+o.instance.length+o.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)+128
    const key=JSON.stringify([o.site,o.instance,o.ordinal,o.frames,o.projection])
    if(keys.has(key))return false
    keys.add(key)
    return chars<=2*1024*1024
  })
}
export function validSourceInspections(values:unknown,admittedKind?:AdmittedKind):values is readonly SourceInspection[]{
  if(!Array.isArray(values)||values.length>10000)return false
  let chars=0,stationChars=0
  const tangent={paths:new Set<object>(),chars:0},curveSide={paths:new Set<object>(),chars:0}
  const paths=new Set<object>()
  return Array.from(values).every((item:unknown)=>{
    if(!record(item)||!only(item,['target','role','value','curveSideInputs','tangentMotion','onLineSource','onLinePath','emptyOrdinals','splitEndpoints','endpointSources','offsetSources','betweenSources','polarLineSources'])||!boundedText(item.role)||!validTarget(item.target,true)||(!isResultProjection(item.target.projection)&&item.target.projection!=='scalar')||!validInspectionValue(item.value))return false
    const target=item.target
    if(item.tangentMotion!==undefined||item.curveSideInputs!==undefined){
      const side=item.curveSideInputs!==undefined
      if(side&&item.tangentMotion!==undefined)return false
      const m=side?item.curveSideInputs:item.tangentMotion,budget=side?curveSide:tangent
      if(item.role!=='result'||target.projection!=='result'||!record(m)||!only(m,side?['geometry','line','base']:['geometry','line','base','tangentAngleDeg'])
        ||!validObservedOrigin(m.line,admittedKind)||!validObservedOrigin(m.base,admittedKind)||!side&&!finite(m.tangentAngleDeg)||!record(m.geometry))return false
      for(const o of [m.line,m.base])budget.chars+=o.site.length+o.instance.length+128+o.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)
      if(!budget.paths.has(m.geometry)){
        if(!validStationPath(m.geometry))return false
        budget.paths.add(m.geometry)
        budget.chars+=JSON.stringify(m.geometry,(_,v)=>Object.is(v,-0)?'-0':v).length
      }
    }
    if(item.onLinePath!==undefined||item.onLineSource!==undefined){
      if(item.role!=='result'||!validObservedOrigin(item.onLineSource,admittedKind)||!record(item.onLinePath))return false
      const o=item.onLineSource
      stationChars+=o.site.length+o.instance.length+128+o.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)
      if(!paths.has(item.onLinePath)){
        if(!validStationPath(item.onLinePath))return false
        paths.add(item.onLinePath)
        stationChars+=JSON.stringify(item.onLinePath,(_,v)=>Object.is(v,-0)?'-0':v).length
      }
    }
    if(item.emptyOrdinals!==undefined){
      if(item.role!=='source'||target.member!==undefined&&target.member!==0||!Array.isArray(item.emptyOrdinals)||item.emptyOrdinals.length>10000||!item.emptyOrdinals.every(ordinal))return false
      chars+=item.emptyOrdinals.length*8
    }
    if(item.splitEndpoints!==undefined&&(!record(item.splitEndpoints)||!only(item.splitEndpoints,['start','end','center'])||(target.projection==='arc'?!ordinal(item.splitEndpoints.center):'center' in item.splitEndpoints)||!ordinal(item.splitEndpoints.start)||!ordinal(item.splitEndpoints.end)))return false
    if((item.splitEndpoints!==undefined)!==(isPairProjection(target.projection)&&target.projection!=='intersection'&&item.role==='result'))return false
    if(item.offsetSources!==undefined){
      if(item.role!=='result'||target.projection!=='result'||!Array.isArray(item.offsetSources)||!item.offsetSources.length||item.offsetSources.length>10000)return false
      for(const origin of item.offsetSources){
        if(origin===null){chars+=4;continue}
        if(!validObservedOrigin(origin,admittedKind)||!isResultProjection(origin.projection))return false
        chars+=origin.site.length+origin.instance.length+128+origin.frames.reduce((n,frame)=>n+frame.site.length+frame.instance.length,0)
      }
    }
    if(item.endpointSources!==undefined){
      if(item.role!=='result'||!Array.isArray(item.endpointSources)||item.endpointSources.length!==(target.projection==='result'?2:1))return false
      for(const origin of item.endpointSources){
        if(origin===null)continue
        if(!validObservedOrigin(origin,admittedKind))return false
        chars+=origin.site.length+origin.instance.length+128+origin.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)
      }
    }
    const fixedSources=item.betweenSources!==undefined?item.betweenSources:item.polarLineSources
    if(fixedSources!==undefined){
      if(item.offsetSources!==undefined||item.betweenSources!==undefined&&item.polarLineSources!==undefined||item.role!=='result'||target.projection!=='result'||!Array.isArray(fixedSources)||fixedSources.length!==(item.betweenSources!==undefined?2:1))return false
      for(const origin of fixedSources){
        if(origin===null){chars+=4;continue}
        if(!validObservedOrigin(origin,admittedKind))return false
        chars+=origin.site.length+origin.instance.length+128+origin.frames.reduce((n,frame)=>n+frame.site.length+frame.instance.length,0)
      }
    }
    chars+=target.site.length+target.instance.length+item.role.length+128+target.frames.reduce((n,frame)=>n+frame.site.length+frame.instance.length,0)
    return chars<=2*1024*1024&&curveSide.chars<=2*1024*1024&&tangent.chars<=2*1024*1024&&stationChars<=2*1024*1024
  })
}

function choiceDomain(operation:string,role:string):readonly string[]|undefined{
  if(isEndpointChoice(operation,role))return ['start','end']
  if(scalarInspectionChoices(operation).includes(role))return ['start','end']
  if(operation==='arc'&&role==='direction')return ['clockwise','counterclockwise']
  if(operation==='onLine'&&role==='from'||operation==='extract'&&(role==='left'||role==='right'))return ['start','end']
  if(operation==='tangentOffset'&&role==='curveSide')return ['convex','concave']
  if(operation==='commonTangent'&&role==='kind')return ['external','internal']
  if((operation==='commonTangent'||operation==='offsetLine')&&role==='side')return ['left','right']
  return undefined
}
export function validInspectionSites(sites:SourceSites,values:readonly SourceInspection[],admittedKind?:(origin:SourceOccurrence)=>'point'|'path'|undefined):boolean{
  if(!validSourceInspections(values,admittedKind)||!completeTransformRosters(sites,values,true))return false
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  const referenceKind=admittedKind??((origin:SourceOccurrence)=>sourceReferenceKind(calls.get(origin.site)?.operation??'',origin))
  const seen=new Set<string>()
  const reverseKinds=new Map<string,{input?:string;result?:string}>()
  const tangentOffsets=new Map<string,{roles:Set<string>;motion?:boolean;side?:boolean;lineKind?:string}>()
  const featurePoints=new Map<string,{roles:Set<string>;extreme:boolean}>()
  const extracts=new Map<string,Set<string>>()
  const onLinePoints=new Map<string,Set<string>>()
  const betweenPoints=new Map<string,Set<string>>()
  const polarLines=new Map<string,Set<string>>()
  const endpoints=new Map<string,Map<string,SourceInspection>>()
  const splits=new Map<string,{kind:string;roles:Set<string>;near?:number;operandIds:number[]}>()
  const splitObjectIds=new Set<number>()
  for(const item of values){
    const target=item.target,call=target&&calls.get(target.site)
    if(!call||call.operation==='part'||!validInvocationProjection(call.operation,target.projection)||typeof target.instance!=='string'||!Number.isSafeInteger(target.ordinal)||target.ordinal<0
      ||target.frames.length>128||target.instance!==(target.frames.at(-1)?.instance??'entry')
      ||target.frames.some(frame=>calls.get(frame.site)?.operation!=='part'||!calls.get(frame.site)?.definition))return false
    const key=JSON.stringify([target.instance,target.site,target.ordinal,target.member,target.projection,item.role])
    if(seen.has(key))return false
    seen.add(key)
    if(call.operation!=='offsetLine'&&item.offsetSources!==undefined||call.operation!=='between'&&item.betweenSources!==undefined||call.operation!=='polarLine'&&item.polarLineSources!==undefined)return false
    if(!validResultKind(call.operation,target))return false
    if(isTransform(call.operation)){
      if(item.endpointSources!==undefined)return false
      continue
    }
    if(isEndpointOperation(call.operation)){
      const corner=call.operation==='corner',twoPaths=corner||call.operation==='edge',result=item.role==='result',point=target.projection==='intersection'
      const member=result?target.projection:item.role
      if(!result&&!(corner&&member==='radius')&&!(twoPaths?['line1','line2','endpoint1','endpoint2','intersectionIndex']:['source','endpoint','target']).includes(item.role))return false
      if(!result&&twoPaths&&target.projection!==(['line2','endpoint2'].includes(item.role)?'second':'first'))return false
      if((item.endpointSources!==undefined)!==(result&&!point&&member!=='arc'))return false
      if(point?target.pathKind!==undefined:!sourceMatchesPathKind(call.operation,target.pathKind))return false
      const v=item.value
      if(point||member==='target'){if(v.kind!=='point')return false}
      else if(corner&&member==='radius'){if(v.kind!=='number'||v.value<=0)return false}
      else if(corner&&!result&&(member==='line1'||member==='line2')){
        if(v.kind!=='path'||target.pathKind!==(v.pathKind==='segment'?'segment':'offsetLine'))return false
      }
      else if(member==='intersectionIndex'){if(v.kind!=='number'||!ordinal(v.value))return false}
      else if(member.startsWith('endpoint')){if(v.kind!=='choice'||v.value!=='start'&&v.value!=='end')return false}
      else if(v.kind!=='path'||v.pathKind!==target.pathKind)return false
      if(corner&&result&&(member==='arc'?target.pathKind!=='arc':target.pathKind!=='segment'&&target.pathKind!=='offsetLine'))return false
      if(twoPaths&&result){
        const ids=[target.splitId]
        if(!point)ids.push(item.splitEndpoints?.start,item.splitEndpoints?.end)
        if(member==='arc')ids.push(item.splitEndpoints?.center)
        for(const id of ids){
          if(id===undefined||splitObjectIds.has(id))return false
          splitObjectIds.add(id)
        }
      }
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const group=endpoints.get(key)??new Map<string,SourceInspection>()
      if(group.has(member))return false
      group.set(member,item);endpoints.set(key,group)
      continue
    }
    if(item.endpointSources!==undefined)return false
    const scalar=scalarMeasurementOperands(call.operation)
    if(scalar){
      const selector=scalarInspectionChoices(call.operation).includes(item.role)
      if(target.pathKind!==undefined||item.value.kind!==(item.role==='result'?'number':selector?'choice':Object.hasOwn(scalar,item.role)?scalar[item.role]:undefined))return false
      if(selector&&(item.value.kind!=='choice'||item.value.value!=='start'&&item.value.value!=='end'))return false
      if(call.operation==='lineDistance'&&item.role==='line'&&(item.value.kind!=='path'||item.value.pathKind!=='segment'))return false
      if(item.role==='result'&&item.value.kind==='number'&&(item.value.value<0||(call.operation==='angle'||call.operation==='tangentAngle')&&item.value.value>360||call.operation==='lineAngle'&&item.value.value>90))return false
      continue
    }
    if(call.operation==='offsetLine'){
      if(target.pathKind!==undefined||!validOffsetInspection(item)||(item.offsetSources!==undefined)!==(item.role==='result'))return false
      if(item.offsetSources?.some(origin=>origin!==null&&referenceKind(origin)!=='path'))return false
      continue
    }
    if(call.operation==='split'){
      if(!sourceMatchesPathKind('split',target.pathKind))return false
      const role=item.role==='result'?target.projection:item.role
      if(item.role!=='result'&&(target.projection!=='near'||item.role!=='source'&&item.role!=='at'))return false
      if(role==='at'?item.value.kind!=='point':item.value.kind!=='path'||item.value.pathKind!==target.pathKind)return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const pair=splits.get(key)??{kind:target.pathKind!,roles:new Set<string>(),operandIds:[]}
      if(pair.kind!==target.pathKind||pair.roles.has(role))return false
      if(item.role==='result'){
        if(!item.splitEndpoints||target.splitId===undefined)return false
        for(const id of [target.splitId,item.splitEndpoints.start,item.splitEndpoints.end]){
          if(splitObjectIds.has(id))return false
          splitObjectIds.add(id)
        }
        if(target.projection==='near')pair.near=target.splitId
      }else{
        if(target.splitId===undefined)return false
        pair.operandIds.push(target.splitId)
      }
      pair.roles.add(role);splits.set(key,pair)
      continue
    }
    if(call.operation==='reverse'){
      if(item.value.kind!=='path'||item.role!=='result'&&item.role!=='path'||target.pathKind!==item.value.pathKind)return false
      const occurrence=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const kinds=reverseKinds.get(occurrence)??{}
      if(item.role==='result')kinds.result=item.value.pathKind
      else kinds.input=item.value.pathKind
      reverseKinds.set(occurrence,kinds)
    }else if(target.pathKind!==undefined)return false
    if(call.operation==='polarLine'){
      const expected:Readonly<Record<string,string>>={start:'point',angle:'number',length:'number',result:'path'}
      if(!Object.hasOwn(expected,item.role)||expected[item.role]!==item.value.kind||(item.polarLineSources!==undefined)!==(item.role==='result')||item.role==='result'&&(item.value.kind!=='path'||item.value.pathKind!=='segment'))return false
      if(item.polarLineSources?.some(origin=>origin!==null&&referenceKind(origin)!=='point'))return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const roles=polarLines.get(key)??new Set<string>();roles.add(item.role);polarLines.set(key,roles)
    }
    const tangent=item.tangentMotion??item.curveSideInputs
    if(tangent&&(call.operation!=='tangentOffset'
      ||referenceKind(tangent.line)!=='path'
      ||referenceKind(tangent.base)!=='point'))return false
    if(item.onLineSource&&(call.operation!=='onLine'||referenceKind(item.onLineSource)!=='path'))return false
    if(call.operation==='onLine'){
      const expected:Readonly<Record<string,string>>={path:'path',from:'choice',ratio:'number',distance:'number',result:'point'}
      if(!Object.hasOwn(expected,item.role)||expected[item.role]!==item.value.kind)return false
      const explicit=call.arguments.filter(a=>a.role==='ratio'||a.role==='distance')
      if(explicit.length>1||(item.role==='ratio'||item.role==='distance')&&explicit.length===1&&explicit[0]!.role!==item.role)return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const roles=onLinePoints.get(key)??new Set<string>();roles.add(item.role);onLinePoints.set(key,roles)
    }
    if(call.operation==='between'){
      const expected:Readonly<Record<string,string>>={start:'point',end:'point',ratio:'number',distance:'number',result:'point'}
      if(!Object.hasOwn(expected,item.role)||expected[item.role]!==item.value.kind||(item.betweenSources!==undefined)!==(item.role==='result'))return false
      const explicit=call.arguments.filter(a=>a.role==='ratio'||a.role==='distance')
      if(explicit.length>1||(item.role==='ratio'||item.role==='distance')&&explicit.length===1&&explicit[0]!.role!==item.role)return false
      if(item.betweenSources?.some(origin=>origin!==null&&referenceKind(origin)!=='point'))return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const roles=betweenPoints.get(key)??new Set<string>();roles.add(item.role);betweenPoints.set(key,roles)
    }
    if(call.operation==='extract'){
      if(item.role==='source'){
        if(item.value.kind!=='path')return false
      }else if(item.role==='left'||item.role==='right'){
        if(item.value.kind!=='point'&&item.value.kind!=='choice')return false
      }else if(item.role!=='result'||item.value.kind!=='path'||item.value.pathKind!=='joinedPath')return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const roles=extracts.get(key)??new Set<string>();roles.add(item.role);extracts.set(key,roles)
    }
    if(call.operation==='bezierExtremePoint'||call.operation==='bezierBulgePoint'){
      const extreme=call.operation==='bezierExtremePoint'
      if(item.role==='source'){
        if(item.value.kind!=='path'||item.value.pathKind!=='bezier')return false
      }else if(item.role==='segmentIndex'){
        if(item.value.kind!=='number'||!Number.isSafeInteger(item.value.value)||item.value.value<0)return false
      }else if(item.role==='direction'&&extreme){
        if(item.value.kind!=='number')return false
      }else if(item.role!=='result'||item.value.kind!=='point')return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const feature=featurePoints.get(key)??{roles:new Set<string>(),extreme}
      feature.roles.add(item.role);featurePoints.set(key,feature)
    }
    if(call.operation==='tangentOffset'){
      const expected:Readonly<Record<string,string>>={line:'path',base:'point',distance:'number',angle:'number',curveSide:'choice',result:'point'}
      if(!Object.hasOwn(expected,item.role)||expected[item.role]!==item.value.kind)return false
      const key=JSON.stringify([target.instance,target.site,target.ordinal,target.frames])
      const offset=tangentOffsets.get(key)??{roles:new Set<string>()}
      if(item.tangentMotion)offset.motion=true
      if(item.curveSideInputs)offset.side=true
      offset.roles.add(item.role)
      if(item.role==='line'&&item.value.kind==='path')offset.lineKind=item.value.pathKind
      tangentOffsets.set(key,offset)
    }
    if(item.role==='result'){
      if(sourceProducesPath(call.operation)){
        if(item.value.kind!=='path'||!sourceMatchesPathKind(call.operation,item.value.pathKind))return false
      }else if(item.value.kind!=='point')return false
      continue
    }
    if((item.value.kind==='boolean')!==((call.operation==='intersection'&&item.role==='extensions')||((call.operation==='polyline'||call.operation==='join')&&item.role==='closed')))return false
    if(call.operation==='intersection'&&item.role==='index'&&(item.value.kind!=='number'||!Number.isSafeInteger(item.value.value)||item.value.value<0))return false
    const choices=choiceDomain(call.operation,item.role)
    if(item.value.kind==='choice'&&(!choices||!choices.includes(item.value.value)))return false
    if(choices&&item.value.kind!=='choice'&&!(call.operation==='extract'&&item.value.kind==='point'))return false
    if(call.operation==='commonTangent'&&(item.role==='first'||item.role==='second')&&(item.value.kind!=='path'||item.value.pathKind!=='arc'))return false
    const argument=call.arguments.find(argument=>argument.role===item.role)
    // Opaque options may yield real normalized receipt roles, but have no
    // exact authored source slot. Only matching typed slots can be queried.
    if(argument&&((argument.referenceKind==='point'&&item.value.kind!=='point')||(argument.referenceKind==='path'&&item.value.kind!=='path')||(argument.type==='number'&&item.value.kind!=='number')))return false
  }
  for(const group of endpoints.values()){
    if(calls.get(group.values().next().value!.target.site)?.operation==='corner'){
      const base=group.get('first')?.target.splitId
      if(group.size!==9||base===undefined)return false
      // One synchronous SDK allocation, including the unreturned members.
      for(const [member,offset] of [['first',0],['second',3],['arc',6]] as const){
        const row=group.get(member),ids=row?.splitEndpoints
        if(row?.target.splitId!==base+offset||ids?.start!==base+offset+1||ids.end!==base+offset+2||
          member==='arc'&&ids.center!==base+9)return false
      }
    }else if(group.size!==(group.has('first')?8:4))return false
    for(const {target} of group.values()){
      const result=group.get(target.projection)?.target
      if(!result||target.pathKind!==result.pathKind||target.splitId!==result.splitId)return false
    }
  }
  return [...onLinePoints.values()].every(roles=>roles.size===4&&['path','from','result'].every(role=>roles.has(role))&&roles.has('ratio')!==roles.has('distance'))
    &&[...polarLines.values()].every(roles=>roles.size===4&&['start','angle','length','result'].every(role=>roles.has(role)))&&[...betweenPoints.values()].every(roles=>roles.size===4&&['start','end','result'].every(role=>roles.has(role))&&roles.has('ratio')!==roles.has('distance'))&&[...splits.values()].every(pair=>pair.roles.size===4&&pair.operandIds.length===2&&pair.operandIds.every(id=>id===pair.near))&&[...extracts.values()].every(roles=>roles.size===4&&['source','left','right','result'].every(role=>roles.has(role)))&&[...featurePoints.values()].every(({roles,extreme})=>roles.size===(extreme?4:3)&&['source','segmentIndex','result'].every(role=>roles.has(role))&&(!extreme||roles.has('direction')))&&[...tangentOffsets.values()].every(({roles,lineKind,motion,side})=>(!side||roles.has('curveSide'))&&(!motion||roles.has('angle'))&&roles.size===5&&['line','base','distance','result'].every(role=>roles.has(role))&&roles.has('angle')!==roles.has('curveSide')&&(!roles.has('curveSide')||lineKind==='bezier'||lineKind==='joinedPath'))&&[...reverseKinds.values()].every(k=>k.input!==undefined&&k.input===k.result)&&completeScalarRosters(sites,values,true)&&completeOffsetRosters(sites,values,true)
}

const unavailableValue=(value:unknown):value is {kind:'unavailable'}=>record(value)&&only(value,['kind'])&&value.kind==='unavailable'
const frameChars=(frames:SourceOccurrence['frames'])=>frames.reduce((n,frame)=>n+frame.site.length+frame.instance.length,0)
export function validBindingInspections(values:unknown,admittedKind?:AdmittedKind):values is readonly BindingInspection[]{
  if(!Array.isArray(values)||values.length>10000)return false
  let chars=0
  return Array.from(values).every((item:unknown)=>{
    if(!record(item)||!only(item,['binding','instance','ordinal','frames','value','geometry'])||!boundedText(item.binding)
      ||!boundedText(item.instance)||!ordinal(item.ordinal)||!validFrames(item.frames)||(!validInspectionValue(item.value)&&!unavailableValue(item.value)))return false
    if(item.geometry!==undefined&&(!validObservedOrigin(item.geometry,admittedKind)||!record(item.value)||item.value.kind!=='point'&&item.value.kind!=='path'))return false
    const geometry=item.geometry as SourceOccurrence|undefined
    chars+=item.binding.length+item.instance.length+frameChars(item.frames)+128+(geometry?geometry.site.length+geometry.instance.length+frameChars(geometry.frames):0)
    return chars<=2*1024*1024
  })
}
export function validBindingInspectionSites(sites:SourceSites,values:readonly BindingInspection[],admittedKind?:(origin:SourceOccurrence)=>'point'|'path'|undefined):boolean{
  if(!validBindingInspections(values,admittedKind))return false
  const declarations=new Map(sites.bindings?.map(binding=>[binding.id,binding])??[])
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  const validScope=(instance:string,frames:SourceOccurrence['frames'])=>instance===(frames.at(-1)?.instance??'entry')
    &&frames.every(frame=>calls.get(frame.site)?.operation==='part'&&!!calls.get(frame.site)?.definition)
  const census=new Map<string,Set<number>>()
  for(const item of values){
    const expected=declarations.get(item.binding)?.inspection
    if(!expected||!validScope(item.instance,item.frames)||item.value.kind!=='unavailable'&&item.value.kind!==expected)return false
    if(item.geometry){
      const origin=calls.get(item.geometry.site)
      if(!origin||!validScope(item.geometry.instance,item.geometry.frames)||(admittedKind?admittedKind(item.geometry):sourceReferenceKind(origin.operation,item.geometry))!==item.value.kind)return false
      if(item.value.kind==='path'&&(!sourceMatchesPathKind(origin.operation,item.value.pathKind)||hasDynamicPathKind(origin.operation)&&item.geometry.pathKind!==item.value.pathKind))return false
    }
    const key=JSON.stringify([item.binding,item.instance]),ordinals=census.get(key)??new Set<number>()
    if(ordinals.has(item.ordinal))return false
    ordinals.add(item.ordinal);census.set(key,ordinals)
  }
  return [...census.values()].every(ordinals=>Math.max(...ordinals)===ordinals.size-1)
}

export type InspectionSelection = Readonly<{file:string;offset:number;start:number;end:number}>
export type InspectionRow = Readonly<{role:string;value:string;unit:'mm'|'deg'|'none';copy:string}>
export type InspectionQuery = Readonly<{status:'ok';rows:readonly InspectionRow[];path?:readonly string[]}> |
  Readonly<{status:'outside'|'not-executed'|'ambiguous'|'unavailable'}>

const hit=(range:{start:number;end:number},offset:number)=>range.start<=offset&&offset<range.end
const sameCall=(a:SourceInvocation,b:SourceInvocation)=>a.site===b.site&&a.ordinal===b.ordinal&&a.instance===b.instance
  &&JSON.stringify(a.frames)===JSON.stringify(b.frames)
const sameOccurrence=(a:SourceInvocation,b:SourceInvocation)=>sameCall(a,b)&&a.member===b.member
const numberText=(value:number)=>Object.is(value,-0)?'-0':String(value)
const coordinate=(point:{x:number;y:number})=>'('+numberText(point.x)+', '+numberText(point.y)+')'
function rowsFor(role:string,value:InspectionValue,binding=false):readonly InspectionRow[]{
  const numeric=(role:string,number:number,unit:InspectionRow['unit']='mm'):InspectionRow=>{
    const copy=numberText(number);return {role,value:copy,unit,copy}
  }
  const pointRow=(role:string,point:{x:number;y:number}):InspectionRow=>{
    const copy=coordinate(point);return {role,value:copy,unit:'mm',copy}
  }
  if(value.kind==='choice'||value.kind==='boolean'){const text=String(value.value);return [{role,value:text,copy:text,unit:'none'}]}
  if(value.kind==='number')return [numeric(role,value.value,binding||role==='scale'||role==='ratio'||role==='index'||role==='intersectionIndex'||role==='segmentIndex'?'none':(role==='direction'||/(?:^|\.)angle$|(?:start|end)Angle$/u.test(role))?'deg':'mm')]
  if(value.kind==='point')return [pointRow(role,value.point),numeric(role+'.x',value.point.x),numeric(role+'.y',value.point.y)]
  return [numeric('length',value.length),pointRow('start',value.start),pointRow('end',value.end),
    ...(value.startAngleDeg===undefined?[]:[numeric('startAngle',value.startAngleDeg,'deg')]),
    ...(value.endAngleDeg===undefined?[]:[numeric('endAngle',value.endAngleDeg,'deg')]),
    ...(value.pathKind==='arc'&&value.center&&value.radius!==undefined&&value.sweepAngleDeg!==undefined&&value.direction?[
      pointRow('center',value.center),numeric('radius',value.radius),numeric('sweepAngle',value.sweepAngleDeg,'deg'),
      ...(value.startRadiusAngleDeg===undefined?[]:[numeric('startRadiusAngle',value.startRadiusAngleDeg,'deg')]),
      ...(value.endRadiusAngleDeg===undefined?[]:[numeric('endRadiusAngle',value.endRadiusAngleDeg,'deg')]),
      {role:'direction',value:value.direction,copy:value.direction,unit:'none' as const}]:[])]
}

function qualifyFrames<T>(sites:SourceSites,matches:readonly T[],selected:SourceOccurrence,framesOf:(value:T)=>SourceOccurrence['frames']):T[]{
  // Compare actual enclosing invocation paths, not just the leaf
  // owner. A selected parent can identify its descendant receipt, but
  // never a child of a different invocation of the same parent.
  type Frame=SourceOccurrence['frames'][number]
  const sameFrame=(a:Frame,b:Frame)=>a.instance===b.instance&&a.site===b.site&&a.definition===b.definition&&a.ordinal===b.ordinal
  const definitions=new Map(sites.calls.filter(call=>call.definition).map(call=>[call.id,call.definition!]))
  const lexicalKey=(frame:Frame)=>{
    const definition=definitions.get(frame.site)
    return definition?JSON.stringify([definition.file,definition.range.start,definition.range.end]):undefined
  }
  // Use the deepest actual frame for each common runtime or lexical
  // part definition. Recursion can repeat that definition along an
  // otherwise identical prefix, so prefix-only matching is insufficient.
  const lastFrames=(frames:SourceOccurrence['frames'])=>{
    const map=new Map<string,{frame:Frame;depth:number}>()
    for(const [index,frame] of frames.entries()){
      const entry={frame,depth:index+1},key=lexicalKey(frame)
      map.set('runtime:'+frame.definition,entry)
      if(key!==undefined)map.set('lexical:'+key,entry)
    }
    return map
  }
  const selectedFrames=lastFrames(selected.frames)
  let requiredDepth=0
  const qualified=matches.flatMap(receipt=>{
    const frames=framesOf(receipt),other=selected.frames
    let common=0
    while(common<frames.length&&common<other.length&&sameFrame(frames[common]!,other[common]!))common++
    let conflictDepth=0
    for(const [key,actual] of lastFrames(frames)){
      const expected=selectedFrames.get(key)
      if(expected&&!sameFrame(actual.frame,expected.frame))conflictDepth=Math.max(conflictDepth,expected.depth)
    }
    if(conflictDepth){
      requiredDepth=Math.max(requiredDepth,conflictDepth)
      return []
    }
    return [{receipt,common}]
  })
  if(!qualified.length)return []
  const depth=Math.max(...qualified.map(item=>item.common))
  // An unrelated root/sibling receipt cannot hide the fact that this
  // selected part did not execute a matching source call.
  if(depth<requiredDepth)return []
  return qualified.filter(item=>item.common===depth).map(item=>item.receipt)
}

type SelectedOccurrence=SourceOccurrence&{path?:readonly string[]}
type DisplayOutput=SourceOccurrence&{path:readonly string[]}

function inspectionOutput(outputs:readonly DisplayOutput[],target:SourceInvocation,selected?:SelectedOccurrence){
  if(selected?.path&&sameOccurrence(selected,target)&&
    (selected.projection===target.projection||
      (selected.projection!=='center'||target.pathKind==='arc')&&resultProjection(selected.projection)===target.projection)){
    const matches=outputs.filter(item=>sameOccurrence(item,selected)&&item.projection===selected.projection&&item.splitId===selected.splitId
      &&item.pathKind===selected.pathKind&&item.resultKind===selected.resultKind&&item.path.length===selected.path!.length&&item.path.every((key,i)=>key===selected.path![i]))
    return matches.length===1?matches[0]:undefined
  }
  return outputs.find(item=>sameOccurrence(item,target)&&item.projection===target.projection)
}

function inspectBinding(sites:SourceSites,binding:NonNullable<SourceSites['bindings']>[number],receipts:readonly BindingInspection[]|undefined,
  outputs:readonly DisplayOutput[],selected?:SelectedOccurrence,admittedKind?:(origin:SourceOccurrence)=>'point'|'path'|undefined):InspectionQuery{
  if(!receipts||!validBindingInspectionSites(sites,receipts,admittedKind))return {status:'unavailable'}
  let matches=receipts.filter(receipt=>receipt.binding===binding.id)
  if(!matches.length)return {status:'not-executed'}
  if(selected){
    // Actual projected object identity can cross a lexical part boundary
    // (e.g. a parent binds a child's returned geometry). If that identity
    // proves a unique binding execution, do not replace it with a scope
    // guess. Shared geometry aliases still require actual frame proof.
    const operation=sites.calls.find(call=>call.id===selected.site)?.operation??''
    const transform=isTransform(operation)
    if(transform&&matches.some(({geometry})=>geometry?.site===selected.site)
      &&(!sourceReferenceKind(operation,selected)||selected.path&&!inspectionOutput(outputs,selected,selected)))return {status:'unavailable'}
    const same=matches.filter(({geometry})=>geometry&&sameOccurrence(geometry,selected)
      &&(geometry.projection===selected.projection||transform&&geometry.projection==='result'&&geometry.pathKind===selected.pathKind))
    if(same.length===1)matches=same
    else{
      matches=qualifyFrames(sites,same.length?same:matches,selected,receipt=>receipt.frames)
      if(!matches.length)return {status:same.length?'ambiguous':'not-executed'}
      if(!same.length&&matches.some(receipt=>receipt.geometry?.site===selected.site)
        &&!matches.some(receipt=>receipt.geometry&&sameOccurrence(receipt.geometry,selected)))return {status:'not-executed'}
    }
  }
  if(matches.length!==1)return {status:'ambiguous'}
  const match=matches[0]!
  if(match.value.kind==='unavailable')return {status:'unavailable'}
  const output=match.geometry&&inspectionOutput(outputs,match.geometry,selected)
  return {status:'ok',rows:rowsFor(match.value.kind==='number'?binding.inspectionName??'value':'result',match.value,true),...(output?{path:output.path}:{})}
}

// Current receipt lookup only. Static spans identify the authored role;
// the executed occurrence (not identical numeric coordinates) owns values.
export function inspectSourceEvaluation(sites:SourceSites,receipts:readonly SourceInspection[]|undefined,selection:InspectionSelection,
  outputs:readonly DisplayOutput[],selected?:SelectedOccurrence,bindingReceipts?:readonly BindingInspection[],admittedKind?:(origin:SourceOccurrence)=>'point'|'path'|undefined):InspectionQuery{
  const {file,offset,start,end}=selection
  if(![offset,start,end].every(Number.isSafeInteger)||start<0||end<start||offset<start||offset>end)return {status:'outside'}
  const exact=(range:{start:number;end:number})=>start!==end&&range.start===start&&range.end===end
  const authored=(range:{start:number;end:number})=>start===end?hit(range,offset):exact(range)
  const calls=sites.calls.filter(call=>call.file===file&&call.operation!=='part')
  const direct=calls.filter(call=>exact(call.call)||hit(call.call,offset))
  const named=sites.bindings?.filter(binding=>binding.file===file&&authored(binding.name))??[]
  const inspectableBindings=(sites.bindings??[]).filter(binding=>binding.file===file&&binding.inspection)
  let bindingCandidates=inspectableBindings.filter(binding=>
    authored(binding.name)||!direct.length&&authored(binding.initializer)||exact(binding.initializer)&&!direct.some(call=>exact(call.call)))
  // The normal Source position contract includes the exact terminal
  // caret, but only when no admitted span contains it.
  if(!bindingCandidates.length&&!direct.length&&start===end){
    bindingCandidates=inspectableBindings.filter(binding=>offset===binding.name.end||offset===binding.initializer.end)
    if(bindingCandidates.length&&calls.some(call=>call.call.end===offset))return {status:'outside'}
  }
  if(bindingCandidates.length===1){
    const binding=bindingCandidates[0]!
    const directInitializer=calls.find(call=>call.call.start===binding.initializer.start&&call.call.end===binding.initializer.end)
    // The existing direct constructor-name route remains available if
    // the independent binding ledger overflows or is unavailable.
    // A directly bound spreadAngle uses the checked invocation (including
    // its degree unit), never an independent unitless binding fallback.
    if(!directInitializer||binding.inspection==='number'&&authored(binding.name)&&directInitializer.operation!=='spreadAngle')return inspectBinding(sites,binding,bindingReceipts,outputs,selected,admittedKind)
  }else if(bindingCandidates.length>1)return {status:'outside'}
  const bound=direct.length?[]:calls.filter(call=>named.some(binding=>binding.initializer.start===call.call.start&&binding.initializer.end===call.call.end))
  const terminal=direct.length||bound.length?[]:calls.filter(call=>offset===call.call.end)
  const matching=direct.length?direct:bound.length?bound:terminal
  if(!matching.length)return {status:'outside'}
  const exactCall=matching.filter(call=>exact(call.call)),pool=exactCall.length?exactCall:matching
  const smallest=Math.min(...pool.map(call=>call.call.end-call.call.start))
  const best=pool.filter(call=>call.call.end-call.call.start===smallest)
  if(best.length!==1)return {status:'outside'}
  const call=best[0]!
  // A mixed generic source has no single static Pick category. Its
  // inspection kind comes from the selected execution's positive receipt.
  const eligible=call.arguments.filter(argument=>isTransform(call.operation)&&(argument.role==='source'||argument.role==='mirrorX')
    ||argument.type==='number'||(argument.referenceKind==='point'||argument.referenceKind==='path')||choiceDomain(call.operation,argument.role)!==undefined||call.operation==='intersection'&&(argument.role==='extensions'||argument.role==='index')||call.operation==='offsetLine'&&(argument.role==='closed'||argument.role==='suppressTrimWarnings'))
  const roleMatches=exactCall.length||bound.length?[]:eligible.filter(argument=>authored(argument.value)||!!argument.key&&authored(argument.key))
  if(roleMatches.length>1||start!==end&&!exactCall.length&&!bound.length&&!roleMatches.length)return {status:'outside'}
  const role=roleMatches[0]?.role??'result'
  // Opaque object values have no canonical editable/inspectable scalar slot.
  if(role==='result'&&!exactCall.length&&!bound.length&&call.arguments.some(argument=>hit(argument.value,offset)))return {status:'outside'}
  if(!receipts||!validInspectionSites(sites,receipts,admittedKind))return {status:'unavailable'}
  let matches=receipts.filter(receipt=>receipt.target.site===call.id&&receipt.role===role)
  if(!matches.length)return {status:'not-executed'}
  if(selected){
    if(selected.site===call.id&&(call.operation==='edge'||call.operation==='corner')){
      const result=receipts.find(r=>r.role==='result'&&sameOccurrence(r.target,selected)&&r.target.projection===resultProjection(selected.projection))
      if(!matchesPairObject(selected,result))return {status:'unavailable'}
    }
    // Shared settings belong to the call. Resolve the selected member's
    // own result before choosing its display path or checking its kind.
    if(selected.site===call.id&&selected.member!==undefined&&role!=='source'&&role!=='result'&&isTransform(call.operation)){
      const result=receipts.find(r=>r.role==='result'&&sameOccurrence(r.target,selected))
      if(!result)return {status:'unavailable'}
      matches=matches.filter(r=>sameCall(r.target,selected)).map(r=>({...r,target:result.target}))
    }
    const same=matches.filter(receipt=>sameOccurrence(receipt.target,selected)
      &&(call.operation!=='edge'&&call.operation!=='corner'||role!=='result'||receipt.target.projection===resultProjection(selected.projection))
      &&(call.operation!=='split'||receipt.target.projection===(role==='result'?resultProjection(selected.projection):operandProjection(selected.projection))))
    if(same.length===1)matches=same
    else if(selected.site===call.id){
      // The selected generation of this actual call cannot borrow an
      // argument from a different loop ordinal or part invocation.
      return {status:'not-executed'}
    }else{
      matches=qualifyFrames(sites,matches,selected,receipt=>receipt.target.frames)
      if(!matches.length)return {status:'not-executed'}
    }
  }
  if(matches.length!==1)return {status:'ambiguous'}
  const match=matches[0]!,output=inspectionOutput(outputs,match.target,selected)
  if(selected?.site===call.id&&isTransform(call.operation)&&(!sourceReferenceKind(call.operation,selected)
    ||selected.pathKind!==match.target.pathKind||selected.resultKind!==match.target.resultKind
    ||selected.path&&!output))return {status:'unavailable'}
  const rows=rowsFor(role,match.value)
  return {status:'ok',rows:role==='result'&&match.target.projection==='scalar'&&match.value.kind==='number'?rows.map(row=>({...row,unit:call.operation==='angle'||call.operation==='tangentAngle'||call.operation==='lineAngle'||call.operation==='spreadAngle'?'deg':'mm'})):rows,...(output?{path:output.path}:{})}
}

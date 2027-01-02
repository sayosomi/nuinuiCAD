import type {SourceSites} from './source-sites.ts'

// Source operation name is not necessarily the produced geometry kind.
export function sourcePathKind(operation:string):'segment'|'bezier'|'arc'|'polyline'|'joinedPath'|'offsetLine'|undefined{
  if(operation==='segment'||operation==='bezier'||operation==='polyline'||operation==='offsetLine')return operation
  if(operation==='commonTangent'||operation==='polarLine')return 'segment'
  if(operation==='join'||operation==='extract')return 'joinedPath'
  return operation==='arc'||operation==='through'?'arc':undefined
}

function canProducePath(operation:string):boolean{return !!sourcePathKind(operation)||hasDynamicPathKind(operation)}
export function sourceProducesPath(operation:string):boolean{return canProducePath(operation)&&!isTransform(operation)}
export function sourceMatchesPathKind(operation:string,kind:unknown):boolean{
  if(operation==='corner')return kind==='segment'||kind==='offsetLine'||kind==='arc'
  if(isEndpointOperation(operation)&&kind==='polyline')return false
  return hasDynamicPathKind(operation)?kind==='segment'||kind==='bezier'||kind==='arc'||kind==='polyline'||kind==='joinedPath'||kind==='offsetLine':sourcePathKind(operation)===kind&&kind!==undefined
}

export function isTransform(operation:string):boolean{return operation==='transform'||operation==='mirrorMove'}
export function hasDynamicPathKind(operation:string):boolean{return isTransform(operation)||operation==='reverse'||operation==='split'||isEndpointOperation(operation)}
export function isEndpointOperation(operation:string):boolean{return operation==='corner'||operation==='edge'||operation==='extendTrim'}
export function isEndpointChoice(operation:string|undefined,role:string):boolean{
  return operation==='extendTrim'&&role==='endpoint'||(operation==='corner'||operation==='edge')&&(role==='endpoint1'||role==='endpoint2')
}
const pairMembers=['near','far','first','second','arc'] as const
export function isPairProjection(projection:unknown):boolean{
  return projection==='arc.center'||projection==='intersection'||pairMembers.some(m=>projection===m||projection===m+'.start'||projection===m+'.end')
}
export function resultProjection(projection:string){
  if(projection==='arc.center')return 'arc'
  return pairMembers.find(m=>projection===m||projection===m+'.start'||projection===m+'.end')??
    (projection==='intersection'||projection==='scalar'?projection:'result')
}
export function endpointProjection(projection:string):string|undefined{
  if(projection==='start'||projection==='end'||projection==='center')return projection
  if(isPairProjection(projection)&&projection.includes('.'))return projection.split('.')[1]
  return undefined
}
export function isResultProjection(projection:string):boolean{return projection!=='scalar'&&resultProjection(projection)===projection}
export function operandProjection(projection:string){
  const result=resultProjection(projection)
  return result==='far'?'near':result
}

// Through and transformed arcs construct centers. A direct arc retains
// the actual input Point receipt, so it is not a second projection.
export function validSourceProjection(operation:string,projection:string):boolean{
  if(sourceProducesScalar(operation))return false
  if(operation==='corner')return ['first','second','arc'].includes(resultProjection(projection))
  if(operation==='split'||operation==='edge'){
    const member=resultProjection(projection)
    return operation==='split'?member==='near'||member==='far':member==='first'||member==='second'||member==='intersection'
  }
  return projection==='result'||(projection==='start'||projection==='end')&&canProducePath(operation)||projection==='center'&&(operation==='through'||isTransform(operation))
}

// Scalar calls are invocations, never geometry producers. Fixed native
// operand roles apply even when an authored options object is opaque.
const scalarOperands={
  spreadAngle:{length:'number',spread:'number'},
  distance:{point1:'point',point2:'point'},
  angle:{point1:'point',point2:'point'},
  lineDistance:{point:'point',line:'path'},
  lineAngle:{line1:'path',line2:'path'},
  pathDistance:{path:'path',point1:'point',point2:'point'},
  tangentAngle:{path:'path',point:'point'},
} as const
export function scalarMeasurementOperands(operation:string):Readonly<Record<string,'point'|'path'|'number'>>|undefined{
  return Object.hasOwn(scalarOperands,operation)?scalarOperands[operation as keyof typeof scalarOperands]:undefined
}
export function scalarInspectionChoices(operation:string):readonly string[]{
  return operation==='lineAngle'?['endpoint1','endpoint2']:[]
}
export function sourceProducesScalar(operation:string):boolean{return scalarMeasurementOperands(operation)!==undefined}
export function validInvocationProjection(operation:string,projection:string):boolean{
  return sourceProducesScalar(operation)?projection==='scalar':validSourceProjection(operation,projection)&&isResultProjection(projection)
}

type Evidence={member?:unknown;projection:string;pathKind?:unknown;resultKind?:unknown}
// A transformed Point carries positive evidence. Absence of Path evidence
// alone cannot distinguish a Point from an incomplete Path receipt.
export function validResultKind(operation:string,o:Evidence):boolean{
  if(o.member!==undefined&&(!isTransform(operation)||typeof o.member!=='number'||!Number.isSafeInteger(o.member)||o.member<0||o.member>=10000))return false
  if(o.resultKind!==undefined)return isTransform(operation)&&o.resultKind==='point'&&o.projection==='result'&&o.pathKind===undefined
  if(!hasDynamicPathKind(operation)||o.projection==='intersection')return o.pathKind===undefined
  return sourceMatchesPathKind(operation,o.pathKind)&&(o.projection!=='center'||o.pathKind==='arc')
}
export function sourceReferenceKind(operation:string,o:Evidence):'point'|'path'|undefined{
  const {projection}=o
  if(!validResultKind(operation,o))return undefined
  if(o.resultKind==='point')return 'point'
  if(operation==='part'||!validSourceProjection(operation,projection))return undefined
  if(projection==='intersection')return 'point'
  if(canProducePath(operation))return isResultProjection(projection)?'path':'point'
  return projection==='result'&&['point','offset','polar','between','onLine','tangentOffset','bezierExtremePoint','bezierBulgePoint','intersection'].includes(operation)?'point':undefined
}

// Strict line measurements cannot accept an arbitrary Path producer even
// when its public interface shares length and endpoints.
export function scalarOperandAcceptsProducer(operation:string,role:string,producer:string,input:Evidence):boolean{
  const operands=scalarMeasurementOperands(operation)
  if(!operands||!Object.hasOwn(operands,role)||sourceReferenceKind(producer,input)!==operands[role])return false
  if(operation==='lineDistance'&&role==='line')return sourceMatchesPathKind(producer,'segment')&&(!hasDynamicPathKind(producer)||input.pathKind==='segment')
  return true
}

// The bounded private demand Source observation lane is not the complete
// ordinary Source vocabulary. Extend it only with exact operand, binding
// and visible-result witnesses. Shared admission prevents the compiler
// and receipt from drifting apart; members refer to the same
// path construction except a direct arc center, whose consumed Point origin
// requires its own precise witness.
export function privateDemandPresentationOperation(operation:string):boolean{return ['style','inLayer','layer'].includes(operation)}
export function privateDemandSourceOperation(operation:string):boolean{
  return privateDemandPresentationOperation(operation)||sourceProducesScalar(operation)||isTransform(operation)||['part','point','offset','polar','between','segment','polarLine','onLine','tangentOffset','intersection','commonTangent','bezierExtremePoint','bezierBulgePoint','offsetLine','join','extract','reverse','extendTrim','split','edge','corner','polyline','bezier','arc','through'].includes(operation)
}
export function privateDemandPathMembers(operation:string,actualKind?:string):readonly ('start'|'end'|'center')[]{
  // The private single-transform proof knows the authored category and,
  // at runtime, the exact resulting Path kind. A transformed Point has no
  // endpoint/member projection. The aggregate lane remains excluded.
  if(isTransform(operation))return actualKind==='point'?[]:actualKind===undefined||actualKind==='path'||actualKind==='arc'?['start','end','center']:['start','end']
  if(!privateDemandSourceOperation(operation)||!sourceProducesPath(operation))return []
  return operation==='arc'||operation==='through'||(operation==='reverse'||operation==='extendTrim')&&(actualKind===undefined||actualKind==='arc')?['start','end','center']:['start','end']
}

// Only passive computations with independently admitted source/native Work
// may accompany the unique direct-literal point/offset target. This does not
// grant those operations their own motion targets (or station/handle editing).
// Pair, transform and other read-only families remain excluded. Presentation
// is admitted only by the separate bounded joint graph proof below.
export function privateDemandCartesianMotionOperation(operation:string):boolean{
  return sourceProducesScalar(operation)||['part','point','offset','segment','polar','between','polarLine','polyline','bezier','arc','through'].includes(operation)
}

// The checked literal Style equivalence analysis is used here for exclusive
// metadata ownership only, not geometry reuse. Layer declarations/handles
// already have their own checked compiler identities. The runtime still
// verifies the actual presentation/owner projection against the accepted
// same-revision normal private drawing on every transient frame.
export function privateDemandCartesianMotionGraph(sites:SourceSites,staticStyles:boolean):boolean{
  return sites.calls.every(call=>privateDemandCartesianMotionOperation(call.operation)
    ||call.operation==='style'&&staticStyles&&!!call.presentation&&call.presentation.kind!=='group'&&!call.presentation.transformRecord
    ||call.operation==='inLayer'&&!!call.layerOperand&&!!call.presentation&&call.presentation.kind!=='group'&&!call.presentation.transformRecord
    ||call.operation==='layer'&&!!call.layerDeclaration)
}

// Pair containers have no geometry identity. The compiler can name possible
// member paths; the admitted actual Work roster decides which exist.
export const privateSplitProjections=['near','near.start','near.end','near.center','far','far.start','far.end','far.center'] as const
const privateEdgeProjections=['first','first.start','first.end','first.center','second','second.start','second.end','second.center','intersection'] as const
const privateCornerProjections=['first','first.start','first.end','second','second.start','second.end','arc','arc.start','arc.end','arc.center'] as const
export type PrivateSourceProjection='result'|'start'|'end'|'center'|typeof privateSplitProjections[number]|typeof privateEdgeProjections[number]|typeof privateCornerProjections[number]
export function privatePairProjections(operation:string):readonly PrivateSourceProjection[]{
  return operation==='split'?privateSplitProjections:operation==='edge'?privateEdgeProjections:operation==='corner'?privateCornerProjections:[]
}

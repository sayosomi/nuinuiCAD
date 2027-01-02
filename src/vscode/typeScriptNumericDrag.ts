import type { CanvasGeometry, NumericDragValues, PolarDragValues, BezierDragValues, CurveSideStepValues, StationDragValues, PartTrace } from '@nuinuicad/sdk/development'
import {cartesianRole,motionNumber,observedMotionNumber} from '../../packages/pattern-runtime/src/contracts'
import type { PreparedPattern, SelectiveMotionTiming } from '../../packages/pattern-runtime/src/contracts'
import type { PatternSession } from '../../packages/pattern-runtime/src/session'
import {sameCanvasGeometry} from '../../packages/pattern-runtime/src/canvas-geometry'

type DragValues=NumericDragValues|PolarDragValues|BezierDragValues|CurveSideStepValues|StationDragValues
type DragFrame<V extends DragValues> = Readonly<{selectiveNativeCalls?:number;selectiveTiming?:Readonly<{inputAt:number;startedAt:number;completedAt:number;worker?:SelectiveMotionTiming}>;consumed?:number;stepOperands?:readonly number[];values:V;geometry:readonly CanvasGeometry[];trace:readonly PartTrace[]}>
type DragSession = Pick<PatternSession,'run'|'stop'>
type Callbacks<V extends DragValues> = {
  frame:(frame:DragFrame<V>)=>void
  complete:(frame:DragFrame<V>)=>void
  failed:(diagnostic:string)=>void
}
const sameCartesian=(a:NumericDragValues,b:NumericDragValues)=>Object.is(a.dx,b.dx)&&Object.is(a.dy,b.dy)
const samePolar=(a:PolarDragValues,b:PolarDragValues)=>Object.is(a.angle,b.angle)&&Object.is(a.distance,b.distance)

// The caller provides one separately certified pattern, never recompiles
// while the pointer is moving, and retains only the most recent queued input.
// No source edit or ordinary source authority exists in this controller.
class DragController<V extends DragValues> {
  private stopped=false
  private started=false
  private busy=false
  private released=false
  private retainedCompletion=false
  private pending:V
  private pendingAt=0
  private last:DragFrame<V>|undefined
  constructor(private readonly session:DragSession,private readonly pattern:PreparedPattern,
    private readonly wasm:Uint8Array,private readonly originalGeometry:readonly CanvasGeometry[],private readonly callbacks:Callbacks<V>,
    private readonly original:V,private readonly same:(a:V,b:V)=>boolean,private readonly finite:(values:V)=>boolean,private readonly retainCompleted=false){
    this.pending=original
  }
  start():void{
    if(this.started||this.stopped)return
    this.started=true
    void this.run(this.original,true)
  }
  update(values:V):void{
    if(this.stopped||this.released)return
    if(!this.finite(values)){this.fail('Invalid numeric drag values');return}
    this.pending={...values}
    if(this.pattern.selective?.motion)this.pendingAt=Date.now()
    this.pump()
  }
  release():void{
    if(this.stopped)return
    this.released=true
    this.pump()
  }
  cancel():void{
    if(this.stopped&&!this.retainedCompletion)return
    this.stopped=true;this.retainedCompletion=false
    this.session.stop()
  }
  private fail(diagnostic:string):void{
    if(this.stopped)return
    this.cancel()
    this.callbacks.failed(diagnostic)
  }
  private pump():void{
    if(this.stopped||!this.started||this.busy||!this.last)return
    if(!this.same(this.pending,this.last.values)){void this.run(this.pending,false,this.pendingAt);return}
    if(this.released){
      const frame=this.last
      if(this.retainCompleted){this.stopped=true;this.retainedCompletion=true}else this.cancel()
      this.callbacks.complete(frame)
    }
  }
  private async run(values:V,baseline:boolean,inputAt=0):Promise<void>{
    this.busy=true
    try{
      const motion=this.pattern.selective?.motion
      const startedAt=motion?Date.now():0
      const input=motion?.between&&'station' in values?{values:[motionNumber(values.station)]}:motion?.polar&&'angle' in values&&'distance' in values?{values:motion.operands.map(o=>motionNumber(values[o.role as 'angle'|'distance']))}:motion&&'dx' in values&&'dy' in values?{values:motion.operands.map(o=>motionNumber(values[cartesianRole(o.role)]))}:values
      const result=await this.session.run(this.pattern,this.wasm,input)
      if(this.stopped)return
      if(result.status!=='success'||!result.canvasGeometry||(motion?!result.demand:!result.trace)||result.reuseFallback||result.sourceOutputs||result.sourceUses){
        this.fail(result.status==='error'?result.diagnostic:'Numeric drag evaluation was not certified');return
      }
      if(baseline&&!sameCanvasGeometry(result.canvasGeometry,this.originalGeometry)){this.fail('Numeric drag baseline differs from the current Canvas');return}
      this.last={...(motion&&result.demand?{selectiveNativeCalls:result.demand.counts.constructions,selectiveTiming:{inputAt,startedAt,completedAt:Date.now(),...(result.selectiveMotionTiming?{worker:result.selectiveMotionTiming}:{})}}:{}),...(result.consumed===undefined?{}:{consumed:result.consumed,...(result.stepOperands?{stepOperands:result.stepOperands}:{})}),values,geometry:result.canvasGeometry,trace:result.trace??[]}
      // Do not draw an already superseded private frame; keep the one newest
      // pending sample and run it through the same certified session.
      if(!baseline&&(!motion||this.same(this.pending,values)))this.callbacks.frame(this.last)
    }catch(error){this.fail(String(error));return}
    finally{this.busy=false}
    this.pump()
  }
}

export class TypeScriptNumericDrag extends DragController<NumericDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<NumericDragValues>){
    if(!pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Numeric drag requires a certified Cartesian artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.dragTarget.original,sameCartesian,v=>Number.isFinite(v.dx)&&Number.isFinite(v.dy))
  }
}
// Test-only selective Cartesian controller, sharing the established
// coalescing / cancellation / final-frame scheduler. This has no edit route.
export class TypeScriptSelectiveCartesianDrag extends DragController<NumericDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],original:NumericDragValues,callbacks:Callbacks<NumericDragValues>){
    const motion=pattern.selective?.motion
    if(!motion||motion.polar||motion.between||motion.operands.some(o=>o.role==='angle'||o.role==='distance'||o.role==='ratio')||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)
      throw Error('Selective Cartesian motion requires a private motion artifact')
    const roles=motion.operands.map(o=>cartesianRole(o.role))
    if(motion.operands.some(o=>!Object.is(original[cartesianRole(o.role)],observedMotionNumber(o.original)))||!Number.isFinite(original.dx)||!Number.isFinite(original.dy))throw Error('Selective motion baseline mismatch')
    super(session,pattern,wasm,geometry,callbacks,original,sameCartesian,values=>(['dx','dy'] as const).every(role=>Number.isFinite(values[role])&&(roles.includes(role)||Object.is(values[role],original[role]))),!!motion.wrapped)
  }
}
// Use the ordinary polar gesture math and scheduler, but keep the exact
// admitted last native frame alive only until the separate final proof.
export class TypeScriptSelectivePolarDrag extends DragController<PolarDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],original:PolarDragValues,callbacks:Callbacks<PolarDragValues>){
    const motion=pattern.selective?.motion
    if(!motion?.polar||motion.operands.some(o=>o.role!=='angle'&&o.role!=='distance')||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Selective polar motion requires a private artifact')
    const roles=motion.operands.map(o=>o.role)
    if(motion.operands.some(o=>!Object.is(original[o.role as 'angle'|'distance'],observedMotionNumber(o.original))))throw Error('Selective polar baseline mismatch')
    super(session,pattern,wasm,geometry,callbacks,original,samePolar,values=>(['angle','distance'] as const).every(role=>Number.isFinite(values[role])&&(roles.includes(role)||Object.is(values[role],original[role]))),true)
  }
}
export class TypeScriptPolarDrag extends DragController<PolarDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<PolarDragValues>){
    if(!pattern.polarDragTarget||pattern.dragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Numeric drag requires a certified polar artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.polarDragTarget.original,samePolar,v=>Number.isFinite(v.angle)&&Number.isFinite(v.distance))
  }
}

export class TypeScriptBezierDrag extends DragController<BezierDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<BezierDragValues>){
    if(!pattern.bezierDragTarget||pattern.dragTarget||pattern.polarDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Numeric drag requires a certified Bezier artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.bezierDragTarget.original,
      (a,b)=>Object.is(a.angle,b.angle)&&Object.is(a.length,b.length),v=>Number.isFinite(v.angle)&&Number.isFinite(v.length))
  }
}

export class TypeScriptSelectiveBetweenDrag extends DragController<StationDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],original:StationDragValues,callbacks:Callbacks<StationDragValues>){
    const motion=pattern.selective?.motion,operand=motion?.operands[0]
    if(!motion?.between||motion.polar||motion.operands.length!==1||!operand||operand.role!=='distance'&&operand.role!=='ratio'||!Object.is(original.station,observedMotionNumber(operand.original))||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Selective between motion requires a private artifact')
    super(session,pattern,wasm,geometry,callbacks,original,(a,b)=>Object.is(a.station,b.station),v=>Number.isFinite(v.station),true)
  }
}
export class TypeScriptStationDrag extends DragController<StationDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<StationDragValues>){
    if(!pattern.stationDragTarget||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.tangentDragTarget||pattern.curveSideStepTarget)throw Error('Numeric drag requires a certified station artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.stationDragTarget.original,
      (a,b)=>Object.is(a.station,b.station),v=>Number.isFinite(v.station))
  }
}

export class TypeScriptTangentDrag extends DragController<PolarDragValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<PolarDragValues>){
    if(!pattern.tangentDragTarget||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.curveSideStepTarget)throw Error('Numeric drag requires a certified tangent artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.tangentDragTarget.original,samePolar,v=>Number.isFinite(v.angle)&&Number.isFinite(v.distance))
  }
}

export class TypeScriptCurveSideStep extends DragController<CurveSideStepValues>{
  constructor(session:DragSession,pattern:PreparedPattern,wasm:Uint8Array,geometry:readonly CanvasGeometry[],callbacks:Callbacks<CurveSideStepValues>){
    if(!pattern.curveSideStepTarget||pattern.dragTarget||pattern.polarDragTarget||pattern.bezierDragTarget||pattern.stationDragTarget||pattern.tangentDragTarget)throw Error('Numeric Step requires a certified curve-side artifact')
    super(session,pattern,wasm,geometry,callbacks,pattern.curveSideStepTarget.original,(a,b)=>a.curveSide===b.curveSide&&Object.is(a.distance,b.distance),v=>Number.isFinite(v.distance))
  }
}

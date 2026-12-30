import type { CanvasGeometry, NumericDragValues, PartTrace } from '@nuinuicad/sdk/development'
import type { PreparedPattern } from '../../packages/pattern-runtime/src/contracts'
import type { PatternSession } from '../../packages/pattern-runtime/src/session'

type DragFrame = Readonly<{values:NumericDragValues;geometry:readonly CanvasGeometry[];trace:readonly PartTrace[]}>
type DragSession = Pick<PatternSession,'run'|'stop'>
type Callbacks = {
  frame:(frame:DragFrame)=>void
  complete:(frame:DragFrame)=>void
  failed:(diagnostic:string)=>void
}
const same=(a:NumericDragValues,b:NumericDragValues)=>Object.is(a.dx,b.dx)&&Object.is(a.dy,b.dy)
export const sameCanvasGeometry=(a:readonly CanvasGeometry[],b:readonly CanvasGeometry[])=>JSON.stringify(a)===JSON.stringify(b)

// The caller provides one separately certified pattern, never recompiles
// while the pointer is moving, and retains only the most recent queued input.
// No source edit or ordinary source authority exists in this controller.
export class TypeScriptNumericDrag {
  private stopped=false
  private started=false
  private busy=false
  private released=false
  private pending:NumericDragValues
  private last:DragFrame|undefined
  constructor(private readonly session:DragSession,private readonly pattern:PreparedPattern,
    private readonly wasm:Uint8Array,private readonly originalGeometry:readonly CanvasGeometry[],private readonly callbacks:Callbacks){
    if(!pattern.dragTarget)throw Error('Numeric drag requires a certified artifact')
    this.pending=pattern.dragTarget.original
  }
  start():void{
    if(this.started||this.stopped)return
    this.started=true
    void this.run(this.pattern.dragTarget!.original,true)
  }
  update(values:NumericDragValues):void{
    if(this.stopped||this.released)return
    if(!Number.isFinite(values.dx)||!Number.isFinite(values.dy)){this.fail('Invalid numeric drag values');return}
    this.pending={...values}
    this.pump()
  }
  release():void{
    if(this.stopped)return
    this.released=true
    this.pump()
  }
  cancel():void{
    if(this.stopped)return
    this.stopped=true
    this.session.stop()
  }
  private fail(diagnostic:string):void{
    if(this.stopped)return
    this.cancel()
    this.callbacks.failed(diagnostic)
  }
  private pump():void{
    if(this.stopped||!this.started||this.busy||!this.last)return
    if(!same(this.pending,this.last.values)){void this.run(this.pending,false);return}
    if(this.released){
      const frame=this.last
      this.cancel()
      this.callbacks.complete(frame)
    }
  }
  private async run(values:NumericDragValues,baseline:boolean):Promise<void>{
    this.busy=true
    try{
      const result=await this.session.run(this.pattern,this.wasm,values)
      if(this.stopped)return
      if(result.status!=='success'||!result.canvasGeometry||!result.trace||result.reuseFallback||result.sourceOutputs||result.sourceUses){
        this.fail(result.status==='error'?result.diagnostic:'Numeric drag evaluation was not certified');return
      }
      if(baseline&&!sameCanvasGeometry(result.canvasGeometry,this.originalGeometry)){this.fail('Numeric drag baseline differs from the current Canvas');return}
      this.last={values,geometry:result.canvasGeometry,trace:result.trace}
      if(!baseline)this.callbacks.frame(this.last)
    }catch(error){this.fail(String(error));return}
    finally{this.busy=false}
    this.pump()
  }
}

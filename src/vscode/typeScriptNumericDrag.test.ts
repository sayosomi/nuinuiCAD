import { describe, expect, it } from 'vitest'
import { TypeScriptNumericDrag } from './typeScriptNumericDrag'
import type { CanvasGeometry, NumericDragValues } from '@nuinuicad/sdk/development'
import type { ExecutionResult, PreparedPattern } from '../../packages/pattern-runtime/src/contracts'
const values=(dx:number,dy:number):NumericDragValues=>({dx,dy})
const geometry=(dx:number,dy:number):readonly CanvasGeometry[]=>[{kind:'point',path:['tip'],point:{x:dx,y:dy}}]
const frame=(dx:number,dy:number):Extract<ExecutionResult,{status:'success'}>=>({status:'success',value:{},canvasGeometry:geometry(dx,dy),trace:[]})
function fixture(){
  const original=values(-18,2)
  const pattern={dragTarget:{original}} as PreparedPattern
  const calls:{values:NumericDragValues;resolve:(result:ExecutionResult)=>void}[]=[]
  const completed:NumericDragValues[]=[],rendered:NumericDragValues[]=[],failures:string[]=[]
  let stops=0
  const session={
    run:(_pattern:PreparedPattern,_wasm:Uint8Array,input:unknown)=>new Promise<ExecutionResult>(resolve=>calls.push({values:input as NumericDragValues,resolve})),
    stop:()=>{stops++}
  }
  const drag=new TypeScriptNumericDrag(session,pattern,new Uint8Array(),geometry(-18,2),{
    frame:f=>rendered.push(f.values),complete:f=>completed.push(f.values),failed:d=>failures.push(d)
  })
  const finish=async(index:number,result:ExecutionResult)=>{calls[index]!.resolve(result);await Promise.resolve()}
  return {drag,calls,completed,rendered,failures,finish,stops:()=>stops}
}
describe('certified drag motion scheduling',()=>{
  it('keeps only the latest pointer input before baseline and while a move is in flight; release commits once',async()=>{
    const f=fixture()
    f.drag.start()
    f.drag.update(values(-17,3));f.drag.update(values(-16,4))
    expect(f.calls.map(c=>c.values)).toEqual([values(-18,2)])
    await f.finish(0,frame(-18,2))
    expect(f.calls.map(c=>c.values)).toEqual([values(-18,2),values(-16,4)])
    f.drag.update(values(-15,5));f.drag.update(values(-14,6));f.drag.release()
    f.drag.update(values(100,100))
    await f.finish(1,frame(-16,4))
    expect(f.calls.map(c=>c.values)).toEqual([values(-18,2),values(-16,4),values(-14,6)])
    await f.finish(2,frame(-14,6))
    expect(f.rendered).toEqual([values(-16,4),values(-14,6)])
    expect(f.completed).toEqual([values(-14,6)])
    expect(f.stops()).toBe(1)
    f.drag.release();expect(f.completed).toHaveLength(1)
  })
  it('cancels in-flight results without frame or commit',async()=>{
    const f=fixture();f.drag.start();await f.finish(0,frame(-18,2))
    f.drag.update(values(1,2));f.drag.release();f.drag.cancel()
    await f.finish(1,frame(1,2))
    expect(f.rendered).toEqual([]);expect(f.completed).toEqual([]);expect(f.stops()).toBe(1)
  })
  it('rejects a differing baseline or nontransient result instead of drawing an approximation',async()=>{
    const f=fixture();f.drag.start();f.drag.update(values(1,2))
    await f.finish(0,frame(-17,2))
    expect(f.failures).toEqual(['Numeric drag baseline differs from the current Canvas'])
    expect(f.calls).toHaveLength(1);expect(f.completed).toEqual([])
    const g=fixture();g.drag.start();await g.finish(0,{...frame(-18,2),sourceOutputs:[]})
    expect(g.failures).toEqual(['Numeric drag evaluation was not certified'])
  })
})

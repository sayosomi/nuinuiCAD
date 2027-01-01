import { describe, expect, it } from 'vitest'
import { TypeScriptNumericDrag, TypeScriptPolarDrag, TypeScriptBezierDrag, TypeScriptCurveSideStep } from './typeScriptNumericDrag'
import type { CanvasGeometry, NumericDragValues, PolarDragValues, BezierDragValues, CurveSideStepValues } from '@nuinuicad/sdk/development'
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

it('polar motion uses the same latest-frame scheduler and one release',async()=>{
  const original:PolarDragValues={angle:30,distance:-12}
  const pattern={polarDragTarget:{original}} as PreparedPattern
  const calls:{values:PolarDragValues;resolve:(result:ExecutionResult)=>void}[]=[]
  const frames:PolarDragValues[]=[],commits:PolarDragValues[]=[],errors:string[]=[]
  let stops=0
  const session={run:(_pattern:PreparedPattern,_wasm:Uint8Array,input:unknown)=>new Promise<ExecutionResult>(resolve=>calls.push({values:input as PolarDragValues,resolve})),stop:()=>{stops++}}
  const drag=new TypeScriptPolarDrag(session,pattern,new Uint8Array(),geometry(1,2),{
    frame:f=>frames.push(f.values),complete:f=>commits.push(f.values),failed:d=>errors.push(d)
  })
  drag.start()
  drag.update({angle:30,distance:-15})
  drag.update({angle:30,distance:-16})
  calls[0]!.resolve(frame(1,2));await Promise.resolve()
  expect(calls.map(c=>c.values)).toEqual([original,{angle:30,distance:-16}])
  drag.update({angle:30,distance:-18});drag.release()
  calls[1]!.resolve(frame(3,4));await Promise.resolve()
  calls[2]!.resolve(frame(5,6));await Promise.resolve()
  expect(frames).toEqual([{angle:30,distance:-16},{angle:30,distance:-18}])
  expect(commits).toEqual([{angle:30,distance:-18}]);expect(stops).toBe(1);expect(errors).toEqual([])
})

it('signed Bezier handle updates share the same latest-only scheduler',async()=>{
  const original:BezierDragValues={angle:20,length:-2}
  const pattern={bezierDragTarget:{original}} as PreparedPattern
  const calls:{values:BezierDragValues;resolve:(result:ExecutionResult)=>void}[]=[]
  const completed:BezierDragValues[]=[],frames:BezierDragValues[]=[],failures:string[]=[]
  let stops=0
  const drag=new TypeScriptBezierDrag({run:(_p,_w,input)=>new Promise(resolve=>calls.push({values:input as BezierDragValues,resolve})),stop:()=>{stops++}},
    pattern,new Uint8Array(),geometry(1,2),{frame:f=>frames.push(f.values),complete:f=>completed.push(f.values),failed:d=>failures.push(d)})
  drag.start();drag.update({angle:20,length:0});drag.update({angle:20,length:4})
  calls[0]!.resolve(frame(1,2));await Promise.resolve()
  drag.update({angle:20,length:8});drag.release()
  calls[1]!.resolve(frame(2,3));await Promise.resolve()
  calls[2]!.resolve(frame(3,4));await Promise.resolve()
  expect(calls.map(c=>c.values)).toEqual([original,{angle:20,length:4},{angle:20,length:8}])
  expect(completed).toEqual([{angle:20,length:8}]);expect(stops).toBe(1);expect(failures).toEqual([])
})

it('curve-side Step coalesces signed distance-only values and commits once',async()=>{
  const original:CurveSideStepValues={distance:-0}
  const pattern={curveSideStepTarget:{original}} as PreparedPattern
  const calls:{values:CurveSideStepValues;resolve:(result:ExecutionResult)=>void}[]=[],completed:CurveSideStepValues[]=[],failures:string[]=[]
  let stops=0
  const runner=new TypeScriptCurveSideStep({run:(_p,_w,input)=>new Promise(resolve=>calls.push({values:input as CurveSideStepValues,resolve})),stop:()=>{stops++}},pattern,new Uint8Array(),geometry(1,2),{frame:()=>{},complete:f=>completed.push(f.values),failed:d=>failures.push(d)})
  runner.start();runner.update({distance:-1});runner.update({distance:-2});runner.release()
  calls[0]!.resolve(frame(1,2));await Promise.resolve()
  calls[1]!.resolve(frame(1,4));await Promise.resolve()
  expect(calls.map(c=>c.values)).toEqual([original,{distance:-2}])
  expect(completed).toEqual([{distance:-2}]);expect(stops).toBe(1);expect(failures).toEqual([])
})

it('runs a changed choice even at identical distance and drops cancelled choice frames',async()=>{
  const original={distance:0,curveSide:'convex'} as const,next={distance:0,curveSide:'concave'} as const
  const pattern={curveSideStepTarget:{original}} as PreparedPattern
  for(const cancel of [false,true]){
    const calls:{values:unknown;resolve:(result:ExecutionResult)=>void}[]=[],completed:CurveSideStepValues[]=[]
    const runner=new TypeScriptCurveSideStep({run:(_p,_w,values)=>new Promise(resolve=>calls.push({values,resolve})),stop(){}},
      pattern,new Uint8Array(),geometry(1,2),{frame:()=>{},complete:f=>completed.push(f.values),failed:d=>{throw Error(d)}})
    runner.start();runner.update(next);runner.update(original);runner.update(next);runner.release()
    calls[0]!.resolve(frame(1,2));await Promise.resolve()
    expect(calls.map(c=>c.values)).toEqual([original,next])
    if(cancel)runner.cancel()
    calls[1]!.resolve(frame(1,2));await Promise.resolve()
    expect(completed).toEqual(cancel?[]:[next])
  }
})

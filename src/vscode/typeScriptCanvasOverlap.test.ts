import { act, fireEvent, screen } from '@testing-library/react'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PreviewViewMessage } from './typeScriptCanvas'

const {run,paint}=vi.hoisted(()=>({run:vi.fn(),paint:vi.fn()}))
vi.mock('../../packages/pattern-runtime/src/session',()=>({PatternSession:class {run=run;stop(){}}}))
vi.mock('../components/canvasRenderer',()=>({renderCanvasGeometry:paint}))
vi.mock('./VSCodeCanvasRibbonOverlay',()=>({VSCodeCanvasRibbonOverlay:()=>null}))

let generation=0
const messages:PreviewViewMessage[]=[]
const host=(data:object)=>act(()=>{window.dispatchEvent(new MessageEvent('message',{data:{generation,...data}}))})
const command=(commandId:string)=>host({type:'canvasCommand',commandId})
const selections=()=>messages.filter(m=>m.type==='selection')
const highlight=()=>paint.mock.lastCall![0].selectedElementIdSet
const first=['left','mark'],second=['right','mark'],line=['right','edge'],single=['right','solo']
const geometry=[
  {kind:'point',path:first,point:{x:0,y:0}},
  {kind:'point',path:second,point:{x:0,y:0}},
  {kind:'segment',path:line,start:{x:-20,y:0},end:{x:20,y:0}},
  {kind:'point',path:single,point:{x:0,y:20}},
  {kind:'segment',path:['piece.edge'],start:{x:-20,y:-30},end:{x:20,y:-30}},
  {kind:'segment',path:['piece','edge'],start:{x:-20,y:-30},end:{x:20,y:-30}}
]
const frames=[{site:'root',instance:'root',ordinal:0,definition:1},{site:'nested',instance:'right',ordinal:0,definition:2}]
const outputs=geometry.map(({path})=>({path,site:path.join('.'),projection:'result',frames:path[0]==='right'?frames:[],ordinal:0,instance:path[0]}))
const sites={identity:{sourceFingerprint:'test'},calls:[{id:'nested',operation:'part'},...outputs.map(o=>({id:o.site,operation:o.path===first?'offset':'point'}))]}
let canvas:HTMLCanvasElement
const key=(key:string)=>fireEvent.keyDown(canvas,{key})
function pointer(type:string,x=400,y=300,options:MouseEventInit={}){
  const event=new MouseEvent(type,{button:0,clientX:x,clientY:y,bubbles:true,...options})
  Object.assign(event,{pointerId:1})
  fireEvent(canvas,event)
}
function click(y=300,options:MouseEventInit={}){
  pointer('pointerdown',400,y,options)
  pointer('pointerup',400,y,options)
}
beforeAll(async()=>{
  vi.stubGlobal('acquireVsCodeApi',()=>({postMessage:(m:PreviewViewMessage)=>messages.push(m)}))
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}})
  document.documentElement.dataset.previewNonce='test'
  document.documentElement.dataset.previewObservation='true'
  document.body.innerHTML='<header role="status"></header><div role="alert"></div><div data-preview-viewport><canvas tabindex="0"></canvas><div data-display-root></div><div data-ribbon-root></div></div>'
  canvas=document.querySelector('canvas')!
  Object.defineProperties(canvas,{clientWidth:{value:800,configurable:true},clientHeight:{value:600},getContext:{value:()=>({setTransform:vi.fn()})},hasPointerCapture:{value:()=>false}})
  run.mockResolvedValue({status:'success',canvasGeometry:geometry,sourceOutputs:outputs,sourceUses:[]})
  await act(async()=>{await import('./typeScriptCanvas')})
})
beforeEach(async()=>{
  generation++
  messages.length=0
  host({type:'invalidate'})
  await act(async()=>{window.dispatchEvent(new MessageEvent('message',{data:{generation,type:'preview',pattern:{entry:{file:'sample',exportName:'sample'},sourceSites:sites},authority:{},wasm:[]}}))})
  host({type:'accept'})
  command('resetCanvasView')
})
afterAll(()=>{
  act(()=>{window.dispatchEvent(new Event('pagehide'))})
  document.body.replaceChildren()
  delete document.documentElement.dataset.previewNonce
  delete document.documentElement.dataset.previewObservation
  vi.unstubAllGlobals()
})
it('previews ranked actual owners, wraps keyboard and wheel over rows without zoom, and commits once',()=>{
  click()
  const rows=screen.getAllByRole('option')
  expect(rows.map(row=>row.querySelector('strong')?.textContent)).toEqual(['right.mark','left.mark','right.edge'])
  expect(rows.map(row=>row.lastElementChild?.textContent)).toEqual(['right','left','right'])
  expect(highlight()).toEqual(new Set([JSON.stringify(second)]))
  key('ArrowUp')
  expect(highlight()).toEqual(new Set([JSON.stringify(line)]))
  key('ArrowDown')
  expect(rows[0]!.getAttribute('aria-selected')).toBe('true')
  fireEvent.wheel(canvas,{deltaY:-12})
  expect(highlight()).toEqual(new Set([JSON.stringify(second)]))
  fireEvent.wheel(rows[0]!,{deltaY:-12})
  expect(highlight()).toEqual(new Set([JSON.stringify(line)]))
  fireEvent.wheel(canvas,{deltaY:2,deltaMode:1})
  key('ArrowDown')
  expect(selections()).toEqual([])
  key('Enter')
  key('Enter')
  expect(selections().map(m=>m.path)).toEqual([first])
  expect(screen.queryByRole('listbox')).toBeNull()
  click()
  fireEvent.click(screen.getAllByRole('option')[2]!)
  expect(selections().map(m=>m.path)).toEqual([first,line])
})
it('keeps null, single and instance selections intact across preview and refuses provisional commands',()=>{
  click();key('Escape')
  expect(highlight()).toEqual(new Set())
  click();key('Enter')
  click();key('ArrowDown')
  expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({available:false,instanceAvailable:false})
  command('clearCanvasSelection');command('selectInstance')
  host({type:'definitionSource',request:1})
  expect(messages.at(-1)).toMatchObject({type:'navigation'})
  expect(messages.at(-1)).not.toHaveProperty('target')
  key('Escape')
  expect(highlight()).toEqual(new Set([JSON.stringify(second)]))
  command('selectInstance')
  const group=new Set([second,line,single].map(path=>JSON.stringify(path)))
  expect(highlight()).toEqual(group)
  click();key('ArrowDown');key('Escape')
  expect(highlight()).toEqual(group)
  click();click(100)
  expect(highlight()).toEqual(group)
  expect(selections().map(m=>m.path)).toEqual([second])
})
it('retires stale rows on display, copy, pan, Pick and generation transitions, retaining Pick alternatives',()=>{
  click()
  const stale=screen.getAllByRole('option')[1]!
  command('toggleCanvasPoints')
  expect(screen.queryByRole('listbox')).toBeNull()
  click()
  expect(selections().map(m=>m.path)).toEqual([line])
  command('toggleCanvasPoints')
  click()
  fireEvent.click(stale)
  host({type:'requestReferenceCopy',request:2})
  expect(messages.at(-1)).toEqual({type:'referenceCopyChoice',generation,request:2,uses:[]})
  click();pointer('pointerdown');pointer('pointermove',405);pointer('pointerup',405)
  expect(screen.queryByRole('listbox')).toBeNull()
  command('resetCanvasView')
  click()
  host({type:'startReferencePick',request:3,kind:'point',site:'s',role:'r'})
  expect(screen.queryByRole('listbox')).toBeNull()
  click()
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path:second},alternatives:[{path:first}]})
  host({type:'finishReferencePick',request:3})
  click()
  expect(screen.getByRole('listbox')).toBeTruthy()
  host({type:'invalidate',generation:++generation})
  key('Enter')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(selections().map(m=>m.path)).toEqual([line])
})
it('preserves modifier selection and does not open on moved or cancelled gestures',()=>{
  click(280)
  click(300,{shiftKey:true})
  expect(selections().map(m=>m.path)).toEqual([single,second])
  pointer('pointerdown');pointer('pointercancel');pointer('pointerup')
  pointer('pointerdown');pointer('pointermove',404);pointer('pointerup',404)
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(selections()).toHaveLength(2)
})

it('keeps two coincident paths with the same dotted caption distinct by actual output path',()=>{
  click(330)
  const rows=screen.getAllByRole('option')
  expect(rows.map(row=>row.lastElementChild?.textContent)).toEqual(['piece','::'])
  expect(highlight()).toEqual(new Set([JSON.stringify(['piece','edge'])]))
  fireEvent.click(rows[1]!)
  expect(selections().map(m=>m.path)).toEqual([['piece.edge']])
})
it('revalidates a live row before activation even before the resize observer paints',()=>{
  click()
  const row=screen.getAllByRole('option')[0]!
  Object.defineProperty(canvas,'clientWidth',{value:700})
  try{
    fireEvent.click(row)
    expect(selections()).toEqual([])
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(highlight()).toEqual(new Set())
  }finally{
    Object.defineProperty(canvas,'clientWidth',{value:800})
  }
})

it('keeps keyboard focus on the active option and returns focus on cancellation',()=>{
  click()
  const rows=screen.getAllByRole('option')
  rows[0]!.focus()
  fireEvent.keyDown(rows[0]!,{key:'ArrowUp'})
  expect(document.activeElement).toBe(rows[2])
  fireEvent.keyDown(rows[2]!,{key:'Escape'})
  expect(document.activeElement).toBe(canvas)
  expect(selections()).toEqual([])
})
it('admits drag only for the committed editable owner, never the provisional front',()=>{
  click();key('ArrowDown');key('Enter')
  click()
  const stale=screen.getAllByRole('option')[0]!
  pointer('pointerdown');pointer('pointermove',406)
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.click(stale)
  expect(messages.filter(m=>m.type==='numericDragStart')).toMatchObject([{selected:{path:first}}])
  expect(selections().map(m=>m.path)).toEqual([first])
  pointer('pointercancel')
})

it('does not silently select a front body when an overlapping roster has missing, incomplete or duplicate actual output authority',async()=>{
  click(280)
  expect(highlight()).toEqual(new Set([JSON.stringify(single)]))
  for(const sourceOutputs of [undefined,outputs.filter(o=>o.path!==first),[...outputs,{...outputs[0]}]]){
    // New generation with an invalid/partial actual output roster. A
    // visible geometric collision alone cannot authorize an occurrence.
    generation++
    host({type:'invalidate'})
    run.mockResolvedValueOnce({status:'success',canvasGeometry:geometry,sourceOutputs,sourceUses:[]})
    await act(async()=>{window.dispatchEvent(new MessageEvent('message',{data:{generation,type:'preview',pattern:{entry:{file:'sample',exportName:'sample'},sourceSites:sites},authority:{},wasm:[]}}))})
    host({type:'accept'});command('resetCanvasView');click(280)
    const count=selections().length
    click()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(selections()).toHaveLength(count)
    expect(highlight()).toEqual(new Set([JSON.stringify(single)]))
  }
})

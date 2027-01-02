import * as fillPresentation from '../components/canvasFillPresentation'
import * as directionArrow from '../components/canvasDirectionArrow'
import * as hitTesting from '../components/DrawingCanvasHitTest'
import { createHash, webcrypto } from 'node:crypto'
import { PreviewArtifactSender } from './typeScriptPreviewArtifact'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PreviewViewMessage } from './typeScriptCanvas'

const {run,paint,returnedParts}=vi.hoisted(()=>({run:vi.fn(),paint:vi.fn(),returnedParts:vi.fn()}))
// Keep the session's actual lifecycle and opaque custody API. Only the ordinary
// synthetic Worker result and returned-Part roster are substituted for this UI test.
vi.mock('../../packages/pattern-runtime/src/session',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../packages/pattern-runtime/src/session')>()
  return {...actual,PatternSession:class extends actual.PatternSession {run=run;returnedParts=returnedParts}}
})
vi.mock('../components/canvasRenderer',()=>({renderCanvasGeometry:paint}))
vi.mock('./VSCodeCanvasRibbonOverlay',()=>({VSCodeCanvasRibbonOverlay:()=>null}))

let generation=0,epoch=0
const fixtureWasm=[0,97,115,109,1,0,0,0]
const artifactSender=new PreviewArtifactSender(createHash('sha256').update(Uint8Array.from(fixtureWasm)).digest('hex'),fixtureWasm)
const messages:PreviewViewMessage[]=[]
const host=(data:object)=>act(()=>{window.dispatchEvent(new MessageEvent('message',{data:{generation,...data}}))})
const command=(commandId:string)=>host({type:'canvasCommand',commandId})
const selections=()=>messages.filter(m=>m.type==='selection')
function answerRoster(){
  const request=messages.filter(m=>m.type==='keyboardPickRequest').at(-1)!
  host({type:'keyboardPickRoster',request:request.request,roster:request.roster,
    candidates:request.candidates.map(selected=>({selected,expressions:[selected.path.join('.')]}))})
}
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
const sites={identity:{sourceFingerprint:'test',entry:{file:'sample',exportName:'sample'}},calls:[{id:'nested',operation:'part'},...outputs.map(o=>({id:o.site,operation:o.path===first?'offset':'point'}))]}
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
  vi.stubGlobal('crypto',webcrypto)
  vi.stubGlobal('acquireVsCodeApi',()=>({postMessage:(m:PreviewViewMessage)=>messages.push(m)}))
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}})
  document.documentElement.dataset.previewNonce='test'
  document.documentElement.dataset.previewObservation='true'
  document.body.innerHTML='<header role="status"></header><div role="alert"></div><div data-preview-viewport><canvas tabindex="0"></canvas><div data-display-root></div><div data-ribbon-root></div></div>'
  canvas=document.querySelector('canvas')!
  Object.defineProperties(canvas,{clientWidth:{value:800,configurable:true},clientHeight:{value:600},getContext:{value:()=>({setTransform:vi.fn()})},hasPointerCapture:{value:()=>false}})
  run.mockResolvedValue({status:'success',canvasGeometry:geometry,sourceOutputs:outputs,sourceUses:[]})
  await act(async()=>{await import('./typeScriptCanvas')})
  const ready=messages.find(m=>m.type==='ready')
  expect(artifactSender.ready(ready?.documentId)).toBe(true)
})
beforeEach(async()=>{
  generation++
  returnedParts.mockReturnValue({
    parts:[
      {path:[],parent:-1,start:0,end:6,frames:frames.slice(0,1)},
      {path:['left'],parent:0,start:0,end:1,frames},
      {path:['right'],parent:0,start:1,end:4,frames}
    ],
    bodies:geometry.map(({path},i)=>({path,owner:i===0?1:i<4?2:0}))
  })
  await publishFixture()
})
// Use the same ordinary seed/reference protocol as the extension host. The
// Worker result is synthetic here, but byte admission and display receipts are real.
async function publishPreview(sourceSites:{identity:{sourceFingerprint:string;entry:{file:string;exportName:string}};calls:readonly unknown[]}){
  const request={generation,sourceFingerprint:sourceSites.identity.sourceFingerprint}
  artifactSender.invalidate()
  const artifact=artifactSender.offer(request)!
  const start=messages.length
  await act(async()=>{
    window.dispatchEvent(new MessageEvent('message',{data:{generation,type:'preview',
      pattern:{entry:sourceSites.identity.entry,sourceFingerprint:request.sourceFingerprint,sourceSites},authority:{},artifact}}))
    await waitFor(()=>expect(messages.slice(start).find(m=>m.type==='candidate')).toMatchObject({...request,artifactKey:artifact.key}))
  })
  host({type:'accept'})
  const receipt=messages.slice(start).find(m=>m.type==='acceptedDisplay')
  // Invalid/missing synthetic source output rosters can paint without a
  // navigation receipt; only an admitted ordinary display confirms bytes.
  if(receipt){
    expect(receipt.artifactReceipt).toEqual(artifact.key)
    expect(artifactSender.confirm(request,receipt.artifactReceipt)).toBe(true)
  }
}
async function publishFixture(){
  messages.length=0
  host({type:'invalidate'})
  host({type:'numericInteraction',epoch:++epoch,enabled:true})
  await publishPreview(sites)
  command('resetCanvasView')
}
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
  expect(document.querySelector('.overlay-selected-point-glow')).toHaveAttribute('r','9')
  expect(document.querySelector('.overlay-selected-line')).toBeNull()
  key('ArrowUp')
  expect(highlight()).toEqual(new Set([JSON.stringify(line)]))
  expect(document.querySelector('.overlay-selected-line')).toBeInTheDocument()
  expect(document.querySelector('.overlay-selected-point-glow')).toBeNull()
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
it('keeps the stationary point cursor across ordinary selection repaints only',()=>{
  canvas.focus()
  click();key('Enter')
  expect(canvas.dataset.pointCursor).toBe('grab')
  click();key('ArrowUp');spaceDown();spaceUp();key('Escape')
  expect(canvas.dataset.pointCursor).toBe('grab')
  click(280);key('Escape')
  expect(canvas.dataset.pointCursor).toBe('grab')
  pointer('pointerleave');command('resetCanvasView')
  expect(canvas.dataset.pointCursor).toBeUndefined()
  click(280);command('zoomInCanvas')
  expect(canvas.dataset.pointCursor).toBeUndefined()
  command('resetCanvasView');click(280);host({type:'invalidate'})
  expect(canvas.dataset.pointCursor).toBeUndefined()
})
it.each([280,300])('keeps the selected point cursor at y=%i after a Space tap without panning',y=>{
  canvas.focus()
  click(y)
  if(y===300)key('Enter')
  const selected=highlight()
  expect(canvas.dataset.pointCursor).toBe('grab')
  spaceDown();spaceUp()
  expect(canvas.dataset.pointCursor).toBe('grab')
  expect(highlight()).toEqual(selected)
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
it('retires stale rows on display, copy, pan, Pick and generation transitions, keeping Pick alternatives in Canvas',()=>{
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
  host({type:'startReferencePick',request:3,kind:'point',site:'s',role:'r',operation:'segment'})
  expect(screen.queryByRole('listbox')).toBeNull()
  click()
  // A click made before the roster arrives still opens the exact Canvas menu.
  answerRoster()
  expect(screen.getAllByRole('option')).toHaveLength(2)
  expect(document.querySelector('[data-reference-pick-menu-preview]')).toBeTruthy()
  key('ArrowDown');key('Escape')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(document.querySelector('[data-reference-pick-frame]')).toBeTruthy()
  click();key('Enter')
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  key('Enter')
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path:second},preferredExpression:second.join('.')})
  expect(messages.at(-1)).not.toHaveProperty('alternatives')
  host({type:'finishReferencePick',request:3})
  click()
  expect(screen.getByRole('listbox')).toBeTruthy()
  host({type:'invalidate',generation:++generation})
  key('Enter')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(selections().map(m=>m.path)).toEqual([line])
})
it('keeps ambiguous bindings in Canvas, with no write on opening, preview or Cancel',()=>{
  const open=()=>{
    host({type:'startReferencePick',request:11,operation:'segment',kind:'point',site:'s',role:'end'})
    const request=messages.filter(m=>m.type==='keyboardPickRequest').at(-1)!
    const selected=request.candidates.find(item=>item.path.at(-1)==='solo')!
    host({type:'keyboardPickRoster',request:request.request,roster:request.roster,candidates:[
      {selected,expressions:['solo','alias']},
      {selected:{...selected,ordinal:20},expressions:['wrongOccurrence']}
    ]})
    expect(document.querySelectorAll('[data-reference-pick-visuals] circle')).toHaveLength(1)
    click(280)
    expect(screen.getAllByRole('option')).toHaveLength(2)
  }
  open()
  fireEvent.click(screen.getByText('alias',{selector:'strong'}))
  expect(document.querySelector('.canvas-mode-status-current-reference')?.textContent).toBe('alias')
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  expect(document.querySelector('[data-reference-pick-frame]')).toBeNull()
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  open()
  key('ArrowDown');key('Enter')
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  key('Enter');key('Enter')
  const choices=messages.filter(m=>m.type==='referencePickChoice')
  expect(choices).toHaveLength(1)
  expect(choices[0]).toMatchObject({preferredExpression:'alias',selected:{path:single}})
})
const startPointPick=()=>{
  host({type:'startReferencePick',request:17,operation:'segment',kind:'point',site:'s',role:'end'})
  answerRoster()
}
const stagedReference=()=>document.querySelector('.canvas-mode-status-current-reference')?.textContent
const spaceDown=()=>fireEvent.keyDown(canvas,{key:' ',code:'Space'})
const spaceUp=()=>fireEvent.keyUp(canvas,{key:' ',code:'Space'})
it('uses the pointer only on available Pick hits and restores the previous cursor',()=>{
  canvas.style.cursor='crosshair'
  try{
    click(280)
    expect(canvas.dataset.pointCursor).toBe('grab')
    startPointPick()
    expect(canvas.dataset.pointCursor).toBeUndefined()
    pointer('pointermove',400,280)
    expect(canvas.style.cursor).toBe('pointer')
    pointer('pointermove',200,180)
    expect(canvas.style.cursor).toBe('crosshair')
    pointer('pointermove',400,300)
    expect(canvas.style.cursor).toBe('pointer')
    pointer('pointerleave')
    expect(canvas.style.cursor).toBe('crosshair')
    pointer('pointermove',400,280)
    pointer('pointerdown',400,280,{button:1})
    expect(canvas.style.cursor).toBe('crosshair')
    pointer('pointerup',400,280,{button:1})
    pointer('pointermove',400,280)
    expect(canvas.style.cursor).toBe('pointer')
    key('Escape')
    expect(canvas.style.cursor).toBe('crosshair')
  }finally{canvas.style.cursor=''}
})
it('commits point names and Pick highlights with the drawing during pan and zoom',()=>{
  startPointPick()
  const synced=()=>{
    const {viewport}=paint.mock.lastCall![0]
    const x=400+viewport.panX,y=300+viewport.panY-20*viewport.zoom
    const mark=Array.from(document.querySelectorAll('circle[data-pick-id]')).find(el=>el.getAttribute('data-pick-id')===JSON.stringify(single))!
    const label=Array.from(document.querySelectorAll('text[data-element-identity]')).find(el=>el.textContent===single.join('.'))!
    expect([Number(mark.getAttribute('cx')),Number(mark.getAttribute('cy'))]).toEqual([x,y])
    expect([Number(label.getAttribute('x'))-8,Number(label.getAttribute('y'))+8]).toEqual([x,y])
  }
  synced()
  pointer('pointerdown',100,100,{button:1})
  act(()=>{
    pointer('pointermove',120,110,{buttons:4})
    synced()
  })
  pointer('pointerup',120,110,{button:1})
  act(()=>{
    fireEvent.wheel(canvas,{clientX:400,clientY:300,deltaY:-100})
    synced()
  })
})
it('stages the displayed hover candidate on a Space tap',()=>{
  startPointPick()
  pointer('pointermove',400,280)
  spaceDown();spaceUp()
  expect(stagedReference()).toBe(single.join('.'))
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
})
it('consumes an outside click over a single or overlapping point without replacing the staged reference',()=>{
  startPointPick()
  click()
  click(280)
  expect(screen.queryByRole('listbox')).toBeNull()
  key('Enter')
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  click(280)
  expect(stagedReference()).toBe(single.join('.'))
  click()
  expect(screen.getByRole('listbox')).toBeTruthy()
  click()
  expect(screen.queryByRole('listbox')).toBeNull()
  key('Enter')
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path:single}})
})
it('preserves the prior draft when a Space drag begins with a Pick menu open',()=>{
  startPointPick()
  click(280);click()
  expect(screen.getByRole('listbox')).toBeTruthy()
  spaceDown()
  expect(stagedReference()).toBe(single.join('.'))
  pointer('pointerdown',100,100);pointer('pointermove',120,110);pointer('pointerup',120,110)
  spaceUp()
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(messages.filter(m=>m.type==='interaction').at(-1)?.viewport).toMatchObject({panX:20,panY:10})
  expect(stagedReference()).toBe(single.join('.'))
  key('Enter')
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path:single}})
})
it.each(['menu','keyboard'])('applies the %s candidate only on Space release and submits only on Enter',mode=>{
  startPointPick()
  if(mode==='menu')click()
  else key('ArrowDown')
  spaceDown()
  fireEvent.keyDown(canvas,{key:' ',code:'Space',repeat:true})
  expect(stagedReference()).toBeUndefined()
  spaceUp()
  const path=mode==='menu'?second:first
  expect(stagedReference()).toBe(path.join('.'))
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  key('Enter')
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path}})
})
it('drops delayed click and provisional selection on viewport or source changes',()=>{
  host({type:'startReferencePick',request:12,operation:'segment',kind:'point',site:'s',role:'end'})
  click(280)
  command('zoomInCanvas')
  answerRoster()
  key('Enter')
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  key('ArrowDown');spaceDown();spaceUp()
  expect(document.querySelector('.canvas-mode-status-current-reference')).toBeTruthy()
  host({type:'invalidate',generation:++generation})
  key('Enter')
  expect(messages.some(m=>m.type==='referencePickChoice')).toBe(false)
  expect(document.querySelector('[data-reference-pick-visuals]')).toBeNull()
})
it('applies legacy modifier overlap preview and commit without changing the prior set until confirmed',()=>{
  click(280)
  const primary=()=>paint.mock.lastCall![0].selectedElementId
  click(280,{metaKey:true});selectedPaths(single);expect(primary()).toBe(JSON.stringify(single))
  const baseline=selections().length
  click(300,{shiftKey:true})
  selectedPaths(single,second);expect(primary()).toBe(JSON.stringify(second))
  expect(selections()).toHaveLength(baseline)
  key('ArrowDown');selectedPaths(single,first);expect(primary()).toBe(JSON.stringify(first))
  key('Escape');selectedPaths(single);expect(primary()).toBe(JSON.stringify(single))
  click(300,{shiftKey:true});key('Enter')
  selectedPaths(single,second);expect(primary()).toBe(JSON.stringify(second))
  click(280,{shiftKey:true});selectedPaths(single,second);expect(primary()).toBe(JSON.stringify(single))
  click(300,{shiftKey:true});key('Enter');expect(primary()).toBe(JSON.stringify(second))
  expect(selections().at(-1)).toMatchObject({paths:[single,second],path:null})
  click(300,{ctrlKey:true,shiftKey:true});selectedPaths(single)
  key('Escape');selectedPaths(single,second);expect(primary()).toBe(JSON.stringify(second))
  click(300,{ctrlKey:true});key('Enter');selectedPaths(single);expect(primary()).toBe(JSON.stringify(single))
  expect(selections().at(-1)).toMatchObject({paths:[single],path:single})
  click(300,{metaKey:true});key('ArrowUp');key('Enter');selectedPaths(single,line)
  const count=selections().length
  click(100,{shiftKey:true});click(100,{metaKey:true})
  pointer('pointerdown',400,300,{shiftKey:true});pointer('pointerup',400,300)
  pointer('pointerdown');pointer('pointercancel');pointer('pointerup')
  pointer('pointerdown');pointer('pointermove',404);pointer('pointerup',404)
  expect(screen.queryByRole('listbox')).toBeNull()
  selectedPaths(single,line)
  expect(selections()).toHaveLength(count)
  click(280,{shiftKey:true});selectedPaths(single,line);expect(primary()).toBe(JSON.stringify(single))
  click(280,{metaKey:true});selectedPaths(line);expect(primary()).toBe(JSON.stringify(line))
  click(100);selectedPaths()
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
it('drops pre-threshold and queued drags across synthetic focus transitions without evaluating geometry',()=>{
  const evaluations=run.mock.calls.length
  const transition=()=>{
    host({type:'numericInteraction',epoch:++epoch,enabled:false})
    host({type:'numericInteraction',epoch:++epoch,enabled:true})
  }
  click();key('ArrowDown');key('Enter')
  pointer('pointerdown');transition();pointer('pointermove',406);pointer('pointerup')
  const starts=()=>messages.filter(m=>m.type==='numericDragStart')
  expect(starts()).toHaveLength(0)
  pointer('pointerdown');pointer('pointermove',406)
  const held=starts()[0]!
  expect(held).toMatchObject({generation,epoch,selected:{path:first}})
  expect(canvas.parentElement).toHaveClass('is-point-dragging')
  transition()
  expect(canvas.parentElement).not.toHaveClass('is-point-dragging')
  host({type:'startNumericStep',epoch:held.epoch,request:33,site:first.join('.'),role:'dx',delta:1})
  expect(starts()).toHaveLength(1)
  pointer('pointerdown');pointer('pointermove',406)
  const fresh=starts()[1]!
  expect(fresh).toMatchObject({generation,epoch,selected:{path:first}})
  host({type:'finishNumericDrag',epoch:held.epoch,request:fresh.request})
  pointer('pointercancel')
  expect(messages.filter(m=>m.type==='numericDragCancelled')).toEqual([
    {type:'numericDragCancelled',generation,epoch,request:fresh.request}
  ])
  expect(run.mock.calls.length).toBe(evaluations)
})
it('binds Step to its initiating epoch and keeps a claimed display until exact cleanup',()=>{
  host({type:'startNumericStep',epoch,request:33,site:first.join('.'),role:'dx',delta:1})
  const start=messages.find(m=>m.type==='numericDragStart')!
  expect(start).toMatchObject({generation,epoch,stepRequest:33})
  host({type:'numericInteraction',epoch:++epoch,enabled:false,claimed:start.request})
  host({type:'numericInteraction',epoch:++epoch,enabled:true,claimed:start.request})
  host({type:'startNumericStep',epoch,request:34,site:first.join('.'),role:'dx',delta:1})
  expect(messages).toContainEqual({type:'numericStepUnavailable',epoch,generation,request:34})
  host({type:'finishNumericDrag',epoch:start.epoch,request:start.request})
  host({type:'startNumericStep',epoch,request:35,site:first.join('.'),role:'dx',delta:1})
  expect(messages.filter(m=>m.type==='numericDragStart').at(-1)).toMatchObject({generation,epoch,stepRequest:35})
})
it('reports stable selected Source identity during drag retirement without offering commands',()=>{
  canvas.focus()
  click();key('ArrowDown');key('Enter')
  const reports=()=>messages.filter(m=>m.type==='selectionAvailability')
  const exact={path:first,site:first.join('.')}
  expect(reports().at(-1)).toMatchObject({available:true,targets:[exact]})
  pointer('pointerdown');pointer('pointermove',406)
  const started=messages.find(m=>m.type==='numericDragStart')!
  expect(started.selected).toMatchObject(exact)
  expect(reports().at(-1)).toMatchObject({available:false,targets:[exact]})
  host({type:'finishNumericDrag',epoch:started.epoch,request:started.request})
  pointer('pointerup',406)
  expect(reports().at(-1)).toMatchObject({available:true,targets:[exact]})
  command('clearCanvasSelection')
  expect(reports().at(-1)).toMatchObject({available:false,targets:[]})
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
  expect(canvas.parentElement).toHaveClass('is-point-dragging')
  pointer('pointercancel')
  expect(canvas.parentElement).not.toHaveClass('is-point-dragging')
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
    await publishPreview(sites);command('resetCanvasView');click(280)
    const count=selections().length
    click()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(selections()).toHaveLength(count)
    expect(highlight()).toEqual(new Set([JSON.stringify(single)]))
  }
})

const rectangle=(from:number,to:number,options:MouseEventInit={},y=300)=>{
  pointer('pointerdown',from,y-12,options)
  pointer('pointermove',to,y+12)
  pointer('pointerup',to,y+12)
}
const selectedPaths=(...paths:string[][])=>expect(highlight()).toEqual(new Set(paths.map(p=>JSON.stringify(p))))

it('selects exact displayed paths by direction and press modifiers without inventing a Source owner',()=>{
  rectangle(388,412)
  selectedPaths(first,second)
  expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({available:true,instanceAvailable:false})
  host({type:'definitionSource',request:4})
  expect(messages.at(-1)).toMatchObject({type:'navigation',target:undefined})
  click();key('ArrowDown');key('Escape')
  selectedPaths(first,second)
  rectangle(412,388,{shiftKey:true})
  selectedPaths(first,second,line)
  rectangle(388,412,{ctrlKey:true,shiftKey:true})
  selectedPaths(line)
  rectangle(412,388,{metaKey:true})
  selectedPaths(first,second)
  rectangle(365,435,{},330)
  selectedPaths(['piece.edge'],['piece','edge'])
  rectangle(100,130,{shiftKey:true})
  selectedPaths(['piece.edge'],['piece','edge'])
  rectangle(100,130)
  selectedPaths()
  command('toggleCanvasPoints')
  rectangle(412,388)
  selectedPaths(line)
  command('toggleCanvasPoints')
  expect(messages.some(m=>m.type==='numericDragStart'||m.type==='referencePickChoice')).toBe(false)
})

it('retires the live rectangle without disturbing the committed set or accepting a delayed release',()=>{
  canvas.focus()
  rectangle(365,435)
  const overlay=()=>document.querySelector('[data-canvas-rectangle-selection]')
  for(const cancel of [()=>key('Escape'),()=>fireEvent.blur(canvas),()=>pointer('pointercancel'),()=>pointer('lostpointercapture')]){
    pointer('pointerdown',430,288)
    pointer('pointermove',410,312)
    expect(overlay()?.getAttribute('stroke-dasharray')).toBe('6 4')
    expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({available:false})
    cancel()
    pointer('pointerup',410,312)
    expect(overlay()).toBeNull()
    selectedPaths(first,second,line)
    expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({available:true})
  }
  pointer('pointerdown',350,260);pointer('pointermove',450,350)
  expect(overlay()?.getAttribute('data-canvas-rectangle-selection')).toBe('window')
  generation++;host({type:'invalidate'})
  pointer('pointerup',450,350)
  expect(overlay()).toBeNull()
  selectedPaths()
  expect(selections()).toHaveLength(1)
})

it('keeps actual offset and offset-derived joined runs disconnected through screen projection',async()=>{
  const segment=(x:number)=>({kind:'line',start:{x,y:0},end:{x:x+20,y:0},length:20})
  const segments=[segment(-60),segment(40)]
  const bodies=['offsetLine','joinedPath'].map(kind=>({kind,path:[kind],segments,offsetDerived:true,
    start:segments[0]!.start,end:segments[1]!.end,length:40,closed:false,startTangentAngleDeg:0,endTangentAngleDeg:0}))
  generation++;host({type:'invalidate'})
  run.mockResolvedValueOnce({status:'success',canvasGeometry:bodies,sourceOutputs:[],sourceUses:[]})
  await publishPreview(sites);command('resetCanvasView')
  rectangle(320,480);selectedPaths(['offsetLine'],['joinedPath'])
  rectangle(415,385);selectedPaths()
  rectangle(455,445);selectedPaths(['offsetLine'],['joinedPath'])
  rectangle(430,475);selectedPaths()
})

it('keeps pan and Pick distinct and retires an uncommitted rectangle before a Pick',()=>{
  canvas.focus()
  rectangle(365,435)
  for(const button of [0,1]){
    if(!button)fireEvent.keyDown(canvas,{key:' ',code:'Space'})
    pointer('pointerdown',100,100,{button})
    pointer('pointermove',120,110)
    expect(document.querySelector('[data-canvas-rectangle-selection]')).toBeNull()
    pointer('pointerup',120,110,{button})
    if(!button)fireEvent.keyUp(canvas,{key:' ',code:'Space'})
    expect(messages.filter(m=>m.type==='interaction').at(-1)?.viewport).toMatchObject({panX:20,panY:10})
    command('resetCanvasView')
    selectedPaths(first,second,line)
  }
  pointer('pointerdown',100,100);pointer('pointermove',108,100)
  expect(document.querySelector('[data-canvas-rectangle-selection]')).not.toBeNull()
  host({type:'startReferencePick',request:10,kind:'point',site:'s',role:'r',operation:'segment'})
  pointer('pointerup',108,100)
  expect(document.querySelector('[data-canvas-rectangle-selection]')).toBeNull()
  selectedPaths(first,second,line)
  answerRoster()
  click(280)
  expect(messages.at(-1)).toMatchObject({type:'referencePickStatus',status:'staged'})
  key('Enter')
  expect(messages.at(-1)).toMatchObject({type:'referencePickChoice',selected:{path:single}})
  selectedPaths(single)
  host({type:'finishReferencePick',request:10})
})

it('rectangle collection excludes nested automatic path projections but retains real independently returned points',async()=>{
  const {rectangleBodyPaths,rectangleSelection,canvasSelection}=await import('./typeScriptCanvasSelection')
  const items=[
    {kind:'segment' as const,path:['body'],start:{x:0,y:0},end:{x:10,y:0}},
    {kind:'point' as const,path:['body','start'],point:{x:0,y:0}},
    {kind:'point' as const,path:['body','end'],point:{x:10,y:0}},
    {kind:'point' as const,path:['alias'],point:{x:0,y:0}},
    {kind:'point' as const,path:['body.start'],point:{x:0,y:0}},
    {kind:'point' as const,path:['nested','start'],point:{x:0,y:0}},
  ]
  const paths=new Map(items.map(item=>[JSON.stringify(item.path),item.path]))
  const bodies=rectangleBodyPaths(items,paths)
  expect([...bodies.values()]).toEqual([['body'],['alias'],['body.start'],['nested','start']])
  const explicit=canvasSelection([['body','start']])
  const members=[JSON.stringify(['body']),JSON.stringify(['body','start'])].filter(id=>bodies.has(id))
  expect(rectangleSelection(explicit,paths,members,'add').paths).toEqual([['body','start'],['body']])
  expect(rectangleSelection(explicit,paths,members,'replace').paths).toEqual([['body']])
})

it('direct ordinary click changes primary without expanding single-output authority, and rectangle add retains primary',async()=>{
  const {canvasSelection,clickSelection,rectangleSelection}=await import('./typeScriptCanvasSelection')
  const a=['a'],b=['b'],c=['c'],visible=new Map([a,b,c].map(p=>[JSON.stringify(p),p]))
  let state=canvasSelection([a])
  state=clickSelection(state,a,'toggle')
  expect(state.paths).toEqual([a]);expect(state.single).toBe(JSON.stringify(a))
  state=clickSelection(state,b,'add')
  expect(state.paths).toEqual([a,b]);expect(state.primary).toBe(JSON.stringify(b));expect(state.single).toBeNull()
  state=rectangleSelection(state,visible,[JSON.stringify(c)],'add')
  expect(state.primary).toBe(JSON.stringify(b));expect(state.single).toBeNull()
  state=rectangleSelection(state,visible,[JSON.stringify(b)],'toggle')
  expect(state.primary).toBe(JSON.stringify(a));expect(state.paths).toEqual([a,c])
})

const hoveredLabels=()=>Array.from(document.querySelectorAll('.overlay-element-identity-hovered'),el=>el.getAttribute('data-element-identity'))
const hoverRows=()=>Array.from(document.querySelectorAll('.canvas-hover-identity-candidate-menu [role=option]'),el=>[el.firstElementChild?.textContent,el.lastElementChild?.textContent])
function hoverFrames(){
  const callbacks:FrameRequestCallback[]=[]
  const raf=vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>callbacks.push(cb))
  return {callbacks,flush:(index=callbacks.length-1)=>act(()=>callbacks[index]!(0)),restore:()=>raf.mockRestore()}
}
it('suspends names on Space but tracks point cursors up to a real pan or leave',()=>{
  const frames=hoverFrames()
  canvas.focus()
  try{
    pointer('pointermove');frames.flush()
    expect(hoverRows()).toHaveLength(1)
    pointer('pointermove',400,280);spaceDown();frames.flush()
    expect(hoverRows()).toEqual([])
    expect(hoveredLabels()).toEqual([])
    expect(canvas.dataset.pointCursor).toBe('grab')
    pointer('pointermove',120,160);frames.flush()
    expect(canvas.dataset.pointCursor).toBeUndefined()
    pointer('pointermove');spaceUp();frames.flush()
    expect(canvas.dataset.pointCursor).toBe('grab')
    expect(hoverRows()).toEqual([])
    pointer('pointermove');frames.flush()
    expect(hoverRows()).toHaveLength(1)
    spaceDown();pointer('pointerleave');spaceUp()
    expect(canvas.dataset.pointCursor).toBeUndefined()
    click();pointer('pointermove');frames.flush()
    expect(hoverRows()).toEqual([])
    key('Enter')
    expect(canvas.dataset.pointCursor).toBe('grab')
    spaceDown();pointer('pointerdown')
    expect(canvas.dataset.pointCursor).toBeUndefined()
    pointer('pointermove',425,320,{buttons:1});pointer('pointerup',425,320);spaceUp()
    expect(canvas.dataset.pointCursor).toBeUndefined()
  }finally{spaceUp();frames.restore()}
})
it('uses the last queued pointer when Escape repaints before the hover frame',()=>{
  const frames=hoverFrames()
  canvas.focus()
  try{
    click(280)
    pointer('pointermove',400,280);pointer('pointermove',120,160)
    key('Escape')
    expect(canvas.dataset.pointCursor).toBeUndefined()
    frames.flush()
    expect(canvas.dataset.pointCursor).toBeUndefined()
    click(280)
    pointer('pointermove',120,160);frames.flush()
    pointer('pointermove',400,280)
    key('Escape')
    expect(canvas.dataset.pointCursor).toBe('grab')
    frames.flush()
    expect(canvas.dataset.pointCursor).toBe('grab')
    expect(hoveredLabels()).toEqual([])
    pointer('pointermove',400,280);pointer('pointerleave');command('resetCanvasView')
    frames.flush()
    expect(canvas.dataset.pointCursor).toBeUndefined()
  }finally{frames.restore()}
})
it('coalesces passive moves and retains coincident actual owners without messages or canvas redraw',()=>{
  const frames=hoverFrames()
  try{
    const count=messages.length,draws=paint.mock.calls.length
    pointer('pointermove',400,280);pointer('pointermove')
    expect(frames.callbacks).toHaveLength(1)
    frames.flush()
    expect(hoveredLabels()).toEqual([JSON.stringify(first),JSON.stringify(second)])
    expect(hoverRows()).toEqual([['right.edge','line · right']])
    pointer('pointermove',400,330);frames.flush()
    expect(hoverRows()).toEqual([['piece.edge','line · piece'],['piece.edge','line · ::']])
    pointer('pointerleave')
    expect(hoverRows()).toEqual([])
    expect(messages).toHaveLength(count)
    expect(paint.mock.calls).toHaveLength(draws)
    command('toggleCanvasPointNames')
    try{
      pointer('pointermove');frames.flush()
      expect(hoverRows().map(r=>r[0])).toEqual(['right.mark','left.mark','right.edge'])
      pointer('pointermove',400,280);frames.flush()
      expect(hoveredLabels()).toEqual([JSON.stringify(single)])
      expect(hoverRows()).toEqual([])
    }finally{command('toggleCanvasPointNames')}
  }finally{frames.restore()}
})
it('retires painted and pending hover on visibility, viewport, overlap, pick and generation changes',()=>{
  const frames=hoverFrames()
  try{
    pointer('pointermove');frames.flush()
    expect(hoverRows()).toHaveLength(1)
    pointer('pointermove')
    command('toggleCanvasPoints')
    try{
      expect(hoveredLabels()).toEqual([])
      pointer('pointermove')
      frames.flush(1)
      expect(hoveredLabels()).toEqual([])
      frames.flush()
      expect(hoveredLabels()).toEqual([JSON.stringify(line)])
      command('resetCanvasView')
      expect(hoveredLabels()).toEqual([])
    }finally{command('toggleCanvasPoints')}
    click();pointer('pointermove')
    expect(hoverRows()).toEqual([])
    key('Escape')
    host({type:'startReferencePick',request:9,kind:'point',site:'s',role:'r',operation:'segment'})
    const count=frames.callbacks.length
    pointer('pointermove')
    expect(frames.callbacks).toHaveLength(count)
    host({type:'finishReferencePick',request:9})
    pointer('pointermove')
    host({type:'invalidate',generation:++generation})
    frames.flush()
    expect(hoveredLabels()).toEqual([])
    expect(hoverRows()).toEqual([])
    expect(selections()).toEqual([])
  }finally{frames.restore()}
})
it('emphasizes the primary without repeating it in a passive menu and cancels on pan or resize',()=>{
  const frames=hoverFrames()
  try{
    click();key('Enter')
    pointer('pointermove');frames.flush()
    expect(hoveredLabels()).toEqual([JSON.stringify(second)])
    expect(document.querySelector('[data-element-identity=\'["left","mark"]\']')).toHaveAttribute('visibility','hidden')
    expect(document.querySelector('[data-element-identity=\'["right","mark"]\']')).not.toHaveAttribute('visibility','hidden')
    expect(hoverRows().map(r=>r[0])).toEqual(['left.mark','right.edge'])
    command('toggleCanvasPointNames')
    try{
      pointer('pointermove');frames.flush()
      expect(hoveredLabels()).toEqual([JSON.stringify(second)])
      expect(hoverRows().map(r=>r[0])).toEqual(['left.mark','right.edge'])
      pointer('pointerdown',400,300,{button:1})
      expect(hoverRows()).toEqual([])
      const count=frames.callbacks.length
      pointer('pointermove',410)
      expect(frames.callbacks).toHaveLength(count)
      pointer('pointerup',410,300,{button:1})
      command('resetCanvasView')
      pointer('pointermove')
      Object.defineProperty(canvas,'clientWidth',{value:820})
      frames.flush()
      expect(hoveredLabels()).toEqual([])
      expect(hoverRows()).toEqual([])
      expect(selections().map(m=>m.path)).toEqual([second])
    }finally{
      Object.defineProperty(canvas,'clientWidth',{value:800})
      command('toggleCanvasPointNames')
    }
  }finally{frames.restore()}
})

it('reuses committed geometry, curve samples and draggable resolution across changed hover sets',async()=>{
  const a=['A'],b=['B'],start=vi.fn(()=>({x:100,y:100})),operation=vi.fn(()=>'offset')
  const bodies=[
    {kind:'point',path:a,point:{x:0,y:0}},{kind:'point',path:b,point:{x:50,y:0}},
    {kind:'segment',path:['far'],get start(){return start()},end:{x:180,y:100}},
    {kind:'bezier',path:['curve'],segments:[{start:{x:0,y:80},control1:{x:20,y:80},control2:{x:60,y:80},end:{x:80,y:80}}]}
  ]
  const sourceSites={...sites,calls:[{id:'A',get operation(){return operation()}}]}
  generation++;host({type:'invalidate'})
  run.mockResolvedValueOnce({status:'success',canvasGeometry:bodies,sourceOutputs:[{...outputs[0],site:'A',path:a}],sourceUses:[]})
  await publishPreview(sourceSites);command('resetCanvasView')
  command('toggleCanvasGeometryNames');command('toggleCanvasDirectionArrows');command('toggleCanvasDraggableTargets')
  const request=messages.find(m=>m.type==='draggableRosterRequest')
  const frames=hoverFrames(),sample=vi.spyOn(hitTesting,'sampleBezierCurveScreenPoints')
  const arrow=vi.spyOn(directionArrow,'canvasDirectionArrowGeometryForPath')
  const midpoint=vi.spyOn(hitTesting,'screenSpaceCumulativeLengthMidpoint')
  const counters=[start,sample,operation,arrow,midpoint]
  const work=()=>counters.map(counter=>counter.mock.calls.length)
  const reset=()=>counters.forEach(counter=>counter.mockClear())
  const move=(x:number,y:number,name:string)=>{
    pointer('pointermove',x,y);frames.flush()
    expect(hoveredLabels()).toEqual([JSON.stringify([name])])
    expect(document.querySelector('.overlay-element-identity-hovered')?.textContent).toBe(name)
  }
  try{
    reset()
    host({type:'draggableRoster',request:request?.request,paths:[a]})
    expect(work()).toEqual([1,1,1,2,2])
    expect(document.querySelector('[data-draggable-point]')?.getAttribute('data-draggable-point')).toBe(JSON.stringify(a))
    expect(document.querySelector('[data-canvas-direction-arrow]')).toBeInTheDocument()
    const count=messages.length
    move(400,300,'A')
    expect(canvas.dataset.pointCursor).toBe('grab')
    expect(work()).toEqual([1,1,1,2,2])
    reset()
    move(450,300,'B')
    expect(canvas.dataset.pointCursor).toBe('default')
    move(440,220,'curve')
    expect(canvas.dataset.pointCursor).toBeUndefined()
    move(400,300,'A')
    expect(work()).toEqual([0,0,0,0,0])
    expect(messages).toHaveLength(count)
    pointer('pointermove',450,300)
    command('zoomInCanvas')
    frames.flush()
    expect(hoveredLabels()).toEqual([])
    expect(work()).toEqual([1,1,1,2,2])
    move(400,300,'A')
    expect(work()).toEqual([1,1,1,2,2])
    reset()
    pointer('pointerleave')
    expect(canvas.dataset.pointCursor).toBeUndefined()
    move(400,300,'A')
    expect(work()).toEqual([0,0,0,0,0])
    command('toggleCanvasGeometryNames')
    try{
      expect(hoveredLabels()).toEqual([])
      expect(work()).toEqual([1,1,1,2,0])
      command('resetCanvasView')
      reset()
      move(440,220,'curve');move(450,300,'B')
      expect(document.querySelector('[data-element-identity=\'["curve"]\']')).toBeNull()
      expect(work()).toEqual([0,0,0,0,1])
    }finally{command('toggleCanvasGeometryNames')}
  }finally{
    frames.restore();sample.mockRestore();arrow.mockRestore();midpoint.mockRestore()
    command('toggleCanvasDraggableTargets');command('toggleCanvasDirectionArrows');command('toggleCanvasGeometryNames')
  }
})

it('keeps a one-body range logical, refuses source and instance authority and replaces it on click',()=>{
  const runs=run.mock.calls.length
  click();key('ArrowDown');key('Enter')
  expect(selections().at(-1)?.path).toEqual(first)
  command('selectParentGroup')
  expect(messages.at(-1)).toMatchObject({type:'rangeSelection',part:['left'],paths:[first]})
  const frame=document.querySelector('[data-belonging-range-frame]')!
  expect(frame.getAttribute('data-belonging-range-frame')).toBe(JSON.stringify(['left']))
  expect(frame.querySelector('rect')).toHaveAttribute('width','16')
  expect(frame.querySelector('text')).toHaveTextContent('left')
  expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({available:true,instanceAvailable:false,rangeAvailable:false})
  host({type:'definitionSource',request:70})
  expect(messages.at(-1)).toMatchObject({type:'navigation',request:70,target:undefined})
  command('selectParentGroup');command('selectInstance')
  expect(messages.filter(m=>m.type==='rangeSelection')).toHaveLength(1)
  click();key('Enter')
  expect(frame.isConnected).toBe(false)
  expect(run.mock.calls).toHaveLength(runs)
})
it('projects only visible bodies, blocks pending gestures and retires on point visibility, Pick and invalidation',()=>{
  const frame=()=>document.querySelector('[data-belonging-range-frame]')
  command('toggleCanvasPoints')
  try{
    click()
    expect(selections().at(-1)?.path).toEqual(line)
    pointer('pointerdown',20,20)
    command('selectParentGroup')
    expect(frame()).toBeNull()
    pointer('pointercancel',20,20)
    command('selectParentGroup')
    expect(frame()).not.toBeNull()
    expect(highlight()).toEqual(new Set([JSON.stringify(line)]))
  }finally{command('toggleCanvasPoints')}
  expect(frame()).toBeNull()
  click();key('Enter');command('selectParentGroup')
  expect(frame()).not.toBeNull()
  host({type:'startReferencePick',request:71,kind:'point',site:'s',role:'r',operation:'segment'})
  expect(frame()).toBeNull()
  host({type:'finishReferencePick',request:71})
  click();key('Enter');command('selectParentGroup')
  expect(frame()).not.toBeNull()
  host({type:'invalidate'})
  command('selectParentGroup')
  expect(frame()).toBeNull()
  expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)).toMatchObject({rangeAvailable:false})
})


it('keeps the committed single context target on a blank right click and cancels provisional overlap first',()=>{
  click(280)
  selectedPaths(single)
  const before=selections().length
  fireEvent.contextMenu(canvas,{clientX:100,clientY:120})
  expect(JSON.parse(canvas.dataset.vscodeContext!)).toMatchObject({webviewSection:'selection-blank','nuinuiCAD.tsCanvasContextSingleTarget':true})
  expect(selections()).toHaveLength(before)
  click();expect(screen.getByRole('listbox')).toBeInTheDocument()
  fireEvent.contextMenu(canvas,{clientX:100,clientY:120})
  expect(screen.queryByRole('listbox')).toBeNull()
  selectedPaths(single)
  expect(JSON.parse(canvas.dataset.vscodeContext!)).toMatchObject({webviewSection:'selection-blank','nuinuiCAD.tsCanvasContextSingleTarget':true})
  expect(selections()).toHaveLength(before)
  rectangle(388,412)
  selectedPaths(first,second)
  fireEvent.contextMenu(canvas,{clientX:100,clientY:120})
  expect(JSON.parse(canvas.dataset.vscodeContext!)).toMatchObject({webviewSection:'selection-blank','nuinuiCAD.tsCanvasContextSingleTarget':false})
})

it('chooses a forwarded range once and expands across equal-coordinate siblings',async()=>{
  returnedParts.mockReturnValue({...returnedParts(),groups:{
    aliases:[{id:0,path:['forward']},{id:0,path:['left','outline']},{id:1,path:['pair']}],
    members:[[0],[0,1]]
  }})
  generation++
  await publishFixture()
  click();key('ArrowDown');key('Enter')
  command('selectParentGroup')
  const cancelled=messages.filter(m=>m.type==='chooseRange').at(-1)!
  host({type:'rangeChoice',request:cancelled.request})
  expect(highlight()).toEqual(new Set([JSON.stringify(first)]))
  command('selectParentGroup')
  const choice=messages.filter(m=>m.type==='chooseRange').at(-1)!
  expect(choice.request).not.toBe(cancelled.request)
  expect(choice.labels).toEqual(['Part · left','Group · forward','Group · pair'])
  expect(messages.some(m=>m.type==='rangeSelection')).toBe(false)
  host({type:'rangeChoice',request:choice.request,index:1})
  expect(messages.at(-1)).toMatchObject({type:'rangeSelection',group:['forward'],paths:[first]})
  expect(document.querySelector('[data-belonging-range-frame] text')).toHaveTextContent('forward')
  host({type:'definitionSource',request:71})
  expect(messages.at(-1)).toMatchObject({type:'navigation',target:undefined})
  command('selectParentGroup')
  expect(messages.at(-1)).toMatchObject({type:'rangeSelection',group:['pair'],paths:[first,second]})
  expect(messages.filter(m=>m.type==='selectionAvailability').at(-1)?.rangeAvailable).toBe(false)
  key('Escape')
  expect(document.querySelector('[data-belonging-range-frame]')).toBeNull()
})

it('does not edit a nearby point after an explicit overlapping non-point body choice',async()=>{
  const curvePath=['curve'],pointPath=['mark'],linePath=['line']
  const bodies=[
    {kind:'bezier',path:curvePath,segments:[{start:{x:-20,y:10},control1:{x:0,y:0},control2:{x:10,y:20},end:{x:20,y:10}}]},
    {kind:'point',path:pointPath,point:{x:0,y:0}},
    {kind:'segment',path:linePath,start:{x:-20,y:0},end:{x:20,y:0}}
  ]
  const actualOutputs=bodies.map((item,i)=>({path:item.path,site:'site'+i,projection:'result',frames:[],ordinal:0,instance:'root'}))
  const actualSites={identity:{sourceFingerprint:'test',entry:{file:'sample',exportName:'sample'}},calls:actualOutputs.map((o,i)=>({id:o.site,operation:['bezier','point','segment'][i]}))}
  generation++
  host({type:'invalidate'})
  run.mockResolvedValueOnce({status:'success',canvasGeometry:bodies,sourceOutputs:actualOutputs,sourceUses:[],sourceInspections:[]})
  await publishPreview(actualSites);command('resetCanvasView')
  command('toggleCanvasDraggableTargets')
  const request=[...messages].reverse().find(m=>m.type==='bezierRosterRequest')
  expect(request?.type).toBe('bezierRosterRequest')
  if(request?.type!=='bezierRosterRequest')throw Error('No active roster')
  host({type:'bezierRoster',request:request.request,handles:[{path:curvePath,handle:'startLength'}]})
  pointer('pointerdown');pointer('pointerup')
  const row=screen.getAllByRole('option').find(x=>x.textContent?.includes('line'))
  expect(row).toBeDefined()
  fireEvent.click(row!)
  expect(selections().at(-1)?.path).toEqual(linePath)
  const before=messages.filter(m=>m.type==='numericDragStart').length
  pointer('pointerdown');pointer('pointermove',420,310,{buttons:1});pointer('pointerup',420,310)
  expect(messages.filter(m=>m.type==='numericDragStart')).toHaveLength(before)
  command('toggleCanvasDraggableTargets')
})

it('previews cumulative expression Step values and releases only the last consumed argument',async()=>{
  const request=88
  host({type:'startNumericStep',epoch,request,site:first.join('.'),role:'dx',delta:1})
  const start=messages.find(m=>m.type==='numericDragStart')!
  const pattern={dragTarget:{original:{dx:2,dy:0},writable:['dx'],expressionStep:{literal:{role:'dx'}}}}
  const prepare={type:'prepareNumericDrag',request:start.request,pattern,authority:{},wasm:[]}
  const count=run.mock.calls.length
  host({...prepare,epoch:epoch-1})
  expect(run.mock.calls).toHaveLength(count)
  const result=(x:number)=>({status:'success',trace:[],consumed:x,stepOperands:[x,0],
    canvasGeometry:geometry.map((g,i)=>i?g:{...g,point:{x:x-6,y:0}})})
  run.mockResolvedValueOnce(result(6)).mockResolvedValueOnce(result(9)).mockResolvedValueOnce(result(12)).mockResolvedValueOnce(result(198))
  await act(async()=>{host({...prepare,epoch})})
  expect(messages.filter(m=>m.type==='numericDragFrame')).toMatchObject([{values:{dx:3},geometry:result(9).canvasGeometry}])
  await act(async()=>{
    for(let delta=2;delta<=64;delta++)host({type:'updateNumericStep',epoch,request,delta})
    host({type:'releaseNumericStep',epoch,request,delta:64})
  })
  expect(run.mock.calls.slice(count).map(call=>call[2])).toEqual([{dx:2,dy:0},{dx:3,dy:0},{dx:4,dy:0},{dx:66,dy:0}])
  expect(messages.filter(m=>m.type==='numericDragCommit')).toMatchObject([{epoch,values:{dx:66},consumed:198,stepOperands:[198,0],geometry:result(198).canvasGeometry}])
})

it('sends complete selected pair producer censuses for mouse alternatives and keyboard without unrelated rows',async()=>{
  generation++
  host({type:'invalidate'})
  const a=['pieces','near'],b=['other','first'],c=['independent']
  const bodies=[a,b,c].map((path,i)=>({kind:'segment',path,start:{x:-20,y:i===2?30:0},end:{x:20,y:i===2?30:0}}))
  const candidates=[a,b,c].map((path,i)=>({path,site:['split','edge','independent'][i],projection:['near','first','result'][i],frames:[],ordinal:0,instance:'root'}))
  const actualSites={identity:{sourceFingerprint:'test',entry:{file:'sample',exportName:'sample'}},calls:[{id:'target',operation:'reverse'},{id:'split',operation:'split'},{id:'edge',operation:'edge'},{id:'independent',operation:'segment'},{id:'unused',operation:'corner'}]}
  // Synthetic accepted data only exercises transport selection. The actual
  // Worker/Host tests prove construction roles, shape and binding identity.
  const row=(site:string,role:string,ordinal=0)=>({target:{site,ordinal,projection:'result',instance:'root',frames:[]},role})
  const target=row('target','path'),split=[row('split','source'),row('split','at'),row('split','source',1),row('split','at',1)],edge=[row('edge','line1'),row('edge','line2')]
  const evidence=[row('unused','line1'),...split,target,row('independent','start'),...edge,row('target','unrelated'),row('unused','line2')]
  run.mockResolvedValueOnce({status:'success',canvasGeometry:bodies,sourceOutputs:candidates,sourceUses:evidence})
  await publishPreview(actualSites);command('resetCanvasView')
  const wanted=[...split,target,...edge]
  host({type:'startReferencePick',request:90,kind:'path',site:'target',role:'path',operation:'reverse'})
  expect(messages.filter(m=>m.type==='keyboardPickRequest').at(-1)).toMatchObject({request:90,uses:wanted})
  answerRoster()
  click()
  fireEvent.click(screen.getByText('pieces.near',{selector:'strong'}))
  key('Enter')
  expect(messages.filter(m=>m.type==='referencePickChoice').at(-1)).toMatchObject({request:90,uses:[...split,target]})
  host({type:'finishReferencePick',request:90})
  host({type:'startReferencePick',request:91,kind:'path',site:'target',role:'path',operation:'reverse'})
  canvas.focus();key('ArrowDown')
  expect(messages.filter(m=>m.type==='keyboardPickRequest').at(-1)).toMatchObject({request:91,uses:wanted})
  host({type:'finishReferencePick',request:91})
})

it('paints certified Style on the exact body alias and preserves it across presentation-only viewport changes',async()=>{
  generation++
  host({type:'invalidate'})
  const bodies=geometry.map(({path},i)=>({path,owner:i===0?1:i<4?2:0,object:i<2?10:i+10}))
  returnedParts.mockReturnValueOnce({parts:[
    {path:[],parent:-1,start:0,end:6,frames:frames.slice(0,1)},
    {path:['left'],parent:0,start:0,end:1,frames},
    {path:['right'],parent:0,start:1,end:4,frames}
  ],bodies,styles:[{site:'style',ownerPath:['left'],path:first,order:0,properties:{widthPx:0,color:'#ff0000'},members:[0]}]})
  await publishPreview(sites)
  const stroke=paint.mock.lastCall![0].effectiveDrawingModifierStrokes
  expect(stroke.get(JSON.stringify(first))).toEqual({widthPx:0,style:'solid',color:{kind:'fixed',hex:'#ff0000'}})
  expect(stroke.get(JSON.stringify(second))).toBeUndefined()
  const evaluations=run.mock.calls.length
  command('zoomInCanvas');command('zoomOutCanvas')
  expect(paint.mock.lastCall![0].effectiveDrawingModifierStrokes).toBe(stroke)
  expect(run.mock.calls.length).toBe(evaluations)
  generation++;await publishFixture()
  expect(paint.mock.lastCall![0].effectiveDrawingModifierStrokes).toBeUndefined()
})

it('toggles the shared painter fill visibility and native blank context without evaluating or changing the selection',()=>{
  const original=paint.mock.lastCall![0].showCanvasFills
  const count=run.mock.calls.length
  const initialSelection=highlight()
  try{
    command('toggleCanvasFills')
    expect(paint.mock.lastCall![0].showCanvasFills).toBe(!original)
    expect(highlight()).toEqual(initialSelection)
    fireEvent.contextMenu(canvas,{clientX:10,clientY:10})
    expect(JSON.parse(canvas.dataset.vscodeContext!)['nuinuiCAD.showCanvasFills']).toBe(!original)
    command('toggleCanvasFills')
    expect(paint.mock.lastCall![0].showCanvasFills).toBe(original)
    expect(run.mock.calls.length).toBe(count)
  }finally{
    if(paint.mock.lastCall![0].showCanvasFills!==original)command('toggleCanvasFills')
  }
})

it('connects the shared Layer panel to current visibility without evaluating or selecting hidden coincident bodies',async()=>{
  generation++;host({type:'invalidate'})
  const parts=[
    {path:[],parent:-1,start:0,end:6,frames:frames.slice(0,1),object:0},
    {path:['left'],parent:0,start:0,end:1,frames,object:1},
    {path:['right'],parent:0,start:1,end:4,frames,object:2}
  ]
  const bodies=geometry.map(({path},i)=>({path,owner:i===0?1:i<4?2:0,object:i+3}))
  const applications=[{site:'layer-app',ownerPath:['left'],path:first,order:0,kind:'body',layer:'cut',members:[0]}]
  const layerSites={...sites,calls:[...sites.calls,{id:'sample:100',file:'sample',operation:'layer',call:{start:100,end:120},arguments:[],layerDeclaration:{name:'Cut'}},
    {id:'layer-app',file:'sample',operation:'inLayer',call:{start:130,end:150},presentation:{path:first,kind:'body',mode:'inline'}}]}
  returnedParts.mockReturnValueOnce({parts,bodies,layers:{definitions:[{id:'cut',name:'Cut',site:'sample:100',frames:[]}],published:[],applications}})
  await publishPreview(layerSites);command('resetCanvasView')
  const group=screen.getByRole<HTMLInputElement>('checkbox',{name:'Show all layers named Cut'})
  expect(group.checked).toBe(true)
  const evaluations=run.mock.calls.length
  click()
  fireEvent.click(screen.getAllByRole('option').find(row=>row.querySelector('strong')?.textContent==='left.mark')!)
  expect(highlight()).toEqual(new Set([JSON.stringify(first)]))
  fireEvent.click(group)
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(first))).toBe(false)
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(second))).toBe(true)
  expect(highlight().has(JSON.stringify(first))).toBe(false)
  fireEvent.click(screen.getByRole('checkbox',{name:'Show all layers named Cut'}))
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(first))).toBe(true)
  expect(run.mock.calls.length).toBe(evaluations)
  fireEvent.click(screen.getByRole('checkbox',{name:'Show all layers named Cut'}))
  const predecessor=generation
  generation++;host({type:'invalidate'})
  host({type:'showReferenceDraft',predecessor})
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(first))).toBe(false)
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(second))).toBe(true)
  expect(screen.getByRole('checkbox',{name:'Show all layers named Cut'})).toBeDisabled()
  host({type:'startReferencePick',request:451,kind:'point',site:'draft',role:'start',provisionalGeneration:predecessor})
  expect(paint.mock.lastCall![0].visibleElementIds.has(JSON.stringify(first))).toBe(false)
  expect(messages.filter(m=>m.type==='keyboardPickRequest').at(-1)?.candidates.some(o=>JSON.stringify(o.path)===JSON.stringify(first))).toBe(false)
  host({type:'finishReferencePick',request:451})
  expect(paint.mock.lastCall![0].visibleElementIds.size).toBe(0)
})

it('retains the canonical fill for a hidden Layer across accepted evaluations and shows it without rerunning geometry',async()=>{
  const path=['square'],id=JSON.stringify(path)
  const p=[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}]
  const shape={kind:'polyline',path,start:p[0],end:p[0],segments:p.map((start,i)=>({start,end:p[(i+1)%4],length:20})),closed:true,length:80,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:90}
  const tree={parts:[{path:[],parent:-1,start:0,end:1,frames:frames.slice(0,1),object:0}],bodies:[{path,owner:0,object:1}],styles:[{site:'style',ownerPath:[],path,order:0,properties:{fill:'#cc3311',fillOpacity:1},members:[0]}],
    layers:{definitions:[{id:'square-layer',name:'Square',site:'sample:200',frames:[]}],published:[],applications:[{site:'square-app',ownerPath:[],path,order:0,kind:'body',layer:'square-layer',members:[0]}]}}
  const layerSites={...sites,calls:[...sites.calls,{id:'square',operation:'polyline'}]}
  const publish=async()=>{
    generation++;host({type:'invalidate'})
    returnedParts.mockReturnValueOnce(tree)
    run.mockResolvedValueOnce({status:'success',canvasGeometry:[structuredClone(shape)],sourceOutputs:[{path,site:'square',projection:'result',frames:[],ordinal:0,instance:'root'}],sourceUses:[]})
    await publishPreview(layerSites)
  }
  await publish()
  const toggle=()=>fireEvent.click(screen.getByRole('checkbox',{name:'Show all layers named Square'}))
  expect(paint.mock.lastCall![0].canvasFills.has(id)).toBe(true)
  toggle();expect(paint.mock.lastCall![0].visibleElementIds.has(id)).toBe(false)
  await publish()
  expect(paint.mock.lastCall![0].visibleElementIds.has(id)).toBe(false)
  const fills=paint.mock.lastCall![0].canvasFills
  expect(fills.has(id)).toBe(true)
  const evaluations=run.mock.calls.length
  toggle()
  expect(paint.mock.lastCall![0].visibleElementIds.has(id)).toBe(true)
  expect(paint.mock.lastCall![0].canvasFills).toBe(fills)
  expect(run.mock.calls.length).toBe(evaluations)
})


it('admits ordinary interior only from the current painted visible frame, without extending menu or Pick authority',async()=>{
  const path=['square'],id=JSON.stringify(path)
  const p=[{x:-20,y:-20},{x:20,y:-20},{x:20,y:20},{x:-20,y:20}]
  const shape={kind:'polyline',path,start:p[0],end:p[0],segments:p.map((start,i)=>({start,end:p[(i+1)%4],length:40})),closed:true,length:160,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:90}
  const tree={parts:[{path:[],parent:-1,start:0,end:1,frames:frames.slice(0,1),object:0}],bodies:[{path,owner:0,object:1}],styles:[{site:'style',ownerPath:[],path,order:0,properties:{fill:'#cc3311',fillOpacity:1},members:[0]}],
    layers:{definitions:[{id:'square-layer',name:'Square',site:'sample:200',frames:[]}],published:[],applications:[{site:'square-app',ownerPath:[],path,order:0,kind:'body',layer:'square-layer',members:[0]}]}}
  const layerSites={...sites,calls:[...sites.calls,{id:'square',operation:'polyline'}]}
  // This fixture isolates actual receipt/gesture authorization; the
  // registered native Host separately checks real Path2D pixel geometry.
  const inside=vi.spyOn(fillPresentation,'canvasFillInteriorHitTest').mockImplementation(()=> (target,at)=>target===id&&Math.hypot(at.x-400,at.y-300)<10)
  let painted=false
  paint.mockImplementation(props=>new Map(painted&&props.showCanvasFills&&props.visibleElementIds.has(id)&&props.canvasFills?.has(id)?[[id,0]]:[]))
  try{
    generation++;host({type:'invalidate'})
    returnedParts.mockReturnValueOnce(tree)
    run.mockResolvedValueOnce({status:'success',canvasGeometry:[shape],sourceOutputs:[{path,site:'square',projection:'result',frames:[],ordinal:0,instance:'root'}],sourceUses:[]})
    await publishPreview(layerSites);command('resetCanvasView')
    if(!paint.mock.lastCall![0].showCanvasFills)command('toggleCanvasFills')
    click()
    expect(highlight()).toEqual(new Set())
    painted=true
    command('toggleCanvasFills');command('toggleCanvasFills')
    click()
    expect(highlight()).toEqual(new Set([id]))
    command('clearCanvasSelection')
    fireEvent.contextMenu(canvas,{clientX:400,clientY:300})
    expect(JSON.parse(canvas.dataset.vscodeContext!).webviewSection).toBe('blank')
    pointer('pointerdown',400,300)
    command('toggleCanvasFills')
    const before=selections().length
    pointer('pointerup',400,300)
    expect(selections()).toHaveLength(before)
    expect(highlight()).toEqual(new Set())
    command('toggleCanvasFills')
    const toggle=()=>fireEvent.click(screen.getByRole('checkbox',{name:'Show all layers named Square'}))
    toggle();click();expect(highlight()).toEqual(new Set())
    toggle();click();expect(highlight()).toEqual(new Set([id]))
    command('clearCanvasSelection')
    host({type:'startReferencePick',request:951,kind:'path',site:'target',role:'path',operation:'reverse'})
    const staged=messages.filter(m=>m.type==='referencePickStatus'&&m.status==='staged').length
    click()
    expect(messages.filter(m=>m.type==='referencePickStatus'&&m.status==='staged')).toHaveLength(staged)
    host({type:'finishReferencePick',request:951})
  }finally{
    inside.mockRestore()
    paint.mockReset()
  }
})

it('keeps native Source pending geometry visual-only, ignores obsolete cancellation and retires on current terminal cancellation',async()=>{
  // Use the real renderer admission and artifact lifecycle; only Worker
  // completion and paint output are controlled by this existing UI fixture.
  const fingerprint='a'.repeat(64),sourceSites={...sites,identity:{...sites.identity,sourceFingerprint:fingerprint}}
  generation++;host({type:'invalidate'});await publishPreview(sourceSites)
  const predecessor=generation,documentUri='file:///synthetic/native.ts'
  const painted=()=>paint.mock.lastCall![0].points.length+paint.mock.lastCall![0].lines.length
  const complete=painted();expect(complete).toBeGreaterThan(0)
  const scope=(operation:'step'|'undo',version:number)=>({operation,predecessor,generation,sourceFingerprint:fingerprint,documentUri,beforeVersion:version-1,version})
  generation++;host({type:'invalidate',retainNativeSource:scope('step',2)})
  expect(painted()).toBe(complete)
  const start=messages.length
  host({type:'requestReferenceCopy',request:1})
  host({type:'startReferencePick',request:2,kind:'point',site:outputs[0]!.site,role:'from',provisionalGeneration:predecessor})
  host({type:'startNumericStep',request:3,site:outputs[0]!.site,role:'dx',delta:1,epoch})
  host({type:'revealSource',request:4,file:'sample',offset:0})
  host({type:'inspectSource',request:5,file:'sample',offset:0,selectionStart:0,selectionEnd:0})
  click()
  expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'referenceCopyChoice',request:1,selected:undefined,uses:[]}))
  expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'referencePickCancelled',request:2}))
  expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'navigation',request:4,target:undefined}))
  expect(messages.slice(start).filter(m=>['numericDragStart','numericDragCommit','referencePickChoice','referenceCopyVerified','revealApplied','inspectionResult'].includes(m.type)||m.type==='navigation'&&m.target!==undefined)).toEqual([])
  expect(painted()).toBe(complete)
  let resolveOld!:(result:{status:'cancelled'})=>void
  run.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve}))
  const begin=async()=>{
    const request={generation,sourceFingerprint:'b'.repeat(64)}
    artifactSender.invalidate();const artifact=artifactSender.offer(request)!
    const count=run.mock.calls.length
    await act(async()=>{
      window.dispatchEvent(new MessageEvent('message',{data:{...request,type:'preview',
        pattern:{entry:sourceSites.identity.entry,sourceFingerprint:request.sourceFingerprint,sourceSites},authority:{},artifact}}))
      await waitFor(()=>expect(run.mock.calls.length).toBe(count+1))
    })
  }
  await begin()
  generation++;host({type:'invalidate',retainNativeSource:scope('undo',3)})
  await act(async()=>{resolveOld({status:'cancelled'})})
  expect(messages.slice(start).filter(m=>m.type==='previewTerminalFailure')).toEqual([])
  expect(painted()).toBe(complete)
  host({type:'retireNativeSourceDisplay',generation:generation-1})
  expect(painted()).toBe(complete)
  run.mockResolvedValueOnce({status:'cancelled'})
  await begin()
  await waitFor(()=>expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'previewTerminalFailure',generation})))
  expect(painted()).toBe(0)
  expect(screen.getByRole('status')).toHaveTextContent('Canvas unavailable')
  // The retired predecessor cannot be revived by a continuing claim.
  generation++;host({type:'invalidate',retainNativeSource:scope('step',4)})
  expect(painted()).toBe(0)
})

it('retires a native history display on current editor retirement, compiler diagnostic and artifact rejection without promoting old source',async()=>{
  const fingerprint='c'.repeat(64),sourceSites={...sites,identity:{...sites.identity,sourceFingerprint:fingerprint}}
  const painted=()=>paint.mock.lastCall![0].points.length+paint.mock.lastCall![0].lines.length
  const begin=async()=>{
    generation++;host({type:'invalidate'});await publishPreview(sourceSites)
    expect(painted()).toBeGreaterThan(0)
    const predecessor=generation
    generation++;host({type:'invalidate',retainNativeSource:{operation:'undo',predecessor,generation,sourceFingerprint:fingerprint,
      documentUri:'file:///synthetic/native.ts',beforeVersion:2,version:3}})
    expect(painted()).toBeGreaterThan(0)
  }
  await begin()
  host({type:'retireNativeSourceDisplay',generation:generation-1})
  expect(painted()).toBeGreaterThan(0)
  host({type:'retireNativeSourceDisplay'})
  expect(painted()).toBe(0)
  await begin()
  host({type:'invalidate',diagnostic:'Current compiler diagnostic'})
  expect(painted()).toBe(0)
  expect(screen.getByRole('status')).toHaveTextContent('Canvas unavailable')
  await begin()
  const request={generation,sourceFingerprint:'d'.repeat(64)}
  artifactSender.invalidate();const artifact=artifactSender.offer(request)!
  const count=run.mock.calls.length,start=messages.length
  await act(async()=>{
    window.dispatchEvent(new MessageEvent('message',{data:{...request,type:'preview',pattern:{entry:sourceSites.identity.entry,
      sourceFingerprint:request.sourceFingerprint,sourceSites},authority:{},artifact:{key:artifact.key,seed:[255]}}}))
    await waitFor(()=>expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'previewArtifactRejected',generation})))
  })
  expect(run.mock.calls).toHaveLength(count)
  expect(painted()).toBe(0)
  expect(screen.getByRole('status')).toHaveTextContent('Canvas unavailable')
  expect(messages.slice(start)).toContainEqual(expect.objectContaining({type:'previewTerminalFailure',generation}))
})

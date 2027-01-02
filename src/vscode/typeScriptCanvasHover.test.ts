import { expect, it, vi } from 'vitest'
import { DEFAULT_CANVAS_DISPLAY } from '../state/canvasDisplayDefaults'
import { createCanvasHover, pointCursor } from './typeScriptCanvasHover'

it('uses the displayed draggable targets only when the aid is enabled',()=>{
  const fixed={elementId:'fixed',kind:'point' as const,name:''}
  const move={...fixed,elementId:'move'}
  const line={...fixed,kind:'line' as const}
  expect(pointCursor([line])).toBeUndefined()
  expect(pointCursor([fixed])).toBe('grab')
  expect(pointCursor([fixed],new Set(['move']))).toBe('default')
  expect(pointCursor([line,fixed,move],new Set(['move']))).toBe('grab')
})

it('skips an unnamed front hit and does not republish the same single label on motion',()=>{
  const callbacks:FrameRequestCallback[]=[]
  const raf=vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>callbacks.push(cb))
  const labels=vi.fn(),menu=vi.fn()
  const capture=vi.fn(()=>({
    current:()=>true,display:DEFAULT_CANVAS_DISPLAY,primary:null,
    paths:new Map([['[""]',['']],['["edge"]',['edge']]]),
    hits:()=>[
      {elementId:'[""]',name:'',kind:'point' as const},
      {elementId:'["edge"]',name:'edge',kind:'line' as const}
    ]
  }))
  try{
    const cursor=vi.fn()
    const hover=createCanvasHover(capture,labels,menu,cursor)
    hover.move({x:1,y:1});callbacks[0]!(0)
    hover.move({x:2,y:1});callbacks[1]!(0)
    expect(capture).toHaveBeenCalledTimes(1)
    expect(labels.mock.calls).toEqual([[new Set(['["edge"]']),false]])
    expect(menu).not.toHaveBeenCalled()
    expect(pointCursor(cursor.mock.lastCall![0])).toBe('grab')
    hover.clear()
    expect(cursor).toHaveBeenLastCalledWith([])
  }finally{raf.mockRestore()}
})

it('keeps a normally hidden projection inspectable in coincident hover without suppressing its hit or named point',()=>{
  const callbacks:FrameRequestCallback[]=[]
  const raf=vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>callbacks.push(cb))
  const labels=vi.fn(),menu=vi.fn(),cursor=vi.fn()
  const projection={elementId:'endpoint',name:'edge.start',kind:'point' as const}
  const named={elementId:'anchor',name:'Anchor',kind:'point' as const}
  const hover=createCanvasHover(()=>({
    current:()=>true,display:DEFAULT_CANVAS_DISPLAY,primary:null,
    obscuredPointNames:new Set([projection.elementId]),
    paths:new Map([['endpoint',['edge','start']],['anchor',['Anchor']]]),
    hits:()=>[projection,named]
  }),labels,menu,cursor)
  try{
    hover.move({x:4,y:5});callbacks[0]!(0)
    expect(cursor).toHaveBeenLastCalledWith([projection,named])
    expect(labels).toHaveBeenLastCalledWith(new Set(['endpoint','anchor']),false)
    expect(menu.mock.lastCall![0]?.candidates.map((p:{elementId:string})=>p.elementId)).toEqual(['endpoint'])
    hover.clear()
    expect(menu).toHaveBeenLastCalledWith(null)
  }finally{raf.mockRestore()}
})

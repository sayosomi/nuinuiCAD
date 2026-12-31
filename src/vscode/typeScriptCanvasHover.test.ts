import { expect, it, vi } from 'vitest'
import { DEFAULT_CANVAS_DISPLAY } from '../state/canvasDisplayDefaults'
import { createCanvasHover } from './typeScriptCanvasHover'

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
    const hover=createCanvasHover(capture,labels,menu)
    hover.move({x:1,y:1});callbacks[0]!(0)
    hover.move({x:2,y:1});callbacks[1]!(0)
    expect(capture).toHaveBeenCalledTimes(1)
    expect(labels.mock.calls).toEqual([[new Set(['["edge"]']),false]])
    expect(menu).not.toHaveBeenCalled()
  }finally{raf.mockRestore()}
})

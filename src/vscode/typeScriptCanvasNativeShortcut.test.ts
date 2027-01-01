import {it,expect} from 'vitest'
import {nativeDragShortcut} from './typeScriptCanvasNativeShortcut'

it.each([true,false])('matches platform Save and history during pointer ownership (Mac %s)',mac=>{
  const matches=(key:string,focused:Element|null=null,extra:KeyboardEventInit={})=>nativeDragShortcut(
    new KeyboardEvent('keydown',{key,metaKey:mac,ctrlKey:!mac,...extra}),mac,focused)
  for(const [key,shiftKey] of [['s',false],['z',false],['Z',true],['y',false]] as const){
    expect(matches(key,null,{shiftKey})).toBe(true)
    for(const input of ['input','textarea','select','div']){
      const element=document.createElement(input)
      if(input==='div')element.setAttribute('contenteditable','true')
      expect(matches(key,element,{shiftKey})).toBe(key==='s')
    }
    for(const extra of [{altKey:true},{isComposing:true},{metaKey:!mac,ctrlKey:mac},{metaKey:true,ctrlKey:true}]){
      expect(matches(key,null,{shiftKey,...extra})).toBe(false)
    }
  }
  expect(matches('s',null,{shiftKey:true})).toBe(false)
  expect(matches('y',null,{shiftKey:true})).toBe(false)
  expect(matches('a')).toBe(false)
})

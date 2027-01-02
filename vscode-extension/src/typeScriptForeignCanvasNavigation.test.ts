import {describe,expect,it,vi} from 'vitest'
import {navigateForeignCanvas,createForeignNavigationLease} from './typeScriptForeignCanvasNavigation'

const fixture=()=>{
  const doc={uri:'file:///target.ts'},entry={name:'drawing'}
  let source=true,request=true,target=true,resolve!:(value:{doc:typeof doc;entry:typeof entry}|undefined)=>void
  const order:string[]=[]
  const host={
    originCurrent:()=>source,requestCurrent:()=>request,destinationCurrent:()=>target,
    resolve:vi.fn(()=>new Promise<{doc:typeof doc;entry:typeof entry}|undefined>(r=>{resolve=r})),
    retire:vi.fn(()=>{order.push('retire');request=false}),
    activate:vi.fn(async()=>{order.push('activate');return true}),
    open:vi.fn(async()=>{order.push('open');return true})
  }
  return {doc,entry,host,order,staleOrigin:()=>{source=false},staleRequest:()=>{request=false},staleTarget:()=>{target=false},resolved:()=>resolve({doc,entry}),missing:()=>resolve(undefined)}
}
describe('foreign navigation, never an edit replay',()=>{
  it('retires the old exact intent before opening a destination',async()=>{
    const f=fixture(),run=navigateForeignCanvas(f.host);f.resolved();expect(await run).toBe(true)
    expect(f.order).toEqual(['retire','activate','open'])
    expect(f.host.open).toHaveBeenCalledExactlyOnceWith(f.doc,f.entry)
  })
  it.each(['origin','request','target','missing'] as const)('refuses %s before activation',async(which)=>{
    const f=fixture(),run=navigateForeignCanvas(f.host)
    if(which==='origin')f.staleOrigin()
    if(which==='request')f.staleRequest()
    if(which==='target')f.staleTarget()
    if(which==='missing')f.missing();else f.resolved()
    expect(await run).toBe(false)
    expect(f.host.retire).toHaveBeenCalledOnce()
    expect(f.host.activate).not.toHaveBeenCalled()
    expect(f.host.open).not.toHaveBeenCalled()
  })
  it('refuses a target change during genuine native activation',async()=>{
    const f=fixture();f.host.activate.mockImplementation(async()=>{f.staleTarget();return true})
    const run=navigateForeignCanvas(f.host);f.resolved();expect(await run).toBe(false)
    expect(f.host.open).not.toHaveBeenCalled()
  })
  it('does not retry a canceled or ambiguous canonical Open',async()=>{
    const f=fixture();f.host.open.mockResolvedValue(false)
    const run=navigateForeignCanvas(f.host);f.resolved();expect(await run).toBe(false)
    expect(f.host.open).toHaveBeenCalledOnce();expect(f.host.retire).toHaveBeenCalledOnce()
  })
})

describe('continuous one-use native handoff lease',()=>{
  it('admits only intended Source then native Canvas activation, once',()=>{
    const lease=createForeignNavigationLease()
    expect(lease.observe('origin')).toBe(true);expect(lease.startSourceTransition()).toBe(true)
    expect(lease.observe('origin')).toBe(true);expect(lease.observe('targetSource')).toBe(true)
    expect(lease.beginNativeOpen()).toBe(true);expect(lease.observe('targetSource')).toBe(true)
    expect(lease.beginReveal()).toBe(true);expect(lease.observe('targetSource')).toBe(true)
    expect(lease.observe('targetCanvas')).toBe(true);expect(lease.complete()).toBe(true)
    expect(lease.current()).toBe(false);expect(lease.beginNativeOpen()).toBe(false)
  })
  it.each(['origin','other','targetCanvas'] as const)('retires on unexpected %s during native open even after Source restores',owner=>{
    const lease=createForeignNavigationLease();lease.startSourceTransition();lease.observe('targetSource');lease.beginNativeOpen()
    const retired=vi.fn();lease.onRetired(retired)
    expect(lease.observe(owner)).toBe(false);expect(lease.observe('targetSource')).toBe(false)
    expect(lease.beginReveal()).toBe(false);expect(lease.complete()).toBe(false)
    expect(retired).toHaveBeenCalledOnce()
  })
  it('cannot revive after dependency/blur/selection retirement while native response is held',()=>{
    const lease=createForeignNavigationLease();lease.startSourceTransition();lease.observe('targetSource');lease.beginNativeOpen()
    const retired=vi.fn();lease.onRetired(retired);lease.retire()
    expect(lease.observe('targetSource')).toBe(false);expect(lease.beginReveal()).toBe(false)
    expect(retired).toHaveBeenCalledOnce()
  })
  it('rejects a genuine origin selection change before exact target handoff',()=>{
    const lease=createForeignNavigationLease();lease.startSourceTransition()
    expect(lease.requiresOriginSelection()).toBe(true)
    expect(lease.observe('origin',false)).toBe(false)
    expect(lease.observe('targetSource',true)).toBe(false)
    const second=createForeignNavigationLease();second.startSourceTransition()
    expect(second.observe('targetSource',false)).toBe(false)
    expect(second.beginNativeOpen()).toBe(false)
  })
  it('retires origin selection authority only after exact target tab observed',()=>{
    const lease=createForeignNavigationLease();lease.startSourceTransition()
    expect(lease.observe('targetSource',true)).toBe(true)
    expect(lease.requiresOriginSelection()).toBe(false)
    // A delayed old-origin cleanup is not a destination selection or edit.
    expect(lease.observe('targetSource',false)).toBe(true)
    expect(lease.beginNativeOpen()).toBe(true);expect(lease.beginReveal()).toBe(true)
    expect(lease.observe('targetCanvas',false)).toBe(true);expect(lease.complete()).toBe(true)
    const other=createForeignNavigationLease();other.startSourceTransition();other.observe('targetSource',true)
    expect(other.observe('origin',false)).toBe(false);expect(other.observe('targetSource',true)).toBe(false)
  })
  it('rejects a target Canvas then Source ABA even before completion',()=>{
    const lease=createForeignNavigationLease();lease.startSourceTransition();lease.observe('targetSource');lease.beginNativeOpen();lease.beginReveal()
    expect(lease.observe('targetCanvas')).toBe(true);expect(lease.observe('targetSource')).toBe(false)
    expect(lease.observe('targetCanvas')).toBe(false);expect(lease.complete()).toBe(false)
  })
})

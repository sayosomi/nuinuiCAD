import {expect,it,vi} from 'vitest'
import {nativeWrites} from './typeScriptNativeWrites'

function deferred<T>(){
  let resolve!:(value:T)=>void
  const promise=new Promise<T>(accept=>{resolve=accept})
  return {promise,resolve}
}

it('counts overlapping writes through result delivery, independent of replacement sessions',async()=>{
  const states:boolean[]=[]
  const old=nativeWrites(()=>states.push(old.pending()))
  const next=nativeWrites(()=>{})
  const first=deferred<boolean>(),delivery=deferred<void>()
  const submit=vi.fn(()=>first.promise)
  const late=old.submit(submit,()=>delivery.promise)
  first.resolve(true)
  await Promise.resolve()
  expect(await old.submit(async()=>false)).toBe(false)
  expect(old.pending()).toBe(true)
  const replacement=deferred<boolean>()
  const current=next.submit(()=>replacement.promise)
  delivery.resolve()
  expect(await late).toBe(true)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(states).toEqual([true,true,true,false])
  expect(next.pending()).toBe(true)
  replacement.resolve(true)
  await current
  expect(next.pending()).toBe(false)
})

it('releases synchronous and asynchronous native failures without retry',async()=>{
  const writes=nativeWrites(()=>{})
  for(const write of [()=>{throw Error('write')},()=>Promise.reject(Error('write'))]){
    const submit=vi.fn(write)
    await expect(writes.submit(submit)).rejects.toThrow('write')
    expect(submit).toHaveBeenCalledTimes(1)
    expect(writes.pending()).toBe(false)
  }
})

import type { ExecutionTransport, PreparedPattern } from '../src/contracts.ts'
import { PatternSession } from '../src/session.ts'
import { readReturnedPartReceipt } from '../src/browser.ts'

// Exercise the actual transport once, retaining the wire evidence only in
// the trusted test host for the independent corruption probes below.
export async function captureParts(pattern:PreparedPattern,wasm:Uint8Array,transport:ExecutionTransport){
  let receipt:unknown,publication:string|undefined
  const session=new PatternSession(()=>({...pattern,trusted:true}),()=>({
    async run(...args){
      const sink=args[6]
      publication=sink?.id
      const result=await transport.run(...args)
      if(publication)receipt=readReturnedPartReceipt(result,publication,false)
      return result
    },
    dispose:()=>transport.dispose()
  }),5000)
  const result=await session.run(pattern,wasm,{})
  const tree=session.returnedParts(result)
  session.stop()
  if(session.returnedParts(result))throw Error('retained retired Part evidence')
  return {result,tree,receipt,publication}
}

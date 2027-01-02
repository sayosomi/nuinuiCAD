// Formal handoff is compiler-owned data, distinct from the actual demand
// receipt. Its seal includes every prepared field and preserves signed zero,
// undefined-vs-absent, ordered own data, and the exact executable bundle.
const MAX_BYTES=32*1024*1024
const MAX_NODES=1_000_000
const MAX_DEPTH=256

export function captureFormalPreparation<T>(value:T):{owned:T;canonical:string}{
  const tokens:string[]=[],active=new WeakSet<object>()
  let chars=0,nodes=0
  function add(text:string){
    chars+=text.length
    if(chars>MAX_BYTES)throw Error('Formal preparation seal exceeds limit')
    tokens.push(text)
  }
  function capture(value:unknown,depth:number):unknown{
    if(++nodes>MAX_NODES||depth>MAX_DEPTH)throw Error('Formal preparation structure exceeds limit')
    if(value===undefined){add('u');return value}
    if(value===null){add('n');return value}
    if(typeof value==='boolean'){add(value?'t':'f');return value}
    if(typeof value==='number'){
      if(!Number.isFinite(value))throw Error('Invalid formal preparation number')
      add('d'+(Object.is(value,-0)?'-0':String(value))+';');return value
    }
    if(typeof value==='string'){
      if(value.length>MAX_BYTES)throw Error('Formal preparation string exceeds limit')
      add('s'+JSON.stringify(value));return value
    }
    if(typeof value!=='object'||active.has(value))throw Error('Invalid formal preparation data')
    active.add(value)
    try{
      const keys=Reflect.ownKeys(value)
      if(Array.isArray(value)){
        if(Object.getPrototypeOf(value)!==Array.prototype||keys.length!==value.length+1)
          throw Error('Invalid formal preparation array')
        const owned:unknown[]=[]
        add('a[')
        for(let i=0;i<value.length;i++){
          const slot=Object.getOwnPropertyDescriptor(value,String(i))
          if(!slot?.enumerable||!('value' in slot))throw Error('Invalid formal preparation array data')
          owned.push(capture(slot.value,depth+1));add(',')
        }
        add(']');return Object.freeze(owned)
      }
      const proto=Object.getPrototypeOf(value)
      if(proto!==Object.prototype&&proto!==null)throw Error('Invalid formal preparation record')
      const owned:Record<string,unknown>={}
      add('o{')
      for(const key of keys){
        const slot=Object.getOwnPropertyDescriptor(value,key)
        if(typeof key!=='string'||!slot?.enumerable||!('value' in slot))throw Error('Invalid formal preparation own data')
        // Preserve the compiler's order as well as its values. Some
        // existing execution identity receipts use exact JSON order.
        add(JSON.stringify(key)+':')
        Object.defineProperty(owned,key,{value:capture(slot.value,depth+1),enumerable:true})
        add(',')
      }
      add('}');return Object.freeze(owned)
    }finally{active.delete(value)}
  }
  const owned=capture(value,0) as T
  return {owned,canonical:tokens.join('')}
}

export async function formalPreparationSeal(canonical:string):Promise<string>{
  const bytes=new TextEncoder().encode('nuinuiCAD:formal-preparation:v1\0'+canonical)
  if(bytes.byteLength>MAX_BYTES)throw Error('Formal preparation seal exceeds byte limit')
  const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
}

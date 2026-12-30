// Transactional, same-bundle Worker-local reuse. Enabled exclusively by the
// certified host bootstrap. The ordinary definePart path never consults a
// cache. No geometry arithmetic or source interpretation lives here.
type Status = 'evaluated' | 'reused'
export type PartTrace = Readonly<{ instance: string; definition: number; status: Status; children: readonly string[]; inputs: readonly string[] }>
type Receipt = { instance: string; version: number; ordinal: number }
type CacheEntry = { definition: number; key: string; value: object; weight: number; borrowedSlots: readonly {index:number;value:object}[]; children: readonly string[]; inputs: readonly string[] }
type Frame = { instance: string; definition: number; key: string; version: number; children: string[]; inputs: string[]; ordinal: number }
const provenance = new WeakMap<object, Receipt>()
const symbols = new Map<symbol, number>()
let saved = new Map<string, CacheEntry>()
let transaction: { next: Map<string, CacheEntry>; trace: PartTrace[]; stack: Frame[]; calls: Map<string, number>; weight: number } | undefined
let definitionCounter = 0
let receiptCounter = 0
class ReuseUnavailable extends Error {}
const MAX_ENTRIES = 1024
const MAX_KEY = 1024 * 1024
const MAX_CACHE_WEIGHT = 8 * 1024 * 1024

export function allocatePartDefinition(): number { return ++definitionCounter }

function symbolKey(symbol: symbol) {
  let id = symbols.get(symbol)
  if (id === undefined) { id = symbols.size; symbols.set(symbol,id) }
  return id
}

// Key all data, including producer receipts (not merely equal coordinates)
// and SDK brands. No identity-observing author expressions are certified.
function keyFor(value: unknown, inputs: Set<string>, visiting = new Set<object>(), budget = {nodes: 0, chars: 0}, inputObjects = new WeakSet<object>(), inputOrder: object[] = []): unknown {
  if (++budget.nodes > 10000 || visiting.size > 128) throw new ReuseUnavailable('Part input proof exceeds development limit')
  if (value === null) return ['null']
  if (value === undefined) return ['undefined']
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new ReuseUnavailable('Unproven nonfinite part input')
    return ['number',Object.is(value,-0)?'-0':value]
  }
  if(typeof value==='string'){budget.chars+=value.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part input proof exceeds development limit')}
  if (typeof value === 'string' || typeof value === 'boolean') return [typeof value,value]
  if (typeof value !== 'object') throw new ReuseUnavailable('Unproven non-data part input')
  if (visiting.has(value)) throw new ReuseUnavailable('Cyclic data in part input')
  inputObjects.add(value)
  inputOrder.push(value)
  visiting.add(value)
  try {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) throw new ReuseUnavailable('Unproven part input prototype')
    const receipt=provenance.get(value)
    if(receipt)inputs.add(receipt.instance)
    const fields=Reflect.ownKeys(value).map(key=>{
      if(typeof key==='string'){budget.chars+=key.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part input proof exceeds development limit')}
      const descriptor=Object.getOwnPropertyDescriptor(value,key)
      if(!descriptor || !('value' in descriptor))throw new ReuseUnavailable('Unproven part input accessor')
      return [typeof key==='symbol'?['symbol',symbolKey(key)]:['field',key],keyFor(descriptor.value,inputs,visiting,budget,inputObjects,inputOrder)]
    })
    return [Array.isArray(value)?'array':'record',receipt?[receipt.instance,receipt.version,receipt.ordinal]:null,fields]
  } finally { visiting.delete(value) }
}

function currentFrame() { return transaction?.stack.at(-1) }
export function markPartValue<T extends object>(value: T): T {
  const frame=currentFrame()
  if(frame && !provenance.has(value)) provenance.set(value,{instance:frame.instance,version:frame.version,ordinal:frame.ordinal++})
  return value
}

function freezeData(value: unknown, visiting=new Set<object>(), budget={nodes:0,chars:0}, onDataObject?: (value: object)=>void): void {
  if (++budget.nodes>10000||visiting.size>128)throw new ReuseUnavailable('Part result proof exceeds development limit')
  if(typeof value==='string'){budget.chars+=value.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part result proof exceeds development limit')}
  if(value===null||value===undefined||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return
  if(typeof value!=='object'||visiting.has(value))throw new ReuseUnavailable('Unproven part result data')
  visiting.add(value)
  try{
    const proto=Object.getPrototypeOf(value)
    if(proto!==Object.prototype&&proto!==Array.prototype&&proto!==null)throw new ReuseUnavailable('Unproven part result prototype')
    for(const key of Reflect.ownKeys(value)){
      if(typeof key==='string'){budget.chars+=key.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part result proof exceeds development limit')}
      const descriptor=Object.getOwnPropertyDescriptor(value,key)
      if(!descriptor||!('value' in descriptor))throw new ReuseUnavailable('Unproven part result accessor')
      freezeData(descriptor.value,visiting,budget,onDataObject)
    }
    Object.freeze(value)
    onDataObject?.(value)
  } finally{visiting.delete(value)}
}

export function beginPartEvaluation(): void {
  if(transaction)throw new Error('A part evaluation is already active')
  transaction={next:new Map(),trace:[],stack:[],calls:new Map(),weight:0}
}

export function finishPartEvaluation(success: boolean): readonly PartTrace[] {
  const pending=transaction
  transaction=undefined
  if(!pending)return []
  // Only the current successful graph survives; removed branch entries and
  // all partial/error data are retired. Keep a bounded cache.
  saved=success&&pending.next.size<=MAX_ENTRIES?pending.next:new Map()
  return pending.trace
}

function remember(instance:string,entry:CacheEntry,pending:NonNullable<typeof transaction>){
  if(pending.next.size>=MAX_ENTRIES||instance.length>16384||pending.weight+entry.weight>MAX_CACHE_WEIGHT){
    throw new ReuseUnavailable('Part graph exceeds development proof limit')
  }
  pending.weight+=entry.weight
  pending.next.set(instance,entry)
}

function copySubtree(instance: string, pending: NonNullable<typeof transaction>) {
  const entry=saved.get(instance)
  if(!entry)throw new Error('Incomplete part reuse receipt')
  remember(instance,entry,pending)
  pending.trace.push({instance,definition:entry.definition,status:'reused',children:entry.children,inputs:entry.inputs})
  for(const child of entry.children)copySubtree(child,pending)
}

export function evaluateReusablePart<O extends object>(definition: number, site: string | undefined, input: object, draw:()=>O): O {
  const pending=transaction
  if(!pending)return draw()
  // Certificate guarantees direct calls have a compiler-assigned site;
  // the explicitly selected part may itself be the root callable.
  if(site===undefined&&pending.stack.length>0)throw new Error('Unproven part occurrence')
  const parent=currentFrame()
  const component=JSON.stringify([definition,site??'selected-entry'])
  const coordinate=(parent?.instance??'entry')+'/'+component.length+':'+component
  const ordinal=pending.calls.get(coordinate)??0
  pending.calls.set(coordinate,ordinal+1)
  const instance=coordinate+'#'+ordinal
  if(instance.length>16384||pending.stack.length>128)throw new ReuseUnavailable('Part graph exceeds development proof limit')
  parent?.children.push(instance)
  const inputs=new Set<string>()
  const inputObjects=new WeakSet<object>()
  const inputOrder:object[]=[]
  const key=JSON.stringify(keyFor(input,inputs,new Set(),{nodes:0,chars:0},inputObjects,inputOrder))
  if(key.length>MAX_KEY)throw new ReuseUnavailable('Part input exceeds reuse proof limit')
  if(pending.stack.some(frame=>frame.definition===definition&&frame.key===key))throw new Error('Part dependency cycle')
  const cached=saved.get(instance)
  // A structurally equal input does not make an old borrowed output alias
  // the current object. Reuse only when every retained borrowed input slot
  // still denotes that exact object; otherwise draw again with current data.
  // Matching the set of objects is insufficient when equal-valued slots swap.
  if(cached?.definition===definition&&cached.key===key
    &&cached.borrowedSlots.every(slot=>inputOrder[slot.index]===slot.value)){
    copySubtree(instance,pending)
    return cached.value as O
  }
  const frame:Frame={instance,definition,key,version:++receiptCounter,children:[],inputs:[...inputs],ordinal:0}
  pending.stack.push(frame)
  try{
    const value=draw()
    const budget={nodes:0,chars:0}
    const borrowed=new WeakSet<object>()
    freezeData(value,new Set(),budget,object=>{
      // New nested data produced by this part carries its receipt too.
      // Do not label borrowed input objects or overwrite child producers.
      if(inputObjects.has(object))borrowed.add(object)
      else markPartValue(object)
    })
    const borrowedSlots=inputOrder.flatMap((object,index)=>borrowed.has(object)?[{index,value:object}]:[])
    const weight=key.length*2+budget.chars*2+budget.nodes*32+instance.length*2+borrowedSlots.length*32
    remember(instance,{definition,key,value,weight,borrowedSlots,children:frame.children,inputs:frame.inputs},pending)
    pending.trace.push({instance,definition,status:'evaluated',children:frame.children,inputs:frame.inputs})
    return value
  }finally{pending.stack.pop()}
}

export function runReusableEvaluation<T>(draw:()=>T): {value:T;trace:readonly PartTrace[];fallback:boolean} {
  beginPartEvaluation()
  try {
    const value=draw()
    // Entry output participates in the proof too. A callable then/toJSON or
    // inherited/accessor behavior cannot be treated as cached plain values.
    freezeData(value)
    return {value,trace:finishPartEvaluation(true),fallback:false}
  }catch(error){
    finishPartEvaluation(false)
    if(error instanceof ReuseUnavailable)return {value:draw(),trace:[],fallback:true}
    throw error
  }
}

import type { DemandReceipt,ColdProbeReceipt } from './demand.ts'

// Private selective receipt only. The existing transport limit remains 2MiB
// of wire data. A canonical DAG stores repeated immutable evidence once.
// Expanded *logical* visits and text costs are bounded separately before
// decoding: no materialization of an expanded JSON string or repeated tree.
export const DEMAND_WIRE_BYTES=2*1024*1024
// Explicit metadata allocation budget independent of the encoded byte cap.
export const DEMAND_WIRE_MAX_UNIQUE_NODES=DEMAND_WIRE_BYTES/32
const MAX_LOGICAL_VISITS=DEMAND_WIRE_BYTES
// A bounded validation allowance, not an expanded allocation or transport
// limit. The semantic ledgers retain their existing independent row budgets.
const MAX_LOGICAL_CHARS=8*DEMAND_WIRE_BYTES
const MAX_DEPTH=256
const textEncoder=new TextEncoder()

type Node=readonly ['0']|readonly ['u']|readonly ['b',boolean]|readonly ['n',number|'-0']|readonly ['s',string]|
  readonly ['a',readonly number[]]|readonly ['o',readonly (readonly [number,number])[]]
type Cost={visits:number;chars:number;depth:number}
function invalid(reason:string):never{throw Error('Invalid selective wire evidence: '+reason)}
function wireSize(wire:string){return wire.length<=DEMAND_WIRE_BYTES&&textEncoder.encode(wire).byteLength<=DEMAND_WIRE_BYTES}
function children(row:Node):readonly number[]{return row[0]==='a'?row[1]:row[0]==='o'?row[1].flatMap(pair=>[pair[0],pair[1]]):[]}
function cost(row:Node,previous:readonly Cost[]):Cost{
  const refs=children(row)
  let visits=1,depth=1,chars=row[0]==='a'?2+Math.max(0,refs.length-1):row[0]==='o'?2+row[1].length+Math.max(0,row[1].length-1):
    row[0]==='0'||row[0]==='u'?4:row[0]==='n'&&row[1]==='-0'?1:JSON.stringify(row[1]).length
  for(const ref of refs){
    const child=previous[ref]
    if(!child)invalid('forward or missing node')
    visits+=child.visits;chars+=child.chars;depth=Math.max(depth,child.depth+1)
    if(visits>MAX_LOGICAL_VISITS||chars>MAX_LOGICAL_CHARS||depth>MAX_DEPTH)invalid('logical expansion limit')
  }
  if(visits>MAX_LOGICAL_VISITS||chars>MAX_LOGICAL_CHARS||depth>MAX_DEPTH)invalid('logical expansion limit')
  return {visits,chars,depth}
}
function ownData(value:object,key:PropertyKey){
  const slot=Object.getOwnPropertyDescriptor(value,key)
  if(!slot||!slot.enumerable||!('value' in slot))invalid('non-data property')
  return slot.value as unknown
}

function encodeCanonicalDemandValue(value:unknown):string{
  const nodes:Node[]=[],costs:Cost[]=[],interned=new Map<string,number>(),seenObjects=new WeakMap<object,number>(),active=new WeakSet<object>()
  let chars=32,visits=0
  function encode(value:unknown,depth=1):number{
    if(++visits>MAX_LOGICAL_VISITS||depth>MAX_DEPTH)invalid('encode traversal limit')
    if(value&&typeof value==='object'){
      const seen=seenObjects.get(value)
      if(seen!==undefined)return seen
      if(active.has(value))invalid('cyclic receipt')
      active.add(value)
    }
    let row:Node
    if(value===null)row=['0']
    else if(value===undefined)row=['u']
    else if(typeof value==='boolean')row=['b',value]
    else if(typeof value==='number'){
      if(!Number.isFinite(value))invalid('nonfinite number')
      row=['n',Object.is(value,-0)?'-0':value]
    }else if(typeof value==='string')row=['s',value]
    else if(Array.isArray(value)){
      if(value.length>MAX_LOGICAL_VISITS||Reflect.ownKeys(value).length!==value.length+1)invalid('non-dense array')
      const items:number[]=[]
      for(let i=0;i<value.length;i++)items.push(encode(ownData(value,String(i)),depth+1))
      row=['a',items]
    }else if(value&&typeof value==='object'){
      const prototype=Object.getPrototypeOf(value)
      if(prototype!==Object.prototype&&prototype!==null)invalid('nonplain record')
      const fields:(readonly [number,number])[]=[]
      for(const key of Reflect.ownKeys(value)){
        if(typeof key!=='string')invalid('symbol record key')
        fields.push([encode(key,depth+1),encode(ownData(value,key),depth+1)])
      }
      row=['o',fields]
    }else return invalid('unsupported value')
    const key=JSON.stringify(row)
    let index=interned.get(key)
    if(index===undefined){
      chars+=key.length+1
      if(chars>DEMAND_WIRE_BYTES)invalid('wire limit')
      if(nodes.length>=DEMAND_WIRE_MAX_UNIQUE_NODES)invalid('unique node limit')
      index=nodes.length;nodes.push(row);interned.set(key,index);costs.push(cost(row,costs))
    }
    if(value&&typeof value==='object'){active.delete(value);seenObjects.set(value,index)}
    return index
  }
  const root=encode(value)
  const wire=JSON.stringify({version:1,nodes,root})
  if(!wireSize(wire))invalid('wire limit')
  return wire
}

// The compact envelope is untrusted until decoded and semantically checked.
// Validate all node shape, references, logical expansion cost, uniqueness,
// reachability and first-use postorder before allocating the immutable DAG.
function decodeCanonicalDemandValue(wire:unknown):unknown{
  if(typeof wire!=='string'||!wireSize(wire))return invalid('wire limit or type')
  const raw:unknown=JSON.parse(wire)
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3)return invalid('envelope')
  const {version,nodes,root}=raw as {version?:unknown;nodes?:unknown;root?:unknown}
  if(version!==1||!Array.isArray(nodes)||!nodes.length||!Number.isSafeInteger(root)||root!==nodes.length-1)return invalid('version or root')
  if(nodes.length>DEMAND_WIRE_MAX_UNIQUE_NODES)invalid('unique node limit')
  const rows:Node[]=[],costs:Cost[]=[],unique=new Set<string>()
  const ref=(value:unknown,i:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<i
  for(const [i,row] of nodes.entries()){
    if(!Array.isArray(row))return invalid('node shape')
    const tag=row[0],payload=row[1]
    if(tag==='0'||tag==='u'){if(row.length!==1)invalid('null or undefined shape')}
    else{
      if(row.length!==2)invalid('node arity')
      if(tag==='b'){if(typeof payload!=='boolean')invalid('boolean')}
      else if(tag==='n'){if(payload!=='-0'&&!(typeof payload==='number'&&Number.isFinite(payload)&&!Object.is(payload,-0)))invalid('number')}
      else if(tag==='s'){if(typeof payload!=='string')invalid('string')}
      else if(tag==='a'){if(!Array.isArray(payload)||payload.some(value=>!ref(value,i)))invalid('array index')}
      else if(tag==='o'){
        if(!Array.isArray(payload))return invalid('record fields')
        const keys=new Set<string>()
        for(const pair of payload){
          if(!Array.isArray(pair)||pair.length!==2||!ref(pair[0],i)||!ref(pair[1],i))invalid('record index')
          const key=rows[pair[0]]
          if(key?.[0]!=='s'||keys.has(key[1]))invalid('record key')
          keys.add((key as readonly ['s',string])[1])
        }
        // JSON object enumeration defines numeric key order. Refuse a wire
        // that changes the author's actual path/record order on decoding.
        const ordered=[...keys],canonical=Object.keys(Object.fromEntries(ordered.map(key=>[key,0])))
        if(ordered.some((key,j)=>canonical[j]!==key))invalid('record key order')
      }else invalid('node tag')
    }
    const typed=row as unknown as Node,key=JSON.stringify(typed)
    if(unique.has(key))invalid('duplicate node')
    unique.add(key);costs.push(cost(typed,costs));rows.push(typed)
  }
  const visited=new Set<number>();let next=0
  function visit(index:number){
    if(visited.has(index))return
    visited.add(index)
    for(const child of children(rows[index]!))visit(child)
    if(index!==next++)invalid('noncanonical postorder or unused node')
  }
  visit(root as number)
  if(next!==rows.length)invalid('unused node')
  // The original 2MiB wire bound applies to the canonical representation.
  // Strict JSON encoding also prevents alternate duplicate-key/whitespace
  // spellings of the same proof from becoming independent wire identities.
  if(wire!==JSON.stringify({version:1,nodes:rows,root}))invalid('noncanonical envelope')
  const values:unknown[]=[]
  for(const row of rows){
    switch(row[0]){
      case '0':values.push(null);break
      case 'u':values.push(undefined);break
      case 'b':case 's':values.push(row[1]);break
      case 'n':values.push(row[1]==='-0'?-0:row[1]);break
      case 'a':values.push(Object.freeze(row[1].map(index=>values[index])));break
      case 'o':values.push(Object.freeze(Object.fromEntries(row[1].map(([key,index])=>[values[key] as string,values[index]]))));break
    }
  }
  return values[root as number]
}

// Keep the drawing terminal schema at the public codec boundary. Future
// target-only terminals must use their own Host-selected schema here, not
// broaden this existing receipt decoder.
export function encodeDemandReceipt(receipt:DemandReceipt):string{
  return encodeCanonicalDemandValue(receipt)
}
export function decodeDemandReceipt(wire:unknown):DemandReceipt{
  const result=decodeCanonicalDemandValue(wire)
  const required=['id','identity','counts','angles','root','frames','work','reads','branches','pairPaths','outputs','inputs']
  if(!result||typeof result!=='object'||Array.isArray(result)||required.some(key=>!Object.hasOwn(result,key))||Object.keys(result).some(key=>![...required,'presentation','partRanges','aggregateOutputs','sourceObservation'].includes(key)))return invalid('receipt root')
  // The existing demand validator owns every semantic field and its actual
  // operation, producer, source, frame and role evidence after decoding.
  return result as DemandReceipt
}

// A caller must explicitly select the target-only codec; the normal drawing
// codec has no union or self-selected terminal fallback.
export function encodeColdProbeReceipt(receipt:ColdProbeReceipt):string{return encodeCanonicalDemandValue(receipt)}
export function decodeColdProbeReceipt(wire:unknown):ColdProbeReceipt{
  const result=decodeCanonicalDemandValue(wire)
  const required=['terminal','id','identity','target','counts','angles','root','frames','work','reads','branches','computed','inputs','inspections']
  if(!result||typeof result!=='object'||Array.isArray(result)||Object.keys(result).length!==required.length||required.some(key=>!Object.hasOwn(result,key))||Reflect.get(result,'terminal')!=='cold-computed-point')return invalid('cold probe root')
  return result as ColdProbeReceipt
}

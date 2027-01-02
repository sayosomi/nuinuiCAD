import type {CanvasGeometry} from './geometry.ts'
import type {DemandReceipt} from './demand.ts'

// SHA-256 data-integrity witness. The isolated opaque Worker deliberately
// has no SubtleCrypto capability. This is a synchronous bounded digest of
// already projected native result data, not a new authentication mechanism.
const constants=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
])
const rotate=(x:number,n:number)=>(x>>>n)|(x<<(32-n))
export function demandPathSha256(bytes:Uint8Array):string{
  if(bytes.byteLength>8*1024*1024)throw Error('Complex path witness exceeds its bound')
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19])
  const w=new Uint32Array(64)
  function block(view:DataView,offset:number){
    for(let i=0;i<16;i++)w[i]=view.getUint32(offset+i*4)
    for(let i=16;i<64;i++){
      const x=w[i-15]!,y=w[i-2]!
      w[i]=(w[i-16]!+(rotate(x,7)^rotate(x,18)^(x>>>3))+w[i-7]!+(rotate(y,17)^rotate(y,19)^(y>>>10)))>>>0
    }
    let a=h[0]!,b=h[1]!,c=h[2]!,d=h[3]!,e=h[4]!,f=h[5]!,g=h[6]!,j=h[7]!
    for(let i=0;i<64;i++){
      const t1=(j+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+constants[i]!+w[i]!)>>>0
      const t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))>>>0
      j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0
    }
    h[0]=(h[0]!+a)>>>0;h[1]=(h[1]!+b)>>>0;h[2]=(h[2]!+c)>>>0;h[3]=(h[3]!+d)>>>0
    h[4]=(h[4]!+e)>>>0;h[5]=(h[5]!+f)>>>0;h[6]=(h[6]!+g)>>>0;h[7]=(h[7]!+j)>>>0
  }
  const full=bytes.length-bytes.length%64,view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  for(let i=0;i<full;i+=64)block(view,i)
  // Only the final one/two blocks need padding; do not copy the full data.
  const remainder=bytes.length-full,padded=new Uint8Array(remainder<56?64:128)
  padded.set(bytes.subarray(full));padded[remainder]=0x80
  const tail=new DataView(padded.buffer)
  tail.setUint32(padded.length-4,bytes.length*8)
  for(let i=0;i<padded.length;i+=64)block(tail,i)
  return Array.from(h,x=>x.toString(16).padStart(8,'0')).join('')
}

function complexPathData(row:CanvasGeometry,output:DemandReceipt['outputs'][number]|undefined):boolean{
  return row.kind==='joinedPath'||row.kind==='offsetLine'||row.kind!=='point'&&output?.pathKind!==undefined
}
export function needsDemandPathData(receipt:DemandReceipt,geometry:readonly CanvasGeometry[]):boolean{
  return geometry.some((row,index)=>complexPathData(row,receipt.outputs[index]))
}
export function demandPathDataDigest(receipt:DemandReceipt,geometry:readonly CanvasGeometry[]):string{
  const {id,identity,outputs,inputs,work}=receipt
  if(!id||!identity||outputs.length!==geometry.length)throw Error('Missing complex path data')
  const key=(site:string,instance:string)=>JSON.stringify([site,instance])
  const encode=(_key:string,value:unknown)=>Object.is(value,-0)?'-0':value
  const bodies:CanvasGeometry[]=[]
  const byOccurrence=new Map<string,{index:number;text?:string}>()
  const rows=geometry.flatMap((row,index)=>{
    const output=outputs[index]
    if(!complexPathData(row,output)||!output)return []
    // Path names are separate from native geometry. Bind every displayed
    // path to the exact occurrence, but hash each distinct native body once.
    const occurrence=JSON.stringify([output.site,output.instance,output.ordinal,output.projection,output.splitId,output.member,output.pathKind,output.frames])
    const body={...row,path:[]}
    const previous=byOccurrence.get(occurrence)
    if(previous){
      previous.text??=JSON.stringify(bodies[previous.index],encode)
      if(previous.text!==JSON.stringify(body,encode))throw Error('Inconsistent visible native path alias')
      return [[output,previous.index] as const]
    }
    const bodyIndex=bodies.length
    bodies.push(body);byOccurrence.set(occurrence,{index:bodyIndex})
    return [[output,bodyIndex] as const]
  })
  // Bind the displayed native result to its original ordered invocation
  // and exact consumed occurrences, including hidden/repeated inputs. Use
  // one linear scan instead of repeating the path or input roster per alias.
  if(!rows.length)throw Error('Missing complex path data')
  const keys=new Set(rows.map(([output])=>key(output.site,output.instance)))
  const ownedWork=work.filter(row=>keys.has(key(row.site,row.instance)))
  const ownedInputs=inputs.filter(row=>keys.has(key(row.target.site,row.target.instance)))
  const text=JSON.stringify([id,identity,ownedWork,ownedInputs,rows,bodies],encode)
  if(text.length>8*1024*1024)throw Error('Complex path witness exceeds its bound')
  return demandPathSha256(new TextEncoder().encode(text))
}

import type { CanvasGeometry } from '@nuinuicad/sdk/development'
const negativeZeroKey='__nuiPointConversionNegativeZero'
export function encodePointConversionGeometry(geometry:readonly CanvasGeometry[]):string{
  return JSON.stringify(geometry,(_,value)=>Object.is(value,-0)?{[negativeZeroKey]:true}:value)
}
export function decodePointConversionGeometry(value:string|undefined):readonly CanvasGeometry[]|undefined{
  if(typeof value!=='string'||value.length>8*1024*1024)return
  try{
    const geometry:unknown=JSON.parse(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).length===1&&item[negativeZeroKey]===true?-0:item)
    if(!Array.isArray(geometry)||geometry.length>10000||!geometry.every(row=>row&&typeof row==='object'&&Array.isArray(row.path)&&row.path.every((key:unknown)=>typeof key==='string')&&['point','segment','arc','polyline','bezier','joinedPath','offsetLine'].includes(row.kind)))return
    // The accepted and fresh PatternSession results already checked the full
    // Canvas geometry; the compiler compares those exact rows again.
    return geometry as readonly CanvasGeometry[]
  }catch{/* Invalid conversion evidence. */}
}

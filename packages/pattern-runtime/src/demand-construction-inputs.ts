import type {DemandReceipt} from '@nuinuicad/sdk/development'

type Shape=Readonly<{numbers:readonly string[];choices:readonly (readonly [string,readonly (string|boolean)[]])[]}>
const shape=(numbers:readonly string[],choices:Shape['choices']=[]):Shape=>({numbers,choices})
const endpoints=['start','end'] as const
// The bounded materialized-argument witness is separate from geometry-use
// roles, and its exact shape comes from the admitted operation and mode.
const evidence:Readonly<Record<string,readonly Shape[]>>={
  polar:[shape(['angle','distance'])],polarLine:[shape(['angle','length'])],
  between:[shape(['distance']),shape(['ratio'])],
  onLine:[shape(['distance'],[['from',endpoints]]),shape(['ratio'],[['from',endpoints]])],
  tangentOffset:[shape(['distance','angle']),shape(['distance'],[['curveSide',['convex','concave']]])],
  intersection:[shape(['index'],[['extensions',[false,true]]])],
  commonTangent:[shape([],[['kind',['external','internal']],['side',['left','right']]])],
  bezierExtremePoint:[shape(['direction','segmentIndex'])],bezierBulgePoint:[shape(['segmentIndex'])],
}
function ownsRow(row:unknown):row is {role:string;value:unknown}{
  return !!row&&typeof row==='object'&&Object.keys(row).length===2&&Object.hasOwn(row,'role')&&Object.hasOwn(row,'value')
}
export function validPrivateConstructionInputs(row:DemandReceipt['work'][number],operation:string|undefined,observeSource:boolean):boolean{
  const shapes=observeSource&&operation&&Object.hasOwn(evidence,operation)?evidence[operation]:undefined
  if(!shapes)return !Object.hasOwn(row,'constructionNumbers')&&!Object.hasOwn(row,'constructionChoices')
  const numbers=row.constructionNumbers,choices=row.constructionChoices
  if(!Array.isArray(numbers)||Object.keys(numbers).length!==numbers.length)return false
  return shapes.some(shape=>{
    if(numbers.length!==shape.numbers.length||shape.choices.length===0&&Object.hasOwn(row,'constructionChoices'))return false
    if(shape.choices.length&&(!Array.isArray(choices)||choices.length!==shape.choices.length||Object.keys(choices).length!==choices.length))return false
    for(const [index,role] of shape.numbers.entries()){
      const entry=numbers[index]
      if(!Object.hasOwn(numbers,index)||!ownsRow(entry)||entry.role!==role||typeof entry.value!=='number'||!Number.isFinite(entry.value))return false
    }
    for(const [index,[role,domain]] of shape.choices.entries()){
      const entry=choices?.[index]
      if(!choices||!Object.hasOwn(choices,index)||!ownsRow(entry)||entry.role!==role||!domain.some(value=>value===entry.value))return false
    }
    return true
  })
}

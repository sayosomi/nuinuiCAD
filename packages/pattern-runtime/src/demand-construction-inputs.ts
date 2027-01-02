import type {DemandReceipt} from '@nuinuicad/sdk/development'

type Shape=Readonly<{numbers:readonly string[];choices:readonly (readonly [string,readonly (string|boolean)[]])[]}>
const shape=(numbers:readonly string[],choices:Shape['choices']=[]):Shape=>({numbers,choices})
const endpoints=['start','end'] as const
// The bounded materialized-argument witness is separate from geometry-use
// roles, and its exact shape comes from the admitted operation and mode.
const evidence:Readonly<Record<string,readonly Shape[]>>={
  transform:[[],['angle'],['scale'],['angle','scale']].flatMap(numbers=>[shape(numbers),shape(numbers,[['mirrorX',[false,true]]])]),
  polar:[shape(['angle','distance'])],polarLine:[shape(['angle','length'])],
  between:[shape(['distance']),shape(['ratio'])],
  onLine:[shape(['distance'],[['from',endpoints]]),shape(['ratio'],[['from',endpoints]])],
  tangentOffset:[shape(['distance','angle']),shape(['distance'],[['curveSide',['convex','concave']]])],
  edge:[shape(['intersectionIndex'],[['endpoint1',endpoints],['endpoint2',endpoints]])],
  extendTrim:[shape([],[['endpoint',endpoints]])],
  offsetLine:[shape(['distance'],[['side',['left','right']],['closed',[false,true]],['suppressTrimWarnings',[false,true]]])],
  join:[shape([],[['closed',[false,true]]])],
  extract:[shape([]),shape([],[['left',endpoints]]),shape([],[['right',endpoints]]),shape([],[['left',endpoints],['right',endpoints]])],
  intersection:[shape(['index'],[['extensions',[false,true]]])],
  commonTangent:[shape([],[['kind',['external','internal']],['side',['left','right']]])],
  bezierExtremePoint:[shape(['direction','segmentIndex'])],bezierBulgePoint:[shape(['segmentIndex'])],
}
function dataSlot(value:object,key:PropertyKey):PropertyDescriptor|undefined{
  const slot=Object.getOwnPropertyDescriptor(value,key)
  return slot?.enumerable&&'value' in slot?slot:undefined
}
function denseOwnArray(value:unknown,maximum:number):value is readonly unknown[]{
  if(!Array.isArray(value)||value.length>maximum||Object.getPrototypeOf(value)!==Array.prototype||Reflect.ownKeys(value).length!==value.length+1)return false
  for(let i=0;i<value.length;i++)if(!dataSlot(value,i))return false
  return true
}
function ownsRow(row:unknown):row is {role:string;value:unknown}{
  return !!row&&typeof row==='object'&&(Object.getPrototypeOf(row)===Object.prototype||Object.getPrototypeOf(row)===null)
    &&Reflect.ownKeys(row).length===2&&!!dataSlot(row,'role')&&!!dataSlot(row,'value')
}
export function validPrivateConstructionInputs(row:DemandReceipt['work'][number],operation:string|undefined,observeSource:boolean):boolean{
  if(Object.getPrototypeOf(row)!==Object.prototype&&Object.getPrototypeOf(row)!==null)return false
  const shapes=observeSource&&operation&&Object.hasOwn(evidence,operation)?evidence[operation]:undefined
  if(!shapes)return !Object.hasOwn(row,'constructionNumbers')&&!Object.hasOwn(row,'constructionChoices')
  const numbers=dataSlot(row,'constructionNumbers')?.value,choiceSlot=dataSlot(row,'constructionChoices'),choices=choiceSlot?.value
  if(!denseOwnArray(numbers,Math.max(...shapes.map(shape=>shape.numbers.length)))||Object.hasOwn(row,'constructionChoices')&&!choiceSlot)return false
  return shapes.some(shape=>{
    if(numbers.length!==shape.numbers.length||shape.choices.length===0&&Object.hasOwn(row,'constructionChoices'))return false
    if(shape.choices.length&&(!denseOwnArray(choices,shape.choices.length)||choices.length!==shape.choices.length))return false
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

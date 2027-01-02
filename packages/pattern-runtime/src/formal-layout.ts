import {captureFormalPreparation} from './formal-preparation-seal.ts'
import type {CanvasGeometry,SourceOccurrence} from '@nuinuicad/sdk/development'
import {printPaperDimensions,type printPaperOptions,type printOrientationValues} from '@nuinuicad/nui-language/output-settings'
import type {ExecutionIdentity} from './contracts.ts'

// Host-private fixture designation, not saved author Layout syntax. The
// numeric settings are supplied explicitly by this internal owner, never
// presented as authored placement values or editable source spans.
type FormalLayoutSelection=Readonly<{
  selection:readonly string[]
  origin?:readonly string[]
  placements:readonly Readonly<{id:string;at:Readonly<{x:number;y:number}>;scale:number;angleDeg:number;mirror:boolean|'both'}>[]
}>
export type FormalSvgLayoutDescriptor=FormalLayoutSelection&Readonly<{kind:'private-svg-layout';marginMm:number}>
export type FormalPrintLayoutDescriptor=FormalLayoutSelection&Readonly<{
  kind:'private-print-layout';paper:(typeof printPaperOptions)[number]['id'];orientation:(typeof printOrientationValues)[number];overlapMm:number
}>
export type FormalLayoutDescriptor=FormalSvgLayoutDescriptor|FormalPrintLayoutDescriptor
export type FormalLayoutLeaf=Readonly<{
  slot:string;publicPath:readonly string[];drawingPath?:readonly string[];site:string
  childPublicPath?:readonly string[];receiverSite?:string
  kind:'segment'|'arc'|'bezier'|'polyline'|'joinedPath'|'point'
}>
export type FormalLayoutReceiverProof=Readonly<{
  site:string;definition:Readonly<{file:string;range:Readonly<{start:number;end:number}>}>
  inputSlot:string;inputMember:string;callerPointSite:string;publicOriginPath:readonly string[]
  requiredPointUses:readonly Readonly<{site:string;role:string}>[]
}>
export type FormalLayoutSelectionProof=Readonly<{
  leaves:readonly FormalLayoutLeaf[];origin?:FormalLayoutLeaf;receiver?:FormalLayoutReceiverProof
}>
export type FormalLayoutProof=FormalLayoutSelectionProof&Readonly<{rootCallSite:string}>
export type FormalLayoutPath=Readonly<{leaf:FormalLayoutLeaf;occurrence:SourceOccurrence;geometry:Exclude<CanvasGeometry,{kind:'point'}>}>
export type FormalLayoutInputs=Readonly<{
  identity:ExecutionIdentity;designationId:string;layout:FormalLayoutDescriptor;preparationSeal:string;artifactFingerprint:string
  paths:readonly FormalLayoutPath[];origin:Readonly<{position:Readonly<{x:number;y:number}>;leaf?:FormalLayoutLeaf;occurrence?:SourceOccurrence}>
}>
export const formalFieldName=(key:string)=>/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(key)&&!['__proto__','constructor','prototype'].includes(key)
const ownKeys=(value:object,required:readonly string[],optional:readonly string[]=[])=>{
  const keys=Object.keys(value)
  return required.every(k=>keys.includes(k))&&keys.every(k=>required.includes(k)||optional.includes(k))
}
function path(value:unknown):readonly string[]{
  if(!Array.isArray(value)||!value.length||!value.every(key=>typeof key==='string'&&formalFieldName(key)))throw Error('Invalid selected public drawing path')
  return Object.freeze([...value])
}
// captureFormalPreparation checks finite scalars, plain own data, structural
// bounds and cycles before we evaluate any descriptor field.
export function normalizeFormalLayout(input:FormalLayoutDescriptor):FormalLayoutDescriptor{
  const {owned}=captureFormalPreparation(input)
  if(!owned||typeof owned!=='object'||!Array.isArray(owned.placements)||!owned.placements.length)
    throw Error('Invalid private Layout designation')
  const common=['kind','selection','placements']
  if(owned.kind==='private-svg-layout'){
    if(!ownKeys(owned,[...common,'marginMm'],['origin'])||typeof owned.marginMm!=='number'||owned.marginMm<0)
      throw Error('Invalid private SVG Layout designation')
  }else if(owned.kind==='private-print-layout'){
    const dimensions=printPaperDimensions(owned.paper,owned.orientation)
    if(!ownKeys(owned,[...common,'paper','orientation','overlapMm'],['origin'])||!dimensions||
      typeof owned.overlapMm!=='number'||owned.overlapMm<0||
      !(dimensions.paperWidthMm-2*owned.overlapMm>0&&dimensions.paperHeightMm-2*owned.overlapMm>0))
      throw Error('Invalid private print Layout designation')
  }else throw Error('Invalid private Layout designation')
  const ids=new Set<string>()
  const placements=owned.placements.map(p=>{
    if(!p||typeof p!=='object'||!ownKeys(p,['id','at','scale','angleDeg','mirror'])||typeof p.id!=='string'||!p.id||ids.has(p.id)||
      !p.at||typeof p.at!=='object'||!ownKeys(p.at,['x','y'])||typeof p.at.x!=='number'||typeof p.at.y!=='number'||
      typeof p.scale!=='number'||!(p.scale>0)||typeof p.angleDeg!=='number'||(typeof p.mirror!=='boolean'&&p.mirror!=='both'))
      throw Error('Invalid private Layout placement')
    ids.add(p.id)
    return Object.freeze({id:p.id,at:Object.freeze({x:p.at.x,y:p.at.y}),scale:p.scale,angleDeg:p.angleDeg,mirror:p.mirror})
  })
  const selection={selection:path(owned.selection),...(owned.origin===undefined?{}:{origin:path(owned.origin)}),placements:Object.freeze(placements)}
  return Object.freeze(owned.kind==='private-svg-layout'?{...selection,kind:owned.kind,marginMm:owned.marginMm}:
    {...selection,kind:owned.kind,paper:owned.paper,orientation:owned.orientation,overlapMm:owned.overlapMm})
}
export function sameFormalLayout(a:FormalLayoutDescriptor|undefined,b:FormalLayoutDescriptor|undefined):boolean{
  if(!a||!b)return a===b
  try{return captureFormalPreparation(normalizeFormalLayout(a)).canonical===captureFormalPreparation(normalizeFormalLayout(b)).canonical}catch{return false}
}

import ts from 'typescript'
import { createHash } from 'node:crypto'
import { sourceFingerprint } from './dependencies.ts'
import type { ArgumentEdit, ArgumentSite, SourceSites, Span } from './source-sites.ts'
import type { ReusableCanvasProof } from './reuse-proof.ts'
import { sameReferenceOccurrence } from './source-occurrence.ts'
import type { SourceInspection, SourceOccurrence, PolarDragTarget, PolarDragValues, SourceOutput } from '@nuinuicad/sdk/development'
import type { NumericDragTarget, NumericDragValues } from '@nuinuicad/sdk/development'
import { correspondsEdits, siteAfterEdits } from './reference-pick.ts'

type Literal<R extends string> = Readonly<{role:R;sourceRole:R|(R extends keyof NumericDragValues?'x'|'y':never);range:Span;text:string;value:number}>
export type DragLiteral = Literal<keyof NumericDragValues>
type PolarLiteral = Literal<keyof PolarDragValues>
type StaticPolarTarget = Readonly<Omit<PolarDragTarget,'outputPath'> & {file:string;fileHash:string;occurrence:SourceOccurrence;call:Span;angle?:PolarLiteral;distance?:PolarLiteral}>
export type CertifiedPolarDragTarget = StaticPolarTarget & Pick<PolarDragTarget,'outputPath'>
type Target = CertifiedDragTarget | CertifiedPolarDragTarget
type Values = NumericDragValues | PolarDragValues
type StaticDragTarget = Readonly<Omit<NumericDragTarget,'outputPath'> & {file:string;call:Span;operation:'point'|'offset';dx?:DragLiteral;dy?:DragLiteral}>
export type CertifiedDragTarget = Readonly<StaticDragTarget & Pick<NumericDragTarget,'outputPath'>>

// Use the TypeScript literal syntax, including an explicit sign, and reject
// formulas, comments, non-finite numbers and assumed argument positions.
function numericLiteral(text:string,arg:ArgumentSite):DragLiteral|PolarLiteral|undefined{
  if(arg.kind!=='literal'||arg.type!=='number'||arg.shorthand||!['x','y','dx','dy','angle','distance'].includes(arg.role)
    ||arg.value.start<0||arg.value.end<=arg.value.start||arg.value.end>text.length)return undefined
  const raw=text.slice(arg.value.start,arg.value.end)
  const file=ts.createSourceFile('literal.ts','('+raw+')',ts.ScriptTarget.Latest,true)
  const statement=file.statements[0]
  if(file.statements.length!==1||!statement||!ts.isExpressionStatement(statement)||!ts.isParenthesizedExpression(statement.expression))return undefined
  let node=statement.expression.expression,sign=1
  if(ts.isPrefixUnaryExpression(node)&&(node.operator===ts.SyntaxKind.MinusToken||node.operator===ts.SyntaxKind.PlusToken)){
    sign=node.operator===ts.SyntaxKind.MinusToken?-1:1;node=node.operand
  }
  if(!ts.isNumericLiteral(node))return undefined
  const value=sign*Number(node.text)
  if(!Number.isFinite(value))return undefined
  if(arg.role==='angle'||arg.role==='distance')return {role:arg.role,sourceRole:arg.role,range:arg.value,text:raw,value}
  return {role:arg.role==='x'||arg.role==='dx'?'dx':'dy',sourceRole:arg.role as DragLiteral['sourceRole'],range:arg.value,text:raw,value}
}

// Resolve the exact compiler-owned numeric argument under the caret or
// full selection; references and expressions are available for guidance
// only, never for writable numeric literal authority.
export function selectedNumericDragArgument(table:SourceSites,file:string,text:string,selection:Span,polar=false){
  if(!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start||selection.end>text.length)return undefined
  const hash=createHash('sha256').update(text).digest('hex')
  const candidates=table.calls.filter(call=>call.file===file&&call.fileHash===hash&&(call.operation==='offset'||call.operation==='point'||polar&&call.operation==='polar')).flatMap(call=>
    call.arguments.filter(argument=>(call.operation==='point'?['x','y']:call.operation==='polar'?['angle','distance']:['dx','dy']).includes(argument.role)&&argument.type==='number'
      &&argument.value.start<argument.value.end&&argument.value.start>=0&&argument.value.end<=text.length)
      .map(argument=>({call,argument})))
  const inside=candidates.filter(({argument:{value:range}})=>selection.start===selection.end
    ?range.start<=selection.start&&selection.start<range.end
    :range.start===selection.start&&range.end===selection.end)
  const matches=inside.length||selection.start!==selection.end?inside:candidates.filter(({argument})=>argument.value.end===selection.start)
  return matches.length===1?matches[0]:undefined
}
export function selectedNumericDragLiteral(table:SourceSites,file:string,text:string,selection:Span):
  Readonly<{site:string;literal:DragLiteral}>|undefined{
  const selected=selectedNumericDragArgument(table,file,text,selection)
  const literal=selected&&numericLiteral(text,selected.argument)
  return literal&&selected?{site:selected.call.id,literal:literal as DragLiteral}:undefined
}
export function selectedPolarDragLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,true)
  const literal=selected?.call.operation==='polar'&&numericLiteral(text,selected.argument)
  return literal?{site:selected.call.id,literal:literal as PolarLiteral}:undefined
}

function consumedPolar(rows:readonly SourceInspection[],site:string,output?:SourceOutput){
  const inputs=rows.filter(row=>row.target.site===site)
  const occurrence=inputs[0]?.target
  if(!occurrence||occurrence.projection!=='result'||occurrence.ordinal!==0||inputs.length!==4
    ||output&&!sameReferenceOccurrence(occurrence,output)||inputs.some(row=>!sameReferenceOccurrence(row.target,occurrence)))return
  const get=(role:string)=>inputs.find(row=>row.role===role)?.value
  const from=get('from'),angle=get('angle'),distance=get('distance')
  if(from?.kind==='point'&&angle?.kind==='number'&&distance?.kind==='number'&&get('result')?.kind==='point'
    &&[from.point.x,from.point.y,angle.value,distance.value].every(Number.isFinite))
    return {from:from.point,angle:angle.value,distance:distance.value,occurrence}
}

// Intersect the real compiler identity/roles with the stricter certified
// static invocation graph. Neither authority is invented by Canvas labels.
export function certifiedDragTargets(table:SourceSites,sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof,inspections?:readonly SourceInspection[]):readonly (StaticDragTarget|StaticPolarTarget)[]{
  if(table.identity.sourceFingerprint!==sourceFingerprint(sources))return []
  const bySite=new Map<string,SourceInspection[]>()
  for(const row of inspections??[]){
    const rows=bySite.get(row.target.site)??[]
    rows.push(row);bySite.set(row.target.site,rows)
  }
  return table.calls.flatMap<StaticDragTarget|StaticPolarTarget>(call=>{
    const path=proof.uniqueGeometryPaths.get(call.id),text=sources.get(call.file)
    const operation=call.operation
    if((operation!=='offset'&&operation!=='point'&&operation!=='polar')||!path?.length||!text||call.fileHash!==createHash('sha256').update(text).digest('hex'))return []
    if(operation==='polar'){
      const inputs=consumedPolar(bySite.get(call.id)??[],call.id)
      const a=call.arguments.find(arg=>arg.role==='angle'),d=call.arguments.find(arg=>arg.role==='distance')
      if(!inputs||!a||!d||a.type!=='number'||d.type!=='number'||a.value.start<d.value.end&&d.value.start<a.value.end
        ||inputs.occurrence.frames.length!==path.length||inputs.occurrence.frames.some((frame,i)=>frame.site!==path[i]||frame.ordinal!==0))return []
      const angle=numericLiteral(text,a) as PolarLiteral|undefined,distance=numericLiteral(text,d) as PolarLiteral|undefined
      if(!angle&&!distance||angle&&!Object.is(angle.value,inputs.angle)||distance&&!Object.is(distance.value,inputs.distance))return []
      const writable=(['angle','distance'] as const).filter(role=>role==='angle'?angle:distance)
      return [{site:call.id,path,operation,writable,from:inputs.from,original:{angle:inputs.angle,distance:inputs.distance},
        file:call.file,fileHash:call.fileHash,occurrence:inputs.occurrence,call:call.call,...(angle?{angle}:{}),...(distance?{distance}:{})}]
    }
    const dxArg=call.arguments.find(a=>a.role===(operation==='point'?'x':'dx'))
    const dyArg=call.arguments.find(a=>a.role===(operation==='point'?'y':'dy'))
    if(!dxArg||!dyArg||dxArg.type!=='number'||dyArg.type!=='number'
      ||dxArg.value.start<dyArg.value.end&&dyArg.value.start<dxArg.value.end)return []
    const dx=numericLiteral(text,dxArg) as DragLiteral|undefined,dy=numericLiteral(text,dyArg) as DragLiteral|undefined
    if(!dx&&!dy)return []
    // Fixed slots carry zero only in the motion protocol. The authored
    // expression still supplies the actual coordinate on every traversal.
    const writable=(['dx','dy'] as const).filter(role=>role==='dx'?dx:dy)
    return [{site:call.id,path,operation,writable,original:{dx:dx?.value??0,dy:dy?.value??0},
      file:call.file,call:call.call,...(dx?{dx}:{}),...(dy?{dy}:{})}]
  })
}
export function selectedDragTarget(targets:readonly (StaticDragTarget|StaticPolarTarget)[],output:SourceOutput):Target|undefined{
  if(output.projection!=='result'||output.ordinal!==0||!output.frames.length||!output.path.length||output.path.length>1024||output.path.some(key=>typeof key!=='string'))return undefined
  const matches=targets.filter(target=>target.site===output.site&&(target.operation!=='polar'||sameReferenceOccurrence(target.occurrence,output))
    &&target.path.length===output.frames.length
    &&target.path.every((site,i)=>site===output.frames[i]?.site&&output.frames[i]?.ordinal===0))
  return matches.length===1?{...matches[0]!,outputPath:[...output.path]}:undefined
}

// The static part call instrumentation and the exact numeric wrappers are
// applied together in original coordinates, preserving the normal argument
// evaluation order. The trusted helper import is inaccessible to authors.
export function instrumentDragTarget(sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof,target:Target):ReadonlyMap<string,readonly {at:number;text:string}[]>{
  const text=sources.get(target.file),path=proof.uniqueGeometryPaths.get(target.site)
  if(text===undefined||!path||path.length!==target.path.length||path.some((site,i)=>site!==target.path[i]))throw Error('Drag proof is stale')
  const file=ts.createSourceFile(target.file,text,ts.ScriptTarget.Latest,true)
  const names=new Set<string>()
  function visit(node:ts.Node){if(ts.isIdentifier(node))names.add(node.text);ts.forEachChild(node,visit)}
  visit(file)
  let helper='__nuiReadDragLiteral'
  while(names.has(helper))helper+='_'
  let capture='__nuiCaptureDragPoint'
  while(names.has(capture))capture+='_'
  const additions:{at:number;text:string}[]=[]
  for(const literal of literals(target)){
    if(text.slice(literal.range.start,literal.range.end)!==literal.text)throw Error('Drag literal is stale')
    additions.push({at:literal.range.start,text:helper+'('+JSON.stringify(target.site)+','+JSON.stringify(literal.role)+','},
      {at:literal.range.end,text:')'})
  }
  additions.push({at:target.call.start,text:capture+'('+JSON.stringify(target.site)+','},{at:target.call.end,text:')'})
  additions.push({at:text.length,text:'\n;import {readNumericDragLiteral as '+helper+',captureNumericDragPoint as '+capture+'} from "nui:source-trace";\n'})
  const edits=new Map(proof.edits)
  edits.set(target.file,[...(edits.get(target.file)??[]),...additions])
  return edits
}

export type DragValues=NumericDragValues
function literals(target:Target){
  return target.operation==='polar'?target.writable.map(role=>target[role]!):target.writable.map(role=>target[role]!)
}
function validValues(target:Target,values:Values){
  if(!values||typeof values!=='object'||Object.keys(values).length!==2)return false
  const roles=target.operation==='polar'?['angle','distance']:['dx','dy']
  if(roles.some(role=>!Object.hasOwn(values,role))||!target.writable.length||target.writable.length>2
    ||new Set<string>(target.writable).size!==target.writable.length||target.writable.some(role=>!roles.includes(role)))return false
  if(target.operation==='polar')return 'angle' in values&&Number.isFinite(values.angle)&&Number.isFinite(values.distance)
    &&(!!target.angle||Object.is(values.angle,target.original.angle))&&(!!target.distance||Object.is(values.distance,target.original.distance))
  return 'dx' in values&&Number.isFinite(values.dx)&&Number.isFinite(values.dy)&&(!!target.dx||values.dx===0)&&(!!target.dy||values.dy===0)
}
function read(values:Values,literal:DragLiteral|PolarLiteral){
  return (values as Partial<NumericDragValues & PolarDragValues>)[literal.role]!
}

// The host supplies the certified target, never a renderer-authored patch.
// An unchanged axis preserves the original bytes, including signed zero,
// separators and explicit '+'; only a changed numeric literal is replaced.
export function planNumericDragEdits(target:Target,text:string,values:Values):readonly ArgumentEdit[]|undefined{
  if(!validValues(target,values)||target.operation==='polar'&&createHash('sha256').update(text).digest('hex')!==target.fileHash)return undefined
  const edits:ArgumentEdit[]=[]
  for(const literal of literals(target)){
    const value=read(values,literal)
    if(!Number.isFinite(value)||literal.range.start<0||literal.range.end>text.length
      ||literal.range.start>=literal.range.end||text.slice(literal.range.start,literal.range.end)!==literal.text)return undefined
    if(Object.is(value,literal.value))continue
    const sign=Object.is(value,-0)||value<0?'-':literal.text.startsWith('+')?'+':''
    const originalSign=/^[+-](\s*)/u.exec(literal.text)
    const newText=sign+(sign&&originalSign?originalSign[1]:'')+String(Math.abs(value))
    edits.push({file:target.file,range:literal.range,oldText:literal.text,newText})
  }
  edits.sort((a,b)=>a.range.start-b.range.start)
  if(edits.some((edit,i)=>i>0&&edits[i-1]!.range.end>edit.range.start))return undefined
  return edits
}

// Verify the final real normal evaluation's selected source occurrence via
// the same edit-aware source-site mapping used by reference Pick. Geometry
// equality alone (coincident points) cannot establish this identity.
export function verifyNumericDragProposal(before:SourceSites,after:SourceSites,target:Target,
  selected:SourceOutput,edits:readonly ArgumentEdit[],newText:string,values:Values,outputs:readonly SourceOutput[],inspections?:readonly SourceInspection[]):boolean{
  if(selected.site!==target.site||selected.path.length!==target.outputPath.length||selected.path.some((part,i)=>part!==target.outputPath[i]))return false
  const mapped=siteAfterEdits(before,after,edits,target.site),call=after.calls.find(c=>c.id===mapped)
  if(!call||call.operation!==target.operation||call.file!==target.file)return false
  if(!validValues(target,values))return false
  for(const literal of literals(target)){
    const argument=call.arguments.find(a=>a.role===literal.sourceRole)
    const actual=argument&&numericLiteral(newText,argument)
    if(!actual||!Object.is(actual.value,read(values,literal)))return false
  }
  const matches=outputs.filter(output=>output.path.length===target.outputPath.length&&output.path.every((key,i)=>key===target.outputPath[i]))
  const output=matches[0]
  if(matches.length!==1||!output||!correspondsEdits(before,after,edits,selected,output))return false
  if(target.operation!=='polar')return true
  if(!sameReferenceOccurrence(selected,target.occurrence)||call.fileHash!==createHash('sha256').update(newText).digest('hex'))return false
  const actual=consumedPolar(inspections??[],call.id,output)
  if(!actual||!('angle' in values)||!Object.is(actual.from.x,target.from.x)||!Object.is(actual.from.y,target.from.y)
    ||!Object.is(actual.angle,values.angle)||!Object.is(actual.distance,values.distance)
    ||outputs.some(other=>other!==output&&sameReferenceOccurrence(other,output)))return false
  // Undo the sorted edits from left to right. Each restored prefix puts
  // the next span back at its original source offset.
  let original=newText
  for(const edit of edits){
    if(edit.file!==target.file||original.slice(edit.range.start,edit.range.start+edit.newText.length)!==edit.newText)return false
    original=original.slice(0,edit.range.start)+edit.oldText+original.slice(edit.range.start+edit.newText.length)
  }
  const expected=planNumericDragEdits(target,original,values)
  return !!expected&&expected.length===edits.length&&expected.every((edit,i)=>edit.range.start===edits[i]!.range.start
    &&edit.range.end===edits[i]!.range.end&&edit.oldText===edits[i]!.oldText&&edit.newText===edits[i]!.newText)
}

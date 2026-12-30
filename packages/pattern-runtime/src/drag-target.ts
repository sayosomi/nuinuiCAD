import ts from 'typescript'
import { createHash } from 'node:crypto'
import { sourceFingerprint } from './dependencies.ts'
import type { ArgumentEdit, ArgumentSite, SourceSites, Span } from './source-sites.ts'
import type { ReusableCanvasProof } from './reuse-proof.ts'
import type { SourceOutput } from '@nuinuicad/sdk/development'
import type { NumericDragTarget, NumericDragValues } from '@nuinuicad/sdk/development'
import { correspondsEdits, siteAfterEdits } from './reference-pick.ts'

export type DragLiteral = Readonly<{role:'dx'|'dy';range:Span;text:string;value:number}>
type StaticDragTarget = Readonly<Omit<NumericDragTarget,'outputPath'> & {file:string;call:Span;dx:DragLiteral;dy:DragLiteral}>
export type CertifiedDragTarget = Readonly<StaticDragTarget & Pick<NumericDragTarget,'outputPath'>>

// Use the TypeScript literal syntax, including an explicit sign, and reject
// formulas, comments, non-finite numbers and assumed argument positions.
function numericLiteral(text:string,arg:ArgumentSite):DragLiteral|undefined{
  if(arg.kind!=='literal'||arg.type!=='number'||arg.shorthand||!['dx','dy'].includes(arg.role)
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
  return {role:arg.role as DragLiteral['role'],range:arg.value,text:raw,value}
}

// Resolve the exact compiler-owned offset argument under the caret or
// full selection; references and expressions are available for guidance
// only, never for writable numeric literal authority.
export function selectedNumericDragArgument(table:SourceSites,file:string,text:string,selection:Span){
  if(!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start||selection.end>text.length)return undefined
  const hash=createHash('sha256').update(text).digest('hex')
  const candidates=table.calls.filter(call=>call.file===file&&call.fileHash===hash&&call.operation==='offset').flatMap(call=>
    call.arguments.filter(argument=>['dx','dy'].includes(argument.role)&&argument.type==='number'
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
  return literal&&selected?{site:selected.call.id,literal}:undefined
}

// Intersect the real compiler identity/roles with the stricter certified
// static invocation graph. Neither authority is invented by Canvas labels.
export function certifiedDragTargets(table:SourceSites,sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof):readonly StaticDragTarget[]{
  if(table.identity.sourceFingerprint!==sourceFingerprint(sources))return []
  return table.calls.flatMap(call=>{
    const path=proof.uniqueGeometryPaths.get(call.id),text=sources.get(call.file)
    if(call.operation!=='offset'||!path?.length||!text||call.fileHash!==createHash('sha256').update(text).digest('hex'))return []
    const dxArg=call.arguments.find(a=>a.role==='dx'),dyArg=call.arguments.find(a=>a.role==='dy')
    const dx=dxArg&&numericLiteral(text,dxArg),dy=dyArg&&numericLiteral(text,dyArg)
    if(!dx||!dy||dx.range.start<dy.range.end&&dy.range.start<dx.range.end)return []
    return [{site:call.id,path,original:{dx:dx.value,dy:dy.value},file:call.file,call:call.call,dx,dy}]
  })
}
export function selectedDragTarget(targets:readonly StaticDragTarget[],output:SourceOutput):CertifiedDragTarget|undefined{
  if(output.projection!=='result'||output.ordinal!==0||!output.frames.length||!output.path.length||output.path.length>1024||output.path.some(key=>typeof key!=='string'))return undefined
  const matches=targets.filter(target=>target.site===output.site&&target.path.length===output.frames.length
    &&target.path.every((site,i)=>site===output.frames[i]?.site&&output.frames[i]?.ordinal===0))
  return matches.length===1?{...matches[0]!,outputPath:[...output.path]}:undefined
}

// The static part call instrumentation and the exact numeric wrappers are
// applied together in original coordinates, preserving the normal argument
// evaluation order. The trusted helper import is inaccessible to authors.
export function instrumentDragTarget(sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof,target:CertifiedDragTarget):ReadonlyMap<string,readonly {at:number;text:string}[]>{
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
  for(const literal of [target.dx,target.dy]){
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

// The host supplies the certified target, never a renderer-authored patch.
// An unchanged axis preserves the original bytes, including signed zero,
// separators and explicit '+'; only a changed numeric literal is replaced.
export function planNumericDragEdits(target:CertifiedDragTarget,text:string,values:DragValues):readonly ArgumentEdit[]|undefined{
  const edits:ArgumentEdit[]=[]
  for(const literal of [target.dx,target.dy]){
    const value=values[literal.role]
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
export function verifyNumericDragProposal(before:SourceSites,after:SourceSites,target:CertifiedDragTarget,
  selected:SourceOutput,edits:readonly ArgumentEdit[],newText:string,values:DragValues,outputs:readonly SourceOutput[]):boolean{
  if(selected.site!==target.site||selected.path.length!==target.outputPath.length||selected.path.some((part,i)=>part!==target.outputPath[i]))return false
  const mapped=siteAfterEdits(before,after,edits,target.site),call=after.calls.find(c=>c.id===mapped)
  if(!call||call.operation!=='offset'||call.file!==target.file)return false
  for(const role of ['dx','dy'] as const){
    const argument=call.arguments.find(a=>a.role===role)
    const actual=argument&&numericLiteral(newText,argument)
    if(!actual||!Object.is(actual.value,values[role]))return false
  }
  const matches=outputs.filter(output=>output.path.length===target.outputPath.length&&output.path.every((key,i)=>key===target.outputPath[i]))
  return matches.length===1&&correspondsEdits(before,after,edits,selected,matches[0]!)
}

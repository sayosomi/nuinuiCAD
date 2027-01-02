import {consumedPolar} from './polar-motion-evidence.ts'
import { sameCanvasGeometry } from './canvas-geometry.ts'
import { fixedOperand, consumedCurveSide, consumedTangent, consumedStation } from './station-drag.ts'
import { endpointStepOperands, tangentStepOperands, stationStepOperands, stationGeometryKey, type CurveSideStepValues, type CurveSideStepTarget, type TangentDragTarget, type StationDragTarget, type StationDragValues } from '@nuinuicad/sdk/development'
import { consumedBezier, sameBezierFrame, type BezierSelection, type BezierTopology } from './bezier-drag.ts'
import type { BezierDragValues, CanvasGeometry } from '@nuinuicad/sdk/development'
import { validSourceInspections, validTarget } from './source-inspection.ts'
import { isDeepStrictEqual } from 'node:util'
import { expressionStep, uniqueStepOccurrence, type ExpressionStep } from './expression-step.ts'
import ts from 'typescript'
import { createHash } from 'node:crypto'
import { sourceFingerprint } from './dependencies.ts'
import {admitsNumericWrapper,numericWrapperProofFor,unwrapReturnExpression,type ArgumentEdit,type ArgumentSite,type SourceSites,type Span,type CallSite,type NumericWrapperProof} from './source-sites.ts'
import {literalNumericMetadata,type NumericMetadata,type NumericLiteral as MetadataLiteral} from './numeric-metadata-syntax.ts'
import type { ReusableCanvasProof } from './reuse-proof.ts'
import { sourceReferenceKind } from './source-operation.ts'
import { sameReferenceOccurrence } from './source-occurrence.ts'
import type { SourceUse, SourceInspection, SourceOccurrence, PolarDragTarget, PolarDragValues, SourceOutput } from '@nuinuicad/sdk/development'
import type { NumericDragTarget, NumericDragValues } from '@nuinuicad/sdk/development'
import { correspondsEdits, siteAfterEdits } from './reference-pick.ts'

type WrappedArgument=Readonly<{argument:Span;call:Span;prefix:string;suffix:string}>
type Literal<R extends string> = Readonly<{role:R;sourceRole:R|(R extends keyof NumericDragValues?'x'|'y':never);range:Span;text:string;value:number;wrapper?:WrappedArgument}>
export type DragLiteral = Literal<keyof NumericDragValues>
export type PolarLiteral = Literal<keyof PolarDragValues>
type StepProof=Readonly<{expressionStep:ExpressionStep;baseline:number;result:{x:number;y:number}}>
export type StepFrame=Readonly<{uses:readonly SourceUse[];outputs:readonly SourceOutput[];geometry:readonly CanvasGeometry[]}>
type StaticPolarTarget = Readonly<Omit<PolarDragTarget,'outputPath'> & {file:string;fileHash:string;occurrence:SourceOccurrence;call:Span;angle?:PolarLiteral;distance?:PolarLiteral;stepProof?:StepProof & {origins:readonly SourceOccurrence[];producers:StaticStationTarget['producers']}}>
export type CertifiedPolarDragTarget = StaticPolarTarget & Pick<PolarDragTarget,'outputPath'>
export type BezierLiteral = Readonly<Omit<Literal<keyof BezierDragValues>,'sourceRole'> & {sourceRole:string}>
export type CertifiedBezierDragTarget = Readonly<BezierTopology & {
  file:string;fileHash:string;occurrence:SourceOccurrence;call:Span;angle?:BezierLiteral;length?:BezierLiteral
  stepProof?:Omit<StepProof,'result'> & {origins:readonly SourceOccurrence[];producers:StaticStationTarget['producers']}
}>
export type StationLiteral=Readonly<{role:'station';sourceRole:'distance'|'ratio';range:Span;text:string;value:number;wrapper?:WrappedArgument}>
type StaticStationTarget=Readonly<Omit<StationDragTarget,'outputPath'> & {
  file:string;fileHash:string;occurrence:SourceOccurrence;call:Span;station:StationLiteral;stepProof?:StepProof
  producers:readonly {file:string;call:Span;id:string}[]
}>
export type CertifiedStationDragTarget=StaticStationTarget & Pick<StationDragTarget,'outputPath'>
type StaticTangentTarget=Omit<StaticPolarTarget,'operation'|'from'|'stepProof'> & Omit<TangentDragTarget,'outputPath'> & Pick<StaticStationTarget,'producers'> & {stepProof?:StepProof}
export type CertifiedTangentDragTarget=StaticTangentTarget & Pick<TangentDragTarget,'outputPath'>
type SideLiteral=Readonly<{role:'curveSide';sourceRole:'curveSide';range:Span;text:string;value:'convex'|'concave'}>
type StaticCurveSideTarget=Omit<CurveSideStepTarget,'outputPath'> & Pick<StaticTangentTarget,'file'|'fileHash'|'occurrence'|'call'|'producers'> & ({choice:SideLiteral}|{distance:Literal<'distance'>})
export type CertifiedCurveSideStepTarget=StaticCurveSideTarget & Pick<CurveSideStepTarget,'outputPath'>
type Target = CertifiedCurveSideStepTarget | CertifiedTangentDragTarget | CertifiedStationDragTarget | CertifiedDragTarget | CertifiedPolarDragTarget | CertifiedBezierDragTarget
type Values = CurveSideStepValues | StationDragValues | NumericDragValues | PolarDragValues | BezierDragValues
type StaticDragTarget = Readonly<Omit<NumericDragTarget,'outputPath'> & {file:string;call:Span;operation:'point'|'offset';expressionStep?:ExpressionStep;dx?:DragLiteral;dy?:DragLiteral}>
export type CertifiedDragTarget = Readonly<StaticDragTarget & Pick<NumericDragTarget,'outputPath'>>

// A metadata wrapper participates as a normal number, but the only
// writable range is its separately certified inner literal. Reparse the
// complete authored argument and compare all metadata spans, not just a
// supplied numeric value or a coincidentally equal option.
type WrapperAuthority={file:string;proof:ReusableCanvasProof}|{file:string;numericProof:NumericWrapperProof}
function wrappedArgument(text:string,arg:ArgumentSite,proof?:WrapperAuthority):{literal:MetadataLiteral;wrapper:WrappedArgument}|undefined{
  const metadata=arg.numericMetadata
  if(!metadata||arg.kind!=='expression'||proof&&('proof' in proof?!proof.proof.numericCalls?.has(proof.file+':'+metadata.call.start+':'+metadata.call.end):!admitsNumericWrapper(proof.numericProof,proof.file,text,metadata.call)))return
  const raw=text.slice(arg.value.start,arg.value.end)
  const file=ts.createSourceFile('literal.ts','('+raw+')',ts.ScriptTarget.Latest,true),statement=file.statements[0]
  if(file.statements.length!==1||!statement||!ts.isExpressionStatement(statement)||!ts.isParenthesizedExpression(statement.expression))return
  const expression=unwrapReturnExpression(statement.expression.expression)
  if(!ts.isCallExpression(expression))return
  const parsed=literalNumericMetadata(expression)
  if(!parsed)return
  const offset=arg.value.start-1
  const range=(span:Span):Span=>({start:span.start+offset,end:span.end+offset})
  const literal=(value:MetadataLiteral):MetadataLiteral=>({...value,range:range(value.range)})
  const mapped:NumericMetadata={...parsed,call:range(parsed.call),value:literal(parsed.value),options:range(parsed.options),
    optionLiterals:Object.fromEntries(Object.entries(parsed.optionLiterals).map(([role,value])=>[role,literal(value)]))}
  if(!isDeepStrictEqual(mapped,metadata))return
  return {literal:mapped.value,wrapper:{argument:arg.value,call:mapped.call,
    prefix:text.slice(arg.value.start,mapped.value.range.start),suffix:text.slice(mapped.value.range.end,arg.value.end)}}
}
// Use the TypeScript literal syntax, including an explicit sign, and reject
// formulas, comments, non-finite numbers and assumed argument positions.
function numericLiteral(text:string,arg:ArgumentSite,overrideRole?:keyof BezierDragValues|'station',proof?:WrapperAuthority):StationLiteral|DragLiteral|PolarLiteral|BezierLiteral|undefined{
  if(arg.type!=='number'||arg.shorthand||!overrideRole&&!['x','y','dx','dy','angle','distance'].includes(arg.role)
    ||arg.value.start<0||arg.value.end<=arg.value.start||arg.value.end>text.length)return undefined
  const wrapped=wrappedArgument(text,arg,proof)
  let data:{range:Span;text:string;value:number;wrapper?:WrappedArgument}
  if(wrapped)data={...wrapped.literal,wrapper:wrapped.wrapper}
  else{
    if(arg.kind!=='literal'||arg.numericMetadata)return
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
    data={range:arg.value,text:raw,value}
  }
  if(overrideRole){
    if(/\/\/|\/\*/u.test(data.text))return
    if(overrideRole==='station')return arg.role==='ratio'||arg.role==='distance'?{role:overrideRole,sourceRole:arg.role,...data}:undefined
    return {role:overrideRole,sourceRole:arg.role,...data}
  }
  if(arg.role==='angle'||arg.role==='distance')return {role:arg.role,sourceRole:arg.role,...data}
  return {role:arg.role==='x'||arg.role==='dx'?'dx':'dy',sourceRole:arg.role as DragLiteral['sourceRole'],...data}
}

// Resolve the exact compiler-owned numeric argument under the caret or
// full selection; references and expressions are available for guidance
// only, never for writable numeric literal authority.
function bezierSourceRole(sourceRole:string):{handle:BezierSelection['handle'];role:keyof BezierDragValues}|undefined{
  if(sourceRole==='startAngle'||sourceRole==='startLength')return {handle:'startLength',role:sourceRole==='startAngle'?'angle':'length'}
  if(sourceRole==='endAngle'||sourceRole==='endLength')return {handle:'endLength',role:sourceRole==='endAngle'?'angle':'length'}
  const match=/^intermediates\[(0|[1-9]\d*)\]\.(angle|incoming|outgoing)$/u.exec(sourceRole)
  if(!match)return
  const index=Number(match[1])
  if(!Number.isSafeInteger(index))return
  // A shared intermediate angle has a single source argument. Its incoming
  // handle is the stable Step occurrence; the actual proof checks both controls.
  return {handle:`intermediates[${index}].${match[2]==='outgoing'?'outgoing':'incoming'}`,role:match[2]==='angle'?'angle':'length'}
}
export function selectedNumericDragArgument(table:SourceSites,file:string,text:string,selection:Span,polar=false,bezier=false,station=false,tangent:boolean|'curveSide'=false){
  if(!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start||selection.end>text.length)return undefined
  const hash=createHash('sha256').update(text).digest('hex')
  const candidates=table.calls.filter(call=>call.file===file&&call.fileHash===hash&&(call.operation==='offset'||call.operation==='point'||tangent&&call.operation==='tangentOffset'&&call.arguments.some(a=>a.role==='curveSide')===(tangent==='curveSide')||polar&&call.operation==='polar'||bezier&&call.operation==='bezier'||station&&(call.operation==='onLine'||call.operation==='between'))).flatMap(call=>
    call.arguments.filter(argument=>(tangent==='curveSide'&&argument.role==='curveSide'||(call.operation==='bezier'?!!bezierSourceRole(argument.role):(call.operation==='point'?['x','y']:call.operation==='polar'||call.operation==='tangentOffset'?['angle','distance']:call.operation==='onLine'||call.operation==='between'?['distance','ratio']:['dx','dy']).includes(argument.role))&&argument.type==='number')
      &&argument.value.start<argument.value.end&&argument.value.start>=0&&argument.value.end<=text.length)
       .map(argument=>({call,argument,range:argument.numericMetadata?.value.range??argument.value})))
  const inside=candidates.filter(({range})=>selection.start===selection.end
    ?range.start<=selection.start&&selection.start<range.end
    :range.start===selection.start&&range.end===selection.end)
  const matches=inside.length||selection.start!==selection.end?inside:candidates.filter(({range})=>range.end===selection.start)
  const match=matches.length===1?matches[0]:undefined
  return match?{call:match.call,argument:match.argument}:undefined
}
export function selectedNumericDragLiteral(table:SourceSites,file:string,text:string,selection:Span):
  Readonly<{site:string;literal:DragLiteral}>|undefined{
  const selected=selectedNumericDragArgument(table,file,text,selection)
  const literal=selected&&numericLiteral(text,selected.argument)
  return literal&&selected?{site:selected.call.id,literal:literal as DragLiteral}:undefined
}
export function selectedExpressionStep(table:SourceSites,file:string,text:string,selection:Span){
  if(table.hasAuthorDiagnostics||!Number.isSafeInteger(selection.end))return
  const selected=selectedNumericDragArgument(table,file,text,{start:selection.start,end:selection.start},true,true,true,true)
  if(!selected||selection.end<selection.start||selection.end>selected.argument.value.end)return
  return expressionStep(table.identity,selected.call,selected.argument,text,selection)
}

function curveSideLiteral(call:SourceSites['calls'][number],text:string,proof?:ReusableCanvasProof){
  if(call.operation!=='tangentOffset'||call.arguments.length!==4)return
  const args=new Map(call.arguments.map(arg=>[arg.role,arg]))
  const side=args.get('curveSide'),d=args.get('distance')
  if(args.size!==4
    ||!args.has('line')||!args.has('base')||!!args.get('line')?.key!==!!args.get('base')?.key||!side?.key||!d?.key)return
  const raw=text.slice(side.value.start,side.value.end)
  const curveSide=raw==="'convex'"||raw==='"convex"'?'convex':raw==="'concave'"||raw==='"concave"'?'concave':undefined
  if(!curveSide)return
  const choice:SideLiteral={role:'curveSide',sourceRole:'curveSide',range:side.value,text:raw,value:curveSide}
  const literal=args.get('line')?.key&&numericLiteral(text,d,undefined,proof?{file:call.file,proof}:undefined)
  const distance=literal&&literal.role==='distance'&&!/\/\/|\/\*/u.test(literal.text)?literal as Literal<'distance'>:undefined
  return {choice,distance}
}
export function selectedCurveSideStepLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,false,false,false,'curveSide')
  if(!selected)return
  const data=curveSideLiteral(selected.call,text)
  const literal=selected.argument.role==='curveSide'?data?.choice:selected.argument.role==='distance'?data?.distance:undefined
  return literal&&{site:selected.call.id,literal}
}
export function selectedTangentDragLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,false,false,false,true)
  const literal=selected?.call.operation==='tangentOffset'&&numericLiteral(text,selected.argument)
  return literal&&!/\/\/|\/\*/u.test(literal.text)?{site:selected.call.id,literal:literal as PolarLiteral}:undefined
}
// Static bare-literal projection used by the private compiler target;
// never accepts the ordinary wrapper proof or a fixed expression.
export function privatePolarDragLiteral(call:CallSite,text:string,role:'angle'|'distance'){
  const argument=call.operation==='polar'?call.arguments.find(a=>a.role===role):undefined
  if(!argument||argument.kind!=='literal'||argument.numericMetadata)return
  const literal=numericLiteral(text,argument)
  return literal?.role===role?literal as PolarLiteral:undefined
}

export function selectedPolarDragLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,true)
  const literal=selected?.call.operation==='polar'&&numericLiteral(text,selected.argument)
  return literal?{site:selected.call.id,literal:literal as PolarLiteral}:undefined
}

export function selectedBezierDragLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,false,true)
  if(selected?.call.operation!=='bezier')return
  const descriptor=bezierSourceRole(selected.argument.role)
  const literal=descriptor&&numericLiteral(text,selected.argument,descriptor.role) as BezierLiteral|undefined
  return descriptor&&literal?{site:selected.call.id,literal,handle:descriptor.handle}:undefined
}

export function privateBetweenDragLiteral(call:CallSite,text:string){
  const args=call.operation==='between'?call.arguments.filter(a=>a.role==='ratio'||a.role==='distance'):[]
  const argument=args[0]
  if(args.length!==1||!argument||argument.kind!=='literal'||argument.numericMetadata)return
  const literal=numericLiteral(text,argument,'station')
  return literal?.role==='station'?literal:undefined
}

export function selectedStationDragLiteral(table:SourceSites,file:string,text:string,selection:Span){
  const selected=selectedNumericDragArgument(table,file,text,selection,false,false,true)
  if(selected?.call.operation!=='onLine'&&selected?.call.operation!=='between')return
  const literal=numericLiteral(text,selected.argument,'station')
  return literal?.role==='station'?{site:selected.call.id,literal}:undefined
}

function matchesPoint(geometry:readonly CanvasGeometry[],output:SourceOutput,result:{x:number;y:number}){
  const points=geometry.filter(g=>isDeepStrictEqual(g.path,output.path))
  return points.length===1&&points[0]?.kind==='point'&&points[0].point.x===result.x&&points[0].point.y===result.y
}
function stepReferences(uses:readonly SourceUse[],output:SourceOutput):readonly SourceUse[]{
  if(!Array.isArray(uses))return []
  const refs=uses.filter(u=>u?.target?.site===output.site)
  return refs.every(ref=>validTarget(ref.target)&&validTarget(ref.input)&&sameReferenceOccurrence(ref.target,output))?refs:[]
}
function matchesStepUses(uses:readonly SourceUse[],output:SourceOutput,origins:readonly SourceOccurrence[],roles=origins.length===1?['path']:['start','end']){
  const refs=stepReferences(uses,output)
  return refs.length===roles.length&&roles.every((role,i)=>{
    const ref=refs.find(u=>u.role===role)
    return ref?.input&&sameReferenceOccurrence(ref.input,origins[i]!)
  })
}
function polarOrigin(uses:readonly SourceUse[],output:SourceOutput,rows:readonly SourceInspection[]){
  const refs=stepReferences(uses,output)
  const ref=refs[0],origin=ref?.input
  const from=rows.find(row=>row.target.site===output.site&&row.role==='from')
  if(refs.length===1&&ref?.role==='from'&&origin&&fixedOperand(origin,from?.value,()=>rows))return origin
}

function proveProducers(calls:ReadonlyMap<string,SourceSites['calls'][number]>,proof:ReusableCanvasProof,origins:readonly SourceOccurrence[]){
  const producers=new Map<string,StaticStationTarget['producers'][number]>()
  for(const origin of origins){
    const producer=calls.get(origin.site),chain=proof.uniqueGeometryPaths.get(origin.site)
    if(!producer||!chain||!sourceReferenceKind(producer.operation,origin)||origin.frames.length!==chain.length
      ||origin.frames.some((f,i)=>f.site!==chain[i]||f.ordinal!==0))return undefined
    producers.set(origin.site,{file:producer.file,id:producer.id,call:producer.call})
  }
  return [...producers.values()]
}
function endpointOrigins(uses:readonly SourceUse[],output:SourceOutput,rows:readonly SourceInspection[]){
  const refs=stepReferences(uses,output)
  const [start,end]=['start','end'].map(role=>{
    const origin=refs.find(r=>r.role===role)?.input
    const value=rows.find(row=>row.target.site===output.site&&row.role===role)?.value
    if(origin&&uniqueStepOccurrence(origin)&&fixedOperand(origin,value,()=>rows))return origin
  })
  if(refs.length===2&&start&&end&&start.site!==end.site)return [start,end]
}

// Intersect the real compiler identity/roles with the stricter certified
// static invocation graph. Neither authority is invented by Canvas labels.
// Shared exact direct-coordinate parser for both ordinary and private
// Cartesian target admission. Fixed expressions are not writable.
export function cartesianDragLiterals(call:CallSite,text:string,proof?:ReusableCanvasProof,privateWrapper?:NumericWrapperProof):{dx:DragLiteral|undefined;dy:DragLiteral|undefined}|undefined{
  if(call.operation!=='point'&&call.operation!=='offset')return
  const dxArg=call.arguments.find(a=>a.role===(call.operation==='point'?'x':'dx'))
  const dyArg=call.arguments.find(a=>a.role===(call.operation==='point'?'y':'dy'))
  if(!dxArg||!dyArg||dxArg.type!=='number'||dyArg.type!=='number'||
    dxArg.value.start<dyArg.value.end&&dyArg.value.start<dxArg.value.end)return
  // Each lane may use metadata only with its own compiler-owned call proof.
  // Bare literal behavior and the ordinary reuse proof remain independent.
  const literal=(argument:ArgumentSite)=>!proof&&!privateWrapper&&argument.numericMetadata?undefined:
    numericLiteral(text,argument,undefined,proof?{file:call.file,proof}:privateWrapper?{file:call.file,numericProof:privateWrapper}:undefined) as DragLiteral|undefined
  return {dx:literal(dxArg),dy:literal(dyArg)}
}

export function certifiedDragTargets(table:SourceSites,sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof,inspections?:readonly SourceInspection[],curveSideStep:boolean|'choice'=false,step?:ExpressionStep,frame?:StepFrame):readonly (StaticDragTarget|StaticPolarTarget|StaticStationTarget|StaticTangentTarget|StaticCurveSideTarget)[]{
  if(table.identity.sourceFingerprint!==sourceFingerprint(sources))return []
  const bySite=new Map<string,SourceInspection[]>()
  for(const row of inspections??[]){
    const rows=bySite.get(row.target.site)??[]
    rows.push(row);bySite.set(row.target.site,rows)
  }
  const calls=new Map(table.calls.map(c=>[c.id,c]))
  const hashes=new Map<string,string>()
  const checkedPaths=new WeakSet<object>()
  return table.calls.flatMap<StaticDragTarget|StaticPolarTarget|StaticStationTarget|StaticTangentTarget|StaticCurveSideTarget>(call=>{
    const path=proof.uniqueGeometryPaths.get(call.id),text=sources.get(call.file)
    const operation=call.operation
    if((operation!=='tangentOffset'&&operation!=='offset'&&operation!=='point'&&operation!=='polar'&&operation!=='between'&&operation!=='onLine')||!path?.length||!text)return []
    if(!hashes.has(call.file))hashes.set(call.file,createHash('sha256').update(text).digest('hex'))
    if(call.fileHash!==hashes.get(call.file))return []
    if(step){
      if(curveSideStep||call.id!==step.site)return []
      const fresh=selectedExpressionStep(table,call.file,text,step.literal.range)
      if(!fresh||!isDeepStrictEqual(fresh,step))return []
      const {role,value}=fresh.literal
      if((operation==='point'||operation==='offset')&&(role==='dx'||role==='dy'))return [{site:call.id,path,operation,file:call.file,call:call.call,expressionStep:fresh,
        writable:[role],original:{dx:0,dy:0,[role]:value},[role]:fresh.literal}]
      if(!frame||!Array.isArray(frame.geometry)||!validSourceInspections(inspections))return []
      const rows=bySite.get(call.id)??[],output=frame.outputs.filter(o=>o.site===call.id)
      const result=rows.find(row=>row.role==='result')?.value
      if(output.length!==1||!output[0]||!uniqueStepOccurrence(output[0])||result?.kind!=='point'
        ||!matchesPoint(frame.geometry,output[0],result.point))return []
      const common={site:call.id,path,operation,file:call.file,fileHash:call.fileHash,call:call.call}
      const receipt={expressionStep:fresh,result:result.point}
      if(operation==='tangentOffset'&&(role==='angle'||role==='distance')){
        const actual=consumedTangent(rows,site=>bySite.get(site)??[],checkedPaths)
        if(!actual||!sameReferenceOccurrence(actual.occurrence,output[0])||role==='angle'&&actual.original.distance===0
          ||!matchesStepUses(frame.uses,output[0],actual.origins,['line','base'])
          ||actual.origins.some(o=>o.splitId!==undefined||o.pathKind!==undefined||o.resultKind!==undefined||!['result','start','end'].includes(o.projection))
          ||actual.geometry.kind==='bezier'&&actual.geometry.segments.length!==1
          ||actual.geometry.kind==='offsetLine'||actual.geometry.kind==='joinedPath')return []
        const producers=proveProducers(calls,proof,actual.origins)
        if(!producers)return []
        return [{...common,...actual,operation,producers,writable:[role],[role]:fresh.literal,
          original:{...actual.original,[role]:value},stepProof:{...receipt,baseline:actual.original[role]}}]
      }
      if(operation==='polar'&&(role==='angle'||role==='distance')){
        const actual=consumedPolar(rows,call.id,output[0]),origin=polarOrigin(frame.uses,output[0],inspections)
        if(!actual||!origin||role==='angle'&&actual.distance===0)return []
        const producers=proveProducers(calls,proof,[origin])
        if(!producers)return []
        return [{...common,operation,occurrence:actual.occurrence,from:actual.from,writable:[role],
          original:{angle:actual.angle,distance:actual.distance,[role]:value},[role]:fresh.literal,
          stepProof:{...receipt,baseline:actual[role],origins:[origin],producers}}]
      }
      if((operation==='between'||operation==='onLine')&&fresh.literal.role==='station'){
        const actual=consumedStation(rows,operation,fresh.literal.sourceRole,site=>bySite.get(site)??[],checkedPaths)
        if(!actual||!sameReferenceOccurrence(actual.occurrence,output[0])||!matchesStepUses(frame.uses,output[0],actual.origins)
          ||actual.geometry.kind==='offsetLine'||actual.geometry.kind==='joinedPath'&&actual.geometry.offsetDerived)return []
        const producers=proveProducers(calls,proof,actual.origins)
        if(!producers)return []
        return [{...common,...actual,operation,producers,writable:['station'],station:fresh.literal,
          original:{station:value},stepProof:{...receipt,baseline:actual.original.station}}]
      }
      return []
    }
    // Explicit Step preparation never shares the pointer candidate set.
    if(curveSideStep){
      const source=curveSideLiteral(call,text,proof)
      if(!source)return []
      const actual=consumedCurveSide(bySite.get(call.id)??[],site=>bySite.get(site)??[],checkedPaths)
      if(!actual||actual.curveSide!==source.choice.value)return []
      const producers=proveProducers(calls,proof,actual.origins)
      if(!producers)return []
      const common={...actual,site:call.id,path,operation:'tangentOffset' as const,producers,file:call.file,fileHash:call.fileHash,call:call.call}
      if(curveSideStep==='choice')return [{...common,writable:['curveSide'],choice:source.choice,original:{...actual.original,curveSide:actual.curveSide}}]
      if(!source.distance||!Object.is(actual.original.distance,source.distance.value))return []
      return [{...common,writable:['distance'],distance:source.distance}]
    }
    if(operation==='onLine'||operation==='between'){
      const args=call.arguments.filter(a=>a.role==='distance'||a.role==='ratio')
      const station=args.length===1&&numericLiteral(text,args[0]!,'station',{file:call.file,proof})
      if(!station||station.role!=='station')return []
      const actual=consumedStation(bySite.get(call.id)??[],operation,station.sourceRole,site=>bySite.get(site)??[],checkedPaths)
      if(!actual||!Object.is(station.value,actual.original.station))return []
      const producers=proveProducers(calls,proof,actual.origins)
      if(!producers)return []
      return [{...actual,site:call.id,path,operation,writable:['station'],station,producers,file:call.file,fileHash:call.fileHash,call:call.call}]
    }
    if(operation==='tangentOffset'){
      const actual=consumedTangent(bySite.get(call.id)??[],site=>bySite.get(site)??[],checkedPaths)
      const args=new Map(call.arguments.map(a=>[a.role,a]))
      const a=args.get('angle'),d=args.get('distance')
      if(!actual||args.size!==call.arguments.length||args.size!==(a?4:3)||!args.has('line')||!args.has('base')
        ||!d||d.type!=='number'||(a?a.type!=='number'||a.value.start<d.value.end&&d.value.start<a.value.end:!Object.is(actual.original.angle,0)))return []
      const producers=proveProducers(calls,proof,actual.origins)
      const angle=a&&numericLiteral(text,a,undefined,{file:call.file,proof}) as PolarLiteral|undefined,distance=numericLiteral(text,d,undefined,{file:call.file,proof}) as PolarLiteral|undefined
      if(!producers||!angle&&!distance||angle&&!Object.is(angle.value,actual.original.angle)
        ||distance&&!Object.is(distance.value,actual.original.distance)||[angle,distance].some(l=>l&&/\/\/|\/\*/u.test(l.text)))return []
      const writable=(['angle','distance'] as const).filter(role=>role==='angle'?angle:distance)
      return [{...actual,site:call.id,path,operation,writable,producers,file:call.file,fileHash:call.fileHash,call:call.call,
        ...(angle?{angle}:{}),...(distance?{distance}:{})}]
    }
    if(operation==='polar'){
      const inputs=consumedPolar(bySite.get(call.id)??[],call.id)
      const a=call.arguments.find(arg=>arg.role==='angle'),d=call.arguments.find(arg=>arg.role==='distance')
      if(!inputs||!a||!d||a.type!=='number'||d.type!=='number'||a.value.start<d.value.end&&d.value.start<a.value.end
        ||inputs.occurrence.frames.length!==path.length||inputs.occurrence.frames.some((frame,i)=>frame.site!==path[i]||frame.ordinal!==0))return []
      const angle=numericLiteral(text,a,undefined,{file:call.file,proof}) as PolarLiteral|undefined,distance=numericLiteral(text,d,undefined,{file:call.file,proof}) as PolarLiteral|undefined
      if(!angle&&!distance||angle&&!Object.is(angle.value,inputs.angle)||distance&&!Object.is(distance.value,inputs.distance))return []
      const writable=(['angle','distance'] as const).filter(role=>role==='angle'?angle:distance)
      return [{site:call.id,path,operation,writable,from:inputs.from,original:{angle:inputs.angle,distance:inputs.distance},
        file:call.file,fileHash:call.fileHash,occurrence:inputs.occurrence,call:call.call,...(angle?{angle}:{}),...(distance?{distance}:{})}]
    }
    const literals=cartesianDragLiterals(call,text,proof)
    if(!literals)return []
    const {dx,dy}=literals
    if(!dx&&!dy)return []
    // Fixed slots carry zero only in the motion protocol. The authored
    // expression still supplies the actual coordinate on every traversal.
    const writable=(['dx','dy'] as const).filter(role=>role==='dx'?dx:dy)
    return [{site:call.id,path,operation,writable,original:{dx:dx?.value??0,dy:dy?.value??0},
      file:call.file,call:call.call,...(dx?{dx}:{}),...(dy?{dy}:{})}]
  })
}
export function selectedDragTarget(targets:readonly (StaticDragTarget|StaticPolarTarget|StaticStationTarget|StaticTangentTarget|StaticCurveSideTarget)[],output:SourceOutput):Target|undefined{
  if(output.projection!=='result'||output.ordinal!==0||!output.frames.length||!output.path.length||output.path.length>1024||output.path.some(key=>typeof key!=='string'))return undefined
  const matches=targets.filter(target=>target.site===output.site&&(!stepOf(target)||uniqueStepOccurrence(output))&&(!('occurrence' in target)||sameReferenceOccurrence(target.occurrence,output))
    &&target.path.length===output.frames.length
    &&target.path.every((site,i)=>site===output.frames[i]?.site&&output.frames[i]?.ordinal===0))
  if(matches.length!==1)return
  const target=matches[0]!
  // Detach fixed geometry and occurrence evidence from the caller's
  // publication before the asynchronous build and subsequent source edit.
  return {...('stepProof' in target?structuredClone(target):target),outputPath:[...output.path]}
}

export function certifiedBezierTargets(table:SourceSites,sources:ReadonlyMap<string,string>,proof:ReusableCanvasProof,
  selected:SourceOutput,rows:readonly SourceInspection[],selection:Omit<BezierSelection,'handle'>,handle?:BezierSelection['handle'],fileHashes?:Map<string,string>,step?:ExpressionStep,frame?:StepFrame):CertifiedBezierDragTarget[]{
  const calls=table.calls.filter(c=>c.id===selected.site),path=proof.uniqueGeometryPaths.get(selected.site)
  const call=calls[0]
  if(calls.length!==1||call?.operation!=='bezier'||!path?.length||!selected.path.length||selected.path.length>1024
    ||path.length!==selected.frames.length||selected.frames.some((f,i)=>f.ordinal!==0||f.site!==path[i]))return []
  const text=sources.get(call.file)
  if(!text)return []
  let hash=fileHashes?.get(call.file)
  if(hash===undefined){hash=createHash('sha256').update(text).digest('hex');fileHashes?.set(call.file,hash)}
  if(call.fileHash!==hash)return []
  const args=new Map(call.arguments.map(arg=>[arg.role,arg]))
  if(args.size!==call.arguments.length)return []
  const targets:CertifiedBezierDragTarget[]=[]
  for(const data of consumedBezier(rows,selected,selection)??[]){
    if(handle!==undefined&&handle!==data.handle)continue
    const a=args.get(data.angleRole),l=args.get(data.handle)
    if(!a||!l||a.type!=='number'||l.type!=='number'||a.value.start<l.value.end&&l.value.start<a.value.end)continue
    if(step){
      const fresh=selectedExpressionStep(table,call.file,text,step.literal.range)
      if(!frame||!validSourceInspections(rows)||!uniqueStepOccurrence(selected)||!isDeepStrictEqual(step,fresh)
        ||step.handle!==data.handle||data.segments.length!==1||!isDeepStrictEqual(frame.geometry,selection.geometry)
        ||!isDeepStrictEqual(frame.outputs,selection.outputs))continue
      const origins=endpointOrigins(frame.uses,selected,rows)
      const producers=origins&&proveProducers(new Map(table.calls.map(c=>[c.id,c])),proof,origins)
      const {role,value}=step.literal
      if(!origins||!producers||role!=='angle'&&role!=='length'||role==='angle'&&data.original.length===0)continue
      targets.push(structuredClone({...data,site:call.id,path,operation:'bezier',outputPath:[...selected.path],
        writable:[role],file:call.file,fileHash:call.fileHash,occurrence:selected,call:call.call,
        original:{...data.original,[role]:value},[role]:step.literal,
        stepProof:{expressionStep:step,baseline:data.original[role],origins,producers}}))
      continue
    }
    const angle=numericLiteral(text,a,'angle',{file:call.file,proof}) as BezierLiteral|undefined,length=numericLiteral(text,l,'length',{file:call.file,proof}) as BezierLiteral|undefined
    if(!angle&&!length||angle&&!Object.is(angle.value,data.original.angle)||length&&!Object.is(length.value,data.original.length))continue
    const writable=(['angle','length'] as const).filter(role=>role==='angle'?angle:length)
    targets.push({...data,site:call.id,path,operation:'bezier',outputPath:[...selected.path],writable,file:call.file,fileHash:call.fileHash,
      occurrence:selected,call:call.call,...(angle?{angle}:{}),...(length?{length}:{})})
  }
  return targets
}

export const producerKey=(origin:SourceOccurrence)=>JSON.stringify([origin.site,origin.projection])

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
    if(text.slice(literal.range.start,literal.range.end)!==literal.text||
      'wrapper' in literal&&literal.wrapper&&(!proof.numericCalls?.has(target.file+':'+literal.wrapper.call.start+':'+literal.wrapper.call.end)||!wrapperBytesMatch(text,literal)))throw Error('Drag literal is stale')
    additions.push({at:literal.range.start,text:helper+'('+JSON.stringify(target.site)+','+JSON.stringify(literal.role)+','},
      {at:literal.range.end,text:')'})
  }
  // Check each authored binary result in the Worker. Even a finite outer
  // division can otherwise hide an infinite intermediate denominator.
  const step=stepOf(target)
  if(step&&'stepProof' in target){
    const operands=step.operands??(step.fixed?[step.argument,step.fixed]:[step.argument])
    let check='__nuiFiniteStep'
    while(names.has(check))check+='_'
    function guard(node:ts.Node){
      if(!operands.some(span=>node.end>span.start&&node.pos<span.end))return
      ts.forEachChild(node,guard)
      if(ts.isBinaryExpression(node)&&operands.some(span=>node.getStart(file)>=span.start&&node.end<=span.end))
        additions.push({at:node.getStart(file),text:check+'('},{at:node.end,text:')'})
    }
    guard(file)
    additions.push({at:text.length,text:'\n;import {finiteStepOperand as '+check+'} from "nui:source-trace";\n'})
  }
  additions.push({at:target.call.start,text:capture+'('+JSON.stringify(target.site)+','},{at:target.call.end,text:')'})
  additions.push({at:text.length,text:'\n;import {readNumericDragLiteral as '+helper+',captureNumericDragPoint as '+capture+'} from "nui:source-trace";\n'})
  const edits=new Map(proof.edits)
  edits.set(target.file,[...(edits.get(target.file)??[]),...additions])
  const fixed='producers' in target?target:target.operation==='polar'||target.operation==='bezier'?target.stepProof:undefined
  if(fixed){
    for(const producer of fixed.producers){
      const source=sources.get(producer.file)!
      let name='__nuiStationProducer'+producer.call.start
      while(source.includes(name))name+='_'
      // Capture each distinct fixed object, evaluating the authored call once.
      const origins=new Map(fixed.origins.filter(o=>o.site===producer.id).map(o=>[producerKey(o),o.projection]))
      const captures=[...origins].map(([key,projection])=>
        name+'('+JSON.stringify(key)+',value'+(projection==='result'?'':'.'+projection)+');').join('')
      edits.set(producer.file,[...(edits.get(producer.file)??[]),
        {at:producer.call.start,text:'((value)=>{'+captures+'return value})('},
        {at:producer.call.end,text:')'},
        {at:source.length,text:'\n;import {captureStationProducer as '+name+'} from "nui:source-trace";\n'}])
    }
  }
  return edits
}

export type DragValues=NumericDragValues
function literals(target:Target){
  if('station' in target)return [target.station]
  if('curveSide' in target)return ['choice' in target?target.choice:target.distance]
  if(target.operation==='bezier')return target.writable.map(role=>target[role]!)
  return target.operation==='polar'||target.operation==='tangentOffset'?target.writable.map(role=>target[role]!):target.writable.map(role=>target[role]!)
}
export function stepOf(target:Target|StaticDragTarget|StaticStationTarget|StaticPolarTarget|StaticTangentTarget|StaticCurveSideTarget){
  return 'expressionStep' in target?target.expressionStep:'stepProof' in target?target.stepProof?.expressionStep:undefined
}
function validValues(target:Target,values:Values){
  if(!values||typeof values!=='object')return false
  if('expressionStep' in target&&target.expressionStep){
    const {literal}=target.expressionStep
    if(literal.role!=='dx'&&literal.role!=='dy')return false
    const fixed=literal.role==='dx'?'dy':'dx'
    return 'dx' in values&&Object.keys(values).length===2&&Object.hasOwn(values,'dx')&&Object.hasOwn(values,'dy')
      &&Number.isFinite(values[literal.role])&&Object.is(values[fixed],0)
      &&target.writable.length===1&&target.writable[0]===literal.role&&isDeepStrictEqual(target[literal.role],literal)
      &&Object.is(target.original[literal.role],literal.value)&&target[fixed]===undefined
  }
  if('stepProof' in target&&target.stepProof){
    const {literal}=target.stepProof.expressionStep
    if(target.stepProof.expressionStep.operation!==target.operation||target.writable.length!==1||target.writable[0]!==literal.role||!Object.is(read(target.original,literal),literal.value)
      ||!isDeepStrictEqual(literals(target)[0],literal))return false
  }
  if('station' in target)return Object.keys(values).length===1&&'station' in values&&Object.hasOwn(values,'station')&&Number.isFinite(values.station)
    &&target.writable.length===1&&target.writable[0]==='station'&&target.station.sourceRole===target.mode
  if('choice' in target)return Object.keys(values).length===2&&'curveSide' in values&&Object.hasOwn(values,'curveSide')&&Object.hasOwn(values,'distance')
    &&(values.curveSide==='convex'||values.curveSide==='concave')&&Object.is(values.distance,target.original.distance)
    &&target.writable.length===1&&target.writable[0]==='curveSide'&&target.choice.value===target.curveSide&&target.original.curveSide===target.curveSide
  if('curveSide' in target)return Object.keys(values).length===1&&'distance' in values&&Object.hasOwn(values,'distance')&&Number.isFinite(values.distance)
    &&target.writable.length===1&&target.writable[0]==='distance'&&target.distance.role==='distance'&&target.distance.sourceRole==='distance'
  if(Object.keys(values).length!==2)return false
  const roles=target.operation==='bezier'?['angle','length']:target.operation==='polar'||target.operation==='tangentOffset'?['angle','distance']:['dx','dy']
  if(roles.some(role=>!Object.hasOwn(values,role))||!target.writable.length||target.writable.length>2
    ||new Set<string>(target.writable).size!==target.writable.length||target.writable.some(role=>!roles.includes(role)))return false
  if(target.operation==='bezier')return 'length' in values&&Number.isFinite(values.angle)&&Number.isFinite(values.length)
    &&target.writable.every(role=>target[role]?.role===role&&target[role]?.sourceRole===(role==='angle'?target.angleRole:target.handle))
    &&(target.writable.includes('angle')||Object.is(values.angle,target.original.angle))
    &&(target.writable.includes('length')||Object.is(values.length,target.original.length))
  if(target.operation==='polar'||target.operation==='tangentOffset')return 'distance' in values&&'angle' in values&&Number.isFinite(values.angle)&&Number.isFinite(values.distance)
    &&(!!target.angle||Object.is(values.angle,target.original.angle))&&(!!target.distance||Object.is(values.distance,target.original.distance))
  return 'dx' in values&&Number.isFinite(values.dx)&&Number.isFinite(values.dy)&&(!!target.dx||values.dx===0)&&(!!target.dy||values.dy===0)
}
function read(values:Values,literal:StationLiteral|DragLiteral|PolarLiteral|BezierLiteral){
  return (values as Partial<StationDragValues & NumericDragValues & PolarDragValues & BezierDragValues>)[literal.role]!
}

function wrapperBytesMatch(text:string,literal:StationLiteral|DragLiteral|PolarLiteral|BezierLiteral):boolean{
  const wrapper=literal.wrapper
  return !wrapper||wrapper.argument.start<=literal.range.start&&literal.range.end<=wrapper.argument.end&&
    text.slice(wrapper.argument.start,literal.range.start)===wrapper.prefix&&text.slice(literal.range.end,wrapper.argument.end)===wrapper.suffix
}
function reconstructPriorText(newText:string,file:string,edits:readonly ArgumentEdit[]):string|undefined{
  let delta=0,previousEnd=0
  const inverse: {start:number;end:number;text:string}[]=[]
  for(const edit of [...edits].sort((a,b)=>a.range.start-b.range.start)){
    if(edit.file!==file||edit.range.start<previousEnd||edit.oldText.length!==edit.range.end-edit.range.start)return
    const start=edit.range.start+delta,end=start+edit.newText.length
    if(newText.slice(start,end)!==edit.newText)return
    inverse.push({start,end,text:edit.oldText});delta+=edit.newText.length-edit.oldText.length;previousEnd=edit.range.end
  }
  let prior=newText
  for(const edit of inverse.reverse())prior=prior.slice(0,edit.start)+edit.text+prior.slice(edit.end)
  return prior
}

// The host supplies the certified target, never a renderer-authored patch.
// An unchanged axis preserves the original bytes, including signed zero,
// separators and explicit '+'; only a changed numeric literal is replaced.
export function planNumericDragEdits(target:Target,text:string,values:Values):readonly ArgumentEdit[]|undefined{
  if(!validValues(target,values)||'fileHash' in target&&createHash('sha256').update(text).digest('hex')!==target.fileHash)return undefined
  if('expressionStep' in target&&target.expressionStep&&createHash('sha256').update(text).digest('hex')!==target.expressionStep.fileHash)return
  const edits:ArgumentEdit[]=[]
  for(const literal of literals(target)){
    if(literal.role==='curveSide'){
      if(!('curveSide' in values)||text.slice(literal.range.start,literal.range.end)!==literal.text)return
      const quote=literal.text[0]!
      if(values.curveSide!==literal.value)edits.push({file:target.file,range:literal.range,oldText:literal.text,newText:quote+values.curveSide+quote})
      continue
    }
    const value=read(values,literal)
    if(!Number.isFinite(value)||literal.range.start<0||literal.range.end>text.length
      ||literal.range.start>=literal.range.end||text.slice(literal.range.start,literal.range.end)!==literal.text||!wrapperBytesMatch(text,literal))return undefined
    if(Object.is(value,literal.value))continue
    const sign=Object.is(value,-0)||value<0?'-':literal.text.startsWith('+')?'+':''
    const originalSign=/^[+-](\s*)/u.exec(literal.text)
    let newText=sign+(sign&&originalSign?originalSign[1]:'')+String(Math.abs(value))
    if(stepOf(target)&&sign&&text[literal.range.start-1]===sign)newText='('+newText+')'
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
  selected:SourceOutput,edits:readonly ArgumentEdit[],newText:string,values:Values,outputs:readonly SourceOutput[],inspections?:readonly SourceInspection[],
  frames?:Readonly<{uses?:readonly SourceUse[]|undefined;geometry:readonly CanvasGeometry[];motion:readonly CanvasGeometry[];consumed?:number;stepOperands?:readonly number[]|undefined}>):boolean{
  if(selected.site!==target.site||selected.path.length!==target.outputPath.length||selected.path.some((part,i)=>part!==target.outputPath[i]))return false
  const mapped=siteAfterEdits(before,after,edits,target.site),call=after.calls.find(c=>c.id===mapped)
  if(!call||call.operation!==target.operation||call.file!==target.file)return false
  if(!validValues(target,values))return false
  const hasWrapped=literals(target).some(literal=>'wrapper' in literal&&!!literal.wrapper)
  const prior=hasWrapped?reconstructPriorText(newText,target.file,edits):undefined
  if(hasWrapped&&(!prior||!isDeepStrictEqual(planNumericDragEdits(target,prior,values),edits)))return false
  for(const literal of literals(target)){
    if(literal.role==='curveSide'){
      const next=curveSideLiteral(call,newText)?.choice
      if(!('choice' in target)||!next||!('curveSide' in values)||next.value!==values.curveSide||next.text[0]!==literal.text[0]
        ||next.range.start!==literal.range.start)return false
      const prior=newText.slice(0,next.range.start)+literal.text+newText.slice(next.range.end)
      if(createHash('sha256').update(prior).digest('hex')!==target.fileHash)return false
      continue
    }
    const step=stepOf(target)
    if(step){
      const edit=edits[0]
      if(!edit||edits.length!==1||!isDeepStrictEqual(edit.range,literal.range)||!isDeepStrictEqual(step.literal,literal))return false
      const prior=newText.slice(0,edit.range.start)+literal.text+newText.slice(edit.range.start+edit.newText.length)
      const pad=edit.newText.startsWith('(')?1:0
      const next=selectedExpressionStep(after,call.file,newText,{start:edit.range.start+pad,end:edit.range.start+edit.newText.length-pad})
      if(!isDeepStrictEqual(selectedExpressionStep(before,step.file,prior,literal.range),step)
        ||!isDeepStrictEqual(planNumericDragEdits(target,prior,values),edits)||!next||next.site!==call.id
        ||next.literal.sourceRole!==literal.sourceRole||!Object.is(next.literal.value,read(values,literal))
        ||next.argument.start!==step.argument.start||next.argument.end!==step.argument.end+edit.newText.length-literal.text.length)return false
      continue
    }
    const argument=call.arguments.find(a=>a.role===literal.sourceRole)
    const actual=argument&&numericLiteral(newText,argument,'station' in target?'station':target.operation==='bezier'?literal.role as keyof BezierDragValues:undefined)
    if(!actual||!Object.is(actual.value,read(values,literal)))return false
    if(literal.wrapper||actual.wrapper){
      if(!prior||!literal.wrapper||!actual.wrapper||literal.wrapper.prefix!==actual.wrapper.prefix||literal.wrapper.suffix!==actual.wrapper.suffix||
        !wrapperBytesMatch(prior,literal)||!wrapperBytesMatch(newText,actual)||
        !admitsNumericWrapper(numericWrapperProofFor(before,before.identity),target.file,prior,literal.wrapper.call)||
        !admitsNumericWrapper(numericWrapperProofFor(after,after.identity),target.file,newText,actual.wrapper.call))return false
      const original=before.calls.find(c=>c.id===target.site)?.arguments.find(a=>a.role===literal.sourceRole)
      const originalLiteral=original&&numericLiteral(prior,original,'station' in target?'station':target.operation==='bezier'?literal.role as keyof BezierDragValues:undefined)
      if(!isDeepStrictEqual(originalLiteral,literal))return false
    }
  }
  const matches=outputs.filter(output=>output.path.length===target.outputPath.length&&output.path.every((key,i)=>key===target.outputPath[i]))
  const output=matches[0]
  if(matches.length!==1||!output||!correspondsEdits(before,after,edits,selected,output))return false
  if('expressionStep' in target&&target.expressionStep){
    if(!uniqueStepOccurrence(selected)||!uniqueStepOccurrence(output)||!frames||!Number.isFinite(frames.consumed)||outputs.some(o=>o!==output&&o.site===output.site))return false
    if(!validSourceInspections(inspections))return false
    const rows=inspections.filter(row=>row.target.site===call.id)
    const roles=target.operation==='point'?['x','y','result']:['from','dx','dy','result']
    if(rows.length!==roles.length||rows.some(row=>!sameReferenceOccurrence(row.target,output)))return false
    for(const role of roles){
      const value=rows.find(row=>row.role===role)?.value
      if(role==='result'||role==='from'){
        if(value?.kind!=='point'||![value.point.x,value.point.y].every(Number.isFinite))return false
        if(role==='result'){
          for(const geometry of [frames.geometry,frames.motion]){
            const points=geometry.filter(g=>isDeepStrictEqual(g.path,output.path))
            const point=points[0]
            if(points.length!==1||point?.kind!=='point'||point.point.x!==value.point.x||point.point.y!==value.point.y)return false
          }
        }
      }else if(value?.kind!=='number'||!Number.isFinite(value.value)
        ||role===target.expressionStep.literal.sourceRole&&!Object.is(value.value,frames.consumed))return false
    }
    const read=(role:string)=>rows.find(row=>row.role===role)?.value
    const first=read(target.operation==='point'?'x':'dx'),second=read(target.operation==='point'?'y':'dy')
    const result=read('result'),from=read('from')
    if(first?.kind!=='number'||second?.kind!=='number'||result?.kind!=='point')return false
    const operands=target.operation==='point'?[first.value,second.value]:
      from?.kind==='point'?[from.point.x,from.point.y,first.value,second.value]:undefined
    if(!operands||!isDeepStrictEqual(operands,frames.stepOperands))return false
    const expected=target.operation==='point'?{x:first.value,y:second.value}:
      from?.kind==='point'?{x:from.point.x+first.value,y:from.point.y+second.value}:undefined
    // Native geometry canonicalizes coordinates at its WASM boundary, so
    // compare the mathematical result numerically; the argument receipt
    // above retains and checks signed zero exactly.
    return !!expected&&expected.x===result.point.x&&expected.y===result.point.y
  }
  if(!('occurrence' in target))return true
  if(!sameReferenceOccurrence(selected,target.occurrence)||call.fileHash!==createHash('sha256').update(newText).digest('hex'))return false
  const sameProducer=(old:SourceOccurrence,next:SourceOccurrence)=>old.splitId===next.splitId&&old.pathKind===next.pathKind
    &&old.resultKind===next.resultKind&&correspondsEdits(before,after,edits,old,next)
  const proof='stepProof' in target?target.stepProof:undefined
  if(proof){
    if(!frames||!Array.isArray(frames.geometry)||!Array.isArray(frames.motion)||!Number.isFinite(frames.consumed)||!validSourceInspections(inspections)
      ||!uniqueStepOccurrence(selected)||!uniqueStepOccurrence(output)||outputs.some(o=>o!==output&&o.site===output.site&&(target.operation!=='bezier'||o.projection==='result'))
      ||!sameCanvasGeometry(frames.geometry,frames.motion))return false
    const result=inspections.find(row=>row.target.site===call.id&&row.role==='result')?.value
    if(target.operation!=='bezier'&&(result?.kind!=='point'||!matchesPoint(frames.geometry,output,result.point)))return false
  }
  if('station' in target){
    const actual=consumedStation((inspections??[]).filter(r=>r.target.site===call.id),target.operation,target.mode,()=>inspections??[])
    if(!actual||!('station' in values)||!sameReferenceOccurrence(actual.occurrence,output)||outputs.some(o=>o!==output&&o.site===output.site)
      ||!Object.is(actual.original.station,proof?frames?.consumed:values.station)
      ||proof&&!matchesStepUses(frames?.uses??[],output,actual.origins)
      ||proof&&!isDeepStrictEqual(frames?.stepOperands,stationStepOperands(actual.original.station,actual,actual.geometry))
      ||actual.from!==target.from||actual.length!==target.length
      ||stationGeometryKey(actual.geometry)!==stationGeometryKey(target.geometry)
      ||actual.origins.some((origin,i)=>!sameProducer(target.origins[i]!,origin)))return false
  }else if(target.operation==='tangentOffset'){
    const rows=(inspections??[]).filter(row=>row.target.site===call.id)
    const actual=('curveSide' in target?consumedCurveSide:consumedTangent)(rows,()=>inspections??[])
    if(!actual||!('distance' in values)||!sameReferenceOccurrence(actual.occurrence,output)||outputs.some(o=>o!==output&&o.site===output.site)
      ||proof&&(!('tangentAngleDeg' in actual)||!matchesStepUses(frames?.uses??[],output,actual.origins,['line','base'])
        ||!isDeepStrictEqual(frames?.stepOperands,tangentStepOperands(actual.base,actual.tangentAngleDeg,actual.original.angle,actual.original.distance)))
      ||!Object.is(actual.original.distance,proof?.expressionStep.literal.role==='distance'?frames?.consumed:values.distance)
      ||('curveSide' in target
        ?!('curveSide' in actual)||actual.curveSide!==('curveSide' in values?values.curveSide:target.curveSide)||!('choice' in target)&&curveSideLiteral(call,newText)?.choice.value!==actual.curveSide
        :!('tangentAngleDeg' in actual)||!('angle' in values)||!Object.is(actual.original.angle,proof?.expressionStep.literal.role==='angle'?frames?.consumed:values.angle)||!Object.is(actual.tangentAngleDeg,target.tangentAngleDeg))
      ||!Object.is(actual.base.x,target.base.x)||!Object.is(actual.base.y,target.base.y)
      ||stationGeometryKey(actual.geometry)!==stationGeometryKey(target.geometry)
      ||actual.origins.some((origin,i)=>!sameProducer(target.origins[i]!,origin)))return false
  }else if(target.operation==='bezier'){
    if(!frames?.motion||!frames.geometry||!('length' in values))return false
    const actual=consumedBezier(inspections??[],output,{outputs,geometry:frames.geometry})?.find(data=>data.handle===target.handle)
    if(!actual||actual.angleRole!==target.angleRole||!sameBezierFrame(target,actual.original,frames.geometry,frames.motion)
      ||!Object.is(actual.original.angle,proof?.expressionStep.literal.role==='angle'?frames.consumed:values.angle)
      ||!Object.is(actual.original.length,proof?.expressionStep.literal.role==='length'?frames.consumed:values.length))return false
    if(target.stepProof){
      const origins=endpointOrigins(frames.uses??[],output,inspections??[])
      if(!origins||origins.some((origin,i)=>!sameProducer(target.stepProof!.origins[i]!,origin))
        ||!isDeepStrictEqual(frames.stepOperands,endpointStepOperands(actual.operands)))return false
    }
    for(const [role,value] of Object.entries(target.operands)){
      if(role===target.angleRole||role===target.handle)continue
      const next=actual.operands[role]
      if(typeof value==='number'?!Object.is(value,next):!next||typeof next==='number'||!Object.is(value.x,next.x)||!Object.is(value.y,next.y))return false
    }
  }else{
    const actual=consumedPolar(inspections??[],call.id,output)
    if(!actual||!('distance' in values)||!('angle' in values)||!Object.is(actual.from.x,target.from.x)||!Object.is(actual.from.y,target.from.y)
      ||!Object.is(actual.angle,proof?.expressionStep.literal.role==='angle'?frames?.consumed:values.angle)
      ||!Object.is(actual.distance,proof?.expressionStep.literal.role==='distance'?frames?.consumed:values.distance)
      ||outputs.some(other=>other!==output&&sameReferenceOccurrence(other,output)))return false
    if(target.stepProof){
      const origin=polarOrigin(frames?.uses??[],output,inspections??[])
      if(!origin||!sameProducer(target.stepProof.origins[0]!,origin)
        ||!isDeepStrictEqual(frames?.stepOperands,[actual.from.x,actual.from.y,actual.angle,actual.distance]))return false
    }
  }
  // Use the same exact inverse transaction for the other drag kinds;
  // a wrapped argument may already have required it above.
  const original=prior??reconstructPriorText(newText,target.file,edits)
  if(original===undefined)return false
  const expected=planNumericDragEdits(target,original,values)
  return !!expected&&expected.length===edits.length&&expected.every((edit,i)=>edit.range.start===edits[i]!.range.start
    &&edit.range.end===edits[i]!.range.end&&edit.oldText===edits[i]!.oldText&&edit.newText===edits[i]!.newText)
}

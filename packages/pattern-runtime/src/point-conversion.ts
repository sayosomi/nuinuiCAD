import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceInspection, SourceInvocation, SourceOutput } from '@nuinuicad/sdk/development'
import type { PatternSnapshot } from './compiler.ts'
import { rootCall, type CoordinatePointEvidence } from './coordinate-point.ts'
import type { ArgumentEdit, CallSite, SourceSites, Span } from './source-sites.ts'
import { AUTHOR, analyzeProgramSites, createProgram } from './source-sites.ts'
import { sameReferenceOccurrence, indexCallsAfterEdits } from './reference-pick.ts'
import { sourceFingerprint } from './dependencies.ts'
import { projectedSummary, resultReceiptKey } from './scalar-invocation.ts'
import { sourceProducesPath, sourceReferenceKind } from './source-operation.ts'
import { validInspectionSites } from './source-inspection.ts'
import { hasSharedOwner, sharedOwners, sharedRoster } from './shared-conversion.ts'
import { qualifiedEvidence, type QualifiedOwners } from './qualified-conversion.ts'
import { parameterEvidence, parameterRoster } from './parameter-conversion.ts'
import { admissible, conversionOperands, conversionSource, relativeOperands, relativeEdit } from './conversion-source.ts'
import type { PointOperation } from './conversion-source.ts'

export type { PointOperation }
export type PointConversionEvidence=CoordinatePointEvidence & {readonly inspections:readonly SourceInspection[]}
type Change=NonNullable<ReturnType<typeof conversionSource>>
export type PointConversionPlan=Readonly<{
  snapshot:PatternSnapshot; edits:readonly ArgumentEdit[]; selected:SourceOutput; to:PointOperation
  requiresConfirmation:boolean; polar:Change['polar']
}>
const receipts=new WeakMap<PointConversionPlan,{
  indexed:Change['indexed']; offset:Change['offset']; qualified:QualifiedOwners|undefined; patchedOwners:QualifiedOwners|undefined
  shared:ReturnType<typeof sharedOwners>; selected:SourceOutput
  before:SourceSites; accepted:PointConversionEvidence; site:CallSite; base:CallSite|undefined; parameter:ReturnType<typeof parameterRoster>; projection:BaseProjection; expected:SourceSites; snapshot:PatternSnapshot
}>()

function owner(item:Pick<SourceInvocation,'frames'|'instance'>){
  let parent='entry'
  for(const f of item.frames){
    const component=f.definition+':'+f.site
    if(f.instance!==parent+'/'+component.length+':'+component+'#'+f.ordinal)return false
    parent=f.instance
  }
  return parent===item.instance
}

function singleResult(e:PointConversionEvidence,site:string){
  const results=e.inspections.filter(row=>row.target.site===site&&row.role==='result')
  const row=results[0]
  if(results.length!==1||row?.target.projection!=='result'
    ||row.target.ordinal!==0||row.target.member!==undefined||!owner(row.target))return
  return row
}

export function singlePoint(e:PointConversionEvidence,site:string){
  const row=singleResult(e,site)
  if(row?.value.kind==='point')return {occurrence:row.target,point:row.value.point}
}

export type BaseProjection='result'|'start'|'end'|'center'
export function conversionOrigin(e:PointConversionEvidence,base:CallSite,projection:BaseProjection,table?:SourceSites){
  if(projection==='result')return singlePoint(e,base.id)
  const row=singleResult(e,base.id)
  // Only ordinary path results. Pair members have separate object IDs and
  // require matchesPairObject, never a synthesized member or split ID.
  if(!row||row.value.kind!=='path'||!sourceProducesPath(base.operation)||row.target.splitId!==undefined)return
  const occurrence={...row.target,projection}
  const key=resultReceiptKey(row.target)
  for(const output of e.outputs){
    if(output.site!==base.id)continue
    if(resultReceiptKey(output)!==key||!sameReferenceOccurrence(output,{...row.target,projection:output.projection}))return
  }
  const value=projectedSummary(row.value,projection)
  if(value?.kind!=='point')return
  // Direct arc.center is the actual input Point, not a synthetic center
  // projection. Resolve the exact authored center call and verify the arc's
  // own use/inspection receipt; never infer identity from equal coordinates.
  if(projection==='center'&&base.operation==='arc'){
    const arg=base.arguments.find(a=>a.role==='center')
    if(!arg||!table)return
    const binding=arg.definition&&table.bindings?.find(b=>b.file===arg.definition!.file&&equal(b.name,arg.definition!.range))
    const expected=table.calls.find(c=>c.operation==='point'&&c.file===base.file&&equal(c.call,binding?.initializer??arg.value))
    const from=e.uses.filter(u=>u.target.site===base.id&&u.role==='center')
    const input=expected&&singlePoint(e,expected.id),center=e.inspections.filter(r=>r.target.site===base.id&&r.role==='center')
    if(!input||from.length!==1||!from[0]?.input||Object.keys(from[0]).length!==3||!sameReferenceOccurrence(from[0].target,row.target)
      ||!sameReferenceOccurrence(from[0].input,input.occurrence)||center.length!==1||!sameReferenceOccurrence(center[0]!.target,row.target)
      ||center[0]!.value.kind!=='point'||!equal(center[0]!.value.point,input.point)||!equal(input.point,value.point))return
    return input
  }
  if(sourceReferenceKind(base.operation,occurrence)==='point')return {occurrence,point:value.point}
}

export function originPublication(accepted:PointConversionEvidence,base:CallSite,projection:BaseProjection,
  origin:NonNullable<ReturnType<typeof conversionOrigin>>,binding:string){
  const members=projection==='result'?[]:[projection]
  const published=accepted.outputs.filter(o=>o.site===base.id)
  const directCenter=base.operation==='arc'&&projection==='center'
  const parent=published.find(o=>o.projection==='result')
  const outputs=directCenter?(parent?accepted.outputs.filter(o=>equal(o.path,[...parent.path,'center'])):[]):
    projection==='result'?published:published.filter(o=>o.projection===projection)
  const output=outputs[0]
  if(projection!=='result'){
    const parents=published.filter(o=>o.projection==='result')
    if(parents.length>1||parents[0]&&(!output||!equal(output.path,[...parents[0].path,projection])))return
  }
  if(outputs.length>1||output&&(!sameReferenceOccurrence(output,origin.occurrence)
    ||!output.bindings?.some(b=>b.binding===binding&&equal(b.members,members)&&b.count===1&&b.totalCount===1&&equal(b.frames,output.frames))
    ||!accepted.geometry.some(g=>equal(g.path,output.path)&&g.kind==='point'&&equal(g.point,origin.point))))return
  return {path:output?.path}
}

// Each direct Point binding is mandatory, including siblings. An 'as const'
// assertion has no separate array receipt in the native serialization.
function indexedPublication(e:PointConversionEvidence,indexed:NonNullable<Change['indexed']>,selected:SourceOutput,base:CallSite){
  const {property,target,targetBinding,collection,index,members}=indexed
  function bound(output:SourceOutput,binding:string,path:string[]){
    const receipt=output.bindings?.find(b=>b.binding===binding)
    return !!receipt&&equal(receipt.members,path)
      &&receipt.ordinal===0&&receipt.count===1&&receipt.totalCount===1
      &&receipt.instance===output.instance&&equal(receipt.frames,output.frames)
  }
  if(targetBinding&&(selected.bindings?.length!==1||!bound(selected,targetBinding,[])))return false
  if(selected.frames.length!==1||!equal(selected.path,[target])||members[index]?.site!==base.id
    ||e.outputs.filter(o=>o.path[0]===property).length!==members.length
    ||e.geometry.filter(g=>g.path[0]===property).length!==members.length)return false
  const rowsBySite=new Map<string,SourceInspection[]>(),outputs=new Map<string,SourceOutput>()
  for(const {site} of members)rowsBySite.set(site,[])
  for(const row of e.inspections)rowsBySite.get(row.target.site)?.push(row)
  for(const output of e.outputs){
    if(!rowsBySite.has(output.site))continue
    if(outputs.has(output.site))return false
    outputs.set(output.site,output)
  }
  if(e.uses.some(u=>rowsBySite.has(u.target.site)))return false
  const geometry=new Map(e.geometry.filter(g=>g.path[0]===property&&g.path.length===2).map(g=>[g.path[1],g]))
  return members.every(({site,binding},i)=>{
    const rows=rowsBySite.get(site)!,output=outputs.get(site),item=geometry.get(String(i))
    const point=singlePoint({...e,inspections:rows},site)
    if(!point||!output||!equal(output.path,[property,String(i)])
      ||!sameReferenceOccurrence(output,point.occurrence)||!equal(output.frames,selected.frames)
      ||output.bindings?.length!==(collection?2:1)||!bound(output,binding,[])
      ||collection&&!bound(output,collection,[String(i)])||item?.kind!=='point'||!equal(item.point,point.point))return false
    return rows.length===3&&rows.every(r=>sameReferenceOccurrence(r.target,output))
      &&(['x','y'] as const).every(axis=>{
        const value=rows.find(r=>r.role===axis)?.value
        return value?.kind==='number'&&Object.is(value.value,point.point[axis])
      })
  })
}

export function evidenceFor(table:SourceSites,e:PointConversionEvidence,site:CallSite,base:CallSite,projection:BaseProjection='result',
  qualified?:ReturnType<typeof qualifiedEvidence>,indexed?:Change['indexed']){
  if(!Array.isArray(e.outputs)||!Array.isArray(e.uses)||!Array.isArray(e.geometry)
    ||!validInspectionSites(table,e.inspections))return
  const outputs:readonly SourceOutput[]=e.outputs.filter(o=>o.site===site.id),selected=outputs[0]
  const lane=qualified?qualified(site,e):e
  if(!lane)return
  const result=singlePoint(e,site.id),origin=conversionOrigin(lane,base,projection,table)
  if(!selected||outputs.length!==1||!result||!origin||!sameReferenceOccurrence(selected,result.occurrence)
    ||!selected.path.length||!selected.frames.length||selected.frames.some(f=>{
      const part=table.calls.find(c=>c.id===f.site&&c.operation==='part')
      return f.ordinal!==0||!part?.definition||table.calls.filter(c=>equal(c.definition,part.definition)).length!==1
    }))return
  const paths=new Set(e.outputs.map(o=>JSON.stringify(o.path)))
  if(paths.size!==e.outputs.length||new Set(e.geometry.map(g=>JSON.stringify(g.path))).size!==e.geometry.length
    ||e.geometry.some(g=>!paths.has(JSON.stringify(g.path))))return
  const point=e.geometry.find(g=>equal(g.path,selected.path))
  if(point?.kind!=='point'||!equal(point.point,result.point))return
  if(indexed&&!indexedPublication(e,indexed,selected,base))return
  const uses=e.uses.filter(u=>u.target.site===site.id),use=uses[0]
  const rows=e.inspections.filter(r=>r.target.site===site.id)
  if(rows.length!==site.arguments.length+1||rows.some(r=>!sameReferenceOccurrence(r.target,selected)))return
  if(!qualified&&base.file!==site.file){
    const baseRows=e.inspections.filter(r=>r.target.site===base.id)
    if(origin.occurrence.frames.length||baseRows.length!==3||baseRows.some(r=>!sameReferenceOccurrence(r.target,origin.occurrence))
      ||e.uses.some(u=>u.target.site===base.id))return
    for(const axis of ['x','y'] as const){
      const value=baseRows.find(r=>r.role===axis)?.value
      if(value?.kind!=='number'||!Object.is(value.value,origin.point[axis]))return
    }
  }
  if(!qualified&&(projection!=='result'||base.file!==site.file)){
    const binding=table.bindings?.find(b=>b.file===base.file&&equal(b.initializer,base.call))
    if(!binding||projection!=='result'&&!equal(selected.frames,origin.occurrence.frames)
      ||!originPublication(e,base,projection,origin,binding.id))return
  }
  if(site.operation==='point'){
    if(uses.length)return
  }else{
    const from=rows.find(r=>r.role==='from')?.value
    if(uses.length!==1||use?.role!=='from'||!use.input||Object.keys(use).length!==3||!sameReferenceOccurrence(use.target,selected)
      ||!sameReferenceOccurrence(use.input,origin.occurrence)||from?.kind!=='point'||!equal(from.point,origin.point))return
  }
  const roles=site.operation==='point'?['x','y']:site.operation==='polar'?['angle','distance']:['dx','dy']
  const numbers=roles.map(role=>rows.find(r=>r.role===role)?.value)
  const [x,y]=numbers
  if(x?.kind!=='number'||y?.kind!=='number')return
  if(site.operation!=='polar'){
    const coordinates=site.operation==='point'?{x:x.value,y:y.value}:{x:origin.point.x+x.value,y:origin.point.y+y.value}
    if(!equal(coordinates,result.point))return
  }
  return {selected,point:point.point,base:origin.point,operands:[x.value,y.value]}
}

// An approximation can change a different instantiated view even when the
// selected view rounds to the same coordinates. For this bounded route every
// containing Part must have a private, exclusive invocation in its own file.
export function exclusiveConversionOwners(program:ts.Program,table:SourceSites,selected:SourceOutput){
  for(const frame of selected.frames){
    const part=table.calls.find(c=>c.id===frame.site&&c.operation==='part'),definition=part?.definition
    if(!part||!definition||part.file!==definition.file)return false
    const source=program.getSourceFile(AUTHOR+part.file)
    if(!source)return false
    let declaration:ts.VariableDeclaration|undefined,call:ts.CallExpression|undefined
    const visit=(node:ts.Node)=>{
      if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.name.getStart(source)===definition.range.start&&node.name.end===definition.range.end)declaration=node
      if(ts.isCallExpression(node)&&node.getStart(source)===part.call.start&&node.end===part.call.end)call=node
      ts.forEachChild(node,visit)
    }
    visit(source)
    if(!declaration||!ts.isIdentifier(declaration.name)||!ts.isVariableDeclarationList(declaration.parent)||
      !(declaration.parent.flags&ts.NodeFlags.Const)||!ts.isVariableStatement(declaration.parent.parent)||
      declaration.parent.parent.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)||!call||!ts.isIdentifier(call.expression))return false
    const checker=program.getTypeChecker(),name=declaration.name,reference=call.expression
    if(checker.getSymbolAtLocation(name)!==checker.getSymbolAtLocation(reference))return false
    let repeated=false
    const count=(node:ts.Node)=>{
      if(ts.isIdentifier(node)&&node.text===name.text&&node!==name&&node!==reference)repeated=true
      ts.forEachChild(node,count)
    }
    count(source)
    if(repeated)return false
  }
  return selected.frames.length>0
}

export function selectedCall(before:SourceSites,file:string,selection:Span){
  const {start,end}=selection
  if(!before.bindings||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return
  const sites=before.calls.filter(c=>{
    if(c.file!==file)return false
    const direct=before.bindings!.filter(b=>b.file===file&&b.initializer.start===c.call.start&&b.initializer.end===c.call.end)
    const binding=direct.length===1?direct[0]:undefined
    if(start===end)return c.call.start<=start&&start<=c.call.end||!!binding&&binding.name.start<=start&&start<binding.name.end
    return start===c.call.start&&end===c.call.end||!!binding&&start===binding.name.start&&(end===binding.name.end||end===c.call.end)
  })
  const site=sites[0]
  if(!site||sites.length!==1||!['point','offset','polar'].includes(site.operation))return
  return site
}

export function conversionPlan(before:SourceSites,snapshot:PatternSnapshot,sources:Map<string,string>,sdk:ReadonlyMap<string,string>,
  accepted:PointConversionEvidence,file:string,selection:Span,to:PointOperation,module?:WebAssembly.Module,observed?:SourceOutput):PointConversionPlan|undefined{
  const site=selectedCall(before,file,selection)
  if(!site)return
  const program=createProgram(sources,sdk,before.identity.entry.file),source=program.getSourceFile(AUTHOR+file)
  if(!source||program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)return
  if(!equal(before,analyzeProgramSites(before.identity,program,true)))return
  const multi=hasSharedOwner(source,before,site)
  const ordinary=conversionSource(source,program,before,site,to,module)
  const parsed=!ordinary&&multi&&sources.size===1?relativeOperands(source,program,before,site):undefined
  const parameter=parsed?.symbol?.valueDeclaration&&ts.isBindingElement(parsed.symbol.valueDeclaration)?parsed:undefined
  const change=parameter?relativeEdit(source,program,site,to,parameter.operands,undefined,module):ordinary
  if(!change)return
  const {edits,next,polar}=change
  const {baseSite:base,projection='result',qualified,indexed}=ordinary??{}
  if(qualified&&polar?.requiresConfirmation&&!qualified.targets[0]!.exclusiveTarget)return
  // Shared alias binding multiplicities need their own complete receipt.
  if(multi&&(qualified||indexed||ordinary?.aliased))return
  const shared=multi&&base&&projection==='result'?sharedOwners(source,program.getTypeChecker(),before,site,base):undefined
  const roster=parameter&&parameterRoster(source,program,before,site,parameter,polar)
  if(parameter&&(!roster||!parameterEvidence(roster,accepted)||!validInspectionSites(before,accepted.inspections)))return
  if(multi&&!shared&&!roster)return
  const selected=roster?accepted.outputs.find(o=>o.site===site.id&&equal(o,observed??roster.targets[0])):
    !base?undefined:shared?sharedRoster(shared,before,accepted,site,base,polar,observed):
    evidenceFor(before,accepted,site,base,projection,qualifiedEvidence(qualified,accepted),indexed)?.selected
  if(!selected||observed&&!equal(selected,observed))return
  if((indexed||projection!=='result')&&rootCall(source,before,program.getTypeChecker())?.site.id!==selected.frames[0]?.site)return
  if((indexed||qualified||projection!=='result'||polar?.requiresConfirmation)&&!exclusiveConversionOwners(program,before,selected))return
  sources.set(file,next)
  const patched=createProgram(sources,sdk,before.identity.entry.file),updated=patched.getSourceFile(AUTHOR+file)
  if(!updated||patched.getSyntacticDiagnostics(updated).length||patched.getSemanticDiagnostics(updated).length)return
  const expected=analyzeProgramSites({...before.identity,sourceFingerprint:sourceFingerprint(sources)},patched,true)
  const target=expected.calls.find(c=>c.file===file&&c.call.start===site.call.start)
  if(target?.operation!==to||target.arguments.length!==(to==='point'?2:3))return
  const operands=(qualified||indexed)&&conversionOperands(updated,patched,expected,target)
  if(indexed&&(!base||!equal(indexed,operands?.indexed)||operands?.baseSite.id!==base.id))return
  const patchedOwners=operands?.qualified
  if(qualified&&(!base||!patchedOwners||patchedOwners.caller.site!==qualified.caller.site
    ||patchedOwners.base.id!==base.id||operands?.projection!==projection))return
  const sharedAfter=shared&&base&&sharedOwners(updated,patched.getTypeChecker(),expected,target,base)
  if(shared&&!sharedAfter)return
  const revised=parameter&&relativeOperands(updated,patched,expected,target)
  const parameterAfter=revised&&parameterRoster(updated,patched,expected,target,revised,polar)
  if(roster&&(!parameterAfter||!equal(roster.geometry,parameterAfter.geometry)))return
  for(const edit of edits){Object.freeze(edit.range);Object.freeze(edit)}
  if(polar){
    Object.freeze(polar.original);Object.freeze(polar.proposed);Object.freeze(polar.reference);Object.freeze(polar)
  }
  const candidate={...snapshot,files:snapshot.files.map(f=>f.path===file?{...f,text:next}:f)}
  const plan=Object.freeze({snapshot:candidate,edits:Object.freeze(edits),to,selected,
    requiresConfirmation:polar?.requiresConfirmation??false,polar})
  receipts.set(plan,structuredClone({parameter:parameterAfter,indexed,offset:change.offset,qualified,patchedOwners,shared:sharedAfter,selected,before,accepted,site,base,projection,expected,snapshot:candidate}))
  return plan
}

// The source and destination calls have different SDK operations. Only this
// one call may change operation. All other sites move through the exact edits.
export function verifyPointConversion(plan:PointConversionPlan,after:SourceSites,actual:PointConversionEvidence,
  confirmed=false):SourceOutput|undefined{
  const receipt=receipts.get(plan)
  if(!receipt||!equal(plan.snapshot,receipt.snapshot)||plan.requiresConfirmation&&confirmed!==true)return
  const {before,accepted,site,base,projection,expected}=receipt
  if(!equal(expected,after)
    ||!after.bindings||before.calls.length!==after.calls.length)return
  const {edits}=plan
  const delta=edits.reduce((n,e)=>n+e.newText.length-e.oldText.length,0)
  const target=after.calls.find(c=>c.file===site.file&&c.operation===plan.to&&c.call.start===site.call.start&&c.call.end===site.call.end+delta)
  if(!target||!equal(plan.selected,receipt.selected))return
  if(receipt.parameter){
    if(!parameterEvidence(receipt.parameter,actual)||!validInspectionSites(after,actual.inspections)
      ||!verifyConversionRoster(before,after,edits,accepted,actual,[{site,target}],'complete'))return
    return actual.outputs.find(o=>o.site===target.id&&equal(o.path,receipt.selected.path))
  }
  if(!base)return
  const origin=after.calls.find(c=>c.id===base.id&&c.operation===base.operation)
  if(!origin)return
  if(receipt.shared){
    const selected=sharedRoster(receipt.shared,after,actual,target,origin,plan.polar)
    if(!selected||!verifyConversionRoster(before,after,edits,accepted,actual,[{site,target}],true))return
    return actual.outputs.find(o=>o.site===target.id&&equal(o.path,receipt.selected.path))
  }
  const old=evidenceFor(before,accepted,site,base,projection,qualifiedEvidence(receipt.qualified,accepted),receipt.indexed)
  const next=evidenceFor(after,actual,target,origin,projection,qualifiedEvidence(receipt.patchedOwners,actual),receipt.indexed)
  if(!old||!next||!equal(old.base,next.base)||!equal(old.selected.path,next.selected.path))return
  if(receipt.offset){
    const observed=site.operation==='offset'?old.operands:next.operands
    if(receipt.offset.some((n,i)=>n!==undefined&&!Object.is(observed[i],n)))return
  }
  const p=plan.polar
  if(p){
    if(site.operation==='polar'&&!equal(old.operands,[p.angle,p.distance])
      ||site.operation==='offset'&&!equal(old.operands,p.original)
      ||plan.to==='polar'&&!equal(next.operands,[p.angle,p.distance])
      ||plan.to==='offset'&&!equal(next.operands,p.proposed))return
    const coordinates=([x,y]:readonly number[])=>({x:old.base.x+x!,y:old.base.y+y!})
    if(!equal(old.point,coordinates(p.original))||!equal(next.point,coordinates(p.proposed))
      ||!admissible(old.point.x,next.point.x)||!admissible(old.point.y,next.point.y))return
  }else if(!equal(old.point,next.point))return
  const inspect=receipt.indexed?'complete':!!receipt.qualified||projection!=='result'||base.file!==site.file
  if(verifyConversionRoster(before,after,edits,accepted,actual,[{site,target,selected:next.selected,point:next.point}],inspect))return next.selected
}

// A shared exact rewrite has no geometry exceptions. Singleton conversions
// may supply a verified replacement point for a specific output path.
type RosterChange={site:CallSite;target:CallSite}&(
  {selected:SourceOutput;point:{x:number;y:number}}|{selected?:never;point?:never}
)

export function verifyConversionRoster(before:SourceSites,after:SourceSites,edits:readonly ArgumentEdit[],
  accepted:PointConversionEvidence,actual:PointConversionEvidence,
  changes:readonly RosterChange[],checkInspections:boolean|'complete'=false){
  if(!after.bindings||before.bindings?.length!==after.bindings.length||before.calls.length!==after.calls.length)return
  const replacements=new Map(changes.map(c=>[c.site.id,c.target.id]))
  const targets=new Set(replacements.values())
  if(targets.size!==changes.length)return
  const map=new Map<string,string>()
  const moved=indexCallsAfterEdits(after,edits)
  for(const c of before.calls){
    const id=replacements.get(c.id)??moved(c)
    if(!id)return
    map.set(c.id,id)
  }
  const frameMatch=(a:Pick<SourceInvocation,'frames'|'instance'>,b:Pick<SourceInvocation,'frames'|'instance'>)=>
    owner(a)&&owner(b)&&a.frames.length===b.frames.length&&a.frames.every((f,i)=>{
      const g=b.frames[i]!
      return map.get(f.site)===g.site&&f.definition===g.definition&&f.ordinal===g.ordinal
    })
  const matches=(a:SourceInvocation,b:SourceInvocation)=>map.get(a.site)===b.site&&frameMatch(a,b)
    &&a.ordinal===b.ordinal&&a.member===b.member&&a.projection===b.projection&&a.splitId===b.splitId
    &&a.resultKind===b.resultKind&&a.pathKind===b.pathKind
  const remapInspection=(a:SourceInspection,b:SourceInspection)=>{
    // The same source occurrence can acquire a new frame ID when an
    // authored call before it changes length. Prove each nested occurrence
    // against the exact call/owner map; keep all nonidentity metadata exact.
    const mapped={...a,target:b.target}
    for(const key of ['offsetSources','betweenSources','endpointSources','polarLineSources'] as const){
      const old=a[key],next=b[key]
      if(old===undefined&&next===undefined)continue
      if(!old||!next||old.length!==next.length||!old.every((o,i)=>o===null?next[i]===null:!!next[i]&&matches(o,next[i]!)))return false
      mapped[key]=next
    }
    if(a.onLineSource!==undefined||b.onLineSource!==undefined){
      if(!a.onLineSource||!b.onLineSource||!matches(a.onLineSource,b.onLineSource))return false
      mapped.onLineSource=b.onLineSource
    }
    for(const key of ['curveSideInputs','tangentMotion'] as const){
      const old=a[key],next=b[key]
      if(old===undefined&&next===undefined)continue
      if(!old||!next||!matches(old.line,next.line)||!matches(old.base,next.base)
        ||!equal({...old,line:next.line,base:next.base},next))return false
      if(key==='curveSideInputs')mapped.curveSideInputs=b.curveSideInputs!
      else mapped.tangentMotion=b.tangentMotion!
    }
    return equal(mapped,b)
  }
  if(accepted.outputs.length!==actual.outputs.length||accepted.geometry.length!==actual.geometry.length)return
  const bindingIndices=new Map(before.bindings.map((row,index)=>[row.id,index]))
  for(const [i,a] of accepted.outputs.entries()){
    const b=actual.outputs[i]!
    if(!matches(a,b)||!equal(a.path,b.path)||a.bindings?.length!==b.bindings?.length)return
    for(const [j,binding] of (a.bindings??[]).entries()){
      const nextBinding=b.bindings![j]!
      const index=bindingIndices.get(binding.binding)
      if(index===undefined||after.bindings[index]?.id!==nextBinding.binding||!frameMatch(binding,nextBinding)
        ||!equal(binding.members,nextBinding.members)||binding.count!==nextBinding.count
        ||binding.totalCount!==nextBinding.totalCount||binding.ordinal!==nextBinding.ordinal)return
    }
  }
  for(const [i,g] of accepted.geometry.entries()){
    const change=changes.find(c=>c.selected&&equal(g.path,c.selected.path))
    const expectedGeometry=change?.point?{...g,point:change.point}:g
    if(!equal(expectedGeometry,actual.geometry[i]))return
  }
  if(checkInspections){
    const oldRows=accepted.inspections.filter(r=>!replacements.has(r.target.site))
    const newRows=actual.inspections.filter(r=>!targets.has(r.target.site))
    if(oldRows.length!==newRows.length)return
    for(const [i,a] of oldRows.entries()){
      const b=newRows[i]!
      if(!matches(a.target,b.target)||a.role!==b.role||!equal(a.value,b.value))return
      if((checkInspections==='complete'||changes[0]?.selected===undefined)&&!remapInspection(a,b))return
    }
  }
  const previous=accepted.uses.filter(u=>!replacements.has(u.target.site)),current=actual.uses.filter(u=>!targets.has(u.target.site))
  if(previous.length!==current.length)return
  for(const [i,{target:a,input,...rest}] of previous.entries()){
    const {target:b,input:operand,...details}=current[i]!
    if(!matches(a,b)||!equal(rest,details)||(input?!operand||!matches(input,operand):operand!==undefined))return
  }
  return true
}

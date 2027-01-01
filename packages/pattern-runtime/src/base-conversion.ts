import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceInvocation, SourceOutput } from '@nuinuicad/sdk/development'
import { rootCall } from './coordinate-point.ts'
import type { PatternSnapshot } from './compiler.ts'
import type { BaseProjection, PointConversionEvidence } from './point-conversion.ts'
import { conversionOrigin, evidenceFor, exclusiveConversionOwners, selectedCall, verifyConversionRoster } from './point-conversion.ts'
import { admissible, applyConversionEdits, destinationName, expressionAt, polarChange, rewritePointCall } from './conversion-source.ts'
import type { ArgumentEdit, CallSite, SourceSites, Span } from './source-sites.ts'
import { AUTHOR, analyzeProgramSites, createProgram, programReferenceExpressions, sdkValue } from './source-sites.ts'
import { sameReferenceOccurrence, siteAfterEdits } from './reference-pick.ts'
import { sourceFingerprint } from './dependencies.ts'

type Destination='offset'|'polar'
export type BaseSelection={file:string;selection:Span}|{outputs:readonly SourceOutput[]}
export type BaseCandidate=Readonly<{
  label:string; expression:string; binding:string; occurrence:SourceInvocation
  point:{x:number;y:number}; path:readonly string[]|undefined
}>
type Change={site:CallSite;selected:SourceOutput;polar:ReturnType<typeof polarChange>;operands:readonly number[];point:{x:number;y:number}}
export type BaseConversionPlan=Readonly<{
  snapshot:PatternSnapshot; edits:readonly ArgumentEdit[]; selected:readonly SourceOutput[]
  to:Destination; requiresConfirmation:boolean; witnesses:readonly Change['polar'][]
}>
const choices=new WeakMap<BaseCandidate,()=>BaseConversionPlan|undefined>()
const plans=new WeakMap<BaseConversionPlan,{
  before:SourceSites;expected:SourceSites;accepted:PointConversionEvidence;base:CallSite;projection:BaseProjection;changes:Change[];snapshot:PatternSnapshot
}>()

// No identifiers, calls, coercions, or nonfinite intermediate values.
function constant(node:ts.Expression):number|undefined{
  if(ts.isParenthesizedExpression(node))return constant(node.expression)
  if(ts.isNumericLiteral(node))return Number.isFinite(Number(node.text))?Number(node.text):undefined
  if(ts.isPrefixUnaryExpression(node)){
    const n=constant(node.operand)
    if(n===undefined)return
    if(node.operator===ts.SyntaxKind.MinusToken)return -n
    if(node.operator===ts.SyntaxKind.PlusToken)return n
  }
  if(!ts.isBinaryExpression(node))return
  const a=constant(node.left),b=constant(node.right)
  if(a===undefined||b===undefined)return
  let value:number
  switch(node.operatorToken.kind){
    case ts.SyntaxKind.PlusToken:value=a+b;break
    case ts.SyntaxKind.MinusToken:value=a-b;break
    case ts.SyntaxKind.AsteriskToken:value=a*b;break
    case ts.SyntaxKind.SlashToken:value=a/b;break
    case ts.SyntaxKind.PercentToken:value=a%b;break
    default:return
  }
  return Number.isFinite(value)?value:undefined
}

function declaration(source:ts.SourceFile,site:CallSite){
  function visit(node:ts.Node):ts.VariableDeclaration|undefined{
    if(node.pos>site.call.start||node.end<site.call.end)return
    if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer&&ts.isCallExpression(node.initializer)
      &&node.initializer.getStart()===site.call.start&&node.initializer.end===site.call.end
      &&ts.isVariableDeclarationList(node.parent)&&node.parent.flags&ts.NodeFlags.Const
      &&ts.isVariableStatement(node.parent.parent)&&ts.isBlock(node.parent.parent.parent))return node
    return ts.forEachChild(node,visit)
  }
  return visit(source)
}

// Static target projection for the Canvas command/menu only. It does not
// search bases or evaluate a drawing. Actual eligibility is still proved by
// baseChoices using the current accepted native occurrence and geometry.
export function absolutePointBaseTargetOffer(table:SourceSites,snapshot:PatternSnapshot,siteId:string):boolean{
  const site=table.calls.find(c=>c.id===siteId&&c.operation==='point')
  if(!site||site.arguments.length!==2)return false
  const text=snapshot.files.find(f=>f.path===site.file)?.text
  if(text===undefined)return false
  const source=ts.createSourceFile(site.file,text,ts.ScriptTarget.Latest,true)
  const decl=declaration(source,site),call=decl?.initializer
  if(!call||!ts.isCallExpression(call))return false
  return ['x','y'].every(role=>{
    const arg=site.arguments.find(a=>a.role===role&&!a.shorthand)
    const expression=arg&&expressionAt(call,arg.value.start)
    return !!expression&&constant(expression)!==undefined
  })
}

// An approximate result may escape only directly through the root return.
// A matching rounded output cannot certify other reads (including branches).
function returnedOnly(program:ts.Program,source:ts.SourceFile,table:SourceSites,decl:ts.VariableDeclaration,selected:SourceOutput){
  if(!ts.isIdentifier(decl.name)||selected.frames.length!==1||!exclusiveConversionOwners(program,table,selected))return false
  const name=decl.name,checker=program.getTypeChecker()
  const root=rootCall(source,table,checker)
  if(!root||root.site.id!==selected.frames[0]!.site)return false
  const part=checker.getSymbolAtLocation(root.reference)?.valueDeclaration
  const block=decl.parent.parent.parent
  if(!part||!ts.isVariableDeclaration(part)||!part.initializer||!ts.isCallExpression(part.initializer)
    ||part.initializer.arguments[0]!==block.parent||!ts.isBlock(block))return false
  let count=0,unsafe=false
  function visit(node:ts.Node){
    if(ts.isIdentifier(node)&&node!==name&&node.text===name.text){
      const prop=node.parent
      if((ts.isShorthandPropertyAssignment(prop)||ts.isPropertyAssignment(prop)&&prop.initializer===node)
        &&ts.isObjectLiteralExpression(prop.parent)&&ts.isReturnStatement(prop.parent.parent)
        &&prop.parent.parent.parent===block)count++
      else unsafe=true
    }
    ts.forEachChild(node,visit)
  }
  visit(block)
  return count===1&&!unsafe
}

function absoluteTarget(program:ts.Program,source:ts.SourceFile,table:SourceSites,accepted:PointConversionEvidence,
  site:CallSite,to:Destination){
  if(site.operation!=='point'||site.arguments.length!==2)return
  const decl=declaration(source,site),call=decl?.initializer,checker=program.getTypeChecker()
  if(!decl||!call||!ts.isCallExpression(call)||!sdkValue(checker,call.expression,'point'))return
  const callee=destinationName(source,checker,call,to)
  const first=site.arguments.find(a=>a.role==='x'),second=site.arguments.find(a=>a.role==='y')
  if(!callee||!first||!second||first.shorthand||second.shorthand)return
  const x=expressionAt(call,first.value.start),y=expressionAt(call,second.value.start)
  const old=evidenceFor(table,accepted,site,site)
  if(!x||!y||!old||!equal([constant(x),constant(y)],old.operands))return
  const resolve=programReferenceExpressions(table,program,site.file,site.call.start)
  if(!resolve)return
  const names=resolve((table.bindings??[]).filter(b=>b.file===site.file&&b.initializer.end<=site.call.start)
    .flatMap(b=>[[],['start'],['end']].map(members=>({binding:b.id,members})))).filter(r=>r.sequentialInitialization)
  return {site,old,decl,callee,first,second,x,y,names}
}

type Target=NonNullable<ReturnType<typeof absoluteTarget>>
function displacement(target:Target,base:{x:number;y:number},to:Destination,module?:WebAssembly.Module){
  const {point}=target.old
  const xy=[point.x-base.x,point.y-base.y] as const
  if(!equal(point,{x:base.x+xy[0],y:base.y+xy[1]}))return
  const polar=to==='polar'&&module?polarChange(xy,false,module,true):undefined
  if(to==='polar'&&!polar)return
  const result=polar?{x:base.x+polar.proposed[0],y:base.y+polar.proposed[1]}:point
  if(!admissible(point.x,result.x)||!admissible(point.y,result.y))return
  return {xy,polar,point:result,operands:polar?[polar.angle,polar.distance]:xy}
}

export function baseChoices(table:SourceSites,input:PatternSnapshot,sources:Map<string,string>,sdk:ReadonlyMap<string,string>,
  evidence:PointConversionEvidence,selection:BaseSelection,to:Destination,module?:WebAssembly.Module){
  if(!table.bindings||to!=='offset'&&to!=='polar')return
  if(!Array.isArray(evidence.outputs)||!Array.isArray(evidence.uses)||!Array.isArray(evidence.geometry)||!Array.isArray(evidence.inspections))return
  const {before,snapshot,accepted}=structuredClone({before:table,snapshot:input,accepted:evidence})
  const requested:CallSite[]=[]
  if('outputs' in selection){
    for(const output of selection.outputs){
      const site=before.calls.find(c=>c.id===output.site)
      if(!site||requested.includes(site)||!accepted.outputs.some(o=>equal(o,output)))return
      requested.push(site)
    }
  }else{
    const {start,end}=selection.selection
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return
    const site=selectedCall(before,selection.file,{start:Math.min(start,end),end:Math.max(start,end)})
    if(!site)return
    requested.push(site)
  }
  const file=requested[0]?.file
  if(!file||requested.some(c=>c.file!==file))return
  const program=createProgram(sources,sdk,before.identity.entry.file),source=program.getSourceFile(AUTHOR+file)
  if(!source||program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length
    ||!equal(before,analyzeProgramSites(before.identity,program,true)))return
  const targets:Target[]=[],skipped:SourceOutput[]=[]
  for(const site of requested){
    const target=absoluteTarget(program,source,before,accepted,site,to)
    if(target)targets.push(target)
    else if('outputs' in selection)skipped.push(selection.outputs[requested.indexOf(site)]!)
  }
  const first=targets[0]
  if(!first||targets.some(t=>!equal(t.old.selected.frames,first.old.selected.frames)))return
  const candidates:BaseCandidate[]=[]
  const canApproximate=new Map<Target,boolean>()
  for(const {binding,expression,members} of first.names){
    const projection=members[0]??'result'
    if(projection!=='result'&&projection!=='start'&&projection!=='end')continue
    if(!targets.every(t=>t.names.filter(n=>n.binding===binding&&n.expression===expression).length===1))continue
    const row=before.bindings!.find(b=>b.id===binding)!
    const base=before.calls.find(c=>c.file===file&&equal(c.call,row.initializer))
    if(!base||requested.includes(base))continue
    const baseDecl=declaration(source,base)
    if(!baseDecl)continue
    const origin=conversionOrigin(accepted,base,projection)
    if(!origin||!equal(origin.occurrence.frames,first.old.selected.frames))continue
    // Introducing a dependency differs from rewriting an existing one. A
    // parameter-dependent base can move an unobserved instance of a shared
    // Part even when the current occurrence is exactly preserved. Admit a
    // shared definition only if the base itself is direct constant point data.
    const baseCall=baseDecl.initializer
    if(projection!=='result'&&(!baseCall||!ts.isCallExpression(baseCall)
      ||!sdkValue(program.getTypeChecker(),baseCall.expression,base.operation)))continue
    const axes=base.arguments.map(a=>baseCall&&ts.isCallExpression(baseCall)?expressionAt(baseCall,a.value.start):undefined)
    const coords=Object.fromEntries(base.arguments.map((a,i)=>[a.role,axes[i]?constant(axes[i]!):undefined]))
    const baseRows=accepted.inspections.filter(r=>r.target.site===base.id)
    const fixedBase=base.operation==='point'&&base.arguments.length===2&&baseCall&&ts.isCallExpression(baseCall)
      &&sdkValue(program.getTypeChecker(),baseCall.expression,'point')&&equal(coords,origin.point)
      &&!accepted.uses.some(u=>u.target.site===base.id)&&baseRows.length===3
      &&baseRows.every(r=>sameReferenceOccurrence(r.target,origin.occurrence))
      &&(['x','y'] as const).every(role=>baseRows.filter(r=>r.role===role&&r.value.kind==='number'&&equal(r.value.value,coords[role])).length===1)
    if(!fixedBase){
      const root=rootCall(source,before,program.getTypeChecker())
      if(!root||root.site.id!==first.old.selected.frames[0]?.site||
        !targets.every(t=>exclusiveConversionOwners(program,before,t.old.selected)))continue
    }
    const published=accepted.outputs.filter(o=>o.site===base.id)
    const outputs=projection==='result'?published:published.filter(o=>o.projection===projection)
    const output=outputs[0]
    if(projection!=='result'){
      const parents=published.filter(o=>o.projection==='result')
      if(parents.length>1||parents[0]&&(!output||!equal(output.path,[...parents[0].path,projection])))continue
    }
    if(outputs.length>1||output&&(!sameReferenceOccurrence(output,origin.occurrence)
      ||!output.bindings?.some(b=>b.binding===binding&&equal(b.members,members)&&b.count===1&&b.totalCount===1&&equal(b.frames,output.frames))
      ||!accepted.geometry.some(g=>equal(g.path,output.path)&&g.kind==='point'&&equal(g.point,origin.point))))continue
    const changes:Change[]=[]
    for(const target of targets){
      const d=displacement(target,origin.point,to,module)
      if(!d)break
      if(d.polar?.requiresConfirmation){
        if(!canApproximate.has(target))canApproximate.set(target,
          returnedOnly(program,source,before,target.decl,target.old.selected)&&!accepted.uses.some(u=>u.input?.site===target.site.id))
        if(!canApproximate.get(target))break
      }
      changes.push({site:target.site,selected:target.old.selected,...d})
    }
    if(changes.length!==targets.length)continue
    const identity={expression,label:expression,binding,...origin,path:output?.path}
    const candidate=structuredClone(identity)
    candidates.push(candidate)
    choices.set(candidate,()=>{
      if(!equal(candidate,identity))return
      const edits:ArgumentEdit[]=[]
      for(const [i,{site,callee,first,second,x,y}] of targets.entries()){
        const change=changes[i]!
        const patch=rewritePointCall(source,site,to,callee,first,second,x,y,expression,change.polar,[],
          [change.operands[0]!,change.operands[1]!])
        if(!patch)return
        edits.push(...patch)
      }
      edits.sort((a,b)=>a.range.start-b.range.start)
      const next=applyConversionEdits(source.text,edits)
      const files=new Map(sources).set(file,next)
      const patched=createProgram(files,sdk,before.identity.entry.file),updated=patched.getSourceFile(AUTHOR+file)
      if(!updated||patched.getSyntacticDiagnostics(updated).length||patched.getSemanticDiagnostics(updated).length)return
      const expected=analyzeProgramSites({...before.identity,sourceFingerprint:sourceFingerprint(files)},patched,true)
      const proposed={...snapshot,files:snapshot.files.map(f=>f.path===file?{...f,text:next}:f)}
      for(const edit of edits){Object.freeze(edit.range);Object.freeze(edit)}
      const plan=Object.freeze({snapshot:structuredClone(proposed),edits:Object.freeze(edits),to,
        selected:structuredClone(changes.map(c=>c.selected)),witnesses:structuredClone(changes.map(c=>c.polar)),
        requiresConfirmation:changes.some(c=>c.polar?.requiresConfirmation)})
      plans.set(plan,{before,accepted,expected,changes,base,projection,snapshot:proposed})
      return plan
    })
  }
  return {candidates,skipped,selected:structuredClone(targets.map(t=>t.old.selected))}
}

export function planBaseConversion(candidate:BaseCandidate){
  return choices.get(candidate)?.()
}

export function verifyBaseConversion(plan:BaseConversionPlan,after:SourceSites,actual:PointConversionEvidence,confirmed=false){
  const receipt=plans.get(plan)
  if(!receipt||plan.requiresConfirmation&&confirmed!==true||!equal(plan.snapshot,receipt.snapshot)
    ||!equal(receipt.expected,after)||!equal(plan.witnesses,receipt.changes.map(c=>c.polar))
    ||!equal(plan.selected,receipt.changes.map(c=>c.selected)))return
  const {before,accepted,changes,base,projection}=receipt
  const baseId=siteAfterEdits(before,after,plan.edits,base.id)
  const origin=after.calls.find(c=>c.id===baseId)
  if(!origin)return
  const verified=[]
  for(const {site,selected,point,operands} of changes){
    const move=(pos:number)=>plan.edits.reduce((n,e)=>e.range.end<=pos?n+e.newText.length-e.oldText.length:n,pos)
    const target=after.calls.find(c=>c.file===site.file&&c.operation===plan.to&&c.call.start===move(site.call.start)
      &&c.call.end===move(site.call.end))
    if(!target||target.arguments.length!==3)return
    const next=evidenceFor(after,actual,target,origin,projection)
    if(!next||!equal(next.operands,operands)||!equal(next.point,point)||!equal(selected.path,next.selected.path)
      ||!equal(next.base,conversionOrigin(accepted,base,projection)?.point)||!equal(next.selected.frames,conversionOrigin(actual,origin,projection)?.occurrence.frames))return
    verified.push({site,target,selected:next.selected,point})
  }
  if(verifyConversionRoster(before,after,plan.edits,accepted,actual,verified,true))return verified.map(v=>v.selected)
}

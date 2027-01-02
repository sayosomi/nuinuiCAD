import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceInvocation, SourceOutput } from '@nuinuicad/sdk/development'
import { rootCall } from './coordinate-point.ts'
import type { PatternSnapshot } from './compiler.ts'
import type { BaseProjection, PointConversionEvidence } from './point-conversion.ts'
import { conversionOrigin, originPublication, evidenceFor, exclusiveConversionOwners, selectedCall, verifyConversionRoster } from './point-conversion.ts'
import { admissible, withinConversionTolerance, applyConversionEdits, conversionOperands, qualifiedReferences, destinationName, expressionAt, literal, polarChange, rewritePointCall } from './conversion-source.ts'
import type { ArgumentEdit, CallSite, SourceSites, Span } from './source-sites.ts'
import { AUTHOR, analyzeProgramSites, createProgram, programReferenceExpressions, sdkValue } from './source-sites.ts'
import { sameReferenceOccurrence, siteAfterEdits } from './reference-pick.ts'
import { hasSharedOwner, sharedOccurrences, sharedOwners } from './shared-conversion.ts'
import { qualifiedEvidence, qualifiedLanes, type QualifiedOwners } from './qualified-conversion.ts'
import { sourceFingerprint } from './dependencies.ts'

type Destination='offset'|'polar'
export type BaseSelection={file:string;selection:Span;observed?:SourceOutput}|{outputs:readonly SourceOutput[]}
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
  qualified:QualifiedOwners|undefined; originPoint:Change['point']
  shared:ReturnType<typeof sharedOwners>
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
  const shared=hasSharedOwner(source,table,site)
  return ['x','y'].every(role=>{
    const arg=site.arguments.find(a=>a.role===role&&!a.shorthand)
    const expression=arg&&expressionAt(call,arg.value.start)
    return !!expression&&(shared?literal(expression)!==undefined:constant(expression)!==undefined)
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

function publishedMembers(table:SourceSites,outputs:readonly SourceOutput[]){
  // Public member receipts supply possible spellings only. The owner census
  // must independently account for each caller, binding and projection.
  const membersByCaller=new Map<string,string[][]>()
  const calls=new Map(table.calls.map(c=>[c.id,c]))
  const order=(o:SourceOutput)=>calls.get(o.site)?.call.start??Infinity
  const leaves=outputs.filter(o=>o.frames?.length===2&&(o.projection==='start'||o.projection==='end'
    ||o.projection==='result'&&calls.get(o.site)?.operation==='point'))
  for(const output of leaves.sort((a,b)=>order(a)-order(b)||Number(a.projection==='end')-Number(b.projection==='end'))){
    if(!Array.isArray(output.bindings))continue
    for(const receipt of output.bindings){
      if(receipt.frames?.length!==1||!Array.isArray(receipt.members)||!receipt.members.every((m:unknown)=>typeof m==='string'))continue
      const list=membersByCaller.get(receipt.binding)??[]
      list.push([...receipt.members])
      membersByCaller.set(receipt.binding,list)
    }
  }
  return membersByCaller
}

function absoluteTarget(program:ts.Program,source:ts.SourceFile,table:SourceSites,
  site:CallSite,to:Destination,membersByCaller:ReturnType<typeof publishedMembers>){
  if(site.operation!=='point'||site.arguments.length!==2)return
  const decl=declaration(source,site),call=decl?.initializer,checker=program.getTypeChecker()
  if(!decl||!call||!ts.isCallExpression(call)||!sdkValue(checker,call.expression,'point'))return
  const callee=destinationName(source,checker,call,to)
  const first=site.arguments.find(a=>a.role==='x'),second=site.arguments.find(a=>a.role==='y')
  if(!callee||!first||!second||first.shorthand||second.shorthand)return
  const x=expressionAt(call,first.value.start),y=expressionAt(call,second.value.start)
  if(!x||!y)return
  const resolve=programReferenceExpressions(table,program,site.file,site.call.start)
  if(!resolve)return
  const callers=new Set(table.calls.filter(c=>c.file===site.file&&c.operation==='part').map(c=>c.call.start))
  const names=resolve((table.bindings??[]).filter(b=>b.file===site.file&&b.initializer.end<=site.call.start)
    .flatMap(b=>{
      const choices=callers.has(b.initializer.start)?membersByCaller.get(b.id)??[]:[[],['start'],['end']]
      return choices.map(members=>({binding:b.id,members}))
    })).filter(r=>r.sequentialInitialization)
  return {site,decl,callee,first,second,x,y,names}
}

type Target=NonNullable<ReturnType<typeof absoluteTarget>>
function displacement(point:Change['point'],base:{x:number;y:number},to:Destination,module?:WebAssembly.Module){
  const xy=[point.x-base.x,point.y-base.y] as const
  if(!xy.every(Number.isFinite)||!equal(point,{x:base.x+xy[0],y:base.y+xy[1]}))return
  const polar=to==='polar'&&module?polarChange(xy,false,module,true):undefined
  if(to==='polar'&&!polar)return
  const result=polar?{x:base.x+polar.proposed[0],y:base.y+polar.proposed[1]}:point
  // The already exact XY displacement can cancel a nonzero base to
  // authored +0. A certified approximate polar reconstruction may instead
  // have a tiny negative residual at that absolute coordinate. Keep the
  // signed displacement proof and existing tolerance; never admit a
  // different authored -0, a nonzero sign crossing or an exact claim.
  // The existing returned-only/no-consumer/exclusive-owner confirmation
  // gate below must independently allow every approximate target.
  const absolute=(original:number,base:number,offset:number,actual:number)=>
    admissible(original,actual)||!!polar?.requiresConfirmation&&Object.is(original,0)&&
    base!==0&&Object.is(offset,-base)&&Object.is(base+offset,0)&&actual<0&&withinConversionTolerance(original,actual)
  if(!absolute(point.x,base.x,xy[0],result.x)||!absolute(point.y,base.y,xy[1],result.y))return
  return {xy,polar,point:result,operands:polar?[polar.angle,polar.distance]:xy}
}

type Option={identity:BaseCandidate;base:CallSite;projection:BaseProjection;changes:Change[];shared:boolean;qualified?:QualifiedOwners}

function sharedOptions(source:ts.SourceFile,checker:ts.TypeChecker,table:SourceSites,accepted:PointConversionEvidence,
  target:Target,observed:SourceOutput|undefined,to:Destination,module?:WebAssembly.Module){
  const {site,x,y,names}=target
  const coordinates=[literal(x),literal(y)]
  if(!coordinates.every(Number.isFinite))return
  const options:Option[]=[]
  for(const {binding,expression,members} of names){
    if(members.length)continue
    const row=table.bindings!.find(b=>b.id===binding)
    const base=row&&table.calls.find(c=>c.file===site.file&&equal(c.call,row.initializer))
    if(!base||base.operation!=='point'||base.arguments.length!==2)continue
    const owners=sharedOwners(source,checker,table,site,base)
    if(!owners||owners.origin.binding!==binding)continue
    const pairs=sharedOccurrences(owners,table,accepted,site,base,undefined)
    const chosen=observed?pairs?.find(p=>equal(p.target.output,observed)):pairs?.[0]
    if(!pairs||!chosen)continue
    // One literal rewrite must reproduce every instance, even when the
    // selected child is neither first in source nor first in the result.
    const d=displacement(chosen.target.point,chosen.base.point,to,module)
    if(!d||d.polar?.requiresConfirmation||!pairs.every(p=>equal(p.target.operands,coordinates)
      &&equal(d,p===chosen?d:displacement(p.target.point,p.base.point,to,module))))continue
    const {occurrence,point,output}=chosen.base
    options.push({identity:{expression,label:expression,binding,occurrence,point,path:output.path},
      base,projection:'result',shared:true,changes:[{site,selected:chosen.target.output,...d}]})
  }
  return options
}

function conversionOptions(program:ts.Program,source:ts.SourceFile,before:SourceSites,accepted:PointConversionEvidence,
  requested:CallSite[],selection:BaseSelection,to:Destination,module?:WebAssembly.Module){
  const file=requested[0]!.file
  const targets:(Target&{old:NonNullable<ReturnType<typeof evidenceFor>>})[]=[],skipped:SourceOutput[]=[]
  const options:Option[]=[]
  const members=publishedMembers(before,accepted.outputs)
  for(const [i,site] of requested.entries()){
    const target=absoluteTarget(program,source,before,site,to,members)
    const observed='outputs' in selection?selection.outputs[i]:selection.observed
    if(target&&hasSharedOwner(source,before,site)){
      const shared=sharedOptions(source,program.getTypeChecker(),before,accepted,target,observed,to,module)
      if(!shared?.length){
        if('outputs' in selection){skipped.push(selection.outputs[i]!);continue}
        return
      }
      // Keep the older mixed-selection skip behavior for unsupported
      // targets. An eligible shared rewrite is still a single authored
      // target transaction; do not combine it with any other selection.
      if(requested.length!==1)return
      return {options:shared,authored:[target],selected:[shared[0]!.changes[0]!.selected],skipped}
    }
    const old=target&&evidenceFor(before,accepted,site,site)
    if(target&&old&&equal([constant(target.x),constant(target.y)],old.operands)){
      if(observed&&!equal(observed,old.selected))return
      targets.push({...target,old})
    }else if('outputs' in selection)skipped.push(selection.outputs[i]!)
  }
  const first=targets[0]
  if(!first||targets.some(t=>!equal(t.old.selected.frames,first.old.selected.frames)))return
  const canApproximate=new Map<Target,boolean>()
  let exclusive:boolean|undefined
  let references:ReturnType<typeof qualifiedReferences>
  let lanes:ReturnType<typeof qualifiedLanes>|null
  for(const {binding,expression,members} of first.names){
    if(!targets.every(t=>t.names.filter(n=>n.binding===binding&&n.expression===expression&&equal(n.members,members)).length===1))continue
    const row=before.bindings!.find(b=>b.id===binding)!
    const producer=before.calls.find(c=>c.file===file&&equal(c.call,row.initializer))
    if(!producer||requested.includes(producer))continue
    const baseDecl=declaration(source,producer)
    if(!baseDecl)continue
    const part=producer.operation==='part'
    const projection=members[part?1:0]??'result'
    if(projection!=='result'&&projection!=='start'&&projection!=='end')continue
    let qualified:QualifiedOwners|undefined
    if(part){
      if(requested.length!==targets.length||!members[0]||members.length>2)continue
      exclusive??=exclusiveConversionOwners(program,before,first.old.selected)
      if(!exclusive)continue
      references??=qualifiedReferences(source,program,before,requested,baseDecl)
      qualified=references?.(baseDecl,members[0],projection)
      if(!qualified||qualified.caller.binding!==binding||qualified.caller.site!==producer.id)continue
      if(lanes===undefined)lanes=qualifiedLanes(qualified,accepted)??null
      if(!lanes)continue
    }
    const base=qualified?.base??producer
    const lane=qualified?lanes?.(qualified):accepted
    const origin=lane&&conversionOrigin(lane,base,projection)
    if(!origin)continue
    const publication=qualified?lane.outputs.find(o=>sameReferenceOccurrence(o,origin.occurrence)
      &&o.bindings?.some(b=>b.binding===binding&&equal(b.members,members))):originPublication(accepted,base,projection,origin,binding)
    if(!publication)continue
    if(!qualified){
      if(!equal(origin.occurrence.frames,first.old.selected.frames))continue
      // Introducing a dependency differs from rewriting an existing one. A
      // parameter-dependent base can move an unobserved instance of a shared
      // Part even when the current occurrence is exactly preserved. Admit a
      // nonexclusive singleton only with direct constant point data.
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
    }
    const changes:Change[]=[]
    for(const [index,target] of targets.entries()){
      const d=displacement(target.old.point,origin.point,to,module)
      if(!d)break
      if(d.polar?.requiresConfirmation){
        if(!canApproximate.has(target))canApproximate.set(target,
          returnedOnly(program,source,before,target.decl,target.old.selected)&&!accepted.uses.some(u=>u.input?.site===target.site.id))
        if(qualified&&!qualified.targets[index]!.exclusiveTarget||!canApproximate.get(target))break
      }
      changes.push({site:target.site,selected:target.old.selected,...d})
    }
    if(changes.length!==targets.length)continue
    const identity={expression,label:expression,binding,...origin,path:publication.path}
    options.push({identity,base,projection,changes,shared:false,...(qualified?{qualified}:{})})
  }
  return {options,authored:targets,selected:targets.map(t=>t.old.selected),skipped}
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
  const result=conversionOptions(program,source,before,accepted,requested,selection,to,module)
  if(!result)return
  const {options,authored,selected,skipped}=result
  const candidates:BaseCandidate[]=[]
  for(const {identity,base,projection,changes,shared,qualified} of options){
    const candidate=structuredClone(identity)
    candidates.push(candidate)
    choices.set(candidate,()=>{
      if(!equal(candidate,identity))return
      const edits:ArgumentEdit[]=[]
      for(const [i,{site,callee,first,second,x,y}] of authored.entries()){
        const change=changes[i]!
        const patch=rewritePointCall(source,site,to,callee,first,second,x,y,identity.expression,change.polar,[],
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
      const sharedTarget=shared&&expected.calls.find(c=>c.file===file&&c.call.start===changes[0]!.site.call.start&&c.operation===to)
      const sharedAfter=sharedTarget?sharedOwners(updated,patched.getTypeChecker(),expected,sharedTarget,base):undefined
      if(shared&&!sharedAfter)return
      let patchedOwners:QualifiedOwners|undefined
      if(qualified){
        const targets:CallSite[]=[]
        for(const change of changes){
          const target=patchedTarget(expected,change.site,edits,to)
          if(!target)return
          targets.push(target)
        }
        const callerId=siteAfterEdits(before,expected,edits,qualified.caller.site)
        const caller=expected.calls.find(c=>c.id===callerId)
        const receiver=caller&&declaration(updated,caller)
        if(!receiver)return
        const owners=qualifiedReferences(updated,patched,expected,targets,receiver)?.(receiver,qualified.member,projection)
        if(!owners||owners.caller.site!==callerId||owners.caller.binding!==identity.binding
          ||owners.base.id!==siteAfterEdits(before,expected,edits,base.id))return
        // Resolve visibility once for the whole list, then require every
        // actual patched operand to name that exact declaration and member.
        for(const target of targets){
          const parsed=conversionOperands(updated,patched,expected,target,(decl,key,role)=>
            decl===receiver&&key===owners.member&&role===projection?owners:undefined)
          if(parsed?.qualified!==owners)return
        }
        patchedOwners=owners
      }
      const proposed={...snapshot,files:snapshot.files.map(f=>f.path===file?{...f,text:next}:f)}
      for(const edit of edits){Object.freeze(edit.range);Object.freeze(edit)}
      const plan=Object.freeze({snapshot:structuredClone(proposed),edits:Object.freeze(edits),to,
        selected:structuredClone(changes.map(c=>c.selected)),witnesses:structuredClone(changes.map(c=>c.polar)),
        requiresConfirmation:changes.some(c=>c.polar?.requiresConfirmation)})
      plans.set(plan,{qualified:patchedOwners,originPoint:identity.point,shared:sharedAfter,before,accepted,expected,changes,base,projection,snapshot:proposed})
      return plan
    })
  }
  return {candidates,skipped,selected:structuredClone(selected)}
}

export function planBaseConversion(candidate:BaseCandidate){
  return choices.get(candidate)?.()
}

function patchedTarget(after:SourceSites,site:CallSite,edits:readonly ArgumentEdit[],to:Destination){
  const move=(pos:number)=>edits.reduce((n,e)=>e.range.end<=pos?n+e.newText.length-e.oldText.length:n,pos)
  const start=move(site.call.start),end=move(site.call.end)
  const matches=after.calls.filter(c=>c.file===site.file&&c.operation===to&&c.call.start===start&&c.call.end===end)
  return matches.length===1?matches[0]:undefined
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
  const qualified=qualifiedEvidence(receipt.qualified,actual)
  const verified=[]
  for(const {site,selected,point,operands} of changes){
    const target=patchedTarget(after,site,plan.edits,plan.to)
    if(!target||target.arguments.length!==3)return
    if(receipt.shared){
      const pairs=sharedOccurrences(receipt.shared,after,actual,target,origin,changes[0]!.polar)
      const chosen=pairs?.find(p=>equal(p.target.output.path,selected.path))
      if(!chosen||!pairs?.every(p=>equal(p.target.operands,operands)&&equal(p.target.point,point))
        ||!verifyConversionRoster(before,after,plan.edits,accepted,actual,[{site,target}],true))return
      return [chosen.target.output]
    }
    const next=evidenceFor(after,actual,target,origin,projection,qualified)
    if(!next||!equal(next.operands,operands)||!equal(next.point,point)||!equal(selected.path,next.selected.path)
      ||!equal(next.base,receipt.originPoint)||!receipt.qualified&&!equal(next.selected.frames,conversionOrigin(actual,origin,projection)?.occurrence.frames))return
    verified.push({site,target,selected:next.selected,point})
  }
  if(verifyConversionRoster(before,after,plan.edits,accepted,actual,verified,true))return verified.map(v=>v.selected)
}

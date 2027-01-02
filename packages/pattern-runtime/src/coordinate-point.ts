import { isDeepStrictEqual } from 'node:util'
import ts from 'typescript'
import type { CanvasGeometry, SourceOutput, SourceUse, SourceInvocation } from '@nuinuicad/sdk/development'
import type { PatternSnapshot } from './compiler.ts'
import { authorized,type ExecutionIdentity } from './contracts.ts'
import { sourceFingerprint } from './dependencies.ts'
import { correspondsEdits, siteAfterEdits } from './reference-pick.ts'
import { AUTHOR, analyzeProgramSites, canvasEntriesFromProgram, authoringReturnTargets, returnPartCall, createProgram, programInputsCurrent, returnMemberEdits, sdkValue, unwrapReturnExpression } from './source-sites.ts'
import type { ArgumentEdit, SourceSites } from './source-sites.ts'

export type CoordinatePointEvidence = Readonly<{
  outputs:readonly SourceOutput[]; uses:readonly SourceUse[]; geometry:readonly CanvasGeometry[]
}>
export type CoordinatePointInsertionAnchor=Readonly<{file:string;offset:number}>
export type CoordinatePointPlan = Readonly<{
  name:string; x:number; y:number; edits:readonly ArgumentEdit[]; snapshot:PatternSnapshot
  before:SourceSites; accepted:CoordinatePointEvidence; nextAnchor?:CoordinatePointInsertionAnchor
}>
const receipts=new WeakMap<CoordinatePointPlan,{root:string;start:number;end:number;original:ExecutionIdentity;proposed:ExecutionIdentity;program?:ts.Program;sdk:ReadonlyMap<string,string>}>()
// These identities are receipt-owned, not aliases of the caller's mutable
// SourceSites wrapper (or the proposal snapshot).
function pointIdentity(identity:ExecutionIdentity):ExecutionIdentity{
  return Object.freeze({projectId:identity.projectId,revision:identity.revision,sourceFingerprint:identity.sourceFingerprint,
    entry:Object.freeze({...identity.entry}),dependencies:Object.freeze(identity.dependencies.map(dep=>Object.freeze({...dep})))})
}
const key=(item:{path:readonly string[]})=>JSON.stringify(item.path)

function pointImport(source:ts.SourceFile,checker:ts.TypeChecker,location:ts.Node){
  const candidates:string[]=[]
  for(const statement of source.statements){
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier)
      ||statement.moduleSpecifier.text!=='@nuinuicad/sdk'||statement.importClause?.isTypeOnly)continue
    const bindings=statement.importClause?.namedBindings
    if(!bindings)continue
    for(const binding of ts.isNamespaceImport(bindings)?[bindings]:bindings.elements){
      if(ts.isImportSpecifier(binding)&&(binding.isTypeOnly||(binding.propertyName??binding.name).text!=='point'))continue
      const symbol=checker.getSymbolAtLocation(binding.name)
      if(!symbol||checker.resolveName(binding.name.text,location,ts.SymbolFlags.Value,false)!==symbol)continue
      candidates.push(binding.name.getText(source)+(ts.isNamespaceImport(binding)?'.point':''))
    }
  }
  return candidates.length===1?candidates[0]:undefined
}

// Follow the selected canvas declaration into its sole direct Part call.
// A visible child or a similarly named callback cannot choose the scope.
export function rootCall(source:ts.SourceFile,table:SourceSites,checker:ts.TypeChecker){
  const declaration=source.statements.filter(ts.isVariableStatement).flatMap(s=>[...s.declarationList.declarations])
    .find(d=>d.name.getStart(source)===table.entryDefinition?.range.start)
  const init=declaration?.initializer
  if(!init||!ts.isCallExpression(init)||!sdkValue(checker,init.expression,'canvas'))return
  const options=init.arguments[0]
  if(!options||!ts.isObjectLiteralExpression(options)||options.properties.length!==1)return
  const draw=options.properties[0]!
  if(!draw.name||!ts.isIdentifier(draw.name)||draw.name.text!=='draw')return
  const fn=ts.isPropertyAssignment(draw)?draw.initializer:draw
  if(!(ts.isArrowFunction(fn)||ts.isFunctionExpression(fn)||ts.isMethodDeclaration(fn))||!fn.body)return
  const body=fn.body
  const only=ts.isBlock(body)&&body.statements.length===1?body.statements[0]:undefined
  const expression=ts.isBlock(body)?only&&ts.isReturnStatement(only)&&only.expression:body
  if(!expression)return
  const call=unwrapReturnExpression(expression)
  if(!ts.isCallExpression(call)||!ts.isIdentifier(call.expression))return
  const site=table.calls.find(c=>c.operation==='part'&&c.file===table.identity.entry.file
    &&c.call.start===call.getStart(source)&&c.call.end===call.end)
  if(!site?.definition||site.definition.file!==table.identity.entry.file)return
  return {site,reference:call.expression}
}

function complete(evidence:CoordinatePointEvidence){
  if(!Array.isArray(evidence.outputs)||!Array.isArray(evidence.geometry)||!Array.isArray(evidence.uses))return false
  const outputs=new Set(evidence.outputs.map(key)),paths=new Set(evidence.geometry.map(key))
  return outputs.size===evidence.outputs.length&&paths.size===evidence.geometry.length
    &&evidence.geometry.every(g=>outputs.has(key(g)))
}

// The optional native Source caret can select a safe statement boundary
// inside the same eligible root block. Never split an expression, insert in
// a nested scope, or separate a comment from its adjoining statement.
function statementInsertion(source:ts.SourceFile,body:ts.Block,statement:ts.Statement,offset:number|undefined){
  const text=source.text,eol=text.includes('\r\n')?'\r\n':'\n'
  const prefix=(at:number)=>text.slice(text.lastIndexOf('\n',at-1)+1,at)
  const fallback=()=>{
    const at=statement.getStart(source),before=prefix(at),previous=body.statements.at(-2)
    return {at,leading:'',trailing:/^[\t ]*$/u.test(before)?eol+before:' ',semi:text[(previous??statement).end-1]===';'?';':'',advance:at}
  }
  if(offset===undefined||offset<=body.getStart(source)||offset>statement.getStart(source))return fallback()
  for(const [index,next] of body.statements.entries()){
    const at=next.getStart(source),previous=body.statements[index-1],lower=previous?.end??body.getStart(source)+1
    if(offset<lower||offset>at||!/^\s*$/u.test(text.slice(lower,at)))continue
    const indent=prefix(at)
    if(!/^[\t ]*$/u.test(indent))return fallback()
    const semi=text[(previous??next).end-1]===';'?';':''
    const lineStart=text.lastIndexOf('\n',offset-1)+1,lineEnd=text.indexOf('\n',offset)
    if(lineStart>=lower&&lineEnd>=offset&&lineEnd<at&&/^[\t ]*\r?$/u.test(text.slice(lineStart,lineEnd))){
      return {at:lineStart,leading:indent,trailing:eol,semi,advance:offset}
    }
    if(offset===at||offset===previous?.end||lineStart===at-indent.length&&offset<=at){
      return {at,leading:'',trailing:eol+indent,semi,advance:at}
    }
    return fallback()
  }
  return fallback()
}

export function coordinatePointPlan(before:SourceSites,snapshot:PatternSnapshot,sources:Map<string,string>,
  sdk:ReadonlyMap<string,string>,accepted:CoordinatePointEvidence,x:number,y:number,anchor?:CoordinatePointInsertionAnchor,nextRevision=snapshot.revision,previousPlan?:CoordinatePointPlan):CoordinatePointPlan|undefined{
  const file=before.identity.entry.file
  if(before.entryDefinition?.file!==file||!complete(accepted)||anchor&&(anchor.file!==file||!Number.isSafeInteger(anchor.offset)||anchor.offset<0||anchor.offset>(sources.get(file)?.length??-1)))return
  const previousProgram=previousPlan&&coordinatePointProgram(previousPlan,before.identity,sources,sdk)
  const program=previousProgram??createProgram(sources,sdk,file)
  const source=program.getSourceFile(AUTHOR+file)
  if(!source||program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)return
  const checker=program.getTypeChecker(),root=rootCall(source,before,checker)
  if(!root||!before.bindings)return
  const owner=root.site.id
  if(accepted.outputs.some(o=>!validOwner(o,owner)||!before.calls.some(c=>c.id===o.site))
    ||accepted.uses.some(u=>!validOwner(u.target,owner)||u.input&&!validOwner(u.input,owner)))return
  const declaration=checker.getSymbolAtLocation(root.reference)?.valueDeclaration
  if(!declaration||!ts.isVariableDeclaration(declaration)||!ts.isIdentifier(declaration.name)
    ||declaration.getSourceFile()!==source||declaration.name.getStart(source)!==root.site.definition?.range.start
    ||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)
    ||!ts.isVariableStatement(declaration.parent.parent)||declaration.parent.parent.parent!==source)return
  // An exported Part can be instantiated by another source or Canvas that
  // is outside the selected drawing. Its exclusive ownership is not proved.
  if(declaration.parent.parent.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword))return
  const init=declaration.initializer
  if(!init||!ts.isCallExpression(init)||!sdkValue(checker,init.expression,'definePart'))return
  const targets=authoringReturnTargets(source).filter(t=>returnPartCall(t.target.callback)?.call===init)
  if(targets.length!==1)return
  const {object,statement,callback}=targets[0]!.target
  // The explicit drawing/refs envelope is a new authoring scope, not a
  // broad activation of the old flat-return proof. Start with straight-line
  // ordinary root geometry only; Group/Layer/Style/nested Part membership
  // needs a separate fresh presentation/occurrence proof.
  if(returnPartCall(callback)?.explicit){
    if(!root.site.explicitPart||!isDeepStrictEqual(before,analyzeProgramSites(before.identity,program,true)))return
    if(ts.isBlock(callback.body)&&callback.body.statements.slice(0,-1).some(s=>!ts.isVariableStatement(s)||!(s.declarationList.flags&ts.NodeFlags.Const)))return
    function unsupported(node:ts.Node):boolean{
      if(ts.isCallExpression(node)&&!['point','offset','segment'].some(op=>sdkValue(checker,node.expression,op)))return true
      if(ts.isSpreadAssignment(node)||ts.isSpreadElement(node)||ts.isComputedPropertyName(node)||ts.isOmittedExpression(node)||ts.isMethodDeclaration(node)||ts.isGetAccessorDeclaration(node)||ts.isSetAccessorDeclaration(node))return true
      return ts.forEachChild(node,unsupported)===true
    }
    if(unsupported(callback.body))return
  }
  const callee=pointImport(source,checker,object)
  if(!callee)return
  const partName=declaration.name,reference=root.reference
  const taken=new Set(accepted.outputs.map(o=>o.path[0]))
  let repeated=false
  function visit(node:ts.Node){
    if(ts.isIdentifier(node)){
      taken.add(node.text)
      if(node!==partName&&node!==reference&&node.text===reference.text)repeated=true
    }
    ts.forEachChild(node,visit)
  }
  visit(source)
  if(repeated)return
  for(const property of object.properties){
    if(!(ts.isShorthandPropertyAssignment(property)||ts.isPropertyAssignment(property))
      ||!(ts.isIdentifier(property.name)||ts.isStringLiteral(property.name)))return
    taken.add(property.name.text)
  }
  let index=1
  while(taken.has('P'+index))index++
  const name='P'+index,call=callee+'('+x+', '+y+')'
  const edits=returnMemberEdits(source,object,file,[statement?name:name+': '+call])
  if(!edits)return
  const text=source.text
  let nextAnchor:CoordinatePointInsertionAnchor|undefined
  if(statement){
    if(!ts.isBlock(callback.body)||callback.body.statements.at(-1)!==statement)return
    const location=statementInsertion(source,callback.body,statement,anchor?.offset)
    const {at,leading,trailing,semi,advance}=location
    const newText=leading+'const '+name+' = '+call+semi+trailing
    edits.unshift({file,range:{start:at,end:at},oldText:'',newText})
    nextAnchor=Object.freeze({file,offset:advance+newText.length})
  }
  const insertion=edits.find(e=>e.newText.includes(call))
  if(!insertion)return
  const start=insertion.range.start+insertion.newText.indexOf(call)
    +edits.filter(e=>e.range.start<insertion.range.start).reduce((n,e)=>n+e.newText.length,0)
  const next=edits.reduceRight((s,e)=>s.slice(0,e.range.start)+e.newText+s.slice(e.range.end),text)
  sources.set(file,next)
  // preparePattern instruments valid calls even in a partially invalid file.
  // Reject a newly invalid return type before handing a candidate to the host.
  // TypeScript's incremental Program may share compiler-owned SourceFiles
  // with its predecessor. Retire that predecessor's preparation custody; it
  // still carries the immutable occurrence-verification receipt.
  if(previousProgram&&previousPlan)delete receipts.get(previousPlan)!.program
  const patched=createProgram(sources,sdk,file,program),updated=patched.getSourceFile(AUTHOR+file)
  if(!updated||patched.getSyntacticDiagnostics(updated).length||patched.getSemanticDiagnostics(updated).length)return
  for(const edit of edits){Object.freeze(edit.range);Object.freeze(edit)}
  Object.freeze(edits)
  const candidate={...snapshot,revision:nextRevision,files:snapshot.files.map(f=>f.path===file?{...f,text:next}:f)}
  const plan=Object.freeze({name,x,y,edits,snapshot:candidate,before,accepted,...(nextAnchor?{nextAnchor}:{})})
  const original=pointIdentity(before.identity)
  const proposed=pointIdentity({...original,revision:nextRevision,sourceFingerprint:sourceFingerprint(sources)})
  receipts.set(plan,{root:root.site.id,start,end:start+call.length,original,proposed,program:patched,sdk:new Map(sdk)})
  return plan
}

// The exact patched Program has just passed the ordinary author diagnostics.
// Reuse that compiler-owned Program for canonical source-site analysis rather
// than parsing and type-checking the identical candidate again. A copied plan,
// mutated source/revision, or changed installed SDK cannot claim this custody.
function coordinatePointProgram(plan:CoordinatePointPlan,identity:ExecutionIdentity,
  sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>):ts.Program|undefined{
  const receipt=receipts.get(plan)
  if(!receipt||!authorized({...receipt.original,trusted:true},plan.before.identity)
    ||!authorized({...receipt.proposed,trusted:true},identity)
    ||sourceFingerprint(sources)!==receipt.proposed.sourceFingerprint||sdk.size!==receipt.sdk.size||
    [...sdk].some(([file,text])=>receipt.sdk.get(file)!==text))return
  return receipt.program&&programInputsCurrent(receipt.program,sources,sdk)?receipt.program:undefined
}
export function coordinatePointSourceSites(plan:CoordinatePointPlan,identity:ExecutionIdentity,
  sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>):SourceSites|undefined{
  const program=coordinatePointProgram(plan,identity,sources,sdk)
  if(!program||!canvasEntriesFromProgram(program,identity.entry.file).includes(identity.entry.exportName))return
  return analyzeProgramSites(identity,program,true)
}

// A Part instance embeds the source site, which moves when we insert
// before the preview. Validate each instance in its own source coordinates.
function validOwner(invocation:SourceInvocation,root:string){
  let parent='entry'
  for(const [index,frame] of invocation.frames.entries()){
    if(index===0&&(frame.site!==root||frame.ordinal!==0))return false
    const component=frame.definition+':'+frame.site
    if(frame.instance!==parent+'/'+component.length+':'+component+'#'+frame.ordinal)return false
    parent=frame.instance
  }
  return invocation.instance===parent
}

export function verifyCoordinatePointCreation(plan:CoordinatePointPlan,after:SourceSites,actual:CoordinatePointEvidence):SourceOutput|undefined{
  const receipt=receipts.get(plan)
  const {before,edits,accepted,name,x,y}=plan
  if(!receipt||!after.bindings||!authorized({...receipt.original,trusted:true},before.identity)
    ||!authorized({...receipt.proposed,trusted:true},after.identity)
    ||!complete(actual)||actual.geometry.length!==accepted.geometry.length+1
    ||actual.outputs.length!==accepted.outputs.length+1||actual.uses.length!==accepted.uses.length)return
  const root=siteAfterEdits(before,after,edits,receipt.root)
  const calls=after.calls.filter(c=>c.file===receipt.original.entry.file&&c.operation==='point'
    &&c.call.start===receipt.start&&c.call.end===receipt.end)
  if(!root||calls.length!==1)return
  const outputs=new Map(actual.outputs.map(o=>[key(o),o])),geometry=new Map(actual.geometry.map(g=>[key(g),g]))
  const path=JSON.stringify([name]),added=outputs.get(path),point=geometry.get(path)
  if(!added||added.site!==calls[0]!.id||added.projection!=='result'||added.ordinal!==0
    ||added.member!==undefined||added.splitId!==undefined||added.pathKind!==undefined
    ||added.frames.length!==1||!validOwner(added,root)
    ||point?.kind!=='point'||point.point.x!==x||point.point.y!==y)return
  const matches=(old:SourceInvocation,next:SourceInvocation)=>
    validOwner(old,receipt.root)&&validOwner(next,root)
    &&(!next.frames.length||next.frames[0]!.definition===added.frames[0]!.definition)
    &&old.resultKind===next.resultKind&&old.pathKind===next.pathKind&&old.splitId===next.splitId
    &&correspondsEdits(before,after,edits,old,next)
  for(const old of accepted.outputs){
    const next=outputs.get(key(old))
    if(!next||next===added||!matches(old,next))return
  }
  for(const old of accepted.geometry)if(!isDeepStrictEqual(old,geometry.get(key(old))))return
  for(const [i,{target,input,...rest}] of accepted.uses.entries()){
    const {target:next,input:operand,...details}=actual.uses[i]!
    if(!matches(target,next)||!isDeepStrictEqual(rest,details)
      ||(input? !operand||!matches(input,operand):operand!==undefined))return
  }
  return added
}

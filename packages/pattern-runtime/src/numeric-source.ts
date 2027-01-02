import {finiteLiteral,proveFiniteSourceChoice,type FiniteLiteral,type FiniteSourceChoice} from './finite-source-choice.ts'
import ts from 'typescript'
import type {Span} from './source-sites.ts'
import {AUTHOR,createProgram,sdkValue,valueDeclaration,knownNonNumericSdkFunction,isSdkFunctionDeclaration,authorPath} from './source-sites.ts'
import {authoredNumericRange,selectedAuthoredNumericSourceRange} from './expression-step.ts'
import {literalNumericMetadata,numericLiteral,type NumericMetadata} from './numeric-metadata-syntax.ts'
import type {ExecutionIdentity} from './contracts.ts'
import {sourceFingerprint} from './dependencies.ts'

export type NumericSourceSyntaxIndex=Readonly<{ranges:readonly Span[]}>
export type NumericSourceScope=Readonly<{projectId:string;file:string;revision:string;graphGeneration:number}>
export type NumericSourceReceipt=Readonly<{scope:NumericSourceScope;compiledIdentity:ExecutionIdentity;choiceContinuation?:Span;choicesStale?:true}>
export type NumericSourceSelection=
  | Readonly<{kind:'ordinary';range:Span}>
  | Readonly<{kind:'bounded';range:Span;metadata:NumericMetadata}>
  | Readonly<{kind:'refused';range:Span;reason:'unresolved'|'invalid'|'stale'}>
  | FiniteSourceChoice
  | Readonly<{kind:'choiceRefused'|'choicePending'}>
  | Readonly<{kind:'unavailable'}>
type Candidate={range:Span;calls:readonly ts.CallExpression[]}
type Indexed={text:string;file:ts.SourceFile;candidates:readonly Candidate[];choices:readonly {node:ts.Expression;literal:FiniteLiteral}[];hasSyntaxError:boolean}
const indices=new WeakMap<NumericSourceSyntaxIndex,Indexed>()
type ReceiptProof={sources:ReadonlyMap<string,string>;indexed:Indexed;scope:NumericSourceScope;compiledIdentity:ExecutionIdentity;decisions:ReadonlyMap<string,NumericSourceSelection>;choices:ReadonlyMap<string,FiniteSourceChoice>;guarded:readonly Span[]}
const receipts=new WeakMap<NumericSourceReceipt,ReceiptProof>()
const key=(range:Span)=>range.start+':'+range.end
const sameRange=(a:Span,b:Span)=>a.start===b.start&&a.end===b.end
function freezeRange(range:Span){return Object.freeze({...range})}
// A deliberately narrow *negative* syntax proof, not a second value
// resolver. The sealed canonical SDK route supplies these immutable direct
// imports. Any additional identifier use other than a call/member read
// (including every possible shadowing declaration) requires the Program.
function directOrdinaryImports(file:ts.SourceFile){
  type Import={name:ts.Identifier;namespace:boolean;typeOnly:boolean;ordinary:boolean}
  const imports=new Map<string,Import>(),uncertain=new Set<string>()
  const add=(candidate:Import)=>{
    if(imports.has(candidate.name.text))uncertain.add(candidate.name.text)
    else imports.set(candidate.name.text,candidate)
  }
  for(const statement of file.statements){
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier)||
      statement.moduleSpecifier.text!=='@nuinuicad/sdk'||statement.attributes)continue
    const clause=statement.importClause,binding=clause?.namedBindings
    if(!clause||!binding)continue
    if(ts.isNamespaceImport(binding))add({name:binding.name,namespace:true,typeOnly:clause.isTypeOnly,ordinary:false})
    else for(const item of binding.elements)add({name:item.name,namespace:false,typeOnly:clause.isTypeOnly||item.isTypeOnly,
      ordinary:knownNonNumericSdkFunction((item.propertyName??item.name).text)})
  }
  const visit=(node:ts.Node)=>{
    if(ts.isIdentifier(node)){
      const candidate=imports.get(node.text)
      if(candidate&&candidate.name!==node){
        const parent=node.parent
        // Property names and the imported-side spelling introduce no
        // locally shadowing value. All other non-read uses are uncertain.
        const read=ts.isCallExpression(parent)&&parent.expression===node||
          ts.isPropertyAccessExpression(parent)&&(parent.expression===node||parent.name===node)||
          ts.isImportSpecifier(parent)&&parent.propertyName===node
        if(!read)uncertain.add(node.text)
      }
    }
    ts.forEachChild(node,visit)
  }
  if(imports.size)visit(file)
  return (call:ts.CallExpression)=>{
    const callee=call.expression
    if(ts.isIdentifier(callee)){
      const candidate=imports.get(callee.text)
      return !!candidate&&!candidate.namespace&&!uncertain.has(callee.text)&&(candidate.ordinary||candidate.typeOnly)
    }
    if(ts.isPropertyAccessExpression(callee)&&ts.isIdentifier(callee.expression)){
      const candidate=imports.get(callee.expression.text)
      return !!candidate&&candidate.namespace&&!uncertain.has(callee.expression.text)&&
        (candidate.typeOnly||knownNonNumericSdkFunction(callee.name.text))
    }
    return false
  }
}
function index(file:ts.SourceFile):Indexed{
  const candidates:Candidate[]=[],choices:{node:ts.Expression;literal:FiniteLiteral}[]=[]
  let hasSyntaxError=false
  const ordinaryImport=directOrdinaryImports(file)
  const walk=(node:ts.Node,calls:readonly ts.CallExpression[])=>{
    if(node.flags&ts.NodeFlags.ThisNodeHasError)hasSyntaxError=true
    if(ts.isNumericLiteral(node)){
      const range=authoredNumericRange(node,file.text,file)
      if(range)candidates.push({range:freezeRange(range),calls})
    }
    if(ts.isStringLiteral(node)||node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword){
      const literal=finiteLiteral(node);if(literal)choices.push({node:node as ts.Expression,literal})
    }
    // Only first arguments can carry outer metadata. A numeric literal
    // in an options object or a different argument never inherits it.
    ts.forEachChild(node,child=>walk(child,ts.isCallExpression(node)&&node.arguments[0]===child&&!ordinaryImport(node)?[...calls,node]:calls))
  }
  walk(file,[])
  return {text:file.text,file,candidates,choices,hasSyntaxError}
}
export function indexNumericSource(text:string):NumericSourceSyntaxIndex{
  const indexed=index(ts.createSourceFile('pattern.ts',text,ts.ScriptTarget.Latest,true))
  const token=Object.freeze({ranges:Object.freeze(indexed.candidates.map(c=>c.range))})
  indices.set(token,indexed)
  return token
}
export function numericSourceNeedsReceipt(index:NumericSourceSyntaxIndex):boolean{
  const owned=indices.get(index)
  return !!owned&&(owned.choices.some(c=>!ts.isImportDeclaration(c.node.parent)&&!ts.isExportDeclaration(c.node.parent)&&!ts.isLiteralTypeNode(c.node.parent))||owned.candidates.some(candidate=>candidate.calls.length>0))
}
// Resource routing only: an authored value import/re-export of the
// canonical SDK identifies CAD authoring, never bounded edit authority.
export function numericSourceImportsSdk(index:NumericSourceSyntaxIndex):boolean{
  const source=indices.get(index)?.file
  return !!source&&source.statements.some(statement=>{
    if((!ts.isImportDeclaration(statement)&&!ts.isExportDeclaration(statement))||!statement.moduleSpecifier||
      !ts.isStringLiteral(statement.moduleSpecifier)||statement.moduleSpecifier.text!=='@nuinuicad/sdk')return false
    if(ts.isExportDeclaration(statement))return !statement.isTypeOnly&&(!statement.exportClause||!ts.isNamedExports(statement.exportClause)||statement.exportClause.elements.some(e=>!e.isTypeOnly))
    const clause=statement.importClause
    return !clause||!clause.isTypeOnly&&(!!clause.name||!clause.namedBindings||!ts.isNamedImports(clause.namedBindings)||clause.namedBindings.elements.some(e=>!e.isTypeOnly))
  })
}
function metadataSnapshot(metadata:NumericMetadata):NumericMetadata{
  const literal=(value:NumericMetadata['value'])=>Object.freeze({...value,range:freezeRange(value.range)})
  return Object.freeze({...metadata,call:freezeRange(metadata.call),options:freezeRange(metadata.options),value:literal(metadata.value),
    optionLiterals:Object.freeze(Object.fromEntries(Object.entries(metadata.optionLiterals).map(([name,value])=>[name,literal(value)])))})
}
function knownOrdinary(checker:ts.TypeChecker,declaration:ts.Declaration|undefined):boolean{
  if(!declaration)return false
  if(ts.isFunctionDeclaration(declaration)){
    if(isSdkFunctionDeclaration(declaration))return true
    // A user function declaration is mutable in JavaScript. Prove no
    // non-call use of its local binding (including assignment/escape).
    if(!declaration.body||!declaration.name)return false
    const symbol=checker.getSymbolAtLocation(declaration.name)
    if(!symbol)return false
    let safe=true
    const visit=(node:ts.Node)=>{
      if(!safe)return
      if(ts.isIdentifier(node)&&node.text===declaration.name!.text&&node!==declaration.name&&checker.getSymbolAtLocation(node)===symbol&&
        !(ts.isCallExpression(node.parent)&&node.parent.expression===node))safe=false
      if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='eval')safe=false
      ts.forEachChild(node,visit)
    }
    visit(declaration.getSourceFile())
    return safe
  }
  if(ts.isVariableDeclaration(declaration)&&ts.isVariableDeclarationList(declaration.parent)&&
    (declaration.parent.flags&ts.NodeFlags.Const)&&declaration.initializer){
    const init=declaration.initializer
    return ts.isFunctionExpression(init)||ts.isArrowFunction(init)||ts.isCallExpression(init)&&!!sdkValue(checker,init.expression,'definePart')
  }
  return false
}
function directTypeOnly(checker:ts.TypeChecker,expression:ts.Expression):boolean{
  const ids=ts.isPropertyAccessExpression(expression)?[expression.expression,expression.name]:[expression]
  return ids.some(id=>checker.getSymbolAtLocation(id)?.declarations?.some(d=>
    ts.isImportSpecifier(d)&&(d.isTypeOnly||d.parent.parent.isTypeOnly)||
    ts.isNamespaceImport(d)&&d.parent.isTypeOnly||
    ts.isImportClause(d)&&d.isTypeOnly))
}
function classify(checker:ts.TypeChecker,candidate:Candidate,diagnostics:(file:ts.SourceFile)=>readonly ts.DiagnosticWithLocation[]):NumericSourceSelection{
  const range=candidate.range
  let result:NumericSourceSelection={kind:'ordinary',range}
  for(const call of candidate.calls){
    const origins:ts.Expression[]=[]
    const declaration=valueDeclaration(checker,call.expression,new Set(),origin=>origins.push(origin))
    // Both direct type-only syntax and TypeScript's transitive type-only
    // export diagnostics deny a runtime binding, even if an alias has a
    // matching structural type or resolves to the same declaration.
    const typeOnly=origins.some(origin=>directTypeOnly(checker,origin)||diagnostics(origin.getSourceFile()).some(d=>
      (d.code===1361||d.code===1362)&&d.start<origin.end&&d.start+d.length>origin.getStart()))
    if(typeOnly)continue
    if(!sdkValue(checker,call.expression,'numeric')){
      if(!knownOrdinary(checker,declaration))return {kind:'refused',range,reason:'unresolved'}
      continue
    }
    const metadata=literalNumericMetadata(call)
    if(!metadata||!sameRange(metadata.value.range,range))return {kind:'refused',range,reason:'invalid'}
    if(result.kind==='bounded')return {kind:'refused',range,reason:'invalid'}
    result={kind:'bounded',range,metadata:metadataSnapshot(metadata)}
  }
  return result
}
// The graph is the same confined compiler snapshot used for source identity.
// The gateway owns the live graphGeneration/version and must invalidate them
// synchronously on source/dependency/trust changes before consulting a receipt.
export function inspectNumericSourceGraph(identity:ExecutionIdentity,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,scope:NumericSourceScope):NumericSourceReceipt|undefined{
  if(identity.projectId!==scope.projectId||identity.revision!==scope.revision||identity.entry.file!==scope.file||identity.sourceFingerprint!==sourceFingerprint(sources)||identity.dependencies.length!==0||
    !Number.isSafeInteger(scope.graphGeneration)||scope.graphGeneration<0)return
  const program=createProgram(sources,sdk,scope.file),checker=program.getTypeChecker()
  const file=program.getSourceFile(AUTHOR+scope.file)
  if(!file)return
  const indexed=index(file),allDiagnostics=new Map<ts.SourceFile,readonly ts.DiagnosticWithLocation[]>()
  const diagnostics=(current:ts.SourceFile)=>{
    let result=allDiagnostics.get(current)
    if(!result){result=program.getSemanticDiagnostics(current).filter((d):d is ts.DiagnosticWithLocation=>d.start!==undefined&&d.length!==undefined&&!!d.file);allDiagnostics.set(current,result)}
    return result
  }
  const authored=program.getSourceFiles().filter(source=>authorPath(source.fileName)!==undefined)
  if(indexed.hasSyntaxError||authored.some(source=>program.getSyntacticDiagnostics(source).length))return
  // A recovered TypeScript symbol is not unique authority when the
  // compiler reports a duplicate/conflicting local or re-export binding.
  const ambiguous=authored.some(source=>diagnostics(source).some(d=>[2300,2308,2440,2451].includes(d.code)))
  const decisions=new Map(indexed.candidates.filter(c=>c.calls.length).map(candidate=>[key(candidate.range),Object.freeze(ambiguous?{kind:'refused' as const,range:candidate.range,reason:'unresolved' as const}:classify(checker,candidate,diagnostics))]))
  const choices=new Map<string,FiniteSourceChoice>()
  if(!ambiguous)for(const {node,literal} of indexed.choices){const proof=proveFiniteSourceChoice(checker,node,diagnostics);if(proof)choices.set(key(literal.range),proof)}
  return issueReceipt(indexed,scope,identity,decisions,choices,undefined,sources)
}
export function selectNumericSource(index:NumericSourceSyntaxIndex,text:string,selection:Span,scope:NumericSourceScope,receipt?:NumericSourceReceipt):NumericSourceSelection{
  const indexed=indices.get(index)
  if(!indexed||indexed.text!==text||!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)||selection.start<0||selection.end<selection.start||selection.end>text.length)return {kind:'unavailable'}
  const choice=indexed.choices.filter(({literal:{range}})=>range.start<=selection.start&&selection.end<=range.end)
  if(choice.length){
    if(choice.length!==1||indexed.hasSyntaxError)return {kind:'choiceRefused'}
    const literal=choice[0]!.literal,{range,quote}=literal
    const exact=selection.start===selection.end||sameRange(selection,range)||!!quote&&selection.start===range.start+1&&selection.end===range.end-1
    const proof=receipt&&receipts.get(receipt)
    if(!exact)return {kind:'choiceRefused'}
    if(!proof)return {kind:receipt?'choiceRefused':'choicePending'}
    if(proof.indexed.text!==text||proof.scope.projectId!==scope.projectId||proof.scope.file!==scope.file||proof.scope.revision!==scope.revision||proof.scope.graphGeneration!==scope.graphGeneration)return {kind:'choiceRefused'}
    return proof.choices.get(key(range))??{kind:'choiceRefused'}
  }
  const exact=selectedAuthoredNumericSourceRange(index.ranges,selection)
  // Stock in-place Replace can itself select a changed suffix of a
  // multi-digit number. Preserve its native selection semantics only
  // after proving the containing literal is ordinary. A bounded partial
  // selection must never fall through to that unrestricted editor action.
  const partial=!exact&&selection.start<selection.end&&Number.isSafeInteger(selection.start)&&Number.isSafeInteger(selection.end)
    ?index.ranges.filter(range=>range.start<=selection.start&&range.end>=selection.end):[]
  const range=exact??(partial.length===1?partial[0]:undefined)
  if(!range)return {kind:'unavailable'}
  const candidate=indexed.candidates.find(c=>sameRange(c.range,range))
  if(!candidate)return {kind:'unavailable'}
  if(indexed.hasSyntaxError)return {kind:'refused',range,reason:'unresolved'}
  if(!candidate.calls.length)return {kind:'ordinary',range}
  const proof=receipt&&receipts.get(receipt)
  if(!proof)return {kind:'refused',range,reason:'unresolved'}
  if(proof.indexed.text!==text||proof.scope.projectId!==scope.projectId||proof.scope.file!==scope.file||
    proof.scope.revision!==scope.revision||proof.scope.graphGeneration!==scope.graphGeneration)return {kind:'refused',range,reason:'stale'}
  const decision=proof.decisions.get(key(range))
  if(!exact&&decision?.kind==='bounded')return {kind:'refused',range,reason:'invalid'}
  return decision??{kind:'refused',range,reason:'unresolved'}
}

function issueReceipt(indexed:Indexed,scope:NumericSourceScope,compiledIdentity:ExecutionIdentity,decisions:ReadonlyMap<string,NumericSourceSelection>,choices:ReadonlyMap<string,FiniteSourceChoice>=new Map(),choiceContinuation?:Span,sources:ReadonlyMap<string,string>=new Map(),choicesStale=false):NumericSourceReceipt{
  // Refused forms/options cannot be reclassified merely because their
  // numeric value changed. A fresh Program is required in those cases.
  const guarded:Span[]=[]
  for(const candidate of indexed.candidates){
    const decision=decisions.get(key(candidate.range))
    if(decision?.kind==='bounded')guarded.push(decision.metadata.options)
    else if(decision?.kind==='refused')for(const call of candidate.calls)guarded.push({start:call.getStart(indexed.file),end:call.end})
  }
  const exactScope=Object.freeze({...scope})
  const receipt=Object.freeze({scope:exactScope,compiledIdentity,...(choiceContinuation?{choiceContinuation:freezeRange(choiceContinuation)}:{}),...(choicesStale?{choicesStale:true as const}:{})})
  receipts.set(receipt,{sources:new Map(sources),indexed,scope:exactScope,compiledIdentity,decisions,choices,guarded})
  return receipt
}
const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u
type ObservedNumericEdit=Readonly<{range:Span;oldText:string;newText:string}>

// Compare the authored AST excluding exactly one replaceable literal.
// In particular, a leading sign cannot capture a neighboring operator,
// property access, exponent operand or distinct syntactic token.
function exactLiteralRevision(before:Indexed,after:Indexed,range:Span,newRange:Span,finite=false):boolean{
  const delta=newRange.end-range.end
  const shifted=(position:number)=>position<=range.start?position:position>=range.end?position+delta:NaN
  let replaced=0
  function compatible(a:ts.Node,b:ts.Node):boolean{
    if(finite&&a.getStart(before.file)===range.start&&a.end===range.end&&b.getStart(after.file)===newRange.start&&b.end===newRange.end){
      const old=finiteLiteral(a),next=finiteLiteral(b)
      if(old&&next&&old.quote===next.quote&&typeof old.value===typeof next.value){replaced++;return true}
    }
    if(!finite&&(ts.isNumericLiteral(a)||ts.isPrefixUnaryExpression(a))&&(ts.isNumericLiteral(b)||ts.isPrefixUnaryExpression(b))&&
      a.getStart(before.file)===range.start&&a.end===range.end&&b.getStart(after.file)===newRange.start&&b.end===newRange.end){
      const old=numericLiteral(a),next=numericLiteral(b)
      if(old&&next&&sameRange(old.range,range)&&sameRange(next.range,newRange)){replaced++;return true}
    }
    if(a.kind!==b.kind||shifted(a.getStart(before.file))!==b.getStart(after.file)||shifted(a.end)!==b.end)return false
    const left:ts.Node[]=[],right:ts.Node[]=[]
    ts.forEachChild(a,c=>{left.push(c)});ts.forEachChild(b,c=>{right.push(c)})
    return left.length===right.length&&left.every((child,i)=>compatible(child,right[i]!))
  }
  return compatible(before.file,after.file)&&replaced===1
}
export type ObservedNumericLiteralRevision=Readonly<{before:Span;after:Span;oldText:string;newText:string}>
const observedRevisions=new WeakMap<NumericSourceSyntaxIndex,{next:NumericSourceSyntaxIndex;edit:ObservedNumericEdit;result:ObservedNumericLiteralRevision}>()
// Shared proof for exact graph-receipt advancement and a native command's
// same-target continuation. Cache only the same private old/new AST pair
// and identical observed edit, not an inferred or replayed native action.
export function observedNumericLiteralRevision(previous:NumericSourceSyntaxIndex,next:NumericSourceSyntaxIndex,edit:ObservedNumericEdit):ObservedNumericLiteralRevision|undefined{
  const cached=observedRevisions.get(previous)
  if(cached&&cached.next===next&&sameRange(cached.edit.range,edit.range)&&cached.edit.oldText===edit.oldText&&cached.edit.newText===edit.newText)return cached.result
  const old=indices.get(previous),fresh=indices.get(next),{range:changed,oldText:replacedText,newText:insertedText}=edit
  if(!old||!fresh||old.hasSyntaxError||fresh.hasSyntaxError||
    !Number.isSafeInteger(changed.start)||!Number.isSafeInteger(changed.end)||changed.start<0||changed.end<changed.start||
    old.text.slice(changed.start,changed.end)!==replacedText||fresh.text!==old.text.slice(0,changed.start)+insertedText+old.text.slice(changed.end))return
  const touched=old.candidates.filter(candidate=>candidate.range.start<=changed.start&&candidate.range.end>=changed.end)
  if(touched.length!==1)return
  const range=touched[0]!.range,oldText=old.text.slice(range.start,range.end)
  const newText=old.text.slice(range.start,changed.start)+insertedText+old.text.slice(changed.end,range.end)
  if(!decimal.test(oldText)||!decimal.test(newText)||!Number.isFinite(Number(oldText))||!Number.isFinite(Number(newText)))return
  const newRange={start:range.start,end:range.start+newText.length}
  if(!fresh.candidates.some(candidate=>sameRange(candidate.range,newRange))||!exactLiteralRevision(old,fresh,range,newRange))return
  const result=Object.freeze({before:freezeRange(range),after:freezeRange(newRange),oldText,newText})
  observedRevisions.set(previous,{next,edit:{range:{...changed},oldText:replacedText,newText:insertedText},result})
  return result
}
export function advanceNumericSourceReceipt(receipt:NumericSourceReceipt,previous:NumericSourceSyntaxIndex,next:NumericSourceSyntaxIndex,
  current:NumericSourceScope,updated:NumericSourceScope,edit:ObservedNumericEdit):NumericSourceReceipt|undefined{
  const proof=receipts.get(receipt),old=indices.get(previous),fresh=indices.get(next)
  if(!proof||!old||!fresh||old.text!==proof.indexed.text||
    proof.scope.projectId!==current.projectId||proof.scope.file!==current.file||proof.scope.revision!==current.revision||proof.scope.graphGeneration!==current.graphGeneration||
    updated.projectId!==current.projectId||updated.file!==current.file||updated.graphGeneration!==current.graphGeneration||
    !Number.isSafeInteger(Number(current.revision))||String(Number(current.revision)+1)!==updated.revision)return
  const observed=observedNumericLiteralRevision(previous,next,edit)
  if(!observed)return
  const {before:range,after:newRange}=observed
  if(proof.guarded.some(span=>span.start<range.end&&span.end>range.start))return
  const prior=selectNumericSource(previous,old.text,range,current,receipt)
  if(prior.kind!=='ordinary'&&prior.kind!=='bounded')return
  const delta=newRange.end-range.end
  const mapRange=(oldRange:Span)=>sameRange(oldRange,range)?newRange:oldRange.end<=range.start?oldRange:
    oldRange.start>=range.end?{start:oldRange.start+delta,end:oldRange.end+delta}:undefined
  const decisions=new Map<string,NumericSourceSelection>()
  const candidateByRange=new Map(fresh.candidates.map(candidate=>[key(candidate.range),candidate]))
  for(const candidate of proof.indexed.candidates){
    if(!candidate.calls.length)continue
    const decision=proof.decisions.get(key(candidate.range)),mapped=mapRange(candidate.range)
    if(!decision||!mapped)return
    const replacement=candidateByRange.get(key(mapped))
    if(!replacement||replacement.calls.length!==candidate.calls.length)return
    if(decision.kind==='bounded'){
      // Find the same call in the new AST, not a coincidentally equal
      // value. The complete parent structure already matched above.
      const offset=candidate.calls.findIndex(call=>call.getStart(proof.indexed.file)===decision.metadata.call.start&&call.end===decision.metadata.call.end)
      const call=replacement.calls[offset],metadata=call&&literalNumericMetadata(call)
      if(!metadata||!sameRange(metadata.value.range,mapped))return
      decisions.set(key(mapped),Object.freeze({kind:'bounded',range:replacement.range,metadata:metadataSnapshot(metadata)}))
    }else if(decision.kind==='ordinary'||decision.kind==='refused')decisions.set(key(mapped),Object.freeze({...decision,range:replacement.range}))
    else return
  }
  return issueReceipt(fresh,updated,proof.compiledIdentity,decisions,new Map(),undefined,new Map(proof.sources).set(updated.file,fresh.text),proof.indexed.choices.length>0||receipt.choicesStale===true)
}

// Only the same admitted finite token can continue without a new checker.
// All other Source decisions are retired because changing a discriminant
// or inferred generic argument can affect their contextual type.
export function advanceFiniteSourceReceipt(receipt:NumericSourceReceipt,previous:NumericSourceSyntaxIndex,next:NumericSourceSyntaxIndex,
  current:NumericSourceScope,updated:NumericSourceScope,edit:ObservedNumericEdit,choice:FiniteSourceChoice):NumericSourceReceipt|undefined{
  const proof=receipts.get(receipt),old=indices.get(previous),fresh=indices.get(next)
  if(!proof||!old||!fresh||old.text!==proof.indexed.text||old.hasSyntaxError||fresh.hasSyntaxError||
    proof.scope.projectId!==current.projectId||proof.scope.file!==current.file||proof.scope.revision!==current.revision||proof.scope.graphGeneration!==current.graphGeneration||
    updated.projectId!==current.projectId||updated.file!==current.file||updated.graphGeneration!==current.graphGeneration||
    !Number.isSafeInteger(Number(current.revision))||String(Number(current.revision)+1)!==updated.revision||
    !sameRange(edit.range,choice.range)||proof.choices.get(key(choice.range))!==choice||edit.oldText!==choice.literal.text||old.text.slice(edit.range.start,edit.range.end)!==edit.oldText||
    fresh.text!==old.text.slice(0,edit.range.start)+edit.newText+old.text.slice(edit.range.end))return
  const range={start:edit.range.start,end:edit.range.start+edit.newText.length}
  const literal=fresh.choices.find(c=>sameRange(c.literal.range,range))?.literal
  if(!literal||literal.quote!==choice.literal.quote||literal.value===choice.literal.value||!choice.values.includes(literal.value)||!exactLiteralRevision(old,fresh,edit.range,range,true))return
  const continued:FiniteSourceChoice=Object.freeze({kind:'choice',range:freezeRange(range),literal:Object.freeze({...literal,range:freezeRange(range)}),values:choice.values})
  return issueReceipt(fresh,updated,proof.compiledIdentity,new Map(),new Map([[key(range),continued]]),range,new Map(proof.sources).set(updated.file,fresh.text))
}

export function finiteSourceGraphCurrent(receipt:NumericSourceReceipt,identity:ExecutionIdentity,scope:NumericSourceScope):boolean{
  const proof=receipts.get(receipt)
  return !!proof&&proof.scope.projectId===scope.projectId&&proof.scope.file===scope.file&&proof.scope.revision===scope.revision&&proof.scope.graphGeneration===scope.graphGeneration&&identity.projectId===scope.projectId&&identity.entry.file===scope.file&&identity.revision===scope.revision&&!identity.dependencies.length&&identity.sourceFingerprint===sourceFingerprint(proof.sources)
}

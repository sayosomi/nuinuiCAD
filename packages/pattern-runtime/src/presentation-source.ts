import ts from 'typescript'
import {boundedLiteralArrayIndex} from './literal-array-index.ts'

// A source proof addresses a returned *occurrence*, not an object identity.
// The runtime must independently join this path to the actual evaluated Part
// invocation and actual target. No source edit authority is granted here.
export type PresentationTargetProof=Readonly<{
  path:readonly string[]
  owner:Readonly<{start:number;end:number}>
  part:Readonly<{start:number;end:number}>
  kind:'body'|'part'|'group'|'record'
  mode:'inline'|'forwarded'|'statement'
  transformRecord?:true
}>

type ValuePredicate=(expression:ts.Expression)=>boolean
type MemberPredicate=(expression:ts.Expression,indexed?:boolean)=>boolean
type ImmutableTarget=(expression:ts.Expression)=>Exclude<PresentationTargetProof['kind'],'record'>|undefined
const invalidNames=new Set(['__proto__','constructor','prototype','toJSON'])
const propertyName=(name:ts.PropertyName):string|undefined=>{
  const key=ts.isIdentifier(name)||ts.isStringLiteral(name)?name.text:undefined
  return key&&!invalidNames.has(key)?key:undefined
}
function safeRecord(node:ts.ObjectLiteralExpression){
  const names=new Set<string>()
  for(const prop of node.properties){
    if(!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop))return false
    const name=propertyName(prop.name)
    if(name===undefined||names.has(name))return false
    names.add(name)
  }
  return true
}

// Admit only direct named-data slots. A spread, computed property, arbitrary
// function or sibling duplicate cannot manufacture a presentation occurrence.
function resultPath(node:ts.Node,root:ts.Expression,isPresentation:ValuePredicate=()=>false,fieldSpans?:{start:number;end:number}[]):string[]|undefined{
  const path:string[]=[]
  while(node!==root){
    const parent:ts.Node=node.parent
    if(ts.isParenthesizedExpression(parent)&&parent.expression===node){node=parent;continue}
    if(ts.isCallExpression(parent)&&!parent.questionDotToken&&parent.arguments.length===2&&parent.arguments[0]===node&&isPresentation(parent.expression)){node=parent;continue}
    if((ts.isPropertyAssignment(parent)&&parent.initializer===node||ts.isShorthandPropertyAssignment(parent)&&parent.name===node)
      &&ts.isObjectLiteralExpression(parent.parent)&&safeRecord(parent.parent)){
      const key=propertyName(parent.name)
      if(key===undefined)return
      path.unshift(key);fieldSpans?.unshift({start:parent.getStart(),end:parent.end});node=parent.parent;continue
    }
    return
  }
  return path
}

function enclosingPart(call:ts.Node,isPart:ValuePredicate){
  let node:ts.Node=call.parent
  while(!ts.isFunctionLike(node)&&!ts.isSourceFile(node))node=node.parent
  if(!ts.isArrowFunction(node)&&!ts.isFunctionExpression(node))return
  const fn=node
  let arg:ts.Node=node,explicit=false
  if(ts.isPropertyAssignment(arg.parent)&&arg.parent.initializer===arg&&propertyName(arg.parent.name)==='draw'
    &&ts.isObjectLiteralExpression(arg.parent.parent)&&arg.parent.parent.properties.length===1&&safeRecord(arg.parent.parent)){
    explicit=true;arg=arg.parent.parent
  }
  const definition=arg.parent
  if(!ts.isCallExpression(definition)||definition.questionDotToken||definition.arguments.length!==1||definition.arguments[0]!==arg||!isPart(definition.expression))return
  const part=definition.parent
  if(!ts.isVariableDeclaration(part)||part.initializer!==definition||!ts.isIdentifier(part.name)||!ts.isVariableDeclarationList(part.parent)||!(part.parent.flags&ts.NodeFlags.Const))return
  let root:ts.Expression
  if(ts.isBlock(fn.body)){
    const final=fn.body.statements.at(-1)
    if(!final||!ts.isReturnStatement(final)||!final.expression)return
    let returns=0
    const visit=(child:ts.Node)=>{if(ts.isFunctionLike(child))return;if(ts.isReturnStatement(child))returns++;ts.forEachChild(child,visit)}
    visit(fn.body)
    if(returns!==1)return
    root=final.expression
  }else root=fn.body
  return {fn,root,explicit,part:part.name}
}

function localConst(declaration:ts.Declaration|undefined,fn:ts.ArrowFunction|ts.FunctionExpression):declaration is ts.VariableDeclaration{
  return !!declaration&&ts.isVariableDeclaration(declaration)&&ts.isIdentifier(declaration.name)&&!!declaration.initializer
    &&ts.isVariableDeclarationList(declaration.parent)&&!!(declaration.parent.flags&ts.NodeFlags.Const)
    &&ts.isVariableStatement(declaration.parent.parent)&&declaration.parent.parent.parent===fn.body
}

// One immutable binding may forward to one structural path. We intentionally
// hold escaping aliases, arbitrary computed access and writes rather than
// guess a presentation target from the runtime object alone.
function groupMemberUse(node:ts.Expression,isGroup:ValuePredicate){
  let cursor:ts.Node=node
  while(true){
    const parent:ts.Node=cursor.parent
    if(ts.isCallExpression(parent)&&parent.arguments.length===1&&parent.arguments[0]===cursor&&isGroup(parent.expression))return true
    if(ts.isParenthesizedExpression(parent)&&parent.expression===cursor||ts.isArrayLiteralExpression(parent)&&parent.elements.some(e=>e===cursor)&&parent.elements.every(e=>!ts.isSpreadElement(e)&&!ts.isOmittedExpression(e))
      ||ts.isShorthandPropertyAssignment(parent)&&parent.name===cursor
      ||ts.isPropertyAssignment(parent)&&parent.initializer===cursor
      ||ts.isObjectLiteralExpression(parent)&&safeRecord(parent))cursor=parent
    else return false
  }
}

// Reading a genuine immutable geometric/scalar leaf does not forward or
// mutate the containing record itself. Permit non-mutating Group wrappers
// and subsequent geometric references (including an exact Pick edit).
function safeOtherUse(checker:ts.TypeChecker,node:ts.Identifier,fn:ts.ArrowFunction|ts.FunctionExpression,immutableMember:MemberPredicate,isGroup:ValuePredicate,allowIndex=false){
  let member:ts.Expression=node
  while(true){
    const parent:ts.Node=member.parent
    if(ts.isPropertyAccessExpression(parent)&&parent.expression===member&&!parent.questionDotToken||
      allowIndex&&ts.isElementAccessExpression(parent)&&parent.expression===member&&boundedLiteralArrayIndex(checker,parent)!==undefined)member=parent
    else break
  }
  let enclosing:ts.Node=member.parent
  while(!ts.isFunctionLike(enclosing)&&!ts.isSourceFile(enclosing))enclosing=enclosing.parent
  if(enclosing!==fn)return false
  let child:ts.Node=member
  for(let outer=member.parent;outer&&outer!==fn;child=outer,outer=outer.parent){
    if((ts.isForOfStatement(outer)||ts.isForInStatement(outer))&&outer.initializer===child
      ||ts.isBinaryExpression(outer)&&outer.left===child&&outer.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&outer.operatorToken.kind<=ts.SyntaxKind.LastAssignment
      ||ts.isDeleteExpression(outer)||ts.isPrefixUnaryExpression(outer)&&(outer.operator===ts.SyntaxKind.PlusPlusToken||outer.operator===ts.SyntaxKind.MinusMinusToken)||ts.isPostfixUnaryExpression(outer))return false
    if(ts.isStatement(outer))break
  }
  return immutableMember(member,allowIndex)||groupMemberUse(member,isGroup)
}

// A transparent application can return the original record through another
// binding. Certify the ORIGINAL container too; the forwarded result alone
// would not detect mutation or an escape after the application.
function stableRecordTarget(checker:ts.TypeChecker,target:ts.Expression,fn:ts.ArrowFunction|ts.FunctionExpression,root:ts.Expression,
  immutableTarget:ImmutableTarget,immutableMember:MemberPredicate,isGroup:ValuePredicate,isStyle:ValuePredicate,isRecordFactory:ValuePredicate):boolean{
  function literalTree(value:ts.Expression):boolean{
    while(ts.isParenthesizedExpression(value))value=value.expression
    if(!ts.isObjectLiteralExpression(value))return !!immutableTarget(value)||immutableMember(value)
    return safeRecord(value)&&value.properties.every(prop=>ts.isPropertyAssignment(prop)?literalTree(prop.initializer):ts.isShorthandPropertyAssignment(prop)&&literalTree(prop.name))
  }
  if(isRecordFactory(target))return true
  if(ts.isObjectLiteralExpression(target))return literalTree(target)
  if(!ts.isIdentifier(target))return false
  const symbol=checker.getSymbolAtLocation(target),decl=symbol?.valueDeclaration
  if(!symbol||!localConst(decl,fn))return false
  const factory=isRecordFactory(decl.initializer!)
  if(!factory&&(!ts.isObjectLiteralExpression(decl.initializer!)||!literalTree(decl.initializer!)))return false
  const name=decl.name
  let stable=true
  function visit(node:ts.Node){
    if(!stable)return
    if(ts.isIdentifier(node)&&node!==name){
      const parent=node.parent,actual=ts.isShorthandPropertyAssignment(parent)&&parent.name===node?checker.getShorthandAssignmentValueSymbol(parent):checker.getSymbolAtLocation(node)
      if(actual===symbol&&!resultPath(node,root,isStyle)&&!(ts.isCallExpression(parent)&&parent.arguments[0]===node&&isStyle(parent.expression))&&!safeOtherUse(checker,node,fn,immutableMember,isGroup,factory))stable=false
    }
    ts.forEachChild(node,visit)
  }
  visit(fn.body)
  return stable
}

function uniqueReturnPath(checker:ts.TypeChecker,fn:ts.ArrowFunction|ts.FunctionExpression,root:ts.Expression,
  binding:ts.Symbol,decl:ts.VariableDeclaration,isStyle:ValuePredicate,explicit:boolean,immutableMember:MemberPredicate,isGroup:ValuePredicate,allowIndex=false):string[]|undefined{
  let result:string[]|undefined,invalid=false
  function visit(node:ts.Node){
    if(invalid)return
    if(ts.isIdentifier(node)&&node!==decl.name){
      const parent=node.parent
      const symbol=ts.isShorthandPropertyAssignment(parent)&&parent.name===node?checker.getShorthandAssignmentValueSymbol(parent):checker.getSymbolAtLocation(node)
      if(symbol===binding){
        const path=resultPath(node,root,isStyle)
        if(path){
          // Explicit refs are a separate immutable snapshot, not another
          // drawn occurrence. Do not confuse a necessary public reference
          // with an alias in the private drawing root.
          if(!explicit||path[0]!=='refs'){if(result)invalid=true;else result=path}
        }
        else if(!(ts.isCallExpression(parent)&&parent.arguments[0]===node&&isStyle(parent.expression)
          &&ts.isExpressionStatement(parent.parent)&&parent.parent.parent===fn.body)){
          if(!safeOtherUse(checker,node,fn,immutableMember,isGroup,allowIndex))invalid=true
        }
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(fn.body)
  return invalid?undefined:result
}

// Caller verifies the actual imported SDK value and TypeScript signature.
// No text/name match for SDK functions is accepted by this source proof.
export function presentationTargetProof(checker:ts.TypeChecker,call:ts.CallExpression,isPart:ValuePredicate,isStyle:ValuePredicate,immutableMember:MemberPredicate=()=>false,isGroup:ValuePredicate=()=>false,immutableTarget:ImmutableTarget=()=>undefined,isRecordFactory:ValuePredicate=()=>false):PresentationTargetProof|undefined{
  if(call.questionDotToken||call.arguments.length!==2||!isStyle(call.expression))return
  const owner=enclosingPart(call,isPart)
  if(!owner)return
  const {fn,root,explicit}=owner
  let target=call.arguments[0]!
  while(ts.isCallExpression(target)&&!target.questionDotToken&&target.arguments.length===2&&isStyle(target.expression))target=target.arguments[0]!
  const kind=immutableTarget(target)??'record'
  if(kind==='record'&&!stableRecordTarget(checker,target,fn,root,immutableTarget,immutableMember,isGroup,isStyle,isRecordFactory))return
  const targetDeclaration=ts.isIdentifier(target)?checker.getSymbolAtLocation(target)?.valueDeclaration:undefined
  const transformRecord=kind==='record'&&(isRecordFactory(target)||localConst(targetDeclaration,fn)&&isRecordFactory(targetDeclaration.initializer!))
  let path=resultPath(call,root,isStyle),mode:PresentationTargetProof['mode']='inline'
  if(!path){
    const parent=call.parent
    if(ts.isVariableDeclaration(parent)&&parent.initializer===call&&localConst(parent,fn)){
      const binding=checker.getSymbolAtLocation(parent.name)
      if(binding){path=uniqueReturnPath(checker,fn,root,binding,parent,isStyle,explicit,immutableMember,isGroup,transformRecord);mode='forwarded'}
    }else if(ts.isExpressionStatement(parent)&&parent.parent===fn.body&&ts.isIdentifier(call.arguments[0]!)){
      const binding=checker.getSymbolAtLocation(call.arguments[0]!)
      const decl=binding?.valueDeclaration
      if(binding&&localConst(decl,fn)){path=uniqueReturnPath(checker,fn,root,binding,decl,isStyle,explicit,immutableMember,isGroup,transformRecord);mode='statement'}
    }
  }
  if(!path||explicit&&path[0]!=='drawing')return
  return {path:explicit?path.slice(1):path,owner:{start:fn.getStart(),end:fn.getEnd()},part:{start:owner.part.getStart(),end:owner.part.getEnd()},kind,mode,...(transformRecord?{transformRecord:true as const}:{})}
}


// A direct immutable Layer-valued return slot has no geometry body, but
// its actual named publication is as mandatory as a drawable occurrence.
function layerPublicationTarget(node:ts.Expression,isPart:ValuePredicate,isHandle:ValuePredicate,includeFields=false){
  // Cheap structural prefilter: do not rescan a Part for identifiers in
  // calculations, import lists, or local variable declarations.
  let cursor:ts.Node=node
  while(true){
    const parent=cursor.parent
    if(ts.isParenthesizedExpression(parent)&&parent.expression===cursor){cursor=parent;continue}
    if((ts.isPropertyAssignment(parent)&&parent.initializer===cursor||ts.isShorthandPropertyAssignment(parent)&&parent.name===cursor)&&ts.isObjectLiteralExpression(parent.parent)){
      cursor=parent.parent;continue
    }
    if(!(ts.isReturnStatement(parent)&&parent.expression===cursor||ts.isArrowFunction(parent)&&parent.body===cursor))return
    break
  }
  if(!isHandle(node))return
  const owner=enclosingPart(node,isPart)
  if(!owner)return
  const fieldSpans=includeFields?[] as {start:number;end:number}[]:undefined
  const path=resultPath(node,owner.root,undefined,fieldSpans)
  if(!path||!path.length||owner.explicit&&path[0]!=='drawing'&&path[0]!=='refs')return
  const part={start:owner.part.getStart(),end:owner.part.getEnd()}
  return owner.explicit&&path[0]==='refs'?{kind:'refs' as const,part,path:path.slice(1),...(fieldSpans?{fieldSpans}:{})}:
    {kind:'drawing' as const,part,path:owner.explicit?path.slice(1):path}
}
export function layerPublicationPath(node:ts.Expression,isPart:ValuePredicate,isHandle:ValuePredicate){
  const publication=layerPublicationTarget(node,isPart,isHandle)
  if(publication?.kind!=='drawing')return
  return {part:publication.part,path:publication.path}
}
// Private checked metadata only. Not a drawing publication or body path.
export function layerReferencePublicationPath(node:ts.Expression,isPart:ValuePredicate,isHandle:ValuePredicate){
  const publication=layerPublicationTarget(node,isPart,isHandle,true)
  return publication?.kind==='refs'&&publication.path.length&&publication.fieldSpans?
    {kind:publication.kind,part:publication.part,path:publication.path,fieldSpans:publication.fieldSpans}:undefined
}

export type LayerDeclarationProof=Readonly<{name:string;part?:Readonly<{start:number;end:number}>}>
// The declaration name and lexical owner are independently source-certified.
// Actual execution frame and the authentic Layer handle are checked by SDK and
// returned receipt. Initial Canvas visibility is not authored Source state.
export function layerDeclarationProof(call:ts.CallExpression,isPart:ValuePredicate):LayerDeclarationProof|undefined{
  if(call.questionDotToken||call.arguments.length!==1||!ts.isStringLiteral(call.arguments[0]!))return
  const name=call.arguments[0]!.text
  if(!name.trim()||name==='default'||name.length>16384)return
  const declaration=call.parent
  if(!ts.isVariableDeclaration(declaration)||declaration.initializer!==call||!ts.isIdentifier(declaration.name)
    ||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)
    ||!ts.isVariableStatement(declaration.parent.parent))return
  if(ts.isSourceFile(declaration.parent.parent.parent))return {name}
  const owner=enclosingPart(call,isPart)
  if(!owner||!localConst(declaration,owner.fn))return
  return {name,part:{start:owner.part.getStart(),end:owner.part.getEnd()}}
}

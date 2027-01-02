import ts from 'typescript'
import type { FormalLayoutDescriptor,FormalLayoutLeaf,FormalLayoutSelectionProof } from './formal-layout.ts'
import {formalFieldName} from './formal-layout.ts'
import type { Entry, ExecutionIdentity } from './contracts.ts'
import {AUTHOR,authorPath,createProgram,sdkValue,valueDeclaration,referenceType,analyzeProgramSites,type CallSite} from './source-sites.ts'

// A host-designated Part root is an internal compatibility boundary, not
// author-facing formal output syntax. Never infer that designation from a
// Canvas export, a function name, or a structurally compatible value.
export function inspectFormalPartRoot(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,entry:Entry){
  const program=createProgram(sources,sdk,entry.file),checker=program.getTypeChecker()
  const file=program.getSourceFile(AUTHOR+entry.file),module=file&&checker.getSymbolAtLocation(file)
  if(!file||!module)throw Error('Missing formal output root module')
  for(const source of program.getSourceFiles()){
    if(authorPath(source.fileName)===undefined)continue
    if(program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)
      throw Error('Formal output source graph has static errors')
  }
  const symbol=checker.getExportsOfModule(module).find(item=>item.name===entry.exportName)
  const declaration=symbol?.valueDeclaration
  if(!declaration||!ts.isVariableDeclaration(declaration)||declaration.getSourceFile()!==file||
    !ts.isIdentifier(declaration.name)||declaration.name.text!==entry.exportName||
    !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||
    !declaration.initializer||!ts.isCallExpression(declaration.initializer)||declaration.initializer.questionDotToken||
    !sdkValue(checker,declaration.initializer.expression,'definePart'))
    throw Error('Formal output root must be a directly exported explicit Part')
  const options=declaration.initializer.arguments[0]
  if(declaration.initializer.arguments.length!==1||!options||!ts.isObjectLiteralExpression(options)||options.properties.length!==1)
    throw Error('Unsupported formal output root')
  const draw=options.properties[0]!
  if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer)||
    draw.initializer.parameters.length!==0)
    throw Error('Formal output root must be an input-free explicit Part')
  return {program,checker,file,draw:draw.initializer}
}

// Bounded original checked-source proof. Share the local immutable record
// grammar between the existing direct root and one checked saved Part caller.
const invalid=()=>{throw Error('Unproven formal public drawing selection')}
type Leaf={path:readonly string[];call:ts.CallExpression;kind:FormalLayoutLeaf['kind']}
type ParameterPoint=Readonly<{binding:ts.BindingElement;call:ts.CallExpression}>
type VisitBudget={visited:number}
const siteFor=(call:ts.CallExpression)=>{
  const file=call.getSourceFile(),path=authorPath(file.fileName)
  return path===undefined?invalid():path+':'+call.getStart(file)
}
function explicitPartDefinition(checker:ts.TypeChecker,callee:ts.Expression){
  if(!ts.isIdentifier(callee))return
  const declaration=valueDeclaration(checker,callee)
  if(!declaration||!ts.isVariableDeclaration(declaration)||!ts.isIdentifier(declaration.name)||
    !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||
    !ts.isVariableStatement(declaration.parent.parent)||!ts.isSourceFile(declaration.parent.parent.parent)||
    authorPath(declaration.getSourceFile().fileName)===undefined||
    !declaration.initializer||!ts.isCallExpression(declaration.initializer)||declaration.initializer.questionDotToken||
    !sdkValue(checker,declaration.initializer.expression,'definePart')||declaration.initializer.arguments.length!==1)return
  const options=declaration.initializer.arguments[0]!
  if(!ts.isObjectLiteralExpression(options)||options.properties.length!==1)return
  const draw=options.properties[0]!
  if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer))return
  return {declaration,draw:draw.initializer,file:declaration.getSourceFile()}
}
function formalScope(checker:ts.TypeChecker,file:ts.SourceFile,draw:ts.ArrowFunction,budget:VisitBudget,parameter?:ParameterPoint){
  if(!ts.isBlock(draw.body))return invalid()
  const body=draw.body,statements=body.statements,last=statements.at(-1)
  if(!last||!ts.isReturnStatement(last)||!last.expression||
    !statements.slice(0,-1).every(s=>ts.isVariableStatement(s)&&!!(s.declarationList.flags&ts.NodeFlags.Const)))return invalid()
  // Same bounded public-record depth/traversal domain as selective Source
  // field proofs; repeated alias DAGs must not expand without a bound.
  function symbolDeclaration(value:ts.Identifier){
    const symbol=ts.isShorthandPropertyAssignment(value.parent)?checker.getShorthandAssignmentValueSymbol(value.parent):checker.getSymbolAtLocation(value)
    return symbol?.valueDeclaration
  }
  function isParameter(value:ts.Expression):boolean{
    return !!parameter&&ts.isIdentifier(value)&&symbolDeclaration(value)===parameter.binding
  }
  function localInitializer(value:ts.Identifier):ts.Expression|undefined{
    const declaration=symbolDeclaration(value)
    if(!declaration||!ts.isVariableDeclaration(declaration)||!declaration.initializer||
      !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||
      !ts.isVariableStatement(declaration.parent.parent)||declaration.parent.parent.parent!==body||
      declaration.getStart(file)>=value.getStart(file))return
    return declaration.initializer
  }
  function pointsToParameter(value:ts.Expression):boolean{
    const seen=new Set<ts.Expression>()
    while(true){
      if(++budget.visited>4096||seen.has(value))return invalid()
      seen.add(value)
      if(isParameter(value))return true
      if(ts.isParenthesizedExpression(value)){value=value.expression;continue}
      if(!ts.isIdentifier(value))return false
      const initializer=localInitializer(value)
      if(!initializer)return false
      value=initializer
    }
  }
  function unwrap(value:ts.Expression,ancestors:ReadonlySet<ts.Node>=new Set()):ts.Expression{
    const seen=new Set(ancestors)
    while(true){
      if(++budget.visited>4096||seen.has(value))return invalid()
      seen.add(value)
      if(ts.isParenthesizedExpression(value)){value=value.expression;continue}
      if(ts.isIdentifier(value)){
        if(isParameter(value))return value
        const initializer=localInitializer(value)
        if(!initializer)return invalid()
        value=initializer
        continue
      }
      return value
    }
  }
  function fields(value:ts.Expression):Map<string,ts.Expression>{
    if(!ts.isObjectLiteralExpression(value))return invalid()
    const map=new Map<string,ts.Expression>()
    for(const p of value.properties){
      if(!(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p)&&!p.objectAssignmentInitializer)||
        !(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name))||!formalFieldName(p.name.text)||map.has(p.name.text))return invalid()
      map.set(p.name.text,ts.isPropertyAssignment(p)?p.initializer:p.name)
    }
    return map
  }
  const result=fields(unwrap(last.expression)),drawing=result.get('drawing'),refs=result.get('refs')
  if(!drawing||!refs||result.size!==2)return invalid()
  function rejectPresentation(node:ts.Node){
    if(ts.isCallExpression(node)&&['style','inLayer','layer','group'].some(op=>sdkValue(checker,node.expression,op)))invalid()
    ts.forEachChild(node,rejectPresentation)
  }
  rejectPresentation(body)
  const kinds=[['segment','segment'],['arc','arc'],['bezier','bezier'],['polyline','polyline'],['join','joinedPath'],['point','point'],['offset','point']] as const
  function leaf(value:ts.Expression,path:readonly string[],joinDepth=0):Leaf{
    if(parameter&&isParameter(value))return {path,call:parameter.call,kind:'point'}
    if(!ts.isCallExpression(value)||value.questionDotToken)return invalid()
    const operation=kinds.find(([op])=>sdkValue(checker,value.expression,op))
    if(!operation)return invalid()
    if(operation[0]==='join'){
      const first=value.arguments[0]
      if(!first||joinDepth>=16)return invalid()
      let paths=unwrap(first)
      if(ts.isObjectLiteralExpression(paths)){
        const named=fields(paths),arg=named.get('paths')
        if(!arg||value.arguments.length!==1||[...named.keys()].some(k=>k!=='paths'&&k!=='closed'))return invalid()
        paths=unwrap(arg)
      }
      if(!ts.isArrayLiteralExpression(paths)||!paths.elements.length)return invalid()
      for(const item of paths.elements){
        if(ts.isSpreadElement(item))return invalid()
        const operand=leaf(unwrap(item),path,joinDepth+1)
        if(operand.kind==='point')return invalid()
      }
    }
    return {path,call:value,kind:operation[1]}
  }
  function walk(value:ts.Expression,path:readonly string[],ancestry:ReadonlySet<ts.Node>,emit:(value:ts.Expression,path:readonly string[])=>void){
    if(path.length>16)return invalid()
    const resolved=unwrap(value,ancestry)
    if(ancestry.has(resolved))return invalid()
    if(ts.isObjectLiteralExpression(resolved)){
      const seen=new Set(ancestry);seen.add(resolved)
      for(const [key,v] of fields(resolved))walk(v,[...path,key],seen,emit)
    }else emit(resolved,path)
  }
  function flatten(value:ts.Expression,path:readonly string[]):Leaf[]{
    const out:Leaf[]=[]
    walk(value,path,new Set(),(v,p)=>out.push(leaf(v,p)))
    return out
  }
  function selected(path:readonly string[]){
    if(path.length>16)return invalid()
    let value=refs!
    for(const [i,key] of path.entries()){
      const resolved=unwrap(value)
      if(ts.isPropertyAccessExpression(resolved))return {value:resolved,remaining:path.slice(i)}
      const field=fields(resolved).get(key)
      if(!field)return invalid()
      value=field
    }
    return {value:unwrap(value),remaining:[] as readonly string[]}
  }
  return {drawing,unwrap,fields,leaf,walk,flatten,selected,isParameter,localInitializer,pointsToParameter}
}
function selectedLeaves(drawn:readonly Leaf[],published:readonly Leaf[],publicPath:(p:readonly string[])=>readonly string[],
  drawingPath:(p:readonly string[])=>readonly string[],receiverSite?:string):FormalLayoutLeaf[]{
  const drawnCalls=new Set(drawn.map(d=>d.call)),publishedByCall=new Map<ts.CallExpression,Leaf>()
  if(!published.length||published.some(p=>p.kind==='point'||!drawnCalls.has(p.call)))return invalid()
  for(const p of published)if(!publishedByCall.has(p.call))publishedByCall.set(p.call,p)
  const used=new Set<ts.CallExpression>(),leaves:FormalLayoutLeaf[]=[]
  // Same actual authored constructor once, original drawing order.
  for(const d of drawn){
    const p=publishedByCall.get(d.call)
    if(!p||used.has(d.call))continue
    used.add(d.call)
    leaves.push({slot:'shape'+leaves.length,publicPath:publicPath(p.path),drawingPath:drawingPath(d.path),site:siteFor(d.call),kind:d.kind,
      ...(receiverSite?{receiverSite,childPublicPath:p.path}:{})})
  }
  if(!leaves.length)return invalid()
  return leaves
}
function receiverProjection(scope:ReturnType<typeof formalScope>,target:ReturnType<ReturnType<typeof formalScope>['selected']>){
  const path=[...target.remaining]
  let node:ts.Expression=target.value
  while(ts.isPropertyAccessExpression(node)){
    if(node.questionDotToken||!formalFieldName(node.name.text))return invalid()
    path.unshift(node.name.text)
    node=node.expression
  }
  // An actual local named Part receiver, never an opaque call/property chain.
  if(!path.length||!ts.isIdentifier(node))return invalid()
  const call=scope.unwrap(node)
  if(!ts.isCallExpression(call)||call.questionDotToken)return invalid()
  return {call,path}
}

// Selected transitive source uses of the named Point, not the whole child's
// callbacks. Reuse canonical argument role spans from the same checked
// Program. Only direct actual Point operands are admitted in this slice;
// an opaque coordinate expression/forwarded Part input is not guessed.
function selectedCallerUses(scope:ReturnType<typeof formalScope>,roots:readonly ts.CallExpression[],calls:readonly CallSite[],budget:VisitBudget){
  const bySite=new Map(calls.map(call=>[call.id,call])),seen=new Set<ts.Node>(),covered=new Set<ts.Node>()
  const uses:{site:string;role:string}[]=[]
  function visit(node:ts.Node){
    if(covered.has(node)||seen.has(node))return
    if(++budget.visited>4096)return invalid()
    seen.add(node)
    if(ts.isIdentifier(node)){
      if(scope.isParameter(node))return invalid()
      const init=scope.localInitializer(node)
      if(init)visit(init)
      return
    }
    if(ts.isCallExpression(node)){
      const site=bySite.get(siteFor(node)),file=node.getSourceFile()
      // A selected geometry dependency cannot smuggle a second parameterized
      // receiver through this one-actual-receiver proof.
      if(site?.operation==='part')return invalid()
      for(const arg of site?.arguments??[]){
        if(arg.referenceKind!=='point')continue
        let value:ts.Expression|undefined
        function locate(candidate:ts.Node){
          if(candidate.getStart(file)>arg.value.start||candidate.end<arg.value.end)return
          if(ts.isExpression(candidate)&&candidate.getStart(file)===arg.value.start&&candidate.end===arg.value.end)value=candidate
          ts.forEachChild(candidate,locate)
        }
        locate(node)
        if(value&&scope.pointsToParameter(value)){
          uses.push({site:site!.id,role:arg.role})
          covered.add(value)
        }
      }
      for(const arg of node.arguments)visit(arg)
      return
    }
    if(ts.isPropertyAccessExpression(node)){visit(node.expression);return}
    if(ts.isPropertyAssignment(node)){visit(node.initializer);return}
    if(ts.isShorthandPropertyAssignment(node)){visit(node.name);return}
    ts.forEachChild(node,visit)
  }
  for(const call of roots)visit(call)
  return uses
}

export function inspectFormalLayoutSelection(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,entry:Entry,layout:FormalLayoutDescriptor,identity:ExecutionIdentity):FormalLayoutSelectionProof{
  const {program,checker,file,draw}=inspectFormalPartRoot(sources,sdk,entry),budget={visited:0}
  const root=formalScope(checker,file,draw,budget),target=root.selected(layout.selection)
  if(!ts.isPropertyAccessExpression(target.value)){
    if(target.remaining.length)return invalid()
    const leaves=selectedLeaves(root.flatten(root.drawing,[]),root.flatten(target.value,layout.selection),p=>p,p=>p)
    let origin:FormalLayoutLeaf|undefined
    if(layout.origin){
      const selected=root.selected(layout.origin)
      if(selected.remaining.length)return invalid()
      const o=root.leaf(selected.value,layout.origin)
      if(o.kind!=='point')return invalid()
      origin={slot:'origin',publicPath:o.path,site:siteFor(o.call),kind:o.kind}
    }
    return {leaves,...(origin?{origin}:{})}
  }

  // Exactly one explicitly published child box and its own re-exported
  // caller Point. The receiver/call is authored in the saved caller, not
  // constructed from host fixture coordinates or inferred by position.
  if(!layout.origin)return invalid()
  const selected=receiverProjection(root,target),originTarget=receiverProjection(root,root.selected(layout.origin))
  if(selected.call!==originTarget.call)return invalid()
  const definition=explicitPartDefinition(checker,selected.call.expression)
  if(!definition||definition.draw.parameters.length!==1||selected.call.arguments.length!==1)return invalid()
  const param=definition.draw.parameters[0]!
  if(param.initializer||param.dotDotDotToken||param.questionToken||!ts.isObjectBindingPattern(param.name)||param.name.elements.length!==1)return invalid()
  const binding=param.name.elements[0]!,inputName=binding.propertyName??binding.name
  if(binding.initializer||binding.dotDotDotToken||!ts.isIdentifier(binding.name)||!(ts.isIdentifier(inputName)||ts.isStringLiteral(inputName))||
    !formalFieldName(inputName.text)||referenceType(checker,checker.getTypeAtLocation(binding.name))!=='point')return invalid()
  const input=selected.call.arguments[0]!
  if(!ts.isObjectLiteralExpression(input)||input.properties.length!==1)return invalid()
  const inputValue=root.fields(input).get(inputName.text)
  if(!inputValue||!ts.isIdentifier(inputValue))return invalid()
  const callerPoint=root.leaf(root.unwrap(inputValue),[])
  if(callerPoint.kind!=='point')return invalid()
  const rootDrawingPaths:(readonly string[])[]=[]
  root.walk(root.drawing,[],new Set(),(value,path)=>{
    if(value===selected.call){rootDrawingPaths.push(path);return}
    // Other statically defined Part receivers in drawing are not selected.
    // The ordinary checked demand compiler still proves their source without
    // invoking them. Never traverse an unselected Part's private drawing.
    if(ts.isCallExpression(value)&&!value.questionDotToken&&explicitPartDefinition(checker,value.expression))return
    root.leaf(value,path)
  })
  if(rootDrawingPaths.length!==1)return invalid()
  const child=formalScope(checker,definition.file,definition.draw,budget,{binding,call:callerPoint.call})
  const childSelected=child.selected(selected.path),childOrigin=child.selected(originTarget.path)
  if(childSelected.remaining.length||childOrigin.remaining.length||!child.isParameter(childOrigin.value))return invalid()
  const receiverSite=siteFor(selected.call),drawn=child.flatten(child.drawing,[])
  const leaves=selectedLeaves(drawn,child.flatten(childSelected.value,selected.path),
    p=>[...layout.selection,...p.slice(selected.path.length)],p=>[...rootDrawingPaths[0]!,...p],receiverSite)
  const leafSites=new Set(leaves.map(leaf=>leaf.site))
  const requiredPointUses=selectedCallerUses(child,drawn.filter(leaf=>leafSites.has(siteFor(leaf.call))).map(leaf=>leaf.call),
    analyzeProgramSites(identity,program,true).calls,budget)
  const defPath=authorPath(definition.file.fileName)
  if(defPath===undefined)return invalid()
  return {leaves,origin:{slot:'origin',publicPath:layout.origin,childPublicPath:originTarget.path,site:siteFor(callerPoint.call),kind:'point'},
    receiver:{site:receiverSite,definition:{file:defPath,range:{start:definition.declaration.name.getStart(definition.file),end:definition.declaration.name.end}},
      inputSlot:entry.file+':'+input.properties[0]!.getStart(file)+'-'+input.properties[0]!.end,inputMember:inputName.text,
      callerPointSite:siteFor(callerPoint.call),publicOriginPath:originTarget.path,requiredPointUses}}
}

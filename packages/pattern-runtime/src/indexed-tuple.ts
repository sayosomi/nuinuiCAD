import ts from 'typescript'

function local(node:ts.Node|undefined,block:ts.Block,before:number){
  if(node&&ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer
    &&ts.isVariableDeclarationList(node.parent)&&(node.parent.flags&ts.NodeFlags.Const)
    &&ts.isVariableStatement(node.parent.parent)&&node.parent.parent.parent===block&&node.end<=before)return node
}

// A declaration position identifies a resolved symbol within this one block.
// Keep operator order and grouping even when the resulting numbers coincide.
function indexExpression(node:ts.Expression,checker:ts.TypeChecker,block:ts.Block,depth=0):{value:number;key:string}|undefined{
  if(depth>32)return
  if(ts.isParenthesizedExpression(node))return indexExpression(node.expression,checker,block,depth+1)
  if(ts.isIdentifier(node)){
    const declaration=local(checker.getSymbolAtLocation(node)?.valueDeclaration,block,node.getStart())
    if(!declaration)return
    const value=integer(declaration.initializer!)
    if(value!==undefined)return {value,key:'@'+declaration.name.getStart()}
    return
  }
  if(ts.isBinaryExpression(node)){
    const op=node.operatorToken.kind
    if(op!==ts.SyntaxKind.PlusToken&&op!==ts.SyntaxKind.MinusToken)return
    const left=indexExpression(node.left,checker,block,depth+1),right=indexExpression(node.right,checker,block,depth+1)
    if(!left||!right)return
    const value=op===ts.SyntaxKind.PlusToken?left.value+right.value:left.value-right.value
    if(Number.isSafeInteger(value))return {value,key:'('+left.key+node.operatorToken.getText()+right.key+')'}
    return
  }
  const value=integer(node)
  if(value!==undefined){
    const key=ts.isPrefixUnaryExpression(node)?ts.tokenToString(node.operator)+node.operand.getText():node.getText()
    return {value,key}
  }
}

function integer(node:ts.Expression){
  while(ts.isParenthesizedExpression(node))node=node.expression
  let sign=1
  if(ts.isPrefixUnaryExpression(node)){
    if(node.operator===ts.SyntaxKind.MinusToken)sign=-1
    else if(node.operator!==ts.SyntaxKind.PlusToken)return
    node=node.operand
  }
  if(ts.isNumericLiteral(node)&&Number.isSafeInteger(Number(node.text)))return sign*Number(node.text)
}

export function indexedTuple(checker:ts.TypeChecker,call:ts.CallExpression,accesses:ts.ElementAccessExpression[],
  isPoint:(call:ts.CallExpression)=>boolean){
  if(!ts.isVariableDeclaration(call.parent)&&!ts.isPropertyAssignment(call.parent))return
  const block=call.parent.parent.parent.parent
  if(!ts.isBlock(block))return
  const statement=block.statements.at(-1)
  if(!statement||!ts.isReturnStatement(statement)||!statement.expression||!ts.isObjectLiteralExpression(statement.expression))return
  const target=local(call.parent,block,statement.getStart())
  const first=accesses[0]!
  const symbol=checker.getSymbolAtLocation(first.expression)
  const tuple=local(symbol?.valueDeclaration,block,call.getStart())
  const init=tuple?.initializer
  if(!tuple||!init)return
  const array=ts.isAsExpression(init)&&init.type.getText()==='const'?init.expression:init
  const type=checker.getTypeAtLocation(tuple.name)
  if(!ts.isArrayLiteralExpression(array)||!checker.isTupleType(type))return
  if(tuple.type?(!ts.isTypeOperatorNode(tuple.type)||tuple.type.operator!==ts.SyntaxKind.ReadonlyKeyword
    ||!ts.isTupleTypeNode(tuple.type.type)):array===init)return
  const index=indexExpression(first.argumentExpression,checker,block)
  if(!index||index.value<0||index.value>=array.elements.length)return
  const allowed=new Set<ts.Node>([tuple.name])
  for(const access of accesses){
    if(checker.getSymbolAtLocation(access.expression)!==symbol||indexExpression(access.argumentExpression,checker,block)?.key!==index.key)return
    allowed.add(access.expression)
  }
  let property:string|undefined,targetName:string|undefined
  for(const p of statement.expression.properties){
    if(!(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p))||!ts.isIdentifier(p.name))return
    const value=ts.isPropertyAssignment(p)?p.initializer:p.name
    const binding=ts.isShorthandPropertyAssignment(p)?checker.getShorthandAssignmentValueSymbol(p):checker.getSymbolAtLocation(value)
    if(ts.isIdentifier(value)&&binding===symbol){
      if(property)return
      property=p.name.text
      allowed.add(value)
    }
    if(target?target.initializer===call&&ts.isIdentifier(value)&&binding?.valueDeclaration===target:value===call){
      if(targetName)return
      targetName=p.name.text
    }
  }
  if(!property||!targetName)return
  // A const assertion does not freeze a JS array. Refuse all other uses,
  // including escapes through shorthand properties, closures or casts.
  function escapes(node:ts.Node):boolean{
    return ts.isIdentifier(node)&&!allowed.has(node)
      &&(ts.isShorthandPropertyAssignment(node.parent)?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node))===symbol
      ||!!ts.forEachChild(node,escapes)
  }
  if(escapes(block))return
  const producers:ts.VariableDeclaration[]=[]
  for(const element of array.elements){
    if(!ts.isIdentifier(element))return
    const producer=local(checker.getSymbolAtLocation(element)?.valueDeclaration,block,tuple.getStart())
    const point=producer?.initializer
    if(!producer||!point||!ts.isCallExpression(point)||!isPoint(point))return
    producers.push(producer)
  }
  if(new Set(producers).size!==producers.length)return
  return {block,declaration:tuple,property,target:targetName,targetDeclaration:target,index:index.value,key:index.key,producers}
}

// noUncheckedIndexedAccess widens even a bounded tuple sum to Point |
// undefined. Retain instrumentation only for the exact diagnostic spans of
// proven tuple reads. No other argument or diagnostic is exempted.
export function boundedTupleReads(checker:ts.TypeChecker,call:ts.CallExpression,operation:string,errors:readonly ts.Diagnostic[],
  isPoint:(call:ts.CallExpression)=>boolean){
  if(!errors.length||!['point','offset','polar'].includes(operation))return false
  const accesses:ts.ElementAccessExpression[]=[]
  if(operation==='point'){
    for(const [i,arg] of call.arguments.entries()){
      if(ts.isBinaryExpression(arg)&&arg.operatorToken.kind!==ts.SyntaxKind.PlusToken&&arg.operatorToken.kind!==ts.SyntaxKind.MinusToken)return false
      const axis=ts.isBinaryExpression(arg)?arg.left:arg
      if(!ts.isPropertyAccessExpression(axis)||axis.questionDotToken||axis.name.text!==['x','y'][i]
        ||!ts.isElementAccessExpression(axis.expression))return false
      accesses.push(axis.expression)
    }
    if(accesses.length!==2)return false
  }else{
    const from=call.arguments[0]
    if(!from||!ts.isElementAccessExpression(from))return false
    accesses.push(from)
  }
  if(accesses.some(a=>a.questionDotToken||!ts.isIdentifier(a.expression))
    ||!errors.every(d=>d.code===(operation==='point'?2532:2345)
      &&accesses.some(a=>a.getStart()===d.start&&a.end===d.start+d.length!)))return false
  const tuple=indexedTuple(checker,call,accesses,isPoint)
  if(!tuple)return false
  const type=checker.getTypeAtLocation(tuple.producers[tuple.index]!.initializer!)
  return accesses.every(a=>{
    const actual=checker.getTypeAtLocation(a)
    return actual.isUnion()&&actual.types.length===2&&actual.types.includes(type)
      &&actual.types.some(t=>t.flags&ts.TypeFlags.Undefined)
  })
}

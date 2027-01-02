import ts from 'typescript'

export const arrayLimit=256
export function checkedArrayReceiver(checker:ts.TypeChecker,node:ts.Expression):boolean{
  const type=checker.getTypeAtLocation(node)
  return checker.isArrayType(type)||checker.isTupleType(type)
}
// A count is a structural read of a real lazy array, not a geometry field.
// This proof is used only inside the closed selective grammar, whose
// complete AST admission independently forbids mutation/escape.
export function literalArrayLength(checker:ts.TypeChecker,node:ts.PropertyAccessExpression):{literal:ts.ArrayLiteralExpression;reads:readonly ts.Expression[]}|undefined{
  if(node.questionDotToken||node.name.text!=='length'||!checkedArrayReceiver(checker,node.expression))return
  const scope=(value:ts.Node)=>{while(!ts.isFunctionLike(value)&&!ts.isSourceFile(value))value=value.parent;return value}
  const owner=scope(node),file=node.getSourceFile(),seen=new Set<ts.Node>()
  let receiver:ts.Expression=node.expression
  const reads:ts.Expression[]=[]
  for(let depth=0;depth<32;depth++){
    if(seen.has(receiver)||scope(receiver)!==owner||receiver.getSourceFile()!==file)return
    seen.add(receiver)
    if(ts.isParenthesizedExpression(receiver)){receiver=receiver.expression;continue}
    if(ts.isArrayLiteralExpression(receiver))return receiver.elements.length<=arrayLimit&&!receiver.elements.some(element=>ts.isOmittedExpression(element)||ts.isSpreadElement(element))?{literal:receiver,reads}:undefined
    if(!ts.isIdentifier(receiver)||!checkedArrayReceiver(checker,receiver))return
    const symbol=checker.getSymbolAtLocation(receiver),declaration=symbol?.declarations?.length===1?symbol.valueDeclaration:undefined
    if(!declaration||!ts.isVariableDeclaration(declaration)||!declaration.initializer||
      !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||declaration.end>=receiver.getStart(file))return
    receiver=declaration.initializer
    reads.push(receiver)
  }
}

// Shared read-only grammar: numeric spelling is normalized by TypeScript,
// not parsed from source text; actual runtime container bounds are separate.
export function boundedLiteralArrayIndex(checker:ts.TypeChecker,node:ts.ElementAccessExpression):number|undefined{
  const index=node.argumentExpression
  if(node.questionDotToken||!ts.isNumericLiteral(index)||!checkedArrayReceiver(checker,node.expression))return
  const value=Number(index.text)
  return Number.isSafeInteger(value)&&value>=0&&value<arrayLimit?value:undefined
}

import ts from 'typescript'

export const arrayLimit=256
// Shared read-only grammar: numeric spelling is normalized by TypeScript,
// not parsed from source text; actual runtime container bounds are separate.
export function boundedLiteralArrayIndex(checker:ts.TypeChecker,node:ts.ElementAccessExpression):number|undefined{
  const type=checker.getTypeAtLocation(node.expression),index=node.argumentExpression
  if(node.questionDotToken||!ts.isNumericLiteral(index)||!checker.isArrayType(type)&&!checker.isTupleType(type))return
  const value=Number(index.text)
  return Number.isSafeInteger(value)&&value>=0&&value<arrayLimit?value:undefined
}

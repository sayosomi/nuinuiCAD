import ts from 'typescript'
import type {Span} from './source-sites.ts'

export type NumericOptionName='step'|'min'|'max'
export type NumericLiteral=Readonly<{range:Span;text:string;value:number}>
export type NumericMetadata=Readonly<{
  call:Span;value:NumericLiteral;options:Span;
  optionLiterals:Readonly<Partial<Record<NumericOptionName,NumericLiteral>>>;
  step:number;min?:number;max?:number
}>
const span=(node:ts.Node):Span=>({start:node.getStart(),end:node.end})
function unparen(expression:ts.Expression):ts.Expression{
  while(ts.isParenthesizedExpression(expression))expression=expression.expression
  return expression
}
// The outer parentheses/comments remain untouched. A signed token with
// intervening trivia is not one replaceable numeric literal.
export function numericLiteral(expression:ts.Expression):NumericLiteral|undefined{
  const node=unparen(expression),text=node.getText()
  const operand=ts.isPrefixUnaryExpression(node)?node.operand:node
  if(!ts.isNumericLiteral(operand)||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text))return
  const value=Number(text)
  if(!Number.isFinite(value))return
  return {range:span(node),text,value}
}
export function literalNumericMetadata(call:ts.CallExpression):NumericMetadata|undefined{
  if(call.questionDotToken||call.typeArguments?.length||call.arguments.length!==2)return
  const value=numericLiteral(call.arguments[0]!),options=unparen(call.arguments[1]!)
  if(!value||!ts.isObjectLiteralExpression(options)||!options.properties.length)return
  const optionLiterals:Partial<Record<NumericOptionName,NumericLiteral>>={}
  for(const property of options.properties){
    if(!ts.isPropertyAssignment(property)||!ts.isIdentifier(property.name)&&!ts.isStringLiteral(property.name))return
    const key=property.name.text
    if(key!=='step'&&key!=='min'&&key!=='max'||optionLiterals[key])return
    const literal=numericLiteral(property.initializer)
    if(!literal)return
    optionLiterals[key]=literal
  }
  const step=optionLiterals.step?.value??1,min=optionLiterals.min?.value,max=optionLiterals.max?.value
  if(step<=0||min!==undefined&&max!==undefined&&min>max)return
  return {call:span(call),value,options:span(options),optionLiterals,step,...(min===undefined?{}:{min}),...(max===undefined?{}:{max})}
}

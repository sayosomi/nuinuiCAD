import ts from 'typescript'
import type { SourceOccurrence } from '@nuinuicad/sdk/development'
import type { ArgumentSite, CallSite, SourceSites, Span } from './source-sites.ts'
import type { DragLiteral } from './drag-target.ts'

export type ExpressionStep = Readonly<{
  identity:SourceSites['identity']; site:string; file:string; fileHash:string; call:Span; argument:Span
  operation:'point'|'offset'; literal:DragLiteral
}>

// Parse only the compiler-owned argument. Never evaluate arithmetic here.
// The innermost unary sign belongs to its numeric token, unlike binary minus.
export function expressionStep(identity:SourceSites['identity'],call:CallSite,arg:ArgumentSite,text:string,selection:Span):ExpressionStep|undefined{
  const {operation}=call
  if((operation!=='point'&&operation!=='offset')||arg.kind!=='expression'||arg.shorthand||arg.type!=='number')return
  const raw=text.slice(arg.value.start,arg.value.end)
  const file=ts.createSourceFile('operand.ts','('+raw+')',ts.ScriptTarget.Latest,true)
  const statement=file.statements[0]
  if(!statement||file.statements.length!==1||!ts.isExpressionStatement(statement)||!ts.isParenthesizedExpression(statement.expression))return
  const matches:DragLiteral[]=[]
  function visit(node:ts.Expression):boolean{
    if(ts.isParenthesizedExpression(node))return visit(node.expression)
    if(ts.isBinaryExpression(node))return [ts.SyntaxKind.PlusToken,ts.SyntaxKind.MinusToken,ts.SyntaxKind.AsteriskToken,ts.SyntaxKind.SlashToken].includes(node.operatorToken.kind)
      &&visit(node.left)&&visit(node.right)
    let token=node,sign=1
    if(ts.isPrefixUnaryExpression(node)){
      if(node.operator!==ts.SyntaxKind.MinusToken&&node.operator!==ts.SyntaxKind.PlusToken)return false
      if(!ts.isNumericLiteral(node.operand))return visit(node.operand)
      token=node.operand
      if(node.operator===ts.SyntaxKind.MinusToken)sign=-1
    }
    if(!ts.isNumericLiteral(token))return false
    const value=sign*Number(token.text)
    if(!Number.isFinite(value))return false
    const start=arg.value.start+node.getStart(file)-1,end=arg.value.start+node.end-1
    if(selection.start===selection.end?start<=selection.start&&selection.start<=end:start===selection.start&&end===selection.end){
      const spelling=text.slice(start,end)
      if(/\/\/|\/\*/u.test(spelling))return false
      matches.push({range:{start,end},value,text:spelling,sourceRole:arg.role as DragLiteral['sourceRole'],role:arg.role==='x'||arg.role==='dx'?'dx':'dy'})
    }
    return true
  }
  if(!visit(statement.expression.expression)||matches.length!==1)return
  return {identity,site:call.id,file:call.file,fileHash:call.fileHash,call:call.call,operation,argument:arg.value,literal:matches[0]!}
}

// Instance strings include source offsets, so check each snapshot against
// its own frame chain before comparing the mapped sites across the edit.
export function uniqueStepOccurrence(output:SourceOccurrence){
  let parent='entry'
  for(const frame of output.frames){
    const component=frame.definition+':'+frame.site
    if(frame.ordinal!==0||frame.instance!==parent+'/'+component.length+':'+component+'#0')return false
    parent=frame.instance
  }
  return output.frames.length>0&&output.instance===parent&&output.ordinal===0&&output.projection==='result'
    &&output.member===undefined&&output.splitId===undefined&&output.pathKind===undefined&&output.resultKind===undefined
}

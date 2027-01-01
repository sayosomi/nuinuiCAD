import ts from 'typescript'
import type { SourceOccurrence } from '@nuinuicad/sdk/development'
import type { ArgumentSite, CallSite, SourceSites, Span } from './source-sites.ts'
import type { BezierLiteral, DragLiteral, PolarLiteral, StationLiteral } from './drag-target.ts'

export type ExpressionStep = Readonly<{
  identity:SourceSites['identity']; site:string; file:string; fileHash:string; call:Span; argument:Span; fixed?:Span
  handle?:'startLength'|'endLength'; operands?:readonly Span[]
  operation:'tangentOffset'|'bezier'|'point'|'offset'|'polar'|'onLine'|'between'; literal:BezierLiteral|DragLiteral|PolarLiteral|StationLiteral
}>

type Leaf=Pick<DragLiteral,'range'|'text'|'value'>

// Parse compiler-owned numeric operands only. The innermost unary sign
// belongs to its token, unlike binary minus. Arithmetic runs in the Worker.
function literalArithmetic(arg:ArgumentSite,text:string,selection?:Span){
  if(arg.shorthand||arg.type!=='number'||arg.kind!=='expression'&&arg.kind!=='literal')return
  const raw=text.slice(arg.value.start,arg.value.end)
  const file=ts.createSourceFile('operand.ts','('+raw+')',ts.ScriptTarget.Latest,true)
  const statement=file.statements[0]
  if(!statement||file.statements.length!==1||!ts.isExpressionStatement(statement)||!ts.isParenthesizedExpression(statement.expression))return
  const matches:Leaf[]=[]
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
    if(selection&&(selection.start===selection.end?start<=selection.start&&selection.start<=end:start===selection.start&&end===selection.end)){
      const spelling=text.slice(start,end)
      if(/\/\/|\/\*/u.test(spelling))return false
      matches.push({range:{start,end},value,text:spelling})
    }
    return true
  }
  return visit(statement.expression.expression)?matches:undefined
}

export function expressionStep(identity:SourceSites['identity'],call:CallSite,arg:ArgumentSite,text:string,selection:Span):ExpressionStep|undefined{
  if(arg.kind!=='expression')return
  const {operation}=call,sourceRole=arg.role
  const matches=literalArithmetic(arg,text,selection)
  if(matches?.length!==1)return
  const leaf=matches[0]!,common={identity,site:call.id,file:call.file,fileHash:call.fileHash,call:call.call,argument:arg.value}
  if(operation==='bezier'){
    const roles=['startAngle','startLength','endAngle','endLength']
    const args=new Map(call.arguments.map(a=>[a.role,a]))
    if(!roles.includes(sourceRole)||call.arguments.length!==6||args.size!==6||!args.has('start')||!args.has('end'))return
    const operands=roles.map(role=>args.get(role))
    if(!operands.every(a=>a&&literalArithmetic(a,text)))return
    const handle=sourceRole.startsWith('start')?'startLength':'endLength'
    return {...common,operation,handle,operands:operands.map(a=>a!.value),
      literal:{...leaf,sourceRole,role:sourceRole===handle?'length':'angle'}}
  }
  if(operation==='tangentOffset'&&(call.arguments.length!==4||!['line','base','angle','distance'].every(role=>call.arguments.some(a=>a.role===role))))return
  if((operation==='polar'||operation==='tangentOffset')&&(sourceRole==='angle'||sourceRole==='distance')){
    const fixed=call.arguments.filter(a=>a.role===(sourceRole==='angle'?'distance':'angle'))
    if(fixed.length!==1||!literalArithmetic(fixed[0]!,text))return
    return {...common,operation,literal:{...leaf,sourceRole,role:sourceRole},fixed:fixed[0]!.value}
  }
  if((operation==='between'||operation==='onLine')&&(sourceRole==='distance'||sourceRole==='ratio'))
    return {...common,operation,literal:{...leaf,sourceRole,role:'station'}}
  if(operation==='point'&&(sourceRole==='x'||sourceRole==='y')||operation==='offset'&&(sourceRole==='dx'||sourceRole==='dy'))
    return {...common,operation,literal:{...leaf,sourceRole,role:sourceRole==='x'||sourceRole==='dx'?'dx':'dy'}}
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

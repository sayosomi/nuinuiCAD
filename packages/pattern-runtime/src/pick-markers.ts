import ts from 'typescript'
import type { BindingSite, CallSite, Span } from './source-sites.ts'

export type PendingPick = Readonly<{
  file:string
  range:Span
  site?:string
  omitMember?:true
  operands:readonly {role:string;binding:string;value:Span}[]
}>

// Only marker calls on the actual SDK export are holes. A local object
// with the same spelling (or even the same structural type) is ordinary TS.
export function markerKind(expression:ts.Expression,resolve:(e:ts.Expression)=>ts.Declaration|undefined){
  if(!ts.isCallExpression(expression)||expression.questionDotToken||expression.arguments.length||
    expression.typeArguments||!ts.isPropertyAccessExpression(expression.expression)||expression.expression.questionDotToken)return
  const {name,expression:receiver}=expression.expression
  if(name.text!=='point'&&name.text!=='path')return
  const decl=resolve(receiver)
  if(decl&&decl.getSourceFile().fileName==='/sdk/geometry.ts'&&ts.isVariableDeclaration(decl)
    &&ts.isIdentifier(decl.name)&&decl.name.text==='pick')return name.text
}

const range=(n:ts.Node)=>({start:n.getStart(),end:n.end})
const inside=(outer:Span,inner:Span)=>outer.start<=inner.start&&outer.end>=inner.end
const unsupported=(file:string,n:ts.Node):never=>{
  throw Error(file+':'+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1)+
    ' — Pick markers require an independent const construction in a part with explicit returned members.')
}

// This is a projection of the checked author program for Canvas only. It
// never constructs a dummy Point/Path. Unavailable values cannot escape to
// conditions, callbacks, opaque calls, mutations or a public drawing.
export function pendingPickProjection(
  checker:ts.TypeChecker,source:ts.SourceFile,file:string,calls:readonly CallSite[],
  isPart:(e:ts.Expression)=>boolean,bindings:BindingSite[]
): PendingPick[] {
  const targets=calls.filter(c=>c.arguments.some(a=>a.marker))
  if(!targets.length)return []
  const knownBindings=new Set(bindings.filter(b=>b.file===file).map(b=>b.name.start))
  const byStart=new Map(calls.map(c=>[c.call.start,c]))
  const result:PendingPick[]=[]
  const roots=new Map<ts.Block,Set<ts.VariableDeclaration>>()
  function partBody(block:ts.Block){
    const fn=block.parent
    if(!ts.isArrowFunction(fn)&&!ts.isFunctionExpression(fn))return false
    const p=fn.parent
    const call=ts.isPropertyAssignment(p)&&p.name.getText()==='draw'?p.parent.parent:p
    return ts.isCallExpression(call)&&isPart(call.expression)
  }
  function collect(node:ts.Node){
    if(ts.isVariableDeclaration(node)&&node.initializer&&ts.isIdentifier(node.name)
      &&ts.isVariableDeclarationList(node.parent)&&node.parent.flags&ts.NodeFlags.Const
      &&ts.isVariableStatement(node.parent.parent)&&ts.isBlock(node.parent.parent.parent)
      &&partBody(node.parent.parent.parent)){
      const body=node.parent.parent.parent
      const group=roots.get(body)??new Set()
      group.add(node);roots.set(body,group)
    }
    ts.forEachChild(node,collect)
  }
  collect(source)
  const symbol=(id:ts.Identifier)=>ts.isShorthandPropertyAssignment(id.parent)
    ?checker.getShorthandAssignmentValueSymbol(id.parent):checker.getSymbolAtLocation(id)
  const markerStarts=new Set(targets.flatMap(t=>t.arguments.filter(a=>a.marker).map(a=>a.value.start)))
  for(const [body,declarations] of roots){
    const blocked=new Set<ts.Symbol>()
    const heldNames=new Set<number>()
    const removed=new Set<ts.Node>()
    const depends=(node:ts.Node):boolean=>ts.isIdentifier(node)&&blocked.has(symbol(node)!)
      ||!!ts.forEachChild(node,depends)
    for(const d of declarations){
      const init=d.initializer!,span=range(init)
      const direct=byStart.get(span.start)
      const target=direct?.call.end===span.end?direct:undefined
      if(!target?.arguments.some(a=>a.marker)&&!depends(init))continue
      const check=(node:ts.Node)=>{
        if(ts.isCallExpression(node)){
          if(markerStarts.has(node.getStart()))return
          const call=byStart.get(node.getStart())
          if(!call||call.operation==='part'||call.operation==='style')unsupported(file,node)
        }else if(ts.isFunctionLike(node)||ts.isNewExpression(node)||ts.isSpreadElement(node)||ts.isSpreadAssignment(node)||
          ts.isAwaitExpression(node)||ts.isTaggedTemplateExpression(node)||ts.isDeleteExpression(node)||
          ts.isPostfixUnaryExpression(node)||ts.isPrefixUnaryExpression(node)&&
            (node.operator===ts.SyntaxKind.PlusPlusToken||node.operator===ts.SyntaxKind.MinusMinusToken)||
          ts.isBinaryExpression(node)&&node.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&node.operatorToken.kind<=ts.SyntaxKind.LastAssignment)
          unsupported(file,node)
        ts.forEachChild(node,check)
      }
      check(init)
      const operands:PendingPick['operands'][number][]=[]
      // A partial selection must still evaluate its exact reference at
      // this lexical position in the Worker. Never run the held operation.
      for(const arg of target?.arguments??[]){
        if(!arg.referenceKind||arg.kind!=='reference'||arg.marker)continue
        const def=arg.definition
        if(!def||def.file!==file||def.range.end>arg.value.start)continue
        // Do not evaluate a member getter, index expression or alias chain
        // to acquire proof for a suspended call. Only a bare const is read.
        if(!knownBindings.has(def.range.start)||heldNames.has(def.range.start)||
          source.text.slice(arg.value.start,arg.value.end)!==source.text.slice(def.range.start,def.range.end))continue
        const binding=target!.id+':pending:'+arg.role
        bindings.push({file,fileHash:target!.fileHash,id:binding,name:arg.value,initializer:arg.value,arrayLiteral:false})
        operands.push({role:arg.role,binding,value:arg.value})
      }
      const declaration=checker.getSymbolAtLocation(d.name)
      if(!declaration||declaration.valueDeclaration!==d)return unsupported(file,d)
      blocked.add(declaration)
      heldNames.add(d.name.getStart())
      removed.add(init)
      result.push({file,range:span,...(target?{site:target.id}:{}),operands})
    }
    if(!blocked.size)continue
    // Reject every use outside the held initializers and direct returned
    // properties, including closure captures and mutation of other values.
    function omitUnavailable(record:ts.ObjectLiteralExpression){
      for(const member of record.properties){
        if(!depends(member))continue
        if(ts.isPropertyAssignment(member)&&ts.isIdentifier(member.name)&&ts.isObjectLiteralExpression(member.initializer)){
          // A public reference may be consumed by an entirely different part.
          if(member.name.text==='refs')unsupported(file,member)
          omitUnavailable(member.initializer)
          continue
        }
        if(!ts.isShorthandPropertyAssignment(member)&&!(ts.isPropertyAssignment(member)&&ts.isIdentifier(member.name)&&ts.isIdentifier(member.initializer)))
          unsupported(file,member)
        result.push({file,range:range(member),omitMember:true,operands:[]})
      }
    }
    function prove(node:ts.Node){
      if(removed.has(node))return
      if(ts.isVariableDeclaration(node)&&declarations.has(node)){prove(node.initializer!);return}
      if(ts.isReturnStatement(node)&&node.parent===body&&node.expression&&ts.isObjectLiteralExpression(node.expression)){
        omitUnavailable(node.expression)
        return
      }
      if(ts.isIdentifier(node)&&blocked.has(symbol(node)!))unsupported(file,node)
      ts.forEachChild(node,prove)
    }
    prove(body)
  }
  for(const t of targets)if(!result.some(r=>r.site===t.id))throw Error(file+': unsupported Pick marker location')
  return result
}

export function pendingPickEdits(pending:readonly PendingPick[],text:string,helper:string){
  return pending.map(item=>{
    const reads=item.operands.map(o=>helper+'('+JSON.stringify(o.binding)+',false,'+text.slice(o.value.start,o.value.end)+')')
    return {...item.range,text:item.omitMember?'...{}':'('+[...reads,'void 0'].join(',')+')'}
  })
}
export const heldByPick=(pending:readonly PendingPick[],span:Span)=>pending.some(r=>inside(r.range,span))

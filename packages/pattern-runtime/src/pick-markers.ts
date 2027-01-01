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
const unsupported=(file:string,n:ts.Node,reason='require an independent const construction in a part with explicit returned members'):never=>{
  throw Error(file+':'+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1)+
    ' — Pick markers '+reason+'.')
}

// This is a projection of the checked author program for Canvas only. It
// never constructs a dummy Point/Path. Unavailable values cannot escape to
// conditions, callbacks, opaque calls, mutations or a public drawing.
export function pendingPickProjection(
  checker:ts.TypeChecker,source:ts.SourceFile,file:string,calls:readonly CallSite[],
  isPart:(e:ts.Expression)=>boolean,isCanvas:(e:ts.Expression)=>boolean,bindings:BindingSite[]
): PendingPick[] {
  const targets=calls.filter(c=>c.arguments.some(a=>a.marker))
  if(!targets.length)return []
  const knownBindings=new Set(bindings.filter(b=>b.file===file).map(b=>b.name.start))
  const byStart=new Map(calls.map(c=>[c.call.start,c]))
  const result:PendingPick[]=[]
  const roots=new Map<ts.Block,Set<ts.VariableDeclaration>>()
  function partBody(block:ts.Block){
    const fn=block.parent
    if(!ts.isArrowFunction(fn)&&(!ts.isFunctionExpression(fn)||fn.name))return undefined
    const p=fn.parent
    const call=ts.isPropertyAssignment(p)&&p.name.getText()==='draw'?p.parent.parent:p
    return ts.isCallExpression(call)&&isPart(call.expression)?call:undefined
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
  // A callback Part publishes its drawing to callers. A missing member
  // could be observed by optional access, destructuring, reflection or a
  // fallback in a parent. Only project a public result that flows straight
  // into an SDK Canvas. An explicit Part has a separate private drawing.
  function requireCanvasOnly(definition:ts.CallExpression){
    const decl=definition.parent
    const fail=(n:ts.Node)=>unsupported(file,n,'cannot hide a public member used outside the Canvas draw callback')
    if(!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name)||!ts.isVariableDeclarationList(decl.parent)||
      !(decl.parent.flags&ts.NodeFlags.Const))return fail(definition)
    const name=decl.name,part=symbol(name),module=checker.getSymbolAtLocation(source)
    if(!part||!module||checker.getExportsOfModule(module).some(s=>(s.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(s):s)===part))return fail(decl)
    function terminal(call:ts.CallExpression){
      let result:ts.Node=call
      while(ts.isParenthesizedExpression(result.parent))result=result.parent
      const parent=result.parent
      const fn=ts.isReturnStatement(parent)&&ts.isBlock(parent.parent)?parent.parent.parent:parent
      if(!ts.isArrowFunction(fn)&&!ts.isFunctionExpression(fn)&&!ts.isMethodDeclaration(fn))return false
      if(ts.isFunctionExpression(fn)&&fn.name)return false
      const prop=ts.isMethodDeclaration(fn)?fn:fn.parent
      if(!ts.isPropertyAssignment(prop)&&!ts.isMethodDeclaration(prop))return false
      const record=prop.parent,owner=record.parent
      return ts.isIdentifier(prop.name)&&prop.name.text==='draw'&&ts.isObjectLiteralExpression(record)&&record.properties.length===1&&
        ts.isCallExpression(owner)&&owner.arguments[0]===record&&isCanvas(owner.expression)
    }
    function visitUse(n:ts.Node){
      if(ts.isIdentifier(n)&&n!==name&&symbol(n)===part){
        const call=n.parent
        if(!ts.isCallExpression(call)||call.expression!==n||!terminal(call))fail(n)
      }
      ts.forEachChild(n,visitUse)
    }
    visitUse(source)
  }
  // Only the immutable SDK result of a direct construction can be
  // traversed while suspended. A structural type does not prove that
  // reading a property cannot run author code.
  function safeMember(node:ts.PropertyAccessExpression){
    let base:ts.Expression=node
    while(ts.isPropertyAccessExpression(base)){
      if(!['start','end','center','x','y','length'].includes(base.name.text))return false
      base=base.expression
    }
    if(ts.isIdentifier(base)){
      const decl=symbol(base)?.valueDeclaration
      if(!decl||!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name)||!decl.initializer||
        !ts.isVariableDeclarationList(decl.parent)||!(decl.parent.flags&ts.NodeFlags.Const))return false
      base=decl.initializer
    }
    if(!ts.isCallExpression(base)||base.getSourceFile()!==source)return false
    const call=byStart.get(base.getStart())
    return call&&call.call.end===base.end&&call.operation!=='part'&&call.operation!=='style'
  }
  // Object-form options can themselves carry accessors. Require local
  // data properties, with no intervening alias, mutation or escaping use.
  function dataOnly(expr:ts.Expression):boolean{
    if(ts.isAsExpression(expr)||ts.isSatisfiesExpression(expr)||ts.isParenthesizedExpression(expr))return dataOnly(expr.expression)
    if(ts.isArrayLiteralExpression(expr))return expr.elements.every(e=>!ts.isSpreadElement(e)&&dataOnly(e))
    if(ts.isObjectLiteralExpression(expr))return expr.properties.every(p=>ts.isShorthandPropertyAssignment(p)?dataOnly(p.name):
      ts.isPropertyAssignment(p)&&!ts.isComputedPropertyName(p.name)&&p.name.getText()!=='__proto__'&&dataOnly(p.initializer))
    return !!(checker.getTypeAtLocation(expr).flags&(ts.TypeFlags.NumberLike|ts.TypeFlags.StringLike|ts.TypeFlags.BooleanLike|ts.TypeFlags.Undefined))
  }
  function safeOptions(id:ts.Identifier){
    const value=symbol(id),decl=value?.valueDeclaration
    if(!decl||!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name)||!ts.isVariableDeclarationList(decl.parent)||
      !(decl.parent.flags&ts.NodeFlags.Const)||decl.getSourceFile()!==source||!decl.initializer||
      !dataOnly(decl.initializer))return false
    const escapes=(n:ts.Node):boolean=>{
      if(ts.isIdentifier(n)&&n!==decl.name&&symbol(n)===value){
        const parent=n.parent
        return !ts.isCallExpression(parent)||!byStart.get(parent.getStart())?.arguments.some(a=>
          a.role==='options'&&a.value.start===n.getStart()&&a.value.end===n.end)
      }
      return !!ts.forEachChild(n,escapes)
    }
    return !escapes(source)
  }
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
          if(!call||call.call.end!==node.end||call.operation==='part'||call.operation==='style')return unsupported(file,node)
          for(const arg of node.arguments){
            if(call.arguments.some(a=>a.role==='options'&&a.value.start===arg.getStart())&&(!ts.isIdentifier(arg)||!safeOptions(arg)))
              unsupported(file,arg,'require plain local options without getters or mutation')
            check(arg)
          }
          return
        }
        if(ts.isElementAccessExpression(node)||ts.isPropertyAccessExpression(node)&&!safeMember(node))
          unsupported(file,node,'cannot suspend a property read with unverified effects')
        if(ts.isFunctionLike(node)||ts.isClassExpression(node)||ts.isComputedPropertyName(node)||ts.isNewExpression(node)||ts.isSpreadElement(node)||ts.isSpreadAssignment(node)||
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
    const definition=partBody(body)!
    const explicit=ts.isObjectLiteralExpression(definition.arguments[0]!)
    let publicOmission=false
    function prove(node:ts.Node){
      if(removed.has(node))return
      if(ts.isVariableDeclaration(node)&&declarations.has(node)){prove(node.initializer!);return}
      if(ts.isReturnStatement(node)&&node.parent===body&&node.expression&&ts.isObjectLiteralExpression(node.expression)){
        if(explicit){
          for(const property of node.expression.properties){
            if(!depends(property))continue
            if(!ts.isPropertyAssignment(property)||!ts.isIdentifier(property.name)||property.name.text!=='drawing'||
              !ts.isObjectLiteralExpression(property.initializer))return unsupported(file,property)
            omitUnavailable(property.initializer)
          }
        }else if(depends(node.expression)){
          publicOmission=true
          omitUnavailable(node.expression)
        }
        return
      }
      if(ts.isIdentifier(node)&&blocked.has(symbol(node)!))unsupported(file,node)
      ts.forEachChild(node,prove)
    }
    prove(body)
    if(publicOmission)requireCanvasOnly(definition)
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

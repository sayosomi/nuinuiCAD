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
  const symbol=(id:ts.Identifier)=>ts.isShorthandPropertyAssignment(id.parent)
    ?checker.getShorthandAssignmentValueSymbol(id.parent):checker.getSymbolAtLocation(id)
  const module=checker.getSymbolAtLocation(source)
  const exports=new Set(module?checker.getExportsOfModule(module).map(s=>s.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(s):s):[])
  const published=(s:ts.Symbol)=>!module||exports.has(s)
  const uses=new Map<ts.Symbol,ts.Identifier[]>()
  const references=(s:ts.Symbol,name:ts.Node)=>(uses.get(s)??[]).filter(n=>n!==name)
  function localConst(d:ts.Declaration):d is ts.VariableDeclaration & {initializer:ts.Expression;name:ts.Identifier}{
    return ts.isVariableDeclaration(d)&&ts.isIdentifier(d.name)&&!!d.initializer&&d.getSourceFile()===source&&
      ts.isVariableDeclarationList(d.parent)&&!!(d.parent.flags&ts.NodeFlags.Const)&&ts.isVariableStatement(d.parent.parent)&&
      (ts.isSourceFile(d.parent.parent.parent)||ts.isBlock(d.parent.parent.parent))
  }
  function collect(node:ts.Node){
    if(ts.isIdentifier(node)){
      const s=symbol(node)
      if(s){
        const list=uses.get(s)??[]
        list.push(node);uses.set(s,list)
      }
    }
    if(ts.isVariableDeclaration(node)&&localConst(node)&&ts.isBlock(node.parent.parent.parent)
      &&partBody(node.parent.parent.parent)){
      const body=node.parent.parent.parent
      const group=roots.get(body)??new Set()
      group.add(node);roots.set(body,group)
    }
    ts.forEachChild(node,collect)
  }
  collect(source)
  // A callback Part publishes its drawing to callers. A missing member
  // could be observed by optional access, destructuring, reflection or a
  // fallback in a parent. Only project a public result that flows straight
  // into an SDK Canvas. An explicit Part has a separate private drawing.
  function requireCanvasOnly(definition:ts.CallExpression){
    const decl=definition.parent
    const fail=(n:ts.Node)=>unsupported(file,n,'cannot hide a public member used outside the Canvas draw callback')
    if(!ts.isVariableDeclaration(decl)||!localConst(decl)||decl.parent.parent.parent!==source)return fail(definition)
    const part=symbol(decl.name)
    if(!part||published(part))return fail(decl)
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
    const consumers=references(part,decl.name)
    if(!consumers.length)return fail(decl)
    for(const ref of consumers){
      const call=ref.parent
      if(!ts.isCallExpression(call)||call.expression!==ref||!terminal(call))fail(ref)
    }
  }
  // Omission must be safe for the entire initializer. A nested SDK call
  // can read an input object or array even without a property access in
  // the author expression. Check all arguments by value, including named
  // input, options and nested records. No cast proves data ownership.
  const markerStarts=new Set(targets.flatMap(t=>t.arguments.filter(a=>a.marker).map(a=>a.value.start)))
  function unwrap(e:ts.Expression){
    while(ts.isParenthesizedExpression(e)||ts.isAsExpression(e)||ts.isTypeAssertionExpression(e)||
      ts.isSatisfiesExpression(e)||ts.isNonNullExpression(e))e=e.expression
    return e
  }
  function construction(e:ts.Expression):e is ts.CallExpression{
    if(!ts.isCallExpression(e)||e.getSourceFile()!==source)return false
    const call=byStart.get(e.getStart())
    return !!call&&call.call.end===e.end&&call.operation!=='part'&&call.operation!=='style'
  }
  // An existing immutable SDK result is safe to read. Its construction
  // itself may only be skipped after proving its own inputs separately.
  function constructed(e:ts.Expression,seen=new Set<ts.Symbol>()):boolean{
    e=unwrap(e)
    if(!ts.isIdentifier(e))return construction(e)
    const s=symbol(e),d=s?.valueDeclaration
    if(!s||seen.has(s)||!d||!localConst(d))return false
    seen.add(s)
    return constructed(d.initializer,seen)
  }
  function member(e:ts.PropertyAccessExpression){
    let base:ts.Expression=e
    while(ts.isPropertyAccessExpression(base)){
      if(!['start','end','center','x','y','length'].includes(base.name.text))return false
      base=unwrap(base.expression)
    }
    return constructed(base)&&safe(base)
  }
  // Container bindings must originate in a closed local literal. An
  // alias, mutation, call into author code or export can install getters.
  const primitive=(e:ts.Expression)=>!!(checker.getTypeAtLocation(e).flags&
    (ts.TypeFlags.NumberLike|ts.TypeFlags.StringLike|ts.TypeFlags.BooleanLike|ts.TypeFlags.Undefined))
  const checked=new Map<ts.Symbol,boolean>()
  function binding(id:ts.Identifier):boolean{
    const value=symbol(id)
    if(!value)return false
    const known=checked.get(value)
    if(known!==undefined)return known
    checked.set(value,false)
    const decl=value.valueDeclaration
    let ok:boolean
    if(decl&&localConst(decl)){
      const init=unwrap(decl.initializer)
      if(constructed(init))ok=true
      else if(ts.isArrayLiteralExpression(init)||ts.isObjectLiteralExpression(init)){
        ok=!published(value)&&references(value,decl.name).every(ref=>{
          const call=ref.parent
          return ts.isCallExpression(call)&&construction(call)&&call.arguments.some(arg=>arg===ref)
        })&&safe(init)
      }else ok=primitive(init)||ts.isPropertyAccessExpression(init)&&member(init)
    }else{
      // A primitive local input cannot supply a record or an accessor.
      ok=primitive(id)
    }
    checked.set(value,ok)
    return ok
  }
  function safe(expression:ts.Expression):boolean{
    const e=unwrap(expression)
    if(ts.isCallExpression(e))return markerStarts.has(e.getStart())||construction(e)&&e.arguments.every(safe)
    if(ts.isIdentifier(e))return binding(e)
    if(ts.isPropertyAccessExpression(e))return member(e)
    if(ts.isArrayLiteralExpression(e))return e.elements.every(safe)
    if(ts.isObjectLiteralExpression(e))return e.properties.every(p=>ts.isShorthandPropertyAssignment(p)?
      !p.objectAssignmentInitializer&&binding(p.name):
      ts.isPropertyAssignment(p)&&!ts.isComputedPropertyName(p.name)&&p.name.text!=='__proto__'&&safe(p.initializer))
    if(ts.isPrefixUnaryExpression(e))return e.operator!==ts.SyntaxKind.PlusPlusToken&&e.operator!==ts.SyntaxKind.MinusMinusToken&&safe(e.operand)
    if(ts.isBinaryExpression(e))return e.operatorToken.kind<ts.SyntaxKind.FirstAssignment&&safe(e.left)&&safe(e.right)
    if(ts.isConditionalExpression(e))return safe(e.condition)&&safe(e.whenTrue)&&safe(e.whenFalse)
    return ts.isNumericLiteral(e)||ts.isStringLiteralLike(e)||e.kind===ts.SyntaxKind.TrueKeyword||
      e.kind===ts.SyntaxKind.FalseKeyword||e.kind===ts.SyntaxKind.NullKeyword
  }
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
      if(!safe(init))unsupported(file,init,'cannot suspend this expression without proving its inputs and property reads are safe')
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
    // Omitting a member must not unmask a spread or a duplicate key, or
    // let a sibling getter observe a partial result via `this`. Check each
    // enclosing record, including the public wrapper of a private drawing.
    function requirePlainRecord(record:ts.ObjectLiteralExpression){
      const keys=new Set<string>()
      for(const p of record.properties){
        if(!(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p)&&!p.objectAssignmentInitializer)||
          ts.isComputedPropertyName(p.name)||p.name.text==='__proto__'||keys.has(p.name.text))
          return unsupported(file,p,'require distinct plain properties around pending drawing members')
        keys.add(p.name.text)
      }
    }
    function omitUnavailable(record:ts.ObjectLiteralExpression){
      requirePlainRecord(record)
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
        if(!depends(node.expression))return
        if(explicit){
          requirePlainRecord(node.expression)
          for(const property of node.expression.properties){
            if(!depends(property))continue
            if(!ts.isPropertyAssignment(property)||!ts.isIdentifier(property.name)||property.name.text!=='drawing'||
              !ts.isObjectLiteralExpression(property.initializer))return unsupported(file,property)
            omitUnavailable(property.initializer)
          }
        }else{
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

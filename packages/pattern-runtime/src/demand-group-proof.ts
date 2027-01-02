import ts from 'typescript'
import { sdkValue, type CallSite, type Definition } from './source-sites.ts'
import {nameIsSafe} from './reuse-proof.ts'

type Path=readonly string[]
export type SelectiveGroupProof=Readonly<{definition:Definition;call:string;paths:readonly Path[];sites:readonly string[]}>

// Initial Group scope: direct local immutable native leaves, all explicitly
// drawn by the same Part. No forcing cold/nonreturned members, forwarded
// Parts, nested handles, computed keys, branch or opaque record membership.
export function proveLocalDrawingGroups(checker:ts.TypeChecker,file:ts.SourceFile,definition:Definition,callback:ts.ArrowFunction,result:ts.Expression,calls:ReadonlyMap<number,CallSite>){
  if(!ts.isBlock(callback.body))return []
  const locals=new Map<ts.Symbol,ts.Expression>()
  const groupCalls=new Map<ts.CallExpression,{paths:Path[];sites:Set<string>}>()
  for(const statement of callback.body.statements)if(ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const){
    for(const decl of statement.declarationList.declarations){
      if(!ts.isIdentifier(decl.name)||!decl.initializer)continue
      const symbol=checker.getSymbolAtLocation(decl.name)
      if(symbol?.valueDeclaration!==decl)continue
      locals.set(symbol,decl.initializer)
      if(ts.isCallExpression(decl.initializer)&&sdkValue(checker,decl.initializer.expression,'group'))
        groupCalls.set(decl.initializer,{paths:[],sites:new Set()})
    }
  }
  if(!groupCalls.size)return []
  let budget=4096
  function unwrap(expr:ts.Expression,seen=new Set<ts.Expression>()):ts.Expression|undefined{
    if(--budget<0||seen.has(expr))return
    seen.add(expr)
    if(ts.isParenthesizedExpression(expr))return unwrap(expr.expression,seen)
    if(!ts.isIdentifier(expr))return expr
    const symbol=ts.isShorthandPropertyAssignment(expr.parent)&&expr.parent.name===expr?checker.getShorthandAssignmentValueSymbol(expr.parent):checker.getSymbolAtLocation(expr)
    const local=symbol&&locals.get(symbol)
    return local&&local.getStart(file)<expr.getStart(file)?unwrap(local,seen):undefined
  }
  function fields(expr:ts.ObjectLiteralExpression){
    const keys=new Set<string>(),entries:{name:string;value:ts.Expression}[]=[]
    for(const prop of expr.properties){
      if(!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop)||ts.isShorthandPropertyAssignment(prop)&&prop.objectAssignmentInitializer||
        !ts.isIdentifier(prop.name)&&!ts.isStringLiteral(prop.name)||!prop.name.text||prop.name.text.length>1024||!nameIsSafe(prop.name.text)||keys.has(prop.name.text))return
      keys.add(prop.name.text);entries.push({name:prop.name.text,value:ts.isPropertyAssignment(prop)?prop.initializer:prop.name})
    }
    return entries
  }
  const outer=unwrap(result)
  if(!outer||!ts.isObjectLiteralExpression(outer))return []
  const drawing=fields(outer)?.find(prop=>prop.name==='drawing')
  if(!drawing)return []
  const drawn=new Set<string>()
  function producer(expr:ts.Expression){
    if(!ts.isCallExpression(expr))return
    const site=calls.get(expr.getStart(file))
    if(site&&site.call.end===expr.end&&['point','offset','segment'].includes(site.operation))return site.id
  }
  function visit(value:ts.Expression,path:Path){
    if(path.length>16||budget<0)return
    const expr=unwrap(value);if(!expr)return
    if(ts.isCallExpression(expr)){
      const group=groupCalls.get(expr)
      if(group)group.paths.push(path)
      else{
        const call=calls.get(expr.getStart(file))
        // Existing transparent body presentation can name the same drawn
        // leaf. Its certified application is checked separately; it cannot
        // create a group member or authorize an opaque Group application.
        if(call?.call.end===expr.end&&(call.operation==='style'||call.operation==='inLayer')&&
          call.presentation?.kind==='body'&&call.presentation.mode!=='statement'&&!call.presentation.transformRecord&&expr.arguments.length===2)
          visit(expr.arguments[0]!,path)
        else {const site=producer(expr);if(site)drawn.add(site)}
      }
    }else if(ts.isObjectLiteralExpression(expr))for(const prop of fields(expr)??[])visit(prop.value,[...path,prop.name])
    else if(ts.isArrayLiteralExpression(expr)&&expr.elements.length<=256)for(const [i,item] of expr.elements.entries())visit(item,[...path,String(i)])
  }
  visit(drawing.value,[])
  function members(value:ts.Expression,sites:Set<string>,root:boolean,depth=0):boolean{
    if(depth>16||budget<0)return false
    const expr=unwrap(value);if(!expr)return false
    if(!root){
      // Direct local variable or immutable alias; no new native call can
      // occur solely for a Group. The exact producer must be drawn.
      const site=producer(expr)
      if(site)return ts.isIdentifier(value)&&drawn.has(site)&&(sites.add(site),true)
    }
    if(ts.isObjectLiteralExpression(expr)){
      const entries=fields(expr)
      return !!entries?.length&&entries.every(prop=>members(prop.value,sites,false,depth+1))
    }
    return root&&ts.isArrayLiteralExpression(expr)&&!!expr.elements.length&&expr.elements.length<=256&&expr.elements.every(item=>members(item,sites,false,depth+1))
  }
  const proofs:SelectiveGroupProof[]=[]
  for(const [call,group] of groupCalls){
    if(call.arguments.length!==1||!group.paths.length||!group.paths.every(path=>path.length>0)||
      !members(call.arguments[0]!,group.sites,true)||!group.sites.size||budget<0)return []
    proofs.push({definition,call:definition.file+':'+call.getStart(file),paths:group.paths,sites:[...group.sites]})
  }
  return proofs
}

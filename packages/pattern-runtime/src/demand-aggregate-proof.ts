import ts from 'typescript'
import {referenceType,type CallSite} from './source-sites.ts'
import {demandOperands,demandTransformRoles,arrayLimit} from './demand-operands.ts'
import {isTransform,sourceProducesScalar} from './source-operation.ts'
import {nameIsSafe} from './reuse-proof.ts'

export type AggregateSourceLeaf=Readonly<{
  path:readonly string[]
  kind:'point'|'path'
  site:string
  projection:'result'|'start'|'end'|'center'
}>

// Direct, immutable closed array/record source for an aggregate transform.
// This is compiler evidence only: the runtime must independently witness
// each actual branded leaf, alias, projection and native member. Never use
// this on Group/Part, computed containers or arbitrary public references.
export function proveDirectAggregateSource(checker:ts.TypeChecker,root:ts.CallExpression,source:ts.Expression,calls:ReadonlyMap<number,CallSite>):readonly AggregateSourceLeaf[]|undefined {
  const file=root.getSourceFile(),leaves:AggregateSourceLeaf[]=[]
  function lexical(node:ts.Node){
    while(!ts.isArrowFunction(node)&&!ts.isSourceFile(node))node=node.parent
    return node
  }
  const owner=lexical(root)
  function immutable(id:ts.Identifier){
    const symbol=ts.isShorthandPropertyAssignment(id.parent)?checker.getShorthandAssignmentValueSymbol(id.parent):checker.getSymbolAtLocation(id)
    const declaration=symbol?.valueDeclaration
    return declaration&&ts.isVariableDeclaration(declaration)&&declaration.getSourceFile()===file&&lexical(declaration)===owner&&
      ts.isVariableDeclarationList(declaration.parent)&&!!(declaration.parent.flags&ts.NodeFlags.Const)&&!(declaration.parent.flags&ts.NodeFlags.Using)
      ?declaration.initializer:undefined
  }
  function unwrap(node:ts.Expression,seen:Set<ts.Node>):ts.Expression|undefined{
    while(true){
      if(seen.has(node)||lexical(node)!==owner)return
      seen.add(node)
      if(ts.isParenthesizedExpression(node)){node=node.expression;continue}
      if(ts.isIdentifier(node)){
        const value=immutable(node)
        if(!value)return
        node=value;continue
      }
      return node
    }
  }
  function producer(node:ts.Expression,seen:Set<ts.Node>):Omit<AggregateSourceLeaf,'path'>|undefined{
    const kind=referenceType(checker,checker.getTypeAtLocation(node))
    if(!kind)return
    const value=unwrap(node,seen)
    if(!value)return
    if(ts.isPropertyAccessExpression(value)&&!value.questionDotToken&&kind==='point'){
      const role=value.name.text
      if(role!=='start'&&role!=='end'&&role!=='center')return
      const base=producer(value.expression,seen)
      if(base?.kind!=='path'||base.projection!=='result')return
      return {kind,site:base.site,projection:role}
    }
    if(!ts.isCallExpression(value))return
    const site=calls.get(value.getStart(file))
    if(!site||site.call.end!==value.end||sourceProducesScalar(site.operation)||
      (isTransform(site.operation)?!demandTransformRoles(site):!demandOperands(site.operation))||['split','edge','corner'].includes(site.operation))return
    return {kind,site:site.id,projection:'result'}
  }
  function visit(node:ts.Expression,path:readonly string[],active:Set<ts.Node>):boolean{
    if(path.length>32||leaves.length>=arrayLimit)return false
    if(referenceType(checker,checker.getTypeAtLocation(node))){
      const leaf=producer(node,new Set(active))
      if(!leaf)return false
      leaves.push(Object.freeze({path:Object.freeze([...path]),...leaf}));return true
    }
    const chain=new Set(active),value=unwrap(node,chain)
    if(!value)return false
    if(ts.isArrayLiteralExpression(value)){
      return value.elements.length>0&&value.elements.length<=arrayLimit&&value.elements.every((item,i)=>
        !ts.isSpreadElement(item)&&!ts.isOmittedExpression(item)&&visit(item,[...path,String(i)],chain))
    }
    if(!ts.isObjectLiteralExpression(value)||!value.properties.length||value.properties.length>arrayLimit)return false
    const keys=new Set<string>()
    return value.properties.every(prop=>{
      if(!ts.isPropertyAssignment(prop)&&(!ts.isShorthandPropertyAssignment(prop)||prop.objectAssignmentInitializer))return false
      if(!ts.isIdentifier(prop.name)&&!ts.isStringLiteral(prop.name))return false
      const key=prop.name.text
      // Plain named records retain authored key order. Integer-index keys
      // have a different ECMAScript enumeration order; reject this lane.
      if(!nameIsSafe(key)||/^(?:0|[1-9]\d*)$/.test(key)||keys.has(key))return false
      keys.add(key)
      return visit(ts.isPropertyAssignment(prop)?prop.initializer:prop.name,[...path,key],chain)
    })
  }
  if(referenceType(checker,checker.getTypeAtLocation(source))||!visit(source,[],new Set())||!leaves.length)return
  return Object.freeze(leaves)
}

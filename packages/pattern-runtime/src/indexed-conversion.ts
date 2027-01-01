import ts from 'typescript'
import { rootCall } from './coordinate-point.ts'
import { collectReturnGeometryTargets, sdkValue, type SourceSites } from './source-sites.ts'
import { indexedTuple } from './indexed-tuple.ts'

export type IndexedOrigin={
  property:string; target:string; targetBinding:string|undefined; collection:string|undefined; index:number; key:string
  members:{site:string;binding:string}[]
}

export function indexedOrigin(source:ts.SourceFile,checker:ts.TypeChecker,table:SourceSites,
  call:ts.CallExpression,accesses:ts.ElementAccessExpression[]){
  const root=rootCall(source,table,checker)
  const part=root&&checker.getSymbolAtLocation(root.reference)?.valueDeclaration
  if(!root||!part||!ts.isVariableDeclaration(part)||part.parent.parent.parent!==source
    ||!part.initializer||!ts.isCallExpression(part.initializer)||!sdkValue(checker,part.initializer.expression,'definePart'))return
  const callback=part.initializer.arguments[0]
  const returned=collectReturnGeometryTargets(source).find(t=>t.target.callback===callback)?.target
  if(!returned?.statement||!ts.isBlock(returned.callback.body))return
  const block=returned.callback.body
  const tuple=indexedTuple(checker,call,accesses,p=>!!sdkValue(checker,p.expression,'point'))
  if(!tuple||tuple.block!==block)return
  const {property,target,index,key,producers}=tuple
  const targetBinding=tuple.targetDeclaration&&table.bindings?.find(b=>b.file===root.site.file
    &&b.name.start===tuple.targetDeclaration!.name.getStart()&&b.initializer.start===call.getStart()&&b.initializer.end===call.end)?.id
  if(tuple.targetDeclaration&&!targetBinding)return
  const calls=new Map(table.calls.filter(c=>c.file===root.site.file&&c.operation==='point').map(c=>[c.call.start,c]))
  const bindings=new Map(table.bindings?.filter(b=>b.file===root.site.file).map(b=>[b.name.start,b]))
  const container=bindings.get(tuple.declaration.name.getStart())
  // Only the explicitly typed form has an instrumented array literal.
  const collection=container?.arrayLiteral?container.id:undefined
  const members:IndexedOrigin['members']=[]
  for(const producer of producers){
    const point=producer.initializer!
    const site=calls.get(point.getStart()),binding=bindings.get(producer.name.getStart())
    if(!site||site.call.end!==point.end||!binding||binding.initializer.start!==point.getStart()||binding.initializer.end!==point.end)return
    members.push({site:site.id,binding:binding.id})
  }
  return {declaration:producers[index]!,indexed:{property,target,targetBinding,collection,index,key,members}}
}

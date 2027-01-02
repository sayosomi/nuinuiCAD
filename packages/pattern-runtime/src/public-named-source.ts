import ts from 'typescript'
import {referenceType} from './sdk-source-types.ts'
import type {PublishedNamedPart,PublishedNamedMember} from './local-sequential-source.ts'
import type {Definition,Span} from './source-sites.ts'

export type PublicNamedBinding=Readonly<{
  callerSite:string;part:PublishedNamedPart;
  reads:readonly Readonly<{members:readonly string[];range:Span}>[]
}>
const publicIndexes=new WeakMap<PublishedNamedPart,ReadonlyMap<string,PublishedNamedMember>>()
export function publicNamedMember(part:PublishedNamedPart,members:readonly string[]){
  let index=publicIndexes.get(part)
  if(!index){index=new Map(part.members.map(item=>[JSON.stringify(item.members),item]));publicIndexes.set(part,index)}
  const exact=index.get(JSON.stringify(members))
  if(exact)return exact
  const endpoint=members.at(-1)
  if(endpoint!=='start'&&endpoint!=='end')return
  const row=index.get(JSON.stringify(members.slice(0,-1)))
  if(!row||row.origin.kind!=='path'||row.origin.projection!=='result')return
  return {...row,members,localMembers:[...row.localMembers,endpoint],origin:{...row.origin,kind:'point',projection:endpoint}} satisfies PublishedNamedMember
}

const span=(node:ts.Node):Span=>({start:node.getStart(),end:node.end})
/** Actual checked direct const Part invocation or a prior immutable alias
 * in that same callback. Publication is tied to the real child definition,
 * never inferred from a structural receiver type or a displayed name. */
export function publicNamedCallerBindings(checker:ts.TypeChecker,file:ts.SourceFile,path:string,
  publications:ReadonlyMap<ts.VariableDeclaration,PublishedNamedPart>,
  actualDefinition:(call:ts.CallExpression)=>ts.Declaration|undefined,
  isDefinePart:(expression:ts.Expression)=>boolean,
  clean:(node:ts.Node)=>boolean){
  const bindings=new Map<ts.VariableDeclaration,{callerSite:string;part:PublishedNamedPart;reads:{members:readonly string[];range:Span}[]}>()
  const definitions=new WeakMap<ts.Expression,Definition>()
  if(!publications.size)return {bindings,definition:()=>undefined,observe:()=>undefined}
  function partBody(block:ts.Node):block is ts.Block{
    if(!ts.isBlock(block)||!ts.isArrowFunction(block.parent))return false
    const draw=block.parent.parent,options=draw.parent,call=options.parent
    return ts.isPropertyAssignment(draw)&&ts.isIdentifier(draw.name)&&draw.name.text==='draw'&&
      ts.isObjectLiteralExpression(options)&&options.properties.length===1&&ts.isCallExpression(call)&&
      !call.questionDotToken&&call.arguments.length===1&&isDefinePart(call.expression)
  }
  function localConst(decl:ts.Node):decl is ts.VariableDeclaration{
    return ts.isVariableDeclaration(decl)&&ts.isIdentifier(decl.name)&&!!decl.initializer&&ts.isVariableDeclarationList(decl.parent)&&
      !!(decl.parent.flags&ts.NodeFlags.Const)&&ts.isVariableStatement(decl.parent.parent)&&partBody(decl.parent.parent.parent)
  }
  const localDeclaration=(id:ts.Identifier)=>checker.getSymbolAtLocation(id)?.valueDeclaration
  function visit(node:ts.Node){
    if(localConst(node)&&clean(node)){
      const init=node.initializer!
      if(ts.isCallExpression(init)&&!init.questionDotToken){
        const definition=actualDefinition(init),part=definition&&ts.isVariableDeclaration(definition)?publications.get(definition):undefined
        if(part)bindings.set(node,{callerSite:path+':'+init.getStart(file),part,reads:[]})
      }else if(ts.isIdentifier(init)){
        const decl=localDeclaration(init)
        if(decl&&localConst(decl)&&decl.parent.parent.parent===node.parent.parent.parent&&decl.end<node.getStart(file)){
          const prior=bindings.get(decl)
          if(prior)bindings.set(node,{callerSite:prior.callerSite,part:prior.part,reads:[]})
        }
      }
    }
  }
  function publicRead(node:ts.Expression,observe=false):Definition|undefined{
    if(ts.isPropertyAccessExpression(node)&&!node.questionDotToken){
      let expr:ts.Expression=node
      const members:string[]=[]
      while(ts.isPropertyAccessExpression(expr)&&!expr.questionDotToken&&ts.isIdentifier(expr.name)){members.unshift(expr.name.text);expr=expr.expression}
      if(ts.isIdentifier(expr)){
        const decl=localDeclaration(expr),binding=decl&&localConst(decl)?bindings.get(decl):undefined
        let owner:ts.Node=node.parent
        while(!ts.isFunctionLike(owner)&&!ts.isSourceFile(owner))owner=owner.parent
        if(binding&&decl&&owner===decl.parent.parent.parent.parent&&decl.end<node.getStart(file)&&clean(node)){
          const item=publicNamedMember(binding.part,members)
          if(item&&referenceType(checker,checker.getTypeAtLocation(node))===item.origin.kind){
            definitions.set(node,item.definition)
            if(observe)binding.reads.push({members,range:span(node.name)})
            return item.definition
          }
        }
      }
    }
  }
  return {bindings,definition:(expression:ts.Expression)=>definitions.get(expression)??publicRead(expression),
    observe:(node:ts.Node)=>{visit(node);if(ts.isPropertyAccessExpression(node))publicRead(node,true)}}
}

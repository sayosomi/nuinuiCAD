import ts from 'typescript'
import {completeSequentialRecordBody,sequentialAccess,hasSequentialMemberSyntax,type SequentialField,type SequentialRecord} from './sequential-record.ts'
import {referenceType} from './sdk-source-types.ts'
import type {SourceRecordShape} from '@nuinuicad/sdk/development'
import type {Span,Definition} from './source-sites.ts'

type LocalProducer=Readonly<{site:string;projection:'result'|'start'|'end';kind:'point'|'path'}>
export type LocalNamedMember=Readonly<{
  members:readonly string[];key:Span;initializer:Span;readyAt:number;kind:SequentialField['kind'];
  producer?:LocalProducer;reads:readonly Readonly<{range:Span;projection?:'start'|'end'}>[]
}>
export type LocalNamedBinding=Readonly<{captureAt:number;members:readonly LocalNamedMember[]}>
const span=(node:ts.Node):Span=>({start:node.getStart(),end:node.end})
const directOperations=new Set(['point','offset','polar','between','segment','polarLine','bezier','polyline'])

/** Reuse the complete checked local sequential proof. This first ordinary
 * lane admits only actual direct local primitive producers and aliases to
 * them. Part-public, transform/pair/other producer kinds remain separate. */
export function localNamedSourceBindings(checker:ts.TypeChecker,file:ts.SourceFile,path:string,
  isDefinePart:(expression:ts.Expression)=>boolean,operation:(call:ts.CallExpression)=>string|undefined,isMarker:(call:ts.CallExpression)=>boolean){
  const bindings=new Map<ts.VariableDeclaration,{record:SequentialRecord;shape:SourceRecordShape;proof:LocalNamedBinding}>()
  if(!hasSequentialMemberSyntax(file))return {bindings,definition:()=>undefined}
  for(const statement of file.statements){
    if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))continue
    for(const declaration of statement.declarationList.declarations){
      const call=declaration.initializer
      if(!call||!ts.isCallExpression(call)||call.questionDotToken||call.arguments.length!==1||!isDefinePart(call.expression))continue
      const options=call.arguments[0]!
      if(!ts.isObjectLiteralExpression(options)||options.properties.length!==1)continue
      const draw=options.properties[0]!
      if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer)||!ts.isBlock(draw.initializer.body))continue
      const callback=draw.initializer,body=callback.body
      // Pending/marker and recovered-draft Pick remain their existing
      // ordinary lanes. A completed Named binding never grants their edit.
      function hasMarker(node:ts.Node):boolean{return ts.isCallExpression(node)&&isMarker(node)||ts.forEachChild(node,child=>hasMarker(child)||undefined)===true}
      if(hasMarker(callback))continue
      const complete=completeSequentialRecordBody(checker,callback)
      if(!complete)continue
      const readRows=new Map<SequentialField,LocalNamedMember['reads'][number][]>()
      const addRead=(field:SequentialField,read:LocalNamedMember['reads'][number])=>{
        const rows=readRows.get(field)??[];rows.push(read);readRows.set(field,rows)
      }
      for(const read of complete.reads)addRead(read.field,{range:read.range})
      for(const read of complete.projectionReads)addRead(read.field,{range:read.range,projection:read.projection})
      const producer=(value:ts.Expression,seen=new Set<ts.Node>()):LocalProducer|undefined=>{
        if(seen.has(value)||seen.size>=32)return
        seen.add(value)
        if(ts.isParenthesizedExpression(value))return producer(value.expression,seen)
        if(ts.isCallExpression(value)){
          const op=operation(value),kind=referenceType(checker,checker.getTypeAtLocation(value))
          if(op&&directOperations.has(op)&&kind)return {site:path+':'+value.getStart(),projection:'result',kind}
          return
        }
        const field=sequentialAccess(checker,complete.roots,value)
        if(field){
          const leaf=field.fields.at(-1)
          if(!leaf||leaf.kind==='record'||leaf.kind==='number'||field.fields.some(member=>member.node.end>=value.getStart()))return
          const origin=producer(leaf.value,seen)
          if(!origin||!field.rest.length)return origin
          if(origin.kind==='path'&&origin.projection==='result'&&field.rest.length===1&&(field.rest[0]==='start'||field.rest[0]==='end'))return {...origin,projection:field.rest[0],kind:'point'}
          return
        }
        if(ts.isIdentifier(value)){
          const symbol=ts.isShorthandPropertyAssignment(value.parent)?checker.getShorthandAssignmentValueSymbol(value.parent):checker.getSymbolAtLocation(value)
          const decl=symbol?.valueDeclaration
          if(decl&&ts.isVariableDeclaration(decl)&&decl.initializer&&decl.parent.parent.parent===body&&
            ts.isVariableDeclarationList(decl.parent)&&!!(decl.parent.flags&ts.NodeFlags.Const)&&decl.end<value.getStart())return producer(decl.initializer,seen)
        }
      }
      for(const [decl,record] of complete.roots){
        const members:LocalNamedMember[]=[]
        let captureAt=0,geometry=0,valid=true
        function shape(fields:readonly SequentialField[],prefix:readonly string[]):SourceRecordShape{
          return fields.map(field=>{
            const names=[...prefix,field.name.text],origin=field.kind==='point'||field.kind==='path'?producer(field.value):undefined
            if(field.kind==='point'||field.kind==='path'){geometry++;if(origin?.kind!==field.kind)valid=false}
            if(ts.isBinaryExpression(field.node)&&ts.isExpressionStatement(field.node.parent))captureAt=Math.max(captureAt,field.node.parent.end)
            const reads=readRows.get(field)??[]
            members.push({members:names,key:span(field.name),initializer:span(field.value),readyAt:field.node.end,kind:field.kind,reads,...(origin?{producer:origin}:{})})
            return {key:field.name.text,kind:field.kind,...(field.children?{members:shape(field.children,names)}:{})}
          })
        }
        const recordShape=shape(record.fields,[])
        if(valid&&geometry&&captureAt)bindings.set(decl,{record,shape:recordShape,proof:{captureAt,members}})
      }
    }
  }
  const roots=new Map([...bindings].map(([decl,binding])=>[decl,binding.record]))
  const definition=(expression:ts.Expression):Definition|undefined=>{
    const found=sequentialAccess(checker,roots,expression)
    if(!found||found.fields.some(field=>field.node.end>=expression.getStart()))return
    const member=found.fields.at(-1)
    if(!member||member.kind==='number'||member.kind==='record'||found.rest.length&&
      (member.kind!=='path'||found.rest.length!==1||!['start','end'].includes(found.rest[0]!)))return
    return {file:path,range:span(member.name)}
  }
  return {bindings,definition}
}

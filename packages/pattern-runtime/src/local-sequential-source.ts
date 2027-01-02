import ts from 'typescript'
import {completeSequentialRecordBody,sequentialAccess,sequentialRecordPublication,hasSequentialMemberSyntax,type SequentialField,type SequentialRecord} from './sequential-record.ts'
import {nameIsSafe} from './source-names.ts'
import {referenceType,isSdkNamedType} from './sdk-source-types.ts'
import type {SourceRecordShape} from '@nuinuicad/sdk/development'
import type {Span,Definition} from './source-sites.ts'

export type LocalProducer=Readonly<{site:string;projection:'result'|'start'|'end';kind:'point'|'path'}>
export type LocalNamedMember=Readonly<{
  members:readonly string[];key:Span;initializer:Span;readyAt:number;kind:SequentialField['kind'];
  producer?:LocalProducer;reads:readonly Readonly<{range:Span;projection?:'start'|'end'}>[]
}>
export type LocalNamedBinding=Readonly<{captureAt:number;members:readonly LocalNamedMember[]}>
export type FiniteNamedDrawing=Readonly<{members:readonly string[];paths:readonly (readonly string[])[]}>
export type FiniteNamedBinding=LocalNamedBinding&Readonly<{drawing:readonly FiniteNamedDrawing[]}>
export type PublishedNamedMember=Readonly<{members:readonly string[];localBinding:string;localMembers:readonly string[];origin:LocalProducer;definition:Definition;fieldSlots:readonly string[]}>
export type PublishedNamedPart=Readonly<{definition:Definition;members:readonly PublishedNamedMember[];prefixes:readonly (readonly string[])[]}>
const span=(node:ts.Node):Span=>({start:node.getStart(),end:node.end})
const directOperations=new Set(['point','offset','polar','between','segment','polarLine','bezier','polyline'])

// A finite object literal checked with the actual SDK Named type retains
// concrete keys in stock TS. Use the existing stable literal use proof;
// this doesn't admit an indexed access, a type assertion or new member write.
function finiteNamedLiteral(checker:ts.TypeChecker,decl:ts.VariableDeclaration,stableShape:(declaration:ts.VariableDeclaration,literal:ts.ObjectLiteralExpression)=>SourceRecordShape|undefined):SequentialRecord|undefined{
  const init=decl.initializer
  if(!init||!ts.isSatisfiesExpression(init)||!ts.isObjectLiteralExpression(init.expression)||
    !ts.isTypeReferenceNode(init.type)||!ts.isIdentifier(init.type.typeName))return
  let symbol=checker.getSymbolAtLocation(init.type.typeName)
  if(symbol?.flags&&symbol.flags&ts.SymbolFlags.Alias)symbol=checker.getAliasedSymbol(symbol)
  if(symbol?.declarations?.length!==1||!isSdkNamedType(symbol.declarations[0]!))return
  if(!checker.isTypeAssignableTo(checker.getTypeAtLocation(init.expression),checker.getTypeFromTypeNode(init.type)))return
  // The existing literal-record Source owner proves all concrete keys,
  // types and complete stable use. Re-associate its ordered shape with
  // original AST nodes solely to retain source/producers for publication.
  const shape=stableShape(decl,init.expression)
  if(!shape||shape.length!==init.expression.properties.length)return
  const fields:SequentialField[]=[]
  for(const [i,prop] of init.expression.properties.entries()){
    const row=shape[i]!
    if((row.kind!=='point'&&row.kind!=='path')||(!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop))||!ts.isIdentifier(prop.name)||
      row.key!==prop.name.text||!nameIsSafe(row.key)||Object.hasOwn(Object.prototype,row.key))return
    const value=ts.isPropertyAssignment(prop)?prop.initializer:prop.name
    fields.push({name:prop.name,node:prop,value,kind:row.kind})
  }
  return fields.length?{declaration:decl,initializer:init,fields}:undefined
}
function hasFiniteNamedSyntax(file:ts.SourceFile){
  return file.statements.some(statement=>ts.isVariableStatement(statement)&&statement.declarationList.declarations.some(decl=>{
    const init=decl.initializer
    return init&&ts.isCallExpression(init)&&init.arguments.some(arg=>ts.isObjectLiteralExpression(arg)&&arg.properties.some(p=>ts.isPropertyAssignment(p)&&
      ts.isArrowFunction(p.initializer)&&ts.isBlock(p.initializer.body)&&p.initializer.body.statements.some(s=>ts.isVariableStatement(s)&&
      s.declarationList.declarations.some(d=>d.initializer&&ts.isSatisfiesExpression(d.initializer)))))
  }))
}

/** Reuse the complete checked local sequential proof. This first ordinary
 * lane admits only actual direct local primitive producers and aliases to
 * them. Part-public, transform/pair/other producer kinds remain separate. */
export function localNamedSourceBindings(checker:ts.TypeChecker,file:ts.SourceFile,path:string,
  isDefinePart:(expression:ts.Expression)=>boolean,operation:(call:ts.CallExpression)=>string|undefined,isMarker:(call:ts.CallExpression)=>boolean,stableFinite?:(declaration:ts.VariableDeclaration,literal:ts.ObjectLiteralExpression)=>SourceRecordShape|undefined){
  const bindings=new Map<ts.VariableDeclaration,{record:SequentialRecord;shape:SourceRecordShape;proof:LocalNamedBinding}>()
  const publications=new Map<ts.VariableDeclaration,PublishedNamedPart>()
  const finiteBindings=new Map<ts.VariableDeclaration,{record:SequentialRecord;shape:SourceRecordShape;proof:LocalNamedBinding;drawing:readonly FiniteNamedDrawing[]}>()
  if(!hasSequentialMemberSyntax(file)&&!hasFiniteNamedSyntax(file))return {bindings,finiteBindings,publications,definition:()=>undefined}
  for(const statement of file.statements){
    if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))continue
    for(const declaration of statement.declarationList.declarations){
      const call=declaration.initializer
      if(!call||!ts.isCallExpression(call)||call.questionDotToken||call.arguments.length!==1||!isDefinePart(call.expression))continue
      const options=call.arguments[0]!
      if(!ts.isObjectLiteralExpression(options)||options.properties.length!==1)continue
      const draw=options.properties[0]!
      if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer)||!ts.isBlock(draw.initializer.body))continue
      const callback=draw.initializer,body=draw.initializer.body
      // Pending/marker and recovered-draft Pick remain their existing
      // ordinary lanes. A completed Named binding never grants their edit.
      function hasMarker(node:ts.Node):boolean{return ts.isCallExpression(node)&&isMarker(node)||ts.forEachChild(node,child=>hasMarker(child)||undefined)===true}
      if(hasMarker(callback))continue
      const complete=completeSequentialRecordBody(checker,callback)
      const checkedSequentialRoots=complete?.roots??new Map<ts.VariableDeclaration,SequentialRecord>()
      const roots=new Map(checkedSequentialRoots)
      const finalStatement=body.statements.at(-1)
      const finiteBody=!!finalStatement&&ts.isReturnStatement(finalStatement)&&body.statements.slice(0,-1).every(statement=>
        ts.isVariableStatement(statement)&&!!(statement.declarationList.flags&ts.NodeFlags.Const))
      if(stableFinite&&finiteBody)for(const statement of body.statements){
        if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))continue
        for(const decl of statement.declarationList.declarations){
          if(!ts.isIdentifier(decl.name)||roots.has(decl))continue
          const finite=finiteNamedLiteral(checker,decl,stableFinite)
          if(finite)roots.set(decl,finite)
        }
      }
      if(!roots.size)continue
      const readRows=new Map<SequentialField,LocalNamedMember['reads'][number][]>()
      const addRead=(field:SequentialField,read:LocalNamedMember['reads'][number])=>{
        const rows=readRows.get(field)??[];rows.push(read);readRows.set(field,rows)
      }
      for(const read of complete?.reads??[])addRead(read.field,{range:read.range})
      for(const read of complete?.projectionReads??[])addRead(read.field,{range:read.range,projection:read.projection})
      const producer=(value:ts.Expression,seen=new Set<ts.Node>()):LocalProducer|undefined=>{
        if(seen.has(value)||seen.size>=32)return
        seen.add(value)
        if(ts.isParenthesizedExpression(value))return producer(value.expression,seen)
        if(ts.isCallExpression(value)){
          const op=operation(value),kind=referenceType(checker,checker.getTypeAtLocation(value))
          if(op&&directOperations.has(op)&&kind)return {site:path+':'+value.getStart(),projection:'result',kind}
          return
        }
        const field=sequentialAccess(checker,checkedSequentialRoots,value)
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
      for(const [decl,record] of roots){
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
        else if(valid&&geometry&&!captureAt&&ts.isSatisfiesExpression(record.initializer))finiteBindings.set(decl,{record,shape:recordShape,proof:{captureAt:record.initializer.end,members},drawing:[]})
      }
      // Only an explicit final refs literal may publish these already
      // proved records. No drawing name, aliasing through arbitrary object,
      // computed key or output type contributes a public member.
      const last=finalStatement
      if(!finiteBody||!last||!ts.isReturnStatement(last)||!last.expression||!ts.isObjectLiteralExpression(last.expression)||!ts.isIdentifier(declaration.name)||
        last.expression.properties.length!==2||!last.expression.properties.every(property=>(ts.isPropertyAssignment(property)||ts.isShorthandPropertyAssignment(property))&&
          ts.isIdentifier(property.name)&&['drawing','refs'].includes(property.name.text))||
        !last.expression.properties.some(property=>ts.isIdentifier(property.name!)&&property.name.text==='drawing'))continue
      const refs=last.expression.properties.find(p=>ts.isPropertyAssignment(p)&&ts.isIdentifier(p.name)&&p.name.text==='refs')
      const drawing=last.expression.properties.find(p=>ts.isPropertyAssignment(p)&&ts.isIdentifier(p.name)&&p.name.text==='drawing')
      if(!refs||!ts.isPropertyAssignment(refs)||!ts.isObjectLiteralExpression(refs.initializer)||!drawing||!ts.isPropertyAssignment(drawing)||!ts.isObjectLiteralExpression(drawing.initializer))continue
      const finiteRoots=new Map([...roots].filter(([decl])=>finiteBindings.has(decl)))
      let published:PublishedNamedMember[]=[],prefixes:string[][]=[]
      let budget=0,valid=true
      const slot=(node:ts.Node)=>path+':'+node.getStart(file)+'-'+node.end
      const emit=(value:ts.Expression,members:readonly string[],slots:readonly string[])=>{
        if(++budget>4096||members.length>16){valid=false;return}
        const selected=sequentialRecordPublication(checker,finiteRoots,value)
        if(selected){
          prefixes.push([...members])
          const binding=finiteBindings.get(selected.root.declaration)!
          const prefix=selected.fields.map(f=>f.name.text)
          const walk=(fields:readonly SequentialField[],relative:readonly string[],fieldSlots:readonly string[])=>{
            for(const field of fields){
              const next=[...relative,field.name.text],nextSlots=[...fieldSlots,slot(field.node)]
              if(++budget>4096||members.length+next.length>16){valid=false;return}
              if(field.kind==='record'){walk(field.children!,next,nextSlots);continue}
              const localMembers=[...prefix,...next],row=binding.proof.members.find(m=>m.members.length===localMembers.length&&m.members.every((key,i)=>key===localMembers[i]))
              if(!row?.producer)continue
              published.push({members:[...members,...next],localBinding:path+':binding:'+selected.root.declaration.name.getStart(file),localMembers,
                origin:row.producer,definition:{file:path,range:row.key},fieldSlots:nextSlots})
            }
          }
          walk(selected.publishedFields,[],[...slots,slot(selected.root.initializer),...selected.fields.map(f=>slot(f.node))]);return
        }
        if(!ts.isObjectLiteralExpression(value))return
        const keys=new Set<string>()
        for(const property of value.properties){
          if(!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property)||!ts.isIdentifier(property.name)||!nameIsSafe(property.name.text)||keys.has(property.name.text)){valid=false;return}
          keys.add(property.name.text)
          emit(ts.isPropertyAssignment(property)?property.initializer:property.name,[...members,property.name.text],[...slots,slot(property)])
        }
      }
      // Resolve drawing and public projections independently from the same
      // original finite record. Display names may differ from public names,
      // but every admitted body must map to its own exact local member.
      emit(drawing.initializer,[],[slot(drawing)])
      const drawn=published
      if(!valid)continue
      published=[];prefixes=[];budget=0
      emit(refs.initializer,[],[slot(refs)])
      if(!valid||!published.length)continue
      const identity=(row:PublishedNamedMember)=>JSON.stringify([row.localBinding,row.localMembers])
      const drawnByMember=new Map<string,(readonly string[])[]>()
      for(const row of drawn){const key=identity(row),paths=drawnByMember.get(key)??[];paths.push(row.members);drawnByMember.set(key,paths)}
      // This first scope requires all published finite leaves actually drawn
      // in their own child Part. Hidden/borrowed/unproved aliases get no new
      // custody rather than manufacturing a returned path from their name.
      if(published.some(row=>!drawnByMember.has(identity(row))))continue
      const retained=new Set(published.map(row=>row.localBinding))
      for(const [decl,binding] of finiteBindings){
        const id=path+':binding:'+decl.name.getStart(file)
        if(!retained.has(id))continue
        binding.drawing=binding.proof.members.flatMap(member=>{
          const paths=drawnByMember.get(JSON.stringify([id,member.members]))
          return paths?.length?[{members:member.members,paths}]:[]
        })
      }
      publications.set(declaration,{definition:{file:path,range:span(declaration.name)},members:published,prefixes})
    }
  }
  // Finite literal capture is only for a proved explicit bulk publication
  // in B2a. Don't silently expand ordinary local record authority.
  const publishedBindings=new Set([...publications.values()].flatMap(part=>part.members.map(member=>member.localBinding)))
  for(const decl of finiteBindings.keys())if(!publishedBindings.has(path+':binding:'+decl.name.getStart(file)))finiteBindings.delete(decl)
  const roots=new Map([...bindings].map(([decl,binding])=>[decl,binding.record]))
  const definition=(expression:ts.Expression):Definition|undefined=>{
    const found=sequentialAccess(checker,roots,expression)
    if(!found||found.fields.some(field=>field.node.end>=expression.getStart()))return
    const member=found.fields.at(-1)
    if(!member||member.kind==='number'||member.kind==='record'||found.rest.length&&
      (member.kind!=='path'||found.rest.length!==1||!['start','end'].includes(found.rest[0]!)))return
    return {file:path,range:span(member.name)}
  }
  return {bindings,finiteBindings,publications,definition}
}

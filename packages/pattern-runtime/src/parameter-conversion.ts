import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceOutput } from '@nuinuicad/sdk/development'
import type { PointConversionEvidence, PointConversionPlan } from './point-conversion.ts'
import { literal, relativeOperands } from './conversion-source.ts'
import { frame, sharedParts } from './shared-conversion.ts'
import { sdkValue, type CallSite, type SourceSites } from './source-sites.ts'

type Parts=NonNullable<ReturnType<typeof sharedParts>>
type Relative=NonNullable<ReturnType<typeof relativeOperands>>

// The caller record is not an SDK reference slot. Close the entire boundary
// statically, including the type import and each destructured value symbol.
function parameters(checker:ts.TypeChecker,child:Parts['child'],symbol:ts.Symbol){
  const fn=child.call.arguments[0]
  if(!fn||!ts.isArrowFunction(fn)||fn.typeParameters||fn.parameters.length!==1)return
  const param=fn.parameters[0]!
  if(param.initializer||param.dotDotDotToken||!ts.isObjectBindingPattern(param.name)
    ||!param.type||!ts.isTypeLiteralNode(param.type)||param.type.members.length!==param.name.elements.length)return
  const fields=new Map<string,ts.Symbol>()
  let base
  for(const item of param.name.elements){
    if(item.propertyName||item.initializer||item.dotDotDotToken||!ts.isIdentifier(item.name))return
    const name=item.name.text,value=checker.getSymbolAtLocation(item.name)
    const field=param.type.members.find(m=>m.name&&ts.isIdentifier(m.name)&&m.name.text===name)
    if(!value||value.valueDeclaration!==item||!field||!ts.isPropertySignature(field)||field.questionToken||!field.type)return
    if(value===symbol){
      const type=field.type
      if(!ts.isTypeReferenceNode(type)||!ts.isIdentifier(type.typeName)||type.typeArguments)return
      const spec=checker.getSymbolAtLocation(type.typeName)?.declarations?.[0]
      if(!spec||!ts.isImportSpecifier(spec)||spec.propertyName||spec.name.text!=='Point')return
      const decl=spec.parent.parent.parent
      if(!ts.isImportDeclaration(decl)||!ts.isStringLiteral(decl.moduleSpecifier)||decl.moduleSpecifier.text!=='@nuinuicad/sdk')return
      base=name
    }else if(field.type.kind!==ts.SyntaxKind.NumberKeyword)return
    fields.set(name,value)
  }
  if(base)return {fields,base}
}

function direct(call:ts.CallExpression,checker:ts.TypeChecker,operation:string){
  return !call.typeArguments&&!call.questionDotToken&&ts.isIdentifier(call.expression)
    &&call.expression.text===operation&&sdkValue(checker,call.expression,operation)
}

type Point={x:number;y:number}
type Publication={binding:string;key:string}
type Producer={point:Point;occurrence:ReturnType<typeof occurrence>}
function occurrence(site:string,frames:ReturnType<typeof frame>[]){
  return {site,frames,instance:frames.at(-1)!.instance,ordinal:0,projection:'result' as const}
}

// Census in execution order for inspections and uses, return order for
// publications. No author expression is executed to recover a missing row.
export function parameterRoster(source:ts.SourceFile,program:ts.Program,table:SourceSites,site:CallSite,
  parsed:Relative,polar:PointConversionPlan['polar']){
  const checker=program.getTypeChecker(),{operands,symbol,reference}=parsed
  if(!symbol?.valueDeclaration||!ts.isBindingElement(symbol.valueDeclaration)||reference.member||operands.indexed
    ||operands.projection!=='result'||polar?.requiresConfirmation||site.file!==table.identity.entry.file)return
  const parts=sharedParts(source,checker,table)
  if(!parts)return
  const {parent,child,children,root,published}=parts
  const params=parameters(checker,child,symbol),target=published(child,site)
  const rootFn=parent.call.arguments[0],rootCall=root.reference.parent
  const definition=site.arguments.find(a=>a.role==='from')?.definition
  if(site.operation!=='point'&&(!definition||definition.file!==site.file
    ||definition.range.start!==symbol.valueDeclaration.name.getStart()
    ||definition.range.end!==symbol.valueDeclaration.name.end))return
  if(!params||!target||!rootFn||!ts.isArrowFunction(rootFn)||rootFn.parameters.length||rootFn.typeParameters
    ||!ts.isCallExpression(rootCall)||rootCall.typeArguments||rootCall.arguments.length!==1
    ||!ts.isObjectLiteralExpression(rootCall.arguments[0]!)||rootCall.arguments[0]!.properties.length
    ||!ts.isArrowFunction(rootCall.parent)||rootCall.parent.parameters.length||rootCall.parent.typeParameters)return
  for(const part of [parent,child]){
    if(!direct(part.call,checker,'definePart')||part.call.arguments.length!==1
      ||part.published.size!==part.declarations.size||part.object.properties.length!==part.published.size)return
  }
  const calls=new Map(table.calls.map(c=>[c.call.start,c]))
  if(calls.size!==parent.declarations.size+child.declarations.size+1||calls.size!==table.calls.length)return
  const rootFrame=frame('entry',parent.definition,root.site.id)
  const roots=new Map<ts.Symbol,Producer>(),used=new Set<ts.Symbol>()
  const uses:PointConversionEvidence['uses'][number][]=[],inspections:PointConversionEvidence['inspections'][number][]=[]
  const outputs=new Map<string,SourceOutput>(),geometry=new Map<string,PointConversionEvidence['geometry'][number]>()
  const targets:SourceOutput[]=[]
  function record(call:CallSite,pub:Publication,values:[number,number],caller?:Publication&{site:string},input?:Producer){
    const leaf=caller?frame(rootFrame.instance,child.definition,caller.site):undefined
    const frames=leaf?[rootFrame,leaf]:[rootFrame]
    const ref=occurrence(call.id,frames),path=caller?[caller.key,pub.key]:[pub.key]
    const bindings=[{binding:pub.binding,instance:ref.instance,frames,ordinal:0,count:1,
      totalCount:caller?children.length:1,members:[] as string[]}]
    if(caller)bindings.push({binding:caller.binding,instance:rootFrame.instance,frames:[rootFrame],
      ordinal:0,count:1,totalCount:1,members:[pub.key]})
    const output={...ref,path,bindings},key=JSON.stringify(path)
    if(call.id===site.id)targets.push(output)
    outputs.set(key,output)
    const [a,b]=values
    const relative=call.operation!=='point'
    if(relative){
      if(!input)return
      uses.push({target:ref,role:'from',input:input.occurrence})
      inspections.push({target:ref,role:'from',value:{kind:'point',point:input.point}})
    }
    const roles=!relative?['x','y'] as const:call.operation==='offset'?['dx','dy'] as const:['angle','distance'] as const
    roles.forEach((role,i)=>inspections.push({target:ref,role,value:{kind:'number',value:values[i]!}}))
    const delta=call.operation==='polar'?polar?.original:values
    if(!delta||call.operation==='polar'&&!equal(values,[polar?.angle,polar?.distance]))return
    const point=input?{x:input.point.x+delta[0],y:input.point.y+delta[1]}:{x:a,y:b}
    if(!Number.isFinite(point.x)||!Number.isFinite(point.y))return
    inspections.push({target:ref,role:'result',value:{kind:'point',point}})
    geometry.set(key,{kind:'point',path,point})
    return {point,occurrence:ref}
  }
  function numeric(values:(number|undefined)[]):values is [number,number]{
    return values.length===2&&values.every(v=>Number.isFinite(v))
  }
  const bySite=new Map(children.map(c=>[c.site,c]))
  for(const [start,d] of parent.declarations){
    const call=calls.get(start),init=d.initializer!,binding=checker.getSymbolAtLocation(d.name)
    if(!call||!binding||!ts.isCallExpression(init)||init.typeArguments)return
    if(call.operation==='point'){
      const pub=published(parent,call),values=init.arguments.map(literal)
      if(!pub||!direct(init,checker,'point')||!numeric(values))return
      const producer=record(call,pub,values)
      if(!producer)return
      roots.set(binding,producer)
      continue
    }
    const caller=bySite.get(call.id),arg=init.arguments[0]
    if(!caller||!arg||init.arguments.length!==1||!ts.isObjectLiteralExpression(arg)
      ||arg.properties.length!==params.fields.size)return
    const scalars=new Map<ts.Symbol,number>()
    let origin
    for(const prop of arg.properties){
      if(!ts.isPropertyAssignment(prop)||!ts.isIdentifier(prop.name))return
      const name=prop.name.text,field=params.fields.get(name),value=prop.initializer
      if(!field)return
      if(name===params.base){
        if(!ts.isIdentifier(value))return
        const owner=checker.getSymbolAtLocation(value)
        if(!owner||used.has(owner))return
        origin=roots.get(owner)
        used.add(owner)
      }else{
        const n=literal(value)
        if(n===undefined||!Number.isFinite(n))return
        scalars.set(field,n)
      }
    }
    if(!origin||scalars.size+1!==params.fields.size)return
    let result
    for(const [at,decl] of child.declarations){
      const op=calls.get(at),expr=decl.initializer!,pub=op&&published(child,op)
      if(!op||!pub||!ts.isCallExpression(expr)||!direct(expr,checker,op.operation)
        ||expr.arguments.length!==op.arguments.length)return
      if(op===site){
        const values=[operands.x,operands.y].map((node,i)=>{
          const axis=op.operation==='point'?operands.axes[i]:undefined
          if(axis?.bare)return
          const term=axis?.term??node
          const value=ts.isIdentifier(term)?scalars.get(checker.getSymbolAtLocation(term)!):literal(term)
          if(value===undefined)return
          const signed=axis?.negative?-value:value
          return axis?origin.point[i===0?'x':'y']+signed:signed
        })
        if(!numeric(values))return
        result=record(op,pub,values,caller,op.operation==='point'?undefined:origin)
        if(!result)return
      }else{
        const from=expr.arguments[0],values=expr.arguments.slice(1).map(literal)
        if(!result||op.operation!=='offset'||!from||!ts.isIdentifier(from)
          ||checker.getSymbolAtLocation(from)?.valueDeclaration!==operands.call.parent
          ||!numeric(values)||!record(op,pub,values,caller,result))return
      }
    }
  }
  const childKeys=new Set(children.map(c=>c.key))
  const paths=[...parent.published.values()].flatMap(k=>childKeys.has(k)?
    [...child.published.values()].map(p=>JSON.stringify([k,p])):[JSON.stringify([k])])
  if(targets.length!==children.length||paths.length!==outputs.size||paths.some(k=>!outputs.has(k)))return
  return {targets,outputs:paths.map(k=>outputs.get(k)!),geometry:paths.map(k=>geometry.get(k)),uses,inspections}
}

export function parameterEvidence(roster:NonNullable<ReturnType<typeof parameterRoster>>,e:PointConversionEvidence){
  return !!e&&equal(roster.outputs,e.outputs)&&equal(roster.geometry,e.geometry)
    &&equal(roster.uses,e.uses)&&equal(roster.inspections,e.inspections)
}

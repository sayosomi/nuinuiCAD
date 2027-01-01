import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceOutput, SourceInvocation } from '@nuinuicad/sdk/development'
import { rootCall } from './coordinate-point.ts'
import { sdkValue, unwrapReturnExpression } from './source-sites.ts'
import type { CallSite, SourceSites } from './source-sites.ts'
import type { PointConversionEvidence, PointConversionPlan } from './point-conversion.ts'
import { validInspectionSites } from './source-inspection.ts'
import { sameReferenceOccurrence } from './source-occurrence.ts'

function constants(statement:ts.Statement){
  if(ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const)
    return statement.declarationList.declarations
}

// Accept only a straight-line Part ending in one direct record publication.
export function bodyOf(call:ts.CallExpression,checker:ts.TypeChecker,concise=false){
  const fn=call.arguments[0]
  if(!fn||!(ts.isArrowFunction(fn)||ts.isFunctionExpression(fn)))return
  const statements=ts.isBlock(fn.body)?fn.body.statements:[],last=statements.at(-1)
  const object=last&&ts.isReturnStatement(last)?last.expression:
    concise&&!ts.isBlock(fn.body)?unwrapReturnExpression(fn.body):undefined
  if(!object||!ts.isObjectLiteralExpression(object))return
  const declarations=new Map<number,ts.VariableDeclaration>()
  for(const statement of statements.slice(0,-1)){
    const list=constants(statement)
    if(!list)return
    for(const d of list){
      if(!ts.isIdentifier(d.name)||!d.initializer)return
      declarations.set(d.initializer.getStart(),d)
    }
  }
  const published=new Map<ts.Symbol,string>()
  for(const prop of object.properties){
    if(!(ts.isPropertyAssignment(prop)||ts.isShorthandPropertyAssignment(prop))||!ts.isIdentifier(prop.name))return
    const symbol=ts.isShorthandPropertyAssignment(prop)?checker.getShorthandAssignmentValueSymbol(prop):
      ts.isIdentifier(prop.initializer)?checker.getSymbolAtLocation(prop.initializer):undefined
    if(!symbol)continue
    if(published.has(symbol))return
    published.set(symbol,prop.name.text)
  }
  return {declarations,published,object}
}

// Decide from the containing declaration even if an entire occurrence
// (including its counts and frames) was omitted from the supplied ledger.
export function hasSharedOwner(source:ts.SourceFile,table:SourceSites,site:CallSite){
  const counts=new Map<number,number>()
  for(const call of table.calls){
    if(call.operation!=='part'||call.definition?.file!==site.file)continue
    const start=call.definition.range.start
    counts.set(start,(counts.get(start)??0)+1)
  }
  function contains(node:ts.Node):boolean{
    if(node.pos>site.call.start||node.end<site.call.end)return false
    if(ts.isVariableDeclaration(node)&&(counts.get(node.name.getStart())??0)>1)return true
    return !!ts.forEachChild(node,contains)
  }
  return contains(source)
}

export function sharedOwners(source:ts.SourceFile,checker:ts.TypeChecker,table:SourceSites,site:CallSite,base:CallSite){
  const file=table.identity.entry.file
  if(site.file!==file||base.file!==file||base.operation!=='point'||base.call.end>site.call.start)return
  const parts=sharedParts(source,checker,table)
  if(!parts)return
  const {published,child,root,parent,children}=parts
  const target=published(child,site),origin=published(child,base)
  if(!target||!origin)return
  return {root:root.site.id,parent:parent.definition,child:child.definition,children,target,origin}
}

export function sharedParts(source:ts.SourceFile,checker:ts.TypeChecker,table:SourceSites){
  const file=table.identity.entry.file
  const root=rootCall(source,table,checker)
  if(!root)return
  // SDK definition numbers are allocated in module execution order. Keep
  // this proof closed to two direct definitions and no other module initializers.
  const parts=[]
  for(const statement of source.statements){
    if(ts.isImportDeclaration(statement)&&ts.isStringLiteral(statement.moduleSpecifier)&&statement.moduleSpecifier.text==='@nuinuicad/sdk'
      ||ts.isTypeAliasDeclaration(statement)||ts.isInterfaceDeclaration(statement))continue
    const list=constants(statement)
    if(!list)return
    for(const d of list){
      if(d.name.getStart()===table.entryDefinition?.range.start)continue
      const call=d.initializer
      if(!ts.isIdentifier(d.name)||!call||!ts.isCallExpression(call)||!sdkValue(checker,call.expression,'definePart')
        ||!ts.isVariableStatement(statement)||statement.modifiers?.length)return
      const body=bodyOf(call,checker)
      if(!body)return
      parts.push({...body,call,name:d.name,definition:parts.length+1})
    }
  }
  const parent=parts.find(p=>p.name.getStart()===root.site.definition?.range.start)
  const child=parts.find(p=>p!==parent)
  if(parts.length!==2||!parent||!child)return
  const names=new Set([parent.name.text,child.name.text])
  const allowed=new Set([parent.name,child.name,root.reference])
  const bindings=new Map(table.bindings?.filter(b=>b.file===file).map(b=>[b.name.start,b.id]))
  function published(part:NonNullable<ReturnType<typeof bodyOf>>,call:CallSite){
    const d=part.declarations.get(call.call.start)
    if(!d||!ts.isIdentifier(d.name)||d.initializer?.end!==call.call.end)return
    const binding=bindings.get(d.name.getStart()),symbol=checker.getSymbolAtLocation(d.name)
    if(!binding||!symbol)return
    const key=part.published.get(symbol)
    if(key)return {binding,key}
  }
  const children=[]
  for(const call of table.calls){
    if(call.operation!=='part'||call.id===root.site.id)continue
    if(call.file!==file||call.definition?.file!==file||call.definition.range.start!==child.name.getStart())return
    const publication=published(parent,call),init=parent.declarations.get(call.call.start)?.initializer
    if(!publication||!init||!ts.isCallExpression(init)||init.questionDotToken||!ts.isIdentifier(init.expression)
      ||checker.getSymbolAtLocation(init.expression)!==checker.getSymbolAtLocation(child.name))return
    allowed.add(init.expression)
    children.push({...publication,site:call.id})
  }
  // Also catches shorthand escapes and export specifiers whose symbols
  // need not be the local value symbol.
  function unsafe(node:ts.Node):boolean{
    if(ts.isIdentifier(node)&&names.has(node.text)&&!allowed.has(node))return true
    if(ts.isConditionalExpression(node)||ts.isIterationStatement(node,false)||ts.isIfStatement(node)
      ||ts.isCallExpression(node)&&node.questionDotToken)return true
    return !!ts.forEachChild(node,unsafe)
  }
  if(children.length<2||unsafe(source)||checker.getSymbolAtLocation(root.reference)!==checker.getSymbolAtLocation(parent.name))return
  return {root,parent,child,children,published}
}

type Owners=NonNullable<ReturnType<typeof sharedOwners>>
export function frame(parent:string,definition:number,site:string){
  const component=definition+':'+site
  return {site,definition,ordinal:0,instance:parent+'/'+component.length+':'+component+'#0'}
}

export function sharedOccurrences(owners:Owners,table:SourceSites,e:PointConversionEvidence,site:CallSite,base:CallSite,
  polar:PointConversionPlan['polar']){
  if(polar?.requiresConfirmation||!Array.isArray(e.outputs)||!Array.isArray(e.uses)||!Array.isArray(e.geometry)
    ||!validInspectionSites(table,e.inspections))return
  const n=owners.children.length,root=frame('entry',owners.parent,owners.root)
  const validPath=(o:{path:readonly string[]})=>Array.isArray(o.path)&&o.path.length>0&&o.path.every(key=>typeof key==='string')
  if(!e.outputs.every(validPath)||!e.geometry.every(validPath))return
  const paths=new Set(e.outputs.map(o=>JSON.stringify(o.path)))
  const geometry=new Map(e.geometry.map(g=>[JSON.stringify(g.path),g]))
  if(paths.size!==e.outputs.length||geometry.size!==e.geometry.length||e.geometry.some(g=>!paths.has(JSON.stringify(g.path))))return
  const participating=(o:SourceInvocation)=>o.site===site.id||o.site===base.id
  const outputs=e.outputs.filter(participating),rows=e.inspections.filter(r=>participating(r.target))
  const uses=e.uses.filter(u=>participating(u.target))
  if(outputs.length!==2*n||rows.length!==n*(site.arguments.length+4)||uses.length!==(site.operation==='point'?0:n))return
  const byPath=new Map(outputs.map(o=>[JSON.stringify(o.path),o]))
  const inspections=new Map(rows.map(r=>[JSON.stringify([r.target.site,r.target.instance,r.role]),r]))
  const from=new Map(uses.map(u=>[u.target.instance,u]))
  const pairs=[]
  const directBindings=new Set([owners.target.binding,owners.origin.binding])
  if(e.outputs.some((o:SourceOutput)=>!participating(o)&&o.bindings?.some(b=>directBindings.has(b.binding))))return
  for(const child of owners.children){
    const leaf=frame(root.instance,owners.child,child.site),frames=[root,leaf],instance=leaf.instance
    function read(call:CallSite,publication:Owners['target']){
      const path=[child.key,publication.key],key=JSON.stringify(path),output=byPath.get(key),g=geometry.get(key)
      const occurrence={instance,frames,site:call.id,ordinal:0,projection:'result' as const}
      const direct={binding:publication.binding,instance,frames,ordinal:0,count:1,totalCount:n,members:[]}
      const outer={binding:child.binding,instance:root.instance,frames:[root],ordinal:0,count:1,totalCount:1,members:[publication.key]}
      if(!output||!equal(output,{...occurrence,path,bindings:[direct,outer]})||g?.kind!=='point')return
      function value(role:string){
        const row=inspections.get(JSON.stringify([call.id,instance,role]))
        if(row&&sameReferenceOccurrence(row.target,occurrence)&&Object.keys(row).length===3)return row.value
      }
      const result=value('result')
      if(result?.kind!=='point'||!equal(g.point,result.point))return
      const [a,b]=call.operation==='point'?['x','y'] as const:call.operation==='offset'?['dx','dy'] as const:['angle','distance'] as const
      const x=value(a),y=value(b)
      if(x?.kind!=='number'||y?.kind!=='number')return
      if(call.operation==='point'&&!equal(result.point,{x:x.value,y:y.value}))return
      return {output,occurrence,point:result.point,operands:[x.value,y.value],input:value('from')}
    }
    const a=read(base,owners.origin),b=read(site,owners.target)
    if(!a||!b)return
    if(site.operation!=='point'){
      if(!equal(from.get(instance),{target:b.occurrence,role:'from',input:a.occurrence})
        ||b.input?.kind!=='point'||!equal(b.input.point,a.point))return
    }
    if(polar&&(site.operation==='polar'&&!equal(b.operands,[polar.angle,polar.distance])
      ||site.operation==='offset'&&!equal(b.operands,polar.original)))return
    const delta=polar?.original??(site.operation==='offset'?b.operands:undefined)
    if(delta&&!equal(b.point,{x:a.point.x+delta[0]!,y:a.point.y+delta[1]!}))return
    pairs.push({base:a,target:b})
  }
  return pairs
}

export function sharedRoster(owners:Owners,table:SourceSites,e:PointConversionEvidence,site:CallSite,base:CallSite,
  polar:PointConversionPlan['polar'],observed?:SourceOutput){
  const pairs=sharedOccurrences(owners,table,e,site,base,polar)
  return (observed?pairs?.find(p=>equal(p.target.output,observed)):pairs?.[0])?.target.output
}

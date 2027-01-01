import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import type { SourceInvocation } from '@nuinuicad/sdk/development'
import { rootCall } from './coordinate-point.ts'
import { bodyOf, frame } from './shared-conversion.ts'
import { AUTHOR, programReferenceExpressions, sdkValue } from './source-sites.ts'
import type { CallSite, SourceSites } from './source-sites.ts'
import type { PointConversionEvidence } from './point-conversion.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'

// Close the definition order and the caller census over the two direct Parts.
// A saved provider executes before the entry module, irrespective of file names.
export function qualifiedOwners(source:ts.SourceFile,program:ts.Program,table:SourceSites,sites:readonly CallSite[],
  childSymbol:ts.Symbol,child:ts.VariableDeclaration){
  const checker=program.getTypeChecker(),file=table.identity.entry.file
  const root=rootCall(source,table,checker)
  const ids=new Set(sites.map(s=>s.id))
  if(!root||!sites.length||ids.size!==sites.length||sites.some(s=>s.file!==file||!table.calls.includes(s)
    ||s.operation!==sites[0]!.operation||!['point','offset','polar'].includes(s.operation)))return
  const parent=checker.getSymbolAtLocation(root.reference)?.valueDeclaration
  if(!parent||child===parent||!ts.isVariableDeclaration(parent))return
  const provider=child.getSourceFile(),parts=[]
  for(const module of new Set([provider,source])){
    for(const statement of module.statements){
      if(ts.isInterfaceDeclaration(statement)||ts.isTypeAliasDeclaration(statement))continue
      if(ts.isImportDeclaration(statement)&&ts.isStringLiteral(statement.moduleSpecifier)
        &&(statement.moduleSpecifier.text==='@nuinuicad/sdk'||module===source&&provider!==source
          &&checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration===provider))continue
      if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))return
      for(const d of statement.declarationList.declarations){
        if(module===source&&d.name.getStart()===table.entryDefinition?.range.start)continue
        if(d!==parent&&d!==child||!ts.isIdentifier(d.name)||!d.initializer||!ts.isCallExpression(d.initializer)
          ||d.initializer.questionDotToken||!sdkValue(checker,d.initializer.expression,'definePart'))return
        const body=bodyOf(d.initializer,checker,d===child)
        if(!body)return
        parts.push({...body,d,definition:parts.length+1})
      }
    }
  }
  const outer=parts.find(p=>p.d===parent),inner=parts.find(p=>p.d===child)
  if(!outer||!inner)return
  function publication(part:NonNullable<ReturnType<typeof bodyOf>>,call:CallSite){
    const d=part.declarations.get(call.call.start)
    if(!d||!ts.isIdentifier(d.name)||d.initializer?.end!==call.call.end)return
    const value=checker.getSymbolAtLocation(d.name)
    const binding=table.bindings?.find(b=>b.file===call.file&&b.name.start===d.name.getStart()&&equal(b.initializer,call.call))
    if(value&&binding)return {binding:binding.id,key:part.published.get(value)}
  }
  const targets:{site:CallSite;key:string;binding:string;exclusiveTarget:boolean;resolve:NonNullable<ReturnType<typeof programReferenceExpressions>>}[]=[]
  for(const site of sites){
    const resolve=programReferenceExpressions(table,program,file,site.call.start)
    const target=publication(outer,site)
    if(!target?.key||!resolve)return
    // A returned scalar can read the target without producing a geometry use.
    // Only the direct return may observe a potentially rounded replacement.
    const declaration=outer.declarations.get(site.call.start)!
    const targetSymbol=checker.getSymbolAtLocation(declaration.name)
    const returned=outer.object.properties.find(p=>p.name&&ts.isIdentifier(p.name)&&p.name.text===target.key)
    function readsTarget(node:ts.Node):boolean{
      if(node===returned||node===declaration.name)return false
      if(ts.isIdentifier(node)){
        const value=ts.isShorthandPropertyAssignment(node.parent)?checker.getShorthandAssignmentValueSymbol(node.parent):
          checker.getSymbolAtLocation(node)
        return value===targetSymbol
      }
      return !!ts.forEachChild(node,readsTarget)
    }
    const exclusiveTarget=!!targetSymbol&&!!returned&&!readsTarget(parent)
    targets.push({site,key:target.key,binding:target.binding,exclusiveTarget,resolve})
  }
  const children:{site:string;key:string;binding:string}[]=[]
  const callers=new Map<ts.Expression,typeof children[number]>()
  for(const c of table.calls){
    if(c.operation!=='part'||c.id===root.site.id)continue
    const pub=publication(outer,c),init=outer.declarations.get(c.call.start)?.initializer
    if(!pub?.key||c.file!==file||!init||!ts.isCallExpression(init)||init.questionDotToken||!ts.isIdentifier(init.expression)
      ||checker.getSymbolAtLocation(init.expression)!==childSymbol||c.definition?.file!==provider.fileName.slice(AUTHOR.length)
      ||c.definition.range.start!==child.name.getStart())return
    const item={site:c.id,key:pub.key,binding:pub.binding}
    children.push(item)
    callers.set(init,item)
  }
  // A const initializer may still run arbitrary code. Exclude nested callbacks,
  // mutation and calls outside the instrumented straight-line construction.
  const known=new Map(table.calls.map(c=>[JSON.stringify([c.file,c.call.start]),c]))
  function indirect(node:ts.Node):boolean{
    if(ts.isCallExpression(node)){
      const key=JSON.stringify([node.getSourceFile().fileName.slice(AUTHOR.length),node.getStart()])
      if(node.questionDotToken||known.get(key)?.call.end!==node.end)return true
    }
    if(ts.isFunctionLike(node)||ts.isConditionalExpression(node)||ts.isNewExpression(node)||ts.isDeleteExpression(node)
      ||ts.isPostfixUnaryExpression(node)||ts.isPrefixUnaryExpression(node)&&
        (node.operator===ts.SyntaxKind.PlusPlusToken||node.operator===ts.SyntaxKind.MinusMinusToken)
      ||ts.isBinaryExpression(node)&&node.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&node.operatorToken.kind<=ts.SyntaxKind.LastAssignment)return true
    return !!ts.forEachChild(node,indirect)
  }
  for(const part of [inner,outer]){
    if(indirect(part.object)||[...part.declarations.values()].some(d=>indirect(d.initializer!)))return
  }
  const producers=[]
  for(const c of table.calls){
    if(c.operation==='part'||ids.has(c.id))continue
    const inChild=c.file===provider.fileName.slice(AUTHOR.length)&&c.call.start>=child.getStart()&&c.call.end<=child.end
    if(!inChild&&(c.file!==file||c.call.start<parent.getStart()||c.call.end>parent.end))return
    if(!(inChild?['point','segment','bezier']:['point','offset','segment','bezier']).includes(c.operation)
      ||c.operation==='point'&&c.arguments.length!==2||c.operation==='offset'&&c.arguments.length!==3)return
    const part=inChild?inner:outer,pub=publication(part,c)
    const inline=part.object.properties.find(p=>ts.isPropertyAssignment(p)&&p.initializer.getStart()===c.call.start&&p.initializer.end===c.call.end)
    const key=pub?.key??inline?.name?.getText()
    const inputs=[]
    if(c.operation!=='point'){
      for(const arg of c.arguments){
        const expectedInput=c.operation==='offset'?arg.role==='from':arg.role==='start'||arg.role==='end'
        if(!expectedInput){
          if(c.operation==='offset'&&['dx','dy'].includes(arg.role)||c.operation==='bezier'&&['startAngle','startLength','endAngle','endLength'].includes(arg.role))continue
          return
        }
        const binding=arg.definition&&table.bindings?.find(b=>b.file===c.file&&equal(b.name,arg.definition!.range))
        // The edited root point remains the same authored declaration after
        // a relative rewrite. Direct ordinary downstream consumers can use
        // it, without admitting arbitrary other origin chains or nested Parts.
        const input=table.calls.find(v=>v.file===c.file&&(v.operation==='point'||!inChild&&ids.has(v.id))&&equal(v.call,binding?.initializer??arg.value))
        if(!input)return
        inputs.push({role:arg.role,site:input.id})
      }
    }
    producers.push({call:c,inChild,key,binding:pub?.binding,inputs})
  }
  const publications=targets.map(({site,key,binding,exclusiveTarget})=>({site,key,binding,exclusiveTarget}))
  const common={children,producers,root:root.site.id,parent:outer.definition,child:inner.definition}
  return (receiver:ts.Declaration|undefined,member:string,projection:string)=>{
    if(!receiver||!ts.isVariableDeclaration(receiver)||!ts.isIdentifier(receiver.name)||!receiver.initializer
      ||receiver.getSourceFile()!==source
      ||outer.declarations.get(receiver.initializer.getStart())!==receiver)return
    // Only exact initializer nodes from the closed single-definition roster qualify.
    const caller=callers.get(receiver.initializer)
    const members=projection==='result'?[member]:[member,projection]
    const expression=[receiver.name.getText(),...members].join('.')
    if(!caller||!targets.every(({site,resolve})=>receiver.end<=site.call.start&&
      resolve([{binding:caller.binding,members}]).some(r=>r.sequentialInitialization&&r.expression===expression)))return
    const base=common.producers.find(p=>p.inChild&&p.key===member)?.call
    if(!base||(base.operation==='point')!==(projection==='result'))return
    return {...common,base,projection,caller,member,targets:publications}
  }
}

type ResolveQualified=NonNullable<ReturnType<typeof qualifiedOwners>>
export type QualifiedOwners=NonNullable<ReturnType<ResolveQualified>>

// Match every publication, including the unselected siblings, before isolating
// one invocation for the ordinary singleton origin proof.
export function qualifiedLanes(q:QualifiedOwners,e:PointConversionEvidence){
  const root=frame('entry',q.parent,q.root)
  const instance={instance:root.instance,frames:[root],ordinal:0}
  const outputs=new Map(e.outputs.map(o=>[JSON.stringify(o.path),o]))
  const geometryByPath=new Map(e.geometry.map(g=>[JSON.stringify(g.path),g]))
  // Every admitted site runs once per frame. Reject collisions before lookup
  // and still compare the entire occurrence, including its enclosing frames.
  const slot=(o:SourceInvocation,role:string)=>JSON.stringify([o.site,o.instance,role])
  const inspections=new Map(e.inspections.map(r=>[slot(r.target,r.role),r]))
  const operands=new Map(e.uses.map(u=>[slot(u.target,u.role),u]))
  if(inspections.size!==e.inspections.length||operands.size!==e.uses.length)return
  function valueOf(o:SourceInvocation,role:string){
    const row=inspections.get(slot(o,role))
    if(row&&equal(row.target,o))return row.value
  }
  let count=0,rows=0,uses=0
  for(const {site,key,binding} of q.targets){
    const target={...instance,site:site.id,projection:'result' as const}
    const path=[key]
    if(!equal(outputs.get(JSON.stringify(path)),{...target,path,bindings:[
      {...instance,binding,count:1,totalCount:1,members:[]}
    ]}))return
    if(site.operation!=='point'){
      uses++
      const leaf=frame(root.instance,q.child,q.caller.site)
      const input={site:q.base.id,instance:leaf.instance,frames:[root,leaf],ordinal:0,projection:q.projection}
      if(!equal(operands.get(slot(target,'from')),{target,role:'from',input}))return
    }
    count++
    rows+=site.arguments.length+1
  }
  if(e.inspections.some(r=>Object.keys(r).length!==3))return
  for(const child of [undefined,...q.children]){
    const leaf=child&&frame(root.instance,q.child,child.site)
    const local=leaf?{instance:leaf.instance,frames:[root,leaf],ordinal:0}:instance
    for(const {call,key,binding,inputs,inChild} of q.producers){
      if(inChild!==!!child)continue
      const occurrence={...local,site:call.id,projection:'result' as const}
      const read=(role:string)=>valueOf(occurrence,role)
      const result=read('result')
      rows+=call.arguments.length+1
      if(call.operation==='point'){
        if(result?.kind!=='point'||!equal(read('x'),{kind:'number',value:result.point.x})
          ||!equal(read('y'),{kind:'number',value:result.point.y}))return
      }else if(call.operation==='offset'){
        if(result?.kind!=='point'||inputs.length!==1||inputs[0]!.role!=='from')return
        const input={...occurrence,site:inputs[0]!.site},from=read('from'),dx=read('dx'),dy=read('dy')
        if(from?.kind!=='point'||dx?.kind!=='number'||dy?.kind!=='number'||!equal(valueOf(input,'result'),from)
          ||!equal(operands.get(slot(occurrence,'from')),{target:occurrence,role:'from',input})
          ||!equal(result.point,{x:from.point.x+dx.value,y:from.point.y+dy.value}))return
        uses++
      }else{
        if(result?.kind!=='path'||result.pathKind!==call.operation||inputs.length!==2)return
        if(call.arguments.some(a=>a.role!=='start'&&a.role!=='end'&&read(a.role)?.kind!=='number'))return
        for(const {role,site:inputSite} of inputs){
          const input={...occurrence,site:inputSite}
          const value=read(role)
          if(role!=='start'&&role!=='end'||value?.kind!=='point'||!equal(result[role],value.point)
            ||!equal(operands.get(slot(occurrence,role)),{target:occurrence,role,input})
            ||!equal(valueOf(input,'result'),value))return
          uses++
        }
      }
      if(!key)continue
      for(const projection of result.kind==='point'?['result'] as const:['result','start','end'] as const){
        const members=projection==='result'?[]:[projection],path=child?[child.key,key,...members]:[key,...members]
        const bindings=[
          ...(binding?[{...local,binding,count:1,totalCount:child?q.children.length:1,members}]:[]),
          ...(child?[{...instance,binding:child.binding,count:1,totalCount:1,members:[key,...members]}]:[])
        ]
        const geometry=geometryByPath.get(JSON.stringify(path))
        if(!geometry||!equal(geometry.path,path)||!equal(outputs.get(JSON.stringify(path)),{...occurrence,projection,path,bindings}))return
        if(result.kind==='path'&&projection==='result'){
          if(geometry.kind!==result.pathKind||!validCanvasGeometry({...result,kind:result.pathKind},[{...geometry,path:[]}]))return
        }else{
          const point=result.kind==='point'?result.point:projection==='result'?undefined:result[projection]
          if(!equal(geometry,{kind:'point',path,point}))return
        }
        count++
      }
    }
  }
  if(count!==e.outputs.length||count!==e.geometry.length||rows!==e.inspections.length||uses!==e.uses.length)return
  function byCaller<T>(items:readonly T[],key:(item:T)=>string|undefined){
    const groups=new Map<string,T[]>()
    for(const item of items){
      const id=key(item)
      if(id===undefined)continue
      const group=groups.get(id)??[]
      group.push(item)
      groups.set(id,group)
    }
    return groups
  }
  const outputsByCaller=byCaller(e.outputs,o=>o.frames[1]?.site)
  const inspectionsByCaller=byCaller(e.inspections,r=>r.target.frames[1]?.site)
  return (choice:QualifiedOwners)=>{
    // Relative targets proved a specific "from". Only absolute choices from
    // this exact closed roster can share the census across different origins.
    if(choice!==q&&(q.targets[0]!.site.operation!=='point'||choice.targets!==q.targets))return
    const caller=choice.caller.site
    return {...e,outputs:outputsByCaller.get(caller)??[],inspections:inspectionsByCaller.get(caller)??[]}
  }
}

// Bind one lazy census to one evidence object. evidenceFor validates the
// inspection payload before the first lookup, including on fresh proposals.
export function qualifiedEvidence(q:QualifiedOwners|undefined,e:PointConversionEvidence){
  if(!q)return
  let lanes:ReturnType<typeof qualifiedLanes>
  return (site:CallSite,current:PointConversionEvidence)=>{
    if(current!==e||!q.targets.some(t=>equal(t.site,site)))return
    lanes??=qualifiedLanes(q,e)
    return lanes?.(q)
  }
}

import ts from 'typescript'
import type {SelectivePlan} from './contracts.ts'
import {authorPath,sdkValue} from './source-sites.ts'

export type ColdComputedTopology=Readonly<{
  binding:string;site:string;slot:string;rootSite:string;file:string;
  slots:readonly string[];producers:readonly string[];
  producerSlots:readonly Readonly<{site:string;slot:string}>[];reads:readonly Readonly<{consumer:string|null;slot:string;count:number}>[]
}>

// First admission slice only. Reuse the actual compiler Program and source
// table, not a second expression evaluator. The target closure is restricted
// to plain numeric expressions and direct local point/offset SDK calls.
// The result is a compiler planning record, not a runtime or edit authority.
export function coldComputedTopology(program:ts.Program,plan:SelectivePlan,file:string,offset:number):ColdComputedTopology|undefined{
  const sites=plan.sourceObservationSites
  if(!sites||plan.motion||plan.presentationSites||plan.sourceGroups?.length||plan.layerPresentation||
    file!==plan.identity.entry.file||!Number.isSafeInteger(offset))return
  const source=program.getSourceFiles().filter(f=>authorPath(f.fileName)!==undefined)
  if(source.length!==1||authorPath(source[0]!.fileName)!==file)return
  const sf=source[0]!,checker=program.getTypeChecker()
  const call=(node:ts.Expression|undefined,op:string):node is ts.CallExpression=>
    !!node&&ts.isCallExpression(node)&&!node.questionDotToken&&ts.isIdentifier(node.expression)&&!!sdkValue(checker,node.expression,op)
  const draw=(node:ts.CallExpression)=>{
    const arg=node.arguments[0]
    if(node.arguments.length!==1||!arg||!ts.isObjectLiteralExpression(arg)||arg.properties.length!==1)return
    const prop=arg.properties[0]!
    return ts.isPropertyAssignment(prop)&&ts.isIdentifier(prop.name)&&prop.name.text==='draw'&&
      ts.isArrowFunction(prop.initializer)&&prop.initializer.parameters.length===0?prop.initializer:undefined
  }
  const entry=sf.statements.flatMap(stmt=>ts.isVariableStatement(stmt)?[...stmt.declarationList.declarations]:[])
    .find(d=>ts.isIdentifier(d.name)&&d.name.text===plan.identity.entry.exportName)
  if(!entry||!call(entry.initializer,'canvas'))return
  const entryDraw=draw(entry.initializer)
  if(!entryDraw||!ts.isCallExpression(entryDraw.body)||entryDraw.body.questionDotToken||
    !ts.isIdentifier(entryDraw.body.expression)||entryDraw.body.arguments.length!==1)return
  const rootArg=entryDraw.body.arguments[0]!
  if(!ts.isObjectLiteralExpression(rootArg)||rootArg.properties.length)return
  const rootDecl=checker.getSymbolAtLocation(entryDraw.body.expression)?.valueDeclaration
  if(!rootDecl||!ts.isVariableDeclaration(rootDecl)||rootDecl.getSourceFile()!==sf||!call(rootDecl.initializer,'definePart'))return
  // One root declaration and one selected Canvas only. No unrelated
  // module initializer is allowed to run even before target registration.
  if(sf.statements.some(stmt=>!ts.isImportDeclaration(stmt)&&!ts.isTypeAliasDeclaration(stmt)&&!ts.isInterfaceDeclaration(stmt)&&
    (!ts.isVariableStatement(stmt)||stmt.declarationList.declarations.some(d=>d!==rootDecl&&d!==entry))))return
  const rootDraw=draw(rootDecl.initializer)
  if(!rootDraw||!ts.isBlock(rootDraw.body))return
  const rootSite=sites.calls.find(row=>row.file===file&&row.operation==='part'&&row.call.start===entryDraw.body.getStart(sf)&&row.call.end===entryDraw.body.end)
  if(!rootSite||rootSite.id!==file+':'+entryDraw.body.getStart(sf))return
  const statements=rootDraw.body.statements,last=statements.at(-1)
  if(!last||!ts.isReturnStatement(last)||!last.expression||!ts.isObjectLiteralExpression(last.expression))return
  const locals=new Set<ts.VariableDeclaration>()
  for(const stmt of statements.slice(0,-1)){
    if(!ts.isVariableStatement(stmt)||!(stmt.declarationList.flags&ts.NodeFlags.Const))return
    for(const d of stmt.declarationList.declarations){if(!ts.isIdentifier(d.name)||!d.initializer)return;locals.add(d)}
  }
  const hits=(sites.bindings??[]).filter(b=>b.file===file&&b.computed&&b.name.start<=offset&&offset<=b.name.end)
  if(hits.length!==1)return
  const binding=hits[0]!,candidate=binding.computed!
  if(!('site' in candidate)||candidate.kind!=='point')return
  const paths=plan.sourceUniquePaths?.filter(row=>row.site===candidate.site)
  if(paths?.length!==1||paths[0]!.frames.length!==1||paths[0]!.frames[0]!==rootSite.id)return
  const target=[...locals].find(node=>node.name.getStart(sf)===binding.name.start)
  if(!target?.initializer||binding.id!==file+':binding:'+target.name.getStart(sf)||target.initializer.getStart(sf)!==binding.initializer.start||target.initializer.end!==binding.initializer.end||candidate.site!==file+':'+target.initializer.getStart(sf))return
  const slotOf=(node:ts.Node)=>file+':'+node.getStart(sf)+'-'+node.end
  const slots=new Set<string>(),producers=new Set<string>(),active=new Set<ts.VariableDeclaration>(),seen=new Set<ts.VariableDeclaration>()
  const producerSlots:{site:string;slot:string}[]=[],edges=new Map<string,{consumer:string|null;slot:string;count:number}>()
  let consumer:string|null=null
  function read(slot:string){
    const key=JSON.stringify([consumer,slot]),row=edges.get(key)
    if(row)row.count++;else edges.set(key,{consumer,slot,count:1})
  }
  const knownSlots=new Set(plan.slots)
  const slot=(node:ts.Node)=>{const key=slotOf(node);if(!knownSlots.has(key))return false;slots.add(key);return true}
  const arithmetic=new Set([ts.SyntaxKind.PlusToken,ts.SyntaxKind.MinusToken,ts.SyntaxKind.AsteriskToken,ts.SyntaxKind.SlashToken,ts.SyntaxKind.PercentToken,ts.SyntaxKind.AsteriskAsteriskToken])
  const expression=(node:ts.Expression):boolean=>{
    if(ts.isNumericLiteral(node))return Number.isFinite(Number(node.text.replaceAll('_','')))
    if(ts.isParenthesizedExpression(node))return expression(node.expression)
    if(ts.isPrefixUnaryExpression(node))return (node.operator===ts.SyntaxKind.PlusToken||node.operator===ts.SyntaxKind.MinusToken)&&expression(node.operand)
    if(ts.isBinaryExpression(node))return arithmetic.has(node.operatorToken.kind)&&expression(node.left)&&expression(node.right)
    if(ts.isIdentifier(node)){
      const d=checker.getSymbolAtLocation(node)?.valueDeclaration
      return !!d&&ts.isVariableDeclaration(d)&&visit(d)
    }
    if(ts.isObjectLiteralExpression(node))return node.properties.every(prop=>{
      if(!ts.isPropertyAssignment(prop)||!ts.isIdentifier(prop.name)||!slot(prop))return false
      const key=slotOf(prop),prior=consumer;read(key);consumer=key
      try{return expression(prop.initializer)}finally{consumer=prior}
    })
    return false
  }
  function visit(d:ts.VariableDeclaration):boolean{
    if(active.has(d)||!locals.has(d)||!d.initializer||!slot(d.initializer))return false
    const key=slotOf(d.initializer);read(key)
    if(seen.has(d))return true
    const prior=consumer;consumer=key
    active.add(d)
    const init=d.initializer
    let okay:boolean
    if(call(init,'point')||call(init,'offset')){
      const site=sites!.calls.find(row=>row.file===file&&row.call.start===init.getStart(sf)&&row.call.end===init.end&&(row.operation==='point'||row.operation==='offset'))
      okay=!!site&&site.id===file+':'+init.getStart(sf)&&init.arguments.every(expression)
      if(okay){producers.add(site!.id);producerSlots.push({site:site!.id,slot:key})}
    }else okay=!ts.isIdentifier(init)&&expression(init)
    active.delete(d);consumer=prior
    if(okay)seen.add(d)
    return okay
  }
  if(!visit(target)||!producers.has(candidate.site))return
  return {binding:binding.id,site:candidate.site,slot:slotOf(target.initializer),rootSite:rootSite.id,file,
    slots:[...slots].sort(),producers:[...producers].sort(),producerSlots,reads:[...edges.values()]}
}

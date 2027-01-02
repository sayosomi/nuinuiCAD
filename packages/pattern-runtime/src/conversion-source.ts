import ts from 'typescript'
import { indexedOrigin } from './indexed-conversion.ts'
import { qualifiedOwners } from './qualified-conversion.ts'
import { polarConversionWitness } from '@nuinuicad/sdk/development'
import { AUTHOR, programReferenceExpressions, sdkValue } from './source-sites.ts'
import type { CallSite, SourceSites, ArgumentEdit } from './source-sites.ts'

export type PointOperation='point'|'offset'|'polar'
type Pair=readonly [number,number]
const roles={point:['x','y'],offset:['dx','dy'],polar:['angle','distance']} as const
const spelling=(n:number)=>Object.is(n,-0)?'-0':String(n)

// Same absolute tolerance as the legacy polar proof. Other conversion
// owners must still apply their own signed-component/occurrence proof.
export function withinConversionTolerance(a:number,b:number){
  return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9
}
export function admissible(a:number,b:number){
  return withinConversionTolerance(a,b)&&
    (Object.is(a,b)||b!==0&&(a===0?Object.is(a,-0)?b<0:b>0:Math.sign(a)===Math.sign(b)))
}

export function polarChange(values:Pair,reverse:boolean,module:WebAssembly.Module,normalize=false){
  const [a,b]=values
  const degrees=Math.atan2(b,a)*180/Math.PI
  const angle=reverse?a:!normalize?degrees:a===0&&b===0?0:degrees<0?degrees+360:degrees||0
  const distance=reverse?b:Math.hypot(a,b)
  const radians=angle*Math.PI/180
  const reference:Pair=[Math.cos(radians)*distance,Math.sin(radians)*distance]
  if(![...values,angle,distance,...reference].every(Number.isFinite))return
  let native:Pair
  try{native=polarConversionWitness(module,angle,distance)}catch{return}
  const xy=reverse?reference:values
  const original=reverse?native:xy,proposed=reverse?xy:native
  if(!original.every((n,i)=>admissible(n,proposed[i]!)&&(reverse||admissible(n,reference[i]!))))return
  return {original,proposed,reference,angle,distance,
    requiresConfirmation:original.some((n,i)=>!Object.is(n,proposed[i])||!Object.is(reference[i],xy[i]))}
}

export function literal(node:ts.Expression):number|undefined{
  if(ts.isParenthesizedExpression(node))return literal(node.expression)
  if(ts.isNumericLiteral(node))return Number(node.text)
  if(ts.isPrefixUnaryExpression(node)&&ts.isNumericLiteral(node.operand)){
    if(node.operator===ts.SyntaxKind.MinusToken)return -Number(node.operand.text)
    if(node.operator===ts.SyntaxKind.PlusToken)return Number(node.operand.text)
  }
}

function baseReference(node:ts.Expression,checker:ts.TypeChecker,table:SourceSites){
  // TypeScript with noUncheckedIndexedAccess requires an explicit
  // non-null assertion for an arithmetic tuple index. It does not grant
  // authority: the exact immutable tuple and bounded index are proved below.
  const access=ts.isNonNullExpression(node)?node.expression:node
  if(ts.isElementAccessExpression(access)&&!access.questionDotToken&&ts.isIdentifier(access.expression))
    return {root:access.expression,access,authoredAccess:node,projection:'result' as const,member:undefined}
  if(ts.isIdentifier(node))return {root:node,projection:'result' as const,member:undefined}
  if(!ts.isPropertyAccessExpression(node)||node.questionDotToken||!ts.isIdentifier(node.name))return
  const projection=node.name.text,receiver=node.expression
  if(ts.isIdentifier(receiver)){
    // A Part may publish a Point named start/end/center. Only use those
    // spellings as path projections when the receiver is not a direct
    // compiler-owned Part invocation; the qualified owner proof still
    // independently verifies the exact binding and public member receipt.
    const declaration=checker.getSymbolAtLocation(receiver)?.valueDeclaration
    const part=declaration&&ts.isVariableDeclaration(declaration)&&declaration.initializer&&ts.isCallExpression(declaration.initializer)
      &&table.calls.some(c=>c.operation==='part'&&c.file===declaration.getSourceFile().fileName.slice(AUTHOR.length)
        &&c.call.start===declaration.initializer!.getStart()&&c.call.end===declaration.initializer!.end)
    if(!part&&(projection==='start'||projection==='end'||projection==='center'))return {root:receiver,projection,member:undefined} as const
    return {root:receiver,projection:'result' as const,member:projection}
  }
  if((projection==='start'||projection==='end')&&ts.isPropertyAccessExpression(receiver)&&!receiver.questionDotToken
    &&ts.isIdentifier(receiver.expression)&&ts.isIdentifier(receiver.name))
    return {root:receiver.expression,projection,member:receiver.name.text} as const
}

function relative(node:ts.Expression,axis:string,checker:ts.TypeChecker,table:SourceSites){
  if(ts.isPropertyAccessExpression(node)&&!node.questionDotToken&&node.name.text===axis){
    const base=baseReference(node.expression,checker,table)
    if(base)return {base,bare:true as const}
  }
  if(!ts.isBinaryExpression(node)||!ts.isPropertyAccessExpression(node.left)||node.left.questionDotToken
    ||node.left.name.text!==axis)return
  const base=baseReference(node.left.expression,checker,table)
  if(!base)return
  const sign=node.operatorToken.kind
  if(sign!==ts.SyntaxKind.PlusToken&&sign!==ts.SyntaxKind.MinusToken)return
  return {base,bare:false as const,term:node.right,negative:sign===ts.SyntaxKind.MinusToken,operator:node.operatorToken}
}

export function destinationName(source:ts.SourceFile,checker:ts.TypeChecker,call:ts.CallExpression,to:PointOperation){
  const callee=call.expression
  if(ts.isPropertyAccessExpression(callee)&&ts.isIdentifier(callee.expression)&&!callee.questionDotToken){
    const owner=checker.getSymbolAtLocation(callee.expression)?.declarations?.[0]
    if(owner&&ts.isNamespaceImport(owner))return {node:callee.name,name:to}
  }
  if(!ts.isIdentifier(callee))return
  const names:string[]=[]
  for(const statement of source.statements){
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier)
      ||statement.moduleSpecifier.text!=='@nuinuicad/sdk'||statement.importClause?.isTypeOnly)continue
    const bindings=statement.importClause?.namedBindings
    if(!bindings||!ts.isNamedImports(bindings))continue
    for(const binding of bindings.elements){
      if(binding.isTypeOnly||(binding.propertyName??binding.name).text!==to)continue
      if(checker.resolveName(binding.name.text,call,ts.SymbolFlags.Value,false)===checker.getSymbolAtLocation(binding.name))
        names.push(binding.name.getText(source))
    }
  }
  if(names.length===1)return {node:callee,name:names[0]!}
}

export function expressionAt(call:ts.CallExpression,start:number){
  const first=call.arguments[0]
  if(first&&ts.isObjectLiteralExpression(first)){
    for(const p of first.properties){
      const value=ts.isPropertyAssignment(p)?p.initializer:ts.isShorthandPropertyAssignment(p)?p.name:undefined
      if(value?.getStart()===start)return value
    }
  }
  return call.arguments.find(arg=>arg.getStart()===start)
}

// Only follow edges already resolved by the author Program. A cycle can
// expose a partially initialized module even for a direct named export.
function completeImports(program:ts.Program,source:ts.SourceFile){
  const checker=program.getTypeChecker()
  const active=new Set<ts.SourceFile>(),done=new Set<ts.SourceFile>()
  function visit(file:ts.SourceFile):boolean{
    if(done.has(file))return true
    if(active.has(file)||!file.fileName.startsWith(AUTHOR)||program.getSyntacticDiagnostics(file).length
      ||program.getSemanticDiagnostics(file).length)return false
    active.add(file)
    function invalidEdge(node:ts.Node):boolean{
      const spec=ts.isImportDeclaration(node)||ts.isExportDeclaration(node)?node.moduleSpecifier:
        ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword?node.arguments[0]:
        ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)?node.argument.literal:undefined
      if(!spec)return ts.forEachChild(node,invalidEdge)??false
      if(ts.isStringLiteral(spec)&&spec.text==='@nuinuicad/sdk')return false
      const child=checker.getSymbolAtLocation(spec)?.valueDeclaration
      return !child||!ts.isSourceFile(child)||!visit(child)
    }
    if(invalidEdge(file))return false
    active.delete(file)
    done.add(file)
    return true
  }
  const entry=program.getSourceFile(program.getRootFileNames()[0]!)
  return !!entry&&visit(entry)&&done.has(source)
}

function importedConstructor(program:ts.Program,symbol:ts.Symbol,operation:'point'|'definePart'){
  const checker=program.getTypeChecker()
  const binding=symbol.declarations?.[0]
  if(!binding||symbol.declarations?.length!==1||!ts.isImportSpecifier(binding)||binding.isTypeOnly
    ||binding.propertyName&&!ts.isIdentifier(binding.propertyName))return
  const clause=binding.parent.parent
  if(clause.isTypeOnly||!ts.isImportDeclaration(clause.parent))return
  const spec=clause.parent.moduleSpecifier
  if(!ts.isStringLiteral(spec)||!(spec.text.startsWith('./')||spec.text.startsWith('../')))return
  const target=checker.getAliasedSymbol(symbol),decl=target.valueDeclaration
  if(target.declarations?.length!==1||!decl||!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name)
    ||decl.name.text!==(binding.propertyName??binding.name).text||!decl.initializer||!ts.isCallExpression(decl.initializer)
    ||!sdkValue(checker,decl.initializer.expression,operation))return
  // sdkValue also follows local const aliases. Here require the constructor
  // itself to come directly from the SDK import.
  const callee=decl.initializer.expression
  const sdkBinding=checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee)?callee.expression:callee)?.declarations?.[0]
  const sdkClause=sdkBinding&&(ts.isImportSpecifier(sdkBinding)?sdkBinding.parent.parent:
    ts.isNamespaceImport(sdkBinding)?sdkBinding.parent:undefined)
  if(!sdkClause||!ts.isImportDeclaration(sdkClause.parent)||!ts.isStringLiteral(sdkClause.parent.moduleSpecifier)
    ||sdkClause.parent.moduleSpecifier.text!=='@nuinuicad/sdk')return
  const statement=decl.parent.parent,file=decl.getSourceFile()
  if(!ts.isVariableStatement(statement)||statement.parent!==file
    ||!statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)
    ||checker.getSymbolAtLocation(spec)?.valueDeclaration!==file||!completeImports(program,file))return
  return decl
}

export function qualifiedReferences(source:ts.SourceFile,program:ts.Program,table:SourceSites,sites:readonly CallSite[],
  receiver:ts.Declaration|undefined){
  const checker=program.getTypeChecker()
  if(!receiver||!ts.isVariableDeclaration(receiver)||!ts.isIdentifier(receiver.name)
    ||!receiver.initializer||!ts.isCallExpression(receiver.initializer)||!ts.isIdentifier(receiver.initializer.expression)
    ||sites.some(site=>receiver.end>site.call.start)||receiver.getSourceFile()!==source)return
  const childSymbol=checker.getSymbolAtLocation(receiver.initializer.expression)
  if(!childSymbol)return
  const child=childSymbol.flags&ts.SymbolFlags.Alias?importedConstructor(program,childSymbol,'definePart'):childSymbol.valueDeclaration
  if(!child||!ts.isVariableDeclaration(child))return
  return qualifiedOwners(source,program,table,sites,childSymbol,child)
}

export function relativeOperands(source:ts.SourceFile,program:ts.Program,table:SourceSites,site:CallSite){
  const checker=program.getTypeChecker()
  const from=site.operation as PointOperation
  if(!Object.hasOwn(roles,from)||site.arguments.length!==(from==='point'?2:3))return
  function locate(node:ts.Node):ts.CallExpression|undefined{
    if(node.pos>site.call.start||node.end<site.call.end)return
    if(ts.isCallExpression(node)&&node.getStart()===site.call.start&&node.end===site.call.end)return node
    return ts.forEachChild(node,locate)
  }
  const call=locate(source)
  if(!call||!sdkValue(checker,call.expression,from))return
  const args=roles[from].map(role=>site.arguments.find(a=>a.role===role))
  const first=args[0],second=args[1]
  if(!first||!second)return
  const x=expressionAt(call,first.value.start),y=expressionAt(call,second.value.start)
  if(!x||!y)return
  const axes=[relative(x,'x',checker,table),relative(y,'y',checker,table)]
  const origin=site.arguments.find(a=>a.role==='from')
  const operand=origin&&expressionAt(call,origin.value.start)
  const reference=from==='point'?axes[0]?.base:operand&&baseReference(operand,checker,table)
  if(!reference)return
  const {root:base,projection}=reference
  const symbol=ts.isShorthandPropertyAssignment(base.parent)?checker.getShorthandAssignmentValueSymbol(base.parent):checker.getSymbolAtLocation(base)
  const imported=!!symbol&&(symbol.flags&ts.SymbolFlags.Alias)!==0
  if(from==='point'&&axes.some(a=>!a||a.base.projection!==projection||a.base.member!==reference.member
    ||checker.getSymbolAtLocation(a.base.root)!==symbol))return
  const references=from==='point'?axes.map(a=>a!.base):[reference]
  const accesses=references.flatMap(r=>'access' in r&&r.access?[r.access]:[])
  const tuple=accesses.length?indexedOrigin(source,checker,table,call,accesses):undefined
  if(accesses.length&&(!tuple||accesses.length!==references.length))return
  const operands={call,first,second,x,y,axes,base,projection,indexed:tuple?.indexed,access:'authoredAccess' in reference?reference.authoredAccess:undefined}
  return {operands,reference,symbol,imported,tuple,from}
}

export function conversionOperands(source:ts.SourceFile,program:ts.Program,table:SourceSites,site:CallSite,
  resolveQualified?:NonNullable<ReturnType<typeof qualifiedReferences>>){
  const parsed=relativeOperands(source,program,table,site)
  if(!parsed)return
  const {operands,reference,symbol,imported,tuple,from}=parsed
  const {axes,projection,call}=operands
  const checker=program.getTypeChecker(),file=site.file
  if(reference.member){
    if(imported||!symbol||from==='point'&&axes.some(a=>a?.bare))return
    const receiver=symbol.valueDeclaration
    const qualified=(resolveQualified??qualifiedReferences(source,program,table,[site],receiver))?.(receiver,reference.member,projection)
    if(qualified)return {...operands,qualified,baseSite:qualified.base,aliased:false,member:reference.member}
    return
  }
  if(imported&&projection!=='result')return
  const authored=tuple?.declaration??(imported&&symbol?importedConstructor(program,symbol,'point'):symbol?.valueDeclaration)
  let declaration=authored
  // A direct local immutable identifier alias preserves the same Point
  // identity. Keep its authored spelling; resolve the terminal SDK producer
  // only through earlier declarations in this exact lexical block.
  let aliased=false
  if(!imported&&projection==='result'&&authored&&ts.isVariableDeclaration(authored)&&authored.initializer&&ts.isIdentifier(authored.initializer)){
    const block=authored.parent.parent.parent,target=call.parent
    if(!ts.isBlock(block)||authored.getSourceFile()!==source||authored.end>call.getStart()||!ts.isVariableDeclaration(target)||target.initializer!==call||target.parent.parent.parent!==block)return
    const seen=new Set<ts.Declaration>()
    while(declaration&&ts.isVariableDeclaration(declaration)&&declaration.initializer&&ts.isIdentifier(declaration.initializer)){
      if(seen.has(declaration)||declaration.parent.parent.parent!==block||!ts.isIdentifier(declaration.name)
        ||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const))return
      seen.add(declaration);const next=checker.getSymbolAtLocation(declaration.initializer)?.valueDeclaration
      if(!next||!ts.isVariableDeclaration(next)||next.parent.parent.parent!==block||next.end>declaration.initializer.getStart())return
      declaration=next;aliased=true
    }
  }
  if(!declaration||!ts.isVariableDeclaration(declaration)||!declaration.initializer||!ts.isCallExpression(declaration.initializer)
    ||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)
    ||!imported&&(declaration.getSourceFile()!==source||declaration.end>call.getStart()))return
  const baseFile=declaration.getSourceFile().fileName.slice(AUTHOR.length)
  const start=declaration.initializer.getStart()
  const baseSite=table.calls.find(c=>c.file===baseFile&&c.call.start===start&&c.call.end===declaration.initializer!.end)
  if(!baseSite||(imported||aliased)&&baseSite.operation!=='point'||aliased&&!sdkValue(checker,declaration.initializer.expression,'point'))return
  // A bare axis introduces a zero displacement, not an arbitrary dynamic
  // coordinate formula. Match the legacy finite literal point boundary.
  if(from==='point'&&axes.some(a=>a?.bare)){
    if(imported||aliased||projection!=='result'||baseSite.operation!=='point'||baseSite.arguments.length!==2
      ||!sdkValue(checker,declaration.initializer.expression,'point'))return
    for(const role of ['x','y']){
      const arg=baseSite.arguments.find(a=>a.role===role&&!a.shorthand)
      const value=arg&&expressionAt(declaration.initializer,arg.value.start)
      if(!value||!Number.isFinite(literal(value)))return
    }
  }
  if(projection==='center'){
    if(!['arc','through'].includes(baseSite.operation))return
    if(baseSite.operation==='arc'){
      const arg=baseSite.arguments.find(a=>a.role==='center'),center=arg&&expressionAt(declaration.initializer,arg.value.start)
      if(!center)return
      if(ts.isIdentifier(center)){
        const owner=(ts.isShorthandPropertyAssignment(center.parent)?checker.getShorthandAssignmentValueSymbol(center.parent):checker.getSymbolAtLocation(center))?.valueDeclaration
        if(!owner||!ts.isVariableDeclaration(owner)||owner.getSourceFile()!==source||owner.end>center.getStart()
          ||owner.parent.parent.parent!==declaration.parent.parent.parent||!ts.isVariableDeclarationList(owner.parent)
          ||!(owner.parent.flags&ts.NodeFlags.Const)||!owner.initializer||!ts.isCallExpression(owner.initializer)||!sdkValue(checker,owner.initializer.expression,'point'))return
      }else if(!ts.isCallExpression(center)||!sdkValue(checker,center.expression,'point'))return
    }
  }
  if(projection!=='result'){
    if(!ts.isIdentifier(declaration.name)||!ts.isBlock(declaration.parent.parent.parent)
      ||!sdkValue(checker,declaration.initializer.expression,baseSite.operation))return
    const binding=table.bindings?.find(b=>b.file===file&&b.name.start===declaration.name.getStart())
    const resolve=programReferenceExpressions(table,program,file,site.call.start)
    if(!binding||!resolve?.([{binding:binding.id,members:[projection]}]).some(r=>r.sequentialInitialization))return
  }
  return {...operands,baseSite,aliased,qualified:undefined,member:undefined}
}

export function conversionSource(source:ts.SourceFile,program:ts.Program,table:SourceSites,site:CallSite,
  to:PointOperation,module?:WebAssembly.Module){
  const from=site.operation as PointOperation
  if(from===to||!Object.hasOwn(roles,to))return
  const operands=conversionOperands(source,program,table,site)
  if(!operands)return
  const {baseSite,projection,aliased,qualified,member,indexed}=operands
  const edit=relativeEdit(source,program,site,to,operands,member,module)
  if(edit)return {...edit,baseSite,projection,aliased,qualified,indexed}
}

export function relativeEdit(source:ts.SourceFile,program:ts.Program,site:CallSite,to:PointOperation,
  operands:NonNullable<ReturnType<typeof relativeOperands>>['operands'],member:string|undefined,module?:WebAssembly.Module){
  const from=site.operation as PointOperation
  if(from===to||!Object.hasOwn(roles,to))return
  const {call,first,second,x,y,axes,base,projection}=operands
  const callee=destinationName(source,program.getTypeChecker(),call,to)
  if(!callee)return
  const numeric=[x,y].map((n,i)=>{
    const axis=from==='point'?axes[i]:undefined
    if(axis?.bare)return 0
    const value=literal(axis?.term??n)
    return value!==undefined&&axis?.negative?-value:value
  })
  let polar
  if(from==='polar'||to==='polar'){
    if(!module||numeric[0]===undefined||numeric[1]===undefined)return
    polar=polarChange([numeric[0],numeric[1]],from==='polar',module)
    if(!polar)return
  }
  // Removed ranges retain their comments separately. Copy only the tokens.
  const name=operands.access?operands.access.getText().replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' '):base.getText()+(member?'.'+member:'')+(projection==='result'?'':'.'+projection)
  const edits=rewritePointCall(source,site,to,callee,first,second,x,y,name,polar,axes)
  if(!edits)return
  const offset=operands.indexed&&!polar?numeric:undefined
  return {offset,edits,next:applyConversionEdits(source.text,edits),polar}
}

export function applyConversionEdits(text:string,edits:readonly ArgumentEdit[]){
  return edits.reduceRight((s,e)=>s.slice(0,e.range.start)+e.newText+s.slice(e.range.end),text)
}

export function rewritePointCall(source:ts.SourceFile,site:CallSite,to:PointOperation,
  callee:NonNullable<ReturnType<typeof destinationName>>,first:CallSite['arguments'][number],second:CallSite['arguments'][number],
  x:ts.Expression,y:ts.Expression,name:string,polar:ReturnType<typeof polarChange>,
  axes:ReturnType<typeof relative>[],absolute?:Pair){
  const from=site.operation,file=site.file,text=source.text
  const origin=site.arguments.find(a=>a.role==='from')
  const edits:ArgumentEdit[]=[]
  function replace(start:number,end:number,newText:string){
    edits.push({file,range:{start,end},oldText:text.slice(start,end),newText})
  }
  replace(callee.node.getStart(),callee.node.end,callee.name)
  if(to==='point'){
    if(!origin)return
    const ordered=[...site.arguments].sort((a,b)=>a.value.start-b.value.start)
    const index=ordered.indexOf(origin),following=ordered[index+1],previous=ordered[index-1]
    const left=following?origin.value.end:previous!.value.end,right=following?(following.key??following.value).start:(origin.key??origin.value).start
    const scanner=ts.createScanner(ts.ScriptTarget.Latest,true,ts.LanguageVariant.Standard,text,undefined,left,right-left)
    if(scanner.scan()!==ts.SyntaxKind.CommaToken)return
    const comma=scanner.getTokenPos()
    replace(comma,comma+1+(text[comma+1]===' '?1:0),'')
    if(origin.key&&!origin.shorthand){
      replace(origin.key.start,origin.key.end,'')
      const colon=ts.createScanner(ts.ScriptTarget.Latest,true,ts.LanguageVariant.Standard,text,undefined,origin.key.end,origin.value.start-origin.key.end)
      if(colon.scan()!==ts.SyntaxKind.ColonToken)return
      const at=colon.getTokenPos()
      replace(at,at+1+(text[at+1]===' '?1:0),'')
    }
    replace(origin.value.start,origin.value.end,'')
  }
  for(const [i,arg] of [first,second].entries()){
    const node=i===0?x:y,axis=axes[i],role=roles[to][i]!
    const prefix=to==='point'?name+'.'+roles.point[i]+' + ':''
    const addBase=from==='point'&&arg===site.arguments[0]?(arg.key?'from: ':'')+name+', ':''
    if(arg.key&&!arg.shorthand){
      const token=text[arg.key.start],quote=token==="'"||token==='"'?token:''
      replace(arg.key.start,arg.key.end,addBase+quote+role+quote)
    }
    const lead=arg.shorthand?role+': ':arg.key?'':addBase
    if(polar){
      const value=to==='polar'?(i===0?polar.angle:polar.distance):polar.proposed[i]!
      replace(arg.value.start,arg.value.end,lead+prefix+spelling(value))
    }else if(absolute){
      replace(arg.value.start,arg.value.end,lead+spelling(absolute[i]!))
    }else if(from==='point'&&axis?.bare){
      replace(arg.value.start,arg.value.end,lead+'0')
    }else if(from==='point'&&axis?.bare===false){
      const wrap=axis.negative&&!ts.isNumericLiteral(axis.term)&&!ts.isIdentifier(axis.term)
      replace(arg.value.start,axis.operator.end,lead+(axis.negative?wrap?'-(':'-':''))
      if(text[axis.operator.end]===' ')replace(axis.operator.end,axis.operator.end+1,'')
      if(wrap)replace(arg.value.end,arg.value.end,')')
    }else{
      const wrap=ts.isBinaryExpression(node)||ts.isConditionalExpression(node)||ts.isAsExpression(node)||ts.isSatisfiesExpression(node)
      replace(arg.value.start,arg.value.start,lead+prefix+(wrap?'(':''))
      if(wrap)replace(arg.value.end,arg.value.end,')')
    }
  }
  edits.sort((a,b)=>a.range.start-b.range.start)
  // Preserve trivia even when collapsing a signed literal or base axis.
  for(const [i,edit] of edits.entries()){
    if(!edit.oldText.includes('/'))continue
    const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,edit.oldText)
    let comments=''
    for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan()){
      if(token===ts.SyntaxKind.MultiLineCommentTrivia)comments+=scanner.getTokenText()+' '
      if(token===ts.SyntaxKind.SingleLineCommentTrivia)comments+=scanner.getTokenText()+(text.includes('\r\n')?'\r\n':'\n')
    }
    edits[i]={...edit,newText:comments+edit.newText}
  }
  return edits
}

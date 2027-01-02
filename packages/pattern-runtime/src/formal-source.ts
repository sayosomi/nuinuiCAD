import ts from 'typescript'
import type { FormalLayoutDescriptor,FormalLayoutLeaf,FormalLayoutSelectionProof } from './formal-layout.ts'
import {formalFieldName} from './formal-layout.ts'
import type { Entry } from './contracts.ts'
import {AUTHOR,authorPath,createProgram,sdkValue} from './source-sites.ts'

// A host-designated Part root is an internal compatibility boundary, not
// author-facing formal output syntax. Never infer that designation from a
// Canvas export, a function name, or a structurally compatible value.
export function inspectFormalPartRoot(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,entry:Entry){
  const program=createProgram(sources,sdk,entry.file),checker=program.getTypeChecker()
  const file=program.getSourceFile(AUTHOR+entry.file),module=file&&checker.getSymbolAtLocation(file)
  if(!file||!module)throw Error('Missing formal output root module')
  for(const source of program.getSourceFiles()){
    if(authorPath(source.fileName)===undefined)continue
    if(program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)
      throw Error('Formal output source graph has static errors')
  }
  const symbol=checker.getExportsOfModule(module).find(item=>item.name===entry.exportName)
  const declaration=symbol?.valueDeclaration
  if(!declaration||!ts.isVariableDeclaration(declaration)||declaration.getSourceFile()!==file||
    !ts.isIdentifier(declaration.name)||declaration.name.text!==entry.exportName||
    !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||
    !declaration.initializer||!ts.isCallExpression(declaration.initializer)||declaration.initializer.questionDotToken||
    !sdkValue(checker,declaration.initializer.expression,'definePart'))
    throw Error('Formal output root must be a directly exported explicit Part')
  const options=declaration.initializer.arguments[0]
  if(declaration.initializer.arguments.length!==1||!options||!ts.isObjectLiteralExpression(options)||options.properties.length!==1)
    throw Error('Unsupported formal output root')
  const draw=options.properties[0]!
  if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer)||
    draw.initializer.parameters.length!==0)
    throw Error('Formal output root must be an input-free explicit Part')
  return {program,checker,file,draw:draw.initializer}
}

// Bounded original checked-source proof: a direct public box/path can be
// selected only when its immutable constructor node is also in drawing.
// This does not authorize arbitrary records, dynamic access, or refs-only
// computational geometry to become an output drawable.
export function inspectFormalLayoutSelection(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,entry:Entry,layout:FormalLayoutDescriptor):FormalLayoutSelectionProof{
  const {checker,file,draw}=inspectFormalPartRoot(sources,sdk,entry)
  const invalid=()=>{throw Error('Unproven formal public drawing selection')}
  if(!ts.isBlock(draw.body))return invalid()
  const body=draw.body,statements=body.statements,last=statements.at(-1)
  if(!last||!ts.isReturnStatement(last)||!last.expression||
    !statements.slice(0,-1).every(s=>ts.isVariableStatement(s)&&!!(s.declarationList.flags&ts.NodeFlags.Const)))return invalid()
  // Same bounded public-record depth/traversal domain as selective Source
  // field proofs; repeated alias DAGs must not expand without a bound.
  let visited=0
  function unwrap(value:ts.Expression,ancestors:ReadonlySet<ts.Node>):ts.Expression{
    const seen=new Set(ancestors)
    while(true){
      if(++visited>4096||seen.has(value))return invalid()
      seen.add(value)
      if(ts.isParenthesizedExpression(value)){value=value.expression;continue}
      if(ts.isIdentifier(value)){
        const symbol=ts.isShorthandPropertyAssignment(value.parent)?checker.getShorthandAssignmentValueSymbol(value.parent):checker.getSymbolAtLocation(value)
        const declaration=symbol?.valueDeclaration
        if(!declaration||!ts.isVariableDeclaration(declaration)||!declaration.initializer||
          !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||
          !ts.isVariableStatement(declaration.parent.parent)||declaration.parent.parent.parent!==body||
          declaration.getStart(file)>=value.getStart(file))return invalid()
        value=declaration.initializer
        continue
      }
      return value
    }
  }
  function fields(value:ts.Expression):Map<string,ts.Expression>{
    if(!ts.isObjectLiteralExpression(value))return invalid()
    const map=new Map<string,ts.Expression>()
    for(const p of value.properties){
      if(!(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p)&&!p.objectAssignmentInitializer)||
        !(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name))||!formalFieldName(p.name.text)||map.has(p.name.text))return invalid()
      map.set(p.name.text,ts.isPropertyAssignment(p)?p.initializer:p.name)
    }
    return map
  }
  const result=fields(unwrap(last.expression,new Set())),drawing=result.get('drawing'),refs=result.get('refs')
  if(!drawing||!refs||result.size!==2)return invalid()
  // No hidden presentation contribution can be reinterpreted as default
  // output paint in this bounded root. The executable plan separately checks
  // the remaining saved graph before dispatch.
  function rejectPresentation(node:ts.Node){
    if(ts.isCallExpression(node)&&['style','inLayer','layer','group'].some(op=>sdkValue(checker,node.expression,op)))invalid()
    ts.forEachChild(node,rejectPresentation)
  }
  rejectPresentation(body)
  type Leaf={path:readonly string[];call:ts.CallExpression;kind:FormalLayoutLeaf['kind']}
  const kinds=[['segment','segment'],['arc','arc'],['bezier','bezier'],['polyline','polyline'],['join','joinedPath'],['point','point'],['offset','point']] as const
  function leaf(value:ts.Expression,path:readonly string[],joinDepth=0):Leaf{
    if(!ts.isCallExpression(value)||value.questionDotToken)return invalid()
    const operation=kinds.find(([op])=>sdkValue(checker,value.expression,op))
    if(!operation)return invalid()
    if(operation[0]==='join'){
      // Only direct ordinary path inputs in a checked literal tuple/array.
      // In particular an offset-derived or extracted path's Canvas carrier
      // is not silently promoted to a formal physical path.
      const first=value.arguments[0]
      if(!first||joinDepth>=16)return invalid()
      let paths=unwrap(first,new Set())
      if(ts.isObjectLiteralExpression(paths)){
        const named=fields(paths),arg=named.get('paths')
        if(!arg||value.arguments.length!==1||[...named.keys()].some(k=>k!=='paths'&&k!=='closed'))return invalid()
        paths=unwrap(arg,new Set())
      }
      if(!ts.isArrayLiteralExpression(paths)||!paths.elements.length)return invalid()
      for(const item of paths.elements){
        if(ts.isSpreadElement(item))return invalid()
        const operand=leaf(unwrap(item,new Set()),path,joinDepth+1)
        if(operand.kind==='point')return invalid()
      }
    }
    return {path,call:value,kind:operation[1]}
  }
  function flatten(value:ts.Expression,path:readonly string[],ancestry:ReadonlySet<ts.Node>,out:Leaf[]){
    if(path.length>16)return invalid()
    const resolved=unwrap(value,ancestry)
    if(ancestry.has(resolved))return invalid()
    if(ts.isObjectLiteralExpression(resolved)){
      const seen=new Set(ancestry);seen.add(resolved)
      for(const [key,v] of fields(resolved))flatten(v,[...path,key],seen,out)
    }else out.push(leaf(resolved,path))
  }
  function selected(path:readonly string[]):ts.Expression{
    if(path.length>16)return invalid()
    let value=refs!
    for(const key of path){
      const field=fields(unwrap(value,new Set())).get(key)
      if(!field)return invalid()
      value=field
    }
    return value
  }
  const drawn:Leaf[]=[],published:Leaf[]=[]
  flatten(drawing,[],new Set(),drawn)
  flatten(selected(layout.selection),layout.selection,new Set(),published)
  const drawnCalls=new Set(drawn.map(d=>d.call)),publishedByCall=new Map<ts.CallExpression,Leaf>()
  if(!published.length||published.some(p=>p.kind==='point'||!drawnCalls.has(p.call)))return invalid()
  for(const p of published)if(!publishedByCall.has(p.call))publishedByCall.set(p.call,p)
  // One actual constructor, one geometry within a placement: order by the
  // original drawing roster and keep its first public matching path.
  const used=new Set<ts.CallExpression>(),leaves:FormalLayoutLeaf[]=[]
  for(const d of drawn){
    const p=publishedByCall.get(d.call)
    if(!p||used.has(d.call))continue
    used.add(d.call)
    leaves.push({slot:'shape'+leaves.length,publicPath:p.path,drawingPath:d.path,site:entry.file+':'+d.call.getStart(file),kind:d.kind})
  }
  if(!leaves.length)return invalid()
  let origin:FormalLayoutLeaf|undefined
  if(layout.origin){
    const o=leaf(unwrap(selected(layout.origin),new Set()),layout.origin)
    if(o.kind!=='point')return invalid()
    origin={slot:'origin',publicPath:o.path,site:entry.file+':'+o.call.getStart(file),kind:o.kind}
  }
  return {leaves,...(origin?{origin}:{})}
}

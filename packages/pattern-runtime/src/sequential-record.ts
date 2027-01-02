import ts from 'typescript'
import {posix} from 'node:path'
import {nameIsSafe} from './reuse-proof.ts'
import {referenceType,isSdkNamedType} from './source-sites.ts'

export type SequentialFieldNode=ts.PropertyAssignment|ts.ShorthandPropertyAssignment|ts.BinaryExpression
export type SequentialField=Readonly<{
  name:ts.Identifier;node:SequentialFieldNode;value:ts.Expression
  kind:'point'|'path'|'number'|'record';children?:readonly SequentialField[]
}>
export type SequentialRecord=Readonly<{
  declaration:ts.VariableDeclaration;initializer:ts.Expression;fields:readonly SequentialField[]
}>
export type SequentialMemberAccess=Readonly<{
  root:SequentialRecord;fields:readonly SequentialField[];rest:readonly string[]
}>
type Access={id:ts.Identifier;names:readonly ts.Identifier[]}
function access(value:ts.Expression):Access|undefined{
  const names:ts.Identifier[]=[]
  while(ts.isPropertyAccessExpression(value)&&!value.questionDotToken&&ts.isIdentifier(value.name)){
    names.unshift(value.name);value=value.expression
  }
  if(ts.isIdentifier(value))return {id:value,names}
}
function declaration(checker:ts.TypeChecker,id:ts.Identifier){
  return (ts.isShorthandPropertyAssignment(id.parent)?checker.getShorthandAssignmentValueSymbol(id.parent):checker.getSymbolAtLocation(id))?.valueDeclaration
}
const invalid=(node:ts.Node):never=>{throw Error('Unsupported sequential named member at '+node.getSourceFile().fileName+':'+node.getStart())}

const fieldIndexes=new WeakMap<readonly SequentialField[],ReadonlyMap<string,SequentialField>>()
function memberOf(fields:readonly SequentialField[],key:string){
  let index=fieldIndexes.get(fields)
  if(!index){index=new Map(fields.map(field=>[field.name.text,field]));fieldIndexes.set(fields,index)}
  return index.get(key)
}

export function sequentialAccess(checker:ts.TypeChecker,roots:ReadonlyMap<ts.VariableDeclaration,SequentialRecord>,value:ts.Expression):SequentialMemberAccess|undefined{
  const path=access(value),decl=path&&declaration(checker,path.id)
  const root=decl&&ts.isVariableDeclaration(decl)?roots.get(decl):undefined
  if(!path||!root)return
  let fields=root.fields
  const chain:SequentialField[]=[]
  for(const [i,name] of path.names.entries()){
    const field=memberOf(fields,name.text)
    if(!field)return
    chain.push(field)
    if(field.kind!=='record')return {root,fields:chain,rest:path.names.slice(i+1).map(n=>n.text)}
    fields=field.children!
  }
  return {root,fields:chain,rest:[]}
}

export function hasSequentialMemberSyntax(file:ts.SourceFile):boolean{
  return file.statements.some(stmt=>ts.isVariableStatement(stmt)&&stmt.declarationList.declarations.some(decl=>{
    const init=decl.initializer
    if(!init||!ts.isCallExpression(init)||init.arguments.length!==1||!ts.isObjectLiteralExpression(init.arguments[0]!))return false
    return init.arguments[0].properties.some(prop=>ts.isPropertyAssignment(prop)&&ts.isArrowFunction(prop.initializer)&&ts.isBlock(prop.initializer.body)&&
      prop.initializer.body.statements.some(s=>ts.isExpressionStatement(s)&&ts.isBinaryExpression(s.expression)&&s.expression.operatorToken.kind===ts.SyntaxKind.EqualsToken))
  }))
}

/** Prove one ordinary fresh, local record before emitting any memo cells.
 * Only direct, unconditional, one-time property initialization is admitted.
 * The record and its complete keys are compiler-owned from the original AST. */
export function proveSequentialRecords(checker:ts.TypeChecker,callback:ts.ArrowFunction){
  return proveSequentialRecordBody(checker,callback)
}

// Only the read-only source query may leave its exact property token
// unresolved. The ordinary demand proof has no such exception.
function proveSequentialRecordBody(checker:ts.TypeChecker,callback:ts.ArrowFunction,queriedRead?:ts.PropertyAccessExpression){
  const roots=new Map<ts.VariableDeclaration,SequentialRecord>()
  const statements=new Set<ts.ExpressionStatement>()
  const reads:Readonly<{root:ts.VariableDeclaration;field:SequentialField;range:Readonly<{start:number;end:number}>}>[]=[]
  if(!ts.isBlock(callback.body))return {roots,statements,reads}
  const body=callback.body
  let budget=0
  // A typed empty Record is standard TS shorthand. The assertion is not
  // geometry proof: only a checked canonical Record of SDK leaf types on
  // a real empty object is admitted. All later leaves still need proof.
  const standardRecordFile=posix.join(posix.dirname(ts.getDefaultLibFilePath({target:ts.ScriptTarget.ES2023})),'lib.es5.d.ts')
  function admittedLeafType(type:ts.Type):boolean{
    return (type.isUnion()?type.types:[type]).every(leaf=>!!referenceType(checker,leaf)||!!(leaf.flags&ts.TypeFlags.NumberLike))
  }
  function typedRecord(node:ts.TypeNode,seen=new Set<ts.Declaration>()):boolean{
    if(seen.size>=16||!ts.isTypeReferenceNode(node)||!ts.isIdentifier(node.typeName))return false
    let symbol=checker.getSymbolAtLocation(node.typeName)
    if(symbol&&(symbol.flags&ts.SymbolFlags.Alias))symbol=checker.getAliasedSymbol(symbol)
    const declared=symbol?.declarations
    if(declared?.length!==1||!ts.isTypeAliasDeclaration(declared[0]!)||seen.has(declared[0]!))return false
    const definition=declared[0]!
    if(definition.getSourceFile().fileName===standardRecordFile){
      if(definition.name.text!=='Record'||node.typeArguments?.length!==2||node.typeArguments[0]!.kind!==ts.SyntaxKind.StringKeyword)return false
      return admittedLeafType(checker.getTypeFromTypeNode(node.typeArguments[1]!))
    }
    if(isSdkNamedType(definition)){
      return node.typeArguments?.length===1&&admittedLeafType(checker.getTypeFromTypeNode(node.typeArguments[0]!))
    }
    // A named non-generic shorthand such as type Paths=Record<string,Path>.
    // This follows the checked type symbol, not the spelling of an assertion.
    if(node.typeArguments?.length||definition.typeParameters?.length)return false
    seen.add(definition)
    return typedRecord(definition.type,seen)
  }
  function plainLiteral(value:ts.Expression):ts.ObjectLiteralExpression|undefined{
    if(ts.isObjectLiteralExpression(value))return value
    if(ts.isAsExpression(value)&&ts.isObjectLiteralExpression(value.expression)&&!value.expression.properties.length&&typedRecord(value.type))return value.expression
  }
  function field(name:ts.Identifier,node:SequentialFieldNode,value:ts.Expression,depth:number):SequentialField{
    if(++budget>1024||depth>16||(!nameIsSafe(name.text)||Object.hasOwn(Object.prototype,name.text)))return invalid(node)
    const record=plainLiteral(value)
    if(record)return {name,node,value,kind:'record',children:literal(record,depth+1)}
    const type=checker.getTypeAtLocation(value)
    const kind=referenceType(checker,type)??((type.isUnion()?type.types:[type]).every(leaf=>!!(leaf.flags&ts.TypeFlags.NumberLike))?'number':undefined)
    if(!kind)return invalid(value)
    return {name,node,value,kind}
  }
  function literal(value:ts.ObjectLiteralExpression,depth:number):SequentialField[]{
    const fields:SequentialField[]=[]
    for(const prop of value.properties){
      if(!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop)||!ts.isIdentifier(prop.name)||
        ts.isShorthandPropertyAssignment(prop)&&prop.objectAssignmentInitializer)return invalid(prop)
      const name=prop.name.text
      if(fields.some(f=>f.name.text===name))return invalid(prop)
      fields.push(field(prop.name,prop,ts.isPropertyAssignment(prop)?prop.initializer:prop.name,depth))
    }
    return fields
  }
  for(const statement of body.statements){
    if(!ts.isExpressionStatement(statement)||!ts.isBinaryExpression(statement.expression)||
      statement.expression.operatorToken.kind!==ts.SyntaxKind.EqualsToken)continue
    const write=statement.expression,path=access(write.left),decl=path&&declaration(checker,path.id)
    if(!path||!path.names.length||!decl||!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name)||
      !ts.isVariableDeclarationList(decl.parent)||!(decl.parent.flags&ts.NodeFlags.Const)||
      !ts.isVariableStatement(decl.parent.parent)||decl.parent.parent.parent!==body||
      !decl.initializer||decl.end>=write.getStart())return invalid(write)
    const initial=plainLiteral(decl.initializer)
    if(!initial)return invalid(write)
    let root=roots.get(decl)
    if(!root){root={declaration:decl,initializer:decl.initializer,fields:literal(initial,0)};roots.set(decl,root)}
    let fields=root.fields as SequentialField[]
    for(const key of path.names.slice(0,-1)){
      const parent=fields.find(f=>f.name.text===key.text)
      if(!parent||parent.kind!=='record'||parent.node.end>=write.getStart())return invalid(write)
      fields=parent.children as SequentialField[]
    }
    const last=path.names.at(-1)!
    if(fields.some(f=>f.name.text===last.text))return invalid(write)
    fields.push(field(last,write,write.right,path.names.length))
    statements.add(statement)
  }
  if(!roots.size)return {roots,statements,reads}
  function returned(node:ts.Node){
    let child=node
    for(let parent=child.parent;parent;child=parent,parent=parent.parent){
      if(ts.isReturnStatement(parent))return parent.parent===body&&parent.expression===child&&parent===body.statements.at(-1)
      if(ts.isParenthesizedExpression(parent)&&parent.expression===child||
        ts.isShorthandPropertyAssignment(parent)&&parent.name===child||
        ts.isPropertyAssignment(parent)&&parent.initializer===child&&ts.isIdentifier(parent.name)||
        ts.isObjectLiteralExpression(parent))continue
      return false
    }
    return false
  }
  function written(node:ts.Node){
    for(let child=node,parent=child.parent;parent&&parent!==body;child=parent,parent=parent.parent){
      if(ts.isStatement(parent))return false
      if(ts.isBinaryExpression(parent)&&parent.left===child&&parent.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&parent.operatorToken.kind<=ts.SyntaxKind.LastAssignment||
        ts.isDeleteExpression(parent)||ts.isPostfixUnaryExpression(parent)||ts.isPrefixUnaryExpression(parent)&&[ts.SyntaxKind.PlusPlusToken,ts.SyntaxKind.MinusMinusToken].includes(parent.operator))return true
    }
    return false
  }
  function visit(node:ts.Node){
    if(ts.isIdentifier(node)){
      const decl=declaration(checker,node)
      const root=decl&&ts.isVariableDeclaration(decl)?roots.get(decl):undefined
      if(root&&node!==root.declaration.name){
        let value:ts.Expression=node
        while(ts.isPropertyAccessExpression(value.parent)&&value.parent.expression===value&&!value.parent.questionDotToken)value=value.parent
        const p=value.parent
        if(ts.isBinaryExpression(p)&&p.left===value&&ts.isExpressionStatement(p.parent)&&statements.has(p.parent))return
        // No computed access, alias/escape, callback capture, or mutation.
        let scope:ts.Node=value.parent
        while(!ts.isFunctionLike(scope)&&!ts.isSourceFile(scope))scope=scope.parent
        if(scope!==callback||written(value)||root.initializer.end>=value.getStart()||
          (ts.isElementAccessExpression(p)||ts.isPropertyAccessExpression(p))&&p.expression===value)return invalid(value)
        const found=sequentialAccess(checker,roots,value)
        if(!found||found.fields.some(member=>member.node.end>=value.getStart())){
          // Only a missing/not-yet-initialized key in this one read may
          // remain unresolved. Known complete reads still undergo the
          // full canonical proof, including the record escape check.
          if(value===queriedRead)return
          return invalid(value)
        }
        const selected=found.fields.at(-1)
        if(!selected||selected.kind==='record'){
          if(!returned(value))return invalid(value)
        }
        for(const [index,field] of found.fields.entries()){
          const property=access(value)!.names[index]!
          if(reads.length>=10000)return invalid(value)
          reads.push({root:root.declaration,field,range:{start:property.getStart(),end:property.end}})
        }
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(body)
  return {roots,statements,reads}
}

export type SequentialMemberQuery=Readonly<{
  range:Readonly<{start:number;end:number}>
  binding:Readonly<{start:number;end:number}>
  members:readonly string[]
  candidates:readonly Readonly<{name:string;kind:SequentialField['kind'];key:Readonly<{start:number;end:number}>}>[]
  status:'initialized'|'definition'|'not-initialized'|'unknown'|'incomplete'
  definition?:Readonly<{start:number;end:number}>
}>

/** A local source-only query over the same proved original field graph.
 * It intentionally does not return an executable plan or a rename edit. */
export function querySequentialMember(checker:ts.TypeChecker,callback:ts.ArrowFunction,property:ts.PropertyAccessExpression):SequentialMemberQuery|undefined{
  if(property.questionDotToken||!ts.isIdentifier(property.name))return
  let scope:ts.Node=property
  while(!ts.isFunctionLike(scope)&&!ts.isSourceFile(scope))scope=scope.parent
  if(scope!==callback)return
  // An intermediate name in an existing chain can navigate through the
  // normal, fully proved read. Only a terminal read may be incomplete.
  const terminal=!(ts.isPropertyAccessExpression(property.parent)&&property.parent.expression===property)
  let proof:ReturnType<typeof proveSequentialRecordBody>
  try{proof=proveSequentialRecordBody(checker,callback,terminal?property:undefined)}catch{return}
  if(!ts.isBlock(callback.body))return
  const statements=callback.body.statements,last=statements.at(-1)
  if(!last||!ts.isReturnStatement(last)||!last.expression||statements.slice(0,-1).some(statement=>
    !ts.isVariableStatement(statement)&&!(ts.isExpressionStatement(statement)&&proof.statements.has(statement))))return
  const prefix=sequentialAccess(checker,proof.roots,property.expression)
  if(!prefix||prefix.rest.length||prefix.root.initializer.end>=property.getStart()||
    prefix.fields.some(field=>field.kind!=='record'||field.node.end>=property.getStart()))return
  const fields=prefix.fields.at(-1)?.children??prefix.root.fields
  const field=memberOf(fields,property.name.text)
  const definition=field?.name===property.name
  // Never diagnose or complete a new assignment as an unknown read.
  // In particular the valid LHS can be navigated but is not a read.
  const parent=property.parent
  if(ts.isBinaryExpression(parent)&&parent.left===property&&parent.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&parent.operatorToken.kind<=ts.SyntaxKind.LastAssignment&&!definition)return
  const span=(node:ts.Node)=>({start:node.getStart(),end:node.end})
  const candidates=fields.filter(candidate=>candidate.node.end<property.getStart()).map(candidate=>({
    name:candidate.name.text,kind:candidate.kind,key:span(candidate.name)
  }))
  const status=definition?'definition':!property.name.text?'incomplete':!field?'unknown':field.node.end>=property.getStart()?'not-initialized':'initialized'
  return {range:span(property.name),binding:span(prefix.root.declaration.name),members:prefix.fields.map(member=>member.name.text),
    candidates,status,...(field&&status!=='not-initialized'?{definition:span(field.name)}:{})}
}

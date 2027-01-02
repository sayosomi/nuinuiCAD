import ts from 'typescript'
import {posix} from 'node:path'
import {nameIsSafe} from './source-names.ts'
import {referenceType,isSdkNamedType} from './sdk-source-types.ts'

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

// Common checked publication selection: a full record or nested record
// (never an indexed/optional access or geometry leaf).
export function sequentialRecordPublication(checker:ts.TypeChecker,roots:ReadonlyMap<ts.VariableDeclaration,SequentialRecord>,value:ts.Expression){
  const selected=sequentialAccess(checker,roots,value)
  if(!selected||selected.rest.length)return
  const last=selected.fields.at(-1)
  if(last&&last.kind!=='record')return
  return {...selected,publishedFields:last?.children??selected.root.fields}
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
function proveSequentialRecordBody(checker:ts.TypeChecker,callback:ts.ArrowFunction,queriedRead?:ts.PropertyAccessExpression,onUnresolvedRead?:(property:ts.PropertyAccessExpression)=>void){
  const roots=new Map<ts.VariableDeclaration,SequentialRecord>()
  const statements=new Set<ts.ExpressionStatement>()
  const reads:Readonly<{root:ts.VariableDeclaration;field:SequentialField;range:Readonly<{start:number;end:number}>}>[]=[]
  const projectionReads:Readonly<{root:ts.VariableDeclaration;field:SequentialField;projection:'start'|'end';range:Readonly<{start:number;end:number}>}>[]=[]
  if(!ts.isBlock(callback.body))return {roots,statements,reads,projectionReads}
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
  if(!roots.size)return {roots,statements,reads,projectionReads}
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
          if(ts.isPropertyAccessExpression(value))onUnresolvedRead?.(value)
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
        if(selected?.kind==='path'&&found.rest.length===1&&(found.rest[0]==='start'||found.rest[0]==='end')){
          const property=access(value)!.names.at(-1)!
          if(projectionReads.length>=10000)return invalid(value)
          projectionReads.push({root:root.declaration,field:selected,projection:found.rest[0],range:{start:property.getStart(),end:property.end}})
        }
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(body)
  return {roots,statements,reads,projectionReads}
}

type NamedSpan=Readonly<{start:number;end:number}>
type NamedCandidate=Readonly<{name:string;kind:SequentialField['kind'];key:NamedSpan}>
export type SequentialMemberQuery=Readonly<{
  range:NamedSpan
  binding:NamedSpan
  members:readonly string[]
  candidates:readonly NamedCandidate[]
  status:'initialized'|'definition'|'not-initialized'|'unknown'|'incomplete'
  definition?:NamedSpan
}>
type QueryRow=Omit<SequentialMemberQuery,'candidates'>&Readonly<{before:number;fields:readonly (NamedCandidate&{initializedAt:number})[]}>
export type SequentialMemberDiscovery=Readonly<{rows:readonly QueryRow[];diagnostics:readonly Readonly<{range:NamedSpan;message:string}>[]}>
const span=(node:ts.Node)=>({start:node.getStart(),end:node.end})
const queryFields=new WeakMap<readonly SequentialField[],QueryRow['fields']>()
function fieldRows(fields:readonly SequentialField[]){
  let rows=queryFields.get(fields)
  if(!rows){rows=fields.map(field=>({name:field.name.text,kind:field.kind,key:span(field.name),initializedAt:field.node.end}));queryFields.set(fields,rows)}
  return rows
}
function queryBodyEligible(checker:ts.TypeChecker,callback:ts.ArrowFunction,proof:ReturnType<typeof proveSequentialRecordBody>){
  if(!ts.isBlock(callback.body))return false
  const statements=callback.body.statements,last=statements.at(-1)
  if(!last||!ts.isReturnStatement(last)||!last.expression||statements.slice(0,-1).some(statement=>
    !ts.isVariableStatement(statement)&&!(ts.isExpressionStatement(statement)&&proof.statements.has(statement))))return false
  // The eager source query deliberately tolerates unrelated TS diagnostics
  // and a single incomplete read. Unlike executable demand, it does not
  // reject an entire file for diagnostics. Still require the actual
  // checked initializer and every admitted write to fit their own target
  // types, so a wrong typed assignment never becomes a finite Named key.
  const fits=(source:ts.Expression,target:ts.Expression)=>{
    const actual=checker.getTypeAtLocation(source),expected=checker.getTypeAtLocation(target)
    const unknown=ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never
    return !((actual.flags|expected.flags)&unknown)&&checker.isTypeAssignableTo(actual,expected)
  }
  const fieldsFit=(fields:readonly SequentialField[]):boolean=>fields.every(field=>
    (!ts.isBinaryExpression(field.node)||fits(field.value,field.node.left))&&(!field.children||fieldsFit(field.children)))
  for(const root of proof.roots.values())if(!ts.isIdentifier(root.declaration.name)||!fits(root.initializer,root.declaration.name)||!fieldsFit(root.fields))return false
  return true
}
type CompleteRecordProof=ReturnType<typeof proveSequentialRecordBody>
type CompleteRecordResult=Readonly<{proof?:CompleteRecordProof;unresolved?:ts.PropertyAccessExpression}>
const checkedRecordCache=new WeakMap<ts.TypeChecker,WeakMap<ts.ArrowFunction,CompleteRecordResult>>()
function checkedCompleteRecord(checker:ts.TypeChecker,callback:ts.ArrowFunction):CompleteRecordResult{
  let cache=checkedRecordCache.get(checker)
  if(!cache){cache=new WeakMap();checkedRecordCache.set(checker,cache)}
  const previous=cache.get(callback);if(previous)return previous
  let result:CompleteRecordResult={},unresolved:ts.PropertyAccessExpression|undefined
  try{
    const proof=proveSequentialRecordBody(checker,callback,undefined,property=>{unresolved=property})
    if(proof.roots.size&&queryBodyEligible(checker,callback,proof))result={proof}
  }catch{if(unresolved)result={unresolved}}
  cache.set(callback,result);return result
}
// Both UI discovery and ordinary runtime instrumentation share one complete
// proof on the original checked Program. The UI-only partial read exception
// is never cached as runtime authority.
export function completeSequentialRecordBody(checker:ts.TypeChecker,callback:ts.ArrowFunction){
  return checkedCompleteRecord(checker,callback).proof
}
function queryRow(checker:ts.TypeChecker,callback:ts.ArrowFunction,property:ts.PropertyAccessExpression,proof:ReturnType<typeof proveSequentialRecordBody>):QueryRow|undefined{
  if(property.questionDotToken||!ts.isIdentifier(property.name))return
  let scope:ts.Node=property
  while(!ts.isFunctionLike(scope)&&!ts.isSourceFile(scope))scope=scope.parent
  if(scope!==callback)return
  const prefix=sequentialAccess(checker,proof.roots,property.expression)
  if(!prefix||prefix.rest.length||prefix.root.initializer.end>=property.getStart()||
    prefix.fields.some(field=>field.kind!=='record'||field.node.end>=property.getStart()))return
  // Stock TypeScript already owns actual declared properties. Only fill
  // the checked index-signature gap on a proven local named record.
  const receiver=checker.getTypeAtLocation(property.expression),index=checker.getIndexTypeOfType(receiver,ts.IndexKind.String)
  if(!index||index.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never)||checker.getPropertyOfType(receiver,property.name.text))return
  const fields=prefix.fields.at(-1)?.children??prefix.root.fields
  const field=memberOf(fields,property.name.text)
  const definition=field?.name===property.name
  // Never diagnose or complete a new assignment as an unknown read.
  const parent=property.parent
  if(ts.isBinaryExpression(parent)&&parent.left===property&&parent.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&parent.operatorToken.kind<=ts.SyntaxKind.LastAssignment&&!definition)return
  const status=definition?'definition':!property.name.text?'incomplete':!field?'unknown':field.node.end>=property.getStart()?'not-initialized':'initialized'
  return {range:span(property.name),binding:span(prefix.root.declaration.name),members:prefix.fields.map(member=>member.name.text),
    before:property.getStart(),fields:fieldRows(fields),status,...(field&&status!=='not-initialized'?{definition:span(field.name)}:{})}
}
function memberQuery({before,fields,...row}:QueryRow):SequentialMemberQuery{
  return {...row,candidates:fields.filter(candidate=>candidate.initializedAt<before).map(({name,kind,key})=>({name,kind,key}))}
}

/** Produce a compact UI roster from one already checked Program. Complete
 * callbacks are proved once and every row shares its authored field roster.
 * In a broken callback, only a single independently checked direct missing
 * read can earn a diagnostic/completion; unrelated failures stay silent. */
export function discoverSequentialMemberRows(checker:ts.TypeChecker,callback:ts.ArrowFunction):SequentialMemberDiscovery{
  const {proof,unresolved}=checkedCompleteRecord(checker,callback)
  const rows:QueryRow[]=[]
  const diagnostics:SequentialMemberDiscovery['diagnostics'][number][]=[]
  try{
    if(!proof)throw Error('No complete Named record proof')
    const complete=proof
    function visit(node:ts.Node){
      if(ts.isFunctionLike(node)&&node!==callback)return
      if(ts.isPropertyAccessExpression(node)){
        const row=queryRow(checker,callback,node,complete)
        if(row){if(rows.length>=10000)throw Error('Named source roster exceeds limit');rows.push(row)}
      }
      ts.forEachChild(node,visit)
    }
    visit(callback)
  }catch{
    rows.length=0
    if(unresolved){
      try{
        const proof=proveSequentialRecordBody(checker,callback,unresolved)
        if(!queryBodyEligible(checker,callback,proof))return {rows,diagnostics}
        const row=queryRow(checker,callback,unresolved,proof)
        if(row&&(row.status==='unknown'||row.status==='not-initialized'||row.status==='incomplete')){
          rows.push(row)
          if(row.status!=='incomplete')diagnostics.push({range:row.range,message:row.status==='unknown'?'Unknown named member: '+unresolved.name.text:'Named member is not initialized yet: '+unresolved.name.text})
        }
      }catch{/* Incomplete proof: never advertise a member on this callback. */}
    }
  }
  return {rows,diagnostics}
}

export function sequentialMemberAt(discovery:SequentialMemberDiscovery,offset:number):SequentialMemberQuery|undefined{
  const rows=discovery.rows.filter(row=>row.range.start<=offset&&offset<=row.range.end)
  const exact=rows.filter(row=>offset<row.range.end||row.range.start===row.range.end)
  const candidates=exact.length?exact:rows
  return candidates.length===1?memberQuery(candidates[0]!):undefined
}

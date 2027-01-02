import ts from 'typescript'
import {literalNumericMetadata,type NumericMetadata} from './numeric-metadata-syntax.ts'
import { markerKind, pendingPickProjection, pendingPickEdits, heldByPick, type PendingPick } from './pick-markers.ts'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { sourceFingerprint } from './dependencies.ts'
import { isEndpointChoice, isTransform } from './source-operation.ts'
import {nameIsSafe} from './source-names.ts'
import {SDK,SDK_GEOMETRY,SDK_INDEX,referenceType,isSdkNamedType} from './sdk-source-types.ts'
export {referenceType,isSdkNamedType} from './sdk-source-types.ts'
import {localNamedSourceBindings,type LocalNamedBinding,type FiniteNamedBinding,type PublishedNamedPart} from './local-sequential-source.ts'
import {publicNamedCallerBindings,type PublicNamedBinding} from './public-named-source.ts'
import {boundedLiteralArrayIndex} from './literal-array-index.ts'
import { authorized } from './contracts.ts'
import type { ExecutionIdentity } from './contracts.ts'
import type { SourceRecordShape } from '@nuinuicad/sdk/development'
import {presentationTargetProof,layerDeclarationProof,layerPublicationPath,layerReferencePublicationPath,type PresentationTargetProof,type LayerDeclarationProof} from './presentation-source.ts'

export type Span = Readonly<{ start: number; end: number }>
export type Definition = Readonly<{ file: string; range: Span }>
export type ArgumentSite = Readonly<{
  role: string; type: string; value: Span; key?: Span; shorthand?: true
  kind: 'literal' | 'reference' | 'expression' | 'missing'
  definition?: Definition
  referenceKind?: 'point'|'path'
  marker?:true
  numericMetadata?:NumericMetadata
}>
export type LayerHandleProof=Readonly<{site:string;scope:"root"|"local"}|{builtin:true}>
export type LayerPublicationProof=Readonly<{file:string;part:Span;path:readonly string[];handle:LayerHandleProof}>
export type LayerReferencePublicationProof=LayerPublicationProof&Readonly<{kind:"refs";fieldSlots:readonly string[]}>
export type CallSite = Readonly<{
  id: string; file: string; fileHash: string; call: Span; operation: string
  calleeEnd: number; argsStart: number; definition?:Definition; explicitPart?:true; presentation?:PresentationTargetProof|null;layerDeclaration?:LayerDeclarationProof|null;layerOperand?:LayerHandleProof
  arguments: readonly ArgumentSite[]
}>
export type BindingSite = Readonly<{id:string;file:string;fileHash:string;name:Span;initializer:Span;arrayLiteral:boolean;recordLiteral?:SourceRecordShape;sequential?:LocalNamedBinding;finiteNamed?:FiniteNamedBinding;publicNamed?:PublicNamedBinding;arrayMap?:{receiverEnd:number;argsStart:number};inspection?:'number'|'point'|'path';inspectionName?:string;directReference?:true;computed?:Readonly<{site:string;kind:'point'|'path';name:string}|{alias:true;kind:'point'|'path';name:string}>}>
export type SourceSites = Readonly<{
  hasAuthorDiagnostics?:true
  // Filled only by the executable bundle compiler, not the TS type graph.
  rootLayerSites?:readonly string[]
  layerPublications?:readonly LayerPublicationProof[]
  // Requested only by the private static formal research entry, never a drawing receipt.
  layerReferencePublications?:readonly LayerReferencePublicationProof[]
  pendingPicks?:readonly PendingPick[]
  identity: ExecutionIdentity; calls: readonly CallSite[]; entryDefinition?:Definition
  helpers: readonly {file:string;name:string;bindingName?:string;mapName?:string;styleName?:string}[]
  bindings?: readonly BindingSite[]
}>
const AUTHOR = '/author/'
const operations = new Set(['layer','point', 'offset', 'polar', 'between', 'segment', 'polarLine', 'bezier', 'arc', 'through', 'polyline', 'join', 'offsetLine', 'transform', 'mirrorMove', 'reverse', 'extract', 'split', 'extendTrim', 'edge', 'corner', 'onLine', 'tangentOffset', 'bezierExtremePoint', 'bezierBulgePoint', 'intersection', 'commonTangent', 'distance', 'angle', 'lineDistance', 'lineAngle', 'pathDistance', 'tangentAngle', 'spreadAngle'])
// Syntax may eliminate an unshadowed direct import of one of these
// nonnumeric SDK functions as a metadata candidate. Positive metadata
// admission still requires the actual Program's sdkValue binding.
export function knownNonNumericSdkFunction(name:string):boolean{
  return operations.has(name)||['definePart','canvas','group','style','inLayer'].includes(name)
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
function containsComment(text: string): boolean {
  const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,text)
  for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan()){
    if(token===ts.SyntaxKind.SingleLineCommentTrivia||token===ts.SyntaxKind.MultiLineCommentTrivia)return true
  }
  return false
}
const range = (node: ts.Node): Span => ({ start: node.getStart(), end: node.getEnd() })
export const authorPath = (file: string) => file.startsWith(AUTHOR) ? file.slice(AUTHOR.length) : undefined
// The compiler's sealed module snapshots are the only author inputs. The
// standard TypeScript library is loaded from this installed compiler, not
// resolved through the author directory or ambient node_modules.
function createProgram(sources: ReadonlyMap<string, string>, sdk: ReadonlyMap<string, string>, entry:string,previous?:ts.Program) {
  const files = new Map([...sources].map(([path, text]) => [AUTHOR + path, text]))
  for (const [path, text] of sdk) files.set(SDK + path, text)
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, moduleDetection:ts.ModuleDetectionKind.Force, strict: true, noEmit: true,
    allowImportingTsExtensions: true, exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true, types: [], skipLibCheck: true,
  }
  const standardLib = posix.dirname(ts.getDefaultLibFilePath(options))
  const isLib = (file: string) => posix.dirname(file) === standardLib && /^lib\..*\.d\.ts$/.test(posix.basename(file))
  const read = (file: string) => files.get(file) ?? (isLib(file) ? ts.sys.readFile(file) : undefined)
  const host = ts.createCompilerHost(options)
  host.getCurrentDirectory = () => '/'
  host.readFile = read
  host.fileExists = file => files.has(file) || isLib(file) && ts.sys.fileExists(file)
  host.getSourceFile = (file, language,_onError,shouldCreateNewSourceFile) => {
    const text = read(file)
    if(text===undefined)return
    // TypeScript owns incremental structure reuse. Only identical text can
    // keep a SourceFile; a changed author file is parsed from its new bytes.
    const prior=!shouldCreateNewSourceFile?previous?.getSourceFile(file):undefined
    return prior?.text===text?prior:ts.createSourceFile(file, text, language, true)
  }
  host.resolveModuleNames = (names, importer) => names.map(name => {
    const path = name === '@nuinuicad/sdk' && importer.startsWith(AUTHOR) ? SDK_INDEX
      : name.startsWith('./') || name.startsWith('../') ? posix.normalize(posix.join(posix.dirname(importer), name)) : ''
    if (!files.has(path) || !(path.startsWith(AUTHOR) && importer.startsWith(AUTHOR)
      || path.startsWith(SDK) && importer.startsWith(SDK) || name === '@nuinuicad/sdk' && path === SDK_INDEX)) return undefined
    return { resolvedFileName: path, extension: path.endsWith('.mts') ? ts.Extension.Mts
      : path.endsWith('.js') ? ts.Extension.Js : ts.Extension.Ts }
  })
  // Follow the selected module's actual imports. Treating the entire
  // snapshot as roots would give unreachable global augmentations
  // authority over source edits in the executable entry.
  return ts.createProgram([AUTHOR+entry], options, host,previous)
}

// For the few operations retaining a compiler-owned Program, all of the
// actual loaded inputs must still be the same sealed source/SDK/library text.
export function programInputsCurrent(program:ts.Program,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>){
  return program.getSourceFiles().every(file=>file.fileName.startsWith(AUTHOR)
    ?sources.get(file.fileName.slice(AUTHOR.length))===file.text
    :file.fileName.startsWith(SDK)?sdk.get(file.fileName.slice(SDK.length))===file.text
    :ts.sys.readFile(file.fileName)===file.text)
}

function sdkOperation(declaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined) {
  if (!declaration || declaration.getSourceFile().fileName !== SDK_GEOMETRY
      || !ts.isFunctionDeclaration(declaration) || !declaration.name) return undefined
  return operations.has(declaration.name.text) ? declaration.name.text : undefined
}

// Resolved signatures also appear on user functions annotated with an SDK
// function type. Require the actual value binding, not that structural type.
function valueDeclaration(checker: ts.TypeChecker, expression: ts.Expression, seen = new Set<ts.Symbol>(),observe?:(expression:ts.Expression)=>void): ts.Declaration | undefined {
  observe?.(expression)
  if (!ts.isIdentifier(expression) && !ts.isPropertyAccessExpression(expression)) return undefined
  if (ts.isPropertyAccessExpression(expression)) {
    // Namespace imports are actual module bindings; an arbitrary object
    // merely typed as the SDK namespace is not.
    if (!ts.isIdentifier(expression.expression) || expression.questionDotToken) return undefined
    const ns = checker.getSymbolAtLocation(expression.expression)
    if (ns?.declarations?.length !== 1 || !ts.isNamespaceImport(ns.declarations[0]!)) return undefined
  }
  let symbol = ts.isIdentifier(expression)&&ts.isShorthandPropertyAssignment(expression.parent)&&expression.parent.name===expression
    ?checker.getShorthandAssignmentValueSymbol(expression.parent)
    :checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expression) ? expression.name : expression)
  if (symbol?.flags && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  if (!symbol || seen.has(symbol)) return undefined
  seen.add(symbol)
  const declaration = symbol.valueDeclaration
  if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
      && ts.isVariableDeclarationList(declaration.parent) && declaration.parent.flags & ts.NodeFlags.Const
      && (ts.isIdentifier(declaration.initializer) || ts.isPropertyAccessExpression(declaration.initializer))) {
    return valueDeclaration(checker, declaration.initializer, seen,observe)
  }
  return declaration
}

export function isSdkTypeAliasDeclaration(declaration:ts.Declaration|undefined):boolean{
  return !!declaration&&ts.isTypeAliasDeclaration(declaration)&&declaration.getSourceFile().fileName===SDK_GEOMETRY
}
export function isSdkFunctionDeclaration(declaration:ts.Declaration|undefined):boolean{
  return !!declaration&&ts.isFunctionDeclaration(declaration)&&declaration.getSourceFile().fileName===SDK_GEOMETRY
}
function sdkValue(checker: ts.TypeChecker, expression: ts.Expression, operation: string) {
  const declaration = valueDeclaration(checker, expression)
  return declaration&&ts.isFunctionDeclaration(declaration)&&isSdkFunctionDeclaration(declaration)&&declaration.name?.text===operation
}

export function isSdkDefaultLayer(checker:ts.TypeChecker,expression:ts.Expression){
  const operand=valueDeclaration(checker,expression)
  return !!operand&&ts.isVariableDeclaration(operand)&&ts.isIdentifier(operand.name)&&
    operand.getSourceFile().fileName===SDK_GEOMETRY&&operand.name.text==='defaultLayer'
}
function layerHandleProof(checker:ts.TypeChecker,expression:ts.Expression,part:Span|undefined,path:string):LayerHandleProof|undefined{
  const operand=valueDeclaration(checker,expression)
  if(!operand||!ts.isVariableDeclaration(operand)||!ts.isIdentifier(operand.name))return
  if(isSdkDefaultLayer(checker,expression))return {builtin:true}
  if(!operand.initializer||!ts.isCallExpression(operand.initializer)||!sdkValue(checker,operand.initializer.expression,'layer'))return
  const declared=layerDeclarationProof(operand.initializer,e=>!!sdkValue(checker,e,'definePart')),file=authorPath(operand.getSourceFile().fileName)
  if(declared&&file&&(!declared.part||part&&file===path&&declared.part.start===part.start&&declared.part.end===part.end))
    return {site:file+':'+operand.initializer.getStart(),scope:declared.part?'local':'root'}
}

// Only an actual SDK canvas() construction in a const declaration belonging
// to the selected module is an eligible named preview. This is compiler-only
// discovery; neither author imports nor callbacks execute here.
export function discoverCanvasEntries(sources:ReadonlyMap<string,string>, sdk:ReadonlyMap<string,string>, file:string,
  onMarkers?:(markers:readonly ArgumentSite[])=>void,onProgram?:(program:ts.Program)=>void):readonly string[] {
  if(!sources.has(file))return []
  const program=createProgram(sources,sdk,file)
  if(onMarkers)onMarkers(canvasMarkersFromProgram(program,file))
  onProgram?.(program)
  return canvasEntriesFromProgram(program,file)
}
function canvasMarkersFromProgram(program:ts.Program,file:string):readonly ArgumentSite[]{
  const source=program.getSourceFile(AUTHOR+file)
  if(!source)return []
  const checker=program.getTypeChecker(),markers:ArgumentSite[]=[]
  function visit(node:ts.Node){
    if(ts.isCallExpression(node)&&!node.questionDotToken&&node.arguments.length===0
      &&markerKind(node,e=>valueDeclaration(checker,e))){
      let parent:ts.Node=node.parent
      while(parent&&!ts.isCallExpression(parent))parent=parent.parent
      if(!parent||parent.questionDotToken)return
      const sig=checker.getResolvedSignature(parent),op=sdkOperation(sig?.getDeclaration())
      if(!op||!sig||!sdkValue(checker,parent.expression,op))return
      const target=argumentsFor(checker,sig,parent)?.find(a=>a.marker&&a.value.start===node.getStart())
      if(target)markers.push(target)
    }
    ts.forEachChild(node,visit)
  }
  visit(source)
  return markers
}
export function canvasEntriesFromProgram(program:ts.Program,file:string):readonly string[] {
  const checker=program.getTypeChecker()
  const source=program.getSourceFile(AUTHOR+file)
  const module=source&&checker.getSymbolAtLocation(source)
  if(!source||!module)return []
  return checker.getExportsOfModule(module).flatMap(symbol=>{
    if(symbol.name==='default' || symbol.name.length>1024)return []
    if(symbol.declarations?.some(d=>ts.isExportSpecifier(d)&&(d.isTypeOnly||d.parent.parent.isTypeOnly)))return []
    const local=symbol.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(symbol):symbol
    const declaration=local.valueDeclaration
    if(!declaration||!ts.isVariableDeclaration(declaration)||declaration.getSourceFile()!==source
      ||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)
      ||!declaration.initializer||!ts.isCallExpression(declaration.initializer)||declaration.initializer.questionDotToken
      ||!sdkValue(checker,declaration.initializer.expression,'canvas'))return []
    return [symbol.name]
  }).sort()
}

function ambientDeclaration(declaration:ts.Declaration):boolean{
  if(declaration.getSourceFile().isDeclarationFile)return true
  for(let node:ts.Node|undefined=declaration;node&&!ts.isSourceFile(node);node=node.parent){
    if(ts.canHaveModifiers(node)&&ts.getModifiers(node)?.some(modifier=>modifier.kind===ts.SyntaxKind.DeclareKeyword))return true
  }
  return false
}
function runtimeDeclaration(declaration:ts.Declaration):boolean{
  return !ambientDeclaration(declaration)&&!ts.isPropertySignature(declaration)&&!ts.isMethodSignature(declaration)
}

type LocalNamedDefinition=(expression:ts.Expression)=>Definition|undefined
function definitionOf(checker: ts.TypeChecker, expression: ts.Expression, shorthand?: ts.ShorthandPropertyAssignment,named?:LocalNamedDefinition): Definition | undefined {
  if(ts.isNonNullExpression(expression))return definitionOf(checker,expression.expression,undefined,named)
  const exact=named?.(expression)
  if(exact)return exact
  const member=ts.isPropertyAccessExpression(expression)||ts.isElementAccessExpression(expression)
  const base=member?definitionOf(checker,expression.expression,undefined,named):undefined
  // Every link in a reference must have a current, non-ambient binding.
  // A type-only augmentation of a base object does not create a property.
  if(member&&!base)return undefined
  let symbol = shorthand ? checker.getShorthandAssignmentValueSymbol(shorthand)
    : checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expression) ? expression.name : expression)
  if(ts.isElementAccessExpression(expression)&&ts.isNumericLiteral(expression.argumentExpression))
    symbol=checker.getPropertyOfType(checker.getTypeAtLocation(expression.expression),expression.argumentExpression.text)??symbol
  if (symbol?.flags && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declarations = symbol?.declarations
  if(declarations?.some(ambientDeclaration))return undefined
  if(declarations?.length===1){
    const declaration=declarations[0]!
    const file=authorPath(declaration.getSourceFile().fileName)
    if(file&&runtimeDeclaration(declaration)){
      const named=declaration as ts.NamedDeclaration
      return {file,range:range(named.name??declaration)}
    }
  }
  // SDK structural members (e.g. path.end) and ordinary typed member
  // access may navigate to the actual base value, but only after ruling
  // out ambient member evidence and verifying the full reference chain.
  if(ts.isPropertyAccessExpression(expression)&&!declarations?.length)return undefined
  return base
}

function endpointLiteral(expression:ts.Expression){
  return ts.isStringLiteral(expression)&&(expression.text==='start'||expression.text==='end')
}
function literal(expression: ts.Expression) {
  return ts.isNumericLiteral(expression) || ts.isPrefixUnaryExpression(expression)
    && (expression.operator === ts.SyntaxKind.MinusToken || expression.operator === ts.SyntaxKind.PlusToken)
    && ts.isNumericLiteral(expression.operand)
}

function reference(expression: ts.Expression): boolean {
  return ts.isIdentifier(expression) || ts.isNonNullExpression(expression)&&reference(expression.expression) || ts.isPropertyAccessExpression(expression)
    && !expression.questionDotToken && reference(expression.expression)
    || ts.isElementAccessExpression(expression) && !expression.questionDotToken
      && ts.isNumericLiteral(expression.argumentExpression) && reference(expression.expression)
}

function propertyKey(name: ts.PropertyName|undefined) {
  if(!name)return undefined
  return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? name.text : undefined
}

function presentationMember(checker:ts.TypeChecker,expression:ts.Expression,indexed=false):boolean{
  const type=checker.getTypeAtLocation(expression)
  // noUncheckedIndexedAccess includes undefined at an array index; this
  // source check admits only a read of a bounded indexed geometry leaf.
  // Selective execution still checks the actual container and own index.
  if(indexed&&ts.isElementAccessExpression(expression)&&boundedLiteralArrayIndex(checker,expression)!==undefined)
    return !!referenceType(checker,checker.getNonNullableType(type))
  return !!referenceType(checker,type)||!!(type.flags&(ts.TypeFlags.NumberLike|ts.TypeFlags.StringLike|ts.TypeFlags.BooleanLike))
}
function presentationTargetKind(checker:ts.TypeChecker,expression:ts.Expression):'body'|'part'|'group'|undefined{
  const type=checker.getTypeAtLocation(expression)
  if(referenceType(checker,type))return 'body'
  if(type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return
  const brand=(name:string)=>checker.getPropertiesOfType(type).some(p=>p.declarations?.some(d=>ts.isPropertySignature(d)&&ts.isComputedPropertyName(d.name)&&d.name.expression.getText()===name&&d.getSourceFile().fileName===SDK_GEOMETRY))
  return brand('partKind')?'part':brand('groupKind')?'group':undefined
}
// A genuine SDK transform returns frozen containers; the existing
// occurrence proof still requires a unique named drawing path. Restrict
// this newly certified record target to bounded geometry-only shapes,
// excluding root arrays, opaque indexes, Group, Part and arbitrary calls.
function presentationRecordFactory(checker:ts.TypeChecker,expression:ts.Expression):boolean{
  if(!ts.isCallExpression(expression)||expression.questionDotToken||
    !sdkValue(checker,expression.expression,'transform')&&!sdkValue(checker,expression.expression,'mirrorMove'))return false
  const root=checker.getTypeAtLocation(expression)
  if(presentationTargetKind(checker,expression)||checker.isArrayType(root)||checker.isTupleType(root)||root.isUnion())return false
  let count=0
  function closed(type:ts.Type,depth:number):boolean{
    if(depth>16||++count>256||type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return false
    if(referenceType(checker,type))return true
    if(type.isUnion())return type.types.every(item=>closed(item,depth+1))
    if(checker.isArrayType(type)||checker.isTupleType(type)){
      const item=checker.getIndexTypeOfType(type,ts.IndexKind.Number)
      return !!item&&closed(item,depth+1)
    }
    if(!(type.flags&ts.TypeFlags.Object)||checker.getSignaturesOfType(type,ts.SignatureKind.Call).length||
      checker.getIndexTypeOfType(type,ts.IndexKind.String)||checker.getIndexTypeOfType(type,ts.IndexKind.Number))return false
    const properties=checker.getPropertiesOfType(type)
    return properties.length>0&&properties.every(prop=>nameIsSafe(prop.name)&&!(prop.flags&ts.SymbolFlags.Optional)&&
      closed(checker.getTypeOfSymbolAtLocation(prop,expression),depth+1))
  }
  return closed(root,0)
}
function referenceContainer(checker:ts.TypeChecker,type:ts.Type,depth=0):boolean{
  if(depth>8||type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return false
  if(referenceType(checker,type))return true
  const part=checker.getPropertiesOfType(type).some(p=>p.declarations?.some(d=>ts.isPropertySignature(d)&&ts.isComputedPropertyName(d.name)
    &&d.name.expression.getText()==='partKind'&&d.getSourceFile().fileName===SDK_GEOMETRY))
  if(part)return true
  // Require SDK declarations here and genuine pair objects at runtime.
  const pairMember=(name:string)=>checker.getPropertyOfType(type,name)?.declarations?.some(d=>d.getSourceFile().fileName===SDK_GEOMETRY&&ts.isPropertySignature(d)&&ts.isTypeLiteralNode(d.parent)&&ts.isTypeReferenceNode(d.parent.parent)&&ts.isTypeAliasDeclaration(d.parent.parent.parent)&&['SplitResult','EdgeResult','CornerResult'].includes(d.parent.parent.parent.name.text))
  if(pairMember('near')&&pairMember('far')||pairMember('first')&&pairMember('second')&&(pairMember('intersection')||pairMember('arc')))return true
  if(checker.isArrayType(type)||checker.isTupleType(type)){
    const element=checker.getIndexTypeOfType(type,ts.IndexKind.Number)
    return !!element&&(element.isUnion()?element.types.some(t=>referenceContainer(checker,t,depth+1)):referenceContainer(checker,element,depth+1))
  }
  return false
}
// Bounded geometry-only inline records. This is a source admission shape,
// not a structural TypeScript object-type test. No spread, computed name,
// getter, alias-to-record, array leaf or arbitrary object earns traversal.
// Admit a local literal only when its owning execution cannot expose the
// mutable container before returning it. Leaf geometry values are SDK-owned
// and immutable; the record itself is not. No record mutation/alias escape,
// unknown callee, computed access, or callback capture receives authority.
function stableLiteralRecordUses(checker:ts.TypeChecker,decl:ts.VariableDeclaration,cache:WeakMap<ts.Node,Map<ts.Symbol,ts.Identifier[]>>):boolean{
  if(!ts.isIdentifier(decl.name))return false
  const symbol=checker.getSymbolAtLocation(decl.name)
  if(!symbol)return false
  let owner:ts.Node=decl.parent
  while(!ts.isFunctionLike(owner)&&!ts.isSourceFile(owner))owner=owner.parent
  if(ts.isSourceFile(owner))return false
  function returnsRecord(node:ts.Node):boolean{
    let cursor=node
    while(true){
      const parent=cursor.parent
      if(ts.isReturnStatement(parent))return parent.expression===cursor
      if(ts.isParenthesizedExpression(parent)&&parent.expression===cursor||ts.isShorthandPropertyAssignment(parent)&&parent.name===cursor
        ||ts.isPropertyAssignment(parent)&&parent.initializer===cursor||ts.isObjectLiteralExpression(parent))cursor=parent
      else return false
    }
  }
  function written(node:ts.Node):boolean{
    let child=node
    for(let parent=node.parent;parent&&parent!==owner;child=parent,parent=parent.parent){
      if((ts.isForOfStatement(parent)||ts.isForInStatement(parent))&&parent.initializer===child)return true
      if(ts.isStatement(parent))break
      if(ts.isBinaryExpression(parent)&&parent.left===child&&parent.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&parent.operatorToken.kind<=ts.SyntaxKind.LastAssignment)return true
      if(ts.isDeleteExpression(parent)||ts.isPrefixUnaryExpression(parent)&&(parent.operator===ts.SyntaxKind.PlusPlusToken||parent.operator===ts.SyntaxKind.MinusMinusToken)||ts.isPostfixUnaryExpression(parent))return true
    }
    return false
  }
  function allowed(id:ts.Identifier):boolean{
    if(id===decl.name)return true
    let current:ts.Node=id
    while(ts.isPropertyAccessExpression(current.parent)&&current.parent.expression===current&&!current.parent.questionDotToken)current=current.parent
    if(written(current))return false
    let context:ts.Node=current.parent
    while(!ts.isFunctionLike(context)&&!ts.isSourceFile(context))context=context.parent
    if(context!==owner)return false
    if(returnsRecord(current))return true
    let selection=current
    while(true){
      const parent=selection.parent
      if(ts.isCallExpression(parent)&&parent.arguments.some(a=>a===selection)&&ts.isIdentifier(parent.expression)&&sdkValue(checker,parent.expression,'group'))return true
      if(ts.isCallExpression(parent)&&parent.arguments[0]===selection&&(sdkValue(checker,parent.expression,'style')||sdkValue(checker,parent.expression,'inLayer'))
        &&presentationTargetProof(checker,parent,e=>!!sdkValue(checker,e,'definePart'),e=>!!sdkValue(checker,e,'style')||!!sdkValue(checker,e,'inLayer'),(e,indexed)=>presentationMember(checker,e,indexed),e=>!!sdkValue(checker,e,'group'),e=>presentationTargetKind(checker,e),e=>presentationRecordFactory(checker,e)))return true
      if(ts.isParenthesizedExpression(parent)&&parent.expression===selection
        ||ts.isArrayLiteralExpression(parent)&&parent.elements.some(element=>element===selection)&&parent.elements.every(element=>!ts.isSpreadElement(element)&&!ts.isOmittedExpression(element))
        ||ts.isShorthandPropertyAssignment(parent)&&parent.name===selection
        ||ts.isPropertyAssignment(parent)&&parent.initializer===selection&&!ts.isComputedPropertyName(parent.name)
        ||ts.isObjectLiteralExpression(parent)&&parent.properties.some(prop=>prop===selection)&&parent.properties.every(prop=>ts.isShorthandPropertyAssignment(prop)||ts.isPropertyAssignment(prop)&&!ts.isComputedPropertyName(prop.name)))selection=parent
      else break
    }
    if(current===id)return false
    const type=checker.getTypeAtLocation(current)
    return !!referenceType(checker,type)||!!(type.flags&(ts.TypeFlags.NumberLike|ts.TypeFlags.StringLike|ts.TypeFlags.BooleanLike))
  }
  let uses=cache.get(owner)
  if(!uses){
    uses=new Map()
    const grouped=uses
    function visit(node:ts.Node){
      if(ts.isIdentifier(node)){
        const referenced=ts.isShorthandPropertyAssignment(node.parent)?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node)
        if(referenced){const entries=grouped.get(referenced)??[];entries.push(node);grouped.set(referenced,entries)}
      }
      ts.forEachChild(node,visit)
    }
    ts.forEachChild(owner,visit)
    cache.set(owner,uses)
  }
  return (uses.get(symbol)??[]).every(allowed)
}

function literalRecordShape(checker:ts.TypeChecker,init:ts.Expression):SourceRecordShape|undefined{
  let count=0
  function shape(node:ts.Expression,depth:number):SourceRecordShape|undefined{
    if(depth>16||!ts.isObjectLiteralExpression(node)||!node.properties.length||++count>1024)return undefined
    const keys=new Set<string>(),fields:SourceRecordShape[number][]=[]
    for(const prop of node.properties){
      if(++count>1024||!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop)||!ts.isIdentifier(prop.name))return undefined
      const key=prop.name.text
      if(keys.has(key)||['__proto__','constructor','prototype','toJSON'].includes(key))return undefined
      keys.add(key)
      const item=ts.isPropertyAssignment(prop)?prop.initializer:prop.name
      const nested=shape(item,depth+1)
      if(nested){fields.push({key,kind:'record',members:nested});continue}
      const kind=referenceType(checker,checker.getTypeAtLocation(item))
      if(!kind)return undefined
      fields.push({key,kind})
    }
    return fields
  }
  return shape(init,0)
}
function argument(checker: ts.TypeChecker, role: string, expected: ts.Type, expression: ts.Expression,
  key?: ts.PropertyName, shorthand?: ts.ShorthandPropertyAssignment, endpoint=false,named?:LocalNamedDefinition): ArgumentSite {
  const def = reference(expression) ? definitionOf(checker, expression, shorthand,named) : undefined
  const actual=checker.getTypeAtLocation(expression)
  const kind = containsComment(expression.getText()) || actual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ? 'expression' : literal(expression)||(endpoint&&endpointLiteral(expression)) ? 'literal' : def ? 'reference' : 'expression'
  const referenceKind=referenceType(checker,expected)
  const marker=!!referenceKind&&!containsComment(expression.getText())&&markerKind(expression,e=>valueDeclaration(checker,e))===referenceKind
  const numericCall=unwrapReturnExpression(expression)
  const numericMetadata=!!(actual.flags&ts.TypeFlags.NumberLike)&&ts.isCallExpression(numericCall)&&sdkValue(checker,numericCall.expression,'numeric')?literalNumericMetadata(numericCall):undefined
  const numericOption=expected.isUnion()&&expected.types.every(member=>!!(member.flags&(ts.TypeFlags.NumberLike|ts.TypeFlags.Undefined)))
  return { role, type: checker.typeToString(numericOption?checker.getNonNullableType(expected):expected), value: range(expression), kind:marker?'reference':kind, ...(marker?{marker:true as const}:{}),
    ...(referenceKind?{referenceKind}:{}),...(numericMetadata?{numericMetadata}:{}),
    ...(key ? { key: range(key) } : {}), ...(shorthand ? { shorthand: true } : {}),
    ...(def ? { definition: def } : {}) }
}

function argumentsFor(checker: ts.TypeChecker, signature: ts.Signature, call: ts.CallExpression,named?:LocalNamedDefinition): ArgumentSite[] | undefined {
  const op=sdkOperation(signature.getDeclaration())
  const parameters = signature.getParameters()
  const isOptional=(parameter:ts.Symbol)=>!!(parameter.flags&ts.SymbolFlags.Optional)||parameter.declarations?.some(d=>ts.isParameter(d)&&!!(d.questionToken||d.initializer))
  if (call.arguments.some(ts.isSpreadElement) || call.arguments.length>parameters.length||parameters.slice(call.arguments.length).some(parameter=>!isOptional(parameter))) return undefined
  const result: ArgumentSite[] = []
  let opaque=false
  function referenceArray(expression:ts.Expression,expected:ts.Type,role:string):boolean{
    const kind=role==='points'?'point':role==='paths'||role==='sources'?'path':undefined
    if(!kind)return false
    if(!ts.isArrayLiteralExpression(expression))return false
    const element=checker.getIndexTypeOfType(checker.getNonNullableType(expected),ts.IndexKind.Number)
    if(!element||referenceType(checker,element)!==kind||expression.elements.some(e=>ts.isSpreadElement(e)||ts.isOmittedExpression(e)))return false
    for(const [i,value] of expression.elements.entries())result.push(argument(checker,role+'['+i+']',element,value,undefined,undefined,false,named))
    return true
  }
  function properties(expression: ts.Expression, type: ts.Type, prefix: string): boolean {
    if (!ts.isObjectLiteralExpression(expression)) return false
    const seen = new Set<string>()
    for (const p of expression.properties) {
      if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) return false
      const key = propertyKey(p.name)
      if (key === undefined || seen.has(key)) return false
      seen.add(key)
      const symbol = checker.getPropertyOfType(type, key)
      if (!symbol) return false
      const expected = checker.getTypeOfSymbolAtLocation(symbol, p)
      const value = ts.isPropertyAssignment(p) ? p.initializer : p.name
      const role = prefix ? prefix + '.' + key : key
      if (key === 'intermediates' && ts.isArrayLiteralExpression(value)) {
        const elementType = checker.getIndexTypeOfType(checker.getNonNullableType(expected), ts.IndexKind.Number)
        if (!elementType || !value.elements.every((element, index) => properties(element, elementType, role + '[' + index + ']'))) return false
      } else if((key==='points'||key==='paths'||key==='sources')&&!prefix&&referenceArray(value,expected,role)){
        // Only literal, typed geometry slots have individual author ranges.
      } else {
        result.push(argument(checker, role, expected, value, p.name, ts.isShorthandPropertyAssignment(p) ? p : undefined,isEndpointChoice(op,role),named))
      }
    }
    return true
  }
  for (const [index, parameter] of parameters.slice(0,call.arguments.length).entries()) {
    const expression = call.arguments[index]!
    const expected = checker.getTypeOfSymbolAtLocation(parameter, call)
    // Only the published named/mixed overload's object parameter expands.
    if (parameter.name === 'input' || parameter.name === 'options') {
      const before=result.length
      if (!properties(expression, checker.getNonNullableType(expected), '')) {
        result.splice(before)
        result.push({...argument(checker,parameter.name,expected,expression,undefined,undefined,false,named),kind:'expression'})
        opaque=true
      }
    } else if(!referenceArray(expression,expected,parameter.name))result.push(argument(checker, parameter.name, expected, expression,undefined,undefined,isEndpointChoice(op,parameter.name),named))
  }
  // Variable options have no individually editable fields. Independently
  // resolved positional references still have exact author ranges, both
  // before and after replacing a marker. Keep all other opaque roles closed.
  return opaque ? result.map(a=>a.kind==='reference'&&a.referenceKind&&
    call.arguments.some(e=>e.getStart()===a.value.start&&e.end===a.value.end)
    ?a:{...a,kind:'expression'}) : result
}

// This table is revision-owned, not derived from rendered coordinates or
// inlay hints. Its roles originate in the actual resolved SDK signature.
export function analyzeSourceSites(identity: ExecutionIdentity, sources: ReadonlyMap<string, string>,
  sdk: ReadonlyMap<string, string>): SourceSites {
  if(identity.sourceFingerprint!==sourceFingerprint(sources))throw new Error('Source identity is stale')
  return analyzeProgramSites(identity,createProgram(sources,sdk,identity.entry.file))
}
// Discovery is only the compiler-derived UI entry/marker roster. Do not
// expose the Program, source edit authority, or execution approval.
export type CanvasSourceDiscovery = Readonly<{file:string;sourceFingerprint:string;entries:readonly string[];markers:readonly ArgumentSite[];namedMembers?:import('./sequential-record.ts').SequentialMemberDiscovery}>
// Share the same actual TypeScript Program for eligibility and provenance.
export function analyzeCanvasSourceSites(identity:ExecutionIdentity,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,
  onDiscovery?:(data:CanvasSourceDiscovery)=>void,namedMembers?:(program:ts.Program,file:string)=>CanvasSourceDiscovery['namedMembers']):SourceSites {
  if(identity.sourceFingerprint!==sourceFingerprint(sources))throw new Error('Source identity is stale')
  const program=createProgram(sources,sdk,identity.entry.file)
  const entries=canvasEntriesFromProgram(program,identity.entry.file)
  if(!entries.includes(identity.entry.exportName))throw new Error('Selected export is not an explicit Canvas preview')
  if(onDiscovery){
    const named=namedMembers?.(program,identity.entry.file)
    onDiscovery({file:identity.entry.file,sourceFingerprint:identity.sourceFingerprint,entries,markers:canvasMarkersFromProgram(program,identity.entry.file),...(named?{namedMembers:named}:{})})
  }
  return analyzeProgramSites(identity,program,true,true)
}
// Private compiler-issued custody for a proved literal wrapper call. The
// separate static Part graph does not infer a binding from its spelling.
export type NumericWrapperProof=Readonly<{kind:'numericWrapperProof'}>
type ProofFile=Readonly<{text:string;calls:ReadonlySet<string>}>
const wrapperProofs=new WeakMap<NumericWrapperProof,{identity:ExecutionIdentity;authors:ReadonlyMap<string,string>;files:ReadonlyMap<string,ProofFile>}>()
const callKey=(call:Span)=>call.start+':'+call.end
function recordNumericWrapperProof(identity:ExecutionIdentity,program:ts.Program,files:ReadonlyMap<string,{text:string;calls:readonly Span[]}>):NumericWrapperProof{
  const receipt=Object.freeze({kind:'numericWrapperProof' as const})
  const authors=new Map(program.getSourceFiles().flatMap(file=>{
    const path=authorPath(file.fileName)
    return path===undefined?[]:[[path,file.text] as const]
  }))
  wrapperProofs.set(receipt,{identity,authors,files:new Map([...files].map(([file,value])=>[file,{text:value.text,calls:new Set(value.calls.map(callKey))}]))})
  return receipt
}
export function numericWrapperGraphCurrent(proof:NumericWrapperProof|undefined,sources:ReadonlyMap<string,string>,entry:ExecutionIdentity['entry']):boolean{
  const owner=proof&&wrapperProofs.get(proof)
  return !!owner&&owner.identity.entry.file===entry.file&&owner.identity.entry.exportName===entry.exportName&&
    owner.identity.sourceFingerprint===sourceFingerprint(sources)&&[...owner.authors].every(([file,text])=>sources.get(file)===text)
}
export function admitsNumericWrapper(proof:NumericWrapperProof|undefined,file:string,text:string,call:Span):boolean{
  const owner=proof&&wrapperProofs.get(proof)?.files.get(file)
  return !!owner&&owner.text===text&&owner.calls.has(callKey(call))
}

const numericWrapperProofs=new WeakMap<ExecutionIdentity,{identity:ExecutionIdentity;proof:NumericWrapperProof}>()
// The immutable issuer identity is separate from any projected SourceSites
// wrapper; root-layer publication may copy the table, never its authority.
export function numericWrapperProofFor(table:SourceSites,identity:ExecutionIdentity):NumericWrapperProof|undefined{
  const record=numericWrapperProofs.get(table.identity)
  return record&&authorized({...identity,trusted:true},record.identity)?record.proof:undefined
}
function analyzeProgramSites(identity:ExecutionIdentity,program:ts.Program,bindingsEnabled=false,ordinaryNamed=false,formalLayerReferences=false):SourceSites {
  const checker = program.getTypeChecker()
  let hasAuthorDiagnostics=false
  const calls: CallSite[] = []
  const numericWrappers=new Map<string,{text:string;calls:Span[]}>()
  const bindings:BindingSite[]=[]
  const layerPublications:LayerPublicationProof[]=[],layerReferencePublications:LayerReferencePublicationProof[]=[]
  const pendingPicks:PendingPick[]=[]
  const helpers:{file:string;name:string;bindingName?:string;mapName?:string;styleName?:string}[]=[]
  const entryFile=program.getSourceFile(AUTHOR+identity.entry.file)
  const entryModule=entryFile&&checker.getSymbolAtLocation(entryFile)
  let entrySymbol=entryModule&&checker.getExportsOfModule(entryModule).find(symbol=>symbol.name===identity.entry.exportName)
  if(entrySymbol?.flags&&entrySymbol.flags&ts.SymbolFlags.Alias)entrySymbol=checker.getAliasedSymbol(entrySymbol)
  const entryDecl=entrySymbol?.valueDeclaration
  const entryPath=entryDecl&&authorPath(entryDecl.getSourceFile().fileName)
  const entryDefinition=entryPath&&entryDecl?{file:entryPath,range:range((entryDecl as ts.NamedDeclaration).name??entryDecl)}:undefined
  const diagnosticsByFile=new Map<ts.SourceFile,readonly ts.Diagnostic[]>()
  const localByFile=new Map<ts.SourceFile,ReturnType<typeof localNamedSourceBindings>>()
  const publications=new Map<ts.VariableDeclaration,PublishedNamedPart>()
  const literalUses=new WeakMap<ts.Node,Map<ts.Symbol,ts.Identifier[]>>()
  const diagnosticsFor=(file:ts.SourceFile)=>{
    let diagnostics=diagnosticsByFile.get(file)
    if(!diagnostics){diagnostics=[...program.getSyntacticDiagnostics(file),...program.getSemanticDiagnostics(file)];diagnosticsByFile.set(file,diagnostics)}
    return diagnostics
  }
  const cleanNode=(node:ts.Node)=>!diagnosticsFor(node.getSourceFile()).some(d=>d.start!==undefined&&d.start<node.end&&d.start+(d.length??0)>=node.getStart())
  if(ordinaryNamed)for(const file of program.getSourceFiles()){
    const path=authorPath(file.fileName);if(!path)continue
    const local=localNamedSourceBindings(checker,file,path,e=>!!sdkValue(checker,e,'definePart'),call=>{
      if(call.questionDotToken||!cleanNode(call))return
      const op=sdkOperation(checker.getResolvedSignature(call)?.getDeclaration())
      return op&&sdkValue(checker,call.expression,op)?op:undefined
    },call=>!!markerKind(call,e=>valueDeclaration(checker,e)),(decl,literal)=>cleanNode(decl)&&stableLiteralRecordUses(checker,decl,literalUses)?literalRecordShape(checker,literal):undefined)
    localByFile.set(file,local)
    for(const [decl,publication] of local.publications)publications.set(decl,publication)
  }
  for (const file of program.getSourceFiles()) {
    const path = authorPath(file.fileName)
    if (!path) continue
    const fileHash = hash(file.text)
    const identifiers=new Set<string>()
    const literalRecordUses=new WeakMap<ts.Node,Map<ts.Symbol,ts.Identifier[]>>()
    const initialCount=calls.length,initialBindings=bindings.length
    const diagnostics=diagnosticsFor(file)
    const localNamed=localByFile.get(file)
    const publicNamed=ordinaryNamed&&publications.size?publicNamedCallerBindings(checker,file,path,publications,
      call=>checker.getResolvedSignature(call)&&valueDeclaration(checker,call.expression),
      e=>!!sdkValue(checker,e,'definePart'),cleanNode):undefined
    const namedDefinition=(expression:ts.Expression)=>localNamed?.definition(expression)??publicNamed?.definition(expression)
    const wrapperCalls:Span[]=[]
    if(diagnostics.length)hasAuthorDiagnostics=true
    const visit = (node: ts.Node) => {
      publicNamed?.observe(node)
      if(ts.isIdentifier(node))identifiers.add(node.text)
      if(bindingsEnabled&&(ts.isIdentifier(node)||ts.isPropertyAccessExpression(node))&&!(ts.isPropertyAccessExpression(node.parent)&&node.parent.expression===node)){
        const isPart=(e:ts.Expression)=>!!sdkValue(checker,e,'definePart')
        const isHandle=(e:ts.Expression)=>{
          const declaration=valueDeclaration(checker,e)
          return !!declaration&&ts.isVariableDeclaration(declaration)&&ts.isIdentifier(declaration.name)
            &&(declaration.getSourceFile().fileName===SDK_GEOMETRY&&declaration.name.text==='defaultLayer'
              ||!!declaration.initializer&&ts.isCallExpression(declaration.initializer)&&!!sdkValue(checker,declaration.initializer.expression,'layer'))
        }
        const publication=layerPublicationPath(node,isPart,isHandle)
        if(publication){
          const handle=layerHandleProof(checker,node,publication.part,path)
          if(handle)layerPublications.push({file:path,...publication,handle})
        }else if(formalLayerReferences){
          const reference=layerReferencePublicationPath(node,isPart,isHandle)
          const handle=reference&&layerHandleProof(checker,node,reference.part,path)
          if(reference&&handle){
            const {fieldSpans,...owned}=reference
            layerReferencePublications.push({file:path,...owned,fieldSlots:fieldSpans.map(span=>path+':'+span.start+'-'+span.end),handle})
          }
        }
      }
      if(bindingsEnabled&&ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer
        &&ts.isVariableDeclarationList(node.parent)&&node.parent.flags&ts.NodeFlags.Const&&!ambientDeclaration(node)){
        const type=checker.getTypeAtLocation(node.name)
        const clean=!diagnostics.some(d=>d.start!==undefined&&d.start<node.end&&d.start+(d.length??0)>=node.getStart(file))
        const numberOnly=(t:ts.Type):boolean=>t.isUnion()?t.types.every(numberOnly):!!(t.flags&ts.TypeFlags.NumberLike)
        const init=node.initializer
        const directOperation=ts.isCallExpression(init)?sdkOperation(checker.getResolvedSignature(init)?.getDeclaration()):undefined
        // The constructor itself already owns its receipt. Avoid a second
        // receipt for the exact same geometry declaration; only actual
        // scalar consts and non-direct geometry aliases need this lane.
        const directGeometry=!!directOperation&&ts.isCallExpression(init)&&sdkValue(checker,init.expression,directOperation)
        const inspection=clean?(numberOnly(type)?'number':directGeometry?undefined:referenceType(checker,type)):undefined
        const directReference=(inspection==='point'||inspection==='path')&&reference(init)&&!!definitionOf(checker,init)
        // This is a read-only reveal candidate, not ordinary binding or
        // reference authority. Restrict to a single direct SDK geometry call.
        const computedKind=clean&&directGeometry&&!isTransform(directOperation!)?referenceType(checker,type):undefined
        const computed=computedKind==='point'||computedKind==='path'?{site:path+':'+range(init).start,kind:computedKind,name:node.name.text}:directReference&&(inspection==='point'||inspection==='path')?{alias:true as const,kind:inspection,name:node.name.text}:undefined

        const aggregateTransform=clean&&directGeometry&&isTransform(directOperation!)
        const candidateRecord=clean&&ts.isObjectLiteralExpression(init)?literalRecordShape(checker,init):undefined
        const finiteNamed=localNamed?.finiteBindings.get(node)
        const recordLiteral=finiteNamed?.shape??(candidateRecord&&stableLiteralRecordUses(checker,node,literalRecordUses)?candidateRecord:undefined)
        const sequential=localNamed?.bindings.get(node)
        if(sequential){
          bindings.push({id:path+':binding:'+node.name.getStart(file),file:path,fileHash,name:range(node.name),
            initializer:range(init),arrayLiteral:false,recordLiteral:sequential.shape,sequential:sequential.proof})
        }else if(referenceContainer(checker,type)||inspection==='number'||aggregateTransform||recordLiteral){
          const arrayMap=ts.isCallExpression(init)&&ts.isPropertyAccessExpression(init.expression)&&!init.questionDotToken
            &&!init.expression.questionDotToken&&init.expression.name.text==='map'&&ts.isArrayLiteralExpression(init.expression.expression)
            &&init.arguments.length===1&&(ts.isArrowFunction(init.arguments[0]!)||ts.isFunctionExpression(init.arguments[0]!))
            ?{receiverEnd:init.expression.expression.end,argsStart:init.arguments.pos}:undefined
          bindings.push({id:path+':binding:'+node.name.getStart(file),file:path,fileHash,name:range(node.name),
            initializer:range(init),arrayLiteral:ts.isArrayLiteralExpression(init),...(recordLiteral?{recordLiteral}:{}),...(finiteNamed?{finiteNamed:{...finiteNamed.proof,drawing:finiteNamed.drawing}}:{}),...(publicNamed?.bindings.get(node)?{publicNamed:publicNamed.bindings.get(node)!}:{}),...(arrayMap?{arrayMap}:{}),...(inspection?{inspection,inspectionName:node.name.text}:{}),...(directReference?{directReference:true as const}:{}),...(computed?{computed}:{})})
        }
      }
      if (ts.isCallExpression(node) && !node.questionDotToken) {
        const sig = checker.getResolvedSignature(node)
        const decl = valueDeclaration(checker,node.expression)
        const part = decl && ts.isVariableDeclaration(decl) && decl.initializer && ts.isCallExpression(decl.initializer)
          && ts.isVariableDeclarationList(decl.parent) && decl.parent.flags & ts.NodeFlags.Const
          && sdkValue(checker,decl.initializer.expression,'definePart')
        const presentation=!!sig&&(sdkValue(checker,node.expression,'style')?'style':sdkValue(checker,node.expression,'inLayer')?'inLayer':undefined)
        const operation = presentation||sdkOperation(sig?.getDeclaration()) || (part ? 'part' : undefined)
        const call = range(node)
        if(!diagnostics.length&&decl&&ts.isFunctionDeclaration(decl)&&isSdkFunctionDeclaration(decl)&&decl.name?.text==='numeric'&&literalNumericMetadata(node))wrapperCalls.push(call)
        if (operation && sig && (part || sdkValue(checker,node.expression,operation)) && !diagnostics.some(d => d.start !== undefined && d.start < call.end
          && d.start + (d.length ?? 0) >= call.start)) {
          const args = part||presentation ? [] : argumentsFor(checker, sig, node,namedDefinition)
          // Opaque object arguments retain their source/navigation evidence,
          // but no individual writable field is inferred.
          const definitionFile=part&&decl&&authorPath(decl.getSourceFile().fileName)
          const definition=definitionFile&&decl?{file:definitionFile,range:range((decl as ts.NamedDeclaration).name??decl)}:undefined
          const partOptions=part&&decl&&ts.isVariableDeclaration(decl)&&decl.initializer&&ts.isCallExpression(decl.initializer)?decl.initializer.arguments[0]:undefined
          const explicitPart=partOptions&&ts.isObjectLiteralExpression(partOptions)&&partOptions.properties.length===1
            &&ts.isPropertyAssignment(partOptions.properties[0]!)&&ts.isIdentifier(partOptions.properties[0]!.name)&&partOptions.properties[0]!.name.text==='draw'
          const proof=presentation?presentationTargetProof(checker,node,e=>!!sdkValue(checker,e,'definePart'),e=>!!sdkValue(checker,e,'style')||!!sdkValue(checker,e,'inLayer'),(e,indexed)=>presentationMember(checker,e,indexed),e=>!!sdkValue(checker,e,'group'),e=>presentationTargetKind(checker,e),e=>presentationRecordFactory(checker,e)):undefined
          const layerOperand=operation==='inLayer'&&node.arguments[1]?layerHandleProof(checker,node.arguments[1],proof?.part,path):undefined
          calls.push({ ...(definition?{definition}:{}),...(explicitPart?{explicitPart:true as const}:{}),...(presentation?{presentation:proof??null}:{}),...(operation==='layer'?{layerDeclaration:layerDeclarationProof(node,e=>!!sdkValue(checker,e,'definePart'))??null}:{}),...(layerOperand?{layerOperand}:{}),id: path + ':' + call.start, file: path, fileHash, call, operation, calleeEnd:node.expression.end,argsStart:node.arguments.pos,arguments: args ?? [] })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    if(wrapperCalls.length)numericWrappers.set(path,{text:file.text,calls:wrapperCalls})
    if(bindingsEnabled)pendingPicks.push(...pendingPickProjection(checker,file,path,calls.slice(initialCount),
      e=>!!sdkValue(checker,e,'definePart'),e=>!!sdkValue(checker,e,'canvas'),bindings))
    if(calls.length!==initialCount||bindings.length!==initialBindings){
      let name='__nuiTraceSourceCall'
      // TypeScript normalizes escaped identifier spelling. Text searching
      // would miss a different spelling of the same lexical binding.
      while(identifiers.has(name))name+='_'
      let bindingName='__nuiTraceSourceBinding'
      while(identifiers.has(bindingName))bindingName+='_'
      let mapName='__nuiTraceBoundArrayMap'
      while(identifiers.has(mapName))mapName+='_'
      let styleName='__nuiTracePresentation'
      while(identifiers.has(styleName))styleName+='_'
      helpers.push({file:path,name,...(bindings.length!==initialBindings?{bindingName}:{}),
        ...(bindings.slice(initialBindings).some(b=>b.arrayMap)?{mapName}:{}),...(calls.slice(initialCount).some(c=>(c.operation==='style'||c.operation==='inLayer'))?{styleName}:{})})
    }
  }
  numericWrapperProofs.delete(identity)
  if(!hasAuthorDiagnostics&&numericWrappers.size){
    const original=Object.freeze({...identity,entry:Object.freeze({...identity.entry}),
      dependencies:Object.freeze(identity.dependencies.map(dependency=>Object.freeze({...dependency})))})
    numericWrapperProofs.set(identity,{identity:original,proof:recordNumericWrapperProof(original,program,numericWrappers)})
  }
  return { identity, calls, helpers, ...(layerPublications.length?{layerPublications}:{}),...(formalLayerReferences?{layerReferencePublications}:{}), ...(pendingPicks.length?{pendingPicks}:{}), ...(hasAuthorDiagnostics?{hasAuthorDiagnostics:true}:{}), ...(bindingsEnabled?{bindings}:{}), ...(entryDefinition?{entryDefinition}:{}) }
}

// The cursor is allowed only in an actual omitted positional slot, not
// inside arbitrary author text. Filter real overload candidates by all
// present arguments; an unresolved or disagreeing role is not writable.
function viableSignatures(checker:ts.TypeChecker,node:ts.CallExpression,index:number){
  const candidates:ts.Signature[]=[]
  checker.getResolvedSignature(node,candidates)
  return candidates.flatMap(signature=>{
    const operation=sdkOperation(signature.getDeclaration()),params=signature.getParameters()
    if(!operation||!sdkValue(checker,node.expression,operation)||params.length<=index||params.length<node.arguments.length)return []
    const acceptable=node.arguments.every((arg,i)=>{
      if(ts.isSpreadElement(arg)||ts.isOmittedExpression(arg))return false
      const actual=checker.getTypeAtLocation(arg)
      return !(actual.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown))
        &&checker.isTypeAssignableTo(actual,checker.getTypeOfSymbolAtLocation(params[i]!,node))
    })
    if(!acceptable)return []
    const p=params[index]!
    const expected=checker.getTypeOfSymbolAtLocation(p,node)
    const referenceKind=referenceType(checker,expected)
    return [{operation,role:p.name,type:checker.typeToString(expected),arity:params.length,referenceKind}]
  })
}
function uniqueRole(viable:ReturnType<typeof viableSignatures>){
  const first=viable[0]
  return first&&viable.every(x=>x.role===first.role&&x.type===first.type&&x.operation===first.operation&&x.arity===first.arity)
    &&!['input','options'].includes(first.role)?first:undefined
}
// Validate the actual present expressions with the real compiler, including
// temporal-dead-zone and definite-assignment diagnostics. An incomplete call
// can otherwise select a different overload for its error. Complete only
// its later missing slots in a throwaway typecheck snapshot using bottom-type
// holes. These holes are never part of a returned patch and never evaluated.
function verifyDraftCompletion(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,
  path:string,entry:string,node:ts.CallExpression,index:number,role:NonNullable<ReturnType<typeof uniqueRole>>,
  program:ts.Program):boolean{
  const file=node.getSourceFile(),start=node.getStart(file)
  const missing=role.arity-node.arguments.length
  if(missing<0)return false
  if(missing>0){
    const close=node.getChildren(file).at(-1)
    if(close?.kind!==ts.SyntaxKind.CloseParenToken)return false
    const at=close.getStart(file)
    const holes=(node.arguments.hasTrailingComma||node.arguments.length===0?'':',')+Array(missing).fill('0 as never').join(',')
    const completed=new Map(sources).set(path,file.text.slice(0,at)+holes+file.text.slice(at))
    program=createProgram(completed,sdk,entry)
  }
  const completedFile=program.getSourceFile(AUTHOR+path)
  if(!completedFile)return false
  const checker=program.getTypeChecker()
  const diagnostics=[...program.getSyntacticDiagnostics(completedFile),...program.getSemanticDiagnostics(completedFile)]
  let verified=false
  const visit=(candidate:ts.Node)=>{
    if(ts.isCallExpression(candidate)&&candidate.getStart(completedFile)===start){
      const sig=checker.getResolvedSignature(candidate),op=sdkOperation(sig?.getDeclaration())
      const parameter=sig?.getParameters()[index],span=range(candidate)
      if(op===role.operation&&parameter?.name===role.role&&sdkValue(checker,candidate.expression,op)
        &&candidate.arguments.length===role.arity
        &&checker.typeToString(checker.getTypeOfSymbolAtLocation(parameter,candidate))===role.type
        &&!diagnostics.some(d=>d.start!==undefined&&d.start<span.end&&d.start+(d.length??0)>=span.start))verified=true
    }
    ts.forEachChild(candidate,visit)
  }
  visit(completedFile)
  return verified
}
function findDraftArgument(sources: ReadonlyMap<string, string>, sdk: ReadonlyMap<string, string>,
  path: string, cursor: number,entry:string) {
  const program = createProgram(sources,sdk,entry)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(AUTHOR+path)
  if (!file || cursor < 0 || cursor > file.text.length) return undefined
  const found:{argument:ArgumentSite;callStart:number;index:number;operation:string}[]=[]
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && !node.questionDotToken && cursor <= node.end && cursor >= node.arguments.pos) {
      const list = node.getChildren(file).find(child=>child.kind === ts.SyntaxKind.SyntaxList
        && child.pos === node.arguments.pos)
      const comma = list?.getChildren(file).at(-1)
      const close = node.getChildren(file).at(-1)
      if (node.arguments.hasTrailingComma && comma?.kind === ts.SyntaxKind.CommaToken
        && close?.kind === ts.SyntaxKind.CloseParenToken && cursor >= comma.end && cursor <= close.getStart(file)
        && !containsComment(file.text.slice(comma.end,close.getStart(file)))) {
        const index=node.arguments.length
        const role=uniqueRole(viableSignatures(checker,node,index))
        if(role&&verifyDraftCompletion(sources,sdk,path,entry,node,index,role,program))found.push({operation:role.operation,index,callStart:node.getStart(file),
          argument:{role:role.role,type:role.type,kind:'missing',value:{start:cursor,end:cursor},...(role.referenceKind?{referenceKind:role.referenceKind}:{})}})
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(file)
  return found.length===1?found[0]:undefined
}
export function incompleteArgument(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,path:string,cursor:number,entry=path){
  return findDraftArgument(sources,sdk,path,cursor,entry)?.argument
}
function replacementExpression(replacement:string,endpoint=false):boolean{
  const parsed=ts.createSourceFile('replacement.ts','('+replacement+')',ts.ScriptTarget.Latest,true)
  const statement=parsed.statements[0]
  if(parsed.statements.length!==1 || !statement || !ts.isExpressionStatement(statement)
    || !ts.isParenthesizedExpression(statement.expression))return false
  const expr=statement.expression.expression
  return expr.getStart(parsed)===1&&expr.end===replacement.length+1&&!containsComment(expr.getText())
    &&(literal(expr)||reference(expr)||endpoint&&endpointLiteral(expr))
}

export type ArgumentEdit = Readonly<{ file:string; range:Span; oldText:string; newText:string }>

// Build a patch only from the current source revision's exact table.
// The caller applies it through the editor's normal edit boundary.
export function planArgumentEdit(table: SourceSites, current: ExecutionIdentity, sources: ReadonlyMap<string,string>, sdk: ReadonlyMap<string,string>,
  site: string, role: string, replacement: string): ArgumentEdit | undefined {
  const candidate=argumentEditCandidate(table,current,sources,site,role,replacement)
  if(!candidate)return undefined
  const program=createProgram(candidate.sources,sdk,current.entry.file)
  const verified=analyzeProgramSites({...current,sourceFingerprint:candidate.fingerprint},program,false,!!table.bindings?.some(binding=>binding.sequential||binding.publicNamed))
  return candidate.validate(verified)
}

// A candidate is never a write. Canvas preparation can supply the checked
// table for this exact edit instead of constructing another TS Program.
export function argumentEditCandidate(table:SourceSites,current:ExecutionIdentity,sources:ReadonlyMap<string,string>,
  site:string,role:string,replacement:string,draftPadding?:Readonly<{before:string;after:string}>){
  if (!authorized({...current,trusted:true},table.identity)||current.sourceFingerprint!==sourceFingerprint(sources)) return undefined
  const call=table.calls.find(c=>c.id===site), arg=call?.arguments.find(a=>a.role===role)
  const source=call&&sources.get(call.file)
  if(!call || !arg || source===undefined || hash(source)!==call.fileHash || arg.kind==='expression' || arg.kind==='missing')return undefined
  // Restrict replacement to a literal or reference; actual TypeScript
  // resolution of the candidate below also verifies the resulting role.
  const endpoint=isEndpointChoice(call.operation,role)
  if(!replacementExpression(replacement,endpoint))return undefined
  const oldText=source.slice(arg.value.start,arg.value.end)
  // Only the exact draft layout proof supplies padding. The reference
  // itself still goes through the same bare replacement syntax check.
  if(draftPadding&&(arg.kind!=='reference'||arg.shorthand||!/^\s*$/u.test(draftPadding.before+draftPadding.after)))return
  const newText=draftPadding?draftPadding.before+replacement+draftPadding.after:
    oldText===replacement?oldText:arg.shorthand ? oldText+': '+replacement : replacement
  const candidate=new Map(sources)
  candidate.set(call.file,source.slice(0,arg.value.start)+newText+source.slice(arg.value.end))
  // The actual compiler must still resolve the same geometry operation and
  // role after the minimal edit; invalid types/bindings do not get a patch.
  const fingerprint=sourceFingerprint(candidate)
  return {sources:candidate,fingerprint,validate(verified:SourceSites){
    if(verified.identity.sourceFingerprint!==fingerprint||
      isTransform(call.operation)&&arg.referenceKind&&verified.hasAuthorDiagnostics)return undefined
    const next=verified.calls.find(c=>c.id===site&&c.operation===call.operation)?.arguments.find(a=>a.role===role)
    if(!next||next.kind==='expression'||isTransform(call.operation)&&arg.referenceKind!==next.referenceKind)return undefined
    return {file:call.file,range:arg.value,oldText,newText}
  }}
}

// These edits are for the transient compiler input only. Argument evaluation
// and callee evaluation retain their JS order; no author value is inspected
// twice. The original source table never uses transformed offsets.
export function instrumentSourceSites(table: SourceSites, path: string, text: string): string {
  const sites=table.calls.filter(c=>c.file===path)
  const bindings=table.bindings?.filter(b=>b.file===path)??[]
  if(!sites.length&&!bindings.length)return text
  const names=table.helpers.find(h=>h.file===path)
  const helper=names?.name
  const currentHash=hash(text)
  if(!helper||sites.some(site=>site.fileHash!==currentHash)||bindings.some(site=>site.fileHash!==currentHash)||bindings.length&&!names?.bindingName||sites.some(site=>(site.operation==='style'||site.operation==='inLayer'))&&!names?.styleName)throw new Error('Source trace table is stale')
  const pending=table.pendingPicks?.filter(p=>p.file===path)??[]
  const edits=sites.filter(site=>!heldByPick(pending,site.call)).flatMap(site=>[
    {start:site.call.start,end:site.call.start,text:((site.operation==='style'||site.operation==='inLayer')?names!.styleName!:helper)+'('+JSON.stringify(site.id)+','},
    {start:site.calleeEnd,end:site.argsStart,text:', ['},
    {start:site.call.end-1,end:site.call.end-1,text:(site.operation==='style'||site.operation==='inLayer')?'],'+JSON.stringify(site.presentation?{path:site.presentation.path,kind:site.presentation.kind,...(site.presentation.transformRecord?{transformRecord:true}:{})}:null):']'},
  ])
  edits.push(...pendingPickEdits(pending,text,names!.bindingName!))
  for(const binding of bindings){
    if(heldByPick(pending,binding.initializer))continue
    if(binding.sequential){
      if(!binding.recordLiteral||binding.sequential.captureAt<=binding.initializer.end||binding.sequential.captureAt>text.length)throw Error('Invalid sequential binding capture')
      const name=text.slice(binding.name.start,binding.name.end)
      edits.push({start:binding.sequential.captureAt,end:binding.sequential.captureAt,
        text:'\n;'+names!.bindingName+'('+JSON.stringify(binding.id)+',false,'+name+',undefined,'+JSON.stringify(binding.recordLiteral)+');'})
    }else if(binding.arrayMap){
      if(!names?.mapName)throw Error('Missing bound array map helper')
      edits.push({start:binding.initializer.start,end:binding.initializer.start,text:names.mapName+'('+JSON.stringify(binding.id)+','},
        {start:binding.arrayMap.receiverEnd,end:binding.arrayMap.argsStart,text:',()=>['},
        {start:binding.initializer.end-1,end:binding.initializer.end-1,text:']'})
    }else edits.push({start:binding.initializer.start,end:binding.initializer.start,text:names!.bindingName+'('+JSON.stringify(binding.id)+','+String(binding.arrayLiteral)+','},
      {start:binding.initializer.end,end:binding.initializer.end,text:binding.recordLiteral?','+(binding.inspection?JSON.stringify(binding.inspection):'undefined')+','+JSON.stringify(binding.recordLiteral)+')':binding.inspection?','+JSON.stringify(binding.inspection)+')':')'})
  }
  // At a shared offset, insert closing inner wrapper before opening the
  // following wrapper. Nested calls never overlap callee replacement spans.
  let transformed=text
  for(const edit of edits.sort((a,b)=>b.start-a.start||b.end-a.end)){
    transformed=transformed.slice(0,edit.start)+edit.text+transformed.slice(edit.end)
  }
  // ESM imports are linked before module evaluation regardless of textual
  // position. Append the trusted import on its own statement rather than
  // moving a legal leading hashbang, directive prologue or BOM.
  return transformed+'\n;import {traceSourceCall as '+helper+(names?.bindingName?', traceSourceBinding as '+names.bindingName:'')+(names?.mapName?', traceSourceArrayMap as '+names.mapName:'')+(names?.styleName?', tracePresentationCall as '+names.styleName:'')+'} from "nui:source-trace";\n'
}

export function selectedArgument(table:SourceSites,current:ExecutionIdentity,file:string,selection:Span) {
  if(!authorized({...current,trusted:true},table.identity)||selection.start>=selection.end)return undefined
  const matches=table.calls.filter(call=>call.file===file).flatMap(call=>call.arguments
    .filter(arg=>arg.kind!=='expression'&&arg.value.start===selection.start&&arg.value.end===selection.end)
    .map(argument=>({call,argument})))
  return matches.length===1?matches[0]:undefined
}

// A reference pick targets the *value* of an actual SDK geometry argument,
// not its name, UI hint or enclosing call. Tab-selected spans must be
// exact; a caret may be anywhere in the value, including its end.
export function referencePickArgument(table:SourceSites,current:ExecutionIdentity,file:string,selection:Span) {
  if(!authorized({...current,trusted:true},table.identity)
    ||!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start)return undefined
  const candidates=table.calls.filter(call=>call.file===file).flatMap(call=>call.arguments
    .filter(argument=>argument.kind==='reference'&&argument.referenceKind!==undefined)
    .map(argument=>({call,argument})))
  if(selection.start!==selection.end){
    const exact=candidates.filter(({argument})=>argument.value.start===selection.start&&argument.value.end===selection.end)
    return exact.length===1?exact[0]:undefined
  }
  const inside=candidates.filter(({argument})=>argument.value.start<=selection.start&&selection.start<argument.value.end)
  const matches=inside.length?inside:candidates.filter(({argument})=>argument.value.end===selection.start)
  return matches.length===1?matches[0]:undefined
}

export type ReferenceBinding = Readonly<{binding:string;members:readonly string[]}>
export type ReferenceExpression = Readonly<{binding:string;members:readonly string[];expression:string;sequentialInitialization:boolean}>

// Translate actual runtime declaration receipts into ordinary accessible
// expressions at the current author location. Never use a displayed path
// component as a guessed variable name. Imported aliases and namespaces
// are resolved using the same TypeScript Program as source sites.
export function scopedReferenceExpressions(table:SourceSites,current:ExecutionIdentity,sources:ReadonlyMap<string,string>,
  sdk:ReadonlyMap<string,string>,file:string,offset:number,receipts:readonly ReferenceBinding[]):readonly ReferenceExpression[]{
  return receipts.length?prepareScopedReferenceExpressions(table,current,sources,sdk,file,offset)?.(receipts)??[]:[]
}

// One lexical program and symbol-scope calculation for an explicitly requested
// keyboard Pick roster. The resolver never outlives its pinned snapshot.
export function prepareScopedReferenceExpressions(table:SourceSites,current:ExecutionIdentity,sources:ReadonlyMap<string,string>,
  sdk:ReadonlyMap<string,string>,file:string,offset:number):((receipts:readonly ReferenceBinding[])=>readonly ReferenceExpression[])|undefined {
  if(!authorized({...current,trusted:true},table.identity)||current.sourceFingerprint!==sourceFingerprint(sources)
    ||!Number.isSafeInteger(offset)||offset<0)return undefined
  return programReferenceExpressions(table,createProgram(sources,sdk,current.entry.file),file,offset)
}

export function programReferenceExpressions(table:SourceSites,program:ts.Program,file:string,offset:number){
  const checker=program.getTypeChecker()
  const source=program.getSourceFile(AUTHOR+file)
  if(!source||offset>source.end)return undefined
  let location:ts.Node=source
  const visit=(node:ts.Node)=>{
    // A caret at the end of a child is already outside that child.
    // In particular, the closing brace belongs to the block but the
    // insertion position immediately after it does not. The source file
    // itself remains the lexical location at EOF.
    if(node===source||(node.getStart(source)<=offset&&offset<node.end)){
      location=node;ts.forEachChild(node,visit)
    }
  }
  visit(source)
  // Finite capture exists only to authenticate an actual public caller.
  // Local B1 and ordinary literal query lanes remain unchanged.
  const bindingIds=new Map((table.bindings??[]).filter(b=>b.inspection!=='number'&&!b.finiteNamed).map(b=>[b.id,b]))
  const typeOnly=(symbol:ts.Symbol)=>symbol.declarations?.some(d=>{
    if(ts.isImportClause(d))return d.isTypeOnly
    if(ts.isImportSpecifier(d))return d.isTypeOnly||d.parent.parent.isTypeOnly
    if(ts.isNamespaceImport(d))return d.parent.isTypeOnly
    if(ts.isExportSpecifier(d))return d.isTypeOnly||d.parent.parent.isTypeOnly
    return false
  })
  const declared=(symbol:ts.Symbol):string|undefined=>{
    if(typeOnly(symbol))return undefined
    const resolved=symbol.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(symbol):symbol
    const decl=resolved.valueDeclaration
    if(!decl||!ts.isVariableDeclaration(decl)||!ts.isIdentifier(decl.name))return undefined
    const path=authorPath(decl.getSourceFile().fileName)
    return path&&path+':binding:'+decl.name.getStart()
  }
  const identifier=(name:string)=>/^[$_\p{ID_Start}][$_‌‍\p{ID_Continue}]*$/u.test(name)
  function suffix(base:ts.Type,members:readonly string[]){
    let result='',type=base
    for(const member of members){
      if(type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown)||checker.getNonNullableType(type)!==type)return undefined
      const property=checker.getPropertyOfType(type,member)
      if(property?.declarations?.some(d=>!!(ts.getCombinedModifierFlags(d)&(ts.ModifierFlags.Private|ts.ModifierFlags.Protected))))return undefined
      const numeric=/^(0|[1-9][0-9]*)$/u.test(member)
      if(identifier(member)&&property){
        result+='.'+member;type=checker.getTypeOfSymbolAtLocation(property,location)
      }else if(numeric){
        if(property){
          result+='['+member+']';type=checker.getTypeOfSymbolAtLocation(property,location)
        }else{
          const element=checker.getIndexTypeOfType(type,ts.IndexKind.Number)
          if(!element)return undefined
          // noUncheckedIndexedAccess is active. The exact selected array
          // member and proposal runtime proof justify a non-null assertion.
          result+='['+member+']!';type=element
        }
      }else return undefined
    }
    return referenceType(checker,type)?result:undefined
  }
  // A const textually before a use in another function need not have
  // initialized when that function actually runs. Prove only sequential
  // statements in one lexical execution (including nested ordinary blocks),
  // not ordering across callbacks, switch cases, modules or class code.
  const sameExecutionDeclaration=(symbol:ts.Symbol):ts.VariableDeclaration|undefined=>{
    const resolved=symbol.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(symbol):symbol
    const decl=resolved.valueDeclaration
    if(!decl||!ts.isVariableDeclaration(decl)||!decl.initializer||decl.getSourceFile()!==source
      ||!ts.isVariableDeclarationList(decl.parent)||!ts.isVariableStatement(decl.parent.parent))return undefined
    const block=decl.parent.parent.parent
    if(!ts.isBlock(block)&&!ts.isSourceFile(block))return undefined
    let node:ts.Node|undefined=location
    while(node&&node!==block){
      if(ts.isFunctionLike(node)||ts.isClassLike(node)||ts.isClassStaticBlockDeclaration(node)||ts.isModuleBlock(node))return undefined
      node=node.parent
    }
    return node===block?decl:undefined
  }
  const sequentialInitialization=(symbol:ts.Symbol):boolean=>{
    const decl=sameExecutionDeclaration(symbol)
    return !!decl&&!!(decl.parent.flags&ts.NodeFlags.Const)&&decl.initializer!.end<=offset
  }
  // Never advertise the current initializer or a later same-execution
  // lexical binding. Cross-execution timing remains a runtime-proof concern.
  const definitelyUninitialized=(symbol:ts.Symbol):boolean=>{
    const decl=sameExecutionDeclaration(symbol)
    return !!decl&&!!(decl.parent.flags&(ts.NodeFlags.Const|ts.NodeFlags.Let))&&decl.initializer!.end>offset
  }
  const byBinding=new Map<string,{expression:string;type:ts.Type;sequentialInitialization:boolean}[]>()
  const add=(id:string|undefined,expression:string,symbol:ts.Symbol)=>{
    if(!id||!bindingIds.has(id)||definitelyUninitialized(symbol))return
    const list=byBinding.get(id)??[]
    list.push({expression,type:checker.getTypeOfSymbolAtLocation(symbol,location),sequentialInitialization:sequentialInitialization(symbol)});byBinding.set(id,list)
  }
  for(const symbol of checker.getSymbolsInScope(location,ts.SymbolFlags.Value|ts.SymbolFlags.Alias)){
    if(!identifier(symbol.name))continue
    add(declared(symbol),symbol.name,symbol)
    if(!typeOnly(symbol)&&symbol.declarations?.length===1&&ts.isNamespaceImport(symbol.declarations[0]!)){
      const ns=checker.getAliasedSymbol(symbol)
      for(const member of checker.getExportsOfModule(ns))if(identifier(member.name))add(declared(member),symbol.name+'.'+member.name,member)
    }
  }
  return (receipts:readonly ReferenceBinding[])=>{
  const result:ReferenceExpression[]=[]
  const seen=new Set<string>()
  for(const receipt of receipts){
    for(const base of byBinding.get(receipt.binding)??[]){
      const sequence=bindingIds.get(receipt.binding)?.sequential
      let members:string|undefined
      if(sequence){
        if(!base.sequentialInitialization)continue
        const field=sequence.members.find(member=>member.producer&&member.members.every((key,index)=>receipt.members[index]===key)&&
          (receipt.members.length===member.members.length||member.kind==='path'&&receipt.members.length===member.members.length+1&&['start','end'].includes(receipt.members.at(-1)!)))
        if(field&&field.readyAt<offset&&receipt.members.every(identifier))members='.'+receipt.members.join('.')
      }else members=suffix(base.type,receipt.members)
      if(members===undefined)continue
      const expression=base.expression+members
      const key=JSON.stringify([receipt.binding,receipt.members,expression])
      if(!seen.has(key)){seen.add(key);result.push({binding:receipt.binding,members:receipt.members,expression,sequentialInitialization:base.sequentialInitialization})}
    }
  }
  return result
  }
}

// A partially typed positional call may still need later required arguments.
// Validate the inserted expression against every remaining compatible actual
// signature, rather than demanding that the entire draft compile already.
export function planIncompleteEdit(prior:ExecutionIdentity,current:ExecutionIdentity,
  sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,path:string,cursor:number,replacement:string):ArgumentEdit|undefined{
  if(!authorized({...current,trusted:true},prior)||current.sourceFingerprint!==sourceFingerprint(sources)
    ||!replacementExpression(replacement))return undefined
  const draft=findDraftArgument(sources,sdk,path,cursor,current.entry.file),source=sources.get(path)
  if(!draft||source===undefined)return undefined
  const patched=new Map(sources).set(path,source.slice(0,cursor)+replacement+source.slice(cursor))
  const program=createProgram(patched,sdk,current.entry.file),checker=program.getTypeChecker(),file=program.getSourceFile(AUTHOR+path)
  if(!file)return undefined
  let verified=false
  const visit=(node:ts.Node)=>{
    if(ts.isCallExpression(node)&&node.getStart(file)===draft.callStart){
      const arg=node.arguments[draft.index],role=uniqueRole(viableSignatures(checker,node,draft.index))
      if(arg&&arg.getStart(file)===cursor&&arg.end===cursor+replacement.length&&role
        &&role.operation===draft.operation&&role.role===draft.argument.role&&role.type===draft.argument.type
        &&(!reference(arg)||definitionOf(checker,arg)!==undefined)
        &&verifyDraftCompletion(patched,sdk,path,current.entry.file,node,draft.index,role,program))verified=true
    }
    ts.forEachChild(node,visit)
  }
  visit(file)
  return verified?{file:path,range:draft.argument.value,oldText:'',newText:replacement}:undefined
}

// A fresh snippet is a single new ordinary statement inserted into the
// exact previously executed source. The placeholder program is used only
// for TypeScript role/type evidence, never to run the author's pattern.
export type ExistingDraftChange=Readonly<{role:string;edit:ArgumentEdit}>
export type FreshReferenceDraft=Readonly<{
  file:string; insertion:Span; call:Span; operation:string;
  holes:readonly ArgumentSite[]; selected:ArgumentSite;
  existing?:Readonly<{target:CallSite;changes:readonly ExistingDraftChange[]}>
}>
const draftPlaceholder=(kind:'point'|'path')=>"(0 as unknown as import('@nuinuicad/sdk')."+(kind==='point'?'Point':'Path')+")"
// Find an actual blank after optional comments. Single-line comments
// require a newline before an insertion; comments themselves are never
// selected, replaced or fed into a synthetic completion.
function leadingDraftTrivia(text:string,start:number,limit:number):Span{
  const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,text.slice(start,limit))
  let blank=start,end=start,lineComment=false
  for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan()){
    if(token===ts.SyntaxKind.WhitespaceTrivia||token===ts.SyntaxKind.NewLineTrivia){
      end=start+scanner.getTextPos()
      if(lineComment&&token===ts.SyntaxKind.NewLineTrivia){blank=end;lineComment=false}
    }else if(token===ts.SyntaxKind.SingleLineCommentTrivia||token===ts.SyntaxKind.MultiLineCommentTrivia){
      end=start+scanner.getTextPos();blank=end;lineComment=token===ts.SyntaxKind.SingleLineCommentTrivia
    }else break
  }
  // If there is no newline after a line comment, the position is not a
  // usable hole. The caller requires a complete trivia span.
  return lineComment?{start:limit+1,end}: {start:blank,end}
}
function whitespaceOnly(text:string,start:number,end:number){return /^\s*$/u.test(text.slice(start,end))}
function insertionBounds(previous:string,current:string,statement:Span):Span|undefined{
  const length=current.length-previous.length
  if(length<=0||length<statement.end-statement.start)return undefined
  // Find the interval in which exactly one insertion reconstructs the old
  // bytes. Multiple equivalent whitespace anchors need not guess a token.
  let prefix=0,suffix=0
  while(prefix<previous.length&&previous[prefix]===current[prefix])prefix++
  while(suffix<previous.length&&previous[previous.length-1-suffix]===current[current.length-1-suffix])suffix++
  const start=Math.min(prefix,statement.start)
  if(start<Math.max(previous.length-suffix,statement.end-length,0)
    ||!whitespaceOnly(current,start,statement.start)||!whitespaceOnly(current,statement.end,start+length)
    ||current.slice(0,start)+current.slice(start+length)!==previous)return undefined
  return {start,end:start+length}
}
// Removing the inserted statement must also preserve its lexical
// container: an insertion inside an existing expression/comment is not
// a newly authorized statement, even if textual subtraction is possible.
function insertionAtStatementBoundary(previous:string,current:ts.SourceFile,statement:ts.Node,insertion:Span):boolean{
  const old=ts.createSourceFile(current.fileName,previous,ts.ScriptTarget.Latest,true)
  const offset=insertion.start,delta=insertion.end-offset
  const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,previous)
  for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan()){
    if(scanner.getTokenPos()>offset)break
    if(scanner.getTokenPos()<offset&&offset<scanner.getTextPos()
      &&token!==ts.SyntaxKind.WhitespaceTrivia&&token!==ts.SyntaxKind.NewLineTrivia)return false
    if(token===ts.SyntaxKind.SingleLineCommentTrivia&&scanner.getTextPos()===offset)return false
  }
  const parent=statement.parent
  let matches=0
  const visit=(node:ts.Node)=>{
    if((ts.isBlock(node)&&ts.isBlock(parent)||ts.isSourceFile(node)&&ts.isSourceFile(parent))
      &&node.getStart(old)===parent.getStart(current)&&node.end+delta===parent.end
      &&(ts.isBlock(node)?node.getStart(old)<offset&&offset<=node.end-1:offset>=0&&offset<=node.end)
      &&!node.statements.some(s=>s.getStart(old)<offset&&offset<s.end))matches++
    ts.forEachChild(node,visit)
  }
  visit(old)
  return matches===1
}
function newStatementCall(node:ts.Node):ts.CallExpression|undefined{
  if(!node.parent||!ts.isBlock(node.parent)&&!ts.isSourceFile(node.parent))return undefined
  if(ts.isExpressionStatement(node)&&ts.isCallExpression(node.expression))return node.expression
  if(ts.isVariableStatement(node)&&!node.modifiers?.length
    &&node.declarationList.flags&ts.NodeFlags.Const&&node.declarationList.declarations.length===1){
    const decl=node.declarationList.declarations[0]
    if(decl&&ts.isIdentifier(decl.name)&&decl.initializer&&ts.isCallExpression(decl.initializer))return decl.initializer
  }
  return undefined
}
type RawDraftHole=Readonly<{span:Span;trailing?:true}>
function rawDraftHoles(file:ts.SourceFile,call:ts.CallExpression):readonly RawDraftHole[]{
  const result:RawDraftHole[]=[]
  const children=call.getChildren(file),list=children.find(child=>child.kind===ts.SyntaxKind.SyntaxList&&child.pos===call.arguments.pos)
  const close=children.at(-1)
  if(!list||close?.kind!==ts.SyntaxKind.CloseParenToken)return []
  const commas=list.getChildren(file).filter(child=>child.kind===ts.SyntaxKind.CommaToken)
  let start=call.arguments.pos
  for(const comma of commas){
    const end=comma.getStart(file)
    const span=leadingDraftTrivia(file.text,start,end)
    if(span.end===end&&span.start<=span.end)result.push({span})
    start=comma.end
  }
  const end=close.getStart(file)
  const span=leadingDraftTrivia(file.text,start,end)
  if(span.end===end&&span.start<=span.end)result.push({span,trailing:true})
  const properties=(node:ts.Node)=>{
    if(ts.isPropertyAssignment(node)&&node.initializer.getWidth(file)===0){
      const colon=node.getChildren(file).find(child=>child.kind===ts.SyntaxKind.ColonToken)
      if(colon){
        const span=leadingDraftTrivia(file.text,colon.end,call.end)
        if(span.start<=span.end)result.push({span})
      }
      return
    }
    // Traverse the actual object/array fields, not nested author calls.
    if(ts.isObjectLiteralExpression(node)||ts.isArrayLiteralExpression(node)||ts.isPropertyAssignment(node))
      ts.forEachChild(node,properties)
  }
  for(const arg of call.arguments)properties(arg)
  return result.sort((a,b)=>a.span.start-b.span.start)
}

// A changed generic result can invalidate a declaration or a later use
// outside the call span. Check the complete authored program on proposal.
function cleanAuthorProgram(program:ts.Program){
  return program.getSourceFiles().every(file=>!authorPath(file.fileName)
    ||!program.getSyntacticDiagnostics(file).length&&!program.getSemanticDiagnostics(file).length)
}

function typedDraftHoles(current:ExecutionIdentity,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,
  file:string,call:Span,raw:readonly RawDraftHole[],placeholder:string,prior?:CallSite):{operation:string;holes:ArgumentSite[]}|undefined{
  if(!raw.length||raw.length>16)return undefined
  const text=sources.get(file)!
  let completed=text
  for(const hole of [...raw].reverse())completed=completed.slice(0,hole.span.start)+placeholder+completed.slice(hole.span.start)
  const filled=new Map(sources).set(file,completed)
  const identity={...current,sourceFingerprint:sourceFingerprint(filled)}
  const table=analyzeCanvasSourceSites(identity,filled,sdk)
  const target=table.calls.find(c=>c.file===file&&c.call.start===call.start&&c.call.end===call.end+raw.length*placeholder.length)
  if(!target)return undefined
  if(isTransform(target.operation)&&!target.arguments.some(a=>a.role==='source'&&a.referenceKind)
    &&!prior?.arguments.some(a=>a.role==='source'&&a.referenceKind))return undefined
  const holes:ArgumentSite[]=[]
  for(const [i,hole] of raw.entries()){
    const start=hole.span.start+i*placeholder.length
    const arg=target.arguments.find(a=>a.value.start===start&&a.value.end===start+placeholder.length)
    if(!arg)return undefined
    let kind=arg.referenceKind
    if(isTransform(target.operation)&&arg.role==='source'){
      // A probe must not choose S for an unconstrained fresh source.
      // A retained call already proved the erased role before this edit.
      if(placeholder!=='0 as never')return undefined
      if(!kind&&arg.type==='never')kind=prior?.arguments.find(a=>a.role==='source')?.referenceKind
    }
    if(!kind)return undefined
    holes.push({...arg,referenceKind:kind,kind:'missing',value:hole.span})
  }
  if(new Set(holes.map(a=>a.role)).size!==holes.length)return undefined
  return {operation:target.operation,holes}
}
function draftInterpretations(current:ExecutionIdentity,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,
  file:string,parsed:ts.SourceFile,call:ts.CallExpression,prior?:CallSite){
  const raw=rawDraftHoles(parsed,call)
  const alternatives=[raw,...(raw.some(h=>h.trailing)?[raw.filter(h=>!h.trailing)]:[])]
  const found:{operation:string;holes:ArgumentSite[]}[]=[]
  for(const holes of alternatives){
    // A never probe exposes concrete signatures; generic nested options
    // may infer never, so also probe actual SDK reference brands.
    for(const placeholder of ['0 as never',draftPlaceholder('point'),draftPlaceholder('path')]){
      const typed=typedDraftHoles(current,sources,sdk,file,range(call),holes,placeholder,prior)
      if(typed&&!found.some(item=>item.operation===typed.operation&&item.holes.length===typed.holes.length
        &&item.holes.every((hole,i)=>hole.role===typed.holes[i]?.role&&hole.referenceKind===typed.holes[i]?.referenceKind
          &&hole.value.start===typed.holes[i]?.value.start&&hole.value.end===typed.holes[i]?.value.end)))found.push(typed)
    }
  }
  return found
}
function selectDraftHole(holes:readonly ArgumentSite[],selection:Span){
  const selected=holes.filter(a=>selection.start>=a.value.start&&selection.end<=a.value.end)
  return selected.length===1?selected[0]:undefined
}

export function freshReferenceDraft(previous:ReadonlyMap<string,string>,sources:ReadonlyMap<string,string>,current:ExecutionIdentity,
  sdk:ReadonlyMap<string,string>,file:string,selection:Span):FreshReferenceDraft|undefined{
  const old=previous.get(file),text=sources.get(file)
  if(old===undefined||text===undefined||old===text||previous.size!==sources.size
    ||[...previous].some(([path,value])=>path!==file&&sources.get(path)!==value)
    ||!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start||selection.end>text.length)return undefined
  const parsed=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true)
  const found:FreshReferenceDraft[]=[]
  const visit=(node:ts.Node)=>{
    const call=newStatementCall(node)
    if(call&&!call.questionDotToken&&selection.start>=call.getStart(parsed)&&selection.end<=call.end){
      const insertion=insertionBounds(old,text,{start:node.getStart(parsed),end:node.end})
      if(insertion&&insertionAtStatementBoundary(old,parsed,node,insertion)){
        for(const typed of draftInterpretations(current,sources,sdk,file,parsed,call)){
          const selected=selectDraftHole(typed.holes,selection)
          if(selected)found.push({file,insertion,call:range(call),operation:typed.operation,holes:typed.holes,selected})
        }
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(parsed)
  return found.length===1?found[0]:undefined
}

// Map disjoint edits of known old argument values to the current source.
// Every untouched byte (including comments and other arguments) must be
// identical. The prior source table owns the editable slot identities.
function applyExistingDraftChanges(old:string,target:CallSite,changes:readonly ExistingDraftChange[]){
  const ordered=[...changes].sort((a,b)=>a.edit.range.start-b.edit.range.start)
  if(!ordered.length||ordered.length>16||new Set(ordered.map(c=>c.role)).size!==ordered.length)return undefined
  let text='',from=0
  const ranges=new Map<string,Span>()
  for(const {role,edit} of ordered){
    const arg=target.arguments.find(a=>a.role===role&&a.kind==='reference'&&a.referenceKind&&!a.shorthand)
    if(!arg||edit.file!==target.file||edit.range.start!==arg.value.start||edit.range.end!==arg.value.end
      ||edit.range.start<from||old.slice(edit.range.start,edit.range.end)!==edit.oldText)return undefined
    text+=old.slice(from,edit.range.start)
    ranges.set(role,{start:text.length,end:text.length+edit.newText.length})
    text+=edit.newText;from=edit.range.end
  }
  return {text:text+old.slice(from),ranges}
}
export function existingReferenceDraft(table:SourceSites,previous:ReadonlyMap<string,string>,sources:ReadonlyMap<string,string>,
  current:ExecutionIdentity,sdk:ReadonlyMap<string,string>,file:string,selection:Span,retained?:readonly ExistingDraftChange[]):FreshReferenceDraft|undefined{
  const old=previous.get(file),text=sources.get(file)
  if(old===undefined||text===undefined||old===text||previous.size!==sources.size
    ||[...previous].some(([path,value])=>path!==file&&sources.get(path)!==value)
    ||!Number.isSafeInteger(selection.start)||!Number.isSafeInteger(selection.end)
    ||selection.start<0||selection.end<selection.start||selection.end>text.length)return undefined
  const parsed=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true)
  const targets=table.calls.filter(c=>c.file===file&&c.call.start<=selection.start&&c.call.end+(text.length-old.length)>=selection.end
    &&text.startsWith(old.slice(0,c.call.start))&&text.endsWith(old.slice(c.call.end)))
  const found:FreshReferenceDraft[]=[]
  const visit=(node:ts.Node)=>{
    if(ts.isCallExpression(node)&&!node.questionDotToken){
      const target=targets.find(c=>c.call.start===node.getStart(parsed)&&c.call.end+(text.length-old.length)===node.end)
      if(target){
        for(const typed of draftInterpretations(current,sources,sdk,file,parsed,node,target)){
          if(typed.operation!==target.operation)continue
          const detected=[...typed.holes].sort((a,b)=>a.value.start-b.value.start)
          let changes:ExistingDraftChange[]|undefined=retained?[...retained]:undefined
          if(!changes){
            // Initial admission permits only whitespace in multiple erased
            // reference values of one actual previously evaluated call.
            if(detected.length<2)continue
            const made:ExistingDraftChange[]=[]
            let delta=0,valid=true
            for(const hole of detected){
              const arg=target.arguments.find(a=>a.role===hole.role&&a.kind==='reference'&&a.referenceKind===hole.referenceKind&&!a.shorthand)
              if(!arg){valid=false;break}
              const start=arg.value.start+delta
              const tail=leadingDraftTrivia(old,arg.value.end,target.call.end)
              const end=hole.value.end-(tail.end-arg.value.end)
              if(start<hole.value.start||end<start||end>hole.value.end
                ||!whitespaceOnly(text,start,end)||text.slice(end,hole.value.end)!==old.slice(arg.value.end,tail.end)){valid=false;break}
              const edit:ArgumentEdit={file,range:arg.value,oldText:old.slice(arg.value.start,arg.value.end),newText:text.slice(start,end)}
              made.push({role:arg.role,edit});delta+=edit.newText.length-edit.oldText.length
            }
            if(!valid)continue
            changes=made
          }
          if(changes.length<2)continue
          const exact=applyExistingDraftChanges(old,target,changes)
          if(!exact||exact.text!==text)continue
          const blanks=changes.filter(c=>whitespaceOnly(c.edit.newText,0,c.edit.newText.length))
          if(blanks.length!==detected.length||detected.some(h=>!blanks.some(c=>c.role===h.role)
            ||!target.arguments.some(a=>a.role===h.role&&a.referenceKind===h.referenceKind)))continue
          const holes=detected.map(h=>({...h,value:exact.ranges.get(h.role)!}))
          if(holes.some((h,i)=>!h.value||h.value.start<detected[i]!.value.start||h.value.end>detected[i]!.value.end))continue
          // Cursor or native Tab selection can only edit the erased old
          // value's exact mapped range, not surrounding argument trivia.
          const selected=selectDraftHole(holes,selection)
          if(selected)found.push({file,insertion:range(node),call:range(node),operation:typed.operation,holes,selected,existing:{target,changes}})
        }
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(parsed)
  return found.length===1?found[0]:undefined
}
export type FreshReferenceEdit=Readonly<{write:ArgumentEdit; completed:boolean; insertion:Span; call:Span; changes?:readonly ExistingDraftChange[]}>

// Validate the chosen actual declaration and role in a throwaway completed
// type-checking view. Other holes use their proven SDK types. Only the
// real chosen expression enters the returned editor patch.
export function planFreshReferenceEdit(table:SourceSites,previous:ReadonlyMap<string,string>,sources:ReadonlyMap<string,string>,
  current:ExecutionIdentity,sdk:ReadonlyMap<string,string>,file:string,selection:Span,candidate:ReferenceExpression,
  verifiedDraft?:FreshReferenceDraft):FreshReferenceEdit|undefined{
  if(!replacementExpression(candidate.expression))return undefined
  const draft=verifiedDraft??freshReferenceDraft(previous,sources,current,sdk,file,selection)
  const original=previous.get(file),text=sources.get(file)
  const binding=table.bindings?.find(b=>b.id===candidate.binding&&b.inspection!=='number')
  if(!draft||original===undefined||text===undefined||!binding)return undefined
  const write:ArgumentEdit={file,range:selection,oldText:text.slice(selection.start,selection.end),newText:candidate.expression}
  const placeholder=(h:ArgumentSite)=>isTransform(draft.operation)&&h.role==='source'
    ?draft.existing?.changes.find(c=>c.role==='source')?.edit.oldText??'0 as never'
    :draftPlaceholder(h.referenceKind!)
  const edits=draft.holes.map(h=>h.role===draft.selected.role
    ?{range:selection,text:candidate.expression,role:h.role,kind:h.referenceKind!}
    :{range:{start:h.value.start,end:h.value.start},text:placeholder(h),role:h.role,kind:h.referenceKind!})
    .sort((a,b)=>a.range.start-b.range.start)
  let synthetic=text,delta=0
  const ranges=new Map<string,{span:Span;kind:'point'|'path'}>()
  for(const edit of edits){
    const start=edit.range.start+delta,end=edit.range.end+delta
    synthetic=synthetic.slice(0,start)+edit.text+synthetic.slice(end)
    ranges.set(edit.role,{span:{start,end:start+edit.text.length},kind:edit.kind})
    delta+=edit.text.length-(end-start)
  }
  const filled=new Map(sources).set(file,synthetic)
  const identity={...current,sourceFingerprint:sourceFingerprint(filled)}
  const program=createProgram(filled,sdk,identity.entry.file)
  if(!canvasEntriesFromProgram(program,identity.entry.file).includes(identity.entry.exportName)
    ||isTransform(draft.operation)&&!cleanAuthorProgram(program))return undefined
  const typed=analyzeProgramSites(identity,program,true)
  const call=typed.calls.find(c=>c.file===file&&c.call.start===draft.call.start&&c.call.end===draft.call.end+delta&&c.operation===draft.operation)
  if(!call||[...ranges].some(([role,{span,kind}])=>!call.arguments.some(a=>a.role===role&&a.referenceKind===kind
    &&a.value.start===span.start&&a.value.end===span.end)))return undefined
  const chosen=call.arguments.find(a=>a.role===draft.selected.role)
  if(chosen?.kind!=='reference'||!chosen.definition)return undefined
  const mappedBoundary=draft.existing?.target.call.end??draft.insertion.start
  if(draft.existing&&binding.file===file&&binding.name.start>=draft.existing.target.call.start&&binding.name.start<mappedBoundary)return undefined
  const movedBindingPosition=binding.name.start+(binding.file===file&&binding.name.start>=mappedBoundary?synthetic.length-original.length:0)
  const mappedBinding=binding.file+':binding:'+movedBindingPosition
  const requalified=scopedReferenceExpressions(typed,identity,filled,sdk,file,chosen.value.start,[{binding:mappedBinding,members:candidate.members}])
    .find(c=>c.expression===candidate.expression)
  if(!requalified)return undefined
  // Earlier partial picks must not rely on dynamic indexed membership or
  // control-flow execution proof that has not happened yet.
  if(draft.holes.length>1&&(!candidate.sequentialInitialization||!requalified.sequentialInitialization
    ||candidate.members.some(member=>/^(0|[1-9][0-9]*)$/u.test(member))))return undefined
  const writeDelta=candidate.expression.length-write.oldText.length
  let changes:readonly ExistingDraftChange[]|undefined
  if(draft.existing){
    const existing=draft.existing
    const actual=applyExistingDraftChanges(original,existing.target,existing.changes)
    const slot=actual?.ranges.get(draft.selected.role)
    if(!actual||actual.text!==text||!slot||selection.start<slot.start||selection.end>slot.end)return undefined
    changes=existing.changes.map(c=>c.role===draft.selected.role?{...c,edit:{...c.edit,
      newText:c.edit.newText.slice(0,selection.start-slot.start)+candidate.expression+c.edit.newText.slice(selection.end-slot.start)}}:c)
    const next=applyExistingDraftChanges(original,existing.target,changes)
    if(next?.text!==text.slice(0,selection.start)+candidate.expression+text.slice(selection.end))return undefined
  }
  return {write,completed:draft.holes.length===1,insertion:{start:draft.insertion.start,end:draft.insertion.end+writeDelta},
    call:{start:draft.call.start,end:draft.call.end+writeDelta},...(changes?{changes}:{})}
}

// Static return authoring: the actual SDK definePart callback and exact
// lexical const declarations are the authority. No pattern is evaluated.
export type ReturnGeometryCandidate=Readonly<{name:string;kind:'point'|'path'|'part'|'array'|'record'}>
type ReturnGeometryTarget={callback:ts.ArrowFunction|ts.FunctionExpression;object:ts.ObjectLiteralExpression;statement?:ts.ReturnStatement}
function unwrapReturnExpression(expression:ts.Expression):ts.Expression{
  while(ts.isParenthesizedExpression(expression)||ts.isSatisfiesExpression(expression))expression=expression.expression
  return expression
}
function singleCallbackReturn(callback:ReturnGeometryTarget['callback'],statement:ts.ReturnStatement):boolean{
  let count=0
  function visit(node:ts.Node){
    if(ts.isFunctionLike(node))return
    if(ts.isReturnStatement(node))count++
    ts.forEachChild(node,visit)
  }
  visit(callback.body)
  return count===1&&ts.isBlock(callback.body)&&statement.parent===callback.body
}
// The explicit authoring API has exactly one inline draw callback. Do not
// treat a shared callback, spread, getter or other options object as an edit
// target. Return authoring inspects the *drawing* member, never refs.
function returnPartCall(callback:ReturnGeometryTarget['callback']):{call:ts.CallExpression;explicit:boolean}|undefined{
  const parent=callback.parent
  if(ts.isCallExpression(parent)&&parent.arguments[0]===callback)return {call:parent,explicit:false}
  if(!ts.isPropertyAssignment(parent)||parent.initializer!==callback||!ts.isIdentifier(parent.name)||parent.name.text!=='draw')return
  const options=parent.parent,call=options.parent
  if(ts.isObjectLiteralExpression(options)&&options.properties.length===1&&ts.isCallExpression(call)&&call.arguments.length===1&&call.arguments[0]===options)return {call,explicit:true}
}
function syntacticPartCallee(source:ts.SourceFile,callback:ReturnGeometryTarget['callback']):boolean{
  const owner=returnPartCall(callback)
  if(!owner)return false
  const {call}=owner
  const expression=call.expression
  const binding=ts.isIdentifier(expression)?expression.text
    :ts.isPropertyAccessExpression(expression)&&ts.isIdentifier(expression.expression)?expression.expression.text:undefined
  if(!binding)return false
  const hasName=(name:ts.BindingName):boolean=>ts.isIdentifier(name)?name.text===binding
    :name.elements.some(element=>!ts.isOmittedExpression(element)&&hasName(element.name))
  // A direct import is only a coarse, fast context hint; suppress locally
  // shadowed spellings without type-checking every cursor movement.
  for(let owner:ts.Node|undefined=call.parent;owner&&owner!==source;owner=owner.parent){
    if(ts.isFunctionLike(owner)&&owner.parameters.some(parameter=>hasName(parameter.name)))return false
    if(ts.isCatchClause(owner)&&owner.variableDeclaration&&hasName(owner.variableDeclaration.name))return false
    if(ts.isBlock(owner)&&owner.statements.some(statement=>
      ts.isVariableStatement(statement)?statement.declarationList.declarations.some(declaration=>hasName(declaration.name))
      :(ts.isFunctionDeclaration(statement)||ts.isClassDeclaration(statement))&&statement.name?.text===binding))return false
  }
  return source.statements.some(statement=>{
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier)
      ||statement.moduleSpecifier.text!=='@nuinuicad/sdk'||statement.importClause?.isTypeOnly)return false
    const bindings=statement.importClause?.namedBindings
    if(!bindings)return false
    if(ts.isNamedImports(bindings)&&ts.isIdentifier(expression))
      return bindings.elements.some(specifier=>!specifier.isTypeOnly&&(specifier.propertyName??specifier.name).text==='definePart'&&specifier.name.text===expression.text)
    return ts.isNamespaceImport(bindings)&&ts.isPropertyAccessExpression(expression)&&!expression.questionDotToken
      &&ts.isIdentifier(expression.expression)&&bindings.name.text===expression.expression.text&&expression.name.text==='definePart'
  })
}
// A native Source context click in the indentation or trailing horizontal
// whitespace of the same return line still belongs to that statement. Do
// not consume a neighboring statement, comment, or adjacent empty line.
function returnStatementContextRange(source:ts.SourceFile,node:ts.Statement):Span{
  const span=range(node),line=source.getLineAndCharacterOfPosition(span.start).line
  const start=source.getLineStarts()[line]!
  let end=span.end
  while(source.text[end]===' '||source.text[end]==='\t')end++
  return {start:/^[ \t]*$/.test(source.text.slice(start,span.start))?start:span.start,end}
}
function collectReturnGeometryTargets(source:ts.SourceFile):readonly {target:ReturnGeometryTarget;range:Span}[]{
  const matches:{target:ReturnGeometryTarget;range:Span}[]=[]
  function visit(node:ts.Node){
    if(ts.isReturnStatement(node)&&node.expression&&ts.isBlock(node.parent)){
      const callback=node.parent.parent,object=unwrapReturnExpression(node.expression)
      if((ts.isArrowFunction(callback)||ts.isFunctionExpression(callback))&&ts.isObjectLiteralExpression(object)&&singleCallbackReturn(callback,node))
        matches.push({target:{callback,object,statement:node},range:returnStatementContextRange(source,node)})
    }else if(ts.isArrowFunction(node)&&!ts.isBlock(node.body)){
      const object=unwrapReturnExpression(node.body)
      if(ts.isObjectLiteralExpression(object))matches.push({target:{callback:node,object},range:range(node.body)})
    }
    ts.forEachChild(node,visit)
  }
  visit(source)
  return matches
}
function authoringReturnTargets(source:ts.SourceFile){
  return collectReturnGeometryTargets(source).flatMap(item=>{
    const owner=returnPartCall(item.target.callback)
    if(!owner?.explicit)return [item]
    const fields=new Map<string,ts.Expression>()
    for(const property of item.target.object.properties){
      if(!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property))return []
      const name=propertyKey(property.name)
      if(name!=='drawing'&&name!=='refs'||fields.has(name)||ts.isShorthandPropertyAssignment(property)&&property.objectAssignmentInitializer)return []
      fields.set(name,ts.isPropertyAssignment(property)?property.initializer:property.name)
    }
    const drawing=fields.get('drawing')
    const object=drawing&&unwrapReturnExpression(drawing)
    if(!object||!ts.isObjectLiteralExpression(object))return []
    // Selecting refs must not accidentally offer to append to drawing.
    return [{target:{...item.target,object},range:range(object)}]
  })
}
function returnGeometryTarget(source:ts.SourceFile,offset:number):ReturnGeometryTarget|undefined{
  if(!Number.isSafeInteger(offset)||offset<0||offset>source.end)return undefined
  const matches=authoringReturnTargets(source).filter(({range})=>range.start<=offset&&offset<=range.end)
  return matches.length===1?matches[0]?.target:undefined
}
function returnGeometrySpansFromSource(source:ts.SourceFile):readonly Span[]{
  return authoringReturnTargets(source).filter(item=>syntacticPartCallee(source,item.target.callback)).map(item=>item.range)
}
export function returnGeometryTargetSpans(text:string):readonly Span[]{
  return returnGeometrySpansFromSource(ts.createSourceFile('return.ts',text,ts.ScriptTarget.Latest,true))
}
export function mayAddReturnGeometry(text:string,offset:number):boolean{
  return returnGeometryTargetSpans(text).filter(range=>range.start<=offset&&offset<=range.end).length===1
}
function geometryCandidateKind(checker:ts.TypeChecker,type:ts.Type,depth=0):ReturnGeometryCandidate['kind']|undefined{
  if(depth>8||type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return undefined
  if(type.isUnion()){
    const kinds=type.types.map(member=>geometryCandidateKind(checker,member,depth+1))
    return kinds.length&&kinds.every(kind=>kind&&kind===kinds[0])?kinds[0]:undefined
  }
  const reference=referenceType(checker,type)
  if(reference)return reference
  if(checker.isArrayType(type)||checker.isTupleType(type)){
    const element=checker.getIndexTypeOfType(type,ts.IndexKind.Number)
    return element&&geometryCandidateKind(checker,element,depth+1)?'array':undefined
  }
  return referenceContainer(checker,type)?'part':undefined
}
type NamedObjectTarget=Readonly<{callback:ts.ArrowFunction|ts.FunctionExpression;object:ts.ObjectLiteralExpression;statement:ts.VariableStatement;declaration:ts.VariableDeclaration;annotation:ts.TypeReferenceNode;range:Span}>
function namedObjectTargets(source:ts.SourceFile){
  const targets:NamedObjectTarget[]=[],namedTypes=new Set<string>()
  for(const statement of source.statements){
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier)||statement.moduleSpecifier.text!=='@nuinuicad/sdk')continue
    const bindings=statement.importClause?.namedBindings
    if(bindings&&ts.isNamedImports(bindings))for(const element of bindings.elements)if((element.propertyName??element.name).text==='Named')namedTypes.add(element.name.text)
  }
  if(!namedTypes.size)return targets
  function visit(node:ts.Node){
    if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer&&ts.isSatisfiesExpression(node.initializer)&&
      ts.isObjectLiteralExpression(node.initializer.expression)&&ts.isTypeReferenceNode(node.initializer.type)&&ts.isIdentifier(node.initializer.type.typeName)&&
      namedTypes.has(node.initializer.type.typeName.text)&&node.initializer.type.typeArguments?.length===1&&ts.isVariableDeclarationList(node.parent)&&node.parent.flags&ts.NodeFlags.Const&&
      ts.isVariableStatement(node.parent.parent)&&ts.isBlock(node.parent.parent.parent)){
      const block=node.parent.parent.parent,callback=block.parent
      if((ts.isArrowFunction(callback)||ts.isFunctionExpression(callback))&&returnPartCall(callback)?.explicit&&syntacticPartCallee(source,callback))
        targets.push({callback,object:node.initializer.expression,statement:node.parent.parent,declaration:node,annotation:node.initializer.type,range:range(node.initializer.expression)})
    }
    ts.forEachChild(node,visit)
  }
  visit(source);return targets
}
function namedObjectContextRange(source:ts.SourceFile,target:NamedObjectTarget){
  return target.statement.declarationList.declarations.length===1?returnStatementContextRange(source,target.statement):range(target.declaration)
}
function namedObjectSpansFromSource(source:ts.SourceFile,targets=namedObjectTargets(source)):readonly Span[]{
  const spans:Span[]=[]
  for(const target of targets){
    spans.push(namedObjectContextRange(source,target))
    if(!ts.isBlock(target.callback.body))continue
    for(const statement of target.callback.body.statements){
      if(statement===target.statement)break
      if(ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const)spans.push(returnStatementContextRange(source,statement))
    }
  }
  return spans
}
export function namedObjectContextSpans(text:string):readonly Span[]{
  return namedObjectSpansFromSource(ts.createSourceFile('named.ts',text,ts.ScriptTarget.Latest,true))
}
export function sourceRosterContextSpans(text:string){
  const source=ts.createSourceFile('source.ts',text,ts.ScriptTarget.Latest,true)
  const targets=namedObjectTargets(source)
  return {returns:returnGeometrySpansFromSource(source),named:namedObjectSpansFromSource(source,targets),members:targets.map(target=>namedObjectContextRange(source,target))}
}
function checkedNamedLeaf(checker:ts.TypeChecker,target:NamedObjectTarget){
  const reference=target.annotation
  let symbol=checker.getSymbolAtLocation(reference.typeName)
  if(symbol?.flags&&symbol.flags&ts.SymbolFlags.Alias)symbol=checker.getAliasedSymbol(symbol)
  if(symbol?.declarations?.length!==1||!isSdkNamedType(symbol.declarations[0]!))return
  const expected=checker.getTypeFromTypeNode(reference.typeArguments![0]!)
  if(!(expected.isUnion()?expected.types:[expected]).every(type=>!!referenceType(checker,type))||
    !checker.isTypeAssignableTo(checker.getTypeAtLocation(target.object),checker.getTypeFromTypeNode(reference)))return
  return expected
}
type GeometryAuthoringTarget={callback:ReturnGeometryTarget['callback'];object:ts.ObjectLiteralExpression;statement?:ts.Statement}
function returnGeometryAnalysis(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,offset:number){
  if(!sources.has(file))return undefined
  const program=createProgram(sources,sdk,file),source=program.getSourceFile(AUTHOR+file)
  if(!source||program.getSyntacticDiagnostics(source).length)return undefined
  const target=returnGeometryTarget(source,offset)
  if(!target)return undefined
  return geometryAuthoringAnalysis(program,source,target)
}
function geometryAuthoringAnalysis(program:ts.Program,source:ts.SourceFile,target:GeometryAuthoringTarget,expected?:ts.Type){
  const checker=program.getTypeChecker()
  const {callback,object,statement}=target
  const owner=returnPartCall(callback)
  if(!owner||!sdkValue(checker,owner.call.expression,'definePart'))return undefined
  if(object.properties.some(property=>!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property)))return undefined
  const diagnostics=new Map<ts.SourceFile,readonly ts.Diagnostic[]>([[source,program.getSemanticDiagnostics(source)]])
  const local=new Map<ts.Symbol,ts.VariableDeclaration>()
  if(statement&&ts.isBlock(callback.body)){
    for(const item of callback.body.statements){
      if(item===statement)break
      if(!ts.isVariableStatement(item)||!(item.declarationList.flags&ts.NodeFlags.Const))continue
      for(const declaration of item.declarationList.declarations){
        if(!declaration.initializer||!ts.isIdentifier(declaration.name)||ambientDeclaration(declaration))continue
        const symbol=checker.getSymbolAtLocation(declaration.name)
        if(symbol?.valueDeclaration===declaration)local.set(symbol,declaration)
      }
    }
  }
  // Follow actual immutable bindings, never the type annotation alone. A
  // direct alias inherits its producer's validity and canonical identity.
  const hasDiagnostic=(declaration:ts.Declaration)=>{
    const owner=declaration.getSourceFile()
    let entries=diagnostics.get(owner)
    if(!entries){entries=[...program.getSyntacticDiagnostics(owner),...program.getSemanticDiagnostics(owner)];diagnostics.set(owner,entries)}
    return entries.some(d=>d.start!==undefined&&d.start<declaration.end&&d.start+(d.length??0)>declaration.getStart(owner))
  }
  const unsafeAssertion=(node:ts.Node):boolean=>ts.isAsExpression(node)||ts.isTypeAssertionExpression(node)
    ||ts.isNonNullExpression(node)||ts.forEachChild(node,unsafeAssertion)===true
  // A candidate inherits diagnostics and initialization evidence through
  // actual author value declarations, not just the candidate table. SDK and
  // standard library declarations are sealed by the compiler host.
  const validity=new Map<ts.Declaration,boolean>()
  function validDeclaration(declaration:ts.Declaration,seen=new Set<ts.Declaration>()):boolean{
    if(!authorPath(declaration.getSourceFile().fileName))return true
    const known=validity.get(declaration)
    if(known!==undefined)return known
    if(seen.has(declaration)||hasDiagnostic(declaration))return false
    if(ts.isBindingElement(declaration)){
      let owner:ts.Node=declaration
      while(ts.isBindingElement(owner)||ts.isObjectBindingPattern(owner)||ts.isArrayBindingPattern(owner))owner=owner.parent
      return ts.isParameter(owner)&&validDeclaration(owner,seen)
    }
    if(ts.isParameter(declaration))return !declaration.initializer||!unsafeAssertion(declaration.initializer)
    const expression=ts.isVariableDeclaration(declaration)
      ?ts.isVariableDeclarationList(declaration.parent)&&declaration.parent.flags&ts.NodeFlags.Const?declaration.initializer:undefined
      :ts.isFunctionDeclaration(declaration)?declaration.body:undefined
    if(!expression)return false
    if(unsafeAssertion(expression))return false
    seen.add(declaration)
    function invalidDependency(node:ts.Node):boolean{
      if(ts.isTypeNode(node))return false
      let dependency=ts.isShorthandPropertyAssignment(node)?checker.getShorthandAssignmentValueSymbol(node)
        :ts.isIdentifier(node)?checker.getSymbolAtLocation(node):undefined
      if(dependency?.flags&&dependency.flags&ts.SymbolFlags.Alias)dependency=checker.getAliasedSymbol(dependency)
      const producer=dependency?.valueDeclaration
      if(producer&&(ts.isVariableDeclaration(producer)||ts.isBindingElement(producer)||ts.isParameter(producer)||ts.isFunctionDeclaration(producer))){
        const isDeclarationName=producer.name===node
        if(!isDeclarationName){
          if(ts.isVariableDeclaration(producer)&&producer.getSourceFile()===node.getSourceFile()&&producer.getStart()>node.getStart())return true
          if(!validDeclaration(producer,seen))return true
        }
      }
      return ts.forEachChild(node,invalidDependency)===true
    }
    const valid=!invalidDependency(expression)
    seen.delete(declaration);validity.set(declaration,valid);return valid
  }
  const validLocal=(symbol:ts.Symbol)=>{const declaration=local.get(symbol);return !!declaration&&validDeclaration(declaration)}
  // Explicit drawing accepts closed literal named records as containers.
  // A type-shaped arbitrary object, scalar sibling, getter or spread
  // neither proves a drawing nor becomes a return candidate.
  function closedReturnFields(object:ts.ObjectLiteralExpression){
    const names=new Set<string>(),members:ts.Expression[]=[]
    for(const property of object.properties){
      if(!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property)||
        ts.isShorthandPropertyAssignment(property)&&property.objectAssignmentInitializer)return
      const name=propertyKey(property.name)
      if(name===undefined||['__proto__','constructor','prototype'].includes(name)||names.has(name))return
      names.add(name);members.push(ts.isPropertyAssignment(property)?property.initializer:property.name)
    }
    return members
  }
  const construction=(expression:ts.Expression):boolean=>{
    const init=unwrapReturnExpression(expression)
    if(ts.isIdentifier(init)){
      const symbol=ts.isShorthandPropertyAssignment(init.parent)&&init.parent.name===init?checker.getShorthandAssignmentValueSymbol(init.parent):checker.getSymbolAtLocation(init)
      return !!symbol&&canonical(symbol)!==undefined
    }
    if(ts.isArrayLiteralExpression(init))return init.elements.length>0&&init.elements.every(element=>!ts.isSpreadElement(element)&&!ts.isOmittedExpression(element)&&construction(element))
    if(owner.explicit&&ts.isObjectLiteralExpression(init)){
      const members=closedReturnFields(init)
      return !!members?.length&&members.every(construction)
    }
    if(!ts.isCallExpression(init)||init.questionDotToken)return false
    const operation=sdkOperation(checker.getResolvedSignature(init)?.getDeclaration())
    if(operation&&sdkValue(checker,init.expression,operation))return true
    const decl=valueDeclaration(checker,init.expression)
    return !!decl&&ts.isVariableDeclaration(decl)&&!!decl.initializer&&ts.isCallExpression(decl.initializer)
      &&ts.isVariableDeclarationList(decl.parent)&&!!(decl.parent.flags&ts.NodeFlags.Const)&&!!sdkValue(checker,decl.initializer.expression,'definePart')
  }
  function canonical(symbol:ts.Symbol,seen=new Set<ts.Symbol>()):ts.Symbol|undefined{
    if(seen.has(symbol)||!validLocal(symbol))return undefined
    seen.add(symbol)
    const declaration=local.get(symbol)
    if(!declaration?.initializer)return undefined
    const initializer=unwrapReturnExpression(declaration.initializer)
    if(!ts.isIdentifier(initializer))return construction(initializer)?symbol:undefined
    const origin=checker.getSymbolAtLocation(initializer),producer=origin&&local.get(origin)
    if(!origin||!producer||producer.getStart(source)>=declaration.getStart(source))return undefined
    return canonical(origin,seen)
  }
  // Existing return wrappers don't make another geometry instance. Peel
  // assertions only for duplicate exclusion, never for candidate authority.
  function returnedSymbol(expression:ts.Expression):ts.Symbol|undefined{
    while(ts.isParenthesizedExpression(expression)||ts.isAsExpression(expression)
      ||ts.isTypeAssertionExpression(expression)||ts.isNonNullExpression(expression)||ts.isSatisfiesExpression(expression))
      expression=expression.expression
    return ts.isIdentifier(expression)?checker.getSymbolAtLocation(expression):undefined
  }
  function returnedOrigin(symbol:ts.Symbol,seen=new Set<ts.Symbol>()):ts.Symbol{
    if(seen.has(symbol))return symbol
    seen.add(symbol)
    const declaration=local.get(symbol)
    const origin=declaration?.initializer&&returnedSymbol(declaration.initializer)
    const producer=origin&&local.get(origin)
    return origin&&producer&&declaration&&producer.getStart(source)<declaration.getStart(source)
      ?returnedOrigin(origin,seen):symbol
  }
  const existing=new Set<string>(),returned=new Set<ts.Symbol>()
  for(const property of object.properties){
    if(!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property))return undefined
    const key=propertyKey(property.name)
    if(key===undefined||existing.has(key)||expected&&(!nameIsSafe(key)||Object.hasOwn(Object.prototype,key)))return undefined
    existing.add(key)
    if(ts.isShorthandPropertyAssignment(property)&&property.objectAssignmentInitializer)return undefined
    const symbol=ts.isShorthandPropertyAssignment(property)?checker.getShorthandAssignmentValueSymbol(property):returnedSymbol(property.initializer)
    if(symbol){returned.add(symbol);returned.add(returnedOrigin(symbol))}
  }
  const literalUses=new WeakMap<ts.Node,Map<ts.Symbol,ts.Identifier[]>>()
  // For explicit named drawing candidates, retain the exact immutable leaf
  // declaration/call identities. A record or dense array may not escape
  // through an unknown mutable alias or overlap already returned leaves.
  function explicitGeometry(value:ts.Expression){
    let budget=4096
    const leaves=new Set<ts.Expression>()
    function kind(value:ts.Expression,depth:number):ReturnGeometryCandidate['kind']|undefined{
      if(depth>16||--budget<0)return
      const init=unwrapReturnExpression(value)
      if(ts.isIdentifier(init)){
        const ref=ts.isShorthandPropertyAssignment(init.parent)&&init.parent.name===init?checker.getShorthandAssignmentValueSymbol(init.parent):checker.getSymbolAtLocation(init)
        const original=ref&&canonical(ref),declaration=original&&local.get(original),initializer=declaration?.initializer
        if(!initializer||!declaration)return
        const resolved=unwrapReturnExpression(initializer)
        if((ts.isArrayLiteralExpression(resolved)||ts.isObjectLiteralExpression(resolved))&&!stableLiteralRecordUses(checker,declaration,literalUses))return
        return kind(initializer,depth+1)
      }
      if(ts.isObjectLiteralExpression(init)){
        const members=closedReturnFields(init)
        return members?.length&&members.every(member=>kind(member,depth+1))?'record':undefined
      }
      if(ts.isArrayLiteralExpression(init))
        return init.elements.length&&init.elements.every(member=>kind(member,depth+1))?'array':undefined
      if(ts.isCallExpression(init)&&construction(init)){
        const actual=geometryCandidateKind(checker,checker.getTypeAtLocation(init))
        if(actual)leaves.add(init)
        return actual
      }
    }
    const result=kind(value,0)
    return result?{kind:result,leaves}:undefined
  }
  const explicitReturned=new Set<ts.Expression>()
  const existingMembers:{name:string;kind:ReturnGeometryCandidate['kind'];property:ts.PropertyAssignment|ts.ShorthandPropertyAssignment;binding?:ts.VariableDeclaration}[]=[]
  let opaqueDrawing=false
  if(owner.explicit)for(const property of object.properties){
    if(!ts.isPropertyAssignment(property)&&!ts.isShorthandPropertyAssignment(property))return undefined
    const evidence=explicitGeometry(ts.isPropertyAssignment(property)?property.initializer:property.name)
    // Existing opaque drawing values cannot establish duplicate exclusion
    // for a new container. Keep the existing direct authoring scope only.
    if(evidence){
      for(const leaf of evidence.leaves)explicitReturned.add(leaf)
      if(expected){
        const name=propertyKey(property.name),value=ts.isPropertyAssignment(property)?property.initializer:property.name
        const ref=ts.isShorthandPropertyAssignment(property)?checker.getShorthandAssignmentValueSymbol(property):ts.isIdentifier(value)?checker.getSymbolAtLocation(value):undefined
        const binding=ref&&canonical(ref)?local.get(ref):undefined
        if(name===undefined)return undefined
        existingMembers.push({name,kind:evidence.kind,property,...(binding?{binding}:{})})
      }
    }else opaqueDrawing=true
  }
  if(expected&&opaqueDrawing)return undefined
  const selectedLeaves=new Map<string,ReadonlySet<ts.Expression>>()
  const declarations=new Map<string,ts.VariableDeclaration>()
  const candidates:ReturnGeometryCandidate[]=[]
  const listed=new Set<ts.Symbol>()
  for(const [symbol,declaration] of local){
    if(!ts.isIdentifier(declaration.name))continue
    const name=declaration.name.text,origin=canonical(symbol)
    if(!origin||existing.has(name)||returned.has(symbol)||returned.has(origin)||listed.has(origin)||name==='__proto__'||expected&&(!nameIsSafe(name)||Object.hasOwn(Object.prototype,name)))continue
    if(checker.resolveName(name,object,ts.SymbolFlags.Value,false)!==symbol)continue
    const explicit=owner.explicit?explicitGeometry(declaration.name):undefined
    const kind=owner.explicit?explicit?.kind:geometryCandidateKind(checker,checker.getTypeOfSymbolAtLocation(symbol,object))
    if(expected&&(kind!=='point'&&kind!=='path'||!checker.isTypeAssignableTo(checker.getTypeOfSymbolAtLocation(symbol,object),expected)))continue
    if(kind&&(!explicit||(!opaqueDrawing||kind!=='record'&&kind!=='array')&&![...explicit.leaves].some(leaf=>explicitReturned.has(leaf)))){
      candidates.push({name,kind});listed.add(origin);declarations.set(name,declaration)
      if(explicit)selectedLeaves.set(name,explicit.leaves)
    }
  }
  return {source,object,candidates,program,selectedLeaves,declarations,existingMembers}
}
export function returnGeometryCandidates(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,offset:number):readonly ReturnGeometryCandidate[]|undefined{
  return returnGeometryAnalysis(sources,sdk,file,offset)?.candidates
}
export function planReturnGeometryAddition(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,offset:number,selected:readonly string[]):readonly ArgumentEdit[]|undefined{
  const analysis=returnGeometryAnalysis(sources,sdk,file,offset),text=sources.get(file)
  return planGeometryRosterAddition(analysis,sources,sdk,file,selected,text)
}
function planGeometryRosterAddition(analysis:ReturnType<typeof geometryAuthoringAnalysis>,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selected:readonly string[],text=sources.get(file),reuseCheckedProgram=false){
  if(!analysis||text===undefined||!selected.length||new Set(selected).size!==selected.length)return undefined
  const names=analysis.candidates.filter(candidate=>selected.includes(candidate.name)).map(candidate=>candidate.name)
  if(names.length!==selected.length)return undefined
  const selectedLeaves=new Set<ts.Expression>()
  for(const name of names)for(const leaf of analysis.selectedLeaves.get(name)??[]){
    if(selectedLeaves.has(leaf))return undefined
    selectedLeaves.add(leaf)
  }
  const {source,object,program}=analysis
  const edits=returnMemberEdits(source,object,file,names)
  if(!edits)return undefined
  // Refuse additions that introduce syntax/type diagnostics (e.g. an
  // explicit return type that doesn't permit an extra property). Existing
  // diagnostics are allowed, but we never widen them by this operation.
  const proposed=[...edits].reverse().reduce((value,edit)=>value.slice(0,edit.range.start)+edit.newText+value.slice(edit.range.end),text)
  const patched=new Map(sources);patched.set(file,proposed)
  const after=createProgram(patched,sdk,file,reuseCheckedProgram?program:undefined),next=after.getSourceFile(AUTHOR+file)
  if(!next||after.getSyntacticDiagnostics(next).length)return undefined
  const key=(diagnostic:ts.Diagnostic)=>diagnostic.code+':'+ts.flattenDiagnosticMessageText(diagnostic.messageText,'\n')
  const before=new Map<string,number>()
  for(const diagnostic of program.getSemanticDiagnostics(source)){const k=key(diagnostic);before.set(k,(before.get(k)??0)+1)}
  for(const diagnostic of after.getSemanticDiagnostics(next)){const k=key(diagnostic),count=before.get(k)??0;if(count===0)return undefined;before.set(k,count-1)}
  return edits
}

export type NamedObjectAdditionTarget=Readonly<{id:number;name:string;line:number;scopeLine:number;scopeName?:string;preferenceKey?:string;candidates:readonly ReturnGeometryCandidate[];selected:readonly string[]}>
export type NamedObjectAdditionRefusal=Readonly<{kind:'invalid-selection'|'scope'|'not-preceding'|'not-complete'|'duplicate'|'ineligible'|'incompatible'|'no-target';name?:string;objectName?:string}>
// A preference is display-only. Carry it across revisions only for a uniquely
// checked, top-level immutable Part binding and its uniquely declared object.
// Never use an old source offset or a remembered name as edit authority.
function namedObjectScope(source:ts.SourceFile,checker:ts.TypeChecker,target:NamedObjectTarget){
  const call=returnPartCall(target.callback)!.call,owner=call.parent
  const scopeLine=source.getLineAndCharacterOfPosition(call.getStart(source)).line+1
  const direct=ts.isVariableDeclaration(owner)&&owner.initializer===call&&ts.isIdentifier(owner.name)
  const scopeName=direct?(owner.name as ts.Identifier).text:undefined
  const scopeSymbol=direct?checker.getSymbolAtLocation(owner.name):undefined
  const objectSymbol=checker.getSymbolAtLocation(target.declaration.name)
  const stable=direct&&scopeSymbol?.declarations?.length===1&&scopeSymbol.valueDeclaration===owner&&
    ts.isVariableDeclarationList(owner.parent)&&!!(owner.parent.flags&ts.NodeFlags.Const)&&
    ts.isVariableStatement(owner.parent.parent)&&owner.parent.parent.parent===source&&
    objectSymbol?.declarations?.length===1&&objectSymbol.valueDeclaration===target.declaration
  return {scopeLine,...(scopeName===undefined?{}:{scopeName}),...(stable?{preferenceKey:JSON.stringify([scopeName,target.declaration.name.getText(source)])}:{})}
}
type NamedObjectAdditionAnalysis=Readonly<{route:'object'|'source';targets:readonly {info:NamedObjectAdditionTarget;analysis:NonNullable<ReturnType<typeof geometryAuthoringAnalysis>>;target:NamedObjectTarget}[]}>
function namedObjectAdditionAnalysis(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selections:readonly Span[],onRefusal?:(reason:NamedObjectAdditionRefusal)=>void,memberEdit=false):NamedObjectAdditionAnalysis|undefined{
  const invalid=()=>{onRefusal?.({kind:'invalid-selection'});return undefined}
  if(!sources.has(file)||!selections.length||selections.length>64)return invalid()
  const program=createProgram(sources,sdk,file),source=program.getSourceFile(AUTHOR+file),checker=program.getTypeChecker()
  if(!source||program.getSyntacticDiagnostics(source).length||selections.some(s=>!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.end)||s.start<0||s.end<s.start||s.end>source.end))return invalid()
  const targets=namedObjectTargets(source)
  const objectHits=targets.filter(t=>{const context=namedObjectContextRange(source,t);return selections.length===1&&selections[0]!.start>=context.start&&selections[0]!.end<=context.end})
  if(objectHits.length>1||targets.length>64)return invalid()
  let refusal:NamedObjectAdditionRefusal={kind:'no-target'}
  const priority:Record<NamedObjectAdditionRefusal['kind'],number>={'no-target':0,scope:1,'invalid-selection':2,'not-preceding':3,'not-complete':4,ineligible:5,duplicate:5,incompatible:6}
  const reject=(reason:NamedObjectAdditionRefusal)=>{if(priority[reason.kind]>priority[refusal.kind])refusal=reason}
  const route=objectHits.length?'object':'source'
  if(memberEdit&&route!=='object')return invalid()
  const results:NamedObjectAdditionAnalysis['targets'][number][]=[]
  const literalUses=new WeakMap<ts.Node,Map<ts.Symbol,ts.Identifier[]>>()
  for(const target of objectHits.length?objectHits:targets){
    const expected=checkedNamedLeaf(checker,target)
    if(!expected||!stableLiteralRecordUses(checker,target.declaration,literalUses))continue
    // Existing keys must be plain and exact, with no opaque member whose
    // identity would make duplicate exclusion impossible.
    const analysis=geometryAuthoringAnalysis(program,source,target,expected)
    if(!analysis||!analysis.candidates.length&&!memberEdit)continue
    const selected=new Set<string>()
    if(route==='source'){
      if(!ts.isBlock(target.callback.body))continue
      // A native selection is one all-or-nothing request. Never trim a
      // cross-callback or outer declaration span to this Part's local hits.
      // The brace interior still admits line indentation and whitespace.
      const interior={start:target.callback.body.getStart(source)+1,end:target.callback.body.end-1}
      if(selections.some(selection=>selection.start<interior.start||selection.end>interior.end)){reject({kind:'scope'});continue}
      const declarations:ts.VariableDeclaration[]=[]
      const statements=target.callback.body.statements
      for(const statement of statements){
        if(statement===target.statement)break
        if(ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const)declarations.push(...statement.declarationList.declarations)
      }
      const namesByDeclaration=new Map([...analysis.declarations].map(([name,decl])=>[decl,name]))
      let valid=true
      for(const selection of selections){
        const cursor=selection.start===selection.end
        const hits=declarations.filter(decl=>{
          const statement=decl.parent.parent,context=ts.isVariableStatement(statement)&&statement.declarationList.declarations.length===1?returnStatementContextRange(source,statement):range(decl)
          return cursor?context.start<=selection.start&&selection.start<=context.end:decl.getStart(source)<selection.end&&decl.end>selection.start
        })
        if(!hits.length||cursor&&hits.length!==1){reject({kind:'not-preceding'});valid=false;break}
        if(!cursor&&statements.some(statement=>statement.getStart(source)<selection.end&&statement.end>selection.start&&
          (!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const)||statement===target.statement||statement.getStart(source)>target.statement.getStart(source)))){reject({kind:'not-preceding'});valid=false;break}
        for(const decl of hits){
          const name=namesByDeclaration.get(decl)
          const nameRange=range(decl.name)
          const displayName=decl.name.getText(source)
          if(!name){
            const actual=checker.getTypeAtLocation(decl.name)
            reject({kind:checker.isTypeAssignableTo(actual,expected)?'ineligible':'incompatible',name:displayName,objectName:target.declaration.name.getText(source)});valid=false;break
          }
          if(selected.has(name)){reject({kind:'duplicate',name});valid=false;break}
          if(!cursor&&!(selection.start<=decl.getStart(source)&&selection.end>=decl.end||selection.start===nameRange.start&&selection.end===nameRange.end)){
            reject({kind:'not-complete',name});valid=false;break
          }
          selected.add(name)
        }
        if(!valid)break
      }
      if(!valid||!selected.size)continue
    }
    const name=target.declaration.name.getText(source)
    results.push({info:{id:target.range.start,name,line:source.getLineAndCharacterOfPosition(target.range.start).line+1,...namedObjectScope(source,checker,target),
      candidates:analysis.candidates,selected:analysis.candidates.filter(c=>selected.has(c.name)).map(c=>c.name)},analysis,target})
  }
  if(!results.length){onRefusal?.(refusal);return undefined}
  return {route,targets:results}
}
export type NamedObjectAdditionInspection=Readonly<{route:'object'|'source';targets:readonly NamedObjectAdditionTarget[]}>
const namedObjectReceipts=new WeakMap<NamedObjectAdditionInspection,Readonly<{
  result:NamedObjectAdditionAnalysis;file:string;selections:readonly Span[];sources:ReadonlyMap<string,string>
}>>()
export function inspectNamedObjectAddition(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selections:readonly Span[],onRefusal?:(reason:NamedObjectAdditionRefusal)=>void):NamedObjectAdditionInspection|undefined{
  const result=namedObjectAdditionAnalysis(sources,sdk,file,selections,onRefusal)
  if(!result)return
  const inspection:NamedObjectAdditionInspection=Object.freeze({route:result.route,targets:result.targets.map(t=>t.info)})
  namedObjectReceipts.set(inspection,{result,file,selections:selections.map(s=>({...s})),sources:new Map(sources)})
  return inspection
}
export function planNamedObjectAddition(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selections:readonly Span[],targetId:number,names:readonly string[],inspection?:NamedObjectAdditionInspection){
  const receipt=inspection&&namedObjectReceipts.get(inspection)
  if(inspection&&(!receipt||receipt.file!==file||receipt.selections.length!==selections.length||
    !receipt.selections.every((s,i)=>s.start===selections[i]!.start&&s.end===selections[i]!.end)||
    receipt.sources.size!==sources.size||[...sources].some(([key,text])=>receipt.sources.get(key)!==text)||
    !programInputsCurrent(receipt.result.targets[0]!.analysis.program,sources,sdk)))return
  const result=receipt?.result??namedObjectAdditionAnalysis(sources,sdk,file,selections),target=result?.targets.find(t=>t.info.id===targetId)
  if(!target||result?.route==='source'&&(names.length!==target.info.selected.length||!names.every(name=>target.info.selected.includes(name))))return
  return planGeometryRosterAddition(target.analysis,sources,sdk,file,names,undefined,true)
}


// Edit the membership of one exact finite Named literal. Existing geometry
// declarations remain untouched. Public records without a closed consumer
// proof and ambiguous/comment-bearing properties are locked for removal;
// additions share the canonical authoring analysis.
export type NamedObjectMemberEditRow=Readonly<{name:string;kind:ReturnGeometryCandidate['kind'];selected:boolean;sourceName?:string;locked?:'public'|'binding'|'comment'}>
export type NamedObjectMemberEditInspection=Readonly<{target:number;name:string;rows:readonly NamedObjectMemberEditRow[]}>
const memberEditReceipts=new WeakMap<NamedObjectMemberEditInspection,Readonly<{
  target:NamedObjectAdditionAnalysis['targets'][number];file:string;selection:Span;sources:ReadonlyMap<string,string>
}>>()
// A local Part's public reference is not necessarily a module API. The
// canonical Canvas entry is an opaque SDK identity: author code cannot obtain
// a Part result from that callback. Establish this narrow closed consumer set
// by actual declaration and symbol, never by missing reverse imports.
function localPartCanvasOnly(target:NamedObjectTarget,checker:ts.TypeChecker,program:ts.Program):boolean{
  const part=returnPartCall(target.callback)?.call,declaration=part?.parent
  if(!part||!declaration||!ts.isVariableDeclaration(declaration)||declaration.initializer!==part||!ts.isIdentifier(declaration.name)||
    !ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||!ts.isVariableStatement(declaration.parent.parent))return false
  const source=declaration.getSourceFile(),declarationName=declaration.name
  if(declaration.parent.parent.parent!==source||!ts.isExternalModule(source)||program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)return false
  const symbol=checker.getSymbolAtLocation(declaration.name),module=checker.getSymbolAtLocation(source)
  if(!symbol||!module||symbol.valueDeclaration!==declaration||symbol.declarations?.length!==1)return false
  const exports=checker.getExportsOfModule(module)
  if(exports.some(item=>(item.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(item):item)===symbol))return false
  function actualCanvasCall(id:ts.Identifier):boolean{
    const call=id.parent
    if(!ts.isCallExpression(call)||call.expression!==id||call.questionDotToken||call.arguments.some(ts.isSpreadElement))return false
    let result:ts.Node=call
    while(ts.isParenthesizedExpression(result.parent)&&result.parent.expression===result)result=result.parent
    let callback:ts.Node=result.parent
    if(ts.isReturnStatement(callback)&&callback.expression===result&&ts.isBlock(callback.parent)&&callback.parent.statements.length===1)callback=callback.parent.parent
    if(!ts.isArrowFunction(callback)&&!ts.isFunctionExpression(callback)||callback.parameters.length||callback.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)||
      ts.isFunctionExpression(callback)&&callback.asteriskToken)return false
    if(!ts.isBlock(callback.body)&&callback.body!==result)return false
    const owner=returnPartCall(callback)
    if(!owner?.explicit||!sdkValue(checker,owner.call.expression,'canvas')||owner.call.questionDotToken)return false
    const view=owner.call.parent
    return ts.isVariableDeclaration(view)&&view.initializer===owner.call&&ts.isIdentifier(view.name)&&ts.isVariableDeclarationList(view.parent)&&
      !!(view.parent.flags&ts.NodeFlags.Const)&&ts.isVariableStatement(view.parent.parent)&&view.parent.parent.parent===source
  }
  let uses=0,invalid=false
  function visit(node:ts.Node){
    if(invalid)return
    // Direct dynamic evaluation cannot participate in a finite symbol-use proof.
    if(ts.isIdentifier(node)&&node.text==='eval'){invalid=true;return}
    if(ts.isIdentifier(node)&&node!==declarationName&&node.text===declarationName.text){
      const actual=ts.isShorthandPropertyAssignment(node.parent)&&node.parent.name===node?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node)
      if(actual===symbol){uses++;if(!actualCanvasCall(node))invalid=true}
    }
    ts.forEachChild(node,visit)
  }
  visit(source)
  return !invalid&&uses>0
}
function memberEditPublic(target:NamedObjectTarget,checker:ts.TypeChecker,program:ts.Program){
  // The explicit return envelope is the public/reference boundary. The
  // current forward source graph cannot prove unseen reverse callers of
  // a record exposed under refs. Do not infer privacy from missing uses.
  if(!ts.isBlock(target.callback.body))return true
  const statements=target.callback.body.statements.filter(ts.isReturnStatement)
  const statement=statements.length===1?statements[0]:undefined
  if(!statement?.expression||!singleCallbackReturn(target.callback,statement))return true
  const returned=unwrapReturnExpression(statement.expression)
  if(!ts.isObjectLiteralExpression(returned)||returned.properties.some(p=>!ts.isPropertyAssignment(p)&&!ts.isShorthandPropertyAssignment(p)))return true
  const symbol=checker.getSymbolAtLocation(target.declaration.name)
  if(!symbol)return true
  const drawings=returned.properties.filter(p=>propertyKey(p.name)==='drawing')
  const refs=returned.properties.filter(p=>propertyKey(p.name)==='refs')
  if(drawings.length!==1||refs.length>1||returned.properties.some(p=>!['drawing','refs'].includes(propertyKey(p.name)??'')))return true
  const root=refs[0]
  if(!root)return false
  // A shorthand or nonliteral public envelope cannot establish privacy.
  if(!ts.isPropertyAssignment(root)||!ts.isObjectLiteralExpression(unwrapReturnExpression(root.initializer)))return true
  // A record whose own exact identifier occurs in refs is public; a read
  // of one of its members is conservatively public in this first slice.
  function refers(node:ts.Node):boolean{
    if(ts.isIdentifier(node)){
      const actual=ts.isShorthandPropertyAssignment(node.parent)&&node.parent.name===node?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node)
      if(actual===symbol)return true
    }
    return ts.forEachChild(node,refers)===true
  }
  return refers(root)&&!localPartCanvasOnly(target,checker,program)
}
function namedMemberCommas(source:ts.SourceFile,object:ts.ObjectLiteralExpression){
  const list=object.getChildren(source).find(child=>child.kind===ts.SyntaxKind.SyntaxList)
  if(!list)return undefined
  const commas=list.getChildren(source).filter(child=>child.kind===ts.SyntaxKind.CommaToken)
  return commas.length===Math.max(0,object.properties.length-1)+(object.properties.hasTrailingComma?1:0)?commas:undefined
}
function hasComment(text:string){
  const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,text)
  for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan())if(token===ts.SyntaxKind.SingleLineCommentTrivia||token===ts.SyntaxKind.MultiLineCommentTrivia)return true
  return false
}
function memberRows(entry:NamedObjectAdditionAnalysis['targets'][number]):readonly NamedObjectMemberEditRow[]|undefined{
  const {analysis,target}=entry,{source,object,existingMembers}=analysis,checker=analysis.program.getTypeChecker()
  const commas=namedMemberCommas(source,object)
  if(!commas||existingMembers.length!==object.properties.length)return undefined
  const publicRecord=memberEditPublic(target,checker,analysis.program)
  const rows:NamedObjectMemberEditRow[]=existingMembers.map((member,index)=>{
    const {property,binding}=member,next=object.properties[index+1]
    // Adjacent comment trivia stays anchored to its author-written member.
    // Do not guess whether a leading/trailing comment belongs to the next row.
    const trivia=source.text.slice(property.getFullStart(),next?.getStart(source)??object.end-1)
    const sourceName=binding?.name.getText(source)
    const locked=publicRecord?'public':!binding?'binding':hasComment(trivia)?'comment':undefined
    return {name:member.name,kind:member.kind,selected:true,...(sourceName?{sourceName}:{}),...(locked?{locked}: {})}
  })
  for(const candidate of analysis.candidates)rows.push({...candidate,selected:false})
  return rows
}
export function inspectNamedObjectMemberEdit(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selection:Span):NamedObjectMemberEditInspection|undefined{
  const result=namedObjectAdditionAnalysis(sources,sdk,file,[selection],undefined,true),target=result?.targets[0]
  if(result?.route!=='object'||result.targets.length!==1||!target)return undefined
  const rows=memberRows(target)
  if(!rows?.length)return undefined
  const inspection:NamedObjectMemberEditInspection=Object.freeze({target:target.info.id,name:target.info.name,rows:Object.freeze(rows.map(row=>Object.freeze(row)))})
  memberEditReceipts.set(inspection,{target,file,selection:{...selection},sources:new Map(sources)})
  return inspection
}
function removeNamedMemberRuns(source:ts.SourceFile,object:ts.ObjectLiteralExpression,remove:ReadonlySet<string>):string|undefined{
  const commas=namedMemberCommas(source,object),properties=[...object.properties]
  if(!commas)return undefined
  const ranges:Span[]=[]
  for(let i=0;i<properties.length;){
    const key=propertyKey(properties[i]!.name)
    if(key===undefined)return undefined
    if(!remove.has(key)){i++;continue}
    const first=i
    while(i+1<properties.length&&remove.has(propertyKey(properties[i+1]!.name)??''))i++
    const last=i++,following=properties[last+1]
    const start=following||object.properties.hasTrailingComma||first===0?properties[first]!.getStart(source):commas[first-1]!.getStart(source)
    const end=following?following.getStart(source):object.properties.hasTrailingComma?commas[last]!.end:properties[last]!.end
    if(start>=end||hasComment(source.text.slice(start,end)))return undefined
    ranges.push({start,end})
  }
  return ranges.length?[...ranges].reverse().reduce((text,span)=>text.slice(0,span.start)+text.slice(span.end),source.text):source.text
}
function noNewMappedAuthorDiagnostics(before:ts.Program,after:ts.Program,file:string,edit:ArgumentEdit){
  const key=(d:ts.Diagnostic,start:number|undefined)=>JSON.stringify([d.code,d.category,ts.flattenDiagnosticMessageText(d.messageText,'\n'),start,d.length])
  const delta=edit.newText.length-(edit.range.end-edit.range.start)
  for(const current of after.getSourceFiles()){
    const path=authorPath(current.fileName)
    if(!path)continue
    const old=before.getSourceFile(current.fileName)
    if(!old)return false
    const diagnostics=[...before.getSyntacticDiagnostics(old),...before.getSemanticDiagnostics(old)],remaining=new Map<string,number>()
    for(const diagnostic of diagnostics){
      let start=diagnostic.start
      if(path===file&&start!==undefined){
        const end=start+(diagnostic.length??0)
        if(start>=edit.range.end)start+=delta
        else if(end>edit.range.start)continue // no unproven remapping inside the edited literal
      }
      const k=key(diagnostic,start);remaining.set(k,(remaining.get(k)??0)+1)
    }
    for(const diagnostic of [...after.getSyntacticDiagnostics(current),...after.getSemanticDiagnostics(current)]){
      const k=key(diagnostic,diagnostic.start),count=remaining.get(k)??0
      if(!count)return false
      remaining.set(k,count-1)
    }
  }
  return true
}
export function planNamedObjectMemberEdit(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,file:string,selection:Span,selected:readonly string[],inspection:NamedObjectMemberEditInspection):readonly ArgumentEdit[]|undefined{
  const receipt=memberEditReceipts.get(inspection)
  if(!receipt||receipt.file!==file||receipt.selection.start!==selection.start||receipt.selection.end!==selection.end||receipt.sources.size!==sources.size||[...sources].some(([key,text])=>receipt.sources.get(key)!==text)||!programInputsCurrent(receipt.target.analysis.program,sources,sdk))return undefined
  const {analysis}=receipt.target,rows=memberRows(receipt.target)
  if(!rows||new Set(selected).size!==selected.length||selected.some(key=>!rows.some(row=>row.name===key))||rows.some(row=>row.locked&&!selected.includes(row.name)))return undefined
  const remove=new Set(rows.filter(row=>row.selected&&!selected.includes(row.name)).map(row=>row.name)),add=analysis.candidates.filter(row=>selected.includes(row.name)).map(row=>row.name)
  if(!remove.size&&!add.length)return []
  const addedLeaves=new Set<ts.Expression>()
  for(const name of add)for(const leaf of analysis.selectedLeaves.get(name)??[]){if(addedLeaves.has(leaf))return undefined;addedLeaves.add(leaf)}
  const {source,object,program}=analysis,original=source.text,removed=removeNamedMemberRuns(source,object,remove)
  if(removed===undefined)return undefined
  const parse=(text:string)=>ts.createSourceFile(source.fileName,text,ts.ScriptTarget.Latest,true)
  const retained=analysis.existingMembers.filter(row=>!remove.has(row.name)),originalStart=object.getStart(source)
  const intermediate=parse(removed),intermediateTarget=namedObjectTargets(intermediate).find(t=>t.object.getStart(intermediate)===originalStart)
  if(!intermediateTarget||intermediateTarget.object.properties.map(p=>propertyKey(p.name)).join('\0')!==retained.map(r=>r.name).join('\0'))return undefined
  // A complete replacement still belongs to the original literal. Preserve
  // its explicit trailing-comma preference and authored member indentation.
  const firstStart=object.properties[0]?.getStart(source)
  const firstIndent=firstStart===undefined?undefined:source.text.slice(source.text.lastIndexOf('\n',firstStart-1)+1,firstStart)
  const emptyStyle=!retained.length&&object.properties.length?{trailingComma:object.properties.hasTrailingComma,memberIndent:firstIndent!==undefined&&/^[\t ]*$/u.test(firstIndent)?firstIndent:undefined}:undefined
  const additions=add.length?returnMemberEdits(intermediate,intermediateTarget.object,file,add,emptyStyle):[]
  if(!additions)return undefined
  const proposed=[...additions].reverse().reduce((text,edit)=>text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end),removed)
  const finalParse=parse(proposed),finalTarget=namedObjectTargets(finalParse).find(t=>t.object.getStart(finalParse)===originalStart)
  if(!finalTarget)return undefined
  const expectedNames=[...retained.map(row=>row.name),...add]
  if(finalTarget.object.properties.map(p=>propertyKey(p.name)).join('\0')!==expectedNames.join('\0')||retained.some((row,index)=>row.property.getText(source)!==finalTarget.object.properties[index]?.getText(finalParse)))return undefined
  const edit:ArgumentEdit={file,range:{start:originalStart,end:object.end},oldText:object.getText(source),newText:finalTarget.object.getText(finalParse)}
  if(original.slice(0,edit.range.start)+edit.newText+original.slice(edit.range.end)!==proposed)return undefined
  const patched=new Map(sources);patched.set(file,proposed)
  const checked=createProgram(patched,sdk,file,program),next=checked.getSourceFile(source.fileName)
  if(!next||!noNewMappedAuthorDiagnostics(program,checked,file,edit))return undefined
  const checkedTarget=namedObjectTargets(next).find(t=>t.object.getStart(next)===originalStart),checker=checked.getTypeChecker()
  if(!checkedTarget||!checkedNamedLeaf(checker,checkedTarget))return undefined
  // All original declarations are before the literal. Resolve each retained
  // bound member and new candidate back to the same declaration, not merely
  // a key or compatible type. Removal never deletes its underlying declaration.
  const sameBinding=(property:ts.ObjectLiteralElementLike,binding:ts.VariableDeclaration)=>{
    const ref=ts.isShorthandPropertyAssignment(property)?checker.getShorthandAssignmentValueSymbol(property):ts.isPropertyAssignment(property)&&ts.isIdentifier(property.initializer)?checker.getSymbolAtLocation(property.initializer):undefined
    const actual=ref?.valueDeclaration
    return !!actual&&actual.getSourceFile().fileName===binding.getSourceFile().fileName&&actual.getStart()===binding.getStart()&&actual.getText()===binding.getText()
  }
  for(const [index,row] of retained.entries())if(row.binding&&!sameBinding(checkedTarget.object.properties[index]!,row.binding))return undefined
  for(const [index,name] of add.entries()){const binding=analysis.declarations.get(name);if(!binding||!sameBinding(checkedTarget.object.properties[retained.length+index]!,binding))return undefined}
  return [edit]
}

// Internal compiler helpers shared with explicit coordinate creation.
export {createProgram, analyzeProgramSites, AUTHOR, collectReturnGeometryTargets, authoringReturnTargets, returnPartCall, sdkValue, valueDeclaration, unwrapReturnExpression}
export function returnMemberEdits(source:ts.SourceFile,object:ts.ObjectLiteralExpression,file:string,names:readonly string[],emptyStyle?:Readonly<{trailingComma:boolean;memberIndent?:string}>){
  const text=source.text,last=object.properties.at(-1),close=object.end-1
  if(text[close]!=='}')return undefined
  const edits:ArgumentEdit[]=[]
  const add=(at:number,value:string)=>{
    const previous=edits.at(-1)
    if(previous?.range.start===at){edits[edits.length-1]={...previous,newText:previous.newText+value};return}
    edits.push({file,range:{start:at,end:at},oldText:'',newText:value})
  }
  const lineStart=text.lastIndexOf('\n',close-1)+1,closeIndent=text.slice(lineStart,close)
  const newline=text.includes('\r\n')?'\r\n':'\n'
  if(lineStart>object.getStart(source)&&/^[\t ]*$/u.test(closeIndent)){
    const first=object.properties[0],firstStart=first?.getStart(source)
    const firstIndent=firstStart===undefined?'':text.slice(text.lastIndexOf('\n',firstStart-1)+1,firstStart)
    const indent=firstStart!==undefined&&/^[\t ]*$/u.test(firstIndent)?firstIndent:emptyStyle?.memberIndent??(closeIndent+(closeIndent.includes('\t')?'\t':'  '))
    if(last&&!object.properties.hasTrailingComma)add(last.end,',')
    add(lineStart,indent+names.join(','+newline+indent)+(object.properties.hasTrailingComma||!last&&emptyStyle?.trailingComma?',':'')+newline)
  }else if(last){
    const suffix=text.slice(last.end,close)
    if(!/^[\s,]*$/u.test(suffix)){
      // Trailing block comments remain where the author wrote them.
      // Insert the separator before the trivia, and new properties after it.
      if(!object.properties.hasTrailingComma)add(last.end,',')
      add(close,(/\s$/u.test(suffix)?'':' ')+names.join(', ')+(object.properties.hasTrailingComma?',':'')+' ')
    }else if(object.properties.hasTrailingComma){
      const comma=last.end+suffix.indexOf(',')
      if(comma<last.end)return undefined
      add(comma+1,' '+names.join(', ')+',')
    }else add(last.end,', '+names.join(', '))
  }else{
    const inside=text.slice(object.getStart(source)+1,close)
    if(!/^\s*$/u.test(inside))return undefined
    add(close,(inside?'':' ')+names.join(', ')+(emptyStyle?.trailingComma?',':'')+' ')
  }
  return edits
}

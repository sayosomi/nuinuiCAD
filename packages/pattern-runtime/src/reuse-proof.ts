import ts from 'typescript'
import { posix } from 'node:path'
import type { Entry } from './contracts.ts'
import { sourcePath } from './dependencies.ts'
import {uniqueStaticGeometryPaths,type PartEdge} from './static-part-topology.ts'
import {admitsNumericWrapper,numericWrapperGraphCurrent,type NumericWrapperProof} from './source-sites.ts'

type Kind = 'value' | 'part' | 'function' | 'geometry' | 'definePart' | 'canvas' | 'canvasView' | 'presentation' | 'styleValue' | 'layerDeclaration' | 'layerPresentation' | 'numericMetadata' | 'numericNamespace'
type Module = {
  file: ts.SourceFile
  bindings: Map<string, Kind>
  exports: Map<string, Kind>
  imports: { local: string; path: string; exported: string }[]
  functions: (ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression)[]
  owners: Map<ts.FunctionLikeDeclaration,string>
  partIds: Map<string,string>
  canvasIds: Map<string,string>
  edits: ReuseEdit[]
}
type ReuseEdit = Readonly<{at:number;text:string}>
export type ReusableCanvasProof = Readonly<{
  edits: ReadonlyMap<string, readonly ReuseEdit[]>
  // The original compiler call-site IDs, never runtime frame strings.
  uniqueGeometryPaths: ReadonlyMap<string, readonly string[]>
  numericCalls?:ReadonlySet<string>
}>
const GEOMETRY = new Set(['point', 'offset', 'polar', 'segment', 'bezier'])
const STATION_GEOMETRY=new Set(['split','tangentOffset','between','onLine','arc','polyline','join','offsetLine','reverse','polarLine','extract'])
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor', 'toJSON', 'valueOf', 'toString'])
export const binary = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
])
function supported(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unproven author code')
}
export function nameIsSafe(name: string) { return !UNSAFE_KEYS.has(name) && name !== 'Error' && name !== 'undefined' }
function literal(node: ts.Expression): boolean {
  return ts.isStringLiteral(node) || ts.isNumericLiteral(node) || node.kind === ts.SyntaxKind.TrueKeyword
    || node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword
    || ts.isIdentifier(node) && node.text === 'undefined'
}
function propertyName(node: ts.PropertyName): boolean {
  return (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) && !UNSAFE_KEYS.has(node.text)
}
function modifiersAllowed(node: ts.Node, allowed: readonly ts.SyntaxKind[]) {
  return !ts.canHaveModifiers(node) || (ts.getModifiers(node) ?? []).every(m => allowed.includes(m.kind))
}
function exported(node: ts.Node) {
  return ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m=>m.kind === ts.SyntaxKind.ExportKeyword)
}

// This is an eligibility proof, not an expression evaluator. Unknown syntax,
// mutable or ambient bindings, identity comparisons, unresolved calls and
// external libraries select the original fresh-isolation path.
export function proveReusableParts(sources: ReadonlyMap<string, string>, entry: Entry,numericProof?:()=>NumericWrapperProof|undefined): Map<string, string> | undefined {
  const proof=prove(sources,entry,false,numericProof)
  if(!proof)return undefined
  return applyReuseEdits(sources,proof.edits)
}

// A separate stricter Canvas certificate. No dynamic invocation topology
// in the first editable slice; no expansion of the ordinary #3540 proof.
export function proveReusableCanvasParts(sources:ReadonlyMap<string,string>,entry:Entry,numericProof?:()=>NumericWrapperProof|undefined):ReusableCanvasProof|undefined {
  return prove(sources,entry,true,numericProof)
}

export function applyReuseEdits(sources:ReadonlyMap<string,string>,edits:ReadonlyMap<string,readonly ReuseEdit[]>):Map<string,string>{
  const transformed=new Map<string,string>()
  for(const [path,changes] of edits){
    let text=sources.get(path)
    if(text===undefined)throw Error('Certified source unavailable')
    for(const edit of [...changes].sort((a,b)=>b.at-a.at))text=text.slice(0,edit.at)+edit.text+text.slice(edit.at)
    transformed.set(path,text)
  }
  return transformed
}

function prove(sources:ReadonlyMap<string,string>,entry:Entry,canvasMode:boolean,numericProof?:()=>NumericWrapperProof|undefined):ReusableCanvasProof|undefined {
  try {
    let numericReceipt:NumericWrapperProof|undefined,numericInspected=false
    const numericCalls=new Set<string>()
    const isNumericWrapper=(path:string,file:ts.SourceFile,node:ts.CallExpression)=>{
      if(!numericInspected){numericInspected=true;const candidate=numericProof?.();if(numericWrapperGraphCurrent(candidate,sources,entry))numericReceipt=candidate}
      const call={start:node.getStart(file),end:node.end}
      if(!admitsNumericWrapper(numericReceipt,path,file.text,call))return false
      numericCalls.add(path+':'+call.start+':'+call.end);return true
    }
    const modules = new Map<string, Module>()
    const edges:PartEdge[]=[], geometry=new Map<string,string>()
    const collect = (path: string): Module => {
      const previous = modules.get(path)
      if (previous) return previous
      const text = sources.get(path)
      supported(text !== undefined)
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
      const module: Module = { file, bindings:new Map(), exports:new Map(), imports:[], functions:[], owners:new Map(),partIds:new Map(),canvasIds:new Map(),edits:[] }
      modules.set(path,module)
      const bind = (name: string, kind: Kind, isExport = false) => {
        supported(nameIsSafe(name) && !module.bindings.has(name) && !module.imports.some(i=>i.local===name))
        module.bindings.set(name,kind)
        if (isExport) module.exports.set(name,kind)
      }
      // Collect imports first so declaration recognition is independent of
      // their lexical position. Only direct SDK and sealed ESM bindings.
      for (const statement of file.statements) {
        if (!ts.isImportDeclaration(statement)) continue
        const clause = statement.importClause
        supported(clause && !clause.name && ts.isStringLiteral(statement.moduleSpecifier) && !statement.attributes)
        if (clause.isTypeOnly) continue
        const named = clause.namedBindings
        const specifier = statement.moduleSpecifier.text
        if(named&&ts.isNamespaceImport(named)&&specifier==='@nuinuicad/sdk'){
          bind(named.name.text,'numericNamespace');continue
        }
        supported(named && ts.isNamedImports(named))

        // An executable import edge exists independently of its bindings.
        // In particular, JS import {} initializes the target, and a TS
        // named-import list containing only type bindings can still emit
        // an empty import. Only an explicit import type is erased here.
        let target: string | undefined
        if(specifier!=='@nuinuicad/sdk'){
          supported(specifier.startsWith('./')||specifier.startsWith('../'))
          target=sourcePath(posix.normalize(posix.join(posix.dirname(path),specifier)))
          collect(target)
        }
        for (const item of named.elements) {
          if (item.isTypeOnly) continue
          const imported = item.propertyName?.text ?? item.name.text
          if (specifier === '@nuinuicad/sdk') {
            supported(imported === 'numeric' || imported === 'definePart' || GEOMETRY.has(imported) || imported === 'group'
              || (!canvasMode && (imported === 'transform' || imported === 'mirrorMove'))
              || (canvasMode && (imported === 'canvas'||imported==='style'||imported==='layer'||imported==='inLayer'||imported==='defaultLayer'||STATION_GEOMETRY.has(imported))))
            bind(item.name.text, imported==='numeric'?'numericMetadata':imported === 'definePart' ? 'definePart' : imported==='canvas'?'canvas':imported==='style'?'presentation':imported==='layer'?'layerDeclaration':imported==='inLayer'?'layerPresentation':imported==='defaultLayer'?'value':'geometry')
          } else {
            supported(target!==undefined)
            supported(nameIsSafe(item.name.text) && !module.bindings.has(item.name.text) && !module.imports.some(i=>i.local===item.name.text))
            module.imports.push({local:item.name.text,path:target,exported:imported})
          }
        }
      }
      for (const statement of file.statements) {
        if (ts.isImportDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue
        if(ts.isExportDeclaration(statement)){
          // Narrow re-export support for the immutable metadata identity;
          // preserve the actual local module initialization edge.
          supported(!statement.isTypeOnly&&!statement.attributes&&statement.exportClause&&ts.isNamedExports(statement.exportClause))
          let upstream:Module|undefined,sdk=false
          if(statement.moduleSpecifier){
            supported(ts.isStringLiteral(statement.moduleSpecifier))
            const spec=statement.moduleSpecifier.text
            sdk=spec==='@nuinuicad/sdk'
            if(!sdk){supported(spec.startsWith('./')||spec.startsWith('../'));upstream=collect(sourcePath(posix.normalize(posix.join(posix.dirname(path),spec))))}
          }
          for(const item of statement.exportClause.elements){
            const name=(item.propertyName??item.name).text
            supported(!item.isTypeOnly&&nameIsSafe(item.name.text)&&!module.exports.has(item.name.text)&&
              (sdk?name==='numeric':upstream?upstream.exports.get(name)==='numericMetadata':module.bindings.get(name)==='numericMetadata'))
            module.exports.set(item.name.text,'numericMetadata')
          }
          continue
        }
        if (ts.isFunctionDeclaration(statement)) {
          supported(statement.name && statement.body && !statement.asteriskToken && modifiersAllowed(statement,[ts.SyntaxKind.ExportKeyword]))
          bind(statement.name.text,'function',exported(statement))
          module.functions.push(statement)
        } else if (ts.isVariableStatement(statement)) {
          supported(modifiersAllowed(statement,[ts.SyntaxKind.ExportKeyword]) && (statement.declarationList.flags & ts.NodeFlags.Const))
          for (const declaration of statement.declarationList.declarations) {
            supported(ts.isIdentifier(declaration.name) && declaration.initializer)
            const init=declaration.initializer
            const numericAlias=ts.isIdentifier(init)&&module.bindings.get(init.text)==='numericMetadata'||
              ts.isPropertyAccessExpression(init)&&!init.questionDotToken&&ts.isIdentifier(init.expression)&&module.bindings.get(init.expression.text)==='numericNamespace'&&init.name.text==='numeric'
            if(numericAlias){bind(declaration.name.text,'numericMetadata',exported(statement));continue}
            if (ts.isCallExpression(init) && ts.isIdentifier(init.expression) && module.bindings.get(init.expression.text)==='definePart') {
              supported(init.arguments.length===1)
              const callback=init.arguments[0]!
              supported((ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) && !callback.asteriskToken
                && modifiersAllowed(callback,[]) && (!ts.isFunctionExpression(callback) || !callback.name))
              bind(declaration.name.text,'part',exported(statement))
              module.functions.push(callback)
              const id=path+':part:'+declaration.name.getStart(file)
              module.partIds.set(declaration.name.text,id);module.owners.set(callback,id)
            } else if(canvasMode&&ts.isCallExpression(init)&&ts.isIdentifier(init.expression)&&module.bindings.get(init.expression.text)==='canvas'){
              supported(init.arguments.length===1&&ts.isObjectLiteralExpression(init.arguments[0]!))
              const props=init.arguments[0]!.properties
              supported(props.length===1&&ts.isPropertyAssignment(props[0]!)&&ts.isIdentifier(props[0]!.name)&&props[0]!.name.text==='draw')
              const callback=props[0]!.initializer
              supported((ts.isArrowFunction(callback)||ts.isFunctionExpression(callback))&&!callback.asteriskToken
                &&modifiersAllowed(callback,[])&&(!ts.isFunctionExpression(callback)||!callback.name)&&callback.parameters.length===0)
              bind(declaration.name.text,'canvasView',exported(statement))
              const id=path+':canvas:'+declaration.name.getStart(file)
              module.canvasIds.set(declaration.name.text,id);module.owners.set(callback,id);module.functions.push(callback)
            } else {
              // Only scalar captured constants are certified. A shared
              // captured object is not a newly produced part result; until
              // its own immutable module receipt exists, run it fresh.
              const fixedLayer=canvasMode&&ts.isCallExpression(init)&&ts.isIdentifier(init.expression)&&module.bindings.get(init.expression.text)==='layerDeclaration'
                &&init.arguments.length===1&&ts.isStringLiteral(init.arguments[0]!)
              const rawStyle=ts.isSatisfiesExpression(init)||ts.isAsExpression(init)?init.expression:init
              const fixedStyle=canvasMode&&ts.isObjectLiteralExpression(rawStyle)&&rawStyle.properties.every(p=>
                ts.isPropertyAssignment(p)&&propertyName(p.name)&&ts.isIdentifier(p.name)
                &&(p.name.text==='visible'
                  ?p.initializer.kind===ts.SyntaxKind.TrueKeyword||p.initializer.kind===ts.SyntaxKind.FalseKeyword
                  :['widthPx','lineType','color','fill','fillOpacity','background'].includes(p.name.text)
                    &&(ts.isStringLiteral(p.initializer)||ts.isNumericLiteral(p.initializer))))
              const fixedNumeric=ts.isCallExpression(init)&&(ts.isIdentifier(init.expression)&&module.bindings.get(init.expression.text)==='numericMetadata'||ts.isPropertyAccessExpression(init.expression)&&ts.isIdentifier(init.expression.expression)&&module.bindings.get(init.expression.expression.text)==='numericNamespace')&&isNumericWrapper(path,file,init)
              supported(fixedLayer||fixedStyle||fixedNumeric||literal(init) || ts.isPrefixUnaryExpression(init)
                && (init.operator===ts.SyntaxKind.MinusToken || init.operator===ts.SyntaxKind.PlusToken)
                && ts.isNumericLiteral(init.operand))
              bind(declaration.name.text,fixedStyle?'styleValue':'value',exported(statement))
            }
          }
        } else supported(false)
      }
      return module
    }
    const selected = collect(entry.file)
    supported(canvasMode?selected.exports.get(entry.exportName)==='canvasView':selected.exports.get(entry.exportName)==='function'||selected.exports.get(entry.exportName)==='part')
    for (const module of modules.values()) {
      for (const i of module.imports) {
        const kind=modules.get(i.path)?.exports.get(i.exported)
        supported(kind && !module.bindings.has(i.local))
        module.bindings.set(i.local,kind)
        if(kind==='part'){
          const id=modules.get(i.path)?.partIds.get(i.exported);supported(id!==undefined)
          module.partIds.set(i.local,id)
        }
      }
    }
    for (const [path,module] of modules) {
      for (const fn of module.functions) {
        const bindings=new Map(module.bindings),owner=module.owners.get(fn)
        const bindLocal=(n:ts.BindingName):void=>{
          if(ts.isIdentifier(n)){
            supported(nameIsSafe(n.text)&&!bindings.has(n.text))
            bindings.set(n.text,'value')
          }else{
            supported(ts.isObjectBindingPattern(n))
            for(const e of n.elements){
              supported(!e.dotDotDotToken&&!e.initializer&&(!e.propertyName||propertyName(e.propertyName)))
              bindLocal(e.name)
            }
          }
        }
        for(const param of fn.parameters){
          supported(!param.dotDotDotToken&&!param.initializer)
          bindLocal(param.name)
        }
        const expr=(n:ts.Expression):void=>{
          if(literal(n))return
          if(ts.isIdentifier(n)){supported(bindings.get(n.text)==='value');return}
          if(ts.isParenthesizedExpression(n)||ts.isAsExpression(n)||ts.isNonNullExpression(n)||ts.isSatisfiesExpression(n)){expr(n.expression);return}
          if(ts.isPropertyAccessExpression(n)){supported(!UNSAFE_KEYS.has(n.name.text));expr(n.expression);return}
          if(ts.isElementAccessExpression(n)){supported((ts.isStringLiteral(n.argumentExpression)||ts.isNumericLiteral(n.argumentExpression))&&!UNSAFE_KEYS.has(n.argumentExpression.text));expr(n.expression);return}
          if(ts.isObjectLiteralExpression(n)){
            for(const p of n.properties){
              if(ts.isPropertyAssignment(p)){supported(propertyName(p.name));expr(p.initializer)}
              else if(ts.isShorthandPropertyAssignment(p)){supported(!p.objectAssignmentInitializer && propertyName(p.name));expr(p.name)}
              else supported(false)
            }
            return
          }
          if(ts.isArrayLiteralExpression(n)){for(const e of n.elements)expr(e);return}
          if(ts.isPrefixUnaryExpression(n)){supported([ts.SyntaxKind.PlusToken,ts.SyntaxKind.MinusToken,ts.SyntaxKind.ExclamationToken].includes(n.operator));expr(n.operand);return}
          if(ts.isBinaryExpression(n)){
            supported(binary.has(n.operatorToken.kind))
            if(canvasMode)supported(![ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind))
            // Object identity is not a structural cache key. Do not certify
            // identity-observing expressions (comparison with a scalar is safe).
            if(n.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken||n.operatorToken.kind===ts.SyntaxKind.ExclamationEqualsEqualsToken)supported(literal(n.left)||literal(n.right))
            expr(n.left);expr(n.right);return
          }
          if(ts.isConditionalExpression(n)){supported(!canvasMode);expr(n.condition);expr(n.whenTrue);expr(n.whenFalse);return}
          if(ts.isCallExpression(n)){
            const numeric=ts.isIdentifier(n.expression)&&bindings.get(n.expression.text)==='numericMetadata'||
              ts.isPropertyAccessExpression(n.expression)&&ts.isIdentifier(n.expression.expression)&&bindings.get(n.expression.expression.text)==='numericNamespace'
            if(numeric){supported(isNumericWrapper(path,module.file,n));return}
            supported(ts.isIdentifier(n.expression)&&!n.questionDotToken)
            const kind=bindings.get(n.expression.text)
            if(canvasMode&&kind==='layerDeclaration'){
              supported(n.arguments.length===1&&ts.isStringLiteral(n.arguments[0]!))
              return
            }
            if(canvasMode&&kind==='layerPresentation'){
              supported(n.arguments.length===2)
              expr(n.arguments[0]!);expr(n.arguments[1]!)
              return
            }
            if(canvasMode&&kind==='presentation'){
              supported(n.arguments.length===2)
              expr(n.arguments[0]!)
              const value=n.arguments[1]!
              // A module-level captured record cannot become a geometry
              // input through this certificate. It is consumed only by
              // the transparent presentation application.
              if(!ts.isIdentifier(value)||bindings.get(value.text)!=='styleValue')expr(value)
              return
            }
            supported(kind==='part'||kind==='geometry') // ordinary helper call context is not certified yet
            for(const argument of n.arguments)expr(argument)
            const site=path+':'+n.getStart(module.file)
            if(canvasMode&&owner){
              if(kind==='part'){
                const to=module.partIds.get(n.expression.text);supported(to!==undefined)
                edges.push({from:owner,to,site})
              }else geometry.set(site,owner)
            }
            if(kind==='part'){
              supported(n.arguments.length===1)
              // Only certified, statically resolved part calls carry an
              // internal occurrence coordinate. All user expressions remain JS.
              module.edits.push({at:n.getEnd()-1,text:(n.arguments.hasTrailingComma?'':',')+JSON.stringify(site)})
            }
            return
          }
          supported(false)
        }
        const statement=(n:ts.Statement):void=>{
          if(ts.isBlock(n)){
            const before=new Set(bindings.keys())
            for(const child of n.statements)statement(child)
            for(const name of bindings.keys())if(!before.has(name))bindings.delete(name)
            return
          }
          if(ts.isVariableStatement(n)){
            supported((n.declarationList.flags&ts.NodeFlags.Const)&&modifiersAllowed(n,[]))
            for(const d of n.declarationList.declarations){
              supported(d.initializer)
              const init=d.initializer
              const numericAlias=ts.isIdentifier(init)&&bindings.get(init.text)==='numericMetadata'||
                ts.isPropertyAccessExpression(init)&&!init.questionDotToken&&ts.isIdentifier(init.expression)&&bindings.get(init.expression.text)==='numericNamespace'&&init.name.text==='numeric'
              if(numericAlias){supported(ts.isIdentifier(d.name)&&nameIsSafe(d.name.text)&&!bindings.has(d.name.text));bindings.set(d.name.text,'numericMetadata')}
              else{expr(init);bindLocal(d.name)}
            }
            return
          }
          if(ts.isReturnStatement(n)){supported(n.expression);expr(n.expression);return}
          if(canvasMode&&ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&ts.isIdentifier(n.expression.expression)&&['presentation','layerPresentation'].includes(bindings.get(n.expression.expression.text)??'')){expr(n.expression);return}
          if(ts.isIfStatement(n)){supported(!canvasMode);expr(n.expression);statement(n.thenStatement);if(n.elseStatement)statement(n.elseStatement);return}
          if(ts.isThrowStatement(n)){
            const e=n.expression
            supported(ts.isNewExpression(e)&&ts.isIdentifier(e.expression)&&e.expression.text==='Error'&&e.arguments?.length===1&&ts.isStringLiteral(e.arguments[0]!))
            return
          }
          supported(false)
        }
        supported(fn.body)
        if(ts.isBlock(fn.body))statement(fn.body)
        else expr(fn.body)
      }
    }
    supported([...modules.values()].some(m=>[...m.bindings.values()].includes('part')))
    const edits=new Map([...modules].map(([path,module])=>[path,module.edits] as const))
    const root=canvasMode?selected.canvasIds.get(entry.exportName):undefined
    if(canvasMode)supported(root)
    const uniqueGeometryPaths=root?uniqueStaticGeometryPaths(root,edges,geometry):new Map<string,readonly string[]>()
    // Namespace presence alone never widens the static subset.
    if([...modules.values()].some(module=>[...module.bindings.values()].includes('numericNamespace')))supported(numericCalls.size>0)
    return {edits,uniqueGeometryPaths,...(numericCalls.size?{numericCalls}:{})}
  } catch { return undefined }
}

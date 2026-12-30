import ts from 'typescript'
import { posix } from 'node:path'
import type { Entry } from './contracts.ts'
import { sourcePath } from './dependencies.ts'

type Kind = 'value' | 'part' | 'function' | 'geometry' | 'definePart'
type Module = {
  file: ts.SourceFile
  bindings: Map<string, Kind>
  exports: Map<string, Kind>
  imports: { local: string; path: string; exported: string }[]
  functions: (ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression)[]
  edits: { at: number; text: string }[]
}
const GEOMETRY = new Set(['point', 'offset', 'polar', 'segment', 'bezier'])
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor', 'toJSON', 'valueOf', 'toString'])
const binary = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
])
function supported(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unproven author code')
}
function nameIsSafe(name: string) { return !UNSAFE_KEYS.has(name) && name !== 'Error' && name !== 'undefined' }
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
export function proveReusableParts(sources: ReadonlyMap<string, string>, entry: Entry): Map<string, string> | undefined {
  try {
    const modules = new Map<string, Module>()
    const collect = (path: string): Module => {
      const previous = modules.get(path)
      if (previous) return previous
      const text = sources.get(path)
      supported(text !== undefined)
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
      const module: Module = { file, bindings:new Map(), exports:new Map(), imports:[], functions:[], edits:[] }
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
        supported(named && ts.isNamedImports(named))
        const specifier = statement.moduleSpecifier.text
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
            supported(imported === 'definePart' || GEOMETRY.has(imported))
            bind(item.name.text, imported === 'definePart' ? 'definePart' : 'geometry')
          } else {
            supported(target!==undefined)
            supported(nameIsSafe(item.name.text) && !module.bindings.has(item.name.text) && !module.imports.some(i=>i.local===item.name.text))
            module.imports.push({local:item.name.text,path:target,exported:imported})
          }
        }
      }
      for (const statement of file.statements) {
        if (ts.isImportDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue
        if (ts.isFunctionDeclaration(statement)) {
          supported(statement.name && statement.body && !statement.asteriskToken && modifiersAllowed(statement,[ts.SyntaxKind.ExportKeyword]))
          bind(statement.name.text,'function',exported(statement))
          module.functions.push(statement)
        } else if (ts.isVariableStatement(statement)) {
          supported(modifiersAllowed(statement,[ts.SyntaxKind.ExportKeyword]) && (statement.declarationList.flags & ts.NodeFlags.Const))
          for (const declaration of statement.declarationList.declarations) {
            supported(ts.isIdentifier(declaration.name) && declaration.initializer)
            const init=declaration.initializer
            if (ts.isCallExpression(init) && ts.isIdentifier(init.expression) && module.bindings.get(init.expression.text)==='definePart') {
              supported(init.arguments.length===1)
              const callback=init.arguments[0]!
              supported((ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) && !callback.asteriskToken
                && modifiersAllowed(callback,[]) && (!ts.isFunctionExpression(callback) || !callback.name))
              bind(declaration.name.text,'part',exported(statement))
              module.functions.push(callback)
            } else {
              // Only scalar captured constants are certified. A shared
              // captured object is not a newly produced part result; until
              // its own immutable module receipt exists, run it fresh.
              supported(literal(init) || ts.isPrefixUnaryExpression(init)
                && (init.operator===ts.SyntaxKind.MinusToken || init.operator===ts.SyntaxKind.PlusToken)
                && ts.isNumericLiteral(init.operand))
              bind(declaration.name.text,'value',exported(statement))
            }
          }
        } else supported(false)
      }
      return module
    }
    const selected = collect(entry.file)
    supported(selected.exports.get(entry.exportName)==='function' || selected.exports.get(entry.exportName)==='part')
    for (const module of modules.values()) {
      for (const i of module.imports) {
        const kind=modules.get(i.path)?.exports.get(i.exported)
        supported(kind && !module.bindings.has(i.local))
        module.bindings.set(i.local,kind)
      }
    }
    for (const [path,module] of modules) {
      for (const fn of module.functions) {
        const bindings=new Map(module.bindings)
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
            // Object identity is not a structural cache key. Do not certify
            // identity-observing expressions (comparison with a scalar is safe).
            if(n.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken||n.operatorToken.kind===ts.SyntaxKind.ExclamationEqualsEqualsToken)supported(literal(n.left)||literal(n.right))
            expr(n.left);expr(n.right);return
          }
          if(ts.isConditionalExpression(n)){expr(n.condition);expr(n.whenTrue);expr(n.whenFalse);return}
          if(ts.isCallExpression(n)){
            supported(ts.isIdentifier(n.expression)&&!n.questionDotToken)
            const kind=bindings.get(n.expression.text)
            supported(kind==='part'||kind==='geometry') // ordinary helper call context is not certified yet
            for(const argument of n.arguments)expr(argument)
            if(kind==='part'){
              supported(n.arguments.length===1)
              // Only certified, statically resolved part calls carry an
              // internal occurrence coordinate. All user expressions remain JS.
              module.edits.push({at:n.getEnd()-1,text:(n.arguments.hasTrailingComma?'':',')+JSON.stringify(path+':'+n.getStart(module.file))})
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
            for(const d of n.declarationList.declarations){supported(d.initializer);expr(d.initializer);bindLocal(d.name)}
            return
          }
          if(ts.isReturnStatement(n)){supported(n.expression);expr(n.expression);return}
          if(ts.isIfStatement(n)){expr(n.expression);statement(n.thenStatement);if(n.elseStatement)statement(n.elseStatement);return}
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
    const transformed=new Map<string,string>()
    for(const [path,module] of modules){
      let text=module.file.text
      for(const edit of module.edits.sort((a,b)=>b.at-a.at)) text=text.slice(0,edit.at)+edit.text+text.slice(edit.at)
      transformed.set(path,text)
    }
    return transformed
  } catch { return undefined }
}

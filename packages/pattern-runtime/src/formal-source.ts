import ts from 'typescript'
import type { Entry } from './contracts.ts'
import {AUTHOR,authorPath,createProgram,sdkValue} from './source-sites.ts'

// A host-designated Part root is an internal compatibility boundary, not
// author-facing formal output syntax. Never infer that designation from a
// Canvas export, a function name, or a structurally compatible value.
export function inspectFormalPartRoot(sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,entry:Entry):void{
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
}

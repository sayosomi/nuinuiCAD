import ts from 'typescript'
import {createProgram,sdkValue,AUTHOR} from './source-sites.ts'
import {hasSequentialMemberSyntax,querySequentialMember,type SequentialMemberQuery} from './sequential-record.ts'

/** No evaluation, edit, or publication authority. The author snapshot and
 * exact caret select one genuine local definePart callback. */
export function inspectSequentialSourceMember(sources:ReadonlyMap<string,string>,sdk:()=>ReadonlyMap<string,string>,
  file:string,offset:number):SequentialMemberQuery|undefined{
  const text=sources.get(file)
  if(text===undefined||!Number.isSafeInteger(offset)||offset<0||offset>text.length)return
  // Ordinary non-sequential TS must not require a new checked Program.
  // This is only a negative syntax gate; the checked SDK identity below
  // remains the authority.
  if(!hasSequentialMemberSyntax(ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true)))return
  const program=createProgram(sources,sdk(),file)
  const source=program.getSourceFile(AUTHOR+file)
  if(!source)return
  const checker=program.getTypeChecker()
  let property:ts.PropertyAccessExpression|undefined
  function visit(node:ts.Node){
    if(node.getStart(source)>offset||node.end<offset)return
    if(ts.isPropertyAccessExpression(node)&&node.name.getStart(source)<=offset&&offset<=node.name.end)property=node
    ts.forEachChild(node,visit)
  }
  visit(source)
  if(!property)return
  let scope:ts.Node=property
  while(!ts.isFunctionLike(scope)&&!ts.isSourceFile(scope))scope=scope.parent
  if(!ts.isArrowFunction(scope)||!ts.isPropertyAssignment(scope.parent)||scope.parent.initializer!==scope||
    !ts.isIdentifier(scope.parent.name)||scope.parent.name.text!=='draw'||!ts.isObjectLiteralExpression(scope.parent.parent))return
  const options=scope.parent.parent,call=options.parent
  if(options.properties.length!==1)return
  if(!ts.isCallExpression(call)||call.arguments.length!==1||call.arguments[0]!==options||
    !sdkValue(checker,call.expression,'definePart'))return
  return querySequentialMember(checker,scope,property)
}

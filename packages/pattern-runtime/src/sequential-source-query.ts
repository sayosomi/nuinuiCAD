import ts from 'typescript'
import {createProgram,sdkValue,AUTHOR} from './source-sites.ts'
import {hasSequentialMemberSyntax,sequentialMemberAt,discoverSequentialMemberRows,type SequentialMemberQuery,type SequentialMemberDiscovery} from './sequential-record.ts'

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
  const discovery=discoverNamedSourceMembers(createProgram(sources,sdk(),file),file)
  return discovery&&sequentialMemberAt(discovery,offset)
}

/** The discovery path already has the checked original Program. Return
 * data only; do not retain another Program or share execution authority. */
export function discoverNamedSourceMembers(program:ts.Program,file:string):SequentialMemberDiscovery|undefined{
  const source=program.getSourceFile(AUTHOR+file)
  if(!source||!hasSequentialMemberSyntax(source))return
  const checker=program.getTypeChecker(),rows:SequentialMemberDiscovery['rows'][number][]=[],diagnostics:SequentialMemberDiscovery['diagnostics'][number][]=[]
  for(const statement of source.statements){
    if(!ts.isVariableStatement(statement))continue
    for(const declaration of statement.declarationList.declarations){
      const call=declaration.initializer
      if(!call||!ts.isCallExpression(call)||call.arguments.length!==1||!sdkValue(checker,call.expression,'definePart'))continue
      const options=call.arguments[0]!
      if(!ts.isObjectLiteralExpression(options)||options.properties.length!==1)continue
      const draw=options.properties[0]!
      if(!ts.isPropertyAssignment(draw)||!ts.isIdentifier(draw.name)||draw.name.text!=='draw'||!ts.isArrowFunction(draw.initializer)||!ts.isBlock(draw.initializer.body))continue
      const found=discoverSequentialMemberRows(checker,draw.initializer)
      if(rows.length+found.rows.length>10000||diagnostics.length+found.diagnostics.length>10000)return
      rows.push(...found.rows);diagnostics.push(...found.diagnostics)
    }
  }
  return rows.length?{rows,diagnostics}:undefined
}

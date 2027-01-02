import * as vscode from 'vscode'
import type {SequentialMemberDiscovery,SequentialMemberQuery} from '../../packages/pattern-runtime/src/compiler'

type NamedQuery=(document:vscode.TextDocument,position:vscode.Position,token:vscode.CancellationToken)=>Promise<SequentialMemberQuery|undefined>

/** Native TS remains the default provider. This additive adapter only returns
 * a compiler-proved local named member; no source edit or Canvas is needed. */
export function createTypeScriptNamedSourceFeature(query:NamedQuery){
  const subscriptions:vscode.Disposable[]=[]
  let diagnostics:vscode.DiagnosticCollection|undefined,registered=false
  const range=(document:vscode.TextDocument,span:{start:number;end:number})=>new vscode.Range(document.positionAt(span.start),document.positionAt(span.end))
  const selector:vscode.DocumentSelector={language:'typescript',scheme:'file'}
  const register=()=>{
    if(registered)return
    registered=true
    subscriptions.push(vscode.languages.registerCompletionItemProvider(selector,{
      async provideCompletionItems(document,position,token){
        const version=document.version,result=await query(document,position,token)
        if(token.isCancellationRequested||document.isClosed||document.version!==version||!result||result.status==='definition')return
        return result.candidates.map(row=>{
          const item=new vscode.CompletionItem(row.name,vscode.CompletionItemKind.Property)
          item.range=range(document,result.range)
          item.detail=row.kind==='point'?'Point':row.kind==='path'?'Path':row.kind==='number'?'number':'Named record'
          return item
        })
      }
    },'.'))
    subscriptions.push(vscode.languages.registerDefinitionProvider(selector,{
      async provideDefinition(document,position,token){
        const version=document.version,result=await query(document,position,token)
        if(token.isCancellationRequested||document.isClosed||document.version!==version||result?.status!=='initialized'||!result.definition)return
        return new vscode.Location(document.uri,range(document,result.definition))
      }
    }))
  }
  return {
    register,
    publish(document:vscode.TextDocument,members:SequentialMemberDiscovery|undefined){
      if(!members?.diagnostics.length){diagnostics?.delete(document.uri);return}
      diagnostics??=vscode.languages.createDiagnosticCollection('nuinuiCAD Named')
      diagnostics.set(document.uri,members.diagnostics.map(row=>{
        const diagnostic=new vscode.Diagnostic(range(document,row.range),row.message,vscode.DiagnosticSeverity.Error)
        diagnostic.source='nuinuiCAD';return diagnostic
      }))
    },
    invalidate(uri:vscode.Uri){diagnostics?.delete(uri)},
    clear(){diagnostics?.clear()},
    dispose(){for(const item of subscriptions)item.dispose();diagnostics?.dispose()}
  }
}

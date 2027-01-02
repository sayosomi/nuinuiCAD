import * as vscode from 'vscode'

// An ignoreFocusOut QuickPick is not an authority to resume a Source edit
// after the editor, tab, selection or document has changed and returned.
export function captureNamedRosterIntent(editor:vscode.TextEditor,version:number,
    captured:string,selectionIdentity:(selections:readonly vscode.Selection[])=>string,
    selectedAt:()=>boolean){
  const document=editor.document,tabs=vscode.window.tabGroups,group=tabs.activeTabGroup,tab=group.activeTab
  const cancellation=new vscode.CancellationTokenSource(),listeners:vscode.Disposable[]=[]
  let retired=false,disposed=false
  const current=()=>!retired&&!disposed&&!!tab&&selectedAt()&&tabs.activeTabGroup===group&&group.activeTab===tab
  const retire=()=>{if(!retired&&!disposed){retired=true;cancellation.cancel()}}
  const observe=()=>{if(!current())retire()}
  const dispose=()=>{
    if(disposed)return
    disposed=true
    for(const listener of listeners)listener.dispose()
    cancellation.dispose()
  }
  try{
    listeners.push(tabs.onDidChangeTabs(observe))
    listeners.push(tabs.onDidChangeTabGroups(observe))
    listeners.push(vscode.window.onDidChangeActiveTextEditor(active=>{if(active!==editor)retire();else observe()}))
    listeners.push(vscode.window.onDidChangeTextEditorSelection(event=>{
      if(event.textEditor===editor){
        if(selectionIdentity(event.selections)!==captured)retire()
        else observe()
      }
    }))
    listeners.push(vscode.workspace.onDidChangeTextDocument(event=>{
      if(event.document===document&&(event.contentChanges.length!==0||document.version!==version))retire()
    }))
    listeners.push(vscode.workspace.onDidCloseTextDocument(closed=>{if(closed===document)retire()}))
    observe()
    return {current,dispose,token:cancellation.token}
  }catch(error){dispose();throw error}
}

// showQuickPick highlights the first unfiltered item. Only a unique match in
// the current checked roster is moved; no remembered row can submit an edit.
export function preferNamedRosterTarget<T extends {readonly preferenceKey?:string}>(rows:readonly T[],previous:string|undefined):readonly T[]{
  if(previous===undefined)return rows
  const matches=rows.filter(row=>row.preferenceKey===previous)
  if(matches.length!==1||matches[0]===rows[0])return rows
  return [matches[0]!,...rows.filter(row=>row!==matches[0])]
}

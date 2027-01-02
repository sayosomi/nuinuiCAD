// Native TypeScript Canvas document owner: VS Code owns the history of one exact TextDocument.
// This module does not register commands, dispatch Undo, or persist an entry.
import * as vscode from 'vscode'
import {createCanvasCustomEditorLifecycle,revealExistingCanvas} from './canvasCustomEditorLifecycle'

// A native history shortcut belongs to the previous committed document state.
// Refuse it while an authoring transaction is unsettled, but not in idle
// continuous creation mode between completed point transactions.
export function nativeHistoryTransactionPending(state:Readonly<{
  write:boolean;drag:boolean;pick:boolean;conversion:boolean;step:boolean;commit:boolean;
  creation?:Readonly<{started:boolean;inFlight:boolean;waiting:boolean;queued:number}>
}>){
  const creation=state.creation
  return state.write||state.drag||state.pick||state.conversion||state.step||state.commit||
    !!creation&&(!creation.started||creation.inFlight||creation.waiting||creation.queued>0)
}

type Lease={readonly document:vscode.TextDocument;readonly panel:vscode.WebviewPanel;current:()=>boolean;phase:'opening'|'attached'|'inert'}
type OpenConfig=Readonly<{current:()=>boolean;resources:readonly vscode.Uri[];title:string;holdForeignResolve?:()=>Promise<void>}>
export function createTypeScriptCanvasNativeHistory(context:vscode.ExtensionContext,viewType:string){
  // Unit hosts opt in explicitly; real extension development and production
  // always use the native document owner. The actual Host suite opts in
  // with its own isolated flag, not a configurable product fallback.
  if(context.extensionMode===undefined||context.extensionMode===vscode.ExtensionMode.Test&&process.env.NUI_TS_CUSTOM_HISTORY_PROTOTYPE!=='1'&&process.env.NUI_TS_NATIVE_CANVAS_HOST_TEST!=='1')return
  const leases=new Map<string,Lease>()
  const heldForeign=new Map<vscode.TextDocument,()=>Promise<void>>()
  const key=(doc:vscode.TextDocument)=>doc.uri.toString()
  const present=(doc:vscode.TextDocument)=>!doc.isClosed&&doc.uri.scheme==='file'&&vscode.workspace.textDocuments.includes(doc)
  const live=(doc:vscode.TextDocument)=>present(doc)&&vscode.workspace.isTrusted&&vscode.window.state.focused
  const lifecycle=createCanvasCustomEditorLifecycle<vscode.TextDocument,vscode.WebviewPanel,Lease,OpenConfig>({
    key,isLiveDocument:present,currentSession:key=>leases.get(key),documentForSession:lease=>lease.document,
    openNative:(document,preserveFocus)=>vscode.commands.executeCommand('vscode.openWith',document.uri,viewType,{viewColumn:vscode.ViewColumn.Beside,preserveFocus,preview:false}),
    reveal:(lease,preserveFocus)=>revealExistingCanvas(lease.panel,preserveFocus),
    initialize:(document,panel,config)=>{
      // A restored or optional tab binds only the native document. It has
      // no selected entry, executable renderer, or authoring permission.
      if(config&&(!live(document)||!config.current()))return
      panel.title=config?.title??'Canvas'
      panel.webview.options=config?{enableScripts:true,localResourceRoots:[...config.resources]}:{enableScripts:false,localResourceRoots:[]}
      if(!config)panel.webview.html='<!doctype html><html><body>'+(vscode.env?.language.startsWith('ja')?'SourceからCanvasを開き、プレビューを選択してください。':'Open Canvas from Source to select a preview.')+'</body></html>'
      const lease:Lease={document,panel,current:config?.current??(()=>false),phase:config?'opening':'inert'}
      leases.set(key(document),lease)
      panel.onDidDispose(()=>{if(leases.get(key(document))===lease)leases.delete(key(document))})
      return lease
    },disposePanel:panel=>panel.dispose()
  })
  const provider=vscode.window.registerCustomEditorProvider(viewType,{async resolveCustomTextEditor(document,panel,token){
    const hold=heldForeign.get(document)
    if(hold){heldForeign.delete(document);try{await hold()}catch{panel.dispose();return}}
    lifecycle.resolve(document,panel,token.isCancellationRequested)
  }},{webviewOptions:{retainContextWhenHidden:true},supportsMultipleEditorsPerDocument:false})
  const closed=vscode.workspace.onDidCloseTextDocument(document=>{
    lifecycle.retireDocument(document)
    const lease=leases.get(key(document));if(lease?.document===document)lease.panel.dispose()
  })
  const dispose=()=>{closed.dispose();provider.dispose();heldForeign.clear();for(const lease of [...leases.values()])lease.panel.dispose();leases.clear()}
  context.subscriptions.push({dispose})
  return {
    // A provider shape may originate anywhere; the actual native edit
    // destination must be this exact live root TextDocument incarnation.
    allowsEdit(root:vscode.TextDocument,destination:vscode.TextDocument){const lease=leases.get(key(root));return root===destination&&live(root)&&lease?.document===root&&lease.phase==='attached'},
    // Replace the preview session without reopening or closing the native
    // TextDocument's tab. No existing lease is changed on invalid selection.
    reconfigure(document:vscode.TextDocument,config:OpenConfig){
      const lease=leases.get(key(document))
      if(!lease||lease.document!==document||lease.phase==='opening'||!live(document)||!config.current())return
      lease.panel.title=config.title
      lease.panel.webview.options={enableScripts:true,localResourceRoots:[...config.resources]}
      lease.current=config.current;lease.phase='opening'
      return lease.panel
    },
    // The feature owns renderer lifetime. Only that exact panel may finish
    // attachment or remain inert after an interrupted replacement.
    attached(document:vscode.TextDocument,panel:vscode.WebviewPanel){
      const lease=leases.get(key(document))
      if(lease?.document!==document||lease.panel!==panel||lease.phase!=='opening')return false
      lease.phase='attached';return true
    },
    inert(document:vscode.TextDocument,panel:vscode.WebviewPanel){
      const lease=leases.get(key(document))
      if(lease?.document===document&&lease.panel===panel)lease.phase='inert'
    },
    async open(document:vscode.TextDocument,config:OpenConfig){
      if(!live(document)||!config.current())return
      // Opening beside the exact source preserves focus until the pending
      // entry has been validated and the existing renderer is attached.
      if(config.holdForeignResolve){if(heldForeign.has(document))return;heldForeign.set(document,config.holdForeignResolve)}
      let lease:Lease|undefined
      try{lease=await lifecycle.open(document,true,config)}finally{if(heldForeign.get(document)===config.holdForeignResolve)heldForeign.delete(document)}
      if(!lease){const orphan=leases.get(key(document));if(orphan?.document===document&&orphan.current===config.current)orphan.panel.dispose();return}
      if(!live(document)||!lease.current()||leases.get(key(document))!==lease){lease.panel.dispose();return}
      return lease.panel
    },
    owns(tab:unknown,document:vscode.TextDocument){
      return tab instanceof vscode.TabInputCustom&&tab.viewType===viewType&&tab.uri.toString()===key(document)&&leases.get(key(document))?.document===document
    }
  }
}

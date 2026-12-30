import * as vscode from 'vscode'
import { nativeShowQuickPick } from './nativeQuickInput'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import type { PatternSnapshot } from '../../packages/pattern-runtime/src/compiler'
import type { SourceSites } from '../../packages/pattern-runtime/src/source-sites'
import { canvasSourceLocation } from '../../packages/pattern-runtime/src/canvas-navigation'
import type { PreviewHostMessage, PreviewViewMessage, PreviewTestInput } from '../../src/vscode/typeScriptCanvas'

type Compiler = typeof import('../../packages/pattern-runtime/src/compiler')
const message=(error:unknown)=>String(error instanceof Error?error.message:error).slice(0,4096)
export function isTypeScriptCanvasSource(document:vscode.TextDocument):boolean {
  return document.uri.scheme==='file'&&document.languageId==='typescript'&&/\.(?:ts|mts)$/u.test(document.uri.fsPath)&&!/\.d\.(?:ts|mts)$/u.test(document.uri.fsPath)
}
function inside(root:string,path:string):boolean {
  const r=relative(root,path);return r!==''&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r)
}
function regular(path:string,root:string):string {
  const real=realpathSync(path)
  if(!inside(root,real)||real!==path||!statSync(real).isFile())throw Error('Canvas module must be a regular file within the selected trusted root')
  return real
}
async function loadRuntime(context:vscode.ExtensionContext):Promise<{compiler:Compiler;wasm:number[]}> {
  const root=realpathSync(join(context.extensionUri.fsPath,'dist','pattern-runtime'))
  if(process.env.ESBUILD_BINARY_PATH)throw Error('The bundled Canvas compiler cannot use an overridden esbuild binary')
  const entry=regular(join(root,'compiler.mjs'),root)
  const require=createRequire(entry)
  // Explicitly verify that resolution cannot fall back to the user's ambient
  // modules. The snapshot build owns and hashes these platform-specific assets.
  for(const [name,path] of [
    ['esbuild','esbuild/lib/main.js'],['typescript','typescript/lib/typescript.js'],
    ['@esbuild/'+process.platform+'-'+process.arch+(process.platform==='win32'?'/esbuild.exe':'/bin/esbuild'),
      '@esbuild/'+process.platform+'-'+process.arch+(process.platform==='win32'?'/esbuild.exe':'/bin/esbuild')],
  ] as const){
    const expected=regular(join(root,'node_modules',path),root)
    if(realpathSync(require.resolve(name))!==expected)throw Error('Packaged Canvas compiler dependency is missing: '+name)
  }
  const wasm=[...readFileSync(regular(join(root,'geometry.wasm'),root))]
  const compiler=await import(pathToFileURL(entry).href) as Compiler
  return {compiler,wasm}
}

function previewHtml(context:vscode.ExtensionContext,panel:vscode.WebviewPanel):string {
  const root=vscode.Uri.joinPath(context.extensionUri,'dist','pattern-webview')
  const js=panel.webview.asWebviewUri(vscode.Uri.joinPath(root,'webview.js'))
  const css=panel.webview.asWebviewUri(vscode.Uri.joinPath(root,'webview.css'))
  const nonce=randomBytes(16).toString('hex')
  // New TS surface only. The opaque child srcdoc inherits this nonce and its
  // own stricter policy. Author code exists only in its bounded Blob Worker.
  return `<!doctype html><html data-preview-nonce="${nonce}" data-preview-observation="${context.extensionMode===vscode.ExtensionMode.Test}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}' blob: 'wasm-unsafe-eval'; worker-src blob:; frame-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="${css}"></head><body><header><button data-fit type="button">Fit</button><span role="status">Loading Canvas…</span></header><div role="alert"></div><canvas aria-label="Canvas" tabindex="0"></canvas><script nonce="${nonce}" src="${js}"></script></body></html>`
}

export function createTypeScriptCanvasFeature(context:vscode.ExtensionContext) {
  let runtime:Promise<{compiler:Compiler;wasm:number[]}>|undefined
  type PreviewSession={dispose:()=>void;active:()=>boolean;canReveal:(doc:vscode.TextDocument)=>boolean;reveal:(editor:vscode.TextEditor)=>void;definition:()=>void}
  const sessions=new Map<string,PreviewSession>()
  let editorListener:vscode.Disposable|undefined
  const matching=(doc:vscode.TextDocument)=>[...sessions.values()].filter(session=>session.canReveal(doc))
  const refreshContext=()=>{
    const editor=vscode.window.activeTextEditor
    const available=!!editor&&isTypeScriptCanvasSource(editor.document)&&matching(editor.document).length===1
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasRevealAvailable',available)
  }
  const reveal=(editor:vscode.TextEditor)=>{
    const candidates=matching(editor.document)
    if(candidates.length!==1){void vscode.window.showInformationMessage('Select one current Canvas preview before Reveal.');return}
    candidates[0]!.reveal(editor)
  }
  const definition=()=>{
    const current=[...sessions.values()].filter(session=>session.active())
    if(current.length!==1)return false
    current[0]!.definition();return true
  }
  let opening=0
  let latestObservation:PreviewViewMessage|undefined
  let testInput:((input:PreviewTestInput)=>void)|undefined
  let holdCandidate=false
  const heldCandidates:Array<()=>void>=[]
  const renderedHistory:PreviewViewMessage[]=[]
  let discovered:readonly string[]=[]
  const dispose=()=>{opening++;testInput=undefined;editorListener?.dispose();editorListener=undefined;for(const session of [...sessions.values()])session.dispose();sessions.clear()}
  const open=async(document:vscode.TextDocument):Promise<void>=>{
    const token=++opening
    if(!isTypeScriptCanvasSource(document)||!vscode.workspace.isTrusted){void vscode.window.showErrorMessage('Canvas preview requires a trusted TypeScript source.');return}
    try{
      const key=document.uri.toString()
      const sourceColumn=vscode.window.activeTextEditor?.viewColumn??vscode.ViewColumn.One
      const existing=sessions.get(key)
      // Selecting again with the explicit source command replaces the selected
      // preview; no execution is triggered by an ordinary tab or trust event.
      const folder=vscode.workspace.getWorkspaceFolder(document.uri)
      const folderPath=folder?.uri.fsPath??dirname(document.uri.fsPath)
      const root=realpathSync(folderPath)
      const canonicalPath=(uri:vscode.Uri)=>resolve(root,relative(folderPath,uri.fsPath))
      const filename=regular(canonicalPath(document.uri),root)
      const entryFile=relative(root,filename).split(sep).join('/')
      runtime??=loadRuntime(context).catch(error=>{runtime=undefined;throw error})
      const {compiler,wasm}=await runtime
      if(token!==opening||!vscode.workspace.isTrusted)return
      let tracked=new Set<string>()
      let generation=0
      const snapshot=(revision:string):PatternSnapshot=>{
        tracked=new Set<string>()
        const files=compiler.collectCanvasSources(entryFile,file=>{
          const path=resolve(root,...file.split('/'));tracked.add(path)
          if(!inside(root,path))throw Error('Canvas module escapes the selected project')
          const actual=regular(path,root)
          const buffer=vscode.workspace.textDocuments.find(doc=>doc.uri.scheme==='file'&&canonicalPath(doc.uri)===path)
          if(buffer)return buffer.getText()
          if(statSync(actual).size>4*1024*1024)throw Error('Canvas module exceeds source size limit')
          return readFileSync(actual,'utf8')
        })
        return {projectId:root,revision,files,dependencies:[]}
      }
      const initial=snapshot('discovery')
      const entries=compiler.inspectCanvasEntries(initial,entryFile)
      if(context.extensionMode===vscode.ExtensionMode.Test)discovered=entries
      if(!entries.length){void vscode.window.showInformationMessage('This TypeScript source has no explicit Canvas preview.');return}
      const selected=entries.length===1?entries[0]:await nativeShowQuickPick([...entries],{placeHolder:'Select a Canvas preview'})
      if(!selected||token!==opening||!vscode.workspace.isTrusted)return
      existing?.dispose()
      latestObservation=undefined
      const entry={file:entryFile,exportName:selected}
      const panel=vscode.window.createWebviewPanel('nuinuiCAD.tsCanvas',`Canvas: ${selected}`,vscode.ViewColumn.Beside,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[vscode.Uri.joinPath(context.extensionUri,'dist','pattern-webview')]})
      const subscriptions:vscode.Disposable[]=[]
      let disposed=false,ready=false,retired=false,timer:ReturnType<typeof setTimeout>|undefined
      let admitted:{generation:number;sourceFingerprint:string;sites?:SourceSites}|undefined
      let published:typeof admitted
      let sequence=0
      type NavigationRequest={id:number;kind:'reveal'|'definition';editor?:vscode.TextEditor;version?:number;offset?:number;selectionStart?:number;selectionEnd?:number}
      let pendingNavigation:NavigationRequest|undefined
      const post=(m:PreviewHostMessage)=>{if(!disposed&&ready)void panel.webview.postMessage(m)}
      const invalidate=()=>{generation++;admitted=undefined;published=undefined;pendingNavigation=undefined;latestObservation=undefined;post({type:'invalidate',generation});clearTimeout(timer);timer=undefined}
      const run=async(id:number)=>{
        try{
          if(disposed||!ready||id!==generation||retired)return
          if(!vscode.workspace.isTrusted){retired=true;post({type:'invalidate',generation:id,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
          const current=snapshot(String(id))
          const identity=compiler.inspectPatternIdentity(current,entry)
          const authority={...identity,trusted:true}
          const pattern=await compiler.preparePattern(current,entry,authority,{canvasPreview:true})
          if(disposed||id!==generation)return
          if(!vscode.workspace.isTrusted){retired=true;post({type:'invalidate',generation:id,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
          // Close the await gap using the actual buffers and disk contents,
          // even if a watcher or change event has not been delivered yet.
          const fresh=compiler.inspectPatternIdentity(snapshot(String(id)),entry)
          if(fresh.sourceFingerprint!==identity.sourceFingerprint){schedule();return}
          admitted={generation:id,sourceFingerprint:identity.sourceFingerprint,sites:pattern.sourceSites}
          post({type:'preview',generation:id,authority,pattern,wasm})
        }catch(error){if(!disposed&&id===generation)post({type:'invalidate',generation:id,diagnostic:message(error)})}
      }
      const schedule=()=>{
        invalidate();if(!ready||retired)return
        if(!vscode.workspace.isTrusted){retired=true;post({type:'invalidate',generation,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
        const id=generation;timer=setTimeout(()=>{void run(id)},50)
      }
      const current=()=>{
        if(disposed||retired||!panel.visible||!published?.sites||published.generation!==generation||!vscode.workspace.isTrusted)return false
        try{
          const identity=compiler.inspectPatternIdentity(snapshot(String(generation)),entry)
          if(identity.sourceFingerprint!==published.sourceFingerprint){schedule();return false}
          return true
        }catch{schedule();return false}
      }
      const requestCurrent=(request:NavigationRequest)=>{
        if(pendingNavigation!==request||!current())return false
        if(request.kind==='definition')return panel.active
        const editor=request.editor!
        return vscode.window.activeTextEditor===editor&&editor.document.version===request.version
          &&editor.document.offsetAt(editor.selection.active)===request.offset
          &&editor.document.offsetAt(editor.selection.start)===request.selectionStart
          &&editor.document.offsetAt(editor.selection.end)===request.selectionEnd
      }
      const requestReveal=(editor:vscode.TextEditor)=>{
        if(!current()){void vscode.window.showInformationMessage('Canvas source changed. Wait for the current preview.');return}
        const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
        const offset=editor.document.offsetAt(editor.selection.active)
        const selectionStart=editor.document.offsetAt(editor.selection.start),selectionEnd=editor.document.offsetAt(editor.selection.end)
        const request:NavigationRequest={id:++sequence,kind:'reveal',editor,version:editor.document.version,offset,selectionStart,selectionEnd}
        pendingNavigation=request;post({type:'revealSource',generation,request:request.id,file,offset,selectionStart,selectionEnd})
      }
      const requestDefinition=()=>{
        if(!panel.active||!current()){void vscode.window.showInformationMessage('Select geometry in the current Canvas preview.');return}
        const request:NavigationRequest={id:++sequence,kind:'definition'}
        pendingNavigation=request;post({type:'definitionSource',generation,request:request.id})
      }
      const receiveNavigation=async(raw:Extract<PreviewViewMessage,{type:'navigation'}>)=>{
        const request=pendingNavigation
        if(!request||request.id!==raw.request||raw.generation!==generation||!requestCurrent(request))return
        const target=raw.target
        const location=target&&(target.kind==='call'||target.kind==='definition')&&typeof target.site==='string'
          ?canvasSourceLocation(published!.sites!,target):undefined
        if(!location){
          pendingNavigation=undefined
          void vscode.window.showInformationMessage('No unique visible Canvas occurrence matches this source location.')
          return
        }
        if(request.kind==='reveal'){post({type:'applyReveal',generation,request:request.id});return}
        try{
          const file=regular(resolve(root,...location.file.split('/')),root)
          const document=await vscode.workspace.openTextDocument(vscode.Uri.file(file))
          if(!requestCurrent(request)||location.range.start<0||location.range.end<=location.range.start||location.range.end>document.getText().length)return
          const range=new vscode.Range(document.positionAt(location.range.start),document.positionAt(location.range.end))
          pendingNavigation=undefined
          const column=vscode.window.visibleTextEditors.find(editor=>editor.document===document)?.viewColumn??sourceColumn
          await vscode.window.showTextDocument(document,{viewColumn:column,selection:range,preview:false})
        }catch(error){if(requestCurrent(request))void vscode.window.showErrorMessage('Canvas definition: '+message(error))}
      }
      const sessionDispose=()=>{if(disposed)return;disposed=true;generation++;clearTimeout(timer);if(sessions.get(key)?.dispose===sessionDispose)sessions.delete(key);for(const item of subscriptions)item.dispose();panel.dispose();refreshContext()}
      sessions.set(key,{dispose:sessionDispose,active:()=>!disposed&&panel.active,canReveal:doc=>!disposed&&panel.visible&&doc.uri.scheme==='file'&&tracked.has(canonicalPath(doc.uri)),reveal:requestReveal,definition:requestDefinition})
      editorListener??=vscode.window.onDidChangeActiveTextEditor(refreshContext)
      refreshContext()
      const admitCandidate=(raw:Extract<PreviewViewMessage,{type:'candidate'}>)=>{
        if(disposed||raw.generation!==generation||admitted?.generation!==generation||raw.sourceFingerprint!==admitted.sourceFingerprint)return
        if(!vscode.workspace.isTrusted){retired=true;invalidate();post({type:'invalidate',generation,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
        try{
          const latest=compiler.inspectPatternIdentity(snapshot(String(generation)),entry)
          if(latest.sourceFingerprint!==admitted.sourceFingerprint){schedule();return}
          published=admitted;admitted=undefined;post({type:'accept',generation});refreshContext()
        }catch(error){invalidate();post({type:'invalidate',generation,diagnostic:message(error)})}
      }
      subscriptions.push(panel.onDidDispose(sessionDispose),panel.onDidChangeViewState(refreshContext),panel.webview.onDidReceiveMessage((raw:PreviewViewMessage)=>{
        if(!disposed&&raw?.type==='ready'&&!ready){ready=true;schedule()}
        else if(!disposed&&raw?.type==='candidate'){
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdCandidate){
            heldCandidates.push(()=>admitCandidate(raw));latestObservation=raw
          }else admitCandidate(raw)
        }else if(!disposed&&raw?.type==='navigation'){
          if(context.extensionMode===vscode.ExtensionMode.Test)latestObservation=raw
          void receiveNavigation(raw)
        }
        else if(!disposed&&raw?.type==='revealApplied'){
          const request=pendingNavigation
          if(request?.kind==='reveal'&&raw.generation===generation&&raw.request===request.id&&requestCurrent(request)){
            pendingNavigation=undefined;panel.reveal()
          }
          if(context.extensionMode===vscode.ExtensionMode.Test)latestObservation=raw
        }else if(!disposed&&context.extensionMode===vscode.ExtensionMode.Test&&(raw?.type==='rendered'||raw?.type==='selection'||raw?.type==='interaction')&&raw.generation===generation){
          latestObservation=raw
          if(raw.type==='rendered'){renderedHistory.push(raw);if(renderedHistory.length>100)renderedHistory.shift()}
        }
      }))
      const relevant=(uri:vscode.Uri)=>uri.scheme==='file'&&tracked.has(canonicalPath(uri))
      subscriptions.push(vscode.workspace.onDidChangeTextDocument(event=>{if(relevant(event.document.uri))schedule()}),
        vscode.workspace.onDidSaveTextDocument(doc=>{if(relevant(doc.uri))schedule()}),
        vscode.workspace.onDidCloseTextDocument(doc=>{if(doc.uri.toString()===key)sessionDispose();else if(relevant(doc.uri))schedule()}))
      const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root),'**/*.{ts,mts,js,mjs}'))
      subscriptions.push(watcher,watcher.onDidChange(uri=>{if(relevant(uri))schedule()}),watcher.onDidCreate(uri=>{if(relevant(uri))schedule()}),watcher.onDidDelete(uri=>{if(relevant(uri))schedule()}))
      if(context.extensionMode===vscode.ExtensionMode.Test)testInput=input=>{if(!disposed)post({type:'testInput',generation,input})}
      panel.webview.html=previewHtml(context,panel)
    }catch(error){if(token===opening)void vscode.window.showErrorMessage('Canvas preview: '+message(error))}
  }
  // Test mode only: read-only evidence from the actual trusted renderer.
  // There is no production command or author-accessible host operation.
  return {open,dispose,reveal,definition,observation:()=>latestObservation?{...latestObservation,panelActive:[...sessions.values()].some(session=>session.active())}:undefined,testInput:(input:PreviewTestInput)=>testInput?.(input),discovery:()=>discovered,history:()=>renderedHistory.slice(),
    setHoldCandidate:(hold:boolean)=>{holdCandidate=hold;if(!hold){for(const candidate of heldCandidates.splice(0))candidate()}}}
}

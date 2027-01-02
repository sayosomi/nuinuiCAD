import {navigateForeignCanvas,createForeignNavigationLease,type NavigationOwner} from './typeScriptForeignCanvasNavigation'
import {createTypeScriptCanvasNativeHistory,nativeHistoryTransactionPending} from './typeScriptCanvasNativeHistory'
import {revealExistingCanvas} from './canvasCustomEditorLifecycle'
import {continuesNativeSourceDisplay,matchesObservedNumericEdit,sameNativeSourceDisplayGraph,matchesNativeHistoryEdit,type NativeSourceDisplayScope,type ObservedNumericEditKey,type NativeHistoryChange} from '../../src/vscode/typeScriptNativeSourceDisplay'
import type {ColdProbeIntent,ColdProbePreparation} from '../../packages/pattern-runtime/src/cold-probe-contract'
import type {ComputedReveal} from '../../packages/pattern-runtime/src/computed-reveal'
import {privateCreationPlan} from '../../packages/pattern-runtime/src/selective-point-creation'
import { pairedNativeDragCaptureEnabled,type PairedNativeDragHostRequestInput,type PairedNativeDragHostInteractionStatus } from "./pairedNativeDragHostObservation";
import {privateDemandCartesianMotionGraph} from '../../packages/pattern-runtime/src/source-operation'
import {cartesianRole,motionNumber,selectiveMotionValues} from '../../packages/pattern-runtime/src/contracts'
import type {SelectivePlan,SelectiveMotionRequest,PrivateDraftScope} from '../../packages/pattern-runtime/src/contracts'
import {createPickMarkerDecorations} from './typeScriptPickMarkers'
import {createTypeScriptNamedSourceFeature} from './typeScriptNamedSourceFeature'
import {captureNamedRosterIntent,preferNamedRosterTarget} from './typeScriptNamedRosterIntent'
import type {NamedObjectAdditionRefusal} from '../../packages/pattern-runtime/src/source-sites'
import {nativeWrites} from './typeScriptNativeWrites'
import {executeNativeSourceValueStep} from './sourceValueStepCommandFeature'
import {steppedNumberWithinBounds} from '@nuinuicad/nui-language'
import {nativeCanvasWritePermissionIsCurrent} from './canvasNativeWritePermission'
import {nextNumericInteraction,admitsNumericStart,matchesNumericDrag,typeScriptCanvasWindowBlurActions} from './typeScriptCanvasWindowBlur'
import {sameNumericCanvasScope,type NumericCanvasScope,type NumericCanvasState} from '../../src/vscode/typeScriptCanvasActivation'
import type {WebviewEditableFocusContext} from './webviewEditableFocusContext'
import * as vscode from 'vscode'
import type {PointConversionOffer} from './typeScriptPointConversionRefactor'
import { registerVscodeSourceAuthoringPositionFeature, type VscodeSourceAuthoringPositionFeature, type VscodeSourceAuthoringPosition } from './sourceAuthoringPositionFeature'
import { sameReferenceOccurrence } from '../../packages/pattern-runtime/src/source-occurrence'
import { nativeShowQuickPick } from './nativeQuickInput'
import { publishableResult } from './evaluationResultPresentation'
import { confirmApproximatePointSource } from './coordinateOffsetConversionCommandFeature'
import { decodePointConversionGeometry } from '../../src/vscode/typeScriptPointConversionTransport'
import { readFileSync, realpathSync, statSync,writeFileSync,existsSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { createHash,randomBytes } from 'node:crypto'
import {PreviewArtifactSender} from '../../src/vscode/typeScriptPreviewArtifact'
import type { PatternSnapshot, CanvasSourceDiscovery, CertifiedDragTarget, CertifiedPolarDragTarget, CertifiedBezierDragTarget, CertifiedStationDragTarget, CertifiedTangentDragTarget, CertifiedCurveSideStepTarget, CoordinatePointPlan, PointConversionPlan, BaseCandidate, BaseConversionPlan, PointOperation } from '../../packages/pattern-runtime/src/compiler'
import type {NumericSourceSyntaxIndex,NumericSourceReceipt,NumericSourceScope,NumericSourceSelection,SequentialMemberDiscovery} from '../../packages/pattern-runtime/src/compiler'
import type { InspectionQuery, InspectionRow } from '../../packages/pattern-runtime/src/source-inspection'
import type { SourceSites, CallSite, ArgumentSite, ArgumentEdit, FreshReferenceDraft, ExistingDraftChange } from '../../packages/pattern-runtime/src/source-sites'
import { canvasSourceLocation } from '../../packages/pattern-runtime/src/canvas-navigation'
import { sameCanvasGeometry } from '../../packages/pattern-runtime/src/canvas-geometry'
import type { SourceOutput, SourceUse, CanvasGeometry, CanvasPosition, NumericDragValues, PolarDragValues, BezierDragValues, StationDragValues, CurveSideStepValues, BezierHandle } from '@nuinuicad/sdk/development'
import { DEFAULT_CANVAS_GRID_SETTINGS, type CanvasGridSettings } from '../../src/components/canvasGrid'
import type { VscodeCanvasRibbonPositions } from '../../src/vscode/vscodeCanvasRibbonConfig'
import type { VscodeWebviewPresentation } from '../../src/vscode/webviewPresentation'
import { canvasDisplayDefaultsDataAttribute, encodeCanvasDisplayDefaults, type CanvasDisplayDefaults } from '../../src/state/canvasDisplayDefaults'
import {steppedCurveSide,decodePolarInspections,restoreMotionZeros,targetZeros,restoreBezierMotionZeros,bezierTargetZeros,stationTargetReceipt,restoreStationMotion,tangentTargetReceipt,curveSideStepReceipt,restoreCurveSideStepMotion} from '../../src/vscode/typeScriptDragTransport'
import type { PreviewCanvasCommand, PreviewHostMessage, PreviewViewMessage, PreviewTestInput } from '../../src/vscode/typeScriptCanvas'
import {typeScriptLayerNavigationLocations} from '../../src/vscode/typeScriptLayerNavigation'

type DragValues=NumericDragValues|PolarDragValues|BezierDragValues|CurveSideStepValues|StationDragValues
type DragRole='curveSide'|keyof NumericDragValues|keyof PolarDragValues|keyof BezierDragValues|keyof StationDragValues
type Compiler = typeof import('../../packages/pattern-runtime/src/compiler')
const message=(error:unknown)=>String(error instanceof Error?error.message:error).slice(0,4096)
export function isTypeScriptCanvasSource(document:vscode.TextDocument):boolean {
  return document.uri.scheme==='file'&&document.languageId==='typescript'&&/\.(?:ts|mts)$/u.test(document.uri.fsPath)&&!/\.d\.(?:ts|mts)$/u.test(document.uri.fsPath)
}
function inside(root:string,path:string):boolean {
  const r=relative(root,path);return r!==''&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r)
}
// A separating pair of parentheses belongs to the expression, outside the
// next signed leaf. Preserve selection direction and the trailing caret.
export function expressionStepSelection(edit:ArgumentEdit,anchor:number,active:number){
  const pad=edit.newText.startsWith('(')?1:0
  const start=edit.range.start+pad,end=edit.range.start+edit.newText.length-pad
  if(anchor===active){
    const caret=anchor===edit.range.start?start:end
    return {anchor:caret,active:caret}
  }
  return anchor>active?{anchor:end,active:start}:{anchor:start,active:end}
}

// Source graph and Canvas observers share a single native event claim.
// The callback must prove the exact literal transition; this helper only
// controls once-consumed admission and same-event receipt lookup.
export function observeSourceStepOnce<K extends object,A,R extends ObservedNumericEditKey>(key:K,version:number,
  changes:readonly NativeHistoryChange[],history:boolean,admissions:WeakMap<K,A>,receipts:WeakMap<K,R>,prove:(admission:A,change:NativeHistoryChange)=>R|undefined):R|undefined{
  if(history){receipts.delete(key);admissions.delete(key);return}
  const change=changes[0],cached=receipts.get(key)
  if(cached&&matchesObservedNumericEdit(cached,version,change,changes.length))return cached
  receipts.delete(key)
  const admission=admissions.get(key);admissions.delete(key)
  if(admission===undefined||changes.length!==1||!change)return
  const receipt=prove(admission,change)
  if(!receipt||!matchesObservedNumericEdit(receipt,version,change,changes.length))return
  receipts.set(key,receipt)
  return receipt
}

function regular(path:string,root:string):string {
  const real=realpathSync(path)
  if(!inside(root,real)||real!==path||!statSync(real).isFile())throw Error('Canvas module must be a regular file within the selected trusted root')
  return real
}
async function loadRuntime(context:vscode.ExtensionContext):Promise<{compiler:Compiler;wasm:number[];artifactId:string}> {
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
  const bytes=readFileSync(regular(join(root,'geometry.wasm'),root)),wasm=[...bytes]
  Object.freeze(wasm)
  const artifactId=createHash('sha256').update(bytes).digest('hex')
  const compiler=await import(pathToFileURL(entry).href) as Compiler
  return {compiler,wasm,artifactId}
}

// The explicit Open command and its coarse source availability use the same
// confined source graph. Availability never authorizes a Worker execution.
function canvasSourceReader(document:vscode.TextDocument,compiler:Compiler) {
  const folderPath=vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath??dirname(document.uri.fsPath)
  const root=realpathSync(folderPath)
  const canonicalPath=(uri:vscode.Uri)=>resolve(root,relative(folderPath,uri.fsPath))
  const filename=regular(canonicalPath(document.uri),root)
  const entryFile=relative(root,filename).split(sep).join('/')
  let tracked=new Set<string>()
  const readSource=(file:string)=>{
    const path=resolve(root,...file.split('/'));tracked.add(path)
    if(!inside(root,path))throw Error('Canvas module escapes the selected project')
    const actual=regular(path,root)
    const buffer=vscode.workspace.textDocuments.find(doc=>doc.uri.scheme==='file'&&canonicalPath(doc.uri)===path)
    if(buffer)return buffer.getText()
    if(statSync(actual).size>4*1024*1024)throw Error('Canvas module exceeds source size limit')
    return readFileSync(actual,'utf8')
  }
  const snapshot=(revision:string):PatternSnapshot=>{
    tracked=new Set<string>()
    const files=compiler.collectCanvasSources(entryFile,readSource)
    return {projectId:root,revision,files,dependencies:[]}
  }
  // For an exact previously checked Source graph, byte equality implies
  // its import edges have not changed. Do not parse every module on a key.
  const snapshotKnown=(revision:string,known:readonly string[]):PatternSnapshot=>{
    let bytes=0
    const files=known.map(path=>{
      const text=readSource(path);bytes+=Buffer.byteLength(text)
      if(bytes>4*1024*1024)throw Error('Canvas source graph exceeds size limit')
      return {path,text}
    })
    return {projectId:root,revision,files,dependencies:[]}
  }
  // The canonical graph path is for file validation, not native document
  // identity. An opened workspace may use a directory alias (e.g. macOS
  // /tmp); opening the realpath would create a second TextDocument.
  const openDocument=async(file:string)=>{
    const actual=regular(resolve(root,...file.split('/')),root)
    if(file===entryFile){
      if(document.isClosed||!vscode.workspace.textDocuments.includes(document)||regular(canonicalPath(document.uri),root)!==actual)throw Error('Canvas source document changed')
      return document
    }
    const uri=vscode.Uri.file(resolve(folderPath,...file.split('/')))
    if(canonicalPath(uri)!==actual||realpathSync(uri.fsPath)!==actual)throw Error('Canvas source document path changed')
    return vscode.workspace.openTextDocument(uri)
  }
  return {root,canonicalPath,entryFile,snapshot,snapshotKnown,openDocument,get tracked(){return tracked}}
}

function previewHtml(context:vscode.ExtensionContext,panel:vscode.WebviewPanel,display?:CanvasDisplayDefaults,previewInstance?:string):string {
  const root=vscode.Uri.joinPath(context.extensionUri,'dist','pattern-webview')
  const js=panel.webview.asWebviewUri(vscode.Uri.joinPath(root,'webview.js'))
  const css=panel.webview.asWebviewUri(vscode.Uri.joinPath(root,'webview.css'))
  const nonce=randomBytes(16).toString('hex')
  const displayAttribute=display?` ${canvasDisplayDefaultsDataAttribute}="${encodeCanvasDisplayDefaults(display)}"`:''
  const pairedDragCapture=pairedNativeDragCaptureEnabled(context)
  const pairedDragAttributes=pairedDragCapture?' data-paired-native-drag-capture="true"'+(process.env.NUINUICAD_VSCODE_PAIRED_DRAG_LEAN_CAPTURE==='1'?' data-paired-native-drag-lean="true"':''):''
  // New TS surface only. The opaque child srcdoc inherits this nonce and its
  // own stricter policy. Author code exists only in its bounded Blob Worker.
  return `<!doctype html><html${displayAttribute} data-preview-nonce="${nonce}"${previewInstance?' data-preview-instance="'+previewInstance+'"':''} data-preview-observation="${context.extensionMode===vscode.ExtensionMode.Test}" data-preview-paired-capture="${context.extensionMode===vscode.ExtensionMode.Test&&process.env.NUINUICAD_VSCODE_PAIRED_CAPTURE==='1'}"${pairedDragAttributes}><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}' blob: 'wasm-unsafe-eval'; worker-src blob:; frame-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="${css}"></head><body class="vscode-canvas-webview"><header><span role="status">Loading Canvas…</span></header><div role="alert"></div><div class="canvas-viewport" data-preview-viewport><canvas aria-label="Canvas" tabindex="0"></canvas><div data-display-root></div><div data-ribbon-root></div></div><script nonce="${nonce}" src="${js}"></script></body></html>`
}

type RibbonPresentation = {positions:VscodeCanvasRibbonPositions;presentation:VscodeWebviewPresentation;display:CanvasDisplayDefaults}
type RibbonHost = {get:()=>RibbonPresentation;commit:(ribbonId:string,x:number,y:number)=>Promise<void>}
export function createTypeScriptCanvasFeature(context:vscode.ExtensionContext,getGrid:()=>CanvasGridSettings=()=>DEFAULT_CANVAS_GRID_SETTINGS,ribbonHost?:RibbonHost,focus?:WebviewEditableFocusContext,busy?:()=>void,observePairedDragHost?:(request:PairedNativeDragHostRequestInput)=>void) {
  let runtime:Promise<{compiler:Compiler;wasm:number[];artifactId:string}>|undefined
  let sourceCompiler:Compiler|undefined
  // Coalesce ordinary Canvas recompilation during a burst of native Source
  // Steps. The editor still owns each edit. This marker is scheduling-only;
  // it never admits source identity, selection, a proposal, or geometry.
  const nativeStepProjection=new WeakMap<vscode.TextDocument,{version:number;start:number;end:number}>()
  const nativeSourceChangeQuiet=new WeakMap<vscode.TextDocument,{version:number;until:number}>()
  const nativeStepQuiet=new WeakMap<vscode.TextDocument,{version:number;start:number;end:number;until:number}>()
  const nativeNumericChange=(event:vscode.TextDocumentChangeEvent)=>{
    const prior=nativeStepProjection.get(event.document),change=event.contentChanges[0]
    return !!prior&&event.contentChanges.length===1&&event.document.version===prior.version+1&&!!change
      &&change.rangeOffset>=prior.start&&change.rangeOffset+change.rangeLength<=prior.end
      &&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(change.text)
      &&Number.isFinite(Number(change.text))
  }
  const nativeStepQuietFor=(event:vscode.TextDocumentChangeEvent)=>{
    const recorded=nativeSourceChangeQuiet.get(event.document)
    if(recorded?.version===event.document.version)return recorded.until
    if(nativeNumericChange(event))return Date.now()+160
    const marker=nativeStepQuiet.get(event.document)
    return marker&&event.document.version===marker.version+1&&event.contentChanges.length===1
      &&event.contentChanges[0]!.rangeOffset>=marker.start
      &&event.contentChanges[0]!.rangeOffset+event.contentChanges[0]!.rangeLength<=marker.end
      &&Date.now()<marker.until?marker.until:undefined
  }
  type NumericIndex={version:number;text:string;index:NumericSourceSyntaxIndex}
  type NumericGraph={doc:vscode.TextDocument;scope:NumericSourceScope;receipt:NumericSourceReceipt;index:NumericIndex;
    root:string;canonicalPath:(uri:vscode.Uri)=>string;paths:ReadonlySet<string>;files:readonly string[];
    buffers:ReadonlyMap<string,{doc:vscode.TextDocument;version:number}>}
  const sourceNumericCache=new WeakMap<vscode.TextDocument,NumericIndex>()
  const numericGraphs=new Map<vscode.TextDocument,NumericGraph>()
  const numericAttempts=new Map<vscode.TextDocument,{version:number;root?:string;canonicalPath?:(uri:vscode.Uri)=>string;paths?:ReadonlySet<string>}>()
  type StepGraph=Readonly<{root:string;canonicalPath:(uri:vscode.Uri)=>string;paths:ReadonlySet<string>}>
  type StepOwner=Readonly<{doc:vscode.TextDocument;index:NumericIndex;graph?:StepGraph}>
  const stepOwnedSources=new Map<string,StepOwner>()
  // Routing quarantine prevents a formerly CAD key from falling through to
  // stock while a changed graph is unresolved. It is never write authority.
  const stepRoutingSources=new Map<string,vscode.TextDocument>()
  // One issued Source action may advance custody across its exact actual
  // literal edit. This is separate from preview debounce scheduling.
  type StepWriteAdmission=Readonly<{index:NumericIndex;range:Readonly<{start:number;end:number}>;choice?:Extract<NumericSourceSelection,{kind:'choice'}>;expectedChoiceText?:string}>
  const stepWriteAdmissions=new WeakMap<vscode.TextDocument,StepWriteAdmission>()
  // Diagnostic/display custody only. Reuse the exact existing native
  // literal-revision proof; the quiet timer alone is not such a receipt.
  type ObservedStepEdit=Readonly<{kind:'numeric'|'choice';beforeVersion:number;version:number;beforeText:string;text:string;rangeOffset:number;rangeLength:number;replacement:string}>
  const observedStepEdits=new WeakMap<vscode.TextDocument,ObservedStepEdit>()
  let stepSources:string[]=[],numericGraphGeneration=0,numericCompileCount=0,numericNativeCount=0,numericBoundedCount=0,numericBoundaryCount=0,numericRefusedCount=0,numericBusyRejectedCount=0,entryProgramCount=0,numericPrimeTimer:ReturnType<typeof setTimeout>|undefined
  let numericPrimeDoc:vscode.TextDocument|undefined,numericPrimeVersion:number|undefined,numericPrimeDelay=0
  const numericIndex=(doc:vscode.TextDocument):NumericIndex|undefined=>{
    if(!sourceCompiler||doc.isClosed)return
    let cached=sourceNumericCache.get(doc)
    if(!cached||cached.version!==doc.version){
      const text=doc.getText()
      cached={version:doc.version,text,index:sourceCompiler.indexNumericSource(text)}
      sourceNumericCache.set(doc,cached)
    }
    return cached
  }
  const publishStepSources=()=>{
    for(const [uri,doc] of stepRoutingSources)if(doc.isClosed){stepRoutingSources.delete(uri);stepOwnedSources.delete(uri)}
    const next=vscode.workspace.isTrusted?[...stepRoutingSources.keys()].sort():[]
    if(next.length===stepSources.length&&next.every((uri,i)=>uri===stepSources[i]))return
    stepSources=next
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepSources',next)
  }
  const ownStepSource=(doc:vscode.TextDocument,graph?:StepGraph)=>{
    const index=numericIndex(doc)
    if(index&&!doc.isClosed&&vscode.workspace.isTrusted){
      const key=doc.uri.toString()
      const direct=sourceCompiler?.numericSourceImportsSdk(index.index)
      if(!direct&&!graph)return
      stepOwnedSources.set(key,{doc,index,...(!direct&&graph?{graph}:{})})
      stepRoutingSources.set(key,doc);publishStepSources()
    }
  }
  const stepSourceOwned=(doc:vscode.TextDocument)=>{
    const owned=stepOwnedSources.get(doc.uri.toString())
    return owned?.doc===doc&&owned.index.version===doc.version&&!doc.isClosed
  }
  // Both document observers may see the same native event. Consume the
  // exact write admission once, independent of listener registration order.
  // The cached positive belongs only to these exact document/version/bytes.
  const observedStepEdit=(event:vscode.TextDocumentChangeEvent):ObservedStepEdit|undefined=>{
    const doc=event.document
    return observeSourceStepOnce(doc,doc.version,event.contentChanges,event.reason!==undefined,stepWriteAdmissions,observedStepEdits,(admission,change)=>{
      const key=doc.uri.toString(),owned=stepOwnedSources.get(key)
      if(!owned||owned.doc!==doc||admission.index!==owned.index||!sourceCompiler||doc.version!==owned.index.version+1)return
      const index=owned.index,next=numericIndex(doc),range={start:change.rangeOffset,end:change.rangeOffset+change.rangeLength}
      if(!next)return
      if(admission.choice){
        const advanced=advanceChoiceGraph(event,admission,next)
        if(!advanced)return
        numericGraphs.set(doc,advanced);noteCommand('sourceChoice:advance')
      }else{
        const proof=sourceCompiler.observedNumericLiteralRevision(index.index,next.index,{range,oldText:index.text.slice(range.start,range.end),newText:change.text})
        if(!proof||proof.before.start!==admission.range.start||proof.before.end!==admission.range.end)return
      }
      stepOwnedSources.set(key,{...owned,index:next})
      return {kind:admission.choice?'choice':'numeric',beforeVersion:index.version,version:next.version,beforeText:index.text,text:next.text,
        rangeOffset:change.rangeOffset,rangeLength:change.rangeLength,replacement:change.text}
    })
  }
  const revokeStepSource=(uri:vscode.Uri,observed?:vscode.TextDocumentChangeEvent)=>{
    const key=uri.toString(),owned=stepOwnedSources.get(key)
    const exactStep=!!(observed&&observed.document.uri.toString()===key&&observedStepEdit(observed))
    if(owned){
      const {doc,index}=owned
      // Save/watcher of the same exact direct-import buffer need not revoke
      // syntax authority. It cannot keep dependency-derived authority.
      if(!exactStep&&(observed||doc.version!==index.version||doc.isClosed||owned.graph))stepOwnedSources.delete(key)
    }
    if(!exactStep)for(const [resource,owner] of stepOwnedSources)if(owner.graph&&
      (owner.graph.paths.has(resolve(uri.fsPath))||owner.graph.paths.has(owner.graph.canonicalPath(uri))))stepOwnedSources.delete(resource)
  }
  const numericGraphCurrent=(graph:NumericGraph):boolean=>{
    if(!vscode.workspace.isTrusted||graph.doc.isClosed||graph.index.version!==graph.doc.version)return false
    // Check the exact open-buffer identities even if their change event
    // and the workbench command have arrived in different order.
    for(const buffer of graph.buffers.values())if(buffer.doc.isClosed||buffer.doc.version!==buffer.version)return false
    for(const doc of vscode.workspace.textDocuments)if(doc.uri.scheme==='file'&&doc!==graph.doc&&graph.paths.has(graph.canonicalPath(doc.uri))){
      const captured=graph.buffers.get(graph.canonicalPath(doc.uri))
      if(captured?.doc!==doc||captured.version!==doc.version)return false
    }
    return true
  }
  const classifyNumericSelection=(doc:vscode.TextDocument,selection:{start:number;end:number}):NumericSourceSelection=>{
    if(!sourceCompiler||!isTypeScriptCanvasSource(doc)||doc.isClosed||!vscode.workspace.isTrusted||
      vscode.workspace.fs.isWritableFileSystem(doc.uri.scheme)===false)return {kind:'unavailable'}
    const cached=numericIndex(doc)
    if(!cached)return {kind:'unavailable'}
    const provisional=sourceCompiler.selectNumericSource(cached.index,cached.text,selection,{projectId:'',file:'',revision:String(doc.version),graphGeneration:0})
    if(provisional.kind!=='refused'&&provisional.kind!=='choiceRefused'&&provisional.kind!=='choicePending')return provisional
    const graph=numericGraphs.get(doc)
    if(!graph)return provisional
    if(!numericGraphCurrent(graph)){numericGraphs.delete(doc);return provisional}
    return sourceCompiler.selectNumericSource(cached.index,cached.text,selection,graph.scope,graph.receipt)
  }
  const authoredNumericSource=(editor:vscode.TextEditor):NumericSourceSelection=>editor.selections.length!==1?{kind:'unavailable'}:
    classifyNumericSelection(editor.document,{start:editor.document.offsetAt(editor.selection.start),end:editor.document.offsetAt(editor.selection.end)})
  // A stock command already issued to VS Code cannot be cancelled. Its
  // completion is only a busy guard, never license to dispatch more keys.
  // VS Code exposes no same-tab editorTextFocus query/event to extensions.
  let nativeFlight:Readonly<{editor:vscode.TextEditor;doc:vscode.TextDocument}>|undefined
  let nativeSourceHold:{release?:()=>void}|undefined
  const setHoldNativeSourceStep=(hold:boolean)=>{
    nativeSourceHold?.release?.()
    nativeSourceHold=hold&&context.extensionMode===vscode.ExtensionMode.Test?{}:undefined
  }
  const dispatchNativeSourceStep=async(editor:vscode.TextEditor,direction:1|-1,range:{start:number;end:number})=>{
    const doc=editor.document,index=numericIndex(doc)
    if(!index||!vscode.window.state.focused||activeEntryEditor()!==editor||nativeFlight)return
    const flight={editor,doc}
    nativeFlight=flight
    const admission={index,range}
    stepWriteAdmissions.set(doc,admission)
    nativeStepQuiet.set(doc,{version:index.version,start:range.start,end:range.end,until:Date.now()+160})
    numericNativeCount++;noteCommand('sourceNumeric:native')
    try{
      await executeNativeSourceValueStep(direction)
      const hold=nativeSourceHold
      if(hold&&nativeFlight===flight)await new Promise<void>(resolve=>{hold.release=resolve;noteCommand('sourceNumeric:completionHeld')})
    }catch{/* Stock edit failure never causes a replay or substitute. */}
    finally{
      if(stepWriteAdmissions.get(doc)===admission)stepWriteAdmissions.delete(doc)
      if(nativeFlight===flight)nativeFlight=undefined
    }
  }
  const prepareNumericGraphNow=(doc:vscode.TextDocument,version:number)=>{
    const cached=numericIndex(doc)
    if(!cached||cached.version!==version||doc.isClosed||activeEntryEditor()?.document!==doc||!vscode.workspace.isTrusted||!stepSourceOwned(doc)||numericGraphs.get(doc)?.index.version===version||numericAttempts.get(doc)?.version===version)return
    let reader:ReturnType<typeof canvasSourceReader>|undefined
    numericAttempts.set(doc,{version})
    try{
      const compiler=sourceCompiler
      if(!compiler)return
      reader=canvasSourceReader(doc,compiler);watchEntryRoot(reader.root)
      const snapshot=reader.snapshot(String(version))
      const scope={projectId:snapshot.projectId,file:reader.entryFile,revision:String(version),graphGeneration:++numericGraphGeneration}
      numericCompileCount++;noteCommand('sourceNumeric:compile')
      const receipt=compiler.inspectNumericSource(snapshot,reader.entryFile,scope.graphGeneration)
      if(!receipt||doc.version!==version||!vscode.workspace.isTrusted||doc.isClosed)return
      const buffers=new Map<string,{doc:vscode.TextDocument;version:number}>()
      for(const buffer of vscode.workspace.textDocuments)if(buffer.uri.scheme==='file'&&buffer!==doc&&reader.tracked.has(reader.canonicalPath(buffer.uri)))
        buffers.set(reader.canonicalPath(buffer.uri),{doc:buffer,version:buffer.version})
      numericGraphs.set(doc,{doc,scope,receipt,index:cached,root:reader.root,canonicalPath:reader.canonicalPath,paths:reader.tracked,files:snapshot.files.map(file=>file.path),buffers})
      numericAttempts.delete(doc)
      refreshStepContext()
    }catch{/* unresolved source graph cannot grant bounded or native fallback */}
    finally{if(!numericGraphs.has(doc)&&reader)numericAttempts.set(doc,{version,root:reader.root,canonicalPath:reader.canonicalPath,paths:reader.tracked})}
  }
  const primeNumericGraph=(doc:vscode.TextDocument,delay=0)=>{
    if(!sourceCompiler||!stepSourceOwned(doc)||!vscode.workspace.isTrusted||doc.isClosed)return
    const cached=numericIndex(doc),prior=numericGraphs.get(doc)
    if(!cached||!sourceCompiler.numericSourceNeedsReceipt(cached.index)||prior&&prior.index.version===doc.version||numericAttempts.get(doc)?.version===doc.version)return
    if(numericPrimeDoc===doc&&numericPrimeVersion===doc.version&&numericPrimeDelay<=delay)return
    clearTimeout(numericPrimeTimer);numericPrimeDoc=doc;numericPrimeVersion=doc.version;numericPrimeDelay=delay
    const version=doc.version
    numericPrimeTimer=setTimeout(()=>{
      numericPrimeDoc=undefined;numericPrimeVersion=undefined
      prepareNumericGraphNow(doc,version)
    },delay)
  }
  const advanceChoiceGraph=(event:vscode.TextDocumentChangeEvent,admission:StepWriteAdmission,next:NumericIndex)=>{
    if(event.contentChanges.length!==1||!sourceCompiler)return
    const doc=event.document,graph=numericGraphs.get(doc)
    if(!graph||!admission.choice||admission.index!==graph.index||doc.version!==graph.index.version+1)return
    const change=event.contentChanges[0]!,scope={...graph.scope,revision:String(doc.version)}
    if(change.text!==admission.expectedChoiceText)return
    const range={start:change.rangeOffset,end:change.rangeOffset+change.rangeLength}
    const receipt=next&&sourceCompiler.advanceFiniteSourceReceipt(graph.receipt,graph.index.index,next.index,graph.scope,scope,{range,oldText:graph.index.text.slice(range.start,range.end),newText:change.text},admission.choice)
    return receipt&&next?{...graph,scope,receipt,index:next}:undefined
  }
  const invalidateNumericGraph=(uri:vscode.Uri,observed?:vscode.TextDocumentChangeEvent,advancedChoice?:ObservedStepEdit)=>{
    for(const [doc,attempt] of numericAttempts)if(doc.uri.toString()===uri.toString()||attempt.paths?.has(resolve(uri.fsPath))||attempt.canonicalPath&&attempt.paths?.has(attempt.canonicalPath(uri)))numericAttempts.delete(doc)
    for(const [doc,graph] of numericGraphs){
      const same=doc.uri.toString()===uri.toString()
      if(!same&&!graph.paths.has(resolve(uri.fsPath))&&!graph.paths.has(graph.canonicalPath(uri)))continue
      if(same&&observed?.document===doc&&advancedChoice?.kind==='choice'&&graph.index.version===advancedChoice.version&&graph.index.text===advancedChoice.text)continue
      if(same&&observed?.document===doc&&sourceCompiler&&observed.contentChanges.length===1&&doc.version===graph.index.version+1){
        const change=observed.contentChanges[0]!,range={start:change.rangeOffset,end:change.rangeOffset+change.rangeLength}
        const old=graph.index,next=numericIndex(doc),scope={...graph.scope,revision:String(doc.version)}
        const receipt=next&&sourceCompiler.advanceNumericSourceReceipt(graph.receipt,old.index,next.index,graph.scope,scope,{
          range,oldText:old.text.slice(range.start,range.end),newText:change.text})
        if(receipt&&next){numericGraphs.set(doc,{...graph,scope,receipt,index:next});noteCommand('sourceNumeric:advance');continue}
      }
      numericGraphs.delete(doc);noteCommand('sourceNumeric:invalidate')
    }
  }
  const viewType='nuinuiCAD.tsCanvas'
  const nativeHistory=createTypeScriptCanvasNativeHistory(context,viewType)
  const foreignHistory=!!nativeHistory
  type RootDiscoveryReceipt=Readonly<{generation:number;version:number;data:CanvasSourceDiscovery}>
  type VisualIntent={kind:'pick'|'reveal';editor:vscode.TextEditor;current:()=>boolean;retire:()=>void;track:(reader:ReturnType<typeof canvasSourceReader>)=>void}
  type PreviewSession={
    rootDocument:vscode.TextDocument
    containsDocument:(doc:vscode.TextDocument)=>boolean
    resumeVisual:(intent:VisualIntent,expectedFingerprint?:string)=>void
    nativeEditPending:()=>boolean
    retireForReplacement?:()=>void
    revealNativeDestination?:(editor:vscode.TextEditor)=>boolean
    pairedDragStatus?:()=>PairedNativeDragHostInteractionStatus
    testNativeHistoryFrame?:()=>{render:Extract<PreviewViewMessage,{type:'rendered'}>;scope:NumericCanvasScope}|undefined
    discoveryFor:(document:vscode.TextDocument,source:PatternSnapshot,file:string)=>RootDiscoveryReceipt|undefined
    live:()=>boolean
    command:(commandId:PreviewCanvasCommand)=>void
    canClearSelection:()=>boolean
    canConvertPoints:()=>boolean
    canStep:(editor:vscode.TextEditor)=>boolean
    canSelectInstance:()=>boolean
    canSelectBelongingRange:()=>boolean
    canCreatePoint:()=>boolean;creatingPoint:()=>boolean;createPoint:()=>void;pointConversionOffer:(editor:vscode.TextEditor)=>PointConversionOffer|undefined;convertPoint:(editor:vscode.TextEditor|undefined,to:PointOperation)=>void
    grid:(settings:CanvasGridSettings)=>void
    ribbon:()=>void
    dispose:()=>void;active:()=>boolean;canReveal:(doc:vscode.TextDocument)=>boolean;reveal:(editor:vscode.TextEditor)=>void;inspect:(editor:vscode.TextEditor)=>void;definition:()=>void;pick:(editor:vscode.TextEditor)=>void;copy:()=>void;step:(editor:vscode.TextEditor,direction:1|-1)=>void}
  const sessions=new Map<string,PreviewSession>()
  let cancelActivePaintSourceIntent:(()=>void)|undefined
  let testFailPaintRefresh:false|'compiler'|'worker'=false
  const cancelPaintSourceIntent=()=>cancelActivePaintSourceIntent?.()
  const activeCanvas=()=>{
    const current=[...sessions.values()].filter(session=>session.active())
    if(current.length!==1||!current[0]!.live())return undefined
    const tab=vscode.window.tabGroups.activeTabGroup.activeTab?.input
    return (nativeHistory?.owns(tab,current[0]!.rootDocument)||tab instanceof vscode.TabInputWebview&&(tab.viewType===viewType||tab.viewType==='mainThreadWebview-'+viewType))
      ?current[0]:undefined
  }
  const broadcastGrid=(settings:CanvasGridSettings)=>{
    for(const session of sessions.values())session.grid(settings)
  }
  const broadcastRibbon=()=>{for(const session of sessions.values())session.ribbon()}
  let editorListener:vscode.Disposable|undefined
  let sourceAuthoringPositions:VscodeSourceAuthoringPositionFeature|undefined
  const matching=(doc:vscode.TextDocument)=>[...sessions.values()].filter(session=>session.canReveal(doc))
  const knownVisualOwners=(doc:vscode.TextDocument)=>[...sessions.values()].filter(session=>session.containsDocument(doc))
  let pendingVisualIntent:VisualIntent|undefined
  const cancelVisualIntent=()=>pendingVisualIntent?.retire()
  const captureVisualIntent=(editor:vscode.TextEditor,kind:VisualIntent['kind']):VisualIntent|undefined=>{
    cancelVisualIntent()
    const doc=editor.document,version=doc.version,selection=editor.selection
    const tabs=vscode.window.tabGroups,group=tabs.activeTabGroup,tab=group.activeTab
    const listeners:vscode.Disposable[]=[]
    let cancelled=false
    const current=()=>!cancelled&&pendingVisualIntent===intent&&vscode.workspace.isTrusted&&vscode.window.state.focused
      &&activeEntryEditor()===editor&&tabs.activeTabGroup===group&&group.activeTab===tab
      &&!doc.isClosed&&doc.version===version&&editor.selections.length===1&&editor.selection.isEqual(selection)
    const retire=()=>{
      if(cancelled)return
      cancelled=true
      if(pendingVisualIntent===intent)pendingVisualIntent=undefined
      for(const listener of listeners)listener.dispose()
    }
    let graphTracked=false
    const track=(reader:ReturnType<typeof canvasSourceReader>)=>{
      if(graphTracked||!current())return
      graphTracked=true
      const paths=new Set(reader.tracked)
      const relevant=(uri:vscode.Uri)=>uri.scheme==='file'&&paths.has(reader.canonicalPath(uri))
      const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(reader.root),'**/*.{ts,mts,js,mjs}'))
      listeners.push(watcher,watcher.onDidChange(uri=>{if(relevant(uri))retire()}),watcher.onDidCreate(uri=>{if(relevant(uri))retire()}),
        watcher.onDidDelete(uri=>{if(relevant(uri))retire()}),
        vscode.workspace.onDidChangeTextDocument(event=>{if(event.contentChanges.length&&relevant(event.document.uri))retire()}),
        vscode.workspace.onDidCloseTextDocument(closed=>{if(relevant(closed.uri))retire()}))
    }
    const intent:VisualIntent={kind,editor,current,retire,track}
    pendingVisualIntent=intent
    if(!current()){retire();return}
    const observe=()=>{if(!current())retire()}
    listeners.push(tabs.onDidChangeTabs(observe),tabs.onDidChangeTabGroups(observe),
      vscode.window.onDidChangeActiveTextEditor(observe),vscode.window.onDidChangeWindowState(observe),
      vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor)observe()}),
      vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length)retire()}),
      vscode.workspace.onDidCloseTextDocument(closed=>{if(closed===doc)retire()}))
    return intent
  }

  // VS Code resolves the key before it notifies the extension of an
  // editor focus change. Project the eligible files while Canvas has
  // focus. The workbench matches its current resource synchronously.
  let pickSources:string[]=[]
  let visualSources:string[]=[]
  let visualContextAvailable=false
  const refreshVisualSources=()=>{
    const next=vscode.workspace.isTrusted?vscode.workspace.textDocuments.filter(doc=>{
      if(doc.isClosed||!isTypeScriptCanvasSource(doc))return false
      const visible=matching(doc),known=knownVisualOwners(doc)
      if(visible.length)return visible.length===1
      const own=entrySources.includes(doc.uri.toString())
      return known.length===0?own:known.length===1&&(!own||known[0]!.rootDocument===doc)
    }).map(doc=>doc.uri.toString()).sort():[]
    if(next.length!==visualSources.length||next.some((uri,i)=>uri!==visualSources[i])){
      visualSources=next
      void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasVisualSources',next)
    }
    const available=!!vscode.window.activeTextEditor&&next.includes(vscode.window.activeTextEditor.document.uri.toString())
    if(available!==visualContextAvailable){
      visualContextAvailable=available
      void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasVisualAvailable',available)
    }
  }
  let publishingPickSources:Thenable<unknown>|undefined
  const refreshPickSources=()=>{
    refreshVisualSources()
    const next=sessions.size&&vscode.workspace.isTrusted?vscode.workspace.textDocuments
      .filter(doc=>!doc.isClosed&&isTypeScriptCanvasSource(doc)&&matching(doc).length===1)
      .map(doc=>doc.uri.toString()):[]
    if(next.length===pickSources.length&&next.every((uri,i)=>uri===pickSources[i]))return
    pickSources=next
    publishingPickSources=vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasPickSources',next)
    publishStepSources()
  }
  let revealContextAvailable=false,stepContextAvailable:boolean|undefined,nativeStepContextAvailable:boolean|undefined
  let nativeStepSource:string|undefined
  let clearSelectionContextAvailable:boolean|undefined
  let instanceSelectionContextAvailable:boolean|undefined
  let rangeSelectionContextAvailable:boolean|undefined
  let creationContextAvailable:boolean|undefined,creationContextActive:boolean|undefined,conversionContextAvailable:boolean|undefined
  const refreshStepContext=()=>{
    const editor=vscode.window.activeTextEditor
    const candidates=editor&&vscode.workspace.isTrusted&&isTypeScriptCanvasSource(editor.document)?matching(editor.document):[]
    const owned=!!editor&&stepSourceOwned(editor.document)
    const numeric=editor&&owned?authoredNumericSource(editor):{kind:'unavailable' as const}
    const native=numeric.kind==='ordinary',bounded=numeric.kind==='bounded',choice=numeric.kind==='choice'
    const resource=native&&editor?editor.document.uri.toString():undefined
    if(resource!==nativeStepSource)nativeStepSource=resource
    if(editor&&(native||bounded))nativeStepProjection.set(editor.document,{version:editor.document.version,...numeric.range})
    else if(editor)nativeStepProjection.delete(editor.document)
    if(nativeStepContextAvailable!==native){nativeStepContextAvailable=native;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepNative',native)}
    const canStep=!!editor&&(native||bounded||choice||numeric.kind==='unavailable'&&candidates.length===1&&candidates[0]!.canStep(editor))
    if(editor&&owned){
      // A continued finite proof covers only the exact preceding token.
      // Other selections receive a fresh checked graph, not stale decisions.
      const graph=numericGraphs.get(editor.document)
      if(!nativeFlight&&((graph?.receipt.choiceContinuation&&(numeric.kind==='choiceRefused'||numeric.kind==='refused'))||(graph?.receipt.choicesStale&&numeric.kind==='choiceRefused')))numericGraphs.delete(editor.document)
      primeNumericGraph(editor.document,numeric.kind==='ordinary'?300:0)
    }
    if(stepContextAvailable!==canStep){stepContextAvailable=canStep;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepTarget',canStep)}
  }
  let projectedPending=false
  const refreshPending=()=>{
    const pending=activeCanvas()?.nativeEditPending()??false
    if(projectedPending===pending)return
    projectedPending=pending
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasNativeEditPending',pending)
  }
  let busyCount=0,writeSequence=0
  const reportBusy=(route:'capture'|'binding')=>{
    if(!activeCanvas()?.nativeEditPending())return false
    noteCommand('nativeBusy:'+route)
    if(context.extensionMode!==undefined&&context.extensionMode===vscode.ExtensionMode.Test)busyCount++
    busy?.()
    return true
  }
  let barrier:{owner:PreviewSession;claimed:boolean;release?:(reject:boolean)=>void}|undefined
  let heldResult:{session:number;id:number;operation:string;before:number;after:number;result:boolean}|undefined
  const setHoldNativeResult=(hold:boolean,reject=false)=>{
    barrier?.release?.(context.extensionMode===vscode.ExtensionMode.Test&&reject===true)
    heldResult=undefined
    const owner=hold&&context.extensionMode===vscode.ExtensionMode.Test?activeCanvas():undefined
    barrier=owner?{owner,claimed:false}:undefined
  }
  const refreshContext=()=>{
    refreshPending()
    const active=activeCanvas(),canCreate=active?.canCreatePoint()??false,creating=active?.creatingPoint()??false
    if(creationContextAvailable!==canCreate){creationContextAvailable=canCreate;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCoordinatePointCreationAvailable',canCreate)}
    if(creationContextActive!==creating){creationContextActive=creating;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCoordinatePointCreationActive',creating)}
    const editor=vscode.window.activeTextEditor
    refreshVisualSources()
    const available=!!editor&&vscode.workspace.isTrusted&&isTypeScriptCanvasSource(editor.document)&&matching(editor.document).length===1
    revealContextAvailable=available
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasRevealAvailable',available)
    refreshStepContext()
    const canConvert=active?.canConvertPoints()??false
    if(conversionContextAvailable!==canConvert){conversionContextAvailable=canConvert;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasHasPointConversionTarget',canConvert)}
    const canClear=activeCanvas()?.canClearSelection()??false
    if(clearSelectionContextAvailable!==canClear){clearSelectionContextAvailable=canClear;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasHasSelection',canClear)}
    const canInstance=activeCanvas()?.canSelectInstance()??false
    const canRange=activeCanvas()?.canSelectBelongingRange()??false
    if(instanceSelectionContextAvailable!==canInstance){instanceSelectionContextAvailable=canInstance;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCanSelectInstance',canInstance)}
    if(rangeSelectionContextAvailable!==canRange){rangeSelectionContextAvailable=canRange;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCanSelectBelongingRange',canRange)}
  }
  const createPoint=()=>{
    cancelVisualIntent()
    const active=activeCanvas()
    if(!active)return false
    active.createPoint();return true
  }
  const pointConversionOffer=(editor:vscode.TextEditor)=>{
    if(!isTypeScriptCanvasSource(editor.document)||editor.selections.length!==1||!vscode.workspace.isTrusted)return undefined
    const candidates=matching(editor.document)
    return candidates.length===1?candidates[0]!.pointConversionOffer(editor):undefined
  }
  const convertPoint=(to:PointOperation)=>{
    cancelVisualIntent()
    const canvas=activeCanvas()
    if(canvas&&to!=='point'){canvas.convertPoint(undefined,to);return true}
    const editor=vscode.window.activeTextEditor
    if(!editor||!isTypeScriptCanvasSource(editor.document))return false
    const candidates=matching(editor.document)
    if(candidates.length!==1){void vscode.window.showInformationMessage('Open one current Canvas preview before converting a point.');return true}
    candidates[0]!.convertPoint(editor,to);return true
  }
  const visualTarget=async(editor:vscode.TextEditor,kind:VisualIntent['kind'])=>{
    cancelVisualIntent()
    const doc=editor.document
    if(activeEntryEditor()!==editor||editor.selections.length!==1||!vscode.window.state.focused||
      kind==='pick'&&vscode.workspace.fs.isWritableFileSystem(doc.uri.scheme)===false)return
    const visible=matching(doc)
    if(nativeHistory&&kind==='pick'){
      const own=sessions.get(doc.uri.toString())
      // Pick writes the actual Source document. A visible importer cannot
      // outrank its explicitly opened own Canvas, even for retained drafts.
      if(own?.rootDocument===doc){
        if(own.canReveal(doc))own.pick(editor)
        else if(!visible.length){
          // Ordinary hidden own-preview Pick still uses the existing exact
          // cold visual intent rather than forcing a second user invocation.
          if(nativeCanvasWritePermissionIsCurrent(doc)){
            const intent=captureVisualIntent(editor,kind)
            if(intent)own.resumeVisual(intent)
          }
        }else if(own.revealNativeDestination?.(editor))void vscode.window.showInformationMessage(vscode.env.language.startsWith('ja')?'編集先の Canvas で参照を選び直してください。':'Pick again in the destination Canvas.')
        else void vscode.window.showInformationMessage(vscode.env.language.startsWith('ja')?'編集先の Canvas が現在利用できません。':'The destination Canvas is not currently available.')
        return
      }
    }
    const report=()=>void vscode.window.showInformationMessage(vscode.env.language.toLowerCase().startsWith('ja')
      ?'対象の Canvas プレビューを一意に確認できません。'
      :'No unique current Canvas preview for this Source.')
    if(visible.length>1){report();return}
    // Preserve the existing live path, including the exact verified draft.
    if(visible.length===1){visible[0]![kind](editor);return}
    if(kind==='pick'&&!nativeCanvasWritePermissionIsCurrent(doc))return
    const intent=captureVisualIntent(editor,kind)
    if(!intent)return
    try{
      const owners=knownVisualOwners(doc)
      if(owners.length>1){intent.retire();report();return}
      if(owners.length===1){
        const owner=owners[0]!
        // A hidden importer and an own entry are not interchangeable.
        // Never silently select the hidden caller in that ambiguous case.
        if(owner.rootDocument!==doc){
          const {compiler}=await getRuntime()
          if(!intent.current()){intent.retire();return}
          const reader=canvasSourceReader(doc,compiler)
          if(compiler.inspectCanvasEntries(reader.snapshot('visual-owner'),reader.entryFile).length||knownVisualOwners(doc).length!==1||knownVisualOwners(doc)[0]!==owner){
            intent.retire();report();return
          }
        }
        if(intent.current())owner.resumeVisual(intent)
        else intent.retire()
        return
      }
      // The existing explicit Open owner discovers the exact own entry.
      // No backwards project scan or unverified historical draft is invented.
      await open(doc,intent)
    }catch{if(intent.current())report();intent.retire()}
  }
  const reveal=(editor:vscode.TextEditor)=>visualTarget(editor,'reveal')
  const inspect=(editor:vscode.TextEditor)=>{
    cancelVisualIntent()
    const candidates=matching(editor.document)
    if(candidates.length!==1){void vscode.window.showInformationMessage('Select one current Canvas preview before evaluating a source value.');return}
    candidates[0]!.inspect(editor)
  }
  const pick=(editor:vscode.TextEditor)=>visualTarget(editor,'pick')
  const stepGeometry=(editor:vscode.TextEditor,direction:1|-1)=>{
    const candidates=matching(editor.document)
    if(candidates.length!==1){void vscode.window.showInformationMessage('Open one current Canvas preview before stepping a value.');return}
    candidates[0]!.step(editor,direction)
  }
  const step=async(editor:vscode.TextEditor,direction:1|-1)=>{
    cancelVisualIntent()
    // The private CAD chord, Palette and context menu share this exact
    // invocation. No delayed discovery can dispatch stock to a new caret.
    if(!vscode.window.state.focused||activeEntryEditor()!==editor||editor.selections.length!==1||!stepSourceOwned(editor.document)||
      vscode.workspace.fs.isWritableFileSystem(editor.document.uri.scheme)===false)return
    const doc=editor.document,version=doc.version,selection=editor.selection
    if(nativeFlight){numericBusyRejectedCount++;noteCommand('sourceNumeric:busyRejected');return}
    let numeric=authoredNumericSource(editor)
    const previous=numericGraphs.get(doc)
    const needsRecheck=!!(previous?.receipt.choiceContinuation&&(numeric.kind==='choiceRefused'||numeric.kind==='refused')||previous?.receipt.choicesStale&&numeric.kind==='choiceRefused')
    if(needsRecheck){numericGraphs.delete(doc);numeric=authoredNumericSource(editor)}
    if(numeric.kind==='choicePending'||needsRecheck&&numeric.kind==='refused'){
      prepareNumericGraphNow(doc,version)
      if(doc.version!==version||activeEntryEditor()!==editor||!editor.selection.isEqual(selection))return
      numeric=authoredNumericSource(editor)
    }
    if(numeric.kind==='ordinary'){
      await dispatchNativeSourceStep(editor,direction,numeric.range)
      return
    }
    if(numeric.kind==='choiceRefused'||numeric.kind==='choicePending'){primeNumericGraph(doc);return}
    if(numeric.kind==='choice'){
      const graph=numericGraphs.get(doc),compiler=sourceCompiler,index=numericIndex(doc)
      if(!graph||!compiler||!index||!numericGraphCurrent(graph)||!nativeCanvasWritePermissionIsCurrent(doc))return
      const {literal,values,range}=numeric,at=values.indexOf(literal.value)
      if(at<0||values.length<2)return
      const value=values[(at+direction+values.length)%values.length]!
      const next=literal.quote?literal.quote+String(value)+literal.quote:String(value)
      if(next===literal.text)return
      try{
        const reader=canvasSourceReader(doc,compiler),snapshot=reader.snapshotKnown(String(version),graph.files)
        if(!compiler.finiteSourceGraphCurrent(graph.receipt,compiler.inspectPatternIdentity(snapshot,{file:reader.entryFile,exportName:''}),graph.scope)){numericGraphs.delete(doc);primeNumericGraph(doc);return}
      }catch{numericGraphs.delete(doc);primeNumericGraph(doc);return}
      if(!vscode.window.state.focused||activeEntryEditor()!==editor||doc.version!==version||!editor.selection.isEqual(selection)||
        doc.getText().slice(range.start,range.end)!==literal.text||!nativeCanvasWritePermissionIsCurrent(doc))return
      const edit=new vscode.Range(doc.positionAt(range.start),doc.positionAt(range.end)),admission={index,range,choice:numeric,expectedChoiceText:next}
      const flight={editor,doc};nativeFlight=flight;stepWriteAdmissions.set(doc,admission)
      nativeStepQuiet.set(doc,{version,start:range.start,end:range.end,until:Date.now()+160})
      noteCommand('sourceChoice:edit')
      const anchor=doc.offsetAt(selection.anchor),active=doc.offsetAt(selection.active)
      try{
        const applied=await editor.edit(builder=>builder.replace(edit,next),{undoStopBefore:true,undoStopAfter:true})
        const end=range.start+next.length,current=editor.selection
        // Keep the same selected token in repeated native Steps. Never
        // restore an old caret after another document or target has won.
        if(applied&&doc.version===version+1&&activeEntryEditor()===editor&&editor.selections.length===1&&
          doc.getText().slice(range.start,end)===next&&anchor!==active&&
          doc.offsetAt(current.start)>=range.start&&doc.offsetAt(current.end)<=end){
          const inner=!!literal.quote&&Math.min(anchor,active)===range.start+1&&Math.max(anchor,active)===range.end-1
          const first=doc.positionAt(range.start+(inner?1:0)),last=doc.positionAt(end-(inner?1:0))
          editor.selection=anchor>active?new vscode.Selection(last,first):new vscode.Selection(first,last)
        }
      }
      finally{if(stepWriteAdmissions.get(doc)===admission)stepWriteAdmissions.delete(doc);if(nativeFlight===flight)nativeFlight=undefined;refreshStepContext()}
      return
    }
    if(numeric.kind==='refused'){primeNumericGraph(doc);numericRefusedCount++;noteCommand('sourceNumeric:refused');return}
    if(numeric.kind==='bounded'){
      const {metadata,range}=numeric
      const next=steppedNumberWithinBounds(metadata.value.text,metadata.step,direction,metadata.min,metadata.max)
      if(next===null||next===metadata.value.text){numericBoundaryCount++;noteCommand('sourceNumeric:boundary');return}
      if(!vscode.window.state.focused||activeEntryEditor()!==editor||doc.version!==version||!editor.selection.isEqual(selection)||
        doc.getText().slice(range.start,range.end)!==metadata.value.text||!nativeCanvasWritePermissionIsCurrent(doc))return
      nativeStepQuiet.set(doc,{version,start:range.start,end:range.end,until:Date.now()+160})
      const edit=new vscode.Range(doc.positionAt(range.start),doc.positionAt(range.end))
      const index=numericIndex(doc)
      if(!index)return
      const admission={index,range}
      stepWriteAdmissions.set(doc,admission)
      numericBoundedCount++;noteCommand('sourceNumeric:bounded')
      try{await editor.edit(builder=>builder.replace(edit,next),{undoStopBefore:true,undoStopAfter:true})}
      finally{if(stepWriteAdmissions.get(doc)===admission)stepWriteAdmissions.delete(doc)}
      return
    }
    stepGeometry(editor,direction)
  }
  const definition=()=>{
    const current=[...sessions.values()].filter(session=>session.active())
    if(current.length!==1)return false
    current[0]!.definition();return true
  }
  const copy=()=>{
    const current=[...sessions.values()].filter(session=>session.active())
    if(current.length!==1)return false
    current[0]!.copy();return true
  }
  // Return authoring is available even without a Canvas panel. The source
  // graph is read through the same confined snapshot policy; no Worker runs.
  const returnSpans=new WeakMap<vscode.TextDocument,{version:number;spans:ReturnType<Compiler['sourceRosterContextSpans']>}>()
  let returnContextGeneration=0,returnDocumentListener:vscode.Disposable|undefined,namedObjectAvailable=false,namedMemberEditAvailable=false
  const rosterEditorAvailable=(editor:vscode.TextEditor|undefined):editor is vscode.TextEditor=>
    !!editor&&isTypeScriptCanvasSource(editor.document)&&editor.selections.length>=1&&editor.selections.length<=64
    &&vscode.workspace.isTrusted&&vscode.workspace.fs.isWritableFileSystem(editor.document.uri.scheme)!==false
  const returnEditorAvailable=(editor:vscode.TextEditor|undefined):editor is vscode.TextEditor=>rosterEditorAvailable(editor)&&editor.selections.length===1
  const rosterSelections=(editor:vscode.TextEditor)=>editor.selections.map(selection=>{
    const anchor=editor.document.offsetAt(selection.anchor),active=editor.document.offsetAt(selection.active)
    return {start:Math.min(anchor,active),end:Math.max(anchor,active)}
  })
  const getRuntime=()=>runtime??=loadRuntime(context).then(loaded=>{sourceCompiler=loaded.compiler;return loaded}).catch(error=>{runtime=undefined;sourceCompiler=undefined;throw error})
  let entryContextGeneration=0,entryContextTimer:ReturnType<typeof setTimeout>|undefined
  // The workbench matches the focused resource before extension-host focus
  // notifications arrive. Keep the *already inspected* open entries by
  // resource, not by the last active editor. This is availability only;
  // Open still reads and verifies the current confined source graph.
  type EntryReceipt={doc:vscode.TextDocument;version:number;available:boolean;
    root:string;canonicalPath:(uri:vscode.Uri)=>string;paths:ReadonlySet<string>;named?:Readonly<{members:SequentialMemberDiscovery;sourceFingerprint:string;files:readonly string[]}>}
  const entryReceipts=new Map<string,EntryReceipt>()
  const entryWatchers=new Map<string,vscode.Disposable>()
  let entrySources:string[]=[]
  let entryDocumentListeners:vscode.Disposable[]=[]
  const disposeEntryDocumentListeners=()=>{for(const listener of entryDocumentListeners)listener.dispose();entryDocumentListeners=[]}
  const disposeEntryWatcher=()=>{for(const watcher of entryWatchers.values())watcher.dispose();entryWatchers.clear()}
  const publishEntrySources=()=>{
    const next=vscode.workspace.isTrusted?[...entryReceipts.values()]
      .filter(receipt=>receipt.available&&!receipt.doc.isClosed&&receipt.doc.version===receipt.version)
      .map(receipt=>receipt.doc.uri.toString()).sort():[]
    if(next.length===entrySources.length&&next.every((uri,i)=>uri===entrySources[i]))return
    entrySources=next
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasEntrySources',next)
    refreshVisualSources()
  }
  const pruneEntryWatchers=()=>{
    const roots=new Set([...entryReceipts.values(),...numericGraphs.values(),...numericAttempts.values(),...[...stepOwnedSources.values()].flatMap(owner=>owner.graph?[owner.graph]:[])].map(receipt=>receipt.root).filter((root):root is string=>!!root))
    for(const [root,watcher] of entryWatchers)if(!roots.has(root)){watcher.dispose();entryWatchers.delete(root)}
  }
  const watchEntryRoot=(root:string)=>{
    if(entryWatchers.has(root))return
    const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root),'**/*.{ts,mts,js,mjs}'))
    const changed=(uri:vscode.Uri)=>invalidateEntryReceipts(uri)
    const listeners=[watcher.onDidChange(changed),watcher.onDidCreate(changed),watcher.onDidDelete(changed)]
    entryWatchers.set(root,{dispose:()=>{for(const listener of listeners)listener.dispose();watcher.dispose()}})
  }
  const invalidateEntryReceipts=(uri:vscode.Uri,quiet=false,observed?:vscode.TextDocumentChangeEvent)=>{
    if(uri.scheme!=='file'||!/\.(?:ts|mts|js|mjs)$/u.test(uri.fsPath))return
    const observedEdit=observed&&observedStepEdit(observed)
    revokeStepSource(uri,observed)
    invalidateNumericGraph(uri,observed,observedEdit)
    const activeDoc=vscode.window.activeTextEditor?.document
    const active=activeDoc&&isTypeScriptCanvasSource(activeDoc)?activeDoc.uri.toString():undefined
    let refresh=uri.toString()===active
    for(const [resource,receipt] of entryReceipts)if(resource===uri.toString()||
      (receipt.paths.has(resolve(uri.fsPath))||receipt.paths.has(receipt.canonicalPath(uri)))){
      entryReceipts.delete(resource)
      namedSource.invalidate(receipt.doc.uri)
      if(resource===active)refresh=true
      // The dependency graph has changed; an unchanged document version
      // is not evidence that its old marker proof is still current.
      for(const editor of vscode.window.visibleTextEditors)if(editor.document===receipt.doc)markers.publish(editor,[])
    }
    publishEntrySources()
    pruneEntryWatchers()
    if(refresh){
      // Exact resource receipts are revoked immediately; only discovery is
      // deferred while native numeric edits arrive in a burst.
      if(quiet&&uri.toString()===active){
        entryContextGeneration++;clearTimeout(entryContextTimer)
        publishEntryContext(active,false,false)
        entryContextTimer=setTimeout(refreshEntryContext,650)
      }else refreshEntryContext()
    }else if(!entryReceipts.size&&!numericGraphs.size&&!numericAttempts.size&&!stepRoutingSources.size&&!activeEntryEditor())disposeEntryDocumentListeners()
  }
  const listenForEntryChanges=()=>{
    if(entryDocumentListeners.length)return
    entryDocumentListeners=[
      vscode.workspace.onDidChangeTextDocument(event=>{if(event.contentChanges.length)invalidateEntryReceipts(event.document.uri,nativeStepQuietFor(event)!==undefined,event)}),
      vscode.workspace.onDidSaveTextDocument(doc=>invalidateEntryReceipts(doc.uri)),
      vscode.workspace.onDidCloseTextDocument(doc=>{stepOwnedSources.delete(doc.uri.toString());stepRoutingSources.delete(doc.uri.toString());publishStepSources();invalidateEntryReceipts(doc.uri)}),
    ]
  }
  let entryProjection={source:'',available:false,settled:false}
  const namedWaiters=new Set<()=>void>()
  let namedDisposed=false
  const commandEvents:string[]=[]
  let sharedDiscoveryCount=0,independentDiscoveryCount=0
  let lastSharedDiscovery:{generation:number;version:number}|undefined
  const noteCommand=(phase:string)=>{
    // The test-only witness never participates in normal command admission.
    // Minimal host mocks have no extension mode; do not consult the VS Code
    // enum in that case or accidentally make observation a prerequisite.
    if(context.extensionMode!==undefined&&context.extensionMode===vscode.ExtensionMode.Test){commandEvents.push(phase);if(commandEvents.length>32)commandEvents.shift()}
  }
  const publishEntryContext=(source:string,available:boolean,settled:boolean)=>{
    entryProjection={source,available,settled}
    for(const check of namedWaiters)check()
    void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasEntryAvailable',available)
    refreshStepContext()
  }
  const activeEntryEditor=():vscode.TextEditor|undefined=>{
    const editor=vscode.window.activeTextEditor
    if(!editor||!isTypeScriptCanvasSource(editor.document)||!vscode.workspace.isTrusted)return undefined
    const tab=vscode.window.tabGroups.activeTabGroup.activeTab?.input
    return tab instanceof vscode.TabInputText&&tab.uri.toString()===editor.document.uri.toString()?editor:undefined
  }
  const markers=createPickMarkerDecorations()
  const currentEntryReceipt=(editor:vscode.TextEditor)=>{
    const doc=editor.document,key=doc.uri.toString(),receipt=entryReceipts.get(key)
    if(receipt?.doc===doc&&receipt.version===doc.version&&!doc.isClosed)return receipt
    if(receipt){entryReceipts.delete(key);namedSource.invalidate(doc.uri);publishEntrySources();pruneEntryWatchers()}
    return undefined
  }
  const refreshEntryContext=()=>{
    const request=++entryContextGeneration,editor=activeEntryEditor()
    clearTimeout(entryContextTimer)
    if(editor){
      listenForEntryChanges()
      const cachedIndex=numericIndex(editor.document)
      if(cachedIndex&&sourceCompiler?.numericSourceImportsSdk(cachedIndex.index))ownStepSource(editor.document)
      const receipt=currentEntryReceipt(editor)
      if(receipt){
        markers.draw(editor)
        publishEntryContext(editor.document.uri.toString(),receipt.available,true)
        return
      }
      publishEntryContext(editor.document.uri.toString(),false,false)
    }else{
      publishEntryContext('',false,true)
      if(!entryReceipts.size&&!numericGraphs.size&&!numericAttempts.size&&!stepRoutingSources.size)disposeEntryDocumentListeners()
      // Native active editor and active tab notifications are independent.
      // Resolve a temporarily mismatched TypeScript target once after the
      // transition, without making unrelated files shortcut candidates.
      const pending=vscode.window.activeTextEditor
      const tab=vscode.window.tabGroups?.activeTabGroup.activeTab?.input
      if(!vscode.workspace.isTrusted||!((pending&&isTypeScriptCanvasSource(pending.document))||
        (typeof vscode.TabInputText==='function'&&tab instanceof vscode.TabInputText&&tab.uri.scheme==='file'&&/\.(?:ts|mts)$/u.test(tab.uri.fsPath))))return
    }
    entryContextTimer=setTimeout(()=>{
      void (async()=>{
        if(request!==entryContextGeneration)return
        const current=activeEntryEditor()
        if(!current){publishEntryContext('',false,true);if(!entryReceipts.size&&!numericGraphs.size&&!numericAttempts.size&&!stepRoutingSources.size)disposeEntryDocumentListeners();return}
        listenForEntryChanges()
        const cached=currentEntryReceipt(current)
        if(cached){markers.draw(current);publishEntryContext(current.document.uri.toString(),cached.available,true);return}
        const doc=current.document,version=doc.version,key=doc.uri.toString()
        const isCurrent=()=>request===entryContextGeneration&&activeEntryEditor()===current&&doc.version===version&&!doc.isClosed
        publishEntryContext(key,false,false)
        let reader:ReturnType<typeof canvasSourceReader>|undefined
        let named:EntryReceipt['named']
        const record=(available:boolean)=>{
          if(reader&&entryWatchers.has(reader.root)){
            entryReceipts.set(key,{doc,version,available,root:reader.root,canonicalPath:reader.canonicalPath,paths:reader.tracked,...(named?{named}:{})})
            namedSource.publish(doc,named?.members)
            publishEntrySources()
          }
          publishEntryContext(key,available,true)
        }
        try{
          const {compiler}=await getRuntime()
          if(!isCurrent())return
          const index=numericIndex(doc)
          if(index&&compiler.numericSourceImportsSdk(index.index))ownStepSource(doc)
          reader=canvasSourceReader(doc,compiler)
          watchEntryRoot(reader.root)
          const source=reader.snapshot('availability')
          // The compiler may just have inspected the identical root snapshot
          // for an ordinary preview. Share its derived UI roster, not a
          // Program, source-edit receipt, or an execution result.
          const shared=sessions.get(key)?.discoveryFor(doc,source,reader.entryFile)
          if(!shared)entryProgramCount++
          let namedMembers=shared?.data.namedMembers
          const entries=shared?shared.data.entries:compiler.inspectCanvasEntries(source,reader.entryFile,args=>{if(isCurrent())markers.publish(current,args)},members=>{namedMembers=members})
          if(!isCurrent()){pruneEntryWatchers();return}
          if(namedMembers)named={members:namedMembers,sourceFingerprint:compiler.inspectPatternIdentity(source,{file:reader.entryFile,exportName:'named-source-discovery'}).sourceFingerprint,files:source.files.map(file=>file.path)}
          if(shared)markers.publish(current,shared.data.markers)
          if(context.extensionMode!==undefined&&context.extensionMode===vscode.ExtensionMode.Test){
            if(shared){sharedDiscoveryCount++;lastSharedDiscovery={generation:shared.generation,version:shared.version}}else independentDiscoveryCount++
          }
          const cad=entries.length>0||source.files.some(file=>compiler.numericSourceImportsSdk(compiler.indexNumericSource(file.text)))
          if(cad)ownStepSource(doc,{root:reader.root,canonicalPath:reader.canonicalPath,paths:reader.tracked})
          else if(!stepSourceOwned(doc)){stepOwnedSources.delete(key);stepRoutingSources.delete(key);publishStepSources()}
          record(entries.length>0)
        }catch{
          if(isCurrent()){
            // A missing dependency remains watched so creation recovers the
            // roster. Runtime load failures leave no receipt to reuse.
            markers.publish(current,[])
            named=undefined;record(false)
          }else pruneEntryWatchers()
        }
      })()
    },120)
  }
  // Share the already scheduled exact entry discovery. A completion request
  // after typing a dot waits for that generation rather than creating a
  // second TypeScript Program. Never answer from a previous source version.
  const namedSource=createTypeScriptNamedSourceFeature(async(doc,position,token)=>{
    const editor=activeEntryEditor(),version=doc.version,key=doc.uri.toString()
    const current=()=>!namedDisposed&&!token.isCancellationRequested&&vscode.workspace.isTrusted&&!doc.isClosed&&doc.version===version&&activeEntryEditor()===editor&&editor?.document===doc
    if(!editor||!current())return
    if(!currentEntryReceipt(editor)){
      if(entryProjection.source!==key||entryProjection.settled)refreshEntryContext()
      await new Promise<void>(resolve=>{
        let done=false
        const finish=()=>{if(done)return;done=true;clearTimeout(timer);cancel.dispose();namedWaiters.delete(check);resolve()}
        const check=()=>{if(!current()||entryProjection.source===key&&entryProjection.settled)finish()}
        const timer=setTimeout(finish,2500),cancel=token.onCancellationRequested(()=>queueMicrotask(finish))
        namedWaiters.add(check);check()
      })
    }
    if(!current())return
    const receipt=currentEntryReceipt(editor),compiler=sourceCompiler
    if(!receipt?.named||!compiler)return
    // Catch delayed file-watch events with a fresh confined source snapshot.
    // This is a source hash only: no new checked Program or Worker execution.
    try{
      const reader=canvasSourceReader(doc,compiler),fresh=reader.snapshotKnown('named-query',receipt.named.files)
      if(reader.root!==receipt.root||compiler.inspectPatternIdentity(fresh,{file:reader.entryFile,exportName:'named-source-discovery'}).sourceFingerprint!==receipt.named.sourceFingerprint){
        invalidateEntryReceipts(doc.uri);return
      }
      return compiler.sequentialMemberAt(receipt.named.members,doc.offsetAt(position))
    }catch{return}
  })
  const entryListeners=[markers,namedSource,vscode.window.onDidChangeActiveTextEditor(refreshEntryContext)]

  if(typeof vscode.window.tabGroups?.onDidChangeTabs==='function')entryListeners.push(vscode.window.tabGroups.onDidChangeTabs(refreshEntryContext))
  if(typeof vscode.window.tabGroups?.onDidChangeTabs==='function')entryListeners.push(vscode.window.tabGroups.onDidChangeTabs(refreshPending))
  if(typeof vscode.window.tabGroups?.onDidChangeTabGroups==='function')entryListeners.push(vscode.window.tabGroups.onDidChangeTabGroups(refreshEntryContext),vscode.window.tabGroups.onDidChangeTabGroups(refreshPending))
  if(typeof vscode.workspace.onDidChangeWorkspaceFolders==='function')entryListeners.push(vscode.workspace.onDidChangeWorkspaceFolders(()=>{
    for(const editor of vscode.window.visibleTextEditors)if(entryReceipts.has(editor.document.uri.toString()))markers.publish(editor,[])
    entryReceipts.clear();namedSource.clear();numericGraphs.clear();numericAttempts.clear();stepOwnedSources.clear();stepRoutingSources.clear();publishStepSources();publishEntrySources();disposeEntryWatcher();refreshEntryContext()
  }))
  if(typeof vscode.workspace.onDidGrantWorkspaceTrust==='function')entryListeners.push(vscode.workspace.onDidGrantWorkspaceTrust(refreshEntryContext))
  refreshEntryContext()
  const refreshReturnContext=async()=>{
    const request=++returnContextGeneration,editor=vscode.window.activeTextEditor
    if(!rosterEditorAvailable(editor)){
      returnDocumentListener?.dispose();returnDocumentListener=undefined
      void vscode.commands.executeCommand('setContext','nuinuiCAD.tsReturnGeometryAvailable',false);namedObjectAvailable=false;namedMemberEditAvailable=false;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedObjectAvailable',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedMemberEditAvailable',false);return
    }
    const doc=editor.document,version=doc.version
    returnDocumentListener??=vscode.workspace.onDidChangeTextDocument(event=>{if(event.contentChanges.length&&event.document===vscode.window.activeTextEditor?.document){
      if(nativeNumericChange(event)){
        // Both stock keybinding and explicit CAD Palette route produce native
        // edits. Delay only the ordinary preview schedule for this leaf.
        nativeSourceChangeQuiet.set(event.document,{version:event.document.version,until:Date.now()+160})
      }
      refreshStepContext();void refreshReturnContext()
    }})
    try{
      const {compiler}=await getRuntime()
      if(request!==returnContextGeneration||doc.version!==version||vscode.window.activeTextEditor!==editor||!rosterEditorAvailable(editor))return
      let cached=returnSpans.get(doc)
      if(cached?.version!==version){cached={version,spans:compiler.sourceRosterContextSpans(doc.getText())};returnSpans.set(doc,cached)}
      const offset=doc.offsetAt(editor.selection.active)
      const available=editor.selections.length===1&&cached.spans.returns.filter(span=>span.start<=offset&&offset<=span.end).length===1
      const named=rosterSelections(editor).every(selection=>cached.spans.named.some(span=>selection.start===selection.end?span.start<=selection.start&&selection.start<=span.end:span.start<selection.end&&span.end>selection.start))
      void vscode.commands.executeCommand('setContext','nuinuiCAD.tsReturnGeometryAvailable',available)
      namedObjectAvailable=named;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedObjectAvailable',named)
      const selections=rosterSelections(editor),selection=selections[0]
      namedMemberEditAvailable=selections.length===1&&!!selection&&cached.spans.members.filter(span=>span.start<=selection.start&&span.end>=selection.end).length===1
      void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedMemberEditAvailable',namedMemberEditAvailable)
    }catch{if(request===returnContextGeneration){void vscode.commands.executeCommand('setContext','nuinuiCAD.tsReturnGeometryAvailable',false);namedObjectAvailable=false;namedMemberEditAvailable=false;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedObjectAvailable',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedMemberEditAvailable',false)}}
  }
  const returnListeners=[
    vscode.window.onDidChangeActiveTextEditor(()=>{void refreshReturnContext()}),
    vscode.window.onDidChangeTextEditorSelection(event=>{
      markers.draw(event.textEditor)
      if(event.textEditor===vscode.window.activeTextEditor){refreshStepContext();void refreshReturnContext()}
    })
  ]
  if(typeof vscode.workspace.onDidGrantWorkspaceTrust==='function')returnListeners.push(vscode.workspace.onDidGrantWorkspaceTrust(()=>{void refreshReturnContext()}))
  const returnObservation=(state:string)=>{if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'returnGeometryStatus',generation:returnContextGeneration,state})}
  const lastNamedTarget=new WeakMap<vscode.TextDocument,string>()
  const runRosterAddition=async(named:boolean,editMembers=false)=>{
    cancelVisualIntent()
    const editor=vscode.window.activeTextEditor
    const available=named?rosterEditorAvailable:returnEditorAvailable
    if(!available(editor))return
    const document=editor.document,version=document.version,offset=document.offsetAt(editor.selection.active)
    const selections=rosterSelections(editor);if(editMembers&&selections.length!==1)return
    const selectionIdentity=(ordered:readonly vscode.Selection[])=>JSON.stringify(ordered.map(item=>[document.offsetAt(item.anchor),document.offsetAt(item.active)])),captured=selectionIdentity(editor.selections)
    const selectionCurrent=()=>available(editor)&&vscode.window.activeTextEditor===editor&&!document.isClosed
      &&document.version===version&&selectionIdentity(editor.selections)===captured
    let intent:ReturnType<typeof captureNamedRosterIntent>|undefined
    const selectedAt=()=>selectionCurrent()&&(!named||intent?.current()===true)
    const ja=vscode.env?.language?.startsWith('ja')===true
    const msg=(english:string,japanese:string)=>ja?japanese:english
    try{
      if(named)intent=captureNamedRosterIntent(editor,version,captured,selectionIdentity,selectionCurrent)
      if(!selectedAt())return
      const {compiler}=await getRuntime()
      if(!selectedAt())return
      const folderPath=vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath??dirname(document.uri.fsPath)
      const root=realpathSync(folderPath),canonicalPath=(uri:vscode.Uri)=>resolve(root,relative(folderPath,uri.fsPath))
      const filename=regular(canonicalPath(document.uri),root),file=relative(root,filename).split(sep).join('/')
      const snapshot=():PatternSnapshot=>({projectId:root,revision:String(version),dependencies:[],files:compiler.collectCanvasSources(file,path=>{
        const target=regular(resolve(root,...path.split('/')),root)
        const buffer=vscode.workspace.textDocuments.find(doc=>doc.uri.scheme==='file'&&canonicalPath(doc.uri)===target)
        if(buffer)return buffer.getText()
        if(statSync(target).size>4*1024*1024)throw Error('Return source exceeds size limit')
        return readFileSync(target,'utf8')
      })})
      const original=snapshot(),entry={file,exportName:named?'named-object-authoring':'return-authoring'}
      const fingerprint=compiler.inspectPatternIdentity(original,entry).sourceFingerprint
      const kinds={point:msg('Point','点'),path:msg('Path','線・曲線'),part:msg('Part','部品'),array:msg('Array','図形配列'),record:msg('Record','名前付き図形のまとまり')}
      const note=(state:string)=>named?namedObjectObservation(state):returnObservation(state)
      let target:number|undefined,selected:readonly string[]|undefined,namedAnalysis:ReturnType<Compiler['inspectNamedObjectAddition']>,memberAnalysis:ReturnType<Compiler['inspectNamedObjectMemberEdit']>
      if(editMembers){
        memberAnalysis=compiler.inspectNamedObjectMemberEdit(original,file,selections[0]!)
        if(!memberAnalysis){void vscode.window.showInformationMessage(msg('No editable Named object at this selection.','選択位置に編集可能な名前付きオブジェクトがありません。'));return}
        const lockedDescriptions={public:msg('Public reference: removal not verified','公開参照：削除の安全性を未確認'),binding:msg('Inline or unproven binding','直接定義・束縛を証明できない'),comment:msg('Preserve attached comment','付随コメントを保持')}
        const items=memberAnalysis.rows.map(row=>({label:row.name,picked:row.selected,description:kinds[row.kind]+(row.sourceName&&row.sourceName!==row.name?' · '+row.sourceName:'')+(row.locked?' · '+lockedDescriptions[row.locked]:''),locked:row.locked}))
        note('member candidates '+items.length)
        const picked=await nativeShowQuickPick(items,{canPickMany:true,matchOnDescription:true,placeHolder:msg('Check members of '+memberAnalysis.name+' (locked rows must stay checked)',memberAnalysis.name+' のメンバーを選択（削除不可の項目はチェックを維持）')},intent!.token)
        selected=picked?.map(item=>item.label);target=memberAnalysis.target
        if(selected&&memberAnalysis.rows.some(row=>row.locked&&!selected!.includes(row.name))){
          void vscode.window.showInformationMessage(msg('A locked member cannot be removed. Nothing was changed.','削除不可のメンバーが含まれています。変更していません。'));return
        }
      }else if(named){
        let refusal:NamedObjectAdditionRefusal|undefined
        const analysis=namedAnalysis=compiler.inspectNamedObjectAddition(original,file,selections,reason=>{refusal=reason})
        note('inspected '+(analysis?.targets.length??0))
        if(!analysis?.targets.length){
          const reason=refusal as NamedObjectAdditionRefusal|undefined
          const name=reason?.name??'',object=reason?.objectName??''
          const explain=reason?.kind==='incompatible'?msg(` ${name} does not match the member type of ${object}.`,` ${name} は ${object} のメンバーの型に一致しません。`)
            :reason?.kind==='ineligible'?msg(` ${name} is already included, an alias, or is not an eligible geometry declaration for ${object}.`,` ${name} は登録済み、別名、または ${object} に追加できる図形宣言ではありません。`)
            :reason?.kind==='duplicate'?msg(` ${name} is selected more than once.`,` ${name} が重複して選択されています。`)
            :reason?.kind==='not-complete'?msg(` Select the complete declaration or name of ${name}.`,` ${name} の宣言全体か名前を選択してください。`)
            :reason?.kind==='not-preceding'?msg(' Select only local const declarations before the object.',' オブジェクトより前のローカルconst宣言だけを選択してください。')
            :reason?.kind==='scope'?msg(' All selected declarations must be in the same Part.',' 選択した宣言はすべて同じ部品内にある必要があります。')
            :reason?.kind==='invalid-selection'?msg(' Check the selection and Source syntax.',' 選択範囲とソースの構文を確認してください。'):''
          void vscode.window.showInformationMessage(msg('No single Named object accepts this selection. Nothing was added.','選択した図形をすべて追加できるオブジェクトがありません。何も追加していません。')+explain);return
        }
        if(analysis.route==='source'){
          const ordered=preferNamedRosterTarget(analysis.targets,lastNamedTarget.get(document))
          const items=ordered.map(item=>({label:item.name,target:item.id,selected:item.selected,
            description:(item.scopeName??msg('Part at line '+item.scopeLine,'部品（行 '+item.scopeLine+'）'))+' · '+msg('Line '+item.line+' · Add '+item.selected.length,'行 '+item.line+' · '+item.selected.length+' 件追加')}))
          const picked=await nativeShowQuickPick(items,{placeHolder:msg('Select the object to add the selected geometry','選択した図形を追加するオブジェクトを選択'),matchOnDescription:true},intent!.token)
          target=picked?.target;selected=picked?.selected
        }else{
          const object=analysis.targets[0]!
          note('roster candidates '+object.candidates.length)
          const picked=await nativeShowQuickPick(object.candidates.map(candidate=>({label:candidate.name,description:kinds[candidate.kind]})),
            {canPickMany:true,matchOnDescription:true,placeHolder:msg('Select geometry to add to '+object.name,object.name+' に追加する図形を選択')},intent!.token)
          target=object.id;selected=picked?.map(item=>item.label)
        }
      }else{
        const candidates=compiler.inspectReturnGeometry(original,file,offset)
        if(!candidates?.length){void vscode.window.showInformationMessage(msg('No eligible unreturned local geometry at this return.','このreturnに追加できる未記載の図形がありません。'));return}
        const picked=await nativeShowQuickPick(candidates.map(candidate=>({label:candidate.name,description:kinds[candidate.kind]})),
          {canPickMany:true,matchOnDescription:true,placeHolder:msg('Select geometry to add to return','returnに追加する図形を選択')})
        selected=picked?.map(item=>item.label)
      }
      note('selected '+(selected?.length??0)+' current '+selectedAt())
      if(selected===undefined||!editMembers&&!selected.length||!selectedAt()||named&&target===undefined)return
      const fresh=snapshot()
      if(compiler.inspectPatternIdentity(fresh,entry).sourceFingerprint!==fingerprint){note('snapshot changed');return}
      const edits=editMembers?compiler.proposeNamedObjectMemberEdit(fresh,file,selections[0]!,selected,memberAnalysis!):named?compiler.proposeNamedObjectAddition(fresh,file,selections,target!,selected,namedAnalysis):compiler.proposeReturnGeometry(fresh,file,offset,selected)
      if(editMembers&&edits?.length===0)return
      note('planned '+(edits?.length??0)+' current '+selectedAt())
      if(!edits?.length||!selectedAt()||edits.some(edit=>edit.file!==file||document.getText().slice(edit.range.start,edit.range.end)!==edit.oldText)){
        void vscode.window.showInformationMessage(named?msg('The selected object cannot be safely updated.','このオブジェクトは安全に更新できません。'):msg('The selected return cannot be safely updated.','このreturnは安全に更新できません。'));return
      }
      // The native editor enforces read-only state and creates one undo stop.
      const applied=await editor.edit(builder=>{for(const edit of edits)builder.replace(new vscode.Range(document.positionAt(edit.range.start),document.positionAt(edit.range.end)),edit.newText)},
        {undoStopBefore:true,undoStopAfter:true})
      if(named&&!editMembers&&applied){
        const preferred=namedAnalysis?.targets.find(item=>item.id===target)?.preferenceKey
        if(preferred===undefined)lastNamedTarget.delete(document);else lastNamedTarget.set(document,preferred)
      }
      note('native edit '+applied)
    }catch(error){(named?namedObjectObservation:returnObservation)('error '+message(error));void vscode.window.showInformationMessage((editMembers?msg('Edit Object Members: ','メンバーを編集: '):named?msg('Add to Object: ','オブジェクトに追加: '):msg('Add Geometry to Return: ','returnに図形を追加: '))+message(error))}
    finally{intent?.dispose()}
  }
  const namedObjectObservation=(state:string)=>{if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'namedObjectStatus',generation:returnContextGeneration,state})}
  const addReturnGeometry=()=>runRosterAddition(false)
  const addNamedObjectGeometry=()=>runRosterAddition(true)
  const editNamedObjectMembers=()=>runRosterAddition(true,true)
  void refreshReturnContext()
  let opening=0,foreignNavigationSerial=0
  let latestObservation:PreviewViewMessage|undefined
  let testInput:((input:PreviewTestInput)=>void)|undefined
  let testSelectiveRead=false
  let holdCandidate=false
  const heldCandidates:Array<()=>void>=[]
  let holdPickVerification=false
  const heldPickVerifications:Array<()=>void>=[]
  let testActivationHold:{predecessor:NumericCanvasState;deliver?:()=>void}|undefined
  let testOwnerReceiptHold:{state:NumericCanvasState;deliver?:()=>void}|undefined
  let holdNumericStart=false
  const heldNumericStarts:Array<()=>Promise<void>>=[]
  let holdKeyboardRoster=false
  const heldKeyboardRosters:Array<()=>void>=[]
  let holdDraggableRoster=false
  const heldDraggableRosters:Array<()=>void>=[]
  const renderedHistory:PreviewViewMessage[]=[]
  const pickHistory:PreviewViewMessage[]=[]
  let discovered:readonly string[]=[]
  // VS Code's extension-test host refuses modal dialogs. Its test-only
  // decision input exercises real proof and native edits without claiming
  // a displayed modal; normal extension use always calls native confirmation.
  let testPointConversionDecisions:boolean[]=[]
  let holdPointConversionProof=false
  const heldPointConversions:(()=>Promise<void>)[]=[]
  const dispose=()=>{namedDisposed=true;for(const check of namedWaiters)check();cancelVisualIntent();nativeFlight=undefined;setHoldNativeSourceStep(false);setHoldNativeResult(false);opening++;entryContextGeneration++;clearTimeout(entryContextTimer);disposeEntryWatcher();entryReceipts.clear();numericGraphs.clear();numericAttempts.clear();stepOwnedSources.clear();stepRoutingSources.clear();clearTimeout(numericPrimeTimer);publishStepSources();publishEntrySources();disposeEntryDocumentListeners();for(const listener of entryListeners)listener.dispose();void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasEntryAvailable',false);returnContextGeneration++;returnDocumentListener?.dispose();returnDocumentListener=undefined;for(const listener of returnListeners)listener.dispose();void vscode.commands.executeCommand('setContext','nuinuiCAD.tsReturnGeometryAvailable',false);namedObjectAvailable=false;namedMemberEditAvailable=false;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedObjectAvailable',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsNamedMemberEditAvailable',false);testInput=undefined;void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasHasSelection',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasHasPointConversionTarget',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepTarget',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepNative',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsSourceValueStepSources',[]);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCanSelectInstance',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCanSelectBelongingRange',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCoordinatePointCreationAvailable',false);void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasCoordinatePointCreationActive',false);editorListener?.dispose();editorListener=undefined;for(const session of [...sessions.values()])session.dispose();sessions.clear();sourceAuthoringPositions?.dispose();sourceAuthoringPositions=undefined}
  type ForeignOpenCustody={begin:(document:vscode.TextDocument,token:number)=>boolean;current:()=>boolean;beforeReveal:()=>boolean;holdForeignResolve?:()=>Promise<void>;awaitActivation:(panel:vscode.WebviewPanel)=>Promise<boolean>}
  const open=async(document:vscode.TextDocument,visual?:VisualIntent,foreign?:ForeignOpenCustody):Promise<void>=>{
    if(!visual)cancelVisualIntent()
    const rejectVisual=()=>visual?.retire()
    let visualAttached=false,nativePanel:vscode.WebviewPanel|undefined,reusingNative=false,cleanupReusedNative:(()=>void)|undefined
    noteCommand('open:feature')
    const token=++opening
    if(foreign&&!foreign.begin(document,token))return
    if(!isTypeScriptCanvasSource(document)||!vscode.workspace.isTrusted){rejectVisual();void vscode.window.showErrorMessage('Canvas preview requires a trusted TypeScript source.');return}
    const initiatingEditor=activeEntryEditor()
    if(initiatingEditor?.document!==document){rejectVisual();noteCommand('open:initial-target-rejected');return}
    const currentTarget=()=>token===opening&&activeEntryEditor()===initiatingEditor&&!document.isClosed&&(!visual||visual.current())&&(!foreign||foreign.current())
    try{
      const selectiveRead=context.extensionMode===vscode.ExtensionMode.Test&&testSelectiveRead
      const key=document.uri.toString()
      const sourceColumn=initiatingEditor.viewColumn??vscode.ViewColumn.One
      const existing=sessions.get(key)
      // Selecting again with the explicit source command replaces the selected
      // preview; no execution is triggered by an ordinary tab or trust event.
      const {compiler,wasm,artifactId}=await getRuntime()
      if(!currentTarget()){noteCommand('open:runtime-target-rejected');return}
      const reader=canvasSourceReader(document,compiler)
      const {root,canonicalPath,entryFile,snapshot}=reader
      let generation=0,numericEpoch=0,numericEpochEnabled=false
      const initialVersion=document.version,initial=snapshot('discovery')
      visual?.track(reader)
      const entries=compiler.inspectCanvasEntries(initial,entryFile);noteCommand('open:entries:'+entries.length)
      if(context.extensionMode===vscode.ExtensionMode.Test)discovered=entries
      if(!entries.length){void vscode.window.showInformationMessage('This TypeScript source has no explicit Canvas preview.');return}
      const selected=entries.length===1?entries[0]:await nativeShowQuickPick([...entries],{placeHolder:'Select a Canvas preview'})
      if(!selected||!currentTarget()||document.version!==initialVersion){noteCommand('open:choice-target-rejected');return}
      // The graph and entry roster may have changed during native QuickPick.
      // Revalidate the selected declaration against the current confined graph.
      const confirmationReader=canvasSourceReader(document,compiler)
      if(confirmationReader.root!==root||confirmationReader.entryFile!==entryFile)return
      const confirmationSnapshot=confirmationReader.snapshot('open-confirmation')
      // The initial roster is compiler-owned and was derived from the exact
      // confined source bytes. Re-read the graph at confirmation; if any
      // bytes changed, refuse rather than reclassify a different choice.
      // The packaged SDK/compiler are unchanged within this runtime.
      if(!entries.includes(selected)||
        compiler.inspectPatternIdentity(initial,{file:entryFile,exportName:selected}).sourceFingerprint!==
          compiler.inspectPatternIdentity(confirmationSnapshot,{file:entryFile,exportName:selected}).sourceFingerprint)return
      noteCommand('open:creating-panel')
      if(nativeHistory&&existing&&(sessions.get(key)!==existing||existing.rootDocument!==document||existing.nativeEditPending()||!existing.retireForReplacement))return
      if(!nativeHistory)existing?.dispose()
      latestObservation=undefined
      const sourcePositions=sourceAuthoringPositions??=registerVscodeSourceAuthoringPositionFeature({supportsDocument:isTypeScriptCanvasSource})
      const creationAnchorSession={}
      const entry={file:entryFile,exportName:selected}
      const pairedCapture=context.extensionMode===vscode.ExtensionMode.Test&&process.env.NUINUICAD_VSCODE_PAIRED_CAPTURE==='1'
      const pairedDragCapture=pairedNativeDragCaptureEnabled(context)
      const pairedPanelOpenedAt=pairedCapture?performance.now():undefined
      let pairedSourceChange:{version:number;firstResponseAt?:number}|undefined
      let pairedReadyAt:number|undefined,pairedDocumentId:string|undefined,pairedAccepted:{generation:number;fingerprint:string;version:number;buffers:Map<string,{doc:vscode.TextDocument;version:number}>}|undefined
      const resources=[vscode.Uri.joinPath(context.extensionUri,'dist','pattern-webview')]
      const nativeOpenCurrent=()=>{try{return currentTarget()&&vscode.workspace.isTrusted&&vscode.window.state.focused&&document.version===initialVersion&&
        compiler.inspectPatternIdentity(reader.snapshot('native-history-confirmation'),entry).sourceFingerprint===compiler.inspectPatternIdentity(confirmationSnapshot,entry).sourceFingerprint}catch{return false}}
      const nativeConfig={current:nativeOpenCurrent,resources,title:`Canvas: ${selected}`,...(foreign?.holdForeignResolve?{holdForeignResolve:foreign.holdForeignResolve}:{})}
      const previewInstance=nativeHistory?randomBytes(16).toString('hex'):undefined
      const reused=nativeHistory?.reconfigure(document,nativeConfig)
      if(nativeHistory&&existing&&!reused)return
      if(reused){
        reusingNative=true
        cleanupReusedNative=()=>{nativeHistory!.inert(document,reused);reused.webview.html='<!doctype html><html><body>Canvas unavailable. Open Canvas from Source again.</body></html>'}
        existing?.retireForReplacement?.()
        reused.webview.html='<!doctype html><html><body>Updating Canvas…</body></html>'
      }
      const panel=reused??(nativeHistory?await nativeHistory.open(document,nativeConfig):
        vscode.window.createWebviewPanel(viewType,`Canvas: ${selected}`,visual?{viewColumn:vscode.ViewColumn.Beside,preserveFocus:true}:vscode.ViewColumn.Beside,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:resources}))
      if(!panel)return
      if(nativeHistory)nativePanel=panel
      const subscriptions:vscode.Disposable[]=[]
      let disposed=false,ready=false,retired=false,timer:ReturnType<typeof setTimeout>|undefined
      // One small derived roster from the current ordinary generation. The
      // caller always supplies a fresh, confined snapshot for comparison.
      let rootDiscovery:RootDiscoveryReceipt|undefined
      const discoveryFor=(doc:vscode.TextDocument,source:PatternSnapshot,file:string)=>{
        if(disposed||retired||!vscode.workspace.isTrusted||doc!==document||doc.isClosed||source.projectId!==root||file!==entry.file||
          rootDiscovery?.generation!==generation||rootDiscovery.version!==doc.version||rootDiscovery.data.file!==file)return undefined
        const identity=compiler.inspectPatternIdentity(source,entry)
        return identity.sourceFingerprint===rootDiscovery.data.sourceFingerprint?rootDiscovery:undefined
      }
      const previewArtifacts=new PreviewArtifactSender(artifactId,wasm)
      let pendingPreview:Omit<Extract<PreviewHostMessage,{type:'preview'}>,'artifact'>|undefined
      let admitted:{generation:number;sourceFingerprint:string;sites?:SourceSites;readSites?:SourceSites;readPlan?:SelectivePlan;paintOnly?:true;snapshot:PatternSnapshot;privateDrag?:number;pick?:number;creation?:number}|undefined
      let published:typeof admitted
      let selectedTargets:Extract<PreviewViewMessage,{type:'selectionAvailability'}>['targets']=[],foreignSelectionRevision=0
      let foreignSelectionFence:(()=>void)|undefined
      let selectionAvailable=false,instanceSelectionAvailable=false,rangeSelectionAvailable=false
      let lastAccepted:typeof admitted
      let numericSession:string|undefined,numericPublication:{prior:NonNullable<typeof published>;scope:NumericCanvasScope;buffers:Map<string,{doc:vscode.TextDocument;version:number}>}|undefined
      let numericCanvasState:NumericCanvasState|undefined
      let testNativeHistoryFrame:{render:Extract<PreviewViewMessage,{type:'rendered'}>;scope:NumericCanvasScope}|undefined
      type PrivateDraftRecord={scope:PrivateDraftScope;editor:vscode.TextEditor;document:vscode.TextDocument;prior:NonNullable<typeof admitted>;buffers:ReadonlyMap<string,{doc:vscode.TextDocument;version:number}>}
      let privateDraft:PrivateDraftRecord|undefined
      let acceptedPrivateBuffers:{prior:NonNullable<typeof admitted>;buffers:ReadonlyMap<string,{doc:vscode.TextDocument;version:number}>}|undefined
      type PaintSourceIntent={generation:number;fingerprint:string;kind:'reveal'|'definition'|'copy'|'inspection'|'pick'|'motion'|'step'|'layer';motion?:{gesture:number;path:readonly string[];sourceGeneration:number};direction?:1|-1;layer?:import('../../src/vscode/typeScriptLayerPanel').PaintLayerNavigationIntent;layerOriginGeneration?:number;editor?:vscode.TextEditor;version?:number;selection?:vscode.Selection;copyContext?:{editor:vscode.TextEditor;version:number;selection:vscode.Selection};paths:readonly (readonly string[])[]}
      let paintSourceIntent:PaintSourceIntent|undefined
      let paintSourceRefresh:{generation:number;fingerprint:string}|undefined
      const retirePaintSourceIntent=(consumedMotion=false)=>{
        if(!paintSourceIntent)return
        const retired=paintSourceIntent;paintSourceIntent=undefined
        if(retired.motion&&!consumedMotion){if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'paintMotionTrace',generation,gesture:retired.motion.gesture,capture:false,focused:false,scope:false,stage:'host-retire'});post({type:'paintMotionCancel',generation,gesture:retired.motion.gesture})}
        if(cancelActivePaintSourceIntent===retirePaintSourceIntent){
          cancelActivePaintSourceIntent=undefined
          void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasPaintSourceIntentPending',false)
        }
      }
      const terminalPreviewFailure=(id:number)=>{
        if(id!==generation)return
        retireAwaitingVisual()
        const sourceVisual=retainedSourceVisual?.scope.generation===id
        const paint=paintSourceRefresh?.generation===id
        if(!sourceVisual&&!paint)return
        if(sourceVisual)retainedSourceVisual=undefined
        if(paint){retirePaintSourceIntent();paintSourceRefresh=undefined}
        if(admitted?.generation===id)admitted=undefined
        if(published?.generation===id)published=undefined
        if(pendingPreview?.generation===id){pendingPreview=undefined;previewArtifacts.retire()}
        refreshContext()
      }
      let sequence=0
      type NavigationRequest={id:number;kind:'reveal'|'definition';coldAttempted?:true;editor?:vscode.TextEditor;version?:number;offset?:number;selectionStart?:number;selectionEnd?:number}
      let pendingNavigation:NavigationRequest|undefined
      type ColdNavigation={generation:number;request:NavigationRequest;intent:ColdProbeIntent;prior:NonNullable<typeof published>;prepared?:ColdProbePreparation;computed?:ComputedReveal;displayed?:true}
      let coldNavigation:ColdNavigation|undefined
      type InspectionRequest={id:number;generation:number;editor:vscode.TextEditor;version:number;anchor:number;active:number;fingerprint:string}
      let pendingInspection:InspectionRequest|undefined
      type PickRequest={id:number;editor:vscode.TextEditor;version:number;selectionStart:number;selectionEnd:number;
        resolver?:ReturnType<Compiler['prepareReferencePickResolver']>
        waitingRoster?:Extract<PreviewViewMessage,{type:'keyboardPickRequest'}>;
        original:PatternSnapshot;sites:SourceSites;readPlan?:SelectivePlan;target?:CallSite;argument:ArgumentSite;fresh?:FreshReferenceDraft;state:'choosing'|'planning'|'verifying'|'claimed';
        draft?:{snapshot:PatternSnapshot;fingerprint:string;cursor:number;whitespace:string;predecessor:number;privateScope?:PrivateDraftScope};
        proposal?:{sites:SourceSites;readPlan?:SelectivePlan;fingerprint:string;edit:ArgumentEdit;write:ArgumentEdit;selected:SourceOutput;uses:readonly SourceUse[];centerPaths?:NonNullable<Extract<PreviewViewMessage,{type:'referencePickChoice'}>['centerPaths']>;
          fresh?:{insertion:ArgumentEdit;call:{start:number;end:number};operation:string;choices:readonly FreshChoice[]};
          existing?:{target:CallSite;changes:readonly ExistingDraftChange[];choices:readonly FreshChoice[]}}}
      type PickCommit={request:number;generation:number;document:vscode.TextDocument;version:number;edit:ArgumentEdit;sites:SourceSites;
        candidate?:Extract<PreviewViewMessage,{type:'candidate'}>}
      let expectedPick:PickCommit|undefined
      type FreshChoice={role:string;selected:SourceOutput;uses:readonly SourceUse[]}
      type FreshLedger={document:vscode.TextDocument;version:number;fingerprint:string;predecessor:number;file:string;callStart:number;operation:string;choices:readonly FreshChoice[];changes?:readonly ExistingDraftChange[]}
      let freshLedger:FreshLedger|undefined,expectedFreshWrite:{ledger:FreshLedger;write:ArgumentEdit}|undefined,blockedDraftPredecessor:number|undefined
      // Only a partial write has consumed choices that must never be
      // reconstructed from text alone. An unwritten Pick owns no ledger.
      const retireFresh=(ledger=freshLedger??expectedFreshWrite?.ledger)=>{
        if(ledger)blockedDraftPredecessor=ledger.predecessor
        freshLedger=undefined;expectedFreshWrite=undefined;refreshPending()
      }
      const ledgerCurrent=(ledger:FreshLedger)=>{
        if(ledger.document.isClosed||ledger.document.version!==ledger.version||lastAccepted?.generation!==ledger.predecessor)return false
        try{return compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===ledger.fingerprint}catch{return false}
      }
      type DraftProof={hole:ReturnType<Compiler['inspectReferenceDraftHole']>;inserted:FreshReferenceDraft|undefined}
      let cachedDraft:{generation:number;fingerprint:string;document:vscode.TextDocument;version:number;file:string;start:number;end:number;predecessor:number;proof:DraftProof}|undefined
      let pendingPick:PickRequest|undefined
      let nativePickSubmission=false
      let sourceEditor:vscode.TextEditor|undefined=initiatingEditor
      type CopyRequest={id:number;editor:vscode.TextEditor;version:number;offset:number;selectionStart:number;selectionEnd:number;readPlan?:SelectivePlan;
        state:'choosing'|'planning'|'verifying'|'claimed';
        proposal?:{before:SourceSites;after:SourceSites;readPlan?:SelectivePlan;fingerprint:string;target:CallSite;role:string;edit:ArgumentEdit;selected:SourceOutput;uses:readonly SourceUse[];centerPaths?:NonNullable<Extract<PreviewViewMessage,{type:'referenceCopyChoice'}>['centerPaths']>;expression:string}}
      let pendingCopy:CopyRequest|undefined
      type StepRequest={epoch:number;id:number;generation:number;editor:vscode.TextEditor;version:number;anchor:number;active:number;site:string;file:string;role:DragRole;handle?:BezierHandle;expressionStep?:import('../../packages/pattern-runtime/src/expression-step').ExpressionStep;curveSideStep?:true;delta:number;tail:number;lastInput:number;released:boolean;timer?:ReturnType<typeof setTimeout>;watchdog?:ReturnType<typeof setTimeout>}
      let pendingStep:StepRequest|undefined
      type DragRequest={epoch:number;id:number;generation:number;snapshot:PatternSnapshot;sites:SourceSites;selected:SourceOutput;
        step?:StepRequest;selectiveMotion?:SelectiveMotionRequest;motionPattern?:import('../../packages/pattern-runtime/src/contracts').PreparedPattern;target?:CertifiedDragTarget|CertifiedPolarDragTarget|CertifiedBezierDragTarget|CertifiedStationDragTarget|CertifiedTangentDragTarget|CertifiedCurveSideStepTarget;document?:vscode.TextDocument;version?:number;state:'preparing'|'moving'|'verifying'|'claimed';
        proposal?:{pattern:import('../../packages/pattern-runtime/src/contracts').PreparedPattern;consumed?:number;stepOperands?:readonly number[];sites:SourceSites;readPlan?:SelectivePlan;fingerprint:string;edits:readonly ArgumentEdit[];text:string;values:DragValues;geometry:readonly CanvasGeometry[]}}
      let pendingDrag:DragRequest|undefined
      const editable=focus?.attach(previewInstance?{onDidReceiveMessage:listener=>panel.webview.onDidReceiveMessage(message=>{if(message?.previewInstance===previewInstance)listener(message)})}:panel.webview)
      // Panel activation is not editable focus. The shared attachment is
      // driven by the actual webview input focus messages.
      if(editable)subscriptions.push(editable)
      const writes=nativeWrites(()=>{if(!disposed)refreshPending()})
      // Native history can otherwise consume an earlier edit before a
      // pending geometry transaction has even reached WorkspaceEdit. Idle
      // point-creation mode is deliberately not busy between accepted points.
      const nativeEditPending=()=>nativeHistory?nativeHistoryTransactionPending({write:writes.pending(),drag:!!pendingDrag,pick:!!pendingPick,
        conversion:!!pendingPointConversion,step:!!pendingStep,commit:nativePickSubmission||!!expectedFreshWrite||!!expectedPick||!!expectedPointCommit||!!expectedDragCommit,
        ...(pointCreation?{creation:{started:pointCreation.started,inFlight:!!pointCreation.inFlight,waiting:!!pointCreation.waiting,queued:pointCreation.queue.length}}:{})}):writes.pending()||!!pendingDrag&&!pendingDrag.step
      const submit=(operation:string,doc:vscode.TextDocument,write:()=>Thenable<boolean>)=>{
        // A native Canvas only submits writes to its own exact TextDocument.
        // Explicit foreign editing must first activate the destination owner.
        if(nativeHistory&&(!nativeHistory.allowsEdit(document,doc)||!nativeCanvasWritePermissionIsCurrent(doc))){noteCommand('native-history:foreign-or-retired-write-refused');return Promise.resolve(false)}
        const gate=barrier
        if(!gate||gate.claimed||gate.owner!==sessions.get(key)||disposed)return writes.submit(write)
        gate.claimed=true
        const before=doc.version,id=++writeSequence
        // Test only. Delay delivery of the real result after VS Code has applied the edit.
        return writes.submit(write,async result=>{
          if(disposed||gate!==barrier)return
          heldResult={session:token,id,operation,before,after:doc.version,result}
          await new Promise<void>((resolve,reject)=>{gate.release=failed=>failed?reject(Error('Test native result rejection')):resolve()})
        })
      }
      let pendingDraggableRoster:{raw:Extract<PreviewViewMessage,{type:'draggableRosterRequest'}>;paths?:readonly (readonly string[])[];sending?:boolean;retryOnVisible?:boolean}|undefined
      let draggableRosterWatermark=0
      type StepContinuation={expressionEdit?:ArgumentEdit;selectionRestored?:true;nativeDone?:true;displayAccepted?:true;step:StepRequest;document:vscode.TextDocument;version:number;sites:SourceSites;text:string;fingerprint:string;changed:boolean;timer?:ReturnType<typeof setTimeout>}
      let stepContinuation:StepContinuation|undefined
      const retireStepContinuation=()=>{clearTimeout(stepContinuation?.timer);stepContinuation=undefined}
      const clearStepWatchdog=(step:StepRequest|undefined)=>{if(step?.watchdog!==undefined){clearTimeout(step.watchdog);delete step.watchdog}}
      const clearStepTimer=(step:StepRequest|undefined)=>{if(step?.timer!==undefined){clearTimeout(step.timer);delete step.timer}clearStepWatchdog(step)}
      let stepResyncOnShow=false
      let retainedDragDisplay:{request:number;fingerprint:string}|undefined
      type RetainedSourceVisual=Readonly<{scope:NativeSourceDisplayScope;document:vscode.TextDocument;text:string;file:string;files:PatternSnapshot['files']}>
      let retainedSourceVisual:RetainedSourceVisual|undefined
      type NativeDragCommit={request:number;generation:number;document:vscode.TextDocument;version:number;edits:readonly ArgumentEdit[];fingerprint:string;
        privateReuse?:{sites:SourceSites;plan:SelectivePlan};nativeDone?:true;candidate?:Extract<PreviewViewMessage,{type:'candidate'}>}
      let expectedDragCommit:NativeDragCommit|undefined
      let privateDragCommit:NativeDragCommit|undefined

      type CreationRequest={id:number;generation:number;point:CanvasPosition;state:'frame'|'preparing'|'verifying'|'claimed';prior:NonNullable<typeof published>;
        proposal?:{plan:CoordinatePointPlan;sites:SourceSites;readPlan?:SelectivePlan;fingerprint:string;file:string;document:vscode.TextDocument;version:number;text:string}}
      type CreationAnchor={document:vscode.TextDocument;position:VscodeSourceAuthoringPosition}
      type CreationRun={run:number;privateRead:boolean;started:boolean;displayGeneration:number;queue:CanvasPosition[];anchor?:CreationAnchor;previousPlan?:CoordinatePointPlan;inFlight?:CreationRequest;waiting?:{fingerprint:string;path:readonly string[];plan:CoordinatePointPlan}}
      type BaseChoice=Extract<PreviewViewMessage,{type:'pointConversionBaseChoice'}>
      type PointConversionRequest={
        targets?:typeof selectedTargets;canvasFocus:boolean;transition:boolean;tab:vscode.Tab|undefined
        listeners:vscode.Disposable[];choose?:(choice:BaseChoice|undefined)=>void
        id:number;generation:number;editor:vscode.TextEditor;version:number;anchor:number;active:number;to:PointOperation;prior:NonNullable<typeof published>;picker?:vscode.CancellationTokenSource;state:'frame'|'planning'|'picking'|'verifying'|'confirming'|'claimed';proposal?:{plan:PointConversionPlan|BaseConversionPlan;sites:SourceSites;fingerprint:string}}
      let pendingPointConversion:PointConversionRequest|undefined
      let restoreConversion:{fingerprint:string;paths:readonly (readonly string[])[]}|undefined
      let pointConversionModule:WebAssembly.Module|undefined
      let pointCreation:CreationRun|undefined
      type CreationCommit={run:number;request:number;generation:number;sites:SourceSites;readPlan?:SelectivePlan;plan:CoordinatePointPlan;document:vscode.TextDocument;version:number;edits:readonly ArgumentEdit[];fingerprint:string;path:readonly string[];authoring?:{id:number;offset:number};nativeDone?:true;observed?:true;candidate?:Extract<PreviewViewMessage,{type:'candidate'}>}
      let expectedPointCommit:CreationCommit|undefined
      // All outgoing renderer messages, including acknowledged requests,
      // carry the same renderer incarnation. A retired native tab renderer
      // must never receive a Step or draggable roster from its successor.
      const postMessage=(m:PreviewHostMessage)=>panel.webview.postMessage(previewInstance?{...m,previewInstance}:m)
      const post=(m:PreviewHostMessage)=>{
        if(disposed||!ready)return
        if(m.type==='invalidate'&&m.diagnostic){
          retainedSourceVisual=undefined
          pendingPreview=undefined
          if(retired||!vscode.workspace.isTrusted){rootDiscovery=undefined;previewArtifacts.retire();m={...m,retireArtifact:true}}
          else previewArtifacts.invalidate()
        }
        void postMessage(m)
      }
      const retireColdNavigation=(owner=coldNavigation,notify=true,failed=false,close=false)=>{
        if(!owner||coldNavigation!==owner)return
        coldNavigation=undefined
        if(owner.prior.readPlan){
          if(close)compiler.retireColdComputedProbeSession(owner.prior.readPlan,owner.intent.predecessor)
          else compiler.retireColdComputedProbe(owner.prior.readPlan,owner.intent)
        }
        if(!failed&&pendingNavigation===owner.request)pendingNavigation=undefined
        if(notify)post({type:'cancelColdProbe',generation:owner.generation,request:owner.request.id,intent:owner.intent,...(failed?{failed:true as const}:{})})
      }
      const postOrdinaryPreview=(proposal:NonNullable<typeof pendingPreview>,artifact:Extract<PreviewHostMessage,{type:'preview'}>['artifact'])=>{
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'previewArtifactObserved',generation:proposal.generation,phase:artifact.seed?'seed':'reference',bytes:artifact.seed?.length??0})
        post({...proposal,artifact})
      }
      const creationObservation=(run:number,state:string,diagnostic?:string)=>{
        if(nativeHistory)refreshPending()
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'pointCreationStatus',generation,run,state,...(diagnostic?{diagnostic}:{})})
      }
      const finishPointCreation=(diagnostic?:string)=>{
        const mode=pointCreation
        if(!mode)return
        creationObservation(mode.run,'finished',diagnostic)
        if(expectedPointCommit?.authoring)sourcePositions.rejectCommandOwnedEdit(expectedPointCommit.authoring.id)
        pointCreation=undefined
        // Once the native change is observed, finishing the tool only ends
        // its queue. The committed document still needs a current Canvas.
        if(!expectedPointCommit?.observed)expectedPointCommit=undefined
        mode.queue=[]
        post({type:'finishPointCreation',generation,run:mode.run,...(diagnostic?{diagnostic}:{})});refreshContext()
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const finishPointConversion=(request:PointConversionRequest|undefined=pendingPointConversion,diagnostic?:string)=>{
        if(!request||pendingPointConversion!==request)return
        pendingPointConversion=undefined;refreshPending()
        if(context.extensionMode===vscode.ExtensionMode.Test)testPointConversionDecisions=[]
        for(const listener of request.listeners)listener.dispose()
        request.choose?.(undefined);request.picker?.cancel();post({type:'finishPointConversion',generation,request:request.id})
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'pointConversionStatus',generation,request:request.id,state:'finished',...(diagnostic?{diagnostic}:{})})
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const invalidate=(retainNumericDrag?:number,retainPointCreation?:number,retainPick?:{request:number;sourceFingerprint:string},reusePointCreation?:{run:number;request:number;sourceFingerprint:string},reuseSelectiveDrag?:{request:number;sourceFingerprint:string},retainPrivateDraft?:PrivateDraftRecord,paintRefresh=false,paintMotion?:number,sourceVisual?:RetainedSourceVisual)=>{retainedSourceVisual=sourceVisual;retireColdNavigation();privateDraft=retainPrivateDraft;finishPointConversion();if(pointCreation?.run!==retainPointCreation)finishPointCreation();if(expectedPointCommit?.observed&&!reusePointCreation)expectedPointCommit=undefined;clearStepTimer(pendingStep);clearStepTimer(pendingDrag?.step);if(retainNumericDrag===undefined||!stepContinuation?.changed||stepContinuation.fingerprint!==retainedDragDisplay?.fingerprint)retireStepContinuation();if(retainNumericDrag!==retainedDragDisplay?.request)retainedDragDisplay=undefined;generation++;numericPublication=undefined;numericCanvasState=undefined;retirePaintSourceIntent();paintSourceRefresh=undefined;rootDiscovery=undefined;previewArtifacts.invalidate();pendingPreview=undefined;if(pendingPick?.argument.marker)markers.select(pendingPick.editor);cachedDraft=undefined;admitted=undefined;published=undefined;selectedTargets=[];selectionAvailable=false;instanceSelectionAvailable=false;rangeSelectionAvailable=false;pendingNavigation=undefined;pendingInspection=undefined;pendingPick=undefined;pendingCopy=undefined;pendingStep=undefined;pendingDrag=undefined;pendingDraggableRoster=undefined;draggableRosterWatermark=0;expectedDragCommit=undefined;privateDragCommit=undefined;refreshContext();latestObservation=undefined;post({type:'invalidate',generation,...(sourceVisual?{retainNativeSource:sourceVisual.scope}:{}),...(pairedCapture&&pairedSourceChange?.version===document.version?{pairedSourceVersion:document.version}:{}),...(paintRefresh?{paintRefresh:true as const}:{}),...(paintMotion===undefined?{}:{paintMotion}),...(retainPrivateDraft?{retainPrivateDraft:retainPrivateDraft.scope}:{}),...(reuseSelectiveDrag?{reuseSelectiveDrag}:{}),...(retainPick?{retainPick}:{}),...(reusePointCreation?{reusePointCreation}:{}),...(retainNumericDrag===undefined?{}:{retainNumericDrag}),...(retainPointCreation===undefined?{}:{retainPointCreation})});clearTimeout(timer);timer=undefined}
      const privateBufferPaths=(prior:NonNullable<typeof admitted>)=>{
        const paths=new Set(prior.snapshot.files.map(file=>file.path))
        return new Map(vscode.workspace.textDocuments.filter(doc=>!doc.isClosed&&doc.uri.scheme==='file')
          .map(doc=>[relative(root,canonicalPath(doc.uri)).split(sep).join('/'),doc] as const)
          .filter(([file])=>paths.has(file)))
      }
      const privateDraftBuffersCurrent=(record:PrivateDraftRecord)=>{
        const current=privateBufferPaths(record.prior)
        return current.size===record.buffers.size&&[...record.buffers].every(([file,buffer])=>
          current.get(file)===buffer.doc&&!buffer.doc.isClosed&&buffer.doc.version===(buffer.doc===record.document?record.scope.version:buffer.version))
      }
      const privateDraftCurrent=(record:PrivateDraftRecord|undefined=privateDraft)=>{
        if(!record||record!==privateDraft||record.scope.generation!==generation||lastAccepted!==record.prior||
          disposed||retired||!vscode.workspace.isTrusted||!panel.visible||record.editor.selections.length!==1||!vscode.window.visibleTextEditors.includes(record.editor)||!privateDraftBuffersCurrent(record))return false
        try{return compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===record.scope.draft.sourceFingerprint}catch{return false}
      }
      const privateDraftRemoval=(event:vscode.TextDocumentChangeEvent|undefined):PrivateDraftRecord|undefined=>{
        const prior=lastAccepted,captured=acceptedPrivateBuffers
        if(!selectiveRead||!event||event.contentChanges.length!==1||!prior?.readPlan||!prior.readSites||prior!==published||
          prior.generation!==generation||captured?.prior!==prior||sourceEditor?.document!==event.document||sourceEditor.selections.length!==1||!vscode.workspace.isTrusted||
          !panel.visible||pendingPick||pendingDrag||pendingStep||pointCreation||freshLedger)return
        const doc=event.document,file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
        const old=captured.buffers.get(file),change=event.contentChanges[0]!
        if(old?.doc!==doc||doc.version!==old.version+1||!/^\s*$/u.test(change.text)||change.rangeLength===0)return
        try{
          const fresh=snapshot(String(generation+1)),identity=compiler.inspectPatternIdentity(fresh,entry)
          const hole=compiler.inspectPrivateReferenceDraftRemoval(prior.readPlan,prior.snapshot,fresh,entry,{...identity,trusted:true},file)
          if(!hole||hole.argument.value.start!==change.rangeOffset||
            hole.argument.value.end-hole.argument.value.start!==change.rangeLength||hole.whitespace!==change.text)return
          const removed=prior.snapshot.files.find(source=>source.path===file)?.text.slice(hole.argument.value.start,hole.argument.value.end)
          if(removed===undefined)return
          const record:PrivateDraftRecord={prior,editor:sourceEditor,document:doc,buffers:captured.buffers,scope:{prior:prior.readPlan.identity,draft:identity,
            predecessor:generation,generation:generation+1,version:doc.version,file,site:hole.target.id,role:hole.argument.role,
            hole:{start:hole.argument.value.start,end:hole.argument.value.start+hole.whitespace.length},holeText:hole.whitespace,removed}}
          return privateDraftBuffersCurrent(record)?record:undefined
        }catch{return undefined}
      }
      // One compiler-issued proof for the current revision and selected slot.
      // This is display-only custody; ordinary navigation still needs published.
      const inspectDraft=(editor:vscode.TextEditor,fresh:PatternSnapshot,identity:ReturnType<Compiler['inspectPatternIdentity']>,file:string,start:number,end:number):DraftProof=>{
        const prior=lastAccepted
        if(freshLedger&&!ledgerCurrent(freshLedger))retireFresh()
        const eligible=prior?.sites&&prior.generation<generation&&blockedDraftPredecessor!==prior.generation
        if(!eligible)return {hole:undefined,inserted:undefined}
        const cached=cachedDraft
        if(!freshLedger&&cached?.generation===generation&&cached.predecessor===prior.generation&&cached.fingerprint===identity.sourceFingerprint
          &&cached.document===editor.document&&cached.version===editor.document.version&&cached.file===file&&cached.start===start&&cached.end===end)return cached.proof
        const authority={...identity,trusted:true},selection={start,end}
        const hole=!freshLedger&&start===end?compiler.inspectReferenceDraftHole(prior.sites!,prior.snapshot,fresh,entry,authority,file,start):undefined
        const freshProof=!hole&&!freshLedger?.changes?compiler.inspectFreshReferenceDraft(prior.sites!,prior.snapshot,fresh,entry,authority,file,selection):undefined
        const existingProof=!hole&&(!freshLedger||freshLedger.changes)?compiler.inspectExistingReferenceDraft(prior.sites!,prior.snapshot,fresh,entry,authority,file,selection,freshLedger?.changes):undefined
        const proof={hole,inserted:freshProof&&existingProof?undefined:freshProof??existingProof}
        if(!freshLedger)cachedDraft={generation,fingerprint:identity.sourceFingerprint,document:editor.document,version:editor.document.version,file,start,end,predecessor:prior.generation,proof}
        return proof
      }
      const showDraft=(predecessor:number)=>{retainedSourceVisual=undefined;post({type:'showReferenceDraft',generation,predecessor})}
      const showVerifiedDraft=(fresh:PatternSnapshot,identity:ReturnType<Compiler['inspectPatternIdentity']>)=>{
        const editor=sourceEditor,prior=lastAccepted
        if(privateDraft&&privateDraftCurrent()&&identity.sourceFingerprint===privateDraft.scope.draft.sourceFingerprint){
          showDraft(privateDraft.scope.predecessor);return true
        }
        if(!editor||editor.document.isClosed||!prior?.sites||prior.generation>=generation||pendingPick||freshLedger||!vscode.workspace.isTrusted)return false
        try{
          const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
          const start=editor.document.offsetAt(editor.selection.start),end=editor.document.offsetAt(editor.selection.end)
          const text=fresh.files.find(source=>source.path===file)?.text
          if(text===undefined||!/^\s*$/u.test(text.slice(start,end)))return false
          // Ordinary typing in a token is not an empty reference slot.
          // Avoid even the draft parser in the common caret-in-token case;
          // punctuation, comments and whitespace still go through the exact proof.
          if(start===end&&(/\p{ID_Continue}/u.test(text[start-1]??'')||/\p{ID_Continue}/u.test(text[start]??'')))return false
          const {hole,inserted}=inspectDraft(editor,fresh,identity,file,start,end)
          if(!hole?.argument.referenceKind&&!inserted?.selected.referenceKind)return false
          showDraft(prior.generation);return true
        }catch{return false}
      }
      const run=async(id:number)=>{
        let attempted:{snapshot:PatternSnapshot;identity:ReturnType<Compiler['inspectPatternIdentity']>}|undefined
        try{
          if(disposed||!ready||id!==generation||retired||pendingPick?.draft||freshLedger)return
          if(!vscode.workspace.isTrusted){retired=true;terminalPreviewFailure(id);post({type:'invalidate',generation:id,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
          const sourceVersion=document.version,current=snapshot(String(id))
          refreshPickSources()
          const identity=compiler.inspectPatternIdentity(current,entry)
          attempted={snapshot:current,identity}
          // A missing trailing positional argument can still be legal TS
          // syntax. Prove the actual blank before compiling or executing it,
          // not only after esbuild reports an error.
          if(showVerifiedDraft(current,identity))return
          const authority={...identity,trusted:true}
          const failure=context.extensionMode===vscode.ExtensionMode.Test&&paintSourceRefresh?.generation===id?testFailPaintRefresh:false
          if(failure)testFailPaintRefresh=false
          if(failure==='compiler')throw Error('Test-only paint Source compiler failure')
          const prepared=await compiler.preparePattern(current,entry,authority,{canvasPreview:true,...(selectiveRead?{selective:true,selectiveObserveSource:true}:{}),onCanvasDiscovery:data=>{
            if(!disposed&&!retired&&vscode.workspace.isTrusted&&id===generation&&document.version===sourceVersion&&data.file===entry.file&&data.sourceFingerprint===identity.sourceFingerprint)
              rootDiscovery={generation:id,version:sourceVersion,data}
          }})
          const pattern=failure==='worker'?{...prepared,bundle:prepared.bundle+'\n!@'}:prepared
          if(disposed||id!==generation||pendingPick?.draft||freshLedger)return
          if(!vscode.workspace.isTrusted){retired=true;terminalPreviewFailure(id);post({type:'invalidate',generation:id,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
          // Close the await gap using the actual buffers and disk contents,
          // even if a watcher or change event has not been delivered yet.
          const fresh=compiler.inspectPatternIdentity(snapshot(String(id)),entry)
          if(fresh.sourceFingerprint!==identity.sourceFingerprint){schedule();return}
          if(showVerifiedDraft(current,identity))return
          admitted={generation:id,sourceFingerprint:identity.sourceFingerprint,sites:pattern.sourceSites,readSites:selectiveRead?pattern.selective?.sourceObservationSites:undefined,readPlan:selectiveRead?pattern.selective:undefined,snapshot:current}
          const artifact=previewArtifacts.offer({generation:id,sourceFingerprint:identity.sourceFingerprint})
          if(!artifact)throw Error('Canvas webview artifact session is unavailable')
          pendingPreview={type:'preview',generation:id,authority,pattern,...(paintSourceRefresh?.generation===id&&paintSourceRefresh.fingerprint===identity.sourceFingerprint?{freshSource:true as const}:{})}
          postOrdinaryPreview(pendingPreview,artifact)
        }catch(error){
          const refuse=()=>{
            if(disposed||retired||id!==generation||pendingPick?.draft||freshLedger)return
            if(!vscode.workspace.isTrusted){retired=true;terminalPreviewFailure(id);post({type:'invalidate',generation:id,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
            // The selection can enter a genuine blank while asynchronous
            // compilation is rejecting. Recheck the exact same source and
            // latest selection on the failure path too.
            if(attempted){
              try{
                const fresh=compiler.inspectPatternIdentity(snapshot(String(id)),entry)
                if(fresh.sourceFingerprint!==attempted.identity.sourceFingerprint){schedule();return}
                if(showVerifiedDraft(attempted.snapshot,attempted.identity))return
              }catch{/* Actual source collection failure is a diagnostic. */}
            }
            terminalPreviewFailure(id);retireStepContinuation();post({type:'invalidate',generation:id,diagnostic:message(error)})
          }
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdCandidate&&attempted&&!disposed&&id===generation){
            heldCandidates.push(refuse)
            latestObservation={type:'referenceDraftFailurePending',generation:id}
          }else refuse()
        }
      }
      const nativeSourceVisualFor=(event:vscode.TextDocumentChangeEvent|undefined):RetainedSourceVisual|undefined=>{
        if(!event||!ready||retired||disposed||!panel.visible||!vscode.workspace.isTrusted||selectiveRead||pendingDrag||pendingStep||pendingPick||pendingCopy||
          pointCreation||pendingPointConversion||paintSourceRefresh||paintSourceIntent||privateDraft||freshLedger||expectedFreshWrite||writes.pending())return
        const doc=event.document
        if(doc.isClosed||!event.contentChanges.length)return
        const operation=event.reason===undefined?'step':event.reason===vscode.TextDocumentChangeReason?.Undo?'undo':
          event.reason===vscode.TextDocumentChangeReason?.Redo?'redo':undefined
        if(!operation)return
        const old=retainedSourceVisual,prior=published
        const file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
        let beforeText:string,beforeVersion:number|undefined
        if(old){
          if(old.document!==doc||old.file!==file)return
          beforeText=old.text;beforeVersion=old.scope.version
        }else{
          if(!prior?.sites||prior.paintOnly||lastAccepted!==prior||prior.generation!==generation)return
          const source=prior.snapshot.files.find(source=>source.path===file)
          if(!source)return
          beforeText=source.text
          // Reuse the already admitted exact open-buffer observation. The
          // native history event is not itself proof of the preceding
          // document instance or version, especially across ABA changes.
          const buffer=numericPublication?.prior===prior&&numericPublication.scope.generation===generation?numericPublication.buffers.get(file):undefined
          if(buffer?.doc===doc)beforeVersion=buffer.version
        }
        let text:string
        if(operation==='step'){
          const edit=observedStepEdit(event)
          if(!edit||doc.version!==edit.version||beforeText!==edit.beforeText||beforeVersion!==undefined&&beforeVersion!==edit.beforeVersion)return
          beforeVersion=edit.beforeVersion;text=edit.text
        }else{
          text=doc.getText()
          if(beforeVersion===undefined||doc.version!==beforeVersion+1||!text.trim()||!matchesNativeHistoryEdit(beforeText,text,event.contentChanges))return
        }
        const scope:NativeSourceDisplayScope={operation,predecessor:old?.scope.predecessor??generation,generation:generation+1,
          sourceFingerprint:old?.scope.sourceFingerprint??prior!.sourceFingerprint,documentUri:doc.uri.toString(),beforeVersion:beforeVersion!,version:doc.version}
        if(!continuesNativeSourceDisplay(scope,generation,old?.scope))return
        return old?{...old,scope,text}:{scope,document:doc,text,file,files:prior!.snapshot.files}
      }
      const schedule=(retainNumericDrag?:number,retainPointCreation?:number,sourceQuietUntil?:number,sourceEvent?:vscode.TextDocumentChangeEvent)=>{
        if(privateDraftCurrent())return
        // A save or disk notification can arrive after the exact native
        // transaction but before the ordinary publication. Retain only
        // the same committed fingerprint, never a later changed source.
        if(retainNumericDrag===undefined&&retainedDragDisplay&&vscode.workspace.isTrusted){
          try{if(compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===retainedDragDisplay.fingerprint)retainNumericDrag=retainedDragDisplay.request}catch{/* normal invalidation */}
        }
        if(retainPointCreation===undefined&&pointCreation?.waiting&&vscode.workspace.isTrusted&&!(pointCreation.privateRead&&sourceEvent?.contentChanges.length)){
          try{if(compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===pointCreation.waiting.fingerprint)retainPointCreation=pointCreation.run}catch{/* normal external invalidation */}
        }
        const retainedDraft=privateDraftRemoval(sourceEvent)
        const sourceVisual=retainNumericDrag===undefined&&retainPointCreation===undefined&&!retainedDraft?nativeSourceVisualFor(sourceEvent):undefined
        invalidate(retainNumericDrag,retainPointCreation,undefined,undefined,undefined,retainedDraft,false,undefined,sourceVisual);if(!ready||retired)return
        if(!vscode.workspace.isTrusted){retired=true;post({type:'invalidate',generation,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
        if(freshLedger&&ledgerCurrent(freshLedger)){showDraft(freshLedger.predecessor);return}
        const id=generation;timer=setTimeout(()=>{void run(id)},Math.max(50,(sourceQuietUntil??0)-Date.now()))
      }
      const current=(reschedule=true,allowReadOnly=false)=>{
        if(disposed||retired||!panel.visible||published?.paintOnly||(!published?.sites&&!(allowReadOnly&&published?.readSites))||published.generation!==generation||!vscode.workspace.isTrusted)return false
        try{
          const identity=compiler.inspectPatternIdentity(snapshot(String(generation)),entry)
          if(identity.sourceFingerprint!==published.sourceFingerprint){if(reschedule)schedule();return false}
          return true
        }catch{if(reschedule)schedule();return false}
      }
      // Explicit foreign edit intent only. A destination's own entry can
      // be opened, but never inherit the old proposal, selection or pointer.
      const switchForeignCanvas=async(file:string,predecessor:NonNullable<typeof published>,requestCurrent:()=>boolean,retire:()=>void,knownDocument?:vscode.TextDocument)=>{
        const serial=++foreignNavigationSerial,openSerial=opening,originVersion=document.version,originGeneration=generation
        const originTab=vscode.window.tabGroups.activeTabGroup.activeTab,originEditor=vscode.window.activeTextEditor
        const originSelection=originEditor?.selection,selectionScope=JSON.stringify(selectedTargets),originSequence=sequence,priorDrag=pendingDrag,originSelectionRevision=foreignSelectionRevision
        const lease=createForeignNavigationLease(),cancel=lease.retire
        let targetDoc:vscode.TextDocument|undefined,targetReader:ReturnType<typeof canvasSourceReader>|undefined,targetSelection:vscode.Selection|undefined,expectedOpenToken:number|undefined,missingEntry=false
        const bufferVersions=new Map<vscode.TextDocument,number>()
        const relevantPath=(uri:vscode.Uri)=>uri.scheme==='file'&&(reader.tracked.has(canonicalPath(uri))||!!targetReader&&targetReader.tracked.has(targetReader.canonicalPath(uri)))
        const rememberBuffers=()=>{for(const doc of vscode.workspace.textDocuments)if(relevantPath(doc.uri))bufferVersions.set(doc,doc.version)}
        rememberBuffers()
        const activeOwner=():NavigationOwner=>{
          const tab=vscode.window.tabGroups.activeTabGroup.activeTab
          if(targetDoc&&tab?.input instanceof vscode.TabInputCustom&&nativeHistory?.owns(tab.input,targetDoc))return 'targetCanvas'
          if(targetDoc&&tab?.input instanceof vscode.TabInputText&&tab.input.uri.toString()===targetDoc.uri.toString()&&lease.phase()!=='origin')return 'targetSource'
          return tab===originTab?'origin':'other'
        }
        const originSelectionCurrent=()=>foreignSelectionRevision===originSelectionRevision&&JSON.stringify(selectedTargets)===selectionScope
        const observeTab=()=>{lease.observe(activeOwner(),originSelectionCurrent())}
        // Evaluate the old selection before the renderer publishes a changed
        // roster. An exact observed target Source tab can latch the handoff;
        // any actual origin selection change before handoff retires it.
        const selectionFence=()=>{
          if(!lease.current())return
          if(!lease.observe(activeOwner(),originSelectionCurrent()))return
          if(lease.requiresOriginSelection())cancel()
        }
        foreignSelectionFence=selectionFence
        const navigationSubscriptions:vscode.Disposable[]=[
          vscode.window.onDidChangeWindowState(state=>{if(!state.focused)cancel()}),
          vscode.window.tabGroups.onDidChangeTabs(observeTab),vscode.window.tabGroups.onDidChangeTabGroups(observeTab),
          vscode.window.onDidChangeActiveTextEditor(editor=>{
            if(lease.phase()==='origin'&&editor!==originEditor||lease.phase()!=='origin'&&editor&&editor!==originEditor&&editor.document!==targetDoc)cancel()
            // The actual active tab is authoritative for monotonic handoff.
            // Editor notification order may precede the native tab event.
            observeTab()
          }),
          vscode.window.onDidChangeTextEditorSelection(event=>{
            if(lease.phase()==='origin'&&event.textEditor===originEditor&&(!originSelection||event.selections.length!==1||!event.selections[0]?.isEqual(originSelection)))cancel()
            if(targetSelection&&event.textEditor.document===targetDoc&&(event.selections.length!==1||!event.selections[0]?.isEqual(targetSelection)))cancel()
          }),
          vscode.workspace.onDidChangeTextDocument(event=>{if(relevantPath(event.document.uri)&&(event.contentChanges.length||bufferVersions.has(event.document)&&event.document.version!==bufferVersions.get(event.document)))cancel()}),
          vscode.workspace.onDidCloseTextDocument(closed=>{if(relevantPath(closed.uri))cancel()})
        ]
        const watchRoots=new Set<string>()
        const watch=(path:string)=>{
          if(watchRoots.has(path))return
          watchRoots.add(path)
          const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path),'**/*.{ts,mts,js,mjs}'))
          const changed=(uri:vscode.Uri)=>{if(relevantPath(uri))cancel()}
          navigationSubscriptions.push(watcher,watcher.onDidChange(changed),watcher.onDidCreate(changed),watcher.onDidDelete(changed))
        }
        watch(root)
        const sourceCurrent=()=>{
          if(!lease.current()||disposed||retired||sequence!==originSequence||lease.requiresOriginSelection()&&!originSelectionCurrent()||serial!==foreignNavigationSerial||opening!==(expectedOpenToken??openSerial)||generation!==originGeneration||document.version!==originVersion||
            published!==predecessor||lastAccepted!==published||writes.pending()||pointCreation||pendingPointConversion||pendingPick||pendingCopy||pendingStep||expectedDragCommit||expectedPick||expectedPointCommit||
            pendingDrag!==undefined&&pendingDrag!==priorDrag||!vscode.workspace.isTrusted||!vscode.window.state.focused)return false
          for(const [doc,version] of bufferVersions)if(doc.isClosed||doc.version!==version||!vscode.workspace.textDocuments.includes(doc))return false
          try{return compiler.inspectPatternIdentity(reader.snapshot('foreign-origin-current'),entry).sourceFingerprint===predecessor.sourceFingerprint}catch{return false}
        }
        const originCurrent=()=>sourceCurrent()&&lease.phase()==='origin'&&JSON.stringify(selectedTargets)===selectionScope&&
          vscode.window.tabGroups.activeTabGroup.activeTab===originTab&&vscode.window.activeTextEditor===originEditor&&
          (!originEditor||originEditor.selections.length===1&&!!originSelection&&originEditor.selection.isEqual(originSelection))
        type Target={reader:ReturnType<typeof canvasSourceReader>;version:number;fingerprint:string;entryNames:readonly string[]}
        const destinationCurrent=(doc:vscode.TextDocument,target:Target)=>{
          if(!sourceCurrent()||doc===document||doc!==targetDoc||doc.isClosed||doc.version!==target.version||!nativeCanvasWritePermissionIsCurrent(doc))return false
          try{
            const next=target.reader.snapshot('foreign-history-current')
            return compiler.inspectPatternIdentity(next,{file:target.reader.entryFile,exportName:target.entryNames[0]!}).sourceFingerprint===target.fingerprint
          }catch{return false}
        }
        const navigated=await navigateForeignCanvas<vscode.TextDocument,Target>({
          originCurrent,requestCurrent,
          resolve:async()=>{
            if(file===entry.file)return
            const filename=regular(resolve(root,...file.split('/')),root),doc=knownDocument??await reader.openDocument(file)
            if(!originCurrent()||doc===document||canonicalPath(doc.uri)!==filename||doc.getText()!==predecessor.snapshot.files.find(source=>source.path===file)?.text||!nativeCanvasWritePermissionIsCurrent(doc))return
            const destinationReader=canvasSourceReader(doc,compiler),snapshot=destinationReader.snapshot('foreign-history-target'),entries=compiler.inspectCanvasEntries(snapshot,destinationReader.entryFile)
            if(!entries.length){missingEntry=true;return}
            targetDoc=doc;targetReader=destinationReader;watch(destinationReader.root)
            // Never refresh prior origin versions. Only newly discovered
            // target buffers join the same continuous lease.
            for(const opened of vscode.workspace.textDocuments)if(relevantPath(opened.uri)&&!bufferVersions.has(opened))bufferVersions.set(opened,opened.version)
            return {doc,entry:{reader:destinationReader,version:doc.version,entryNames:entries,fingerprint:compiler.inspectPatternIdentity(snapshot,{file:destinationReader.entryFile,exportName:entries[0]!}).sourceFingerprint}}
          },destinationCurrent,
          retire,
          activate:async doc=>{
            if(!lease.startSourceTransition())return false
            if(activeEntryEditor()?.document!==doc){
              const column=vscode.window.visibleTextEditors.find(editor=>editor.document===doc)?.viewColumn??sourceColumn
              await vscode.window.showTextDocument(doc,{viewColumn:column,preview:false,preserveFocus:false})
            }
            const editor=activeEntryEditor()
            if(editor?.document!==doc||editor.selections.length!==1||!lease.observe(activeOwner(),originSelectionCurrent())||!sourceCurrent())return false
            targetSelection=editor.selection
            return true
          },
          open:async(doc,target)=>{
            if(!destinationCurrent(doc,target)||activeEntryEditor()?.document!==doc)return false
            const custody:ForeignOpenCustody={
              begin:(opened,token)=>{
                if(opened!==doc||token!==openSerial+1||!lease.beginNativeOpen())return false
                expectedOpenToken=token;return destinationCurrent(doc,target)
              },
              current:()=>destinationCurrent(doc,target),
              beforeReveal:()=>destinationCurrent(doc,target)&&lease.beginReveal(),
              ...(['focus','dependency'].includes(process.env.NUI_TS_FOREIGN_HISTORY_HOLD??'')&&process.env.NUI_TS_CANVAS_TEST_ROOT?{
                holdForeignResolve:async()=>{
                  // Exact isolated test-only provider receipt, never an
                  // artificial tab or document identity or edit grant.
                  const folder=process.env.NUI_TS_CANVAS_TEST_ROOT!,held=join(folder,'foreign-open-held'),released=join(folder,'foreign-open-release')
                  writeFileSync(held,'native provider resolve reached')
                  const deadline=Date.now()+10000
                  while(!existsSync(released)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20))
                  if(!existsSync(released))throw Error('Foreign native provider hold not released')
                }
              }:{}),
              awaitActivation:panel=>new Promise<boolean>(resolve=>{
                if(!destinationCurrent(doc,target)){cancel();resolve(false);return}
                let done=false,timer:ReturnType<typeof setTimeout>|undefined
                const listeners:vscode.Disposable[]=[]
                const finish=(success:boolean)=>{if(done)return;done=true;clearTimeout(timer);for(const item of listeners.splice(0))item.dispose();resolve(success)}
                const check=()=>{
                  if(!destinationCurrent(doc,target)){cancel();finish(false);return}
                  if(panel.active&&nativeHistory?.owns(vscode.window.tabGroups.activeTabGroup.activeTab?.input,doc)&&lease.observe('targetCanvas'))finish(lease.complete())
                }
                listeners.push(panel.onDidChangeViewState(check),panel.onDidDispose(()=>{cancel();finish(false)}),
                  vscode.window.tabGroups.onDidChangeTabs(check),vscode.window.tabGroups.onDidChangeTabGroups(check),lease.onRetired(()=>finish(false)))
                // Failure bound only: no delayed/replayed gesture or extra
                // focus call if native activation is not actually observed.
                if(!done)timer=setTimeout(()=>{cancel();finish(false)},5000)
                check()
              })
            }
            // Existing explicit Open owns multiple-entry choice and final
            // graph/URI/version checks. Watchers remain through activation.
            await open(doc,undefined,custody)
            return lease.phase()==='completed'&&sessions.get(doc.uri.toString())?.rootDocument===doc&&sessions.get(doc.uri.toString())?.active()===true
          }
        })
        const reportMissing=missingEntry&&sourceCurrent()
        if(foreignSelectionFence===selectionFence)foreignSelectionFence=undefined
        for(const listener of navigationSubscriptions)listener.dispose()
        lease.retire()
        if(navigated){
          noteCommand('native-history:foreign-canvas-opened')
          void vscode.window.showInformationMessage(vscode.env.language.startsWith('ja')?'編集先の Canvas で編集してください。':'Continue editing in the destination Canvas.')
        }else{
          noteCommand('native-history:foreign-canvas-refused')
          if(reportMissing)void vscode.window.showInformationMessage(vscode.env.language.startsWith('ja')?'編集先のファイルに Canvas がありません。':'The destination file has no Canvas preview.')
        }
      }
      // A cached paint frame is current visual data, not current author
      // evidence. Retain only the user's invocation and exact current path
      // names (not old occurrences) across a forced actual Source preview.
      const refreshPaintSource=(kind:PaintSourceIntent['kind'],editor?:vscode.TextEditor,extra?:Pick<PaintSourceIntent,'motion'|'direction'|'layer'|'layerOriginGeneration'>)=>{
        if(paintSourceIntent){if(kind==='step'&&paintSourceIntent.kind==='step')return true;retirePaintSourceIntent();if(extra?.motion)post({type:'paintMotionCancel',generation,gesture:extra.motion.gesture});return true}
        if(!published?.paintOnly||lastAccepted!==published)return false
        if(disposed||retired||!panel.visible||!vscode.workspace.isTrusted||pendingPick||pendingCopy||pendingDrag||pendingStep||pointCreation)return true
        const fingerprint=published.sourceFingerprint
        try{
          if(compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint!==fingerprint){schedule();return true}
          if(editor&&(editor.document.isClosed||editor.selections.length!==1||vscode.window.activeTextEditor!==editor))return true
          const paths=selectedTargets.map(row=>[...row.path])
          if((kind==='copy'||kind==='definition')&&(!panel.active||paths.length!==1)){void vscode.window.showInformationMessage('Select geometry in the current Canvas before refreshing Source.');return true}
          const copyEditor=kind==='copy'||kind==='motion'?sourceEditor:undefined
          if(kind==='copy'&&(!copyEditor||copyEditor.document.isClosed||copyEditor.selections.length!==1))return true
          const copyContext=copyEditor?{editor:copyEditor,version:copyEditor.document.version,selection:copyEditor.selection}:undefined
          cancelPaintSourceIntent()
          invalidate(undefined,undefined,undefined,undefined,undefined,undefined,true,extra?.motion?.gesture)
          paintSourceRefresh={generation,fingerprint}
          paintSourceIntent={generation,fingerprint,kind,...extra,...(copyContext?{copyContext}:{}),...(editor?{editor,version:editor.document.version,selection:editor.selection}:{}),paths}
          cancelActivePaintSourceIntent=retirePaintSourceIntent
          void vscode.commands.executeCommand('setContext','nuinuiCAD.tsCanvasPaintSourceIntentPending',true)
          void run(generation)
        }catch{schedule()}
        return true
      }
      const privateCreationCurrent=(prior:typeof published)=>!!selectiveRead&&!prior?.sites&&!!prior?.readPlan&&privateCreationPlan(prior.readPlan)&&!!prior.readSites&&!prior.paintOnly
      const creationPublicationAvailable=(prior:typeof published)=>!!prior?.sites||privateCreationCurrent(prior)
      const canCreatePoint=()=>!disposed&&!retired&&panel.active&&vscode.workspace.isTrusted&&creationPublicationAvailable(published)&&lastAccepted===published
        &&published?.generation===generation&&(!privateCreationCurrent(published)||vscode.window.state.focused)&&!pendingPick&&!pendingCopy&&!pendingDrag&&!pendingStep&&!pointCreation&&!expectedDragCommit
      const visibleCreationAnchor=():CreationAnchor|undefined=>{
        const editors=vscode.window.visibleTextEditors.filter(e=>e.document===document&&e.selections.length===1)
        const editor=editors.find(e=>e===sourceEditor)??(editors.length===1?editors[0]:undefined)
        if(!editor||document.isClosed)return
        const position=sourcePositions.sourceAuthoringPositionFor(document)
        if(position?.documentVersion===document.version)return {document,position}
        const at=editor.selection.active
        const initial={documentVersion:document.version,line:at.line,character:at.character}
        sourcePositions.setSourceAuthoringPosition(document,initial)
        return {document,position:initial}
      }
      const creationAnchorCurrent=(anchor:CreationAnchor)=>{
        const doc=anchor.document,position=sourcePositions.sourceAuthoringPositionFor(doc)
        return !doc.isClosed&&doc.version===anchor.position.documentVersion&&vscode.window.visibleTextEditors.some(e=>e.document===doc)
          &&position?.documentVersion===doc.version&&position.line===anchor.position.line&&position.character===anchor.position.character
      }
      const creationSourceAnchor=(mode:CreationRun)=>{
        const a=mode.anchor
        if(!a||!creationAnchorCurrent(a))return
        const offset=a.document.offsetAt(new vscode.Position(a.position.line,a.position.character))
        const checked=a.document.positionAt(offset)
        if(checked.line!==a.position.line||checked.character!==a.position.character)return
        return {file:entryFile,offset}
      }
      const beginPointCreation=()=>{
        finishPointConversion()
        if(!canCreatePoint()||!current(true,privateCreationCurrent(published)))return
        retireColdNavigation();pendingNavigation=undefined;pendingInspection=undefined;retireStepContinuation()
        const mode:CreationRun={run:++sequence,privateRead:privateCreationCurrent(published),started:false,displayGeneration:generation,queue:[],anchor:visibleCreationAnchor()}
        pointCreation=mode;creationObservation(mode.run,'starting');refreshContext();post({type:'startPointCreation',generation,run:mode.run})
      }
      const creationRequestCurrent=(mode:CreationRun,request:CreationRequest)=>pointCreation===mode&&mode.inFlight===request
        &&request.generation===generation&&request.prior===published&&panel.active&&(!mode.privateRead||vscode.window.state.focused)&&mode.privateRead===privateCreationCurrent(request.prior)&&(!mode.anchor||creationAnchorCurrent(mode.anchor))&&current(true,privateCreationCurrent(request.prior))
      const pumpPointCreation=()=>{
        const mode=pointCreation
        if(!mode?.started||mode.inFlight||mode.waiting||writes.pending()||!mode.queue.length||!panel.active||mode.privateRead&&!vscode.window.state.focused||lastAccepted!==published||!published||!creationPublicationAvailable(published)||!current(true,privateCreationCurrent(published)))return
        if(mode.anchor&&!creationAnchorCurrent(mode.anchor)){finishPointCreation('Source insertion position is stale.');return}
        const request:CreationRequest={id:++sequence,generation,point:mode.queue.shift()!,state:'frame',prior:published}
        mode.inFlight=request;creationObservation(mode.run,'requested frame');post({type:'requestPointCreationFrame',generation,run:mode.run,request:request.id})
      }
      const planPointCreation=async(raw:Extract<PreviewViewMessage,{type:'pointCreationFrame'}>)=>{
        const mode=pointCreation,request=mode?.inFlight
        if(!mode||!request||raw.run!==mode.run||raw.request!==request.id||raw.generation!==generation||request.state!=='frame'||!creationRequestCurrent(mode,request))return
        request.state='preparing';creationObservation(mode.run,'preparing')
        const prior=request.prior
        try{
          const authority={...compiler.inspectPatternIdentity(prior.snapshot,entry),trusted:true}
          const anchor=creationSourceAnchor(mode)
          if(mode.anchor&&!anchor){finishPointCreation('Source insertion position is stale.');return}
          const privateRead=privateCreationCurrent(prior)
          if(privateRead!==!!raw.privateRead||privateRead&&raw.sourceFingerprint!==prior.sourceFingerprint){finishPointCreation('Coordinate point source changed.');return}
          const evidence={outputs:raw.outputs,uses:raw.uses,geometry:raw.geometry}
          const plan=privateRead
            ?compiler.planSelectiveCoordinatePointCreation(prior.readPlan!,prior.snapshot,entry,authority,evidence,request.point.x,request.point.y,anchor,String(generation+1),mode.previousPlan)
            :compiler.planCoordinatePointCreation(prior.sites!,prior.snapshot,entry,authority,evidence,request.point.x,request.point.y,anchor,String(generation+1),mode.previousPlan)
          if(!plan){if(pointCreation===mode)finishPointCreation('No unique coordinate point creation scope in this Canvas.');return}
          const changed=plan.snapshot.files.filter(file=>file.text!==prior.snapshot.files.find(old=>old.path===file.path)?.text)
          if(changed.length!==1||plan.snapshot.files.length!==prior.snapshot.files.length){if(pointCreation===mode)finishPointCreation('Coordinate point creation source is ambiguous.');return}
          const file=changed[0]!,old=prior.snapshot.files.find(source=>source.path===file.path)
          if(!old){if(pointCreation===mode)finishPointCreation();return}
          const edits=[...plan.edits].sort((a,b)=>a.range.start-b.range.start)
          if(!edits.length||edits.some((edit,index)=>edit.range.start<0||edit.range.end>old.text.length||edit.range.start>edit.range.end||
            old.text.slice(edit.range.start,edit.range.end)!==edit.oldText||index>0&&(edits[index-1]!.range.end>edit.range.start||edits[index-1]!.range.start===edit.range.start))||
            [...edits].reverse().reduce((text,edit)=>text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end),old.text)!==file.text){if(pointCreation===mode)finishPointCreation();return}
          const document=nativeHistory?await reader.openDocument(file.path):await vscode.workspace.openTextDocument(vscode.Uri.file(regular(resolve(root,...file.path.split('/')),root)))
          if(!creationRequestCurrent(mode,request)||document.getText()!==old.text||vscode.workspace.fs.isWritableFileSystem(document.uri.scheme)===false){if(pointCreation===mode)finishPointCreation();return}
          const nextAuthority={...compiler.inspectPatternIdentity(plan.snapshot,entry),trusted:true}
          const privateCandidate=privateRead?await compiler.prepareSelectiveCoordinatePointCreation(plan,entry,nextAuthority):undefined
          const pattern=privateCandidate?.pattern??await compiler.prepareCoordinatePointCreation(plan,entry,nextAuthority)
          const readPlan=privateRead?pattern.selective:undefined
          const sites=privateRead?readPlan?.sourceObservationSites:pattern.sourceSites
          if(!creationRequestCurrent(mode,request)||!sites||privateRead&&(!readPlan||!!pattern.sourceSites)||document.getText()!==old.text){if(pointCreation===mode)finishPointCreation();return}
          request.proposal={plan,sites,...(readPlan?{readPlan}:{}),fingerprint:pattern.sourceFingerprint,file:file.path,document,version:document.version,text:file.text}
          request.state='verifying';creationObservation(mode.run,'verifying')
          post({type:'verifyPointCreation',generation,run:mode.run,request:request.id,pattern,authority:nextAuthority,...(privateCandidate?{privateScope:privateCandidate.scope}:{})})
        }catch(error){if(pointCreation===mode)finishPointCreation('Coordinate point creation: '+message(error))}
      }
      const verifyPointCreation=async(raw:Extract<PreviewViewMessage,{type:'pointCreationVerified'}>)=>{
        const mode=pointCreation,request=mode?.inFlight,proposal=request?.proposal
        if(!mode||!request||!proposal||raw.run!==mode.run||raw.request!==request.id||raw.generation!==generation||request.state!=='verifying'||!creationRequestCurrent(mode,request))return
        request.state='claimed';creationObservation(mode.run,'verifying result')
        try{
          const selected=raw.sourceFingerprint===proposal.fingerprint&&raw.outputs&&raw.uses&&raw.geometry
            ?proposal.readPlan
              ?raw.privateVerified===true?compiler.verifyPrivateCoordinatePointTransport(proposal.plan,proposal.sites,{outputs:raw.outputs,uses:raw.uses,geometry:raw.geometry}):undefined
              :raw.privateVerified===undefined?compiler.verifyCoordinatePointCreation(proposal.plan,proposal.sites,{outputs:raw.outputs,uses:raw.uses,geometry:raw.geometry}):undefined
            :undefined
          const doc=proposal.document
          if(!selected||!creationRequestCurrent(mode,request)||doc.version!==proposal.version||
            proposal.plan.edits.some(edit=>doc.getText().slice(edit.range.start,edit.range.end)!==edit.oldText)){if(pointCreation===mode)finishPointCreation('Coordinate point proposal does not match the current Canvas.');return}
          const change=new vscode.WorkspaceEdit()
          for(const edit of proposal.plan.edits)change.replace(doc.uri,new vscode.Range(doc.positionAt(edit.range.start),doc.positionAt(edit.range.end)),edit.newText)
          let authoring:{id:number;offset:number}|undefined
          if(mode.anchor&&proposal.plan.nextAnchor){
            const id=sourcePositions.beginCommandOwnedEdit({sessionToken:creationAnchorSession,document:doc,sourcePosition:mode.anchor.position})
            if(id===null){finishPointCreation('Source insertion position is stale.');return}
            authoring={id,offset:proposal.plan.nextAnchor.offset}
            sourcePositions.markCommandOwnedEdit(id)
          }else mode.anchor=undefined
          const commit:CreationCommit={run:mode.run,request:request.id,generation,sites:proposal.sites,...(proposal.readPlan?{readPlan:proposal.readPlan}:{}),plan:proposal.plan,document:doc,version:doc.version+1,edits:proposal.plan.edits,fingerprint:proposal.fingerprint,path:selected.path,...(authoring?{authoring}:{})}
          expectedPointCommit=commit
          creationObservation(mode.run,'applying edit');const applied=await submit('creation',doc,()=>vscode.workspace.applyEdit(change))
          if(expectedPointCommit!==commit){pumpPointCreation();return}
          if(!applied){finishPointCreation('Coordinate point could not be written.');expectedPointCommit=undefined;schedule();return}
          commit.nativeDone=true
          if(commit.candidate)admitCandidate(commit.candidate)
        }catch(error){
          if(pointCreation===mode)finishPointCreation('Coordinate point creation: '+message(error))
          if(expectedPointCommit?.run===mode.run&&expectedPointCommit.request===request.id){expectedPointCommit=undefined;schedule()}
        }
      }
      const pointConversionCurrent=(request:PointConversionRequest)=>{
        const editor=request.editor,doc=editor.document
        return pendingPointConversion===request&&request.generation===generation&&published===request.prior&&lastAccepted===published&&panel.visible&&
          !pointCreation&&!pendingPick&&!pendingCopy&&!pendingDrag&&!pendingStep&&!expectedDragCommit&&
          (request.canvasFocus?panel.active&&activeCanvas()===sessions.get(key):vscode.window.activeTextEditor===editor)&&
          vscode.window.tabGroups.activeTabGroup.activeTab===request.tab&&vscode.window.visibleTextEditors.includes(editor)&&
          !doc.isClosed&&doc.version===request.version&&editor.selections.length===1&&
          doc.offsetAt(editor.selection.anchor)===request.anchor&&doc.offsetAt(editor.selection.active)===request.active&&current()
      }
      const pointConversionOffer=(editor:vscode.TextEditor):PointConversionOffer|undefined=>{
        if(!published?.sites||published!==lastAccepted||!panel.visible||!current()||editor.document.isClosed)return
        const doc=editor.document,file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
        if(published.snapshot.files.find(f=>f.path===file)?.text!==doc.getText())return
        const selection={start:doc.offsetAt(editor.selection.start),end:doc.offsetAt(editor.selection.end)}
        const site=compiler.pointConversionSourceSite(published.sites,file,selection)
        const op=site?.operation
        return op==='point'||op==='offset'||op==='polar'?{operation:op,fingerprint:published.sourceFingerprint,generation,session:key}:undefined
      }
      const offerCache=new WeakMap<SourceSites,Map<string,boolean>>()
      const canConvertPoints=()=>{
        if(!panel.active||!selectionAvailable||!published?.sites||published!==lastAccepted||published.generation!==generation||pointCreation||pendingPick||pendingCopy||pendingDrag||pendingStep)return false
        const {sites,snapshot}=published
        let cache=offerCache.get(sites)
        if(!cache){cache=new Map();offerCache.set(sites,cache)}
        return selectedTargets.some(target=>{
          if(!target.site)return false
          if(!cache!.has(target.site))cache!.set(target.site,compiler.absolutePointBaseTargetOffer(sites,snapshot,target.site))
          return cache!.get(target.site)===true
        })
      }
      const requestPointConversion=(origin:vscode.TextEditor|undefined,to:PointOperation)=>{
        finishPointConversion()
        const targets=origin?undefined:selectedTargets
        const targetFile=targets&&published?.sites?.calls.find(c=>c.id===targets[0]?.site)?.file
        if(foreignHistory&&published?.sites&&lastAccepted===published&&!pointCreation&&!pendingPick&&!pendingCopy&&!pendingDrag&&!pendingStep&&!expectedDragCommit){
          const file=origin?relative(root,canonicalPath(origin.document.uri)).split(sep).join('/'):targetFile
          const exact=origin?!!pointConversionOffer(origin)&&origin.selections.length===1&&vscode.window.activeTextEditor===origin:targets?.length===1&&canConvertPoints()&&activeCanvas()===sessions.get(key)
          if(file&&file!==entry.file&&exact){
            const prior=published
            void switchForeignCanvas(file,prior,()=>origin?!!pointConversionOffer(origin)&&vscode.window.activeTextEditor===origin:canConvertPoints()&&activeCanvas()===sessions.get(key),()=>{},origin?.document)
            return
          }
        }
        const editors=origin?[origin]:vscode.window.visibleTextEditors.filter(e=>isTypeScriptCanvasSource(e.document)&&
          relative(root,canonicalPath(e.document.uri)).split(sep).join('/')===targetFile&&vscode.workspace.fs.isWritableFileSystem(e.document.uri.scheme)!==false)
        const editor=editors.find(e=>e===sourceEditor)??editors[0]
        if(!editor||targets&&(!canConvertPoints()||!targets.length||!panel.active||editor.selections.length!==1)){
          void vscode.window.showInformationMessage(vscode.env.language.toLowerCase().startsWith('ja')
            ?'対象の点を選択し、編集可能なソースを Canvas の隣に開いてください。'
            :'Select supported points and open their writable source beside Canvas.');return
        }
        if(pointCreation||pendingPick||pendingCopy||pendingDrag||pendingStep||expectedDragCommit||!panel.visible||!published?.sites||lastAccepted!==published||
          !current()||origin&&vscode.window.activeTextEditor!==editor||editor.selections.length!==1||vscode.workspace.fs.isWritableFileSystem(editor.document.uri.scheme)===false)return
        retireColdNavigation();pendingNavigation=undefined;pendingInspection=undefined;retireStepContinuation()
        const doc=editor.document,request:PointConversionRequest={targets,canvasFocus:!origin,transition:false,listeners:[],tab:vscode.window.tabGroups.activeTabGroup.activeTab,id:++sequence,generation,editor,version:doc.version,anchor:doc.offsetAt(editor.selection.anchor),active:doc.offsetAt(editor.selection.active),to,prior:published,state:'frame'}
        pendingPointConversion=request;refreshPending()
        const tabs=vscode.window.tabGroups
        const observe=()=>{
          const group=tabs.activeTabGroup,tab=group.activeTab
          if(request.state==='claimed'||tab===request.tab)return
          if(request.transition&&group.viewColumn===panel.viewColumn&&(nativeHistory?.owns(tab?.input,document)||tab?.input instanceof vscode.TabInputWebview&&
            (tab.input.viewType===viewType||tab.input.viewType==='mainThreadWebview-'+viewType))){
            request.tab=tab;request.transition=false;return
          }
          finishPointConversion(request)
        }
        request.listeners.push(tabs.onDidChangeTabs(observe),tabs.onDidChangeTabGroups(observe),
          vscode.window.onDidChangeWindowState(state=>{if(!state.focused&&request.state!=='claimed')finishPointConversion(request)}),
          vscode.window.onDidChangeVisibleTextEditors(editors=>{if(!editors.includes(editor)&&request.state!=='claimed')finishPointConversion(request)}))
        post({type:'requestPointConversionFrame',generation,request:request.id})
      }
      const planPointConversion=async(raw:Extract<PreviewViewMessage,{type:'pointConversionFrame'}>)=>{
        const request=pendingPointConversion
        if(!request||raw.request!==request.id||raw.generation!==generation||request.state!=='frame')return
        if(!pointConversionCurrent(request)){finishPointConversion(request);return}
        request.state='planning'
        try{
          const prior=request.prior,geometry=decodePointConversionGeometry(raw.geometry),inspections=decodePolarInspections(raw.inspections)
          if(raw.sourceFingerprint!==prior.sourceFingerprint||!geometry||!inspections||!raw.outputs||!raw.uses){finishPointConversion(request,'Current point conversion evidence is unavailable.');return}
          const editor=request.editor,doc=editor.document,file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
          const selection={start:Math.min(request.anchor,request.active),end:Math.max(request.anchor,request.active)}
          const authority={...compiler.inspectPatternIdentity(prior.snapshot,entry),trusted:true}
          // Only conversions involving polar values need the native isolated displacement witness.
          pointConversionModule??=new WebAssembly.Module(Uint8Array.from(wasm))
          const evidence={outputs:raw.outputs,uses:raw.uses,geometry,inspections}
          const targets=request.targets
          if(targets&&(!raw.selected||raw.selected.length!==targets.length||raw.selected.some((o,i)=>
            o.site!==targets[i]?.site||JSON.stringify(o.path)!==JSON.stringify(targets[i]?.path)))){
            finishPointConversion(request,'Canvas selection cannot be resolved exactly.');return
          }
          let plan:PointConversionPlan|BaseConversionPlan|undefined=targets?undefined:compiler.planPointConversion(prior.sites!,prior.snapshot,entry,authority,evidence,file,selection,request.to,pointConversionModule)
          if(!plan&&request.to!=='point'){
            const roster=compiler.pointConversionBaseCandidates(prior.sites!,prior.snapshot,entry,authority,evidence,targets?{outputs:raw.selected!}:{file,selection},request.to,pointConversionModule)
            if(roster?.skipped.length){
              const notice=vscode.env.language.toLowerCase().startsWith('ja')?'変換対象外のためスキップしました: ':'Skipped unsupported targets: '
              void vscode.window.showInformationMessage(notice+roster.skipped.map(o=>o.path.join('.')).join(', '))
            }
            if(roster?.candidates.length){
              const ja=vscode.env.language.toLowerCase().startsWith('ja')
              // Keep the planner's original receipt on the row, even for coincident points.
              const row=(candidate:BaseCandidate)=>({candidate,label:candidate.label,description:candidate.path?.join('.')??(ja?'非表示':'Hidden')})
              // One visible occurrence may have several distinct accessible
              // spellings. Keep all on the shared Pick menu without merging
              // coincident but different occurrences.
              const visibleByPath=new Map<string,{selected:SourceOutput;expressions:string[]}>()
              for(const candidate of roster.candidates){
                if(!candidate.path)continue
                const key=JSON.stringify(candidate.path)
                const selected=raw.outputs!.find(o=>sameReferenceOccurrence(o,candidate.occurrence)&&JSON.stringify(o.path)===key)
                if(!selected)continue
                const item=visibleByPath.get(key)
                if(item){if(!item.expressions.includes(candidate.expression))item.expressions.push(candidate.expression)}
                else visibleByPath.set(key,{selected,expressions:[candidate.expression]})
              }
              const visible=[...visibleByPath.values()]
              const rows:{candidate?:BaseCandidate;label:string;description?:string}[]=roster.candidates.map(row)
              if(visible.length)rows.unshift({label:ja?'Canvas で基準点を選択':'Select base point in Canvas'})
              const picker=new vscode.CancellationTokenSource()
              request.state='picking';request.picker=picker
              try{
                const options={matchOnDescription:true,placeHolder:ja?'基準点を選択':'Select a base point'}
                const picked=await nativeShowQuickPick(rows,options,picker.token)
                if(!picked||!pointConversionCurrent(request)){finishPointConversion(request);return}
                let candidate=picked.candidate
                if(!candidate){
                  const choice=await new Promise<BaseChoice|undefined>(resolve=>{
                    request.choose=resolve
                    if(!request.canvasFocus){
                      request.transition=true;request.canvasFocus=true;panel.reveal(panel.viewColumn)
                    }
                    post({type:'startPointConversionBasePick',generation,request:request.id,candidates:visible})
                  })
                  if(!choice||!pointConversionCurrent(request)){finishPointConversion(request);return}
                  // The shared Canvas Pick has already staged and explicitly
                  // confirmed one exact output occurrence and spelling.
                  const matches=roster.candidates.filter(c=>c.path&&sameReferenceOccurrence(choice.selected,c.occurrence)&&
                    JSON.stringify(choice.selected.path)===JSON.stringify(c.path)&&choice.preferredExpression===c.expression)
                  candidate=matches.length===1?matches[0]:undefined
                  if(!candidate||!pointConversionCurrent(request)){finishPointConversion(request);return}
                }
                request.state='planning'
                plan=compiler.planBaseConversion(candidate)
              }finally{
                request.picker=undefined;picker.dispose()
              }
            }
          }
          if(!plan){
            finishPointConversion(request,vscode.env.language.toLowerCase().startsWith('ja')
              ?'変換可能な点と共通の基準点を確認できませんでした。ソースは変更されていません。'
              :'No supported conversion with a proven common base. Source was not changed.')
            return
          }
          const old=prior.snapshot.files.find(f=>f.path===file),next=plan.snapshot.files.find(f=>f.path===file)
          if(!old||!next||doc.getText()!==old.text||plan.edits.some(e=>e.file!==file||e.range.start<0||e.range.end>old.text.length||old.text.slice(e.range.start,e.range.end)!==e.oldText)){finishPointConversion(request);return}
          const authorityAfter={...compiler.inspectPatternIdentity(plan.snapshot,entry),trusted:true}
          const pattern=await compiler.preparePattern(plan.snapshot,entry,authorityAfter,{canvasPreview:true})
          if(!pattern.sourceSites||!pointConversionCurrent(request)){finishPointConversion(request);return}
          request.proposal={plan,sites:pattern.sourceSites,fingerprint:pattern.sourceFingerprint};request.state='verifying'
          post({type:'verifyPointConversion',generation,request:request.id,pattern,authority:authorityAfter,wasm})
        }catch(error){finishPointConversion(request,'Point conversion: '+message(error))}
      }
      const verifyPointConversion=async(raw:Extract<PreviewViewMessage,{type:'pointConversionVerified'}>)=>{
        const request=pendingPointConversion,proposal=request?.proposal
        if(!request||!proposal||raw.request!==request.id||raw.generation!==generation||request.state!=='verifying')return
        if(!pointConversionCurrent(request)){finishPointConversion(request);return}
        try{
          const geometry=decodePointConversionGeometry(raw.geometry),inspections=decodePolarInspections(raw.inspections),plan=proposal.plan
          if(raw.sourceFingerprint!==proposal.fingerprint||!geometry||!inspections||!raw.outputs||!raw.uses){finishPointConversion(request,'Converted point could not be verified.');return}
          const evidence={outputs:raw.outputs,uses:raw.uses,geometry,inspections},doc=request.editor.document
          const verify=(confirmed:boolean)=>'witnesses' in plan
            ?plan.selected.length>0&&compiler.verifyBaseConversion(plan,proposal.sites,evidence,confirmed)?.length===plan.selected.length
            :compiler.verifyPointConversion(plan,proposal.sites,evidence,confirmed)
          // Prove the exact candidate before asking about numerical approximation.
          if(!verify(plan.requiresConfirmation)){finishPointConversion(request,'Conversion would change other geometry or its source references.');return}
          let confirmed=false
          if(plan.requiresConfirmation){
            const proofs='witnesses' in plan?plan.witnesses:[plan.polar]
            const approximate=proofs.map((p,i)=>({p,target:'witnesses' in plan?plan.selected[i]?.path.join('.'):undefined})).filter(({p})=>p?.requiresConfirmation)
            if(!approximate.length){finishPointConversion(request);return}
            for(const {p,target} of approximate){
              if(!p||!pointConversionCurrent(request)){finishPointConversion(request);return}
              const pair=(v:readonly number[])=>({x:v[0]!,y:v[1]!})
              request.state='confirming'
              if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'pointConversionStatus',generation,request:request.id,state:'confirming'})
              const testDecision=context.extensionMode===vscode.ExtensionMode.Test?testPointConversionDecisions.shift():undefined
              confirmed=testDecision===undefined?await confirmApproximatePointSource({status:'approximate',baseIntroduced:'witnesses' in plan?true:undefined,original:pair(p.original),rust:pair(p.proposed),reference:pair(p.reference)},
                vscode.env.language.toLowerCase().startsWith('ja'),request.editor,()=>pointConversionCurrent(request),request.canvasFocus,target)==='confirmed':testDecision&&pointConversionCurrent(request)
              if(!confirmed){if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'pointConversionStatus',generation,request:request.id,state:'cancelled'});finishPointConversion(request);return}
            }
          }
          if(!pointConversionCurrent(request)||!verify(confirmed)||
            plan.edits.some(edit=>doc.getText().slice(edit.range.start,edit.range.end)!==edit.oldText)){finishPointConversion(request);return}
          request.state='claimed'
          const change=new vscode.WorkspaceEdit()
          for(const edit of plan.edits)change.replace(doc.uri,new vscode.Range(doc.positionAt(edit.range.start),doc.positionAt(edit.range.end)),edit.newText)
          const restore={fingerprint:proposal.fingerprint,paths:selectedTargets.map(t=>t.path)}
          restoreConversion=restore
          const applied=await submit('conversion',doc,()=>vscode.workspace.applyEdit(change)).catch(error=>{
            if(restoreConversion===restore)restoreConversion=undefined
            throw error
          })
          if(!applied&&restoreConversion===restore)restoreConversion=undefined
          finishPointConversion(request,applied?undefined:'Point conversion could not be written.')
        }catch(error){finishPointConversion(request,'Point conversion: '+message(error))}
      }
      // Hidden retained panels can accept a fresh evaluation before their
      // view is visible. Keep only the current exact roster request and
      // defer its one read-only proof until the panel can receive it.
      const flushDraggableRoster=()=>{
        const request=pendingDraggableRoster
        if(!request||!panel.visible)return
        if(request.sending){request.retryOnVisible=true;return}
        if(!published||lastAccepted!==published||!current(true,selectiveRead))return
        if(request.raw.generation!==generation){pendingDraggableRoster=undefined;return}
        const prior=published
        try{
          if(request.paths===undefined){
            const identity=compiler.inspectPatternIdentity(prior.snapshot,entry),inspections=decodePolarInspections(request.raw.polarInspections)
            request.paths=prior.readPlan?[...compiler.selectiveCartesianRoster(prior.readPlan,prior.snapshot,entry,{...identity,trusted:true},request.raw.outputs),...compiler.selectivePolarRoster(prior.readPlan,prior.snapshot,entry,{...identity,trusted:true},request.raw.outputs,inspections??[]),...compiler.selectiveBetweenRoster(prior.readPlan,prior.snapshot,entry,{...identity,trusted:true},request.raw.outputs,inspections??[])]:compiler.inspectNumericDragRoster(prior.sites!,prior.snapshot,entry,{...identity,trusted:true},request.raw.outputs,inspections)
          }
          if(pendingDraggableRoster!==request||published!==prior||!current(true,selectiveRead))return
          const message={type:'draggableRoster' as const,generation,request:request.raw.request,paths:request.paths}
          request.sending=true
          const onFailure=()=>{if(pendingDraggableRoster===request){request.sending=false;if(request.retryOnVisible){request.retryOnVisible=false;flushDraggableRoster()}}}
          void postMessage(message).then(delivered=>{
            if(pendingDraggableRoster!==request)return
            request.sending=false
            if(delivered){
              if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({...message,type:'draggableRosterObserved'})
              pendingDraggableRoster=undefined
            }else onFailure()
          },onFailure)
        }catch{if(pendingDraggableRoster===request)pendingDraggableRoster=undefined}
      }
      const requestCurrent=(request:NavigationRequest)=>{
        if(pendingNavigation!==request||!current(true,true))return false
        if(request.kind==='definition')return panel.active
        const editor=request.editor!
        return vscode.window.activeTextEditor===editor&&editor.document.version===request.version
          &&editor.document.offsetAt(editor.selection.active)===request.offset
          &&editor.document.offsetAt(editor.selection.start)===request.selectionStart
          &&editor.document.offsetAt(editor.selection.end)===request.selectionEnd
      }
      const inspectionCurrent=(request:InspectionRequest)=>pendingInspection===request&&request.generation===generation
        &&published?.sourceFingerprint===request.fingerprint&&lastAccepted?.generation===generation&&current(false,true)
        &&vscode.window.activeTextEditor===request.editor&&request.editor.document.version===request.version&&!request.editor.document.isClosed
        &&request.editor.selections.length===1&&request.editor.document.offsetAt(request.editor.selection.anchor)===request.anchor
        &&request.editor.document.offsetAt(request.editor.selection.active)===request.active
      const requestInspection=(editor:vscode.TextEditor)=>{
        if(refreshPaintSource('inspection',editor))return
        finishPointConversion()
        pendingInspection=undefined
        if(pendingStep||stepContinuation||expectedDragCommit||pendingDrag||pendingPick||pendingCopy||!current(false,true)||lastAccepted?.generation!==generation
          ||editor!==vscode.window.activeTextEditor||editor.selections.length!==1){
          void vscode.window.showInformationMessage('Open one current Canvas preview before inspecting a value.');return
        }
        const doc=editor.document,file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
        const request:InspectionRequest={id:++sequence,generation,editor,version:doc.version,
          anchor:doc.offsetAt(editor.selection.anchor),active:doc.offsetAt(editor.selection.active),fingerprint:published!.sourceFingerprint}
        pendingInspection=request
        post({type:'inspectSource',generation,request:request.id,file,offset:request.active,
          selectionStart:doc.offsetAt(editor.selection.start),selectionEnd:doc.offsetAt(editor.selection.end)})
      }
      const receiveInspection=async(raw:Extract<PreviewViewMessage,{type:'inspectionResult'}>)=>{
        const request=pendingInspection
        if(!request||raw.request!==request.id||raw.generation!==request.generation||raw.sourceFingerprint!==request.fingerprint||!inspectionCurrent(request))return
        const query:InspectionQuery=raw.query
        const ja=vscode.env.language.startsWith('ja')
        const messageFor=(english:string,japanese:string)=>ja?japanese:english
        if(query?.status!=='ok'){
          pendingInspection=undefined
          const text=query?.status==='ambiguous'?messageFor('Multiple evaluated occurrences. Select the intended geometry in Canvas.','実行個体が複数あります。Canvasで対象の図形を選択してください。')
            :query?.status==='not-executed'?messageFor('This source value was not evaluated in the current Canvas.','現在のCanvasではこの値は評価されていません。')
            :messageFor('No current evaluated value for this location.','この位置には現在の計算結果がありません。')
          void vscode.window.showInformationMessage(text);return
        }
        const valid=(row:InspectionRow)=>row&&typeof row.role==='string'&&row.role.length<=128&&typeof row.copy==='string'&&row.copy.length<=128&&row.value===row.copy&&(row.unit==='mm'||row.unit==='deg'||row.unit==='none')
        if(!Array.isArray(query.rows)||!query.rows.length||query.rows.length>12||!query.rows.every(valid)){pendingInspection=undefined;return}
        const choices=query.rows.map(row=>publishableResult({valueLabel:row.value+(row.unit==='deg'?'°':row.unit==='mm'?' mm':''),explanation:row.role,rawCopy:row.copy}))
        try{
          const choice=await nativeShowQuickPick(choices,{title:messageFor('Evaluation Result','計算結果'),placeHolder:messageFor('Select a value to copy','コピーする値を選択'),matchOnDescription:true})
          if(choice&&choices.includes(choice)&&inspectionCurrent(request)){
            if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'inspectionCopied',generation,request:request.id,copy:choice.copy})
            else await vscode.env.clipboard.writeText(choice.copy)
          }
        }finally{if(pendingInspection===request)pendingInspection=undefined}
      }
      const requestReveal=(editor:vscode.TextEditor)=>{
        if(refreshPaintSource('reveal',editor))return
        finishPointConversion()
        if(cancelCompetingStep())return
        if(pointCreation||expectedDragCommit||pendingDrag||pendingStep||!current(true,true)){void vscode.window.showInformationMessage('Canvas source changed. Wait for the current preview.');return}
        const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
        const offset=editor.document.offsetAt(editor.selection.active)
        const selectionStart=editor.document.offsetAt(editor.selection.start),selectionEnd=editor.document.offsetAt(editor.selection.end)
        const request:NavigationRequest={id:++sequence,kind:'reveal',editor,version:editor.document.version,offset,selectionStart,selectionEnd}
        if(pendingCopy)finishCopy(pendingCopy)
        retireColdNavigation();pendingNavigation=request;post({type:'revealSource',generation,request:request.id,file,offset,selectionStart,selectionEnd})
      }
      const requestDefinition=()=>{
        if(refreshPaintSource('definition'))return
        finishPointConversion()
        if(cancelCompetingStep())return
        if(pointCreation||expectedDragCommit||pendingDrag||!panel.active||!current(true,true)){void vscode.window.showInformationMessage('Select geometry in the current Canvas preview.');return}
        const request:NavigationRequest={id:++sequence,kind:'definition'}
        if(pendingCopy)finishCopy(pendingCopy)
        retireColdNavigation();pendingNavigation=request;post({type:'definitionSource',generation,request:request.id})
      }
      const pickCurrent=(request:PickRequest)=>{
        if(pendingPick!==request||request.editor.document.isClosed||request.editor.document.version!==request.version
          ||request.editor.document.offsetAt(request.editor.selection.start)!==request.selectionStart
          ||request.editor.document.offsetAt(request.editor.selection.end)!==request.selectionEnd)return false
        if(!request.draft)return current(true,!!request.readPlan)
        if(request.draft.privateScope)return request.editor.selections.length===1&&privateDraft?.scope===request.draft.privateScope&&privateDraftCurrent()&&vscode.window.state.focused
        if(disposed||retired||!panel.visible||!vscode.workspace.isTrusted||lastAccepted?.generation!==request.draft.predecessor)return false
        try{return compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===request.draft.fingerprint}catch{return false}
      }
      const finishPick=(request:PickRequest,diagnostic?:string,keepFresh=false)=>{
        if(pendingPick!==request)return
        let restoreDraft:number|undefined
        if(request.fresh&&!keepFresh){
          if(freshLedger||expectedFreshWrite)retireFresh()
          else if(request.draft&&pickCurrent(request))restoreDraft=request.draft.predecessor
        }
        if(request.draft?.privateScope)privateDraft=undefined
        markers.select(request.editor)
        pendingPick=undefined;refreshPending()
        if(expectedPick?.request!==request.id)post({type:'finishReferencePick',generation,request:request.id})
        if(restoreDraft!==undefined)showDraft(restoreDraft)
        if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation={type:'referencePickStatus',generation,request:request.id,status:'finished',diagnostic};pickHistory.push(latestObservation)}
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const copyCurrent=(request:CopyRequest)=>pendingCopy===request&&!pendingPick&&panel.active&&current(true,true)
        &&(!request.readPlan||published===lastAccepted&&published?.readPlan===request.readPlan)
        &&sourceEditor===request.editor&&!request.editor.document.isClosed&&request.editor.document.version===request.version
        &&request.editor.document.offsetAt(request.editor.selection.active)===request.offset
        &&request.editor.document.offsetAt(request.editor.selection.start)===request.selectionStart
        &&request.editor.document.offsetAt(request.editor.selection.end)===request.selectionEnd
      const finishCopy=(request:CopyRequest,diagnostic?:string)=>{
        if(pendingCopy!==request)return
        pendingCopy=undefined;post({type:'finishReferenceCopy',generation,request:request.id})
        if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation={type:'referenceCopyStatus',generation,request:request.id,diagnostic};pickHistory.push(latestObservation)}
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const completeCopy=async(request:CopyRequest,expression:string)=>{
        if(!copyCurrent(request)){finishCopy(request);return}
        request.state='claimed';finishCopy(request)
        // Isolated Extension Host automation observes the text instead of
        // changing the user's system clipboard.
        if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation={type:'referenceCopyResult',generation,request:request.id,expression};pickHistory.push(latestObservation)}
        else try{await vscode.env.clipboard.writeText(expression)}catch(error){void vscode.window.showErrorMessage('Canvas Copy Reference: '+message(error))}
      }
      const requestCopy=()=>{
        if(refreshPaintSource('copy'))return
        finishPointConversion()
        if(cancelCompetingStep())return
        if(pointCreation||expectedDragCommit||pendingDrag||pendingPick||!panel.active||!current(true,true)||!sourceEditor){void vscode.window.showInformationMessage('Select geometry in a current Canvas and source context.');return}
        if(pendingCopy)finishCopy(pendingCopy)
        const editor=sourceEditor,doc=editor.document
        const readPlan=published?.readPlan
        if(readPlan&&published!==lastAccepted)return
        const request:CopyRequest={id:++sequence,editor,version:doc.version,offset:doc.offsetAt(editor.selection.active),
          selectionStart:doc.offsetAt(editor.selection.start),selectionEnd:doc.offsetAt(editor.selection.end),state:'choosing',...(readPlan?{readPlan}:{})}
        retireColdNavigation();pendingNavigation=undefined;pendingCopy=request
        post({type:'requestReferenceCopy',generation,request:request.id})
      }
      const receiveCopy=async(raw:Extract<PreviewViewMessage,{type:'referenceCopyChoice'}>)=>{
        const request=pendingCopy
        if(!request||request.state!=='choosing'||request.id!==raw.request||raw.generation!==generation)return
        request.state='planning'
        try{
          if(!copyCurrent(request)||!raw.selected){finishCopy(request,'No current Canvas selection.');return}
          const {editor}=request
          const original=snapshot(String(generation)),identity=compiler.inspectPatternIdentity(original,entry)
          const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
          const before=(published!.sites??published!.readSites)!,authority={...identity,trusted:true}
          const {target,choices}=compiler.referenceCopyCandidates(before,original,entry,authority,file,
            {start:request.selectionStart,end:request.selectionEnd},raw.selected,raw.uses,request.readPlan)
          const labels=[...new Set(choices.map(choice=>choice.expression))]
          if(!labels.length){finishCopy(request,'No accessible reference matches the selected geometry.');return}
          const expression=labels.length===1?labels[0]:await nativeShowQuickPick(labels,{placeHolder:'Copy reference'})
          if(!expression||!copyCurrent(request)){finishCopy(request);return}
          if(choices.some(choice=>choice.expression===expression&&!choice.requiresProposal)){await completeCopy(request,expression);return}
          if(!target||!choices.some(choice=>choice.expression===expression&&choice.requiresProposal)){finishCopy(request);return}
          if(request.readPlan){
            // A Copy proposal is hypothetical. Use the same exact private
            // compiler proof as complete Pick, but never write or publish it.
            const prepared=await compiler.prepareReferencePick(before,original,entry,authority,target.call.id,target.argument.role,expression,
              identity.revision+'-copy-'+request.id,request.readPlan)
            const readPlan=prepared?.pattern.selective,after=readPlan?.sourceObservationSites
            if(!prepared||!readPlan||!after||!copyCurrent(request)){finishCopy(request,'The selected reference does not fit this argument.');return}
            const {pattern,edit,authority:proposalAuthority}=prepared
            request.proposal={before,after,readPlan,fingerprint:pattern.sourceFingerprint,target:target.call,role:target.argument.role,edit,
              selected:raw.selected,uses:raw.uses,...(raw.centerPaths?{centerPaths:raw.centerPaths}:{}),expression}
            request.state='verifying'
            post({type:'verifyReferenceCopy',generation,request:request.id,pattern,authority:proposalAuthority,selective:{edit,site:target.call.id,role:target.argument.role}})
            return
          }
          if(!published?.sites){finishCopy(request);return}
          const edit=compiler.planSourceEdit(before,original,entry,authority,target.call.id,target.argument.role,expression)
          if(!edit){finishCopy(request,'The selected reference does not fit this argument.');return}
          const proposed:PatternSnapshot={...original,revision:identity.revision+'-copy-'+request.id,files:original.files.map(source=>source.path===edit.file
            ?{...source,text:source.text.slice(0,edit.range.start)+edit.newText+source.text.slice(edit.range.end)}:source)}
          const proposalAuthority={...compiler.inspectPatternIdentity(proposed,entry),trusted:true}
          const pattern=await compiler.preparePattern(proposed,entry,proposalAuthority,{canvasPreview:true})
          if(!copyCurrent(request)||!pattern.sourceSites){finishCopy(request);return}
          request.proposal={before,after:pattern.sourceSites,fingerprint:pattern.sourceFingerprint,target:target.call,role:target.argument.role,edit,selected:raw.selected,uses:raw.uses,expression}
          request.state='verifying'
          post({type:'verifyReferenceCopy',generation,request:request.id,pattern,authority:proposalAuthority,wasm})
        }catch(error){finishCopy(request,'Canvas Copy Reference: '+message(error))}
      }
      const receiveCopyVerification=async(raw:Extract<PreviewViewMessage,{type:'referenceCopyVerified'}>)=>{
        const request=pendingCopy,proposal=request?.proposal
        if(!request||request.state!=='verifying'||!proposal||request.id!==raw.request||raw.generation!==generation)return
        if(!copyCurrent(request)){finishCopy(request);return}
        const verified=raw.sourceFingerprint===proposal.fingerprint&&raw.outputs&&raw.uses&&(request.readPlan
          ?!!proposal.readPlan&&raw.selectiveVerified===true&&compiler.verifyPrivateReferenceTransportProposal(request.readPlan,proposal.readPlan,
            proposal.edit,proposal.target,proposal.role,proposal.selected,proposal.uses,raw.outputs,raw.uses,proposal.centerPaths,raw.centerPaths)
          :!proposal.readPlan&&compiler.verifyReferenceProposal(proposal.before,proposal.after,proposal.edit,proposal.target,proposal.role,
            proposal.selected,proposal.uses,raw.outputs,raw.uses))
        if(!verified){finishCopy(request,'The proposed reference could not be verified against the selected geometry.');return}
        await completeCopy(request,proposal.expression)
      }
      const stepObservation=(request:number,state:string)=>{if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericStepStatus',generation,request,state})}
      const sameStepSelection=(request:StepRequest)=>request.epoch===numericEpoch&&request.generation===generation&&panel.visible&&vscode.workspace.isTrusted&&vscode.window.state.focused
        &&vscode.window.activeTextEditor===request.editor&&!request.editor.document.isClosed
        &&request.editor.document.version===request.version&&request.editor.selections.length===1
        &&request.editor.document.offsetAt(request.editor.selection.anchor)===request.anchor
        &&request.editor.document.offsetAt(request.editor.selection.active)===request.active
      const stepCurrent=(request:StepRequest)=>sameStepSelection(request)&&current(true,selectiveRead)
      const sameContinuationSelection=(continuation:StepContinuation,editor:vscode.TextEditor)=>{
        if(!continuation.changed)return sameStepSelection(continuation.step)&&editor===continuation.step.editor
        const doc=editor.document
        if(!panel.visible||!vscode.workspace.isTrusted||!vscode.window.state.focused||editor!==continuation.step.editor||editor!==vscode.window.activeTextEditor
          ||doc!==continuation.document||doc.isClosed||doc.version!==continuation.version||editor.selections.length!==1||doc.getText()!==continuation.text)return false
        const edit=continuation.expressionEdit
        if(edit){
          const expected=expressionStepSelection(edit,continuation.step.anchor,continuation.step.active)
          const anchor=doc.offsetAt(editor.selection.anchor),active=doc.offsetAt(editor.selection.active)
          if(expected.anchor===anchor&&expected.active===active)return true
          // The native editor may select the entire replacement or put
          // the caret just after it before editor.edit resolves.
          const end=edit.range.start+edit.newText.length
          if(continuation.selectionRestored)return false
          if(anchor===active&&anchor===edit.range.start)return true
          return Math.max(anchor,active)===end
            &&(anchor===active||Math.min(anchor,active)===edit.range.start)
        }
        const select=continuation.step.curveSideStep?compiler.selectedCurveSideStepLiteral:compiler.selectedNumericDragLiteral
        const target=select(continuation.sites,continuation.step.file,continuation.text,{
          start:doc.offsetAt(editor.selection.start),end:doc.offsetAt(editor.selection.end)})
        return target?.site===continuation.step.site&&target.literal.role===continuation.step.role
      }
      // A genuine document change and its accepted Canvas can arrive while
      // the native edit promise is still pending. Keep the exact expression
      // continuation until selection restoration and publication both hold.
      const completeExpressionContinuation=(continuation:StepContinuation)=>{
        if(stepContinuation!==continuation||!continuation.nativeDone||!continuation.displayAccepted)return
        const editor=continuation.step.editor
        const valid=continuation.changed&&continuation.selectionRestored&&sameContinuationSelection(continuation,editor)
          &&lastAccepted===published&&published?.sourceFingerprint===continuation.fingerprint
        retireStepContinuation()
        if(valid&&continuation.step.tail!==0)requestStep(editor,continuation.step.tail)
      }
      const recoverStep=(step:StepRequest,diagnostic?:string)=>{
        if(pendingStep!==step&&pendingDrag?.step!==step)return
        // Once the native transaction has been submitted it cannot be
        // revoked. Retire only its uncommitted tail, never its exact receipt.
        if(pendingDrag?.step===step&&pendingDrag.state==='claimed'){step.tail=0;retireStepContinuation();return}
        stepObservation(step.id,'finished without write')
        // A lost renderer acknowledgement may still leave a provisional
        // drag there. Invalidate the complete old generation and admit an
        // ordinary current preview before another key can gain authority.
        if(panel.visible)schedule()
        else{invalidate();stepResyncOnShow=true}
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const cancelCompetingStep=()=>{
        pendingInspection=undefined
        retireStepContinuation()
        const step=pendingStep??pendingDrag?.step
        if(!step)return false
        recoverStep(step)
        return true
      }
      const armStepWatchdog=(step:StepRequest)=>{
        clearStepWatchdog(step)
        step.watchdog=setTimeout(()=>recoverStep(step,'Canvas numeric step did not finish. Try again.'),15000)
      }
      const postStep=(step:StepRequest,message:PreviewHostMessage)=>{
        if(disposed||!ready){recoverStep(step);return}
        try{void Promise.resolve(postMessage(message)).then(delivered=>{
          if(!delivered)recoverStep(step)
        },()=>recoverStep(step))}catch{recoverStep(step)}
      }
      // Hold a keyboard transaction through preparation and a short quiet
      // interval; the existing certified Worker coalesces absolute targets.
      // Never delay or modify a pointer release.
      const settleStep=(request:DragRequest)=>{
        const step=request.step
        if(pendingDrag!==request||!step||step.released||request.state!=='moving')return
        clearStepTimer(step)
        step.timer=setTimeout(()=>{
          delete step.timer
          if(pendingDrag!==request||!stepCurrent(step)||request.state!=='moving'){finishDrag(request);return}
          step.released=true
          armStepWatchdog(step)
          postStep(step,{type:'releaseNumericStep',generation,epoch:step.epoch,request:step.id,delta:step.delta})
        },Math.max(0,120-(Date.now()-step.lastInput)))
      }
      const accumulateStep=(step:StepRequest,direction:number)=>{
        const delta=(step.released?step.tail:step.delta)+direction
        if(!Number.isSafeInteger(delta))return
        if(step.released){step.tail=delta;return}
        step.delta=delta;step.lastInput=Date.now()
        postStep(step,{type:'updateNumericStep',generation,epoch:step.epoch,request:step.id,delta})
        if(pendingDrag?.step===step)settleStep(pendingDrag)
      }
      const stepTarget=(editor:vscode.TextEditor)=>{
        const sites=published?.sites??(selectiveRead?published?.readSites:undefined)
        if(!sites||!published||lastAccepted!==published||published.generation!==generation||!panel.visible||!vscode.workspace.isTrusted
          ||editor.document.isClosed||editor.selections.length!==1||vscode.workspace.fs.isWritableFileSystem(editor.document.uri.scheme)===false)return
        const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
        const text=editor.document.getText()
        if(published.snapshot.files.find(source=>source.path===file)?.text!==text)return
        const selection={start:editor.document.offsetAt(editor.selection.start),end:editor.document.offsetAt(editor.selection.end)}
        if(selectiveRead){
          const station=!published.readPlan?.presentationSites?compiler.selectedStationDragLiteral(sites,file,text,selection):undefined
          const between=station&&sites.calls.some(call=>call.id===station.site&&call.operation==='between')?station:undefined
          const target=compiler.selectedNumericDragLiteral(sites,file,text,selection)??(!published.readPlan?.presentationSites?compiler.selectedPolarDragLiteral(sites,file,text,selection):undefined)??between
          // Only direct point/offset and bounded unpresented polar literals on a statically unique current
          // source occurrence enter this experimental certified Step lane.
          if(!target||target.literal.wrapper||published.readPlan?.sourceGroups?.length||!published.readPlan?.sourceUniquePaths?.some(row=>row.site===target.site)||!privateDemandCartesianMotionGraph(sites,!!published.readPlan?.styleRevision))return
          return {target,curveSide:undefined,expressionStep:undefined}
        }
        const curveSide=compiler.selectedCurveSideStepLiteral(sites,file,text,selection)
        const direct=curveSide??compiler.selectedNumericDragLiteral(sites,file,text,selection)
        const expressionStep=direct?undefined:compiler.selectedExpressionStep(sites,file,text,selection)
        const target=direct??expressionStep
          ??compiler.selectedPolarDragLiteral(sites,file,text,selection)
          ??compiler.selectedBezierDragLiteral(sites,file,text,selection)
          ??compiler.selectedStationDragLiteral(sites,file,text,selection)
          ??compiler.selectedTangentDragLiteral(sites,file,text,selection)
        return target&&{target,curveSide,expressionStep}
      }
      // A context offer is static: no snapshot walk, Worker, or geometry
      // recomputation while the caret moves. The actual Step still rechecks
      // current source, unique runtime occurrence and the fresh proposal.
      const canStep=(editor:vscode.TextEditor)=>!disposed&&!retired&&!pointCreation&&!pendingPick&&!pendingCopy
        &&(!!stepTarget(editor)||!!(stepContinuation?.expressionEdit&&sameContinuationSelection(stepContinuation,editor)))
      const requestStep=(editor:vscode.TextEditor,direction:number)=>{
        if((direction===1||direction===-1)&&published?.paintOnly&&refreshPaintSource('step',editor,{direction}))return
        finishPointConversion()
        pendingInspection=undefined
        if(!vscode.window.state.focused||!Number.isSafeInteger(direction)||direction===0)return
        const continuing=stepContinuation
        if(continuing){
          if(sameContinuationSelection(continuing,editor)){
            const tail=continuing.step.tail+direction
            if(Number.isSafeInteger(tail))continuing.step.tail=tail
            return
          }
          retireStepContinuation()
        }
        const activeStep=pendingStep??pendingDrag?.step
        if(activeStep){
          if(editor===activeStep.editor&&sameStepSelection(activeStep))accumulateStep(activeStep,direction)
          return
        }
        if(pointCreation||expectedDragCommit||pendingDrag||pendingPick||pendingCopy||!current(true,selectiveRead)
          ||lastAccepted?.generation!==generation||vscode.window.activeTextEditor!==editor||editor.selections.length!==1
          ||vscode.workspace.fs.isWritableFileSystem(editor.document.uri.scheme)===false)return
        const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
        const selection={start:editor.document.offsetAt(editor.selection.start),end:editor.document.offsetAt(editor.selection.end)}
        const {target,curveSide,expressionStep}=stepTarget(editor)??{}
        if(!target){
          if(selectiveRead){void vscode.window.showInformationMessage('Select a direct numeric literal on one current Canvas point.');return}
          const selected=compiler.selectedNumericDragArgument(published!.sites!,file,editor.document.getText(),selection,true,true,true,true)
          if(selected&&(selected.argument.kind==='reference'||selected.argument.kind==='expression')){
            const definition=selected.argument.definition??{file:selected.call.file,range:selected.argument.value}
            const prior=published!,sourceGeneration=generation,version=editor.document.version
            const anchor=editor.document.offsetAt(editor.selection.anchor),active=editor.document.offsetAt(editor.selection.active)
            const stillCurrent=()=>generation===sourceGeneration&&published===prior&&current()
              &&vscode.window.activeTextEditor===editor&&!editor.document.isClosed&&editor.document.version===version
              &&editor.selections.length===1&&editor.document.offsetAt(editor.selection.anchor)===anchor
              &&editor.document.offsetAt(editor.selection.active)===active
            void (async()=>{
              try{
                const path=regular(resolve(root,...definition.file.split('/')),root)
                const doc=nativeHistory?await reader.openDocument(definition.file):await vscode.workspace.openTextDocument(vscode.Uri.file(path))
                if(!stillCurrent()||doc.getText()!==prior.snapshot.files.find(source=>source.path===definition.file)?.text
                  ||definition.range.start<0||definition.range.end>doc.getText().length)return
                await vscode.window.showTextDocument(doc,{selection:new vscode.Range(doc.positionAt(definition.range.start),doc.positionAt(definition.range.end))})
                void vscode.window.showInformationMessage('This value is calculated or shared. Edit its definition instead.')
              }catch{/* Missing or changed source; never edit it. */}
            })()
          }else void vscode.window.showInformationMessage('Select a direct geometry coordinate or angle/length/distance numeric literal.')
          return
        }
        const request:StepRequest={epoch:numericEpoch,id:++sequence,generation,editor,version:editor.document.version,
          anchor:editor.document.offsetAt(editor.selection.anchor),active:editor.document.offsetAt(editor.selection.active),
          site:target.site,file,role:target.literal.role,...(expressionStep?{expressionStep}:{}),...('handle' in target?{handle:target.handle}:{}),...(curveSide?{curveSideStep:true as const}:{}),delta:direction,tail:0,lastInput:Date.now(),released:false}
        retireColdNavigation();pendingNavigation=undefined;pendingStep=request;refreshPending();stepObservation(request.id,'requested')
        armStepWatchdog(request)
        postStep(request,{type:'startNumericStep',...(request.expressionStep?{expression:true as const}:{}),generation,epoch:request.epoch,request:request.id,site:request.site,role:request.role,delta:request.delta,...(request.handle?{handle:request.handle}:{})})
      }
      const dragCurrent=(request:DragRequest)=>request.epoch===numericEpoch&&pendingDrag===request&&request.generation===generation&&vscode.window.state.focused
        &&(request.step?stepCurrent(request.step):panel.active&&numericActive&&current(true,!!request.selectiveMotion))
        &&(!request.document||!request.document.isClosed&&request.document.version===request.version)
      const finishDrag=(request:DragRequest,diagnostic?:string,committed=false)=>{
        if(pendingDrag!==request)return
        pendingDrag=undefined;refreshPending()
        clearStepTimer(request.step)
        if(!committed)retireStepContinuation()
        if(request.step)stepObservation(request.step.id,committed?'committed':'finished without write')
        post({type:'finishNumericDrag',generation,epoch:request.epoch,request:request.id,...(diagnostic?{diagnostic}:{}),...(committed?{committed:true}:{})})
        if(diagnostic)void vscode.window.showInformationMessage(diagnostic)
      }
      const requestDrag=async(raw:Extract<PreviewViewMessage,{type:'numericDragStart'}>)=>{
        if(pendingDrag)return
        if(!admitsNumericStart(raw,generation,numericEpoch,pendingStep?.id)){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericDragRefused',generation,epoch:numericEpoch,request:raw.request,reason:'epoch-or-step'})
          if(raw.generation===generation&&raw.epoch===numericEpoch&&Number.isSafeInteger(raw.request))
            post({type:'finishNumericDrag',generation,epoch:raw.epoch,request:raw.request})
          return
        }
        const step=pendingStep
        if(!vscode.window.state.focused||pointCreation||expectedDragCommit||pendingPick
          ||(step?(!stepCurrent(step)||raw.selected.site!==step.site):!panel.active||!numericActive||activeCanvas()!==sessions.get(key)||!current(true,selectiveRead))){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericDragRefused',generation,epoch:numericEpoch,request:raw.request,reason:!panel.active?'panel-inactive':!numericActive?'activation-not-observed':'current-owner-or-mode'})
          post({type:'finishNumericDrag',generation,epoch:raw.epoch,request:raw.request});return
        }
        finishPointConversion()
        pendingInspection=undefined
        if(step){pendingStep=undefined;clearStepWatchdog(step);stepObservation(step.id,'matched')}
        else retireStepContinuation()
        if(pendingCopy)finishCopy(pendingCopy)
        retireColdNavigation();pendingNavigation=undefined
        const prior=published!,request:DragRequest={epoch:numericEpoch,id:raw.request,generation,snapshot:prior.snapshot,sites:(prior.sites??prior.readSites)!,selected:raw.selected,...(step?{step}:{}),state:'preparing'}
        if(selectiveRead){
          if(!prior.readPlan||raw.bezier||step&&(!['dx','dy','angle','distance','station'].includes(step.role)||step.expressionStep)){post({type:'finishNumericDrag',generation,epoch:raw.epoch,request:raw.request});return}
          let verified:ReturnType<Compiler['selectiveCartesianTarget']>|ReturnType<Compiler['selectivePolarTarget']>|ReturnType<Compiler['selectiveBetweenTarget']>
          try{
            const authority={...compiler.inspectPatternIdentity(prior.snapshot,entry),trusted:true}
            const operation=prior.readPlan.sourceObservationSites?.calls.find(call=>call.id===raw.selected.site)?.operation
            if(operation==='polar'&&(!step||step.role==='angle'||step.role==='distance'))verified=compiler.selectivePolarTarget(prior.readPlan,prior.snapshot,entry,authority,raw.selected,decodePolarInspections(raw.polarInspections)??[],step?.role==='angle'||step?.role==='distance'?step.role:undefined)
            else if(operation==='between'&&(!step||step.role==='station'))verified=compiler.selectiveBetweenTarget(prior.readPlan,prior.snapshot,entry,authority,raw.selected,decodePolarInspections(raw.polarInspections)??[])
            else if(!step||step.role==='dx'||step.role==='dy')verified=compiler.selectiveCartesianTarget(prior.readPlan,prior.snapshot,entry,authority,raw.selected,step?.role==='dx'||step?.role==='dy'?step.role:undefined)
          }catch{/* refuse a changed/unproved source */}
          if(!verified){post({type:'finishNumericDrag',generation,epoch:raw.epoch,request:raw.request,diagnostic:'No unique direct-literal selective motion target.'});return}
          request.selectiveMotion=verified.request
          request.target=verified.target
        }
        pendingDrag=request;refreshPending()
        if(step)armStepWatchdog(step)
        try{
          const identity=compiler.inspectPatternIdentity(request.snapshot,entry),authority={...identity,trusted:true}
          const pattern=request.selectiveMotion&&prior.readPlan?await compiler.prepareSelectiveMotion(prior.readPlan,request.snapshot,entry,authority,request.selectiveMotion):await compiler.preparePattern(request.snapshot,entry,authority,{numericDrag:{sites:request.sites,selected:request.selected,inspections:decodePolarInspections(raw.polarInspections),...(raw.bezier?{bezier:raw.bezier}:{}),...(step?.expressionStep?{expressionStep:step.expressionStep,...(raw.stepFrame?{stepFrame:raw.stepFrame}:{})}:{}),...(step?.curveSideStep?{curveSideStep:step.role==='curveSide'?'choice':true}:{})}})
          if(!dragCurrent(request)||(!pattern.dragTarget&&!pattern.polarDragTarget&&!pattern.bezierDragTarget&&!pattern.stationDragTarget&&!pattern.tangentDragTarget&&!pattern.curveSideStepTarget&&!pattern.selective?.motion)){if(step)stepObservation(step.id,'stale after prepare');finishDrag(request);return}
          const target=(request.selectiveMotion?request.target:pattern.dragTarget??pattern.polarDragTarget??pattern.bezierDragTarget??pattern.stationDragTarget??pattern.tangentDragTarget??pattern.curveSideStepTarget)!
          if('curveSide' in target&&!request.step?.curveSideStep||request.step?.curveSideStep&&!('curveSide' in target)){finishDrag(request);return}
          if(request.step&&(target.file!==request.step.file||target.site!==request.step.site||!target.writable.some(role=>role===request.step!.role)||(target.operation==='bezier'?request.step.handle!==target.handle:request.step.handle!==undefined))){stepObservation(request.step.id,'target mismatch');finishDrag(request);return}
          const filename=regular(resolve(root,...target.file.split('/')),root)
          const document=nativeHistory?await reader.openDocument(target.file):await vscode.workspace.openTextDocument(vscode.Uri.file(filename))
          if(!dragCurrent(request)||(step&&step.editor.document!==document)||document.getText()!==request.snapshot.files.find(file=>file.path===target.file)?.text){if(step)stepObservation(step.id,'stale after document');finishDrag(request);return}
          if(foreignHistory&&target.file!==entry.file){
            await switchForeignCanvas(target.file,prior,()=>dragCurrent(request),()=>finishDrag(request),document)
            return
          }
          request.target=target;request.document=document;request.version=document.version;request.state='moving'
          if(request.selectiveMotion)request.motionPattern=pattern
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericDragPrepared',generation,request:request.id})
          if(request.step){
            clearStepWatchdog(request.step);postStep(request.step,{type:'prepareNumericDrag',generation,epoch:request.epoch,request:request.id,pattern,authority,...(request.selectiveMotion?target.operation==='polar'?{selectivePolar:target,polarZeros:targetZeros(target)}:target.operation==='between'&&'station' in target?{selectiveBetween:target,stationReceipt:stationTargetReceipt(target)}:{selectiveCartesian:target as CertifiedDragTarget}:{}),...(pattern.polarDragTarget?{polarZeros:targetZeros(pattern.polarDragTarget)}:{}),...(pattern.bezierDragTarget?{bezierZeros:bezierTargetZeros(pattern.bezierDragTarget)}:{}),...(pattern.stationDragTarget?{stationReceipt:stationTargetReceipt(pattern.stationDragTarget)}:{}),...(pattern.tangentDragTarget?{tangentReceipt:tangentTargetReceipt(pattern.tangentDragTarget)}:{}),...(pattern.curveSideStepTarget?{curveSideReceipt:curveSideStepReceipt(pattern.curveSideStepTarget)}:{})});settleStep(request)
          }else post({type:'prepareNumericDrag',generation,epoch:request.epoch,request:request.id,pattern,authority,...(request.selectiveMotion?target.operation==='polar'?{selectivePolar:target,polarZeros:targetZeros(target)}:target.operation==='between'&&'station' in target?{selectiveBetween:target,stationReceipt:stationTargetReceipt(target)}:{selectiveCartesian:target as CertifiedDragTarget}:{}),...(pattern.polarDragTarget?{polarZeros:targetZeros(pattern.polarDragTarget)}:{}),...(pattern.bezierDragTarget?{bezierZeros:bezierTargetZeros(pattern.bezierDragTarget)}:{}),...(pattern.stationDragTarget?{stationReceipt:stationTargetReceipt(pattern.stationDragTarget)}:{}),...(pattern.tangentDragTarget?{tangentReceipt:tangentTargetReceipt(pattern.tangentDragTarget)}:{}),...(pattern.curveSideStepTarget?{curveSideReceipt:curveSideStepReceipt(pattern.curveSideStepTarget)}:{})})
        }catch(error){
          if(step)stepObservation(step.id,'prepare failed: '+message(error))
          if(!dragCurrent(request)){finishDrag(request);return}
          const call=request.sites.calls.find(site=>site.id===request.selected.site)
          const unsupported=call?.arguments.find(arg=>(['x','y','dx','dy','angle','distance','ratio'].includes(arg.role)||raw.bezier&&arg.role===raw.bezier.handle)&&arg.kind!=='literal')
          const definition=unsupported?.definition??(unsupported&&call?{file:call.file,range:unsupported.value}:undefined)
          finishDrag(request,'This point cannot be directly dragged: '+message(error))
          if(definition&&vscode.workspace.isTrusted){
            const path=regular(resolve(root,...definition.file.split('/')),root)
            const doc=nativeHistory?await reader.openDocument(definition.file):await vscode.workspace.openTextDocument(vscode.Uri.file(path))
            if(generation===request.generation&&panel.active&&!pendingDrag&&doc.getText()===request.snapshot.files.find(file=>file.path===definition.file)?.text){
              // Reuse the source editor lane, as ordinary Canvas navigation
              // does. Opening a formula in the active Canvas group covers
              // the retained preview and prevents the next Reveal/drag.
              const column=vscode.window.visibleTextEditors.find(editor=>editor.document===doc)?.viewColumn??sourceColumn
              await vscode.window.showTextDocument(doc,{viewColumn:column,preserveFocus:false,preview:false,
                selection:new vscode.Range(doc.positionAt(definition.range.start),doc.positionAt(definition.range.end))})
            }
          }
        }
      }
      const receiveDragCommit=async(raw:Extract<PreviewViewMessage,{type:'numericDragCommit'}>)=>{
        const request=pendingDrag,target=request?.target,doc=request?.document
        if(!request||!target||!doc||request.state!=='moving'||!matchesNumericDrag(raw,request)||!dragCurrent(request))return
        if(!request.step&&!request.selectiveMotion&&request.version!==undefined)observePairedDragHost?.({side:'typescript',documentUri:doc.uri.toString(),version:request.version,operationId:request.id})
        let values='curveSide' in target?'distance' in raw.values&&!('angle' in raw.values)?restoreCurveSideStepMotion(raw.values,raw.curveSideNegativeZero):undefined:target.operation==='bezier'?'length' in raw.values?restoreBezierMotionZeros(raw.values,raw.bezierZeros):undefined:(target.operation==='polar'||target.operation==='tangentOffset')?'angle' in raw.values&&'distance' in raw.values?restoreMotionZeros(raw.values,raw.polarZeros):undefined:target.operation==='onLine'||target.operation==='between'?'station' in raw.values?restoreStationMotion(raw.values,raw.stationNegativeZero):undefined:raw.values
        if(!values){finishDrag(request);return}
        if(request.selectiveMotion){
          const roles=request.selectiveMotion.roles,exact=selectiveMotionValues({values:raw.selectiveValues},roles.length)
          if(!exact){finishDrag(request);return}
          if(request.motionPattern?.selective?.motion?.between){
            if(!('station' in values)||roles.length!==1||roles[0]!=='ratio'&&roles[0]!=='distance'||!Object.is(values.station,exact[0])){finishDrag(request);return}
          }else if(request.motionPattern?.selective?.motion?.polar){
            if(!('angle' in values)||!('distance' in values)||roles.some((role,i)=>role!=='angle'&&role!=='distance'||!Object.is((values as PolarDragValues)[role],exact[i]))){finishDrag(request);return}
          }else{
            if(!('dx' in values)||!('dy' in values)||roles.some((role,i)=>role==='angle'||role==='distance'||role==='ratio'||(values as NumericDragValues)[cartesianRole(role)]!==exact[i])){finishDrag(request);return}
            values={...values,...Object.fromEntries(roles.map((role,i)=>[cartesianRole(role),exact[i]!]))}
          }
        }
        request.state='verifying'
        if(request.step)armStepWatchdog(request.step)
        try{
          if(request.step?.expressionStep){
            if(raw.consumed!=='-0'&&!Number.isFinite(raw.consumed)
              ||!Array.isArray(raw.stepOperands)||raw.stepOperands.length!==(target.operation==='point'?2:'station' in target||target.operation==='bezier'?8:target.operation==='tangentOffset'?5:4)
              ||!raw.stepOperands.every(n=>n==='-0'||typeof n==='number'&&Number.isFinite(n))){finishDrag(request);return}
            const role=request.step.expressionStep.literal.role
            if((role==='dx'||role==='dy')&&'dx' in values&&'dx' in target.original&&request.step.delta===0&&values[role]===0&&Object.is(target.original[role],-0))values={...values,[role]:-0}
          }
          if(request.step){
            const {role,delta,released}=request.step
            if(!released){finishDrag(request);return}
            if('curveSide' in target){
              const expected=steppedCurveSide(target.original,delta)
              if(role!==target.writable[0]||!('distance' in values)||'angle' in values||values.curveSide!==expected.curveSide||!Object.is(values.distance,expected.distance)){finishDrag(request);return}
            }else if(target.operation==='bezier'){
              if((role!=='angle'&&role!=='length')||!('length' in values)){finishDrag(request);return}
              const expected={...target.original,[role]:delta===0?target.original[role]:target.original[role]+delta}
              if(!Object.is(expected.angle,values.angle)||!Object.is(expected.length,values.length)){finishDrag(request);return}
            }else if(target.operation==='polar'||target.operation==='tangentOffset'){
              if((role!=='angle'&&role!=='distance')||!('angle' in values)||!('distance' in values)){finishDrag(request);return}
              const expected={...target.original,[role]:delta===0?target.original[role]:target.original[role]+delta}
              if(!Object.is(expected.angle,values.angle)||!Object.is(expected.distance,values.distance)){finishDrag(request);return}
            }else if(target.operation==='onLine'||target.operation==='between'){
              if(role!=='station'||!('station' in values)||!Object.is(values.station,delta===0?target.original.station:target.original.station+delta)){finishDrag(request);return}
            }else if(target.operation==='point'||target.operation==='offset'){
              if((role!=='dx'&&role!=='dy')||!('dx' in values)){finishDrag(request);return}
              const expected={...target.original,[role]:delta===0?target.original[role]:target.original[role]+delta}
              if(!Object.is(expected.dx,values.dx)||!Object.is(expected.dy,values.dy)){finishDrag(request);return}
            }else{finishDrag(request);return}
          }
          const old=doc.getText(),edits=compiler.planNumericDragEdits(target,old,values)
          if(!edits){finishDrag(request,'Numeric drag literals changed.');return}
          if(!edits.length){
            const step=request.step,tail=step?.tail??0
            finishDrag(request)
            if(step&&tail&&stepCurrent(step))requestStep(step.editor,tail)
            return
          }
          const text=[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),old)
          const proposed:PatternSnapshot={...request.snapshot,revision:request.selectiveMotion?String(generation+1):String(generation)+'-drag-'+request.id,
            files:request.snapshot.files.map(source=>source.path===target.file?{...source,text}:source)}
          const authority={...compiler.inspectPatternIdentity(proposed,entry),trusted:true}
          const pattern=request.selectiveMotion&&request.motionPattern
            ?await compiler.prepareSelectiveMotionFinal(request.motionPattern,proposed,entry,authority,edits)
            :await compiler.preparePattern(proposed,entry,authority,{canvasPreview:true,...(request.selectiveMotion?{selective:true,selectiveObserveSource:true}:{})})
          const sites=pattern.sourceSites??pattern.selective?.sourceObservationSites
          if(!dragCurrent(request)||!sites){finishDrag(request);return}
          request.proposal={pattern,...(raw.consumed===undefined?{}:{consumed:raw.consumed==='-0'?-0:raw.consumed,stepOperands:raw.stepOperands?.map(n=>n==='-0'?-0:n)}),sites,readPlan:pattern.selective,fingerprint:pattern.sourceFingerprint,edits,text,values,geometry:raw.geometry}
          const motion=request.selectiveMotion
          if(motion&&(edits.length>motion.roles.length||(request.motionPattern?.selective?.motion?.between?(!('station' in values)||!('station' in target.original)):request.motionPattern?.selective?.motion?.polar?(!('angle' in values)||!('distance' in values)||!('angle' in target.original)||!('distance' in target.original)):(!('dx' in values)||!('dx' in target.original))))){finishDrag(request);return}
          const verification:PreviewHostMessage={type:'verifyNumericDrag',generation,epoch:request.epoch,request:request.id,pattern,authority,
            ...(motion&&target.operation==='between'&&'station' in target&&'station' in values?{selectiveEdit:{edits,operands:[{role:motion.roles[0]!,original:motionNumber(target.original.station),value:motionNumber(values.station)}]}}:motion&&target.operation==='polar'&&'angle' in values&&'distance' in values?{selectiveEdit:{edits,operands:motion.roles.map(role=>({role,original:motionNumber(target.original[role as 'angle'|'distance']),value:motionNumber((values as PolarDragValues)[role as 'angle'|'distance'])}))}}:motion&&'dx' in values&&'dx' in target.original?{selectiveEdit:{edits,operands:motion.roles.map(role=>({role,original:motionNumber((target.original as NumericDragValues)[cartesianRole(role)]),value:motionNumber((values as NumericDragValues)[cartesianRole(role)])}))}}:{})}
          if(request.step)postStep(request.step,verification)
          else post(verification)
        }catch(error){finishDrag(request,'Numeric drag: '+message(error))}
      }
      const receiveDragVerification=async(raw:Extract<PreviewViewMessage,{type:'numericDragVerified'}>)=>{
        const request=pendingDrag,proposal=request?.proposal,target=request?.target,doc=request?.document
        if(!request||!proposal||!target||!doc||request.state!=='verifying'||!matchesNumericDrag(raw,request)||!dragCurrent(request))return
        request.state='claimed'
        clearStepWatchdog(request.step)
        const verified=raw.sourceFingerprint===proposal.fingerprint&&(!request.selectiveMotion||raw.selectiveVerified===true)&&raw.outputs&&raw.geometry
          &&sameCanvasGeometry(raw.geometry,proposal.geometry)
          &&compiler.verifyNumericDragProposal(request.sites,proposal.sites,target,request.selected,proposal.edits,proposal.text,proposal.values,raw.outputs,decodePolarInspections(raw.polarInspections),target.operation==='bezier'||request.step?.expressionStep?{uses:raw.uses,geometry:raw.geometry!,motion:proposal.geometry,consumed:proposal.consumed,stepOperands:proposal.stepOperands}:undefined)
        if(!verified){finishDrag(request,'Numeric drag proposal does not match the selected geometry.');return}
        if(!dragCurrent(request)||proposal.edits.some(edit=>doc.getText().slice(edit.range.start,edit.range.end)!==edit.oldText)||request.motionPattern?.selective?.motion?.polar&&!compiler.consumePrivatePolarFinalPreparation(request.motionPattern,proposal.pattern,proposal.edits)||request.motionPattern?.selective?.motion?.between&&!compiler.consumePrivateBetweenFinalPreparation(request.motionPattern,proposal.pattern,proposal.edits)||request.motionPattern?.selective?.motion?.wrapped&&!compiler.consumePrivateWrappedFinalPreparation(request.motionPattern,proposal.pattern,proposal.edits)){finishDrag(request);return}
        // A verified toggle already represents every odd burst. Fold keys
        // received during verification before claiming a native editor edit.
        if(request.step?.role==='curveSide'){
          if(request.step.tail%2!==0){finishDrag(request);return}
          request.step.tail=0
        }
        const change=new vscode.WorkspaceEdit()
        for(const edit of proposal.edits)change.replace(doc.uri,new vscode.Range(doc.positionAt(edit.range.start),doc.positionAt(edit.range.end)),edit.newText)
        // Preserve the already verified final geometry only for this exact
        // native editor transaction; other changes invalidate it normally.
        const commit:NativeDragCommit={request:request.id,generation,document:doc,version:doc.version+1,edits:proposal.edits,fingerprint:proposal.fingerprint,
          ...(request.selectiveMotion&&proposal.readPlan?{privateReuse:{sites:proposal.sites,plan:proposal.readPlan}}:{})}
        expectedDragCommit=commit
        if(request.step){
          retireStepContinuation()
          const continuation:StepContinuation={...(request.step.expressionStep?{expressionEdit:proposal.edits[0]}:{}),step:request.step,document:doc,version:doc.version+1,sites:proposal.sites,text:proposal.text,fingerprint:proposal.fingerprint,changed:false}
          stepContinuation=continuation
          // Failed/unavailable normal publication must not leave a queue
          // accepting input forever. Existing Worker limits are unchanged.
          continuation.timer=setTimeout(()=>{
            if(stepContinuation!==continuation)return
            retireStepContinuation()
            if(continuation.step.tail)void vscode.window.showInformationMessage('Canvas update did not finish. Pending numeric steps were cancelled.')
          },15000)
        }
        // Source keyboard operations use the active native editor's own
        // edit API, not a file WorkspaceEdit which bypasses editor read-only
        // state. Pointer edits may target a separate, non-focused document.
        const step=request.step
        let applied:boolean
        try{
          applied=await submit(step?'step':'pointer',doc,()=>step?step.editor.edit(builder=>{
            for(const edit of proposal.edits)builder.replace(new vscode.Range(doc.positionAt(edit.range.start),doc.positionAt(edit.range.end)),edit.newText)
          },{undoStopBefore:true,undoStopAfter:true}):vscode.workspace.applyEdit(change))
        }catch(error){
          // Document observation may already have retired pendingDrag. A
          // rejected native completion is never a publication permit: discard
          // the candidate and rebuild from the current actual source.
          if(privateDragCommit===commit){schedule();return}
          if(expectedDragCommit===commit)expectedDragCommit=undefined
          throw error
        }
        if(commit.privateReuse){
          if(applied)commit.nativeDone=true
          if(privateDragCommit===commit){
            if(!applied||doc.version!==commit.version||doc.getText()!==proposal.text){schedule();return}
            if(commit.candidate)admitCandidate(commit.candidate)
          }else if(expectedDragCommit===commit&&applied){
            // An editor that has not delivered the exact observed edit by
            // native success cannot grant a staged candidate publication.
            expectedDragCommit=undefined;schedule();return
          }
        }
        if(!applied||(request.step&&doc.version===request.version&&doc.getText()!==proposal.text)){
          if(stepContinuation?.step===request.step)retireStepContinuation()
          if(pendingDrag!==request)return
          expectedDragCommit=undefined;finishDrag(request,'Numeric drag could not be written.');return
        }
        const continuation=stepContinuation?.step===request.step?stepContinuation:undefined
        if(request.step?.expressionStep&&continuation?.changed){
          const {editor,anchor,active}=request.step,edit=proposal.edits[0]!
          if(sameContinuationSelection(continuation,editor)){
            const next=expressionStepSelection(edit,anchor,active)
            continuation.selectionRestored=true
            editor.selection=new vscode.Selection(doc.positionAt(next.anchor),doc.positionAt(next.active))
          }
          continuation.nativeDone=true
          completeExpressionContinuation(continuation)
        }
        if(request.step?.role==='curveSide'&&stepContinuation?.step===request.step&&stepContinuation.changed
          &&sameContinuationSelection(stepContinuation,request.step.editor)){
          const edit=proposal.edits[0]!,start=doc.positionAt(edit.range.start),end=doc.positionAt(edit.range.start+edit.newText.length)
          request.step.editor.selection=request.step.anchor>request.step.active?new vscode.Selection(end,start):new vscode.Selection(start,end)
        }
        if(pendingDrag===request)finishDrag(request,undefined,true)
      }
      // A shortcut can arrive before the first publication or immediately
      // after the preceding slot edit. Retain only the invocation, never
      // a candidate or a write. Resolve the operand again on acceptance.
      let queuedMarker:{editor:vscode.TextEditor;version:number;selection:vscode.Selection;fingerprint:string}|undefined
      const requestPick=(editor:vscode.TextEditor)=>{
        if(refreshPaintSource('pick',editor))return
        queuedMarker=undefined
        finishPointConversion()
        if(cancelCompetingStep())return
        if(expectedDragCommit||pendingDrag||pendingStep)return
        if(pendingCopy)finishCopy(pendingCopy)
        if(pendingPick)finishPick(pendingPick)
        try{
          if(disposed||retired||!panel.visible||!vscode.workspace.isTrusted)return
          const fresh=snapshot(String(generation)),identity=compiler.inspectPatternIdentity(fresh,entry)
          const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
          const selectionStart=editor.document.offsetAt(editor.selection.start),selectionEnd=editor.document.offsetAt(editor.selection.end)
          const accepted=current(true,selectiveRead)&&lastAccepted?.generation===generation
          if(!accepted&&!selectiveRead&&editor.selections.length===1&&(!foreignHistory||file===entry.file)){
            // A decoration can speed up discovery only. Recheck the
            // accepted source table and the selection before opening Pick.
            let args=markers.current(editor)
            if(!args)compiler.inspectCanvasEntries(fresh,file,found=>{args=found;markers.publish(editor,found)})
            if(args?.some(a=>selectionStart===selectionEnd?a.value.start<=selectionStart&&selectionStart<=a.value.end:
              a.value.start===selectionStart&&a.value.end===selectionEnd)){
              queuedMarker={editor,version:editor.document.version,selection:editor.selection,fingerprint:identity.sourceFingerprint}
              noteCommand('pick:marker-queued')
              return
            }
          }
          const target=accepted
            ?compiler.inspectReferencePick((published!.sites??published!.readSites)!,fresh,entry,{...identity,trusted:true},file,{start:selectionStart,end:selectionEnd}):undefined
          if(foreignHistory&&file!==entry.file&&accepted&&target?.argument.referenceKind&&published&&
            (!selectiveRead||published.readPlan?.sourceUniquePaths?.some(row=>row.site===target.call.id))){
            const prior=published,version=editor.document.version,selection=editor.selection
            void switchForeignCanvas(file,prior,()=>vscode.window.activeTextEditor===editor&&editor.document.version===version&&editor.selections.length===1&&editor.selection.isEqual(selection),()=>{},editor.document)
            return
          }
          if(foreignHistory&&file!==entry.file){
            // A retained importer draft does not establish the destination's
            // own draw/entry proof. Refuse before staging a parent Pick, not
            // after the user selects and confirms an unwritable proposal.
            noteCommand('native-history:foreign-pick-needs-own-preview')
            void vscode.window.showInformationMessage(vscode.env.language.startsWith('ja')?'編集先のファイルで Canvas を開き、参照を選び直してください。空欄の場合は元の作図を表示してから参照を空欄にしてください。':'Open the destination Canvas and pick again. For a blank reference, restore its previous drawing there before clearing the argument.')
            return
          }
          let request:PickRequest
          const base={id:++sequence,editor,version:editor.document.version,selectionStart,selectionEnd,state:'choosing' as const}
          if(target?.argument.referenceKind&&(!selectiveRead||published?.readPlan?.sourceUniquePaths?.some(row=>row.site===target.call.id)))request={...base,original:fresh,sites:(published!.sites??published!.readSites)!,readPlan:published!.readPlan,target:target.call,argument:target.argument}
          else{
            if(selectiveRead){
              const retained=privateDraft
              if(retained&&editor.selections.length!==1){
                noteCommand('pick:private-draft-multiselection-refused')
                void vscode.window.showInformationMessage('Select a single reference argument to Pick.');return
              }
              const prior=retained?.prior
              const hole=retained&&prior?.readSites&&privateDraftCurrent(retained)&&retained.editor===editor&&retained.document===editor.document&&
                selectionStart===selectionEnd?compiler.inspectReferenceDraftHole(prior.readSites,prior.snapshot,fresh,entry,{...identity,trusted:true},file,selectionStart):undefined
              if(!retained||!prior?.readPlan||!prior.readSites||!hole?.argument.referenceKind||hole.target.id!==retained.scope.site||hole.argument.role!==retained.scope.role){
                void vscode.window.showInformationMessage('No unique verified complete reference or retained blank in this test preview.');return
              }
              request={...base,original:prior.snapshot,sites:prior.readSites,readPlan:prior.readPlan,target:hole.target,argument:hole.argument,
                draft:{snapshot:fresh,fingerprint:identity.sourceFingerprint,cursor:hole.cursor,whitespace:hole.whitespace,predecessor:prior.generation,privateScope:retained.scope}}
              clearTimeout(timer);timer=undefined;admitted=undefined
            }else{
            const prior=lastAccepted
            const {hole,inserted}=inspectDraft(editor,fresh,identity,file,selectionStart,selectionEnd)
            if(!prior?.sites||!hole?.argument.referenceKind&&!inserted?.selected.referenceKind
              ||freshLedger&&(!inserted||freshLedger.document!==editor.document||freshLedger.file!==file
                ||freshLedger.callStart!==inserted.call.start||freshLedger.operation!==inserted.operation)){
              const ja=vscode.env.language.startsWith('ja')
              if(!prior?.sites)void vscode.window.showInformationMessage(ja
                ?'参照元の図形がまだありません。空欄を挿入する場合は、挿入前のソースに戻して Canvas に図形が表示されてから挿入し直してください。'
                :'No drawing is available for Pick yet. For a new blank, undo the insertion, let Canvas draw the original source, then redo it.')
              else if(blockedDraftPredecessor===prior.generation)void vscode.window.showInformationMessage(ja
                ?'途中まで入力した参照の選択記録が失効しました。編集前の図形を Canvas に表示してから、参照を選び直してください。'
                :'The partial Pick has expired. Restore the previous drawing on Canvas and pick the references again.')
              else void vscode.window.showInformationMessage('No unique reference argument with a current Canvas or verified draft slot.')
              return
            }
            request=hole?{...base,original:prior.snapshot,sites:prior.sites,target:hole.target,argument:hole.argument,
              draft:{snapshot:fresh,fingerprint:identity.sourceFingerprint,cursor:hole.cursor,whitespace:hole.whitespace,predecessor:prior.generation}}
              :{...base,original:prior.snapshot,sites:prior.sites,fresh:inserted!,...(inserted!.existing?{target:inserted!.existing.target}:{}),argument:inserted!.selected,
              draft:{snapshot:fresh,fingerprint:identity.sourceFingerprint,cursor:selectionStart,whitespace:'',predecessor:prior.generation}}
            clearTimeout(timer);timer=undefined;admitted=undefined
            }
          }
          retireColdNavigation();pendingNavigation=undefined;pendingCopy=undefined;pendingPick=request;refreshPending()
          markers.select(editor,request.argument)
          if(nativeHistory)revealExistingCanvas(panel,false);else panel.reveal()
          post({type:'startReferencePick',generation,request:request.id,kind:request.argument.referenceKind!,site:request.target?.id??'',role:request.argument.role,operation:request.fresh?.operation??request.target!.operation,
            ...(request.draft?{provisionalGeneration:request.draft.predecessor}:{})})
        }catch(error){void vscode.window.showErrorMessage('Canvas Pick: '+message(error))}
      }
      const postKeyboardRoster=(m:Extract<PreviewHostMessage,{type:'keyboardPickRoster'}>)=>{
        if(context.extensionMode===vscode.ExtensionMode.Test&&holdKeyboardRoster)heldKeyboardRosters.push(()=>post(m))
        else post(m)
      }
      const resolvePick=(request:PickRequest,selected:readonly SourceOutput[],uses:readonly SourceUse[])=>{
        request.resolver??=compiler.prepareReferencePickResolver(request.sites,request.original,entry,
          {...compiler.inspectPatternIdentity(request.original,entry),trusted:true},
          request.target!.id,request.argument.role,request.readPlan)
        return request.resolver?.(selected,uses)??[]
      }
      const receiveKeyboardPickRequest=(raw:Extract<PreviewViewMessage,{type:'keyboardPickRequest'}>)=>{
        const request=pendingPick
        if(!request||request.state!=='choosing'||request.id!==raw.request||raw.generation!==generation||!Number.isSafeInteger(raw.roster)||raw.roster<=0)return
        // The webview can paint and ask for candidates before reveal() has
        // activated the panel. Only the same live request may resume there.
        if(!panel.active&&panel.visible){request.waitingRoster=raw;return}
        request.waitingRoster=undefined
        if(!panel.active||!pickCurrent(request)||!Array.isArray(raw.candidates)||!Array.isArray(raw.uses)){
          postKeyboardRoster({type:'keyboardPickRoster',generation,request:request.id,roster:raw.roster,retry:true,candidates:[]})
          return
        }
        try{
          const currentDraft=request.draft?.snapshot
          const draftAuthority=currentDraft?{...compiler.inspectPatternIdentity(currentDraft,entry),trusted:true}:undefined
          const selection={start:request.selectionStart,end:request.selectionEnd}
          const roster=request.fresh&&currentDraft&&draftAuthority
            ?compiler.freshReferenceExpressionRoster(request.sites,request.original,currentDraft,entry,draftAuthority,
              request.fresh.file,selection,raw.candidates,request.fresh,raw.uses)
            :resolvePick(request,raw.candidates,raw.uses)
          if(!pickCurrent(request)){postKeyboardRoster({type:'keyboardPickRoster',generation,request:request.id,roster:raw.roster,retry:true,candidates:[]});return}
          postKeyboardRoster({type:'keyboardPickRoster',generation,request:request.id,roster:raw.roster,candidates:roster.map(({selected,choices})=>({
            selected,expressions:[...new Set(choices.map(choice=>choice.expression))]
          }))})
        }catch{
          if(pickCurrent(request))postKeyboardRoster({type:'keyboardPickRoster',generation,request:request.id,roster:raw.roster,candidates:[]})
        }
      }
      const receivePickChoice=async(raw:Extract<PreviewViewMessage,{type:'referencePickChoice'}>)=>{
        const request=pendingPick
        if(!request||request.state!=='choosing'||request.id!==raw.request||raw.generation!==generation||!pickCurrent(request))return
        request.state='planning'
        try{
          const identity=compiler.inspectPatternIdentity(request.original,entry)
          const selected=raw.selected
          const selection={start:request.selectionStart,end:request.selectionEnd}
          const currentDraft=request.draft?.snapshot
          const draftAuthority=currentDraft?{...compiler.inspectPatternIdentity(currentDraft,entry),trusted:true}:undefined
          const choices=request.fresh&&currentDraft&&draftAuthority
            ?compiler.freshReferenceExpressions(request.sites,request.original,currentDraft,entry,draftAuthority,request.fresh.file,selection,selected,request.fresh,raw.uses)
            :resolvePick(request,[selected],raw.uses)[0]?.choices??[]
          const labels=[...new Set(choices.map(choice=>choice.expression))]
          if(!labels.length){finishPick(request,'No accessible reference matches the selected geometry.');return}
          // The Canvas proposes one exact expression. Recheck it against the
          // current compiler evidence before the isolated runtime proof.
          const replacement=raw.preferredExpression
          if(typeof replacement!=='string'||!labels.includes(replacement)||!pickCurrent(request)){
            finishPick(request,'The selected reference is no longer accessible.');return
          }
          if(request.fresh&&currentDraft&&draftAuthority){
            const candidate=choices.find(choice=>choice.expression===replacement)
            const plan=candidate&&compiler.planFreshReference(request.sites,request.original,currentDraft,entry,draftAuthority,request.fresh.file,selection,candidate,request.fresh)
            if(!plan){finishPick(request,'The selected reference does not fit this draft argument.');return}
            const write=plan.write,doc=request.editor.document
            const proposed:PatternSnapshot={...currentDraft,revision:identity.revision+'-draft-'+request.id,
              files:currentDraft.files.map(source=>source.path===write.file
                ?{...source,text:source.text.slice(0,write.range.start)+write.newText+source.text.slice(write.range.end)}:source)}
            const proposalAuthority={...compiler.inspectPatternIdentity(proposed,entry),trusted:true}
            const all=[...(freshLedger?.choices??[]),{role:request.argument.role,selected,uses:raw.uses}]
            if(new Set(all.map(choice=>choice.role)).size!==all.length||!pickCurrent(request)){finishPick(request);return}
            if(!plan.completed){
              if(doc.getText().slice(write.range.start,write.range.end)!==write.oldText){finishPick(request);return}
              // Only the expected editor transaction can keep this partial
              // proof alive. No execution of placeholder-filled source.
              const ledger:FreshLedger={document:doc,version:doc.version+1,fingerprint:proposalAuthority.sourceFingerprint,
                predecessor:request.draft!.predecessor,file:write.file,callStart:plan.call.start,operation:request.fresh.operation,choices:all,...(plan.changes?{changes:plan.changes}:{})}
              expectedFreshWrite={ledger,write};finishPick(request,undefined,true)
              const range=new vscode.Range(doc.positionAt(write.range.start),doc.positionAt(write.range.end))
              if(!await submit('pick',doc,()=>request.editor.edit(builder=>builder.replace(range,write.newText),{undoStopBefore:true,undoStopAfter:true}))
                ||freshLedger!==ledger||!ledgerCurrent(ledger)){
                retireFresh(ledger);void vscode.window.showErrorMessage('The draft reference could not be kept current.');return
              }
              await vscode.window.showTextDocument(doc,{viewColumn:request.editor.viewColumn??sourceColumn,preserveFocus:false,preview:false})
              return
            }
            const old=request.original.files.find(source=>source.path===write.file)?.text
            const next=proposed.files.find(source=>source.path===write.file)?.text
            if(old===undefined||next===undefined){finishPick(request);return}
            let freshProof:NonNullable<PickRequest['proposal']>['fresh'],existingProof:NonNullable<PickRequest['proposal']>['existing']
            if(request.fresh.existing&&plan.changes){
              // The compiler's planner proved the complete ordered value
              // edits reconstruct this exact source. Keep all old use
              // rosters for the final real proposal.
              existingProof={target:request.fresh.existing.target,changes:plan.changes,choices:all}
            }else{
              if(next.slice(0,plan.insertion.start)+next.slice(plan.insertion.end)!==old){
                finishPick(request,'The draft no longer matches its previous Canvas.');return
              }
              const insertion:ArgumentEdit={file:write.file,range:{start:plan.insertion.start,end:plan.insertion.start},
                oldText:'',newText:next.slice(plan.insertion.start,plan.insertion.end)}
              freshProof={insertion,call:plan.call,operation:request.fresh.operation,choices:all}
            }
            const pattern=await compiler.preparePattern(proposed,entry,proposalAuthority,{canvasPreview:true})
            if(!pickCurrent(request)||!pattern.sourceSites){finishPick(request);return}
            request.proposal={sites:pattern.sourceSites,fingerprint:pattern.sourceFingerprint,edit:write,write,selected,uses:[],
              ...(freshProof?{fresh:freshProof}:{}),...(existingProof?{existing:existingProof}:{})}
            request.state='verifying'
            post({type:'verifyReferencePick',generation,request:request.id,pattern,authority:proposalAuthority})
            return
          }
          if(!request.draft){
            const prepared=await compiler.prepareReferencePick(request.sites,request.original,entry,{...identity,trusted:true},
              request.target!.id,request.argument.role,replacement,String(generation+1),request.readPlan)
            const after=prepared?.pattern.sourceSites??prepared?.pattern.selective?.sourceObservationSites
            if(!prepared||!after||!pickCurrent(request)){finishPick(request,'The selected reference does not fit this argument.');return}
            const {pattern,edit,authority}=prepared
            request.proposal={sites:after,readPlan:pattern.selective,fingerprint:pattern.sourceFingerprint,edit,write:edit,selected,uses:raw.uses,...(raw.centerPaths?{centerPaths:raw.centerPaths}:{})}
            request.state='verifying'
            post({type:'verifyReferencePick',generation,request:request.id,pattern,authority,...(request.readPlan?{selectiveEdit:edit}:{})})
            return
          }
          if(request.draft.privateScope&&request.readPlan&&currentDraft&&draftAuthority){
            const prepared=await compiler.preparePrivateDraftReference(request.readPlan,request.original,currentDraft,entry,draftAuthority,
              request.draft.privateScope.file,request.draft.cursor,replacement,identity.revision+'-draft-pick-'+request.id)
            const after=prepared?.pattern.selective?.sourceObservationSites
            if(!prepared||!after||!pickCurrent(request)){finishPick(request,'The selected reference does not fit this draft argument.');return}
            const {pattern,edit,write,authority}=prepared
            request.proposal={sites:after,readPlan:pattern.selective,fingerprint:pattern.sourceFingerprint,edit,write,selected,uses:raw.uses,...(raw.centerPaths?{centerPaths:raw.centerPaths}:{})}
            request.state='verifying'
            post({type:'verifyReferencePick',generation,request:request.id,pattern,authority,selectiveEdit:edit,selectiveDraft:{scope:request.draft.privateScope,write}})
            return
          }
          const planned=compiler.planSourceEdit(request.sites,request.original,entry,{...identity,trusted:true},request.target!.id,request.argument.role,replacement)
          if(!planned){finishPick(request,'The selected reference does not fit this argument.');return}
          const {cursor,whitespace}=request.draft
          const offset=cursor-planned.range.start
          const write={file:planned.file,range:{start:cursor,end:cursor},oldText:'',newText:planned.newText}
          const edit={...planned,newText:whitespace.slice(0,offset)+planned.newText+whitespace.slice(offset)}
          const proposed:PatternSnapshot={...request.original,revision:identity.revision+'-pick-'+request.id,files:request.original.files.map(source=>source.path===edit!.file
            ?{...source,text:source.text.slice(0,edit.range.start)+edit.newText+source.text.slice(edit.range.end)}:source)}
          const proposalAuthority={...compiler.inspectPatternIdentity(proposed,entry),trusted:true}
          const pattern=await compiler.preparePattern(proposed,entry,proposalAuthority,{canvasPreview:true})
          if(!pickCurrent(request)||!pattern.sourceSites){finishPick(request);return}
          request.proposal={sites:pattern.sourceSites,fingerprint:pattern.sourceFingerprint,edit,write,selected,uses:raw.uses}
          request.state='verifying'
          post({type:'verifyReferencePick',generation,request:request.id,pattern,authority:proposalAuthority})
        }catch(error){finishPick(request,'Canvas Pick: '+message(error))}
      }
      const receivePickVerification=async(raw:Extract<PreviewViewMessage,{type:'referencePickVerified'}>)=>{
        const request=pendingPick,proposal=request?.proposal
        if(!request||request.state!=='verifying'||!proposal||request.id!==raw.request||raw.generation!==generation||!pickCurrent(request))return
        request.state='claimed'
        const verified=raw.sourceFingerprint===proposal.fingerprint&&(!request.readPlan||!!proposal.readPlan&&raw.selectiveVerified===true)&&raw.outputs&&raw.uses&&(proposal.existing
          ?compiler.verifyExistingReferenceProposal(request.sites,proposal.sites,proposal.existing.target,proposal.existing.changes,proposal.existing.choices,raw.outputs,raw.uses)
          :proposal.fresh?compiler.verifyFreshReferenceProposal(request.sites,proposal.sites,proposal.fresh.insertion,proposal.fresh.call,proposal.fresh.operation,proposal.fresh.choices,raw.outputs,raw.uses)
          :request.readPlan&&proposal.readPlan?compiler.verifyPrivateReferenceTransportProposal(request.readPlan,proposal.readPlan,proposal.edit,request.target!,request.argument.role,proposal.selected,proposal.uses,raw.outputs,raw.uses,proposal.centerPaths,raw.centerPaths)
          :compiler.verifyReferenceProposal(request.sites,proposal.sites,proposal.edit,request.target!,request.argument.role,proposal.selected,proposal.uses,raw.outputs,raw.uses))
        if(!verified){
          if(request.target&&request.sites.pendingPicks?.some(p=>p.site===request.target!.id)){
            const slot=request.target.operation+' ('+request.argument.role+')'
            const distance=request.target.operation==='pathDistance'
            finishPick(request,vscode.env.language.startsWith('ja')
              ?slot+' を確定できませんでした。'+(distance?'始点と終点が選んだパス上にあるか確認してください。':'選んだ図形と、それを使う定義を確認してください。')+'今回の変更は書き込んでいません。'
              :'Could not confirm '+slot+'. '+(distance?'Check both points are on the selected path.':'Check the selected geometry and its dependents.')+' No edit was applied.')
          }else finishPick(request,'The proposed reference could not be verified against the selected geometry.')
          return
        }
        const editor=request.editor,doc=editor.document,edit=proposal.write
        if(doc.getText().slice(edit.range.start,edit.range.end)!==edit.oldText||!pickCurrent(request)||request.draft?.privateScope&&!panel.active){finishPick(request);return}
        if(request.fresh){freshLedger=undefined;expectedFreshWrite=undefined}
        const commit:PickCommit|undefined=!request.readPlan&&!request.draft&&edit.newText!==edit.oldText
          ?{request:request.id,generation,document:doc,version:request.version+1,edit,sites:proposal.sites}:undefined
        expectedPick=commit;nativePickSubmission=edit.newText!==edit.oldText
        finishPick(request,undefined,true)
        if(edit.newText!==edit.oldText){
          const range=new vscode.Range(doc.positionAt(edit.range.start),doc.positionAt(edit.range.end))
          let applied=false
          try{
            applied=await submit('pick',doc,()=>editor.edit(builder=>builder.replace(range,edit.newText),{undoStopBefore:true,undoStopAfter:true}))
          }finally{
            nativePickSubmission=false
            if(commit&&expectedPick===commit){
              expectedPick=undefined
              // A native change may be observed before the edit promise resolves.
              if(commit.generation===generation)post({type:'finishReferencePick',generation,request:commit.request})
              if(admitted?.pick===commit.request){
                if(!applied||doc.version!==commit.version)schedule()
                else if(commit.candidate)admitCandidate(commit.candidate)
              }
            }
            refreshPending()
          }
          if(!applied){void vscode.window.showErrorMessage('The reference could not be written.');return}
        }
        await vscode.window.showTextDocument(doc,{viewColumn:editor.viewColumn??sourceColumn,preserveFocus:false,preview:false})
      }
      let layerNavigationSequence=0
      const receiveLayerNavigation=async(raw:Extract<PreviewViewMessage,{type:'layerNavigation'}>)=>{
        const captured=published,request=++layerNavigationSequence
        const isCurrent=()=>request===layerNavigationSequence&&published===captured&&lastAccepted===captured&&raw.generation===generation
          &&raw.sourceFingerprint===captured?.sourceFingerprint&&panel.active&&!pendingPick&&!pendingCopy&&!pendingDrag&&!pendingStep&&!pointCreation&&!expectedDragCommit&&current(false,selectiveRead)
        const sites=captured?.sites??(selectiveRead?captured?.readSites:undefined)
        if(!captured||!sites||!isCurrent())return
        const locations=typeScriptLayerNavigationLocations(sites,raw.kind,raw.targets)
        if(!locations)return
        try{
          // Same named Layer can denote distinct declarations or assignments.
          // No source edit or geometry command is authorized by this chooser.
          const options=locations.map(location=>{
            const source=captured.snapshot.files.find(file=>file.path===location.file)?.text
            if(source===undefined||location.range.end>source.length)throw Error('Layer source changed')
            const lines=source.slice(0,location.range.start).split(/\r\n|\n|\r/)
            return {label:location.file+':'+lines.length+':'+(lines.at(-1)!.length+1),location}
          })
          const chosen=options.length===1?options[0]:await nativeShowQuickPick(options,{
            placeHolder:vscode.env.language.startsWith('ja')?'レイヤーの参照先を選択':'Choose Layer source location'
          })
          if(!chosen||!options.includes(chosen)||!isCurrent())return
          const location=chosen.location,file=regular(resolve(root,...location.file.split('/')),root)
          const targetDocument=nativeHistory?await reader.openDocument(location.file):await vscode.workspace.openTextDocument(vscode.Uri.file(file))
          if(!isCurrent()||location.range.start<0||location.range.end<=location.range.start||location.range.end>targetDocument.getText().length)return
          const range=new vscode.Range(targetDocument.positionAt(location.range.start),targetDocument.positionAt(location.range.end))
          const column=vscode.window.visibleTextEditors.find(editor=>editor.document===targetDocument)?.viewColumn??sourceColumn
          await vscode.window.showTextDocument(targetDocument,{viewColumn:column,selection:range,preview:false})
        }catch(error){if(isCurrent())void vscode.window.showErrorMessage('Canvas Layer: '+message(error))}
      }
      const coldCurrent=(owner:ColdNavigation)=>coldNavigation===owner&&generation===owner.generation&&published===owner.prior&&lastAccepted===owner.prior&&
        !!owner.prior.readPlan&&!owner.prior.sites&&requestCurrent(owner.request)&&vscode.window.state.focused&&owner.request.editor?.selections.length===1
      const receiveColdRequest=async(raw:Extract<PreviewViewMessage,{type:'coldProbeRequest'}>)=>{
        const request=pendingNavigation,prior=published,intent=raw.intent
        if(!selectiveRead||!request||request.kind!=='reveal'||request.id!==raw.request||raw.generation!==generation||!requestCurrent(request)||
          !prior?.readPlan||prior.sites||lastAccepted!==prior||raw.sourceFingerprint!==prior.sourceFingerprint||!intent||typeof intent.id!=='string'||intent.id.length>128||
          typeof intent.predecessor!=='string'||intent.predecessor.length>128||!Number.isSafeInteger(intent.generation)||intent.generation<=0||
          intent.offset!==request.offset||intent.file!==relative(root,canonicalPath(request.editor!.document.uri)).split(sep).join('/')){
          if(intent&&raw.generation===generation&&Number.isSafeInteger(raw.request))post({type:'cancelColdProbe',generation,request:raw.request,intent,...(request?.id===raw.request&&requestCurrent(request)?{failed:true as const}:{})})
          return
        }
        if(coldNavigation||request.coldAttempted)return
        request.coldAttempted=true
        const owner:ColdNavigation={generation,request,intent:structuredClone(intent),prior};coldNavigation=owner
        try{
          const fresh=snapshot(String(generation)),identity=compiler.inspectPatternIdentity(fresh,entry)
          const prepared=await compiler.prepareColdComputedProbe(prior.readPlan,fresh,entry,{...identity,trusted:true},intent.file,intent.offset,Uint8Array.from(wasm),owner.intent)
          if(!coldCurrent(owner)){compiler.retireColdComputedProbe(prior.readPlan,owner.intent);if(coldNavigation===owner)retireColdNavigation(owner);return}
          owner.prepared=prepared;post({type:'coldProbePrepared',generation,request:request.id,intent:owner.intent,prepared})
        }catch{if(coldNavigation===owner)retireColdNavigation(owner,true,coldCurrent(owner))}
      }
      const receiveColdResult=(raw:Extract<PreviewViewMessage,{type:'coldProbeResult'}>)=>{
        const owner=coldNavigation
        if(!owner||owner.generation!==raw.generation||owner.request.id!==raw.request||JSON.stringify(owner.intent)!==JSON.stringify(raw.intent)||!owner.prepared)return
        if(!coldCurrent(owner)){retireColdNavigation(owner);return}
        try{
          const fresh=snapshot(String(generation)),identity=compiler.inspectPatternIdentity(fresh,entry),prepared=owner.prepared
          owner.prepared=undefined
          let nativeCounts:import('@nuinuicad/sdk/development').ColdProbeReceipt['counts']|undefined
          const computed=raw.reply&&compiler.verifyColdComputedProbe(prepared,owner.prior.readPlan!,fresh,entry,{...identity,trusted:true},owner.intent.file,owner.intent.offset,Uint8Array.from(wasm),raw.reply,counts=>{nativeCounts=counts})
          if(!computed||!coldCurrent(owner)){retireColdNavigation(owner,true,coldCurrent(owner));return}
          owner.computed=computed
          if(context.extensionMode===vscode.ExtensionMode.Test&&nativeCounts)pickHistory.push({type:'coldProbeVerified',generation,request:owner.request.id,site:computed.site,computedName:computed.name,geometry:[computed.geometry],selectiveNativeCalls:nativeCounts.constructions,selectiveNativeDispatches:nativeCounts.dispatches})
          post({type:'coldProbeGrant',generation,request:owner.request.id,intent:owner.intent,computed})
        }catch{if(coldNavigation===owner)retireColdNavigation(owner,true,coldCurrent(owner))}
      }
      const receiveNavigation=async(raw:Extract<PreviewViewMessage,{type:'navigation'}>)=>{
        const request=pendingNavigation
        if(!request||request.id!==raw.request||raw.generation!==generation||!requestCurrent(request))return
        const target=raw.target
        if(coldNavigation?.request===request&&(!coldNavigation.computed||target?.kind!=='call'||target.site!==coldNavigation.computed.site))return
        const location=target&&(target.kind==='call'||target.kind==='definition')&&typeof target.site==='string'
          ?canvasSourceLocation((published!.sites??published!.readSites)!,target):undefined
        if(!location){
          retireColdNavigation();pendingNavigation=undefined
          void vscode.window.showInformationMessage('No unique visible Canvas occurrence matches this source location.')
          return
        }
        if(request.kind==='reveal'){post({type:'applyReveal',generation,request:request.id});return}
        try{
          const file=regular(resolve(root,...location.file.split('/')),root)
          const document=nativeHistory?await reader.openDocument(location.file):await vscode.workspace.openTextDocument(vscode.Uri.file(file))
          if(!requestCurrent(request)||location.range.start<0||location.range.end<=location.range.start||location.range.end>document.getText().length)return
          const range=new vscode.Range(document.positionAt(location.range.start),document.positionAt(location.range.end))
          pendingNavigation=undefined
          const column=vscode.window.visibleTextEditors.find(editor=>editor.document===document)?.viewColumn??sourceColumn
          await vscode.window.showTextDocument(document,{viewColumn:column,selection:range,preview:false})
        }catch(error){if(requestCurrent(request))void vscode.window.showErrorMessage('Canvas definition: '+message(error))}
      }
      let awaitingVisual:{intent:VisualIntent;fingerprint:string}|undefined
      const retireAwaitingVisual=()=>{
        const waiting=awaitingVisual;awaitingVisual=undefined
        waiting?.intent.retire()
      }
      const resumeAwaitingVisual=()=>{
        const waiting=awaitingVisual
        if(!waiting)return
        if(!waiting.intent.current()||disposed||retired||!vscode.workspace.isTrusted){retireAwaitingVisual();return}
        if(!panel.visible||!published||published!==lastAccepted||published.generation!==generation)return
        if(published.sourceFingerprint!==waiting.fingerprint||!current(false,true)||
          sessions.get(key)?.resumeVisual!==armVisual||matching(waiting.intent.editor.document).length!==1){retireAwaitingVisual();return}
        const {intent}=waiting
        if(intent.kind==='pick'&&!nativeCanvasWritePermissionIsCurrent(intent.editor.document)){retireAwaitingVisual();return}
        // Consume once before invoking the existing visual operation, which
        // may intentionally move focus into Canvas.
        retireAwaitingVisual()
        if(intent.kind==='pick')requestPick(intent.editor)
        else requestReveal(intent.editor)
      }
      const armVisual=(intent:VisualIntent,expectedFingerprint?:string)=>{
        if(awaitingVisual?.intent!==intent)retireAwaitingVisual()
        if(!intent.current()||disposed||retired){intent.retire();return}
        try{
          const identity=compiler.inspectPatternIdentity(snapshot(String(generation)),entry)
          if(expectedFingerprint&&identity.sourceFingerprint!==expectedFingerprint||
            !reader.tracked.has(canonicalPath(intent.editor.document.uri))){intent.retire();return}
          intent.track(reader)
          awaitingVisual={intent,fingerprint:identity.sourceFingerprint}
          if(!panel.visible)panel.reveal(panel.viewColumn,true)
          resumeAwaitingVisual()
        }catch{retireAwaitingVisual();intent.retire()}
      }
      const sessionDispose=(keepNativePanel=false)=>{if(disposed)return;retireAwaitingVisual();retireColdNavigation(coldNavigation,false,false,true);retirePaintSourceIntent();paintSourceRefresh=undefined;if(pendingPick?.argument.marker)markers.select(pendingPick.editor);finishPointConversion();disposed=true;numericPublication=undefined;numericCanvasState=undefined;rootDiscovery=undefined;if(barrier?.owner.dispose===sessionDispose)setHoldNativeResult(false);finishPointCreation();expectedPointCommit=undefined;sourcePositions.disposeSession(creationAnchorSession,document);generation++;clearTimeout(timer);clearStepTimer(pendingStep);clearStepTimer(pendingDrag?.step);retireStepContinuation();if(sessions.get(key)?.dispose===sessionDispose)sessions.delete(key);for(const item of subscriptions)item.dispose();if(!keepNativePanel)panel.dispose();refreshPickSources();refreshContext()}
      if(reusingNative){const inert=cleanupReusedNative!;cleanupReusedNative=()=>{sessionDispose(true);inert()}}
      let gridPending=false
      const grid=(settings:CanvasGridSettings)=>{
        gridPending=!ready||!panel.visible
        if(!gridPending&&!retired)post({type:'canvasGrid',generation,grid:settings})
      }
      let lastRibbonKey:string|undefined
      const ribbon=()=>{
        if(!ribbonHost||!ready||!panel.visible||retired)return
        const data=ribbonHost.get()
        const key=JSON.stringify([generation,data.positions,data.presentation.locale])
        if(key===lastRibbonKey)return
        lastRibbonKey=key
        post({type:'canvasRibbonPresentation',generation,...data})
      }
      sessions.set(key,{rootDocument:document,containsDocument:doc=>!disposed&&!retired&&!document.isClosed&&!doc.isClosed&&doc.uri.scheme==='file'&&reader.tracked.has(canonicalPath(doc.uri)),
        resumeVisual:armVisual,nativeEditPending,discoveryFor,
        ...(nativeHistory?{retireForReplacement:()=>sessionDispose(true),revealNativeDestination:(editor:vscode.TextEditor)=>{
          if(disposed||retired||editor.document!==document||activeEntryEditor()!==editor||editor.selections.length!==1||nativeEditPending()||!nativeHistory.allowsEdit(document,document)||!nativeCanvasWritePermissionIsCurrent(document))return false
          revealExistingCanvas(panel,false);return true
        }}:{}),
        ...(context.extensionMode===vscode.ExtensionMode.Test&&nativeHistory?{testNativeHistoryFrame:()=>{
          const current=numericCanvasScope(),frame=testNativeHistoryFrame
          return frame&&current&&sameNumericCanvasScope(frame.scope,current)&&panel.active&&numericCanvasState?.active&&numericCanvasState.enabled?frame:undefined
        }}:{}),
        ...(pairedDragCapture?{pairedDragStatus:()=>({documentUri:document.uri.toString(),documentVersion:document.version,generation,numericEpoch,focused:vscode.window.state.focused,visible:panel.visible,active:panel.active,numericActive,scope:numericCanvasScope(),ordinaryCurrent:!!published?.sites&&published.generation===generation&&lastAccepted===published&&!published.paintOnly&&!retired&&!disposed,pendingNativeEdit:nativeEditPending()||!!expectedDragCommit})}:{}),
        live:()=>ready&&!retired&&panel.visible&&vscode.workspace.isTrusted,
        command:commandId=>post({type:'canvasCommand',generation,commandId}),
        canClearSelection:()=>selectionAvailable&&!!published&&published.generation===generation,canConvertPoints,canStep,
        canSelectInstance:()=>instanceSelectionAvailable&&!!published&&published.generation===generation,
        canSelectBelongingRange:()=>rangeSelectionAvailable&&!!published&&published.generation===generation,
        canCreatePoint,creatingPoint:()=>!!pointCreation,createPoint:beginPointCreation,pointConversionOffer,convertPoint:requestPointConversion,
        grid,ribbon,dispose:sessionDispose,active:()=>!disposed&&panel.active,canReveal:doc=>!disposed&&panel.visible&&doc.uri.scheme==='file'&&reader.tracked.has(canonicalPath(doc.uri)),reveal:requestReveal,inspect:requestInspection,definition:requestDefinition,pick:requestPick,copy:requestCopy,step:requestStep})
      refreshPickSources()
      editorListener??=vscode.window.onDidChangeActiveTextEditor(refreshContext)
      refreshContext()
      const admitCandidate=(raw:Extract<PreviewViewMessage,{type:'candidate'}>)=>{
        if(disposed||pendingPick?.draft||freshLedger||raw.generation!==generation||admitted?.generation!==generation||raw.sourceFingerprint!==admitted.sourceFingerprint)return
        if(raw.paintOnly&&(!selectiveRead||!pendingPreview?.pattern.selective?.styleRevision||!pendingPreview.pattern.selective.sourceObservationSites||pendingPreview.freshSource||admitted.privateDrag!==undefined||admitted.pick!==undefined||admitted.creation!==undefined)){schedule();return}
        if(!vscode.workspace.isTrusted){retired=true;invalidate();post({type:'invalidate',generation,diagnostic:'Canvas preview permission expired. Open it explicitly again.'});return}
        let creationAcceptedRun:number|undefined
        if(admitted.creation!==undefined){
          const commit=expectedPointCommit
          if(!commit||commit.request!==admitted.creation||!commit.observed||commit.generation+1!==generation){schedule();return}
          if(!commit.nativeDone){commit.candidate=raw;creationObservation(commit.run,'awaiting native result');return}
          expectedPointCommit=undefined
          if(raw.creation!==admitted.creation||commit.document.version!==commit.version){schedule();return}
          creationAcceptedRun=commit.run
        }else if(raw.creation!==undefined){schedule();return}
        if(raw.artifactKey!==undefined||pendingPreview?.generation===generation){
          if(!pendingPreview||pendingPreview.generation!==generation||pendingPreview.pattern.sourceFingerprint!==raw.sourceFingerprint
            ||!previewArtifacts.admits(raw,raw.artifactKey))return
        }
        if(admitted.privateDrag!==raw.privateDrag){schedule();return}
        if(admitted.privateDrag!==undefined){
          const commit=privateDragCommit
          if(!commit||commit.request!==admitted.privateDrag||commit.generation+1!==generation||commit.document.version!==commit.version){schedule();return}
          if(!commit.nativeDone){commit.candidate=raw;noteCommand('private-drag:awaiting-native-result');return}
          privateDragCommit=undefined
          noteCommand('private-drag:verified-publication')
        }
        if(admitted.pick!==raw.pick){schedule();return}
        if(expectedPick&&expectedPick.request===raw.pick){expectedPick.candidate=raw;return}
        try{
          const latest=compiler.inspectPatternIdentity(snapshot(String(generation)),entry)
          if(latest.sourceFingerprint!==admitted.sourceFingerprint){schedule();return}
          const restorePaths=paintSourceIntent?.generation===generation&&paintSourceIntent.fingerprint===admitted.sourceFingerprint&&!raw.paintOnly?paintSourceIntent.paths:restoreConversion?.fingerprint===admitted.sourceFingerprint?restoreConversion.paths:undefined
          restoreConversion=undefined
          if(admitted.pick!==undefined)noteCommand('pick:verified-publication')
          if(creationAcceptedRun!==undefined)creationObservation(creationAcceptedRun,'verified publication')
          // Current accepted graph grants source routing for the exact
          // author buffers it actually contains, not a stale Pick roster.
          for(const doc of vscode.workspace.textDocuments){
            if(doc.isClosed||!isTypeScriptCanvasSource(doc))continue
            const file=relative(root,canonicalPath(doc.uri)).split(sep).join('/')
            if(admitted.snapshot.files.some(source=>source.path===file&&source.text===doc.getText())){
              watchEntryRoot(root)
              listenForEntryChanges()
              ownStepSource(doc,{root,canonicalPath,paths:reader.tracked})
            }
          }
          retainedSourceVisual=undefined;published=raw.paintOnly?{...admitted,sites:undefined,readSites:undefined,readPlan:undefined,paintOnly:true}:admitted;admitted=undefined;post({type:'accept',generation,restorePaths,...(pairedDragCapture?{pairedDragSourceVersion:document.version}:{})});refreshContext()
        }catch(error){invalidate();post({type:'invalidate',generation,diagnostic:message(error)})}
      }
      let numericVisible=panel.visible,numericActive=panel.active,numericFocused=vscode.window.state.focused
      const numericCanvasScope=()=>{
        const captured=numericPublication
        if(!captured||captured.prior!==published||published!==lastAccepted||published.generation!==generation||document.version!==captured.scope.revision||
          captured.scope.session!==numericSession||!panel.visible||disposed||retired||!vscode.workspace.isTrusted||!vscode.window.state.focused)return undefined
        const buffers=privateBufferPaths(published)
        return buffers.size===captured.buffers.size&&[...captured.buffers].every(([file,b])=>buffers.get(file)===b.doc&&!b.doc.isClosed&&b.doc.version===b.version)?captured.scope:undefined
      }
      const publishNumericCanvasState=()=>{
        numericCanvasState={epoch:numericEpoch,active:numericActive&&panel.active,enabled:numericEpochEnabled,scope:numericCanvasScope()}
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericActivationHostState',generation,state:numericCanvasState})
        post({type:'numericCanvasState',generation,state:numericCanvasState})
      }
      const numericActivationContextAvailable=()=>!pendingDrag&&!pendingStep&&!pendingPick&&!pendingCopy&&!pointCreation&&!pendingPointConversion&&!paintSourceIntent&&!expectedDragCommit&&!nativeEditPending()
      const confirmCurrentNumericOwner=(raw:Extract<PreviewViewMessage,{type:'numericActivationOwnerProbe'}>)=>{
        // Read-only confirmation for a tentative focused held intent. Do
        // not activate/reveal/focus a panel, execute geometry or relax the
        // independently current exact Source guard in requestDrag.
        const scope=numericCanvasScope()
        const granted=Number.isSafeInteger(raw.intent)&&raw.intent>0&&raw.generation===generation&&raw.epoch===numericEpoch&&numericActive&&panel.active&&panel.visible&&
          activeCanvas()===sessions.get(key)&&numericCanvasState?.active===true&&numericCanvasState.enabled&&numericCanvasState.epoch===numericEpoch&&numericActivationContextAvailable()&&!!scope&&
          sameNumericCanvasScope(numericCanvasState.scope,scope)&&sameNumericCanvasScope(raw.scope,scope)
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericActivationOwnerObserved',generation,epoch:numericEpoch,intent:raw.intent,granted})
        if(granted){
          const reply:PreviewHostMessage={type:'numericActivationOwnerReceipt',generation,epoch:numericEpoch,intent:raw.intent,state:{epoch:numericEpoch,active:true,enabled:true,scope}}
          const hold=testOwnerReceiptHold
          if(context.extensionMode===vscode.ExtensionMode.Test&&hold&&!hold.deliver&&hold.state.epoch===numericEpoch&&sameNumericCanvasScope(hold.state.scope,scope))hold.deliver=()=>post(reply)
          else post(reply)
        }
      }
      const syncNumericInteraction=(focused:boolean,retireUnclaimed=false,activationOnly=false,viewStateAt?:number)=>{
        const previous=numericCanvasState,scope=numericCanvasScope()
        const eligible=activationOnly&&!!scope&&numericActivationContextAvailable()&&
          previous?.active===false&&previous.enabled&&previous.epoch===numericEpoch&&sameNumericCanvasScope(previous.scope,scope)
        numericVisible=panel.visible
        numericActive=panel.active
        numericFocused=focused
        const interaction=nextNumericInteraction(numericEpoch,focused,numericVisible)
        numericEpoch=interaction.epoch;numericEpochEnabled=interaction.enabled
        numericCanvasState={epoch:numericEpoch,active:numericActive&&panel.active,enabled:numericEpochEnabled,scope:focused?scope:undefined}
        const step=pendingStep??pendingDrag?.step,pointer=pendingDrag&&!pendingDrag.step?pendingDrag:undefined
        const actions=typeScriptCanvasWindowBlurActions(interaction.enabled&&!retireUnclaimed,{stepPending:!!step,stepContinuation:!!stepContinuation,pointer:pointer?.state})
        if(actions.recoverStep&&step)recoverStep(step)
        if(actions.retireContinuation)retireStepContinuation()
        if(actions.finishPointer&&pointer)finishDrag(pointer)
        const activationFrom=eligible&&interaction.enabled&&numericCanvasState.active?previous:undefined
        const message:PreviewHostMessage={type:'numericInteraction',generation,...interaction,canvasState:numericCanvasState,...(activationFrom?{activationFrom}:{}),
          claimed:pendingDrag?.state==='claimed'?pendingDrag.id:expectedDragCommit?.request}
        const hold=testActivationHold
        const testHeld=context.extensionMode===vscode.ExtensionMode.Test&&!!hold&&!hold.deliver&&!!activationFrom&&hold.predecessor.epoch===activationFrom.epoch&&sameNumericCanvasScope(hold.predecessor.scope,activationFrom.scope)
        if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'numericActivationHostState',generation,state:numericCanvasState,...(activationFrom?{activationFrom}:{}),viewStateAt,computedAt:performance.timeOrigin+performance.now(),testHeld})
        if(testHeld&&hold){
          // Preserve the exact outgoing activation receipt, never mint or
          // replay an artificial epoch. Single-use diagnostic only.
          hold.deliver=()=>post(message)
        }else post(message)
      }
      subscriptions.push(vscode.workspace.onDidOpenTextDocument(doc=>{refreshPickSources();if(privateDraft&&relevant(doc.uri)&&!privateDraftBuffersCurrent(privateDraft)){privateDraft=undefined;schedule()}}),
        panel.onDidDispose(()=>sessionDispose()),panel.onDidChangeViewState(()=>{
        const viewStateAt=context.extensionMode===vscode.ExtensionMode.Test?performance.timeOrigin+performance.now():undefined
        if(coldNavigation&&!panel.visible)retireColdNavigation()
        if(paintSourceIntent&&(!panel.visible||!paintSourceIntent.editor&&!panel.active))retirePaintSourceIntent()
        refreshPickSources()
        if(pendingPointConversion&&(!panel.visible||pendingPointConversion.canvasFocus&&!panel.active&&!pendingPointConversion.transition))finishPointConversion()
        if(pointCreation&&(!panel.visible||!panel.active&&(pointCreation.privateRead||pointCreation.inFlight||pointCreation.waiting)))finishPointCreation()
        if(numericVisible!==panel.visible)syncNumericInteraction(vscode.window.state.focused,false,false,viewStateAt)
        // A visible Canvas can lose activation to the Source editor and
        // regain it before an old pointer start is delivered. Synchronize on
        // reactivation; no geometry evaluation is required for that gesture.
        else if(!numericActive&&panel.active)syncNumericInteraction(vscode.window.state.focused,true,numericFocused&&vscode.window.state.focused,viewStateAt)
        else if(numericActive!==panel.active){numericActive=panel.active;publishNumericCanvasState()}
        refreshContext()
        if(panel.visible&&stepResyncOnShow){stepResyncOnShow=false;schedule()}
        if(gridPending&&ready&&panel.visible)grid(getGrid())
        ribbon()
        if(panel.visible){flushDraggableRoster();resumeAwaitingVisual()}
        if(panel.active&&pendingPick?.waitingRoster)receiveKeyboardPickRequest(pendingPick.waitingRoster)
        if(panel.active)pumpPointCreation()
        if(privateDraft&&!panel.visible){privateDraft=undefined;schedule()}
        else if(pendingPick?.draft?.privateScope&&!panel.active)finishPick(pendingPick)
        if(pendingCopy&&!panel.active)finishCopy(pendingCopy)
        if(pendingDrag&&pendingDrag.state!=='claimed'&&(pendingDrag.step?!stepCurrent(pendingDrag.step):!panel.active))finishDrag(pendingDrag)
      }),panel.webview.onDidReceiveMessage((incoming:PreviewViewMessage&{previewInstance?:string})=>{
        if(!incoming||typeof incoming!=='object')return
        const {previewInstance:receivedInstance,...rest}=incoming,raw=rest as PreviewViewMessage
        if(previewInstance&&receivedInstance!==previewInstance)return
        if(!disposed&&raw?.type==='ready'){
          if(!previewArtifacts.ready(raw.documentId))return
          retireColdNavigation(coldNavigation,false,false,true)
          if(pairedCapture){pairedDocumentId=raw.documentId;pairedReadyAt=performance.now();pairedAccepted=undefined}
          pendingPreview=undefined
          const recreated=ready,priorGeneration=generation
          ready=true
          numericSession=raw.documentId;numericPublication=undefined
          // The canonical post gate requires ready; seed the exact current
          // native Source only after that transition, including recreated views.
          if(pairedDragCapture)post({type:'pairedDragSource',generation,version:document.version,text:document.getText()})
          syncNumericInteraction(vscode.window.state.focused,recreated)
          if(!expectedDragCommit&&generation===priorGeneration)schedule()
          grid(getGrid());ribbon()
        }
        else if(!disposed&&raw?.type==='paintSourceCancelled'){if(raw.generation===generation)retirePaintSourceIntent()}
        else if(!disposed&&raw?.type==='previewTerminalFailure'){terminalPreviewFailure(raw.generation)}
        else if(!disposed&&raw?.type==='previewArtifactObserved'){if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)}
        else if(!disposed&&(raw?.type==='previewArtifactMissing'||raw?.type==='previewArtifactRejected')){
          const proposal=pendingPreview
          if(!proposal||raw.generation!==generation||proposal.generation!==generation||admitted?.generation!==generation
            ||admitted.sourceFingerprint!==raw.sourceFingerprint||proposal.pattern.sourceFingerprint!==raw.sourceFingerprint
            ||!previewArtifacts.admits(raw,raw.key))return
          if(raw.type==='previewArtifactRejected'){
            previewArtifacts.rejected(raw,raw.key);pendingPreview=undefined;admitted=undefined;terminalPreviewFailure(raw.generation);return
          }
          const artifact=previewArtifacts.missing(raw,raw.key)
          if(!artifact)return
          try{
            // Missing bytes did not start a Worker. Retire the lost-byte
            // acknowledgment even if the source changed; only the exact
            // still-admitted revision may receive this request's one seed.
            if(!vscode.workspace.isTrusted||compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint!==raw.sourceFingerprint){schedule();return}
            postOrdinaryPreview(proposal,artifact)
          }catch{schedule()}
        }
        else if(raw?.type==='ribbonGridCommand'||raw?.type==='ribbonPositionCommit'){
          if(disposed||retired||raw.generation!==generation||!panel.visible||!panel.active||activeCanvas()!==sessions.get(key)||!vscode.workspace.isTrusted)return
          if(raw.type==='ribbonGridCommand'){
            if(raw.commandId==='toggleCanvasGrid'||raw.commandId==='toggleCanvasGridSnap'||raw.commandId==='configureCanvasGrid')void vscode.commands.executeCommand('nuinuiCAD.'+raw.commandId)
          }else if(ribbonHost&&typeof raw.ribbonId==='string'&&Number.isFinite(raw.x)&&Number.isFinite(raw.y)){
            void ribbonHost.commit(raw.ribbonId,raw.x,raw.y).catch(()=>undefined)
          }
        }
        else if(!disposed&&(raw?.type==='pointConversionBaseCancelled'||raw?.type==='pointConversionBaseChoice')){
          const request=pendingPointConversion
          if(!request||request.id!==raw.request||raw.generation!==generation||request.state==='claimed')return
          if(raw.type==='pointConversionBaseCancelled'||!request.choose||!pointConversionCurrent(request))finishPointConversion(request)
          else {const choose=request.choose;request.choose=undefined;choose(raw)}
        }
        else if(!disposed&&raw?.type==='pointConversionFrame'){void planPointConversion(raw)}
        else if(!disposed&&raw?.type==='pointConversionVerified'){
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdPointConversionProof){
            heldPointConversions.push(()=>verifyPointConversion(raw))
            pickHistory.push({type:'pointConversionStatus',generation,request:raw.request,state:'verification held'})
          }else void verifyPointConversion(raw)
        }
        else if(!disposed&&raw?.type==='pointCreationStarted'){
          if(pointCreation?.run===raw.run&&raw.generation===generation){pointCreation.started=true;refreshPending();pumpPointCreation()}
        }else if(!disposed&&raw?.type==='pointCreationFinished'){
          if(pointCreation?.run===raw.run)finishPointCreation()
        }else if(!disposed&&raw?.type==='pointCreationClick'){
          const mode=pointCreation,point=raw.point
          if(mode?.started&&mode.run===raw.run&&(raw.generation===generation||raw.generation===mode.displayGeneration)&&panel.active&&
            point&&Number.isFinite(point.x)&&Number.isFinite(point.y)){
            mode.queue.push({x:point.x,y:point.y});creationObservation(mode.run,'click queued');pumpPointCreation()
          }
        }else if(!disposed&&raw?.type==='pointCreationFrame'){
          void planPointCreation(raw)
        }else if(!disposed&&raw?.type==='pointCreationVerified'){
          const apply=()=>{void verifyPointCreation(raw).finally(()=>{
            if(context.extensionMode===vscode.ExtensionMode.Test&&raw.privateVerified)
              creationObservation(raw.run,'private proof response settled')
          })}
          if(context.extensionMode===vscode.ExtensionMode.Test){
            if(raw.privateVerified)pickHistory.push(raw)
            if(holdPickVerification){creationObservation(raw.run,'verification held');heldPickVerifications.push(apply);return}
          }
          apply()
        }else if(!disposed&&raw?.type==='pairedSourceReaction'){
          if(pairedCapture&&pairedSourceChange&&pairedSourceChange.firstResponseAt===undefined&&raw.documentId===pairedDocumentId&&
            raw.sourceVersion===pairedSourceChange.version&&raw.sourceVersion===document.version&&raw.generation<=generation)
            pairedSourceChange.firstResponseAt=performance.now()
        }else if(!disposed&&raw?.type==='pairedCurrentFrame'){
          const receivedAt=performance.now(),accepted=pairedAccepted
          if(pairedCapture&&accepted&&raw.documentId===pairedDocumentId&&raw.generation===generation&&accepted.generation===generation&&
            raw.sourceFingerprint===accepted.fingerprint&&published===lastAccepted&&published?.sites&&accepted.version===document.version&&current(false)){
            const buffers=privateBufferPaths(published)
            if(buffers.size===accepted.buffers.size&&[...accepted.buffers].every(([file,b])=>buffers.get(file)===b.doc&&!b.doc.isClosed&&b.doc.version===b.version)){
              latestObservation={...raw,hostReceivedAt:receivedAt,hostAcceptedAt:performance.now(),hostPanelOpenedAt:pairedPanelOpenedAt,hostReadyAt:pairedReadyAt,sourceVersion:accepted.version,...(pairedSourceChange?.version===accepted.version&&pairedSourceChange.firstResponseAt!==undefined?{hostSourceFirstResponseAt:pairedSourceChange.firstResponseAt}:{})}
              pickHistory.push(latestObservation)
            }
          }
        }else if(!disposed&&raw?.type==='candidate'){
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdCandidate){
            heldCandidates.push(()=>admitCandidate(raw));latestObservation=raw
          }else admitCandidate(raw)
        }else if(!disposed&&raw?.type==='acceptedDisplay'){
          if(published?.generation===raw.generation&&published.sourceFingerprint===raw.sourceFingerprint&&!!published.paintOnly===!!raw.paintOnly){
            if(raw.artifactReceipt&&pendingPreview?.generation!==raw.generation)return
            if(pendingPreview?.generation===raw.generation){
              if(!previewArtifacts.confirm(raw,raw.artifactReceipt))previewArtifacts.retire()
              else if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push({type:'previewArtifactObserved',generation:raw.generation,phase:'confirmed'})
              pendingPreview=undefined
            }
            lastAccepted=published;privateDraft=undefined
            numericPublication=undefined
            if(numericSession&&published.sites&&!published.readPlan&&!published.paintOnly){
              const buffers=privateBufferPaths(published),sources=new Map(published.snapshot.files.map(source=>[source.path,source.text]))
              // Capture actual matching open-buffer bytes and revisions at
              // admission, not a new graph or Worker evaluation. The offer
              // can only mint a pointer request; requestDrag still checks
              // actual confined disk/source identity before any preparation.
              if(buffers.get(entry.file)===document&&[...buffers].every(([file,doc])=>sources.get(file)===doc.getText()))
                numericPublication={prior:published,scope:{session:numericSession,generation,revision:document.version,fingerprint:published.sourceFingerprint},buffers:new Map([...buffers].map(([file,doc])=>[file,{doc,version:doc.version}]))}
            }
            publishNumericCanvasState()
            if(pairedCapture&&published.sites&&!published.readPlan)pairedAccepted={generation:published.generation,fingerprint:published.sourceFingerprint,version:document.version,
              buffers:new Map([...privateBufferPaths(published)].map(([file,doc])=>[file,{doc,version:doc.version}]))}
            acceptedPrivateBuffers=published.readPlan?{prior:published,buffers:new Map([...privateBufferPaths(published)].flatMap(([file,doc])=>
              published!.snapshot.files.some(source=>source.path===file&&source.text===doc.getText())?[[file,{doc,version:doc.version}] as const]:[]))}:undefined
            retainedDragDisplay=undefined;flushDraggableRoster();refreshContext()
            if(sourceEditor&&published.sites){
              const editor=sourceEditor
              const file=relative(root,canonicalPath(editor.document.uri)).split(sep).join('/')
              if(published.snapshot.files.some(f=>f.path===file&&f.text===editor.document.getText()))
                markers.publish(editor,published.sites.calls.filter(c=>c.file===file).flatMap(c=>c.arguments.filter(a=>a.marker)))
            }
            const intent=paintSourceIntent
            if(paintSourceRefresh?.generation===generation)paintSourceRefresh=undefined
            if(intent?.kind==='layer'&&intent.layer&&intent.generation===generation){
              if(!published.paintOnly&&published.sourceFingerprint===intent.fingerprint&&panel.active&&current(false,true))
                post({type:'resolvePaintLayerNavigation',generation,intent:intent.layer,sourceFingerprint:intent.fingerprint})
              else retirePaintSourceIntent()
            }
            if(intent&&intent.generation===generation&&intent.kind!=='motion'&&intent.kind!=='layer'){
              retirePaintSourceIntent()
              if(!published.paintOnly&&published.sourceFingerprint===intent.fingerprint&&current(false,true)){
                if(intent.editor){
                  const editor=intent.editor
                  if(vscode.window.activeTextEditor===editor&&!editor.document.isClosed&&editor.document.version===intent.version&&editor.selections.length===1&&intent.selection?.isEqual(editor.selection)){
                    if(intent.kind==='reveal')requestReveal(editor)
                    else if(intent.kind==='inspection')requestInspection(editor)
                    else if(intent.kind==='pick')requestPick(editor)
                    else if(intent.kind==='step'&&intent.direction)requestStep(editor,intent.direction)
                  }
                }else if(panel.active&&JSON.stringify(selectedTargets.map(row=>row.path))===JSON.stringify(intent.paths)){
                  if(intent.kind==='definition')requestDefinition()
                  else if(intent.kind==='copy'&&intent.copyContext&&sourceEditor===intent.copyContext.editor&&!sourceEditor.document.isClosed&&sourceEditor.document.version===intent.copyContext.version&&sourceEditor.selections.length===1&&sourceEditor.selection.isEqual(intent.copyContext.selection))requestCopy()
                }
              }
            }
            resumeAwaitingVisual()
            const queued=queuedMarker;queuedMarker=undefined
            if(queued&&queued.fingerprint===published.sourceFingerprint&&activeEntryEditor()===queued.editor&&
              queued.editor.document.version===queued.version&&queued.editor.selections.length===1&&queued.editor.selection.isEqual(queued.selection)){
              requestPick(queued.editor)
            }
            const mode=pointCreation
            if(mode){
              mode.displayGeneration=generation
              if(mode.waiting){
                if(mode.waiting.fingerprint!==raw.sourceFingerprint){finishPointCreation();return}
                const {path,plan}=mode.waiting;mode.previousPlan=plan;mode.waiting=undefined;creationObservation(mode.run,'accepted point')
                post({type:'selectCreatedPoint',generation,run:mode.run,path})
              }
              pumpPointCreation()
            }
            const continuation=stepContinuation
            if(continuation?.expressionEdit&&continuation.changed&&continuation.fingerprint===raw.sourceFingerprint){
              continuation.displayAccepted=true
              completeExpressionContinuation(continuation)
            }else{
              retireStepContinuation()
              if(continuation?.changed&&continuation.fingerprint===raw.sourceFingerprint&&sameContinuationSelection(continuation,continuation.step.editor)
                &&continuation.step.tail!==0)requestStep(continuation.step.editor,continuation.step.tail)
            }
          }
        }else if(!disposed&&raw?.type==='chooseRange'){
          const canChoose=()=>raw.generation===generation&&panel.active&&rangeSelectionAvailable&&lastAccepted===published&&current(true,selectiveRead)
          if(!canChoose()||!Array.isArray(raw.labels)||!raw.labels.every(label=>typeof label==='string'))return
          const items=raw.labels.map((label,index)=>({label,index}))
          void nativeShowQuickPick(items,{placeHolder:vscode.env.language.startsWith('ja')?'所属範囲を選択':'Select Belonging Range'}).then(choice=>{
            if(canChoose())post({type:'rangeChoice',generation,request:raw.request,index:choice?.index})
          })
        }else if(!disposed&&raw?.type==='paintLayerNavigationRequest'){
          const i=raw.intent
          if(published?.paintOnly&&lastAccepted===published&&raw.generation===generation&&raw.sourceFingerprint===published.sourceFingerprint&&panel.active&&vscode.window.state.focused&&i&&
            (i.kind==='definition'||i.kind==='assignment')&&Array.isArray(i.rows)&&i.rows.length>0&&i.rows.length<=10000&&i.rows.every(row=>typeof row==='string'&&row.length<=4096)&&typeof i.viewKey==='string'&&i.viewKey.length<=1000000&&(i.name===undefined||typeof i.name==='string'))
            refreshPaintSource('layer',undefined,{layer:{...i,rows:[...i.rows]},layerOriginGeneration:raw.generation})
        }else if(!disposed&&raw?.type==='paintLayerNavigationRetired'){
          const intent=paintSourceIntent
          if(intent?.kind==='layer'&&intent.layerOriginGeneration===raw.sourceGeneration&&JSON.stringify(intent.layer)===JSON.stringify(raw.intent))retirePaintSourceIntent()
        }else if(!disposed&&raw?.type==='paintLayerNavigationResolved'){
          const intent=paintSourceIntent
          if(intent?.kind!=='layer'||!intent.layer||raw.generation!==generation||intent.generation!==generation||raw.sourceFingerprint!==intent.fingerprint||JSON.stringify(raw.intent)!==JSON.stringify(intent.layer))return
          retirePaintSourceIntent()
          if(Array.isArray(raw.targets)&&raw.targets.length)void receiveLayerNavigation({type:'layerNavigation',generation,sourceFingerprint:raw.sourceFingerprint,kind:intent.layer.kind,targets:raw.targets})
        }else if(!disposed&&raw?.type==='paintMotionRequest'){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
          const valid=published?.paintOnly&&lastAccepted===published&&raw.generation===generation&&raw.sourceFingerprint===published.sourceFingerprint&&panel.active&&vscode.window.state.focused&&Number.isSafeInteger(raw.gesture)&&raw.gesture>0&&Array.isArray(raw.path)&&raw.path.length>0&&raw.path.length<=128&&raw.path.every(k=>typeof k==='string'&&k.length<=1024)
          if(!valid){post({type:'paintMotionCancel',generation,gesture:raw.gesture});return}
          if(!refreshPaintSource('motion',undefined,{motion:{gesture:raw.gesture,path:[...raw.path],sourceGeneration:raw.generation}})||paintSourceIntent?.motion?.gesture!==raw.gesture)
            post({type:'paintMotionCancel',generation,gesture:raw.gesture})
        }else if(!disposed&&raw?.type==='paintMotionRetired'){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
          const intent=paintSourceIntent
          if(intent?.motion?.gesture===raw.gesture&&(raw.generation===generation||raw.generation===intent.motion.sourceGeneration))retirePaintSourceIntent()
        }else if(!disposed&&raw?.type==='paintMotionTrace'){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
        }else if(!disposed&&raw?.type==='paintMotionQualified'){
          if(context.extensionMode===vscode.ExtensionMode.Test&&raw.generation===generation)pickHistory.push(raw)
        }else if(!disposed&&raw?.type==='paintMotionCandidate'){
          const intent=paintSourceIntent
          if(!intent?.motion||intent.motion.gesture!==raw.gesture)return
          const prior=published
          if(raw.generation!==generation||intent.generation!==generation||!prior?.readPlan||lastAccepted!==prior||prior.sourceFingerprint!==intent.fingerprint||
            !panel.active||!vscode.window.state.focused||!current(true,true)||JSON.stringify(raw.selected?.path)!==JSON.stringify(intent.motion.path)){retirePaintSourceIntent();return}
          let target:ReturnType<Compiler['selectiveCartesianTarget']>
          try{target=compiler.selectiveCartesianTarget(prior.readPlan,prior.snapshot,entry,{...compiler.inspectPatternIdentity(prior.snapshot,entry),trusted:true},raw.selected)}catch{/* refuse */}
          if(!target){retirePaintSourceIntent();return}
          retirePaintSourceIntent(true)
          post({type:'paintMotionGrant',generation,gesture:raw.gesture})
        }else if(!disposed&&raw?.type==='selectionAvailability'){
          if(raw.generation!==generation||!Array.isArray(raw.targets))return
          if(raw.selectionChanged||JSON.stringify(selectedTargets)!==JSON.stringify(raw.targets)){
            if(foreignHistory&&JSON.stringify(selectedTargets)!==JSON.stringify(raw.targets)){foreignSelectionFence?.();foreignSelectionRevision++}
            const intent=paintSourceIntent
            if(intent?.kind==='motion'&&JSON.stringify(raw.targets.map(row=>row.path))!==JSON.stringify(intent.paths))retirePaintSourceIntent()
            selectedTargets=raw.targets
            if(pendingPointConversion?.state!=='claimed')finishPointConversion()
            refreshContext()
          }
          const rangeAvailable=raw.available===true&&raw.rangeAvailable===true
          if(raw.generation===generation&&typeof raw.available==='boolean'&&typeof raw.instanceAvailable==='boolean'&&(selectionAvailable!==raw.available||instanceSelectionAvailable!==raw.instanceAvailable||rangeSelectionAvailable!==rangeAvailable)){
            selectionAvailable=raw.available;instanceSelectionAvailable=raw.instanceAvailable;rangeSelectionAvailable=rangeAvailable;refreshContext()
          }
        }else if(!disposed&&raw?.type==='bezierRosterRequest'){
          if(raw.generation!==generation||!panel.visible||lastAccepted!==published||!published?.sites||!current())return
          const prior=published,inspections=decodePolarInspections(raw.polarInspections)
          if(!inspections||!Array.isArray(raw.outputs)||!Array.isArray(raw.geometry))return
          try{
            const identity=compiler.inspectPatternIdentity(prior.snapshot,entry)
            const targets=raw.selected?compiler.inspectBezierDragRoster(prior.sites!,prior.snapshot,entry,{...identity,trusted:true},raw.selected,inspections,raw.outputs,raw.geometry)
              .filter(target=>target.writable.includes('length')).map(target=>({path:target.outputPath,handle:target.handle}))
              :compiler.inspectBezierDragRosters(prior.sites!,prior.snapshot,entry,{...identity,trusted:true},raw.outputs,inspections,raw.geometry)
            if(published===prior&&current())post({type:'bezierRoster',generation,request:raw.request,handles:targets})
          }catch{/* stale or unproven roster */}
        }else if(!disposed&&raw?.type==='draggableRosterRequest'){
          const accept=()=>{
            if(disposed||retired||raw.generation!==generation||!Number.isSafeInteger(raw.request)||!Array.isArray(raw.outputs)||raw.outputs.length>10000||
              raw.request<=draggableRosterWatermark)return
            draggableRosterWatermark=raw.request;pendingDraggableRoster={raw}
            if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
            flushDraggableRoster()
          }
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdDraggableRoster)heldDraggableRosters.push(accept)
          else accept()
        }else if(!disposed&&raw?.type==='draggableRosterCancel'){
          if(raw.generation===generation&&Number.isSafeInteger(raw.request)&&raw.request>draggableRosterWatermark){
            draggableRosterWatermark=raw.request;pendingDraggableRoster=undefined
            if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
          }
        }else if(!disposed&&raw?.type==='inspectionResult'){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
          void receiveInspection(raw).catch(()=>{if(pendingInspection?.id===raw.request)pendingInspection=undefined})
        }else if(!disposed&&raw?.type==='layerNavigation'){
          if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
          void receiveLayerNavigation(raw)
        }else if(!disposed&&raw?.type==='coldProbeRequest'){
          void receiveColdRequest(raw)
        }else if(!disposed&&raw?.type==='coldProbeResult'){
          if(context.extensionMode===vscode.ExtensionMode.Test){const observation={type:'coldProbeArrived' as const,generation:raw.generation,request:raw.request,success:!!raw.reply};latestObservation=observation;pickHistory.push(observation)}
          const apply=()=>receiveColdResult(raw)
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdPickVerification)heldPickVerifications.push(apply)
          else apply()
        }else if(!disposed&&raw?.type==='coldProbeRetired'){
          const owner=coldNavigation
          if(owner&&owner.generation===raw.generation&&owner.request.id===raw.request&&JSON.stringify(owner.intent)===JSON.stringify(raw.intent))retireColdNavigation(owner,false)
        }else if(!disposed&&raw?.type==='navigation'){
          if(context.extensionMode===vscode.ExtensionMode.Test)latestObservation=raw
          void receiveNavigation(raw)
        }
        else if(!disposed&&raw?.type==='numericStepUnavailable'){
          if(pendingStep&&matchesNumericDrag(raw,pendingStep)){stepObservation(pendingStep.id,'unavailable');clearStepTimer(pendingStep);pendingStep=undefined;refreshPending();void vscode.window.showInformationMessage('No unique current geometry for this numeric literal.')}
        }
        else if(!disposed&&raw?.type==='numericDragBusy'){
          if(pendingDrag&&!pendingDrag.step&&matchesNumericDrag(raw,pendingDrag)&&
            activeCanvas()===sessions.get(key)&&panel.active)reportBusy('capture')
        }else if(!disposed&&raw?.type==='numericActivationOwnerProbe'){
          confirmCurrentNumericOwner(raw)
        }else if(!disposed&&(raw?.type==='numericActivationTrace'||raw?.type==='numericActivationOwnerIgnored')&&context.extensionMode===vscode.ExtensionMode.Test){
          pickHistory.push(raw)
        }else if(!disposed&&raw?.type==='numericDragStart'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          const deliver=async()=>{
            if(disposed)return
            await requestDrag(raw).catch(error=>{if(pendingDrag&&matchesNumericDrag(raw,pendingDrag)&&pendingDrag.state!=='claimed')finishDrag(pendingDrag,message(error))})
          }
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdNumericStart)heldNumericStarts.push(deliver)
          else void deliver()
        }else if(!disposed&&raw?.type==='numericDragCommit'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          void receiveDragCommit(raw)
        }else if(!disposed&&raw?.type==='numericDragVerified'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          const apply=()=>{
            const request=pendingDrag
            if(!request||!matchesNumericDrag(raw,request))return
            void receiveDragVerification(raw).catch(error=>{
              if(pendingDrag!==request)return
              if(expectedDragCommit?.request===request.id)expectedDragCommit=undefined
              finishDrag(request,message(error))
            })
          }
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdPickVerification)heldPickVerifications.push(apply)
          else apply()
        }else if(!disposed&&raw?.type==='numericDragCancelled'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          if(pendingDrag&&matchesNumericDrag(raw,pendingDrag)&&pendingDrag.state!=='claimed')finishDrag(pendingDrag,raw.diagnostic)
        }else if(!disposed&&context.extensionMode===vscode.ExtensionMode.Test&&(raw?.type==='numericDragFrame'||raw?.type==='numericDragCommitDisplay'||raw?.type==='numericDragInputProcessed')){
          latestObservation=raw.type==='numericDragFrame'&&raw.selectiveNativeCalls!==undefined?{...raw,observedAt:Date.now()}:raw;pickHistory.push(latestObservation)
        }else if(!disposed&&raw?.type==='referencePickStatus'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
        }else if(!disposed&&raw?.type==='referenceCopyChoice'){
          if(context.extensionMode===vscode.ExtensionMode.Test)latestObservation=raw
          void receiveCopy(raw).catch(error=>{void vscode.window.showErrorMessage('Canvas Copy Reference: '+message(error))})
        }else if(!disposed&&raw?.type==='referenceCopyVerified'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          const apply=()=>{void receiveCopyVerification(raw).catch(error=>{const request=pendingCopy;if(request?.id===raw.request&&raw.generation===generation)finishCopy(request,'Canvas Copy Reference: '+message(error))})}
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdPickVerification)heldPickVerifications.push(apply)
          else apply()
        }else if(!disposed&&raw?.type==='referenceCopyCancelled'){
          if(pendingCopy?.id===raw.request&&raw.generation===generation)finishCopy(pendingCopy)
        }else if(!disposed&&raw?.type==='keyboardPickRequest'){
          receiveKeyboardPickRequest(raw)
        }else if(!disposed&&raw?.type==='referencePickChoice'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          void receivePickChoice(raw)
        }else if(!disposed&&raw?.type==='referencePickVerified'){
          if(context.extensionMode===vscode.ExtensionMode.Test){latestObservation=raw;pickHistory.push(raw)}
          const apply=()=>{void receivePickVerification(raw).catch(error=>{void vscode.window.showErrorMessage('Canvas Pick: '+message(error))})}
          if(context.extensionMode===vscode.ExtensionMode.Test&&holdPickVerification)heldPickVerifications.push(apply)
          else apply()
        }else if(!disposed&&raw?.type==='referencePickCancelled'){
          if(pendingPick?.id===raw.request&&raw.generation===generation)finishPick(pendingPick)
        }else if(!disposed&&raw?.type==='revealApplied'){
          const request=pendingNavigation
          if(request?.kind==='reveal'&&raw.generation===generation&&raw.request===request.id&&requestCurrent(request)){
            if(coldNavigation?.request===request)coldNavigation.displayed=true
            if(context.extensionMode===vscode.ExtensionMode.Test)pickHistory.push(raw)
            pendingNavigation=undefined;if(nativeHistory)revealExistingCanvas(panel,false);else panel.reveal()
          }
          if(context.extensionMode===vscode.ExtensionMode.Test)latestObservation=raw
        }else if(!disposed&&context.extensionMode===vscode.ExtensionMode.Test&&(raw?.type==='rendered'||raw?.type==='referenceDraftDisplay'||raw?.type==='selection'||raw?.type==='interaction'||raw?.type==='rangeSelection'||raw?.type==='instanceSelection')&&raw.generation===generation){
          latestObservation=raw
          if(nativeHistory&&raw.type==='rendered'){
            const scope=numericCanvasScope()
            testNativeHistoryFrame=scope&&!raw.diagnostic&&!raw.paintOnly&&raw.geometry?{render:raw,scope}:undefined
          }
          if(raw.type==='rendered'||raw.type==='referenceDraftDisplay'){renderedHistory.push(raw);if(renderedHistory.length>100)renderedHistory.shift()}
        }
      }))
      const relevant=(uri:vscode.Uri)=>uri.scheme==='file'&&reader.tracked.has(canonicalPath(uri))
      subscriptions.push(vscode.window.onDidChangeWindowState(({focused})=>{
        if(!focused){retireColdNavigation();retirePaintSourceIntent();if(pointCreation?.privateRead)finishPointCreation()}
        if(focused!==numericFocused)syncNumericInteraction(focused)
        if(!focused&&privateDraft){privateDraft=undefined;schedule()}
      }))
      subscriptions.push(vscode.window.onDidChangeActiveTextEditor(editor=>{
        if(retainedSourceVisual&&editor&&editor.document!==retainedSourceVisual.document){
          retainedSourceVisual=undefined;post({type:'retireNativeSourceDisplay',generation})
        }
        if(coldNavigation&&(editor?editor!==coldNavigation.request.editor:!coldNavigation.displayed))retireColdNavigation()
        if(paintSourceIntent&&(paintSourceIntent.editor?editor!==paintSourceIntent.editor:!!editor))retirePaintSourceIntent()
        if(queuedMarker&&editor!==queuedMarker.editor)queuedMarker=undefined
        if(privateDraft&&editor&&editor!==privateDraft.editor){privateDraft=undefined;schedule()}
        if(editor&&relevant(editor.document.uri))sourceEditor=editor
        if(pendingPointConversion&&pendingPointConversion.state!=='claimed'&&(pendingPointConversion.canvasFocus?!!editor:editor!==pendingPointConversion.editor))finishPointConversion()
        if(pendingInspection&&editor!==pendingInspection.editor)pendingInspection=undefined
        if(stepContinuation&&editor!==stepContinuation.step.editor)retireStepContinuation()
        if(pendingStep&&editor!==pendingStep.editor)recoverStep(pendingStep)
        if(pendingDrag?.step&&editor!==pendingDrag.step.editor)recoverStep(pendingDrag.step)
        if(pendingCopy&&editor&&editor!==pendingCopy.editor)finishCopy(pendingCopy)
        if(pendingPick&&editor&&editor!==pendingPick.editor)finishPick(pendingPick)
      }),vscode.window.onDidChangeTextEditorSelection(event=>{
        if(coldNavigation&&event.textEditor===coldNavigation.request.editor){
          const request=coldNavigation.request,doc=event.textEditor.document,selection=event.selections[0]
          if(event.selections.length!==1||!selection||doc.version!==request.version||doc.offsetAt(selection.active)!==request.offset||doc.offsetAt(selection.start)!==request.selectionStart||doc.offsetAt(selection.end)!==request.selectionEnd)retireColdNavigation()
        }
        if(pointCreation?.privateRead&&pointCreation.inFlight?.state!=='claimed'&&pointCreation.anchor?.document===event.textEditor.document){
          const anchor=pointCreation.anchor.position,selection=event.selections[0]
          if(event.selections.length!==1||!selection||selection.active.line!==anchor.line||selection.active.character!==anchor.character)finishPointCreation()
        }
        const intent=paintSourceIntent
        const expected=intent?.editor===event.textEditor?intent.selection:intent?.copyContext?.editor===event.textEditor?intent.copyContext.selection:undefined
        if(expected&&(event.selections.length!==1||!event.selections[0]?.isEqual(expected)))retirePaintSourceIntent()
        if(queuedMarker&&event.textEditor===queuedMarker.editor&&
          (event.selections.length!==1||!event.selections[0]?.isEqual(queuedMarker.selection)))queuedMarker=undefined
        if(pendingPointConversion&&pendingPointConversion.state!=='claimed'&&event.textEditor===pendingPointConversion.editor){
          const request=pendingPointConversion,doc=event.textEditor.document,selection=event.selections[0]
          if(event.selections.length!==1||!selection||doc.offsetAt(selection.anchor)!==request.anchor||doc.offsetAt(selection.active)!==request.active)finishPointConversion()
        }
        if(pendingInspection&&event.textEditor===pendingInspection.editor&&!inspectionCurrent(pendingInspection))pendingInspection=undefined
        if(stepContinuation?.changed&&!sameContinuationSelection(stepContinuation,stepContinuation.step.editor))retireStepContinuation()
        if(pendingStep&&event.textEditor===pendingStep.editor&&!stepCurrent(pendingStep))recoverStep(pendingStep)
        if(pendingDrag?.step&&pendingDrag.state!=='claimed'&&event.textEditor===pendingDrag.step.editor&&!stepCurrent(pendingDrag.step))recoverStep(pendingDrag.step)
        if(pendingCopy&&event.textEditor===pendingCopy.editor&&!copyCurrent(pendingCopy))finishCopy(pendingCopy)
        const request=pendingPick
        if(request&&event.textEditor===request.editor&&!pickCurrent(request))finishPick(request)
        if(event.textEditor===vscode.window.activeTextEditor)refreshStepContext()
      }))
      const sourceVisualGraphUnchanged=()=>{
        const sourceVisual=retainedSourceVisual
        if(sourceVisual?.scope.generation===generation&&vscode.workspace.isTrusted&&!sourceVisual.document.isClosed&&sourceVisual.document.version===sourceVisual.scope.version&&
          sourceVisual.document.getText()===sourceVisual.text){
          // Auto-save and watcher notifications for the exact same pending
          // graph must not erase its display or restart the existing run.
          // This reads on the already existing notification, not per key.
          try{
            const actual=snapshot(String(generation)).files
            return sameNativeSourceDisplayGraph(sourceVisual.files,sourceVisual.file,sourceVisual.text,actual)
          }catch{/* changed/unavailable source retires normally */}
        }
        return false
      }
      const relevantChange=()=>{
        retireAwaitingVisual()
        retirePaintSourceIntent()
        if(freshLedger&&(!ledgerCurrent(freshLedger)||pendingPick?.fresh&&!pickCurrent(pendingPick)))retireFresh()
        // Save/disk notifications with identical actual source content do
        // not require another publication after the current Canvas has
        // already been accepted. Real modifications still invalidate.
        if(sourceVisualGraphUnchanged())return
        const retained=published??(admitted?.creation!==undefined?admitted:undefined)
        if(!pendingPick&&!freshLedger&&!expectedDragCommit&&retained?.generation===generation&&vscode.workspace.isTrusted){
          try{if(compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===retained.sourceFingerprint)return}catch{/* normal invalidation */}
        }
        schedule()
      }
      subscriptions.push(vscode.workspace.onDidChangeTextDocument(event=>{
        if(!relevant(event.document.uri))return
        if(!event.contentChanges.length&&sourceVisualGraphUnchanged())return
        if(pairedCapture&&event.document===document&&event.contentChanges.length)pairedSourceChange={version:document.version}
        if(pairedDragCapture&&event.document===document&&event.contentChanges.length)post({type:'pairedDragSource',generation,version:document.version,text:document.getText()})
        if(event.contentChanges.length){retireAwaitingVisual();queuedMarker=undefined;retirePaintSourceIntent()}
        // A verified frame is private until the exact native change, native
        // success and the normal candidate admission have all been observed.
        const commit=expectedPick
        if(!event.contentChanges.length&&(admitted?.pick!==undefined||published?.pick!==undefined||admitted?.creation!==undefined||published?.creation!==undefined||admitted?.privateDrag!==undefined||published?.privateDrag!==undefined)){
          const existing=admitted??published
          try{if(vscode.workspace.isTrusted&&existing&&compiler.inspectPatternIdentity(snapshot(String(generation)),entry).sourceFingerprint===existing.sourceFingerprint)return}
          catch{/* ordinary invalidation */}
        }
        if(commit&&commit.generation===generation&&event.document===commit.document&&event.document.version===commit.version&&
          !event.reason&&event.contentChanges.length===1&&ready&&!retired&&!disposed&&panel.visible&&vscode.workspace.isTrusted){
          const {edit,sites,request}=commit,change=event.contentChanges[0]!
          if(change.rangeOffset===edit.range.start&&change.rangeLength===edit.oldText.length&&change.text===edit.newText){
            try{
              const actual=snapshot(String(generation+1)),identity=compiler.inspectPatternIdentity(actual,entry)
              if(identity.revision===sites.identity.revision&&identity.sourceFingerprint===sites.identity.sourceFingerprint){
                invalidate(undefined,undefined,{request,sourceFingerprint:identity.sourceFingerprint})
                admitted={generation,sourceFingerprint:identity.sourceFingerprint,sites,snapshot:actual,pick:request}
                return
              }
            }catch{/* changed module graph: use the ordinary build */}
          }
        }
        const created=expectedPointCommit
        if(created&&event.contentChanges.length){
          const mode=pointCreation
          const edits=[...created.edits].sort((a,b)=>a.range.start-b.range.start)
          const changes=[...event.contentChanges].sort((a,b)=>a.rangeOffset-b.rangeOffset)
          if(!created.observed&&created.generation===generation&&!event.reason&&ready&&!retired&&!disposed&&panel.visible&&vscode.workspace.isTrusted&&
            mode?.run===created.run&&mode.inFlight?.id===created.request&&created.document===event.document&&created.version===event.document.version&&
            changes.length===edits.length&&changes.every((change,index)=>change.rangeOffset===edits[index]!.range.start&&change.rangeLength===edits[index]!.oldText.length&&change.text===edits[index]!.newText)){
            try{
              const actual=snapshot(String(generation+1)),identity=compiler.inspectPatternIdentity(actual,entry)
              if(identity.revision===created.sites.identity.revision&&identity.sourceFingerprint===created.fingerprint){
                if(created.authoring){
                  const pos=event.document.positionAt(created.authoring.offset)
                  if(event.document.offsetAt(pos)!==created.authoring.offset||!sourcePositions.completeCommandOwnedEdit({
                    requestId:created.authoring.id,document:event.document,documentVersion:event.document.version,postPosition:{line:pos.line,character:pos.character}
                  })){
                    sourcePositions.rejectCommandOwnedEdit(created.authoring.id)
                    finishPointCreation('Point created, but the next Source insertion position could not be retained.');schedule();return
                  }
                  mode.anchor={document:event.document,position:{documentVersion:event.document.version,line:pos.line,character:pos.character}}
                }
                delete created.authoring
                mode.waiting={fingerprint:created.fingerprint,path:created.path,plan:created.plan};mode.inFlight=undefined;created.observed=true
                creationObservation(mode.run,'source changed')
                invalidate(undefined,mode.run,undefined,{run:mode.run,request:created.request,sourceFingerprint:identity.sourceFingerprint})
                admitted={generation,sourceFingerprint:identity.sourceFingerprint,...(created.readPlan?{readSites:created.sites,readPlan:created.readPlan}:{sites:created.sites}),snapshot:actual,creation:created.request}
                return
              }
            }catch{/* normal external invalidation */}
          }
          if(created.authoring)sourcePositions.rejectCommandOwnedEdit(created.authoring.id)
          expectedPointCommit=undefined
        }
        const committed=expectedDragCommit
        if(committed&&event.contentChanges.length){
          expectedDragCommit=undefined
          const changes=[...event.contentChanges].sort((a,b)=>a.rangeOffset-b.rangeOffset)
          if(event.document===committed.document&&event.document.version===committed.version&&changes.length===committed.edits.length
            &&changes.every((change,i)=>change.rangeOffset===committed.edits[i]!.range.start&&change.rangeLength===committed.edits[i]!.oldText.length&&change.text===committed.edits[i]!.newText)){
            try{
              const actual=snapshot(String(committed.privateReuse?generation+1:generation)),identity=compiler.inspectPatternIdentity(actual,entry)
              if(identity.sourceFingerprint===committed.fingerprint){
                if(stepContinuation?.fingerprint===committed.fingerprint)stepContinuation.changed=true
                retainedDragDisplay={request:committed.request,fingerprint:committed.fingerprint}
                const reuse=committed.privateReuse
                if(reuse&&!event.reason&&committed.generation===generation&&ready&&!retired&&!disposed&&panel.visible&&vscode.workspace.isTrusted&&
                  reuse.plan.identity.revision===identity.revision&&reuse.plan.identity.sourceFingerprint===identity.sourceFingerprint){
                  invalidate(committed.request,undefined,undefined,undefined,{request:committed.request,sourceFingerprint:identity.sourceFingerprint})
                  admitted={generation,sourceFingerprint:identity.sourceFingerprint,readSites:reuse.sites,readPlan:reuse.plan,snapshot:actual,privateDrag:committed.request}
                  privateDragCommit=committed
                  return
                }
                schedule(committed.request);return
              }
            }catch{/* unrelated/stale source change takes normal invalidation */}
          }
        }
        if(!event.contentChanges.length&&freshLedger&&ledgerCurrent(freshLedger))return
        const expected=expectedFreshWrite,change=event.contentChanges[0]
        if(expected&&expected.ledger.document===event.document&&event.contentChanges.length===1
          &&change?.rangeOffset===expected.write.range.start&&change.rangeLength===expected.write.oldText.length
          &&change.text===expected.write.newText&&ledgerCurrent(expected.ledger)){
          expectedFreshWrite=undefined;freshLedger=expected.ledger;schedule();return
        }
        if(freshLedger||expectedFreshWrite)retireFresh()
        schedule(undefined,undefined,nativeStepQuietFor(event),event)
      }),
        vscode.workspace.onDidSaveTextDocument(doc=>{if(relevant(doc.uri))relevantChange()}),
        vscode.workspace.onDidCloseTextDocument(doc=>{if(doc.uri.toString()===key)sessionDispose();else if(relevant(doc.uri)){refreshPickSources();relevantChange()}}))
      const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root),'**/*.{ts,mts,js,mjs}'))
      subscriptions.push(watcher,watcher.onDidChange(uri=>{if(relevant(uri))relevantChange()}),watcher.onDidCreate(uri=>{if(relevant(uri))relevantChange()}),watcher.onDidDelete(uri=>{if(relevant(uri))relevantChange()}))
      if(context.extensionMode===vscode.ExtensionMode.Test)testInput=input=>{if(!disposed)post({type:'testInput',generation,input})}
      if(visual&&visual.current()){
        armVisual(visual,compiler.inspectPatternIdentity(confirmationSnapshot,entry).sourceFingerprint)
        visualAttached=awaitingVisual?.intent===visual
      }
      if(nativeHistory&&!nativeHistory.attached(document,panel)){if(reusingNative)cleanupReusedNative?.();else panel.dispose();return}
      panel.webview.html=previewHtml(context,panel,ribbonHost?.get().display,previewInstance)
      if(nativeHistory&&!visual){
        if(foreign&&(!nativeOpenCurrent()||!foreign.beforeReveal())){if(reusingNative)cleanupReusedNative?.();else panel.dispose();return}
        if(nativeOpenCurrent())revealExistingCanvas(panel,false)
      }
      await publishingPickSources
      if(foreign&&!await foreign.awaitActivation(panel)){if(reusingNative)cleanupReusedNative?.();else panel.dispose()}
    }catch(error){if(reusingNative)cleanupReusedNative?.();else nativePanel?.dispose();if(token===opening)void vscode.window.showErrorMessage('Canvas preview: '+message(error))}
    finally{if(!visualAttached)rejectVisual()}
  }
  // Test mode only: read-only evidence from the actual trusted renderer.
  // There is no production command or author-accessible host operation.
  return {registerNamedSourceProviders:namedSource.register,pairedDragStatus:()=>activeCanvas()?.pairedDragStatus?.(),cancelPaintSourceIntent,testPaintRefreshFailure:(kind:unknown)=>{if(context.extensionMode===vscode.ExtensionMode.Test&&(kind==='compiler'||kind==='worker'))testFailPaintRefresh=kind},reportBusy,setHoldNativeResult,setHoldNativeSourceStep,activeCanvas,broadcastGrid,broadcastRibbon,open,dispose,reveal,inspect,definition,pick,copy,step,createPoint,pointConversionOffer,convertPoint,addReturnGeometry,addNamedObjectGeometry,editNamedObjectMembers,noteCommand,commandContext:()=>({busyCount,heldResult,namedObjectAvailable,namedMemberEditAvailable,paintSourceIntentPending:!!cancelActivePaintSourceIntent,nativeEditPending:activeCanvas()?.nativeEditPending()??false,...entryProjection,entrySources:[...entrySources],pickSources:[...pickSources],visualSources:[...visualSources],visualAvailable:visualContextAvailable,visualPending:!!pendingVisualIntent,reveal:revealContextAvailable,step:stepContextAvailable,nativeStep:nativeStepContextAvailable,nativeStepSources:nativeStepSource?[nativeStepSource]:[],stepSources:[...stepSources],nativeSourcePending:!!nativeFlight,nativeSourceHeld:!!nativeSourceHold?.release,numericStepCounts:{compile:numericCompileCount,native:numericNativeCount,busyRejected:numericBusyRejectedCount,bounded:numericBoundedCount,boundary:numericBoundaryCount,refused:numericRefusedCount,entryPrograms:entryProgramCount},clearSelection:clearSelectionContextAvailable,pointConversion:conversionContextAvailable,selectInstance:instanceSelectionContextAvailable,selectParentGroup:rangeSelectionContextAvailable,createPoint:creationContextAvailable,creatingPoint:creationContextActive,commandEvents:[...commandEvents],entryDiscoveryCounts:{shared:sharedDiscoveryCount,independent:independentDiscoveryCount,lastShared:lastSharedDiscovery}}),observation:()=>latestObservation?{...latestObservation,panelActive:[...sessions.values()].some(session=>session.active())}:undefined,testInput:(input:PreviewTestInput)=>testInput?.(input),testSelectiveRead:(enabled:boolean)=>{if(context.extensionMode===vscode.ExtensionMode.Test)testSelectiveRead=enabled===true},testCertifiedStep:(direction:1|-1)=>{
      if(context.extensionMode!==vscode.ExtensionMode.Test||(direction!==1&&direction!==-1))return
      const editor=vscode.window.activeTextEditor
      if(editor)stepGeometry(editor,direction)
    },discovery:()=>discovered,history:()=>[...renderedHistory,...pickHistory],testNativeHistoryFrame:(uri:string)=>context.extensionMode===vscode.ExtensionMode.Test?sessions.get(uri)?.testNativeHistoryFrame?.():undefined,
    setHoldPointConversionProof:async(hold:boolean)=>{if(context.extensionMode===vscode.ExtensionMode.Test){holdPointConversionProof=hold;if(!hold)for(const deliver of heldPointConversions.splice(0))await deliver()}},
    setPointConversionDecision:(decision:boolean|readonly boolean[])=>{if(context.extensionMode===vscode.ExtensionMode.Test){const values=typeof decision==='boolean'?[decision]:Array.isArray(decision)?[...decision]:[];testPointConversionDecisions=values.every(value=>typeof value==='boolean')?values:[]}},
    setHoldCandidate:(hold:boolean)=>{holdCandidate=hold;if(!hold){for(const candidate of heldCandidates.splice(0))candidate()}},
    setHoldPickVerification:(hold:boolean)=>{holdPickVerification=hold;if(!hold){for(const apply of heldPickVerifications.splice(0))apply()}},
    testNumericStart:async(action:'hold'|'count'|'release-one'|'release-all'|'hold-activation'|'count-activation'|'release-activation'|'discard-activation'|'hold-owner-receipt'|'count-owner-receipt'|'release-owner-receipt'|'discard-owner-receipt',predecessor?:NumericCanvasState)=>{
      if(context.extensionMode!==vscode.ExtensionMode.Test)return 0
      if(action==='hold-owner-receipt'){
        if(testOwnerReceiptHold||!predecessor?.scope||predecessor.active!==true)return -1
        testOwnerReceiptHold={state:predecessor};return 0
      }
      if(action==='count-owner-receipt')return testOwnerReceiptHold?.deliver?1:0
      if(action==='discard-owner-receipt'){testOwnerReceiptHold=undefined;return 0}
      if(action==='release-owner-receipt'){
        const held=testOwnerReceiptHold;testOwnerReceiptHold=undefined
        if(!held?.deliver)return 0
        held.deliver();return 1
      }
      if(action==='hold-activation'){
        if(testActivationHold||!predecessor?.scope||predecessor.active!==false)return -1
        testActivationHold={predecessor};return 0
      }
      if(action==='count-activation')return testActivationHold?.deliver?1:0
      if(action==='discard-activation'){testActivationHold=undefined;return 0}
      if(action==='release-activation'){
        const held=testActivationHold;testActivationHold=undefined
        if(!held?.deliver)return 0
        held.deliver();return 1
      }
      if(action==='hold')holdNumericStart=true
      else if(action==='release-one')await heldNumericStarts.shift()?.()
      else if(action==='release-all'){holdNumericStart=false;for(const deliver of heldNumericStarts.splice(0))await deliver()}
      return heldNumericStarts.length
    },
    testDraggableRoster:(action:'hold'|'count'|'release-all')=>{
      if(context.extensionMode!==vscode.ExtensionMode.Test)return 0
      if(action==='hold')holdDraggableRoster=true
      else if(action==='release-all'){holdDraggableRoster=false;for(const accept of heldDraggableRosters.splice(0))accept()}
      return heldDraggableRosters.length
    },
    testKeyboardRoster:(action:'hold'|'release-one'|'count'|'release-all')=>{
      if(context.extensionMode!==vscode.ExtensionMode.Test)return 0
      if(action==='hold')holdKeyboardRoster=true
      else if(action==='release-one')heldKeyboardRosters.shift()?.()
      else if(action==='release-all'){holdKeyboardRoster=false;for(const deliver of heldKeyboardRosters.splice(0))deliver()}
      return heldKeyboardRosters.length
    }}
}

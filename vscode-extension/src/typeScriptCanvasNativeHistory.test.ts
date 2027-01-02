import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import type * as vscode from 'vscode'
import {createTypeScriptCanvasNativeHistory,nativeHistoryTransactionPending} from './typeScriptCanvasNativeHistory'
const fake=vi.hoisted(()=>{
  class TabInputCustom {constructor(readonly uri:{toString:()=>string},readonly viewType:string){}}
  return {TabInputCustom,env:{language:'en'},window:{state:{focused:true},registerCustomEditorProvider:vi.fn()},workspace:{isTrusted:true,textDocuments:[] as unknown[],onDidCloseTextDocument:vi.fn()},commands:{executeCommand:vi.fn()}}
})
vi.mock('vscode',()=>({...fake,ExtensionMode:{Test:3,Production:1},ViewColumn:{Beside:-2}}))
const document=(path='file:///pattern.ts')=>({uri:{scheme:'file',toString:()=>path},isClosed:false,version:1})
const panel=()=>{
  const listeners:(()=>void)[]=[]
  return {title:'',webview:{options:{}},onDidDispose:(run:()=>void)=>{listeners.push(run)},dispose:vi.fn(()=>listeners.forEach(run=>run())),reveal:vi.fn()}
}
const fixture=()=>{
  const doc=document(),native=panel(),context={extensionMode:3,subscriptions:[]}
  fake.workspace.textDocuments=[doc]
  let complete!:()=>void
  fake.commands.executeCommand.mockImplementation(()=>new Promise<void>(resolve=>{complete=resolve}))
  const prototype=createTypeScriptCanvasNativeHistory(context as unknown as vscode.ExtensionContext,'nuinuiCAD.tsCanvas')!
  const provider=fake.window.registerCustomEditorProvider.mock.calls[0]![1] as {resolveCustomTextEditor:(doc:unknown,panel:unknown,token:unknown)=>Promise<void>|void}
  const config={title:'Canvas: view',resources:[],current:()=>doc.version===1&&fake.window.state.focused&&fake.workspace.isTrusted}
  const open=(holdForeignResolve?:()=>Promise<void>)=>prototype.open(doc as unknown as vscode.TextDocument,{...config,...(holdForeignResolve?{holdForeignResolve}:{})})
  const resolve=(d=doc,p=native,cancelled=false)=>provider.resolveCustomTextEditor(d,p,{isCancellationRequested:cancelled})
  return {doc,native,prototype,context,open,resolve,complete:()=>complete()}
}
beforeEach(()=>{
  vi.stubEnv('NUI_TS_CUSTOM_HISTORY_PROTOTYPE','1')
  fake.workspace.isTrusted=true;fake.window.state.focused=true
  fake.window.registerCustomEditorProvider.mockReset().mockReturnValue({dispose:vi.fn()})
  fake.workspace.onDidCloseTextDocument.mockReset().mockReturnValue({dispose:vi.fn()})
  fake.commands.executeCommand.mockReset()
})
afterEach(()=>vi.unstubAllEnvs())
describe('#3852 optional isolated native history owner',()=>{
  it('keeps unit hosts explicit and registers the native owner by default in a normal extension host',()=>{
    vi.stubEnv('NUI_TS_CUSTOM_HISTORY_PROTOTYPE','0')
    vi.stubEnv('NUI_TS_NATIVE_CANVAS_HOST_TEST','0')
    expect(createTypeScriptCanvasNativeHistory({extensionMode:3} as vscode.ExtensionContext,'test')).toBeUndefined()
    expect(fake.window.registerCustomEditorProvider).not.toHaveBeenCalled()
    const actual={extensionMode:1,subscriptions:[]}
    expect(createTypeScriptCanvasNativeHistory(actual as unknown as vscode.ExtensionContext,'test')).toBeDefined()
    expect(fake.window.registerCustomEditorProvider).toHaveBeenCalledOnce()
  })
  it('accepts only a current pending exact document and opens beside without foregrounding Source',async()=>{
    const f=fixture(),pending=f.open()
    expect(fake.commands.executeCommand).toHaveBeenCalledExactlyOnceWith('vscode.openWith',f.doc.uri,'nuinuiCAD.tsCanvas',{viewColumn:-2,preserveFocus:true,preview:false})
    f.resolve();f.complete();expect(await pending).toBe(f.native)
    expect(f.native.title).toBe('Canvas: view')
    const tab=new fake.TabInputCustom(f.doc.uri,'nuinuiCAD.tsCanvas')
    expect(f.prototype.owns(tab,f.doc as unknown as vscode.TextDocument)).toBe(true)
    expect(f.prototype.owns(tab,document() as unknown as vscode.TextDocument)).toBe(false)
    const root=f.doc as unknown as vscode.TextDocument
    expect(f.prototype.allowsEdit(root,root)).toBe(false)
    expect(f.prototype.attached(root,f.native as unknown as vscode.WebviewPanel)).toBe(true)
    expect(f.prototype.allowsEdit(root,root)).toBe(true)
    expect(f.prototype.allowsEdit(root,document() as unknown as vscode.TextDocument)).toBe(false)
    expect(f.prototype.allowsEdit(root,document('file:///provider.ts') as unknown as vscode.TextDocument)).toBe(false)
    f.native.dispose()
    expect(f.prototype.owns(tab,f.doc as unknown as vscode.TextDocument)).toBe(false)
    expect(f.prototype.allowsEdit(root,root)).toBe(false)
  })
  it('reconfigures an exact live native panel without closing or reopening its document',async()=>{
    const f=fixture(),pending=f.open();f.resolve();f.complete();expect(await pending).toBe(f.native)
    const doc=f.doc as unknown as vscode.TextDocument
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'too soon'})).toBeUndefined()
    expect(f.prototype.attached(doc,f.native as unknown as vscode.WebviewPanel)).toBe(true)
    f.doc.version++
    expect(f.prototype.reconfigure(doc,{current:()=>false,resources:[],title:'bad'})).toBeUndefined()
    expect(f.native.title).toBe('Canvas: view')
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'Canvas: another'})).toBe(f.native)
    expect(f.native.title).toBe('Canvas: another')
    expect(fake.commands.executeCommand).toHaveBeenCalledTimes(1)
    expect(f.native.dispose).not.toHaveBeenCalled()
    expect(f.prototype.attached(doc,f.native as unknown as vscode.WebviewPanel)).toBe(true)
    f.prototype.inert(doc,f.native as unknown as vscode.WebviewPanel)
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'Canvas: recovered'})).toBe(f.native)
    expect(f.prototype.reconfigure(document() as unknown as vscode.TextDocument,{current:()=>true,resources:[],title:'bad'})).toBeUndefined()
    f.native.dispose()
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'bad'})).toBeUndefined()
  })
  it('binds restoration or unsolicited Open With inertly until a fresh exact entry is admitted',()=>{
    const f=fixture();fake.window.state.focused=false;f.resolve()
    expect(f.native.dispose).not.toHaveBeenCalled()
    expect(f.native.webview.options).toMatchObject({enableScripts:false,localResourceRoots:[]})
    expect(fake.commands.executeCommand).not.toHaveBeenCalled()
    const doc=f.doc as unknown as vscode.TextDocument
    expect(f.prototype.allowsEdit(doc,doc)).toBe(false)
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'Canvas: restored'})).toBeUndefined()
    fake.window.state.focused=true
    expect(f.prototype.reconfigure(doc,{current:()=>false,resources:[],title:'Canvas: invalid'})).toBeUndefined()
    expect(f.native.webview.options).toMatchObject({enableScripts:false})
    expect(f.prototype.reconfigure(doc,{current:()=>true,resources:[],title:'Canvas: chosen'})).toBe(f.native)
    expect(f.native.webview.options).toMatchObject({enableScripts:true})
    expect(f.prototype.allowsEdit(doc,doc)).toBe(false)
    expect(f.prototype.attached(doc,f.native as unknown as vscode.WebviewPanel)).toBe(true)
    expect(f.prototype.allowsEdit(doc,doc)).toBe(true)
  })
  it.each(['change','blur','trust','cancel'] as const)('refuses %s before provider admission',async(kind)=>{
    const f=fixture(),pending=f.open()
    if(kind==='change')f.doc.version++
    if(kind==='blur')fake.window.state.focused=false
    if(kind==='trust')fake.workspace.isTrusted=false
    f.resolve(f.doc,f.native,kind==='cancel');f.complete()
    expect(await pending).toBeUndefined()
    expect(f.native.dispose).toHaveBeenCalledOnce()
  })
  it('refuses a version change after provider resolution but before native open completes',async()=>{
    const f=fixture(),pending=f.open();f.resolve();f.doc.version++;f.complete()
    expect(await pending).toBeUndefined()
    expect(f.native.dispose).toHaveBeenCalledOnce()
  })
  it('held exact native provider resolution cannot revive retired handoff',async()=>{
    const f=fixture();let release!:()=>void
    const hold=vi.fn(()=>new Promise<void>(resolve=>{release=resolve}))
    const pending=f.open(hold),resolving=f.resolve()
    expect(hold).toHaveBeenCalledOnce()
    f.doc.version++
    release();await resolving;f.complete()
    expect(await pending).toBeUndefined()
    expect(f.native.dispose).toHaveBeenCalledOnce()
  })
  it('refuses a replacement same-URI TextDocument',async()=>{
    const f=fixture(),pending=f.open(),replacement=document()
    fake.workspace.textDocuments=[replacement]
    f.resolve(replacement);f.complete()
    expect(await pending).toBeUndefined()
    expect(f.native.dispose).toHaveBeenCalledOnce()
  })
})

it('rejects previous native history for every unsettled edit, but admits idle continuous creation',()=>{
  const idle={write:false,drag:false,pick:false,conversion:false,step:false,commit:false}
  expect(nativeHistoryTransactionPending(idle)).toBe(false)
  for(const key of Object.keys(idle))expect(nativeHistoryTransactionPending({...idle,[key]:true})).toBe(true)
  const creation={started:true,inFlight:false,waiting:false,queued:0}
  expect(nativeHistoryTransactionPending({...idle,creation})).toBe(false)
  for(const patch of [{started:false},{inFlight:true},{waiting:true},{queued:1}])expect(nativeHistoryTransactionPending({...idle,creation:{...creation,...patch}})).toBe(true)
})

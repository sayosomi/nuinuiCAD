// @vitest-environment node
import {describe,expect,it,vi} from 'vitest'
import type * as vscode from 'vscode'
import {captureNamedRosterIntent,preferNamedRosterTarget} from './typeScriptNamedRosterIntent'

const host=vi.hoisted(()=>{
  const event=<T>()=>{
    const listeners=new Set<(value:T)=>void>()
    return {listeners,subscribe:(listener:(value:T)=>void)=>{
      listeners.add(listener);return {dispose:()=>listeners.delete(listener)}
    },emit:(value:T)=>{for(const listener of listeners)listener(value)}}
  }
  const active=event<vscode.TextEditor|undefined>(),selection=event<vscode.TextEditorSelectionChangeEvent>()
  const tabs=event<vscode.TabChangeEvent>(),groups=event<vscode.TabGroupChangeEvent>()
  const document=event<vscode.TextDocumentChangeEvent>(),close=event<vscode.TextDocument>()
  const state={editor:undefined as vscode.TextEditor|undefined,group:undefined as unknown as vscode.TabGroup,focused:true}
  const disposed=vi.fn(),cancelled=vi.fn()
  return {active,selection,tabs,groups,document,close,state,disposed,cancelled}
})
vi.mock('vscode',()=>({
  window:{
    get activeTextEditor(){return host.state.editor},
    get state(){return {focused:host.state.focused}},
    tabGroups:{get activeTabGroup(){return host.state.group},onDidChangeTabs:host.tabs.subscribe,onDidChangeTabGroups:host.groups.subscribe},
    onDidChangeActiveTextEditor:host.active.subscribe,onDidChangeTextEditorSelection:host.selection.subscribe,
  },
  workspace:{onDidChangeTextDocument:host.document.subscribe,onDidCloseTextDocument:host.close.subscribe},
  CancellationTokenSource:class {
    token={isCancellationRequested:false}
    cancel(){this.token.isCancellationRequested=true;host.cancelled()}
    dispose(){host.disposed()}
  }
}))
const pick=(...rows:[number,number][])=>rows.map(([anchor,active])=>({anchor:{character:anchor},active:{character:active}})) as vscode.Selection[]
const identity=(rows:readonly vscode.Selection[])=>JSON.stringify(rows.map(row=>[row.anchor.character,row.active.character]))
const original=pick([4,10],[20,25])
const change={range:{start:{line:0,character:0},end:{line:0,character:0}} as vscode.Range,rangeOffset:0,rangeLength:0,text:"x"}
const fixture=()=>{
  const doc={version:1,isClosed:false},editor={document:doc,selections:original} as unknown as vscode.TextEditor
  const tab={} as vscode.Tab,group={activeTab:tab} as {activeTab:vscode.Tab}
  host.state.editor=editor;host.state.group=group as vscode.TabGroup;host.state.focused=true
  host.disposed.mockClear();host.cancelled.mockClear()
  const intent=captureNamedRosterIntent(editor,1,identity(original),identity,()=>host.state.editor===editor&&!doc.isClosed&&doc.version===1&&identity(editor.selections)===identity(original))
  const eventCount=()=>[host.active,host.selection,host.tabs,host.groups,host.document,host.close].reduce((sum,event)=>sum+event.listeners.size,0)
  const finish=()=>{intent.dispose();intent.dispose();expect(eventCount()).toBe(0);expect(host.disposed).toHaveBeenCalledTimes(1);expect(intent.current()).toBe(false)}
  const notify=(rows:vscode.Selection[])=>host.selection.emit({textEditor:editor,selections:rows,kind:undefined})
  return {doc,editor,tab,group,intent,eventCount,finish,notify}
}
describe('Named roster native picker Source intent',()=>{
  it('retains normal picker focus and identical ordered selection notifications; Escape/finally disposes all listeners',()=>{
    const f=fixture()
    try{
      expect(f.eventCount()).toBe(6)
      host.state.focused=false // picker/workbench focus is not editor or tab retirement
      f.notify(pick([4,10],[20,25]))
      host.active.emit(f.editor)
      host.tabs.emit({} as vscode.TabChangeEvent);host.groups.emit({} as vscode.TabGroupChangeEvent)
      expect(f.intent.current()).toBe(true)
      expect(f.intent.token.isCancellationRequested).toBe(false)
    }finally{f.finish()}
    expect(host.cancelled).not.toHaveBeenCalled()
  })
  it('retires on changed or reordered selection even when the original selection returns',()=>{
    const f=fixture()
    try{
      // Event carries its exact ordered selection even if the editor has already returned.
      f.notify(pick([20,25],[4,10]));f.notify(original)
      expect(f.intent.current()).toBe(false)
      expect(f.intent.token.isCancellationRequested).toBe(true)
      expect(host.cancelled).toHaveBeenCalledTimes(1)
    }finally{f.finish()}
  })
  it.each(['editor','tab','group'] as const)('retires on %s away/back with otherwise identical source',kind=>{
    const f=fixture()
    try{
      if(kind==='editor'){
        host.state.editor=undefined;host.active.emit(undefined)
        host.state.editor=f.editor;host.active.emit(f.editor)
      }else if(kind==='tab'){
        f.group.activeTab={} as vscode.Tab;host.tabs.emit({} as vscode.TabChangeEvent)
        f.group.activeTab=f.tab;host.tabs.emit({} as vscode.TabChangeEvent)
      }else{
        host.state.group={activeTab:f.tab} as vscode.TabGroup;host.groups.emit({} as vscode.TabGroupChangeEvent)
        host.state.group=f.group as vscode.TabGroup;host.groups.emit({} as vscode.TabGroupChangeEvent)
      }
      expect(f.intent.current()).toBe(false);expect(f.intent.token.isCancellationRequested).toBe(true)
      expect(host.cancelled).toHaveBeenCalledTimes(1)
    }finally{f.finish()}
  })
  it.each(['edit','close'] as const)('retires on target document %s and does not reopen after restoration',kind=>{
    const f=fixture()
    try{
      if(kind==='edit'){
        f.doc.version=2
        host.document.emit({document:f.editor.document,contentChanges:[change],reason:undefined})
      }else{f.doc.isClosed=true;host.close.emit(f.editor.document)}
      f.doc.version=1;f.doc.isClosed=false
      expect(f.intent.current()).toBe(false);expect(f.intent.token.isCancellationRequested).toBe(true)
    }finally{f.finish()}
  })
  it('ignores other document and identical empty notifications; error finally releases all listeners',()=>{
    const f=fixture()
    try{
      host.document.emit({document:{} as vscode.TextDocument,contentChanges:[change],reason:undefined})
      host.document.emit({document:f.editor.document,contentChanges:[],reason:undefined})
      expect(f.intent.current()).toBe(true)
      expect(()=>{try{throw Error('picker failed')}finally{f.finish()}}).toThrow('picker failed')
    }finally{f.finish()}
  })
})

it('initially highlights only a uniquely re-resolved previous target without mutating current roster or choosing it',()=>{
  const rows=[{label:'first',preferenceKey:'A'},{label:'previous',preferenceKey:'B'},{label:'other scope',preferenceKey:'C'},{label:'unproved'}]
  expect(preferNamedRosterTarget(rows,'B')).toEqual([rows[1],rows[0],rows[2],rows[3]])
  expect(preferNamedRosterTarget(rows,undefined)).toBe(rows)
  expect(preferNamedRosterTarget(rows,'retired')).toBe(rows)
  const ambiguous=[...rows,{label:'duplicate',preferenceKey:'B'}]
  expect(preferNamedRosterTarget(ambiguous,'B')).toBe(ambiguous)
  expect(rows[0]?.label).toBe('first')
})

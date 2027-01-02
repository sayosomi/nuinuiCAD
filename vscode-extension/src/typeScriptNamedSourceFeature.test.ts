import {describe,it,expect,vi,beforeEach} from 'vitest'
import type * as vscode from 'vscode'
import {createTypeScriptNamedSourceFeature} from './typeScriptNamedSourceFeature'
import type {SequentialMemberQuery} from '../../packages/pattern-runtime/src/compiler'

const mocks=vi.hoisted(()=>({
  completion:vi.fn(),definition:vi.fn(),diagnosticCollection:vi.fn(),
  set:vi.fn(),delete:vi.fn(),clear:vi.fn(),dispose:vi.fn()
}))
vi.mock('vscode',()=>({
  languages:{
    registerCompletionItemProvider:mocks.completion,
    registerDefinitionProvider:mocks.definition,
    createDiagnosticCollection:mocks.diagnosticCollection
  },
  Range:class {constructor(public start:unknown,public end:unknown){}},
  CompletionItem:class {constructor(public label:unknown,public kind:unknown){}},
  CompletionItemKind:{Property:10},
  Location:class {constructor(public uri:unknown,public range:unknown){}},
  Diagnostic:class {constructor(public range:unknown,public message:unknown,public severity:unknown){}},
  DiagnosticSeverity:{Error:0}
}))
const doc=()=>({version:1,isClosed:false,uri:{scheme:'file',fsPath:'/pattern/a.ts'},positionAt:(offset:number)=>({line:0,character:offset})})
const token={isCancellationRequested:false} as vscode.CancellationToken
const row:SequentialMemberQuery={status:'unknown',range:{start:20,end:22},binding:{start:2,end:5},members:[],
  candidates:[{name:'side',kind:'path',key:{start:6,end:10}}]}
const position={line:0,character:22} as vscode.Position

describe('read-only native TypeScript Named provider',()=>{
  beforeEach(()=>{
    vi.clearAllMocks()
    const disposable={dispose:mocks.dispose}
    mocks.completion.mockReturnValue(disposable);mocks.definition.mockReturnValue(disposable)
    mocks.diagnosticCollection.mockReturnValue({set:mocks.set,delete:mocks.delete,clear:mocks.clear,dispose:mocks.dispose})
  })
  it('registers only additive TS dot completion and exact known definition, with ordinary fallback',async()=>{
    const document=doc() as unknown as vscode.TextDocument,query=vi.fn().mockResolvedValue(row)
    const feature=createTypeScriptNamedSourceFeature(query)
    expect(mocks.completion).not.toHaveBeenCalled()
    feature.register();feature.register()
    expect(mocks.completion).toHaveBeenCalledTimes(1)
    try{
      const [selector,provider,trigger]=mocks.completion.mock.calls[0]!
      expect(selector).toEqual({language:'typescript',scheme:'file'})
      expect(trigger).toBe('.')
      expect(await provider.provideCompletionItems(document,position,token)).toEqual([
        {label:'side',kind:10,detail:'Path',range:{start:{line:0,character:20},end:{line:0,character:22}}}
      ])
      const definition=mocks.definition.mock.calls[0]![1]
      expect(await definition.provideDefinition(document,position,token)).toBeUndefined()
      query.mockResolvedValue({...row,status:'initialized',definition:{start:6,end:10}})
      expect(await definition.provideDefinition(document,position,token)).toEqual({uri:document.uri,range:{start:{line:0,character:6},end:{line:0,character:10}}})
      query.mockResolvedValue({...row,status:'definition'})
      expect(await provider.provideCompletionItems(document,position,token)).toBeUndefined()
      query.mockResolvedValue(undefined)
      expect(await provider.provideCompletionItems(document,position,token)).toBeUndefined()
      expect(await definition.provideDefinition(document,position,token)).toBeUndefined()
    }finally{feature.dispose()}
  })
  it('refuses stale document and cancelled requests, and publishes/clears only exact compiler diagnostics',async()=>{
    const document=doc(),requestDoc=document as unknown as vscode.TextDocument
    let release:(value:SequentialMemberQuery)=>void=()=>{}
    const query=vi.fn(()=>new Promise<SequentialMemberQuery>(resolve=>{release=resolve}))
    const feature=createTypeScriptNamedSourceFeature(query)
    expect(mocks.completion).not.toHaveBeenCalled()
    feature.register();feature.register()
    expect(mocks.completion).toHaveBeenCalledTimes(1)
    try{
      const provider=mocks.completion.mock.calls[0]![1]
      const pending=provider.provideCompletionItems(requestDoc,position,token)
      document.version++;release(row)
      expect(await pending).toBeUndefined()
      const revoked={isCancellationRequested:false} as vscode.CancellationToken
      const another=provider.provideCompletionItems(requestDoc,position,revoked)
      Object.assign(revoked,{isCancellationRequested:true});release(row)
      expect(await another).toBeUndefined()
      feature.publish(requestDoc,undefined)
      expect(mocks.diagnosticCollection).not.toHaveBeenCalled()
      feature.publish(requestDoc,{rows:[],diagnostics:[{range:row.range,message:'Unknown named member: si'}]})
      expect(mocks.diagnosticCollection).toHaveBeenCalledWith('nuinuiCAD Named')
      expect(mocks.set).toHaveBeenCalledWith(document.uri,[{range:{start:{line:0,character:20},end:{line:0,character:22}},message:'Unknown named member: si',severity:0,source:'nuinuiCAD'}])
      feature.invalidate(document.uri as vscode.Uri);expect(mocks.delete).toHaveBeenCalledWith(document.uri)
      feature.clear();expect(mocks.clear).toHaveBeenCalled()
    }finally{feature.dispose()}
  })
})

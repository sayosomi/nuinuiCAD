// @vitest-environment node

import {advanceFiniteSourceReceipt,indexNumericSource,inspectNumericSource,observedNumericLiteralRevision,selectNumericSource} from '../../packages/pattern-runtime/src/compiler'
import { describe, expect, it, vi } from 'vitest'
import * as vscode from 'vscode'
import { expressionStepSelection, createTypeScriptCanvasFeature, isTypeScriptCanvasSource, observeSourceStepOnce } from './typeScriptCanvasFeature'
const mock=vi.hoisted(()=>({error:vi.fn(),create:vi.fn(),trusted:false,focused:true,activeEditorReads:vi.fn(),context:vi.fn(),dispose:vi.fn(),read:vi.fn()}))
vi.mock('vscode',()=>({
  workspace:{get isTrusted(){return mock.trusted},fs:{isWritableFileSystem:mock.read},onDidChangeTextDocument:()=>({dispose:mock.dispose}),onDidSaveTextDocument:()=>({dispose:mock.dispose}),onDidCloseTextDocument:()=>({dispose:mock.dispose})},
  window:{showErrorMessage:mock.error,createWebviewPanel:mock.create,get state(){return {focused:mock.focused}},get activeTextEditor(){mock.activeEditorReads();return undefined},
    onDidChangeActiveTextEditor:()=>({dispose:mock.dispose}),onDidChangeTextEditorSelection:()=>({dispose:mock.dispose})},
  commands:{executeCommand:mock.context}
}))
const document=(path:string,scheme='file',languageId='typescript')=>({uri:{scheme,fsPath:path},languageId}) as vscode.TextDocument
describe('explicit TypeScript Canvas host admission',()=>{
  it('recognizes only real TypeScript source documents, not declaration or virtual documents',()=>{
    expect(isTypeScriptCanvasSource(document('/pattern/hand.ts'))).toBe(true)
    expect(isTypeScriptCanvasSource(document('/pattern/hand.mts'))).toBe(true)
    expect(isTypeScriptCanvasSource(document('/pattern/hand.d.ts'))).toBe(false)
    expect(isTypeScriptCanvasSource(document('/pattern/hand.ts','untitled'))).toBe(false)
    expect(isTypeScriptCanvasSource(document('/pattern/hand.nui','file','nui'))).toBe(false)
  })
  it('does not read, compile, open a panel or execute when workspace is untrusted',async()=>{
    const feature=createTypeScriptCanvasFeature({} as vscode.ExtensionContext)
    await feature.open(document('/nonexistent/private.ts'))
    expect(mock.error).toHaveBeenCalledWith(expect.stringContaining('trusted'))
    expect(mock.create).not.toHaveBeenCalled()
    expect(mock.read).not.toHaveBeenCalled()
    expect(feature.commandContext().commandEvents).toEqual([])
    expect(mock.context).toHaveBeenCalledWith('setContext','nuinuiCAD.tsReturnGeometryAvailable',false)
    feature.dispose()
    expect(mock.context).toHaveBeenCalledWith('setContext','nuinuiCAD.tsCanvasEntryAvailable',false)
    expect(mock.dispose).toHaveBeenCalledTimes(3)
  })
  it('rejects a stale Source Step at whole-window blur before reading any editor authority',async()=>{
    const feature=createTypeScriptCanvasFeature({} as vscode.ExtensionContext)
    mock.focused=false
    mock.activeEditorReads.mockClear()
    mock.context.mockClear()
    const edit=vi.fn()
    const editor={document:document('/pattern/hand.ts'),edit} as unknown as vscode.TextEditor
    try{
      await feature.step(editor,1)
      await feature.step(editor,-1)
      expect(mock.activeEditorReads).not.toHaveBeenCalled()
      expect(mock.context).not.toHaveBeenCalled()
      expect(edit).not.toHaveBeenCalled()
    }finally{mock.focused=true;feature.dispose()}
  })
})

it('keeps the signed Step leaf selected across digit growth and operator separation',()=>{
  const edit={file:'entry.ts',range:{start:10,end:11},oldText:'0',newText:'(-1)'}
  expect(expressionStepSelection(edit,10,11)).toEqual({anchor:11,active:13})
  expect(expressionStepSelection(edit,11,10)).toEqual({anchor:13,active:11})
  expect(expressionStepSelection(edit,11,11)).toEqual({anchor:13,active:13})
  expect(expressionStepSelection({...edit,oldText:'9',newText:'10'},10,11)).toEqual({anchor:10,active:12})
})

// Execute the actual compiler proof through the same once-consumed event
// owner used by both Host listeners. No Canvas or evaluator is required.
for(const order of [['Source','Canvas'],['Canvas','Source']] as const)it(`claims exact native finite Step once, ${order.join(' then ')}`,()=>{
  const before="import {point} from '@nuinuicad/sdk'\nconst mode:'a'|'bb'='a'",start=before.lastIndexOf("'a'"),change={rangeOffset:start,rangeLength:3,text:"'bb'"}
  const after=before.slice(0,start)+change.text+before.slice(start+3)
  const scope={projectId:'source-event',file:'entry.ts',revision:'1',graphGeneration:1},updated={...scope,revision:'2'}
  const index=indexNumericSource(before),next=indexNumericSource(after),initial=inspectNumericSource({projectId:scope.projectId,revision:scope.revision,files:[{path:scope.file,text:before}],dependencies:[]},scope.file,scope.graphGeneration)!
  const choice=selectNumericSource(index,before,{start,end:start+3},scope,initial)
  if(choice.kind!=='choice')throw Error('Missing actual finite proof')
  const doc={},admissions=new WeakMap([[doc,choice]])
  type Receipt={version:number;rangeOffset:number;rangeLength:number;replacement:string;beforeText:string;text:string}
  const receipts=new WeakMap<object,Receipt>();let advances=0,graph=initial
  const observer=(name:string)=>{
    expect(order.includes(name as typeof order[number])).toBe(true)
    return observeSourceStepOnce(doc,2,[change],false,admissions,receipts,(admission,actual)=>{
      advances++
      const range={start:actual.rangeOffset,end:actual.rangeOffset+actual.rangeLength}
      graph=advanceFiniteSourceReceipt(graph,index,next,scope,updated,{range,oldText:before.slice(range.start,range.end),newText:actual.text},admission)!
      expect(graph).toBeDefined()
      return {version:2,rangeOffset:start,rangeLength:3,replacement:change.text,beforeText:before,text:after}
    })
  }
  const first=observer(order[0]),second=observer(order[1]);expect(first).toBe(second);expect(advances).toBe(1)
  expect(selectNumericSource(next,after,{start,end:start+4},updated,graph)).toMatchObject({kind:'choice',literal:{value:'bb'}})
  expect(observeSourceStepOnce(doc,3,[change],false,admissions,receipts,()=>{throw Error('replayed')})).toBeUndefined()
  admissions.set(doc,choice)
  expect(observeSourceStepOnce(doc,3,[change],true,admissions,receipts,()=>{throw Error('history reused Step')})).toBeUndefined()
  expect(admissions.has(doc)).toBe(false)
})

for(const order of [['Source','Canvas'],['Canvas','Source']] as const)it(`preserves actual numeric once-consumed edit and history fence, ${order.join(' then ')}`,()=>{
  const before='const n=0',after='const n=1',start=before.length-1,change={rangeOffset:start,rangeLength:1,text:'1'},index=indexNumericSource(before),next=indexNumericSource(after)
  const doc={},admissions=new WeakMap([[doc,{index}]]),receipts=new WeakMap<object,{version:number;rangeOffset:number;rangeLength:number;replacement:string}>()
  let calls=0
  const observer=(name:string)=>{
    expect(order.includes(name as typeof order[number])).toBe(true)
    return observeSourceStepOnce(doc,2,[change],false,admissions,receipts,admission=>{
      calls++;expect(observedNumericLiteralRevision(admission.index,next,{range:{start,end:start+1},oldText:'0',newText:'1'})).toBeDefined()
      return {version:2,rangeOffset:start,rangeLength:1,replacement:'1'}
    })
  }
  expect(observer(order[0])).toBe(observer(order[1]));expect(calls).toBe(1)
  expect(observeSourceStepOnce(doc,2,[change],true,admissions,receipts,()=>{throw Error('history reused numeric Step')})).toBeUndefined()
  expect(receipts.has(doc)).toBe(false)
})

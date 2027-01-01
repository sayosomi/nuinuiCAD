import { describe, expect, it, vi } from 'vitest'
import * as vscode from 'vscode'
import { expressionStepSelection, createTypeScriptCanvasFeature, isTypeScriptCanvasSource } from './typeScriptCanvasFeature'
const mock=vi.hoisted(()=>({error:vi.fn(),create:vi.fn(),trusted:false,context:vi.fn(),dispose:vi.fn(),read:vi.fn()}))
vi.mock('vscode',()=>({
  workspace:{get isTrusted(){return mock.trusted},fs:{isWritableFileSystem:mock.read},onDidChangeTextDocument:()=>({dispose:mock.dispose}),onDidSaveTextDocument:()=>({dispose:mock.dispose}),onDidCloseTextDocument:()=>({dispose:mock.dispose})},
  window:{showErrorMessage:mock.error,createWebviewPanel:mock.create,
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
})

it('keeps the signed Step leaf selected across digit growth and operator separation',()=>{
  const edit={file:'entry.ts',range:{start:10,end:11},oldText:'0',newText:'(-1)'}
  expect(expressionStepSelection(edit,10,11)).toEqual({anchor:11,active:13})
  expect(expressionStepSelection(edit,11,10)).toEqual({anchor:13,active:11})
  expect(expressionStepSelection(edit,11,11)).toEqual({anchor:13,active:13})
  expect(expressionStepSelection({...edit,oldText:'9',newText:'10'},10,11)).toEqual({anchor:10,active:12})
})

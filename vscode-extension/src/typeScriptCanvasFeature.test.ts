import { describe, expect, it, vi } from 'vitest'
import * as vscode from 'vscode'
import { createTypeScriptCanvasFeature, isTypeScriptCanvasSource } from './typeScriptCanvasFeature'
const mock=vi.hoisted(()=>({error:vi.fn(),create:vi.fn(),trusted:false}))
vi.mock('vscode',()=>({workspace:{get isTrusted(){return mock.trusted}},window:{showErrorMessage:mock.error,createWebviewPanel:mock.create}}))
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
    feature.dispose()
  })
})

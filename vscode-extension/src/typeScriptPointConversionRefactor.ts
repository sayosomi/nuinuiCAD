import * as vscode from 'vscode'
import type { PointOperation } from '../../packages/pattern-runtime/src/compiler'
import { isTypeScriptCanvasSource } from './typeScriptCanvasFeature'

const command='nuinuiCAD.tsConvertPointRefactor'
const kind=vscode.CodeActionKind.RefactorRewrite
const operations:readonly PointOperation[]=['point','offset','polar']
const title=(to:PointOperation)=>'nuinuiCAD: '+(vscode.env.language.toLowerCase().startsWith('ja')
  ?{point:'座標点に変換',offset:'XYオフセット…',polar:'角度と距離のオフセット…'}[to]
  :{point:'Convert to Coordinate Point',offset:'XY Offset…',polar:'Angle-Distance Offset…'}[to])

type Ticket={uri:string;version:number;anchor:number;active:number;to:PointOperation}
const ticketFor=(editor:vscode.TextEditor,to:PointOperation):Ticket=>({uri:editor.document.uri.toString(),version:editor.document.version,
  anchor:editor.document.offsetAt(editor.selection.anchor),active:editor.document.offsetAt(editor.selection.active),to})

export function registerTypeScriptPointConversionRefactor(offer:(editor:vscode.TextEditor)=>PointOperation|undefined,convert:(to:PointOperation)=>boolean){
  const provider=vscode.languages.registerCodeActionsProvider([{language:'typescript',scheme:'file',pattern:'**/*.ts'},{language:'typescript',scheme:'file',pattern:'**/*.mts'}],{
    provideCodeActions(document,range,context,token){
      const editor=vscode.window.activeTextEditor
      if(token.isCancellationRequested||context.only&&!context.only.contains(kind)||!editor||editor.document!==document||!isTypeScriptCanvasSource(document)||
        editor.selections.length!==1||!range.isEqual(editor.selection)||vscode.workspace.fs.isWritableFileSystem(document.uri.scheme)===false)return []
      const current=offer(editor)
      if(!current)return []
      return operations.filter(to=>to!==current).map(to=>{
        const action=new vscode.CodeAction(title(to),kind)
        action.command={command,title:action.title,arguments:[ticketFor(editor,to)]}
        return action
      })
    }
  },{providedCodeActionKinds:[kind]})
  const registration=vscode.commands.registerCommand(command,(ticket:Ticket)=>{
    const editor=vscode.window.activeTextEditor
    if(!editor||!ticket||!operations.includes(ticket.to)||!isTypeScriptCanvasSource(editor.document)||editor.selections.length!==1)return
    const now=ticketFor(editor,ticket.to),current=offer(editor)
    if(now.uri!==ticket.uri||now.version!==ticket.version||now.anchor!==ticket.anchor||now.active!==ticket.active||!current||current===ticket.to)return
    convert(ticket.to)
  })
  return vscode.Disposable.from(provider,registration)
}

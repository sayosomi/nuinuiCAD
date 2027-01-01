import * as vscode from 'vscode'
import type { PointOperation } from '../../packages/pattern-runtime/src/compiler'
import { isTypeScriptCanvasSource } from './typeScriptCanvasFeature'

const command='nuinuiCAD.tsConvertPointRefactor'
const kind=vscode.CodeActionKind.RefactorRewrite
const operations:readonly PointOperation[]=['point','offset','polar']
const title=(to:PointOperation)=>'nuinuiCAD: '+(vscode.env.language.toLowerCase().startsWith('ja')
  ?{point:'座標点に変換',offset:'XYオフセットに変換…',polar:'角度と距離のオフセットに変換…'}[to]
  :{point:'Convert to Coordinate Point',offset:'XY Offset…',polar:'Angle-Distance Offset…'}[to])

export type PointConversionOffer={operation:PointOperation;fingerprint:string;generation:number;session:string}
type Ticket={uri:string;version:number;anchor:number;active:number;to:PointOperation;offer:PointConversionOffer}
const ticketFor=(editor:vscode.TextEditor,to:PointOperation,offer:PointConversionOffer):Ticket=>({uri:editor.document.uri.toString(),version:editor.document.version,
  anchor:editor.document.offsetAt(editor.selection.anchor),active:editor.document.offsetAt(editor.selection.active),to,offer})

export function registerTypeScriptPointConversionRefactor(offer:(editor:vscode.TextEditor)=>PointConversionOffer|undefined,convert:(to:PointOperation)=>boolean){
  const provider=vscode.languages.registerCodeActionsProvider([{language:'typescript',scheme:'file',pattern:'**/*.ts'},{language:'typescript',scheme:'file',pattern:'**/*.mts'}],{
    provideCodeActions(document,range,context,token){
      const editor=vscode.window.activeTextEditor
      if(token.isCancellationRequested||!editor||editor.document!==document||!isTypeScriptCanvasSource(document)||editor.selections.length!==1||!range||
        vscode.workspace.fs.isWritableFileSystem(document.uri.scheme)===false)return []
      if(context.only){
        const requested=typeof context.only==='string'?context.only:context.only.value
        const offered=typeof kind==='string'?kind:kind.value
        if(typeof context.only.contains==='function'?!context.only.contains(kind):requested!==offered&&!offered.startsWith(requested+'.'))return []
      }
      if(document.offsetAt(range.start)!==document.offsetAt(editor.selection.start)||document.offsetAt(range.end)!==document.offsetAt(editor.selection.end))return []
      const current=offer(editor)
      if(!current)return []
      return operations.filter(to=>to!==current.operation).map(to=>{
        const action=new vscode.CodeAction(title(to),kind)
        action.command={command,title:action.title,arguments:[ticketFor(editor,to,current)]}
        return action
      })
    }
  },{providedCodeActionKinds:[kind]})
  const registration=vscode.commands.registerCommand(command,(ticket:Ticket)=>{
    const editor=vscode.window.activeTextEditor
    if(!editor||!ticket||!operations.includes(ticket.to)||!isTypeScriptCanvasSource(editor.document)||editor.selections.length!==1)return
    const current=offer(editor)
    if(!current||!ticket.offer)return
    const now=ticketFor(editor,ticket.to,current)
    if(now.uri!==ticket.uri||now.version!==ticket.version||now.anchor!==ticket.anchor||now.active!==ticket.active||current.operation===ticket.to||current.operation!==ticket.offer.operation||current.generation!==ticket.offer.generation||current.fingerprint!==ticket.offer.fingerprint||current.session!==ticket.offer.session)return
    convert(ticket.to)
  })
  return vscode.Disposable.from(provider,registration)
}

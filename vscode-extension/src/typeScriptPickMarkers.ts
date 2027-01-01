import * as vscode from 'vscode'
import type { ArgumentSite } from '../../packages/pattern-runtime/src/source-sites'

// Display only compiler-proven SDK operands. Theme tokens are re-resolved
// by VS Code even when the same editor stays open across a theme change.
export function createPickMarkerDecorations(){
  const data=new WeakMap<vscode.TextDocument,{version:number;markers:readonly ArgumentSite[]}>()
  let active:{editor:vscode.TextEditor;value:ArgumentSite['value']}|undefined
  let idle:vscode.TextEditorDecorationType|undefined,current:vscode.TextEditorDecorationType|undefined,hintType:vscode.TextEditorDecorationType|undefined
  const draw=(editor:vscode.TextEditor)=>{
    const doc=editor.document,state=data.get(doc)
    if(!state)return
    const rest:vscode.DecorationOptions[]=[],selected:vscode.DecorationOptions[]=[],hints:vscode.DecorationOptions[]=[]
    if(doc.version===state.version){
      const ja=vscode.env.language.startsWith('ja')
      const shortcut=process.platform==='darwin'?'⌥Enter':'Alt+Enter'
      for(const {role,value,referenceKind} of state.markers){
        const kind=referenceKind==='point'?(ja?'点':'point'):(ja?'パス':'path')
        const range=new vscode.Range(doc.positionAt(value.start),doc.positionAt(value.end))
        const picking=active?.editor===editor&&active.value.start===value.start&&active.value.end===value.end
        const here=!active&&editor.selections.length===1&&range.contains(editor.selection)
        const label=ja?kind+'を選択':'Select '+(kind==='point'?'a point':'a path')
        const hint=label+' · '+shortcut
        const hoverMessage=ja?role+' の'+kind+'を Canvas で選択（'+shortcut+'）':'Select '+role+' on the Canvas ('+shortcut+')'
        const lane=picking||here?selected:rest
        lane.push({range,hoverMessage})
        if(here||picking){
          const end=doc.lineAt(range.end.line).range.end
          hints.push({range:new vscode.Range(end,end),renderOptions:{after:{
            contentText:picking?(ja?'Canvas で選択中':'Picking on Canvas'):hint,
            color:new vscode.ThemeColor('descriptionForeground'),margin:'0 0 0 1.5em'
          }}})
        }
      }
    }
    if(rest.length||selected.length){
      hintType??=vscode.window.createTextEditorDecorationType({})
      const base={rangeBehavior:vscode.DecorationRangeBehavior.ClosedClosed,borderRadius:'3px',borderStyle:'solid'}
      idle??=vscode.window.createTextEditorDecorationType({...base,borderWidth:'1px',
        borderColor:new vscode.ThemeColor('editorInfo.foreground'),backgroundColor:new vscode.ThemeColor('editor.findMatchHighlightBackground')})
      current??=vscode.window.createTextEditorDecorationType({...base,borderWidth:'2px',
        borderColor:new vscode.ThemeColor('focusBorder'),backgroundColor:new vscode.ThemeColor('editor.wordHighlightStrongBackground')})
    }
    if(idle)editor.setDecorations(idle,rest)
    if(current)editor.setDecorations(current,selected)
    if(hintType)editor.setDecorations(hintType,hints)
  }
  return {
    draw,
    current(editor:vscode.TextEditor){
      const state=data.get(editor.document)
      return state?.version===editor.document.version?state.markers:undefined
    },
    publish(editor:vscode.TextEditor,markers:readonly ArgumentSite[]){
      const doc=editor.document
      if(!markers.length&&!data.has(doc))return
      data.set(doc,{version:doc.version,markers})
      for(const e of vscode.window.visibleTextEditors)if(e.document===doc)draw(e)
    },
    select(editor:vscode.TextEditor,argument?:ArgumentSite){
      const previous=active
      active=argument?.marker?{editor,value:argument.value}:undefined
      if(previous&&previous.editor!==editor)draw(previous.editor)
      if(active||previous)draw(editor)
    },
    dispose(){idle?.dispose();current?.dispose();hintType?.dispose()}
  }
}

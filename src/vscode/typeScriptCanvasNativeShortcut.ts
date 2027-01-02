import {isEditableFocusTarget} from './webviewEditableFocus'

// Match the four registered bindings only. Save stays fenced inside inputs.
export function nativeDragShortcut(event:KeyboardEvent,mac:boolean,focused:Element|null){
  if(event.altKey||event.isComposing)return false
  if(mac?(!event.metaKey||event.ctrlKey):(!event.ctrlKey||event.metaKey))return false
  const key=event.key.toLowerCase()
  if(key==='s')return !event.shiftKey
  if(key!=='z'&&(key!=='y'||event.shiftKey))return false
  return !isEditableFocusTarget(focused)&&!isEditableFocusTarget(event.target instanceof Element?event.target:null)
}

// VS Code's native custom-editor history otherwise routes a webview input's
// history keys to the shared Source document. Keep these keys in the browser
// editor, using its own native undo stack (never a Source edit or custom stack).
export function nativeEditableHistoryShortcut(event:KeyboardEvent,mac:boolean,focused:Element|null):'undo'|'redo'|undefined{
  if(event.altKey||event.isComposing||(mac?(!event.metaKey||event.ctrlKey):(!event.ctrlKey||event.metaKey)))return
  if(!isEditableFocusTarget(focused)||!isEditableFocusTarget(event.target instanceof Element?event.target:focused))return
  const key=event.key.toLowerCase()
  if(key==='z')return event.shiftKey?'redo':'undo'
  if(key==='y'&&!event.shiftKey)return 'redo'
}

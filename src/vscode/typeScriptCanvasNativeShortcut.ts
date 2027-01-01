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

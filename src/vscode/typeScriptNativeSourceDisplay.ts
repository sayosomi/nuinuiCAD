// Visual-only succession for an observed native Source Step or Undo/Redo. This
// does not carry a SourceSites table, execution receipt, or write authority.
export type NativeSourceDisplayScope=Readonly<{
  operation:"step"|"undo"|"redo"
  predecessor:number
  generation:number
  sourceFingerprint:string
  documentUri:string
  beforeVersion:number
  version:number
}>

export function continuesNativeSourceDisplay(scope:NativeSourceDisplayScope,current:number,prior?:NativeSourceDisplayScope):boolean{
  if(!["step","undo","redo"].includes(scope.operation)||!Number.isSafeInteger(current)||!Number.isSafeInteger(scope.predecessor)||scope.predecessor<0||
    scope.generation!==current+1||!Number.isSafeInteger(scope.generation)||!Number.isSafeInteger(scope.beforeVersion)||scope.beforeVersion<1||
    scope.version!==scope.beforeVersion+1||!Number.isSafeInteger(scope.version)||
    typeof scope.documentUri!=='string'||!scope.documentUri||typeof scope.sourceFingerprint!=='string'||!/^[a-f0-9]{64}$/u.test(scope.sourceFingerprint))return false
  return prior?prior.generation===current&&scope.predecessor===prior.predecessor&&scope.sourceFingerprint===prior.sourceFingerprint&&
    scope.documentUri===prior.documentUri&&scope.beforeVersion===prior.version:scope.predecessor===current
}

// Receipt lookup is tied to the actual document by the caller's WeakMap.
// Two listeners may observe the identical event, but equal bytes at a new
// version are a different operation.
export type ObservedNumericEditKey=Readonly<{version:number;rangeOffset:number;rangeLength:number;replacement:string}>
export function matchesObservedNumericEdit(receipt:ObservedNumericEditKey,version:number,change:{rangeOffset:number;rangeLength:number;text:string}|undefined,count:number):boolean{
  return count===1&&receipt.version===version&&!!change&&receipt.rangeOffset===change.rangeOffset&&receipt.rangeLength===change.rangeLength&&receipt.replacement===change.text
}
export function sameNativeSourceDisplayGraph(prior:readonly {path:string;text:string}[],editedFile:string,editedText:string,actual:readonly {path:string;text:string}[]):boolean{
  const current=new Map(actual.map(file=>[file.path,file.text]))
  return actual.length===prior.length&&current.size===prior.length&&prior.some(file=>file.path===editedFile)&&
    prior.every(old=>current.get(old.path)===(old.path===editedFile?editedText:old.text))
}


// VS Code's native history event carries replaced ranges in the previous
// document's UTF-16 coordinates. Validate the entire transaction and actual
// current bytes; no history stack or author-code evaluation is involved.
export type NativeHistoryChange=Readonly<{rangeOffset:number;rangeLength:number;text:string}>
export function matchesNativeHistoryEdit(before:string,after:string,changes:readonly NativeHistoryChange[]):boolean{
  if(!changes.length)return false
  const sorted=[...changes].sort((a,b)=>a.rangeOffset-b.rangeOffset)
  let next=before.length
  let text=before
  for(let i=sorted.length-1;i>=0;i--){
    const change=sorted[i]!,start=change.rangeOffset,length=change.rangeLength,end=start+length
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<0||length<0||!Number.isSafeInteger(end)||end>next||
      typeof change.text!=="string"||(length===0&&!change.text))return false
    // Same-offset insertions/ranges have uncertain ordering in a transaction
    // unless the native event provides a merged edit; fail closed.
    if(i+1<sorted.length&&start===sorted[i+1]!.rangeOffset)return false
    text=text.slice(0,start)+change.text+text.slice(end)
    next=start
  }
  return text===after
}

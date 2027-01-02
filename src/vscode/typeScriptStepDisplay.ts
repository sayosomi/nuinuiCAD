// Visual-only succession for an observed native numeric Source edit. This
// does not carry a SourceSites table, execution receipt, or write authority.
export type NativeStepDisplayScope=Readonly<{
  predecessor:number
  generation:number
  sourceFingerprint:string
  documentUri:string
  beforeVersion:number
  version:number
}>

export function continuesNativeStepDisplay(scope:NativeStepDisplayScope,current:number,prior?:NativeStepDisplayScope):boolean{
  if(!Number.isSafeInteger(current)||!Number.isSafeInteger(scope.predecessor)||scope.predecessor<0||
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
export function sameNativeStepDisplayGraph(prior:readonly {path:string;text:string}[],editedFile:string,editedText:string,actual:readonly {path:string;text:string}[]):boolean{
  const current=new Map(actual.map(file=>[file.path,file.text]))
  return actual.length===prior.length&&current.size===prior.length&&prior.some(file=>file.path===editedFile)&&
    prior.every(old=>current.get(old.path)===(old.path===editedFile?editedText:old.text))
}

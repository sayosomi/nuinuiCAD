import ts from 'typescript'

// These paths name the installed, sealed SDK in the checked author Program.
export const SDK='/sdk/'
export const SDK_GEOMETRY=SDK+'geometry.ts'
export const SDK_INDEX=SDK+'index.ts'

// Type-only author shorthand, never a same-spelling author type.
export function isSdkNamedType(declaration:ts.Declaration):boolean{
  return ts.isTypeAliasDeclaration(declaration)&&declaration.getSourceFile().fileName===SDK_INDEX&&declaration.name.text==='Named'
}

// Identify the SDK type by its actual declaration, not a printed alias.
export function referenceType(checker:ts.TypeChecker,type:ts.Type):'point'|'path'|undefined{
  const sdkMember=(name:string)=>checker.getPropertyOfType(type,name)?.declarations?.some(d=>d.getSourceFile().fileName===SDK_GEOMETRY)
  if(type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return undefined
  if(checker.getPropertiesOfType(type).some(p=>p.declarations?.some(d=>ts.isPropertySignature(d)&&ts.isComputedPropertyName(d.name)
    &&d.name.expression.getText()==='pointKind'&&d.getSourceFile().fileName===SDK_GEOMETRY)))return 'point'
  if(sdkMember('start')&&sdkMember('end')&&sdkMember('length')&&sdkMember('kind'))return 'path'
  return undefined
}

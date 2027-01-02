import {readFileSync,realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve,sep} from 'node:path'
import type {FormalHostState,FormalOutputDeclaration,FormalSavedSource} from '../../packages/pattern-runtime/src/formal-output'

// Deliberately internal: the future formal-plan owner must provide its exact
// selected declaration and revision, not infer a formal entry from a Canvas,
// active editor, export name or source text. This adapter grants no output.
type SavedBuffer=Readonly<{uri:Readonly<{scheme:string;fsPath:string}>;isClosed:boolean;isDirty:boolean;getText:()=>string}>
type SavedWorkspace=Readonly<{isTrusted:boolean;textDocuments:readonly SavedBuffer[]}>
export type FormalSavedInputOwner=Readonly<{
  workspace:SavedWorkspace;
  projectRoot:string;
  // Authoritative owner increments revision for selection, root/graph or
  // permission changes, even when author bytes later return to the same text.
  selection:()=>Readonly<{revision:string;permitted:boolean;selectedOutput?:FormalOutputDeclaration|undefined}>;
}>

const maxSourceBytes=4*1024*1024
const within=(root:string,path:string)=>{
  const rel=relative(root,path)
  return !!rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)
}

// Use saved disk contents, not the editor overlay used by ordinary Canvas.
// Detect any open document for the same actual path, including a dirty alias,
// rather than letting the first editor or one clean alias hide unsaved source.
export function formalSavedInputState(owner:FormalSavedInputOwner):FormalHostState{
  const selected=owner.selection()
  // Do not inspect disk while authority is absent. The formal compiler already
  // requires these grants before collecting any source.
  if(!owner.workspace.isTrusted||!selected.permitted)
    return {projectId:'',revision:selected.revision,trusted:false,permitted:false,...(selected.selectedOutput?{selectedOutput:selected.selectedOutput}:{}),
      read:()=>{throw Error('Formal saved source permission unavailable')}}
  const configured=resolve(owner.projectRoot),root=realpathSync(configured)
  if(!statSync(root).isDirectory())throw Error('Formal project root is not a directory')
  const read=(file:string):FormalSavedSource=>{
    const actual=resolve(root,...file.split('/'))
    if(!within(root,actual)||relative(root,actual).split(sep).join('/')!==file||
      realpathSync(configured)!==root||realpathSync(actual)!==actual)
      throw Error('Formal module escapes the selected project or uses a symlink')
    const before=statSync(actual,{bigint:true})
    if(!before.isFile()||before.size>BigInt(maxSourceBytes))throw Error('Formal module is not a bounded regular file')
    const text=readFileSync(actual,'utf8')
    const after=statSync(actual,{bigint:true})
    if(realpathSync(actual)!==actual||before.dev!==after.dev||before.ino!==after.ino||
      before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs)
      throw Error('Formal saved source changed while reading')
    for(const document of owner.workspace.textDocuments){
      if(document.isClosed||document.uri.scheme!=='file')continue
      const candidate=resolve(document.uri.fsPath)
      let same=candidate===actual
      if(!same){try{same=realpathSync(candidate)===actual}catch{/* unrelated unavailable buffer */}}
      if(same&&(document.isDirty||document.getText()!==text))return {saved:false,text}
    }
    return {saved:true,text}
  }
  return {projectId:root,revision:selected.revision,trusted:true,permitted:true,...(selected.selectedOutput?{selectedOutput:selected.selectedOutput}:{}),read}
}

type FormalCompiler=Pick<typeof import('../../packages/pattern-runtime/src/formal-output'),
  'discoverFormalOutput'|'prepareFormalComputation'|'formalComputationAuthority'>

// One explicitly selected, saved computation request. The packaged compiler
// owns the opaque discovery and preparation; the caller may carry the live
// authority callback into its isolated Worker bridge, but cannot obtain a
// physical plan/export grant here. A separate canonical owner is still needed.
export async function prepareSavedFormalSelection(owner:FormalSavedInputOwner,compiler:FormalCompiler){
  const current=()=>formalSavedInputState(owner)
  const state=current()
  if(!state.selectedOutput)throw Error('No explicit formal output selection')
  const discovered=compiler.discoverFormalOutput(state.selectedOutput,state)
  const prepared=await compiler.prepareFormalComputation(discovered,current)
  let retired=false
  const retire=()=>{retired=true}
  const authority=()=>{
    if(retired)return undefined
    try{
      const exact=compiler.formalComputationAuthority(prepared,current())
      if(exact)return exact
    }catch{/* unavailable saved input */}
    retire();return undefined
  }
  return Object.freeze({discovered,prepared,exportEligible:false as const,authority,retire})
}

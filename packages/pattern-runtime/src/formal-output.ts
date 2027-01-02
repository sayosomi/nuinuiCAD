import { collectCanvasSources, inspectFormalOutputRoot, inspectFormalLayoutRoot, inspectPatternIdentity, preparePattern } from './compiler.ts'
import type { PatternSnapshot } from './compiler.ts'
import { authorized } from './contracts.ts'
import {captureFormalPreparation,formalPreparationSeal} from './formal-preparation-seal.ts'
import {normalizeFormalLayout,sameFormalLayout} from './formal-layout.ts'
import type {FormalLayoutDescriptor,FormalLayoutProof} from './formal-layout.ts'
import type { Entry, ExecutionAuthority, ExecutionIdentity, PreparedPattern } from './contracts.ts'

// Interim host-private designation only. The eventual formal author syntax
// and canonical physical plan are separate owners. A regular Canvas export
// cannot supply this designation or obtain a formal output permit.
export type FormalOutputDeclaration=Readonly<{kind:'formal-output';id:string;root:Entry;layout?:FormalLayoutDescriptor}>
export type FormalSavedSource=Readonly<{text:string;saved:boolean}>
export type FormalHostState=Readonly<{
  projectId:string;revision:string;trusted:boolean;permitted:boolean;selectedOutput?:FormalOutputDeclaration;
  read:(file:string)=>FormalSavedSource
}>
export type FormalDiscovery=Readonly<{
  kind:'formal-output';declaration:FormalOutputDeclaration;identity:ExecutionIdentity;
  exportEligible:false
}>
export type PreparedFormalComputation=Readonly<{
  kind:'formal-computation';declaration:FormalOutputDeclaration;identity:ExecutionIdentity;
  execution:PreparedPattern;layoutProof?:FormalLayoutProof;exportEligible:false
}>
export type FormalComputationAuthority=Readonly<{
  kind:'formal-computation-authority';declaration:FormalOutputDeclaration;identity:ExecutionIdentity;execution:ExecutionAuthority;preparationSeal:string
}>
const discoveries=new WeakMap<FormalDiscovery,{declaration:FormalOutputDeclaration;identity:ExecutionIdentity}>()
const preparations=new WeakMap<PreparedFormalComputation,{identity:ExecutionIdentity;declaration:FormalOutputDeclaration;execution:PreparedPattern;seal:string}>()

export function declarationCopy(declaration:FormalOutputDeclaration):FormalOutputDeclaration{
  declaration=captureFormalPreparation(declaration).owned
  if(declaration.kind!=='formal-output'||typeof declaration.id!=='string'||!declaration.id||declaration.id.length>1024||
    !/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(declaration.root.exportName)||!declaration.root.file.endsWith('.ts'))
    throw Error('Invalid formal output designation')
  return Object.freeze({kind:'formal-output',id:declaration.id,root:Object.freeze({...declaration.root}),
    ...(declaration.layout===undefined?{}:{layout:normalizeFormalLayout(declaration.layout)})})
}
export function savedSnapshot(declaration:FormalOutputDeclaration,state:FormalHostState):PatternSnapshot{
  if(!state.trusted||!state.permitted||!state.projectId||!state.revision)throw Error('Formal output authority unavailable')
  const files=collectCanvasSources(declaration.root.file,file=>{
    const source=state.read(file)
    if(!source?.saved||typeof source.text!=='string')throw Error('Formal output requires current saved source')
    return source.text
  })
  return {projectId:state.projectId,revision:state.revision,files,dependencies:[]}
}
export function requireCurrent(declaration:FormalOutputDeclaration,identity:ExecutionIdentity,state:FormalHostState):PatternSnapshot{
  const selected=state.selectedOutput
  if(!selected||selected.kind!=='formal-output'||selected.id!==declaration.id||
    selected.root.file!==declaration.root.file||selected.root.exportName!==declaration.root.exportName||!sameFormalLayout(selected.layout,declaration.layout))
    throw Error('Formal output selection changed')
  const snapshot=savedSnapshot(declaration,state)
  const latest=inspectPatternIdentity(snapshot,declaration.root)
  if(!authorized({...latest,trusted:true},identity))throw Error('Formal output source or authority changed')
  return snapshot
}

// Explicit designations are supplied by the trusted host; merely discovering
// a Part or Canvas is not a declaration. This function never executes a module
// or callback and returns no output permission.
export function discoverFormalOutput(declaration:FormalOutputDeclaration,state:FormalHostState):FormalDiscovery{
  const selected=declarationCopy(declaration),snapshot=savedSnapshot(selected,state)
  if(!selected.layout)inspectFormalOutputRoot(snapshot,selected.root)
  const identity=inspectPatternIdentity(snapshot,selected.root)
  if(selected.layout)inspectFormalLayoutRoot(snapshot,selected.root,selected.layout,identity)
  const result=Object.freeze({kind:'formal-output' as const,declaration:selected,identity,exportEligible:false as const})
  discoveries.set(result,{declaration:selected,identity})
  return result
}

// Compile an internal, deterministic root adapter for this one designated
// Part. The saved author's original bytes and entry remain the formal identity;
// the adapter has a separate execution identity and never becomes author code.
export async function prepareFormalComputation(discovery:FormalDiscovery,current:()=>FormalHostState):Promise<PreparedFormalComputation>{
  const owned=discoveries.get(discovery)
  if(!owned)throw Error('Unproven formal output discovery')
  const {declaration,identity}=owned,snapshot=requireCurrent(declaration,identity,current())
  let root='__nui_formal_computation.ts'
  while(snapshot.files.some(file=>file.path===root))root='_'+root
  // Relative import spelling is a compiler-owned literal. An author file
  // with that synthetic name never replaces the selected saved root.
  const selection=declaration.layout&&inspectFormalLayoutRoot(snapshot,declaration.root,declaration.layout,identity)
  const imports='const formalDesignation='+JSON.stringify(declaration.id)+'\nimport {canvas,definePart} from "@nuinuicad/sdk"\nimport {'+declaration.root.exportName+' as designatedRoot} from '+JSON.stringify('./'+declaration.root.file)+'\n'
  const source=selection?imports+'const SelectedBox=definePart({draw:()=>{const receiver=designatedRoot({});return {drawing:{'+
    [...selection.leaves,...(selection.origin?[selection.origin]:[])].map(leaf=>leaf.slot+':receiver.'+leaf.publicPath.join('.')).join(',')+
    '}}}})\nexport const selected=canvas({draw:()=>SelectedBox({})})\n':
    // Preserve the established whole-drawing preparation for a non-Layout designation.
    'const formalDesignation='+JSON.stringify(declaration.id)+'\nimport {canvas} from "@nuinuicad/sdk"\nimport {'+declaration.root.exportName+' as designatedRoot} from '+JSON.stringify('./'+declaration.root.file)+'\nexport const selected=canvas({draw:()=>designatedRoot({})})\n'
  const executionEntry={file:root,exportName:'selected'}
  const executionSnapshot={...snapshot,files:[...snapshot.files,{path:root,text:source}]}
  const executionIdentity=inspectPatternIdentity(executionSnapshot,executionEntry)
  const execution=await preparePattern(executionSnapshot,executionEntry,{...executionIdentity,trusted:true},{canvasPreview:true,selective:true})
  // Recheck after asynchronous preparation, including changed bytes with
  // accidentally unchanged host revision and dirty dependency state.
  requireCurrent(declaration,identity,current())
  if(!execution.selective||execution.reusable||execution.sourceSites)throw Error('Formal required computation is unproven')
  let layoutProof:FormalLayoutProof|undefined
  if(selection){
    const plan=execution.selective
    // The current bounded projection has no presentation/range/motion lane.
    // Reject before dispatch rather than treat Canvas paint/Layer state as output.
    if(plan.layerPresentation||plan.styleRevision||plan.presentationSites||plan.sourceGroups?.length||
      plan.calls.some(call=>['style','inLayer','layer'].includes(call.operation)))throw Error('Unsupported private formal Layout presentation')
    const roots=plan.calls.filter(call=>call.operation==='part'&&call.id.startsWith(root+':')&&call.definition?.file===declaration.root.file)
    const callSites=new Set(plan.calls.map(call=>call.id))
    if(roots.length!==1||[...selection.leaves,...(selection.origin?[selection.origin]:[])].some(leaf=>!callSites.has(leaf.site)))
      throw Error('Unproven formal Layout executable selection')
    if(selection.receiver){
      const receiver=selection.receiver,call=plan.calls.find(c=>c.id===receiver.site)
      if(!call||call.operation!=='part'||call.definition?.file!==receiver.definition.file||
        call.definition.range.start!==receiver.definition.range.start||call.definition.range.end!==receiver.definition.range.end||
        !plan.slots.includes(receiver.inputSlot)||!callSites.has(receiver.callerPointSite)||receiver.requiredPointUses.some(use=>!callSites.has(use.site)))
        throw Error('Unproven formal Layout parameterized receiver')
    }
    layoutProof={...selection,rootCallSite:roots[0]!.id}
  }
  const captured=captureFormalPreparation({kind:'formal-computation' as const,declaration,identity,execution,...(layoutProof?{layoutProof}:{}),exportEligible:false as const})
  const seal=await formalPreparationSeal(captured.canonical)
  requireCurrent(declaration,identity,current())
  const result=captured.owned
  // The seal is minted from the private compiler-owned preparation. It is
  // never supplied by the serialized execution candidate itself.
  preparations.set(result,{declaration,identity,execution:result.execution,seal})
  return result
}

// Only for the trusted host before dispatch and before accepting a result.
// No current physical plan exists at this stage, so no formal output grant.
export function currentFormalComputation(prepared:PreparedFormalComputation,state:FormalHostState):boolean{
  const owned=preparations.get(prepared)
  if(!owned||prepared.execution!==owned.execution)return false
  try{requireCurrent(owned.declaration,owned.identity,state);return true}catch{return false}
}

// The trusted browser-side isolated session receives this exact identity
// only while the host's saved formal selection is still current. An ordinary
// Canvas authority does not become a formal output grant.
export function formalComputationAuthority(prepared:PreparedFormalComputation,state:FormalHostState):FormalComputationAuthority|undefined{
  const owned=preparations.get(prepared)
  if(!owned||!currentFormalComputation(prepared,state))return
  const {projectId,revision,sourceFingerprint,entry,dependencies}=prepared.execution
  return Object.freeze({kind:'formal-computation-authority',declaration:prepared.declaration,identity:prepared.identity,
    execution:Object.freeze({projectId,revision,sourceFingerprint,entry,dependencies,trusted:true}),preparationSeal:owned.seal})
}

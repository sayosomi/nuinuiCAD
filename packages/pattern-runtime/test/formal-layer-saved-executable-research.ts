// Test-only actual bundle preparation. The saved checked emitter supplies
// all author modules. No arbitrary module resolution is available to them.
import {build} from 'esbuild'
import {posix} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,randomUUID} from 'node:crypto'
import {snapshotWasm} from '../src/artifact.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'
import {currentSavedLayerResearch,type PreparedSavedLayerResearch,type SavedLayerResearchPlan} from './formal-layer-saved-research.ts'

export type SavedLayerExecutable=Readonly<{kind:'saved-layer-research-executable';id:string;plan:SavedLayerResearchPlan;sourceSeal:string;bundle:string;artifactHash:string;seal:string;exportEligible:false}>
export type SavedLayerAuthority=Readonly<{kind:'saved-layer-research-authority';id:string;seal:string}>
const preparations=new WeakMap<SavedLayerExecutable,{prepared:PreparedSavedLayerResearch;issued:boolean;retired:boolean}>()
const root=fileURLToPath(new URL('../../../',import.meta.url))
export async function prepareSavedLayerExecutable(prepared:PreparedSavedLayerResearch,artifact:Uint8Array):Promise<SavedLayerExecutable>{
  if(!currentSavedLayerResearch(prepared))throw Error('Saved Layer research preparation not current')
  const bytes=snapshotWasm(artifact),artifactHash=createHash('sha256').update(bytes).digest('hex'),id=randomUUID()
  const {plan,seal:sourceSeal}=prepared,modules=new Map(plan.modules.map(row=>[row.path,row.text])),sdk=new Map(plan.sdkModules.map(row=>[row.path,row.text]))
  const resolve=(from:string,to:string)=>{
    const path=posix.normalize(posix.join(posix.dirname(from),to))
    if(!to.startsWith('./')&&!to.startsWith('../')||path.startsWith('../')||path.startsWith('/'))throw Error('Unapproved research module')
    return path
  }
  const contents=`
  import {demand,demandPathSha256,initializeGeometryWasm,beginSourceEvaluation,endSourceEvaluation,disposeNativePathReferences,runCanvas,canvasGeometry} from '@nuinuicad/sdk/development'
  import {reconcileSelectedLayer} from './packages/pattern-runtime/test/formal-layer-selected-research.ts'
  self.addEventListener('message',async event=>{
   const port=event.ports[0];if(!port)return
   const post=port.postMessage.bind(port),close=port.close.bind(port)
   const id=${JSON.stringify(id)},identity=${JSON.stringify(JSON.stringify(plan.executionIdentity))},sourceSeal=${JSON.stringify(sourceSeal)},artifactHash=${JSON.stringify(artifactHash)}
   try{
    const {wasm,exportName,publication,requestId}=event.data
    if(self.origin!=='null'||exportName!=='selected'||publication!==id||requestId!==id||demandPathSha256(new Uint8Array(wasm))!==artifactHash)throw Error('Invalid saved Layer request')
    initializeGeometryWasm(await WebAssembly.compile(wasm))
    beginSourceEvaluation(true);demand.begin(true,undefined,undefined,'selection')
    const author=await import('nui:entry'),root=runCanvas(author[exportName])
    const metadata=demand.researchLayerIntents(root,id,identity)
    const decision=reconcileSelectedLayer(${JSON.stringify(plan.witness)},metadata,${JSON.stringify(plan.selector??{kind:'default'})},${JSON.stringify(plan.rootSite)},id,identity)
    const result=demand.researchSelectedLayerProjection(root,metadata,decision,id,identity)
    const geometry=canvasGeometry(result.value,decision.path)
    disposeNativePathReferences()
    const proof={sourceSeal,artifactHash,metadata,evidence:result.evidence,geometry}
    if(JSON.stringify(proof).length>2*1024*1024)throw Error('Saved Layer research proof exceeds bound')
    post({status:'saved-layer-research',requestId,proof})
   }catch(error){post({status:'error',requestId:event.data.requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)})}
   finally{try{disposeNativePathReferences()}finally{demand.end();endSourceEvaluation();close()}}
  },{once:true})
  `
  const built=await build({stdin:{contents,resolveDir:root,loader:'ts'},bundle:true,write:false,metafile:true,platform:'browser',format:'iife',target:'es2022',plugins:[{
    name:'checked-saved-layer-research',setup(b){
      b.onResolve({filter:/.*/},args=>{
        if(args.namespace==='author'||args.namespace==='sdk'){
          try{
            if(args.namespace==='author'&&args.path==='@nuinuicad/sdk')return {path:'index.ts',namespace:'sdk'}
            if(args.namespace==='author'&&args.path==='nui:source-trace')return {path:'development.ts',namespace:'sdk'}
            const path=resolve(args.importer,args.path),files=args.namespace==='sdk'?sdk:modules
            if(!files.has(path))throw Error('Missing checked saved Layer module')
            return {path,namespace:args.namespace}
          }catch(error){return {errors:[{text:String(error instanceof Error?error.message:error)}]}}
        }
        if(args.path==='nui:entry')return {path:plan.executionIdentity.entry.file,namespace:'author'}
        if(args.path==='@nuinuicad/sdk/development')return {path:'development.ts',namespace:'sdk'}
      })
      b.onLoad({filter:/.*/,namespace:'author'},args=>({contents:modules.get(args.path)!,loader:'ts'}))
      b.onLoad({filter:/.*/,namespace:'sdk'},args=>({contents:sdk.get(args.path)!,loader:'ts'}))
    }
  }]})
  const trusted=new Set(['<stdin>','packages/pattern-runtime/test/formal-layer-selected-research.ts','packages/nui-language/src/model/occurrenceLayer.ts','packages/nui-language/src/model/effectiveOccurrenceLayer.ts','packages/nui-language/src/model/presentationContributionOrder.ts'])
  if(!Object.keys(built.metafile.inputs).every(path=>trusted.has(path)||path.startsWith('author:')&&modules.has(path.slice(7))||path.startsWith('sdk:')&&sdk.has(path.slice(4))))throw Error('Unproved selected Layer executable module')
  const bundle=built.outputFiles[0]!.text
  if(!bundle||Buffer.byteLength(bundle)>8*1024*1024||!currentSavedLayerResearch(prepared))throw Error('Saved Layer research bundle or current selection unavailable')
  const captured=captureFormalPreparation({kind:'saved-layer-research-executable' as const,id,plan,sourceSeal,bundle,artifactHash,exportEligible:false as const})
  const seal=await formalPreparationSeal(captured.canonical)
  if(!currentSavedLayerResearch(prepared))throw Error('Saved Layer research selection changed')
  const executable=Object.freeze({...captured.owned,seal})
  preparations.set(executable,{prepared,issued:false,retired:false})
  return executable
}
// One trusted issuance; all later authority reads retire permanently on
// observed loss of the exact current saved declaration/graph.
export function beginSavedLayerExecutable(executable:SavedLayerExecutable){
  const owned=preparations.get(executable)
  if(!owned||owned.issued||owned.retired||!currentSavedLayerResearch(owned.prepared))return
  owned.issued=true
  return {
    current():SavedLayerAuthority|undefined{
      if(owned.retired)return
      if(!currentSavedLayerResearch(owned.prepared)){owned.retired=true;return}
      return Object.freeze({kind:'saved-layer-research-authority' as const,id:executable.id,seal:executable.seal})
    },
    retire(){owned.retired=true}
  }
}

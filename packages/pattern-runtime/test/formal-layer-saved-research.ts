// Isolated saved Layer research preparation. No compiler/SDK author entry,
// browser result admission, physical input lease, or export authority.
import ts from 'typescript'
import {declarationCopy,savedSnapshot,requireCurrent,type FormalHostState,type FormalOutputDeclaration} from '../src/formal-output.ts'
import {inspectPatternIdentity} from '../src/compiler.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'
import {inspectFormalLayerMembership,type FormalStaticLayerSelector} from '../src/formal-source.ts'
import {proveDemand} from '../src/demand-proof.ts'
import {numericLiteral} from '../src/numeric-metadata-syntax.ts'
import {AUTHOR,type ArgumentSite,type CallSite,type LayerHandleProof} from '../src/source-sites.ts'
import {resolveOccurrenceLayers,selectOccurrenceLayerBodies} from '@nuinuicad/nui-language/occurrence-layer'
import type {ExecutionIdentity,SelectivePlan} from '../src/contracts.ts'

export type SavedLayerResearchState=FormalHostState&Readonly<{selector?:FormalStaticLayerSelector}>
type Selection=Readonly<{path:readonly string[];publicPath:readonly string[];site:string;points:readonly Readonly<{role:'start'|'end';site:string;slot:string;x:number;y:number}>[]}>
type Witness=ReturnType<typeof inspectFormalLayerMembership>
export type SavedLayerResearchPlan=Readonly<{
  kind:'saved-layer-research';declaration:FormalOutputDeclaration;selector:FormalStaticLayerSelector|undefined
  identity:ExecutionIdentity;executionIdentity:ExecutionIdentity;rootSite:string;witness:Witness;selection:Selection
  plan:SelectivePlan;modules:readonly Readonly<{path:string;text:string}>[];sdkModules:readonly Readonly<{path:string;text:string}>[];exportEligible:false
}>
export type PreparedSavedLayerResearch=Readonly<{plan:SavedLayerResearchPlan;seal:string}>
const preparations=new WeakMap<PreparedSavedLayerResearch,()=>SavedLayerResearchState>()
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((k,i)=>k===b[i])
const contains=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((k,i)=>k===b[i])
const required:(condition:unknown,reason:string)=>asserts condition=(condition,reason)=>{if(!condition)throw Error('Unproved saved Layer research: '+reason)}
function selectorCopy(value:FormalStaticLayerSelector|undefined){
  if(value===undefined)return
  const owned=captureFormalPreparation(value).owned
  required(owned&&typeof owned==='object'&&(owned.kind==='default'&&Object.keys(owned).length===1||
    owned.kind==='refs'&&Object.keys(owned).length===2&&Array.isArray(owned.path)&&owned.path.length>0&&owned.path.every(k=>/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(k)&&!['__proto__','prototype','constructor'].includes(k))),'selector')
  return owned
}
function sameSelector(a:FormalStaticLayerSelector|undefined,b:FormalStaticLayerSelector|undefined){
  return captureFormalPreparation(selectorCopy(a)).canonical===captureFormalPreparation(selectorCopy(b)).canonical
}
function currentSnapshot(declaration:FormalOutputDeclaration,identity:ExecutionIdentity,selector:FormalStaticLayerSelector|undefined,current:()=>SavedLayerResearchState){
  const state=current()
  required(sameSelector(state.selector,selector),'selector changed')
  return requireCurrent(declaration,identity,state)
}

// Only checked original declarations/occurrences, never native geometry or
// guessed names. The actual same-generation proof must independently select
// the corresponding registered cell before any target execution.
function selected(witness:Witness,program:ts.Program):Selection{
  required(!witness.origin,'zero origin only')
  const owner=witness.definition,instancePath=['selected-owner']
  const builtin='source-layer:builtin:default'
  const handle=(h:LayerHandleProof)=>'builtin' in h?builtin:h.site
  const calls=new Map(witness.sourceSites.calls.map(call=>[call.id,call]))
  const own=(call:CallSite|undefined)=>!!call&&call.file===owner.file&&call.call.start>=witness.ownerRange.start&&call.call.end<=witness.ownerRange.end
  const definitions=witness.declarations.map(row=>({layerIdentity:row.id,layerName:row.layerDeclaration!.name,ownerInstancePath:instancePath}))
  const memberships=resolveOccurrenceLayers(witness.drawingLeaves.map(row=>({id:row.site,instancePath,applications:witness.applications.filter(app=>contains(app.path,row.drawingPath)).map(app=>({
    site:app.site,layer:handle(app.handle),instancePath,order:calls.get(app.site)!.call.end
  }))})),definitions)
  required(memberships,'canonical effective Layer')
  const sites=selectOccurrenceLayerBodies(memberships,[{kind:'identity',value:handle(witness.selectedHandle)}])
  required(sites.length===1,'single selected geometry')
  const leaf=witness.leaves.find(row=>row.site===sites[0]),body=witness.drawingLeaves.find(row=>row.site===sites[0])
  required(leaf&&body&&leaf.drawingPath&&same(leaf.drawingPath,body.drawingPath)&&body.application&&
    witness.drawingLeaves.filter(row=>contains(body.application!.path,row.drawingPath)).length===1,'selected public body or complete one-leaf record')
  const segment=calls.get(leaf.site)
  required(own(segment)&&segment?.operation==='segment'&&segment.arguments.length===2&&segment.arguments.every(arg=>arg.kind==='reference'&&arg.referenceKind==='point'&&arg.definition),'direct selected segment')
  const startRole=segment.arguments.find(row=>row.role==='start'),endRole=segment.arguments.find(row=>row.role==='end')
  required(startRole&&endRole&&!startRole.key&&!endRole.key&&!startRole.shorthand&&!endRole.shorthand&&startRole.value.start<endRole.value.start,'ordered positional Segment roles')
  const file=program.getSourceFile(AUTHOR+owner.file)
  required(file,'checked source file')
  // Reuse the original checked Program and canonical numeric literal owner.
  // A checked reference is still insufficient for a literal coordinate.
  function literal(arg:ArgumentSite){
    required(arg.kind==='literal'&&!arg.numericMetadata,'direct Point literal')
    let result:ReturnType<typeof numericLiteral>
    function visit(node:ts.Node){
      if(node.getStart(file)>arg.value.start||node.end<arg.value.end)return
      if(ts.isExpression(node)&&node.getStart(file)===arg.value.start&&node.end===arg.value.end)result=numericLiteral(node)
      else ts.forEachChild(node,visit)
    }
    visit(file!)
    required(result,'finite authored Point literal')
    return result.value
  }
  const points=(['start','end'] as const).map(role=>{
    const arg=segment.arguments.find(row=>row.role===role),def=arg?.definition
    required(def,'Point role')
    const binding=witness.sourceSites.bindings?.find(row=>row.file===def.file&&row.name.start===def.range.start&&row.name.end===def.range.end)
    required(binding?.computed&&'site' in binding.computed&&binding.computed.kind==='point','direct Point binding')
    const point=calls.get(binding.computed.site)
    required(point&&own(point)&&point.operation==='point'&&point.arguments.length===2&&binding.initializer.start===point.call.start&&binding.initializer.end===point.call.end&&point.call.end<segment.call.start,'prior direct Point')
    const x=point.arguments.find(a=>a.role==='x'),y=point.arguments.find(a=>a.role==='y')
    required(x&&y&&!x.key&&!y.key&&!x.shorthand&&!y.shorthand,'positional Point coordinates')
    return {role,site:point.id,slot:point.id+'-'+point.call.end,x:literal(x),y:literal(y)}
  })
  required(new Set(points.map(row=>row.site)).size===2,'distinct Point producers')
  return {path:leaf.drawingPath,publicPath:leaf.publicPath,site:leaf.site,points}
}

export async function prepareSavedLayerResearch(declaration:FormalOutputDeclaration,current:()=>SavedLayerResearchState,sdk:ReadonlyMap<string,string>):Promise<PreparedSavedLayerResearch>{
  const selectedDeclaration=declarationCopy(declaration),state=current(),selector=selectorCopy(state.selector)
  required(selectedDeclaration.layout&&!selectedDeclaration.layout.origin,'private zero-origin Layout')
  const snapshot=savedSnapshot(selectedDeclaration,state)
  const identity=inspectPatternIdentity(snapshot,selectedDeclaration.root)
  currentSnapshot(selectedDeclaration,identity,selector,current)
  // Narrow single saved author source only. No imported executable owner or
  // hidden Part census is assumed; later work can admit checked dependencies.
  required(snapshot.files.length===1,'single saved authored file')
  const sources=new Map(snapshot.files.map(row=>[row.path,row.text]))
  const witness=inspectFormalLayerMembership(sources,sdk,selectedDeclaration.root,selectedDeclaration.layout,identity,selector)
  required(selector!==undefined||witness.declarations.length===0,'complete named Layer absence')
  let root='__nui_formal_layer_research.ts'
  while(sources.has(root))root='_'+root
  const text='import {canvas} from "@nuinuicad/sdk"\nimport {'+selectedDeclaration.root.exportName+' as designatedRoot} from '+JSON.stringify('./'+selectedDeclaration.root.file)+'\nexport const selected=canvas({draw:()=>designatedRoot({})})\n'
  sources.set(root,text)
  const entry={file:root,exportName:'selected'},adapted={...snapshot,files:[...snapshot.files,{path:root,text}]}
  const executionIdentity=inspectPatternIdentity(adapted,entry)
  const proof=proveDemand(executionIdentity,sources,sdk,true,undefined,undefined,witness.definition)
  const rootCalls=proof.sites.calls.filter(call=>call.file===root&&call.operation==='part'&&call.definition?.file===witness.definition.file&&call.definition.range.start===witness.definition.range.start&&call.definition.range.end===witness.definition.range.end)
  required(rootCalls.length===1&&!proof.groupProofs.length&&!proof.motion&&!proof.sequentialMembers.length&&
    proof.sites.calls.every(call=>['canvas','definePart','part','point','segment','layer','inLayer'].includes(call.operation))&&
    proof.sites.calls.filter(call=>call.operation==='part').length===1,'bounded direct Part operations')
  const selection=selected(witness,proof.program)
  const plan:SelectivePlan={identity:executionIdentity,slots:proof.slots,calls:proof.sites.calls.map(({id,operation,definition})=>({id,operation,...(definition?{definition}:{})}))}
  const captured=captureFormalPreparation({kind:'saved-layer-research' as const,declaration:selectedDeclaration,selector,identity,executionIdentity,rootSite:rootCalls[0]!.id,witness,selection,plan,
    modules:[...proof.files].map(([path,text])=>({path,text})),sdkModules:[...sdk].map(([path,text])=>({path,text})),exportEligible:false as const})
  const seal=await formalPreparationSeal(captured.canonical)
  currentSnapshot(selectedDeclaration,identity,selector,current)
  const result=Object.freeze({plan:captured.owned,seal})
  preparations.set(result,current)
  return result
}
export function currentSavedLayerResearch(prepared:PreparedSavedLayerResearch):boolean{
  const current=preparations.get(prepared)
  if(!current)return false
  try{currentSnapshot(prepared.plan.declaration,prepared.plan.identity,prepared.plan.selector,current);return true}catch{return false}
}

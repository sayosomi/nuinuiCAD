import {validColdProbe} from './demand-receipt.ts'
import {decodeColdProbeReceipt} from '@nuinuicad/sdk/development'
import {coldComputedTopology,type ColdComputedTopology} from './cold-computed-topology.ts'
import {consumedStation} from './station-drag.ts'
import {consumedPolar} from './polar-motion-evidence.ts'
import {privateComputedCandidates} from './computed-reveal.ts'
import { proveDemand } from './demand-proof.ts'
import {inspectSequentialSourceMember,discoverNamedSourceMembers} from './sequential-source-query.ts'
export {sequentialMemberAt} from './sequential-record.ts'
export type {SequentialMemberDiscovery,SequentialMemberQuery} from './sequential-record.ts'
import {plainPartRangeScope} from './demand-part-ranges.ts'
import { inspectFormalPartRoot, inspectFormalLayoutSelection } from './formal-source.ts'
import type { FormalLayoutDescriptor } from './formal-layout.ts'
import {sealStyleRevision} from './style-revision.ts'
import { demandTransformRoles,demandTransformOptions } from './demand-operands.ts'
import { isDeepStrictEqual } from 'node:util'
import {createHash,randomUUID} from 'node:crypto'
import { stationGeometryKey } from '@nuinuicad/sdk/development'
import { completeFixedConstructionUses } from './fixed-construction-invocation.ts'
import { completeOffsetRosters } from './offset-invocation.ts'
import { directConstructionBindingValidator } from './split-invocation.ts'
import { completeScalarRosters } from './scalar-invocation.ts'
import { isTransform, validSourceProjection, isEndpointOperation, sourceProducesPath, sourceProducesScalar, scalarOperandAcceptsProducer, privateDemandSourceOperation, privateDemandCartesianMotionGraph } from './source-operation.ts'
import { build } from 'esbuild'
import type { Plugin } from 'esbuild'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import ts from 'typescript'
import { authorized } from './contracts.ts'
import {inspectNumericSourceGraph,type NumericSourceScope} from './numeric-source.ts'
export {indexNumericSource,selectNumericSource,finiteSourceGraphCurrent,advanceFiniteSourceReceipt,advanceNumericSourceReceipt,observedNumericLiteralRevision,numericSourceNeedsReceipt,numericSourceImportsSdk} from './numeric-source.ts'
export type {NumericSourceSyntaxIndex,NumericSourceScope,NumericSourceReceipt,NumericSourceSelection} from './numeric-source.ts'
export type {NumericMetadata,NumericLiteral,NumericOptionName} from './numeric-metadata-syntax.ts'
import { literalRecordMemberKind } from './source-record-shape.ts'
import {publicNamedMember} from './public-named-source.ts'
import { analyzeSourceSites, analyzeCanvasSourceSites, numericWrapperProofFor,numericWrapperGraphCurrent, discoverCanvasEntries, programInputsCurrent, instrumentSourceSites, incompleteArgument, argumentEditCandidate, planArgumentEdit, planIncompleteEdit, referencePickArgument, scopedReferenceExpressions, prepareScopedReferenceExpressions, freshReferenceDraft, existingReferenceDraft, planFreshReferenceEdit } from './source-sites.ts'
import type { SourceSites, Span, ArgumentEdit, ReferenceExpression, FreshReferenceDraft, ExistingDraftChange, CanvasSourceDiscovery } from './source-sites.ts'
import type { SourceOutput, SourceUse, SourceInspection } from '@nuinuicad/sdk/development'
import { endpointReferenceReady, applicableReferenceBindings, referenceDraftHole, sameReferenceOccurrence, referenceKind, privateReferenceCandidateKind, privatePairCenterBinding } from './reference-pick.ts'
export {verifyReferenceProposal,verifyFreshReferenceProposal,verifyExistingReferenceProposal,verifySelectiveReferenceProposal,verifyPrivateReferenceTransportProposal} from './reference-pick.ts'
import { proveReusableParts, proveReusableCanvasParts, applyReuseEdits } from './reuse-proof.ts'
import type { BezierSelection } from './bezier-drag.ts'
import { stepOf, certifiedBezierTargets, certifiedDragTargets, selectedDragTarget, producerKey, instrumentDragTarget, cartesianDragLiterals, privatePolarDragLiteral, privateBetweenDragLiteral } from './drag-target.ts'
export type { CurveSideStepValues, StationDragValues, PolarDragValues, PolarEvidence, BezierDragValues, BezierEvidence, BezierHandle } from '@nuinuicad/sdk/development'
export type { CertifiedCurveSideStepTarget, CertifiedTangentDragTarget, CertifiedStationDragTarget, CertifiedDragTarget, CertifiedPolarDragTarget, CertifiedBezierDragTarget, DragLiteral, DragValues } from './drag-target.ts'
export {authoredNumericSourceRanges,selectedAuthoredNumericSourceRange} from './expression-step.ts'
export {planNumericDragEdits,verifyNumericDragProposal,selectedExpressionStep,selectedNumericDragLiteral,selectedPolarDragLiteral,selectedBezierDragLiteral,selectedStationDragLiteral,selectedCurveSideStepLiteral,selectedTangentDragLiteral,selectedNumericDragArgument} from './drag-target.ts'
import type { Entry, ExecutionAuthority, ExecutionIdentity, PreparedPattern, SelectiveMotionRequest, SelectiveMotionPlan, SelectivePlan } from './contracts.ts'
import { dependencyFingerprint, sourcePath, sourceFingerprint } from './dependencies.ts'
import type { DependencySnapshot, SourceFile } from './dependencies.ts'
export { selectedArgument } from './source-sites.ts'
export type { SourceSites, CallSite, ArgumentSite, ArgumentEdit, Span, FreshReferenceDraft, FreshReferenceEdit, ReferenceExpression, ExistingDraftChange } from './source-sites.ts'
export { inspectInstalledDependency } from './dependencies.ts'
export type { SourceFile, DependencySnapshot } from './dependencies.ts'
export type { Entry, ExecutionAuthority, PreparedPattern } from './contracts.ts'

export type PatternSnapshot = Readonly<{ projectId: string; revision: string; files: readonly SourceFile[]; dependencies: readonly DependencySnapshot[] }>

const SDK_FILES = ['binding.ts', 'geometry.ts', 'index.ts', 'development.ts', 'part-reuse.ts', 'demand.ts', 'demand-wire.ts', 'demand-path-data.ts', 'named-target.ts']
declare const __NUI_PACKAGED_SDK__: Readonly<Record<string,string>> | undefined
const readSdk=()=>new Map(SDK_FILES.map(file => [file, typeof __NUI_PACKAGED_SDK__!=='undefined'
  ? __NUI_PACKAGED_SDK__![file]! : readFileSync(new URL('../../sdk/src/' + file, import.meta.url), 'utf8')]))
const MAX_INPUT = 4 * 1024 * 1024
const MAX_BUNDLE = 8 * 1024 * 1024
const WORKER_BOOTSTRAP = `
import { demand, encodeDemandReceipt, needsDemandPathData, demandPathDataDigest, initializeGeometryWasm, sweepNativePathReferences, disposeNativePathReferences, runReusableEvaluation, runNumericDragEvaluation, serializeTransientGeometry, beginSourceEvaluation, endSourceEvaluation, serializeSourceResult, traceSourceCall, runCanvas, canvasGeometry, canvasGroupCapture, canvasPairOccurrence, captureLayerPublication, sourceBindingLeaves } from '@nuinuicad/sdk/development';
__NUI_MOTION_IMPORT__
self.addEventListener('message', async (event) => {
  const port = event.ports[0];
  if (!port) return;
  const post = port.postMessage.bind(port);
  const close = port.close.bind(port);
  const stringify = JSON.stringify.bind(JSON);
  const selective = __NUI_SELECTIVE__;
  const motion = __NUI_SELECTIVE_MOTION__;
  const selectivePresentation = __NUI_SELECTIVE_PRESENTATION__;
  const selectivePartRanges = __NUI_SELECTIVE_PART_RANGES__;
  const observeSource = __NUI_SELECTIVE_OBSERVE_SOURCE__;
  const persistent = __NUI_REUSABLE__;
  const recording = __NUI_SOURCE_RECORDING__;
  const canvasPreview = __NUI_CANVAS_PREVIEW__;
  const dragTarget = __NUI_DRAG_TARGET__;
  const computedBindings = __NUI_COMPUTED_BINDINGS__;
  const { wasm, exportName } = event.data;
  let entry;
  let running = false;
  const evaluate = async ({input,maxResultChars,requestId,publication}) => {
    if (running) return;
    running = true;
    const motionStartedAt=motion?Date.now():0;
    try {
      if (motion) {
        if (!publication || !input || Object.keys(input).length !== 1 || !Object.hasOwn(input,'values') || !Array.isArray(input.values) || input.values.length!==motion.operands.length ||
          input.values.some(value=>!(value==='-0'||typeof value==='number'&&Number.isFinite(value)&&!Object.is(value,-0))))
          throw new Error('Invalid selective motion frame');
        beginSourceEvaluation(true,[],true);
        demand.begin(true,{site:motion.site,operands:motion.operands.map((operand,i)=>({role:operand.role,original:operand.original==='-0'?-0:operand.original,value:input.values[i]==='-0'?-0:input.values[i]}))});
        entry = createSelectiveAuthor()[exportName];
      }
      sweepNativePathReferences();
      const evaluation = motion ? {value:runCanvas(entry)} : dragTarget ? runNumericDragEvaluation(dragTarget,input,()=>runCanvas(entry)) : persistent ? runReusableEvaluation(() => entry(input))
        : {value:canvasPreview ? runCanvas(entry) : recording ? traceSourceCall('selected-entry',entry,[input]) : entry(input)};
      // Preserve ordinary JS entry completion in both paths, including
      // promise/thenable assimilation after non-data proof fallback.
      const value = selective ? demand.project(evaluation.value) : await evaluation.value;
      const geometry = [];
      const capture = (recording || selectivePresentation) && canvasPreview && !dragTarget && publication ? canvasGroupCapture() : undefined;
      let geometryChars = 0;
      const collect = canvasPreview || dragTarget ? (object,path) => {
        capture?.observe(object,path);
        if(canvasPreview && (recording || selectivePresentation))captureLayerPublication(object,path);
        const item = canvasGeometry(object,path);
        if(!item)return;
        const occurrence = canvasPreview ? canvasPairOccurrence(object,stringify) : undefined;
        if(occurrence!==undefined){
          item.path = [...path];
          item.pairOccurrence = occurrence;
        }
        geometryChars += stringify(item).length;
        if(geometry.length>=10000||geometryChars>maxResultChars)throw new Error('Canvas geometry exceeds result limit');
        geometry.push(item);
        return item.kind;
      } : undefined;
      const serialized = dragTarget ? {json:serializeTransientGeometry(value,stringify,collect,dragTarget.outputPath,evaluation.targetObject,("expressionRole" in dragTarget||"geometryKey" in dragTarget||dragTarget.operation==="polar"||dragTarget.operation==="bezier"))} : recording || canvasPreview ? serializeSourceResult(value,stringify,collect,observeSource?(value,visit)=>{if(!demand.resolvedBindingLeaves(value,visit))sourceBindingLeaves(value,visit)}:canvasPreview&&!selective?sourceBindingLeaves:undefined,(recording&&canvasPreview||selectivePresentation||selectivePartRanges)?publication:undefined,canvasPreview,computedBindings.length?{candidates:computedBindings,geometry:canvasGeometry,...(selective&&publication?{publication}:{})}:undefined,observeSource) : {json:stringify(value)};
      if (serialized.returned && capture) {
        try {
          const groups = capture.finish(geometry,serialized.returned,stringify);
          if (groups) serialized.returned.groups = groups;
        } catch { /* Keep the structural receipt alone. */ }
      }
      if ((selectivePresentation||selectivePartRanges) && !serialized.returned)throw new Error('Missing selective presentation packet');
      if (selective && serialized.outputs.length !== geometry.length)
        throw new Error('Missing selective Canvas geometry projection');
      if(observeSource&&(!serialized.observedBindings||!serialized.inspections||!serialized.bindingInspections))throw new Error('Missing private Source observation');
      const json = serialized.json;
      if (typeof json !== 'string' || json.length > maxResultChars) throw new Error('Result is not bounded JSON data');
      if (motion || !persistent || evaluation.fallback) disposeNativePathReferences();
      let demandResult=selective?demand.receipt(publication,__NUI_DEMAND_ID__,serialized.outputs,serialized.uses,serialized.pairPaths,(selectivePresentation||selectivePartRanges)?serialized.returned:undefined,observeSource?{bindings:serialized.observedBindings,inspections:serialized.inspections,bindingInspections:serialized.bindingInspections}:undefined,selectivePartRanges):undefined;
      if(demandResult?.sourceObservation&&needsDemandPathData(demandResult,geometry))demandResult={...demandResult,sourceObservation:{...demandResult.sourceObservation,pathDataDigest:demandPathDataDigest(demandResult,geometry)}};
      const demandWire=demandResult?encodeDemandReceipt(demandResult):undefined;
      post({status:'success',requestId,json,demandWire,...(motion?{motionWorkerTiming:{startedAt:motionStartedAt,completedAt:Date.now()}}:{}),bezierEvidence:evaluation.bezier,consumed:evaluation.consumed,stepOperands:evaluation.stepOperands,polarEvidence:evaluation.polar,returnedParts:selective?undefined:serialized.returned,trace:evaluation.trace,reuseFallback:evaluation.fallback,pairPaths:recording?serialized.pairPaths:undefined,sourceOutputs:recording?serialized.outputs:undefined,sourceUses:canvasPreview&&!selective?serialized.uses:undefined,sourceInspections:canvasPreview&&!selective?serialized.inspections:undefined,bindingInspections:canvasPreview&&!selective?serialized.bindingInspections:undefined,computedBindings:canvasPreview&&(!selective||observeSource&&!motion)?serialized.computedBindings:undefined,offsetWarnings:canvasPreview?serialized.offsetWarnings:undefined,offsetInvocations:canvasPreview&&!selective?serialized.offsetInvocations:undefined,betweenInvocations:canvasPreview&&!selective?serialized.betweenInvocations:undefined,endpointInvocations:canvasPreview&&!selective?serialized.endpointInvocations:undefined,spreadAngleInvocations:canvasPreview&&!selective?serialized.spreadAngleInvocations:undefined,polarLineInvocations:canvasPreview&&!selective?serialized.polarLineInvocations:undefined,canvasGeometry:canvasPreview||dragTarget?geometry:undefined});
      if (!persistent || evaluation.fallback) close();
    } catch(error) {
      try { disposeNativePathReferences(); } catch {}
      post({status:'error',requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)});
      close();
    } finally { if(selective)demand.end();if(recording||canvasPreview)endSourceEvaluation(); if(motion)entry=undefined; running=false; }
  };
  try {
    if (self.origin !== 'null') throw new Error('Isolated Worker requires an opaque origin');
    initializeGeometryWasm(await WebAssembly.compile(wasm));
    if (!motion) {
      if(recording||canvasPreview)beginSourceEvaluation(canvasPreview,computedBindings.flatMap(c=>'site' in c?[c.site]:[]));
      if(selective)demand.begin(observeSource);
      __NUI_ENTRY_INITIALIZE__
    }
    if (persistent) port.onmessage = message => evaluate(message.data);
    await evaluate(event.data);
  } catch(error) {
    try { disposeNativePathReferences(); } catch {}
    if(selective)demand.end();if(recording||canvasPreview)endSourceEvaluation();
    post({status:'error',requestId:event.data.requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)});
    close();
  }
}, { once: true });
`

// An isolated, one-request terminal. No drawing projection, output
// serialization, reusable Worker session or ordinary reply envelope.
function coldProbeBootstrap(request:{id:string;wasmHash:string;target:ColdComputedTopology},identity:ExecutionIdentity){
  return `
import { demand, encodeColdProbeReceipt, demandPathSha256, initializeGeometryWasm, disposeNativePathReferences, beginSourceEvaluation, endSourceEvaluation, captureColdComputedPoint, runCanvas, canvasGeometry } from '@nuinuicad/sdk/development';
self.addEventListener('message', async event=>{
  const port=event.ports[0];if(!port)return;
  const post=port.postMessage.bind(port),close=port.close.bind(port);
  const expected=${JSON.stringify(request)};
  try{
    const {wasm,exportName,publication,requestId}=event.data;
    if(self.origin!=='null'||exportName!==${JSON.stringify(identity.entry.exportName)}||publication!==expected.id||requestId!==expected.id||demandPathSha256(new Uint8Array(wasm))!==expected.wasmHash)throw Error('Invalid cold probe request');
    initializeGeometryWasm(await WebAssembly.compile(wasm));
    beginSourceEvaluation(true,[expected.target.site]);
    demand.begin(true,undefined,expected.target);
    const author=await import('nui:entry');
    const root=runCanvas(author[exportName]);
    const point=demand.readColdTarget(root);
    const captured=captureColdComputedPoint(point,{binding:expected.target.binding,site:expected.target.site,kind:'point'},canvasGeometry);
    disposeNativePathReferences();
    const receipt=demand.coldReceipt(expected.id,${JSON.stringify(JSON.stringify(identity))},captured);
    post({status:'cold-probe',requestId,coldProbeWire:encodeColdProbeReceipt(receipt)});
  }catch(error){try{disposeNativePathReferences()}catch{};post({status:'error',requestId:event.data.requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)});}
  finally{demand.end();endSourceEvaluation();close()}
},{once:true});`
}

function fileMap(files: readonly SourceFile[]) {
  const result = new Map<string, string>()
  for (const f of files) {
    const key = sourcePath(f.path)
    if (result.has(key)) throw new Error('Duplicate source snapshot path: ' + key)
    if (typeof f.text !== 'string') throw new Error('Module snapshot must be source text')
    result.set(key, f.text)
  }
  return result
}
function resolveRelative(importer: string, specifier: string): string {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) throw new Error('Unsupported module specifier: ' + specifier)
  return sourcePath(posix.normalize(posix.join(posix.dirname(importer), specifier)))
}

function loader(path: string): 'ts' | 'js' {
  if (path.endsWith('.ts') || path.endsWith('.mts')) return 'ts'
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'js'
  throw new Error('Unsupported module file: ' + path)
}

// This development subset accepts literal ES module imports. An unresolved
// computed import would escape static dependency verification, so reject it
// before bundling. The TypeScript parser is used, not source text matching.
function checkSource(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true,
    loader(path) === 'ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS)
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && (node.arguments.length !== 1 || !ts.isStringLiteral(node.arguments[0]!))) {
      throw new Error('Computed imports are not supported in the isolated Worker')
    }
    // The internal trace module is compiler-injected only. Never grant
    // authored code access to the development API through this path.
    if (ts.isStringLiteralLike(node) && node.text === 'nui:source-trace'
      && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)
        || ts.isCallExpression(node.parent) && node.parent.expression.kind === ts.SyntaxKind.ImportKeyword)) {
      throw new Error('Unapproved import: nui:source-trace')
    }
    if (ts.isImportEqualsDeclaration(node) || ts.isExportAssignment(node) && node.isExportEquals) {
      throw new Error('CommonJS author modules are not supported')
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
}

// The host provides all project and dependency snapshots. esbuild performs
// the actual TS/ESM transformation. Its resolver cannot fall through to the
// ambient filesystem, runtime Node modules or unapproved packages.
function identityFor(snapshot: PatternSnapshot, entry: Entry, sources: Map<string, string>): ExecutionIdentity {
  return Object.freeze({
    projectId: snapshot.projectId, revision: snapshot.revision, sourceFingerprint:sourceFingerprint(sources), entry: Object.freeze({ ...entry }),
    dependencies: Object.freeze(snapshot.dependencies.map(d => Object.freeze({
      name: d.name, version: d.version, fingerprint: d.fingerprint,
    }))),
  })
}

export function inspectNumericSource(snapshot:PatternSnapshot,file:string,graphGeneration:number){
  const sources=fileMap(snapshot.files),scope:NumericSourceScope={projectId:snapshot.projectId,file,revision:snapshot.revision,graphGeneration}
  // Source classification does not require an exported Canvas.
  const identity=identityFor(snapshot,{file,exportName:''},sources)
  if(snapshot.dependencies.length||sources.size>512||[...sources.values()].reduce((bytes,text)=>bytes+Buffer.byteLength(text),0)>MAX_INPUT)return
  return inspectNumericSourceGraph(identity,sources,readSdk(),scope)
}

export function inspectPatternIdentity(snapshot: PatternSnapshot, entry: Entry): ExecutionIdentity {
  return identityFor(snapshot, entry, fileMap(snapshot.files))
}

// Collect only the selected module and its literal local dependency graph.
// The host supplies the confined reader (including current editor buffers).
// Unknown package names are not installation or execution requests.
export function collectCanvasSources(entry:string,read:(file:string)=>string):readonly SourceFile[] {
  const seen=new Map<string,string>()
  let bytes=0
  function visit(path:string){
    sourcePath(path)
    if(seen.has(path))return
    if(seen.size>=512)throw new Error('Canvas source graph exceeds module limit')
    const text=read(path)
    bytes+=Buffer.byteLength(text)
    if(bytes>MAX_INPUT)throw new Error('Canvas source graph exceeds size limit')
    seen.set(path,text)
    checkSource(path,text)
    const source=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,loader(path)==='ts'?ts.ScriptKind.TS:ts.ScriptKind.JS)
    function include(specifier:string){
      if(specifier==='@nuinuicad/sdk')return
      if(!specifier.startsWith('./')&&!specifier.startsWith('../'))throw new Error('Unapproved Canvas dependency: '+specifier)
      visit(resolveRelative(path,specifier))
    }
    const walk=(node:ts.Node)=>{
      if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))include(node.moduleSpecifier.text)
      if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&ts.isStringLiteral(node.arguments[0]!))include(node.arguments[0]!.text)
      if(ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)&&ts.isStringLiteralLike(node.argument.literal))include(node.argument.literal.text)
      ts.forEachChild(node,walk)
    }
    walk(source)
  }
  visit(entry)
  return [...seen].map(([path,text])=>({path,text}))
}

// Internal formal root discovery shares the installed SDK and source
// snapshot compiler. This is a static check, not an output grant.
export function inspectFormalOutputRoot(snapshot:PatternSnapshot,entry:Entry):void{
  if(snapshot.dependencies.length)throw Error('External formal output dependencies are not admitted')
  inspectFormalPartRoot(fileMap(snapshot.files),readSdk(),entry)
}

export function inspectFormalLayoutRoot(snapshot:PatternSnapshot,entry:Entry,layout:FormalLayoutDescriptor,identity:ExecutionIdentity){
  if(snapshot.dependencies.length)throw Error('External formal output dependencies are not admitted')
  return inspectFormalLayoutSelection(fileMap(snapshot.files),readSdk(),entry,layout,identity)
}

export function inspectNamedMember(snapshot:PatternSnapshot,file:string,offset:number){
  if(snapshot.dependencies.length)return
  return inspectSequentialSourceMember(fileMap(snapshot.files),readSdk,file,offset)
}

export function inspectCanvasEntries(snapshot:PatternSnapshot, file:string,onMarkers?:Parameters<typeof discoverCanvasEntries>[3],onNamedMembers?:(members:ReturnType<typeof discoverNamedSourceMembers>)=>void):readonly string[] {
  return discoverCanvasEntries(fileMap(snapshot.files),readSdk(),file,onMarkers,onNamedMembers?program=>onNamedMembers(discoverNamedSourceMembers(program,file)):undefined)
}

export type { CanvasSourceDiscovery } from './source-sites.ts'
// Bundle the proven author graph without SDK state. Each call activates
// every author module anew; the two external imports are compiler-selected
// namespaces of the same trusted SDK already initialized in the Worker.
async function selectiveAuthorFactory(entry:Entry,sources:ReadonlyMap<string,string>,proved:ReadonlyMap<string,string>){
  const allowed=new Set(['@nuinuicad/sdk','nui:source-trace'])
  const compiled=await build({entryPoints:[entry.file],bundle:true,platform:'browser',format:'iife',globalName:'__nuiAuthorExports',
    target:'es2022',write:false,logLevel:'silent',sourcemap:false,metafile:true,plugins:[{
      name:'sealed-motion-author',setup(b){
        b.onResolve({filter:/.*/},args=>{
          if(args.kind==='entry-point'&&args.path===entry.file)return {path:args.path,namespace:'motion-author'}
          if(args.namespace!=='motion-author')return {errors:[{text:'Invalid motion module namespace'}]}
          if(allowed.has(args.path))return {path:args.path,external:true}
          if(args.path.startsWith('./')||args.path.startsWith('../')){
            try{const path=resolveRelative(args.importer,args.path);if(proved.has(path))return {path,namespace:'motion-author'}}
            catch{/* reject outside the sealed graph */}
          }
          return {errors:[{text:'Unapproved motion module: '+args.path}]}
        })
        b.onLoad({filter:/.*/,namespace:'motion-author'},args=>{
          const text=proved.get(args.path),original=sources.get(args.path)
          if(text===undefined||original===undefined)return {errors:[{text:'Unproven motion author module'}]}
          checkSource(args.path,original)
          return {contents:text,loader:'ts'}
        })
      }
    }]})
  if(compiled.warnings.length||compiled.outputFiles.length!==1)throw Error('Unsupported motion author bundle')
  const meta=compiled.metafile
  if(!meta||!Object.keys(meta.inputs).length||!Object.keys(meta.inputs).every(input=>input.startsWith('motion-author:')&&proved.has(input.slice(14)))
    ||Object.values(meta.outputs).some(output=>output.imports.some(item=>!item.external||!allowed.has(item.path))))
    throw Error('Unproven motion author bundle')
  const executableInputs=new Set(Object.values(meta.outputs).flatMap(output=>Object.entries(output.inputs).filter(([,input])=>input.bytesInOutput>0).map(([input])=>'pattern:'+input.slice(14))))
  return {executableInputs,source:`import * as publicSdk from '@nuinuicad/sdk';import * as privateSdk from '@nuinuicad/sdk/development';
export function createSelectiveAuthor(){
  const require=name=>{if(name==='@nuinuicad/sdk')return publicSdk;if(name==='nui:source-trace')return privateSdk;throw Error('Unapproved motion author import')};
  ${compiled.outputFiles[0]!.text}
  return __nuiAuthorExports;
}`}
}

type PrepareOptions = Readonly<{ onCanvasDiscovery?:(data:CanvasSourceDiscovery)=>void; selective?:boolean; selectiveObserveSource?:boolean; selectiveMotion?:SelectiveMotionRequest; forceFresh?: boolean; sourceIdentity?: boolean; canvasPreview?: boolean; numericDrag?: Readonly<{sites:SourceSites;selected:SourceOutput;stepFrame?:import('./drag-target.ts').StepFrame;expressionStep?:import('./expression-step.ts').ExpressionStep;curveSideStep?:true|'choice';bezier?:BezierSelection;inspections?:readonly SourceInspection[]}> }>
// The gesture owns its compiler Program only until an exact single-literal
// final proposal. It never becomes a serialized pattern or source authority.
type DemandProgramReceipt={program:ts.Program;identity:ExecutionIdentity;sources:ReadonlyMap<string,string>}
const motionPrograms=new WeakMap<PreparedPattern,DemandProgramReceipt&{motion:SelectiveMotionPlan}>()
// Keep the exact compiler-owned direct motion final preparation separate from the
// browser's three-live-receipt comparison. A caller-owned structural copy
// cannot establish the compiler half of a future native write transaction.
const directFinalPreparations=new WeakMap<PreparedPattern,{operation:'polar'|'between'|'wrapped';motion:PreparedPattern;motionPlan:SelectivePlan;candidatePlan:SelectivePlan;edits:readonly ArgumentEdit[]}>()
function consumePrivateDirectFinalPreparation(operation:'polar'|'between'|'wrapped',motion:PreparedPattern,candidate:PreparedPattern,edits:readonly ArgumentEdit[]){
  const proof=directFinalPreparations.get(candidate)
  if(!proof||proof.operation!==operation||proof.motion!==motion||!isDeepStrictEqual(proof.edits,edits)||!isDeepStrictEqual(proof.motionPlan,motion.selective)||!isDeepStrictEqual(proof.candidatePlan,candidate.selective))return false
  directFinalPreparations.delete(candidate)
  return true
}
export function consumePrivatePolarFinalPreparation(motion:PreparedPattern,candidate:PreparedPattern,edits:readonly ArgumentEdit[]){return consumePrivateDirectFinalPreparation('polar',motion,candidate,edits)}
export function consumePrivateBetweenFinalPreparation(motion:PreparedPattern,candidate:PreparedPattern,edits:readonly ArgumentEdit[]){return consumePrivateDirectFinalPreparation('between',motion,candidate,edits)}
export function consumePrivateWrappedFinalPreparation(motion:PreparedPattern,candidate:PreparedPattern,edits:readonly ArgumentEdit[]){return consumePrivateDirectFinalPreparation('wrapped',motion,candidate,edits)}
// One current normal compiler-owned plan can seed successive gestures if
// every input remains identical. Weak keys do not retain historical plans.
const readPrograms=new WeakMap<SelectivePlan,DemandProgramReceipt&{bundle:string}>()
// Cold Reveal admission only. Do not execute or mint an ordinary Canvas
// artifact. The next protocol stage must additionally bind a live browser
// predecessor and independently validate the target-only demand receipt.
export function inspectColdComputedTopology(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,file:string,offset:number){
  const receipt=readPrograms.get(plan),sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(!receipt||!authorized(authority,identity)||!authorized({...receipt.identity,trusted:true},identity)||!authorized({...identity,trusted:true},plan.identity)||!plan.sourceObservationSites||!authorized({...identity,trusted:true},plan.sourceObservationSites.identity)||snapshot.dependencies.length||
    sources.size!==receipt.sources.size||[...sources].some(([path,text])=>receipt.sources.get(path)!==text)||
    !programInputsCurrent(receipt.program,receipt.sources,readSdk()))return
  return coldComputedTopology(receipt.program,plan,file,offset)
}

// Compiler-only preparation handle, kept distinct from PreparedPattern.
// The Host must eventually pin its own accepted predecessor/publication;
// this raw engine handle is not a committed session or Canvas authority.
export type ColdProbePreparation=import('./cold-probe-contract.ts').ColdProbePreparation
const coldProbeGenerations=new WeakMap<SelectivePlan,Map<string,{token:symbol;serial:number;id:string;intent?:import('./cold-probe-contract.ts').ColdProbeIntent}>>()
const coldProbePreparations=new WeakMap<ColdProbePreparation,{predecessor:SelectivePlan;generation:symbol;generationKey:string;plan:SelectivePlan;target:ColdComputedTopology;bundleHash:string;intent?:import('./cold-probe-contract.ts').ColdProbeIntent}>()
const digest=(bytes:string|Uint8Array)=>createHash('sha256').update(bytes).digest('hex')
// Retirement of an older intent cannot retire a newer compiler request.
// The raw engine test lane has no browser predecessor and is independent.
export function retireColdComputedProbe(plan:SelectivePlan,intent?:import('./cold-probe-contract.ts').ColdProbeIntent){
  const pending=coldProbeGenerations.get(plan),key=intent?.predecessor??'',current=pending?.get(key)
  if(!current||intent&&(current.id!==intent.id||current.serial!==intent.generation||!isDeepStrictEqual(current.intent,intent)))return false
  return pending!.delete(key)
}
// Explicit owner/session closure retires its complete pending lane, not
// any other session using the same immutable compiler plan.
export function retireColdComputedProbeSession(plan:SelectivePlan,predecessor:string){
  return coldProbeGenerations.get(plan)?.delete(predecessor)??false
}

export async function prepareColdComputedProbe(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,file:string,offset:number,wasm:Uint8Array,intent?:import('./cold-probe-contract.ts').ColdProbeIntent):Promise<ColdProbePreparation>{
  if(intent&&(!intent.id||!intent.predecessor||(!Number.isSafeInteger(intent.generation)||intent.generation<=0)||intent.file!==file||intent.offset!==offset))throw Error('Invalid cold probe host intent')
  const capturedIntent=intent&&Object.freeze(structuredClone(intent)),id=capturedIntent?.id??randomUUID(),wasmHash=digest(wasm)
  const generation=Symbol(),generationKey=capturedIntent?.predecessor??'',serial=capturedIntent?.generation??0
  const pending=coldProbeGenerations.get(plan)??new Map<string,{token:symbol;serial:number;id:string;intent?:import('./cold-probe-contract.ts').ColdProbeIntent}>()
  const previous=pending.get(generationKey)
  if(capturedIntent&&(previous&&serial<=previous.serial||!previous&&pending.size>=64))throw Error('Stale or excessive cold probe host intent')
  pending.set(generationKey,{token:generation,serial,id,...(capturedIntent?{intent:capturedIntent}:{})});coldProbeGenerations.set(plan,pending)
  try{
    const target=inspectColdComputedTopology(plan,snapshot,entry,authority,file,offset),owned=readPrograms.get(plan)
    if(!target||!owned)throw Error('Unproven cold probe target')
    const prepared=await preparePatternOwned(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true},undefined,owned.program,{id,wasmHash,target})
    if(coldProbeGenerations.get(plan)?.get(generationKey)?.token!==generation||!prepared.selective||!isDeepStrictEqual(prepared.selective,plan))throw Error('Cold probe compiler topology changed or superseded')
    const handle=Object.freeze({bundle:prepared.bundle,bundleHash:digest(prepared.bundle),predecessorBundleHash:digest(owned.bundle),id,wasmHash,file,offset,...(capturedIntent?{intent:capturedIntent}:{}),target:structuredClone(target),plan:structuredClone(plan)})
    coldProbePreparations.set(handle,{predecessor:plan,generation,generationKey,plan:structuredClone(plan),target:structuredClone(target),bundleHash:digest(prepared.bundle),...(capturedIntent?{intent:capturedIntent}:{})})
    return handle
  }catch(error){if(pending.get(generationKey)?.token===generation)pending.delete(generationKey);throw error}
}

// One-shot raw-engine verification only. Browser transport must still pin
// this exact terminal to its actual live predecessor and isolated request
// before any Host or UI consumer can use it.
export function verifyColdComputedProbe(prepared:ColdProbePreparation,plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,file:string,offset:number,wasm:Uint8Array,raw:unknown,observe?:(counts:import('@nuinuicad/sdk/development').ColdProbeReceipt['counts'])=>void){
  const expected=coldProbePreparations.get(prepared)
  coldProbePreparations.delete(prepared)
  if(!expected||expected.predecessor!==plan||coldProbeGenerations.get(plan)?.get(expected.generationKey)?.token!==expected.generation)return
  coldProbeGenerations.get(plan)!.delete(expected.generationKey)
  try{
    if(!isDeepStrictEqual(expected.target,inspectColdComputedTopology(plan,snapshot,entry,authority,file,offset))||!isDeepStrictEqual(expected.plan,plan)||
      !isDeepStrictEqual(expected.target,prepared.target)||!isDeepStrictEqual(expected.plan,prepared.plan)||!isDeepStrictEqual(expected.intent,prepared.intent)||prepared.file!==file||prepared.offset!==offset||digest(prepared.bundle)!==expected.bundleHash||prepared.bundleHash!==expected.bundleHash||digest(wasm)!==prepared.wasmHash||
      !raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3||!Object.hasOwn(raw,'coldProbeWire')||Reflect.get(raw,'status')!=='cold-probe'||Reflect.get(raw,'requestId')!==prepared.id)return
    const receipt=decodeColdProbeReceipt(Reflect.get(raw,'coldProbeWire')),computed=validColdProbe(expected.plan,expected.target,receipt,prepared.id)
    if(computed)observe?.(receipt.counts)
    return computed
  }catch{return}
}

export async function prepareSelectiveMotion(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,request:SelectiveMotionRequest){
  const receipt=readPrograms.get(plan),options={canvasPreview:true,selective:true,selectiveObserveSource:true,selectiveMotion:request} as const
  if(receipt){
    const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
    if(authorized(authority,identity)&&authorized({...receipt.identity,trusted:true},identity)&&!snapshot.dependencies.length&&
      sources.size===receipt.sources.size&&[...sources].every(([file,text])=>receipt.sources.get(file)===text)&&programInputsCurrent(receipt.program,receipt.sources,readSdk()))
      return preparePatternOwned(snapshot,entry,authority,options,undefined,receipt.program)
  }
  return preparePatternOwned(snapshot,entry,authority,options)
}
export async function prepareSelectiveMotionFinal(prepared:PreparedPattern,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,edits:readonly ArgumentEdit[]){
  const receipt=motionPrograms.get(prepared)
  motionPrograms.delete(prepared)
  // Capture before the first await. Neither caller mutation of an edit
  // entry nor a changed nested plan may retroactively mint final custody.
  const capturedEdits=structuredClone(edits),directOperation=receipt?.motion.polar?'polar':receipt?.motion.between?'between':receipt?.motion.wrapped?'wrapped':undefined
  const capturedMotion=directOperation&&prepared.selective?structuredClone(prepared.selective):undefined
  if(directOperation&&(!capturedMotion||!isDeepStrictEqual(capturedMotion.motion,receipt?.motion)))throw Error('Unproven private '+directOperation+' final source edit')
  const options={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  if(receipt){
    const sources=fileMap(snapshot.files),next=identityFor(snapshot,entry,sources),old=receipt.sources.get(receipt.motion.file)
    const sorted=[...capturedEdits].sort((a,b)=>a.range.start-b.range.start)
    const exact=authorized(authority,next)&&receipt.identity.projectId===next.projectId&&receipt.identity.entry.file===entry.file&&receipt.identity.entry.exportName===entry.exportName&&
      !snapshot.dependencies.length&&sorted.length>=1&&sorted.length<=receipt.motion.operands.length&&old!==undefined&&
      sorted.every((edit,index)=>edit.file===receipt.motion.file&&receipt.motion.operands.some(operand=>edit.range.start===operand.range.start&&edit.range.end===operand.range.end)&&
      (index===0||sorted[index-1]!.range.end<=edit.range.start)&&old.slice(edit.range.start,edit.range.end)===edit.oldText&&
      /^[+-]?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(edit.newText)&&Number.isFinite(Number(edit.newText.replace(/\s/gu,''))))&&
      sources.size===receipt.sources.size&&[...receipt.sources].every(([file,text])=>sources.get(file)===(file===receipt.motion.file?[...sorted].reverse().reduce((value,edit)=>value.slice(0,edit.range.start)+edit.newText+value.slice(edit.range.end),text):text))
    // Changed author bytes are always re-parsed and checked. Reuse only
    // exact unmodified compiler inputs, never the old plan or source proof.
    if(exact&&programInputsCurrent(receipt.program,receipt.sources,readSdk())){
      const candidate=await preparePatternOwned(snapshot,entry,authority,options,undefined,receipt.program)
      if(directOperation&&capturedMotion&&candidate.selective)directFinalPreparations.set(candidate,{operation:directOperation,motion:prepared,motionPlan:capturedMotion,candidatePlan:structuredClone(candidate.selective),edits:capturedEdits})
      return candidate
    }
  }
  if(directOperation||prepared.selective?.motion?.polar||prepared.selective?.motion?.between||prepared.selective?.motion?.wrapped)throw Error('Unproven private '+(directOperation??(prepared.selective?.motion?.polar?'polar':prepared.selective?.motion?.between?'between':'wrapped'))+' final source edit')
  return preparePatternOwned(snapshot,entry,authority,options)
}

export async function preparePattern(snapshot: PatternSnapshot, entry: Entry, authority: ExecutionAuthority,
  options: PrepareOptions = {}): Promise<PreparedPattern> {
  return preparePatternOwned(snapshot,entry,authority,options)
}
async function preparePatternOwned(snapshot: PatternSnapshot, entry: Entry, authority: ExecutionAuthority,
  options:PrepareOptions,pointCreation?:CoordinatePointPlan,previousDemandProgram?:ts.Program,coldProbe?:{id:string;wasmHash:string;target:ColdComputedTopology}):Promise<PreparedPattern>{
  const sources = fileMap(snapshot.files)
  const identity = identityFor(snapshot, entry, sources)
  if (!authorized(authority, identity)) throw new Error('Execution not authorized for this project, revision, entry and dependency set')
  if (!sources.has(entry.file)) throw new Error('Selected source entry is missing')
  const deps = new Map<string, { entry: string; files: Map<string,string> }>()
  let inputBytes = [...sources.values()].reduce((n, t) => n + Buffer.byteLength(t), 0)
  for (const dep of snapshot.dependencies) {
    const files = fileMap(dep.files)
    const sealedFiles = [...files.entries()].map(([path, text]) => ({ path, text }))
    if (deps.has(dep.name) || dependencyFingerprint(dep.name, dep.version, dep.entry, sealedFiles) !== dep.fingerprint) {
      throw new Error('Dependency approval no longer matches installed content')
    }
    if (!files.has(dep.entry)) throw new Error('Dependency entry missing: ' + dep.name)
    inputBytes += [...files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0)
    deps.set(dep.name, { entry: dep.entry, files })
  }
  if (inputBytes > MAX_INPUT) throw new Error('Pattern or dependency snapshot exceeds development limit')
  const sdk = readSdk()
  if(options.selective&&(!options.canvasPreview||options.sourceIdentity||options.numericDrag||deps.size))
    throw Error('Selective evaluation requires a separate local Canvas preview')
  if(options.selectiveMotion&&(!options.selective||!options.selectiveObserveSource))throw Error('Selective motion requires certified private Source observation')
  const demandPlan=options.selective?proveDemand(identity,sources,sdk,options.selectiveObserveSource,options.selectiveMotion,previousDemandProgram):undefined
  // Only collect private evidence for the first bounded static constructors.
  // This variant does not export sourceSites or enable any Source command.
  if(options.selectiveObserveSource&&(!demandPlan||demandPlan.sites.calls.some(call=>!privateDemandSourceOperation(call.operation))))
    throw Error('Unproven selective Source observation')
  if(options.numericDrag&&(options.forceFresh||options.sourceIdentity||options.canvasPreview||deps.size!==0||!authorized({...identity,trusted:true},options.numericDrag.sites.identity)))throw Error('Numeric drag requires a separate certified local Canvas')
  // Only a numeric-wrapper call needs its Program receipt during the
  // static proof; ordinary patterns retain the existing cheap first gate.
  // Drag roles and wrapper admission use the very same compiler table.
  let analyzedDragSites:SourceSites|undefined
  const currentDragSites=()=>analyzedDragSites??=analyzeCanvasSourceSites(identity,sources,sdk)
  const dragProof=options.numericDrag?proveReusableCanvasParts(sources,entry,()=>numericWrapperProofFor(currentDragSites(),identity)):undefined
  const dragSites=dragProof?currentDragSites():undefined
  if(dragSites?.calls.some(call=>(call.operation==='style'||call.operation==='inLayer')&&!call.presentation||call.operation==='layer'&&!call.layerDeclaration))throw Error('Numeric drag requires certified presentation occurrences')
  const request=options.numericDrag,bezier=request?.bezier
  if(request?.expressionStep&&(!isDeepStrictEqual(Object.fromEntries(Object.entries(request.sites).filter(([key])=>key!=='rootLayerSites')),dragSites)
    ||request.stepFrame&&!request.stepFrame.outputs.some(output=>isDeepStrictEqual(output,request.selected))))
    throw Error('Expression Step snapshot changed')
  const dragTarget=dragSites&&dragProof&&request
    ?bezier
      ?certifiedBezierTargets(dragSites,sources,dragProof,request.selected,request.inspections??[],bezier,bezier.handle,undefined,request.expressionStep,request.stepFrame).find(t=>t.handle===bezier.handle)
      :selectedDragTarget(certifiedDragTargets(dragSites,sources,dragProof,request.inspections,request.curveSideStep,request.expressionStep,request.stepFrame),request.selected)
    :undefined
  if(options.numericDrag&&(!dragTarget||request?.expressionStep&&!stepOf(dragTarget)||request?.curveSideStep&&!('curveSide' in dragTarget)))throw Error('Numeric drag target is not certified')
  const certified=dragTarget&&dragProof?applyReuseEdits(sources,instrumentDragTarget(sources,dragProof,dragTarget))
    :!options.forceFresh&&!options.sourceIdentity&&!options.canvasPreview&&deps.size===0?proveReusableParts(sources,entry,()=>numericWrapperProofFor(analyzeSourceSites(identity,sources,sdk),identity)):undefined
  if(options.canvasPreview&&deps.size!==0&&!discoverCanvasEntries(sources,sdk,entry.file).includes(entry.exportName))throw new Error('Selected export is not an explicit Canvas preview')
  const creationSites=pointCreation&&coordinatePointSourceSites(pointCreation,identity,sources,sdk)
  if(pointCreation&&!creationSites)throw Error('Coordinate point compiler proof is stale')
  const sites = (demandPlan||deps.size!==0)?undefined:options.canvasPreview?creationSites??analyzeCanvasSourceSites(identity,sources,sdk,options.onCanvasDiscovery,discoverNamedSourceMembers):options.sourceIdentity?analyzeSourceSites(identity,sources,sdk):undefined
  const numberLiteral=(n:number)=>Object.is(n,-0)?'-0':String(n)
  const step=dragTarget&&stepOf(dragTarget)
  const proof=dragTarget&&'stepProof' in dragTarget?dragTarget.stepProof:undefined
  const embeddedDrag=dragTarget?'({site:'+JSON.stringify(dragTarget.site)+',operation:'+JSON.stringify(dragTarget.operation)
    +',path:'+JSON.stringify(dragTarget.path)+',outputPath:'+JSON.stringify(dragTarget.outputPath)+',writable:'+JSON.stringify(dragTarget.writable)
    +(step?',expressionRole:'+JSON.stringify(step.literal.sourceRole):'')
    +(proof?',baseline:'+numberLiteral(proof.baseline)
      +('result' in proof?',resultX:'+numberLiteral(proof.result.x)+',resultY:'+numberLiteral(proof.result.y):'')
      +(dragTarget.operation==='polar'&&dragTarget.stepProof?',origin:'+JSON.stringify(producerKey(dragTarget.stepProof.origins[0]!)):''):'')
    +('station' in dragTarget
      ?',mode:'+JSON.stringify(dragTarget.mode)+',from:'+JSON.stringify(dragTarget.from)+',length:'+numberLiteral(dragTarget.length)
        +',producerSites:'+JSON.stringify(dragTarget.origins.map(producerKey))+',geometryKey:'+JSON.stringify(stationGeometryKey(dragTarget.geometry))
        +',original:{station:'+numberLiteral(dragTarget.original.station)
      :dragTarget.operation==='tangentOffset'
      ?',producerSites:'+JSON.stringify(dragTarget.origins.map(producerKey))+',geometryKey:'+JSON.stringify(stationGeometryKey(dragTarget.geometry))
        +',base:{x:'+numberLiteral(dragTarget.base.x)+',y:'+numberLiteral(dragTarget.base.y)+'}'
        +('curveSide' in dragTarget
          ?',curveSide:'+JSON.stringify(dragTarget.curveSide)+',original:{distance:'+numberLiteral(dragTarget.original.distance)
            +(dragTarget.original.curveSide?',curveSide:'+JSON.stringify(dragTarget.original.curveSide):'')
          :',tangentAngleDeg:'+numberLiteral(dragTarget.tangentAngleDeg)+',original:{angle:'+numberLiteral(dragTarget.original.angle)+',distance:'+numberLiteral(dragTarget.original.distance))
      :dragTarget.operation==='bezier'
      ?(dragTarget.stepProof?',producerSites:'+JSON.stringify(dragTarget.stepProof.origins.map(producerKey))+',segments:'+JSON.stringify(dragTarget.segments):'')
        +',handle:'+JSON.stringify(dragTarget.handle)+',angleRole:'+JSON.stringify(dragTarget.angleRole)+',anchorRole:'+JSON.stringify(dragTarget.anchorRole)
        +',operands:{'+Object.entries(dragTarget.operands).map(([role,v])=>JSON.stringify(role)+':'+(typeof v==='number'?numberLiteral(v):'{x:'+numberLiteral(v.x)+',y:'+numberLiteral(v.y)+'}')).join(',')+'}'
        +',original:{angle:'+numberLiteral(dragTarget.original.angle)+',length:'+numberLiteral(dragTarget.original.length)
      :dragTarget.operation==='polar'
      ?',from:{x:'+numberLiteral(dragTarget.from.x)+',y:'+numberLiteral(dragTarget.from.y)+'},original:{angle:'+numberLiteral(dragTarget.original.angle)+',distance:'+numberLiteral(dragTarget.original.distance)
      :',original:{dx:'+numberLiteral(dragTarget.original.dx)+',dy:'+numberLiteral(dragTarget.original.dy))+'}})':'undefined'
  const selectivePresentation=!!demandPlan&&(demandPlan.hasLayer||demandPlan.groupProofs.length||demandPlan.sites.calls.some(call=>call.operation==='style'))
  const selectivePartRanges=!!demandPlan&&!!options.selectiveObserveSource&&!demandPlan.motion&&!selectivePresentation&&plainPartRangeScope(demandPlan.sites)
  const motionAuthor=demandPlan?.motion?await selectiveAuthorFactory(entry,sources,demandPlan.files):undefined
  const bootstrap=coldProbe?coldProbeBootstrap(coldProbe,identity):WORKER_BOOTSTRAP
    .replace('__NUI_ENTRY_INITIALIZE__',motionAuthor?'':"const author = await import('nui:entry'); entry = author[exportName]; if (!canvasPreview && !dragTarget && typeof entry !== 'function') throw new Error('Selected export is not a callable entry');")
    .replace('__NUI_MOTION_IMPORT__',motionAuthor?"import {createSelectiveAuthor} from 'nui:motion-author';":'')
    .replace('__NUI_SELECTIVE_MOTION__',demandPlan?.motion?JSON.stringify(demandPlan.motion):'undefined')
    .replace('__NUI_SELECTIVE__',String(!!demandPlan))
    .replace('__NUI_SELECTIVE_PRESENTATION__',String(selectivePresentation))
    .replace('__NUI_SELECTIVE_PART_RANGES__',String(selectivePartRanges))
    .replace('__NUI_SELECTIVE_OBSERVE_SOURCE__',String(options.selectiveObserveSource===true))
    .replace('__NUI_REUSABLE__',String(certified!==undefined||!!motionAuthor))
    .replace('__NUI_SOURCE_RECORDING__',String(sites!==undefined))
    .replace('__NUI_CANVAS_PREVIEW__',String(options.canvasPreview===true))
    .replace('__NUI_COMPUTED_BINDINGS__',JSON.stringify(sites&&!dragTarget?sites.bindings?.flatMap(b=>b.computed?[{binding:b.id,...('site' in b.computed?{site:b.computed.site}:{alias:true}),kind:b.computed.kind}]:[])??[]:options.selectiveObserveSource&&demandPlan&&!demandPlan.motion?privateComputedCandidates(demandPlan.sites,demandPlan.uniqueSourceGeometryPaths):[]))
    .replace(/__NUI_DRAG_TARGET__|__NUI_DEMAND_ID__/g,key=>key==='__NUI_DRAG_TARGET__'?embeddedDrag:JSON.stringify(demandPlan?JSON.stringify(identity):''))
  const plugin: Plugin = {
    name: 'sealed-pattern-modules',
    setup(b) {
      b.onResolve({ filter: /.*/ }, args => {
        try {
          if (args.kind === 'entry-point' && args.path === 'nui:bootstrap') return { path: args.path, namespace: 'bootstrap' }
          if (args.namespace === 'bootstrap') {
            if (args.path === 'nui:entry'&&!motionAuthor) return { path: entry.file, namespace: 'pattern' }
            if (args.path === 'nui:motion-author'&&motionAuthor) return {path:args.path,namespace:'bootstrap'}
            if (args.path === '@nuinuicad/sdk'&&motionAuthor) return {path:'index.ts',namespace:'sdk'}
            if (args.path === '@nuinuicad/sdk/development') return { path: 'development.ts', namespace: 'sdk' }
          }
          if (args.namespace === 'sdk') {
            const path = resolveRelative(args.importer, args.path)
            if (!sdk.has(path)) throw new Error('Missing SDK module')
            return { path, namespace: 'sdk' }
          }
          if ((sites||dragTarget||demandPlan) && args.namespace === 'pattern' && args.path === 'nui:source-trace') return { path: 'development.ts', namespace: 'sdk' }
          if (args.namespace === 'pattern' && args.path === '@nuinuicad/sdk') return { path: 'index.ts', namespace: 'sdk' }
          if (args.namespace === 'pattern' || args.namespace.startsWith('dep:')) {
            if (args.path.startsWith('./') || args.path.startsWith('../')) {
              const path = resolveRelative(args.importer, args.path)
              const files = args.namespace === 'pattern' ? sources : deps.get(args.namespace.slice(4))?.files
              if (!files?.has(path)) throw new Error('Missing or unapproved module: ' + args.path)
              return { path, namespace: args.namespace }
            }
            const dep = deps.get(args.path)
            if (dep) return { path: dep.entry, namespace: 'dep:' + args.path }
            throw new Error('Missing or unapproved dependency: ' + args.path)
          }
          throw new Error('Unapproved import: ' + args.path)
        } catch (error) {
          return { errors: [{ text: String(error instanceof Error ? error.message : error) }] }
        }
      })
      b.onLoad({filter: /.*/}, args => {
        if (args.namespace === 'bootstrap') return { contents:args.path==='nui:motion-author'&&motionAuthor?motionAuthor.source:bootstrap, loader:'js' }
        const files = args.namespace === 'pattern' ? sources : args.namespace === 'sdk' ? sdk : deps.get(args.namespace.slice(4))?.files
        const text = files?.get(args.path)
        if (text === undefined) return { errors: [{ text: 'Missing sealed module' }] }
        try {
          if (args.namespace !== 'sdk') checkSource(args.path, text)
          if(args.namespace==='pattern'&&demandPlan){
            const contents=demandPlan.files.get(args.path)
            if(contents===undefined)throw Error('Unproven selective module')
            return {contents,loader:'ts'}
          }
          return { contents: args.namespace==='pattern' ? sites ? instrumentSourceSites(sites,args.path,text) : certified?.get(args.path)??text : text, loader: loader(args.path) }
        } catch (error) {
          return { errors: [{ text: String(error instanceof Error ? error.message : error) }] }
        }
      })
    },
  }
  const result = await build({
    entryPoints: ['nui:bootstrap'], plugins: [plugin], bundle: true, platform: 'browser', format: 'iife',
    target: 'es2022', write: false, logLevel: 'silent', sourcemap: false, metafile: true,
  })
  if (result.warnings.length) throw new Error('Unsupported Worker module: ' + result.warnings.map(w => w.text).join('; '))
  // Independently reconcile the proof against the actual bundled module
  // graph. Any executable input not covered by the certified snapshot or
  // trusted bootstrap/SDK namespace invalidates the certificate. Only
  // ordinary reuse can retry as a fresh bundle.
  const admitted=demandPlan?.files??certified
  if (admitted) {
    const inputs=Object.keys(result.metafile?.inputs??{})
    const covered=inputs.length>0&&inputs.every(id=>id==='bootstrap:nui:bootstrap'||!!motionAuthor&&id==='bootstrap:nui:motion-author'
      ||id.startsWith('sdk:')&&sdk.has(id.slice(4))
      ||id.startsWith('pattern:')&&admitted.has(id.slice(8)))
    if(!covered){
      if(demandPlan)throw Error('Unproven selective bundle')
      if(dragTarget)throw Error('Numeric drag bundle is not certified')
      return preparePattern(snapshot,entry,authority,{forceFresh:true})
    }
  }
  const bundle = result.outputFiles?.[0]?.text
  if (!bundle || Buffer.byteLength(bundle) > MAX_BUNDLE) throw new Error('Worker bundle exceeds development limit')
  // Deliberately omit argument spans, binding tables and edit helpers.
  const executableInputs=motionAuthor?.executableInputs??new Set(Object.values(result.metafile?.outputs??{}).flatMap(output=>Object.entries(output.inputs).filter(([,entry])=>entry.bytesInOutput>0).map(([input])=>input)))
  const selectiveRootLayers=demandPlan?.sites.calls.filter(call=>call.operation==='layer'&&call.layerDeclaration&&!call.layerDeclaration.part&&executableInputs.has('pattern:'+call.file)).map(call=>call.id)
  const presentationSites=demandPlan&&selectivePresentation?{identity:demandPlan.sites.identity,...(selectiveRootLayers?.length?{rootLayerSites:Object.freeze(selectiveRootLayers)}:{}),...(demandPlan.sites.layerPublications?{layerPublications:demandPlan.sites.layerPublications}:{}),calls:demandPlan.sites.calls.map(({id,operation,file,call,presentation,definition,layerDeclaration,layerOperand})=>({id,operation,file,call,...(presentation?{presentation}:{}),...(definition?{definition}:{}),...(layerDeclaration?{layerDeclaration}:{}),...(layerOperand?{layerOperand}:{})}))}:undefined
  const selective=demandPlan&&{identity,slots:demandPlan.slots,...(demandPlan.sequentialMembers.length?{strictNamedDrawing:true as const}:{}),...(demandPlan.motion?{motion:demandPlan.motion}:{}),...(selectivePartRanges?{partRanges:true as const}:{}),...(demandPlan.groupProofs.length?{sourceGroups:demandPlan.groupProofs}:{}),...(options.selectiveObserveSource?{sourceObservationSites:demandPlan.sites,sourcePublicPaths:demandPlan.publicSourcePaths,sourceAliases:demandPlan.sourceAliases,sourceRecordPaths:demandPlan.sourceRecordPaths,sourceArrayLengths:demandPlan.sourceArrayLengths,...(demandPlan.sequentialMembers.length?{sequentialMembers:demandPlan.sequentialMembers}:{}),sourceUniquePaths:[...demandPlan.uniqueSourceGeometryPaths].map(([site,frames])=>({site,frames}))}:{}),...(demandPlan.hasLayer?{layerPresentation:true as const}:{}),...(demandPlan.styleRevision?{styleRevision:sealStyleRevision(demandPlan.styleRevision,identity,bundle,(demandPlan.hasLayer||options.selectiveObserveSource)?presentationSites:undefined)}:{}),...(presentationSites?{presentationSites}:{}),calls:demandPlan.sites.calls.map(
    site=>{const {id,operation,definition}=site,transformRoles=demandTransformRoles(site),aggregateSource=demandPlan.aggregateTransforms.get(id);return {id,operation,...(definition?{definition}:{}),...(demandPlan.contourGroundings.has(id)?{contourGrounding:demandPlan.contourGroundings.get(id)!}:{}),...(transformRoles?{transformRoles,transformLocalSources:demandPlan.transformLocalSources.get(id)!,...(demandPlan.contourTransforms.has(id)?{contourTransform:demandPlan.contourTransforms.get(id)!}:{})}:aggregateSource?{aggregateSource,aggregateOptions:demandTransformOptions(site)!,transformLocalSources:demandPlan.transformLocalSources.get(id)!}:{})}})}
  // A type-only import may be in the TS Program without executing its
  // module. The actual bundled input graph is the independent root Layer
  // requirement. Traced const calls in those inputs have side effects.
  const rootLayerSites=sites?.calls.filter(call=>call.operation==='layer'&&call.layerDeclaration&&!call.layerDeclaration.part&&executableInputs.has('pattern:'+call.file)).map(call=>call.id)
  const executableSites=sites&&rootLayerSites?.length?{...sites,rootLayerSites:Object.freeze(rootLayerSites)}:sites
  const prepared:PreparedPattern=Object.freeze({ ...identity, bundle, ...(selective?{selective}:{}), ...(certified?{reusable:true as const}:{}), ...(executableSites?{sourceSites:executableSites}:{}), ...(options.canvasPreview?{canvasPreview:true as const}:{}),...(dragTarget&&'station' in dragTarget?{stationDragTarget:dragTarget}:dragTarget?.operation==='tangentOffset'?'curveSide' in dragTarget?{curveSideStepTarget:dragTarget}:{tangentDragTarget:dragTarget}:dragTarget?.operation==='bezier'?{bezierDragTarget:dragTarget}:dragTarget?.operation==='polar'?{polarDragTarget:dragTarget}:dragTarget?{dragTarget}:{}) })
  if(demandPlan?.motion)motionPrograms.set(prepared,{program:demandPlan.program,identity,sources,motion:structuredClone(demandPlan.motion)})
  else if(!coldProbe&&demandPlan&&prepared.selective?.sourceObservationSites)readPrograms.set(prepared.selective,{program:demandPlan.program,identity,sources,bundle})
  return prepared
}

// Test-only Cartesian target. At most two direct numeric literals from
// one unique point/offset may be writable; a certified Step selects one.
// Ordinary edit authority is not minted by the private compiler projection.
type PrivateCartesianTarget={request:SelectiveMotionRequest;target:import('./drag-target.ts').CertifiedDragTarget}
function selectiveCartesianResolver(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,onlyRole?:'dx'|'dy'){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  const sites=plan.sourceObservationSites
  if(!sites||plan.motion||plan.sourceGroups?.length||!privateDemandCartesianMotionGraph(sites,!!plan.styleRevision)||!authorized(authority,identity)||!authorized(authority,plan.identity)||!authorized(authority,sites.identity))return
  const wrapper=plan.presentationSites?undefined:numericWrapperProofFor(sites,identity)
  const wrapperProof=wrapper&&readPrograms.has(plan)&&numericWrapperGraphCurrent(wrapper,sources,entry)?wrapper:undefined
  const paths=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames]))
  const calls=new Map(sites.calls.filter(call=>call.operation==='point'||call.operation==='offset').map(call=>[call.id,call]))
  const hashes=new Map<string,string>(),literalCache=new Map<string,ReturnType<typeof cartesianDragLiterals>>()
  return (selected:SourceOutput):PrivateCartesianTarget|undefined=>{
    const frames=paths.get(selected.site)
    if(!frames||selected.projection!=='result'||selected.ordinal!==0||selected.frames.length!==frames.length||
      selected.frames.some((f,index)=>f.site!==frames[index]||f.ordinal!==0)||
      !selected.path.length||selected.path.length>128||selected.path.some(k=>typeof k!=='string'||k.length>1024))return
    const call=calls.get(selected.site),text=call&&sources.get(call.file)
    if(!call||text===undefined)return
    const hash=hashes.get(call.file)??createHash('sha256').update(text).digest('hex')
    hashes.set(call.file,hash)
    if(hash!==call.fileHash)return
    if(!literalCache.has(call.id))literalCache.set(call.id,cartesianDragLiterals(call,text,undefined,wrapperProof))
    const available=literalCache.get(call.id)
    if(!available)return
    const literals=onlyRole?{dx:onlyRole==='dx'?available.dx:undefined,dy:onlyRole==='dy'?available.dy:undefined}:available
    if(!literals.dx&&!literals.dy)return
    const operands=[literals.dx,literals.dy].filter(o=>o!==undefined)
    return {request:{site:call.id,roles:operands.map(literal=>call.operation==='point'?(literal.role==='dx'?'x':'y'):literal.role),path:[...selected.path]},
      target:{operation:call.operation as 'point'|'offset',site:call.id,path:frames,outputPath:[...selected.path],writable:operands.map(literal=>literal.role),
        original:{dx:literals.dx?.value??0,dy:literals.dy?.value??0},file:call.file,call:call.call,...(literals.dx?{dx:literals.dx}:{}),...(literals.dy?{dy:literals.dy}:{})}}
  }
}
export function selectiveCartesianTarget(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,selected:SourceOutput,onlyRole?:'dx'|'dy'){
  return selectiveCartesianResolver(plan,snapshot,entry,authority,onlyRole)?.(selected)
}
export function selectiveCartesianRoster(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,outputs:readonly SourceOutput[]){
  const resolve=selectiveCartesianResolver(plan,snapshot,entry,authority)
  return resolve?outputs.filter(output=>!!resolve(output)).map(output=>output.path):[]
}

// Static source half of the private polar candidate. The webview owns the
// actual admitted normal receipt and rechecks it before dispatch; neither
// these detached inspections nor this shape grants ordinary drag authority.
function selectivePolarResolver(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,inspections:readonly SourceInspection[],onlyRole?:'angle'|'distance'){
  if(!plan.sourceObservationSites?.calls.some(call=>call.operation==='polar'))return
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources),sites=plan.sourceObservationSites
  if(!sites||plan.motion||plan.presentationSites||plan.styleRevision||plan.sourceGroups?.length||!privateDemandCartesianMotionGraph(sites,false)||!authorized(authority,identity)||!authorized(authority,plan.identity)||!authorized(authority,sites.identity))return
  const framesBySite=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames])),calls=new Map(sites.calls.filter(call=>call.operation==='polar').map(call=>[call.id,call])),rows=new Map<string,SourceInspection[]>(),hashes=new Map<string,string>()
  for(const row of inspections){const group=rows.get(row.target.site)??[];group.push(row);rows.set(row.target.site,group)}
  return (selected:SourceOutput)=>{
  const frames=framesBySite.get(selected.site)
  if(!frames||selected.projection!=='result'||selected.ordinal!==0||selected.frames.length!==frames.length||selected.frames.some((f,i)=>f.site!==frames[i]||f.ordinal!==0)||!selected.path.length||selected.path.length>128)return
  const call=calls.get(selected.site),text=call&&sources.get(call.file)
  if(!call||text===undefined)return
  const hash=hashes.get(call.file)??createHash('sha256').update(text).digest('hex');hashes.set(call.file,hash)
  if(hash!==call.fileHash)return
  const actual=consumedPolar(rows.get(call.id)??[],call.id,selected)
  if(!actual)return
  const literal=(role:'angle'|'distance')=>{
    if(onlyRole&&role!==onlyRole)return
    const chosen=privatePolarDragLiteral(call,text,role)
    return chosen&&Object.is(chosen.value,actual[role])?chosen:undefined
  }
  const angle=literal('angle'),distance=literal('distance')
  if(!angle&&!distance||angle&&!distance&&actual.distance===0)return
  const roles=(['angle','distance'] as const).filter(role=>role==='angle'?!!angle:!!distance)
  const target:import('./drag-target.ts').CertifiedPolarDragTarget={operation:'polar',site:call.id,path:frames,outputPath:[...selected.path],writable:roles,original:{angle:actual.angle,distance:actual.distance},file:call.file,fileHash:call.fileHash,occurrence:selected,call:call.call,from:actual.from,...(angle?{angle}:{}),...(distance?{distance}:{})}
  return {request:{site:call.id,roles,path:[...selected.path]},target}
  }
}
export function selectivePolarTarget(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,selected:SourceOutput,inspections:readonly SourceInspection[],onlyRole?:'angle'|'distance'){
  return selectivePolarResolver(plan,snapshot,entry,authority,inspections,onlyRole)?.(selected)
}
export function selectivePolarRoster(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,outputs:readonly SourceOutput[],inspections:readonly SourceInspection[]){
  const resolve=selectivePolarResolver(plan,snapshot,entry,authority,inspections)
  return resolve?outputs.filter(output=>!!resolve(output)).map(output=>output.path):[]
}

// The ordinary Station target shape is only a static candidate here. The
// current private receipt is independently admitted by the live webview.
function selectiveBetweenResolver(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,inspections:readonly SourceInspection[]){
  if(!plan.sourceObservationSites?.calls.some(call=>call.operation==='between'))return
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources),sites=plan.sourceObservationSites
  if(!sites||plan.motion||plan.presentationSites||plan.styleRevision||plan.sourceGroups?.length||!privateDemandCartesianMotionGraph(sites,false)||!authorized(authority,identity)||!authorized(authority,plan.identity)||!authorized(authority,sites.identity))return
  const framesBySite=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames])),calls=new Map(sites.calls.map(call=>[call.id,call])),rows=new Map<string,SourceInspection[]>(),hashes=new Map<string,string>()
  for(const row of inspections){const group=rows.get(row.target.site)??[];group.push(row);rows.set(row.target.site,group)}
  return (selected:SourceOutput)=>{
    const frames=framesBySite.get(selected.site),call=calls.get(selected.site)
    if(!frames||call?.operation!=='between'||selected.projection!=='result'||selected.ordinal!==0||selected.frames.length!==frames.length||selected.frames.some((f,i)=>f.site!==frames[i]||f.ordinal!==0)||!selected.path.length||selected.path.length>128)return
    const text=sources.get(call.file)
    if(text===undefined)return
    const hash=hashes.get(call.file)??createHash('sha256').update(text).digest('hex');hashes.set(call.file,hash)
    if(hash!==call.fileHash)return
    const station=privateBetweenDragLiteral(call,text)
    if(!station)return
    const actual=consumedStation(rows.get(call.id)??[],'between',station.sourceRole,site=>rows.get(site)??[])
    if(!actual||actual.geometry.kind!=='segment'||!sameReferenceOccurrence(actual.occurrence,selected)||!Object.is(station.value,actual.original.station)||sameReferenceOccurrence(actual.origins[0]!,actual.origins[1]!))return
    const producers=new Map<string,{file:string;call:Span;id:string}>()
    for(const origin of actual.origins){
      const producer=calls.get(origin.site),chain=framesBySite.get(origin.site)
      if(!producer||!chain||origin.site===selected.site||origin.ordinal!==0||origin.member!==undefined||origin.splitId!==undefined||!['result','start','end'].includes(origin.projection)||origin.frames.length!==chain.length||origin.frames.some((f,i)=>f.site!==chain[i]||f.ordinal!==0))return
      producers.set(producer.id,{file:producer.file,call:producer.call,id:producer.id})
    }
    const target:import('./drag-target.ts').CertifiedStationDragTarget={...actual,site:call.id,path:frames,operation:'between',writable:['station'],station,producers:[...producers.values()],file:call.file,fileHash:call.fileHash,call:call.call,outputPath:[...selected.path]}
    return {request:{site:call.id,roles:[station.sourceRole],path:[...selected.path]},target}
  }
}
export function selectiveBetweenTarget(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,selected:SourceOutput,inspections:readonly SourceInspection[]){
  return selectiveBetweenResolver(plan,snapshot,entry,authority,inspections)?.(selected)
}
export function selectiveBetweenRoster(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,outputs:readonly SourceOutput[],inspections:readonly SourceInspection[]){
  const resolve=selectiveBetweenResolver(plan,snapshot,entry,authority,inspections)
  return resolve?outputs.filter(output=>!!resolve(output)).map(output=>output.path):[]
}

// Host-facing source queries share the same compiler SDK and snapshot
// identity as preparation. A returned patch is a plan, not a file write.
export function inspectDraftArgument(snapshot:PatternSnapshot,entry:Entry,path:string,cursor:number){
  const sources=fileMap(snapshot.files)
  if(snapshot.dependencies.length>0)return undefined
  const argument=incompleteArgument(sources,readSdk(),path,cursor,entry.file)
  return argument?{identity:identityFor(snapshot,entry,sources),file:path,argument}:undefined
}

// Only complete source edits. A recovered blank has different original
// and editor spans and must keep its separate verification path.
export async function prepareReferencePick(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  site:string,role:string,replacement:string,revision:string,selectiveSource?:PreparedPattern['selective']){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length||!authorized(authority,identity))return
  if(selectiveSource&&(!authorized({...identity,trusted:true},selectiveSource.identity)||!isDeepStrictEqual(table,selectiveSource.sourceObservationSites)
    ||!selectiveSource.sourceUniquePaths?.some(row=>row.site===site)))return
  const candidate=argumentEditCandidate(table,identity,sources,site,role,replacement)
  if(!candidate)return
  const proposed={...snapshot,revision,files:snapshot.files.map(({path})=>({path,text:candidate.sources.get(path)!}))}
  const next={...identityFor(proposed,entry,candidate.sources),trusted:true}
  const pattern=await preparePattern(proposed,entry,next,{canvasPreview:true,...(selectiveSource?{selective:true,selectiveObserveSource:true}:{})})
  const sites=selectiveSource?pattern.selective?.sourceObservationSites:pattern.sourceSites
  const edit=sites&&candidate.validate(sites)
  if(edit)return {edit,pattern,authority:next}
}

export function planSourceEdit(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  site:string,role:string,replacement:string){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length>0||!authorized(authority,identity))return undefined
  return planArgumentEdit(table,identity,sources,readSdk(),site,role,replacement)
}

export function planDraftEdit(prior:ExecutionIdentity,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  file:string,cursor:number,replacement:string){
  const sources=fileMap(snapshot.files),current=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length>0||!authorized(authority,current))return undefined
  return planIncompleteEdit(prior,current,sources,readSdk(),file,cursor,replacement)
}

export function inspectReferencePick(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,file:string,selection:Span){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length>0||!authorized(authority,identity)||!sources.has(file))return undefined
  return referencePickArgument(table,identity,file,selection)
}
export function referencePickExpressions(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  site:string,role:string,selected:SourceOutput,uses:readonly SourceUse[]){
  return prepareReferencePickResolver(table,snapshot,entry,authority,site,role)?.([selected],uses)[0]?.choices??[]
}

// A Pick owns this resolver only until its source, selection or request
// changes. Never cache selected geometry or reuse the roster as proof.
export function prepareReferencePickResolver(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  site:string,role:string,readPlan?:SelectivePlan){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length||!authorized(authority,identity))return
  const target=table.calls.find(c=>c.id===site),arg=target?.arguments.find(a=>a.role===role)
  if(!target||!arg)return
  const resolve=prepareScopedReferenceExpressions(table,identity,sources,readSdk(),target.file,arg.value.start)
  if(!resolve)return
  const held=table.pendingPicks?.some(p=>p.site===site),kind=privateReferenceCandidateKind(table,readPlan)
  return (selecteds:readonly SourceOutput[],uses:readonly SourceUse[])=>selecteds.map(selected=>{
    const bindings=applicableReferenceBindings(table,target,role,selected,uses,kind)
    const choices=bindings.length?[...resolve(bindings)].filter(c=>!held||c.sequentialInitialization)
      .sort((a,b)=>a.expression.length-b.expression.length||a.expression.localeCompare(b.expression)):[]
    return {selected,choices}
  }).filter(v=>v.choices.length)
}

export function referencePickExpressionRoster(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  site:string,role:string,selecteds:readonly SourceOutput[],uses:readonly SourceUse[]){
  return prepareReferencePickResolver(table,snapshot,entry,authority,site,role)?.(selecteds,uses)??[]
}

// Kept separate from the point roster. Angle-only targets are available
// for literal Step, but do not confer a pointer gesture.
export function inspectBezierDragRoster(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  selected:SourceOutput,inspections:readonly SourceInspection[],outputs:readonly SourceOutput[],geometry:BezierSelection['geometry']){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length||!authorized(authority,identity)||!authorized({...identity,trusted:true},table.identity))return []
  const proof=proveReusableCanvasParts(sources,entry,()=>numericWrapperProofFor(table,identity))
  return proof?certifiedBezierTargets(table,sources,proof,selected,inspections,{outputs,geometry}):[]
}

// Batch proof for the global draggable-target toggle. Index the actual
// accepted ledgers once so advertising handles does not compile per curve.
export function inspectBezierDragRosters(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  outputs:readonly SourceOutput[],inspections:readonly SourceInspection[],geometry:BezierSelection['geometry']){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length||!authorized(authority,identity)||!authorized({...identity,trusted:true},table.identity))return []
  const proof=proveReusableCanvasParts(sources,entry,()=>numericWrapperProofFor(table,identity))
  if(!proof)return []
  const calls=new Map<string,SourceSites['calls'][number][]>(),bySite=new Map<string,SourceOutput[]>(),byPath=new Map<string,SourceOutput[]>()
  const rows=new Map<string,SourceInspection[]>(),curves=new Map<string,BezierSelection['geometry'][number][]>(),fileHashes=new Map<string,string>()
  const add=<T>(map:Map<string,T[]>,key:string,value:T)=>{const lane=map.get(key)??[];lane.push(value);map.set(key,lane)}
  for(const call of table.calls)if(call.operation==='bezier')add(calls,call.id,call)
  for(const output of outputs){add(bySite,output.site,output);add(byPath,JSON.stringify(output.path),output)}
  for(const row of inspections)if(calls.has(row.target.site))add(rows,row.target.site,row)
  for(const item of geometry)add(curves,JSON.stringify(item.path),item)
  return outputs.flatMap(selected=>{
    const localCalls=calls.get(selected.site),key=JSON.stringify(selected.path)
    if(!localCalls||selected.projection!=='result'||curves.get(key)?.[0]?.kind!=='bezier')return []
    const relevant=[...new Set([...(bySite.get(selected.site)??[]),...(byPath.get(key)??[])])]
    const targets=certifiedBezierTargets({...table,calls:localCalls},sources,proof,selected,rows.get(selected.site)??[],
      {outputs:relevant,geometry:curves.get(key)??[]},undefined,fileHashes)
    return targets.filter(target=>target.writable.includes('length')).map(target=>({path:target.outputPath,handle:target.handle}))
  })
}

/** Read-only roster for the optional draggable-target overlay. The caller
 * supplies the current accepted Worker outputs, never a coordinate match.
 * Reuse the numeric drag admission proof once for the whole roster. The
 * actual drag still needs its own fresh baseline and commit verification. */
export function inspectNumericDragRoster(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  outputs:readonly SourceOutput[],inspections?:readonly SourceInspection[]):readonly (readonly string[])[]{
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length>0||!authorized(authority,identity)||!authorized({...identity,trusted:true},table.identity))return []
  const proof=proveReusableCanvasParts(sources,entry,()=>numericWrapperProofFor(table,identity))
  if(!proof)return []
  const targets=new Map(certifiedDragTargets(table,sources,proof,inspections).map(target=>[target.site,target]))
  const counts=new Map<string,number>(),sites=new Map<string,number>()
  for(const output of outputs){
    sites.set(output.site,(sites.get(output.site)??0)+1)
    const key=JSON.stringify(output.path)
    counts.set(key,(counts.get(key)??0)+1)
  }
  return outputs.flatMap(output=>{
    const target=targets.get(output.site)
    return target&&!('curveSide' in target)&&(!('station' in target)||sites.get(output.site)===1)&&(target.operation!=='polar'&&target.operation!=='tangentOffset'||sites.get(output.site)===1&&!(target.writable.length===1&&target.writable[0]==='angle'&&target.original.distance===0))&&counts.get(JSON.stringify(output.path))===1&&selectedDragTarget([target],output)
      ? [[...output.path]] : []
  })
}

// Copy is a read-only reference query. Return stable candidates and, only
// for an exact actual SDK value slot, candidates that require one complete
// hypothetical consuming evaluation. Share one lexical query for both.
export function referenceCopyCandidates(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  file:string,selection:Span,selected:SourceOutput,uses:readonly SourceUse[],readPlan?:SelectivePlan){
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(snapshot.dependencies.length>0||!authorized(authority,identity)||!sources.has(file))return {target:undefined, choices:[]}
  const kind=privateReferenceCandidateKind(table,readPlan)
  const target=referencePickArgument(table,identity,file,selection)
  if(target&&isEndpointOperation(target.call.operation)&&!endpointReferenceReady(table,target.call,target.argument.role,uses))return {target,choices:[]}
  if(target&&target.call.operation==='lineDistance'&&target.argument.role==='line'&&!scalarOperandAcceptsProducer(target.call.operation,target.argument.role,table.calls.find(c=>c.id===selected.site)?.operation??'',selected))return {target,choices:[]}
  if(target&&(sourceProducesScalar(target.call.operation)&&!completeScalarRosters(table,uses,false)||target.call.operation==='offsetLine'&&!completeOffsetRosters(table,uses,false)||target.call.operation==='between'&&!completeFixedConstructionUses(table,uses,'between',kind)||target.call.operation==='polarLine'&&!completeFixedConstructionUses(table,uses,'polarLine',kind)|| (sourceProducesScalar(target.call.operation)||target.call.operation==='offsetLine'||target.call.operation==='between'||target.call.operation==='polarLine')&&!uses.some(u=>u.target.site===target.call.id&&u.role===target.argument.role)))return {target,choices:[]}
  if(isTransform(table.calls.find(c=>c.id===selected.site)?.operation??'')){
    const result={...selected,projection:'result' as const}
    if(!referenceKind(table,selected,kind)||uses.filter(u=>u.role==='source'&&sameReferenceOccurrence(u.target,result)).length!==1)return {target,choices:[]}
  }
  const applicable=target?applicableReferenceBindings(table,target.call,target.argument.role,selected,uses,kind):[]
  if(target&&(isEndpointOperation(target.call.operation)||isTransform(target.call.operation))&&!applicable.length)return {target,choices:[]}
  const validConstructionBinding=directConstructionBindingValidator(table,uses,true)
  const bindings=(selected.bindings??[]).filter(b=>(validConstructionBinding(selected,b)||kind?.(selected)==='point'&&privatePairCenterBinding(table,b,kind))&&(b.totalCount===1||applicable.includes(b)))
  const declarations=new Map(table.bindings?.filter(b=>b.inspection!=='number').map(b=>[b.id,b])??[])
  const slots=target?uses.filter(u=>u.target.site===target.call.id&&u.role===target.argument.role):[]
  const alreadyConsumed=slots.length>0&&slots.every(u=>u.input&&sameReferenceOccurrence(u.input,selected))
  const currentReference=target&&sources.get(file)?.slice(target.argument.value.start,target.argument.value.end)
  const sdk=readSdk()
  const key=(value:{binding:string;members:readonly string[]})=>JSON.stringify([value.binding,value.members])
  const proposed=new Set(applicable.map(key))
  const choices=scopedReferenceExpressions(table,identity,sources,sdk,file,target?.argument.value.start??selection.start,bindings)
    .flatMap(candidate=>{
      const declaration=declarations.get(candidate.binding)
      if(!declaration)return []
      // A previously consumed exact reference is proven at the actual use,
      // even when the object or array later changes. Otherwise only a
      // sequential const binding or a directly frozen SDK result member
      // can prove stable membership without a complete proposal. A part
      // freezes its own properties, not arbitrary nested containers.
      const sdkInitializer=table.calls.find(call=>call.file===declaration.file
        &&call.call.start===declaration.initializer.start&&call.call.end===declaration.initializer.end)
      const pairMember=sdkInitializer!==undefined&&['split','edge','corner'].includes(sdkInitializer.operation)
        &&candidate.members.every(member=>!member.includes('.'))&&(validSourceProjection(sdkInitializer.operation,candidate.members.join('.'))||!!kind&&['split','edge'].includes(sdkInitializer.operation)&&['near.center','far.center','first.center','second.center'].includes(candidate.members.join('.')))
      // Aggregate transform returns frozen named/array containers and genuine
      // Parts throughout the actual result graph. A directly initialized
      // aggregate binding therefore retains its observed member path.
      const aggregateMember=selected.member!==undefined&&sdkInitializer!==undefined
        &&isTransform(sdkInitializer.operation)&&sdkInitializer.id===selected.site
        &&candidate.members.length>0
      const explicitPartMember=sdkInitializer?.operation==='part'&&sdkInitializer.explicitPart===true
        &&candidate.members.length>0&&candidate.members.every(member=>!(/^(0|[1-9][0-9]*)$/u.test(member)))
      const stableMember=pairMember||aggregateMember||explicitPartMember||!!(declaration.publicNamed&&publicNamedMember(declaration.publicNamed.part,candidate.members))||declaration.recordLiteral!==undefined&&literalRecordMemberKind(declaration.recordLiteral,candidate.members)===referenceKind(table,selected,kind)||candidate.members.length===0||candidate.members.length===1
        &&sdkInitializer!==undefined&&(sdkInitializer.operation==='part'||sourceProducesPath(sdkInitializer.operation)
          ||isTransform(sdkInitializer.operation)&&sdkInitializer.id===selected.site&&selected.pathKind!==undefined)
        &&!candidate.members.some(member=>/^(0|[1-9][0-9]*)$/u.test(member))
      const stable=alreadyConsumed&&candidate.expression===currentReference
        ||candidate.sequentialInitialization&&stableMember&&(!target
          ||!!planArgumentEdit(table,identity,sources,sdk,target.call.id,target.argument.role,candidate.expression))
      if(stable)return [{...candidate,requiresProposal:false}]
      if(target&&proposed.has(key(candidate)))return [{...candidate,requiresProposal:true}]
      return []
    })
    .sort((a,b)=>a.expression.length-b.expression.length||a.expression.localeCompare(b.expression))
  return {target,choices}
}

// Keep the non-evaluating query for callers that cannot run a proposal.
export function referenceCopyExpressions(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  file:string,offset:number,selected:SourceOutput,uses:readonly SourceUse[]){
  return referenceCopyCandidates(table,snapshot,entry,authority,file,{start:offset,end:offset},selected,uses)
    .choices.filter(candidate=>!candidate.requiresProposal)
    .map(({binding,members,expression,sequentialInitialization})=>({binding,members,expression,sequentialInitialization}))
}

export function inspectReferenceDraftHole(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,cursor:number){
  const old=fileMap(prior.files),fresh=fileMap(current.files),previous=identityFor(prior,entry,old),identity=identityFor(current,entry,fresh)
  if(prior.dependencies.length||current.dependencies.length||previous.projectId!==identity.projectId
    ||!authorized(authority,identity)||!authorized({...previous,trusted:true},table.identity))return undefined
  return referenceDraftHole(table,old,fresh,file,cursor)
}

// One prior private publication, one pre-existing reference value removed.
// The actual current graph must be exactly the old graph except whitespace
// replacing that argument. No inserted call, shorthand, or partial ledger.
export function inspectPrivateReferenceDraftRemoval(plan:SelectivePlan,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string){
  const table=plan.sourceObservationSites
  if(!table||plan.motion||!authorized({...inspectPatternIdentity(prior,entry),trusted:true},plan.identity)||
    !isDeepStrictEqual(table.identity,plan.identity))return
  const old=prior.files.find(source=>source.path===file)?.text,fresh=current.files.find(source=>source.path===file)?.text
  if(old===undefined||fresh===undefined||old===fresh)return
  let at=0
  while(at<old.length&&at<fresh.length&&old[at]===fresh[at])at++
  const hole=inspectReferenceDraftHole(table,prior,current,entry,authority,file,at)
  if(!hole||hole.argument.shorthand||!plan.sourceUniquePaths?.some(row=>row.site===hole.target.id)||table.pendingPicks?.some(row=>row.site===hole.target.id))return
  return hole
}
export async function preparePrivateDraftReference(plan:SelectivePlan,prior:PatternSnapshot,draft:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,cursor:number,replacement:string,revision:string){
  const removed=inspectPrivateReferenceDraftRemoval(plan,prior,draft,entry,authority,file)
  const sites=plan.sourceObservationSites
  if(!removed||!sites)return
  const hole=inspectReferenceDraftHole(sites,prior,draft,entry,authority,file,cursor)
  if(!hole||hole.target.id!==removed.target.id||hole.argument.role!==removed.argument.role||hole.whitespace!==removed.whitespace)return
  const old=fileMap(prior.files),current=fileMap(draft.files),identity=identityFor(prior,entry,old)
  const offset=cursor-hole.argument.value.start
  const candidate=argumentEditCandidate(sites,identity,old,hole.target.id,hole.argument.role,replacement,
    {before:hole.whitespace.slice(0,offset),after:hole.whitespace.slice(offset)})
  const text=current.get(file)
  if(!candidate||text===undefined||candidate.sources.size!==current.size||
    [...current].some(([name,source])=>candidate.sources.get(name)!==(name===file?source.slice(0,cursor)+replacement+source.slice(cursor):source)))return
  const proposed={...draft,revision,files:draft.files.map(({path})=>({path,text:candidate.sources.get(path)!}))}
  const next={...identityFor(proposed,entry,candidate.sources),trusted:true}
  const pattern=await preparePattern(proposed,entry,next,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const after=pattern.selective?.sourceObservationSites,edit=after&&candidate.validate(after)
  if(!edit||!pattern.selective?.sourceUniquePaths?.some(row=>row.site===hole.target.id))return
  return {edit,write:{file,range:{start:cursor,end:cursor},oldText:'',newText:replacement},pattern,authority:next}
}



function freshDraftContext(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,authority:ExecutionAuthority){
  const previous=fileMap(prior.files),sources=fileMap(current.files),old=identityFor(prior,entry,previous),identity=identityFor(current,entry,sources)
  if(prior.dependencies.length||current.dependencies.length||old.projectId!==identity.projectId
    ||!authorized(authority,identity)||!authorized({...old,trusted:true},table.identity))return undefined
  return {previous,sources,old,identity}
}
// Reuse the compiler's own exact role proof during one explicit Pick.
// This avoids reparsing all blank variants for each selection and commit.
// A foreign or stale proof is not accepted merely from its shape.
const freshDraftProofs=new WeakMap<FreshReferenceDraft,{old:ExecutionIdentity;current:ExecutionIdentity;selection:Span;draft:FreshReferenceDraft}>()
function draftForContext(context:NonNullable<ReturnType<typeof freshDraftContext>>,file:string,selection:Span,proof?:FreshReferenceDraft){
  if(!proof)return freshReferenceDraft(context.previous,context.sources,context.identity,readSdk(),file,selection)
  const receipt=freshDraftProofs.get(proof)
  return receipt&&proof.file===file&&receipt.selection.start===selection.start&&receipt.selection.end===selection.end
    &&authorized({...context.old,trusted:true},receipt.old)&&authorized({...context.identity,trusted:true},receipt.current)?receipt.draft:undefined
}
export function inspectFreshReferenceDraft(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,selection:Span){
  const context=freshDraftContext(table,prior,current,entry,authority)
  const draft=context&&draftForContext(context,file,selection)
  if(context&&draft)freshDraftProofs.set(draft,{old:context.old,current:context.identity,selection:{...selection},draft:structuredClone(draft)})
  return draft
}
const retainedExistingDrafts=new WeakMap<readonly ExistingDraftChange[],{old:ExecutionIdentity;fingerprint:string;changes:readonly ExistingDraftChange[]}>()
export function inspectExistingReferenceDraft(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,selection:Span,retained?:readonly ExistingDraftChange[]){
  const context=freshDraftContext(table,prior,current,entry,authority)
  if(!context)return undefined
  const receipt=retained&&retainedExistingDrafts.get(retained)
  if(retained&&(!receipt||receipt.fingerprint!==context.identity.sourceFingerprint||!authorized({...context.old,trusted:true},receipt.old)))return undefined
  const draft=existingReferenceDraft(table,context.previous,context.sources,context.identity,readSdk(),file,selection,receipt?.changes)
  if(draft)freshDraftProofs.set(draft,{old:context.old,current:context.identity,selection:{...selection},draft:structuredClone(draft)})
  return draft
}
export function freshReferenceExpressions(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,selection:Span,selected:SourceOutput,proof?:FreshReferenceDraft,uses:readonly SourceUse[]=[]){
  const context=freshDraftContext(table,prior,current,entry,authority)
  const draft=context&&draftForContext(context,file,selection,proof)
  if(!context||!draft||referenceKind(table,selected)!==draft.selected.referenceKind)return []
  const bindings=draft.existing?applicableReferenceBindings(table,draft.existing.target,draft.selected.role,selected,uses)
    :(selected.bindings??[]).filter(b=>b.count===1&&b.totalCount===1)
  const anchor=draft.existing?.target.arguments.find(a=>a.role===draft.selected.role)?.value.start??draft.insertion.start
  return [...scopedReferenceExpressions(table,context.old,context.previous,readSdk(),file,anchor,bindings)]
    .filter(c=>draft.holes.length===1||c.sequentialInitialization&&!c.members.some(member=>/^(0|[1-9][0-9]*)$/u.test(member)))
    .sort((a,b)=>a.expression.length-b.expression.length||a.expression.localeCompare(b.expression))
}
export function freshReferenceExpressionRoster(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,selection:Span,selecteds:readonly SourceOutput[],proof?:FreshReferenceDraft,uses:readonly SourceUse[]=[]){
  const context=freshDraftContext(table,prior,current,entry,authority)
  const draft=context&&draftForContext(context,file,selection,proof)
  if(!context||!draft)return []
  const bindingRoster=selecteds.filter(selected=>referenceKind(table,selected)===draft.selected.referenceKind).map(selected=>({
    selected,bindings:draft.existing?applicableReferenceBindings(table,draft.existing.target,draft.selected.role,selected,uses)
      :(selected.bindings??[]).filter(b=>b.count===1&&b.totalCount===1)
  })).filter(v=>v.bindings.length)
  if(!bindingRoster.length)return []
  const anchor=draft.existing?.target.arguments.find(a=>a.role===draft.selected.role)?.value.start??draft.insertion.start
  const resolve=prepareScopedReferenceExpressions(table,context.old,context.previous,readSdk(),file,anchor)
  if(!resolve)return []
  return bindingRoster.map(({selected,bindings})=>({selected,choices:[...resolve(bindings)]
    .filter(c=>draft.holes.length===1||c.sequentialInitialization&&!c.members.some(member=>/^(0|[1-9][0-9]*)$/u.test(member)))
    .sort((a,b)=>a.expression.length-b.expression.length||a.expression.localeCompare(b.expression))})).filter(v=>v.choices.length)
}

export function planFreshReference(table:SourceSites,prior:PatternSnapshot,current:PatternSnapshot,entry:Entry,
  authority:ExecutionAuthority,file:string,selection:Span,candidate:ReferenceExpression,proof?:FreshReferenceDraft){
  const context=freshDraftContext(table,prior,current,entry,authority)
  const draft=context&&draftForContext(context,file,selection,proof)
  const plan=context&&draft&&planFreshReferenceEdit(table,context.previous,context.sources,context.identity,readSdk(),file,selection,candidate,draft)
  if(context&&plan?.changes&&!plan.completed){
    const text=context.sources.get(file)!
    const edit=plan.write
    const patched=new Map(context.sources).set(file,text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end))
    retainedExistingDrafts.set(plan.changes,{old:context.old,fingerprint:sourceFingerprint(patched),changes:structuredClone(plan.changes)})
  }
  return plan
}

// Authoring-only source query; never initializes or evaluates the Worker.
export {mayAddReturnGeometry,returnGeometryTargetSpans,namedObjectContextSpans,sourceRosterContextSpans} from './source-sites.ts'

import {returnGeometryCandidates,planReturnGeometryAddition,inspectNamedObjectAddition as inspectNamedObjectAdditionSource,planNamedObjectAddition,inspectNamedObjectMemberEdit as inspectNamedObjectMemberEditSource,planNamedObjectMemberEdit} from './source-sites.ts'
export function inspectReturnGeometry(snapshot:PatternSnapshot,file:string,offset:number){
  return returnGeometryCandidates(fileMap(snapshot.files),readSdk(),file,offset)
}
export function inspectNamedObjectAddition(snapshot:PatternSnapshot,file:string,selections:readonly import('./source-sites.ts').Span[],onRefusal?:(reason:import('./source-sites.ts').NamedObjectAdditionRefusal)=>void){
  return inspectNamedObjectAdditionSource(fileMap(snapshot.files),readSdk(),file,selections,onRefusal)
}
export function proposeNamedObjectAddition(snapshot:PatternSnapshot,file:string,selections:readonly import('./source-sites.ts').Span[],target:number,selected:readonly string[],inspection?:import('./source-sites.ts').NamedObjectAdditionInspection){
  return planNamedObjectAddition(fileMap(snapshot.files),readSdk(),file,selections,target,selected,inspection)
}
export function inspectNamedObjectMemberEdit(snapshot:PatternSnapshot,file:string,selection:import('./source-sites.ts').Span){
  return inspectNamedObjectMemberEditSource(fileMap(snapshot.files),readSdk(),file,selection)
}
export function proposeNamedObjectMemberEdit(snapshot:PatternSnapshot,file:string,selection:import('./source-sites.ts').Span,selected:readonly string[],inspection:import('./source-sites.ts').NamedObjectMemberEditInspection){
  return planNamedObjectMemberEdit(fileMap(snapshot.files),readSdk(),file,selection,selected,inspection)
}
export function proposeReturnGeometry(snapshot:PatternSnapshot,file:string,offset:number,selected:readonly string[]){
  return planReturnGeometryAddition(fileMap(snapshot.files),readSdk(),file,offset,selected)
}

import { coordinatePointPlan,coordinatePointSourceSites,coordinateCreationScope,coordinatePointPlanLane } from './coordinate-point.ts'
import type { CoordinatePointEvidence, CoordinatePointInsertionAnchor, CoordinatePointPlan } from './coordinate-point.ts'
export type { CoordinatePointEvidence, CoordinatePointInsertionAnchor, CoordinatePointPlan } from './coordinate-point.ts'
export { verifyCoordinatePointCreation,verifyPrivateCoordinatePointTransport } from './coordinate-point.ts'

export function planCoordinatePointCreation(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  accepted:CoordinatePointEvidence,x:number,y:number,anchor?:CoordinatePointInsertionAnchor,nextRevision=snapshot.revision,previousPlan?:CoordinatePointPlan):CoordinatePointPlan|undefined{
  if(snapshot.dependencies.length||!Number.isFinite(x)||!Number.isFinite(y)||!authorized(authority,table.identity))return undefined
  const sources=fileMap(snapshot.files)
  if(!authorized(authority,identityFor(snapshot,entry,sources)))return undefined
  return coordinatePointPlan(table,snapshot,sources,readSdk(),accepted,x,y,anchor,nextRevision,previousPlan)
}

import {privateCreationPlan} from './selective-point-creation.ts'

// Initial private authoring planner uses the same exact source insertions,
// but the candidate is always a fresh private selective compilation. No
// ordinary SourceSites receipt can be returned by this lane.
export function planSelectiveCoordinatePointCreation(plan:SelectivePlan,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  accepted:CoordinatePointEvidence,x:number,y:number,anchor?:CoordinatePointInsertionAnchor,nextRevision=snapshot.revision,previousPlan?:CoordinatePointPlan){
  const compiled=readPrograms.get(plan),sites=plan.sourceObservationSites
  if(!privateCreationPlan(plan)||!compiled||!sites||snapshot.dependencies.length||!Number.isFinite(x)||!Number.isFinite(y)||nextRevision===snapshot.revision||
    previousPlan&&coordinatePointPlanLane(previousPlan)!=='private')return
  const sources=fileMap(snapshot.files),identity=identityFor(snapshot,entry,sources)
  if(!authorized(authority,identity)||!authorized(authority,compiled.identity)||!authorized(authority,plan.identity)||!authorized(authority,sites.identity)||
    sources.size!==compiled.sources.size||[...sources].some(([file,text])=>compiled.sources.get(file)!==text))return
  const creation=coordinatePointPlan(sites,snapshot,sources,readSdk(),accepted,x,y,anchor,nextRevision,previousPlan,'private')
  if(!creation)return
  const scope=coordinateCreationScope(creation)
  if(!scope||!plan.sourceObservationSites.calls.some(call=>call.id===scope.root&&call.explicitPart))return
  return creation
}
export async function prepareSelectiveCoordinatePointCreation(plan:CoordinatePointPlan,entry:Entry,authority:ExecutionAuthority){
  if(coordinatePointPlanLane(plan)!=='private')throw Error('Private coordinate point compiler proof is stale')
  const scope=coordinateCreationScope(plan)
  if(!scope)throw Error('Private coordinate point compiler proof is stale')
  const pattern=await preparePatternOwned(plan.snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true},plan)
  if(!pattern.selective||!privateCreationPlan(pattern.selective)||pattern.sourceSites)throw Error('Private coordinate point candidate scope is not certified')
  return {pattern,scope}
}

export function prepareCoordinatePointCreation(plan:CoordinatePointPlan,entry:Entry,authority:ExecutionAuthority):Promise<PreparedPattern>{
  if(coordinatePointPlanLane(plan)==='private')return Promise.reject(Error('Private coordinate point plan cannot prepare ordinary Source authority'))
  return preparePatternOwned(plan.snapshot,entry,authority,{canvasPreview:true},plan)
}

import { conversionPlan } from './point-conversion.ts'
import type { PointConversionEvidence, PointOperation } from './point-conversion.ts'
export type { PointConversionEvidence, PointConversionPlan, PointOperation } from './point-conversion.ts'
export { verifyPointConversion } from './point-conversion.ts'

export function planPointConversion(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  accepted:PointConversionEvidence,file:string,selection:Span,to:PointOperation,module?:WebAssembly.Module,observed?:SourceOutput){
  if(snapshot.dependencies.length||!authorized(authority,table.identity))return
  const sources=fileMap(snapshot.files)
  if(!authorized(authority,identityFor(snapshot,entry,sources)))return
  return conversionPlan(table,snapshot,sources,readSdk(),accepted,file,selection,to,module,observed)
}

import { baseChoices } from './base-conversion.ts'
import type { BaseSelection } from './base-conversion.ts'
export type { BaseSelection, BaseCandidate, BaseConversionPlan } from './base-conversion.ts'
export { planBaseConversion, verifyBaseConversion, absolutePointBaseTargetOffer } from './base-conversion.ts'

export function pointConversionBaseCandidates(table:SourceSites,snapshot:PatternSnapshot,entry:Entry,authority:ExecutionAuthority,
  accepted:PointConversionEvidence,selection:BaseSelection,to:'offset'|'polar',module?:WebAssembly.Module){
  if(snapshot.dependencies.length||!authorized(authority,table.identity))return
  const sources=fileMap(snapshot.files)
  if(!authorized(authority,identityFor(snapshot,entry,sources)))return
  return baseChoices(table,snapshot,sources,readSdk(),accepted,selection,to,module)
}

// Menu availability is a cheap projection of an already accepted source table;
// executing a conversion still requires its complete native evidence receipt.
export { selectedCall as pointConversionSourceSite } from './point-conversion.ts'

// Host-private saved formal drawing computation. Exposed by the packaged
// compiler so the eventual output-plan owner can keep author analysis and
// opaque preparation receipts in the same compiler instance as Canvas.
// Nothing in this API grants physical output permission.
export {discoverFormalOutput,prepareFormalComputation,currentFormalComputation,formalComputationAuthority} from './formal-output.ts'

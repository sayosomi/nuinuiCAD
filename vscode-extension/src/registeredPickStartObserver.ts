import type { vi } from "vitest";
import type { ExtensionToVscodeMessage } from "../../src/vscode/protocol";
import { isCanonicalReferencePickReference, isValidNumericReferencePickCandidate } from "../../src/vscode/referencePickProtocol";
import { isNumericComputedGeometryProperty } from "../../src/geometry/numericExpressions";
import { isComputedGeometryPublicationShape } from "../../src/geometry/evaluationPayload";
import { referencePickCandidateReferences } from "../../src/vscode/referencePickCanvasSession";
import { referencePickReferenceKey, type CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import { referencePickDraftProjectionIsCurrent } from "../../src/model/referencePickSession";
import { referencePickGraphFreshness } from "../../src/vscode/referencePickGraphSnapshot";

type FixtureMock=ReturnType<typeof vi.fn>;
type Start = Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>;
type ExpectedSource = { documentUri:string; documentVersion:number; normalizedSource:string; isCurrent:()=>boolean };
export type RegisteredPickStartOptions={requireGraphSnapshot?:boolean};

type Registration = {
  postMessage: FixtureMock;
  showErrorMessage: FixtureMock;
  run:()=>unknown;
  registerCleanup:(cleanup:()=>void)=>()=>void;
  expectedSource?:ExpectedSource;
  options?:RegisteredPickStartOptions;
};

// Each panel owns one native feature's increasing request sequence. History
// can be cleared between commands; retain only the previous numeric epoch,
// weakly keyed by the actual transport mock (no request or fixture retention).
const lastObservedRequestId=new WeakMap<FixtureMock,number>();

const isPickPublication=(message:unknown):message is Start|Extract<ExtensionToVscodeMessage,{type:"referencePickCancelRequest"}>=>
  !!message&&typeof message==="object"&&"type" in message&&
  (message.type==="referencePickStartRequest"||message.type==="referencePickCancelRequest");

const validId=(id:unknown):id is number=>Number.isSafeInteger(id)&&Number(id)>0;

const errorMessage=(error:unknown)=>error instanceof Error?error.message:String(error);

// Structural wire checks only: candidate eligibility and the real Canvas
// readiness decision remain owned by the product, not this test observer.
type Graph=NonNullable<Start["graphSnapshot"]>;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const text=(value:unknown):value is string=>typeof value==="string"&&value.length>0;
const validInterface=(value:unknown)=>value==="point"||value==="line"||value==="path";
const reference=(value:unknown)=>record(value)&&isCanonicalReferencePickReference(value as Parameters<typeof isCanonicalReferencePickReference>[0]);
const arrayOf=(value:unknown,check:(item:unknown)=>boolean)=>Array.isArray(value)&&Array.from(value).every(check);
const points=(value:unknown)=>record(value)&&value.kind==="point"&&isComputedGeometryPublicationShape(value);
const derivedAnchor=(value:unknown)=>record(value)&&value.mode==="derived"&&text(value.elementId)&&text(value.pointKey);
const numericValue=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)||record(value)&&value.kind==="expression"&&typeof value.expression==="string";
const pointAnchor=(value:unknown)=>record(value)&&(
  value.mode==="reference"&&text(value.pointId)||derivedAnchor(value)||
  value.mode==="coordinate"&&numericValue(value.x)&&numericValue(value.y)||
  value.mode==="geometryValue"&&record(value.occurrence)&&text(value.occurrence.sourceStatementId)&&arrayOf(value.occurrence.instancePath,text));
const subgeometry=(value:unknown)=>record(value)&&(value.kind==="body"||value.kind==="point"&&derivedAnchor(value.anchor));
const properties=(value:unknown)=>arrayOf(value,isNumericComputedGeometryProperty);
const hover=(value:unknown)=>record(value)&&text(value.candidateElementId)&&reference(value.reference)&&
  (value.numericSubgeometry===undefined||subgeometry(value.numericSubgeometry));
const option=(value:unknown)=>record(value)&&typeof value.label==="string"&&reference(value.reference)&&(
  value.kind==="geometry"||
  value.kind==="point"&&pointAnchor(value.anchor)&&points(value.point)||
  value.kind==="numericProperty"&&subgeometry(value.subgeometry)&&properties(value.properties)&&
    Array.isArray(value.properties)&&value.properties.length>0&&(value.point===undefined||points(value.point)));
const candidate=(value:unknown,allowUnidentifiable=false)=>{
  if(!record(value)||!text(value.elementId)||!validInterface(value.actualGeometryInterface)||
      !arrayOf(value.options,option)||!Array.isArray(value.options)||
      (value.geometry!==undefined&&!isComputedGeometryPublicationShape(value.geometry)))return false;
  if(value.options.length>0)return true;
  // The product explicitly retains unidentifiable rendered rows in Browse.
  // It does not make them selectable and the target-bound browse merge skips
  // rows with no options. Accept only that variant, not empty target rows.
  return allowUnidentifiable&&record(value.geometry)&&value.geometry.elementId===value.elementId&&
    record(value.authority)&&value.authority.status==="unidentifiable"&&text(value.authority.reason);
};
const numericCandidate=(value:unknown)=>record(value)&&reference(value.reference)&&properties(value.properties)&&
  isValidNumericReferencePickCandidate(value as Parameters<typeof isValidNumericReferencePickCandidate>[0]);

const sameReferences=(left:readonly CanonicalGeometrySourceReference[],right:readonly CanonicalGeometrySourceReference[]) =>
  left.length===right.length&&left.every((ref,index)=>referencePickReferenceKey(ref)===referencePickReferenceKey(right[index]!));

const coherentSessionStructure=(graph:Graph):boolean=>{
  const {session,result}=graph;
  const draft=session.draft, provenance=session.snapshot, receipt=result.snapshot;
  if(!record(draft)||draft.status!=="active"||!validInterface(draft.expectedGeometryInterface)||
      !arrayOf(draft.draftReferences,reference)||!referencePickDraftProjectionIsCurrent(draft)||
      (draft.hover!==null&&!hover(draft.hover))||
      !provenance||!receipt||provenance.sourceRevision!==receipt.sourceRevision||
      provenance.graphRevision!==receipt.graphRevision||provenance.matchesCurrentSource!==receipt.matchesCurrentSource||
      typeof provenance.matchesCurrentSource!=="boolean"||provenance.origin!==receipt.origin||
      !["current","pinned","temporary-extract","independent-prefix"].includes(provenance.origin))return false;
  const target=session.mode==="browse"?{
    expectedGeometryInterface:"path",role:"geometry",multiplicity:"single",selectionCount:undefined,numericProperty:undefined
  }:session.target;
  if(!target||draft.expectedGeometryInterface!==target.expectedGeometryInterface||draft.role!==target.role||
      draft.multiplicity!==target.multiplicity||
      draft.selectionCount?.min!==target.selectionCount?.min||draft.selectionCount?.max!==target.selectionCount?.max||
      !["geometry","endpoint","numericPropertyBase"].includes(draft.role)||!["single","multiple"].includes(draft.multiplicity))return false;
  if(target.selectionCount===undefined?draft.selectionCount!==undefined:
      !record(draft.selectionCount)||!Number.isSafeInteger(draft.selectionCount.min)||draft.selectionCount.min<0||
      (draft.selectionCount.max!==undefined&&(!Number.isSafeInteger(draft.selectionCount.max)||draft.selectionCount.max<draft.selectionCount.min)))return false;
  const occurrenceCount=session.orderedOccurrences;
  if(JSON.stringify(occurrenceCount)!==JSON.stringify(result.orderedOccurrences))return false;
  if(occurrenceCount!==undefined&&(!record(occurrenceCount)||session.mode==="browse"||
      target.multiplicity!=="multiple"||!Number.isSafeInteger(occurrenceCount.min)||occurrenceCount.min<1||
      (occurrenceCount.max!==undefined&&(!Number.isSafeInteger(occurrenceCount.max)||occurrenceCount.max<occurrenceCount.min))))return false;
  const numeric=draft.numericProperty;
  if(target.numericProperty){
    if(!record(numeric)||!record(numeric.target)||numeric.target.kind!==target.numericProperty.kind||
       !["geometrySelection","propertySelection","draft"].includes(numeric.stage)||
       !properties(numeric.properties)||(numeric.selectedGeometry!==null&&!hover(numeric.selectedGeometry))||
       (numeric.draft!==null&&(!record(numeric.draft)||!text(numeric.draft.candidateElementId)||
         !reference(numeric.draft.reference)||!isNumericComputedGeometryProperty(numeric.draft.property))))return false;
    if(numeric.stage==="geometrySelection"?numeric.selectedGeometry!==null||numeric.draft!==null||numeric.properties.length!==0:
        numeric.selectedGeometry===null||numeric.properties.length===0||
        (numeric.stage==="draft"?numeric.draft===null||!numeric.properties.includes(numeric.draft.property):numeric.draft!==null))return false;
  }else if(numeric!==null)return false;
  return arrayOf(session.candidates,value=>candidate(value,session.mode==="browse"))&&
    (session.browseCandidates===undefined||arrayOf(session.browseCandidates,value=>candidate(value)))&&
    arrayOf(result.candidateReferences,reference)&&
    (result.browseReferences===undefined||arrayOf(result.browseReferences,reference))&&
    (result.numericCandidates===undefined||arrayOf(result.numericCandidates,numericCandidate))&&
    (result.browseNumericCandidates===undefined||arrayOf(result.browseNumericCandidates,numericCandidate))&&
    (session.retainedImmutableReferences===undefined||arrayOf(session.retainedImmutableReferences,reference))&&
    (result.retainedImmutableReferences===undefined||arrayOf(result.retainedImmutableReferences,reference))&&
    // This is consistency of the producer's own projection, not eligibility:
    // Browse rows can be unidentifiable and contribute no reference choice.
    sameReferences(result.candidateReferences,session.mode==="browse"?[]:referencePickCandidateReferences(session.candidates))&&
    (result.browseReferences===undefined||sameReferences(result.browseReferences,
      referencePickCandidateReferences(session.mode==="browse"?session.candidates:session.browseCandidates??session.candidates)))&&
    sameReferences(result.retainedImmutableReferences??[],session.retainedImmutableReferences??[]);
};

/** Observe the actual forwarded, newly published request and invocation outcome.
 * A command may return before its native proof; publication can also occur
 * synchronously or reentrantly inside transport. The enclosing test owns the
 * only deadline, including when the command itself never settles. */
export const observeRegisteredPickStart=({
  postMessage,showErrorMessage,run,registerCleanup,expectedSource,options
}:Registration):Promise<Start>=>{
  const originalPost=postMessage.getMockImplementation() as ((...args:unknown[])=>unknown)|undefined;
  const originalError=showErrorMessage.getMockImplementation() as ((...args:unknown[])=>unknown)|undefined;
  let previous=lastObservedRequestId.get(postMessage)??0;
  for(const [message] of postMessage.mock.calls){
    if(isPickPublication(message)&&validId(message.requestId))previous=Math.max(previous,message.requestId);
  }
  lastObservedRequestId.set(postMessage,previous);
  let settled=false,commandDone=false,transportDone=false;
  let request:Start|undefined;
  let resolve!: (request:Start)=>void;
  let reject!: (error:Error)=>void;
  let releaseCleanup=()=>{};
  const result=new Promise<Start>((ok,fail)=>{resolve=ok;reject=fail;});
  // A timed-out test may cease awaiting its fixture before cleanup runs.
  // Attach a rejection consumer without changing the promise returned to it.
  void result.catch(()=>{});

  const finish=(error?:Error)=>{
    if(settled)return;
    settled=true;
    releaseCleanup();
    // mockImplementation accepts undefined to recover a plain vi.fn; do not
    // reset the mock (that would destroy the actual publication/call oracle).
    if(postMessage.getMockImplementation()===observePost)postMessage.mockImplementation(originalPost!);
    if(showErrorMessage.getMockImplementation()===observeError)showErrorMessage.mockImplementation(originalError!);
    if(error)reject(error);
    else resolve(request!);
  };
  const fail=(message:string)=>finish(Error(message));
  const current=()=>!expectedSource||expectedSource.isCurrent();
  const maybeFinish=()=>{
    if(!request||!commandDone||!transportDone||settled)return;
    if(!current()){fail("Source changed before Pick start publication completed");return;}
    finish();
  };
  const invalidStart=(message:Start):string|null=>{
    if(!validId(message.requestId)||typeof message.documentUri!=="string"||!message.documentUri||
        !Number.isSafeInteger(message.documentVersion)||message.documentVersion<0||
        !Number.isSafeInteger(message.normalizedSourceOffset)||message.normalizedSourceOffset<0)
      return "Invalid registered Pick start identity";
    if(message.mode!==undefined&&message.mode!=="target-bound"&&message.mode!=="browse")
      return "Invalid registered Pick start mode";
    if(expectedSource&&(!current()||message.documentUri!==expectedSource.documentUri||
        message.documentVersion!==expectedSource.documentVersion))
      return "Pick start publication does not own the current Source";
    const source=expectedSource?.normalizedSource??message.graphSnapshot?.source?.normalizedSource;
    if(typeof source==="string"&&message.normalizedSourceOffset>source.length)
      return "Pick start offset is outside the current Source";
    if(message.mode==="browse"?message.targetProof!==null:!message.targetProof)
      return "Pick start publication has incompatible target proof";
    const graph=message.graphSnapshot;
    if(!graph)return options?.requireGraphSnapshot?"Expected a registered Pick graph snapshot":null;
    try{
      if(typeof source!=="string"||typeof graph.rootDocumentId!=="string"||!graph.rootDocumentId||
          !Number.isSafeInteger(graph.graphRevision)||graph.graphRevision<0||
          !Number.isSafeInteger(graph.source?.sourceRevision)||graph.source.sourceRevision<0||
          graph.result?.type!=="referencePickResult"||graph.result.status!=="started"||
          !Array.isArray(graph.result.candidateReferences)||!Array.isArray(graph.session?.candidates)||
          graph.session.mode!==(message.mode??"target-bound")||!coherentSessionStructure(graph))
        return "Invalid registered Pick graph publication";
      // Reuse the product's request/proof/source/graph consistency check.
      // This test observer has no independently presented Canvas graph; a
      // coherent publication therefore defers, rather than proving UI ready.
      if(referencePickGraphFreshness(message,source,undefined)!=="defer")
        return "Invalid registered Pick graph publication";
    }catch{
      // An untyped mock call can be structurally malformed, including a
      // nested proof. Reject it without throwing from the intercepted wire.
      return "Invalid registered Pick graph publication";
    }
    return null;
  };
  function observePost(this:unknown,...args:unknown[]){
    const message=args[0];
    const fresh=isPickPublication(message)&&(!validId(message.requestId)||message.requestId>previous);
    const isStart=fresh&&message.type==="referencePickStartRequest";
    if(fresh&&validId(message.requestId))lastObservedRequestId.set(postMessage,
      Math.max(lastObservedRequestId.get(postMessage)??0,message.requestId));
    // Reserve the identity before forwarding. The underlying transport
    // may synchronously post cancellation or another start.
    if(!settled&&isStart){
      const reason=invalidStart(message);
      if(reason)fail(reason);
      else if(request)fail("Multiple new Pick start publications for one invocation");
      else request=message;
    }
    if(!settled&&fresh&&message.type==="referencePickCancelRequest"){
      if(!request||request.requestId===message.requestId)
        fail("Pick cancelled before publication completed");
      else fail("Unexpected new Pick cancellation during publication");
    }
    let sent:unknown;
    try{sent=originalPost?.apply(this,args);}
    catch(error){
      if(isStart)fail("Pick start transport error: "+errorMessage(error));
      throw error;
    }
    if(isStart&&!settled){
      // Observe the acknowledgement while returning the original result to
      // the actual producer unchanged (including synchronous booleans).
      void Promise.resolve(sent).then(delivered=>{
        if(settled)return;
        if(delivered!==true){fail("Pick start transport did not deliver publication");return;}
        transportDone=true;maybeFinish();
      },error=>fail("Pick start transport error: "+errorMessage(error)));
    }else if(isStart){
      // A reentrant cancellation or malformed frame can settle before the
      // original transport promise resolves/rejects.
      void Promise.resolve(sent).catch(()=>{});
    }
    return sent;
  }
  function observeError(this:unknown,...args:unknown[]){
    fail("Pick refused before publication: "+String(args[0]));
    return originalError?.apply(this,args);
  }
  postMessage.mockImplementation(observePost);
  showErrorMessage.mockImplementation(observeError);
  releaseCleanup=registerCleanup(()=>fail("Registered fixture finished before Pick start publication and command completion"));
  if(settled)releaseCleanup();
  // Observe both success and rejection even after publication/cleanup has
  // terminated the observer; never leave a command's asynchronous failure
  // as an unhandled rejection.
  void Promise.resolve().then(()=>settled?undefined:run()).then(outcome=>{
    if(settled)return;
    if(outcome===false){fail("Pick command refused invocation");return;}
    commandDone=true;maybeFinish();
  },error=>fail("Pick command error: "+errorMessage(error)));
  return result;
};

import { compileDslDocument, sourceInterpretationFor, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { applyLineSplices, buildExactRenameSplices, compileSameGraphSourceCandidate,
  isLastGoodDslDocument, relativePathStationSourceProofFor, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { resolveRelativePathStation } from "../../src/geometry/relativePathStationInput";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { stepRelativePathStationDrag, type RelativePathStationDragState } from "../../src/model/relativePathStationDrag";
import { referencePickEvaluationWire } from "./referencePickGraphEvaluationReuse";
import { successfulFormalFrameMatchesAuthoring } from "../../src/geometry/extractFailureIsolation";
import { normalizedSourceFor, rawOffsetFromNormalized } from "./sourceOffsetAdapter";

export type RelativePathStationSample={dx:number;dy:number};

/** The local Webview and language service assign distinct stable IDs. Rebind
 * the exact current authored program to the formal request's identity table,
 * then compare the entire ordinary native input. Never infer correspondence
 * from names or positions of evaluated shapes. Only the drag opening pays
 * this compile; no second evaluation is needed. */
export const proveLocalRelativePathFormalInput=(args:{
  authority:LastGoodDslDocument; rawSource:string; sourceRevision:number;
  statementIds:readonly (readonly [number,string])[]; formalInput:unknown;formalPayload?:EvaluationPayload;
})=>{
  const {authority,rawSource,sourceRevision,statementIds,formalInput,formalPayload}=args;
  const source=normalizedSourceFor(rawSource);
  if(authority.spans.sourceMap.source!==source||!Number.isSafeInteger(sourceRevision)||sourceRevision<0||
     authority.statements.some(statement=>statement.kind==="import"||statement.kind==="fileReExport")||
     !Array.isArray(statementIds)||statementIds.length!==authority.statementMap.statementIdByStatementIndex?.size)return null;
  const ids=new Map<number,string>();
  const distinct=new Set<string>();
  for(const pair of statementIds){
    if(!Array.isArray(pair)||pair.length!==2||!Number.isSafeInteger(pair[0])||typeof pair[1]!=="string"||!pair[1]||
       !authority.statementMap.statementIdByStatementIndex?.has(pair[0])||ids.has(pair[0])||distinct.has(pair[1]))return null;
    ids.set(pair[0],pair[1]);distinct.add(pair[1]);
  }
  const wire=referencePickEvaluationWire(formalInput);
  if(wire===null)return null;
  const match=(compiled:ReturnType<typeof compileDslDocument>|null)=>{
    if(!compiled||!isLastGoodDslDocument(compiled)||compiled.diagnostics.some(d=>d.severity==="error"))return null;
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
      compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"
    }));
    if(!prepared.rustEligible)return null;
    const exact=referencePickEvaluationWire(prepared.input)===wire;
    if(!exact&&(!formalPayload||!successfulFormalFrameMatchesAuthoring(formalInput as EvaluateDocumentInput,prepared.input,formalPayload)))return null;
    return {compiled,input:formalInput as EvaluateDocumentInput};
  };
  // A local Module's ordinary authoring compilation may use a root-only
  // semantic graph. Rebind that exact graph rather than falling back to a
  // graphless document, retaining its semantic context and no saved deps.
  if(authority.moduleRuntimeContext?.graph.dependencyFingerprints.size===0){
    const projected=compileSameGraphSourceCandidate(source,{...authority,statementMap:{...authority.statementMap,statementIdByStatementIndex:ids}});
    const matched=match(projected);
    if(matched)return matched;
  }
  return match(compileDslDocument(source,{...sourceInterpretationFor(authority),sourceRevision,assignedStatementIds:ids}));
};

/** Source mutation and evaluation are deliberately separate. The Host proves
 * freshness of the exact opening input/payload before passing it here, and
 * evaluates the single private candidate using the existing native lane. */
export const prepareRelativePathStationCandidate=(args:{
  compiled:LastGoodDslDocument; rawSource:string; formalInput:EvaluateDocumentInput;
  formal:EvaluationPayload; elementId:string; samples:readonly RelativePathStationSample[];
})=>{
  const {compiled,rawSource,formalInput,formal,elementId,samples}=args;
  const source=normalizedSourceFor(rawSource);
  if(source!==compiled.spans.sourceMap.source||formal.errors.length||formal.geometryValueErrors?.length||!Array.isArray(samples))return null;
  const elements=compiled.document.elements;
  const selected=elements.find(element=>element.id===elementId);
  const proofFor=relativePathStationSourceProofFor(compiled);
  const proof=selected&&proofFor(selected);
  const selectedOwner=sourceOwnerForRuntimeElementId(compiled,elementId);
  if(!proof||!selectedOwner)return null;
  const evaluation=evaluationPayloadToResult(formal);
  const opening=resolveRelativePathStation(formalInput,evaluation,elementId);
  if(!opening||!Number.isFinite(opening.station)||!Number.isFinite(opening.ratioLength)||opening.ratioLength<=0)return null;
  const affected=elements.flatMap(element=>{
    const owner=sourceOwnerForRuntimeElementId(compiled,element.id);
    return owner?.sourceStatementId===proof.sourceStatementId&&owner.kind===proof.ownerKind&&
      owner.sourceDocumentId===selectedOwner.sourceDocumentId?[element]:[];
  });
  if(!affected.some(element=>element.id===elementId))return null;
  for(const element of affected){
    const own=proofFor(element);
    const nativeElement=formalInput.elements.find(item=>item.id===element.id);
    if(!own||own.tokenFrom!==proof.tokenFrom||own.tokenTo!==proof.tokenTo||
      own.parameterKey!==proof.parameterKey||own.value!==proof.value||
      (nativeElement?.type!=="divisionPoint"&&nativeElement?.type!=="lineDivisionPoint")||
      nativeElement.placement.kind!==own.parameterKey||nativeElement.placement.value!==own.value||
      !resolveRelativePathStation(formalInput,evaluation,element.id))return null;
  }
  let state:RelativePathStationDragState|null={station:opening.station,direction:null};
  for(const sample of samples){
    if(!state||!sample)return null;
    state=stepRelativePathStationDrag(opening.traversal,state,sample.dx,sample.dy);
  }
  if(!state)return null;
  if(state.station===opening.station)return {status:"noop" as const};
  const nextValue=proof.parameterKey==="ratio"?state.station/opening.ratioLength:state.station;
  if(!Number.isFinite(nextValue))return null;
  if(nextValue===proof.value)return {status:"noop" as const};
  // Reuse the exact physical-token splice fence (also used by refactors).
  const expectedText=source.slice(proof.tokenFrom,proof.tokenTo),replacement=String(nextValue);
  const projection=buildExactRenameSplices(source,[{from:proof.tokenFrom,to:proof.tokenTo,expectedText,newText:replacement}]);
  if(!projection.ok||projection.splices.length!==1)return null;
  const nextSource=applyLineSplices(rawSource,projection.splices);
  const rawFrom=rawOffsetFromNormalized(rawSource,proof.tokenFrom),rawTo=rawOffsetFromNormalized(rawSource,proof.tokenTo);
  if(nextSource!==rawSource.slice(0,rawFrom)+replacement+rawSource.slice(rawTo))return null;
  const candidate=compileSameGraphSourceCandidate(normalizedSourceFor(nextSource),compiled);
  if(!candidate||!isLastGoodDslDocument(candidate)||candidate.diagnostics.some(item=>item.severity==="error")||
    candidate.moduleRuntimeContext?.graph.dependencyFingerprints!==compiled.moduleRuntimeContext?.graph.dependencyFingerprints)return null;
  const beforeIds=elements.map(el=>el.id),afterIds=candidate.document.elements.map(el=>el.id);
  if(beforeIds.length!==afterIds.length||beforeIds.some((id,index)=>id!==afterIds[index]))return null;
  const candidateProof=relativePathStationSourceProofFor(candidate);
  const affectedIds=affected.map(el=>el.id);
  for(const id of affectedIds){
    const element=candidate.document.elements.find(el=>el.id===id);
    const own=element&&candidateProof(element);
    if(!own||own.sourceStatementId!==proof.sourceStatementId||own.parameterKey!==proof.parameterKey||own.value!==nextValue)return null;
  }
  const prepared=prepareRustEvaluation(candidate.document.elements,buildEvaluationOptions({
    compiledDocument:candidate,evaluationLimitIndex:candidate.document.evaluationLimitIndex,purpose:"canvas-authoring"
  }));
  if(!prepared.rustEligible)return null;
  return {status:"ready" as const,sourceText:nextSource,splices:projection.splices,input:prepared.input,affectedIds,nextValue};
};

export const relativePathStationCandidateMatches=(candidate:Extract<NonNullable<ReturnType<typeof prepareRelativePathStationCandidate>>,{status:"ready"}>,payload:EvaluationPayload)=>{
  if(payload.errors.length||payload.geometryValueErrors?.length)return false;
  const evaluation=evaluationPayloadToResult(payload);
  return candidate.affectedIds.every(id=>!!resolveRelativePathStation(candidate.input,evaluation,id));
};

import { moduleQualifiedOwnerFor } from "./moduleTransformationOwner";
import { parseDslSourceReference, parseDslAuthoredTransformationTarget } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { CompiledDslDocument } from "./dslDocument";
import { exactAuthoredValueSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { stageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import type { DslSpan, DslStatement } from "./dslTypes";
import { physicalSpanForLogicalRange, type DslPhysicalSpan } from "./logicalStatementSourceMap";
import { moduleGeometryInterfaceTypeOfElement, isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { authoredReferenceSlotOwnerFor, referencePickSourceOwnerForAnchor, sourceOwnerForRuntimeElementId, type ReferencePickCurrentSourceAnchor } from "./sourceOwnership";

type StageStatement = Extract<DslStatement, { kind: "transformation" }>;
export type StageReferenceSourceSlot = GraphUnassignedReferenceTarget & {
  phase: "stageHeader" | "stagePoint";
  ordinal: number;
  parameterKey: string;
  source: string;
  state: "hole" | "occupied";
};

/** Exact parsed leaf of a stage header or named input. Both filled and
 * placeholder spellings use the same registry type and physical source
 * mapping. Neither grants stage execution or candidate authority. */
export const stageReferenceSlotsInStatement = (
  spans: DiagnosticSpanContext, statement: StageStatement
): StageReferenceSourceSlot[] => {
  const layout = stageReferenceLayoutFor(statement.construction);
  const logical = spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!layout || !logical || statement.sourceRevision !== spans.sourceMap.sourceRevision ||
      logical.range.sourceRevision !== statement.sourceRevision || logical.range.to !== statement.documentRange.to) return [];
  const slot = (source: string, logicalSpan: DslSpan, parsedPhysical: DslPhysicalSpan | null | undefined,
    descriptor: typeof layout.headerArguments[number], phase: StageReferenceSourceSlot["phase"], ordinal: number
  ): StageReferenceSourceSlot | null => {
    const proof = source && exactAuthoredValueSpan(spans, statement, logicalSpan, source, parsedPhysical ?? null);
    if (!proof) return null;
    return {
      label: phase === "stageHeader" ? "target" : descriptor.label,
      parameterKey: descriptor.parameterKey, source, state: source === "<?>" ? "hole" : "occupied",
      ...proof, phase, ordinal,
      geometryInterface: descriptor.role.expectedGeometryInterface, role: descriptor.role.role,
      ...(phase === "stageHeader" ? { stageOrdinal: ordinal } : {})
    };
  };
  const singleList = layout.headerArguments.length === 1 && layout.headerArguments[0]?.role.multiplicity === "multiple";
  const headers = statement.targets.flatMap((target, ordinal) => {
    const descriptor = layout.headerArguments[singleList ? 0 : ordinal];
    const proof = descriptor && slot(target.source, target.span, statement.targetPhysicalSpans?.[ordinal], descriptor, "stageHeader", ordinal);
    return proof ? [proof] : [];
  });
  const points = layout.pointArguments.flatMap((descriptor, ordinal) => {
    const attrs = statement.attrs.filter(attr => attr.key === descriptor.label);
    const attr = attrs.length === 1 ? attrs[0] : undefined;
    const proof = attr && slot(attr.value, { start: attr.valueStart, end: attr.valueEnd }, attr.physicalSpan, descriptor, "stagePoint", ordinal);
    return proof ? [proof] : [];
  });
  return [...headers, ...points];
};

/** Protocol anchors have only physical/index facts, rather than session-local
 * IDs. Resolve the current compiler's statement ID instead of transferring
 * an identity from another process. Local anchors additionally check theirs. */
export const stageReferenceSourceForAnchor = (compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor) => {
  const owner = referencePickSourceOwnerForAnchor(compiled, anchor);
  if (owner?.statement.kind !== "transformation") return null;
  return { ...owner, statement: owner.statement, slots: stageReferenceSlotsInStatement(compiled.spans, owner.statement) };
};

export const sameStageMarkerSource = (slot: StageReferenceSourceSlot, marker: GraphUnassignedReferenceTarget) =>
  slot.state === "hole" && slot.phase === marker.phase && slot.stageOrdinal === marker.stageOrdinal &&
  slot.label === marker.label && slot.role === marker.role && slot.geometryInterface === marker.geometryInterface &&
  slot.logicalSpan.start === marker.logicalSpan.start && slot.logicalSpan.end === marker.logicalSpan.end &&
  slot.range.from === marker.range.from && slot.range.to === marker.range.to &&
  marker.physicalSpan.sourceRevision === slot.physicalSpan.sourceRevision && marker.physicalSpan.segments.length === 1 &&
  marker.physicalSpan.segments[0]?.from === slot.range.from && marker.physicalSpan.segments[0]?.to === slot.range.to;

export type StageReferenceTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax" | "expectedGeometryInterface" | "multiplicity"> & {
  sourceAnchor: ReferencePickCurrentSourceAnchor;
};

export const stageSlotMatchesTarget = (slot: StageReferenceSourceSlot, target: StageReferenceTarget) =>
  target.multiplicity === "single" && slot.role === target.role && slot.geometryInterface === target.expectedGeometryInterface &&
  (slot.phase === "stageHeader") === (target.syntax === "transformationTarget") &&
  slot.range.from === target.range.from && slot.range.to === target.range.to;

/** A draft header member becomes part of an aggregate Pick when filled.
 * Match the exact parsed stage leaf by ordinal rather than requiring the
 * next aggregate caret query to have the original single-hole range. */
export const stageDraftReplacementMatches=(before:CompiledDslDocument,after:CompiledDslDocument,target:DslReferencePickTarget,replacement:string)=>{
  const owner=stageReferenceSourceForAnchor(before,target.sourceAnchor);
  const afterIndex=owner&&after.statementMap?.statementIndexByStatementId?.get(owner.statementId);
  const next=typeof afterIndex==="number"?after.statements[afterIndex]:undefined;
  if(!owner||next?.kind!=="transformation"||next.construction!==owner.statement.construction)return false;
  const selected=owner.slots.filter(slot=>slot.state==="hole"&&stageSlotMatchesTarget(slot,target));
  if(selected.length!==1)return false;
  const replacementSlot=selected[0]!,other=stageReferenceSlotsInStatement(after.spans,next);
  return owner.slots.length===other.length&&owner.slots.every((slot,i)=>{
    const changed=slot===replacementSlot,now=other[i];
    return !!now&&now.phase===slot.phase&&now.ordinal===slot.ordinal&&now.parameterKey===slot.parameterKey&&
      now.role===slot.role&&now.geometryInterface===slot.geometryInterface&&now.source===(changed?replacement:slot.source)&&
      now.state===(changed?"occupied":slot.state)&&(!changed||now.range.from===target.range.from&&now.range.to===target.range.from+replacement.length);
  });
};

type CompletedStageOccurrence = {
  scopeId: string;
  documentId?: string;
  definitionId?: string;
  sourcePath:readonly string[];
  runtimePath: readonly string[];
  pickVisible:boolean;
};

/** The authored source has one slot, but every static Module call owns a
 * separate lowered stage recipe. Enumerate all from the same call-path
 * authority used by constructions and measurements. */
const completedStageOccurrencesFor=(compiled:CompiledDslDocument,statementIndex:number,statementId:string):CompletedStageOccurrence[]=>{
  const statement=compiled.statements[statementIndex],namespace=compiled.sourceLexicalNamespace;
  const scopeId=namespace?.scopeIndex.scopeOfStatement.get(statementIndex)??namespace?.scopeIndex.rootScopeId;
  const scope=statement&&authoredReferenceSlotOwnerFor(compiled.statements,statement);
  if(!statement||!scopeId||!scope)return [];
  const context=compiled.moduleRuntimeContext;
  const base={scopeId,...(context?{documentId:context.rootDocumentId}:{}),sourcePath:[],runtimePath:[],pickVisible:true};
  if(!context)return scope.kind==="file"?[base]:[];
  const root=context.documentFor(context.rootDocumentId);
  if(!context.valid||!context.graph.valid||context.analysis.graph!==context.graph||
     root?.source.kind!=="root-current"||root.source!==context.graph.rootSource||
     root.source.sourceRevision!==compiled.spans.sourceMap.sourceRevision||root.source.normalizedSource!==compiled.spans.sourceMap.source||
     root.statementIdByStatementIndex.get(statementIndex)!==statementId)return [];
  if(scope.kind!=="module")return [base];
  const definitionId=root.statementIdByStatementIndex.get(scope.definitionIndex);
  const definition=definitionId&&root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if(!definitionId||!definition||definition.identity?.documentId!==context.rootDocumentId||!definition.bodyStatementIds.includes(statementId))return [];
  const calls=staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId});
  if(!calls.some(call=>call.rootScope==="example"))return [];
  return calls.map(call=>({...base,definitionId,sourcePath:call.sourceInstancePath,runtimePath:call.runtimeInstancePath,pickVisible:call.rootScope==="example"}));
};

const sameRuntimePath=(a:readonly string[]|undefined,b:readonly string[]) =>
  (a?.length??0)===b.length&&b.every((part,i)=>a?.[i]===part);

/** Shared lowered recipe ownership for completed static stages. Header
 * selectors and named geometry inputs both start with this authored roster,
 * compiler plans and actual runtime instance paths. */
const completedStageRecipeSourceForAnchor=(compiled:CompiledDslDocument,anchor:ReferencePickCurrentSourceAnchor)=>{
  const owner=stageReferenceSourceForAnchor(compiled,anchor);
  const occurrences=owner&&completedStageOccurrencesFor(compiled,anchor.statementIndex,owner.statementId);
  if(!owner||!occurrences?.length||!compiled.document||compiled.unassignedReferenceDraft||
     compiled.graphUnassignedReferenceTargets?.size||compiled.diagnostics.some(item=>item.severity==="error"))return null;
  const recipes=compiled.runtimeTransformationRecipes??compiled.transformationRecipes??[];
  const matches=recipes.filter(recipe=>recipe.sourceStatementId===owner.statementId);
  const headers=owner.slots.filter(slot=>slot.phase==="stageHeader"&&slot.state==="occupied");
  if(matches.length!==occurrences.length||headers.length!==owner.statement.targets.length||!headers.length)return null;
  const proofs=occurrences.map(occurrence=>{
    const matching=matches.filter(recipe=>sameRuntimePath(recipe.runtimeInstancePath,occurrence.runtimePath));
    const recipe=matching.length===1?matching[0]:undefined;
    if(!recipe||!recipe.enabled||!recipe.stageName||recipe.runtimeConditionalGuards?.length||
       recipe.sourceStatementIndex!==anchor.statementIndex||recipe.construction!==owner.statement.construction||
       recipe.targets.length!==headers.length||recipe.targets.some(target=>target.stagePath.length||target.occurrenceIndex!==undefined))return null;
    const endpoint=recipe.construction==="extend"||recipe.construction==="edge";
    if(!headers.every((header,index)=>{
      const selector=recipe.targets[index]!,plain=parseDslSourceReference(header.source);
      const parsed=parseDslAuthoredTransformationTarget(header.source)??(plain.kind==="valid"?plain.reference:null);
      if(!parsed||parsed.occurrenceIndex!==null||parsed.postfix?.some(part=>part.kind==="index"||part.optional)||
        selector.source!==header.source||parsed.property!==(selector.endpointKey??null)||endpoint!==Boolean(selector.endpointKey))return false;
      const local=parsed.postfix?.some(part=>part.kind==="member")?null:
        stageGeometryIdForPath(compiled,anchor.statementIndex,parsed.path,"path",occurrence,true);
      if(local!==null)return local===selector.ownerId;
      // Published root headers use the very same compiler export owner
      // resolver; an exact runtime materialization/plan is still required.
      if(occurrence.definitionId||!compiled.moduleSemanticAnalysis||!compiled.moduleMaterialization)return false;
      const publicOwner=moduleQualifiedOwnerFor({target:parsed,statementIndex:anchor.statementIndex,
        sourceNamespace:compiled.sourceLexicalNamespace,moduleSemanticAnalysis:compiled.moduleSemanticAnalysis,
        materialization:compiled.moduleMaterialization,moduleRuntimeContext:compiled.moduleRuntimeContext,runtime:true});
      return !!publicOwner&&publicOwner.id===selector.ownerId&&
        !!compiled.document?.elements.some(element=>element.id===publicOwner.id);
    }))return null;
    const planMatches=compiled.typedDependencyGraph?.transformationPlans.filter(plan=>plan.recipeId===recipe.id);
    const plan=planMatches?.length===1?planMatches[0]:undefined;
    const owners=[...new Set(recipe.targets.map(target=>target.ownerId))];
    if(!plan||recipes[plan.recipeIndex]!==recipe||plan.statementIndex!==anchor.statementIndex||
       plan.ownerIds.length!==owners.length||owners.some(id=>!plan.ownerIds.includes(id))||
       owners.some(id=>!plan.outputStages.some(dep=>dep.ownerId===id&&dep.stagePath.length===1&&dep.stagePath[0]===recipe.stageName)))return null;
    return {recipe,plan,occurrence};
  });
  if(proofs.some(proof=>!proof))return null;
  return {...owner,headers,occurrences:proofs.map(proof=>proof!)};
};

/** Named point operands share static path targets, exact authored point geometry
 * and selected runtime occurrence proof, layered on the shared recipe ownership. */
export const completedStagePointSourceForAnchor=(compiled:CompiledDslDocument,anchor:ReferencePickCurrentSourceAnchor)=>{
  const source=completedStageRecipeSourceForAnchor(compiled,anchor);
  if(!source)return null;
  const slots=source.slots.filter(slot=>slot.phase==="stagePoint"&&slot.state==="occupied");
  const proofs=source.occurrences.map(proof=>{
    const {recipe,plan,occurrence}=proof;
    const operation=recipe.operation;
    const operands=operation.kind==="extend"?[operation.point]:
      operation.kind==="move"&&operation.endPoint?[operation.startPoint,operation.endPoint]:
      operation.kind==="mirrorMove"?[operation.axisPoint1,operation.axisPoint2]:[];
    if(!operands.length||operands.length!==slots.length)return null;
    const pointIds=operands.map((operand,ordinal)=>{
      const slot=slots.find(item=>item.ordinal===ordinal);
      const resolved=slot&&completedStagePointIdForReference(compiled,anchor.statementIndex,slot.source,occurrence);
      return operand.mode==="reference"&&operand.stagePath?.length===1&&operand.stagePath[0]==="final"&&resolved===operand.pointId?resolved:null;
    });
    if(pointIds.some(id=>!id)||plan.argumentDependencies.some(dep=>dep.occurrenceIndex!==undefined||dep.stagePath.length!==1||
      dep.stagePath[0]!=="final"||!pointIds.includes(dep.ownerId))||pointIds.some(id=>!plan.argumentDependencies.some(dep=>dep.ownerId===id)))return null;
    return {...proof,pointIds:pointIds as string[]};
  });
  return proofs.some(proof=>!proof)?null:{...source,slots,occurrences:proofs.map(proof=>proof!)};
};

/** A whole completed header owns the exact complete parser span, not a
 * name inferred from rendered geometry. Individual endpoint leaves retain
 * their canonical ordinal when the query targets one physical member. */
export const completedStageHeaderSourceForTarget=(compiled:CompiledDslDocument,target:StageReferenceTarget)=>{
  if(target.syntax!=="transformationTarget")return null;
  const source=completedStageRecipeSourceForAnchor(compiled,target.sourceAnchor);
  const layout=source&&stageReferenceLayoutFor(source.statement.construction);
  if(!source||!layout||layout.headerRole!==target.role||layout.headerGeometryInterface!==target.expectedGeometryInterface)return null;
  const logical=compiled.spans.logicalStatementByRangeFrom.get(source.statement.documentRange.from);
  const physical=logical&&physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,source.statement.targetSpan);
  const range=physical&&{from:physical.segments[0]?.from,to:physical.segments.at(-1)?.to};
  if(range?.from===target.range.from&&range.to===target.range.to&&layout.multiplicity===target.multiplicity)
    return {source,ordinal:undefined};
  const matches=source.headers.filter(slot=>stageSlotMatchesTarget(slot,target));
  return matches.length===1?{source,ordinal:matches[0]!.ordinal}:null;
};

export const completedStagePointSlotForTarget = (compiled: CompiledDslDocument, target: StageReferenceTarget) => {
  const source = completedStagePointSourceForAnchor(compiled, target.sourceAnchor);
  const slot = source?.slots.find(item => stageSlotMatchesTarget(item, target));
  return source && slot ? { source, slot } : null;
};

export const completedStagePointIdForReference = (compiled: CompiledDslDocument, statementIndex: number, source: string,
  occurrence: CompletedStageOccurrence) => {
  const parsed = parseDslSourceReference(source);
  if (parsed.kind !== "valid" || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.postfix?.length) return null;
  return stageGeometryIdForPath(compiled,statementIndex,parsed.reference.path,"point",occurrence);
};

const stageGeometryIdForPath = (compiled: CompiledDslDocument, statementIndex: number,
  path: Parameters<typeof resolveSourceLexicalPath>[2], type: "point" | "line" | "path", occurrence:CompletedStageOccurrence,allowQualifiedScope=false) => {
  const namespace = compiled.sourceLexicalNamespace;
  const map=compiled.statementMap;
  if(!namespace||!map)return null;
  const resolved = resolveSourceLexicalPath(namespace, statementIndex, path);
  if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry" ||
      resolved.declaration.statementIndex >= statementIndex ||
      (!allowQualifiedScope&&namespace.scopeIndex.scopeOfStatement.get(resolved.declaration.statementIndex)!==occurrence.scopeId) ||
      map.statementIdByStatementIndex?.get(resolved.declaration.statementIndex)!==resolved.declaration.statementId) return null;
  const index=resolved.declaration.statementIndex,id=resolved.declaration.statementId;
  const declaration=compiled.statements[index],use=compiled.statements[statementIndex];
  if(!declaration||!use||allowQualifiedScope&&JSON.stringify(authoredReferenceSlotOwnerFor(compiled.statements,declaration))!==JSON.stringify(authoredReferenceSlotOwnerFor(compiled.statements,use)))return null;
  const candidates=compiled.document?.elements.filter(element=>{
    if(!isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(declaration),type))return false;
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},element.id);
    if(owner?.sourceStatementId!==id||owner.sourceStatementIndex!==index)return false;
    if(!occurrence.definitionId)return owner.kind==="ordinary"&&map.elementIdByStatementIndex.get(index)===element.id;
    const origin=owner.origin;
    return owner.kind==="moduleBody"&&owner.source?.kind==="root-current"&&owner.sourceDocumentId===occurrence.documentId&&
      owner.source.sourceRevision===compiled.spans.sourceMap.sourceRevision&&!!origin?.moduleDefinitionIdentity&&origin.moduleDefinitionIdentity.documentId===occurrence.documentId&&
      origin.moduleDefinitionIdentity.localIdentity===occurrence.definitionId&&sameRuntimePath(origin.instancePath,occurrence.sourcePath)&&sameRuntimePath(origin.runtimeInstancePath,occurrence.runtimePath);
  });
  return candidates?.length===1?candidates[0]!.id:null;
};

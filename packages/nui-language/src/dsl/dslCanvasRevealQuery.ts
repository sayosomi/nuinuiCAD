import { runtimeAncestors } from "../model/containers";
import { dslAuthoredStatementOwnsCaret, preferredDslCaretHits } from "./dslCaretTarget";
import { dslRequiredValueTypeOf, isDslGeometryValueType } from "./dslValueTypes";
import type { CompiledDslDocument } from "./dslDocument";
import { sourceOwnerByRuntimeElementId, type SourceOwner } from "./sourceOwnership";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { ContainerMembershipDeclaration } from "./geometrySetRuntimeSelection";
import { authoredGeometrySemanticCandidates, authoredGeometryReadOnlyAuthority, authoredGeometrySiteOwner, authoredGeometryDeclarationCandidates, exactAuthoredGeometryRange, authoredGeneratedPartDeclarationCandidates, proveAuthoredGeneratedPartDeclaration, type AuthoredGeometryReadOnlyAuthority, type DslAuthoredGeometrySemanticTarget, type SemanticCandidate } from "./dslAuthoredGeometrySemanticSites";

export type DslCanvasRevealFailureReason =
  | "source-mismatch"
  | "invalid-position"
  | "no-target"
  | "no-revealable-runtime-target";

export type DslCanvasRevealHiddenLayer = {
  id: string;
  label: string;
  control?: { kind: "individual" | "named"; label: string };
  /** The individual switch would change a Source binding, not just the layer gate. */
  visibilityDependsOnBinding?: true;
};

export type DslCanvasRevealRuntimeOmissionCause =
  | "hidden"
  | "disabled"
  | "runtime-target-unavailable";

export type DslCanvasRevealOwnerFallbackCause =
  | "unresolved"
  | "ambiguous"
  | DslCanvasRevealRuntimeOmissionCause;

export type DslCanvasRevealDegradation =
  | {
      kind: "owner-fallback";
      cause: DslCanvasRevealOwnerFallbackCause;
      referenceText?: string;
    }
  | {
      kind: "partial-targets";
      omittedCount: number;
      causes: readonly DslCanvasRevealRuntimeOmissionCause[];
    };

export type DslCanvasRevealResult =
  | {
      status: "resolved";
      runtimeElementIds: readonly string[];
      primaryRuntimeElementId: string;
      degradations: readonly DslCanvasRevealDegradation[];
    }
  | {
      status: "failed";
      reason: DslCanvasRevealFailureReason;
    };

export type DslCanvasRevealSemanticTarget = DslAuthoredGeometrySemanticTarget;

type DslCanvasRevealGeometrySourceTarget =
  | {
      kind: "semantic";
      semantic: DslCanvasRevealSemanticTarget;
      ownerSourceStatementIndex: number | null;
    }
  | {
      kind: "statement-owner";
      sourceStatementIndex: number;
    };

/** A logical container is a Source declaration, not a drawable or an editable ElementId. */
export type DslCanvasRevealContainerDeclarationTarget = {
  kind: "container-declaration";
  containerKind: "geometrySet" | "namespace" | "moduleInstance";
  sourceStatementIndex: number;
  statementId: string;
  name: string;
  documentId?: DocumentId;
};
export type DslCanvasRevealSourceTarget = DslCanvasRevealGeometrySourceTarget | DslCanvasRevealContainerDeclarationTarget;

export const containerMembershipDeclarationFor = (target: DslCanvasRevealContainerDeclarationTarget): ContainerMembershipDeclaration => ({
  kind: target.containerKind,
  statementId: target.statementId,
  statementIndex: target.sourceStatementIndex,
  ...(target.documentId === undefined ? {} : { documentId: target.documentId })
});

/** Generated Instance declarations require a read-only concrete occurrence
 * frame, not the normal selected Instance ElementId. This is classification
 * only; the canonical membership resolver still proves every actual owner. */
const generatedInstanceDeclarationCache=new WeakMap<CompiledDslDocument,{
  document:CompiledDslDocument["document"];materialization:CompiledDslDocument["moduleMaterialization"];
  statementMap:CompiledDslDocument["statementMap"];namespace:CompiledDslDocument["sourceLexicalNamespace"];
  context:CompiledDslDocument["moduleRuntimeContext"];ids:ReadonlySet<string>;
}>();
export const generatedInstanceRevealDeclarationIds=(compiled:CompiledDslDocument):ReadonlySet<string>=>{
  const cached=generatedInstanceDeclarationCache.get(compiled);
  if(cached&&cached.document===compiled.document&&cached.materialization===compiled.moduleMaterialization&&
    cached.statementMap===compiled.statementMap&&cached.namespace===compiled.sourceLexicalNamespace&&
    cached.context===compiled.moduleRuntimeContext)return cached.ids;
  const ids=new Set<string>();
  for(const declaration of compiled.sourceLexicalNamespace?.allDeclarations??[]){
    if(declaration.kind!=="moduleInstance")continue;
    const statement=compiled.statements[declaration.statementIndex];
    if(statement?.kind!=="moduleInstance"||statement.calculationOnly)continue;
    const seen=new Set([declaration.statementIndex]);
    let enclosing=statement.enclosing;
    while(enclosing&&!seen.has(enclosing.statementIndex)){
      seen.add(enclosing.statementIndex);
      const parent=compiled.statements[enclosing.statementIndex];
      if(!parent)break;
      if(parent.kind==="element"&&parent.type==="forGroup"){ids.add(declaration.statementId);break;}
      enclosing=parent.enclosing;
    }
  }
  if(!compiled.document||!compiled.statementMap)return ids;
  const elements=compiled.document.elements;
  const byId=new Map(elements.map(element=>[element.id,element]));
  const owners=sourceOwnerByRuntimeElementId({statementMap:compiled.statementMap,
    moduleMaterialization:compiled.moduleMaterialization,moduleRuntimeContext:compiled.moduleRuntimeContext});
  const documentId=compiled.moduleRuntimeContext?.rootDocumentId;
  for(const element of elements){
    if(element.type!=="moduleInstance"||!runtimeAncestors(byId,element).some(parent=>parent.type==="forGroup"))continue;
    const owner=owners.get(element.id);
    if(owner?.kind==="moduleInstance"&&(!documentId||owner.sourceDocumentId===documentId)){
      const statement=compiled.statements[owner.sourceStatementIndex];
      if(statement?.kind==="moduleInstance"&&!statement.calculationOnly)ids.add(owner.sourceStatementId);
    }
  }
  generatedInstanceDeclarationCache.set(compiled,{document:compiled.document,materialization:compiled.moduleMaterialization,
    statementMap:compiled.statementMap,namespace:compiled.sourceLexicalNamespace,context:compiled.moduleRuntimeContext,ids});
  return ids;
};

/** Exact authored name admission shared by explicit Source Reveal and its
 * passive enablement. Empty valid declarations are admitted; membership and
 * current evaluation are separate, execution-time authority. */
export const queryDslCanvasContainerDeclarationSourceTarget = (
  source: SourceSnapshot, compiled: CompiledDslDocument, position: number
): DslCanvasRevealContainerDeclarationTarget | null => {
  if (!compiled.document || !Number.isInteger(position) || position < 0 || position > source.normalizedSource.length) return null;
  const authority = authoredGeometryReadOnlyAuthority(source, compiled);
  return authority ? containerDeclarationFromAuthority(authority, position) : null;
};

const containerDeclarationFromAuthority = (
  authority: AuthoredGeometryReadOnlyAuthority, position: number
): DslCanvasRevealContainerDeclarationTarget | null => {
  const { source, compiled } = authority;
  if (!compiled.document) return null;
  let generatedInstances:ReadonlySet<string>|undefined;
  const candidates = (compiled.sourceLexicalNamespace?.allDeclarations ?? []).flatMap(declaration => {
    if ((declaration.kind !== "geometrySet" && declaration.kind !== "namespace" &&
      !(declaration.kind==="moduleInstance"&&(generatedInstances??=generatedInstanceRevealDeclarationIds(compiled)).has(declaration.statementId))) || !declaration.nameSpan) return [];
    const range = exactAuthoredGeometryRange(source, compiled, declaration.statementIndex, declaration.nameSpan);
    return range ? [{ declaration, range }] : [];
  });
  const hits = preferredDslCaretHits(candidates, candidate => candidate.range, position, source.normalizedSource.length);
  const hit = hits.length === 1 ? hits[0] : undefined;
  if (!hit) return null;
  const { declaration, range } = hit;
  const kind = declaration.kind;
  if (kind !== "geometrySet" && kind !== "namespace" && kind !== "moduleInstance") return null;
  const owner = authoredGeometrySiteOwner(authority, declaration.statementIndex, range);
  const statement = compiled.statements[declaration.statementIndex];
  if (!owner || owner.statementId !== declaration.statementId || owner.expectedText !== declaration.name ||
      statement?.kind !== kind || statement.name !== declaration.name) return null;
  if (kind === "geometrySet") {
    const plan = compiled.sourceLexicalNamespace?.geometrySetPlans?.get(declaration.statementId);
    if (!plan || plan.groupStatementIndex !== declaration.statementIndex || plan.status === "invalid") return null;
  }
  return { kind: "container-declaration", containerKind: kind, sourceStatementIndex: declaration.statementIndex,
    statementId: declaration.statementId, name: declaration.name, ...(authority.root ? { documentId: authority.root.documentId } : {}) };
};

export type DslCanvasRevealSourceQueryResult =
  | { status: "resolved"; target: DslCanvasRevealSourceTarget }
  | { status: "failed"; reason: Extract<DslCanvasRevealFailureReason, "source-mismatch" | "invalid-position" | "no-target">;
      /** A selected parser part-name was present, but its exact identity failed. No owner fallback. */
      generatedPartDeclaration?: true };

export type DslCanvasRevealSourceQueryInput = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  position: number;
  /** Output Preview retains its existing authored-code owner envelope while
   * Canvas Reveal includes the final physical line through EOL. */
  statementOwnerEnvelope?: "physical-line" | "authored-code";
};

const ownerAt = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  position: number,
  statementOwnerEnvelope: DslCanvasRevealSourceQueryInput["statementOwnerEnvelope"] = "physical-line"
): number | null => {
  if (!compiled.statementMap) return null;
  const owners = sourceOwnerByRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization,
    moduleRuntimeContext: compiled.moduleRuntimeContext
  });
  const rootDocumentId = compiled.moduleRuntimeContext?.rootDocumentId;
  const ownerBelongsToRootDocument = (owner: SourceOwner): boolean => {
    const isDocumentQualified = owner.sourceDocumentId !== undefined ||
      owner.sourceIdentity !== undefined ||
      owner.source !== undefined;
    if (!isDocumentQualified) return true;
    return Boolean(
      rootDocumentId !== undefined &&
      owner.sourceDocumentId === rootDocumentId &&
      owner.sourceIdentity?.documentId === rootDocumentId &&
      owner.source?.kind === "root-current" &&
      owner.source.documentId === rootDocumentId
    );
  };
  const runtimeStatementIndexes = new Set(
    [...owners.values()]
      .filter(ownerBelongsToRootDocument)
      .map((owner) => owner.sourceStatementIndex)
  );

  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (!runtimeStatementIndexes.has(statementIndex) || statement.sourceRevision !== source.sourceRevision) continue;
    const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (!logical?.segments.length) continue;
    const ownsPosition = statementOwnerEnvelope === "authored-code"
      ? dslAuthoredStatementOwnsCaret(logical.segments, position, source.normalizedSource.length)
      : statement.documentRange.from <= position && position <= logical.range.to;
    if (ownsPosition) return statementIndex;
  }
  return null;
};

/**
 * Reveal-specific source-position resolver. It intentionally does not reuse
 * queryDslCanvasSourceTarget(): Bake keeps statement-owner semantics, while
 * Reveal gives exact semantic geometry references precedence and uses the
 * authored statement envelope only as a fallback.
 */
export const queryDslCanvasRevealSourceTarget = ({
  source,
  compiled,
  position,
  statementOwnerEnvelope
}: DslCanvasRevealSourceQueryInput): DslCanvasRevealSourceQueryResult => {
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if(!authority)return {status:"failed",reason:"source-mismatch"};
  if (!Number.isInteger(position) || position < 0 || position > source.normalizedSource.length) {
    return { status: "failed", reason: "invalid-position" };
  }

  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const semanticCandidates=analysis?authoredGeometrySemanticCandidates(source,compiled,analysis,statementOwnerEnvelope!=="authored-code"):[];
  const partCandidates=authoredGeneratedPartDeclarationCandidates(authority);
  const partHits=preferredDslCaretHits([...partCandidates,...semanticCandidates],candidate=>candidate.range,position,source.normalizedSource.length);
  if(partHits.some(hit=>"generatedPart" in hit)){
    // An exact part name is never a containing-head or sibling owner fallback.
    // Do not turn a conflicting caret hit or incomplete typed owner into an
    // apparent valid geometry target in either Reveal surface.
    const hit=partHits.length===1&&"generatedPart" in partHits[0]!?partHits[0]:undefined;
    const proof=hit&&proveAuthoredGeneratedPartDeclaration(authority,hit);
    if(!proof)return{status:"failed",reason:"source-mismatch",generatedPartDeclaration:true};
    const geometryKind=proof.memberType==="point"?"point":"line";
    return{status:"resolved",target:{kind:"semantic",ownerSourceStatementIndex:proof.selected.index,semantic:{
      kind:"geometry-reference",sourceStatementIndex:proof.selected.index,referenceText:proof.owner.expectedText,
      exactOccurrence:"generated-part-declaration",
      reference:{source:proof.owner.expectedText,span:proof.nameSpan,nameSpan:proof.nameSpan,
        expectedGeometryKind:geometryKind,role:geometryKind==="point"?"pointReference":"lineReference",
        resolution:"resolved",valueType:proof.value.declaredValueType??{kind:proof.memberType},coordinate:null,target:{
          kind:"sourceGeometry",statementId:proof.selected.id,statementIndex:proof.selected.index,
          geometryKind,category:proof.category,stagePath:["final"],...(proof.value.identity?{identity:proof.value.identity}:{})
        }}
    }}};
  }

  const ownerSourceStatementIndex = ownerAt(source, compiled, position, statementOwnerEnvelope);
  if (analysis) {
    // A const declaration has no drawable statement owner. Reuse the same
    // canonical physical declaration site as other Source geometry commands,
    // rather than manufacturing a drawable or searching by spelling.
    // Output Preview retains its previous authored-code-only contract.
    if(statementOwnerEnvelope!=="authored-code"){
      const hits=preferredDslCaretHits(authoredGeometryDeclarationCandidates(authority,true),candidate=>candidate.range,position,source.normalizedSource.length);
      const selected=hits.length===1?hits[0]:undefined;
      const statement=selected&&compiled.statements[selected.index];
      const geometryType=statement?.kind==="typedDeclaration"?dslRequiredValueTypeOf(statement.valueType):null;
      if(selected&&statement?.kind==="typedDeclaration"&&isDslGeometryValueType(geometryType)){
        const value=analysis.geometryValuesByStatementIndex.get(selected.index);
        const owner=authoredGeometrySiteOwner(authority,selected.index,selected.range);
        const declaration=compiled.sourceLexicalNamespace?.allDeclarations.find(row=>row.statementId===selected.declaration&&row.statementIndex===selected.index);
        if(!owner||!value||value.statementId!==owner.statementId||!declaration?.nameSpan||
          value.declaredInterfaceType!==geometryType.kind)return {status:"failed",reason:"source-mismatch"};
        const geometryKind=value.declaredInterfaceType==="point"?"point":"line";
        return {status:"resolved",target:{kind:"semantic",ownerSourceStatementIndex:selected.index,semantic:{
          kind:"geometry-reference",sourceStatementIndex:selected.index,referenceText:owner.expectedText,exactOccurrence:"value-declaration",
          reference:{source:owner.expectedText,span:declaration.nameSpan,nameSpan:declaration.nameSpan,
            expectedGeometryKind:geometryKind,role:geometryKind==="point"?"pointReference":"lineReference",resolution:"resolved",
            valueType:statement.valueType??geometryType,coordinate:null,target:{kind:"geometryValue",statementId:value.statementId,statementIndex:value.statementIndex,
              declaredInterfaceType:value.declaredInterfaceType,backingTarget:value.backingTarget,
              ownerModuleDefinitionStatementId:value.ownerModuleDefinitionStatementId,
              ownerModuleDefinitionStatementIndex:value.ownerModuleDefinitionStatementIndex,
              ...(value.identity?{identity:value.identity}:{})}}
        }}};
      }
    }
    const matches = preferredDslCaretHits(
      semanticCandidates, candidate => candidate.range,
      position, source.normalizedSource.length
    )
      .sort((left, right) =>
        (left.range.to - left.range.from) - (right.range.to - right.range.from) ||
        left.range.from - right.range.from ||
        left.sourceStatementIndex - right.sourceStatementIndex
      );
    const semantic = matches[0];
    const length = (candidate: SemanticCandidate) => candidate.range.to - candidate.range.from;
    if (semantic && (!matches[1] || length(matches[1]) > length(semantic))) {
      if(!authoredGeometrySiteOwner(authority,semantic.sourceStatementIndex,semantic.range))
        return {status:"failed",reason:"source-mismatch"};
      const target: DslCanvasRevealSemanticTarget = semantic.kind === "geometry-reference"
        ? {
            kind: semantic.kind,
            sourceStatementIndex: semantic.sourceStatementIndex,
            reference: semantic.reference,
            referenceText: semantic.referenceText,
            ...(semantic.authoredEndpoint ? { authoredEndpoint: semantic.authoredEndpoint } : {}),
            ...(semantic.exactOccurrence ? { exactOccurrence: semantic.exactOccurrence } : {}),
            ...(semantic.pairedArgumentValue ? { pairedArgumentValue: true } : {})
          }
        : {
            kind: semantic.kind,
            sourceStatementIndex: semantic.sourceStatementIndex,
            reference: semantic.reference,
            referenceText: semantic.referenceText
          };
      return {
        status: "resolved",
        target: { kind: "semantic", semantic: target, ownerSourceStatementIndex }
      };
    }
  }

  const container = statementOwnerEnvelope !== "authored-code" &&
    (ownerSourceStatementIndex===null||compiled.statements[ownerSourceStatementIndex]?.kind==="moduleInstance")
    ? containerDeclarationFromAuthority(authority, position) : null;
  if (container && (ownerSourceStatementIndex === null || container.containerKind==="moduleInstance"))
    return { status: "resolved", target: container };

  return ownerSourceStatementIndex === null
    ? { status: "failed", reason: "no-target" }
    : { status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: ownerSourceStatementIndex } };
};

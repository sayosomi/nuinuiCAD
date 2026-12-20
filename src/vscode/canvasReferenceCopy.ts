import {
  formatDslReferencePath, moduleGeometryInterfaceTypeOfElement, resolveAuthoredSourceGeometryDeclaration, resolveSourceLexicalPath,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import type { ComputedGeometry, EvaluationResult } from "../types/geometry";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import { isPrivateModuleSourceGeometryForCopy, sourceReferenceBaseForProvenMember, sourceReferenceForProvenGeneratedPart, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import {
  referencePickCandidateOptionKey, scopedExampleBodyCopyFor,
  type ReferencePickCandidateOption,
  type ReferencePickSelectedCandidate
} from "../model/referencePickCandidates";
import {
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  referencePickReferenceKey,
  referencePickAuthoredText
} from "./referencePickProtocol";

export type CanvasReferenceCopyLeaf = {
  key: string;
  optionKey: string;
  presentation: ReferencePickCandidateOption;
  reference: CanonicalGeometrySourceReference;
  /** Already canonical Source, not the UI label or the property's evaluated value. */
  sourceText: string;
  /** Only a Host-proven local definition copy may require this scope. */
  moduleDefinitionScope?: string;
  /** Copying this Example coordinate must recheck saved imports at native commit. */
  ownExampleCoordinate?: true;
  /** Whole drawable whose spelling is valid only at the owning Example tail. */
  exampleTailScope?: true;
} & (
  | { kind: "geometry" | "point" }
  | { kind: "numericProperty"; property: NumericComputedGeometryProperty }
);

/** Convert one proven drawable's existing Pick options to actual copyable leaves. */
export const canvasReferenceCopyLeavesForCandidate = (
  candidate: ReferencePickSelectedCandidate | null,
  stagedAuthoredGeometry?: true
): readonly CanvasReferenceCopyLeaf[] => {
  if (!candidate || candidate.elementId !== candidate.identity.runtimeElementId ||
      candidate.authority?.status === "unidentifiable" ||
      candidate.authority?.status === "incompatible") return [];

  const leaves = new Map<string, CanvasReferenceCopyLeaf>();
  const context = candidate.ownExampleCoordinate ? { ownExampleCoordinate: true } as const
    : candidate.exampleTailScope ? { exampleTailScope: true } as const : {};
  for (const option of candidate.options) {
    const { reference } = option;
    const generatedIndex = candidate.identity.generated?.ordinal;
    if (option.authority?.status === "incompatible" ||
        (generatedIndex !== undefined && (!Number.isSafeInteger(generatedIndex) || generatedIndex < 0)) ||
        reference.occurrenceIndex !== generatedIndex) continue;
    const referenceKey = referencePickReferenceKey(reference);
    const optionKey = referencePickCandidateOptionKey(option);
    if (option.kind === "numericProperty") {
      if (!isValidNumericReferencePickCandidate(option)) continue;
      for (const property of option.properties) {
        const key = JSON.stringify([referenceKey, property]);
        if (!leaves.has(key)) leaves.set(key, {
          ...context, key, optionKey, kind: option.kind, reference, property,
          presentation: { ...option, properties: [property] },
          sourceText: referencePickAuthoredText(reference, property, stagedAuthoredGeometry)
        });
      }
    } else {
      if (!isCanonicalReferencePickReference(reference)) continue;
      const key = JSON.stringify([referenceKey, null]);
      if (!leaves.has(key)) leaves.set(key, {
        ...context, key, optionKey, kind: option.kind, reference, presentation: option,
        sourceText: referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)
      });
    }
  }
  return [...leaves.values()];
};

/**
 * Definition-only spelling for one exact authored body declaration in its own
 * Example. Named static generated parts are eligible here only when not exported.
 */
export const canvasModuleDefinitionReferenceCopyLeaf = (
  compiled: CompiledDslDocument,
  runtimeElementId: string,
  expectedGraphRoot?: string
): CanvasReferenceCopyLeaf | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(runtimeElementId);
  const rootDocumentId = compiled.moduleRuntimeContext?.rootDocumentId ?? null;
  if (!namespace || origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      (expectedGraphRoot !== undefined && rootDocumentId !== expectedGraphRoot) ||
      (origin.sourceDocumentId ?? null) !== rootDocumentId ||
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== rootDocumentId) return null;

  const instance = namespace.allDeclarations.find(item => item.statementId === origin.instancePath[0]);
  const definition = namespace.declarationsByScope.get(namespace.scopeIndex.rootScopeId)
    ?.find(item => item.statementId === origin.moduleDefinitionStatementId);
  const declarationScope = namespace.scopeIndex.scopeOfStatement.get(origin.sourceStatementIndex);
  const declaration = declarationScope === undefined ? undefined : namespace.declarationsByScope.get(declarationScope)
    ?.find(item => item.statementId === origin.sourceStatementId && item.statementIndex === origin.sourceStatementIndex);
  if (instance?.kind !== "moduleInstance" || namespace.scopeIndex.scopes.get(instance.scopeId)?.kind !== "example" ||
      definition?.kind !== "moduleDefinition" || definition.scopeId !== namespace.scopeIndex.rootScopeId ||
      declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      !moduleGeometryInterfaceTypeOfElement(declaration.statement)) return null;

  const part = declaration.statement.extractPart;
  const generatedType = declaration.statement.type === "materializedPath" &&
      (part?.declaration === "extract" || part?.declaration === "transformCopy") ? "path"
    : declaration.statement.type === "materializedPoint" && part?.declaration === "transformCopy" ? "point" : null;
  if (part && (!generatedType || !isPrivateModuleSourceGeometryForCopy(runtimeElementId, compiled, generatedType))) return null;
  const head = part ? namespace.allDeclarations
    .find(item => item.kind === "extract" && item.statementIndex === part.declarationIndex) : undefined;
  if (part && !head) return null;

  // The same authored Group chain applies to ordinary declarations and
  // generated heads. Non-static scopes cannot resolve through this route.
  const moduleScope = `module:${definition.statementId}`;
  const segments = head ? [head.name, declaration.name] : [declaration.name];
  let anchor = head ?? declaration;
  while (anchor.scopeId !== moduleScope) {
    const scope = namespace.scopeIndex.scopes.get(anchor.scopeId);
    if (scope?.kind !== "group" || !scope.parentId) return null;
    const owner = namespace.declarationsByScope.get(scope.parentId)
      ?.find(item => item.kind === "group" && item.statementIndex === scope.openingStatementIndex);
    if (!owner || `group:${owner.statementId}` !== anchor.scopeId) return null;
    segments.unshift(owner.name);
    anchor = owner;
  }
  const path = { absolute: false, segments };
  const reference = part ? sourceReferenceForProvenGeneratedPart(namespace, anchor.statementIndex, path, declaration)
    : resolveAuthoredSourceGeometryDeclaration(namespace, anchor.statementIndex, path)?.statementId === declaration.statementId
      ? { base: formatDslReferencePath(path) } : null;
  if (!reference) return null;
  const base = referencePickAuthoredText(reference, undefined, true);
  if (!isCanonicalReferencePickReference(reference)) return null;
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: declaration.name, reference };
  return {
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: referencePickCandidateOptionKey(presentation),
    kind: "geometry", presentation, reference, sourceText: base, moduleDefinitionScope: definition.name
  };
};

/** Host-published correspondence across independently compiled exact Source. */
export type CanvasExampleCopyOccurrence = {
  declarationIndex: number;
  instanceIndex: number;
  definitionIndex: number;
  runtimeElementId: string;
} | {
  exampleTail: true; declarationIndex: number; groupIndex: number; exampleIndex: number; runtimeElementId: string;
} | {
  exampleTailPublic: true;
  declarationIndex: number; groupIndex: number; exampleIndex: number;
  instanceIndex: number; definitionIndex: number; runtimeElementId: string;
};

export const canvasExampleCopyOccurrenceFor = (
  compiled: CompiledDslDocument, runtimeElementId: string, expectedGraphRoot?: string
): CanvasExampleCopyOccurrence | null => {
  const graphRoot = compiled.moduleRuntimeContext?.rootDocumentId;
  if (expectedGraphRoot !== undefined && expectedGraphRoot !== graphRoot) return null;
  const tail = scopedExampleBodyCopyFor(compiled, runtimeElementId);
  if (tail) return {
    exampleTail: true, runtimeElementId, declarationIndex: tail.declarationIndex,
    groupIndex: tail.groupIndex, exampleIndex: tail.exampleIndex
  };
  const publicLine = resolveCanvasExampleTailPublicLine(compiled, runtimeElementId);
  if (publicLine) return publicLine.occurrence;
  const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(runtimeElementId);
  const ids = compiled.statementMap?.statementIndexByStatementId;
  const namespace = compiled.sourceLexicalNamespace;
  const root = compiled.moduleRuntimeContext?.rootDocumentId ?? null;
  if (!ids || !namespace || origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      (expectedGraphRoot !== undefined && root !== expectedGraphRoot) ||
      (origin.sourceDocumentId ?? null) !== root ||
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== root) return null;
  const instanceIndex = ids.get(origin.instancePath[0]!);
  const definitionIndex = ids.get(origin.moduleDefinitionStatementId);
  if (instanceIndex === undefined || definitionIndex === undefined ||
      compiled.statements[instanceIndex]?.kind !== "moduleInstance" ||
      compiled.statements[definitionIndex]?.kind !== "moduleDefinition") return null;
  const scopes = namespace.scopeIndex;
  const instanceScopeId = scopes.scopeOfStatement.get(instanceIndex);
  const instanceScope = instanceScopeId ? scopes.scopes.get(instanceScopeId) : undefined;
  if (!instanceScope || scopes.scopeOfStatement.get(definitionIndex) !== scopes.rootScopeId) return null;
  const declaration = compiled.statements[origin.sourceStatementIndex];
  // A local rendered frame deliberately has no document-qualified semantic
  // runtime. Match only its physical owner sites to a unique Host-published
  // public occurrence from the same source; the local side supplies no leaf.
  if (expectedGraphRoot === undefined && !compiled.moduleRuntimeContext &&
      instanceScope.kind === "group" && instanceScope.openingStatementIndex != null &&
      declaration?.kind === "element" && declaration.type === "line" && declaration.construction === "segment" &&
      !declaration.extractPart && declaration.enclosing?.statementIndex === definitionIndex &&
      compiled.statements[instanceIndex]?.enclosing?.statementIndex === instanceScope.openingStatementIndex) {
    const example = instanceScope.parentId ? scopes.scopes.get(instanceScope.parentId) : undefined;
    if (example?.kind === "example" && example.parentId === scopes.rootScopeId && example.openingStatementIndex != null &&
        compiled.statements[instanceScope.openingStatementIndex]?.enclosing?.statementIndex === example.openingStatementIndex) {
      return {
        exampleTailPublic: true, runtimeElementId, declarationIndex: origin.sourceStatementIndex,
        groupIndex: instanceScope.openingStatementIndex, exampleIndex: example.openingStatementIndex,
        instanceIndex, definitionIndex
      };
    }
  }
  if (instanceScope.kind !== "example") return null;
  if (declaration?.kind !== "element" ||
      !moduleGeometryInterfaceTypeOfElement(declaration)) return null;
  if (declaration.extractPart) return canvasModuleDefinitionReferenceCopyLeaf(compiled, runtimeElementId, expectedGraphRoot)
    ? { declarationIndex: origin.sourceStatementIndex, instanceIndex, definitionIndex, runtimeElementId } : null;
  let owner = scopes.scopeOfStatement.get(origin.sourceStatementIndex);
  while (owner && scopes.scopes.get(owner)?.kind === "group") owner = scopes.scopes.get(owner)?.parentId ?? undefined;
  if (owner !== `module:${origin.moduleDefinitionStatementId}`) return null;
  return { declarationIndex: origin.sourceStatementIndex, instanceIndex, definitionIndex, runtimeElementId };
};

export const hostCanvasExampleCopyOccurrenceFor = (
  compiled: CompiledDslDocument, runtimeElementId: string, publication: readonly CanvasExampleCopyOccurrence[]
): CanvasExampleCopyOccurrence | null => {
  const local = canvasExampleCopyOccurrenceFor(compiled, runtimeElementId);
  if (!local) return null;
  const matching = publication.filter(occurrence => {
    if (occurrence.declarationIndex !== local.declarationIndex) return false;
    if ("exampleTail" in local) return "exampleTail" in occurrence &&
      occurrence.groupIndex === local.groupIndex && occurrence.exampleIndex === local.exampleIndex;
    if ("exampleTailPublic" in local) return "exampleTailPublic" in occurrence &&
      occurrence.groupIndex === local.groupIndex && occurrence.exampleIndex === local.exampleIndex &&
      occurrence.instanceIndex === local.instanceIndex && occurrence.definitionIndex === local.definitionIndex;
    return !("exampleTail" in occurrence) && !("exampleTailPublic" in occurrence) &&
      occurrence.instanceIndex === local.instanceIndex && occurrence.definitionIndex === local.definitionIndex;
  });
  return matching.length === 1 ? matching[0]! : null;
};

/** Re-prove the Host-published ordinary occurrence; never accept local spelling. */
export const canvasExampleTailCopyLeaf = (
  compiled: CompiledDslDocument, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => {
  const tail = scopedExampleBodyCopyFor(compiled, runtimeElementId);
  if (!tail || !isCanonicalReferencePickReference(tail.reference)) return null;
  const { reference } = tail;
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: reference.base, reference };
  return {
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: referencePickCandidateOptionKey(presentation),
    kind: presentation.kind, presentation, reference, sourceText: reference.base, exampleTailScope: true
  };
};

/** Body copy currently uses the existing drawable reference candidate families. */
export const canvasReferenceCopyBodyGeometrySupported = (geometry: ComputedGeometry): boolean =>
  geometry.kind === "point" || geometry.kind === "line" || geometry.kind === "arcLine" ||
  geometry.kind === "bezierCurve" || geometry.kind === "offsetLine" ||
  geometry.kind === "joinedPath" || geometry.kind === "polyline";

type ExampleTailReceiver = Parameters<typeof resolveSourceLexicalPath>[2];

/** Resolve the author-side occurrence for both Host-graph and local-frame
 * presentation. This does not prove a frame or authorize clipboard writes. */
const resolveCanvasExampleTailPublicLine = (
  compiled: CompiledDslDocument, runtimeElementId: string
): { occurrence: Extract<CanvasExampleCopyOccurrence, { exampleTailPublic: true }>; leaf: CanvasReferenceCopyLeaf; receiver: ExampleTailReceiver; slot: { name: string; blockId: string; entryIndex: number; sourceSpans: string } } | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const runtime = compiled.moduleRuntimeContext;
  const materialization = compiled.moduleMaterialization;
  const root = runtime?.rootDocumentId;
  const origin = materialization?.originByRuntimeElementId.get(runtimeElementId);
  if (!namespace || !runtime?.valid || !root || materialization?.rootDocumentId !== root ||
      origin?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== root ||
      origin.sourceIdentity.localIdentity !== origin.sourceStatementId || origin.moduleDefinitionIdentity?.documentId !== root ||
      origin.instancePath.length !== 1 || origin.runtimeInstancePath?.length !== 1 ||
      compiled.diagnostics.some(d => d.severity === "error") ||
      compiled.bindingIssueDiagnostics?.some(d => d.severity === "error")) return null;
  const instance = runtime.instanceFor({ documentId: root, localIdentity: origin.instancePath[0]! });
  const definition = runtime.definitionFor(origin.moduleDefinitionIdentity);
  const instanceStatement = instance && compiled.statements[instance.statementIndex];
  const body = compiled.statements[origin.sourceStatementIndex];
  if (!instance || instanceStatement?.kind !== "moduleInstance" || instance.identity?.documentId !== root ||
      instance.identity.localIdentity !== origin.instancePath[0] || instance.calleeResolution !== "resolved" ||
      instance.callee?.definitionIdentity?.documentId !== root ||
      instance.callee.definitionIdentity.localIdentity !== definition?.statementId ||
      runtime.runtimePathForInstance([], instance)[0] !== origin.runtimeInstancePath[0] ||
      !definition || body?.kind !== "element" || body.extractPart || body.type !== "line" ||
      body.construction !== "segment" || body.enclosing?.statementIndex !== definition.statementIndex) return null;

  const { scopes, scopeOfStatement, rootScopeId } = namespace.scopeIndex;
  const groupId = scopeOfStatement.get(instance.statementIndex);
  const group = groupId ? scopes.get(groupId) : undefined;
  const example = group?.parentId ? scopes.get(group.parentId) : undefined;
  if (group?.kind !== "group" || group.openingStatementIndex == null ||
      instanceStatement.enclosing?.statementIndex !== group.openingStatementIndex ||
      example?.kind !== "example" || example.parentId !== rootScopeId || example.openingStatementIndex == null ||
      compiled.statements[group.openingStatementIndex]?.enclosing?.statementIndex !== example.openingStatementIndex ||
      example.exitStatementIndex <= instance.statementIndex || scopeOfStatement.get(example.exitStatementIndex) !== example.id) return null;
  const groupDeclaration = namespace.declarationsByScope.get(example.id)?.find(declaration =>
    declaration.kind === "group" && declaration.statementIndex === group.openingStatementIndex &&
    `group:${declaration.statementId}` === groupId);
  if (!groupDeclaration) return null;
  const receiver = { absolute: false, segments: [groupDeclaration.name, instance.name] };
  const receiverProof = resolveSourceLexicalPath(namespace, example.exitStatementIndex, receiver);
  if (receiverProof.kind !== "resolved" || receiverProof.declaration.kind !== "moduleInstance" ||
      receiverProof.declaration.statementId !== instance.statementId ||
      receiverProof.declaration.statementIndex !== instance.statementIndex) return null;

  const sameSourceToken = (span: NonNullable<NonNullable<typeof definition.sourceExportEntries>[number]["targetPhysicalSpan"]> | null | undefined, token: string) => {
    const segment = span?.segments[0];
    const { source, sourceRevision } = compiled.spans.sourceMap;
    return span?.sourceRevision === sourceRevision && span.segments.length === 1 &&
      !!segment && source.slice(segment.from, segment.to) === token;
  };
  const matches = definition.exports.filter(entry => {
    const slot = entry.sourceSlot;
    if (entry.kind !== "geometry" || entry.interfaceType !== "line" || entry.backingTarget ||
        entry.ownerModuleDefinitionStatementId !== definition.statementId ||
        entry.exportedIdentity?.documentId !== root || entry.exportedIdentity.localIdentity !== origin.sourceStatementId ||
        entry.exportedStatementIndex !== origin.sourceStatementIndex || !slot || slot.shorthand || slot.moduleBodyPath ||
        slot.geometryOperand || slot.referenceOperand || slot.directConstSpan || slot.layerKeywordSpan ||
        slot.targetSegments.length !== 1 || slot.targetStatementId !== origin.sourceStatementId ||
        slot.targetStatementIndex !== origin.sourceStatementIndex || slot.name !== entry.name) return false;
    const block = compiled.statements[slot.blockStatementIndex];
    return block?.kind === "moduleExportBlock" && block.enclosing?.statementIndex === definition.statementIndex &&
      compiled.statementMap?.statementIdByStatementIndex?.get(slot.blockStatementIndex) === slot.blockStatementId &&
      block.entries[slot.entryIndex]?.name === slot.name &&
      sameSourceToken(slot.namePhysicalSpan, slot.name) && sameSourceToken(slot.targetPhysicalSpan, body.name);
  });
  if (matches.length !== 1) return null;
  const authoredRoles = compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles;
  if (!authoredRoles) return null;
  const exported = matches[0]!;
  const sourceSlot = exported.sourceSlot!;
  const reference = sourceReferenceBaseForProvenMember(receiver, exported.name, authoredRoles);
  if (!isCanonicalReferencePickReference(reference)) return null;
  const sourceText = referencePickAuthoredText(reference, undefined, authoredRoles);
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: sourceText, reference };
  return {
    receiver, slot: { name: exported.name, blockId: sourceSlot.blockStatementId, entryIndex: sourceSlot.entryIndex,
      sourceSpans: JSON.stringify([sourceSlot.namePhysicalSpan, sourceSlot.targetPhysicalSpan]) },
    occurrence: {
      exampleTailPublic: true, runtimeElementId, declarationIndex: origin.sourceStatementIndex,
      groupIndex: group.openingStatementIndex, exampleIndex: example.openingStatementIndex,
      instanceIndex: instance.statementIndex, definitionIndex: definition.statementIndex
    },
    leaf: {
      key: JSON.stringify([referencePickReferenceKey(reference), null]),
      optionKey: referencePickCandidateOptionKey(presentation),
      kind: "geometry", presentation, reference, sourceText, exampleTailScope: true
    }
  };
};

/** Call only after proving the selected ID's current local presentation and
 * its published Host occurrence; clipboard authority is still rechecked. */
export const canvasLocalExampleTailPublicLineCopyLeaf = (
  compiled: CompiledDslDocument, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => resolveCanvasExampleTailPublicLine(compiled, runtimeElementId)?.leaf ?? null;

/** The full graph route additionally has the exact delivered Rust result. */
export const canvasExampleTailPublicLineCopyLeaf = (
  compiled: CompiledDslDocument, geometry: ComputedGeometry | undefined, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => geometry?.kind === "line" && geometry.elementId === runtimeElementId
  ? canvasLocalExampleTailPublicLineCopyLeaf(compiled, runtimeElementId) : null;

/** Prove the exact public slot against both lexical snapshots at their own
 * Example tails. Projected indexes may differ; stable authored IDs do not. */
export const canvasPartialExampleTailPublicLineCopyLeaf = (
  authored: CompiledDslDocument, evaluation: EvaluationResult, runtimeElementId: string
): CanvasReferenceCopyLeaf | null => {
  const original = authored.moduleRuntimeContext;
  const projection = authored.unassignedReferenceDraft;
  const draft = projection?.compiled;
  const graph = original?.graph;
  const root = original?.documentFor(original.rootDocumentId);
  const projected = draft?.moduleRuntimeContext?.graph;
  if (authored.document !== null || !graph || !root || !projection || !draft?.document ||
      root.source !== graph.rootSource || projected?.rootSource !== graph.rootSource ||
      projected.dependencyFingerprints !== graph.dependencyFingerprints ||
      draft.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
      draft.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
      draft.statementMap?.sourceRevision !== graph.rootSource.sourceRevision ||
      evaluation.errors.length || evaluation.geometryValueErrors?.length ||
      !evaluation.effectiveEnabledElementIds?.has(runtimeElementId) ||
      !evaluation.effectiveVisibleElementIds?.has(runtimeElementId) ||
      !evaluation.evaluatedElementIds?.has(runtimeElementId)) return null;
  const geometry = evaluation.computedGeometry.get(runtimeElementId);
  if (geometry?.kind !== "line" || geometry.elementId !== runtimeElementId) return null;
  const result = resolveCanvasExampleTailPublicLine(draft, runtimeElementId);
  const draftIds = draft.statementMap.statementIdByStatementIndex;
  const markers = authored.graphUnassignedReferenceTargets;
  const entry = markers?.size === 1 ? markers.entries().next().value : undefined;
  const marker = entry?.[1].length === 1 ? entry[1][0] : undefined;
  if (!result || !draftIds || !marker || !entry) return null;
  const { exampleIndex, groupIndex, definitionIndex, instanceIndex, declarationIndex } = result.occurrence;
  const originalIndex = (projectedIndex: number) => {
    const id = draftIds.get(projectedIndex);
    if (!id || projection.excludedStatementIds.has(id)) return undefined;
    const matches = [...root.statementIdByStatementIndex].filter(([, authoredId]) => authoredId === id);
    return matches.length === 1 ? matches[0]?.[0] : undefined;
  };
  const [exampleAt, groupAt, definitionAt, instanceAt, declarationAt] =
    [exampleIndex, groupIndex, definitionIndex, instanceIndex, declarationIndex].map(originalIndex);
  if (exampleAt === undefined || groupAt === undefined || definitionAt === undefined ||
      instanceAt === undefined || declarationAt === undefined) return null;
  const [example, group, definition, instance, declaration] =
    [exampleAt, groupAt, definitionAt, instanceAt, declarationAt].map(index => root.statements[index]);
  const head = root.statements[entry[0]];
  const headId = root.statementIdByStatementIndex.get(entry[0]);
  if (head?.kind !== "extract" || head.declaration !== "transformCopy" ||
      marker.label !== "parts" || marker.geometryInterface !== "path" ||
      marker.structuredSlot?.field !== "source" || !marker.structuredSlot.name ||
      marker.authoredExampleStatementId !== draftIds.get(exampleIndex) ||
      !headId || !projection.excludedStatementIds.has(headId) ||
      example?.kind !== "example" || example.enclosing ||
      group?.kind !== "group" || group.enclosing?.statementIndex !== exampleAt ||
      instance?.kind !== "moduleInstance" || instance.enclosing?.statementIndex !== groupAt ||
      definition?.kind !== "moduleDefinition" || declaration?.kind !== "element" ||
      declaration.enclosing?.statementIndex !== definitionAt) return null;
  const namespace = root.sourceLexicalNamespace;
  const scope = [...namespace.scopeIndex.scopes.values()].find(scope => scope.kind === "example" && scope.openingStatementIndex === exampleAt);
  if (scope?.kind !== "example" || scope.openingStatementIndex !== exampleAt) return null;
  const receiver = resolveSourceLexicalPath(namespace, scope.exitStatementIndex, result.receiver);
  if (receiver.kind !== "resolved" || receiver.declaration.kind !== "moduleInstance" ||
      receiver.declaration.statementId !== draftIds.get(instanceIndex) ||
      receiver.declaration.statementIndex !== instanceAt) return null;
  const authoredInstance = root.moduleSemanticAnalysis.instancesByStatementId.get(receiver.declaration.statementId);
  const callee = authoredInstance?.callee?.definitionIdentity;
  const authoredDefinition = callee && root.moduleSemanticAnalysis.definitionsByStatementId.get(callee.localIdentity);
  if (authoredInstance?.calleeResolution !== "resolved" || callee?.documentId !== graph.rootDocumentId ||
      authoredDefinition?.statementId !== draftIds.get(definitionIndex)) return null;
  const slots = authoredDefinition?.exports.filter(slot => slot.kind === "geometry" && slot.interfaceType === "line" &&
    slot.exportedStatementId === draftIds.get(declarationIndex) && slot.name === result.slot.name &&
    slot.sourceSlot?.blockStatementId === result.slot.blockId && slot.sourceSlot.entryIndex === result.slot.entryIndex &&
    JSON.stringify([slot.sourceSlot.namePhysicalSpan, slot.sourceSlot.targetPhysicalSpan]) === result.slot.sourceSpans);
  return slots?.length === 1 ? result.leaf : null;
};

import {
  formatDslReferencePath, moduleGeometryInterfaceTypeOfElement, resolveAuthoredSourceGeometryDeclaration,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import type { ComputedGeometry } from "../types/geometry";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import { isPrivateModuleReferenceOrigin, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import {
  referencePickCandidateOptionKey,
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
          key, optionKey, kind: option.kind, reference, property,
          presentation: { ...option, properties: [property] },
          sourceText: referencePickAuthoredText(reference, property, stagedAuthoredGeometry)
        });
      }
    } else {
      if (!isCanonicalReferencePickReference(reference)) continue;
      const key = JSON.stringify([referenceKey, null]);
      if (!leaves.has(key)) leaves.set(key, {
        key, optionKey, kind: option.kind, reference, presentation: option,
        sourceText: referencePickAuthoredText(reference, undefined, stagedAuthoredGeometry)
      });
    }
  }
  return [...leaves.values()];
};

/** Definition-only spelling for one exact authored body declaration selected in its own Example. */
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
      (origin.moduleDefinitionIdentity?.documentId ?? origin.moduleDefinitionDocumentId ?? null) !== rootDocumentId ||
      !isPrivateModuleReferenceOrigin(runtimeElementId, compiled)) return null;

  const instance = namespace.allDeclarations.find(item => item.statementId === origin.instancePath[0]);
  const definition = namespace.declarationsByScope.get(namespace.scopeIndex.rootScopeId)
    ?.find(item => item.statementId === origin.moduleDefinitionStatementId);
  const declarationScope = namespace.scopeIndex.scopeOfStatement.get(origin.sourceStatementIndex);
  const declaration = declarationScope === undefined ? undefined : namespace.declarationsByScope.get(declarationScope)
    ?.find(item => item.statementId === origin.sourceStatementId && item.statementIndex === origin.sourceStatementIndex);
  if (instance?.kind !== "moduleInstance" || namespace.scopeIndex.scopes.get(instance.scopeId)?.kind !== "example" ||
      definition?.kind !== "moduleDefinition" || definition.scopeId !== namespace.scopeIndex.rootScopeId ||
      declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.extractPart || !moduleGeometryInterfaceTypeOfElement(declaration.statement)) return null;

  const segments = [declaration.name];
  let anchor = declaration;
  const moduleScope = `module:${definition.statementId}`;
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
  if (resolveAuthoredSourceGeometryDeclaration(namespace, anchor.statementIndex, path)?.statementId !== declaration.statementId) return null;

  const base = formatDslReferencePath(path);
  const reference = { base };
  if (!isCanonicalReferencePickReference(reference)) return null;
  const presentation: ReferencePickCandidateOption = { kind: "geometry", label: declaration.name, reference };
  return {
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: referencePickCandidateOptionKey(presentation),
    kind: "geometry", presentation, reference, sourceText: base, moduleDefinitionScope: definition.name
  };
};

/** Body copy currently uses the existing drawable reference candidate families. */
export const canvasReferenceCopyBodyGeometrySupported = (geometry: ComputedGeometry): boolean =>
  geometry.kind === "point" || geometry.kind === "line" || geometry.kind === "arcLine" ||
  geometry.kind === "bezierCurve" || geometry.kind === "offsetLine" ||
  geometry.kind === "joinedPath" || geometry.kind === "polyline";

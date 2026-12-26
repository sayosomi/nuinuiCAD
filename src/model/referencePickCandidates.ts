import { sourceLexicalCaptionsFor } from "./sourceLexicalCaptions";
import { referencePickPresentationPathFor, type ReferencePickPresentationPath } from "./referencePickPresentationPath";
import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { isUnassignedScalarGeometryName, rootStageSlotForPick, exactAuthoredRuntimeSourceOccurrenceFor, createExactAuthoredRuntimeSourceOccurrenceLookup, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import type { DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  numericComputedGeometryPropertiesFor,
  computedReferencePathValue,
  type NumericComputedGeometryProperty
} from "../geometry/numericExpressions";
import {
  numericGeometryStaticTargetForElementInDocument,
  numericGeometryStaticTargetForModuleInterface
} from "../geometry/numericGeometryProperties";
import {
  isModuleGeometryInterfaceAssignable,
  indexedForGroupTemplateDeclarationsAt,
  moduleParameterIndexAtPickAnchor,
  moduleGeometryInterfaceTypeOfElement,
  transformationOwnerAllowedAtPickAnchor,
  concreteEdgeOperandOrdinalAtPickTarget,
  type ModuleGeometryInterfaceType
} from "@nuinuicad/nui-language";
import {
  formatDslReferencePath,
  parseDslReferenceToken,
  resolveSourceLexicalPathSegments,
  transformationStageKey,
  typedGeometryStagesDependingOnOwners, geometryValueOccurrenceKey, occupiedConstructionPickSource
} from "@nuinuicad/nui-language";
import {
  resolveSourceLexicalPath, sourceNamedScopePath, staticSourceOwnerForStatement, staticExampleTailDeclarationPath,
  resolveSourceGeneratedPart,
  type DslReferencePath,
  type SourceLexicalNamespaceIndex
} from "@nuinuicad/nui-language";
import type { MaterializedExecutionStatement } from "@nuinuicad/nui-language";
import { effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import { effectiveEnabledElementIds } from "@nuinuicad/nui-language";
import { elementQualifiedNameParts } from "@nuinuicad/nui-language";
import {
  isLineEndpointPointKey,
  selectablePointsForGeometry
} from "./pointAnchors";
import type {
  CadElement,
  ComputedGeometry,
  ComputedPoint,
  ElementId,
  EvaluationResult,
  PointAnchor
} from "../types/geometry";
import { runtimeOnlyElementTypes } from "../types/geometry";
import type {
  CanonicalGeometrySourceReference,
  ModuleSemanticCandidateContext
} from "./moduleSemanticCandidateBoundary";
import { directPublishedGeometryResolverForPick, exampleTransformCopyReference, savedGeneratedPublicCopyReference, isAuthoredDirectPointKey, sourceReferenceForProvenGeneratedPart, sourceReferenceForRootTemplate, sourceReferenceForRuntimeElement, sourceReferenceText } from "./moduleSemanticCandidateBoundary";
import { shadowedModuleLinePickScope, sourceReferenceForRuntimeElementAtSourceAnchor } from "./sourceAnchoredModuleSemanticCandidate";
import { pickCandidateGeometries, pickGeometryForOwner, elementsByIdForPickCandidateGeometries, type PickCandidateGeometry } from "./pickCandidateGeometry";

import type { GeneratedCanvasSelection, GeneratedCanvasSelectionIndex } from "./generatedCanvasSelection";

export type ReferencePickPointOption = {
  kind: "point";
  label: string;
  anchor: PointAnchor;
  point: ComputedPoint;
  reference: CanonicalGeometrySourceReference;
  /** Exact receiving occurrence, not the caller drawable's origin. Opt-in. */
  moduleParameterBinding?: {
    instancePath: readonly string[];
    stagePath?: readonly string[];
  };
};

export type ReferencePickGeometryOption = {
  kind: "geometry";
  label: string;
  reference: CanonicalGeometrySourceReference;
};

export type ReferencePickNumericSubgeometry =
  | { kind: "body" }
  | {
      kind: "point";
      anchor: Extract<PointAnchor, { mode: "derived" }>;
    };

export type ReferencePickNumericPropertyOption = {
  kind: "numericProperty";
  label: string;
  reference: CanonicalGeometrySourceReference;
  subgeometry: ReferencePickNumericSubgeometry;
  properties: readonly NumericComputedGeometryProperty[];
  /** Present only for semantic-point numeric options; never part of Source. */
  point?: ComputedPoint;
};

export type ReferencePickCandidateOption = (
  | ReferencePickPointOption
  | ReferencePickGeometryOption
  | ReferencePickNumericPropertyOption
) & { authority?: { status: "confirmed" | "unverified" | "incompatible"; reason: string }; presentationPath?: ReferencePickPresentationPath };

export type ReferencePickCandidate = {
  elementId: ElementId;
  actualGeometryInterface: ModuleGeometryInterfaceType;
  options: readonly ReferencePickCandidateOption[];
  /** Value-position geometry selected by the compiler at the source anchor.
   * Mutation selectors keep the ordinary drawable presentation. */
  geometry?: ComputedGeometry;
  authority?: { status: "confirmed" | "unverified" | "incompatible" | "unidentifiable"; reason: string };
};

/** Compiler-resolved identity for an ordinary Source geometry reference at
 * one exact Pick target scope. Module instance declarations in the resolved
 * path distinguish materialized exports that share one definition identity. */
export type ReferencePickSourceIdentity = {
  declarationStatementId: string;
  declarationDocumentId?: string;
  moduleInstanceStatementIds: readonly string[];
  moduleInstanceIdentityKeys?: readonly string[];
};

export const referencePickSourceIdentityAtTarget = (
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget,
  reference: CanonicalGeometrySourceReference
): ReferencePickSourceIdentity | null => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return null;
  const authored = compiled.stagedRootScalarReferenceRoles;
  const member = authored ? reference.authoredMember : undefined;
  const useIndex = target.sourceAnchor.statementIndex;
  const path = parseDslReferenceToken(reference.base);
  const pathOptions = { authoredRolePath: authored };

  if (!member) {
    const resolution = resolveSourceLexicalPathSegments(namespace, useIndex, path, pathOptions);
    const declaration = resolution.lookup.kind === "resolved" ? resolution.lookup.declaration : null;
    const valueType = declaration?.statement.kind === "typedDeclaration" ? declaration.statement.valueType : null;
    const typedGeometry = authored && compiled.document && (reference.occurrenceIndex === undefined
      ? valueType
      : valueType?.kind === "array" ? valueType.elementType : null);
    if (declaration && (declaration.kind === "geometry" ||
        typedGeometry && (typedGeometry.kind === "point" || typedGeometry.kind === "line" || typedGeometry.kind === "path"))) {
      return {
        declarationStatementId: declaration.statementId,
        moduleInstanceStatementIds: resolution.segments
          .filter((declaration) => declaration.kind === "moduleInstance")
          .map((declaration) => declaration.statementId)
      };
    }
    if (authored || path.segments.length < 2) return null;
  }

  const receiver = member ? parseDslReferenceToken(member.receiver)
    : { absolute: path.absolute, segments: path.segments.slice(0, -1) };
  if (member && formatDslReferencePath({ absolute: receiver.absolute, segments: [...receiver.segments, member.name] }) !== reference.base) return null;
  const instancePath = resolveSourceLexicalPathSegments(namespace, useIndex, receiver, pathOptions);
  if (instancePath.lookup.kind !== "resolved") return null;
  if (member && instancePath.lookup.declaration.kind === "extract") {
    const generated = resolveSourceGeneratedPart(namespace, instancePath.lookup.declaration, member.name);
    return generated.kind === "resolved" && generated.declaration.kind === "geometry"
      ? { declarationStatementId: generated.declaration.statementId, moduleInstanceStatementIds: [] } : null;
  }
  if (instancePath.lookup.declaration.kind !== "moduleInstance") return null;
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(instancePath.lookup.declaration.statementId);
  if (!instance?.callee || instance.calleeResolution !== "resolved") return null;
  const definition = instance.callee.definition ??
    compiled.moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity) ??
    compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(instance.callee.definitionStatementId);
  const exported = definition?.exports.find((entry) => entry.kind === "geometry" && entry.name === (member?.name ?? path.segments.at(-1)));
  if (!exported) return null;
  const moduleInstances = instancePath.segments.filter((declaration) => declaration.kind === "moduleInstance");
  const moduleInstanceIdentityKeys = moduleInstances.map((declaration) => {
    const semantic = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(declaration.statementId);
    return semantic?.identity
      ? JSON.stringify([semantic.identity.documentId, semantic.identity.localIdentity])
      : declaration.statementId;
  });
  return {
    declarationStatementId: exported.exportedStatementId,
    ...(exported.exportedIdentity?.documentId
      ? { declarationDocumentId: exported.exportedIdentity.documentId }
      : definition?.identity?.documentId ? { declarationDocumentId: definition.identity.documentId } : {}),
    moduleInstanceStatementIds: moduleInstances.map((declaration) => declaration.statementId),
    moduleInstanceIdentityKeys
  };
};

type ReferencePickExecutionEntry = Pick<
  MaterializedExecutionStatement,
  "statement" | "sourceStatementId" | "sourceStatementIndex" | "runtimeElementId" | "instancePath" | "origin"
>;

type CandidateContext = {
  stagedAuthoredMembers?: true;
  target: DslReferencePickTarget | null;
  compiled: CompiledDslDocument;
  namespace: SourceLexicalNamespaceIndex;
  moduleSemanticContext: ModuleSemanticCandidateContext | null;
  elements: readonly CadElement[];
  /** Selected-element queries can supply just the proven structural ancestry. */
  pathElements?: CadElement[];
  generatedRootLookup?: GeneratedRootLookup;
};

const numericReferenceGeometryFor = (
  geometry: ComputedGeometry
): Extract<ComputedGeometry, { kind: "point" | "line" | "arcLine" | "bezierCurve" | "offsetLine" | "joinedPath" | "polyline" }> | null =>
  geometry.kind === "point" ||
  geometry.kind === "line" ||
  geometry.kind === "arcLine" ||
  geometry.kind === "bezierCurve" ||
  geometry.kind === "offsetLine" ||
  geometry.kind === "joinedPath" ||
  geometry.kind === "polyline"
    ? geometry
    : null;

const numericPropertiesForSubgeometry = (
  geometry: Extract<ComputedGeometry, { kind: "point" | "line" | "arcLine" | "bezierCurve" | "offsetLine" | "joinedPath" | "polyline" }>,
  subgeometry: ReferencePickNumericSubgeometry
): readonly NumericComputedGeometryProperty[] => {
  if (geometry.kind === "point") return subgeometry.kind === "body" ? ["x", "y"] : [];
  if (subgeometry.kind === "body") {
    if (geometry.kind === "arcLine") return ["length", "radius", "sweepAngleDeg"];
    return ["length"];
  }

  const pointKey = subgeometry.anchor.pointKey;
  if (pointKey === "start") {
    if (geometry.kind === "bezierCurve") {
      return [
        "startPoint.x",
        "startPoint.y",
        "startAngleDeg",
        "startHandleLength"
      ];
    }
    if (geometry.kind === "arcLine") {
      return ["startPoint.x", "startPoint.y", "startAngleDeg", "startRadiusAngleDeg"];
    }
    return ["startPoint.x", "startPoint.y", "startAngleDeg"];
  }
  if (pointKey === "end") {
    if (geometry.kind === "bezierCurve") {
      return [
        "endPoint.x",
        "endPoint.y",
        "endAngleDeg",
        "endHandleLength"
      ];
    }
    if (geometry.kind === "arcLine") {
      return ["endPoint.x", "endPoint.y", "endAngleDeg", "endRadiusAngleDeg"];
    }
    return ["endPoint.x", "endPoint.y", "endAngleDeg"];
  }
  if (geometry.kind === "arcLine" && pointKey === "center") {
    return ["centerPoint.x", "centerPoint.y"];
  }
  if (geometry.kind === "bezierCurve" && pointKey.startsWith("intermediate:")) {
    const stableId = pointKey.slice("intermediate:".length);
    const slot = geometry.intermediateSlotIds.indexOf(stableId);
    if (slot < 0) return [];
    const index = slot + 1;
    return [
      `intermediatePoints[${index}].x`,
      `intermediatePoints[${index}].y`,
      `intermediatePoints[${index}].incomingHandleAngleDeg`,
      `intermediatePoints[${index}].incomingHandleLength`,
      `intermediatePoints[${index}].outgoingHandleAngleDeg`,
      `intermediatePoints[${index}].outgoingHandleLength`
    ];
  }
  return [];
};

const numericPropertiesForHit = (
  geometry: Extract<ComputedGeometry, { kind: "point" | "line" | "arcLine" | "bezierCurve" | "offsetLine" | "joinedPath" | "polyline" }>,
  subgeometry: ReferencePickNumericSubgeometry,
  staticTarget: Parameters<typeof numericComputedGeometryPropertiesFor>[1]
): NumericComputedGeometryProperty[] => {
  const staticallySupported = new Set(numericComputedGeometryPropertiesFor(geometry, staticTarget));
  return numericPropertiesForSubgeometry(geometry, subgeometry).filter((property) =>
    staticallySupported.has(property) && Number.isFinite(computedReferencePathValue(geometry, property))
  );
};

const numericSubgeometryForAnchor = (
  anchor: PointAnchor
): ReferencePickNumericSubgeometry | null => anchor.mode === "derived"
  ? { kind: "point", anchor }
  : null;

export const referencePickNumericSubgeometryKey = (
  subgeometry: ReferencePickNumericSubgeometry
) => JSON.stringify(subgeometry);

export const referencePickCandidateOptionKey = (
  option: ReferencePickCandidateOption
) => JSON.stringify([
  option.kind,
  option.reference.base,
  option.reference.occurrenceIndex ?? null,
  option.reference.pointKey ?? null,
  option.kind === "numericProperty" ? referencePickNumericSubgeometryKey(option.subgeometry) : null
]);

const moduleDefinitionForScope = (
  namespace: SourceLexicalNamespaceIndex,
  scopeId: string
): string | null => {
  let current: string | null = scopeId;
  while (current) {
    if (current.startsWith("module:")) return current.slice("module:".length);
    current = namespace.scopeIndex.scopes.get(current)?.parentId ?? null;
  }
  return null;
};

const declarationByStatementId = (
  namespace: SourceLexicalNamespaceIndex,
  statementId: string
) => namespace.allDeclarations.find((declaration) => declaration.statementId === statementId);

type GeometryDeclaration = SourceLexicalNamespaceIndex["allDeclarations"][number];
type GeneratedRootLookup = {
  elementsById: ReadonlyMap<ElementId, CadElement>;
  declarationsById: ReadonlyMap<string, GeometryDeclaration>;
  geometryDeclarationsByIndex: ReadonlyMap<number, GeometryDeclaration>;
  indexedRootTemplates: (name: string) => ReturnType<typeof indexedForGroupTemplateDeclarationsAt>;
  exactSelectedOccurrenceFor: ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>;
};

const declarationForEntry = (entry: ReferencePickExecutionEntry, context: CandidateContext) =>
  context.generatedRootLookup
    ? context.generatedRootLookup.declarationsById.get(entry.sourceStatementId)
    : declarationByStatementId(context.namespace, entry.sourceStatementId);

const ordinarySourceReference = (
  entry: ReferencePickExecutionEntry,
  element: CadElement,
  context: CandidateContext
): CanonicalGeometrySourceReference | null => {
  if (entry.instancePath.length !== 0) return null;
  if (moduleDefinitionForScope(context.namespace, (context.target?.sourceAnchor.scopeId ?? context.namespace.scopeIndex.rootScopeId)) !== null) {
    return null;
  }
  const declaration = declarationForEntry(entry, context);
  if (!declaration || declaration.kind !== "geometry") return null;

  const useIndex = context.target?.sourceAnchor.statementIndex ?? 0;
  const referenceForResolvedPath = (path: DslReferencePath): CanonicalGeometrySourceReference =>
    (context.stagedAuthoredMembers ? sourceReferenceForProvenGeneratedPart(context.namespace, useIndex, path, declaration) : null) ??
    { base: formatDslReferencePath(path) };

  const candidates = [
    [declaration.name],
    elementQualifiedNameParts(element, context.pathElements ?? [...context.elements])
  ];
  // Virtual extract namespaces do not have a runtime group. Build their path
  // from canonical lexical owners, then prove it through the ordinary resolver.
  const lexicalPath = [declaration.name];
  const staticOwner = context.namespace.namespaceTransition
    ? staticSourceOwnerForStatement(context.namespace, declaration.statementIndex) : null;
  const namedPath = context.namespace.namespaceTransition
    ? sourceNamedScopePath(context.compiled.statements, context.namespace,
      declaration.scopeId, staticOwner?.boundary.id ?? context.namespace.scopeIndex.rootScopeId) : null;
  if (namedPath) lexicalPath.unshift(...namedPath);
  else {
    let scope = context.namespace.scopeIndex.scopeOfStatement.get(declaration.statementIndex);
    while (scope && scope !== "root") {
      const owner = context.namespace.allDeclarations.find(item =>
        (item.kind === "extract" && `extract:${item.statementId}` === scope) ||
        (item.kind === "group" && `group:${item.statementId}` === scope));
      if (owner) lexicalPath.unshift(owner.name);
      scope = context.namespace.scopeIndex.scopes.get(scope)?.parentId ?? undefined;
    }
  }
  candidates.push(lexicalPath);
  for (const segments of candidates) {
    if (segments.length === 0) continue;
    const resolution = resolveSourceLexicalPath(
      context.namespace,
      (context.target?.sourceAnchor.statementIndex ?? 0),
      { absolute: false, segments }
    );
    if (
      resolution.kind === "resolved" &&
      resolution.declaration.statementId === declaration.statementId
    ) {
      return referenceForResolvedPath({ absolute: false, segments });
    }
  }
  // Browse keeps its root-context spelling. For a specific Source target,
  // a nearer declaration may shadow even the fully qualified relative path.
  if (!context.target) return null;
  const absolutePath = { absolute: true, segments: lexicalPath };
  const resolved = resolveSourceLexicalPath(context.namespace, context.target.sourceAnchor.statementIndex, absolutePath);
  return resolved.kind === "resolved" && resolved.declaration.statementId === declaration.statementId
    ? referenceForResolvedPath(absolutePath)
    : null;
};

const canonicalReferenceForEntry = (
  entry: ReferencePickExecutionEntry,
  element: CadElement,
  context: CandidateContext
): CanonicalGeometrySourceReference | null => entry.origin?.kind === "moduleBody"
  ? context.moduleSemanticContext
    ? context.target ? sourceReferenceForRuntimeElementAtSourceAnchor({
        runtimeElementId: entry.runtimeElementId,
        target: context.target!.sourceAnchor,
        shadowedLineScope: shadowedModuleLinePickScope(context.compiled, context.target),
        context: context.moduleSemanticContext
      }) : sourceReferenceForRuntimeElement({ runtimeElementId: entry.runtimeElementId, context: context.moduleSemanticContext })
    : null
  : ordinarySourceReference(entry, element, context);

const generatedModuleReferenceFor = (
  candidate: PickCandidateGeometry,
  entry: ReferencePickExecutionEntry,
  context: CandidateContext
): CanonicalGeometrySourceReference | null => {
  const anchor = context.target?.sourceAnchor;
  const origin = entry.origin;
  if (candidate.generatedOccurrenceIndex === undefined || !anchor || origin?.kind !== "moduleBody" ||
      context.target?.syntax === "transformationTarget" ||
      moduleDefinitionForScope(context.namespace, anchor.scopeId) !== origin.moduleDefinitionStatementId ||
      (origin.sourceDocumentId && origin.sourceDocumentId !== context.compiled.moduleRuntimeContext?.rootDocumentId)) return null;
  const lookup = resolveSourceLexicalPath(context.namespace, anchor.statementIndex, { absolute: false, segments: [entry.statement.name] });
  if (lookup.kind !== "undefined") return null;
  const { declarations } = indexedForGroupTemplateDeclarationsAt(
    context.namespace, context.compiled.statements, anchor.statementIndex, entry.statement.name
  );
  if (declarations.length !== 1 || declarations[0]?.statementId !== entry.sourceStatementId) return null;
  return { base: entry.statement.name, occurrenceIndex: candidate.generatedOccurrenceIndex };
};

const sourceReferenceForGeneratedRootCandidate = (
  occurrenceIndex: number | undefined,
  entry: ReferencePickExecutionEntry,
  element: CadElement,
  context: CandidateContext
): CanonicalGeometrySourceReference | null => {
  if (
    occurrenceIndex === undefined ||
    entry.instancePath.length !== 0 ||
    entry.origin?.kind === "moduleBody" ||
    moduleDefinitionForScope(context.namespace, (context.target?.sourceAnchor.scopeId ?? context.namespace.scopeIndex.rootScopeId)) !== null ||
    (context.target && context.target.expectedGeometryInterface !== "point") ||
    context.target?.syntax === "transformationTarget" ||
    (context.target && entry.sourceStatementIndex >= context.target.sourceAnchor.statementIndex)
  ) return null;
  const declaration = declarationForEntry(entry, context);
  if (!declaration || declaration.kind !== "geometry") return null;
  const useIndex = context.target?.sourceAnchor.statementIndex ?? 0;
  const lexical = sourceLexicalCaptionsFor(context.compiled)(declaration.scopeId);
  const templatePath = lexical ? [...lexical.map(scope=>scope.label),declaration.name] :
    elementQualifiedNameParts(element, context.pathElements ?? [...context.elements]);
  const spelling=formatDslReferencePath({absolute:false,segments:templatePath});
  const generated = context.generatedRootLookup?.indexedRootTemplates(spelling) ??
    indexedForGroupTemplateDeclarationsAt(context.namespace, context.compiled.statements, useIndex, spelling);
  if (generated.declarations.length!==1 || generated.declarations[0]?.statementId!==entry.sourceStatementId) return null;
  if (
    resolveSourceLexicalPath(context.namespace, (context.target?.sourceAnchor.statementIndex ?? 0), {
      absolute: false,
      segments: templatePath
    }).kind !== "undefined"
  ) return null;
  // The evaluator row makes a visible root generated endpoint addressable even
  // when its loop-scoped template name is outside ordinary lexical lookup.
  return sourceReferenceForRootTemplate({
    templatePath,
    occurrenceIndex
  });
};

const candidateVisibility = (
  elements: readonly CadElement[],
  evaluation: EvaluationResult,
  includeHidden: boolean
) => {
  const sourceElements = [...elements];
  const enabled = evaluation.effectiveEnabledElementIds ?? effectiveEnabledElementIds(sourceElements);
  const evaluated = evaluation.evaluatedElementIds;
  const canvasVisible = effectiveCanvasVisibleElementIds({
    elements: sourceElements,
    evaluation,
  });
  return (elementId: ElementId, geometryId = elementId, requireGeometryVisibility = false) =>
    !evaluation.calculationOnlyElementIds?.has(elementId)&&!evaluation.calculationOnlyElementIds?.has(geometryId)&&
    (enabled.has(elementId) || enabled.has(geometryId)) &&
    (includeHidden || (requireGeometryVisibility
      ? canvasVisible.has(geometryId)
      : canvasVisible.has(elementId) || canvasVisible.has(geometryId))) &&
    (!evaluated || evaluated.has(elementId) || evaluated.has(geometryId)) &&
    evaluation.computedGeometry.has(geometryId);
};

const sourceExecutionEntries = (
  compiled: CompiledDslDocument,
  namespace: SourceLexicalNamespaceIndex
): ReferencePickExecutionEntry[] => {
  const statementMap = compiled.statementMap;
  if (!statementMap) return [];

  return [...statementMap.elementIdByStatementIndex.entries()].flatMap(([sourceStatementIndex, runtimeElementId]) => {
    const statement = compiled.statements[sourceStatementIndex];
    const declaration = namespace.allDeclarations.find((candidate) =>
      candidate.statementIndex === sourceStatementIndex && candidate.kind === "geometry"
    );
    if (!statement || !declaration) return [];
    return [{
      statement,
      sourceStatementId: declaration.statementId,
      sourceStatementIndex,
      runtimeElementId,
      instancePath: []
    } satisfies ReferencePickExecutionEntry];
  });
};

const referenceWithPointKey = (
  reference: CanonicalGeometrySourceReference,
  anchor: PointAnchor
): CanonicalGeometrySourceReference | null => {
  if (anchor.mode === "reference") return reference;
  if (anchor.mode !== "derived" || !isAuthoredDirectPointKey(anchor.pointKey)) return null;
  return { ...reference, pointKey: anchor.pointKey };
};

const stageForValueUse = (
  entry: ReferencePickExecutionEntry, context: CandidateContext, target: DslReferencePickTarget
): readonly string[] | undefined => {
  // An exported owner crosses a completed Module invocation. Within its own
  // definition, the ordinary compiler source-use binding selects the prefix.
  const targetModule = moduleDefinitionForScope(context.namespace, target.sourceAnchor.scopeId);
  if (entry.origin?.kind === "moduleBody" && entry.origin.moduleDefinitionStatementId !== targetModule) {
    return ["final"];
  }
  return referencePickLocalValueStageAt(context.compiled, target, entry.sourceStatementId, entry.sourceStatementIndex);
};

/** The canonical same-owner Source-stage selection, shared by drawable and
 * typed measurement candidates. Cross-module publication remains separate. */
export const referencePickLocalValueStageAt = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget, sourceStatementId: string, sourceStatementIndex: number
): readonly string[] | undefined =>
  compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.resolveGeometryStageSelection?.({
    statementId: sourceStatementId, statementIndex: sourceStatementIndex,
    useStatementIndex: target.sourceAnchor.statementIndex, members: []
  }).stagePath;

const geometryAtPickStage = (
  candidate: PickCandidateGeometry, evaluation: EvaluationResult, stagePath: readonly string[]
) => {
  const owner = candidate.geometry.elementId;
  if (stagePath.length === 1 && stagePath[0] === "final") return candidate.geometry;
  const publication=runtimeGeometryStagePublication(evaluation,owner,stagePath);
  return publication?.elementId===owner?publication:undefined;
};

const geometryForValueUse = (
  candidate: PickCandidateGeometry,
  entry: ReferencePickExecutionEntry,
  context: CandidateContext,
  evaluation: EvaluationResult
): ComputedGeometry | undefined => {
  if (!context.target) return candidate.geometry;
  const phase = context.compiled.unassignedReferenceDraft?.rootStagePhase;
  if (phase && rootStageSlotForPick(context.compiled, context.target)?.phase === "stagePoint" &&
      candidate.geometry.kind === "point" && (entry.instancePath.length === 0 ||
        (entry.origin?.kind === "moduleBody" &&
          entry.origin.sourceDocumentId === context.compiled.moduleRuntimeContext?.rootDocumentId &&
          entry.instancePath.length === 1 && rootStageSlotForPick(context.compiled, context.target)?.exampleInstanceIds?.includes(entry.instancePath[0]!))) &&
      phase.pointOwnerIds.has(entry.sourceStatementId)) return candidate.geometry;
  const stagePath = stageForValueUse(entry, context, context.target);
  return stagePath && geometryAtPickStage(candidate, evaluation, stagePath);
};

const parameterOptionsFor = ({
  candidate,
  compiled,
  evaluation,
  target,
  definitionId,
  elementsById,
  retainModuleParameterBindings
}: {
  candidate: PickCandidateGeometry;
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  target: DslReferencePickTarget;
  definitionId: string;
  elementsById: Map<ElementId, CadElement>;
  retainModuleParameterBindings?: true;
}): ReferencePickCandidateOption[] => {
  if (target.syntax === "transformationTarget") return [];
  const bindings = compiled.moduleGeometryRuntime?.parameterBindingsByDrawableId?.get(candidate.templateElement.id) ?? [];
  const ownerId = candidate.geometry.elementId;
  const rootId = compiled.moduleRuntimeContext?.rootDocumentId;
  const options = new Map<string, ReferencePickCandidateOption>();
  const add = (option: ReferencePickCandidateOption) => {
    const key = referencePickCandidateOptionKey(option);
    const binding = option.kind === "point" ? option.moduleParameterBinding : undefined;
    options.set(binding ? JSON.stringify([key, binding]) : key, option);
  };
  for (const binding of bindings) {
    const parameter = binding.parameter;
    if (parameter.definitionStatementId !== definitionId ||
        (parameter.definitionIdentity && parameter.definitionIdentity.documentId !== rootId) ||
        (binding.occurrenceBindingKey === undefined
          ? candidate.generatedOccurrenceIndex !== undefined
          : evaluation.moduleParameterOccurrences?.get(binding.occurrenceBindingKey) !== ownerId) ||
        moduleParameterIndexAtPickAnchor(compiled, target.sourceAnchor, definitionId, parameter.name) !== parameter.parameterIndex) continue;
    const { stagePath } = binding;
    const geometry = stagePath?.length ? geometryAtPickStage(candidate, evaluation, stagePath) : candidate.geometry;
    if (!geometry) continue;
    const reference: CanonicalGeometrySourceReference = {
      base: parameter.name,
      ...(binding.collectionIndex === undefined ? {} : { occurrenceIndex: binding.collectionIndex })
    };
    const label = sourceReferenceText(reference)!;
    const points = selectablePointsForGeometry(geometry, elementsById);
    if (target.role === "numericPropertyBase") {
      const staticTarget = numericGeometryStaticTargetForModuleInterface(binding.geometryType);
      if (binding.pointKey) {
        const point = points.find((item) => item.anchor.mode === "derived" && item.anchor.pointKey === binding.pointKey);
        if (point) {
          const subgeometry = numericSubgeometryForAnchor(point.anchor);
          const properties = numericPropertiesForHit(point.point, { kind: "body" }, staticTarget);
          if (subgeometry && properties.length) add({ kind: "numericProperty", label, reference, subgeometry, properties, point: point.point });
        }
        continue;
      }
      const numeric = numericReferenceGeometryFor(geometry);
      if (!numeric) continue;
      const properties = numericPropertiesForHit(numeric, { kind: "body" }, staticTarget);
      if (properties.length) add({ kind: "numericProperty", label, reference, subgeometry: { kind: "body" },
        ...(numeric.kind === "point" ? { point: numeric } : {}), properties });
      for (const point of points) {
        const subgeometry = numericSubgeometryForAnchor(point.anchor);
        if (!subgeometry) continue;
        const properties = numericPropertiesForHit(numeric, subgeometry, staticTarget);
        if (properties.length) add({ kind: "numericProperty", label: point.label, reference, subgeometry, properties, point: point.point });
      }
    } else if (target.expectedGeometryInterface === "point" || (target.copySource && binding.geometryType === "point")) {
      for (const point of points) {
        const pointKey = point.anchor.mode === "derived" ? point.anchor.pointKey : undefined;
        if (binding.pointKey && binding.pointKey !== pointKey) continue;
        if (target.role === "endpoint" && (!pointKey || !isLineEndpointPointKey(pointKey))) continue;
        if (pointKey && !binding.pointKey && !isLineEndpointPointKey(pointKey)) continue;
        const pointReference = binding.pointKey || !pointKey ? reference : { ...reference, pointKey };
        add({
          kind: "point", label: sourceReferenceText(pointReference)!, reference: pointReference,
          anchor: point.anchor, point: point.point,
          ...(retainModuleParameterBindings ? { moduleParameterBinding: {
            instancePath: binding.instancePath, stagePath: binding.stagePath
          } } : {})
        });
      }
    } else if (!binding.pointKey && isModuleGeometryInterfaceAssignable(binding.geometryType, target.expectedGeometryInterface)) {
      add({ kind: "geometry", label, reference });
    }
  }
  return [...options.values()];
};

/** Shared Browse/numeric Pick option construction for one canonical drawable. */
const valueOptionsForGeometry = (
  geometry: ComputedGeometry,
  element: CadElement,
  entry: ReferencePickExecutionEntry,
  actualGeometryInterface: ModuleGeometryInterfaceType,
  reference: CanonicalGeometrySourceReference,
  context: CandidateContext,
  elementsById: Map<ElementId, CadElement>,
  includeReferenceOptions: boolean
): ReferencePickCandidateOption[] | null => {
  const numericGeometry = numericReferenceGeometryFor(geometry);
  if (!numericGeometry) return null;
  const staticTarget = entry.origin?.kind === "moduleBody"
    ? numericGeometryStaticTargetForModuleInterface(actualGeometryInterface)
    : numericGeometryStaticTargetForElementInDocument(element, context.elements);
  const points = selectablePointsForGeometry(numericGeometry, elementsById);
  const numericOptions: ReferencePickCandidateOption[] = includeReferenceOptions
    ? [...(numericGeometry.kind === "point" ? [] : [{ kind: "geometry" as const, label: geometry.name, reference }]), ...points.flatMap<ReferencePickPointOption>(point => {
      const ref = referenceWithPointKey(reference, point.anchor);
      return ref ? [{ kind: "point", label: point.label, anchor: point.anchor, point: point.point, reference: ref }] : [];
    })] : [];
  const bodyProperties = numericPropertiesForHit(numericGeometry, { kind: "body" }, staticTarget);
  if (bodyProperties.length > 0) {
    numericOptions.push({
      kind: "numericProperty",
      label: geometry.name,
      reference,
      subgeometry: { kind: "body" },
      ...(numericGeometry.kind === "point" ? { point: numericGeometry } : {}),
      properties: bodyProperties
    });
  }

  for (const selectablePoint of points) {
    const subgeometry = numericSubgeometryForAnchor(selectablePoint.anchor);
    if (!subgeometry) continue;
    const properties = numericPropertiesForHit(numericGeometry, subgeometry, staticTarget);
    if (properties.length === 0) continue;
    numericOptions.push({
      kind: "numericProperty",
      label: selectablePoint.label,
      reference,
      subgeometry,
      properties,
      point: selectablePoint.point
    });
  }

  return numericOptions;
};

const pathElementsForSelectedElement = (
  element: CadElement, elements: readonly CadElement[], indexedElements?: ReadonlyMap<ElementId, CadElement>
): CadElement[] => {
  // The existing name formatter indexes only this path, not the whole Canvas.
  const parents: CadElement[] = [];
  const visited = new Set<ElementId>();
  let parentId = element.parentGroupId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = indexedElements ? indexedElements.get(parentId) : elements.find(candidate => candidate.id === parentId);
    if (!parent) break;
    parents.push(parent);
    parentId = parent.parentGroupId;
  }
  return parents;
};

export type ReferencePickSelectedCandidate = ReferencePickCandidate & {
  /** Copy-only proof for a coordinate authored directly in the current Example. */
  ownExampleCoordinate?: true;
  exampleTailScope?: true;
  savedGeneratedPublicCopy?: true;
  identity: {
    runtimeElementId: ElementId;
    sourceStatementId: string;
    sourceDocumentId?: string;
    instancePath: readonly string[];
    generated?: Pick<GeneratedCanvasSelection, "templateElementId" | "ordinal" | "occurrencePath">;
  };
};

/** Compiler-only canonical identity of one direct authored drawable.
 * This does not establish an evaluation, Canvas eligibility or edit authority. */
const resolveSelectedEntry = (
  compiled: CompiledDslDocument, selectedElementId: ElementId, stagedAuthoredMembers?: true,
  generatedRootLookup?: GeneratedRootLookup
) => {
  const { document, sourceLexicalNamespace: namespace, statementMap, moduleMaterialization: materialization } = compiled;
  if (!document || !namespace || !statementMap) return null;
  const element = generatedRootLookup
    ? generatedRootLookup.elementsById.get(selectedElementId)
    : document.elements.find(candidate => candidate.id === selectedElementId);
  if (!element || runtimeOnlyElementTypes.has(element.type)) return null;

  const origin = materialization?.originByRuntimeElementId.get(selectedElementId);
  const owner=compiled.moduleRuntimeContext
    ?(generatedRootLookup?generatedRootLookup.exactSelectedOccurrenceFor(selectedElementId):
      exactAuthoredRuntimeSourceOccurrenceFor({...compiled,statementMap},selectedElementId))?.owner:undefined;
  if(compiled.moduleRuntimeContext&&(!owner||owner.origin!==origin))return null;
  let entry: ReferencePickExecutionEntry | undefined;
  if (origin) {
    entry = materialization?.executionStatements.find(candidate => candidate.runtimeElementId === selectedElementId);
    if (!entry || entry.origin !== origin||owner&&(entry.sourceStatementId!==owner.sourceStatementId||
       entry.sourceStatementIndex!==owner.sourceStatementIndex)) return null;
  } else {
    const info = statementMap.byElementId.get(selectedElementId);
    if (!info || statementMap.elementIdByStatementIndex.get(info.statementIndex) !== selectedElementId) return null;
    const statement = compiled.statements[info.statementIndex];
    const declaration = generatedRootLookup
      ? generatedRootLookup.geometryDeclarationsByIndex.get(info.statementIndex)
      : namespace.allDeclarations.find(candidate =>
          candidate.statementIndex === info.statementIndex && candidate.kind === "geometry"
        );
    if (!statement || !declaration||owner&&(owner.kind!=="ordinary"||owner.sourceStatementId!==declaration.statementId||
       owner.sourceStatementIndex!==declaration.statementIndex)) return null;
    entry = {
      statement, sourceStatementId: declaration.statementId, sourceStatementIndex: info.statementIndex,
      runtimeElementId: selectedElementId, instancePath: []
    };
  }
  const actualGeometryInterface = moduleGeometryInterfaceTypeOfElement(entry.statement);
  if (!actualGeometryInterface) return null;
  const context: CandidateContext = {
    target: null, compiled, namespace, elements: document.elements, stagedAuthoredMembers,
    pathElements: origin?.kind === "moduleBody" ? undefined
      : pathElementsForSelectedElement(element, document.elements, generatedRootLookup?.elementsById),
    generatedRootLookup,
    moduleSemanticContext: materialization ? {
      stagedAuthoredMembers,
      moduleMaterialization: materialization,
      moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
      moduleRuntimeContext: compiled.moduleRuntimeContext,
      sourceLexicalNamespace: namespace,
      statementInfoByElementId: statementMap.byElementId
    } : null
  };
  const sourceDocumentId = origin?.sourceDocumentId ?? materialization?.rootDocumentId;
  const identity: ReferencePickSelectedCandidate["identity"] = {
    runtimeElementId: selectedElementId, sourceStatementId: entry.sourceStatementId,
    ...(sourceDocumentId ? { sourceDocumentId } : {}),
    instancePath: entry.instancePath
  };
  return { element, entry, actualGeometryInterface, context, identity };
};

const resolveSelectedReference = (
  compiled: CompiledDslDocument, selectedElementId: ElementId, stagedAuthoredMembers?: true
) => {
  const resolved = resolveSelectedEntry(compiled, selectedElementId, stagedAuthoredMembers);
  if (!resolved) return null;
  const reference = canonicalReferenceForEntry(resolved.entry, resolved.element, resolved.context);
  return reference ? { ...resolved, reference } : null;
};

export const referencePickIdentityForSelectedElement = (
  compiled: CompiledDslDocument,
  elementId: ElementId,
  stagedAuthoredMembers?: true
) => {
  const resolved = resolveSelectedReference(compiled, elementId, stagedAuthoredMembers);
  if (!resolved) return null;
  const { actualGeometryInterface, reference, identity } = resolved;
  return { actualGeometryInterface, reference, identity };
};

/** A plain coordinate in the current Example has no spelling from root.
 * Prove its relative spelling at a later use in that same Example, not from its Canvas label. */
const exampleCoordinateCopyReference = (
  entry: ReferencePickExecutionEntry, element: CadElement, context: CandidateContext
): CanonicalGeometrySourceReference | null => {
  const { statement, sourceStatementIndex, sourceStatementId } = entry;
  if (entry.instancePath.length !== 0 || entry.origin?.kind === "moduleBody" ||
      statement.kind !== "element" || statement.type !== "freePoint" ||
      statement.construction !== "coordinate" || element.type !== "freePoint") return null;
  const { namespace, compiled } = context;
  const { scopeOfStatement, scopes } = namespace.scopeIndex;
  const scopeId = scopeOfStatement.get(sourceStatementIndex);
  const scope = scopeId ? scopes.get(scopeId) : undefined;
  const ownerIndex = scope?.openingStatementIndex;
  const owner = ownerIndex != null ? compiled.statements[ownerIndex] : undefined;
  if (scope?.kind !== "example" || owner?.kind !== "example" ||
      statement.enclosing?.statementIndex !== ownerIndex ||
      scope.exitStatementIndex <= sourceStatementIndex ||
      scopeOfStatement.get(scope.exitStatementIndex) !== scopeId) return null;
  const token = { absolute: false, segments: [statement.name] };
  const resolution = resolveSourceLexicalPath(namespace, scope.exitStatementIndex, token);
  return resolution.kind === "resolved" && resolution.declaration.kind === "geometry" &&
    resolution.declaration.statementId === sourceStatementId && resolution.declaration.statementIndex === sourceStatementIndex
    ? { base: formatDslReferencePath(token) } : null;
};

/** Exact author identity and spelling from the tail of its owning Example. */
const scopedExampleBodyReference = (
  compiled: CompiledDslDocument, runtimeElementId: ElementId, sourceStatementIndex: number, sourceStatementId: string
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const statement = compiled.statements[sourceStatementIndex];
  if (!namespace || compiled.moduleMaterialization?.originByRuntimeElementId.has(runtimeElementId) ||
      statement?.kind !== "element" || statement.extractPart ||
      !((statement.type === "freePoint" && statement.construction === "coordinate") ||
        (statement.type === "line" && statement.construction === "segment"))) return null;
  const { scopeOfStatement, scopes, rootScopeId } = namespace.scopeIndex;
  if (compiled.namespaceTransition) {
    const site=staticExampleTailDeclarationPath(namespace,compiled.statements,sourceStatementIndex);
    if(!site||site.namedScopeIndex===null||site.example.openingStatementIndex===null||
        site.declaration.kind!=="geometry"||site.declaration.statementId!==sourceStatementId)return null;
    return {reference:{base:formatDslReferencePath(site.path)},declarationIndex:sourceStatementIndex,
      groupIndex:site.namedScopeIndex,exampleIndex:site.example.openingStatementIndex};
  }
  const groupId = scopeOfStatement.get(sourceStatementIndex);
  const group = groupId === undefined ? undefined : scopes.get(groupId);
  if (group?.kind !== "group" || group.openingStatementIndex == null ||
      statement.enclosing?.statementIndex !== group.openingStatementIndex) return null;
  const example = group.parentId ? scopes.get(group.parentId) : undefined;
  if (example?.kind !== "example" || example.parentId !== rootScopeId || example.openingStatementIndex == null ||
      compiled.statements[example.openingStatementIndex]?.kind !== "example" ||
      compiled.statements[group.openingStatementIndex]?.enclosing?.statementIndex !== example.openingStatementIndex ||
      scopeOfStatement.get(example.exitStatementIndex) !== example.id || example.exitStatementIndex <= sourceStatementIndex) return null;
  const groupDeclaration = namespace.declarationsByScope.get(example.id)?.find(declaration =>
    declaration.kind === "group" && `group:${declaration.statementId}` === groupId &&
    declaration.statementIndex === group.openingStatementIndex);
  if (!groupDeclaration) return null;
  const path = { absolute: false, segments: [groupDeclaration.name, statement.name] };
  const proof = resolveSourceLexicalPath(namespace, example.exitStatementIndex, path);
  if (proof.kind !== "resolved" || proof.declaration.kind !== "geometry" ||
      proof.declaration.statementId !== sourceStatementId || proof.declaration.statementIndex !== sourceStatementIndex) return null;
  return { reference: { base: formatDslReferencePath(path) }, declarationIndex: sourceStatementIndex,
    groupIndex: group.openingStatementIndex, exampleIndex: example.openingStatementIndex };
};

const scopedExampleBodyCopyWithOwner = (
  compiled: CompiledDslDocument, runtimeElementId: ElementId,
  exactOccurrenceFor?:ReturnType<typeof createExactAuthoredRuntimeSourceOccurrenceLookup>
) => {
  const map = compiled.statementMap;
  const index = map?.byElementId.get(runtimeElementId)?.statementIndex;
  if (index === undefined || map?.elementIdByStatementIndex.get(index) !== runtimeElementId) return null;
  const id = map.statementIdByStatementIndex?.get(index);
  if(!id)return null;
  // Prove lexical eligibility before looking up a runtime roster. Most
  // ordinary root elements cannot be Example-tail copies at all.
  const site=scopedExampleBodyReference(compiled,runtimeElementId,index,id);
  if(!site)return null;
  const ownership={...compiled,statementMap:map};
  const owner=compiled.moduleRuntimeContext?
    (exactOccurrenceFor?exactOccurrenceFor(runtimeElementId):exactAuthoredRuntimeSourceOccurrenceFor(ownership,runtimeElementId))?.owner
    :sourceOwnerForRuntimeElementId(ownership,runtimeElementId);
  return owner?.kind==="ordinary"&&owner.sourceStatementId===id&&owner.sourceStatementIndex===index?site:null;
};
export const scopedExampleBodyCopyFor = (compiled:CompiledDslDocument,runtimeElementId:ElementId)=>
  scopedExampleBodyCopyWithOwner(compiled,runtimeElementId);

export const createScopedExampleBodyCopyLookup=(compiled:CompiledDslDocument)=>{
  const exact=compiled.statementMap?createExactAuthoredRuntimeSourceOccurrenceLookup({...compiled,statementMap:compiled.statementMap}):undefined;
  return (runtimeElementId:ElementId)=>scopedExampleBodyCopyWithOwner(compiled,runtimeElementId,exact);
};

/**
 * Read one direct authored drawable from an exact-current Canvas frame.
 * The caller owns frame provenance and supplies its existing presentation
 * eligibility (profile, hidden layers, and normal selectable IDs); this
 * query never rebuilds those sets or traverses generated occurrence rows.
 */
export const referencePickCandidateForSelectedElement = ({
  compiled,
  evaluation,
  selectedElementId,
  canvasEligibleElementIds,
  singleCanvasCopy,
  stagedAuthoredMembers
}: {
  singleCanvasCopy?: boolean;
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  selectedElementId: ElementId;
  canvasEligibleElementIds: ReadonlySet<ElementId>;
  stagedAuthoredMembers?: true;
}): ReferencePickSelectedCandidate | null => {
  if (!canvasEligibleElementIds.has(selectedElementId)||evaluation.calculationOnlyElementIds?.has(selectedElementId)) return null;
  if (
    evaluation.effectiveEnabledElementIds?.has(selectedElementId) === false ||
    evaluation.effectiveVisibleElementIds?.has(selectedElementId) === false ||
    evaluation.evaluatedElementIds?.has(selectedElementId) === false ||
    evaluation.conditionInactiveElementIds?.has(selectedElementId)
  ) return null;
  const geometry = pickGeometryForOwner(evaluation.computedGeometry, selectedElementId);
  if (!geometry) return null;
  const resolved = resolveSelectedEntry(compiled, selectedElementId, stagedAuthoredMembers);
  if (!resolved) return null;
  const { element, entry, actualGeometryInterface, context, identity } = resolved;
  const savedGenerated=singleCanvasCopy&&stagedAuthoredMembers&&entry.origin?.kind==="moduleBody"&&
    entry.origin.sourceDocumentId!==compiled.moduleRuntimeContext?.rootDocumentId&&
    entry.statement.kind==="element"&&entry.statement.extractPart&&entry.statement.type==="materializedPath";
  const savedPublic=savedGenerated?savedGeneratedPublicCopyReference(compiled,evaluation,selectedElementId):null;
  if(savedGenerated&&!savedPublic)return null;
  const ordinary = savedPublic?.reference??canonicalReferenceForEntry(entry, element, context);
  const exampleCoordinate = !ordinary && singleCanvasCopy ? exampleCoordinateCopyReference(entry, element, context) : null;
  const exampleTail = singleCanvasCopy && !ordinary && !exampleCoordinate && !entry.instancePath.length &&
    !compiled.diagnostics.some(diagnostic => diagnostic.severity === "error") &&
    !compiled.bindingIssueDiagnostics?.some(diagnostic => diagnostic.severity === "error") &&
    ((element.type === "freePoint" && geometry.kind === "point") || (element.type === "line" && geometry.kind === "line"))
    ? scopedExampleBodyReference(compiled, selectedElementId, entry.sourceStatementIndex, entry.sourceStatementId) : null;
  const examplePart = singleCanvasCopy && !ordinary && !exampleCoordinate && !exampleTail
    ? exampleTransformCopyReference(compiled, selectedElementId) : null;
  const reference = ordinary ?? exampleCoordinate ?? exampleTail?.reference ?? examplePart;
  if (!reference) return null;
  // Point anchors need only the selected drawable's metadata (for example its
  // Bezier intermediate points); the canonical resolvers retain the full scope.
  const options = valueOptionsForGeometry(
    geometry, element, entry, actualGeometryInterface, reference, context,
    new Map([[selectedElementId, element]]), true
  );
  const copyOptions = savedPublic ? options?.filter(option=>option.kind==="geometry"||
    option.kind==="point"&&savedPublic.endpointKeys.some(key=>key===option.reference.pointKey)) :
    exampleTail ? options?.filter(option => option.kind !== "numericProperty" &&
    option.reference.pointKey === undefined && option.reference.occurrenceIndex === undefined) : options;
  if (!copyOptions?.length) return null;
  const pathFor = referencePickPresentationPathFor(compiled);
  const exampleScope = compiled.namespaceTransition && exampleTail ? [...context.namespace.scopeIndex.scopes.values()]
    .find(scope => scope.kind === "example" && scope.openingStatementIndex === exampleTail.exampleIndex) : undefined;
  const presented = compiled.namespaceTransition ? copyOptions.map(option=>{
    const path=pathFor(option.reference,exampleScope?.exitStatementIndex??0,entry.origin,entry.sourceStatementId);
    return path?{...option,presentationPath:path}:option;
  }):copyOptions;
  const examplePartInstance = examplePart && compiled.moduleSemanticAnalysis?.instancesByStatementId.get(entry.instancePath[0]!);
  const nestedExamplePart = examplePartInstance && (staticSourceOwnerForStatement(context.namespace, examplePartInstance.statementIndex)?.scopes.length ?? 0) > 0;
  return { elementId: selectedElementId, actualGeometryInterface, options: presented, geometry, identity,
    ...(savedPublic ? { savedGeneratedPublicCopy: true } : {}),
    ...(exampleCoordinate ? { ownExampleCoordinate: true } : {}),
    ...(exampleTail || nestedExamplePart || savedPublic?.exampleTailScope ? { exampleTailScope: true } : {}) };
};

const resolveGeneratedRoot = (
  compiled: CompiledDslDocument, templateElementId: ElementId, ordinal: number, stagedAuthoredMembers?: true,
  lookup?: GeneratedRootLookup
) => {
  const resolved = resolveSelectedEntry(compiled, templateElementId, stagedAuthoredMembers, lookup);
  if (!resolved) return null;
  const { element, entry, context } = resolved;
  // A generated Module-private body can be selected, but has no root-visible
  // canonical reference. Never turn its template or instance into a copy.
  if (entry.origin?.kind === "moduleBody" ||
      entry.instancePath.length !== 0) return null;
  const direct = canonicalReferenceForEntry(entry, element, context);
  const reference = direct
    ? { ...direct, occurrenceIndex: ordinal }
    : sourceReferenceForGeneratedRootCandidate(ordinal, entry, element, context);
  return reference ? { ...resolved, reference } : null;
};

export type GeneratedCanvasReferenceRoot = Readonly<{
  reference: CanonicalGeometrySourceReference;
  sourceStatementId: string;
  elementType: CadElement["type"];
}>;

/** Compiler-owned spelling, not a geometry, frame or operation proof. A
 * template gets a single lexical resolution regardless of its row count. */
export const generatedCanvasReferenceRoots = (compiled: CompiledDslDocument) => {
  const roots = new Map<ElementId, GeneratedCanvasReferenceRoot>();
  const elements = compiled.document?.elements;
  const namespace = compiled.sourceLexicalNamespace;
  if (!elements?.some(element => element.type === "forGroup") || !namespace || !compiled.statementMap) return roots;
  const byId = new Map(elements.map(element => [element.id, element]));
  const declarationsById = new Map<string, GeometryDeclaration>();
  const geometryDeclarationsByIndex = new Map<number, GeometryDeclaration>();
  for (const declaration of namespace.allDeclarations) {
    if (!declarationsById.has(declaration.statementId)) declarationsById.set(declaration.statementId, declaration);
    if (declaration.kind === "geometry" && !geometryDeclarationsByIndex.has(declaration.statementIndex)) {
      geometryDeclarationsByIndex.set(declaration.statementIndex, declaration);
    }
  }
  const indexedRootsByName = new Map<string, ReturnType<typeof indexedForGroupTemplateDeclarationsAt>>();
  const lookup: GeneratedRootLookup = {
    elementsById: byId, declarationsById, geometryDeclarationsByIndex,
    exactSelectedOccurrenceFor:createExactAuthoredRuntimeSourceOccurrenceLookup({...compiled,statementMap:compiled.statementMap}),
    indexedRootTemplates(name) {
      const cached = indexedRootsByName.get(name);
      if (cached) return cached;
      const result = indexedForGroupTemplateDeclarationsAt(namespace, compiled.statements, 0, name);
      indexedRootsByName.set(name, result);
      return result;
    }
  };
  const withinForGroup = new Map<ElementId, boolean>();
  const hasForAncestor = (id: ElementId | undefined): boolean => {
    if (id === undefined) return false;
    const cached = withinForGroup.get(id);
    if (cached !== undefined) return cached;
    const parent = byId.get(id);
    if (!parent) return false;
    withinForGroup.set(id, false);
    const found = parent.type === "forGroup" || hasForAncestor(parent.parentGroupId ?? undefined);
    withinForGroup.set(id, found);
    return found;
  };
  for (const element of elements) {
    const info = compiled.statementMap.byElementId.get(element.id);
    if (!info || !geometryDeclarationsByIndex.has(info.statementIndex) ||
        !hasForAncestor(element.parentGroupId ?? undefined) ||
        compiled.moduleMaterialization?.originByRuntimeElementId.has(element.id)) continue;
    // Ordinal zero is only a probe of the compiler's occurrence syntax here.
    // The evaluator's authoritative ordinal is inserted at display time.
    const resolved = resolveGeneratedRoot(compiled, element.id, 0, compiled.stagedRootScalarReferenceRoles, lookup);
    if (!resolved) continue;
    const { base, authoredMember } = resolved.reference;
    roots.set(element.id, {
      reference: { base, ...(authoredMember ? { authoredMember } : {}) },
      sourceStatementId: resolved.entry.sourceStatementId,
      elementType: element.type
    });
  }
  return roots;
};

export const generatedCanvasReferenceName = (
  roots: ReadonlyMap<ElementId, GeneratedCanvasReferenceRoot>,
  proof: GeneratedCanvasSelection,
  geometry: ComputedGeometry | undefined
) => {
  const root = roots.get(proof.templateElementId);
  if (!root || root.elementType !== proof.elementType ||
      !geometry || geometry.elementId !== proof.generatedElementId || !numericReferenceGeometryFor(geometry) ||
      !Number.isSafeInteger(proof.ordinal) || proof.ordinal < 0) return undefined;
  return sourceReferenceText({ ...root.reference, occurrenceIndex: proof.ordinal }) ?? undefined;
};

/** Query only the proved occurrence, with the same option builder as Browse. */
export const referencePickCandidateForSelectedGeneratedOccurrence = ({
  compiled, evaluation, selectedElementId, eligibleOccurrences, stagedAuthoredMembers
}: {
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  selectedElementId: ElementId;
  /** The caller projects this map from the exact current evaluation. */
  eligibleOccurrences: GeneratedCanvasSelectionIndex;
  stagedAuthoredMembers?: true;
}): ReferencePickSelectedCandidate | null => {
  const proof = eligibleOccurrences.get(selectedElementId);
  if (!proof || proof.generatedElementId !== selectedElementId ||
      !Number.isSafeInteger(proof.ordinal) || proof.ordinal < 0) return null;
  const resolved = resolveGeneratedRoot(compiled, proof.templateElementId, proof.ordinal, stagedAuthoredMembers);
  const geometry = pickGeometryForOwner(evaluation.computedGeometry, selectedElementId);
  if (!resolved || !geometry ||
      resolved.element.type !== proof.elementType) return null;
  const { element, entry, actualGeometryInterface, context, identity, reference } = resolved;
  const options = valueOptionsForGeometry(
    geometry, element, entry, actualGeometryInterface, reference, context,
    new Map([[selectedElementId, element]]), true
  );
  if (!options?.length) return null;
  const sourceDocumentId = identity.sourceDocumentId ?? compiled.moduleRuntimeContext?.rootDocumentId;
  const pathFor = referencePickPresentationPathFor(compiled);
  const presented = compiled.namespaceTransition ? options.map(option => {
    const path = pathFor(option.reference, 0, entry.origin, entry.sourceStatementId);
    return path ? { ...option, presentationPath: path } : option;
  }) : options;
  return { elementId: selectedElementId, actualGeometryInterface, options: presented, geometry, identity: {
    ...identity, runtimeElementId: selectedElementId,
    ...(sourceDocumentId ? { sourceDocumentId } : {}),
    generated: { templateElementId: proof.templateElementId, ordinal: proof.ordinal, occurrencePath: proof.occurrencePath }
  } };
};

export const referencePickCandidates = ({
  compiled,
  evaluation,
  target,
  excludeCyclicSourceReferences,
  includeHidden = false,
  stagedAuthoredMembers,
  retainModuleParameterBindings
}: {
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  target: DslReferencePickTarget | null;
  /** Only when confirmation writes a reference; coordinate conversion just reads geometry. */
  excludeCyclicSourceReferences?: true;
  /** Semantic consumers may reference hidden geometry; visual pickers retain the default filter. */
  includeHidden?: boolean;
  stagedAuthoredMembers?: true;
  /** Preserve distinct receiving occurrences for semantic consumers. */
  retainModuleParameterBindings?: true;
}): ReferencePickCandidate[] => {
  const document = compiled.document;
  const namespace = compiled.sourceLexicalNamespace;
  if (!document || !namespace || !compiled.statementMap) return [];
  if (target && target.sourceAnchor.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return [];
  if (target?.role === "numericPropertyBase" && !target.numericProperty) return [];

  const materialization = compiled.moduleMaterialization;
  const elements = document.elements;
  const geometries = pickCandidateGeometries({
    elements, evaluation, referenceElements: elements,
    normalizationTargetElementId: target?.sourceAnchor.statementId ?? "",
    allowGeneratedOccurrenceSelectors: true,
    excludeFailedCurrentGeometry: true
  });
  const elementsById = elementsByIdForPickCandidateGeometries(elements, geometries);
  const entriesByRuntimeId = new Map<ElementId, ReferencePickExecutionEntry>(
    sourceExecutionEntries(compiled, namespace).map((entry) => [entry.runtimeElementId, entry])
  );
  for (const entry of materialization?.executionStatements ?? []) {
    entriesByRuntimeId.set(entry.runtimeElementId, entry);
  }
  const isVisible = candidateVisibility(elements, evaluation, includeHidden);
  const moduleSemanticContext: ModuleSemanticCandidateContext | null = materialization
    ? {
        stagedAuthoredMembers,
        moduleMaterialization: materialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        moduleRuntimeContext: compiled.moduleRuntimeContext,
        sourceLexicalNamespace: namespace,
        statementInfoByElementId: compiled.statementMap.byElementId
      }
    : null;
  const context: CandidateContext = {
    stagedAuthoredMembers,
    target,
    compiled,
    namespace,
    moduleSemanticContext,
    elements
  };
  const candidates: ReferencePickCandidate[] = [];
  const presentationEntries = new Map<ElementId,ReferencePickExecutionEntry>();
  const targetDefinition = target ? moduleDefinitionForScope(namespace, target.sourceAnchor.scopeId) : null;
  const directPublication = target && moduleSemanticContext
    ? directPublishedGeometryResolverForPick(compiled, target, moduleSemanticContext, evaluation) : null;

  const edgeOrdinal = target ? concreteEdgeOperandOrdinalAtPickTarget(compiled, target) : null;
  const siblingEdgeTargets = edgeOrdinal !== null && target
    ? (compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? []).flatMap(recipe => {
        const other = recipe.targets[1 - edgeOrdinal];
        return recipe.sourceStatementId === target.sourceAnchor.statementId &&
          recipe.sourceStatementIndex === target.sourceAnchor.statementIndex &&
          recipe.operation.kind === "edge" && other ? [other] : [];
      })
    : [];

  // The same authored replacement can be shown by several executions of a
  // Module. A reference proven cyclic in any exact execution is not offered
  // through a second row for that same Source spelling.
  const blockedAuthoredReferences = new Set<string>();
  const graph = compiled.typedDependencyGraph;
  const dependents = excludeCyclicSourceReferences && target && target.syntax !== "transformationTarget" && graph
    ? typedGeometryStagesDependingOnOwners(graph,{drawables:[...entriesByRuntimeId.values()].flatMap(entry =>
        entry.sourceStatementId === target.sourceAnchor.statementId &&
        entry.sourceStatementIndex === target.sourceAnchor.statementIndex &&
        (!entry.origin || entry.origin.sourceDocumentId === materialization?.rootDocumentId)
          ? [entry.runtimeElementId] : []),
      ...(occupiedConstructionPickSource(compiled,target)?.slotKind==="pure"?{
        values:compiled.geometryValueProgram?.filter(row=>row.sourceStatementId===target.sourceAnchor.statementId&&
          row.sourceStatementIndex===target.sourceAnchor.statementIndex).map(row=>geometryValueOccurrenceKey(row.occurrence))
      }:{})})
    : null;
  const draft = compiled.unassignedReferenceDraft;
  const scalarOwner = draft?.missingScalarGeometryOwnerStatementId;
  const scalarSubject = target && (draft?.missingScalarGeometryBindingId || draft?.missingScalarGeometryCoordinateId) &&
    (scalarOwner === undefined || scalarOwner === target.sourceAnchor.statementId);
  const referenceReceiverKey = (ref: CanonicalGeometrySourceReference) =>
    JSON.stringify([ref.base, ref.authoredMember?.receiver, ref.authoredMember?.name,
      ref.occurrenceIndex === undefined ? "" : String(ref.occurrenceIndex)]);

  for (const candidateGeometry of geometries) {
    const { templateElement: element } = candidateGeometry;
    let { geometry } = candidateGeometry;
    const entry = entriesByRuntimeId.get(element.id);
    if (compiled.namespaceTransition && entry) presentationEntries.set(geometry.elementId,entry);
    if (!entry) {
      if (!target && isVisible(element.id, geometry.elementId)) candidates.push({ elementId: geometry.elementId, actualGeometryInterface: geometry.kind === "point" ? "point" : "path", options: [], geometry,
        authority: { status: "unidentifiable", reason: "No compiler-owned declaration or materialization identity for this rendered geometry" } });
      continue;
    }
    const actualGeometryInterface = moduleGeometryInterfaceTypeOfElement(entry.statement);
    if (!actualGeometryInterface) continue;
    let reference = canonicalReferenceForEntry(entry, element, context);
    if (!reference && target && directPublication && candidateGeometry.generatedOccurrenceIndex === undefined &&
        entry.statement.kind === "element" && (compiled.moduleRuntimeContext
          ? isModuleGeometryInterfaceAssignable(actualGeometryInterface,target.expectedGeometryInterface)
          : target.expectedGeometryInterface === "path"
            ? !!entry.statement.extractPart : !entry.statement.extractPart &&
              (target.expectedGeometryInterface === "point" || target.expectedGeometryInterface === "line") &&
              actualGeometryInterface === target.expectedGeometryInterface)) {
      reference = directPublication(entry.runtimeElementId);
    }
    reference ??= generatedModuleReferenceFor(candidateGeometry, entry, context);
    const generatedRootReference = reference === null
      ? sourceReferenceForGeneratedRootCandidate(candidateGeometry.generatedOccurrenceIndex, entry, element, context)
      : null;
    if (!isVisible(
      element.id,
      geometry.elementId,
      generatedRootReference !== null
    )) continue;
    const parameterOptions = target && targetDefinition
      ? parameterOptionsFor({
        candidate: candidateGeometry, compiled, evaluation, target, definitionId: targetDefinition, elementsById,
        retainModuleParameterBindings
      })
      : [];
    reference ??= generatedRootReference;
    if (!reference) {
      if (parameterOptions.length) candidates.push({
        elementId: geometry.elementId, actualGeometryInterface, options: parameterOptions, geometry
      });
      else if (!target) candidates.push({ elementId: geometry.elementId, actualGeometryInterface, options: [], geometry,
        authority: { status: "unidentifiable", reason: "No unique canonical Source reference is proven for this rendered geometry" } });
      continue;
    }

    if (target?.syntax === "transformationTarget") {
      // Header selectors are mutable drawable owners, available before this
      // recipe. Stage geometry and occurrence order come from canonical
      // compiler/evaluator metadata, never from reparsing names or IDs.
      const member = stagedAuthoredMembers ? reference.authoredMember : undefined;
      const receiver = member ? resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex,
        parseDslReferenceToken(member.receiver), { authoredRolePath: true }) : undefined;
      if (receiver && receiver.kind !== "resolved") continue;
      const instance = receiver?.kind === "resolved" && receiver.declaration.kind === "moduleInstance" ? receiver.declaration : undefined;
      if (member && (reference.occurrenceIndex !== undefined || candidateGeometry.generatedOccurrenceIndex !== undefined)) continue;
      if (instance && (targetDefinition !== null || entry.instancePath.length !== 1 ||
          entry.instancePath[0] !== instance.statementId)) continue;
      const authoredOwnerIndex = instance?.statementIndex ?? entry.sourceStatementIndex;
      if (actualGeometryInterface === "point" || authoredOwnerIndex >= target.sourceAnchor.statementIndex ||
          !transformationOwnerAllowedAtPickAnchor(
            compiled, target.sourceAnchor, entry.sourceStatementIndex, entry.instancePath[0]
          )) continue;
      const occurrenceIndex = candidateGeometry.generatedOccurrenceIndex;
      const references = occurrenceIndex === undefined ? [reference] : [reference, { ...reference, occurrenceIndex }];
      const options: ReferencePickCandidateOption[] = [];
      for (const selectedReference of references) {
        const selectedOccurrence = selectedReference.occurrenceIndex === undefined ? undefined : String(selectedReference.occurrenceIndex);
        if (siblingEdgeTargets.some(sibling => sibling.ownerId === entry.runtimeElementId &&
            (sibling.occurrenceIndex === undefined || sibling.occurrenceIndex === selectedOccurrence))) continue;
        {
          const selectedGeometry = geometry;
          const base = member ? `${member.receiver}.${member.name}` : selectedReference.base;
          const label = `${base}${selectedOccurrence === undefined ? "" : `[${selectedOccurrence}]`}`;
          if (target.role === "endpoint") {
            for (const point of selectablePointsForGeometry(selectedGeometry, elementsById)) {
              if (point.anchor.mode !== "derived" || !isLineEndpointPointKey(point.anchor.pointKey)) continue;
              options.push({ kind: "point", label: `${label}${stagedAuthoredMembers ? "#" : "."}${point.anchor.pointKey}`, anchor: point.anchor, point: point.point,
                reference: { ...selectedReference, pointKey: point.anchor.pointKey } });
            }
          } else {
            options.push({ kind: "geometry", label,
              reference: selectedReference });
          }
        }
      }
      if (options.length) candidates.push({ elementId: geometry.elementId, actualGeometryInterface, options });
      continue;
    }

    if (target && dependents?.size && candidateGeometry.generatedOccurrenceIndex === undefined) {
      const stage = stageForValueUse(entry, context, target);
      if (stage && dependents.has(transformationStageKey(entry.runtimeElementId, undefined, stage))) {
        blockedAuthoredReferences.add(referenceReceiverKey(reference));
      }
    }
    const selectedGeometry = geometryForValueUse(candidateGeometry, entry, context, evaluation);
    if (!selectedGeometry) continue;
    geometry = selectedGeometry;
    if (candidateGeometry.generatedOccurrenceIndex !== undefined) {
      // Bare multi-occurrence geometry is not a value. The evaluator-owned
      // ordinal makes every presented reference name the exact picked row.
      reference = { ...reference, occurrenceIndex: candidateGeometry.generatedOccurrenceIndex };
    }

    if (scalarSubject &&
        (reference.pointKey || reference.authoredMember || reference.occurrenceIndex !== undefined ||
          !isUnassignedScalarGeometryName(reference.base) ||
          (target.expectedGeometryInterface === "point" ? geometry.kind !== "point" : geometry.kind === "point"))) continue;
    if ((target?.expectedGeometryInterface === "point" || (target?.copySource && geometry.kind === "point")) && target.role !== "numericPropertyBase") {
      const pointOptions = selectablePointsForGeometry(geometry, elementsById)
        .filter((point) =>
          target.role !== "endpoint" ||
          (point.anchor.mode === "derived" && isLineEndpointPointKey(point.anchor.pointKey))
        )
        .flatMap<ReferencePickPointOption>((point) => {
          const pointReference = referenceWithPointKey(reference, point.anchor);
          return pointReference
            ? [{
                kind: "point",
                label: point.label,
                anchor: point.anchor,
                point: point.point,
                reference: pointReference
              }]
            : [];
        });
      if (pointOptions.length > 0) {
        candidates.push({ elementId: geometry.elementId, actualGeometryInterface, options: [...pointOptions, ...parameterOptions], geometry });
      }
      continue;
    }

    if (target && target.role !== "numericPropertyBase" && !isModuleGeometryInterfaceAssignable(actualGeometryInterface, target.expectedGeometryInterface)) {
      continue;
    }
    if (!target || target.role === "numericPropertyBase") {
      const numericOptions = valueOptionsForGeometry(
        geometry, element, entry, actualGeometryInterface, reference, context, elementsById, !target
      );
      if (!numericOptions) continue;
      if (numericOptions.length === 0 && parameterOptions.length === 0) continue;
      candidates.push({
        elementId: geometry.elementId,
        actualGeometryInterface,
        options: [...numericOptions, ...parameterOptions],
        geometry
      });
      continue;
    }
    candidates.push({
      elementId: geometry.elementId,
      actualGeometryInterface,
      options: [{ kind: "geometry", label: geometry.name, reference }, ...parameterOptions],
      geometry
    });
  }

  // A Module cannot publish the same operand twice. Keep the current RHS
  // selectable, and distinguish endpoints and indexed occurrences of one owner.
  const statement = target && compiled.statements[target.sourceAnchor.statementIndex];
  const siblingExports = new Set<string>();
  if (statement?.kind === "moduleExportBlock" && target) {
    for (const entry of statement.entries) {
      const span = entry.targetPhysicalSpan?.segments[0];
      if (entry.layerKeywordSpan || span?.from === target.range.from) continue;
      siblingExports.add(entry.referenceOperand ?? formatDslReferencePath({
        absolute: false, segments: entry.targetSegments.map(segment => segment.name)
      }));
    }
  }
  const retained = !blockedAuthoredReferences.size && !siblingExports.size ? candidates : candidates.flatMap(candidate => {
    const options = candidate.options.filter(option =>
      !blockedAuthoredReferences.has(referenceReceiverKey(option.reference)) &&
      (!siblingExports.size || !siblingExports.has(sourceReferenceText(option.reference, true) ?? "")));
    return options.length ? [{ ...candidate, options }] : [];
  });
  if(!compiled.namespaceTransition)return retained;
  const pathFor=referencePickPresentationPathFor(compiled);
  const useIndex=target?.sourceAnchor.statementIndex??0;
  return retained.map(candidate=>({...candidate,options:candidate.options.map(option=>{
    const entry=presentationEntries.get(candidate.elementId);
    const path=pathFor(option.reference,useIndex,entry?.origin,entry?.sourceStatementId);
    return path?{...option,presentationPath:path}:option;
  })}));
};

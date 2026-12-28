import { containerRevealMembershipAuthorityFor, type ContainerRevealMembershipAuthority } from "./containerRevealProjection";
import type { SourceLexicalCaption } from "../model/sourceLexicalCaptions";
import { canvasIdentityOwnerCaptionsFor,canvasIdentityOwnerPathsFromCaptions } from "../model/referencePickPresentationPath";
import { mixedPolarInputInvariantFor, type MixedPolarInputInvariantProof } from "./canvasMixedPolarDrag";
import type { NumericBindingRuntimeEntry } from "../geometry/numericBindingRuntime";
import { createCanvasExampleCopyOccurrenceLookup, type CanvasExampleCopyOccurrence } from "./canvasReferenceCopy";
import { generatedCanvasReferenceRoots, type GeneratedCanvasReferenceRoot } from "../model/referencePickCandidates";
import { lockedBezierStartLengthSourceProof, relativePathStationSourceProofFor, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { MultiDocumentImportGraph } from "@nuinuicad/nui-language/workspace";
import { documentIdFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  prepareRustEvaluation,
  type PreparedRustEvaluation
} from "../geometry/rustEvaluationRunner";
import {
  NEW_DOCUMENT_DSL_MAJOR_VERSION, buildSourceLexicalNamespaceIndex, createNestedPublicCanvasMemberLookup,
  type CompiledDslDocument,
  type DslDocumentData,
  type DslStatement,
  type DslValueType,
  type StatementMap
} from "@nuinuicad/nui-language";
import type {
  CanvasModuleOrigin,
  MaterializedExecutionStatement,
  MaterializedRuntimeIdentity,
  ModuleMaterialization,
  ModuleMaterializationSnapshot,
  ModuleOrigin,
  SourceExecutionUnit
} from "@nuinuicad/nui-language";
import type { ProvenMissingSegmentEndpoints } from "../geometry/rustEvaluationEligibility";
import type { CadElement, ElementId } from "../types/geometry";
import type { CanvasModuleMaterialization } from "@nuinuicad/nui-language";
import { canvasLayerSourceDocumentFor, canvasSavedLayerSourceDocumentFor } from "../model/canvasLayerPresentation";
import type { CanvasLayerSourceDocument } from "../model/canvasLayerPresentation";
import type { DslReferencePickTarget, LogicalStatement, LogicalStatementSourceMap } from "@nuinuicad/nui-language";
import {
  anchorReferenceElementId, hasIsolatedRootTransformCopyFailure, parseDslAuthoredEndpointReference, parseDslSourceReference, physicalSpanForLogicalRange, queryDslCanvasSourceDefinitionQualified, sourceOwnerForRuntimeElementId
} from "@nuinuicad/nui-language";
import type {
  DuplicateSnapshotRuntimeSourceOwnership,
  DuplicateSnapshotRuntimeSourceOwner
} from "../commands/commandTypes";

type SerializedStatementMap = Omit<
  StatementMap,
  | "byElementId"
  | "elementIdByStatementIndex"
  | "statementIdByStatementIndex"
  | "statementIndexByStatementId"
  | "statementRangeById"
  | "byKey"
> & {
  byElementId: readonly (readonly [ElementId, StatementMap["byElementId"] extends Map<ElementId, infer V> ? V : never])[];
  elementIdByStatementIndex: readonly (readonly [number, ElementId])[];
  statementIdByStatementIndex?: readonly (readonly [number, string])[];
  statementIndexByStatementId?: readonly (readonly [string, number])[];
  statementRangeById: readonly (readonly [string, StatementMap["statementRangeById"] extends Map<string, infer V> ? V : never])[];
  byKey: readonly (readonly [string, StatementMap["byKey"] extends Map<string, infer V> ? V : never])[];
};

type SourceLayerVisibilityValue = NonNullable<DslDocumentData["sourceLayerVisibilityValues"]> extends ReadonlyMap<number, infer Value>
  ? Value
  : never;
type SourceLayerMembershipByStatementId = NonNullable<DslDocumentData["sourceLayerMembershipsBySourceStatementId"]> extends ReadonlyMap<string, infer Value>
  ? Value
  : never;
type SourceLayerMembershipByElementId = NonNullable<DslDocumentData["sourceLayerMembershipsByElementId"]> extends ReadonlyMap<ElementId, infer Value>
  ? Value
  : never;
type GeometryInputTargets = NonNullable<DslDocumentData["geometryInputTargetsByElementId"]> extends ReadonlyMap<ElementId, infer Value>
  ? Value extends ReadonlyMap<string, infer Target> ? Target : never
  : never;

type SerializedDslDocumentData = Omit<
  DslDocumentData,
  | "sourceLayerVisibilityValues"
  | "sourceLayerMembershipsBySourceStatementId"
  | "sourceLayerMembershipsByElementId"
  | "geometryInputTargetsByElementId"
> & {
  sourceLayerVisibilityValues?: readonly (readonly [number, SourceLayerVisibilityValue])[];
  sourceLayerMembershipsBySourceStatementId?: readonly (readonly [string, SourceLayerMembershipByStatementId])[];
  sourceLayerMembershipsByElementId?: readonly (readonly [ElementId, SourceLayerMembershipByElementId])[];
  geometryInputTargetsByElementId?: readonly (readonly [ElementId, readonly (readonly [string, GeometryInputTargets])[]])[];
};

export type SerializedSourceEditingDocument = {
  namespaceTransition?: true;
  sourceText: string;
  sourceRevision: number;
  majorVersion: NonNullable<CompiledDslDocument["majorVersion"]>;
  document: SerializedDslDocumentData;
  statements: readonly DslStatement[];
  statementMap: SerializedStatementMap;
  sourceLines: readonly string[];
  spans: {
    sourceMap: LogicalStatementSourceMap;
    logicalStatementByRangeFrom: readonly (readonly [number, LogicalStatement])[];
  };
  sourceElementsByStatementIndex: readonly (readonly [number, CadElement])[];
};

export type VscodeMultiDocumentCanvasSourceEditingDocument = {
  sourceText: string;
  sourceRevision: number;
  compiled: CompiledDslDocument & {
    document: DslDocumentData;
    statementMap: StatementMap;
    majorVersion: NonNullable<CompiledDslDocument["majorVersion"]>;
  };
};

export type VscodeMultiDocumentCanvasRuntimeSnapshot = {
  /** Marks an older, coherent frame carried only for explicitly stale display. */
  staleForCurrent?: {
    status: "stale";
    graphRevision: number;
    sourceRevision: number;
  };
  /** Carries only cross-compiler Canvas identity projection; the Webview keeps
   * its local presentation and evaluation when this is true. */
  identityOnly?: boolean;
  /** Current geometry may be partial. This input cannot seed the last-good frame. */
  partialEvaluation?: true;
  /** Compiler errors leave this graph without source mutation authority. */
  evaluationOnly?: true;
  /** Fresh, independently proved geometry outside an unassigned reference closure. */
  unassignedReferenceDraft?: true;
  /** Uses the exact compiled Host root and Rust input without Module materialization. */
  rootOnly?: true;
  graphRevision: number;
  rootDocumentId: string;
  rootSourceRevision: number;
  sourceElementRuntimeIdsByStatementIndex?: readonly (readonly [number, string])[];
  preparedRustEvaluation: PreparedRustEvaluation;
  modulePresentation: {
    instanceBaseGeometrySnapshots: readonly ModuleMaterializationSnapshot[];
    layerSourceDocuments: readonly CanvasLayerSourceDocument[];
    origins: readonly {
      runtimeElementId: string;
      kind: "moduleInstance" | "moduleBody";
      instancePath: readonly string[];
      runtimeInstancePath?: readonly string[];
      sourceStatementId?: string;
      sourceDocumentId?: string;
    }[];
    revealMaterialization?: VscodeMultiDocumentRevealMaterialization;
    sourceEditing?: SerializedSourceEditingDocument;
    generatedReferenceRoots?: readonly (readonly [ElementId, GeneratedCanvasReferenceRoot])[];
    /** Display only: lexical/instance captions from this complete Host graph. */
    identityOwnerCaptions?: readonly (readonly [ElementId,readonly SourceLexicalCaption[]])[];
    /** Narrow compiler-verified owner evidence; never includes ModuleRuntimeContext. */
    sourceOwnership?: DuplicateSnapshotRuntimeSourceOwnership;
    /** Exact ordered logical container association from the current Host graph. */
    containerRevealMembership?: ContainerRevealMembershipAuthority;
    nestedPublicSnapshotIds?: readonly ElementId[];
    /** Mirror owners with a proven direct caller in this exact root frame. */
    directExternalMirrorNavigationIds?: readonly ElementId[];
    /** Host-proven current local authored expression/length sites. */
    lockedBezierStartLengthIds?: readonly ElementId[];
    relativePathStationIds?: readonly ElementId[];
    mixedPolarInputInvariants?: readonly MixedPolarInputInvariantProof[];
  };
};

/** JSON-safe transport form of the exact materialization fields used by the
 * shared Reveal runtime projection. Maps are restored only in the Webview. */
export type VscodeMultiDocumentRevealMaterialization = {
  executionStatements: readonly MaterializedExecutionStatement[];
  sourceExecutionUnits: readonly SourceExecutionUnit[];
  elementIdBySourceStatementIndex: readonly (readonly [number, string])[];
  sourceExecutionPositionByRuntimeElementId: readonly (readonly [string, number])[];
  originByRuntimeElementId: readonly (readonly [string, ModuleOrigin])[];
  runtimeIdentityByElementId: readonly (readonly [string, MaterializedRuntimeIdentity])[];
  instanceBaseGeometrySnapshots: readonly ModuleMaterializationSnapshot[];
  scalarExecutionPositionByRuntimeElementId?: readonly (readonly [string, number])[];
  evaluationLimitIndex: number | undefined;
};

export type VscodeMultiDocumentCanvasRuntimePresentation = {
  rootOnly?: true;
  evaluationOnly?: true;
  /** Fresh, independently proved geometry outside an unassigned reference closure. */
  unassignedReferenceDraft?: true;
  graphRevision: number;
  rootDocumentId: string;
  rootSourceRevision: number;
  elements: CadElement[];
  evaluationLimitIndex: number | undefined;
  moduleMaterialization: CanvasModuleMaterialization;
  layerSourceDocuments: readonly CanvasLayerSourceDocument[];
  revealMaterialization?: ModuleMaterialization;
  sourceEditing?: VscodeMultiDocumentCanvasSourceEditingDocument;
  polarNumericBindings?: readonly NumericBindingRuntimeEntry[];
  mixedPolarInputInvariants?: readonly MixedPolarInputInvariantProof[];
  lockedBezierStartLengthIds?: ReadonlySet<ElementId>;
  relativePathStationIds?: ReadonlySet<ElementId>;
  savedDependencyCount?: number;
  generatedReferenceRoots?: ReadonlyMap<ElementId, GeneratedCanvasReferenceRoot>;
  identityOwnerPaths?: ReadonlyMap<ElementId,string>;
  identityOwnerCaptions?: ReadonlyMap<ElementId,readonly SourceLexicalCaption[]>;
  sourceOwnership?: DuplicateSnapshotRuntimeSourceOwnership;
  containerRevealMembership?: ContainerRevealMembershipAuthority;
  nestedPublicSnapshotIds?: ReadonlySet<ElementId>;
  directExternalMirrorNavigationIds?: ReadonlySet<ElementId>;
};

const serializeStatementMap = (statementMap: StatementMap): SerializedStatementMap => ({
  sourceRevision: statementMap.sourceRevision,
  statements: statementMap.statements,
  byElementId: [...statementMap.byElementId.entries()],
  elementIdByStatementIndex: [...statementMap.elementIdByStatementIndex.entries()],
  ...(statementMap.statementIdByStatementIndex
    ? { statementIdByStatementIndex: [...statementMap.statementIdByStatementIndex.entries()] }
    : {}),
  ...(statementMap.statementIndexByStatementId
    ? { statementIndexByStatementId: [...statementMap.statementIndexByStatementId.entries()] }
    : {}),
  statementRangeById: [...statementMap.statementRangeById.entries()],
  byKey: [...statementMap.byKey.entries()],
  sectionEnds: { ...statementMap.sectionEnds }
});

const deserializeStatementMap = (statementMap: SerializedStatementMap): StatementMap => ({
  sourceRevision: statementMap.sourceRevision,
  statements: [...statementMap.statements],
  byElementId: new Map(statementMap.byElementId),
  elementIdByStatementIndex: new Map(statementMap.elementIdByStatementIndex),
  ...(statementMap.statementIdByStatementIndex
    ? { statementIdByStatementIndex: new Map(statementMap.statementIdByStatementIndex) }
    : {}),
  ...(statementMap.statementIndexByStatementId
    ? { statementIndexByStatementId: new Map(statementMap.statementIndexByStatementId) }
    : {}),
  statementRangeById: new Map(statementMap.statementRangeById),
  byKey: new Map(statementMap.byKey),
  sectionEnds: { ...statementMap.sectionEnds }
});

const serializeDslDocumentData = (document: DslDocumentData): SerializedDslDocumentData => ({
  ...document,
  ...(document.sourceLayerVisibilityValues
    ? { sourceLayerVisibilityValues: [...document.sourceLayerVisibilityValues] }
    : {}),
  ...(document.sourceLayerMembershipsBySourceStatementId
    ? { sourceLayerMembershipsBySourceStatementId: [...document.sourceLayerMembershipsBySourceStatementId.entries()] }
    : {}),
  ...(document.sourceLayerMembershipsByElementId
    ? { sourceLayerMembershipsByElementId: [...document.sourceLayerMembershipsByElementId.entries()] }
    : {}),
  ...(document.geometryInputTargetsByElementId
    ? {
        geometryInputTargetsByElementId: [...document.geometryInputTargetsByElementId.entries()].map(([elementId, targets]) =>
          [elementId, [...targets.entries()]] as const)
      }
    : {})
}) as SerializedDslDocumentData;

const deserializeDslDocumentData = (serialized: SerializedDslDocumentData): DslDocumentData => {
  const {
    sourceLayerVisibilityValues,
    sourceLayerMembershipsBySourceStatementId,
    sourceLayerMembershipsByElementId,
    geometryInputTargetsByElementId,
    ...document
  } = serialized;
  return {
  ...document,
  ...(sourceLayerVisibilityValues ? { sourceLayerVisibilityValues: new Map(sourceLayerVisibilityValues) } : {}),
  ...(sourceLayerMembershipsBySourceStatementId
    ? { sourceLayerMembershipsBySourceStatementId: new Map(sourceLayerMembershipsBySourceStatementId) }
    : {}),
  ...(sourceLayerMembershipsByElementId
    ? { sourceLayerMembershipsByElementId: new Map(sourceLayerMembershipsByElementId) }
    : {}),
  ...(geometryInputTargetsByElementId
    ? {
        geometryInputTargetsByElementId: new Map(geometryInputTargetsByElementId.map(([elementId, targets]) =>
          [elementId, new Map(targets)] as const))
      }
    : {})
  };
};

export const serializeSourceEditingDocument = (
  compiled: CompiledDslDocument
): SerializedSourceEditingDocument | undefined => {
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) return undefined;
  return {
    ...(compiled.namespaceTransition ? { namespaceTransition: true as const } : {}),
    sourceText: compiled.spans.sourceMap.source,
    sourceRevision: compiled.spans.sourceMap.sourceRevision,
    majorVersion: compiled.majorVersion,
    document: serializeDslDocumentData(compiled.document),
    statements: compiled.statements,
    statementMap: serializeStatementMap(compiled.statementMap),
    sourceLines: compiled.sourceLines,
    spans: {
      sourceMap: compiled.spans.sourceMap,
      logicalStatementByRangeFrom: [...compiled.spans.logicalStatementByRangeFrom.entries()]
    },
    sourceElementsByStatementIndex: [...compiled.sourceElementsByStatementIndex.entries()]
  };
};

export const deserializeSourceEditingDocument = (
  sourceEditing: SerializedSourceEditingDocument,
  moduleMaterialization: ModuleMaterialization | undefined
): VscodeMultiDocumentCanvasSourceEditingDocument => ({
  sourceText: sourceEditing.sourceText,
  sourceRevision: sourceEditing.sourceRevision,
  compiled: {
    majorVersion: sourceEditing.majorVersion,
    document: deserializeDslDocumentData(sourceEditing.document),
    statements: [...sourceEditing.statements],
    statementMap: deserializeStatementMap(sourceEditing.statementMap),
    sourceLines: [...sourceEditing.sourceLines],
    spans: {
      sourceMap: sourceEditing.spans.sourceMap,
      logicalStatementByRangeFrom: new Map(sourceEditing.spans.logicalStatementByRangeFrom)
    },
    sourceElementsByStatementIndex: new Map(sourceEditing.sourceElementsByStatementIndex),
    diagnostics: [],
    // The published exact Source IDs also determine its static lexical owner.
    // No local evaluation or external semantic resolution is authorized by this index.
    ...(sourceEditing.namespaceTransition ? {
      namespaceTransition: true as const,
      sourceLexicalNamespace: buildSourceLexicalNamespaceIndex(
        sourceEditing.statements, new Map(sourceEditing.statementMap.statementIdByStatementIndex ?? []),
        { namespaceTransition: true, stagedAuthoredEndpoint: true }
      )
    } : {}),
    ...(moduleMaterialization ? { moduleMaterialization } : {})
  }
});

const revealMaterializationFor = (
  serialized: VscodeMultiDocumentRevealMaterialization,
  rootDocumentId: string
): ModuleMaterialization => ({
  rootDocumentId: documentIdFromHost(rootDocumentId),
  executionStatements: serialized.executionStatements,
  sourceExecutionUnits: serialized.sourceExecutionUnits,
  elementIdBySourceStatementIndex: new Map(serialized.elementIdBySourceStatementIndex),
  sourceExecutionPositionByRuntimeElementId: new Map(serialized.sourceExecutionPositionByRuntimeElementId),
  originByRuntimeElementId: new Map(serialized.originByRuntimeElementId),
  runtimeIdentityByElementId: new Map(serialized.runtimeIdentityByElementId),
  instanceBaseGeometrySnapshots: serialized.instanceBaseGeometrySnapshots,
  ...(serialized.scalarExecutionPositionByRuntimeElementId
    ? { scalarExecutionPositionByRuntimeElementId: new Map(serialized.scalarExecutionPositionByRuntimeElementId) }
    : {}),
  evaluationLimitIndex: serialized.evaluationLimitIndex
});

const hasGatingError = (compiled: CompiledDslDocument): boolean =>
  compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
  (compiled.bindingIssueDiagnostics ?? []).some((diagnostic) => diagnostic.severity === "error");

const hasImportedNominalRecordDependency = (
  graph: MultiDocumentImportGraph<unknown>,
  compiled: CompiledDslDocument
): boolean => {
  const rootRecordAnalysis = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
  if (!rootRecordAnalysis) return false;
  const importedDefinitionIdentities = new Set<string>();
  for (const node of graph.nodes.values()) {
    if (node.documentId === graph.rootDocumentId) continue;
    for (const identity of node.artifact.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.keys() ?? []) {
      importedDefinitionIdentities.add(identity);
    }
  }
  if (importedDefinitionIdentities.size === 0) return false;
  const referencedIdentities = new Set<string>();
  const enqueue = (identity: string | null | undefined) => {
    if (identity) referencedIdentities.add(identity);
  };
  const enqueueType = (type: DslValueType | null | undefined): void => {
    if (type?.kind === "record") enqueue(type.identity);
    else if (type?.kind === "optional") enqueueType(type.valueType);
    else if (type?.kind === "array") enqueueType(type.elementType);
  };
  for (const value of rootRecordAnalysis.valuesByStatementId.values()) {
    enqueue(value.typeReference.typeIdentity);
    enqueueType(value.declaredValueType);
  }
  for (const parameter of rootRecordAnalysis.moduleParameters) {
    enqueue(parameter.typeReference.typeIdentity);
    enqueueType(parameter.valueType);
  }
  for (const use of compiled.moduleSemanticAnalysis?.authoredRecordImports ?? []) {
    if (use.role === "constructor") enqueue(use.nominalIdentity);
  }
  // A live local record is not necessarily local-only: its fields can
  // carry imported nominal values, including through optional/array types
  // and further local wrappers. Traverse canonical identities, not names.
  for (const identity of referencedIdentities) {
    if (importedDefinitionIdentities.has(identity)) return true;
    const definition = rootRecordAnalysis.definitionsByStatementId.get(identity);
    for (const field of definition?.fields ?? []) enqueueType(field.type);
    for (const field of definition?.computedFields ?? []) enqueueType(field.type);
  }
  return false;
};

const exactLastGoodDocument = (compiled: CompiledDslDocument): LastGoodDslDocument | null =>
  compiled.majorVersion === NEW_DOCUMENT_DSL_MAJOR_VERSION &&
  compiled.document &&
  compiled.statementMap
    ? compiled as LastGoodDslDocument
    : null;

const duplicateSnapshotOwnerFingerprint = (owner: Omit<DuplicateSnapshotRuntimeSourceOwner, "verificationFingerprint">) => {
  let value = 0x811c9dc5;
  for (const character of JSON.stringify(owner)) {
    value ^= character.charCodeAt(0);
    value = Math.imul(value, 0x01000193);
  }
  return (value >>> 0).toString(16).padStart(8, "0");
};

const sourceOwnershipFor = (
  compiled: LastGoodDslDocument,
  graph: MultiDocumentImportGraph<unknown>,
  graphRevision: number
): DuplicateSnapshotRuntimeSourceOwnership => {
  const runtimeElementIds = new Set<ElementId>([
    ...compiled.document.elements.map(({ id }) => id),
    ...(compiled.moduleMaterialization?.originByRuntimeElementId.keys() ?? [])
  ]);
  const owners: DuplicateSnapshotRuntimeSourceOwner[] = [];
  for (const runtimeElementId of runtimeElementIds) {
    const owner = sourceOwnerForRuntimeElementId(compiled, runtimeElementId);
    if (!owner) continue;
    const evidence: Omit<DuplicateSnapshotRuntimeSourceOwner, "verificationFingerprint"> = {
      runtimeElementId: owner.runtimeElementId,
      kind: owner.kind,
      sourceStatementId: owner.sourceStatementId,
      sourceStatementIndex: owner.sourceStatementIndex,
      statement: {
        statementIndex: owner.statement.statementIndex,
        sourceRevision: owner.statement.sourceRevision,
        range: { ...owner.statement.range }
      },
      ...(owner.sourceDocumentId ? { sourceDocumentId: String(owner.sourceDocumentId) } : {}),
      ...(owner.sourceIdentity ? {
        sourceIdentity: {
          documentId: String(owner.sourceIdentity.documentId),
          localIdentity: owner.sourceIdentity.localIdentity
        }
      } : {}),
      ...(owner.source ? {
        source: owner.source.kind === "root-current"
          ? {
              kind: owner.source.kind,
              documentId: String(owner.source.documentId),
              sourceRevision: owner.source.sourceRevision
            }
          : {
              kind: owner.source.kind,
              documentId: String(owner.source.documentId),
              savedSourceFingerprint: String(owner.source.savedSourceFingerprint)
            }
      } : {}),
      ...(owner.sourceLocation ? {
        sourceLocation: {
          source: owner.sourceLocation.source.kind === "root-current"
            ? {
                kind: owner.sourceLocation.source.kind,
                documentId: String(owner.sourceLocation.source.documentId),
                sourceRevision: owner.sourceLocation.source.sourceRevision
              }
            : {
                kind: owner.sourceLocation.source.kind,
                documentId: String(owner.sourceLocation.source.documentId),
                savedSourceFingerprint: String(owner.sourceLocation.source.savedSourceFingerprint)
              },
          range: { ...owner.sourceLocation.range }
        }
      } : {})
    };
    owners.push({
      ...evidence,
      verificationFingerprint: duplicateSnapshotOwnerFingerprint(evidence)
    });
  }
  return {
    rootDocumentId: String(graph.rootDocumentId),
    graphRevision,
    rootSourceRevision: graph.rootSource.sourceRevision,
    dependencySourceIdentities: [...graph.dependencyFingerprints.entries()]
      .filter(([documentId]) => documentId !== graph.rootDocumentId)
      .map(([documentId, savedSourceFingerprint]) => ({
        documentId: String(documentId),
        savedSourceFingerprint: String(savedSourceFingerprint)
      }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId)),
    owners
  };
};

const provenMissingSegmentEndpointsFor = (
  compiled: LastGoodDslDocument,
  graph: MultiDocumentImportGraph<unknown>,
  target?: DslReferencePickTarget
): ProvenMissingSegmentEndpoints => {
  const endpoints = new Map<ElementId, "startPoint" | "endPoint">();
  const warnings = compiled.diagnostics.filter(diagnostic =>
    diagnostic.severity === "warning" && diagnostic.code === "undefined-geometry-reference" &&
    diagnostic.exactSpanOnly && diagnostic.physicalSpan?.sourceRevision === graph.rootSource.sourceRevision
  );
  const root = graph.nodes.get(graph.rootDocumentId);
  const dependencies = compiled.typedDependencyGraph;
  if (!root || !dependencies || warnings.length === 0) return endpoints;
  const elements = compiled.document.elements;
  const ids = new Set(elements.map(({ id }) => id));
  for (const element of elements) {
    if (element.type !== "line") continue;
    const missing = (["startPoint", "endPoint"] as const).filter(parameter => {
      const anchor = element[parameter];
      return anchor.mode === "derived" && !ids.has(anchor.elementId);
    });
    if (missing.length !== 1) continue;
    const [parameter] = missing;
    const anchor = element[parameter];
    if (anchor.mode !== "derived" || compiled.geometryInputTargetsByElementId?.get(element.id)?.has(parameter)) continue;

    const owner = sourceOwnerForRuntimeElementId(compiled, element.id);
    if (owner?.kind !== "ordinary" || owner.statement.sourceRevision !== graph.rootSource.sourceRevision ||
      root.artifact.statementIdByStatementIndex.get(owner.sourceStatementIndex) !== owner.sourceStatementId) continue;
    const statement = root.artifact.parsed.statements[owner.sourceStatementIndex];
    if (statement?.kind !== "element" || statement.construction !== "segment" || statement.type !== "line" ||
      statement.sourceRevision !== graph.rootSource.sourceRevision || statement.enclosing) continue;
    const slot = parameter === "startPoint" ? "start" : "end";
    const argument = statement.payloadSpans[slot];
    const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (!argument || !logical) continue;
    if (target) {
      if (owner.sourceStatementIndex !== target.sourceAnchor.statementIndex) continue;
      const operand = physicalSpanForLogicalRange(compiled.spans.sourceMap, logical, argument);
      const range = operand?.segments[0];
      if (operand?.segments.length !== 1 || range?.from !== target.range.from || range?.to !== target.range.to) continue;
    }
    const operandText = logical.logicalText.slice(argument.start, argument.end);
    const legacy = compiled.stagedRootScalarReferenceRoles ? null : parseDslSourceReference(operandText);
    const reference = compiled.stagedRootScalarReferenceRoles
      ? parseDslAuthoredEndpointReference(operandText)
      : legacy?.kind === "valid" ? legacy.reference : null;
    if (!reference) continue;
    if (reference.path.absolute || reference.path.segments.length !== 1 || reference.occurrenceIndex !== null ||
      reference.path.segments[0] !== anchor.elementId || reference.property !== anchor.pointKey ||
      (reference.property !== "start" && reference.property !== "end")) continue;

    const span = {
      start: argument.start + reference.pathRange.start,
      end: argument.start + reference.pathRange.end
    };
    const physical = physicalSpanForLogicalRange(compiled.spans.sourceMap, logical, span);
    if (!physical || warnings.filter(diagnostic =>
      diagnostic.presentation?.parameters?.reference === anchor.elementId &&
      diagnostic.physicalSpan?.segments.length === physical.segments.length &&
      physical.segments.every((segment, index) =>
        diagnostic.physicalSpan?.segments[index]?.from === segment.from &&
        diagnostic.physicalSpan.segments[index]?.to === segment.to
      )
    ).length !== 1) continue;

    const opposite = element[slot === "start" ? "endPoint" : "startPoint"];
    const otherId = anchorReferenceElementId(opposite);
    if ((dependencies.directByEndpointId.get(element.id) ?? []).some(edge =>
      edge.kind === "geometry" && (edge.to.kind === "geometry-stage" ? edge.to.ownerId : edge.to.id) !== otherId
    )) continue;
    endpoints.set(element.id, parameter);
  }
  return endpoints;
};

/** Reuse the current-partial endpoint proof; never infer repair from an
 * unresolved spelling alone or admit a broader class of initial drafts. */
export const isProvenVscodeMissingSegmentPickTarget = (compiled: CompiledDslDocument, target: DslReferencePickTarget): boolean => {
  const document = exactLastGoodDocument(compiled);
  const context = document?.moduleRuntimeContext;
  if (!document || !context?.valid || !context.graph.valid || target.role !== "geometry" ||
      target.multiplicity !== "single" || target.expectedGeometryInterface !== "point" || target.syntax === "transformationTarget" ||
      target.sourceAnchor.sourceRevision !== context.graph.rootSource.sourceRevision ||
      document.spans.sourceMap.source !== context.graph.rootSource.normalizedSource ||
      document.spans.sourceMap.sourceRevision !== context.graph.rootSource.sourceRevision ||
      document.statementMap.sourceRevision !== context.graph.rootSource.sourceRevision) return false;
  return provenMissingSegmentEndpointsFor(document, context.graph, target).size === 1;
};

/**
 * Project the exact graph-backed Module root into the narrow data contract
 * consumed by the VS Code Canvas. This is deliberately the only production
 * runtime projection; the Webview never rebuilds the graph or compiler state.
 */
const projectCanvasRuntime = ({
  graph,
  compiled,
  graphRevision,
  unassignedDraft = false,
  privatePickRecovery
}: {
  graph: MultiDocumentImportGraph<unknown>;
  compiled: CompiledDslDocument;
  graphRevision: number;
  unassignedDraft?: boolean;
  privatePickRecovery?: true;
}): VscodeMultiDocumentCanvasRuntimeSnapshot | null => {
  if (!graph.valid || graph.rootSource.kind !== "root-current") return null;
  const isolatedFailure = hasIsolatedRootTransformCopyFailure(compiled.moduleRuntimeContext, compiled.diagnostics);
  const evaluationOnly = unassignedDraft || isolatedFailure;
  if (isolatedFailure
    ? (compiled.bindingIssueDiagnostics ?? []).some(diagnostic => diagnostic.severity === "error")
    : hasGatingError(compiled)) return null;
  const document = exactLastGoodDocument(compiled);
  const context = compiled.moduleRuntimeContext;
  const materialization = compiled.moduleMaterialization;
  if (
    !document ||
    !context ||
    (!context.valid && !evaluationOnly) ||
    context.graph !== graph ||
    context.rootDocumentId !== graph.rootDocumentId ||
    document.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
    document.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
    document.statementMap.sourceRevision !== graph.rootSource.sourceRevision
  ) return null;
  const rootRuntimeDocument = context.documentFor(context.rootDocumentId);
  if (
    !rootRuntimeDocument ||
    rootRuntimeDocument.source.kind !== "root-current" ||
    rootRuntimeDocument.source.sourceRevision !== graph.rootSource.sourceRevision
  ) return null;

  const hasCrossDocumentMaterialization = [...(materialization?.originByRuntimeElementId.values() ?? [])].some(
    origin => origin.sourceDocumentId !== undefined && origin.sourceDocumentId !== graph.rootDocumentId
  );
  // Empty imported Modules still require the graph, even without a body
  // geometry occurrence. Use the existing resolved callee identity; unused
  // imports and same-file instances retain their ordinary local presentation.
  const hasImportedInstance = compiled.moduleSemanticAnalysis?.instances.some(instance => {
    const definitionDocumentId = instance.callee?.definitionIdentity?.documentId ?? instance.callee?.definitionDocumentId;
    return definitionDocumentId !== undefined && definitionDocumentId !== graph.rootDocumentId;
  });
  const requiresModuleRuntime = hasCrossDocumentMaterialization || hasImportedInstance;
  const requiresRootOnlyRuntime = hasImportedNominalRecordDependency(graph, compiled);
  if (!requiresModuleRuntime && (!requiresRootOnlyRuntime || evaluationOnly) && !unassignedDraft && !privatePickRecovery) return null;

  const provenMissingSegmentEndpoints = requiresModuleRuntime
    ? provenMissingSegmentEndpointsFor(document, graph)
    : undefined;
  const preparedRustEvaluation = prepareRustEvaluation(
    document.document.elements,
    buildEvaluationOptions({
      compiledDocument: document,
      evaluationLimitIndex: document.document.evaluationLimitIndex,purpose:"canvas-authoring"
    }),
    provenMissingSegmentEndpoints
  );
  if (!preparedRustEvaluation.rustEligible) return null;
  const sourceOwnership = sourceOwnershipFor(document, graph, graphRevision);
  const containerRevealMembership = !evaluationOnly && !unassignedDraft && !provenMissingSegmentEndpoints?.size
    ? containerRevealMembershipAuthorityFor(document, String(graph.rootDocumentId), graphRevision, graph.rootSource.sourceRevision)
    : undefined;
  const nestedPublicSnapshotIds = !evaluationOnly && !unassignedDraft && requiresModuleRuntime
    ? (()=>{const proof=createNestedPublicCanvasMemberLookup(document);return document.document.elements.flatMap(element=>
        element.type==="line"&&proof(element.id)?[element.id]:[]);})() : [];
  const directExternalMirrorNavigationIds = !evaluationOnly && requiresModuleRuntime
    ? document.document.elements.flatMap(element => {
      if (element.type !== "symmetricCopyLine" || !compiled.statementMap) return [];
      const owner = sourceOwnerForRuntimeElementId({
        statementMap: compiled.statementMap,
        moduleMaterialization: materialization,
        moduleRuntimeContext: context
      }, element.id);
      if (owner?.kind !== "moduleBody" || owner.source?.kind !== "dependency-saved" ||
          owner.origin?.runtimeInstancePath?.length !== 1 || owner.origin.instancePath.length !== 1) return [];
      const target = queryDslCanvasSourceDefinitionQualified({
        source: graph.rootSource, compiled, runtimeElementId: element.id
      });
      return target?.source.kind === "root-current" && target.source.documentId === graph.rootDocumentId
        ? [element.id] : [];
    }) : [];
  const lockedBezierStartLengthIds = !evaluationOnly && !provenMissingSegmentEndpoints?.size && graph.dependencyFingerprints.size > 0
    ? document.document.elements.filter(element => lockedBezierStartLengthSourceProof(document, element)).map(element => element.id)
    : [];
  const mixedPolarInputInvariants=!evaluationOnly&&!provenMissingSegmentEndpoints?.size
    ?document.document.elements.flatMap(element=>{
      const proof=mixedPolarInputInvariantFor(document,element);return proof?[proof]:[];
    }):[];
  const stationProof=relativePathStationSourceProofFor(document);
  const relativePathStationIds=!evaluationOnly&&!provenMissingSegmentEndpoints?.size
    ?document.document.elements.filter(element=>stationProof(element)).map(element=>element.id):[];
  const generatedReferenceRoots = !evaluationOnly && !provenMissingSegmentEndpoints?.size
    ? [...generatedCanvasReferenceRoots(document)]
    : [];

  const ownerCaptions=!evaluationOnly&&!unassignedDraft&&document.namespaceTransition
    ?canvasIdentityOwnerCaptionsFor(document):undefined;
  const identityOwnerCaptions=[...ownerCaptions??[]];
  const rootLayerSourceDocument = canvasLayerSourceDocumentFor({
    documentId: String(rootRuntimeDocument.documentId),
    sourceLexicalNamespace: rootRuntimeDocument.sourceLexicalNamespace,
    statements: rootRuntimeDocument.statements,
    document: document.document
  });

  if (!requiresModuleRuntime && (!unassignedDraft || !materialization)) {
    const sourceEditing = serializeSourceEditingDocument(document);
    if (
      !sourceEditing ||
      sourceEditing.sourceText !== graph.rootSource.normalizedSource ||
      sourceEditing.sourceRevision !== graph.rootSource.sourceRevision ||
      sourceEditing.statementMap.sourceRevision !== sourceEditing.sourceRevision
    ) return null;
    return {
      rootOnly: true,
      ...(unassignedDraft ? { partialEvaluation: true, evaluationOnly: true, unassignedReferenceDraft: true } : {}),
      graphRevision,
      rootDocumentId: String(graph.rootDocumentId),
      rootSourceRevision: graph.rootSource.sourceRevision,
      preparedRustEvaluation,
      modulePresentation: {
        instanceBaseGeometrySnapshots: [],
        layerSourceDocuments: [rootLayerSourceDocument],
        origins: [],
        ...(!unassignedDraft ? { sourceEditing, mixedPolarInputInvariants } : {}),
        ...(generatedReferenceRoots.length ? { generatedReferenceRoots } : {}),
        ...(identityOwnerCaptions.length ? { identityOwnerCaptions } : {}),
        sourceOwnership,
        ...(containerRevealMembership ? { containerRevealMembership } : {})
      }
    };
  }

  if (!materialization) return null;

  return {
    ...(provenMissingSegmentEndpoints?.size || evaluationOnly ? { partialEvaluation: true } : {}),
    ...(evaluationOnly ? { evaluationOnly: true } : {}),
    ...(unassignedDraft ? { unassignedReferenceDraft: true } : {}),
    graphRevision,
    rootDocumentId: String(graph.rootDocumentId),
    rootSourceRevision: graph.rootSource.sourceRevision,
    preparedRustEvaluation,
    modulePresentation: {
      instanceBaseGeometrySnapshots: materialization.instanceBaseGeometrySnapshots.map((snapshot) => ({
        instanceId: snapshot.instanceId,
        endRuntimeIndex: snapshot.endRuntimeIndex,
        descendantIds: [...snapshot.descendantIds],
        ...(snapshot.instancePath ? { instancePath: [...snapshot.instancePath] } : {})
      })),
      layerSourceDocuments: [
        rootLayerSourceDocument,
        ...[...context.documentsById.values()]
          .filter((sourceDocument) => sourceDocument.documentId !== context.rootDocumentId)
          .map(canvasSavedLayerSourceDocumentFor)
      ],
      origins: [...materialization.originByRuntimeElementId.entries()].map(([runtimeElementId, origin]) => ({
        runtimeElementId,
        kind: origin.kind,
        instancePath: [...origin.instancePath],
        sourceStatementId: origin.sourceStatementId,
        ...(origin.sourceDocumentId ? { sourceDocumentId: String(origin.sourceDocumentId) } : {}),
        ...(origin.runtimeInstancePath ? { runtimeInstancePath: [...origin.runtimeInstancePath] } : {})
      })),
      ...(!evaluationOnly ? { sourceEditing: serializeSourceEditingDocument(document), mixedPolarInputInvariants } : {}),
      ...(generatedReferenceRoots.length ? { generatedReferenceRoots } : {}),
      ...(identityOwnerCaptions.length ? { identityOwnerCaptions } : {}),
      sourceOwnership,
      ...(containerRevealMembership ? { containerRevealMembership } : {}),
      ...(nestedPublicSnapshotIds.length?{nestedPublicSnapshotIds}:{}),
      ...(lockedBezierStartLengthIds.length ? { lockedBezierStartLengthIds } : {}),
      ...(relativePathStationIds.length ? {relativePathStationIds}:{}),
      ...(directExternalMirrorNavigationIds.length ? { directExternalMirrorNavigationIds } : {}),
      revealMaterialization: {
        executionStatements: materialization.executionStatements,
        sourceExecutionUnits: materialization.sourceExecutionUnits,
        elementIdBySourceStatementIndex: [...materialization.elementIdBySourceStatementIndex.entries()],
        sourceExecutionPositionByRuntimeElementId: [...materialization.sourceExecutionPositionByRuntimeElementId.entries()],
        originByRuntimeElementId: [...materialization.originByRuntimeElementId.entries()],
        runtimeIdentityByElementId: [...materialization.runtimeIdentityByElementId.entries()],
        instanceBaseGeometrySnapshots: materialization.instanceBaseGeometrySnapshots,
        ...(materialization.scalarExecutionPositionByRuntimeElementId
          ? { scalarExecutionPositionByRuntimeElementId: [...materialization.scalarExecutionPositionByRuntimeElementId.entries()] }
          : {}),
        evaluationLimitIndex: materialization.evaluationLimitIndex
      }
    }
  };
};

export const projectVscodeMultiDocumentCanvasRuntime = (
  input: Omit<Parameters<typeof projectCanvasRuntime>[0], "unassignedDraft">
): VscodeMultiDocumentCanvasRuntimeSnapshot | null => {
  const draft = input.compiled.unassignedReferenceDraft?.compiled;
  if (!draft) return projectCanvasRuntime(input);
  const original = input.compiled.moduleRuntimeContext;
  const graph = draft.moduleRuntimeContext?.graph;
  if (!original || original.graph !== input.graph || !graph || graph.rootSource !== input.graph.rootSource ||
      graph.dependencyFingerprints !== input.graph.dependencyFingerprints) return null;
  return projectCanvasRuntime({ graph, compiled: draft, graphRevision: input.graphRevision, unassignedDraft: true });
};

/**
 * Project only the root source-statement to graph-runtime-ID correspondence
 * when an imported graph has no imported Module runtime to present. The
 * Extension Host uses these IDs for its canonical source-definition query;
 * the Webview keeps its local Canvas geometry and evaluation.
 */
export const projectVscodeMultiDocumentCanvasIdentity = ({
  graph,
  compiled,
  graphRevision,
  requireLocalEvaluation = false
}: {
  graph: MultiDocumentImportGraph<unknown>;
  compiled: CompiledDslDocument;
  graphRevision: number;
  /** Require that saved graph data is not needed by Canvas evaluation. */
  requireLocalEvaluation?: boolean;
}): VscodeMultiDocumentCanvasRuntimeSnapshot | null => {
  if (
    !graph.valid ||
    graph.rootSource.kind !== "root-current" ||
    graph.nodes.size <= 1 ||
    hasGatingError(compiled)
  ) return null;
  const document = exactLastGoodDocument(compiled);
  const context = compiled.moduleRuntimeContext;
  if (
    !document ||
    !context ||
    !context.valid ||
    context.graph !== graph ||
    context.rootDocumentId !== graph.rootDocumentId ||
    document.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
    document.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
    document.statementMap.sourceRevision !== graph.rootSource.sourceRevision
  ) return null;
  const rootRuntimeDocument = context.documentFor(context.rootDocumentId);
  if (
    !rootRuntimeDocument ||
    rootRuntimeDocument.source.kind !== "root-current" ||
    rootRuntimeDocument.source.sourceRevision !== graph.rootSource.sourceRevision
  ) return null;

  const hasCrossDocumentMaterialization = [...(compiled.moduleMaterialization?.originByRuntimeElementId.values() ?? [])].some(
    origin => origin.sourceDocumentId !== undefined && origin.sourceDocumentId !== graph.rootDocumentId
  );
  const hasImportedInstance = compiled.moduleSemanticAnalysis?.instances.some(instance => {
    const definitionDocumentId = instance.callee?.definitionIdentity?.documentId ?? instance.callee?.definitionDocumentId;
    return definitionDocumentId !== undefined && definitionDocumentId !== graph.rootDocumentId;
  });
  if (hasCrossDocumentMaterialization || hasImportedInstance ||
      (requireLocalEvaluation && hasImportedNominalRecordDependency(graph, compiled))) return null;

  return {
    identityOnly: true,
    sourceElementRuntimeIdsByStatementIndex: [...document.statementMap.elementIdByStatementIndex.entries()],
    graphRevision,
    rootDocumentId: String(graph.rootDocumentId),
    rootSourceRevision: graph.rootSource.sourceRevision,
    preparedRustEvaluation: prepareRustEvaluation(
      document.document.elements,
      buildEvaluationOptions({
        compiledDocument: document,
        evaluationLimitIndex: document.document.evaluationLimitIndex,purpose:"canvas-authoring"
      })
    ),
    modulePresentation: {
      instanceBaseGeometrySnapshots: [],
      layerSourceDocuments: [canvasLayerSourceDocumentFor({
        documentId: String(rootRuntimeDocument.documentId),
        sourceLexicalNamespace: rootRuntimeDocument.sourceLexicalNamespace,
        statements: rootRuntimeDocument.statements,
        document: document.document
      })],
      origins: []
    }
  };
};

/** Publish just canonical copy occurrences without changing local Canvas rendering. */
export const projectVscodeLocalExampleCopyOccurrences = (
  graph: MultiDocumentImportGraph<unknown>, compiled: CompiledDslDocument
): readonly CanvasExampleCopyOccurrence[] => {
  const document = exactLastGoodDocument(compiled);
  const context = document?.moduleRuntimeContext;
  if (!graph.valid || !document || !context?.valid || context.graph !== graph ||
      context.rootDocumentId !== graph.rootDocumentId ||
      document.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
      document.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
      document.statementMap.sourceRevision !== graph.rootSource.sourceRevision || hasGatingError(compiled)) return [];
  const occurrenceFor=createCanvasExampleCopyOccurrenceLookup(compiled,graph.rootDocumentId);
  return document.document.elements.flatMap(({ id: runtimeElementId }) => {
      const occurrence = occurrenceFor(runtimeElementId);
      return occurrence ? [occurrence] : [];
    });
};

/** Rehydrate only the presentation maps needed by Canvas helpers. */
export const canvasRuntimePresentationFor = (
  snapshot: VscodeMultiDocumentCanvasRuntimeSnapshot,
  savedDependencyCount?: number
): VscodeMultiDocumentCanvasRuntimePresentation => {
  const revealMaterialization = snapshot.modulePresentation.revealMaterialization
    ? revealMaterializationFor(snapshot.modulePresentation.revealMaterialization, snapshot.rootDocumentId)
    : undefined;
  const input = snapshot.preparedRustEvaluation.input;
  const editablePolarIds = new Set(input.elements.filter(element => element.type === "polarOffsetPoint").map(element => element.id));
  const polarNumericBindings = input.scalarExpressionPayload?.numericBindings?.filter(entry =>
    editablePolarIds.has(entry.elementId) && (entry.parameterKey === "angleDeg" || entry.parameterKey === "distance"));
  const identityOwnerCaptions=!snapshot.identityOnly&&!snapshot.evaluationOnly&&!snapshot.partialEvaluation&&
    snapshot.modulePresentation.identityOwnerCaptions?.length?new Map(snapshot.modulePresentation.identityOwnerCaptions):undefined;
  return {
    ...(snapshot.rootOnly ? { rootOnly: true as const } : {}),
    ...(snapshot.evaluationOnly ? { evaluationOnly: true as const } : {}),
    ...(snapshot.unassignedReferenceDraft && snapshot.evaluationOnly && snapshot.partialEvaluation
      ? { unassignedReferenceDraft: true as const } : {}),
    graphRevision: snapshot.graphRevision,
    rootDocumentId: snapshot.rootDocumentId,
    rootSourceRevision: snapshot.rootSourceRevision,
    elements: snapshot.preparedRustEvaluation.input.elements,
    ...(!snapshot.evaluationOnly && polarNumericBindings?.length ? { polarNumericBindings } : {}),
    ...(!snapshot.identityOnly&&!snapshot.evaluationOnly&&!snapshot.partialEvaluation&&snapshot.modulePresentation.mixedPolarInputInvariants
      ?{mixedPolarInputInvariants:snapshot.modulePresentation.mixedPolarInputInvariants}:{}),
    ...(!snapshot.identityOnly && !snapshot.evaluationOnly && !snapshot.partialEvaluation &&
        snapshot.modulePresentation.lockedBezierStartLengthIds?.length
      ? { lockedBezierStartLengthIds: new Set(snapshot.modulePresentation.lockedBezierStartLengthIds) } : {}),
    ...(!snapshot.identityOnly&&!snapshot.evaluationOnly&&!snapshot.partialEvaluation&&snapshot.modulePresentation.relativePathStationIds?.length
      ?{relativePathStationIds:new Set(snapshot.modulePresentation.relativePathStationIds)}:{}),
    ...(savedDependencyCount !== undefined ? { savedDependencyCount } : {}),
    evaluationLimitIndex: snapshot.preparedRustEvaluation.input.evaluationLimitIndex,
    layerSourceDocuments: [...snapshot.modulePresentation.layerSourceDocuments],
    moduleMaterialization: {
      instanceBaseGeometrySnapshots: snapshot.modulePresentation.instanceBaseGeometrySnapshots,
      originByRuntimeElementId: new Map<ElementId, CanvasModuleOrigin>(
        snapshot.modulePresentation.origins.map((origin) => [origin.runtimeElementId, {
          kind: origin.kind,
          instancePath: [...origin.instancePath],
          sourceStatementId: origin.sourceStatementId,
          ...(origin.sourceDocumentId ? { sourceDocumentId: origin.sourceDocumentId } : {}),
          ...(origin.runtimeInstancePath ? { runtimeInstancePath: [...origin.runtimeInstancePath] } : {})
        } satisfies CanvasModuleOrigin] as const)
      )
    },
    ...(revealMaterialization ? { revealMaterialization } : {}),
    ...(snapshot.modulePresentation.sourceEditing && (snapshot.rootOnly ? !snapshot.identityOnly : revealMaterialization)
      ? {
          sourceEditing: deserializeSourceEditingDocument(
            snapshot.modulePresentation.sourceEditing,
            revealMaterialization
          )
        }
      : {}),
    ...(!snapshot.identityOnly && !snapshot.evaluationOnly && !snapshot.partialEvaluation &&
        snapshot.modulePresentation.generatedReferenceRoots?.length
      ? { generatedReferenceRoots: new Map(snapshot.modulePresentation.generatedReferenceRoots) }
      : {}),
    ...(!snapshot.identityOnly && !snapshot.evaluationOnly && !snapshot.partialEvaluation &&
        snapshot.modulePresentation.directExternalMirrorNavigationIds?.length
      ? { directExternalMirrorNavigationIds: new Set(snapshot.modulePresentation.directExternalMirrorNavigationIds) }
      : {}),
    ...(identityOwnerCaptions?{identityOwnerCaptions,
      identityOwnerPaths:canvasIdentityOwnerPathsFromCaptions(identityOwnerCaptions)}:{}),
    ...(snapshot.modulePresentation.nestedPublicSnapshotIds?.length?{nestedPublicSnapshotIds:new Set(snapshot.modulePresentation.nestedPublicSnapshotIds)}:{}),
    ...(snapshot.modulePresentation.sourceOwnership
      ? { sourceOwnership: snapshot.modulePresentation.sourceOwnership }
      : {}),
    ...(!snapshot.identityOnly && !snapshot.evaluationOnly && !snapshot.partialEvaluation &&
      snapshot.modulePresentation.containerRevealMembership
      ? { containerRevealMembership: snapshot.modulePresentation.containerRevealMembership } : {})
  };
};

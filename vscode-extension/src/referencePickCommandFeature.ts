import { pickSewingValue } from "./sewingReferencePick";
import { projectContainerReveal, type ContainerRevealProjection } from "../../src/vscode/containerRevealProjection";
import { isEmptyExtractRightBoundary } from "../../src/vscode/referencePickExtractProjectionProof";
import {isDirectGeneratedOccurrenceReveal} from "../../src/vscode/generatedOccurrenceReveal";
import {proveGeneratedOccurrenceInputSite} from "@nuinuicad/nui-language";
import { revealExistingCanvas } from "./canvasCustomEditorLifecycle";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { evaluateStructuredPick, isOccupiedConstructionGraphPick, isConstructionDraftGraphPick } from "../../src/vscode/referencePickStructuredReceipt";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { shadowedModuleLinePickScope } from "../../src/model/sourceAnchoredModuleSemanticCandidate";
import { rootStageSlotForPick, referencePickDraftExecutionFor } from "../../src/vscode/referencePickDraftExecution";
import { isReferencePickGraphRuntimeReusable } from "./referencePickGraphEvaluationReuse";
import { canvasRevealSemanticResolutionCause } from "../../src/dsl/dslCanvasRevealRuntime";
import { projectReferencePickGraphSnapshot } from "../../src/vscode/referencePickGraphSnapshot";
import { isProvenVscodeMissingSegmentPickTarget, projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { latestVscodeMultiDocumentGraphPublicationFor } from "../../src/vscode/vscodeWebviewSession";
import {
  sameOutputPreviewGraphAuthority,
  type VscodeOutputPreviewGraphAuthority
} from "../../src/vscode/multiDocumentGraphTransport";
import { prepareRustEvaluation, evaluatePreparedRust, type PreparedRustEvaluation, type RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import * as vscode from "vscode";
import { isDeepStrictEqual } from "node:util";
import {
  isGeneratedRevealDeclaration,
  projectDslRevealRuntimeStatementOwner,
  projectDslRevealRuntimeTarget,
  projectDslRevealImmutableGeometry,
  queryDslCanvasRevealSourceTarget,
  queryDslCanvasContainerDeclarationSourceTarget,
  pureConstructionPickTargetRequiresReceipt,
  occupiedImmutableGeometryReferenceSource,
  pureConstructionDraftSourceAt,
  sourceOwnerForRuntimeElementId,
  createAuthoredRuntimeSourceOccurrencesLookup,
  type CompiledDslDocument,
  type DslRevealRuntimeNavigationProjection,
  type MaterializedExecutionStatement
} from "@nuinuicad/nui-language";
import {
  isDslOutputPreviewRevealSourceTargetStructurallyAvailable,
  queryDslOutputPreviewRevealSourceTarget,
  type DslOutputPreviewRevealSourceQueryResult,
  type DslOutputPreviewRevealSourceTarget
} from "@nuinuicad/nui-language";
import {
  moduleScalarArgumentPickTarget, completedModuleScalarArgumentPickSource, completedModuleExportPickSource, completedModuleArgumentSourceAt, completedModuleArgumentCollectionSeed,
  completedStagePointSlotForTarget, ordinaryConstructionDraftSource, occupiedConstructionPickSource, occupiedStructuredPickCollectionSeed,
  wholeMeasurementCheckedSourceAtTarget,
  wholeMeasurementDraftSourceAtTarget,parameterMeasurementTupleDraftAtTarget,parameterMeasurementDraftSourceAtTarget,parameterMeasurementCheckedSourceAtTarget,
  queryDslReferencePickTarget,
  queryDslReferencePickTargetResolution,
  type DslReferencePickTarget,
  type DslReferencePickTargetResolution
} from "@nuinuicad/nui-language";
import { type CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import type {
  VscodeReferencePickResult,
  VscodeReferencePickNumericPropertyDraft,
  VscodeReferencePickTargetProof
} from "../../src/vscode/referencePickProtocol";
import {
  referencePickNumericPropertyDraftFor,
  referencePickSeedReferences,
  referencePickTargetProofFor
} from "../../src/vscode/referencePickProtocol";
import {
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import {
  activeVscodeMultiDocumentHost,
  canonicalVscodeDocumentId,
  type VscodeMultiDocumentDiagnosticSnapshot,
  type VscodeMultiDocumentHost,
  type VscodeMultiDocumentLanguageSemanticSnapshot
} from "./multiDocumentHost";
import { referencePickTranslatorFor } from "./referencePickLocalization";
import {
  createVscodeReferencePickSourceBridge,
  type VscodeReferencePickSourceBridge,
  type VscodeReferencePickRefusal
} from "./referencePickSourceBridge";
import { normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";
import { nativeShowQuickPick } from "./nativeQuickInput";

export const VSCODE_REFERENCE_PICK_COMMAND_ID = "nuinuiCAD.pickReferenceFromCanvas";
export const VSCODE_REFERENCE_PICK_CONTEXT_KEY = "nuinuiCAD.referencePickSourceTarget";
export const VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY = "nuinuiCAD.revealInCanvasSourceTarget";
export const VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY = "nuinuiCAD.revealInOutputPreviewSourceTarget";

const vscodeDisplayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

const confirmationRefusalMessage={
  "candidate-or-target":"referencePick.confirmCandidateInvalid",
  "source-changed":"referencePick.sourceChanged",
  "graph-changed":"referencePick.confirmGraphChanged",
  "runtime-unproved":"referencePick.confirmRuntimeUnproved",
  "source-write-failed":"referencePick.confirmWriteFailed"
} as const satisfies Record<VscodeReferencePickRefusal,string>;

const referencePickStartRejectedMessageFor = (displayLanguage: string): string =>
  displayLanguage.toLowerCase().startsWith("ja")
    ? "nuinuiCAD: Source と Canvas の参照先を確認できず、Pick を開始できませんでした。"
    : "nuinuiCAD: Pick could not start because the current Source and Canvas reference could not be verified.";

export type VscodeReferencePickCanvasEndpoint = {
  document: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  isAuthoritativeReady: () => boolean;
  captureDraftCanvasFence?: (semantic: VscodeMultiDocumentLanguageSemanticSnapshot) => (() => boolean) | null;
  verifyPreparedGraph?: (semantic: VscodeMultiDocumentLanguageSemanticSnapshot) => Promise<(() => boolean) | null>;
  evaluatePreparedGraph?: (
    semantic: VscodeMultiDocumentLanguageSemanticSnapshot,
    prepared: PreparedRustEvaluation
  ) => ReturnType<typeof evaluatePreparedRust> | undefined;
};

type ReferencePickTargetQuickPickItem = vscode.QuickPickItem & {
  target: DslReferencePickTarget;
};

type ActiveReferencePick = {
  editor: vscode.TextEditor;
  sourceSelection: vscode.Selection;
  normalizedSourceOffset: number;
  documentVersion: number;
  requestId: number;
  endpoint: VscodeReferencePickCanvasEndpoint;
  bridge: VscodeReferencePickSourceBridge | null;
  starting?: boolean;
  graphSemantic?: VscodeMultiDocumentLanguageSemanticSnapshot;
  recoveryGraph?: NonNullable<Awaited<ReturnType<VscodeMultiDocumentHost["privateRecoveryReferencePickGraphFor"]>>>;
  graphPickResult?: import("../../src/vscode/referencePickProtocol").VscodeReferencePickStartedResult;
  requiresPublishedCandidateGraph?: true;
  startedDraftCanvasFence?: () => boolean;
  authoringOpeningFence?:()=>boolean;
  startHandling?: Promise<void>;
  confirmClaimed?: true;
  initialDraftReferences?: readonly CanonicalGeometrySourceReference[];
  initialNumericPropertyDraft?: VscodeReferencePickNumericPropertyDraft;
  expectedTargetProof: VscodeReferencePickTargetProof;
  webviewDisposable: vscode.Disposable;
  panelDisposable: vscode.Disposable;
};

export type VscodeSourceTargetAvailability = {
  referencePickSourceOffset: number | null;
  revealInCanvas: boolean;
  revealInOutputPreview: boolean;
};

export type VscodeCanvasRevealSourceTarget = {
  target: import("@nuinuicad/nui-language").DslCanvasRevealSourceTarget;
  documentVersion: number;
  normalizedSourceOffset: number;
  sourceRevision: number;
  graphRevision: number | null;
  runtimeProjection?: DslRevealRuntimeNavigationProjection;
  containerProjection?: ContainerRevealProjection;
};

export type VscodeCanvasRevealSourceTargetResult =
  | { status: "resolved"; value: VscodeCanvasRevealSourceTarget }
  | {
      status: "failed";
      reason: import("@nuinuicad/nui-language").DslCanvasRevealFailureReason | "analysis-unavailable";
    };

const unavailableSourceTargets = (): VscodeSourceTargetAvailability => ({
  referencePickSourceOffset: null,
  revealInCanvas: false,
  revealInOutputPreview: false,
});

type ReferencePickEditorState = {
  rawSource: string;
  source: { normalizedSource: string; sourceRevision: number };
  semantic: ReturnType<typeof currentCompiledSemanticSnapshotFor>;
  normalizedSourceOffset: number;
};

type ResolvedReferencePickEditorState = ReferencePickEditorState & {
  resolution: DslReferencePickTargetResolution;
};

const isSupportedSourceEditor = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  Boolean(editor) &&
  editor!.document.uri.scheme === "file" &&
  editor!.document.fileName.endsWith(".nui");

const sameDocument = (left: vscode.TextDocument, right: vscode.TextDocument): boolean =>
  left === right || left.uri.toString() === right.uri.toString();

const selectionSignatureFor = (editor: vscode.TextEditor): string => {
  const selections = editor.selections?.length ? editor.selections : [editor.selection];
  return JSON.stringify(selections.map((selection) => {
    const anchor = selection.anchor ?? selection.active;
    const positionKey = (position: vscode.Position) =>
      Number.isInteger(position.line) && Number.isInteger(position.character)
        ? [position.line, position.character]
        : "offset" in position
          ? [position.offset]
          : [position.line, position.character];
    return [positionKey(anchor), positionKey(selection.active)];
  }));
};

const referencePickEditorStateFor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): ReferencePickEditorState | null => {
  if (!isSupportedSourceEditor(editor)) return null;
  const rawSource = editor.document.getText();
  if (languageAnalysisSession.getSource() !== rawSource) languageAnalysisSession.replaceSource(rawSource);
  const source = {
    normalizedSource: normalizedSourceFor(rawSource),
    sourceRevision: languageAnalysisSession.getSourceRevision()
  };
  const semantic = currentCompiledSemanticSnapshotFor(languageAnalysisSession, source);
  const normalizedSourceOffset = normalizedOffsetFromRaw(
    rawSource,
    editor.document.offsetAt(editor.selection.active)
  );
  return {
    rawSource,
    source,
    semantic,
    normalizedSourceOffset
  };
};

const referencePickTargetStateFor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): ResolvedReferencePickEditorState | null => {
  const state = referencePickEditorStateFor(editor, languageAnalysisSession);
  return state
    ? {
        ...state,
        resolution: state.semantic?.compiled
          ? queryDslReferencePickTargetResolution({
              source: state.source,
              position: state.normalizedSourceOffset,
              semantic: state.semantic
            })
          : { kind: "none" }
      }
    : null;
};

const referencePickQuickPickItemsFor = (
  source: string,
  targets: readonly DslReferencePickTarget[],
  displayLanguage: string
): readonly ReferencePickTargetQuickPickItem[] => {
  const translate = referencePickTranslatorFor(displayLanguage);
  const rows = [...targets]
    .map((target, index) => ({ target, index }))
    .sort((left, right) => left.target.range.from - right.target.range.from ||
      left.target.range.to - right.target.range.to || left.index - right.index)
    .map(({ target }) => {
    const value = source.slice(target.range.from, target.range.to);
    const activation = source.slice(
      (target.activationRange ?? target.range).from,
      (target.activationRange ?? target.range).to
    ).trim();
    return {
      label: value || translate("referencePick.emptyTarget"),
      description: `${target.role} · ${target.expectedGeometryInterface}`,
      detail: activation,
      target
    };
  });
  const collisions = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = JSON.stringify([row.label, row.description, row.detail]);
    const indexes = collisions.get(key) ?? [];
    indexes.push(index);
    collisions.set(key, indexes);
  });
  return rows.map((row, index) => {
    const indexes = collisions.get(JSON.stringify([row.label, row.description, row.detail]));
    if (!indexes || indexes.length < 2) return row;
    const ordinal = indexes.indexOf(index) + 1;
    return { ...row, description: `${row.description} ${ordinal}/${indexes.length}` };
  });
};

const targetSourceStatementIndex = (
  target: import("@nuinuicad/nui-language").DslCanvasRevealSourceTarget
): number => target.kind === "semantic"
  ? target.semantic.sourceStatementIndex
  : target.sourceStatementIndex;

/**
 * Imported Module callers are the only Reveal targets that require the
 * graph-published runtime universe. Ordinary root elements and same-document
 * local Module callers continue through the local Canvas path.
 */
const requiresMultiDocumentRuntime = (
  compiled: NonNullable<ReturnType<typeof currentCompiledSemanticSnapshotFor>>["compiled"],
  target: import("@nuinuicad/nui-language").DslCanvasRevealSourceTarget,
  rootDocumentId: string
): boolean => [...(compiled.moduleMaterialization?.executionStatements ?? [])].some((entry) => {
  if (entry.sourceStatementIndex !== targetSourceStatementIndex(target)) return false;
  const origin = entry.origin;
  return Boolean(
    (origin?.sourceDocumentId !== undefined && String(origin.sourceDocumentId) !== rootDocumentId) ||
    (origin?.moduleDefinitionDocumentId !== undefined && String(origin.moduleDefinitionDocumentId) !== rootDocumentId)
  );
});

type EditorRevealQueryState = ReferencePickEditorState;

const editorRevealQueryStateFor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): EditorRevealQueryState | null => {
  return referencePickEditorStateFor(editor, languageAnalysisSession);
};

const localRevealSourceTargetFromState = (
  editor: vscode.TextEditor,
  state: EditorRevealQueryState | null
): VscodeCanvasRevealSourceTargetResult => {
  if (!state || !state.semantic?.compiled?.statementMap) {
    return { status: "failed", reason: "analysis-unavailable" };
  }
  const result = queryDslCanvasRevealSourceTarget({
    source: state.source,
    compiled: state.semantic.compiled,
    position: state.normalizedSourceOffset
  });
  return result.status === "resolved"
    ? {
        status: "resolved",
        value: {
          target: result.target,
          documentVersion: editor.document.version,
          normalizedSourceOffset: state.normalizedSourceOffset,
          sourceRevision: state.source.sourceRevision,
          graphRevision: null
        }
      }
    : result;
};

export const localRevealSourceTargetForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): VscodeCanvasRevealSourceTargetResult =>
  localRevealSourceTargetFromState(editor, editorRevealQueryStateFor(editor, languageAnalysisSession));

const localRevealRequiresMultiDocumentRuntime = (
  editor: vscode.TextEditor,
  state: EditorRevealQueryState | null,
  result: VscodeCanvasRevealSourceTargetResult
): boolean => {
  if (result.status !== "resolved") return false;
  if (result.value.target.kind === "container-declaration") return Boolean(
    state?.semantic?.compiled?.statements.some(statement => statement.kind === "import" && !statement.enclosing)
  );
  if(result.value.target.kind==="semantic"&&result.value.target.semantic.kind==="geometry-reference"&&
    result.value.target.semantic.exactOccurrence==="generated-part-declaration"&&
    state?.semantic?.compiled?.statements.some(statement=>statement.kind==="import"&&!statement.enclosing))return true;
  return Boolean(
    state?.semantic?.compiled &&
    requiresMultiDocumentRuntime(
      state.semantic.compiled,
      result.value.target,
      editor.document.uri.toString()
    )
  );
};

type ImportedModuleInstanceSourceRange = { from: number; to: number };

const importedModuleInstanceRangesByCompiled = new WeakMap<
  CompiledDslDocument,
  readonly ImportedModuleInstanceSourceRange[]
>();

const importedModuleInstanceRangesFor = (
  compiled: CompiledDslDocument
): readonly ImportedModuleInstanceSourceRange[] => {
  const existing = importedModuleInstanceRangesByCompiled.get(compiled);
  if (existing) return existing;
  const ranges = compiled.statements.flatMap((statement) =>
    statement.kind === "moduleInstance" && statement.moduleName.includes("::")
      ? [{ from: statement.documentRange.from, to: statement.documentRange.to }]
      : []
  );
  importedModuleInstanceRangesByCompiled.set(compiled, ranges);
  return ranges;
};

const currentImportedModuleInstanceFor = (
  state: ReferencePickEditorState | null
): boolean => {
  const compiled = state?.semantic?.compiled;
  if (!compiled) return false;
  return importedModuleInstanceRangesFor(compiled).some((range) =>
    state.normalizedSourceOffset >= range.from &&
    state.normalizedSourceOffset <= range.to
  );
};

const graphSemanticSnapshotFor = async (
  document: vscode.TextDocument, normalizedSourceOffset?: number
): Promise<(VscodeMultiDocumentLanguageSemanticSnapshot & {isCurrentGraph?:()=>boolean}) | null> => {
  const host = activeVscodeMultiDocumentHost();
  if (!host || typeof host.languageSemanticSnapshotFor !== "function") return null;
  const exact = await host.languageSemanticSnapshotFor(document);
  return exact ?? (normalizedSourceOffset === undefined ? null
    : await host.unassignedReferencePickSemanticSnapshotFor?.(document, normalizedSourceOffset) ?? null);
};

// Reuse the already-published Canvas authority. This lookup must not activate a
// graph rebuild or project/evaluate a second Canvas from menu/selection events.
const canvasPublicationFor = (document: vscode.TextDocument) =>
  latestVscodeMultiDocumentGraphPublicationFor(document.uri.toString());

const currentGraphRevealAuthorityFor = (
  document: vscode.TextDocument,
  state: EditorRevealQueryState,
  publication: ReturnType<typeof canvasPublicationFor>
) => {
  if (publication?.status !== "current" || publication.documentVersion !== document.version) return null;
  const runtime = publication.canvasRuntime;
  if (!runtime || runtime.rootOnly || runtime.identityOnly || runtime.evaluationOnly || !runtime.preparedRustEvaluation.rustEligible) return null;
  const current = activeVscodeMultiDocumentHost()?.diagnosticsStateFor?.(document);
  if (current?.status !== "current" || current.owner !== "multi-document" || current.documentVersion !== document.version) return null;
  const { graph, graphRevision, compiled } = current.snapshot;
  const root = graph.rootSource;
  // The host already checked this exact document URI against its canonical root.
  const rootId = String(graph.rootDocumentId);
  if (
    !graph.valid || root.kind !== "root-current" || String(root.documentId) !== rootId ||
    root.normalizedSource !== state.source.normalizedSource ||
    current.snapshot.documentVersion !== document.version || current.snapshot.rootGeneration !== current.rootGeneration ||
    publication.hostDocumentUri !== rootId || publication.graph.rootDocumentId !== rootId ||
    publication.graph.rootSource.documentId !== rootId || !publication.graph.valid ||
    publication.graph.rootSource.normalizedSource !== root.normalizedSource ||
    publication.graph.revision !== graphRevision || publication.graph.rootSource.sourceRevision !== root.sourceRevision ||
    runtime.rootDocumentId !== rootId || runtime.graphRevision !== graphRevision ||
    runtime.rootSourceRevision !== root.sourceRevision ||
    !compiled?.document || !compiled.statementMap ||
    compiled.moduleRuntimeContext?.graph !== graph ||
    compiled.spans.sourceMap.source !== root.normalizedSource ||
    compiled.spans.sourceMap.sourceRevision !== root.sourceRevision ||
    compiled.statementMap.sourceRevision !== root.sourceRevision
  ) return null;

  return { compiled, statementMap: compiled.statementMap, elements: compiled.document.elements, root, graphRevision };
};

type CurrentGraphRevealAuthority = NonNullable<ReturnType<typeof currentGraphRevealAuthorityFor>>;

// Module instances live in the exact materialization roster, not in the
// ordinary StatementMap's elementIdByStatementIndex. Cache the existing
// qualified source-ownership lookup by compiled graph identity so passive
// caret events cannot repeatedly scan the runtime roster.
const graphInstanceOccurrencesByCompiled = new WeakMap<
  CompiledDslDocument, {
    materialization: CompiledDslDocument["moduleMaterialization"];
    statementMap: CompiledDslDocument["statementMap"];
    context: CompiledDslDocument["moduleRuntimeContext"];
    occurrencesFor: ReturnType<typeof createAuthoredRuntimeSourceOccurrencesLookup>;
  }
>();

const graphInstanceAvailableAt = (compiled: CompiledDslDocument, index: number,
  rootDocumentId: string, sourceRevision: number): boolean => {
  const context = compiled.moduleRuntimeContext;
  const statementMap = compiled.statementMap;
  if (!context || !statementMap || context.rootDocumentId !== rootDocumentId ||
      compiled.statements[index]?.kind !== "moduleInstance" ||
      compiled.spans.sourceMap.sourceRevision !== sourceRevision) return false;
  let cached = graphInstanceOccurrencesByCompiled.get(compiled);
  if (!cached || cached.materialization !== compiled.moduleMaterialization ||
      cached.statementMap !== statementMap || cached.context !== context) {
    cached = { materialization: compiled.moduleMaterialization, statementMap, context,
      occurrencesFor: createAuthoredRuntimeSourceOccurrencesLookup({ ...compiled, statementMap }) };
    graphInstanceOccurrencesByCompiled.set(compiled, cached);
  }
  return cached.occurrencesFor(index, context.rootDocumentId)?.some(({ owner }) =>
    owner.kind === "moduleInstance") ?? false;
};

const ordinaryGraphRuntimeIdAt = ({ compiled, statementMap, root }: CurrentGraphRevealAuthority, index: number) => {
  const id = statementMap.elementIdByStatementIndex.get(index);
  if (!id) return null;
  const owner = sourceOwnerForRuntimeElementId({
    statementMap, moduleMaterialization: compiled.moduleMaterialization
  }, id);
  // A same-index imported body is never an ordinary owner in this exact root.
  if (owner?.kind !== "ordinary" || owner.sourceStatementIndex !== index ||
      owner.statement.sourceRevision !== root.sourceRevision) return null;
  return id;
};

// Match the same physical-line owner envelope used by Canvas Reveal.
const isModuleBodyOwnerAt = (compiled: CompiledDslDocument, index: number, position: number): boolean => {
  const statement = compiled.statements[index];
  if (statement?.kind !== "element" || statement.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return false;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical?.segments.length || position < statement.documentRange.from || position > logical.range.to) return false;
  let enclosing = statement.enclosing;
  while (enclosing && compiled.statements[enclosing.statementIndex]?.kind !== "moduleDefinition") {
    enclosing = compiled.statements[enclosing.statementIndex]?.enclosing ?? null;
  }
  return enclosing !== null;
};

const isQualifiedRootBodyEntry = (
  entry: MaterializedExecutionStatement,
  { root }: CurrentGraphRevealAuthority,
  index: number,
  statementId: string
): boolean => {
  const origin = entry.origin;
  return entry.sourceStatementIndex === index && entry.sourceStatementId === statementId &&
    origin?.kind === "moduleBody" && origin.sourceStatementIndex === index &&
    origin.sourceStatementId === statementId &&
    origin.sourceDocumentId === root.documentId && origin.moduleDefinitionDocumentId === root.documentId &&
    origin.sourceIdentity?.documentId === root.documentId && origin.sourceIdentity.localIdentity === statementId &&
    origin.source?.kind === "root-current" && origin.source.documentId === root.documentId &&
    origin.source.sourceRevision === root.sourceRevision;
};

// Passive context only checks for one matching entry in the already-materialized
// graph. It does not resolve owners, allocate candidate lists or build an index.
const hasRootModuleBodyAt = (authority: CurrentGraphRevealAuthority, index: number): boolean => {
  const statementId = authority.statementMap.statementIdByStatementIndex?.get(index);
  return statementId !== undefined &&
    (authority.compiled.moduleMaterialization?.executionStatements.some(entry =>
      isQualifiedRootBodyEntry(entry, authority, index, statementId)) ?? false);
};

const graphTargetIsInModuleBodyAt = (
  compiled: CompiledDslDocument,
  target: import("@nuinuicad/nui-language").DslCanvasRevealSourceTarget,
  position: number
): boolean => {
  if (target.kind === "container-declaration") return false;
  if (target.kind === "statement-owner") return isModuleBodyOwnerAt(compiled, target.sourceStatementIndex, position);
  // A reference inside an uninstantiated body still has an authored statement
  // even when the current graph cannot supply a materialized owner.
  return isModuleBodyOwnerAt(compiled, target.semantic.sourceStatementIndex, position) ||
    (target.ownerSourceStatementIndex !== null &&
      isModuleBodyOwnerAt(compiled, target.ownerSourceStatementIndex, position));
};

const publishedGraphRevealAvailable = (authority: CurrentGraphRevealAuthority, position: number): boolean => {
  const { compiled, root } = authority;
  const { statements } = compiled;
  if (!Number.isInteger(position) || position < 0 || position > root.normalizedSource.length) return false;
  // The parser emits authored statements in physical source order. Locate one
  // statement envelope without resolving references.
  let left = 0;
  let right = statements.length;
  while (left < right) {
    const middle = left + Math.floor((right - left) / 2);
    if (statements[middle]!.documentRange.from <= position) left = middle + 1;
    else right = middle;
  }
  const index = left - 1;
  const statement = statements[index];
  if (!statement || statement.sourceRevision !== root.sourceRevision) return false;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (logical === undefined || position > logical.range.to) return false;
  if (statement.kind === "geometrySet" || statement.kind === "namespace") {
    return queryDslCanvasContainerDeclarationSourceTarget(
      { normalizedSource: root.normalizedSource, sourceRevision: root.sourceRevision }, compiled, position
    ) !== null;
  }
  if (statement.kind === "moduleExportBlock") {
    const definitionId = statement.enclosing &&
      authority.statementMap.statementIdByStatementIndex?.get(statement.enclosing.statementIndex);
    const definition = definitionId ? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(definitionId) : undefined;
    return definition?.exports.some(entry => {
      if (entry.kind !== "geometry" || entry.sourceSlot?.blockStatementIndex !== index ||
          (!entry.sourceSlot.geometryOperand && compiled.statements[entry.exportedStatementIndex]?.kind !== "element")) return false;
      return [entry.sourceSlot.namePhysicalSpan, entry.sourceSlot.targetPhysicalSpan].some(span =>
        span?.sourceRevision === root.sourceRevision && span.segments.some(segment =>
          segment.from <= position && position <= segment.to));
    }) ?? false;
  }
  if(statement.kind==="typedDeclaration"){
    const target=queryDslCanvasRevealSourceTarget({source:{normalizedSource:root.normalizedSource,sourceRevision:root.sourceRevision},compiled,position});
    if(target.status==="resolved"&&target.target.kind==="semantic")return true;
  }
  return ordinaryGraphRuntimeIdAt(authority, index) !== null ||
    graphInstanceAvailableAt(compiled, index, root.documentId, root.sourceRevision) ||
    (isModuleBodyOwnerAt(compiled, index, position) && hasRootModuleBodyAt(authority, index));
};

const revealFromCurrentGraphPublication = (
  document: vscode.TextDocument,
  state: EditorRevealQueryState,
  publication: ReturnType<typeof canvasPublicationFor>
): VscodeCanvasRevealSourceTargetResult | null => {
  const authority = currentGraphRevealAuthorityFor(document, state, publication);
  if (!authority) return null;
  const { compiled, root, graphRevision } = authority;
  const target = queryDslCanvasRevealSourceTarget({
    compiled, position: state.normalizedSourceOffset,
    source: { normalizedSource: root.normalizedSource, sourceRevision: root.sourceRevision }
  });
  if (target.status !== "resolved") return target.generatedPartDeclaration
    ? {status:"failed",reason:target.reason}:null;
  const sourceTarget = target.target;
  if (sourceTarget.kind === "container-declaration") {
    const containerProjection = projectContainerReveal(compiled, sourceTarget);
    if (!containerProjection) return { status: "failed", reason: "source-mismatch" };
    if (!containerProjection.contexts.some(context => context.selection.members.length)) return { status: "failed", reason: "no-target" };
    return { status: "resolved", value: { target: sourceTarget, documentVersion: document.version,
      normalizedSourceOffset: state.normalizedSourceOffset, sourceRevision: root.sourceRevision, graphRevision,
      containerProjection } };
  }
  const immutableGeometry = projectDslRevealImmutableGeometry({
    target: sourceTarget, compiled, moduleGeometryRuntime: compiled.moduleGeometryRuntime, elements:authority.elements
  });
  if (sourceTarget.kind === "semantic" && sourceTarget.semantic.kind === "geometry-reference" &&
      sourceTarget.semantic.exactOccurrence && sourceTarget.semantic.exactOccurrence !== "generated-part-declaration") {
    const projection = projectDslRevealRuntimeTarget({
      target: sourceTarget, compiled, moduleGeometryRuntime: compiled.moduleGeometryRuntime,
      elements: authority.elements
    });
    const candidate = projection.candidates.length === 1 ? projection.candidates[0] : null;
    const owner = candidate && sourceOwnerForRuntimeElementId({
      statementMap: authority.statementMap,
      moduleMaterialization: compiled.moduleMaterialization,
      moduleRuntimeContext: compiled.moduleRuntimeContext
    }, candidate);
    return {
      status: "resolved",
      value: {
        target: sourceTarget, documentVersion: document.version,
        normalizedSourceOffset: state.normalizedSourceOffset, sourceRevision: root.sourceRevision,
        graphRevision,
        runtimeProjection: {
          candidates: [owner ? candidate : null],
          ownerCandidates: [],
          ...(immutableGeometry === undefined ? {} : { immutableGeometry }),
          unresolvedCause: "unresolved"
        }
      }
    };
  }
  const ownerIndex = sourceTarget.kind === "statement-owner"
    ? sourceTarget.sourceStatementIndex
    : sourceTarget.ownerSourceStatementIndex;
  if (ownerIndex === null && immutableGeometry===undefined) return null;
  const projection = projectDslRevealRuntimeTarget({
    target: sourceTarget, compiled, moduleGeometryRuntime: compiled.moduleGeometryRuntime,
    elements: authority.elements
  });
  // The current graph's common projection is authoritative for both the
  // desired geometry and any containing-owner fallback. An empty/corrupt
  // roster must not be replaced by a local or independently looked-up owner.
  if (sourceTarget.kind === "statement-owner" && !projection.candidates.length)
    return {status:"failed",reason:"no-target"};
  let runtimeProjection: DslRevealRuntimeNavigationProjection = { candidates: projection.candidates,
    ...(sourceTarget.kind === "statement-owner" && projection.generatedDeclaration ? {generatedDeclaration:true as const} : {}) };
  if (sourceTarget.kind === "semantic") {
    if (sourceTarget.semantic.sourceStatementIndex !== ownerIndex && immutableGeometry===undefined) return null;
    const reference = sourceTarget.semantic.reference;
    const destination = reference.target;
    runtimeProjection = {
      candidates: projection.candidates,
      ownerCandidates: projection.ownerCandidates,
      ...(immutableGeometry === undefined ? {} : { immutableGeometry }),
      unresolvedCause: !destination || !["resolved", "deferred"].includes(reference.resolution)
        ? canvasRevealSemanticResolutionCause(sourceTarget.semantic, compiled)
        : "unresolved"
    };
  }
  return {
    status: "resolved",
    value: {
      target: sourceTarget, documentVersion: document.version,
      normalizedSourceOffset: state.normalizedSourceOffset, sourceRevision: root.sourceRevision,
      graphRevision, runtimeProjection
    }
  };
};

/** Resolve eligible Source targets against the current graph-backed Canvas,
 * while retaining the established local path for other targets. */
export const revealInCanvasSourceTargetForEditor = async (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): Promise<VscodeCanvasRevealSourceTargetResult> => {
  const state = editorRevealQueryStateFor(editor, languageAnalysisSession);
  const local = localRevealSourceTargetFromState(editor, state);
  if (!state) return local;
  const document = editor.document;
  const capturedVersion = editor.document.version;
  const capturedRawSource = state.rawSource;
  const capturedOffset = state.normalizedSourceOffset;
  const capturedSelection = selectionSignatureFor(editor);
  const wasActiveEditor = vscode.window.activeTextEditor === editor;
  const localRequiresGraph = localRevealRequiresMultiDocumentRuntime(
    editor,
    state,
    local
  );
  const graphSemantic = await graphSemanticSnapshotFor(editor.document);
  if (
    editor.document !== document ||
    editor.document.version !== capturedVersion ||
    editor.document.getText() !== capturedRawSource ||
    selectionSignatureFor(editor) !== capturedSelection ||
    (wasActiveEditor && vscode.window.activeTextEditor !== editor) ||
    normalizedOffsetFromRaw(
      editor.document.getText(),
      editor.document.offsetAt(editor.selection.active)
    ) !== capturedOffset
  ) return { status: "failed", reason: "source-mismatch" };

  const generatedGraphCurrent=async(graphRevision:number|null,sourceRevision:number,compiled?:CompiledDslDocument)=>{
    const host=activeVscodeMultiDocumentHost(), current=host?.diagnosticsStateFor(document);
    const snapshot=current?.status==="current"&&current.owner==="multi-document"?current.snapshot:null;
    if(!host||!snapshot||snapshot.graphRevision!==graphRevision||
      snapshot.graph.rootSource.sourceRevision!==sourceRevision||compiled&&snapshot.compiled!==compiled)return false;
    const fence=await host.verifySavedPickGraph(document,snapshot);
    return !!fence?.()&&activeVscodeMultiDocumentHost()===host&&
      editor.document===document&&document.version===capturedVersion&&document.getText()===capturedRawSource&&
      selectionSignatureFor(editor)===capturedSelection&&(!wasActiveEditor||vscode.window.activeTextEditor===editor);
  };
  const publication=canvasPublicationFor(document);
  const published = revealFromCurrentGraphPublication(document, state, publication);
  if (published) {
    if(published.status==="resolved"&&(
      published.value.target.kind === "container-declaration" ||
      isDirectGeneratedOccurrenceReveal(published.value.target,graphSemantic?.compiled) ||
      published.value.target.kind==="statement-owner"&&published.value.runtimeProjection?.generatedDeclaration===true ||
      published.value.target.kind==="semantic"&&published.value.target.semantic.kind==="geometry-reference"&&
      published.value.target.semantic.exactOccurrence==="generated-part-declaration")){
      // The chosen part's identity depends on this exact saved graph, not on
      // a locally recompiled or still-displayed earlier Canvas.
      if(!await generatedGraphCurrent(published.value.graphRevision,published.value.sourceRevision)||
        canvasPublicationFor(document)!==publication)return{status:"failed",reason:"source-mismatch"};
    }
    return published;
  }

  if (
    graphSemantic &&
    graphSemantic.documentVersion === capturedVersion &&
    graphSemantic.sourceText === state.source.normalizedSource &&
    graphSemantic.compiled.spans.sourceMap.source === graphSemantic.sourceText &&
    graphSemantic.compiled.spans.sourceMap.sourceRevision === graphSemantic.sourceRevision &&
    graphSemantic.compiled.statementMap
  ) {
    const graphTarget = queryDslCanvasRevealSourceTarget({
      source: {
        normalizedSource: graphSemantic.sourceText,
        sourceRevision: graphSemantic.sourceRevision
      },
      compiled: graphSemantic.compiled,
      position: capturedOffset
    });
    if (graphTarget.status === "failed" && graphTarget.generatedPartDeclaration) return {status:"failed",reason:graphTarget.reason};
    if (graphTarget.status === "resolved" && graphTarget.target.kind === "container-declaration") {
      const containerProjection = projectContainerReveal(graphSemantic.compiled, graphTarget.target);
      if (!containerProjection) return { status: "failed", reason: "source-mismatch" };
      if (!containerProjection.contexts.some(context => context.selection.members.length)) return { status: "failed", reason: "no-target" };
      const hasImports = graphSemantic.compiled.statements.some(statement => statement.kind === "import" && !statement.enclosing);
      if (!hasImports && local.status === "resolved" && local.value.target.kind === "container-declaration" &&
          local.value.target.containerKind === graphTarget.target.containerKind &&
          local.value.target.sourceStatementIndex === graphTarget.target.sourceStatementIndex &&
          local.value.target.statementId === graphTarget.target.statementId) return local;
      if (!await generatedGraphCurrent(graphSemantic.graphRevision, graphSemantic.sourceRevision, graphSemantic.compiled))
        return { status:"failed", reason:"source-mismatch" };
      return { status:"resolved", value:{ target:graphTarget.target, documentVersion:capturedVersion,
        normalizedSourceOffset:capturedOffset, sourceRevision:graphSemantic.sourceRevision,
        graphRevision:graphSemantic.graphRevision, containerProjection } };
    }
    if(graphTarget.status==="resolved"&&isDirectGeneratedOccurrenceReveal(graphTarget.target,graphSemantic.compiled)&&graphTarget.target.kind==="semantic"){
      const graphSource={normalizedSource:graphSemantic.sourceText,sourceRevision:graphSemantic.sourceRevision};
      const graphProof=proveGeneratedOccurrenceInputSite(graphSource,graphSemantic.compiled,graphTarget.target);
      if(!graphProof)return {status:"failed",reason:"no-revealable-runtime-target"};
      const external=graphSemantic.compiled.moduleMaterialization?.executionStatements.some(({origin})=>
        origin?.sourceDocumentId!==undefined&&origin.sourceDocumentId!==graphSemantic.rootDocumentId||
        origin?.moduleDefinitionDocumentId!==undefined&&origin.moduleDefinitionDocumentId!==graphSemantic.rootDocumentId);
      if(!external){
        if(graphSemantic.compiled.statements.some(s=>s.kind==="import")&&
          !await generatedGraphCurrent(graphSemantic.graphRevision,graphSemantic.sourceRevision,graphSemantic.compiled))return {status:"failed",reason:"source-mismatch"};
        if(local.status!=="resolved"||!state.semantic?.compiled)return {status:"failed",reason:"source-mismatch"};
        const localProof=proveGeneratedOccurrenceInputSite(state.source,state.semantic.compiled,local.value.target);
        const identities=(proof:typeof graphProof)=>proof.addresses.map(a=>[a.consumerTemplateId,a.parameterKey,a.targetTemplateId]);
        if(!localProof||localProof.site.statementId!==graphProof.site.statementId||
          JSON.stringify(identities(localProof))!==JSON.stringify(identities(graphProof)))return {status:"failed",reason:"source-mismatch"};
        return local;
      }
      if(!await generatedGraphCurrent(graphSemantic.graphRevision,graphSemantic.sourceRevision,graphSemantic.compiled))return {status:"failed",reason:"source-mismatch"};
      return {status:"resolved",value:{target:graphTarget.target,documentVersion:capturedVersion,
        normalizedSourceOffset:capturedOffset,sourceRevision:graphSemantic.sourceRevision,graphRevision:graphSemantic.graphRevision,
        runtimeProjection:{candidates:[],ownerCandidates:[],unresolvedCause:"unresolved"}}};
    }
    if (graphTarget.status === "resolved" && graphTarget.target.kind === "semantic" &&
        graphTarget.target.semantic.kind === "geometry-reference" &&
        (graphTarget.target.semantic.exactOccurrence || graphTarget.target.semantic.pairedArgumentValue)) {
      const semantic = graphTarget.target.semantic;
      if(semantic.exactOccurrence==="generated-part-declaration"){
        // A no-import document has a local evaluation authority, not a saved
        // graph runtime. Its host semantic graph can corroborate the exact part
        // site, but cannot be used to dispatch a saved-graph navigation.
        const diagnostics=activeVscodeMultiDocumentHost()?.diagnosticsStateFor(document);
        if(diagnostics?.status==="current"&&diagnostics.owner==="local"){
          const localCompiled=state.semantic?.compiled;
          const graph=graphSemantic.compiled.moduleRuntimeContext?.graph;
          const rootId=graphSemantic.rootDocumentId;
          if(localRequiresGraph||!localCompiled||local.status!=="resolved"||
            local.value.target.kind!=="semantic"||local.value.target.semantic.kind!=="geometry-reference"||
            local.value.target.semantic.exactOccurrence!==semantic.exactOccurrence||
            diagnostics.documentVersion!==capturedVersion||!graphSemantic.isCurrentGraph?.()||
            currentCompiledSemanticSnapshotFor(languageAnalysisSession,state.source)?.compiled!==localCompiled||
            !graph?.valid||graph.nodes.size!==1||graph.edges.length!==0||graph.dependencyFingerprints.size!==0||
            graph.rootDocumentId!==rootId||String(canonicalVscodeDocumentId(document.uri))!==rootId||
            graphSemantic.compiled.statements.some(statement=>statement.kind==="import")||
            graphSemantic.compiled.moduleMaterialization?.executionStatements.some(({origin})=>
              origin?.sourceDocumentId!==undefined&&origin.sourceDocumentId!==rootId||
              origin?.moduleDefinitionDocumentId!==undefined&&origin.moduleDefinitionDocumentId!==rootId))
            return {status:"failed",reason:"source-mismatch"};
          const localTarget=local.value.target,localSemantic=localTarget.semantic;
          const localPart=localSemantic.reference.target,graphPart=semantic.reference.target;
          if(localPart?.kind!=="sourceGeometry"||graphPart?.kind!=="sourceGeometry"||
            graphPart.identity?.documentId!==rootId||graphPart.identity.localIdentity!==graphPart.statementId||
            localPart.identity&&(localPart.identity.documentId!==rootId||localPart.identity.localIdentity!==localPart.statementId))
            return {status:"failed",reason:"source-mismatch"};
          const {identity:localIdentity,...localPartSite}=localPart;
          const {identity:graphIdentity,...graphPartSite}=graphPart;
          void localIdentity;void graphIdentity;
          const localSite={...localTarget,semantic:{...localSemantic,reference:{...localSemantic.reference,target:localPartSite}}};
          const graphSite={...graphTarget.target,semantic:{...semantic,reference:{...semantic.reference,target:graphPartSite}}};
          if(!isDeepStrictEqual(localSite,graphSite))return {status:"failed",reason:"source-mismatch"};
          const project=(compiled:CompiledDslDocument,target:VscodeCanvasRevealSourceTarget["target"])=>projectDslRevealRuntimeTarget({
            compiled,target,moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements:compiled.document?.elements??[]});
          const localProjection=project(localCompiled,localTarget), graphProjection=project(graphSemantic.compiled,graphTarget.target);
          if(localProjection.candidates.some(candidate=>candidate===null)||
            localProjection.ownerCandidates.length||graphProjection.ownerCandidates.length||
            !isDeepStrictEqual(localProjection.candidates,graphProjection.candidates))
            return {status:"failed",reason:"source-mismatch"};
          return local;
        }
        // Cold Canvas: the same canonical current graph can prove a part before
        // its presentation opens. Dispatch retains graph/source revision and
        // runtime occurrence IDs so the Webview cannot use a different graph.
        if(!await generatedGraphCurrent(graphSemantic.graphRevision,graphSemantic.sourceRevision,graphSemantic.compiled))
          return{status:"failed",reason:"source-mismatch"};
        const projection=projectDslRevealRuntimeTarget({target:graphTarget.target,compiled:graphSemantic.compiled,
          moduleGeometryRuntime:graphSemantic.compiled.moduleGeometryRuntime,elements:graphSemantic.compiled.document?.elements??[]});
        return{status:"resolved",value:{target:graphTarget.target,documentVersion:capturedVersion,
          normalizedSourceOffset:capturedOffset,sourceRevision:graphSemantic.sourceRevision,graphRevision:graphSemantic.graphRevision,
          runtimeProjection:{candidates:projection.candidates,ownerCandidates:[],unresolvedCause:"unresolved"}}};
      }
      // A local-only presentation can re-resolve the caret against current Canvas.
      // Never use it as a substitute for an absent external presentation proof.
      const hasExternalOccurrences = graphSemantic.compiled.moduleMaterialization?.executionStatements.some(({ origin }) =>
        (origin?.sourceDocumentId !== undefined && String(origin.sourceDocumentId) !== graphSemantic.rootDocumentId) ||
        (origin?.moduleDefinitionDocumentId !== undefined &&
          String(origin.moduleDefinitionDocumentId) !== graphSemantic.rootDocumentId)
      );
      if (!hasExternalOccurrences &&
          local.status === "resolved" && local.value.target.kind === "semantic" &&
          local.value.target.semantic.kind === "geometry-reference") {
        if (semantic.exactOccurrence && local.value.target.semantic.exactOccurrence === semantic.exactOccurrence) return local;
        if (semantic.pairedArgumentValue && local.value.target.semantic.pairedArgumentValue) {
          // Keep the old value target and fallback semantics. A fresh, uniquely
          // resolved target is the only new local route for the paired value.
          const { candidates } = projectDslRevealRuntimeTarget({
            target: graphTarget.target,
            compiled: graphSemantic.compiled,
            moduleGeometryRuntime: graphSemantic.compiled.moduleGeometryRuntime,
            elements: graphSemantic.compiled.document?.elements ?? []
          });
          if ((candidates.length === 1 && candidates[0]) || projectDslRevealImmutableGeometry({
            target: graphTarget.target, compiled: graphSemantic.compiled,
            moduleGeometryRuntime: graphSemantic.compiled.moduleGeometryRuntime, elements:graphSemantic.compiled.document?.elements??[]
          })) return local;
        }
      }
      if (semantic.exactOccurrence) return { status: "failed", reason: "source-mismatch" };
    }
    if (graphTarget.status==="resolved" && graphTarget.target.kind==="statement-owner") {
      const projection=projectDslRevealRuntimeStatementOwner(graphSemantic.compiled,graphTarget.target.sourceStatementIndex,graphSemantic.rootDocumentId);
      if(projection.generatedDeclaration) {
        if(!projection.candidates.length) return {status:"failed",reason:"source-mismatch"};
        const hasExternalOccurrences=graphSemantic.compiled.moduleMaterialization?.executionStatements.some(({origin})=>
          (origin?.sourceDocumentId!==undefined&&origin.sourceDocumentId!==graphSemantic.rootDocumentId) ||
          (origin?.moduleDefinitionDocumentId!==undefined&&origin.moduleDefinitionDocumentId!==graphSemantic.rootDocumentId));
        // Same-document Canvas can have an identity-only host graph. Its local
        // accepted evaluator uses the exact same authored roster, not a
        // second graph evaluation. Prove every template before using it.
        if(!hasExternalOccurrences){
          // No saved dependency means the local authoritative compiler and
          // already-current root graph are the complete identity boundary.
          if(graphSemantic.compiled.statements.some(s=>s.kind==="import") &&
            !await generatedGraphCurrent(graphSemantic.graphRevision,graphSemantic.sourceRevision,graphSemantic.compiled))
            return {status:"failed",reason:"source-mismatch"};
          if(local.status!=="resolved"||local.value.target.kind!=="statement-owner"||
             local.value.target.sourceStatementIndex!==graphTarget.target.sourceStatementIndex||
             !state.semantic?.compiled) return {status:"failed",reason:"source-mismatch"};
          const localProjection=projectDslRevealRuntimeStatementOwner(state.semantic.compiled,local.value.target.sourceStatementIndex);
          return localProjection.generatedDeclaration&&
            localProjection.candidates.length===projection.candidates.length&&
            localProjection.candidates.every((id,index)=>id!==null&&id===projection.candidates[index])
            ? local : {status:"failed",reason:"source-mismatch"};
        }
        // A cold saved graph needs its exact graph revision and qualified
        // template roster through the existing navigation transport.
        if(!await generatedGraphCurrent(graphSemantic.graphRevision,graphSemantic.sourceRevision,graphSemantic.compiled))
          return {status:"failed",reason:"source-mismatch"};
        return {status:"resolved",value:{target:graphTarget.target,documentVersion:capturedVersion,
          normalizedSourceOffset:capturedOffset,sourceRevision:graphSemantic.sourceRevision,
          graphRevision:graphSemantic.graphRevision,runtimeProjection:projection}};
      }
    }
    if (graphTarget.status === "resolved" &&
        graphTargetIsInModuleBodyAt(graphSemantic.compiled, graphTarget.target, capturedOffset)) {
      // This owner requires the exact published graph, not an apparent foreign
      // match at the same numeric index or an incompatible local identity.
      return { status: "failed", reason: "source-mismatch" };
    }
    if (
      graphTarget.status === "resolved" &&
      requiresMultiDocumentRuntime(
        graphSemantic.compiled,
        graphTarget.target,
        graphSemantic.rootDocumentId
      )
    ) {
      return {
        status: "resolved",
        value: {
          target: graphTarget.target,
          documentVersion: capturedVersion,
          normalizedSourceOffset: capturedOffset,
          sourceRevision: graphSemantic.sourceRevision,
          graphRevision: graphSemantic.graphRevision,
          ...(graphTarget.target.kind === "statement-owner"
            ? {
                runtimeProjection: projectDslRevealRuntimeStatementOwner(
                  graphSemantic.compiled,
                  graphTarget.target.sourceStatementIndex,
                  graphSemantic.rootDocumentId
                )
              }
            : {})
        }
      };
    }
  }
  return localRequiresGraph
    ? { status: "failed", reason: graphSemantic ? "source-mismatch" : "analysis-unavailable" }
    : local;
};

export type VscodeOutputPreviewRevealSourceTargetFailureReason =
  | "analysis-unavailable"
  | "source-mismatch"
  | "invalid-position"
  | "no-target";

export type VscodeOutputPreviewRevealSourceTargetResult =
  | {
      status: "resolved";
      normalizedSourceOffset: number;
      target: DslOutputPreviewRevealSourceTarget;
      graphAuthority?: VscodeOutputPreviewGraphAuthority;
    }
  | {
      status: "failed";
      reason: VscodeOutputPreviewRevealSourceTargetFailureReason;
    };

const outputPreviewRevealSourceTargetFromSnapshot = ({
  source,
  semantic,
  normalizedSourceOffset
}: {
  source: { normalizedSource: string; sourceRevision: number };
  semantic: ReturnType<typeof currentCompiledSemanticSnapshotFor>;
  normalizedSourceOffset: number;
}): VscodeOutputPreviewRevealSourceTargetResult => {
  if (!semantic?.compiled) return { status: "failed", reason: "analysis-unavailable" };
  if (!Number.isInteger(normalizedSourceOffset) || normalizedSourceOffset < 0 || normalizedSourceOffset > source.normalizedSource.length) {
    return { status: "failed", reason: "invalid-position" };
  }
  const result: DslOutputPreviewRevealSourceQueryResult = queryDslOutputPreviewRevealSourceTarget({
    source,
    compiled: semantic.compiled,
    position: normalizedSourceOffset
  });
  return result.status === "resolved"
    ? { status: "resolved", normalizedSourceOffset, target: result.target }
    : { status: "failed", reason: result.reason };
};

export const outputPreviewGraphSnapshotFor = (document: vscode.TextDocument): VscodeMultiDocumentDiagnosticSnapshot | null => {
  const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor?.(document);
  if (state?.status !== "current" || state.owner !== "multi-document" || state.documentVersion !== document.version) return null;
  const snapshot = state.snapshot.formalOutput ?? state.snapshot;
  const root = snapshot.graph.rootSource;
  return snapshot.documentVersion === document.version &&
    snapshot.rootGeneration === state.rootGeneration &&
    root.documentId === snapshot.graph.rootDocumentId &&
    root.documentId === canonicalVscodeDocumentId(document.uri) &&
    root.normalizedSource === normalizedSourceFor(document.getText()) ? snapshot : null;
};

type OutputPreviewGraphRequirement = "local" | "graph" | "unavailable";

const outputPreviewGraphRequirementFor = (state: ReferencePickEditorState | null): OutputPreviewGraphRequirement => {
  const compiled = state?.semantic?.compiled;
  if (!compiled) return "unavailable";
  return compiled.statements.some(statement => statement.kind === "import" && !statement.enclosing)
    ? "graph"
    : "local";
};

const outputPreviewGraphForRequirement = (
  document: vscode.TextDocument,
  requirement: OutputPreviewGraphRequirement
): VscodeMultiDocumentDiagnosticSnapshot | null | undefined =>
  requirement === "graph" ? outputPreviewGraphSnapshotFor(document)
    : requirement === "unavailable" ? null : undefined;

const outputPreviewGraphAuthorityFromSnapshot = (
  snapshot: VscodeMultiDocumentDiagnosticSnapshot
): VscodeOutputPreviewGraphAuthority => ({
  hostDocumentUri: String(snapshot.graph.rootDocumentId),
  documentVersion: snapshot.documentVersion,
  graphRevision: snapshot.graphRevision,
  rootSourceRevision: snapshot.graph.rootSource.sourceRevision
});

export const revalidateOutputPreviewGraphAuthority = async (
  document: vscode.TextDocument,
  authority: VscodeOutputPreviewGraphAuthority
): Promise<boolean> => {
  const snapshot = outputPreviewGraphSnapshotFor(document);
  const host = activeVscodeMultiDocumentHost();
  if (!snapshot?.graph.valid || !snapshot.compiled || !host ||
    !sameOutputPreviewGraphAuthority(authority, outputPreviewGraphAuthorityFromSnapshot(snapshot))) return false;
  return host.isSavedGraphSnapshotCurrent(document, snapshot);
};

const outputPreviewRevealSourceTargetForGraph = (
  snapshot: VscodeMultiDocumentDiagnosticSnapshot | null,
  normalizedSourceOffset: number
): VscodeOutputPreviewRevealSourceTargetResult => {
  const compiled = snapshot?.compiled;
  if (!snapshot?.graph.valid || !compiled?.document || !compiled.statementMap ||
    compiled.moduleRuntimeContext?.graph !== snapshot.graph || !compiled.moduleRuntimeContext.valid) {
    return { status: "failed", reason: "analysis-unavailable" };
  }
  const root = snapshot.graph.rootSource;
  const result = outputPreviewRevealSourceTargetFromSnapshot({
    source: root,
    semantic: { compiled, sourceRevision: root.sourceRevision, sourceText: root.normalizedSource },
    normalizedSourceOffset
  });
  if (result.status === "failed") return result;
  if (!isDslOutputPreviewRevealSourceTargetStructurallyAvailable({ target: result.target, compiled })) {
    return { status: "failed", reason: "no-target" };
  }
  return { ...result, graphAuthority: outputPreviewGraphAuthorityFromSnapshot(snapshot) };
};

/**
 * Resolves the exact current Source target for Output Preview Reveal. The
 * caller supplies the existing document analysis session so this command
 * never creates a second parser, resolver, or semantic snapshot owner.
 */
export const outputPreviewRevealSourceTargetForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): VscodeOutputPreviewRevealSourceTargetResult => {
  if (!isSupportedSourceEditor(editor)) return { status: "failed", reason: "no-target" };
  try {
    const state = referencePickEditorStateFor(editor, languageAnalysisSession);
    if (!state?.semantic) return { status: "failed", reason: "analysis-unavailable" };
    const { source, semantic, normalizedSourceOffset } = state;
    if (outputPreviewGraphRequirementFor(state) === "graph") {
      return outputPreviewRevealSourceTargetForGraph(outputPreviewGraphSnapshotFor(editor.document), normalizedSourceOffset);
    }
    return outputPreviewRevealSourceTargetFromSnapshot({
      source,
      semantic: { ...semantic, compiled: compileFormalOutputFor(semantic.compiled) },
      normalizedSourceOffset
    });
  } catch {
    return { status: "failed", reason: "analysis-unavailable" };
  }
};

const sourceTargetAvailabilityFromState = (
  state: ReferencePickEditorState | null,
  revealInCanvas: boolean,
  outputGraph: VscodeMultiDocumentDiagnosticSnapshot | null | undefined
): VscodeSourceTargetAvailability => {
  if (!state?.semantic?.compiled) return unavailableSourceTargets();
  const { source, normalizedSourceOffset, semantic } = state;
  const referencePickSourceOffset = normalizedSourceOffset;
  const outputPreviewRevealTarget = outputGraph === undefined ? outputPreviewRevealSourceTargetFromSnapshot({
    source,
    semantic,
    normalizedSourceOffset
  }) : outputPreviewRevealSourceTargetForGraph(outputGraph, normalizedSourceOffset);
  const revealInOutputPreview = outputPreviewRevealTarget.status === "resolved" &&
    (outputGraph !== undefined || isDslOutputPreviewRevealSourceTargetStructurallyAvailable({
      target: outputPreviewRevealTarget.target,
      compiled: semantic.compiled
    }));
  return { referencePickSourceOffset, revealInCanvas, revealInOutputPreview };
};

type LocalSourceTargetContext = {
  availability: VscodeSourceTargetAvailability;
  requiresGraph: boolean;
};

const localSourceTargetContextFor = (
  editor: vscode.TextEditor,
  state: ReferencePickEditorState | null,
  outputGraph: VscodeMultiDocumentDiagnosticSnapshot | null | undefined,
  publication = canvasPublicationFor(editor.document)
): LocalSourceTargetContext => {
  const graph = state && currentGraphRevealAuthorityFor(editor.document, state, publication);
  if (state && graph && publishedGraphRevealAvailable(graph, state.normalizedSourceOffset)) return {
    availability: sourceTargetAvailabilityFromState(state, true, outputGraph),
    requiresGraph: false
  };
  const revealTarget = localRevealSourceTargetFromState(editor, state);
  const requiresGraph = localRevealRequiresMultiDocumentRuntime(editor, state, revealTarget) ||
    (revealTarget.status !== "resolved" && currentImportedModuleInstanceFor(state));
  return {
    availability: sourceTargetAvailabilityFromState(state, revealTarget.status === "resolved", outputGraph),
    requiresGraph
  };
};

export const sourceTargetAvailabilityForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): VscodeSourceTargetAvailability => {
  if (!isSupportedSourceEditor(editor)) return unavailableSourceTargets();
  const state = referencePickEditorStateFor(editor, languageAnalysisSession);
  const outputGraph = outputPreviewGraphForRequirement(editor.document, outputPreviewGraphRequirementFor(state));
  return localSourceTargetContextFor(editor, state, outputGraph).availability;
};

const sourceTargetAvailabilityWithGraphForState = async (
  editor: vscode.TextEditor,
  state: ReferencePickEditorState | null,
  local: LocalSourceTargetContext,
  isCurrent: () => boolean
): Promise<VscodeSourceTargetAvailability | null> => {
  if (!isCurrent()) return null;
  if (!state || !local.requiresGraph) return local.availability;
  const capturedVersion = editor.document.version;
  const capturedRawSource = state.rawSource;
  const capturedOffset = state.normalizedSourceOffset;
  const graphSemantic = await graphSemanticSnapshotFor(editor.document);
  if (!isCurrent()) return null;

  let graphRevealAvailable = false;
  if (
    graphSemantic &&
    graphSemantic.documentVersion === capturedVersion &&
    graphSemantic.sourceText === state.source.normalizedSource &&
    graphSemantic.compiled.spans.sourceMap.source === graphSemantic.sourceText &&
    graphSemantic.compiled.spans.sourceMap.sourceRevision === graphSemantic.sourceRevision &&
    graphSemantic.compiled.statementMap
  ) {
    const graphTarget = queryDslCanvasRevealSourceTarget({
      source: {
        normalizedSource: graphSemantic.sourceText,
        sourceRevision: graphSemantic.sourceRevision
      },
      compiled: graphSemantic.compiled,
      position: capturedOffset
    });
    graphRevealAvailable = graphTarget.status === "resolved" && (
      graphTarget.target.kind === "container-declaration" ||
      graphTarget.target.kind === "statement-owner" && isGeneratedRevealDeclaration(graphSemantic.compiled,
        graphTarget.target.sourceStatementIndex, graphSemantic.rootDocumentId) ||
      !graphTargetIsInModuleBodyAt(graphSemantic.compiled, graphTarget.target, capturedOffset) &&
        requiresMultiDocumentRuntime(graphSemantic.compiled,graphTarget.target,graphSemantic.rootDocumentId)
    );
  }

  if (editor.document.version !== capturedVersion || editor.document.getText() !== capturedRawSource) return null;
  return { ...local.availability, revealInCanvas: graphRevealAvailable };
};

export const sourceTargetAvailabilityForEditorAsync = async (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): Promise<VscodeSourceTargetAvailability> => {
  if (!isSupportedSourceEditor(editor)) return unavailableSourceTargets();
  const state = referencePickEditorStateFor(editor, languageAnalysisSession);
  const outputGraph = outputPreviewGraphForRequirement(editor.document, outputPreviewGraphRequirementFor(state));
  const local = localSourceTargetContextFor(editor, state, outputGraph);
  const version = editor.document.version;
  const rawSource = editor.document.getText();
  const selection = selectionSignatureFor(editor);
  const resolved = await sourceTargetAvailabilityWithGraphForState(editor, state, local, () =>
    editor.document.version === version &&
    editor.document.getText() === rawSource &&
    selectionSignatureFor(editor) === selection
  );
  return resolved ?? (local.requiresGraph
    ? { ...local.availability, revealInCanvas: false }
    : local.availability);
};

export const referencePickSourceOffsetForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): number | null => {
  const state = referencePickEditorStateFor(editor, languageAnalysisSession);
  return state ? state.normalizedSourceOffset : null;
};

export const referencePickSourceTargetResolutionForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): DslReferencePickTargetResolution => referencePickTargetStateFor(editor, languageAnalysisSession)?.resolution ?? { kind: "none" };

export const registerVscodeReferencePickFeature = ({
  languageAnalysisSessionFor,
  ensureCanvas,
  displayLanguageFor = vscodeDisplayLanguage,
  rustTransport,
  nativeProcess,
  typeScriptPick
}: {
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  ensureCanvas: (
    document: vscode.TextDocument
  ) => VscodeReferencePickCanvasEndpoint | null | Promise<VscodeReferencePickCanvasEndpoint | null>;
  displayLanguageFor?: () => string;
  rustTransport?: RustEvaluationTransport;
  nativeProcess?:()=>RustEvaluationProcess;
  typeScriptPick?:(editor:vscode.TextEditor)=>boolean;
}): vscode.Disposable & {
  isActiveFor: (document: vscode.TextDocument) => boolean;
  currentDraftDefinitionPickRequestFor: (document: vscode.TextDocument, panel: vscode.WebviewPanel) => number | undefined;
  currentDraftEscapeFor: (document: vscode.TextDocument) => (() => boolean) | null;
  captureDraftDefinitionIdle: () => (() => boolean) | null;
} => {
  // Temporary, read-only authority: the same genuinely started Pick, scope,
  // source and Canvas frame. Reopening any Pick retires the earlier receipt.
  const draftEscapeByDocument = new WeakMap<vscode.TextDocument, () => boolean>();
  let nextRequestId = 1;
  let active: ActiveReferencePick | null = null;
  let contextUpdate: Promise<void> = Promise.resolve();
  let contextRefreshRevision = 0;
  let contextUpdateScheduled = false;
  type SourceTargetContextUpdate = {
    availability: VscodeSourceTargetAvailability;
    key: string;
    isCurrent: () => boolean;
  };
  let pendingContextUpdate: SourceTargetContextUpdate | null = null;
  let inFlightContextUpdate: SourceTargetContextUpdate | null = null;
  let appliedContextKey: string | null = null;
  let lastUnsupportedContextSurface = false;
  let lastContextState: {
    editor: vscode.TextEditor;
    document: vscode.TextDocument;
    languageAnalysisSession: NuiLanguageAnalysisSession;
    documentVersion: number;
    rawSource: string;
    selectionSignature: string;
    sourceRevision: number;
    compiled: unknown;
    outputGraph: VscodeMultiDocumentDiagnosticSnapshot | null | undefined;
    canvasPublication: ReturnType<typeof canvasPublicationFor>;
    local: LocalSourceTargetContext;
  } | null = null;

  const setSourceTargetContexts = (
    availability: VscodeSourceTargetAvailability,
    isCurrent: () => boolean = () => true
  ): void => {
    const key = JSON.stringify([
      availability.referencePickSourceOffset !== null,
      availability.revealInCanvas,
      availability.revealInOutputPreview,
    ]);
    if (key === appliedContextKey && !pendingContextUpdate && !inFlightContextUpdate) return;
    pendingContextUpdate = { availability, key, isCurrent };
    scheduleContextUpdate();
  };

  const scheduleContextUpdate = (): void => {
    if (contextUpdateScheduled) return;
    contextUpdateScheduled = true;
    contextUpdate = contextUpdate.catch(() => undefined).then(async () => {
      while (pendingContextUpdate) {
        const next = pendingContextUpdate;
        pendingContextUpdate = null;
        if (!next.isCurrent() || next.key === appliedContextKey) continue;
        inFlightContextUpdate = next;
        const entries: readonly [string, boolean][] = [
          [VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY, next.availability.revealInCanvas],
          [VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY, next.availability.revealInOutputPreview],
          [VSCODE_REFERENCE_PICK_CONTEXT_KEY, next.availability.referencePickSourceOffset !== null]
        ];
        try {
          const results = await Promise.allSettled(entries.map(([contextKey, value]) =>
            vscode.commands.executeCommand("setContext", contextKey, value)
          ));
          appliedContextKey = results.every((result) => result.status === "fulfilled")
            ? next.key
            : null;
        } finally {
          inFlightContextUpdate = null;
        }
      }
    }).finally(() => {
      contextUpdateScheduled = false;
      if (pendingContextUpdate) scheduleContextUpdate();
    });
  };

  const refreshContext = (editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor): void => {
    if (!isSupportedSourceEditor(editor)) {
      if (!lastContextState && lastUnsupportedContextSurface) return;
      lastContextState = null;
      lastUnsupportedContextSurface = true;
      const refreshRevision = ++contextRefreshRevision;
      setSourceTargetContexts(unavailableSourceTargets(), () =>
        refreshRevision === contextRefreshRevision && vscode.window.activeTextEditor === editor
      );
      return;
    }
    let languageAnalysisSession: NuiLanguageAnalysisSession;
    let state: ReferencePickEditorState | null;
    try {
      languageAnalysisSession = languageAnalysisSessionFor(editor.document);
      state = referencePickEditorStateFor(editor, languageAnalysisSession);
    } catch {
      lastContextState = null;
      lastUnsupportedContextSurface = false;
      const refreshRevision = ++contextRefreshRevision;
      setSourceTargetContexts(unavailableSourceTargets(), () =>
        refreshRevision === contextRefreshRevision && vscode.window.activeTextEditor === editor
      );
      return;
    }
    if (!state) return;
    const expectedDocument = editor.document;
    const expectedVersion = expectedDocument.version;
    const expectedSource = state.rawSource;
    const expectedSelection = selectionSignatureFor(editor);
    const compiled = state.semantic?.compiled ?? null;
    const outputRequirement = outputPreviewGraphRequirementFor(state);
    const outputGraph = outputPreviewGraphForRequirement(expectedDocument, outputRequirement);
    const canvasPublication = canvasPublicationFor(expectedDocument);
    const previous = lastContextState;
    if (previous &&
      previous.editor === editor &&
      previous.document === expectedDocument &&
      previous.languageAnalysisSession === languageAnalysisSession &&
      previous.documentVersion === expectedVersion &&
      previous.rawSource === expectedSource &&
      previous.selectionSignature === expectedSelection &&
      previous.sourceRevision === state.source.sourceRevision &&
      previous.compiled === compiled &&
      previous.outputGraph === outputGraph &&
      previous.canvasPublication === canvasPublication) return;

    lastUnsupportedContextSurface = false;
    const local = localSourceTargetContextFor(editor, state, outputGraph, canvasPublication);
    const refreshRevision = ++contextRefreshRevision;
    const contextIsCurrent = (): boolean =>
      refreshRevision === contextRefreshRevision &&
      vscode.window.activeTextEditor === editor &&
      editor.document === expectedDocument &&
      editor.document.version === expectedVersion &&
      editor.document.getText() === expectedSource &&
      selectionSignatureFor(editor) === expectedSelection &&
      canvasPublicationFor(expectedDocument) === canvasPublication &&
      (outputRequirement !== "graph" || outputPreviewGraphSnapshotFor(expectedDocument) === outputGraph);
    lastContextState = {
      editor,
      document: expectedDocument,
      languageAnalysisSession,
      documentVersion: expectedVersion,
      rawSource: expectedSource,
      selectionSignature: expectedSelection,
      sourceRevision: state.source.sourceRevision,
      compiled,
      outputGraph,
      canvasPublication,
      local
    };
    const host = activeVscodeMultiDocumentHost();
    const initialAvailability = local.requiresGraph
      ? { ...local.availability, revealInCanvas: false }
      : local.availability;
    setSourceTargetContexts(initialAvailability, contextIsCurrent);
    if (!host || !local.requiresGraph) return;
    void sourceTargetAvailabilityWithGraphForState(editor, state, local, contextIsCurrent).then((availability) => {
      if (availability && contextIsCurrent()) setSourceTargetContexts(availability, contextIsCurrent);
    }).catch(() => {
      if (contextIsCurrent()) setSourceTargetContexts(initialAvailability, contextIsCurrent);
    });
  };

  const clearActive = (disposeBridge: boolean): void => {
    const current = active;
    if (!current) return;
    active = null;
    current.webviewDisposable.dispose();
    current.panelDisposable.dispose();
    if (disposeBridge) current.bridge?.dispose();
  };

  const cancelActive = (): void => {
    const current = active;
    if (!current) return;
    current.bridge?.cancel();
    clearActive(false);
  };

  const tryStartActive = async (): Promise<void> => {
    const current = active;
    if (!current || current.bridge || current.starting || !current.endpoint.isAuthoritativeReady()) return;
    if (
      current.editor.document.version !== current.documentVersion ||
      !sameDocument(current.editor.document, current.endpoint.document)
    ) {
      clearActive(false);
      return;
    }
    current.starting = true;
    const capturedSource = current.editor.document.getText();
    const host = activeVscodeMultiDocumentHost();
    const exactGraphSemantic = host ? await graphSemanticSnapshotFor(current.editor.document, current.normalizedSourceOffset) : null;
    const expected = current.expectedTargetProof;
    if (active !== current || current.editor.document.version !== current.documentVersion ||
      current.editor.document.getText() !== capturedSource || !current.endpoint.isAuthoritativeReady()) {
      current.starting = false;
      return;
    }
    const currentSession = languageAnalysisSessionFor(current.editor.document);
    if (currentSession.getSource() !== capturedSource) currentSession.replaceSource(capturedSource);
    const source = {
      normalizedSource: normalizedSourceFor(capturedSource),
      sourceRevision: currentSession.getSourceRevision()
    };
    const localSemantic = exactGraphSemantic ? null : currentCompiledSemanticSnapshotFor(currentSession, source);
    const emptyTarget = expected && expected.multiplicity === "single" && expected.oldText === "";
    const recoveryKind = emptyTarget && expected &&
      (exactGraphSemantic ?? localSemantic)?.compiled.statements[expected.sourceAnchor.statementIndex]?.kind;
    const recoverExtract = recoveryKind === "extract" && expected?.range.from === expected?.range.to;
    const recoverTerminal = !exactGraphSemantic && emptyTarget && expected?.role === "geometry" &&
      expected.expectedGeometryInterface === "path";
    const recoveryGraph = recoverExtract || recoverTerminal
      ? await host?.privateRecoveryReferencePickGraphFor?.(current.editor.document, current.normalizedSourceOffset) : null;
    const graphSemantic = recoveryGraph?.semantic ?? exactGraphSemantic ?? null;
    current.starting = false;
    if (active !== current || current.editor.document.version !== current.documentVersion ||
      current.editor.document.getText() !== capturedSource || !current.endpoint.isAuthoritativeReady()) return;
    current.graphSemantic = graphSemantic ?? undefined;
    current.recoveryGraph = recoveryGraph ?? undefined;
    const semantic = graphSemantic ?? localSemantic;
    if (graphSemantic) source.sourceRevision = graphSemantic.sourceRevision;
    const freshTarget = semantic?.compiled
      ? queryDslReferencePickTarget({
          source,
          position: current.normalizedSourceOffset,
          semantic
        })
      : null;
    if (!freshTarget) {
      clearActive(false);
      refreshContext(current.editor);
      return;
    }

    // The ordinary incomplete-Extract Canvas proves only what may be
    // drawn. A zero-width right-boundary edit still requires the existing
    // private completed graph and its exact dependency/candidate receipt.
    if (recoverExtract && !recoveryGraph && semantic?.compiled &&
        isEmptyExtractRightBoundary(semantic.compiled, freshTarget)) {
      clearActive(false);
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.candidateUnavailable"));
      return;
    }

    const published = graphSemantic && freshTarget && current.expectedTargetProof
      ? canvasPublicationFor(current.editor.document) : null;
    const publishedRuntime = published?.status === "current" ? published.canvasRuntime : null;
    // Keep the exact semantic target; only the authored, unresolved draft is
    // omitted. A real candidate chosen before native Undo remains a valid seed.
    const partialRepair = Boolean(graphSemantic && freshTarget && published?.status === "current" && published.graph.valid &&
      publishedRuntime?.partialEvaluation && !publishedRuntime.evaluationOnly && !publishedRuntime.staleForCurrent &&
      publishedRuntime.rootDocumentId === graphSemantic.rootDocumentId &&
      publishedRuntime.graphRevision === graphSemantic.graphRevision &&
      publishedRuntime.rootSourceRevision === graphSemantic.sourceRevision &&
      published.documentVersion === graphSemantic.documentVersion && published.hostDocumentUri === graphSemantic.rootDocumentId &&
      published.graph.rootDocumentId === graphSemantic.rootDocumentId && published.graph.revision === graphSemantic.graphRevision &&
      published.graph.rootSource.sourceRevision === graphSemantic.sourceRevision &&
      published.graph.rootSource.normalizedSource === graphSemantic.sourceText &&
      isProvenVscodeMissingSegmentPickTarget(graphSemantic.compiled, freshTarget));
    const graphDraftPick = Boolean(graphSemantic?.compiled.unassignedReferenceDraft &&
      graphSemantic.compiled.graphUnassignedReferenceTargets && freshTarget && expected);
    // A completed Module parameter has the same exact source role and
    // graph/native prewrite requirements for local and saved definitions.
    const exportOperandTarget=!!(semantic?.compiled&&freshTarget&&semantic.compiled.statements[freshTarget.sourceAnchor.statementIndex]?.kind==="moduleExportBlock");
    const completedModuleExportPick=!!(semantic?.compiled&&freshTarget&&completedModuleExportPickSource(semantic.compiled,freshTarget));
    if(exportOperandTarget&&(!completedModuleExportPick||!graphSemantic||!expected||!host||!rustTransport)){clearActive(false);return;}
    const moduleScalarTarget=!!(semantic?.compiled&&freshTarget&&moduleScalarArgumentPickTarget(semantic.compiled,freshTarget));
    const completedModuleScalarArgumentPick=!!(semantic?.compiled&&freshTarget&&completedModuleScalarArgumentPickSource(semantic.compiled,freshTarget));
    if(moduleScalarTarget&&(!completedModuleScalarArgumentPick||!graphSemantic||!expected||!host||!rustTransport)){clearActive(false);return;}
    const completedModuleArgumentPick=!!(semantic?.compiled&&freshTarget&&completedModuleArgumentSourceAt(semantic.compiled,freshTarget));
    if(completedModuleArgumentPick&&(!graphSemantic||!expected||!host||!rustTransport)){clearActive(false);return;}
    const completedStageTarget=!!(semantic?.compiled&&freshTarget&&completedStagePointSlotForTarget(semantic.compiled,freshTarget));
    if(completedStageTarget&&(!graphSemantic||!expected||!host||!rustTransport)){clearActive(false);return;}
    const completedStagePick=completedStageTarget;
    const occupiedConstructionSource=semantic?.compiled&&freshTarget&&occupiedConstructionPickSource(semantic.compiled,freshTarget);
    const occupiedConstructionPick=!partialRepair&&!!(semantic?.compiled&&freshTarget&&isOccupiedConstructionGraphPick(semantic.compiled,freshTarget));
    // File/Example static slots must never fall back to an unverified write
    // when their current graph disappears. Unmigrated Module admission
    // remains separate until its runtime occurrence proof is available.
    if(!partialRepair&&(occupiedConstructionPick||occupiedConstructionSource&&occupiedConstructionSource.scope.kind!=="module")&&
      (!occupiedConstructionPick||!graphSemantic||!expected||!host||!rustTransport)){
      clearActive(false);
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.candidateUnavailable"));
      return;
    }
    const measurementPick = !!(graphSemantic && freshTarget && expected &&
      (wholeMeasurementCheckedSourceAtTarget(graphSemantic.compiled,freshTarget)||parameterMeasurementCheckedSourceAtTarget(graphSemantic.compiled,freshTarget)));
    const measurementDraftPick = !!(graphSemantic && freshTarget && expected &&
      (wholeMeasurementDraftSourceAtTarget(graphSemantic.compiled,freshTarget)||parameterMeasurementTupleDraftAtTarget(graphSemantic.compiled,freshTarget)||parameterMeasurementDraftSourceAtTarget(graphSemantic.compiled,freshTarget)));
    if ((partialRepair || graphDraftPick || completedModuleScalarArgumentPick || completedModuleExportPick || completedModuleArgumentPick || measurementPick || completedStagePick || occupiedConstructionPick) && !current.endpoint.verifyPreparedGraph) {
      clearActive(false);
      return;
    }

    // A single dispatch owns the source transaction. The canonical draft
    // supersedes occupied projections; partial repair is not an occupied edit.
    const sewingPick=!!(graphSemantic && freshTarget?.sewing?.geometry);
    const editVerification=sewingPick?"sewing":recoveryGraph?"private-recovery":graphDraftPick?"draft":completedModuleScalarArgumentPick?"module-scalar":completedModuleExportPick?"module-export":measurementPick?"measurement":
      completedModuleArgumentPick?"module-argument":occupiedConstructionPick?"construction":
      partialRepair?"repair":completedStagePick?"stage":undefined;
    // Real target-bound confirmations cannot fall through to the legacy
    // pinned Canvas editor path when no exact native transition exists.
    if(nativeProcess?.() instanceof RustEvaluationProcess&&!editVerification){
      clearActive(false);
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.unprovedTarget"));
      return;
    }
    const validateGraphEdit=editVerification&&host?async(plan:{range:{from:number;to:number};replacement:string})=>{
      const structured=(prepared:PreparedRustEvaluation)=>evaluateStructuredPick(prepared,rustTransport!);
      const direct=(prepared:PreparedRustEvaluation)=>evaluatePreparedRust(prepared,rustTransport!);
      const process=nativeProcess?.();
      const document=current.editor.document;
      const nativeFences:Array<()=>boolean>=[];
      const recordNativeFence=process instanceof RustEvaluationProcess?(fence:()=>boolean)=>{nativeFences.push(fence);}:undefined;
      if(!rustTransport)return false;
      const sourceOnly=process instanceof RustEvaluationProcess;
      const valid=await (editVerification==="sewing"?host.verifyCompletedReferencePickAuthoringEdit(document,plan,"sewing",recordNativeFence):sourceOnly?current.authoringOpeningFence?.()&&(
        editVerification==="private-recovery"?recoveryGraph!.verifyCompletion(plan.replacement,direct,process,recordNativeFence):
        editVerification==="repair"?host.verifyPartialRepairPickCompletion(document,plan,structured,process,recordNativeFence):
        editVerification==="draft"?host.verifyDraftReferencePickAuthoringEdit(document,plan,recordNativeFence):
        host.verifyCompletedReferencePickAuthoringEdit(document,plan,editVerification,recordNativeFence)):editVerification==="private-recovery"?recoveryGraph!.verifyCompletion(plan.replacement,direct,process,recordNativeFence):
        editVerification==="draft"?host.verifyUnassignedReferencePickCompletion(document,plan,
          graphSemantic&&freshTarget&&isConstructionDraftGraphPick(graphSemantic.compiled,freshTarget)?structured:direct,process,recordNativeFence):
        editVerification==="module-scalar"?host.verifyCompletedModuleScalarArgumentPickCompletion(document,plan,process,recordNativeFence):
        editVerification==="module-export"?host.verifyCompletedModuleExportPickCompletion(document,plan,process,recordNativeFence):
        editVerification==="measurement"?host.verifyWholeMeasurementReferencePickCompletion(document,plan,direct,process,recordNativeFence):
        editVerification==="module-argument"?host.verifyOccupiedModuleArgumentPickCompletion(document,plan,structured,process,recordNativeFence):
        editVerification==="construction"?host.verifyOccupiedConstructionReferencePickCompletion(document,plan,structured,process,recordNativeFence):
        editVerification==="repair"?host.verifyPartialRepairPickCompletion(document,plan,structured,process,recordNativeFence):
        host.verifyCompletedStagePointReferencePickCompletion(document,plan,structured,process,recordNativeFence));
      const isCurrent=()=>active===current&&document.version===current.documentVersion&&document.getText()===capturedSource&&current.endpoint.isAuthoritativeReady()&&
        (!(process instanceof RustEvaluationProcess)||nativeFences.length>0&&nativeProcess?.()===process&&nativeFences.every(fence=>fence())&&(!sourceOnly||!!current.authoringOpeningFence?.()));
      if(!valid||!isCurrent())return false;
      return process instanceof RustEvaluationProcess?{isCurrent}:true;
    }:undefined;
    const bridge = createVscodeReferencePickSourceBridge({
      editor: current.editor,
      languageAnalysisSession: languageAnalysisSessionFor(current.editor.document),
      requestId: current.requestId,
      verifiedRetainedReferencesForStart:()=>current.graphPickResult?.retainedImmutableReferences,
      verifiedOrderedOccurrencesForStart:()=>current.graphPickResult?.orderedOccurrences,
      normalizedSourceOffset: current.normalizedSourceOffset,
      ...(!partialRepair && current.initialDraftReferences !== undefined
        ? { initialDraftReferences: current.initialDraftReferences }
        : {}),
      ...(current.initialNumericPropertyDraft
        ? { initialNumericPropertyDraft: current.initialNumericPropertyDraft }
        : {}),
      expectedTargetProof: current.expectedTargetProof,
      ...((sewingPick || partialRepair || completedModuleScalarArgumentPick || completedModuleExportPick || completedModuleArgumentPick || measurementPick || completedStagePick || occupiedConstructionPick || measurementDraftPick ||
        !!(graphSemantic&&freshTarget&&pureConstructionDraftSourceAt(graphSemantic.compiled,freshTarget))) ? { preserveUnchangedSource: true as const } : {}),
      ...(validateGraphEdit?{validateGraphDraftEdit:validateGraphEdit}:{}),
      ...(recoveryGraph?.kind === "terminal-prefix" && recoveryGraph.evidence ? { terminalGraphRoot: recoveryGraph.evidence } : {}),
      ...(recoveryGraph?.kind==="temporary-extract"&&recoveryGraph.temporaryExtractGraphEvidence?{temporaryExtractRecovery:{
        candidate:recoveryGraph.candidate,evidence:recoveryGraph.temporaryExtractGraphEvidence}}:{}),
      ...(graphSemantic ? {
        semanticSnapshot: graphSemantic,
        validateSemanticSnapshot: async () => {
          if (recoveryGraph) return await recoveryGraph.verify() && active === current &&
            current.editor.document.getText() === capturedSource && current.endpoint.isAuthoritativeReady();
          const latest = await graphSemanticSnapshotFor(current.editor.document, current.normalizedSourceOffset);
          if (active !== current || !latest || latest.compiled !== graphSemantic.compiled ||
              latest.sourceDocumentUri !== graphSemantic.sourceDocumentUri || latest.rootDocumentId !== graphSemantic.rootDocumentId ||
              latest.graphRevision !== graphSemantic.graphRevision || latest.documentVersion !== current.documentVersion) return false;
          const verifyShadowedModuleLine = freshTarget && shadowedModuleLinePickScope(graphSemantic.compiled, freshTarget) &&
            current.graphPickResult?.candidateReferences.some(candidate => candidate.base.startsWith("module::"));
          if (!sewingPick && !partialRepair && !graphDraftPick && !verifyShadowedModuleLine && !completedModuleScalarArgumentPick && !completedModuleExportPick && !completedModuleArgumentPick && !measurementPick && !completedStagePick && !occupiedConstructionPick) return true;
          const verified = await current.endpoint.verifyPreparedGraph?.(graphSemantic);
          return active === current && current.editor.document.version === current.documentVersion &&
            current.editor.document.getText() === capturedSource && Boolean(verified?.());
        }
      } : {}),
      postMessage: (message) => {
        if (message.type !== "referencePickStartRequest" || !graphSemantic) return current.endpoint.panel.webview.postMessage(message);
        if (recoveryGraph) {
          current.requiresPublishedCandidateGraph = true;
          void (async () => {
            if (!rustTransport || !(await recoveryGraph.verify()) || active !== current) throw new Error("Private recovery Pick is stale");
            const process=nativeProcess?.();
            const nativeOpening=process instanceof RustEvaluationProcess?await recoveryGraph.acquireNativeOpening(process):undefined;
            if(process instanceof RustEvaluationProcess&&!nativeOpening)throw new Error("Unproved private recovery native opening");
            if(nativeOpening)current.authoringOpeningFence=nativeOpening.live;
            const evaluation=nativeOpening?.evaluation??await evaluatePreparedRust(recoveryGraph.runtime.preparedRustEvaluation,rustTransport);
            if (!(await recoveryGraph.verify()) || active !== current || !current.endpoint.isAuthoritativeReady() || nativeOpening&&!nativeOpening.live()) {
              throw new Error("Private recovery Pick changed during evaluation");
            }
            const graphSnapshot = projectReferencePickGraphSnapshot({
              request: message, semantic: graphSemantic, evaluation, terminal: recoveryGraph,
              ...(nativeOpening?{authoringSourceOnly:true as const}:{})
            });
            if (!graphSnapshot || !graphSnapshot.result.candidateReferences.length ||
                active !== current || !current.endpoint.isAuthoritativeReady()) throw new Error("Private recovery Pick projection unavailable");
            current.graphPickResult = graphSnapshot.result;
            await current.endpoint.panel.webview.postMessage({ ...message, graphSnapshot });
          })().catch(() => {
            if (active !== current) return;
            cancelActive();
            void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.candidateUnavailable"));
          });
          return;
        }
        const runtimeContext = graphSemantic.compiled.moduleRuntimeContext;
        if (!runtimeContext) return current.endpoint.panel.webview.postMessage(message);
        const draft = graphSemantic.compiled.unassignedReferenceDraft;
        const execution = draft?.rootStagePhase && message.targetProof
          ? referencePickDraftExecutionFor(graphSemantic.compiled, message.targetProof) : undefined;
        const pickCompiled = draft && execution && execution !== draft.compiled
          ? { ...graphSemantic.compiled, unassignedReferenceDraft: { ...draft, compiled: execution } }
          : graphSemantic.compiled;
        const runtime = projectVscodeMultiDocumentCanvasRuntime({
          graph: runtimeContext.graph, compiled: exactGraphSemantic?.sewingSource ?? pickCompiled, graphRevision: graphSemantic.graphRevision
        });
        // Local Canvas compiles its own drawable IDs. For a migrated
        // completed construction, the Host must still own the exact native
        // candidate census; use a private local frame rather than trusting a
        // locally reported allowed list.
        if (!runtime && !sewingPick && !completedModuleScalarArgumentPick && !completedModuleExportPick && !completedModuleArgumentPick && !measurementPick && !completedStagePick &&
            !occupiedConstructionPick) return current.endpoint.panel.webview.postMessage(message);
        current.requiresPublishedCandidateGraph = true;
        void (async () => {
          // Ordinary root graphs intentionally have no separate Canvas runtime
          // materialization. A completed typed mutation still needs one exact
          // native request frame, not a synthetic imported-module runtime.
          const localCompletedPrepared=(sewingPick||completedStagePick||occupiedConstructionPick||completedModuleScalarArgumentPick||completedModuleExportPick||completedModuleArgumentPick||measurementPick)&&!runtime&&isLastGoodDslDocument(pickCompiled)
            ? prepareRustEvaluation(pickCompiled.document.elements,buildEvaluationOptions({compiledDocument:pickCompiled,evaluationLimitIndex:undefined,purpose:"canvas-authoring"}))
            : undefined;
          const prepared=runtime?.preparedRustEvaluation??localCompletedPrepared;
          if (!prepared?.rustEligible || !rustTransport) throw new Error("Graph runtime transport unavailable");
          const reusable = !!runtime&&isReferencePickGraphRuntimeReusable(runtime, runtimeContext.graph.dependencyFingerprints.size);
          const verify = sewingPick || reusable || partialRepair || graphDraftPick || completedModuleScalarArgumentPick || completedModuleExportPick || completedModuleArgumentPick || measurementPick || completedStagePick || occupiedConstructionPick ? current.endpoint.verifyPreparedGraph : undefined;
          if (verify) {
            const currentGraph = await verify(graphSemantic);
            if (active !== current) return;
            if (!currentGraph?.()) throw new Error("Saved graph changed before Pick evaluation");
          }
          const reuse = reusable ? current.endpoint.evaluatePreparedGraph : undefined;
          const process=nativeProcess?.();
          const openingExecution=execution??draft?.compiled??graphSemantic.compiled;
          const openingCurrent=()=>active===current&&current.editor.document.getText()===capturedSource&&current.endpoint.isAuthoritativeReady();
          const nativeOpening=process instanceof RustEvaluationProcess&&host&&isLastGoodDslDocument(openingExecution)?
            partialRepair&&freshTarget?await host.acquireNativePartialRepairOpening(openingExecution,freshTarget,process,openingCurrent):
            await host.acquireNativePickOpening(graphSemantic.compiled,openingExecution,prepared,process,openingCurrent,freshTarget??undefined):undefined;
          if(process instanceof RustEvaluationProcess&&!nativeOpening)throw new Error("Unproved native candidate opening");
          if(nativeOpening)current.authoringOpeningFence=nativeOpening.live;
          const evaluation = nativeOpening?.evaluation??await (reuse?.(graphSemantic, prepared) ?? (occupiedConstructionPick||completedModuleScalarArgumentPick||completedModuleExportPick||completedModuleArgumentPick||completedStagePick
            ? evaluateStructuredPick(prepared,rustTransport) : evaluatePreparedRust(prepared, rustTransport)));
          const latest = await graphSemanticSnapshotFor(current.editor.document, current.normalizedSourceOffset);
          if (active !== current) return;
          if (!latest || latest.compiled !== graphSemantic.compiled || latest.sourceDocumentUri !== graphSemantic.sourceDocumentUri ||
            latest.rootDocumentId !== graphSemantic.rootDocumentId || latest.graphRevision !== graphSemantic.graphRevision ||
            latest.documentVersion !== current.documentVersion || current.editor.document.getText() !== capturedSource) {
            throw new Error("Graph Pick authority changed during preparation");
          }
          const graphStillCurrent = verify ? await verify(graphSemantic) : undefined;
          if (active !== current) return;
          if (verify && (!graphStillCurrent?.() || current.editor.document.getText() !== capturedSource)) {
            throw new Error("Saved graph changed during Pick evaluation");
          }
          const stagePublicationProof=nativeOpening?nativeOpening.stagePublicationProof:completedStagePick&&freshTarget&&host&&isLastGoodDslDocument(graphSemantic.compiled)
            ? await host.prepareStageReferencePublicationProof(graphSemantic.compiled,freshTarget,prepared,evaluation,
                witness=>evaluateStructuredPick(witness,rustTransport),
                ()=>active===current&&current.editor.document.getText()===capturedSource&&(!verify||!!graphStillCurrent?.())) : undefined;
          if(completedStagePick&&!nativeOpening&&!stagePublicationProof)throw new Error("Unproved stage numeric publication");
          const immutableValuePublicationProof=nativeOpening?nativeOpening.immutableValuePublicationProof:(occupiedConstructionPick||graphDraftPick)&&freshTarget&&host&&
            (occupiedConstructionPickSource(graphSemantic.compiled,freshTarget)?.slotKind==="pure"||
              occupiedImmutableGeometryReferenceSource(graphSemantic.compiled,freshTarget))
            ? await host.prepareImmutableReferencePublicationProof(graphSemantic.compiled,freshTarget,prepared,evaluation,
                witness=>evaluateStructuredPick(witness,rustTransport),
                ()=>active===current&&current.editor.document.getText()===capturedSource&&(!verify||!!graphStillCurrent?.())) : undefined;
          if((stagePublicationProof?.usedWitness||immutableValuePublicationProof?.usedWitness)&&verify){
            const verified=await verify(graphSemantic);
            if(!verified?.()||active!==current||current.editor.document.getText()!==capturedSource)throw new Error("Stale numeric publication witness");
          }
          if(nativeOpening&&!nativeOpening.live())throw new Error("Stale native candidate frame");
          const graphSnapshot = projectReferencePickGraphSnapshot({ request: message, semantic: graphSemantic, evaluation,
            ...(nativeOpening?{authoringSourceOnly:true as const}:{}),
            ...(stagePublicationProof?{stagePublicationProof}:{}),
            ...(immutableValuePublicationProof!==undefined?{immutableValuePublicationProof}:{}),
            ...(localCompletedPrepared?{localCompletedFrame:true as const}:{}),
            ...(runtime && execution && draft?.rootStagePhase?.headerCandidate === execution ? { phaseRuntime: runtime } : {}) });
          if (!graphSnapshot) throw new Error("Graph Pick projection unavailable");
          current.graphPickResult = graphSnapshot.result;
          await current.endpoint.panel.webview.postMessage({ ...message, graphSnapshot });
        })().catch(() => {
          if (active !== current) return;
          cancelActive();
          void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.candidateUnavailable"));
        });
      }
    });
    current.bridge = bridge;
    if (!bridge.start()) {
      clearActive(true);
      void vscode.window.showErrorMessage(referencePickStartRejectedMessageFor(displayLanguageFor()));
      refreshContext(current.editor);
    }
  };

  const picksNamedDraftTransformPart = (current: ActiveReferencePick): boolean => {
    const proof = current.graphPickResult?.targetProof;
    const targets = current.graphSemantic?.compiled.graphUnassignedReferenceTargets;
    const markers = proof && targets?.size === 1 ? targets.get(proof.sourceAnchor.statementIndex) : undefined;
    const marker = markers?.length === 1 ? markers[0] : undefined;
    return !!(marker && proof?.oldText === "<?>" && marker.label === "parts" &&
      marker.structuredSlot?.field === "source" && marker.structuredSlot.name &&
      marker.range.from === proof.range.from && marker.range.to === proof.range.to);
  };

  const attachActive = (current: ActiveReferencePick): void => {
    draftEscapeByDocument.delete(current.editor.document);
    active = current;
    current.webviewDisposable = current.endpoint.panel.webview.onDidReceiveMessage((message: unknown) => {
      if (active !== current || typeof message !== "object" || message === null || !("type" in message)) return;
      const typed = message as { type: string };
      if (typed.type === "webviewAuthoritativeDocumentReady") {
        void tryStartActive().catch(() => { if (active === current) cancelActive(); });
        return;
      }
      if (typed.type === "referencePickResult") {
        const result = message as VscodeReferencePickResult;
        if (result.requestId !== current.requestId || result.documentVersion !== current.documentVersion ||
          result.documentUri !== current.editor.document.uri.toString()) return;
        if (result.status === "confirmed") {
          // Claim synchronously, before waiting or validating. A repeat must
          // not retire the first confirmation while its native edit is pending.
          if (current.confirmClaimed) return;
          current.confirmClaimed = true;
        }
        // The overlay can confirm before the earlier start's async graph proof
        // completes. Keep the named-part Escape receipt's existing ordering;
        // ordinary cancellation and staleness can still invalidate this wait.
        const waitingForStart = result.status === "confirmed" ||
          (result.status === "canceled" && result.dismissedByEscape === true && picksNamedDraftTransformPart(current))
          ? current.startHandling : undefined;
        const handling = waitingForStart
          ? waitingForStart.then(async () => { if (active === current) await handleReferencePickResult(result); })
          : handleReferencePickResult(result);
        if (result.status === "started" && !current.startHandling) current.startHandling = handling;
        void handling.catch(() => {
          if (active !== current) return;
          cancelActive();
          void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())(
            result.status==="confirmed"?"referencePick.confirmRuntimeUnproved":"referencePick.candidateUnavailable"));
        });
      }
    });
    current.panelDisposable = current.endpoint.panel.onDidDispose(() => {
      if (active === current) {
        clearActive(true);
      }
    });
    void tryStartActive().catch(() => { if (active === current) cancelActive(); });
  };

  const handleReferencePickResult = async (result: VscodeReferencePickResult): Promise<void> => {
    const current = active;
    const bridge = current?.bridge;
    if (!current || !bridge) return;
    // The bridge is waiting while graph projection runs. A reply can only
    // describe candidates from the Host result after that result is ready.
    if (current.requiresPublishedCandidateGraph && !current.graphPickResult && result.status !== "canceled") return;
    if (current.recoveryGraph && result.status !== "canceled") {
      if (!current.recoveryGraph.isCurrent() || !current.endpoint.isAuthoritativeReady()) {
        cancelActive();
        if(result.status==="confirmed")void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.confirmGraphChanged"));
        return;
      }
    } else if (current.graphSemantic && result.status !== "canceled") {
      const latest = await graphSemanticSnapshotFor(current.editor.document, current.normalizedSourceOffset);
      if (active !== current) return;
      if (!latest || latest.compiled !== current.graphSemantic.compiled || latest.sourceDocumentUri !== current.graphSemantic.sourceDocumentUri ||
        latest.rootDocumentId !== current.graphSemantic.rootDocumentId || latest.graphRevision !== current.graphSemantic.graphRevision ||
        latest.documentVersion !== current.documentVersion) {
        cancelActive();
        void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())(result.status==="confirmed"?"referencePick.confirmGraphChanged":"referencePick.candidateUnavailable"));
        return;
      }
    }
    if (current.graphPickResult && (result.status === "started"
      ? JSON.stringify(result) !== JSON.stringify(current.graphPickResult)
      : result.status !== "canceled" && result.status !== "stale" && result.status !== "rejected" &&
        JSON.stringify(result.snapshot) !== JSON.stringify(current.graphPickResult.snapshot))) {
      cancelActive();
      if(result.status==="confirmed")void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.confirmCandidateInvalid"));
      return;
    }
    const outcome = await bridge.handleResult(result);
    if (active !== current) return;
    if (outcome === "started") {
      const semantic = current.graphSemantic;
      if (semantic && current.graphPickResult) {
        current.startedDraftCanvasFence = current.endpoint.captureDraftCanvasFence?.(semantic) ?? undefined;
      }
      revealExistingCanvas(current.endpoint.panel, false);
      return;
    }
    if (outcome === "ignored" || outcome === "active") return;
    if (outcome === "applied") {
      // The successful edit already belongs to native Source history.
      // Completing Pick must not leave a session for Undo or Redo to replay.
      clearActive(false);
      refreshContext(vscode.window.activeTextEditor);
      return;
    }
    if (outcome === "canceled") {
      const fence = current.startedDraftCanvasFence;
      if (result.status === "canceled" && result.dismissedByEscape === true && picksNamedDraftTransformPart(current) && fence?.()) {
        const document = current.editor.document;
        const receipt = () => draftEscapeByDocument.get(document) === receipt && fence();
        draftEscapeByDocument.set(document, receipt);
      }
      clearActive(false);
      try {
        await vscode.window.showTextDocument(current.editor.document, {
          viewColumn: current.editor.viewColumn,
          preserveFocus: false,
          preview: false,
          selection: current.sourceSelection
        });
      } catch {
        // Pick cancellation is already complete. Focus restoration is best effort.
      }
      refreshContext(vscode.window.activeTextEditor);
      return;
    }
    const reason=bridge.refusal?.();
    clearActive(false);
    const unchangedGraphSource = current.graphSemantic && current.editor.document.version === current.documentVersion &&
      normalizedSourceFor(current.editor.document.getText()) === current.graphSemantic.sourceText;
    void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())(
      reason?confirmationRefusalMessage[reason]:outcome==="rejected"||unchangedGraphSource?"referencePick.candidateUnavailable":"referencePick.sourceChanged"
    ));
    refreshContext(vscode.window.activeTextEditor);
  };

  const command = vscode.commands.registerCommand(VSCODE_REFERENCE_PICK_COMMAND_ID, async () => {
    const editor = vscode.window.activeTextEditor;
    if(editor&&typeScriptPick?.(editor))return;
    if (!isSupportedSourceEditor(editor)) return;
    const languageAnalysisSession = languageAnalysisSessionFor(editor.document);
    const captured = referencePickTargetStateFor(editor, languageAnalysisSession);
    if (!captured) {
      refreshContext(editor);
      return;
    }

    const document = editor.document;
    const documentVersion = document.version;
    const capturedSource = captured.rawSource;
    const capturedSelection = selectionSignatureFor(editor);
    const graphSemantic = await graphSemanticSnapshotFor(document, captured.normalizedSourceOffset);
    if (document.version !== documentVersion || document.getText() !== capturedSource ||
      selectionSignatureFor(editor) !== capturedSelection || vscode.window.activeTextEditor !== editor) return;
    if (graphSemantic) {
      captured.source = { normalizedSource: graphSemantic.sourceText, sourceRevision: graphSemantic.sourceRevision };
      captured.resolution = queryDslReferencePickTargetResolution({ source: captured.source, position: captured.normalizedSourceOffset, semantic: graphSemantic });
    }
    const displayLanguage = displayLanguageFor();
    let selectedTarget: DslReferencePickTarget | null = captured.resolution.kind === "target"
      ? captured.resolution.target
      : null;
    if (captured.resolution.kind === "ambiguous") {
      const selected = await nativeShowQuickPick(
        referencePickQuickPickItemsFor(
          captured.source.normalizedSource,
          captured.resolution.targets,
          displayLanguage
        ),
        {
          placeHolder: referencePickTranslatorFor(displayLanguage)("referencePick.targetPickerPlaceholder"),
          matchOnDescription: true,
          matchOnDetail: true
        }
      );
      // Dismissing target choice cancels this request without touching Canvas.
      if (
        vscode.window.activeTextEditor !== editor ||
        document.version !== documentVersion ||
        document.getText() !== capturedSource ||
        selectionSignatureFor(editor) !== capturedSelection
      ) return;
      if (!selected) return;
      selectedTarget = selected.target;
    }
    // A neutral caret is not a failed editing operation. A current authored
    // field whose target cannot be proved is different: explain refusal
    // without opening Canvas, changing an existing session, or editing Source.
    if (!selectedTarget) {
      if(captured.resolution.kind==="none"&&captured.resolution.reason==="unproved-field")
        void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguage)("referencePick.unprovedTarget"));
      return;
    }
    if (selectedTarget.sewing) {
      const host = activeVscodeMultiDocumentHost();
      if (!host || !graphSemantic) {
        void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguage)("referencePick.unprovedTarget"));
        return;
      }
      cancelActive();
      const epoch = nextRequestId++;
      const current = () => nextRequestId === epoch + 1 && graphSemantic.isCurrentGraph?.() === true &&
        activeVscodeMultiDocumentHost() === host &&
        vscode.window.activeTextEditor === editor && document.version === documentVersion &&
        document.getText() === capturedSource && selectionSignatureFor(editor) === capturedSelection;
      const result = await pickSewingValue(editor, selectedTarget, graphSemantic, host, current, displayLanguage);
      if (result !== "canvas" || !current()) return;
    }
    const targetProof = referencePickTargetProofFor(captured.source.normalizedSource, selectedTarget);
    if (!targetProof) {
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguage)("referencePick.unprovedTarget"));
      return;
    }
    const capturedCompile = (graphSemantic ?? captured.semantic)?.compiled;
    // An exact pure-value Source owner is not yet proof of its native
    // edit route. Do not fall back to an ordinary drawable or Browse
    // operation when that owner has no immutable publication receipt.
    if(capturedCompile&&selectedTarget&&pureConstructionPickTargetRequiresReceipt(capturedCompile,selectedTarget)&&
      !isOccupiedConstructionGraphPick(capturedCompile,selectedTarget)&&!isConstructionDraftGraphPick(capturedCompile,selectedTarget)){
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguage)("referencePick.candidateUnavailable"));
      return;
    }
    const authoredRoles = (capturedCompile?.moduleSemanticAnalysis ?? capturedCompile?.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
    const stageHeader = capturedCompile && selectedTarget &&
      rootStageSlotForPick(capturedCompile, selectedTarget)?.phase === "stageHeader";
    const collectionSeed = capturedCompile && selectedTarget && (occupiedStructuredPickCollectionSeed(capturedCompile,selectedTarget)||completedModuleArgumentCollectionSeed(capturedCompile,selectedTarget));
    const seedReferences = !targetProof || selectedTarget?.sewing || selectedTarget?.role === "numericPropertyBase" || stageHeader || collectionSeed
      ? []
      : referencePickSeedReferences(targetProof, authoredRoles);
    if (!seedReferences) return;
    const initialNumericPropertyDraft = targetProof ? referencePickNumericPropertyDraftFor(targetProof, authoredRoles) : null;

    cancelActive();
    const sourceSelection = editor.selection;
    const endpoint = await ensureCanvas(editor.document);
    if (!endpoint) {
      void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguage)("referencePick.canvasUnavailable"));
      return;
    }
    if (
      !endpoint ||
      editor.document.version !== documentVersion ||
      !sameDocument(editor.document, endpoint.document) ||
      editor.document.getText() !== capturedSource ||
      selectionSignatureFor(editor) !== capturedSelection
    ) return;

    try {
      await vscode.window.showTextDocument(editor.document, {
        viewColumn: editor.viewColumn,
        preserveFocus: false,
        preview: false,
        selection: sourceSelection
      });
    } catch {
      return;
    }
    revealExistingCanvas(endpoint.panel, true);

    const current: ActiveReferencePick = {
      editor,
      sourceSelection,
      // A directly resolved target keeps the selected activation fragment.
      // For ambiguous choices use the chosen token as before. The physical
      // edit may be elsewhere within the same proved whitespace cell.
      normalizedSourceOffset: captured.resolution.kind==="target"&&capturedCompile&&selectedTarget&&
        ordinaryConstructionDraftSource(capturedCompile,selectedTarget)?captured.normalizedSourceOffset:
        selectedTarget?.range.from??captured.normalizedSourceOffset,
      documentVersion,
      requestId: nextRequestId++,
      endpoint,
      bridge: null,
      ...(seedReferences.length > 0 ? { initialDraftReferences: seedReferences } : {}),
      ...(initialNumericPropertyDraft ? { initialNumericPropertyDraft } : {}),
      expectedTargetProof: targetProof,
      webviewDisposable: { dispose: () => undefined },
      panelDisposable: { dispose: () => undefined }
    };
    attachActive(current);
  });

  const activeEditorListener = vscode.window.onDidChangeActiveTextEditor((editor) => refreshContext(editor));
  const selectionListener = vscode.window.onDidChangeTextEditorSelection((event) => {
    if (event.textEditor === vscode.window.activeTextEditor) refreshContext(event.textEditor);
  });
  const documentChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.contentChanges.length > 0) {
      const current = active;
      if (current && sameDocument(event.document, current.editor.document)) {
        // The bridge owns exactly this one edit. Ignore its native change
        // while the transaction is in flight; other edits cancel active Pick.
        if (typeof current.bridge?.isApplying !== "function" || !current.bridge.isApplying()) {
          cancelActive();
          void vscode.window.showErrorMessage(referencePickTranslatorFor(displayLanguageFor())("referencePick.sourceChanged"));
        }
      }
    }
    const editor = vscode.window.activeTextEditor;
    if (editor && sameDocument(editor.document, event.document)) refreshContext(editor);
  });
  const closeListener = vscode.workspace.onDidCloseTextDocument((document) => {
    if (active && sameDocument(document, active.editor.document)) cancelActive();
    refreshContext(vscode.window.activeTextEditor);
  });
  const graphListener = activeVscodeMultiDocumentHost()?.onDiagnosticsChanged?.((uri) => {
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.uri.toString() === uri) refreshContext(editor);
  });

  refreshContext();

  const subscriptions = vscode.Disposable.from(
    command,
    activeEditorListener,
    selectionListener,
    documentChangeListener,
    closeListener,
    ...(graphListener ? [graphListener] : []),
    {
      dispose: () => {
        contextRefreshRevision += 1;
        cancelActive();
        setSourceTargetContexts(unavailableSourceTargets());
      }
    }
  );
  return {
    dispose: () => subscriptions.dispose(),
    isActiveFor: document => active !== null && sameDocument(active.editor.document, document),
    currentDraftDefinitionPickRequestFor: (document, panel) => active?.editor.document === document &&
      active.endpoint.panel === panel && active.documentVersion === document.version &&
      !active.confirmClaimed && active.startedDraftCanvasFence?.() === true ? active.requestId : undefined,
    captureDraftDefinitionIdle: () => {
      // A real Pick allocates a monotonically increasing request ID. A new
      // start followed by cancellation must not revive an old idle F12.
      if (active !== null) return null;
      const epoch = nextRequestId;
      return () => active === null && nextRequestId === epoch;
    },
    currentDraftEscapeFor: document => {
      const receipt = draftEscapeByDocument.get(document);
      return receipt?.() ? receipt : null;
    }
  };
};

import { compileFormalOutputFor } from "@nuinuicad/nui-language/document";

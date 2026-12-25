import { confirmApproximatePointSource,polarConversionTicketFrom, type PolarConversionTicket } from "./coordinateOffsetConversionCommandFeature";
import * as vscode from "vscode";
import {
  applyCoordinatePointConversionPlan,
  coordinatePointConversionTargetEligibility,
  coordinatePointConversionBaseCandidates,planSourceAbsolutePointFromBase,
  moduleAbsoluteCoordinateAt,
  moduleCoordinateConversionFor,
  planCoordinatePointConversion,
  type CoordinatePointConversionPlan,
  type CoordinatePointConversionSkip
} from "../../src/commands/coordinatePointConversion";
import {
  coordinatePointConversionReferenceSuggestions,
  startCoordinatePointConversionSession,
  type CoordinatePointConversionSession,
  type CoordinatePointConversionSessionOrigin
} from "../../src/commands/coordinatePointConversionSession";
import type { LineSplice } from "@nuinuicad/nui-language/document";
import { isLastGoodDslDocument, type CanonicalDocumentValue } from "@nuinuicad/nui-language/document";
import { queryDslAuthoredStatementAtCaret, sourcePointConversionAvailabilityAt, type CompiledDslDocument, type SourceSnapshot } from "@nuinuicad/nui-language";
import { currentCompiledSemanticSnapshotFor, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import {
  createNuiRuntimeEvaluationService,
  type NuiRuntimeEvaluationService
} from "./runtimeEvaluationService";
import type { RustEvaluationProcessOwner } from "./rustEvaluationProcessOwner";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";
import {
  coordinatePointConversionTranslatorFor,
  presentCoordinatePointConversionResult,
  type CoordinatePointConversionOutputTarget
} from "./coordinatePointConversionPresentation";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { proveCoordinateOffsetConversion } from "../../src/geometry/coordinateOffsetConversionProof";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { canonicalVscodeDocumentId, type VscodeGraphScalarEvaluationAuthority } from "./multiDocumentHost";
import type {
  VscodeCanvasObservationElementSource,
  VscodeCanvasObservationSnapshot
} from "../../src/vscode/protocol";

export const VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID =
  "nuinuiCAD.convertPointToXYOffset";
export const VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID =
  "nuinuiCAD.convertPointToAngleDistanceOffset";
export type CoordinatePointConversionCanvasTarget = {
  runtimeElementId: string;
  sourceStatementIndex: number;
};

export type CoordinatePointConversionCanvasEndpoint = {
  document: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  isAuthoritativeReady: () => boolean;
  targetSources: () => readonly CoordinatePointConversionCanvasTarget[];
  canvasSelectionIsCurrent?: () => boolean;
  selectionGeneration?: number;
};

type ModuleSourceAuthority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  isCurrent: () => boolean;
  savedDependenciesAreCurrent: () => Promise<boolean>;
};

export type CoordinatePointConversionFeatureHost = {
  graphAuthorityFor?: (document: vscode.TextDocument) => VscodeGraphScalarEvaluationAuthority | null;
  readModuleSourceAuthority?: (document: vscode.TextDocument) => ModuleSourceAuthority | null;
  readSourceAuthority?: (document: vscode.TextDocument) => ModuleSourceAuthority | null;
  sourceToPolar?: (editor: vscode.TextEditor, isCurrent: () => boolean, ticket?: PolarConversionTicket) =>
    Promise<"applied" | "not-relative-coordinate" | "rejected">;
  sourceToOffset?: (editor: vscode.TextEditor, isCurrent: () => boolean) =>
    Promise<"applied" | "not-relative-coordinate" | "rejected">;
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  rustProcessOwner: Pick<RustEvaluationProcessOwner, "get">;
  ensureCanvas: (
    document: vscode.TextDocument
  ) => CoordinatePointConversionCanvasEndpoint | null | Promise<CoordinatePointConversionCanvasEndpoint | null>;
  activeCanvasEndpoint: () => CoordinatePointConversionCanvasEndpoint | null;
  applySourceLineSplices: (
    editor: vscode.TextEditor,
    expectedDocumentVersion: number,
    expectedSourceText: string,
    splices: readonly LineSplice[]
  ) => Thenable<boolean> | Promise<boolean>;
  output?: () => CoordinatePointConversionOutputTarget;
  displayLanguageFor?: () => string;
};

export type VscodeCoordinatePointConversionFeature = vscode.Disposable & {
  handleCommitStart: (
    document: vscode.TextDocument, panel: vscode.WebviewPanel, requestId: number, operationId: number, sourceText: string, sourceBaseReference?:string
  ) => boolean|Promise<boolean>;
  handleDocumentChange: (document: vscode.TextDocument) => void;
  handleDocumentClose: (document: vscode.TextDocument) => void;
};

type SourceTargetResolution = {
  targetId: string;
  sourceStatementIndex: number;
  snapshot: NonNullable<Awaited<ReturnType<NuiRuntimeEvaluationService["evaluateCurrent"]>>>;
};

type SourceTargetLookup = { status: "resolved"; target: SourceTargetResolution } |
  { status: "rejected"; message: "coordinatePointConversion.source.noTarget" |
    "coordinatePointConversion.source.wrongConstruction" | "coordinatePointConversion.source.unresolvedPoint" |
    "coordinatePointConversion.revalidation.documentChanged" | "coordinatePointConversion.revalidation.staleEvaluation" |
    "coordinatePointConversion.revalidation.evaluationUnavailable" };

type CoordinatePointConversionStartRequest = Extract<
  import("../../src/vscode/protocol").ExtensionToVscodeMessage,
  { type: "coordinatePointConversionStart" }
>;

type ActiveRequest = {
  editor: vscode.TextEditor;
  endpoint: CoordinatePointConversionCanvasEndpoint;
  request: CoordinatePointConversionStartRequest;
  canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[] | null;
  selection: vscode.Selection;
  dispatched: boolean;
  started: boolean;
  awaitingStartCheck: boolean;
  ownedCommitOperationId: number | null;
  sourceProofInFlight: boolean;
  sourceProofSelections: readonly vscode.Selection[] | null;
  ownedCommitSourceText: string | null;
  ownedCommitChangeObserved: boolean;
  disposable: vscode.Disposable;
};

type ActiveNativeRequest = {
  editor: vscode.TextEditor;
  request: CoordinatePointConversionStartRequest;
  session: CoordinatePointConversionSession;
  selection: vscode.Selection;
  sourceAdmission: { document: vscode.TextDocument; epoch: number } | null;
  sourceStatementIndex?: number;
  openingCanvas: boolean;
  canvasEndpoint: CoordinatePointConversionCanvasEndpoint | null;
  canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[] | null;
};

type CoordinatePointConversionQuickPickItem = Omit<vscode.QuickPickItem, "kind"> & (
  | { kind: "base"; baseKey: string }
  | { kind: "canvas" }
);

const sameDocument = (left: vscode.TextDocument, right: vscode.TextDocument): boolean =>
  left === right || left.uri.toString() === right.uri.toString();

const isFileBackedEditor = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  Boolean(editor) && editor!.document.uri.scheme === "file" && editor!.document.fileName.endsWith(".nui");

const isSupportedSourceEditor = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  isFileBackedEditor(editor) &&
  editor.document.languageId === "nui" &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

const vscodeDisplayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

const documentKey = (document: vscode.TextDocument): string => document.uri.toString();

const positionEquals = (
  left: vscode.Position,
  right: vscode.Position
): boolean => left.line === right.line && left.character === right.character;

const selectionEquals = (
  left: vscode.Selection,
  right: vscode.Selection
): boolean => positionEquals(left.start, right.start) && positionEquals(left.end, right.end)&&
  positionEquals(left.active,right.active)&&positionEquals(left.anchor,right.anchor);

const selectionRosterEquals=(a:readonly vscode.Selection[],b:readonly vscode.Selection[])=>a.length===b.length&&
  a.every((selection,index)=>selectionEquals(selection,b[index]!));

const canvasTargetSourcesEqual = (
  left: readonly CoordinatePointConversionCanvasTarget[],
  right: readonly CoordinatePointConversionCanvasTarget[]
): boolean => {
  if (left.length !== right.length) return false;
  return left.every((target, index) => {
    const other = right[index];
    return target.runtimeElementId === other?.runtimeElementId &&
      target.sourceStatementIndex === other?.sourceStatementIndex;
  });
};

const canonicalDocumentFor = (snapshot: Awaited<ReturnType<NuiRuntimeEvaluationService["evaluateCurrent"]>>): CanonicalDocumentValue | null => {
  if (!snapshot) return null;
  return {
    sourceText: snapshot.proof.normalizedSource,
    doc: snapshot.compiled,
    docText: snapshot.compiled.spans.sourceMap.source,
    diagnostics: snapshot.compiled.diagnostics,
    bindingIssueDiagnostics: snapshot.compiled.bindingIssueDiagnostics ?? [],
    typedDependencyGraph: snapshot.compiled.typedDependencyGraph
  };
};

const ordinaryCanvasObservationSource = (
  source: VscodeCanvasObservationElementSource | undefined
): source is Extract<VscodeCanvasObservationElementSource, { sourceStatementIndex: number }> => {
  if (!source || !("sourceStatementIndex" in source) || "runtimeKind" in source) return false;
  return Number.isInteger(source.sourceStatementIndex) &&
    source.sourceStatementIndex >= 0 &&
    typeof source.elementType === "string";
};

export const coordinatePointConversionCanvasSelectionGenerationFor = (
  snapshot: VscodeCanvasObservationSnapshot | null | undefined
): number | undefined => {
  const selection = snapshot?.nativeSelection;
  if (!snapshot?.isCurrent || snapshot.isStale || snapshot.previewActive ||
      snapshot.selectionSubject.kind !== "elements" || !selection ||
      !Number.isSafeInteger(selection.generation) || selection.generation < 0 || selection.count < 1 ||
      selection.count !== snapshot.selectedElementIds.length ||
      selection.containsGenerated || selection.containsReadOnlyOrdinary) return undefined;
  return selection.generation;
};

const currentCanvasAdmission = (endpoint: CoordinatePointConversionCanvasEndpoint | null | undefined): boolean =>
  endpoint?.selectionGeneration !== undefined &&
  Number.isSafeInteger(endpoint.selectionGeneration) && endpoint.selectionGeneration >= 0 &&
  endpoint.isAuthoritativeReady() && endpoint.canvasSelectionIsCurrent?.() === true;

/** Projects Canvas runtime targets onto the ordinary Source identity already published by Canvas. */
export const coordinatePointConversionCanvasTargetsFor = (
  snapshot: VscodeCanvasObservationSnapshot | null | undefined
): CoordinatePointConversionCanvasTarget[] => {
  if (coordinatePointConversionCanvasSelectionGenerationFor(snapshot) === undefined) return [];
  const targetIds = snapshot?.coordinatePointConversionTargetIds ?? [];
  const sources = snapshot?.selectedElementSources ?? [];
  if (targetIds.length === 0 || sources.length === 0 ||
      !targetIds.every(id => snapshot?.selectedElementIds.includes(id))) return [];

  const sourcesByRuntimeElementId = new Map<string, VscodeCanvasObservationElementSource[]>();
  for (const source of sources) {
    const existing = sourcesByRuntimeElementId.get(source.runtimeElementId);
    if (existing) existing.push(source);
    else sourcesByRuntimeElementId.set(source.runtimeElementId, [source]);
  }

  const sourceStatementIndexes = new Set<number>();
  const targets: CoordinatePointConversionCanvasTarget[] = [];
  for (const runtimeElementId of targetIds) {
    const candidates = sourcesByRuntimeElementId.get(runtimeElementId);
    if (candidates?.length !== 1) return [];
    const source = candidates[0];
    if (!ordinaryCanvasObservationSource(source)) return [];
    if (sourceStatementIndexes.has(source.sourceStatementIndex)) return [];
    sourceStatementIndexes.add(source.sourceStatementIndex);
    targets.push({ runtimeElementId, sourceStatementIndex: source.sourceStatementIndex });
  }
  return targets;
};

type ResolvedCoordinatePointConversionCanvasTarget = CoordinatePointConversionCanvasTarget & {
  elementId: string;
};

type CanvasTargetResolution =
  | { status: "resolved"; targets: readonly ResolvedCoordinatePointConversionCanvasTarget[] }
  | { status: "rejected"; reason: CoordinatePointConversionSkip["reason"] };

const resolveCanvasTargetIdsFor = (
  canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[],
  snapshot: NonNullable<Awaited<ReturnType<NuiRuntimeEvaluationService["evaluateCurrent"]>>>,
  displayLanguage: string
): CanvasTargetResolution => {
  const translator = coordinatePointConversionTranslatorFor(displayLanguage);
  const canonical = canonicalDocumentFor(snapshot);
  if (!canonical) {
    return {
      status: "rejected",
      reason: {
        code: "revalidation-failed",
        message: translator("coordinatePointConversion.revalidation.canvasTargetUnavailable")
      }
    };
  }

  const resolvedTargets: ResolvedCoordinatePointConversionCanvasTarget[] = [];
  const resolvedElementIds = new Set<string>();
  for (const canvasTarget of canvasTargetSources) {
    const elementId = snapshot.compiled.statementMap.elementIdByStatementIndex.get(canvasTarget.sourceStatementIndex);
    if (!elementId || resolvedElementIds.has(elementId) || !coordinatePointConversionTargetEligibility({
      document: canonical,
      evaluation: snapshot.evaluation
    }, elementId).eligible) {
      return {
        status: "rejected",
        reason: {
          code: "revalidation-failed",
          message: translator("coordinatePointConversion.revalidation.canvasTargetUnavailable")
        }
      };
    }
    resolvedElementIds.add(elementId);
    resolvedTargets.push({ ...canvasTarget, elementId });
  }
  return { status: "resolved", targets: resolvedTargets };
};

const canvasSourceStatementIndexesFor = (
  resolvedTargets: readonly ResolvedCoordinatePointConversionCanvasTarget[],
  successfulTargetIds: readonly string[]
): readonly number[] | null => {
  const sourceStatementIndexesByElementId = new Map(
    resolvedTargets.map((target) => [target.elementId, target.sourceStatementIndex] as const)
  );
  const sourceStatementIndexes = successfulTargetIds.map((targetId) => sourceStatementIndexesByElementId.get(targetId));
  if (sourceStatementIndexes.some((sourceStatementIndex) => sourceStatementIndex === undefined)) return null;
  const resolvedSourceStatementIndexes = sourceStatementIndexes as number[];
  return new Set(resolvedSourceStatementIndexes).size === resolvedSourceStatementIndexes.length
    ? resolvedSourceStatementIndexes
    : null;
};

export const canvasVisualPickSourceStatementIndexesFor = (
  canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[],
  successfulTargetIds: readonly string[]
): readonly number[] | null => {
  if (successfulTargetIds.length === 0) return null;

  const sourceStatementIndexesByRuntimeElementId = new Map(
    canvasTargetSources.map((target) => [target.runtimeElementId, target.sourceStatementIndex] as const)
  );
  const sourceStatementIndexes = successfulTargetIds.map((targetId) =>
    sourceStatementIndexesByRuntimeElementId.get(targetId)
  );
  if (sourceStatementIndexes.some((sourceStatementIndex) => sourceStatementIndex === undefined)) return null;
  const resolvedSourceStatementIndexes = sourceStatementIndexes as number[];
  return new Set(resolvedSourceStatementIndexes).size === resolvedSourceStatementIndexes.length
    ? resolvedSourceStatementIndexes
    : null;
};

const projectSourceCoordinateTarget = (compiled: CompiledDslDocument, source: SourceSnapshot, position: number,anchor=position) => {
  const target=sourcePointConversionAvailabilityAt(source,compiled,position,anchor);
  if(!target?.absolute||target.moduleDefinitionId||(!target.toOffset&&!target.toPolar))return null;
  const targetId=compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex);
  return targetId?{targetId,sourceStatementIndex:target.statementIndex}:null;
};

export const sourceCoordinateRefactorsAt = (compiled: CompiledDslDocument, source: SourceSnapshot, position: number,anchor=position) => {
  const available=sourcePointConversionAvailabilityAt(source,compiled,position,anchor);
  return {xy:!!available?.toOffset,absolute:!!available?.absolute&&!available.moduleDefinitionId&&(available.toOffset||available.toPolar)};
};

const sourceTargetResolutionFor = async (
  editor: vscode.TextEditor,
  session: NuiLanguageAnalysisSession,
  runtimeEvaluation: NuiRuntimeEvaluationService,
  isCurrent: () => boolean,
  allowsDirectOffset: boolean,
  graphAuthority?: VscodeGraphScalarEvaluationAuthority
): Promise<SourceTargetLookup> => {
  if (!isSupportedSourceEditor(editor)) return {
    status: "rejected", message: "coordinatePointConversion.revalidation.documentChanged"
  };
  const document = editor.document;
  const documentVersion = document.version;
  const rawSource = document.getText();
  const position = normalizedOffsetFromRaw(rawSource, document.offsetAt(editor.selection.active));
  const anchor=normalizedOffsetFromRaw(rawSource,document.offsetAt(editor.selection.anchor));
  if (session.getSource() !== rawSource) session.replaceSource(rawSource);
  const source = {
    normalizedSource: normalizedSourceFor(rawSource),
    sourceRevision: session.getSourceRevision()
  };
  const snapshot = await runtimeEvaluation.evaluateCurrent({
    documentKey: documentKey(document),
    documentVersion,
    source,
    session,
    graphAuthority,
    isCancelled: () => !isCurrent()
  });
  if (!isCurrent() || document.getText() !== rawSource) return {
    status: "rejected", message: "coordinatePointConversion.revalidation.documentChanged"
  };
  if (!snapshot) return { status: "rejected", message: "coordinatePointConversion.revalidation.evaluationUnavailable" };
  if (snapshot.proof.documentKey !== documentKey(document) ||
      snapshot.proof.documentVersion !== documentVersion ||
      snapshot.proof.normalizedSource !== source.normalizedSource ||
      snapshot.proof.sourceRevision !== source.sourceRevision) return {
    status: "rejected", message: "coordinatePointConversion.revalidation.staleEvaluation"
  };
  const target = projectSourceCoordinateTarget(snapshot.compiled, source, position,anchor);
  const canonical = canonicalDocumentFor(snapshot);
  if (!canonical) return { status: "rejected", message: "coordinatePointConversion.revalidation.evaluationUnavailable" };
  if (target && coordinatePointConversionTargetEligibility({
    document: canonical,
    evaluation: snapshot.evaluation
  }, target.targetId).eligible) return { status: "resolved", target: { ...target, snapshot } };

  // Diagnostic only: an authored point is not proof that the existing runtime
  // conversion target is legal or can be edited.
  const index = queryDslAuthoredStatementAtCaret(source, snapshot.compiled, position,
    statement => statement.kind === "element" && statement.category === "point" && Boolean(statement.name));
  const authored = index === null ? undefined : snapshot.compiled.statements[index];
  const message = authored?.kind !== "element" ? "coordinatePointConversion.source.noTarget"
    : authored.construction === "coordinate" || (allowsDirectOffset && authored.construction === "offset")
      ? "coordinatePointConversion.source.unresolvedPoint" : "coordinatePointConversion.source.wrongConstruction";
  return { status: "rejected", message };
};

export const registerVscodeCoordinatePointConversionFeature = ({
  sourceToOffset,
  readModuleSourceAuthority,
  readSourceAuthority,
  graphAuthorityFor,
  sourceToPolar,
  languageAnalysisSessionFor,
  rustProcessOwner,
  ensureCanvas,
  activeCanvasEndpoint,
  applySourceLineSplices,
  output,
  displayLanguageFor = vscodeDisplayLanguage
}: CoordinatePointConversionFeatureHost): VscodeCoordinatePointConversionFeature => {
  const runtimeEvaluation = createNuiRuntimeEvaluationService({
    rustProcessOwner,
    isDocumentCurrent: (key, version) => vscode.workspace.textDocuments.some((document) =>
      document.uri.toString() === key && document.version === version
    )
  });
  let activeRequest: ActiveRequest | null = null;
  let activeNativeRequest: ActiveNativeRequest | null = null;
  let disposed = false;
  let nextRequestId = 1;
  let sourceInteractionEpoch = 0;
  let pendingSource: { editor: vscode.TextEditor; document: vscode.TextDocument } | null = null;

  const nativeQuickPickItemsFor = (
    session: CoordinatePointConversionSession,
    displayLanguage: string
  ): readonly CoordinatePointConversionQuickPickItem[] => {
    const translator = coordinatePointConversionTranslatorFor(displayLanguage);
    const items: CoordinatePointConversionQuickPickItem[] = [
      {
        label: translator("coordinatePointConversion.picker.pickCanvas"),
        description: translator("coordinatePointConversion.picker.description"),
        kind: "canvas"
      },
      ...coordinatePointConversionReferenceSuggestions(session).map((suggestion) => ({
        label: suggestion.canonicalToken,
        description: translator("coordinatePointConversion.picker.legalCandidate"),
        detail: `${suggestion.detail} · ${suggestion.searchAliases.join(", ")}`,
        kind: "base" as const,
        baseKey: suggestion.baseKey
      }))
    ];
    return items;
  };

  const conversionResultFor = (
    request: CoordinatePointConversionStartRequest,
    status: "applied" | "noop" | "rejected",
    plan: Pick<CoordinatePointConversionPlan, "classification" | "successfulTargetIds" | "successfulTargetCount" | "skippedTargets" | "skippedTargetCount">,
    documentVersion: number
  ) => ({
    type: "coordinatePointConversionResult" as const,
    requestId: request.requestId,
    operationId: 0,
    documentUri: request.documentUri,
    documentVersion,
    origin: request.origin,
    mode: request.mode,
    status,
    classification: plan.classification,
    successfulTargetIds: plan.successfulTargetIds,
    successfulTargetCount: plan.successfulTargetCount,
    skippedTargets: plan.skippedTargets,
    skippedTargetCount: plan.skippedTargetCount
  });

  const rejectedResultFor = (
    request: CoordinatePointConversionStartRequest,
    reason: CoordinatePointConversionSkip["reason"],
    documentVersion: number
  ) => conversionResultFor(request, "rejected", {
    classification: "all-skipped",
    successfulTargetIds: [],
    successfulTargetCount: 0,
    skippedTargets: request.targetIds.map((targetId) => ({ targetId, reason })),
    skippedTargetCount: request.targetIds.length
  }, documentVersion);

  // VS Code resolves nonmodal messages on dismissal or action, not when shown.
  // Notification failures must not reject a completed conversion or retry its edit.
  const presentWithoutWaiting = (present: () => PromiseLike<unknown>): void => {
    const run = async (): Promise<unknown> => present();
    void run().catch((error: unknown) => {
      console.warn("nuinuiCAD: Coordinate-point conversion presentation failed.", error);
    });
  };

  const presentResult = (result: Parameters<typeof presentCoordinatePointConversionResult>[0]): void => {
    presentWithoutWaiting(() => presentCoordinatePointConversionResult(result, output?.(), {
      showInformationMessage: (message) => vscode.window.showInformationMessage(message),
      showWarningMessage: (message, action) => vscode.window.showWarningMessage(message, action),
      showErrorMessage: (message, action) => vscode.window.showErrorMessage(message, action)
    }, displayLanguageFor()));
  };
  const presentationText = (key: string): string =>
    coordinatePointConversionTranslatorFor(displayLanguageFor())(key);

  const retireCanvasRequest = (notifyCanvas = true): void => {
    const current = activeRequest;
    if (!current) return;
    activeRequest = null;
    current.disposable.dispose();
    if (notifyCanvas && current.dispatched && current.request.origin === "source") {
      void current.endpoint.panel.webview.postMessage({
        type: "coordinatePointConversionCancel",
        requestId: current.request.requestId
      } satisfies import("../../src/vscode/protocol").ExtensionToVscodeMessage);
    }
  };

  const cancelActiveRequest = (): void => {
    activeNativeRequest = null;
    retireCanvasRequest();
  };

  const sourceCanvasDocumentIsCurrent = (current: ActiveRequest): boolean => {
    const document = current.editor.document;
    const focusedEditor = vscode.window.activeTextEditor;
    return (!focusedEditor || focusedEditor.document === document) &&
      document === current.endpoint.document && current.endpoint.isAuthoritativeReady() &&
      document.version === current.request.documentVersion &&
      vscode.workspace.textDocuments.includes(document) &&
      normalizedSourceFor(document.getText()) === current.request.sourceTarget?.normalizedSource;
  };
  const sourceCanvasAdmissionIsCurrent = (current: ActiveRequest): boolean => {
    const focusedEditor = vscode.window.activeTextEditor;
    return (!focusedEditor || focusedEditor === current.editor) &&
      sourceCanvasDocumentIsCurrent(current) && selectionEquals(current.editor.selection, current.selection);
  };

  const sendActiveRequest = (current: ActiveRequest): void => {
    if (activeRequest !== current || disposed || current.started || current.awaitingStartCheck || !isFileBackedEditor(current.editor)) return;
    if (
      current.editor.document.version !== current.request.documentVersion ||
      !sameDocument(current.editor.document, current.endpoint.document) ||
      !current.endpoint.isAuthoritativeReady()
    ) return;
    if (current.request.origin === "source" && !sourceCanvasAdmissionIsCurrent(current)) return;
    if (current.request.origin === "canvas" && !currentCanvasAdmission(current.endpoint)) return;
    current.dispatched = true;
    void current.endpoint.panel.webview.postMessage(current.request);
  };

  const attachRequest = (current: ActiveRequest): void => {
    activeRequest = current;
    const webviewDisposable = current.endpoint.panel.webview.onDidReceiveMessage((message: unknown) => {
      if (activeRequest !== current || typeof message !== "object" || message === null || !("type" in message)) return;
      if ((message as { type?: string }).type === "webviewReady") sendActiveRequest(current);
      if ((message as { type?: string }).type === "webviewAuthoritativeDocumentReady") sendActiveRequest(current);
      const signal = (message as { type?: string }).type;
      if (signal === "coordinatePointConversionStarted" || signal === "coordinatePointConversionInvalidated") {
        const started = message as Extract<
          import("../../src/vscode/protocol").VscodeToExtensionMessage,
          { type: "coordinatePointConversionStarted" | "coordinatePointConversionInvalidated" }
        >;
        const request = current.request;
        if (!current.dispatched || request.origin !== "source" || !request.canvasBasePick ||
            request.requestId !== started.requestId || request.documentUri !== started.documentUri ||
            request.documentVersion !== started.documentVersion ||
            request.sourceTarget?.sourceStatementIndex !== started.sourceStatementIndex) return;
        if (started.type === "coordinatePointConversionInvalidated") {
          if (current.ownedCommitOperationId === null) retireCanvasRequest(false);
          return;
        }
        if (current.started || Boolean(started.checked) !== current.awaitingStartCheck) return;
        if (!sourceCanvasAdmissionIsCurrent(current)) {
          retireCanvasRequest();
          return;
        }
        if (!started.checked) {
          // A queued start announcement alone does not prove the renderer still owns the Pick.
          current.awaitingStartCheck = true;
          void Promise.resolve(current.endpoint.panel.webview.postMessage({
            type: "coordinatePointConversionCheckStarted",
            requestId: started.requestId,
            documentUri: started.documentUri,
            documentVersion: started.documentVersion,
            sourceStatementIndex: started.sourceStatementIndex
          } satisfies import("../../src/vscode/protocol").ExtensionToVscodeMessage)).then(delivered => {
            if (!delivered && activeRequest === current && !current.started) retireCanvasRequest(false);
          }, () => {
            if (activeRequest === current && !current.started) retireCanvasRequest(false);
          });
          return;
        }
        // The checked reply is the renderer observation, not an atomic lock
        // on native focus. The synchronous Host checks above reject all
        // currently known invalidation; later delivery retires the request
        // without reviving its renderer Pick or authorizing a Source write.
        current.started = true;
        current.awaitingStartCheck = false;
        current.endpoint.panel.reveal(vscode.ViewColumn.Beside, false);
        return;
      }
      if ((message as { type?: string }).type === "coordinatePointConversionResult") {
        const result = message as Extract<
          import("../../src/vscode/protocol").VscodeToExtensionMessage,
          { type: "coordinatePointConversionResult" }
        >;
        if (result.requestId !== current.request.requestId || result.documentUri !== current.request.documentUri ||
            result.origin !== current.request.origin || result.mode !== current.request.mode) return;
        if (current.ownedCommitOperationId !== null && result.operationId !== current.ownedCommitOperationId) return;
        if (result.status === "canceled" && (current.ownedCommitOperationId !== null ||
            result.documentVersion !== current.request.documentVersion)) return;
        if (result.origin === "canvas" && result.status === "applied" && current.canvasTargetSources) {
          const successfulTargetSourceStatementIndexes = canvasVisualPickSourceStatementIndexesFor(
            current.canvasTargetSources,
            result.successfulTargetIds
          );
          if (successfulTargetSourceStatementIndexes) {
            void current.endpoint.panel.webview.postMessage({
              type: "coordinatePointConversionSelection",
              requestId: result.requestId,
              documentVersion: result.documentVersion,
              successfulTargetSourceStatementIndexes: [...successfulTargetSourceStatementIndexes]
            } satisfies import("../../src/vscode/protocol").ExtensionToVscodeMessage);
          }
        }
        presentResult(result);
        const focusedEditor = vscode.window.activeTextEditor;
        if (result.origin === "source" && vscode.workspace.textDocuments.includes(current.editor.document) &&
            (!focusedEditor || focusedEditor.document === current.editor.document) &&
            (result.status === "applied" ? current.ownedCommitOperationId !== null :
              sourceCanvasAdmissionIsCurrent(current) || (current.started && sourceCanvasDocumentIsCurrent(current)))) {
          void vscode.window.showTextDocument(current.editor.document, {
            viewColumn: current.editor.viewColumn,
            preserveFocus: false,
            preview: false,
            selection: current.selection
          });
        }
        current.disposable.dispose();
        if (activeRequest === current) activeRequest = null;
      }
    });
    const panelDisposable = current.endpoint.panel.onDidDispose(() => {
      if (activeRequest !== current) return;
      retireCanvasRequest(false);
    });
    current.disposable = vscode.Disposable.from(webviewDisposable, panelDisposable);
    sendActiveRequest(current);
  };

  const startCanvasRequest = (
    request: CoordinatePointConversionStartRequest,
    editor: vscode.TextEditor,
    endpoint: CoordinatePointConversionCanvasEndpoint,
    canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[] | null = null
  ): void => {
    const current: ActiveRequest = {
      editor,
      endpoint,
      request,
      canvasTargetSources,
      selection: editor.selection,
      dispatched: false,
      started: false,
      awaitingStartCheck: false,
      ownedCommitOperationId: null,
      sourceProofInFlight: false,
      sourceProofSelections: null,
      ownedCommitSourceText: null,
      ownedCommitChangeObserved: false,
      disposable: { dispose: () => undefined }
    };
    retireCanvasRequest();
    attachRequest(current);
  };

  const runtimeSnapshotFor = async (
    editor: vscode.TextEditor,
    session = languageAnalysisSessionFor(editor.document),
    isCancelled?: () => boolean,
    sourceOrigin = false
  ) => {
    const document = editor.document;
    const rawSource = document.getText();
    if (session.getSource() !== rawSource) session.replaceSource(rawSource);
    const source = {
      normalizedSource: normalizedSourceFor(rawSource),
      sourceRevision: session.getSourceRevision()
    };
    return runtimeEvaluation.evaluateCurrent({
      documentKey: documentKey(document),
      documentVersion: document.version,
      source,
      session,
      graphAuthority: sourceOrigin ? graphAuthorityFor?.(document) ?? undefined : undefined,
      isCancelled: () => isCancelled?.() === true || !vscode.workspace.textDocuments.some((candidate) =>
        sameDocument(candidate, document) && candidate.version === document.version
      )
    });
  };

  const hasCurrentSourceProof = (current: ActiveNativeRequest): boolean => {
    const { editor, sourceAdmission, openingCanvas, request, session } = current;
    if (!sourceAdmission || disposed || activeNativeRequest !== current) return false;
    const { document, epoch } = sourceAdmission;
    const activeEditor = vscode.window.activeTextEditor;
    // Once the validated request owns the Canvas handoff, our own explicit
    // focus transfer can leave the Source editor temporarily unset. No other
    // editor or document lifetime may inherit that authority.
    const focusMatches = activeEditor === editor || (openingCanvas && !activeEditor);
    return focusMatches && (openingCanvas || epoch === sourceInteractionEpoch) &&
      isSupportedSourceEditor(editor) && editor.document === document &&
      vscode.workspace.textDocuments.includes(document) && documentKey(document) === request.documentUri &&
      document.version === request.documentVersion && document.getText() === session.sourceText &&
      selectionEquals(editor.selection, current.selection);
  };

  const revalidateNativeRequest = async (
    current: ActiveNativeRequest
  ): Promise<
    | {
        status: "valid";
        snapshot: NonNullable<Awaited<ReturnType<NuiRuntimeEvaluationService["evaluateCurrent"]>>>;
        session: CoordinatePointConversionSession;
        resolvedCanvasTargets: readonly ResolvedCoordinatePointConversionCanvasTarget[] | null;
      }
    | { status: "rejected"; reason: CoordinatePointConversionSkip["reason"] }
  > => {
    const { editor, request, session } = current;
    const document = editor.document;
    const stale = (message: string): { status: "rejected"; reason: CoordinatePointConversionSkip["reason"] } => ({
      status: "rejected",
      reason: { code: "revalidation-failed", message }
    });
    const isCurrentSource = (): boolean => hasCurrentSourceProof(current);
    if (
      !isFileBackedEditor(editor) ||
      documentKey(document) !== request.documentUri ||
      document.version !== request.documentVersion ||
      document.getText() !== session.sourceText ||
      !selectionEquals(editor.selection, current.selection) ||
      (request.origin === "source" && !isCurrentSource())
    ) return stale(coordinatePointConversionTranslatorFor(displayLanguageFor())(
      "coordinatePointConversion.revalidation.documentChanged"
    ));

    if (request.origin === "canvas") {
      const endpoint = activeCanvasEndpoint();
      if (!currentCanvasAdmission(current.canvasEndpoint) ||
          !endpoint || !sameDocument(endpoint.document, document) || !canvasTargetSourcesEqual(
        endpoint.targetSources(),
        current.canvasTargetSources ?? []
      )) {
        return stale(coordinatePointConversionTranslatorFor(displayLanguageFor())(
          "coordinatePointConversion.revalidation.canvasTargetChanged"
        ));
      }
    }

    const snapshot = await runtimeSnapshotFor(
      editor,
      undefined,
      request.origin === "source" ? () => !isCurrentSource() : undefined,
      request.origin === "source"
    );
    if (
      !snapshot ||
      (request.origin === "source" && !isCurrentSource()) ||
      (request.origin === "canvas" && !currentCanvasAdmission(current.canvasEndpoint)) ||
      snapshot.proof.documentVersion !== request.documentVersion ||
      snapshot.proof.normalizedSource !== session.sourceText ||
      snapshot.proof.sourceRevision !== session.sourceRevision
    ) return stale(coordinatePointConversionTranslatorFor(displayLanguageFor())(
      "coordinatePointConversion.revalidation.staleEvaluation"
    ));

    const resolvedCanvasTargets = request.origin === "canvas"
      ? resolveCanvasTargetIdsFor(current.canvasTargetSources ?? [], snapshot, displayLanguageFor())
      : null;
    if (resolvedCanvasTargets?.status === "rejected") return resolvedCanvasTargets;
    const targetIds = resolvedCanvasTargets?.status === "resolved"
      ? resolvedCanvasTargets.targets.map((target) => target.elementId)
      : session.targetIds;

    const restarted = startCoordinatePointConversionSession({
      requestId: request.requestId,
      documentUri: request.documentUri,
      documentVersion: request.documentVersion,
      mode: request.mode,
      origin: request.origin as CoordinatePointConversionSessionOrigin,
      targetIds,
      snapshot: { document: canonicalDocumentFor(snapshot)!, evaluation: snapshot.evaluation }
    });
    return restarted.status === "started"
      ? {
          status: "valid",
          snapshot,
          session: restarted.session,
          resolvedCanvasTargets: resolvedCanvasTargets?.status === "resolved" ? resolvedCanvasTargets.targets : null
        }
      : { status: "rejected", reason: restarted.reason };
  };

  const applyNativeBase = async (
    current: ActiveNativeRequest,
    baseKey: string
  ): Promise<void> => {
    const revalidated = await revalidateNativeRequest(current);
    if (current.sourceAdmission && activeNativeRequest !== current) return;
    if (revalidated.status === "rejected") {
      presentResult(rejectedResultFor(current.request, revalidated.reason, current.editor.document.version));
      return;
    }
    if (current.sourceAdmission && !hasCurrentSourceProof(current)) return;
    const base = revalidated.session.baseCandidates.find((candidate) => candidate.key === baseKey);
    if (!base) {
      const reason: CoordinatePointConversionSkip["reason"] = {
        code: "base-not-candidate",
        message: presentationText("coordinatePointConversion.revalidation.baseNotCandidate")
      };
      presentResult(rejectedResultFor(current.request, reason, current.editor.document.version));
      return;
    }

    const snapshot={document:canonicalDocumentFor(revalidated.snapshot)!,evaluation:revalidated.snapshot.evaluation};
    if(current.request.origin==="source"){
      // Source has one authored point. Reuse the exact shared absolute
      // candidate and native proof; the Canvas batch behavior remains intact.
      const {editor,request,session}=current;
      const compiled=revalidated.snapshot.compiled;
      const id=revalidated.session.targetIds.length===1?revalidated.session.targetIds[0]:undefined;
      const source={normalizedSource:revalidated.snapshot.proof.normalizedSource,sourceRevision:revalidated.snapshot.proof.sourceRevision};
      const fail=(key:Parameters<typeof presentationText>[0])=>presentResult(rejectedResultFor(request,
        {code:"revalidation-failed",message:presentationText(key)},editor.document.version));
      if(!id)return fail("coordinatePointConversion.revalidation.baseNotCandidate");
      const proposal=planSourceAbsolutePointFromBase(snapshot,id,base,request.mode);
      if(!proposal)return fail("coordinatePointConversion.revalidation.runtimeMismatch");
      const {splice}=proposal;
      const authority=readSourceAuthority?.(editor.document);
      const live=()=>hasCurrentSourceProof(current)&&(!readSourceAuthority||!!authority)&&(!authority||authority.isCurrent());
      const saved=async()=>{
        try{
          if(!live())return false;
          if(authority){
            if(authority.compiled.spans.sourceMap.source!==source.normalizedSource||
              authority.sourceRevision!==source.sourceRevision||
              authority.compiled.moduleRuntimeContext?.graph!==compiled.moduleRuntimeContext?.graph)return false;
            if(!await authority.savedDependenciesAreCurrent())return false;
          }else if(compiled.moduleRuntimeContext&&compiled.moduleRuntimeContext.graph.nodes.size>1)return false;
          return live();
        }catch{return false;}
      };
      if(!await saved())return fail("coordinatePointConversion.revalidation.staleEvaluation");
      const transport:RustEvaluationTransport=input=>rustProcessOwner.get().request(input) as Promise<EvaluationPayload>;
      const proof=await proveCoordinateOffsetConversion(proposal.proof,transport,live);
      if(!await saved())return fail("coordinatePointConversion.revalidation.staleEvaluation");
      if(typeof proof==="string"&&proof!=="proven")return fail(proof==="stale"?"coordinatePointConversion.revalidation.staleEvaluation":
        proof==="rust-unavailable"?"coordinatePointConversion.revalidation.evaluationUnavailable":"coordinatePointConversion.revalidation.runtimeMismatch");
      if(typeof proof!=="string"){
        const confirmation=await confirmApproximatePointSource(proof,displayLanguageFor().toLowerCase().startsWith("ja"),editor,live);
        if(confirmation==="cancelled")return;
        if(confirmation==="stale"||!await saved())return fail("coordinatePointConversion.revalidation.staleEvaluation");
      }
      const completed:CoordinatePointConversionPlan={mode:request.mode,sourceText:source.normalizedSource,sourceRevision:source.sourceRevision,
        targetIds:[id],base,classification:"all-success",splices:[splice],successfulTargetIds:[id],successfulTargetCount:1,skippedTargets:[],skippedTargetCount:0};
      if(!await applySourceLineSplices(editor,request.documentVersion,session.sourceText,[splice])){
        presentResult(conversionResultFor(request,"rejected",completed,editor.document.version));return;
      }
      presentResult(conversionResultFor(request,"applied",completed,editor.document.version));
      void vscode.window.showTextDocument(editor.document,{preserveFocus:false,preview:false,selection:current.selection});
      return;
    }
    const plan = planCoordinatePointConversion({
      snapshot,
      targetIds: revalidated.session.targetIds,
      base,
      mode: revalidated.session.mode
    });
    const applied = applyCoordinatePointConversionPlan(plan, snapshot);
    if (applied.status === "rejected") {
      presentResult(conversionResultFor(current.request, "rejected", applied.plan, current.editor.document.version));
      return;
    }
    if (applied.status === "noop") {
      presentResult(conversionResultFor(current.request, "noop", applied.plan, current.editor.document.version));
      return;
    }

    const successfulCanvasTargetSourceStatementIndexes = current.request.origin === "canvas"
      ? current.canvasTargetSources && revalidated.resolvedCanvasTargets
        ? canvasSourceStatementIndexesFor(revalidated.resolvedCanvasTargets, applied.plan.successfulTargetIds)
        : null
      : null;
    if (current.request.origin === "canvas" && !successfulCanvasTargetSourceStatementIndexes) {
      const reason: CoordinatePointConversionSkip["reason"] = {
        code: "revalidation-failed",
        message: presentationText("coordinatePointConversion.revalidation.canvasSelectionMappingFailed")
      };
      presentResult(rejectedResultFor(current.request, reason, current.editor.document.version));
      return;
    }

    if (current.request.origin === "canvas" && !currentCanvasAdmission(current.canvasEndpoint)) return;
    const edited = await applySourceLineSplices(
      current.editor,
      current.request.documentVersion,
      current.session.sourceText,
      applied.plan.splices
    );
    if (!edited) {
      presentResult(conversionResultFor(current.request, "rejected", applied.plan, current.editor.document.version));
      return;
    }

    const documentVersion = current.editor.document.version;
    if (current.request.origin === "canvas" && current.canvasEndpoint) {
      void current.canvasEndpoint.panel.webview.postMessage({
        type: "coordinatePointConversionSelection",
        requestId: current.request.requestId,
        documentVersion,
        successfulTargetSourceStatementIndexes: [...successfulCanvasTargetSourceStatementIndexes!]
      } satisfies import("../../src/vscode/protocol").ExtensionToVscodeMessage);
    }
    presentResult(conversionResultFor(current.request, "applied", applied.plan, documentVersion));
    if (current.request.origin === "source") {
      void vscode.window.showTextDocument(current.editor.document, {
        preserveFocus: false,
        preview: false,
        selection: current.selection
      });
    }
  };

  const handoffToCanvasPick = async (current: ActiveNativeRequest): Promise<void> => {
    const revalidated = await revalidateNativeRequest(current);
    if (current.sourceAdmission && activeNativeRequest !== current) return;
    if (revalidated.status === "rejected") {
      presentResult(rejectedResultFor(current.request, revalidated.reason, current.editor.document.version));
      return;
    }

    if (current.sourceAdmission && !hasCurrentSourceProof(current)) return;
    let endpoint = current.canvasEndpoint;
    if (current.sourceAdmission) current.openingCanvas = true;
    if (!endpoint) {
      endpoint = await ensureCanvas(current.editor.document);
      if (current.sourceAdmission && !hasCurrentSourceProof(current)) return;
      if (!endpoint || current.editor.document.version !== current.request.documentVersion ||
          documentKey(current.editor.document) !== current.request.documentUri ||
          current.editor.document.getText() !== current.session.sourceText ||
          !selectionEquals(current.editor.selection, current.selection)) {
        const reason: CoordinatePointConversionSkip["reason"] = {
          code: "revalidation-failed",
          message: presentationText("coordinatePointConversion.revalidation.canvasOpenedStale")
        };
        presentResult(rejectedResultFor(current.request, reason, current.editor.document.version));
        return;
      }
    }
    if (!endpoint || !sameDocument(endpoint.document, current.editor.document)) return;
    if (current.sourceAdmission) {
      if (endpoint.document !== current.sourceAdmission.document) return;
      try {
        await vscode.window.showTextDocument(current.editor.document, {
          preserveFocus: false,
          preview: false,
          selection: current.selection
        });
      } catch {
        return;
      }
    }
    if (current.sourceAdmission && !hasCurrentSourceProof(current)) return;
    endpoint.panel.reveal(vscode.ViewColumn.Beside, true);
    if (current.sourceAdmission && !hasCurrentSourceProof(current)) return;
    if (current.request.origin === "canvas" && !currentCanvasAdmission(current.canvasEndpoint)) return;
    const sourceStatementIndex = current.sourceStatementIndex;
    const sourceTargetId = sourceStatementIndex === undefined ? undefined :
      revalidated.snapshot.compiled.statementMap.elementIdByStatementIndex.get(sourceStatementIndex);
    if (current.request.origin === "source" &&
        (sourceStatementIndex === undefined || sourceTargetId === undefined ||
          revalidated.snapshot.proof.documentKey !== current.request.documentUri ||
          revalidated.session.targetIds.length !== 1 || revalidated.session.targetIds[0] !== sourceTargetId)) {
      presentResult(rejectedResultFor(current.request, {
        code: "revalidation-failed",
        message: presentationText("coordinatePointConversion.revalidation.documentChanged")
      }, current.editor.document.version));
      return;
    }
    const canvasRequest = {
      ...current.request,
      canvasBasePick: true,
      ...(current.request.origin === "source" && sourceStatementIndex !== undefined ? {
        sourceTarget: {
          sourceStatementIndex,
          normalizedSource: revalidated.snapshot.proof.normalizedSource,
          hostDocumentUri: String(canonicalVscodeDocumentId(current.editor.document.uri))
        }
      } : {}),
      ...(current.request.origin === "canvas" && current.canvasTargetSources
        ? { targetIds: current.canvasTargetSources.map((target) => target.runtimeElementId),
            selectionGeneration: current.canvasEndpoint?.selectionGeneration }
        : {})
    };
    startCanvasRequest(canvasRequest, current.editor, endpoint, current.canvasTargetSources);
  };

  const startNative = async (
    mode: "xy" | "angle-distance",
    origin: CoordinatePointConversionSessionOrigin,
    targetIds: readonly string[],
    editor: vscode.TextEditor,
    snapshot?: NonNullable<Awaited<ReturnType<NuiRuntimeEvaluationService["evaluateCurrent"]>>>,
    canvasEndpoint: CoordinatePointConversionCanvasEndpoint | null = null,
    canvasTargetSources: readonly CoordinatePointConversionCanvasTarget[] | null = null,
    sourceStatementIndex?: number
  ): Promise<void> => {
    if (origin === "canvas" && !currentCanvasAdmission(canvasEndpoint)) return;
    cancelActiveRequest();
    const currentSnapshot = snapshot ?? await runtimeSnapshotFor(editor);
    if (origin === "canvas" && !currentCanvasAdmission(canvasEndpoint)) return;
    const canonical = canonicalDocumentFor(currentSnapshot);
    const requestTargetIds = origin === "canvas"
      ? canvasTargetSources?.map((target) => target.runtimeElementId) ?? []
      : targetIds;
    const initialRequest: CoordinatePointConversionStartRequest = {
      type: "coordinatePointConversionStart" as const,
      requestId: nextRequestId++,
      documentUri: documentKey(editor.document),
      documentVersion: editor.document.version,
      mode,
      targetIds: [...requestTargetIds],
      origin
    };
    if (!currentSnapshot || !canonical || editor.document.version !== initialRequest.documentVersion) {
      const reason: CoordinatePointConversionSkip["reason"] = {
        code: "revalidation-failed",
        message: presentationText("coordinatePointConversion.revalidation.evaluationUnavailable")
      };
      presentResult(rejectedResultFor(initialRequest, reason, editor.document.version));
      return;
    }

    const resolvedCanvasTargets = origin === "canvas"
      ? resolveCanvasTargetIdsFor(canvasTargetSources ?? [], currentSnapshot, displayLanguageFor())
      : null;
    if (resolvedCanvasTargets?.status === "rejected") {
      presentResult(rejectedResultFor(initialRequest, resolvedCanvasTargets.reason, editor.document.version));
      return;
    }
    const resolvedTargetIds = resolvedCanvasTargets?.status === "resolved"
      ? resolvedCanvasTargets.targets.map((target) => target.elementId)
      : targetIds;
    const request: CoordinatePointConversionStartRequest = {
      ...initialRequest,
      targetIds: [...resolvedTargetIds]
    };
    const started = startCoordinatePointConversionSession({
      requestId: request.requestId,
      documentUri: request.documentUri,
      documentVersion: request.documentVersion,
      mode,
      origin,
      targetIds: resolvedTargetIds,
      snapshot: { document: canonical, evaluation: currentSnapshot.evaluation }
    });
    if (started.status === "rejected") {
      presentResult(rejectedResultFor(request, started.reason, editor.document.version));
      return;
    }
    const native: ActiveNativeRequest = {
      editor,
      request,
      session: started.session,
      selection: editor.selection,
      sourceAdmission: origin === "source" ? { document: editor.document, epoch: sourceInteractionEpoch } : null,
      sourceStatementIndex,
      openingCanvas: false,
      canvasEndpoint,
      canvasTargetSources: origin === "canvas" ? canvasTargetSources ?? [] : null
    };
    activeNativeRequest = native;
    const displayLanguage = displayLanguageFor();
    const translator = coordinatePointConversionTranslatorFor(displayLanguage);
    try {
      const selected = await nativeShowQuickPick(nativeQuickPickItemsFor(started.session, displayLanguage), {
        placeHolder: mode === "xy"
          ? translator("coordinatePointConversion.picker.xyPlaceholder")
          : translator("coordinatePointConversion.picker.anglePlaceholder"),
        matchOnDescription: true,
        matchOnDetail: true
      });
      if (activeNativeRequest !== native || !selected) return;
      if (selected.kind === "canvas") await handoffToCanvasPick(native);
      else await applyNativeBase(native, selected.baseKey);
    } finally {
      if (activeNativeRequest === native) activeNativeRequest = null;
    }
  };

  const convertModuleCoordinate = async (
    editor: vscode.TextEditor, raw: string, authority: ModuleSourceAuthority,
    owner:NonNullable<ReturnType<typeof moduleAbsoluteCoordinateAt>>,mode:CoordinatePointConversionMode,stillCurrent:()=>boolean
  ): Promise<void> => {
    const { compiled } = authority;
    const version = editor.document.version;
    const current = () => stillCurrent() && authority.isCurrent() && editor.document.getText() === raw;
    const saved = async () => {
      try { return current() && await authority.savedDependenciesAreCurrent() && current(); }
      catch { return false; }
    };
    const report = (key: Parameters<typeof presentationText>[0]) => {
      if (stillCurrent()) presentWithoutWaiting(() => vscode.window.showErrorMessage(presentationText(key)));
    };
    if (!isLastGoodDslDocument(compiled)) return report("coordinatePointConversion.revalidation.evaluationUnavailable");
    const transport: RustEvaluationTransport = input =>
      rustProcessOwner.get().request(input) as Promise<EvaluationPayload>;
    try {
      if (!await saved()) return report("coordinatePointConversion.revalidation.staleEvaluation");
      const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      if (!prepared.rustEligible) return report("coordinatePointConversion.revalidation.evaluationUnavailable");
      const evaluation = await evaluatePreparedRust(prepared, transport);
      if (!await saved()) return report("coordinatePointConversion.revalidation.staleEvaluation");
      const conversion = moduleCoordinateConversionFor({
        document: { sourceText: normalizedSourceFor(raw), doc: compiled, docText: compiled.spans.sourceMap.source,
          diagnostics: compiled.diagnostics, bindingIssueDiagnostics: compiled.bindingIssueDiagnostics ?? [],
          typedDependencyGraph: compiled.typedDependencyGraph },
        evaluation
      },owner,mode);
      if (!conversion) return report("coordinatePointConversion.revalidation.evaluationUnavailable");
      if (!conversion.bases.length) return report("coordinatePointConversion.revalidation.moduleBaseMismatch");
      const selected = await nativeShowQuickPick(conversion.bases.map(({ text }) => ({
        label: text, kind: "base" as const, baseKey: text,
        description: presentationText("coordinatePointConversion.picker.legalCandidate")
      })), {
        placeHolder:presentationText(mode==="xy"?"coordinatePointConversion.picker.xyPlaceholder":"coordinatePointConversion.picker.anglePlaceholder"),
        matchOnDescription: true, matchOnDetail: true
      });
      if (!selected) return;
      if (!await saved()) return report("coordinatePointConversion.revalidation.staleEvaluation");
      const plan = conversion.plan(selected.baseKey);
      if (!plan) return report("coordinatePointConversion.revalidation.moduleBaseMismatch");
      const proof = await proveCoordinateOffsetConversion(plan.proof, transport, current);
      if (!await saved()) return report("coordinatePointConversion.revalidation.staleEvaluation");
      if(typeof proof==="string"&&proof!=="proven")return report(proof==="stale"
        ?"coordinatePointConversion.revalidation.staleEvaluation"
        :proof==="rust-unavailable"?"coordinatePointConversion.revalidation.evaluationUnavailable"
        :"coordinatePointConversion.revalidation.runtimeMismatch");
      if(typeof proof!=="string"){
        const confirmation=await confirmApproximatePointSource(proof,displayLanguageFor().toLowerCase().startsWith("ja"),editor,current);
        if(confirmation==="cancelled")return;
        if(confirmation==="stale"||!await saved())return report("coordinatePointConversion.revalidation.staleEvaluation");
      }
      if (!await applySourceLineSplices(editor, version, raw, [plan.splice])) {
        return report("coordinatePointConversion.revalidation.documentChanged");
      }
      presentWithoutWaiting(() => vscode.window.showInformationMessage(coordinatePointConversionTranslatorFor(displayLanguageFor())(
        "coordinatePointConversion.applied", { count: 1 }
      )));
    } catch {
      report(await saved() ? "coordinatePointConversion.revalidation.evaluationUnavailable"
        : "coordinatePointConversion.revalidation.staleEvaluation");
    }
  };

  const convertFromSource = async (mode: "xy" | "angle-distance", ticket?: PolarConversionTicket): Promise<void> => {
    const editor = vscode.window.activeTextEditor;
    if (!isSupportedSourceEditor(editor)||editor.selections.length!==1) return;
    const document = editor.document;
    if (!vscode.workspace.textDocuments.includes(document)) return;
    const version = document.version;
    const caret = editor.selection.active,anchor=editor.selection.anchor;
    sourceInteractionEpoch += 1;
    activeNativeRequest = null;
    const admission = { editor, document };
    pendingSource = admission;
    const stillCurrent = (): boolean =>
      !disposed && pendingSource === admission && vscode.window.activeTextEditor === editor &&
      isSupportedSourceEditor(editor) && editor.document === document && document.version === version &&
      vscode.workspace.textDocuments.includes(document) && editor.selections.length===1&&positionEquals(editor.selection.active, caret)&&
      positionEquals(editor.selection.anchor,anchor);

    let current: boolean;
    let resolution: SourceTargetLookup;
    try {
      const session = languageAnalysisSessionFor(document);
      if(!ticket&&readModuleSourceAuthority){
        const authority = readModuleSourceAuthority(document);
        const raw = document.getText();
        const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: authority?.sourceRevision ?? -1 };
        const owner = authority && moduleAbsoluteCoordinateAt(authority.compiled, source,
          normalizedOffsetFromRaw(raw, document.offsetAt(caret)),normalizedOffsetFromRaw(raw,document.offsetAt(anchor)));
        if (owner && authority) {
          await convertModuleCoordinate(editor,raw,authority,owner,mode,stillCurrent);
          return;
        }
      }
      const directConversion = mode === "xy" ? sourceToOffset : sourceToPolar;
      if (ticket && !directConversion) return;
      if (directConversion) {
        // A proven absolute point keeps the established picker. A direct
        // Source Refactor ticket must never fall through to that picker.
        const raw = document.getText();
        if (session.getSource() !== raw) session.replaceSource(raw);
        const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: session.getSourceRevision() };
        const snapshot = currentCompiledSemanticSnapshotFor(session, source);
        const position = normalizedOffsetFromRaw(raw, document.offsetAt(caret));
        const absolute = !!snapshot && sourceCoordinateRefactorsAt(snapshot.compiled, source, position,normalizedOffsetFromRaw(raw,document.offsetAt(anchor))).absolute;
        if (!stillCurrent() || document.getText() !== raw) return;
        const polarAuthority=mode==="angle-distance"&&!ticket&&!absolute?readModuleSourceAuthority?.(document):undefined;
        const pointCompiled=polarAuthority?.compiled??snapshot?.compiled;
        const point=pointCompiled&&sourcePointConversionAvailabilityAt(
          {...source,sourceRevision:polarAuthority?.sourceRevision??source.sourceRevision},pointCompiled,position);
        const directlyEditable=mode==="xy"?!absolute:!!point&&(point.construction==="offset"||point.construction==="coordinate"&&!point.absolute);
        if (ticket || directlyEditable) {
          const direct = await directConversion(editor, stillCurrent, ticket);
          if (ticket || direct !== "not-relative-coordinate" || !stillCurrent()) return;
        }
      }
      resolution = await sourceTargetResolutionFor(
        editor,
        session,
        runtimeEvaluation,
        stillCurrent,
        mode === "angle-distance" && sourceToPolar !== undefined,
        graphAuthorityFor?.(document) ?? undefined
      );
      current = stillCurrent();
    } finally {
      if (pendingSource === admission) pendingSource = null;
    }
    if (!current || resolution.status === "rejected") {
      if (disposed || (pendingSource !== null && pendingSource !== admission)) return;
      const message = !current || resolution.status !== "rejected"
        ? "coordinatePointConversion.revalidation.documentChanged" : resolution.message;
      presentWithoutWaiting(() => vscode.window.showErrorMessage(presentationText(message)));
      return;
    }
    const target = resolution.target;
    await startNative(mode, "source", [target.targetId], editor, target.snapshot, null, null, target.sourceStatementIndex);
  };

  const convertFromCanvas = (mode: "xy" | "angle-distance"): void => {
    const endpoint = activeCanvasEndpoint();
    if (!endpoint || !currentCanvasAdmission(endpoint)) return;
    const targetSources = endpoint.targetSources();
    if (targetSources.length === 0) return;
    const editor = vscode.window.visibleTextEditors.find((candidate) => sameDocument(candidate.document, endpoint.document));
    if (!editor) return;
    void startNative(mode, "canvas", [], editor, undefined, endpoint, targetSources);
  };

  const commands = [
    vscode.commands.registerCommand(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, () => {
      if (activeCanvasEndpoint()) {
        sourceInteractionEpoch += 1;
        pendingSource = null;
        if (activeNativeRequest?.sourceAdmission) activeNativeRequest = null;
        convertFromCanvas("xy");
      } else return convertFromSource("xy");
    }),
    vscode.commands.registerCommand(VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID, (argument?: unknown) => {
      const ticket = polarConversionTicketFrom(argument);
      if (ticket === "malformed") return;
      if (ticket) return convertFromSource("angle-distance", ticket);
      if (activeCanvasEndpoint()) {
        sourceInteractionEpoch += 1;
        pendingSource = null;
        if (activeNativeRequest?.sourceAdmission) activeNativeRequest = null;
        convertFromCanvas("angle-distance");
      } else return convertFromSource("angle-distance");
    })
  ];
  const activeEditorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
    sourceInteractionEpoch += 1;
    if (activeNativeRequest?.sourceAdmission) {
      const current = activeNativeRequest;
      if (editor !== current.editor && (editor || !current.openingCanvas)) activeNativeRequest = null;
    } else if (activeNativeRequest && (!editor || !sameDocument(editor.document, activeNativeRequest.editor.document))) {
      activeNativeRequest = null;
    }
    if (pendingSource && editor !== pendingSource.editor) pendingSource = null;
    const sent = activeRequest;
    if (sent?.request.origin === "source" && sent.ownedCommitOperationId === null && editor &&
        (sent.started ? editor.document !== sent.editor.document : editor !== sent.editor)) {
      retireCanvasRequest();
    }
  });
  const selectionListener = vscode.window.onDidChangeTextEditorSelection((event) => {
    if (event.textEditor === vscode.window.activeTextEditor) sourceInteractionEpoch += 1;
    if (event.textEditor === pendingSource?.editor) pendingSource = null;
    if (activeNativeRequest?.request.origin === "source" && event.textEditor === activeNativeRequest.editor &&
        !selectionEquals(event.textEditor.selection, activeNativeRequest.selection)) activeNativeRequest = null;
    const sent = activeRequest;
    if(sent?.request.origin==="source"&&sent.sourceProofInFlight&&sameDocument(event.textEditor.document,sent.editor.document)&&
        (event.textEditor!==sent.editor||!sent.sourceProofSelections||!selectionRosterEquals(event.textEditor.selections,sent.sourceProofSelections))){
      retireCanvasRequest();
      return;
    }
    if (sent?.request.origin === "source" && !sent.started && sent.ownedCommitOperationId === null &&
        event.textEditor === sent.editor && !selectionEquals(event.textEditor.selection, sent.selection)) {
      retireCanvasRequest();
    }
  });
  const handleDocumentChange = (document: vscode.TextDocument): void => {
    runtimeEvaluation.invalidateDocument(documentKey(document));
    if (activeRequest && sameDocument(document, activeRequest.editor.document)) {
      if (activeRequest.ownedCommitOperationId === null) {
        retireCanvasRequest();
      } else if (
        activeRequest.ownedCommitChangeObserved ||
        (activeRequest.ownedCommitSourceText !== null &&
          normalizedSourceFor(document.getText()) !== activeRequest.ownedCommitSourceText)
      ) {
        retireCanvasRequest();
      } else {
        activeRequest.ownedCommitChangeObserved = true;
      }
    }
    if (document === pendingSource?.document) pendingSource = null;
  };
  const handleDocumentClose = (document: vscode.TextDocument): void => {
    runtimeEvaluation.closeDocument(documentKey(document));
    if (activeRequest && sameDocument(document, activeRequest.editor.document)) {
      retireCanvasRequest();
    }
    if (activeNativeRequest && sameDocument(document, activeNativeRequest.editor.document)) {
      activeNativeRequest = null;
    }
    if (document === pendingSource?.document) pendingSource = null;
  };

  const disposable = vscode.Disposable.from(
    ...commands,
    activeEditorListener,
    selectionListener,
    {
      dispose: () => {
        disposed = true;
        activeNativeRequest = null;
        retireCanvasRequest(false);
        runtimeEvaluation.dispose();
        pendingSource = null;
      }
    }
  ) as VscodeCoordinatePointConversionFeature;
  disposable.handleCommitStart = async (document, panel, requestId, operationId, sourceText,sourceBaseReference) => {
    const current = activeRequest;
    if (!current || !current.dispatched || current.endpoint.panel !== panel ||
        !sameDocument(document, current.editor.document) || current.request.requestId !== requestId ||
        (current.ownedCommitOperationId !== null||current.sourceProofInFlight)) return false;
    if ((current.request.origin === "source" &&
        (document !== current.editor.document || !current.started || !sourceCanvasDocumentIsCurrent(current))) ||
        (current.request.origin === "canvas" && !currentCanvasAdmission(current.endpoint))) {
      retireCanvasRequest();
      return false;
    }
    if(current.request.origin==="source"){
      current.sourceProofInFlight=true;
      current.sourceProofSelections=[...current.editor.selections];
      try{
      // This descriptor is only an untrusted selection hint. Rebind it to
      // exactly one legal native base and regenerate the candidate bytes.
      const live=()=>!disposed&&activeRequest===current&&sourceCanvasDocumentIsCurrent(current)&&
        current.sourceProofSelections?.length===1&&selectionRosterEquals(current.editor.selections,current.sourceProofSelections);
      if(typeof sourceBaseReference!=="string"||!sourceBaseReference||!live())return false;
      const authority=readSourceAuthority?.(document);
      if(readSourceAuthority&&!authority)return false;
      const saved=async()=>{
        try{return live()&&(!authority||(authority.isCurrent()&&await authority.savedDependenciesAreCurrent()&&authority.isCurrent()))&&live();}
        catch{return false;}
      };
      if(!await saved())return false;
      const runtime=await runtimeSnapshotFor(current.editor,undefined,()=>!live(),true);
      const canonical=canonicalDocumentFor(runtime),index=current.request.sourceTarget?.sourceStatementIndex;
      if(!runtime||!canonical||index===undefined||!await saved())return false;
      const targetId=runtime.compiled.statementMap.elementIdByStatementIndex.get(index);
      if(!targetId)return false;
      const snapshot={document:canonical,evaluation:runtime.evaluation};
      const bases=coordinatePointConversionBaseCandidates({snapshot,targetIds:[targetId]}).filter(base=>{
        const use=base.usesByTargetId.get(targetId);
        return use&&sourceReferenceText(use.reference,runtime.compiled.stagedRootScalarReferenceRoles)===sourceBaseReference;
      });
      if(bases.length!==1)return false;
      const proposal=planSourceAbsolutePointFromBase(snapshot,targetId,bases[0]!,current.request.mode);
      if(!proposal||proposal.proof.candidate.spans.sourceMap.source!==sourceText)return false;
      const transport:RustEvaluationTransport=input=>rustProcessOwner.get().request(input) as Promise<EvaluationPayload>;
      const proof=await proveCoordinateOffsetConversion(proposal.proof,transport,live);
      if(!await saved()||(typeof proof==="string"&&proof!=="proven"))return false;
      if(typeof proof!=="string"){
        const confirmation=await confirmApproximatePointSource(proof,displayLanguageFor().toLowerCase().startsWith("ja"),current.editor,live,true);
        if(confirmation!=="confirmed"||!await saved())return false;
      }
      if(current.ownedCommitOperationId!==null||!live())return false;
      }finally{current.sourceProofInFlight=false;current.sourceProofSelections=null;}
    }else if(sourceBaseReference!==undefined)return false;
    current.ownedCommitOperationId = operationId;
    current.ownedCommitSourceText = sourceText;
    current.ownedCommitChangeObserved = false;
    return true;
  };
  disposable.handleDocumentChange = handleDocumentChange;
  disposable.handleDocumentClose = handleDocumentClose;
  return disposable;
};

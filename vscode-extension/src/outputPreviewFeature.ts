import { choosePrintCalibration } from "./printCalibrationPicker";
import { evaluatePrintCalibrationPlan } from "./printCalibrationSheet";
import { resolveOutputExportSavePath } from "./outputExportSavePath";
import type { createPrintCalibrationProfiles } from "./printCalibrationProfiles";
import type { PrintCalibrationFactors } from "../../src/output/printCalibration";
import { basename } from "node:path";
import * as vscode from "vscode";
import {
  defaultOutputExportPath,
  isLastGoodDslDocument,
  type LastGoodDslDocument
} from "@nuinuicad/nui-language/document";
import {
  projectDslOutputPreviewRevealRuntimeTarget,
  queryDslOutputPreviewRevealSourceTarget,
  type NormalizedSourceRange
} from "@nuinuicad/nui-language";
import type { OutputPreviewRevealTarget } from "../../src/output/outputPreviewReveal";
import { evaluateOutputPlan } from "../../src/output/outputCore";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type PreparedRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import {
  outputPreviewGraphAuthorityFor,
  outputPreviewRequiresGraph,
  outputPreviewSourceEditingFor,
  sameOutputPreviewGraphAuthority,
  vscodeMultiDocumentGraphSnapshot,
  type VscodeMultiDocumentGraphPublication,
  type VscodeOutputPreviewGraphAuthority
} from "../../src/vscode/multiDocumentGraphTransport";
import { outputPreviewSourceDiagnosticIdentityFor } from "../../src/vscode/outputPreviewDiagnostics";
import { serializeSourceEditingDocument } from "../../src/vscode/multiDocumentRuntimeTransport";
import { outputPreviewCandidateForKey, outputPreviewCandidatesFor } from "../../src/vscode/outputPreviewSelection";
import type {
  ExtensionToVscodeMessage,
  VscodeDocumentChangeReason,
  VscodeToExtensionMessage
} from "../../src/vscode/protocol";
import {
  isVscodeSurfaceCompilerFailure,
  isVscodeSurfaceDiagnosticsPublication,
  isVscodeSurfaceFeedbackIncarnationAcknowledgement,
  isVscodeWebviewReady
} from "../../src/vscode/surfaceFeedbackProtocol";
import { SurfaceFeedbackDiagnostics, type SurfaceFeedbackSession } from "./surfaceFeedbackDiagnostics";
import type {
  VscodeOutputPreviewExportAvailability,
  VscodeOutputPreviewExportRequest,
  VscodeOutputPreviewExportState,
  VscodeOutputPreviewPlanRequest,
  VscodeOutputPreviewRevealResult
} from "../../src/vscode/outputPreviewProtocol";
import type { VscodeWebviewSessionBase } from "../../src/vscode/vscodeWebviewSession";
import type { VscodeMultiDocumentDiagnosticSnapshot } from "./multiDocumentHost";
import type { VscodeOutputPreviewRevealSourceTargetResult } from "./referencePickCommandFeature";
import { normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";
import {
  createOutputPreviewSourceInteractionFeature
} from "./outputPreviewSourceInteractionFeature";
import {
  handoffOutputPreviewHistory,
  type OutputPreviewHistoryDirection
} from "./outputPreviewHistory";
import { outputPreviewTranslatorFor } from "./outputPreviewLocalization";
import type { OutputPreviewExportValidity } from "./outputPreviewExportValidity";
import { webviewPresentationFor } from "./webviewPresentationLocalization";
import type { WebviewEditableFocusAttachment, WebviewEditableFocusWebview } from "./webviewEditableFocusContext";

type OutputPreviewGraphContext = {
  authority: VscodeOutputPreviewGraphAuthority;
  snapshot: VscodeMultiDocumentDiagnosticSnapshot;
  compiled: LastGoodDslDocument;
  prepared: PreparedRustEvaluation;
};

export type OutputPreviewSession = VscodeWebviewSessionBase & {
  surfaceKind: "outputPreview";
  documentUri: string;
  document: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  surfaceFeedbackSession?: SurfaceFeedbackSession;
  disposables: vscode.Disposable[];
  webviewReady: boolean;
  authoritativeDocumentVersion: number | null;
  standaloneSourceRevisionProof: {
    documentVersion: number;
    incarnationId: string;
    sourceRevision: number;
  } | null;
  pendingOpen: { normalizedSourceOffset: number | null } | null;
  pendingReveal: {
    requestId: number;
    documentVersion: number;
    normalizedSourceOffset: number;
    graphAuthority?: VscodeOutputPreviewGraphAuthority;
  } | null;
  inFlightRevealRequestId: number | null;
  latestRevealRequestId: number | null;
  exportAvailability: Omit<VscodeOutputPreviewExportAvailability, "type"> | null;
  inFlightExportRequestId: number | null;
  lastConsumedExportRequest?: { incarnationId: string; requestId: number };
  exportState?: VscodeOutputPreviewExportState;
  lastExportProposalId?: number;
  graphRequired: boolean;
  graphContext: OutputPreviewGraphContext | null;
  graphPublicationSequence: number;
  compilerFailureDocumentVersion?: number;
  compilerFailureMessage?: string;
};

type OutputPreviewRegistry = {
  get: (documentUri: string) => OutputPreviewSession | undefined;
  set: (session: OutputPreviewSession) => void;
  replayGraph: (session: OutputPreviewSession) => void;
  delete: (documentUri: string) => boolean;
  values: () => OutputPreviewSession[];
};

export type OutputPreviewFeatureHost = {
  registry: OutputPreviewRegistry;
  extensionUri: vscode.Uri;
  webviewHtml: (panel: vscode.WebviewPanel) => string;
  postAuthoritativeDocument: (panel: vscode.WebviewPanel, document: vscode.TextDocument) => void;
  postDocumentText: (
    panel: vscode.WebviewPanel,
    sourceText: string,
    documentVersion: number,
    reason: VscodeDocumentChangeReason
  ) => void;
  documentChangeReasonFor: (reason: vscode.TextDocumentChangeReason | undefined) => VscodeDocumentChangeReason;
  documentKey: (document: vscode.TextDocument) => string;
  canonicalDocumentUri: (document: vscode.TextDocument) => string;
  graphSnapshotFor: (document: vscode.TextDocument) => VscodeMultiDocumentDiagnosticSnapshot | null;
  revalidateGraphAuthority: (document: vscode.TextDocument, authority: VscodeOutputPreviewGraphAuthority) => Promise<boolean>;
  sameDocument: (left: vscode.TextDocument, right: vscode.TextDocument) => boolean;
  isOpenDocument: (document: vscode.TextDocument) => boolean;
  visibleEditorFor: (document: vscode.TextDocument) => vscode.TextEditor | undefined;
  isNormalizedRangeSafe: (document: vscode.TextDocument, range: NormalizedSourceRange) => boolean;
  requestRustEvaluation: (
    input: Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }> ["input"]
  ) => Promise<EvaluationPayload>;
  exportValidity: OutputPreviewExportValidity;
  printCalibrationProfiles: ReturnType<typeof createPrintCalibrationProfiles>;
  readPrintCalibrationSource: () => Promise<string>;
  exportOutput: (request: {
    path: string;
    payload: VscodeOutputPreviewExportRequest["payload"];
    pdfCalibration?: PrintCalibrationFactors;
  }) => Promise<void>;
  activeNuiTextEditorForCommand: () => vscode.TextEditor | undefined;
  outputPreviewRevealSourceTargetForEditor: (
    editor: vscode.TextEditor
  ) => VscodeOutputPreviewRevealSourceTargetResult;
  activeCanvasDocumentForOpenCommand: () => vscode.TextDocument | null;
  isOutputPreviewTabActive: () => boolean;
  attachWebviewEditableFocus?: (webview: WebviewEditableFocusWebview) => WebviewEditableFocusAttachment;
  displayLanguageFor?: () => string;
  surfaceFeedbackDiagnostics?: SurfaceFeedbackDiagnostics;
};

export type OutputPreviewFeature = vscode.Disposable & {
  openForDocument: (
    document: vscode.TextDocument,
    normalizedSourceOffset: number | null,
    preserveFocus?: boolean
  ) => OutputPreviewSession;
  activeSessionForOpenCommand: () => OutputPreviewSession | null;
  disposeSession: (session: OutputPreviewSession) => void;
  refreshExportState: (session: OutputPreviewSession) => void;
  refreshExportContext: () => void;
};

/**
 * Owns the Output Preview Extension Host lifecycle, commands, and Webview
 * routing. The Extension Host composition root supplies only shared registry,
 * document, and Rust-process adapters.
 */
export const registerOutputPreviewFeature = (host: OutputPreviewFeatureHost): OutputPreviewFeature => {
  type OutputPreviewViewportAction = "outputPreviewFit" | "outputPreviewResetView";
  let nextRevealRequestId = 1;
  let lastActiveSession: OutputPreviewSession | null = null;

  const displayLanguage = (): string => {
    if (host.displayLanguageFor) return host.displayLanguageFor();
    try {
      return vscode.env?.language ?? "en";
    } catch {
      return "en";
    }
  };

  const invalidateIncarnationReadiness = (session: OutputPreviewSession): void => {
    // Graph publications still reach a previously initialized hidden webview.
    // Only its proof of current authoritative document hydration has expired.
    session.authoritativeDocumentVersion = null;
    session.standaloneSourceRevisionProof = null;
    // Keep a request not yet delivered. A result for the old renderer cannot focus this tab.
    session.inFlightRevealRequestId = null;
  };

  const challengeIncarnation = (session: OutputPreviewSession): void => {
    const feedbackSession = session.surfaceFeedbackSession;
    const challengeId = feedbackSession && host.surfaceFeedbackDiagnostics?.beginIncarnationChallenge(feedbackSession);
    if (!challengeId) return;
    invalidateIncarnationReadiness(session);
    refreshExportState(session);
    void session.panel.webview.postMessage({
      type: "surfaceFeedbackIncarnationChallenge",
      challengeId
    } satisfies ExtensionToVscodeMessage);
  };

  const synchronizeVisibility = (session: OutputPreviewSession): void => {
    const feedback = session.surfaceFeedbackSession;
    const visible = session.panel.visible;
    if (!feedback || !host.surfaceFeedbackDiagnostics?.setVisible(feedback, visible)) return;
    if (visible) challengeIncarnation(session);
    else invalidateIncarnationReadiness(session);
  };

  const activeSession = (): OutputPreviewSession | null => {
    if (!host.isOutputPreviewTabActive()) return null;
    const current = host.registry.values().find((candidate) => candidate.panel.active);
    if (current) {
      lastActiveSession = current;
      return current;
    }
    const remembered = lastActiveSession;
    return remembered &&
      host.registry.get(remembered.documentUri) === remembered &&
      remembered.panel.visible
      ? remembered
      : null;
  };

  const activeSessionForOpenCommand = (): OutputPreviewSession | null =>
    host.isOutputPreviewTabActive() ? activeSession() : null;

  const graphContextFor = (session: OutputPreviewSession): OutputPreviewGraphContext | null => {
    const context = session.graphContext;
    return context && host.graphSnapshotFor(session.document) === context.snapshot ? context : null;
  };

  const actionAuthorityIsCurrent = (
    session: OutputPreviewSession,
    authority: VscodeOutputPreviewGraphAuthority | undefined
  ): boolean => {
    if (host.registry.get(session.documentUri) !== session || !host.isOpenDocument(session.document)) return false;
    if (session.compilerFailureDocumentVersion === session.document.version) return false;
    if (!session.graphRequired) return authority === undefined;
    const context = graphContextFor(session);
    return context !== null && sameOutputPreviewGraphAuthority(context.authority, authority);
  };

  const revalidateActionAuthority = async (
    session: OutputPreviewSession,
    authority: VscodeOutputPreviewGraphAuthority
  ): Promise<boolean> => actionAuthorityIsCurrent(session, authority) &&
    await host.revalidateGraphAuthority(session.document, authority) &&
    actionAuthorityIsCurrent(session, authority);

  const resyncOutputPreview = (session: OutputPreviewSession): void => {
    if (host.registry.get(session.documentUri) !== session || !host.isOpenDocument(session.document)) return;
    session.authoritativeDocumentVersion = null;
    // Revoke the current grant even when the source version will not change.
    refreshExportState(session);
    session.standaloneSourceRevisionProof = null;
    session.pendingReveal = null;
    session.inFlightRevealRequestId = null;
    session.latestRevealRequestId = null;
    host.postAuthoritativeDocument(session.panel, session.document);
    host.registry.replayGraph(session);
  };

  const sourceInteraction = createOutputPreviewSourceInteractionFeature({
    isAuthorityCurrent: (session, authority) => {
      const current = host.registry.get(host.documentKey(session.document));
      return current === session && actionAuthorityIsCurrent(current, authority);
    },
    revalidateAuthority: async (session, authority) => {
      const current = host.registry.get(host.documentKey(session.document));
      return current === session && revalidateActionAuthority(current, authority);
    },
    isOpenDocument: host.isOpenDocument,
    isNormalizedRangeSafe: host.isNormalizedRangeSafe,
    visibleEditorFor: host.visibleEditorFor,
    resyncOutputPreview: (session) => {
      const current = host.registry.get(host.documentKey(session.document));
      if (current?.panel === session.panel) resyncOutputPreview(current);
    }
  });

  const deliverPendingOpen = (session: OutputPreviewSession): void => {
    const pending = session.pendingOpen;
    if (
      !pending ||
      !session.webviewReady ||
      session.authoritativeDocumentVersion !== session.document.version
    ) return;
    session.pendingOpen = null;
    void session.panel.webview.postMessage({
      type: "outputPreviewOpen",
      documentVersion: session.document.version,
      normalizedSourceOffset: pending.normalizedSourceOffset
    } satisfies ExtensionToVscodeMessage);
  };

  const deliverPendingReveal = async (session: OutputPreviewSession): Promise<void> => {
    const pending = session.pendingReveal;
    if (!pending || !session.panel.visible || !session.webviewReady ||
        session.authoritativeDocumentVersion !== session.document.version) return;
    if (
      host.registry.get(session.documentUri) !== session ||
      !host.isOpenDocument(session.document) ||
      pending.documentVersion !== session.document.version ||
      session.latestRevealRequestId !== pending.requestId
    ) {
      session.pendingReveal = null;
      session.inFlightRevealRequestId = null;
      return;
    }
    const graphContext = graphContextFor(session);
    if (session.graphRequired && !graphContext) return;
    if (!sameOutputPreviewGraphAuthority(graphContext?.authority, pending.graphAuthority)) {
      invalidateReveal(session);
      return;
    }
    if (pending.graphAuthority && (
      !await revalidateActionAuthority(session, pending.graphAuthority) ||
      session.pendingReveal !== pending || !session.panel.visible || !session.webviewReady ||
      session.authoritativeDocumentVersion !== pending.documentVersion
    )) return;
    let runtimeTarget: OutputPreviewRevealTarget | undefined;
    if (graphContext) {
      const { compiled, authority } = graphContext;
      const sourceTarget = queryDslOutputPreviewRevealSourceTarget({
        compiled,
        source: { normalizedSource: compiled.spans.sourceMap.source, sourceRevision: authority.rootSourceRevision },
        position: pending.normalizedSourceOffset
      });
      if (sourceTarget.status === "resolved") {
        const target = sourceTarget.target;
        if (target.kind === "group" || target.kind === "geometry" || target.kind === "semantic" || target.kind==="geometrySet") {
          const projected = projectDslOutputPreviewRevealRuntimeTarget({
            target, compiled, moduleGeometryRuntime: compiled.moduleGeometryRuntime, elements: compiled.document.elements
          });
          if (projected.status === "resolved") runtimeTarget = projected.target;
        } else {
          runtimeTarget = target;
        }
      }
    }
    session.pendingReveal = null;
    session.inFlightRevealRequestId = pending.requestId;
    void session.panel.webview.postMessage({
      type: "outputPreviewReveal",
      requestId: pending.requestId,
      documentVersion: pending.documentVersion,
      normalizedSourceOffset: pending.normalizedSourceOffset,
      ...(graphContext ? { graphAuthority: graphContext.authority, runtimeTarget } : {})
    } satisfies ExtensionToVscodeMessage);
  };

  const revealFailureMessageFor = (
    reason: Exclude<VscodeOutputPreviewRevealResult, { status: "resolved" }> ["reason"],
    currentDisplayLanguage: string
  ): string => {
    const translator = outputPreviewTranslatorFor(currentDisplayLanguage);
    if (reason === "no-containing-output") {
      return translator("outputPreview.reveal.no-containing-output");
    }
    if (reason === "evaluation-failed") {
      return translator("outputPreview.reveal.evaluation-failed");
    }
    return translator("outputPreview.reveal.target-unavailable");
  };

  const invalidateReveal = (session: OutputPreviewSession): void => {
    session.pendingReveal = null;
    session.inFlightRevealRequestId = null;
    session.latestRevealRequestId = null;
  };

  const markUnavailable = (
    session: OutputPreviewSession,
    documentVersion: number,
    error: unknown
  ): void => {
    if (host.registry.get(session.documentUri) !== session ||
        !host.isOpenDocument(session.document) ||
        host.documentKey(session.document) !== session.documentUri ||
        session.document.version !== documentVersion) return;
    if (session.compilerFailureDocumentVersion !== undefined &&
        session.compilerFailureDocumentVersion > documentVersion) return;
    const details = error instanceof Error ? error.message : String(error);
    const message = `Unexpected internal compiler failure: ${details}`;
    session.compilerFailureDocumentVersion = documentVersion;
    session.compilerFailureMessage = message;
    session.authoritativeDocumentVersion = null;
    session.standaloneSourceRevisionProof = null;
    session.exportAvailability = null;
    session.graphRequired = true;
    session.graphContext = null;
    invalidateReveal(session);
    session.inFlightExportRequestId = null;
    refreshExportState(session);
    if (session.surfaceFeedbackSession) host.surfaceFeedbackDiagnostics?.markUnavailable(
      session.surfaceFeedbackSession,
      documentVersion,
      { id: "output-preview-unavailable", severity: "error", message: `Output Preview is unavailable because ${message}` }
    );
    const incarnationId = session.surfaceFeedbackSession
      ? host.surfaceFeedbackDiagnostics?.confirmedIncarnationId(session.surfaceFeedbackSession)
      : null;
    if (session.webviewReady && incarnationId) {
      const failure: Extract<ExtensionToVscodeMessage, { type: "surfaceCompilerFailure" }> = {
        type: "surfaceCompilerFailure",
        incarnationId,
        surface: "outputPreview",
        documentUri: host.canonicalDocumentUri(session.document),
        documentVersion,
        message
      };
      void session.panel.webview.postMessage(failure);
    }
  };

  const publishGraph = async (
    session: OutputPreviewSession,
    publication: VscodeMultiDocumentGraphPublication,
    sequence: number
  ): Promise<void> => {
    if (!session.webviewReady) return;
    const document = session.document;
    const hostDocumentUri = host.canonicalDocumentUri(document);
    if (publication.hostDocumentUri !== hostDocumentUri ||
      (publication.documentVersion !== document.version && publication.status !== "unavailable")) return;
    if (publication.status === "unavailable" && publication.documentVersion === document.version) {
      markUnavailable(session, document.version, new Error("The document compiler is unavailable for this Source revision."));
    }
    const outputPreview: NonNullable<VscodeMultiDocumentGraphPublication["outputPreview"]> = { sequence };
    let outputPublication = publication;
    let context: OutputPreviewGraphContext | null = null;
    if (publication.status === "current" && session.graphRequired) {
      const source = normalizedSourceFor(document.getText());
      const authority = outputPreviewGraphAuthorityFor(
        publication, hostDocumentUri, document.version, source
      );
      if (!authority) return;
      const snapshot = host.graphSnapshotFor(document);
      if (!snapshot || snapshot.graphRevision !== authority.graphRevision) return;
      const usesFormalGraph = snapshot.graph.nodes.get(snapshot.graph.rootDocumentId)?.artifact.authoredStatementIds !== undefined;
      if (usesFormalGraph) {
        outputPublication = {
          ...publication,
          graph: vscodeMultiDocumentGraphSnapshot(snapshot.graph, snapshot.graphRevision),
          canvasRuntime: null
        };
      }
      const compiled = snapshot.compiled;
      const dependencyFingerprints: ReadonlyMap<string, string> = snapshot.graph.dependencyFingerprints;
      if (
        snapshot.documentVersion === authority.documentVersion &&
        String(snapshot.graph.rootDocumentId) === authority.hostDocumentUri &&
        snapshot.graph.rootSource.sourceRevision === authority.rootSourceRevision &&
        snapshot.graph.rootSource.normalizedSource === source &&
        publication.graph.dependencyFingerprints.length === dependencyFingerprints.size &&
        publication.graph.dependencyFingerprints.every(({ documentId, savedSourceFingerprint }) =>
          dependencyFingerprints.get(documentId) === savedSourceFingerprint
        )
      ) {
        const selectedErrorDiagnostic = snapshot.diagnostics.find(diagnostic => diagnostic.severity === "error");
        outputPreview.error = selectedErrorDiagnostic?.message;
        const selectedLocation = selectedErrorDiagnostic?.location;
        if (selectedErrorDiagnostic && selectedLocation?.source.kind === "root-current" &&
            (selectedErrorDiagnostic.code !== undefined || selectedErrorDiagnostic.presentation !== undefined) &&
            String(selectedLocation.source.documentId) === authority.hostDocumentUri &&
            selectedLocation.source.sourceRevision === authority.rootSourceRevision &&
            host.isNormalizedRangeSafe(document, selectedLocation.range)) {
          const selectedSourceRevision = selectedLocation.source.sourceRevision;
          const diagnosticIdentity = outputPreviewSourceDiagnosticIdentityFor(
            authority.hostDocumentUri,
            selectedSourceRevision,
            selectedErrorDiagnostic
          );
          const exactSnapshotDiagnostics = snapshot.diagnostics.filter((diagnostic) => {
            const location = diagnostic.location;
            return diagnostic.severity === "error" &&
              (diagnostic.code !== undefined || diagnostic.presentation !== undefined) &&
              location.source.kind === "root-current" &&
              String(location.source.documentId) === authority.hostDocumentUri &&
              location.source.sourceRevision === selectedSourceRevision &&
              location.range.from === selectedLocation.range.from &&
              location.range.to === selectedLocation.range.to &&
              outputPreviewSourceDiagnosticIdentityFor(
                authority.hostDocumentUri,
                location.source.sourceRevision,
                diagnostic
              ) === diagnosticIdentity;
          });
          if (exactSnapshotDiagnostics.length === 1 && exactSnapshotDiagnostics[0] === selectedErrorDiagnostic) {
            outputPreview.errorSourceProvenance = {
              documentUri: authority.hostDocumentUri,
              sourceRevision: selectedLocation.source.sourceRevision,
              range: { ...selectedLocation.range },
              diagnostic: {
                message: selectedErrorDiagnostic.message,
                ...(selectedErrorDiagnostic.code === undefined ? {} : { code: selectedErrorDiagnostic.code }),
                ...(selectedErrorDiagnostic.presentation === undefined ? {} : { presentation: selectedErrorDiagnostic.presentation })
              },
              diagnosticIdentity,
              severity: "error",
              graphAuthority: authority
            };
          }
        }
        if (compiled && isLastGoodDslDocument(compiled)) {
          const runtime = outputPublication.status === "current" ? outputPublication.canvasRuntime : null;
          const graphRuntime = runtime && !runtime.identityOnly ? runtime : null;
          const sourceEditing = graphRuntime?.modulePresentation.sourceEditing ?? serializeSourceEditingDocument(compiled);
          const prepared = graphRuntime?.preparedRustEvaluation ?? prepareRustEvaluation(
            compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex })
          );
          const formalEvaluation = usesFormalGraph ? {
            graphRevision: authority.graphRevision,
            rootDocumentId: authority.hostDocumentUri,
            rootSourceRevision: authority.rootSourceRevision,
            preparedRustEvaluation: prepared
          } : undefined;
          const candidate = { ...outputPreview, sourceEditing, formalEvaluation };
          if (
            snapshot.graph.valid && compiled.moduleRuntimeContext?.graph === snapshot.graph &&
            compiled.moduleRuntimeContext.valid && prepared.rustEligible &&
            sourceEditing?.spans.sourceMap === compiled.spans.sourceMap &&
            sourceEditing.document.elements === compiled.document.elements &&
            prepared.input.elements === compiled.document.elements &&
            outputPublication.status === "current" &&
            outputPreviewSourceEditingFor({ ...outputPublication, outputPreview: candidate })
          ) {
            outputPreview.sourceEditing = sourceEditing;
            if (formalEvaluation) outputPreview.formalEvaluation = formalEvaluation;
            context = { authority, snapshot, compiled, prepared };
          }
        }
      }
    }
    if (context && (
      !await host.revalidateGraphAuthority(document, context.authority) ||
      host.graphSnapshotFor(document) !== context.snapshot
    )) return;
    if (sequence !== session.graphPublicationSequence || host.registry.get(session.documentUri) !== session) return;
    if (session.graphContext?.snapshot !== context?.snapshot) {
      session.exportAvailability = null;
      if (session.graphContext) invalidateReveal(session);
    }
    session.graphContext = context;
    refreshExportState(session);
    void session.panel.webview.postMessage({ ...outputPublication, outputPreview } satisfies ExtensionToVscodeMessage);
    void deliverPendingReveal(session);
  };

  const handlePlanRequest = async (session: OutputPreviewSession, message: VscodeOutputPreviewPlanRequest): Promise<void> => {
    const { requestId, graphAuthority, outputKey } = message;
    const respond = (result: { plan: Awaited<ReturnType<typeof evaluateOutputPlan>> } | { error: string }): void => {
      if (host.registry.get(session.documentUri) !== session) return;
      void session.panel.webview.postMessage({
        type: "outputPreviewPlanResult", requestId, graphAuthority, ...result
      } satisfies ExtensionToVscodeMessage);
    };
    const context = graphContextFor(session);
    const compiled = context?.compiled;
    const candidate = compiled && outputPreviewCandidateForKey(
      outputPreviewCandidatesFor(compiled.spans.sourceMap.source, compiled), outputKey
    );
    if (
      !context || !candidate || session.authoritativeDocumentVersion !== session.document.version ||
      !await revalidateActionAuthority(session, graphAuthority)
    ) {
      respond({ error: "The current Output Preview graph is unavailable." });
      return;
    }
    const result = await evaluateOutputPlan({
      compiledDocument: context.compiled,
      output: candidate.output,
      evaluate: () => evaluatePreparedRust(context.prepared, host.requestRustEvaluation)
    }).then(
      plan => ({ plan }),
      (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })
    );
    if (!await revalidateActionAuthority(session, graphAuthority)) {
      respond({ error: "The Output Preview graph changed during evaluation." });
      return;
    }
    respond(result);
  };

  const handleRevealResult = async (
    session: OutputPreviewSession,
    message: VscodeOutputPreviewRevealResult
  ): Promise<void> => {
    const isInFlight = () => session.panel.visible && session.webviewReady &&
      session.authoritativeDocumentVersion === message.documentVersion &&
      session.inFlightRevealRequestId === message.requestId && session.latestRevealRequestId === message.requestId;
    if (!isInFlight()) return;
    if (
      host.registry.get(session.documentUri) !== session ||
      !host.isOpenDocument(session.document) ||
      message.documentVersion !== session.document.version ||
      !actionAuthorityIsCurrent(session, message.graphAuthority)
    ) return;
    if (message.graphAuthority &&
      (!await revalidateActionAuthority(session, message.graphAuthority) || !isInFlight())) return;
    session.inFlightRevealRequestId = null;
    if (message.status === "failed") {
      if (message.reason !== "stale") {
        void vscode.window.showErrorMessage(revealFailureMessageFor(message.reason, displayLanguage()));
      }
      return;
    }
    session.panel.reveal(vscode.ViewColumn.Beside, false);
  };

  const postExportResult = (
    session: OutputPreviewSession,
    requestId: number,
    status: "saved" | "cancelled" | "failed"
  ): void => {
    void session.panel.webview.postMessage({
      type: "outputPreviewExportResult",
      requestId,
      status
    } satisfies ExtensionToVscodeMessage);
  };

  const postViewportAction = (session: OutputPreviewSession, action: OutputPreviewViewportAction): void => {
    if (!session.webviewReady) return;
    if (action === "outputPreviewFit" && session.authoritativeDocumentVersion !== session.document.version) return;
    void session.panel.webview.postMessage({ type: action } satisfies ExtensionToVscodeMessage);
  };

  const isExportSessionActive = (session: OutputPreviewSession): boolean => {
    if (!session.panel.visible || !host.isOutputPreviewTabActive()) return false;
    if (session.panel.active) return true;
    // The native tab can be current before the panel's view-state event arrives.
    // The tab input identifies the surface type, not which Preview owns it:
    // remembered focus is safe only when no other live Preview could own the tab.
    return lastActiveSession === session && host.registry.values().every((candidate) =>
      candidate === session || (!candidate.panel.active && !candidate.panel.visible)
    );
  };

  // Rendering is only a proposal. The Host publishes a grant for the confirmed
  // renderer once its version and graph are current and the native Source is clean.
  const exportProposalIsCurrent = (session: OutputPreviewSession): boolean => {
    const proposal = session.exportAvailability;
    return session.panel.visible && session.webviewReady && session.document.isDirty === false &&
      session.authoritativeDocumentVersion === session.document.version &&
      proposal?.documentVersion === session.document.version &&
      typeof proposal.outputKey === "string" && proposal.outputKey.length > 0 &&
      (proposal.format === "pdf" || proposal.format === "svg") &&
      !!session.surfaceFeedbackSession &&
      !!host.surfaceFeedbackDiagnostics?.isConfirmedIncarnation(session.surfaceFeedbackSession, proposal.incarnationId) &&
      actionAuthorityIsCurrent(session, proposal.graphAuthority);
  };

  const exportEligibilityMessage = (session: OutputPreviewSession) => {
    if (session.document.isDirty) return "outputPreview.saveSource";
    const validity = session.exportState?.sourceValidity;
    return validity === "error" ? "outputPreview.fixSourceErrors"
      : validity === "pending" ? "outputPreview.checkingSource"
      : validity === "unavailable" ? "outputPreview.sourceValidityUnavailable"
      : "outputPreview.noExportableOutput";
  };

  let lastExportCommandEnabled: boolean | undefined;
  const refreshExportContext = (): void => {
    const session = activeSessionForOpenCommand();
    const enabled = !!session && isExportSessionActive(session) &&
      session.inFlightExportRequestId === null && exportProposalIsCurrent(session) &&
      host.exportValidity.statusFor(session.document) === "valid";
    if (enabled === lastExportCommandEnabled) return;
    lastExportCommandEnabled = enabled;
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.outputPreviewExportAvailable", enabled);
  };

  const refreshExportState = (session: OutputPreviewSession): void => {
    const incarnationId = session.surfaceFeedbackSession
      ? host.surfaceFeedbackDiagnostics?.confirmedIncarnationId(session.surfaceFeedbackSession) ??
        session.exportState?.incarnationId
      : null;
    if (incarnationId && host.registry.get(session.documentUri) === session && host.isOpenDocument(session.document)) {
      const documentVersion = session.document.version;
      const dirty = session.document.isDirty !== false;
      const hasCurrentProposal = exportProposalIsCurrent(session);
      const sourceValidity = hasCurrentProposal ? host.exportValidity.statusFor(session.document, () => {
        if (host.registry.get(session.documentUri) === session && session.panel.visible) refreshExportState(session);
      }) : undefined;
      const acceptedProposalId = sourceValidity === "valid" ? session.exportAvailability!.proposalId : null;
      const previous = session.exportState;
      if (!previous || previous.incarnationId !== incarnationId || previous.documentVersion !== documentVersion ||
          previous.dirty !== dirty || previous.acceptedProposalId !== acceptedProposalId ||
          previous.sourceValidity !== sourceValidity) {
        const state: VscodeOutputPreviewExportState = {
          type: "outputPreviewExportState", incarnationId, documentVersion, dirty, acceptedProposalId,
          ...(sourceValidity !== undefined ? { sourceValidity } : {}),
          sequence: (previous?.sequence ?? 0) + 1
        };
        session.exportState = state;
        void session.panel.webview.postMessage(state satisfies ExtensionToVscodeMessage);
      }
    }
    refreshExportContext();
  };

  const exportRequestIsCurrent = (
    session: OutputPreviewSession,
    message: VscodeOutputPreviewExportRequest
  ): boolean => {
    const availability = session.exportAvailability;
    const payloadMatchesFormat = message.format === "pdf"
      ? message.payload.kind === "print"
      : message.payload.kind === "svg";
    return host.registry.get(session.documentUri) === session
      && payloadMatchesFormat
      && exportProposalIsCurrent(session)
      && host.exportValidity.statusFor(session.document) === "valid"
      && session.exportState?.incarnationId === message.incarnationId
      && session.exportState.sequence === message.exportStateSequence
      && session.exportState.acceptedProposalId === availability?.proposalId
      // The panel's channel and current grant identify this Toolbar request.
      // Native focus is only used when selecting a target for the Palette.
      && host.isOpenDocument(session.document)
      && session.webviewReady
      && session.authoritativeDocumentVersion === session.document.version
      && session.document.version === message.documentVersion
      && availability?.documentVersion === message.documentVersion
      && availability.outputKey === message.outputKey
      && availability.format === message.format
      && sameOutputPreviewGraphAuthority(availability.graphAuthority, message.graphAuthority)
      && actionAuthorityIsCurrent(session, message.graphAuthority);
  };

  const handleExport = async (
    session: OutputPreviewSession,
    message: VscodeOutputPreviewExportRequest
  ): Promise<void> => {
    const translator = outputPreviewTranslatorFor(displayLanguage());
    const consumed = session.lastConsumedExportRequest;
    const alreadyConsumed = consumed?.incarnationId === message.incarnationId && message.requestId <= consumed.requestId;
    if (!Number.isSafeInteger(message.requestId) || message.requestId <= 0 || alreadyConsumed ||
        session.inFlightExportRequestId !== null || !exportRequestIsCurrent(session, message)) {
      postExportResult(session, message.requestId, "failed");
      const reason = host.registry.get(session.documentUri) === session && session.panel.visible
        ? exportEligibilityMessage(session) : "outputPreview.noExportableOutput";
      void vscode.window.showErrorMessage(translator(
        reason === "outputPreview.noExportableOutput" ? "outputPreview.changed" : reason
      ));
      return;
    }
    // Request IDs increase within one incarnation. Consume the ID before
    // awaiting anything; finishing or cancelling must not make it reusable.
    session.lastConsumedExportRequest = { incarnationId: message.incarnationId, requestId: message.requestId };
    session.inFlightExportRequestId = message.requestId;
    refreshExportContext();
    try {
      if ((message.graphAuthority && !await revalidateActionAuthority(session, message.graphAuthority)) ||
        !await host.exportValidity.revalidate(session.document) || !exportRequestIsCurrent(session, message)) {
        postExportResult(session, message.requestId, "failed");
        void vscode.window.showErrorMessage(translator("outputPreview.changed"));
        return;
      }
      const calibration = message.format === "pdf" ? await choosePrintCalibration({
        profiles: host.printCalibrationProfiles,displayLanguage:displayLanguage(),documentPath:session.document.fileName,
        exportSheet: async path => {
          const source = await host.readPrintCalibrationSource();
          const payload = await evaluatePrintCalibrationPlan(source, host.requestRustEvaluation);
          await host.exportOutput({path, payload});
        }
      }) : null;
      if (calibration === undefined) {
        postExportResult(session,message.requestId,"cancelled");
        return;
      }
      if (message.format === "pdf" && ((message.graphAuthority && !await revalidateActionAuthority(session,message.graphAuthority))
        || !await host.exportValidity.revalidate(session.document) || !exportRequestIsCurrent(session,message))) {
        postExportResult(session,message.requestId,"failed");
        void vscode.window.showErrorMessage(translator("outputPreview.changed"));
        return;
      }
      const defaultPath = defaultOutputExportPath({
        outputName:message.outputName,documentPath:session.document.fileName,extension:message.format,
        ...(calibration?{calibrationProfileName:calibration.name}:{})
      });
      const selected = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(defaultPath),
        filters: message.format === "pdf"
          ? { [translator("outputPreview.pdfDocument")]: ["pdf"] }
          : { [translator("outputPreview.svgDocument")]: ["svg"] },
        saveLabel: message.format === "pdf"
          ? translator("outputPreview.exportPdf")
          : translator("outputPreview.exportSvg")
      });
      if (selected && ((message.graphAuthority && !await revalidateActionAuthority(session, message.graphAuthority)) ||
        !await host.exportValidity.revalidate(session.document) || !exportRequestIsCurrent(session, message))) {
        postExportResult(session, message.requestId, "failed");
        void vscode.window.showErrorMessage(translator("outputPreview.changedWhileSaving"));
        return;
      }
      if (!selected) {
        postExportResult(session, message.requestId, "cancelled");
        return;
      }
      if (selected.scheme !== "file") throw new Error(translator("outputPreview.localFileOnly"));
      const path = await resolveOutputExportSavePath({selected,extension:message.format,displayLanguage:displayLanguage(),window:vscode.window});
      if(path===null){
        postExportResult(session,message.requestId,"cancelled");
        return;
      }
      if((message.graphAuthority && !await revalidateActionAuthority(session,message.graphAuthority))||
        !await host.exportValidity.revalidate(session.document)||!exportRequestIsCurrent(session,message)){
        postExportResult(session,message.requestId,"failed");
        void vscode.window.showErrorMessage(translator("outputPreview.changedWhileSaving"));
        return;
      }
      await host.exportOutput({ path, payload: message.payload, ...(calibration?{pdfCalibration:calibration.factors}:{}) });
      postExportResult(session, message.requestId, "saved");
      void vscode.window.showInformationMessage(translator("outputPreview.saved", { fileName: basename(path) }));
    } catch (error) {
      postExportResult(session, message.requestId, "failed");
      void vscode.window.showErrorMessage(
        translator("outputPreview.exportFailed", {
          error: error instanceof Error ? error.message : String(error)
        })
      );
    } finally {
      if (session.inFlightExportRequestId === message.requestId) session.inFlightExportRequestId = null;
      refreshExportState(session);
    }
  };

  const handleRustEvaluationRequest = async (
    session: OutputPreviewSession,
    message: Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }>
  ): Promise<void> => {
    try {
      const payload = await host.requestRustEvaluation(message.input);
      void session.panel.webview.postMessage({ type: "rustEvaluationResponse", id: message.id, payload } satisfies ExtensionToVscodeMessage);
    } catch (error) {
      void session.panel.webview.postMessage({
        type: "rustEvaluationError",
        id: message.id,
        error: error instanceof Error ? error.message : String(error)
      } satisfies ExtensionToVscodeMessage);
    }
  };

  const disposeSession = (session: OutputPreviewSession): void => {
    if (host.registry.get(session.documentUri) !== session) return;
    if (session.surfaceFeedbackSession) host.surfaceFeedbackDiagnostics?.disposeSession(session.surfaceFeedbackSession);
    if (lastActiveSession === session) lastActiveSession = null;
    session.pendingOpen = null;
    invalidateReveal(session);
    host.registry.delete(session.documentUri);
    host.exportValidity.forget(session.document);
    for (const disposable of session.disposables.splice(0)) disposable.dispose();
    refreshExportContext();
  };

  const getOrCreateSession = (
    document: vscode.TextDocument,
    preserveFocus: boolean
  ): OutputPreviewSession => {
    const documentUri = host.documentKey(document);
    const existing = host.registry.get(documentUri);
    if (existing) {
      // reveal() can change native visibility before the view-state callback.
      synchronizeVisibility(existing);
      if (preserveFocus) existing.panel.reveal(vscode.ViewColumn.Beside, true);
      else existing.panel.reveal(vscode.ViewColumn.Beside);
      synchronizeVisibility(existing);
      return existing;
    }

    const panel = vscode.window.createWebviewPanel(
      "nuinuiCAD.outputPreview",
      outputPreviewTranslatorFor(displayLanguage())("outputPreview.panelTitle", {
        document: basename(document.fileName)
      }),
      preserveFocus
        ? { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }
        : vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(host.extensionUri, "dist")]
      }
    );
    panel.webview.html = host.webviewHtml(panel);
    let graphRequired = false;
    let initialCompilerFailure: unknown;
    try {
      graphRequired = outputPreviewRequiresGraph(document.getText());
    } catch (error) {
      initialCompilerFailure = error;
    }
    const session: OutputPreviewSession = {
      documentUri,
      surfaceKind: "outputPreview",
      document,
      panel,
      ...(host.surfaceFeedbackDiagnostics
        ? { surfaceFeedbackSession: host.surfaceFeedbackDiagnostics.createSession("outputPreview", documentUri, panel.visible) }
        : {}),
      disposables: [],
      webviewReady: false,
      authoritativeDocumentVersion: null,
      standaloneSourceRevisionProof: null,
      pendingOpen: null,
      pendingReveal: null,
      inFlightRevealRequestId: null,
      latestRevealRequestId: null,
      exportAvailability: null,
      inFlightExportRequestId: null,
      graphRequired,
      graphContext: null,
      graphPublicationSequence: 0,
      ...(initialCompilerFailure === undefined ? {} : {
        compilerFailureDocumentVersion: document.version,
        compilerFailureMessage: `Unexpected internal compiler failure: ${initialCompilerFailure instanceof Error ? initialCompilerFailure.message : String(initialCompilerFailure)}`
      }),
      receiveMultiDocumentGraphPublication: publication => {
        const sequence = ++session.graphPublicationSequence;
        void publishGraph(session, publication, sequence).catch((error: unknown) => {
          if (publication.documentVersion !== null) markUnavailable(session, publication.documentVersion, error);
        });
      }
    };
    host.registry.set(session);
    if (initialCompilerFailure !== undefined) markUnavailable(session, document.version, initialCompilerFailure);
    if (panel.active) lastActiveSession = session;

    session.disposables.push(vscode.workspace.onDidChangeTextDocument((event) => {
      if (!host.sameDocument(event.document, session.document)) return;
      if (event.contentChanges.length === 0) {
        refreshExportState(session);
        return;
      }
      session.authoritativeDocumentVersion = null;
      session.standaloneSourceRevisionProof = null;
      session.exportAvailability = null;
      session.graphContext = null;
      invalidateReveal(session);
      refreshExportState(session);
      let sourceText: string | undefined;
      let nextGraphRequired: boolean;
      try {
        sourceText = event.document.getText();
        nextGraphRequired = outputPreviewRequiresGraph(sourceText);
      } catch (error) {
        markUnavailable(session, event.document.version, error);
        if (sourceText !== undefined) {
          host.postDocumentText(panel, sourceText, event.document.version, host.documentChangeReasonFor(event.reason));
        }
        return;
      }
      session.graphRequired = nextGraphRequired;
      if (session.compilerFailureDocumentVersion !== undefined &&
          session.compilerFailureDocumentVersion < event.document.version) {
        session.compilerFailureDocumentVersion = undefined;
        session.compilerFailureMessage = undefined;
      }
      host.postDocumentText(panel, sourceText, event.document.version, host.documentChangeReasonFor(event.reason));
    }));
    session.disposables.push(vscode.workspace.onDidSaveTextDocument((document) => {
      if (host.sameDocument(document, session.document)) refreshExportState(session);
    }));
    refreshExportContext();
    session.disposables.push(panel.webview.onDidReceiveMessage(async (message: VscodeToExtensionMessage) => {
      if (isVscodeSurfaceCompilerFailure(message)) {
        if (message.surface !== "outputPreview" ||
            !session.surfaceFeedbackSession ||
            !host.surfaceFeedbackDiagnostics?.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            message.documentUri !== host.canonicalDocumentUri(session.document) ||
            message.documentVersion !== session.document.version ||
            host.registry.get(session.documentUri) !== session ||
            !host.isOpenDocument(session.document)) return;
        markUnavailable(session, message.documentVersion, new Error(message.message));
        return;
      }
      if (isVscodeSurfaceDiagnosticsPublication(message)) {
        if (
          message.surface !== "outputPreview" ||
          host.registry.get(session.documentUri) !== session ||
          !session.surfaceFeedbackSession ||
          !host.surfaceFeedbackDiagnostics?.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
          !host.isOpenDocument(session.document) ||
          session.authoritativeDocumentVersion !== message.documentVersion ||
          session.document.version !== message.documentVersion ||
          (message.graphAuthority && message.graphAuthority.documentVersion !== message.documentVersion)
        ) return;
        if (message.graphAuthority) {
          if (!actionAuthorityIsCurrent(session, message.graphAuthority)) return;
        } else if (!session.graphRequired) {
          if (!actionAuthorityIsCurrent(session, undefined)) return;
        } else if (graphContextFor(session) !== null ||
          message.diagnostics.some((diagnostic) => diagnostic.id !== "output-preview-unavailable")) {
          return;
        }
        if (session.surfaceFeedbackSession) {
          host.surfaceFeedbackDiagnostics?.accept(session.surfaceFeedbackSession, message);
        }
        return;
      }
      if (isVscodeWebviewReady(message)) {
        if (host.registry.get(session.documentUri) !== session || !panel.visible || !session.surfaceFeedbackSession ||
            host.surfaceFeedbackDiagnostics?.isRetiredIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        challengeIncarnation(session);
        return;
      }
      if (isVscodeSurfaceFeedbackIncarnationAcknowledgement(message)) {
        if (!session.surfaceFeedbackSession || !panel.visible) return;
        const surfaceFeedbackDiagnostics = host.surfaceFeedbackDiagnostics;
        if (!surfaceFeedbackDiagnostics) return;
        const confirmation = surfaceFeedbackDiagnostics.confirmIncarnation(session.surfaceFeedbackSession, message);
        if (!confirmation) return;
        session.webviewReady = true;
        session.authoritativeDocumentVersion = null;
        session.standaloneSourceRevisionProof = null;
        if (confirmation === "new") {
          session.exportAvailability = null;
          session.lastExportProposalId = undefined;
        }
        refreshExportState(session);
        if (session.pendingReveal) session.inFlightRevealRequestId = null;
        else invalidateReveal(session);
        void panel.webview.postMessage({
          type: "webviewPresentation",
          presentation: webviewPresentationFor(displayLanguage())
        } satisfies ExtensionToVscodeMessage);
        const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
        if (incarnationId && session.compilerFailureDocumentVersion === session.document.version && session.compilerFailureMessage) {
          const failure: Extract<ExtensionToVscodeMessage, { type: "surfaceCompilerFailure" }> = {
            type: "surfaceCompilerFailure",
            incarnationId,
            surface: "outputPreview",
            documentUri: host.canonicalDocumentUri(session.document),
            documentVersion: session.document.version,
            message: session.compilerFailureMessage
          };
          void panel.webview.postMessage(failure);
        }
        host.postAuthoritativeDocument(panel, session.document);
        host.registry.replayGraph(session);
        return;
      }
      if (message.type === "webviewAuthoritativeDocumentReady") {
        if (!panel.visible || !session.webviewReady || !session.surfaceFeedbackSession ||
            !host.surfaceFeedbackDiagnostics?.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            host.registry.get(session.documentUri) !== session ||
            !host.isOpenDocument(session.document) ||
            message.documentVersion !== session.document.version) return;
        if (!session.graphRequired && Number.isSafeInteger(message.sourceRevision) && message.sourceRevision! >= 0) {
          const previousProof = session.standaloneSourceRevisionProof;
          if (previousProof && previousProof.documentVersion === message.documentVersion &&
              previousProof.incarnationId === message.incarnationId &&
              previousProof.sourceRevision !== message.sourceRevision) return;
          session.standaloneSourceRevisionProof = {
            documentVersion: message.documentVersion,
            incarnationId: message.incarnationId,
            sourceRevision: message.sourceRevision!
          };
        }
        if (session.compilerFailureDocumentVersion === message.documentVersion) return;
        if (session.compilerFailureDocumentVersion !== undefined &&
            session.compilerFailureDocumentVersion < message.documentVersion) {
          session.compilerFailureDocumentVersion = undefined;
          session.compilerFailureMessage = undefined;
        }
        session.authoritativeDocumentVersion = message.documentVersion;
        refreshExportState(session);
        deliverPendingOpen(session);
        void deliverPendingReveal(session);
        return;
      }
      if (message.type === "outputPreviewFit" || message.type === "outputPreviewResetView") {
        postViewportAction(session, message.type);
        return;
      }
      if (message.type === "outputPreviewExportAvailability") {
        if (!session.surfaceFeedbackSession || !panel.visible ||
            !host.surfaceFeedbackDiagnostics?.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            !Number.isSafeInteger(message.proposalId) || message.proposalId <= (session.lastExportProposalId ?? 0)) return;
        session.lastExportProposalId = message.proposalId;
        if (message.documentVersion !== session.document.version || !actionAuthorityIsCurrent(session, message.graphAuthority)) {
          session.exportAvailability = null;
        } else {
          session.exportAvailability = message;
        }
        refreshExportState(session);
        return;
      }
      if (message.type === "outputPreviewExportRequest") {
        await handleExport(session, message);
        return;
      }
      if (message.type === "outputPreviewPlanRequest") {
        await handlePlanRequest(session, message);
        return;
      }
      if (message.type === "outputPreviewRevealResult") {
        await handleRevealResult(session, message);
        return;
      }
      if (message.type === "outputPreviewSourceNavigation") {
        await sourceInteraction.handleSourceNavigation(session, message);
        return;
      }
      if (message.type === "outputPreviewPlaceCommit") {
        await sourceInteraction.applyPlaceCommit(session, message);
        return;
      }
      if (message.type === "rustEvaluationRequest") await handleRustEvaluationRequest(session, message);
    }));
    session.disposables.push(panel.onDidChangeViewState(() => {
      synchronizeVisibility(session);
      if (panel.active) lastActiveSession = session;
      refreshExportState(session);
    }));
    const editableFocusAttachment = host.attachWebviewEditableFocus?.(panel.webview);
    if (editableFocusAttachment) session.disposables.push(editableFocusAttachment);
    panel.onDidDispose(() => disposeSession(session));
    return session;
  };

  const openForDocument = (
    document: vscode.TextDocument,
    normalizedSourceOffset: number | null,
    preserveFocus = false
  ): OutputPreviewSession => {
    const session = getOrCreateSession(document, preserveFocus);
    invalidateReveal(session);
    session.pendingOpen = { normalizedSourceOffset };
    deliverPendingOpen(session);
    return session;
  };

  const executeOpen = (): void => {
    const editor = host.activeNuiTextEditorForCommand();
    if (editor) {
      const offset = normalizedOffsetFromRaw(editor.document.getText(), editor.document.offsetAt(editor.selection.active));
      openForDocument(editor.document, offset);
      return;
    }
    const canvasDocument = host.activeCanvasDocumentForOpenCommand();
    if (canvasDocument) {
      openForDocument(canvasDocument, null);
      return;
    }
    void vscode.window.showErrorMessage(
      outputPreviewTranslatorFor(displayLanguage())("outputPreview.requiresSourceOrCanvas")
    );
  };

  const executeRevealInOutputPreview = async (): Promise<void> => {
    const translator = outputPreviewTranslatorFor(displayLanguage());
    const editor = host.activeNuiTextEditorForCommand();
    if (!editor) return;
    const target = host.outputPreviewRevealSourceTargetForEditor(editor);
    if (target.status === "failed") {
      const message = target.reason === "analysis-unavailable"
        ? translator("outputPreview.sourceReveal.analysis-unavailable")
        : target.reason === "source-mismatch"
          ? translator("outputPreview.sourceReveal.source-mismatch")
          : target.reason === "invalid-position"
            ? translator("outputPreview.sourceReveal.invalid-position")
            : translator("outputPreview.sourceReveal.no-target");
      void vscode.window.showErrorMessage(message);
      return;
    }

    const documentVersion = editor.document.version;
    if (!host.isOpenDocument(editor.document)) return;
    if (target.graphAuthority) {
      if (!await host.revalidateGraphAuthority(editor.document, target.graphAuthority)) return;
      const current = host.outputPreviewRevealSourceTargetForEditor(editor);
      if (host.activeNuiTextEditorForCommand() !== editor ||
        current.status !== "resolved" || current.normalizedSourceOffset !== target.normalizedSourceOffset ||
        !sameOutputPreviewGraphAuthority(current.graphAuthority, target.graphAuthority)) return;
    }
    const session = getOrCreateSession(editor.document, true);
    if (
      editor.document.version !== documentVersion ||
      host.registry.get(session.documentUri) !== session ||
      !host.isOpenDocument(session.document)
    ) return;

    const requestId = nextRevealRequestId++;
    session.pendingOpen = null;
    session.pendingReveal = {
      requestId,
      documentVersion,
      normalizedSourceOffset: target.normalizedSourceOffset,
      graphAuthority: target.graphAuthority
    };
    session.latestRevealRequestId = requestId;
    await deliverPendingReveal(session);
  };

  const executeFit = (): void => {
    const session = activeSession();
    if (session) postViewportAction(session, "outputPreviewFit");
  };

  const executeResetView = (): void => {
    const session = activeSession();
    if (session) postViewportAction(session, "outputPreviewResetView");
  };

  const executeClearFocus = (): void => {
    const session = activeSession();
    if (session?.webviewReady && session.authoritativeDocumentVersion === session.document.version) {
      void session.panel.webview.postMessage({ type: "outputPreviewClearFocus" } satisfies ExtensionToVscodeMessage);
    }
  };

  const executeExportCurrent = (): void => {
    const session = activeSessionForOpenCommand();
    if (!session) {
      void vscode.window.showErrorMessage(
        outputPreviewTranslatorFor(displayLanguage())("outputPreview.exportOnlyActive")
      );
      return;
    }
    const grant = session.exportState;
    if (!isExportSessionActive(session) || session.inFlightExportRequestId !== null || !exportProposalIsCurrent(session) ||
        !grant || grant.acceptedProposalId !== session.exportAvailability?.proposalId ||
        host.exportValidity.statusFor(session.document) !== "valid") {
      const reason = exportEligibilityMessage(session);
      void vscode.window.showErrorMessage(outputPreviewTranslatorFor(displayLanguage())(reason));
      return;
    }
    void session.panel.webview.postMessage({
      type: "outputPreviewExport", incarnationId: grant.incarnationId, exportStateSequence: grant.sequence
    } satisfies ExtensionToVscodeMessage);
  };

  const executeHistory = async (direction: OutputPreviewHistoryDirection): Promise<void> => {
    const session = activeSessionForOpenCommand();
    if (!session) return;
    await handoffOutputPreviewHistory(direction, {
      isSessionCurrent: () => host.registry.get(session.documentUri) === session,
      isPanelActive: () => session.panel.active,
      isDocumentOpen: () => host.isOpenDocument(session.document),
      documentVersion: () => session.document.version,
      activateMatchingSource: async () => {
        const editor = host.visibleEditorFor(session.document);
        if (!editor) return false;
        try {
          const activatedEditor = await vscode.window.showTextDocument(session.document, {
            viewColumn: editor.viewColumn,
            preserveFocus: false,
            preview: false
          });
          return host.sameDocument(activatedEditor.document, session.document);
        } catch {
          return false;
        }
      },
      executeNativeHistory: async (nativeDirection) => {
        await vscode.commands.executeCommand(nativeDirection);
      },
      restorePreviewFocus: () => session.panel.reveal(undefined, false)
    });
  };

  const commandDisposables = [
    vscode.commands.registerCommand("nuinuiCAD.openOutputPreview", executeOpen),
    vscode.commands.registerCommand("nuinuiCAD.revealInOutputPreview", executeRevealInOutputPreview),
    vscode.commands.registerCommand("nuinuiCAD.resetOutputPreviewView", executeResetView),
    vscode.commands.registerCommand("nuinuiCAD.fitOutputPreview", executeFit),
    vscode.commands.registerCommand("nuinuiCAD.clearOutputPreviewFocus", executeClearFocus),
    vscode.commands.registerCommand("nuinuiCAD.exportCurrentOutput", executeExportCurrent),
    vscode.commands.registerCommand("nuinuiCAD.outputPreviewUndo", () => executeHistory("undo")),
    vscode.commands.registerCommand("nuinuiCAD.outputPreviewRedo", () => executeHistory("redo"))
  ];

  return {
    activeSessionForOpenCommand,
    openForDocument,
    disposeSession,
    refreshExportState,
    refreshExportContext,
    dispose: () => {
      for (const disposable of commandDisposables) disposable.dispose();
    }
  };
};

import * as vscode from "vscode";
import {
  isVscodeSurfaceDiagnosticsPublication,
  isVscodeCanvasFrameDrawn,
  type VscodeCanvasFeedbackGraphIdentity,
  type VscodeCanvasFrameDrawn,
  type VscodeCanvasFrameIdentity,
  type VscodeSurfaceDiagnosticsPublication,
  type VscodeSurfaceFeedbackDiagnostic
} from "../../src/vscode/surfaceFeedbackProtocol";

export type SurfaceFeedbackSession = {
  readonly id: string;
  readonly surface: "canvas" | "outputPreview";
  readonly documentUri: string;
};

export type SurfaceFeedbackFallbackReasonKey =
  | "surfaceFeedback.fallbackReason.documentNotOpen"
  | "surfaceFeedback.fallbackReason.olderDocumentVersion"
  | "surfaceFeedback.fallbackReason.canvasNoElementId"
  | "surfaceFeedback.fallbackReason.canvasVersionUnconfirmed"
  | "surfaceFeedback.fallbackReason.canvasGraphIdentityMissing"
  | "surfaceFeedback.fallbackReason.canvasGraphStale"
  | "surfaceFeedback.fallbackReason.canvasSourceMapUnavailable"
  | "surfaceFeedback.fallbackReason.canvasElementOwnerMissing"
  | "surfaceFeedback.fallbackReason.canvasElementStatementStale"
  | "surfaceFeedback.fallbackReason.canvasSourceIdentityStale"
  | "surfaceFeedback.fallbackReason.canvasInvalidSourceRange"
  | "surfaceFeedback.fallbackReason.outputVersionUnconfirmed"
  | "surfaceFeedback.fallbackReason.outputNoCurrentSourceSpan"
  | "surfaceFeedback.fallbackReason.outputMultipleSourceSpans"
  | "surfaceFeedback.fallbackReason.outputInvalidCurrentSpan"
  | "surfaceFeedback.fallbackReason.outputGraphStale"
  | "surfaceFeedback.fallbackReason.outputSourceStale"
  | "surfaceFeedback.fallbackReason.outputNoExactSource"
  | "surfaceFeedback.fallbackReason.outputDocumentMismatch";

export type SurfaceFeedbackTextKey =
  | "surfaceFeedback.documentTitle"
  | "surfaceFeedback.noCurrentDiagnostics"
  | "surfaceFeedback.fallbackReason"
  | SurfaceFeedbackFallbackReasonKey
  | "surfaceFeedback.severity.error"
  | "surfaceFeedback.severity.warning"
  | "surfaceFeedback.severity.info"
  | "surfaceFeedback.status.updatingCount"
  | "surfaceFeedback.canvas.label"
  | "surfaceFeedback.outputPreview.label";

export type SurfaceFeedbackText = (key: SurfaceFeedbackTextKey, parameters?: {
  count?: number;
  document?: string;
  reason?: string;
  surface?: string;
}) => string;

export type SurfaceFeedbackSourceProjection =
  | { kind: "source"; uri: string; range: vscode.Range }
  | { kind: "represented" }
  | { kind: "fallback"; reasonKey: SurfaceFeedbackFallbackReasonKey };

export type SurfaceFeedbackSourceLocationResolver = (
  session: SurfaceFeedbackSession,
  publication: VscodeSurfaceDiagnosticsPublication | null,
  diagnostic: VscodeSurfaceFeedbackDiagnostic
) => SurfaceFeedbackSourceProjection;

export const VSCODE_SURFACE_FEEDBACK_SCHEME = "nuinui-surface-feedback";

type SessionState = {
  session: SurfaceFeedbackSession;
  visible: boolean;
  confirmedIncarnationId: string | null;
  lastConfirmedIncarnationId: string | null;
  retiredIncarnationIds: Set<string>;
  outstandingChallengeId: string | null;
  lastPresentationId: number;
  lastPublication: string | null;
  acceptedPublication: VscodeSurfaceDiagnosticsPublication | null;
  diagnostics: readonly VscodeSurfaceFeedbackDiagnostic[];
  canvasUpdate: {
    generation: number;
    documentVersion: number;
    message: string;
    graphIdentity?: VscodeCanvasFeedbackGraphIdentity;
    frameIdentity: VscodeCanvasFrameIdentity | null;
  } | null;
  terminalDiagnostic: VscodeSurfaceFeedbackDiagnostic | null;
  terminalGeneration: number | null;
  surfaceFailure: { documentVersion: number; diagnostic: VscodeSurfaceFeedbackDiagnostic } | null;
};

const sameGraphIdentity = (
  left: VscodeCanvasFeedbackGraphIdentity | undefined,
  right: VscodeCanvasFeedbackGraphIdentity | undefined
): boolean => left === right || Boolean(left && right &&
  left.hostDocumentUri === right.hostDocumentUri &&
  left.graphRevision === right.graphRevision &&
  left.sourceRevision === right.sourceRevision);

const sameFrameIdentity = (left: VscodeCanvasFrameIdentity, right: VscodeCanvasFrameIdentity): boolean =>
  left.documentVersion === right.documentVersion &&
  left.updateGeneration === right.updateGeneration &&
  left.sourceRevision === right.sourceRevision &&
  sameGraphIdentity(left.graphIdentity, right.graphIdentity) &&
  left.evaluationRevision === right.evaluationRevision &&
  left.evaluationRequestRevision === right.evaluationRequestRevision;

export type CanvasUpdateProgress = {
  generation: number;
  documentVersion: number;
  message: string;
};

export class SurfaceFeedbackDiagnostics implements vscode.Disposable {
  private readonly sessions = new Map<string, SessionState>();
  private readonly collection = vscode.languages.createDiagnosticCollection("nuinuiCAD surface feedback");
  private readonly contentChanged = new vscode.EventEmitter<vscode.Uri>();
  private readonly contents = new Map<string, string>();
  private readonly targetUris = new Set<string>();
  private readonly statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 20);
  private readonly providerRegistration: vscode.Disposable;
  private sourceLocationResolver: SurfaceFeedbackSourceLocationResolver = () => ({
    kind: "fallback",
    reasonKey: "surfaceFeedback.fallbackReason.outputNoExactSource"
  });
  private nextSessionId = 1;
  private nextChallengeId = 1;
  private nextCanvasUpdateGeneration = 1;

  constructor(private readonly text: SurfaceFeedbackText = (key, parameters) => {
    const labels: Record<SurfaceFeedbackTextKey, string> = {
      "surfaceFeedback.documentTitle": `${parameters?.surface ?? "Surface"} diagnostics — ${parameters?.document ?? ""}`,
      "surfaceFeedback.noCurrentDiagnostics": "No current surface diagnostics.",
      "surfaceFeedback.fallbackReason": `Source navigation unavailable: ${parameters?.reason ?? ""}`,
      "surfaceFeedback.fallbackReason.documentNotOpen": "The affected Source document is not currently open.",
      "surfaceFeedback.fallbackReason.olderDocumentVersion": "The surface diagnostic belongs to an older Source document version.",
      "surfaceFeedback.fallbackReason.canvasNoElementId": "The Canvas diagnostic has no element ID to resolve to an authored Source statement.",
      "surfaceFeedback.fallbackReason.canvasVersionUnconfirmed": "The Host has not confirmed the current Canvas Source version.",
      "surfaceFeedback.fallbackReason.canvasGraphIdentityMissing": "The Canvas publication has no graph identity for validating its Source owner.",
      "surfaceFeedback.fallbackReason.canvasGraphStale": "The Canvas graph revision no longer matches this diagnostic publication.",
      "surfaceFeedback.fallbackReason.canvasSourceMapUnavailable": "The current graph has no matching compiled Source map for this element.",
      "surfaceFeedback.fallbackReason.canvasElementOwnerMissing": "The current graph has no authored Source owner for this element ID.",
      "surfaceFeedback.fallbackReason.canvasElementStatementStale": "The current element owner has no matching physical Source statement.",
      "surfaceFeedback.fallbackReason.canvasSourceIdentityStale": "The element's document-qualified Source identity is stale or unavailable.",
      "surfaceFeedback.fallbackReason.canvasInvalidSourceRange": "The element's mapped Source range is invalid in the current document.",
      "surfaceFeedback.fallbackReason.outputVersionUnconfirmed": "The Host has not confirmed the current Output Preview Source version.",
      "surfaceFeedback.fallbackReason.outputNoCurrentSourceSpan": "The selected output layout has no current physical Source span.",
      "surfaceFeedback.fallbackReason.outputMultipleSourceSpans": "The Output Preview diagnostic maps to multiple physical Source spans.",
      "surfaceFeedback.fallbackReason.outputInvalidCurrentSpan": "The Output Preview physical Source range is invalid in the current document.",
      "surfaceFeedback.fallbackReason.outputGraphStale": "The Output Preview graph or Source revision no longer matches this physical span.",
      "surfaceFeedback.fallbackReason.outputSourceStale": "The Output Preview physical span belongs to a stale or unavailable Source revision.",
      "surfaceFeedback.fallbackReason.outputNoExactSource": "The selected output has no trustworthy current Source location.",
      "surfaceFeedback.fallbackReason.outputDocumentMismatch": "The diagnostic's Source document does not match the affected Output Preview document.",
      "surfaceFeedback.severity.error": "Error",
      "surfaceFeedback.severity.warning": "Warning",
      "surfaceFeedback.severity.info": "Information",
      "surfaceFeedback.status.updatingCount": `${parameters?.count ?? 0} updating`,
      "surfaceFeedback.canvas.label": "Canvas",
      "surfaceFeedback.outputPreview.label": "Output Preview"
    };
    return labels[key];
  }) {
    this.providerRegistration = vscode.workspace.registerTextDocumentContentProvider(
      VSCODE_SURFACE_FEEDBACK_SCHEME,
      {
        onDidChange: this.contentChanged.event,
        provideTextDocumentContent: (uri) => this.contents.get(uri.toString()) ??
          this.text("surfaceFeedback.noCurrentDiagnostics")
      }
    );
  }

  setSourceLocationResolver(resolver: SurfaceFeedbackSourceLocationResolver): void {
    this.sourceLocationResolver = resolver;
    this.publish();
  }

  refreshSourceLocations(): void {
    this.publish();
  }

  createSession(surface: SurfaceFeedbackSession["surface"], documentUri: string, visible = true): SurfaceFeedbackSession {
    const id = String(this.nextSessionId++);
    const session: SurfaceFeedbackSession = { id, surface, documentUri };
    this.sessions.set(id, {
      session,
      visible,
      confirmedIncarnationId: null,
      lastConfirmedIncarnationId: null,
      retiredIncarnationIds: new Set(),
      outstandingChallengeId: null,
      lastPresentationId: -1,
      lastPublication: null,
      acceptedPublication: null,
      diagnostics: [],
      canvasUpdate: null,
      terminalDiagnostic: null,
      terminalGeneration: null,
      surfaceFailure: null
    });
    this.publish();
    return session;
  }

  setVisible(session: SurfaceFeedbackSession, visible: boolean): boolean {
    const state = this.stateFor(session);
    if (!state || state.visible === visible) return false;
    state.visible = visible;
    if (!visible) {
      state.outstandingChallengeId = null;
      if (state.confirmedIncarnationId) {
        state.lastConfirmedIncarnationId = state.confirmedIncarnationId;
        state.confirmedIncarnationId = null;
      }
    }
    this.publish();
    return true;
  }

  beginIncarnationChallenge(session: SurfaceFeedbackSession): string | null {
    const state = this.stateFor(session);
    if (!state || !state.visible) return null;
    if (state.confirmedIncarnationId) {
      state.lastConfirmedIncarnationId = state.confirmedIncarnationId;
      state.confirmedIncarnationId = null;
    }
    const challengeId = `${session.id}:${this.nextChallengeId++}`;
    state.outstandingChallengeId = challengeId;
    return challengeId;
  }

  confirmIncarnation(
    session: SurfaceFeedbackSession,
    acknowledgement: { challengeId: string; incarnationId: string }
  ): "new" | "same" | null {
    const state = this.stateFor(session);
    if (!state || !state.visible || !acknowledgement.challengeId || !acknowledgement.incarnationId ||
        state.outstandingChallengeId !== acknowledgement.challengeId ||
        state.retiredIncarnationIds.has(acknowledgement.incarnationId)) return null;
    state.outstandingChallengeId = null;
    if (state.confirmedIncarnationId === acknowledgement.incarnationId) return "same";
    if (state.lastConfirmedIncarnationId === acknowledgement.incarnationId) {
      state.confirmedIncarnationId = acknowledgement.incarnationId;
      return "same";
    }

    const previousIncarnationId = state.confirmedIncarnationId ?? state.lastConfirmedIncarnationId;
    if (previousIncarnationId) state.retiredIncarnationIds.add(previousIncarnationId);
    state.confirmedIncarnationId = acknowledgement.incarnationId;
    state.lastConfirmedIncarnationId = acknowledgement.incarnationId;
    state.lastPresentationId = -1;
    state.lastPublication = null;
    // Keep the pending Host generation and real diagnostics. Only renderer-specific proof expires.
    if (state.canvasUpdate) state.canvasUpdate.frameIdentity = null;
    return "new";
  }

  isConfirmedIncarnation(session: SurfaceFeedbackSession, incarnationId: string): boolean {
    return this.stateFor(session)?.confirmedIncarnationId === incarnationId;
  }

  confirmedIncarnationId(session: SurfaceFeedbackSession): string | null {
    return this.stateFor(session)?.confirmedIncarnationId ?? null;
  }

  isRetiredIncarnation(session: SurfaceFeedbackSession, incarnationId: string): boolean {
    return this.stateFor(session)?.retiredIncarnationIds.has(incarnationId) ?? true;
  }

  beginCanvasUpdate(
    session: SurfaceFeedbackSession,
    input: {
      documentVersion: number;
      message: string;
      graphIdentity?: VscodeCanvasFeedbackGraphIdentity;
      forceNewGeneration?: boolean;
    }
  ): CanvasUpdateProgress | null {
    const state = this.stateFor(session);
    if (!state || session.surface !== "canvas" ||
        !Number.isSafeInteger(input.documentVersion) || input.documentVersion < 0 || !input.message) return null;
    if (state.surfaceFailure && input.documentVersion <= state.surfaceFailure.documentVersion) return null;
    if (state.canvasUpdate?.documentVersion === input.documentVersion && !input.forceNewGeneration) {
      if (input.graphIdentity) state.canvasUpdate.graphIdentity = input.graphIdentity;
      state.canvasUpdate.message = input.message;
      this.publish();
      return {
        generation: state.canvasUpdate.generation,
        documentVersion: state.canvasUpdate.documentVersion,
        message: state.canvasUpdate.message
      };
    }
    if (state.surfaceFailure && input.documentVersion > state.surfaceFailure.documentVersion) {
      state.surfaceFailure = null;
    }
    state.canvasUpdate = {
      generation: this.nextCanvasUpdateGeneration++,
      documentVersion: input.documentVersion,
      message: input.message,
      ...(input.graphIdentity ? { graphIdentity: input.graphIdentity } : {}),
      frameIdentity: null
    };
    state.terminalDiagnostic = null;
    state.terminalGeneration = null;
    this.publish();
    return {
      generation: state.canvasUpdate.generation,
      documentVersion: state.canvasUpdate.documentVersion,
      message: state.canvasUpdate.message
    };
  }

  currentCanvasUpdate(session: SurfaceFeedbackSession): CanvasUpdateProgress | null {
    const state = this.stateFor(session);
    const update = state?.canvasUpdate;
    if (!update) return null;
    return { generation: update.generation, documentVersion: update.documentVersion, message: update.message };
  }

  setCanvasUpdateGraphIdentity(
    session: SurfaceFeedbackSession,
    update: Pick<CanvasUpdateProgress, "generation" | "documentVersion">,
    graphIdentity: VscodeCanvasFeedbackGraphIdentity
  ): boolean {
    const state = this.stateFor(session);
    if (!state || state.canvasUpdate?.generation !== update.generation ||
        state.canvasUpdate.documentVersion !== update.documentVersion) return false;
    state.canvasUpdate.graphIdentity = graphIdentity;
    state.canvasUpdate.frameIdentity = null;
    this.publish();
    return true;
  }

  terminateCanvasUpdate(
    session: SurfaceFeedbackSession,
    input: {
      generation: number;
      documentVersion: number;
      diagnostic?: VscodeSurfaceFeedbackDiagnostic;
    }
  ): boolean {
    const state = this.stateFor(session);
    if (!state || state.canvasUpdate?.generation !== input.generation ||
        state.canvasUpdate.documentVersion !== input.documentVersion) return false;
    state.canvasUpdate = null;
    state.terminalDiagnostic = input.diagnostic ?? null;
    state.terminalGeneration = input.generation;
    this.publish();
    return true;
  }

  accept(
    session: SurfaceFeedbackSession,
    publication: VscodeSurfaceDiagnosticsPublication
  ): boolean {
    const state = this.stateFor(session);
    if (!state || publication.surface !== session.surface ||
        !isVscodeSurfaceDiagnosticsPublication(publication) ||
        publication.incarnationId !== state.confirmedIncarnationId ||
        (state.surfaceFailure && publication.documentVersion < state.surfaceFailure.documentVersion)) return false;
    const serialized = JSON.stringify(publication);
    if (publication.presentationId < state.lastPresentationId) return false;
    if (publication.presentationId === state.lastPresentationId) return serialized === state.lastPublication;
    state.lastPresentationId = publication.presentationId;
    state.lastPublication = serialized;
    state.acceptedPublication = publication;
    state.diagnostics = publication.diagnostics;
    if (state.surfaceFailure && publication.documentVersion > state.surfaceFailure.documentVersion) {
      state.surfaceFailure = null;
    }
    const progress = state.canvasUpdate;
    if (session.surface === "canvas" && progress && publication.canvasUpdate?.generation === progress.generation &&
        publication.documentVersion === progress.documentVersion) {
      if (publication.canvasUpdate.outcome === "terminal") {
        // The renderer can receive progress before the graph publication for
        // that generation. Its provisional diagnostics may describe an
        // unavailable presentation even though the Host has a current graph.
        // Only a terminal tied to that graph can consume the update.
        if (!progress.graphIdentity || sameGraphIdentity(progress.graphIdentity, publication.graphIdentity)) {
          state.canvasUpdate = null;
          state.terminalDiagnostic = null;
          state.terminalGeneration = null;
        }
      } else {
        progress.frameIdentity = publication.canvasUpdate.frameIdentity ?? null;
      }
    } else if (session.surface === "canvas" && state.terminalDiagnostic &&
        publication.canvasUpdate?.outcome === "terminal" &&
        publication.canvasUpdate.generation === state.terminalGeneration) {
      state.terminalDiagnostic = null;
      state.terminalGeneration = null;
    }
    this.publish();
    return true;
  }

  completeCanvasUpdate(session: SurfaceFeedbackSession, completion: VscodeCanvasFrameDrawn): boolean {
    if (!isVscodeCanvasFrameDrawn(completion)) return false;
    const state = this.stateFor(session);
    const update = state?.canvasUpdate;
    if (!state || session.surface !== "canvas" || !update ||
        completion.incarnationId !== state.confirmedIncarnationId ||
        state.surfaceFailure?.documentVersion === completion.documentVersion ||
        update.documentVersion !== completion.documentVersion || update.generation !== completion.updateGeneration ||
        !update.frameIdentity || !sameFrameIdentity(update.frameIdentity, {
          documentVersion: completion.documentVersion,
          updateGeneration: completion.updateGeneration,
          sourceRevision: completion.sourceRevision,
          ...(completion.graphIdentity ? { graphIdentity: completion.graphIdentity } : {}),
          evaluationRevision: completion.evaluationRevision,
          evaluationRequestRevision: completion.evaluationRequestRevision
        }) ||
        (update.graphIdentity && !sameGraphIdentity(update.graphIdentity, completion.graphIdentity))) return false;
    state.canvasUpdate = null;
    state.terminalDiagnostic = null;
    state.terminalGeneration = null;
    this.publish();
    return true;
  }

  markUnavailable(
    session: SurfaceFeedbackSession,
    documentVersion: number,
    diagnostic: VscodeSurfaceFeedbackDiagnostic
  ): boolean {
    const state = this.stateFor(session);
    if (!state || !Number.isSafeInteger(documentVersion) || documentVersion < 0 ||
        !diagnostic.id || !diagnostic.message ||
        (state.surfaceFailure && documentVersion < state.surfaceFailure.documentVersion)) return false;
    state.canvasUpdate = null;
    state.terminalDiagnostic = null;
    state.terminalGeneration = null;
    state.diagnostics = [];
    state.surfaceFailure = { documentVersion, diagnostic };
    this.publish();
    return true;
  }

  disposeSession(session: SurfaceFeedbackSession): void {
    if (!this.stateFor(session)) return;
    this.sessions.delete(session.id);
    this.publish();
  }

  dispose(): void {
    this.sessions.clear();
    this.publish();
    this.collection.clear();
    this.collection.dispose();
    this.contentChanged.dispose();
    this.providerRegistration.dispose();
    this.statusItem.dispose();
  }

  private stateFor(session: SurfaceFeedbackSession): SessionState | undefined {
    const state = this.sessions.get(session.id);
    return state?.session === session ? state : undefined;
  }

  private publish(): void {
    const nextDiagnostics = new Map<string, vscode.Diagnostic[]>();
    const nextContents = new Map<string, string>();
    const updatingCanvas = [...this.sessions.values()].filter((state) =>
      state.session.surface === "canvas" && state.visible && state.canvasUpdate !== null
    );
    const fallbackEntries = new Map<string, Array<{
      session: SurfaceFeedbackSession;
      publication: VscodeSurfaceDiagnosticsPublication | null;
      diagnostic: VscodeSurfaceFeedbackDiagnostic;
      reasonKey: SurfaceFeedbackFallbackReasonKey;
    }>>();

    for (const state of this.sessions.values()) {
      const diagnostics = [...state.diagnostics];
      if (state.terminalDiagnostic && !diagnostics.some((item) => item.id === state.terminalDiagnostic?.id)) {
        diagnostics.push(state.terminalDiagnostic);
      }
      if (state.surfaceFailure && !diagnostics.some((item) => item.id === state.surfaceFailure?.diagnostic.id)) {
        diagnostics.push(state.surfaceFailure.diagnostic);
      }
      for (const diagnostic of diagnostics) {
        const projection = this.sourceLocationResolver(state.session, state.acceptedPublication, diagnostic);
        if (projection.kind === "represented") continue;
        if (projection.kind === "source") {
          const projected = new vscode.Diagnostic(
            projection.range,
            diagnostic.message,
            this.severityFor(diagnostic.severity)
          );
          projected.source = this.sourceLabelFor(state.session.surface);
          projected.code = diagnostic.id;
          this.appendDiagnostic(nextDiagnostics, projection.uri, projected);
          continue;
        }
        const uri = this.virtualDocumentUriFor(state.session.surface, state.session.documentUri).toString();
        const entries = fallbackEntries.get(uri) ?? [];
        entries.push({ session: state.session, publication: state.acceptedPublication, diagnostic, reasonKey: projection.reasonKey });
        fallbackEntries.set(uri, entries);
      }
    }

    for (const [uri, entries] of fallbackEntries) {
      const documentUri = entries[0]!.session.documentUri;
      const lines = [this.text("surfaceFeedback.documentTitle", {
        surface: this.surfaceLabelFor(entries[0]!.session.surface),
        document: documentUri
      }), ""];
      for (const entry of entries) {
        const context = entry.publication?.outputIdentity?.outputId
          ? `Output: ${entry.publication.outputIdentity.outputId}${entry.publication.outputIdentity.layoutId
            ? ` · layout: ${entry.publication.outputIdentity.layoutId}`
            : ""}`
          : null;
        if (context) lines.push(context);
        lines.push(`Diagnostic: ${entry.diagnostic.id}`);
        const messageLines = entry.diagnostic.message.split(/\r?\n/);
        const detailLine = `${this.text(this.severityKeyFor(entry.diagnostic.severity))}: ${messageLines[0] ?? ""}`;
        const detailLineIndex = lines.length;
        lines.push(detailLine);
        lines.push(...messageLines.slice(1));
        lines.push(this.text(entry.reasonKey));
        const detailEndLineIndex = detailLineIndex + messageLines.length - 1;
        const finalMessageLine = messageLines.at(-1) ?? "";
        const projected = new vscode.Diagnostic(
          new vscode.Range(detailLineIndex, 0, detailEndLineIndex, Math.max(1, finalMessageLine.length)),
          entry.diagnostic.message,
          this.severityFor(entry.diagnostic.severity)
        );
        projected.source = this.sourceLabelFor(entry.session.surface);
        projected.code = entry.diagnostic.id;
        this.appendDiagnostic(nextDiagnostics, uri, projected);
      }
      nextContents.set(uri, lines.join("\n"));
    }

    for (const state of updatingCanvas) {
      const update = state.canvasUpdate!;
      const uri = this.virtualDocumentUriFor("canvas", state.session.documentUri).toString();
      const lines = nextContents.get(uri)?.split("\n") ?? [this.text("surfaceFeedback.documentTitle", {
        surface: this.surfaceLabelFor(state.session.surface),
        document: state.session.documentUri
      }), ""];
      const line = `Update: ${update.message}`;
      const lineIndex = lines.length;
      lines.push(line);
      nextContents.set(uri, lines.join("\n"));

      const progress = new vscode.Diagnostic(
        new vscode.Range(lineIndex, 0, lineIndex, Math.max(1, line.length)),
        update.message,
        vscode.DiagnosticSeverity.Information
      );
      progress.source = this.sourceLabelFor("canvas");
      progress.code = "canvas-update-progress";
      this.appendDiagnostic(nextDiagnostics, uri, progress);
    }

    const affectedUris = new Set([...this.targetUris, ...nextDiagnostics.keys()]);
    for (const uri of affectedUris) {
      const diagnostics = nextDiagnostics.get(uri);
      if (diagnostics?.length) this.collection.set(vscode.Uri.parse(uri), diagnostics);
      else this.collection.delete(vscode.Uri.parse(uri));
    }
    this.targetUris.clear();
    for (const uri of nextDiagnostics.keys()) this.targetUris.add(uri);

    const contentUris = new Set([...this.contents.keys(), ...nextContents.keys()]);
    for (const uri of contentUris) {
      const previous = this.contents.get(uri);
      const next = nextContents.get(uri);
      if (next === undefined) this.contents.delete(uri);
      else this.contents.set(uri, next);
      if (previous !== next) this.contentChanged.fire(vscode.Uri.parse(uri));
    }

    if (updatingCanvas.length === 0) {
      this.statusItem.hide();
      this.statusItem.text = "";
    } else {
      const message = updatingCanvas.length === 1
        ? updatingCanvas[0]!.canvasUpdate!.message
        : this.text("surfaceFeedback.status.updatingCount", { count: updatingCanvas.length });
      this.statusItem.text = `$(sync~spin) ${message}`;
      this.statusItem.show();
    }
  }

  private appendDiagnostic(target: Map<string, vscode.Diagnostic[]>, uri: string, diagnostic: vscode.Diagnostic): void {
    const diagnostics = target.get(uri) ?? [];
    const key = JSON.stringify([
      diagnostic.source,
      diagnostic.code,
      diagnostic.message,
      diagnostic.severity,
      diagnostic.range.start.line,
      diagnostic.range.start.character,
      diagnostic.range.end.line,
      diagnostic.range.end.character
    ]);
    if (!diagnostics.some((item) => JSON.stringify([
      item.source,
      item.code,
      item.message,
      item.severity,
      item.range.start.line,
      item.range.start.character,
      item.range.end.line,
      item.range.end.character
    ]) === key)) diagnostics.push(diagnostic);
    target.set(uri, diagnostics);
  }

  private virtualDocumentUriFor(surface: SurfaceFeedbackSession["surface"], documentUri: string): vscode.Uri {
    const surfacePath = surface === "canvas" ? "canvas" : "output-preview";
    return vscode.Uri.parse(`${VSCODE_SURFACE_FEEDBACK_SCHEME}:/${surfacePath}/document/${encodeURIComponent(documentUri)}`);
  }

  private sourceLabelFor(surface: SurfaceFeedbackSession["surface"]): string {
    return surface === "canvas"
      ? this.text("surfaceFeedback.canvas.label")
      : this.text("surfaceFeedback.outputPreview.label");
  }

  private surfaceLabelFor(surface: SurfaceFeedbackSession["surface"]): string {
    return surface === "canvas"
      ? this.text("surfaceFeedback.canvas.label")
      : this.text("surfaceFeedback.outputPreview.label");
  }

  private severityFor(severity: VscodeSurfaceFeedbackDiagnostic["severity"]): vscode.DiagnosticSeverity {
    switch (severity) {
      case "error": return vscode.DiagnosticSeverity.Error;
      case "warning": return vscode.DiagnosticSeverity.Warning;
      case "info": return vscode.DiagnosticSeverity.Information;
    }
  }

  private severityKeyFor(severity: VscodeSurfaceFeedbackDiagnostic["severity"]): SurfaceFeedbackTextKey {
    switch (severity) {
      case "error": return "surfaceFeedback.severity.error";
      case "warning": return "surfaceFeedback.severity.warning";
      case "info": return "surfaceFeedback.severity.info";
    }
  }
}

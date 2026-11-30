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

export type SurfaceFeedbackTextKey =
  | "surfaceFeedback.canvas.label"
  | "surfaceFeedback.outputPreview.label"
  | "surfaceFeedback.status.updatingCount"
  | "surfaceFeedback.status.errorCount"
  | "surfaceFeedback.status.warningCount"
  | "surfaceFeedback.status.infoCount"
  | "surfaceFeedback.tooltip.canvas"
  | "surfaceFeedback.tooltip.outputPreview"
  | "surfaceFeedback.tooltip.document"
  | "surfaceFeedback.tooltip.updating";

export type SurfaceFeedbackText = (key: SurfaceFeedbackTextKey, parameters?: { count?: number; document?: string; reason?: string }) => string;

type SessionState = {
  session: SurfaceFeedbackSession;
  visible: boolean;
  confirmedIncarnationId: string | null;
  lastConfirmedIncarnationId: string | null;
  retiredIncarnationIds: Set<string>;
  outstandingChallengeId: string | null;
  lastPresentationId: number;
  lastPublication: string | null;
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

type StatusEntry = {
  session: SurfaceFeedbackSession;
  diagnostics: VscodeSurfaceFeedbackDiagnostic[];
  updating: string | null;
};

const documentName = (documentUri: string): string => {
  const normalized = documentUri.replace(/\\/g, "/");
  const lastSegment = normalized.slice(normalized.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(lastSegment) || documentUri;
  } catch {
    return lastSegment || documentUri;
  }
};

export class SurfaceFeedbackDiagnostics implements vscode.Disposable {
  private readonly sessions = new Map<string, SessionState>();
  private readonly statusItems: Record<SurfaceFeedbackSession["surface"], vscode.StatusBarItem>;
  private nextSessionId = 1;
  private nextChallengeId = 1;
  private nextCanvasUpdateGeneration = 1;

  constructor(private readonly text: SurfaceFeedbackText = (key, parameters) => {
    const labels: Record<SurfaceFeedbackTextKey, string> = {
      "surfaceFeedback.canvas.label": "Canvas",
      "surfaceFeedback.outputPreview.label": "Output Preview",
      "surfaceFeedback.status.updatingCount": `${parameters?.count ?? 0} updating`,
      "surfaceFeedback.status.errorCount": `${parameters?.count ?? 0} errors`,
      "surfaceFeedback.status.warningCount": `${parameters?.count ?? 0} warnings`,
      "surfaceFeedback.status.infoCount": `${parameters?.count ?? 0} notices`,
      "surfaceFeedback.tooltip.canvas": "Canvas",
      "surfaceFeedback.tooltip.outputPreview": "Output Preview",
      "surfaceFeedback.tooltip.document": `Document: ${parameters?.document ?? ""}`,
      "surfaceFeedback.tooltip.updating": `Updating: ${parameters?.reason ?? ""}`
    };
    return labels[key];
  }) {
    this.statusItems = {
      canvas: vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 20),
      outputPreview: vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 19)
    };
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
      diagnostics: [],
      canvasUpdate: null,
      terminalDiagnostic: null,
      terminalGeneration: null,
      surfaceFailure: null
    });
    this.publishSurface(surface);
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
    this.publishSurface(session.surface);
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
      this.publishSurface(session.surface);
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
    this.publishSurface(session.surface);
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
    this.publishSurface(session.surface);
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
    this.publishSurface(session.surface);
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
    state.diagnostics = publication.diagnostics;
    if (state.surfaceFailure && publication.documentVersion > state.surfaceFailure.documentVersion) {
      state.surfaceFailure = null;
    }
    const progress = state.canvasUpdate;
    if (session.surface === "canvas" && progress && publication.canvasUpdate?.generation === progress.generation &&
        publication.documentVersion === progress.documentVersion) {
      if (publication.canvasUpdate.outcome === "terminal") {
        state.canvasUpdate = null;
        state.terminalDiagnostic = null;
        state.terminalGeneration = null;
      } else {
        progress.frameIdentity = publication.canvasUpdate.frameIdentity ?? null;
      }
    } else if (session.surface === "canvas" && state.terminalDiagnostic &&
        publication.canvasUpdate?.outcome === "terminal" &&
        publication.canvasUpdate.generation === state.terminalGeneration) {
      state.terminalDiagnostic = null;
      state.terminalGeneration = null;
    }
    this.publishSurface(session.surface);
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
    this.publishSurface(session.surface);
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
    this.publishSurface(session.surface);
    return true;
  }

  disposeSession(session: SurfaceFeedbackSession): void {
    if (!this.stateFor(session)) return;
    this.sessions.delete(session.id);
    this.publishSurface(session.surface);
  }

  dispose(): void {
    this.sessions.clear();
    this.statusItems.canvas.dispose();
    this.statusItems.outputPreview.dispose();
  }

  private stateFor(session: SurfaceFeedbackSession): SessionState | undefined {
    const state = this.sessions.get(session.id);
    return state?.session === session ? state : undefined;
  }

  private publishSurface(surface: SurfaceFeedbackSession["surface"]): void {
    const entries = [...this.sessions.values()]
      .filter((state) => state.session.surface === surface)
      .map((state): StatusEntry => {
        const diagnostics = [...state.diagnostics];
        if (state.terminalDiagnostic && !diagnostics.some((item) => item.id === state.terminalDiagnostic?.id)) {
          diagnostics.push(state.terminalDiagnostic);
        }
        if (state.surfaceFailure && !diagnostics.some((item) => item.id === state.surfaceFailure?.diagnostic.id)) {
          diagnostics.push(state.surfaceFailure.diagnostic);
        }
        return {
          session: state.session,
          diagnostics,
          updating: surface === "canvas" && state.visible ? state.canvasUpdate?.message ?? null : null
        };
      })
      .filter((entry) => entry.diagnostics.length > 0 || entry.updating !== null);
    const item = this.statusItems[surface];
    if (entries.length === 0) {
      item.hide();
      item.text = "";
      item.tooltip = undefined;
      return;
    }

    const counts = entries.flatMap((entry) => entry.diagnostics)
      .reduce((total, diagnostic) => {
        total[diagnostic.severity] += 1;
        return total;
      }, { error: 0, warning: 0, info: 0 });
    const updatingCount = entries.filter((entry) => entry.updating !== null).length;
    const surfaceLabel = this.text(surface === "canvas" ? "surfaceFeedback.canvas.label" : "surfaceFeedback.outputPreview.label");
    const parts: string[] = [];
    if (updatingCount > 0) {
      const updatingMessage = entries.find((entry) => entry.updating !== null)?.updating;
      parts.push(`$(sync~spin) ${updatingCount === 1 && updatingMessage
        ? updatingMessage
        : this.text("surfaceFeedback.status.updatingCount", { count: updatingCount })}`);
    }
    if (counts.error > 0) parts.push(`$(error) ${this.text("surfaceFeedback.status.errorCount", { count: counts.error })}`);
    if (counts.warning > 0) parts.push(`$(warning) ${this.text("surfaceFeedback.status.warningCount", { count: counts.warning })}`);
    if (counts.info > 0) parts.push(`$(info) ${this.text("surfaceFeedback.status.infoCount", { count: counts.info })}`);
    if (parts.length === 0) parts.push(surfaceLabel);
    const icon = counts.error > 0 ? "$(error)" : counts.warning > 0 ? "$(warning)" : counts.info > 0 ? "$(info)" : "";
    item.text = `${icon ? `${icon} ` : ""}${surfaceLabel} · ${parts.join(" · ")}`;
    item.tooltip = entries.flatMap((entry) => {
      const lines = [
        this.text(surface === "canvas" ? "surfaceFeedback.tooltip.canvas" : "surfaceFeedback.tooltip.outputPreview"),
        this.text("surfaceFeedback.tooltip.document", { document: documentName(entry.session.documentUri) })
      ];
      if (entry.updating !== null) lines.push(this.text("surfaceFeedback.tooltip.updating", { reason: entry.updating }));
      lines.push(...entry.diagnostics.map((diagnostic) => diagnostic.message));
      return lines;
    }).join("\n\n");
    item.show();
  }
}

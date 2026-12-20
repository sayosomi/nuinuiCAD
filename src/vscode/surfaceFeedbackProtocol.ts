import type { CanvasLayerSourceDefault } from "./canvasLayerVisibilityProtocol";
import type { VscodeOutputPreviewGraphAuthority } from "./multiDocumentGraphTransport";

export type VscodeSurfaceFeedbackDiagnostic = {
  id: string;
  severity: "error" | "warning" | "info";
  message: string;
  elementId?: string;
  physicalSpan?: {
    sourceRevision: number;
    segments: readonly { from: number; to: number }[];
  };
  sourceProvenance?: {
    documentUri: string;
    sourceRevision: number;
    kind: "diagnostic" | "related-output";
    diagnosticIdentity?: string;
    outputKey?: string;
    outputId?: string;
    layoutId?: string;
    graphAuthority?: VscodeOutputPreviewGraphAuthority;
  };
};

export type VscodeCanvasFeedbackGraphIdentity = {
  hostDocumentUri: string;
  graphRevision: number;
  sourceRevision: number;
};

export type VscodeCanvasFrameIdentity = {
  documentVersion: number;
  updateGeneration: number;
  sourceRevision: number;
  graphIdentity?: VscodeCanvasFeedbackGraphIdentity;
  evaluationRevision: number;
  evaluationRequestRevision: number;
};

export type VscodeCanvasUpdateProgressStart = {
  type: "canvasUpdateProgress";
  documentVersion: number;
  generation: number;
};

export type VscodeCanvasFrameDrawn = VscodeCanvasFrameIdentity & {
  type: "canvasFrameDrawn";
  incarnationId: string;
  /** Effective authored row defaults from this exact canonical frame, independent of its view overrides. */
  layerSourceDefaults?: readonly CanvasLayerSourceDefault[];
};

export type VscodeWebviewReady = {
  type: "webviewReady";
  incarnationId: string;
};

export type VscodeSurfaceFeedbackIncarnationChallenge = {
  type: "surfaceFeedbackIncarnationChallenge";
  challengeId: string;
};

export type VscodeSurfaceFeedbackIncarnationAcknowledgement = {
  type: "surfaceFeedbackIncarnationAcknowledgement";
  challengeId: string;
  incarnationId: string;
};

export type VscodeSurfaceDiagnosticsPublication = {
  type: "surfaceDiagnosticsPublication";
  incarnationId: string;
  surface: "canvas" | "outputPreview";
  documentVersion: number;
  presentationId: number;
  graphIdentity?: VscodeCanvasFeedbackGraphIdentity;
  graphAuthority?: VscodeOutputPreviewGraphAuthority;
  canvasUpdate?: {
    generation: number;
    outcome?: "terminal";
    frameIdentity?: VscodeCanvasFrameIdentity;
  };
  outputIdentity?: {
    outputKey: string | null;
    kind?: "print" | "svg";
    outputId?: string;
    layoutId?: string;
  };
  diagnostics: readonly VscodeSurfaceFeedbackDiagnostic[];
};

export type VscodeSurfaceOperationFailure = {
  type: "surfaceOperationFailure";
  incarnationId: string;
  documentVersion: number;
  eventId: number;
  message: string;
};

export type VscodeSurfaceCompilerFailure = {
  type: "surfaceCompilerFailure";
  incarnationId: string;
  surface: "canvas" | "outputPreview";
  documentUri: string;
  documentVersion: number;
  message: string;
};

export type VscodeSurfaceCompilerFailureToWebview = VscodeSurfaceCompilerFailure;

export type VscodeSurfaceFeedbackToExtensionMessage =
  | VscodeSurfaceDiagnosticsPublication
  | VscodeSurfaceOperationFailure
  | VscodeSurfaceCompilerFailure
  | VscodeCanvasFrameDrawn;

export const createVscodeSurfaceFeedbackIncarnationId = (): string => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof cryptoApi?.getRandomValues === "function") cryptoApi.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
};

/** Created once by each independently bootstrapped webview module graph. */
export const VSCODE_SURFACE_FEEDBACK_INCARNATION_ID = createVscodeSurfaceFeedbackIncarnationId();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isSafeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

const isNonNegativeSafeInteger = (value: unknown): value is number =>
  isSafeInteger(value) && value >= 0;
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isGraphIdentity = (value: unknown): value is VscodeCanvasFeedbackGraphIdentity =>
  isRecord(value) && typeof value.hostDocumentUri === "string" && value.hostDocumentUri.length > 0 &&
  isNonNegativeSafeInteger(value.graphRevision) && isNonNegativeSafeInteger(value.sourceRevision);

const isCanvasFrameIdentity = (value: unknown): value is VscodeCanvasFrameIdentity =>
  isRecord(value) && isNonNegativeSafeInteger(value.documentVersion) &&
  isNonNegativeSafeInteger(value.updateGeneration) && value.updateGeneration > 0 &&
  isNonNegativeSafeInteger(value.sourceRevision) &&
  (value.graphIdentity === undefined || isGraphIdentity(value.graphIdentity)) &&
  isNonNegativeSafeInteger(value.evaluationRevision) &&
  isNonNegativeSafeInteger(value.evaluationRequestRevision);

export const isVscodeCanvasFrameDrawn = (value: unknown): value is VscodeCanvasFrameDrawn =>
  isRecord(value) && value.type === "canvasFrameDrawn" && isNonEmptyString(value.incarnationId) &&
  isCanvasFrameIdentity(value);

export const isVscodeWebviewReady = (value: unknown): value is VscodeWebviewReady =>
  isRecord(value) && value.type === "webviewReady" && isNonEmptyString(value.incarnationId);

export const isVscodeSurfaceFeedbackIncarnationChallenge = (
  value: unknown
): value is VscodeSurfaceFeedbackIncarnationChallenge =>
  isRecord(value) && value.type === "surfaceFeedbackIncarnationChallenge" && isNonEmptyString(value.challengeId);

export const isVscodeSurfaceFeedbackIncarnationAcknowledgement = (
  value: unknown
): value is VscodeSurfaceFeedbackIncarnationAcknowledgement =>
  isRecord(value) && value.type === "surfaceFeedbackIncarnationAcknowledgement" &&
  isNonEmptyString(value.challengeId) && isNonEmptyString(value.incarnationId);

export const isVscodeCanvasUpdateProgressStart = (value: unknown): value is VscodeCanvasUpdateProgressStart =>
  isRecord(value) && value.type === "canvasUpdateProgress" &&
  isNonNegativeSafeInteger(value.documentVersion) && isNonNegativeSafeInteger(value.generation) && value.generation > 0;

const isGraphAuthority = (value: unknown): value is VscodeOutputPreviewGraphAuthority => {
  if (!isRecord(value)) return false;
  return typeof value.hostDocumentUri === "string" &&
    isSafeInteger(value.documentVersion) &&
    isSafeInteger(value.graphRevision) &&
    isSafeInteger(value.rootSourceRevision);
};

const isPhysicalSpan = (value: unknown): value is VscodeSurfaceFeedbackDiagnostic["physicalSpan"] =>
  isRecord(value) && isNonNegativeSafeInteger(value.sourceRevision) && Array.isArray(value.segments) &&
  value.segments.length > 0 && value.segments.every((segment) => isRecord(segment) &&
    isNonNegativeSafeInteger(segment.from) && isNonNegativeSafeInteger(segment.to) && segment.to > segment.from);

const isSourceProvenance = (value: unknown): value is VscodeSurfaceFeedbackDiagnostic["sourceProvenance"] => {
  if (!isRecord(value) || !isNonEmptyString(value.documentUri) ||
      !isNonNegativeSafeInteger(value.sourceRevision) ||
      (value.kind !== "diagnostic" && value.kind !== "related-output")) return false;
  if (value.diagnosticIdentity !== undefined && !isNonEmptyString(value.diagnosticIdentity)) return false;
  if (value.outputKey !== undefined && typeof value.outputKey !== "string") return false;
  if (value.outputId !== undefined && typeof value.outputId !== "string") return false;
  if (value.layoutId !== undefined && typeof value.layoutId !== "string") return false;
  if (value.graphAuthority !== undefined && !isGraphAuthority(value.graphAuthority)) return false;
  return value.kind === "diagnostic"
    ? isNonEmptyString(value.diagnosticIdentity)
    : isNonEmptyString(value.outputKey) && isNonEmptyString(value.outputId) && isNonEmptyString(value.layoutId);
};

export const isVscodeSurfaceDiagnosticsPublication = (
  value: unknown
): value is VscodeSurfaceDiagnosticsPublication => {
  if (!isRecord(value) || value.type !== "surfaceDiagnosticsPublication" ||
      !isNonEmptyString(value.incarnationId) ||
      (value.surface !== "canvas" && value.surface !== "outputPreview") ||
      !isSafeInteger(value.documentVersion) || !isSafeInteger(value.presentationId) ||
      !Array.isArray(value.diagnostics)) return false;
  if (value.canvasUpdate !== undefined) {
    const update = value.canvasUpdate;
    if (!isRecord(update) || !isNonNegativeSafeInteger(update.generation) || update.generation === 0 ||
        (update.outcome !== undefined && update.outcome !== "terminal") ||
        (update.frameIdentity !== undefined && !isCanvasFrameIdentity(update.frameIdentity)) ||
        (update.outcome === "terminal" && update.frameIdentity !== undefined) ||
        (update.frameIdentity !== undefined &&
          (update.frameIdentity.documentVersion !== value.documentVersion ||
           update.frameIdentity.updateGeneration !== update.generation))) return false;
  }
  if (value.graphIdentity !== undefined) {
    if (!isGraphIdentity(value.graphIdentity)) return false;
  }
  if (value.graphAuthority !== undefined && !isGraphAuthority(value.graphAuthority)) return false;
  if (value.outputIdentity !== undefined) {
    const identity = value.outputIdentity;
    if (!isRecord(identity) || (identity.outputKey !== null && typeof identity.outputKey !== "string") ||
        (identity.kind !== undefined && identity.kind !== "print" && identity.kind !== "svg") ||
        (identity.outputId !== undefined && typeof identity.outputId !== "string") ||
        (identity.layoutId !== undefined && typeof identity.layoutId !== "string")) return false;
  }
  return value.diagnostics.every((diagnostic) => isRecord(diagnostic) &&
    typeof diagnostic.id === "string" && diagnostic.id.length > 0 &&
    (diagnostic.severity === "error" || diagnostic.severity === "warning" || diagnostic.severity === "info") &&
    typeof diagnostic.message === "string" && diagnostic.message.length > 0 &&
    (diagnostic.elementId === undefined || typeof diagnostic.elementId === "string") &&
    (diagnostic.physicalSpan === undefined || isPhysicalSpan(diagnostic.physicalSpan)) &&
    (diagnostic.sourceProvenance === undefined || isSourceProvenance(diagnostic.sourceProvenance)) &&
    (diagnostic.sourceProvenance === undefined ||
      diagnostic.physicalSpan !== undefined && diagnostic.physicalSpan.sourceRevision === diagnostic.sourceProvenance.sourceRevision));
};

export const isVscodeSurfaceOperationFailure = (value: unknown): value is VscodeSurfaceOperationFailure =>
  isRecord(value) && value.type === "surfaceOperationFailure" && isNonEmptyString(value.incarnationId) &&
  isSafeInteger(value.documentVersion) && isSafeInteger(value.eventId) &&
  typeof value.message === "string" && value.message.length > 0;

export const isVscodeSurfaceCompilerFailure = (value: unknown): value is VscodeSurfaceCompilerFailure =>
  isRecord(value) && value.type === "surfaceCompilerFailure" &&
  isNonEmptyString(value.incarnationId) &&
  (value.surface === "canvas" || value.surface === "outputPreview") &&
  typeof value.documentUri === "string" && value.documentUri.length > 0 &&
  isNonNegativeSafeInteger(value.documentVersion) &&
  typeof value.message === "string" && value.message.length > 0;

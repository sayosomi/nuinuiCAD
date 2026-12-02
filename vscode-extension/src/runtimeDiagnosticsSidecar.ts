import type { DslDiagnostic } from "@nuinuicad/nui-language";
import type { VscodeCanvasFeedbackGraphIdentity } from "../../src/vscode/surfaceFeedbackProtocol";

export type RuntimeDiagnosticsSidecarSnapshot = {
  documentVersion: number;
  diagnostics: readonly DslDiagnostic[];
  graphIdentity?: VscodeCanvasFeedbackGraphIdentity;
  evaluationRequestRevision?: number;
};

type RuntimeDiagnosticsSidecarPublication = RuntimeDiagnosticsSidecarSnapshot & {
  type: "runtimeDiagnosticsPublication";
};

export type RuntimeDiagnosticsSidecar = {
  accept: (
    currentDocumentVersion: number,
    publication: RuntimeDiagnosticsSidecarPublication,
    currentGraph?: VscodeCanvasFeedbackGraphIdentity,
    hostCanvasSession?: object
  ) => boolean;
  clear: () => void;
  snapshotFor: (
    currentDocumentVersion: number,
    currentGraph?: VscodeCanvasFeedbackGraphIdentity
  ) => RuntimeDiagnosticsSidecarSnapshot | null;
};

const sameGraph = (
  left: VscodeCanvasFeedbackGraphIdentity | undefined,
  right: VscodeCanvasFeedbackGraphIdentity | undefined
) => left === undefined || right === undefined ? left === right :
  left.hostDocumentUri === right.hostDocumentUri &&
  left.graphRevision === right.graphRevision &&
  left.sourceRevision === right.sourceRevision;

/** Stores canonical diagnostics for one open document and its current authority. */
export const createRuntimeDiagnosticsSidecar = (): RuntimeDiagnosticsSidecar => {
  let snapshot: RuntimeDiagnosticsSidecarSnapshot | null = null;
  let graphOrderingSession: object | null = null;
  let graphOrderingRequestRevision: number | null = null;

  return {
    accept: (currentDocumentVersion, publication, currentGraph, hostCanvasSession) => {
      if (publication.documentVersion !== currentDocumentVersion || !sameGraph(publication.graphIdentity, currentGraph)) return false;
      if (currentGraph) {
        const request = publication.evaluationRequestRevision;
        if (
          !hostCanvasSession ||
          request === undefined ||
          !Number.isSafeInteger(request) ||
          request < 1 ||
          (graphOrderingSession === hostCanvasSession &&
            snapshot?.documentVersion === currentDocumentVersion &&
            sameGraph(snapshot.graphIdentity, currentGraph) &&
            graphOrderingRequestRevision !== null &&
            request <= graphOrderingRequestRevision)
        ) return false;
      }
      const { documentVersion, diagnostics, graphIdentity, evaluationRequestRevision } = publication;
      snapshot = {
        documentVersion, diagnostics,
        ...(graphIdentity ? { graphIdentity, evaluationRequestRevision } : {})
      };
      if (currentGraph) {
        graphOrderingSession = hostCanvasSession!;
        graphOrderingRequestRevision = evaluationRequestRevision!;
      } else {
        graphOrderingSession = null;
        graphOrderingRequestRevision = null;
      }
      return true;
    },
    clear: () => {
      snapshot = null;
      graphOrderingSession = null;
      graphOrderingRequestRevision = null;
    },
    snapshotFor: (currentDocumentVersion, currentGraph) =>
      snapshot?.documentVersion === currentDocumentVersion && sameGraph(snapshot.graphIdentity, currentGraph) ? snapshot : null
  };
};

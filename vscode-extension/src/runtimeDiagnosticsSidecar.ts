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
    currentGraph?: VscodeCanvasFeedbackGraphIdentity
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

  return {
    accept: (currentDocumentVersion, publication, currentGraph) => {
      if (publication.documentVersion !== currentDocumentVersion || !sameGraph(publication.graphIdentity, currentGraph)) return false;
      if (currentGraph) {
        const request = publication.evaluationRequestRevision;
        if (request === undefined || !Number.isSafeInteger(request) || request < 1 ||
          (snapshot?.documentVersion === currentDocumentVersion && sameGraph(snapshot.graphIdentity, currentGraph) &&
            request <= (snapshot.evaluationRequestRevision ?? 0))) return false;
      }
      const { documentVersion, diagnostics, graphIdentity, evaluationRequestRevision } = publication;
      snapshot = {
        documentVersion, diagnostics,
        ...(graphIdentity ? { graphIdentity, evaluationRequestRevision } : {})
      };
      return true;
    },
    clear: () => {
      snapshot = null;
    },
    snapshotFor: (currentDocumentVersion, currentGraph) =>
      snapshot?.documentVersion === currentDocumentVersion && sameGraph(snapshot.graphIdentity, currentGraph) ? snapshot : null
  };
};

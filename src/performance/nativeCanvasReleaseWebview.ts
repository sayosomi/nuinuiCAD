import type { NativeReleaseHostEvidence } from "./nativeCanvasReleaseHostTimeline";
import type { ElementId, EvaluationResult } from "../types/geometry";
import type { NativeReleaseDocument, NativeReleaseEvaluationIdentity, NativeReleaseGraphIdentity } from "./nativeCanvasReleaseTrace";
import { NativeCanvasReleaseTrace } from "./nativeCanvasReleaseTrace";

type ReleaseCaptureCommit = { runId: string; purpose: "release" };

/** Owns only capture state. It does not grant Host document or graph authority. */
export class NativeCanvasReleaseWebview {
  private source: (NativeReleaseDocument & { text: string }) | null = null;
  private graph: { identity: NativeReleaseGraphIdentity; source: string } | null = null;
  private settledFrame: { identity: NativeReleaseEvaluationIdentity; evaluation: EvaluationResult } | null = null;
  private lastAck: { operationId: number; version: number; accepted: boolean } | null = null;
  private trial: {
    trace: NativeCanvasReleaseTrace;
    document: NativeReleaseDocument;
    elementId: ElementId;
    expectedGeometry: (evaluation: EvaluationResult) => boolean;
    expectedSource: (source: string) => boolean;
    posted: boolean;
    operationId?: number;
    host?: NativeReleaseHostEvidence;
  } | null = null;

  constructor(readonly runId: string, private readonly now: () => number) {}

  arm(input: {
    document: NativeReleaseDocument;
    originalSource: string;
    elementId: ElementId;
    expectedGeometry: (evaluation: EvaluationResult) => boolean;
    expectedSource: (source: string) => boolean;
  }): NativeCanvasReleaseTrace {
    if (this.trial) throw new Error("Native release trial already active");
    const trace = new NativeCanvasReleaseTrace(input.document, input.originalSource, this.now);
    this.trial = { ...input, trace, posted: false };
    return trace;
  }

  close(trace: NativeCanvasReleaseTrace): void {
    if (this.trial?.trace === trace) this.trial = null;
  }

  takeReleaseCommit(input: {
    document: NativeReleaseDocument;
    elementId: ElementId;
    operationId: number;
    source: string;
  }): ReleaseCaptureCommit | null {
    const trial = this.trial;
    if (!trial || trial.posted || trial.trace.failure || input.elementId !== trial.elementId ||
        input.document.rootUri !== trial.document.rootUri ||
        input.document.documentVersion !== trial.document.documentVersion ||
        !Number.isSafeInteger(input.operationId) || !trial.expectedSource(input.source)) return null;
    trial.trace.observeCommitPost(input.operationId, input.source, input.document);
    if (trial.trace.failure) return null;
    trial.posted = true;
    trial.operationId = input.operationId;
    return { runId: this.runId, purpose: "release" };
  }

  observeHostEvidence(runId: string, evidence: NativeReleaseHostEvidence): void {
    if (runId === this.runId && this.trial?.operationId === evidence.operationId) this.trial.host = evidence;
  }

  hostEvidenceFor(trace: NativeCanvasReleaseTrace, documentVersion: number, graphRevision: number): NativeReleaseHostEvidence | null {
    const trial = this.trial;
    return trial?.trace === trace && trial.host?.documentVersion === documentVersion && trial.host.graphRevision === graphRevision
      ? trial.host : null;
  }

  observeSource(document: NativeReleaseDocument, source: string): void {
    this.source = { ...document, text: source };
    this.trial?.trace.observeSource(document, source);
  }

  observeAck(operationId: number, documentVersion: number, accepted: boolean): void {
    this.lastAck = { operationId, version: documentVersion, accepted };
    this.trial?.trace.observeAck(operationId, documentVersion, accepted);
  }

  settled(): { document: NativeReleaseDocument & { text: string }; evaluation: EvaluationResult } | null {
    const source = this.source;
    const frame = this.settledFrame;
    const graph = this.graph;
    return source && graph && frame && source.rootUri === frame.identity.rootUri &&
      source.documentVersion === frame.identity.documentVersion &&
      graph.identity.rootUri === frame.identity.rootUri &&
      graph.identity.documentVersion === frame.identity.documentVersion &&
      graph.identity.sourceRevision === frame.identity.sourceRevision &&
      graph.identity.graphRevision === frame.identity.graphRevision &&
      source.text.replace(/\r\n/g, "\n") === graph.source.replace(/\r\n/g, "\n")
      ? { document: source, evaluation: frame.evaluation } : null;
  }

  ackFor(operationId: number) {
    return this.lastAck?.operationId === operationId ? this.lastAck : null;
  }

  observeGraph(identity: NativeReleaseGraphIdentity, source: string): void {
    this.graph = { identity, source };
    this.trial?.trace.observeGraph(identity, source);
  }

  invalidateGraph(document: NativeReleaseDocument): void {
    const current = this.graph?.identity;
    if (current?.rootUri === document.rootUri && current.documentVersion <= document.documentVersion) {
      this.graph = null;
      this.settledFrame = null;
    }
    this.trial?.trace.invalidateGraph(document);
  }

  observeProjection(): void { this.trial?.trace.observeProjection(); }

  observeRustReady(identity: NativeReleaseEvaluationIdentity): void {
    this.trial?.trace.observeRustReady(identity);
  }

  observeFormalDraw(
    identity: NativeReleaseEvaluationIdentity,
    evaluation: EvaluationResult,
    onNextFrame: (callback: () => void) => void
  ): void {
    const graph = this.graph;
    if (!graph || graph.identity.rootUri !== identity.rootUri ||
        graph.identity.documentVersion !== identity.documentVersion ||
        graph.identity.sourceRevision !== identity.sourceRevision ||
        graph.identity.graphRevision !== identity.graphRevision) return;
    onNextFrame(() => {
      if (this.graph === graph) this.settledFrame = { identity, evaluation };
    });
    const trial = this.trial;
    if (!trial?.posted) return;
    const accepted = trial.trace.observeDraw({
      ...identity, current: true, projected: false,
      geometryMatches: trial.expectedGeometry(evaluation)
    });
    if (accepted) onNextFrame(() => {
      if (this.trial === trial && this.graph === graph) trial.trace.observeAnimationFrame(identity);
    });
  }
}

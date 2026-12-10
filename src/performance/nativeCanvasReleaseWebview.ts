import type { NativeReleaseHostEvidence } from "./nativeCanvasReleaseHostTimeline";
import type { ElementId, EvaluationResult } from "../types/geometry";
import type {
  NativeReleaseCanvasPointerObservation,
  NativeReleaseDiagnosticIdentity,
  NativeReleaseDiagnosticSnapshot,
  NativeReleaseDocument,
  NativeReleaseEvaluationIdentity,
  NativeReleaseGraphIdentity,
  NativeReleaseSourcePredicateDiagnostic,
  NativeReleasePipelineDiagnostic,
  NativeReleasePointerDispatch
} from "./nativeCanvasReleaseTrace";
import { emptyNativeReleasePipelineDiagnostic, NativeCanvasReleaseTrace } from "./nativeCanvasReleaseTrace";
import type { NativeReleaseScenario } from "./nativeCanvasReleaseResult";
import { diagnoseNativeReleaseSourceChange } from "./nativeCanvasReleaseGeometry";

type ReleaseCaptureCommit = { runId: string; purpose: "release" };

const clonePipeline = (pipeline: NativeReleasePipelineDiagnostic): NativeReleasePipelineDiagnostic => {
  const stage = (value: NativeReleasePipelineDiagnostic["commitPost"]) => ({
    ...value,
    ...(value.identity ? { identity: { ...value.identity } } : {}),
    observations: value.observations.map(observation => ({
      ...observation, ...(observation.identity ? { identity: { ...observation.identity } } : {})
    }))
  });
  return {
    commitPost: stage(pipeline.commitPost), nativeSource: stage(pipeline.nativeSource),
    hostAcknowledgement: stage(pipeline.hostAcknowledgement), graph: stage(pipeline.graph),
    rustResult: stage(pipeline.rustResult), formalDraw: stage(pipeline.formalDraw),
    animationFrame: stage(pipeline.animationFrame), terminalFailure: pipeline.terminalFailure,
    correlation: { ...pipeline.correlation }
  };
};

const cloneSourcePredicate = (
  diagnostic: NativeReleaseSourcePredicateDiagnostic | null
): NativeReleaseSourcePredicateDiagnostic | null => diagnostic ? {
  ...diagnostic,
  numericArguments: {
    original: [
      diagnostic.numericArguments.original[0] ? { ...diagnostic.numericArguments.original[0] } : null,
      diagnostic.numericArguments.original[1] ? { ...diagnostic.numericArguments.original[1] } : null
    ],
    candidate: [
      diagnostic.numericArguments.candidate[0] ? { ...diagnostic.numericArguments.candidate[0] } : null,
      diagnostic.numericArguments.candidate[1] ? { ...diagnostic.numericArguments.candidate[1] } : null
    ]
  }
} : null;

const isNativeReleaseScenario = (scenario: string): scenario is NativeReleaseScenario =>
  scenario === "coordinate" || scenario === "offset" || scenario === "bezier";

/** Owns only capture state. It does not grant Host document or graph authority. */
export class NativeCanvasReleaseWebview {
  private source: (NativeReleaseDocument & { text: string }) | null = null;
  private graph: { identity: NativeReleaseGraphIdentity; source: string } | null = null;
  private settledFrame: { identity: NativeReleaseEvaluationIdentity; evaluation: EvaluationResult } | null = null;
  private lastAck: { operationId: number; version: number; accepted: boolean } | null = null;
  private pointerTrial: {
    identity: NativeReleaseDiagnosticIdentity;
    pointerDispatches: NativeReleasePointerDispatch[];
    canvasObservations: NativeReleaseCanvasPointerObservation[];
    sourcePredicate: NativeReleaseSourcePredicateDiagnostic | null;
    closedPipeline: NativeReleasePipelineDiagnostic | null;
    terminalFailure: string | null;
  } | null = null;
  private trial: {
    trace: NativeCanvasReleaseTrace;
    document: NativeReleaseDocument;
    originalSource: string;
    elementId: ElementId;
    expectedGeometry: (evaluation: EvaluationResult) => boolean;
    expectedSource: (source: string) => boolean;
    posted: boolean;
    operationId?: number;
    host?: NativeReleaseHostEvidence;
  } | null = null;

  constructor(readonly runId: string, private readonly now: () => number, private readonly diagnosticsEnabled = false) {}

  beginTrial(input: Omit<NativeReleaseDiagnosticIdentity, "runId" | "operationId">): void {
    if (!this.diagnosticsEnabled) return;
    this.pointerTrial = {
      identity: { ...input, runId: this.runId, operationId: null },
      pointerDispatches: [], canvasObservations: [], sourcePredicate: null, closedPipeline: null, terminalFailure: null
    };
  }

  recordTerminalFailure(reason: string): void {
    if (!this.diagnosticsEnabled || !this.pointerTrial) return;
    this.pointerTrial.terminalFailure ??= reason;
  }

  clearDiagnosticTrial(): void {
    if (this.diagnosticsEnabled) this.pointerTrial = null;
  }

  observePointerDispatch(dispatch: NativeReleasePointerDispatch): void {
    if (!this.diagnosticsEnabled) return;
    const trial = this.pointerTrial;
    if (!trial || dispatch.pointerId !== trial.identity.pointerId ||
        dispatch.target.identity !== trial.identity.target.identity ||
        !["pointerdown", "pointermove", "pointerup"].includes(dispatch.type)) return;
    trial.pointerDispatches.push({ ...dispatch, target: { ...dispatch.target } });
  }

  observeCanvasPointer(observation: NativeReleaseCanvasPointerObservation): void {
    if (!this.diagnosticsEnabled) return;
    const trial = this.pointerTrial;
    if (!trial || observation.pointerId !== trial.identity.pointerId) return;
    trial.canvasObservations.push({ ...observation });
  }

  diagnosticSnapshot(): NativeReleaseDiagnosticSnapshot | null {
    if (!this.diagnosticsEnabled) return null;
    const pointerTrial = this.pointerTrial;
    if (!pointerTrial) return null;
    const currentTrace = this.trial?.trace;
    const pipeline = clonePipeline(
      currentTrace?.diagnosticSnapshot() ?? pointerTrial.closedPipeline ?? emptyNativeReleasePipelineDiagnostic()
    );
    pipeline.terminalFailure ??= pointerTrial.terminalFailure;
    const operationId = pointerTrial.identity.operationId ?? pipeline.correlation.operationId;
    return {
      identity: {
        ...pointerTrial.identity,
        target: { ...pointerTrial.identity.target },
        start: { ...pointerTrial.identity.start },
        end: { ...pointerTrial.identity.end },
        initialDocument: { ...pointerTrial.identity.initialDocument },
        operationId
      },
      pointerDispatches: pointerTrial.pointerDispatches.map(dispatch => ({ ...dispatch, target: { ...dispatch.target } })),
      canvasObservations: pointerTrial.canvasObservations.map(observation => ({ ...observation })),
      sourcePredicate: cloneSourcePredicate(pointerTrial.sourcePredicate),
      pipeline
    };
  }

  arm(input: {
    document: NativeReleaseDocument;
    originalSource: string;
    elementId: ElementId;
    expectedGeometry: (evaluation: EvaluationResult) => boolean;
    expectedSource: (source: string) => boolean;
  }): NativeCanvasReleaseTrace {
    if (this.trial) throw new Error("Native release trial already active");
    const trace = new NativeCanvasReleaseTrace(input.document, input.originalSource, this.now, this.diagnosticsEnabled);
    this.trial = { ...input, trace, posted: false };
    return trace;
  }

  close(trace: NativeCanvasReleaseTrace): void {
    if (this.trial?.trace === trace) {
      if (this.diagnosticsEnabled && this.pointerTrial && this.pointerTrial.identity.initialDocument.rootUri === this.trial.document.rootUri &&
          this.pointerTrial.identity.initialDocument.documentVersion === this.trial.document.documentVersion) {
        this.pointerTrial.closedPipeline = trace.diagnosticSnapshot();
      }
      this.trial = null;
    }
  }

  private rejectReleaseCommit(
    trial: NonNullable<typeof this.trial>,
    input: { document: NativeReleaseDocument; elementId: ElementId; operationId: number },
    condition: string,
    sourcePredicate?: NativeReleaseSourcePredicateDiagnostic
  ): null {
    if (this.diagnosticsEnabled) {
      if (sourcePredicate && this.pointerTrial) this.pointerTrial.sourcePredicate = sourcePredicate;
      if (Number.isSafeInteger(input.operationId) && this.pointerTrial) {
        this.pointerTrial.identity.operationId = input.operationId;
      }
      trial.trace.recordCommitPostRejected(condition, {
        operationId: input.operationId, rootUri: input.document.rootUri,
        documentVersion: input.document.documentVersion, elementId: input.elementId
      });
    }
    return null;
  }

  private sourcePredicateDiagnosticFor(
    trial: NonNullable<typeof this.trial>,
    input: { document: NativeReleaseDocument; elementId: ElementId; source: string }
  ): NativeReleaseSourcePredicateDiagnostic | undefined {
    const pointerTrial = this.pointerTrial;
    if (!this.diagnosticsEnabled || !pointerTrial || pointerTrial.identity.runId !== this.runId ||
        pointerTrial.identity.initialDocument.rootUri !== trial.document.rootUri ||
        pointerTrial.identity.initialDocument.documentVersion !== trial.document.documentVersion ||
        pointerTrial.identity.elementId !== trial.elementId || pointerTrial.identity.elementId !== input.elementId ||
        !isNativeReleaseScenario(pointerTrial.identity.scenario)) return undefined;
    const diagnostic = diagnoseNativeReleaseSourceChange(trial.originalSource, input.source, pointerTrial.identity.scenario);
    return diagnostic.predicateAccepted ? {
      ...diagnostic,
      predicateAccepted: false,
      predicateRejectionCondition: "predicate-analysis-mismatch"
    } : diagnostic;
  }

  takeReleaseCommit(input: {
    document: NativeReleaseDocument;
    elementId: ElementId;
    operationId: number;
    source: string;
  }): ReleaseCaptureCommit | null {
    const trial = this.trial;
    if (!trial) return null;
    if (trial.posted) {
      return this.rejectReleaseCommit(trial, input, "already-posted");
    }
    if (trial.trace.failure) {
      return this.rejectReleaseCommit(trial, input, "trace-already-terminal");
    }
    if (input.elementId !== trial.elementId) {
      return this.rejectReleaseCommit(trial, input, "element-id-mismatch");
    }
    if (input.document.rootUri !== trial.document.rootUri) {
      return this.rejectReleaseCommit(trial, input, "root-uri-mismatch");
    }
    if (input.document.documentVersion !== trial.document.documentVersion) {
      return this.rejectReleaseCommit(trial, input, "document-version-mismatch");
    }
    if (!Number.isSafeInteger(input.operationId)) {
      return this.rejectReleaseCommit(trial, input, "invalid-operation-id");
    }
    if (!trial.expectedSource(input.source)) {
      return this.rejectReleaseCommit(
        trial, input, "expected-Source-change-rejected", this.sourcePredicateDiagnosticFor(trial, input)
      );
    }
    trial.trace.observeCommitPost(input.operationId, input.source, input.document);
    if (trial.trace.failure) return null;
    trial.posted = true;
    trial.operationId = input.operationId;
    if (this.diagnosticsEnabled && this.pointerTrial) this.pointerTrial.identity.operationId = input.operationId;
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
    const trial = this.trial;
    if (this.diagnosticsEnabled && trial?.posted && trial.document.rootUri === identity.rootUri &&
        identity.documentVersion > trial.document.documentVersion &&
        (!graph || graph.identity.rootUri !== identity.rootUri ||
          graph.identity.documentVersion !== identity.documentVersion ||
          graph.identity.sourceRevision !== identity.sourceRevision ||
          graph.identity.graphRevision !== identity.graphRevision)) {
      trial.trace.observeUnmatchedFormalDraw(identity, graph ? "formal-draw-current-graph-identity-mismatch" : "formal-draw-without-current-graph");
    }
    if (!graph || graph.identity.rootUri !== identity.rootUri ||
        graph.identity.documentVersion !== identity.documentVersion ||
        graph.identity.sourceRevision !== identity.sourceRevision ||
        graph.identity.graphRevision !== identity.graphRevision) return;
    onNextFrame(() => {
      if (this.graph === graph) this.settledFrame = { identity, evaluation };
    });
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

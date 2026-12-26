import type { NativeReleaseSyncSpan } from "./nativeCanvasReleaseWebviewTiming";
import type { NativeReleaseHostEvidence } from "./nativeCanvasReleaseHostTimeline";
import type { ElementId } from "../types/geometry";

export type NativeReleaseDocument = {
  rootUri: string;
  documentVersion: number;
};

export type NativeReleaseGraphIdentity = NativeReleaseDocument & {
  sourceRevision: number;
  graphRevision: number;
};

export type NativeReleaseEvaluationIdentity = NativeReleaseGraphIdentity & {
  evaluationRequestRevision: number;
};

export type NativeReleaseFrame = NativeReleaseEvaluationIdentity & {
  current: boolean;
  projected: boolean;
  // The caller verifies evaluated geometry against the independent fixture
  // expectation; exact identities alone do not prove the requested edit.
  geometryMatches: boolean;
};

export type NativeReleaseDiagnosticStatus = "not-observed" | "observed" | "rejected" | "mismatched";
export type NativeReleaseDiagnosticEvent = {
  status: Exclude<NativeReleaseDiagnosticStatus, "not-observed">;
  condition?: string;
  identity?: Record<string, string | number | boolean | null>;
};
export type NativeReleaseDiagnosticStage = {
  status: NativeReleaseDiagnosticStatus;
  condition?: string;
  identity?: Record<string, string | number | boolean | null>;
  observations: readonly NativeReleaseDiagnosticEvent[];
};
export type NativeReleasePointerTarget = { identity: string; tagName: string; id: string };
export type NativeReleasePointerDispatch = {
  type: "pointerdown" | "pointermove" | "pointerup";
  pointerId: number;
  target: NativeReleasePointerTarget;
  clientX: number;
  clientY: number;
  buttons: number;
  dispatchReturned: boolean;
  defaultPrevented: boolean;
};
export type NativeReleaseCanvasPointerObservation = {
  stage: "handler-reached" | "admitted" | "deferred" | "rejected" | "matching-pointermove" |
    "threshold-reached" | "matching-pointerup" | "release-mutation-attempted";
  pointerId: number;
  eventType?: "pointerdown" | "pointermove" | "pointerup";
  condition?: string;
  dragKind?: "point" | "bezier-handle" | "canvas-pan" | "coordinate-point-creation" |
    "rectangle-selection" | "generated-selection" | "ordinary-overlap-selection";
  targetElementId?: string;
  clientX?: number;
  clientY?: number;
  movementPx?: number;
};
export type NativeReleaseDiagnosticIdentity = {
  runId: string;
  scenario: string;
  phase: "warmup" | "measured";
  trial: number;
  pointerId: number;
  target: NativeReleasePointerTarget;
  start: { x: number; y: number };
  end: { x: number; y: number };
  initialDocument: NativeReleaseDocument;
  elementId: ElementId;
  operationId: number | null;
};
export type NativeReleaseNumericArgumentDiagnostic = {
  raw: string;
  numericValue: number | null;
  valid: boolean;
};
export type NativeReleaseNumericArgumentPair = readonly [
  NativeReleaseNumericArgumentDiagnostic | null,
  NativeReleaseNumericArgumentDiagnostic | null
];
export type NativeReleaseSourcePredicateRejectionCondition =
  | "original-and-candidate-regex-mismatch"
  | "original-regex-mismatch"
  | "candidate-regex-mismatch"
  | "candidate-unchanged"
  | "invalid-numeric-argument"
  | "numeric-values-unchanged"
  | "masked-source-mismatch"
  | "predicate-analysis-mismatch";
export type NativeReleaseSourcePredicateDiagnostic = {
  originalSource: string;
  candidateSource: string;
  originalRegexMatched: boolean;
  candidateRegexMatched: boolean;
  numericArguments: {
    original: NativeReleaseNumericArgumentPair;
    candidate: NativeReleaseNumericArgumentPair;
  };
  numericValidationPerformed: boolean;
  numericValidationFailed: boolean;
  numericValuesChanged: boolean | null;
  candidateUnchanged: boolean;
  originalMaskedSource: string;
  candidateMaskedSource: string;
  maskedSourcesEqual: boolean;
  predicateAccepted: boolean;
  predicateRejectionCondition: NativeReleaseSourcePredicateRejectionCondition | null;
};
export type NativeReleasePipelineDiagnostic = {
  commitPost: NativeReleaseDiagnosticStage;
  nativeSource: NativeReleaseDiagnosticStage;
  hostAcknowledgement: NativeReleaseDiagnosticStage;
  graph: NativeReleaseDiagnosticStage;
  rustResult: NativeReleaseDiagnosticStage;
  formalDraw: NativeReleaseDiagnosticStage;
  animationFrame: NativeReleaseDiagnosticStage;
  terminalFailure: string | null;
  correlation: {
    operationId: number | null;
    documentVersion: number | null;
    sourceRevision: number | null;
    graphRevision: number | null;
    evaluationRequestRevision: number | null;
  };
};
type NativeReleaseDiagnosticStageMap = Pick<NativeReleasePipelineDiagnostic,
  "commitPost" | "nativeSource" | "hostAcknowledgement" | "graph" | "rustResult" | "formalDraw" | "animationFrame">;
export type NativeReleaseDiagnosticSnapshot = {
  identity: NativeReleaseDiagnosticIdentity;
  pointerDispatches: readonly NativeReleasePointerDispatch[];
  canvasObservations: readonly NativeReleaseCanvasPointerObservation[];
  sourcePredicate: NativeReleaseSourcePredicateDiagnostic | null;
  pipeline: NativeReleasePipelineDiagnostic;
};

export const emptyNativeReleasePipelineDiagnostic = (): NativeReleasePipelineDiagnostic => {
  const emptyStage = (): NativeReleaseDiagnosticStage => ({ status: "not-observed", observations: [] });
  return {
    commitPost: emptyStage(), nativeSource: emptyStage(), hostAcknowledgement: emptyStage(),
    graph: emptyStage(), rustResult: emptyStage(), formalDraw: emptyStage(), animationFrame: emptyStage(),
    terminalFailure: null,
    correlation: {
      operationId: null, documentVersion: null, sourceRevision: null,
      graphRevision: null, evaluationRequestRevision: null
    }
  };
};

export type NativeReleaseTiming = {
  operationId: number;
  host?: NativeReleaseHostEvidence | null;
  synchronousWebview?: readonly NativeReleaseSyncSpan[];
  documentVersion: number;
  sourceRevision: number;
  graphRevision: number;
  evaluationRequestRevision: number;
  webview: {
    releaseToCommitPostMs: number;
    releaseToNativeSourceMs: number;
    releaseToHostAckMs: number;
    releaseToGraphMs: number;
    releaseToRustReadyMs: number;
    releaseToFormalDrawMs: number;
    releaseToFrameMs: number;
  };
  counts: {
    postedCommits: number;
    observedRustEvaluations: number;
    projectedDraws: number;
  };
};

const normalized = (text: string) => text.replace(/\r\n/g, "\n");
const sameGraph = (left: NativeReleaseGraphIdentity, right: NativeReleaseGraphIdentity) =>
  left.rootUri === right.rootUri && left.documentVersion === right.documentVersion &&
  left.sourceRevision === right.sourceRevision && left.graphRevision === right.graphRevision;

/**
 * Webview-clock observer for one already-settled native release trial. It
 * correlates existing production events and never votes on product authority.
 * A graph update, a local mutation or a retained drawing alone is not success.
 */
export class NativeCanvasReleaseTrace {
  private readonly started: number;
  private readonly initialSource: string;
  private posted: { operationId: number; source: string; at: number } | null = null;
  private source: { documentVersion: number; at: number } | null = null;
  private ack: { documentVersion: number; at: number } | null = null;
  private graph: { identity: NativeReleaseGraphIdentity; at: number } | null = null;
  private rust: { identity: NativeReleaseEvaluationIdentity; at: number } | null = null;
  private drawTime: number | null = null;
  private frameTime: number | null = null;
  private requests = new Set<number>();
  private counts = { postedCommits: 0, observedRustEvaluations: 0, projectedDraws: 0 };
  private terminal: string | null = null;
  private readonly diagnosticStages: NativeReleaseDiagnosticStageMap | null;

  constructor(
    private readonly initial: NativeReleaseDocument,
    initialSource: string,
    private readonly now: () => number,
    private readonly diagnosticsEnabled = false
  ) {
    this.diagnosticStages = diagnosticsEnabled ? {
      commitPost: this.emptyStage(),
      nativeSource: this.emptyStage(),
      hostAcknowledgement: this.emptyStage(),
      graph: this.emptyStage(),
      rustResult: this.emptyStage(),
      formalDraw: this.emptyStage(),
      animationFrame: this.emptyStage()
    } : null;
    this.initialSource = normalized(initialSource);
    this.started = now();
  }

  get failure(): string | null { return this.terminal; }

  private emptyStage(): NativeReleaseDiagnosticStage {
    return { status: "not-observed", observations: [] };
  }

  private observeStage(
    name: keyof NativeReleaseDiagnosticStageMap,
    event: NativeReleaseDiagnosticEvent
  ): void {
    const stages = this.diagnosticStages;
    if (!stages) return;
    const current = stages[name];
    const observations = current.observations.length < 16
      ? [...current.observations, event]
      : current.observations;
    stages[name] = {
      status: event.status,
      ...(event.condition ? { condition: event.condition } : {}),
      ...(event.identity ? { identity: event.identity } : {}),
      observations
    };
  }

  recordCommitPostRejected(condition: string, identity?: Record<string, string | number | boolean | null>): void {
    if (this.diagnosticsEnabled) {
      this.observeStage("commitPost", { status: "rejected", condition, ...(identity ? { identity } : {}) });
    }
  }

  diagnosticSnapshot(): NativeReleasePipelineDiagnostic {
    const stages = this.diagnosticStages;
    if (!stages) return { ...emptyNativeReleasePipelineDiagnostic(), terminalFailure: this.terminal };
    return {
      ...Object.fromEntries(Object.entries(stages).map(([key, value]) => [
        key, { ...value, observations: value.observations.map(observation => ({ ...observation })) }
      ])) as unknown as NativeReleaseDiagnosticStageMap,
      terminalFailure: this.terminal,
      correlation: {
        operationId: this.posted?.operationId ?? null,
        documentVersion: this.source?.documentVersion ?? this.ack?.documentVersion ?? this.graph?.identity.documentVersion ?? null,
        sourceRevision: this.graph?.identity.sourceRevision ?? this.rust?.identity.sourceRevision ?? null,
        graphRevision: this.graph?.identity.graphRevision ?? this.rust?.identity.graphRevision ?? null,
        evaluationRequestRevision: this.rust?.identity.evaluationRequestRevision ?? null
      }
    };
  }

  private fail(reason: string): void {
    this.terminal ??= reason;
  }

  observeCommitPost(operationId: number, source: string, document: NativeReleaseDocument): void {
    if (this.terminal || document.rootUri !== this.initial.rootUri) return;
    this.counts.postedCommits++;
    if (this.diagnosticsEnabled) this.observeStage("commitPost", {
      status: "observed", identity: { operationId, rootUri: document.rootUri, documentVersion: document.documentVersion }
    });
    if (this.posted || document.documentVersion !== this.initial.documentVersion) {
      if (this.diagnosticsEnabled) this.observeStage("commitPost", {
        status: "mismatched", condition: "duplicate-or-superseding-commit-post",
        identity: { operationId, rootUri: document.rootUri, documentVersion: document.documentVersion }
      });
      this.fail("duplicate or superseding commit post");
      return;
    }
    const text = normalized(source);
    if (text === this.initialSource) {
      if (this.diagnosticsEnabled) this.observeStage("commitPost", {
        status: "rejected", condition: "release-posted-no-Source-edit", identity: { operationId }
      });
      this.fail("release posted no Source edit");
      return;
    }
    this.posted = { operationId, source: text, at: this.now() };
  }

  observeSource(document: NativeReleaseDocument, source: string): void {
    if (this.terminal || !this.posted || document.rootUri !== this.initial.rootUri ||
        document.documentVersion <= this.initial.documentVersion) return;
    if (normalized(source) !== this.posted.source ||
        (this.source && this.source.documentVersion !== document.documentVersion) ||
        (this.ack && this.ack.documentVersion !== document.documentVersion) ||
        (this.graph && this.graph.identity.documentVersion !== document.documentVersion)) {
      this.fail("native Source superseded the release");
      if (this.diagnosticsEnabled) this.observeStage("nativeSource", {
        status: "mismatched", condition: "native-Source-does-not-match-release-post",
        identity: { rootUri: document.rootUri, documentVersion: document.documentVersion, operationId: this.posted.operationId }
      });
      return;
    }
    this.source ??= { documentVersion: document.documentVersion, at: this.now() };
    if (this.diagnosticsEnabled) this.observeStage("nativeSource", {
      status: "observed",
      identity: { rootUri: document.rootUri, documentVersion: document.documentVersion, operationId: this.posted.operationId }
    });
  }

  observeAck(operationId: number, documentVersion: number, accepted: boolean): void {
    if (this.terminal || !this.posted || this.posted.operationId !== operationId) return;
    if (!accepted || documentVersion <= this.initial.documentVersion ||
        (this.source && this.source.documentVersion !== documentVersion) ||
        (this.ack && this.ack.documentVersion !== documentVersion) ||
        (this.graph && this.graph.identity.documentVersion !== documentVersion)) {
      this.fail(accepted ? "Host acknowledgement version mismatch" : "Host rejected release");
      if (this.diagnosticsEnabled) this.observeStage("hostAcknowledgement", {
        status: accepted ? "mismatched" : "rejected",
        condition: accepted ? "host-acknowledgement-version-mismatch" : "host-rejected-release",
        identity: { operationId, documentVersion, accepted }
      });
      return;
    }
    this.ack ??= { documentVersion, at: this.now() };
    if (this.diagnosticsEnabled) this.observeStage("hostAcknowledgement", {
      status: "observed", identity: { operationId, documentVersion, accepted }
    });
  }

  observeGraph(identity: NativeReleaseGraphIdentity, source: string): void {
    if (this.terminal || !this.posted || identity.rootUri !== this.initial.rootUri ||
        identity.documentVersion <= this.initial.documentVersion) return;
    if (this.posted.source !== normalized(source) ||
        (this.source && this.source.documentVersion !== identity.documentVersion) ||
        (this.ack && this.ack.documentVersion !== identity.documentVersion) ||
        (this.graph && !sameGraph(this.graph.identity, identity))) {
      this.fail("graph superseded the release");
      if (this.diagnosticsEnabled) this.observeStage("graph", {
        status: "mismatched", condition: "graph-source-or-identity-superseded-release",
        identity: { rootUri: identity.rootUri, documentVersion: identity.documentVersion,
          sourceRevision: identity.sourceRevision, graphRevision: identity.graphRevision }
      });
      return;
    }
    this.graph ??= { identity, at: this.now() };
    if (this.diagnosticsEnabled) this.observeStage("graph", {
      status: "observed", identity: { rootUri: identity.rootUri, documentVersion: identity.documentVersion,
        sourceRevision: identity.sourceRevision, graphRevision: identity.graphRevision }
    });
  }

  invalidateGraph(document: NativeReleaseDocument): void {
    const matched = this.graph?.identity;
    // A pre-publication building message is normal. Once the trial has
    // correlated a graph, invalidation revokes that proof irrevocably.
    if (matched?.rootUri === document.rootUri && matched.documentVersion <= document.documentVersion) {
      this.fail("graph invalidated before release sample completed");
    }
  }

  observeRustReady(identity: NativeReleaseEvaluationIdentity): void {
    if (this.terminal || !this.graph) return;
    if (!sameGraph(this.graph.identity, identity)) {
      if (this.diagnosticsEnabled && identity.rootUri === this.graph.identity.rootUri &&
          identity.documentVersion === this.graph.identity.documentVersion) {
        this.observeStage("rustResult", { status: "mismatched", condition: "Rust-result-graph-identity-mismatch",
          identity: { rootUri: identity.rootUri, documentVersion: identity.documentVersion,
            sourceRevision: identity.sourceRevision, graphRevision: identity.graphRevision,
            evaluationRequestRevision: identity.evaluationRequestRevision } });
      }
      return;
    }
    if (!this.requests.has(identity.evaluationRequestRevision)) {
      this.requests.add(identity.evaluationRequestRevision);
      this.counts.observedRustEvaluations++;
    }
    if (!this.rust || this.rust.identity.evaluationRequestRevision !== identity.evaluationRequestRevision) {
      this.drawTime = null;
      this.frameTime = null;
      this.rust = { identity, at: this.now() };
    }
    if (this.diagnosticsEnabled) this.observeStage("rustResult", { status: "observed", identity: {
      rootUri: identity.rootUri, documentVersion: identity.documentVersion,
      sourceRevision: identity.sourceRevision, graphRevision: identity.graphRevision,
      evaluationRequestRevision: identity.evaluationRequestRevision
    } });
  }

  observeUnmatchedFormalDraw(identity: NativeReleaseEvaluationIdentity, condition: string): void {
    if (this.terminal || !this.posted || identity.rootUri !== this.initial.rootUri ||
        identity.documentVersion <= this.initial.documentVersion) return;
    if (this.diagnosticsEnabled) this.observeStage("formalDraw", { status: "mismatched", condition, identity: {
      rootUri: identity.rootUri, documentVersion: identity.documentVersion,
      sourceRevision: identity.sourceRevision, graphRevision: identity.graphRevision,
      evaluationRequestRevision: identity.evaluationRequestRevision
    } });
  }

  observeProjection(): void {
    if (!this.terminal && this.posted) {
      this.counts.projectedDraws++;
      if (this.diagnosticsEnabled) this.observeStage("formalDraw", { status: "rejected", condition: "projected-draw-is-not-formal" });
    }
  }

  observeDraw(frame: NativeReleaseFrame): boolean {
    if (this.terminal || !this.posted) return false;
    if (frame.projected) this.observeProjection();
    if (frame.projected || !frame.current || !this.source || !this.rust ||
        !sameGraph(this.rust.identity, frame) || frame.documentVersion !== this.source.documentVersion ||
        (this.ack && frame.documentVersion !== this.ack.documentVersion) ||
        frame.evaluationRequestRevision !== this.rust.identity.evaluationRequestRevision) {
      if (this.diagnosticsEnabled && frame.rootUri === this.initial.rootUri &&
          frame.documentVersion > this.initial.documentVersion) {
        if (this.diagnosticsEnabled) this.observeStage("formalDraw", {
          status: frame.projected ? "rejected" : "mismatched",
          condition: frame.projected ? "projected-draw-is-not-formal" : "formal-draw-identity-not-current-for-release",
          identity: { rootUri: frame.rootUri, documentVersion: frame.documentVersion,
            sourceRevision: frame.sourceRevision, graphRevision: frame.graphRevision,
            evaluationRequestRevision: frame.evaluationRequestRevision }
        });
      }
      return false;
    }
    if (!frame.geometryMatches) {
      this.fail("formal geometry did not match the release oracle");
      if (this.diagnosticsEnabled) this.observeStage("formalDraw", {
        status: "mismatched", condition: "formal-geometry-did-not-match-independent-oracle",
        identity: { rootUri: frame.rootUri, documentVersion: frame.documentVersion,
          sourceRevision: frame.sourceRevision, graphRevision: frame.graphRevision,
          evaluationRequestRevision: frame.evaluationRequestRevision }
      });
      return false;
    }
    if (this.drawTime !== null) return false;
    this.drawTime = this.now();
    if (this.diagnosticsEnabled) this.observeStage("formalDraw", {
      status: "observed", identity: { rootUri: frame.rootUri, documentVersion: frame.documentVersion,
        sourceRevision: frame.sourceRevision, graphRevision: frame.graphRevision,
        evaluationRequestRevision: frame.evaluationRequestRevision }
    });
    return true;
  }

  observeAnimationFrame(frame: NativeReleaseEvaluationIdentity): void {
    if (this.terminal || this.drawTime === null || !this.rust || !sameGraph(this.rust.identity, frame) ||
        frame.evaluationRequestRevision !== this.rust.identity.evaluationRequestRevision) {
      if (this.diagnosticsEnabled && this.drawTime !== null && this.rust && frame.rootUri === this.initial.rootUri &&
          frame.documentVersion > this.initial.documentVersion) {
        this.observeStage("animationFrame", {
          status: "mismatched", condition: "animation-frame-identity-does-not-match-formal-draw",
          identity: { rootUri: frame.rootUri, documentVersion: frame.documentVersion,
            sourceRevision: frame.sourceRevision, graphRevision: frame.graphRevision,
            evaluationRequestRevision: frame.evaluationRequestRevision }
        });
      }
      return;
    }
    this.frameTime ??= this.now();
    if (this.diagnosticsEnabled) this.observeStage("animationFrame", { status: "observed", identity: {
      rootUri: frame.rootUri, documentVersion: frame.documentVersion,
      sourceRevision: frame.sourceRevision, graphRevision: frame.graphRevision,
      evaluationRequestRevision: frame.evaluationRequestRevision
    } });
  }

  complete(): NativeReleaseTiming | null {
    if (this.terminal || !this.posted || !this.source || !this.ack || !this.graph || !this.rust ||
        this.drawTime === null || this.frameTime === null) return null;
    const elapsed = (at: number) => at - this.started;
    const webview = {
      releaseToCommitPostMs: elapsed(this.posted.at),
      releaseToNativeSourceMs: elapsed(this.source.at),
      releaseToHostAckMs: elapsed(this.ack.at),
      releaseToGraphMs: elapsed(this.graph.at),
      releaseToRustReadyMs: elapsed(this.rust.at),
      releaseToFormalDrawMs: elapsed(this.drawTime),
      releaseToFrameMs: elapsed(this.frameTime)
    };
    if (Object.values(webview).some(ms => !Number.isFinite(ms) || ms < 0) ||
        webview.releaseToFrameMs < webview.releaseToFormalDrawMs) {
      this.fail("invalid Webview timing");
      return null;
    }
    return {
      operationId: this.posted.operationId,
      documentVersion: this.source.documentVersion,
      sourceRevision: this.graph.identity.sourceRevision,
      graphRevision: this.graph.identity.graphRevision,
      evaluationRequestRevision: this.rust.identity.evaluationRequestRevision,
      webview,
      counts: { ...this.counts }
    };
  }
}

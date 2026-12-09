import type { NativeReleaseSyncSpan } from "./nativeCanvasReleaseWebviewTiming";
import type { NativeReleaseHostEvidence } from "./nativeCanvasReleaseHostTimeline";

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

  constructor(
    private readonly initial: NativeReleaseDocument,
    initialSource: string,
    private readonly now: () => number
  ) {
    this.initialSource = normalized(initialSource);
    this.started = now();
  }

  get failure(): string | null { return this.terminal; }

  private fail(reason: string): void {
    this.terminal ??= reason;
  }

  observeCommitPost(operationId: number, source: string, document: NativeReleaseDocument): void {
    if (this.terminal || document.rootUri !== this.initial.rootUri) return;
    this.counts.postedCommits++;
    if (this.posted || document.documentVersion !== this.initial.documentVersion) {
      this.fail("duplicate or superseding commit post");
      return;
    }
    const text = normalized(source);
    if (text === this.initialSource) {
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
      return;
    }
    this.source ??= { documentVersion: document.documentVersion, at: this.now() };
  }

  observeAck(operationId: number, documentVersion: number, accepted: boolean): void {
    if (this.terminal || !this.posted || this.posted.operationId !== operationId) return;
    if (!accepted || documentVersion <= this.initial.documentVersion ||
        (this.source && this.source.documentVersion !== documentVersion) ||
        (this.ack && this.ack.documentVersion !== documentVersion) ||
        (this.graph && this.graph.identity.documentVersion !== documentVersion)) {
      this.fail(accepted ? "Host acknowledgement version mismatch" : "Host rejected release");
      return;
    }
    this.ack ??= { documentVersion, at: this.now() };
  }

  observeGraph(identity: NativeReleaseGraphIdentity, source: string): void {
    if (this.terminal || !this.posted || identity.rootUri !== this.initial.rootUri ||
        identity.documentVersion <= this.initial.documentVersion) return;
    if (this.posted.source !== normalized(source) ||
        (this.source && this.source.documentVersion !== identity.documentVersion) ||
        (this.ack && this.ack.documentVersion !== identity.documentVersion) ||
        (this.graph && !sameGraph(this.graph.identity, identity))) {
      this.fail("graph superseded the release");
      return;
    }
    this.graph ??= { identity, at: this.now() };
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
    if (this.terminal || !this.graph || !sameGraph(this.graph.identity, identity)) return;
    if (!this.requests.has(identity.evaluationRequestRevision)) {
      this.requests.add(identity.evaluationRequestRevision);
      this.counts.observedRustEvaluations++;
    }
    if (!this.rust || this.rust.identity.evaluationRequestRevision !== identity.evaluationRequestRevision) {
      this.drawTime = null;
      this.frameTime = null;
      this.rust = { identity, at: this.now() };
    }
  }

  observeProjection(): void {
    if (!this.terminal && this.posted) this.counts.projectedDraws++;
  }

  observeDraw(frame: NativeReleaseFrame): boolean {
    if (this.terminal || !this.posted) return false;
    if (frame.projected) this.observeProjection();
    if (frame.projected || !frame.current || !this.source || !this.rust ||
        !sameGraph(this.rust.identity, frame) || frame.documentVersion !== this.source.documentVersion ||
        (this.ack && frame.documentVersion !== this.ack.documentVersion) ||
        frame.evaluationRequestRevision !== this.rust.identity.evaluationRequestRevision) return false;
    if (!frame.geometryMatches) {
      this.fail("formal geometry did not match the release oracle");
      return false;
    }
    if (this.drawTime !== null) return false;
    this.drawTime = this.now();
    return true;
  }

  observeAnimationFrame(frame: NativeReleaseEvaluationIdentity): void {
    if (this.terminal || this.drawTime === null || !this.rust || !sameGraph(this.rust.identity, frame) ||
        frame.evaluationRequestRevision !== this.rust.identity.evaluationRequestRevision) return;
    this.frameTime ??= this.now();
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

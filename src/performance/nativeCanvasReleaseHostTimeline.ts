/** These are durations on the Extension Host clock, not Webview timestamps. */
export type NativeReleaseHostEvidence = {
  operationId: number;
  documentVersion: number | null;
  graphRevision: number | null;
  authorityAndPatchMs: number | null;
  editorEditMs: number | null;
  commitToDocumentChangeMs: number | null;
  documentChangeToGraphMs: number | null;
  rustRequests: Array<{
    requestId: number;
    graphRevision: number;
    preparationMs: number | null;
    stdioRoundTripMs: number | null;
    hostRequestMs: number | null;
    failed: boolean;
  }>;
};

type Request = { revision: number; receive: number; send: number | null; end: number | null; failed: boolean };

export class NativeCanvasReleaseHostTimeline {
  private readonly receive: number;
  private editStarted: number | null = null;
  private editApplied: number | null = null;
  private source: { version: number; at: number } | null = null;
  private graph: { version: number; revision: number; at: number } | null = null;
  private requests = new Map<number, Request>();

  constructor(
    readonly operationId: number,
    private readonly baseVersion: number,
    private readonly expectedSource: string,
    private readonly now: () => number
  ) { this.receive = now(); }

  beginEditorEdit(): void { this.editStarted ??= this.now(); }
  editorEditFinished(): void { this.editApplied ??= this.now(); }

  observeDocumentChange(version: number, source: string): boolean {
    if (version <= this.baseVersion || source !== this.expectedSource || this.source) return false;
    this.source = { version, at: this.now() };
    return true;
  }

  observeGraph(version: number, revision: number, source: string): boolean {
    if (version <= this.baseVersion || source !== this.expectedSource ||
        (this.source && this.source.version !== version) || (this.graph?.revision ?? -1) >= revision) return false;
    this.graph = { version, revision, at: this.now() };
    return true;
  }

  beginRustRequest(requestId: number, version: number, revision: number): boolean {
    if (this.source?.version !== version || this.graph?.version !== version || this.graph.revision !== revision || this.requests.has(requestId)) return false;
    this.requests.set(requestId, { revision, receive: this.now(), send: null, end: null, failed: false });
    return true;
  }

  rustSent(requestId: number): void {
    const request = this.requests.get(requestId);
    if (request) request.send ??= this.now();
  }

  rustFinished(requestId: number, failed: boolean): void {
    const request = this.requests.get(requestId);
    if (request && request.end === null) {
      request.end = this.now();
      request.failed = failed;
    }
  }

  evidence(): NativeReleaseHostEvidence {
    const elapsed = (start: number | null, end: number | null) =>
      start !== null && end !== null && Number.isFinite(end - start) && end >= start ? end - start : null;
    return {
      operationId: this.operationId, documentVersion: this.source?.version ?? null, graphRevision: this.graph?.revision ?? null,
      authorityAndPatchMs: elapsed(this.receive, this.editStarted),
      editorEditMs: elapsed(this.editStarted, this.editApplied),
      commitToDocumentChangeMs: elapsed(this.receive, this.source?.at ?? null),
      documentChangeToGraphMs: elapsed(this.source?.at ?? null, this.graph?.at ?? null),
      rustRequests: [...this.requests].map(([requestId, request]) => ({
        requestId, graphRevision: request.revision,
        preparationMs: elapsed(request.receive, request.send),
        stdioRoundTripMs: elapsed(request.send, request.end),
        hostRequestMs: elapsed(request.receive, request.end),
        failed: request.failed
      }))
    };
  }
}

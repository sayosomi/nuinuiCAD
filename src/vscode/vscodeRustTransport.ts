import type { CanvasErrorShape } from "../model/canvasOccurrencePresentation";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import type { RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import type { EvaluateDocumentInput } from "../geometry/rustEvaluationInput";
import { requestsGeneratedOccurrenceInspection } from "./protocol";
import type { ExtensionToVscodeMessage, VscodeCanvasStaleRustIdentity, VscodeCanvasLocalDragIdentity, VscodeToExtensionMessage } from "./protocol";
import type { CanvasOpenPhaseIdentityPatch } from "../performance/canvasOpenPhaseTracker";

type CanvasGraphIdentity = Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }>["canvasGraphIdentity"];

type QueuedRequest = {
  id: number;
  input: EvaluateDocumentInput;
  resolve: (payload: EvaluationPayload) => void;
  reject: (error: Error) => void;
  sourceAutomatic: boolean;
  waitForSourceQuiet: boolean;
  staleGraph?: VscodeCanvasStaleRustIdentity;
};

export type VscodeWebviewPostMessage = (message: VscodeToExtensionMessage) => void;

export type VscodeRustTransportPhaseEvent = {
  name: "rustRequestEnqueued" | "rustRequestSent" | "rustResponseReceived";
  id: number;
  atMs: number;
  identity: CanvasOpenPhaseIdentityPatch;
};

export type VscodeRustTransportOptions = {
  now?: () => number;
  onPhase?: (event: VscodeRustTransportPhaseEvent) => void;
};

const SOURCE_QUIET_WINDOW_MS = 200;

export class VscodeRustTransport {
  private nextRequestId = 1;
  private inFlight: QueuedRequest | null = null;
  private inspectionInFlight: Pick<QueuedRequest,"id"|"resolve"|"reject"> | null = null;
  private latestPending: QueuedRequest | null = null;
  private retainedSourcePending: QueuedRequest | null = null;
  private sourceQuietTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly retainedErrorGeometryByInput = new WeakMap<EvaluateDocumentInput, readonly CanvasErrorShape[]>();
  private readonly requestIdByInput = new WeakMap<EvaluateDocumentInput, number>();
  private readonly canvasGraphIdentityByInput = new WeakMap<EvaluateDocumentInput, NonNullable<CanvasGraphIdentity>>();
  private readonly staleGraphIdentityByInput = new WeakMap<EvaluateDocumentInput, VscodeCanvasStaleRustIdentity>();
  private readonly localDragIdentityByInput=new WeakMap<EvaluateDocumentInput,VscodeCanvasLocalDragIdentity>();
  private readonly phaseIdentityByInput = new WeakMap<EvaluateDocumentInput, CanvasOpenPhaseIdentityPatch>();
  private readonly now: () => number;
  private onPhase: VscodeRustTransportOptions["onPhase"];

  constructor(private readonly postMessage: VscodeWebviewPostMessage, options: VscodeRustTransportOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.onPhase = options.onPhase;
  }

  readonly transport: RustEvaluationTransport = (input) => this.evaluate(input);
  readonly automaticSourceTransport: RustEvaluationTransport = (input) => this.evaluateSource(input);
  // Only the app's verified imported Canvas release uses this automatic lane
  // admission. Supersede and retained-source rules are identical to typing.
  readonly importedCanvasReleaseTransport: RustEvaluationTransport = (input) => this.enqueue(input, true, true);

  evaluate(input: EvaluateDocumentInput): Promise<EvaluationPayload> {
    return this.enqueue(input, false);
  }

  /** Selected inspection is independent of the normal source/drag queue.
   * A newer inspection may supersede only the previous inspection. */
  evaluateSelectedInspection(input:EvaluateDocumentInput):Promise<EvaluationPayload>{
    if(this.disposed||!requestsGeneratedOccurrenceInspection(input))
      return Promise.reject(new Error("Selected inspection unavailable"));
    const id=this.nextRequestId++;
    this.inspectionInFlight?.reject(new Error("Selected inspection superseded"));
    return new Promise((resolve,reject)=>{
      this.inspectionInFlight={id,resolve,reject};
      try{this.postMessage({type:"rustEvaluationRequest",id,input});}
      catch(error){this.inspectionInFlight=null;reject(error);}
    });
  }

  evaluateSource(input: EvaluateDocumentInput): Promise<EvaluationPayload> {
    return this.enqueue(input, true);
  }

  /** The ID sent over the existing Rust protocol for this exact prepared input. */
  requestIdForInput(input: EvaluateDocumentInput): number | null {
    return this.requestIdByInput.get(input) ?? null;
  }

  retainedErrorGeometryForInput(input: EvaluateDocumentInput): readonly CanvasErrorShape[] | undefined {
    return this.retainedErrorGeometryByInput.get(input);
  }

  /** Attach passive current-document identity before this exact input is enqueued. */
  setPhaseIdentityForInput(input: EvaluateDocumentInput, identity: CanvasOpenPhaseIdentityPatch): void {
    this.phaseIdentityByInput.set(input, identity);
  }

  setCanvasLocalDragIdentityForInput(input:EvaluateDocumentInput,identity:VscodeCanvasLocalDragIdentity):void{
    this.localDragIdentityByInput.set(input,identity);
  }

  setCanvasGraphIdentityForInput(input: EvaluateDocumentInput, identity: NonNullable<CanvasGraphIdentity>): void {
    this.staleGraphIdentityByInput.delete(input);
    this.canvasGraphIdentityByInput.set(input, identity);
  }

  setCanvasStaleGraphIdentityForInput(input: EvaluateDocumentInput, identity: VscodeCanvasStaleRustIdentity): void {
    this.canvasGraphIdentityByInput.delete(input);
    this.staleGraphIdentityByInput.set(input, { ...identity });
  }

  setPhaseObserver(observer: VscodeRustTransportOptions["onPhase"] | undefined): void {
    this.onPhase = observer;
  }

  private observePhase(name: VscodeRustTransportPhaseEvent["name"], request: Pick<QueuedRequest, "id" | "input">): void {
    const observer = this.onPhase;
    if (!observer) return;
    try {
      observer({
        name,
        id: request.id,
        atMs: this.now(),
        identity: this.phaseIdentityByInput.get(request.input) ?? {}
      });
    } catch {
      // Optional measurement observers must not affect request scheduling or resolution.
    }
  }

  private enqueue(input: EvaluateDocumentInput, sourceAutomatic: boolean, bypassSourceQuiet = false): Promise<EvaluationPayload> {
    if (this.disposed) return Promise.reject(new Error("VS Code Rust transport disposed"));
    const id = this.nextRequestId;
    this.nextRequestId += 1;
    this.requestIdByInput.set(input, id);
    this.retainedErrorGeometryByInput.delete(input);
    const waitForSourceQuiet = sourceAutomatic && !bypassSourceQuiet && this.sourceQuietTimer !== null;
    const request = new Promise<EvaluationPayload>((resolve, reject) => {
      const queuedRequest: QueuedRequest = {
        id, input, resolve, reject, sourceAutomatic, waitForSourceQuiet,
        staleGraph: this.staleGraphIdentityByInput.get(input)
      };
      let sendImmediately = false;
      const superseded = () => new Error("VS Code Rust transport request superseded");
      if (sourceAutomatic) {
        if (this.latestPending?.sourceAutomatic) {
          this.latestPending.reject(superseded());
          this.latestPending = null;
        }
        this.retainedSourcePending?.reject(superseded());
        this.retainedSourcePending = null;
        this.resetSourceQuietTimer();
        if (this.latestPending) this.retainedSourcePending = queuedRequest;
        else this.latestPending = queuedRequest;
      } else {
        if (this.latestPending?.sourceAutomatic) {
          this.retainedSourcePending?.reject(superseded());
          this.retainedSourcePending = this.latestPending;
          this.latestPending = null;
        } else if (this.latestPending) {
          this.latestPending.reject(superseded());
          this.latestPending = null;
        }
        if (this.inFlight) this.latestPending = queuedRequest;
        else {
          this.inFlight = queuedRequest;
          sendImmediately = true;
        }
      }
      this.observePhase("rustRequestEnqueued", { id, input });
      if (sendImmediately) this.send(queuedRequest);
      this.flushLatestPending();
    });
    return request;
  }

  private send(request: QueuedRequest): void {
    this.observePhase("rustRequestSent", request);
    const canvasGraphIdentity = this.canvasGraphIdentityByInput.get(request.input);
    const canvasLocalDragIdentity=this.localDragIdentityByInput.get(request.input);
    this.postMessage({
      type: "rustEvaluationRequest", id: request.id, input: request.input,
      ...(request.staleGraph ? { canvasStaleGraphIdentity: request.staleGraph } :
        canvasGraphIdentity ? { canvasGraphIdentity } : canvasLocalDragIdentity?{canvasLocalDragIdentity}:{})
    });
  }

  handleMessage(message: ExtensionToVscodeMessage): boolean {
    if (message.type !== "rustEvaluationResponse" && message.type !== "rustEvaluationError") return false;
    const inspection=this.inspectionInFlight;
    if(inspection?.id===message.id&&!message.staleIncarnationId){
      this.inspectionInFlight=null;
      if(message.type==="rustEvaluationError")inspection.reject(new Error(message.error));
      else inspection.resolve(message.payload as EvaluationPayload);
      return true;
    }
    const request = this.inFlight;
    if (!request || request.id !== message.id || request.staleGraph?.incarnationId !== message.staleIncarnationId) return false;
    this.observePhase("rustResponseReceived", request);
    this.inFlight = null;
    if (message.type === "rustEvaluationError") request.reject(new Error(message.error));
    else {
      if (!request.staleGraph && message.retainedErrorGeometry?.length && this.canvasGraphIdentityByInput.has(request.input)) {
        this.retainedErrorGeometryByInput.set(request.input, message.retainedErrorGeometry);
      } else this.retainedErrorGeometryByInput.delete(request.input);
      request.resolve(message.payload as EvaluationPayload);
    }
    this.flushLatestPending();
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearSourceQuietTimer();
    const error = new Error("VS Code Rust transport disposed");
    this.inspectionInFlight?.reject(error);
    this.inspectionInFlight=null;
    this.inFlight?.reject(error);
    this.latestPending?.reject(error);
    this.retainedSourcePending?.reject(error);
    this.inFlight = null;
    this.latestPending = null;
    this.retainedSourcePending = null;
  }

  private resetSourceQuietTimer(): void {
    this.clearSourceQuietTimer();
    this.sourceQuietTimer = setTimeout(() => {
      this.sourceQuietTimer = null;
      if (this.latestPending?.sourceAutomatic) this.latestPending.waitForSourceQuiet = false;
      if (this.retainedSourcePending) this.retainedSourcePending.waitForSourceQuiet = false;
      this.flushLatestPending();
    }, SOURCE_QUIET_WINDOW_MS);
  }

  private clearSourceQuietTimer(): void {
    if (this.sourceQuietTimer === null) return;
    clearTimeout(this.sourceQuietTimer);
    this.sourceQuietTimer = null;
  }

  private flushLatestPending(): void {
    if (this.disposed || this.inFlight) return;
    const request = this.latestPending ?? this.retainedSourcePending;
    if (!request || request.waitForSourceQuiet) return;
    if (request === this.latestPending) this.latestPending = null;
    else this.retainedSourcePending = null;
    this.inFlight = request;
    this.send(request);
  }
}

export const isExtensionToVscodeMessage = (value: unknown): value is ExtensionToVscodeMessage =>
  typeof value === "object" && value !== null && "type" in value;

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { resolve } from "node:path";
import { createInterface, type Interface } from "node:readline";
import { parseNativeScheduleReceipt, type NativeScheduleReceipt } from "./nativeScheduleReceipt";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import type { LabelFontIdentity } from "../geometry/labelFontPresentation";
import { LABEL_PREVIEW_MAX_REQUEST_BYTES, LABEL_PREVIEW_MAX_REPLY_BYTES, parseNativeLabelPreviewPayload, validLabelPreviewTexts,
  type NativeLabelPreviewRequest, type NativeLabelPreviewPayload } from "./nativeLabelPresentationReceipt";

const nativeLabelReceipt = Symbol("native-label-preview-wire-receipt");
export type NativeLabelPreviewWireReceipt = Readonly<{
  [nativeLabelReceipt]: true;
  requestId: number;
  payload: NativeLabelPreviewPayload;
}>;


const nativeReceipt = Symbol("native-evaluation-wire-receipt");
export type NativeEvaluationWireReceipt = {
  readonly [nativeReceipt]: true;
  readonly payload: unknown;
  readonly requestId: number;
  readonly scheduleReceipt?:NativeScheduleReceipt;
};

export type NativeEvaluationWireVerification =
  | { status: "correlated-native-response" }
  | { status: "unknown-receipt" | "retired-process" | "request-mismatch" | "response-modified" };
type WireRecord = { invocation: object; request: string; response: string };


type PendingRequest = {
  resolve: (payload: unknown, responseLine: string) => void;
  reject: (error: Error) => void;
};

export type RustEvaluationProcessDependencies = {
  spawnProcess?: typeof spawn;
  reportDiagnostic?: (message: string) => void;
  onTerminated?: () => void;
  localLabelPresentation?: boolean;
  /** Private explicit child mode; no normal evaluation or export requests. */
  labelPreviewSession?: true;
  scheduleReceipt?:boolean|((input:unknown)=>boolean);
};

export class RustEvaluationProcess {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly lines: Interface;
  private readonly onTerminated: () => void;
  private readonly localLabelPresentation: boolean;
  private readonly labelPreviewSession: boolean;
  private labelFace: LabelFontIdentity | undefined;
  private labelPending = false;
  private readonly labelReceipts = new WeakMap<NativeLabelPreviewWireReceipt, WireRecord & { expectedFace?: LabelFontIdentity }>();

  private readonly scheduleReceipt:boolean|((input:unknown)=>boolean);
  private killed = false;
  private nextRequestId = 1;
  private disposed = false;
  private terminated = false;
  private readonly receipts = new WeakMap<NativeEvaluationWireReceipt, WireRecord>();
  private readonly scheduleInputs=new WeakMap<object,number>();
  private readonly dispatchedInvocations = new WeakSet<object>();
  // At most the latest two native evaluations. Reuse only after verifying
  // the exact compiler input bytes against the original process invocation.
  private recentEvaluationReceipts:{receipt:NativeEvaluationWireReceipt;invocation:object}[]=[];

  constructor(binaryPath: string, dependencies: RustEvaluationProcessDependencies = {}) {
    const spawnProcess = dependencies.spawnProcess ?? spawn;
    const reportDiagnostic = dependencies.reportDiagnostic ?? ((message) => console.error(message));
    this.onTerminated = dependencies.onTerminated ?? (() => undefined);
    this.localLabelPresentation = dependencies.localLabelPresentation === true;
    this.labelPreviewSession = dependencies.labelPreviewSession === true;
    if (this.labelPreviewSession && (this.localLabelPresentation || dependencies.scheduleReceipt))
      throw new Error("Label preview session cannot enable ordinary evaluation receipts.");
    this.scheduleReceipt=dependencies.scheduleReceipt??false;
    this.child = spawnProcess(binaryPath, this.labelPreviewSession ? ["--label-presentation-v1"] : [], { stdio: ["pipe", "pipe", "pipe"] });
    this.lines = createInterface({ input: this.child.stdout });
    const fail = (error: Error) => this.terminate(error);
    this.lines.on("error", fail);
    this.lines.on("line", (line) => this.handleLine(line));
    this.lines.once("close", () => fail(new Error("evaluation_stdio stdout closed")));
    // Keep stream error listeners after readline closes, including during disposal.
    this.child.stdout.on("error", fail);
    this.child.stdout.once("close", () => fail(new Error("evaluation_stdio stdout closed")));
    this.child.stdin.on("error", fail);
    this.child.stdin.once("close", () => fail(new Error("evaluation_stdio stdin closed")));
    this.child.stdin.once("finish", () => fail(new Error("evaluation_stdio stdin finished")));
    this.child.stderr.on("data", (chunk: Buffer | string) => {
      reportDiagnostic(`evaluation_stdio: ${String(chunk).trimEnd()}`);
    });
    // Diagnostics are independent of the request/response transport.
    this.child.stderr.on("error", (error) => {
      reportDiagnostic(`evaluation_stdio stderr: ${error.message}`);
    });
    this.child.on("error", (error) => this.terminate(error, false));
    this.child.once("exit", (code, signal) => {
      this.terminate(new Error(`evaluation_stdio exited: code=${code}, signal=${signal ?? "none"}`), false);
    });
  }

  private requestsScheduleReceipt(input:unknown):boolean {
    return typeof this.scheduleReceipt==="function"?this.scheduleReceipt(input):this.scheduleReceipt;
  }

  private evaluationEnvelope(input: unknown) {
    return { input, ...(this.localLabelPresentation ? { localLabelPresentation: true as const } : {}),
      ...(this.requestsScheduleReceipt(input)?{scheduleReceipt:true as const}:{}) };
  }

  private checkLabelPresentation(payload: unknown): unknown {
    if (this.localLabelPresentation && (typeof payload !== "object" || payload === null ||
        !("labelPresentation" in payload))) throw new Error("Native evaluator did not provide the required local label presentation receipt.");
    return payload;
  }

  request(input: unknown): Promise<unknown> {
    return this.attestEvaluation(input,{}).then(receipt=>receipt.payload);
  }

  /** A fresh explicit proof request cannot borrow an earlier invocation.
   * The read-only authoring candidate path may separately request a cached
   * receipt for the identical compiler input and its current graph. */
  requestWithWireReceipt(input: unknown, invocation: object): Promise<NativeEvaluationWireReceipt> {
    return this.attestEvaluation(input,invocation);
  }

  ownsScheduleInput(input:unknown,receipt:NativeEvaluationWireReceipt){
    return typeof input==="object"&&input!==null&&this.scheduleInputs.get(input)===receipt.requestId;
  }

  reusableEvaluationWireReceipt(input:unknown,expectedPayload?:unknown){
    return this.recentEvaluationReceipts.find(({receipt,invocation})=>
      (expectedPayload===undefined||receipt.payload===expectedPayload)&&
      RustEvaluationProcess.prototype.verifyWireReceipt.call(this,receipt,input,invocation).status==="correlated-native-response");
  }

  private async attestEvaluation(input:unknown,invocation:object):Promise<NativeEvaluationWireReceipt>{
    if (this.labelPreviewSession) throw new Error("Ordinary evaluation is not available in a label preview session.");
    // The observation owner supplies a fresh opaque identity before dispatch.
    // An equal input and genuine earlier response cannot identify this call.
    if (!invocation || typeof invocation !== "object" || this.dispatchedInvocations.has(invocation))
      throw new Error("Native wire invocation must be fresh");
    this.dispatchedInvocations.add(invocation);
    let receipt: NativeEvaluationWireReceipt | undefined;
    const requestsSchedule=this.requestsScheduleReceipt(input);
    await this.requestEnvelope(this.evaluationEnvelope(input), (id, request, response, payload) => {
      this.checkLabelPresentation(payload);
      const phases=requestsSchedule?(input as import("../geometry/rustEvaluationInput").EvaluateDocumentInput|null)?.scalarExpressionPayload?.conditionalDependencyGraph?.moduleDemand?.carryPhases:undefined;
      const scheduleReceipt=requestsSchedule?parseNativeScheduleReceipt((JSON.parse(response) as {scheduleReceipt?:unknown}).scheduleReceipt,
        new Set(phases?.map(phase=>phase.ownerElementId))):undefined;
      if(requestsSchedule&&!scheduleReceipt)throw Error("Native schedule receipt missing or malformed");
      receipt = Object.freeze({ [nativeReceipt]: true as const, requestId: id, payload,...(scheduleReceipt?{scheduleReceipt}:{}) });
      if(scheduleReceipt&&input&&typeof input==="object")this.scheduleInputs.set(input,receipt.requestId);
      this.receipts.set(receipt, { invocation, request, response });
    });
    if (!receipt) throw new Error("Native evaluation did not issue a wire receipt");
    if(!this.disposed&&!this.terminated)this.recentEvaluationReceipts=[{receipt,invocation},...this.recentEvaluationReceipts]
      .sort((a,b)=>b.receipt.requestId-a.receipt.requestId).slice(0,2);
    return receipt;
  }

  /** Proof of transport custody, not proof the trusted Rust binary computed
   * correct geometry. Compiler census and operation semantics are separate.
   * Compare exactly the bytes sent (including request id), not a later
   * mutated JS input or merely a payload with the same shape. */
  verifyWireReceipt(receipt: NativeEvaluationWireReceipt, expectedInput: unknown, invocation: object): NativeEvaluationWireVerification {
    if (this.disposed || this.terminated) return { status: "retired-process" };
    const evidence = this.receipts.get(receipt);
    if (!evidence) return { status: "unknown-receipt" };
    if (evidence.invocation !== invocation) return { status: "request-mismatch" };
    let expected: string;
    try {
      expected = `${JSON.stringify({ id: receipt.requestId, ...this.evaluationEnvelope(expectedInput) })}\n`;
    } catch {
      return { status: "request-mismatch" };
    }
    if (expected !== evidence.request) return { status: "request-mismatch" };
    try {
      const response = JSON.parse(evidence.response) as { id: number; payload: unknown;scheduleReceipt?:unknown };
      if (response.id !== receipt.requestId || !equalFinite(response.payload, receipt.payload)||!equalFinite(response.scheduleReceipt,receipt.scheduleReceipt)) return { status: "response-modified" };
      return { status: "correlated-native-response" };
    } catch {
      return { status: "response-modified" };
    }
  }

  /** Explicit private session only. Each batch uses the native process's
   * pinned face, not the current installed-face/export authority. */
  async requestLabelPreview(texts: readonly string[], invocation: object): Promise<NativeLabelPreviewWireReceipt> {
    if (!this.labelPreviewSession || this.disposed || this.terminated)
      throw new Error("Label preview session is not available.");
    if (this.labelPending) throw new Error("Label preview session is busy.");
    if (!invocation || typeof invocation !== "object" || this.dispatchedInvocations.has(invocation))
      throw new Error("Native label invocation must be fresh.");
    if (!validLabelPreviewTexts(texts)) throw new Error("Invalid label preview text batch.");
    const batch = Object.freeze([...texts]), expectedFace = this.labelFace;
    const envelope = { labelPresentation: { kind: "preview-text-v1", texts: batch,
      ...(expectedFace ? { expectedFace } : {}) } satisfies NativeLabelPreviewRequest };
    if (Buffer.byteLength(JSON.stringify({ id: this.nextRequestId, ...envelope })+"\n") > LABEL_PREVIEW_MAX_REQUEST_BYTES)
      throw new Error("Label preview request exceeds bound.");
    this.dispatchedInvocations.add(invocation);
    this.labelPending = true;
    let receipt: NativeLabelPreviewWireReceipt | undefined;
    const timer = setTimeout(() => this.terminate(new Error("Native label preview request deadline.")), 30_000);
    try {
      await this.requestEnvelope(envelope, (id, request, response, payload) => {
        const admitted = parseNativeLabelPreviewPayload(payload, batch);
        if (!admitted || (expectedFace && !equalFinite(admitted.presentation.face, expectedFace)))
          throw new Error("Native label preview receipt missing or inconsistent.");
        receipt = Object.freeze({ [nativeLabelReceipt]: true as const, requestId: id, payload: admitted });
        this.labelReceipts.set(receipt, { invocation, request, response, ...(expectedFace ? { expectedFace } : {}) });
        this.labelFace = admitted.presentation.face;
      });
      if (!receipt || this.disposed || this.terminated) throw new Error("Native label preview session retired.");
      return receipt;
    } catch (error) {
      // Only this private, separately owned child is retired. No ordinary
      // native request is in flight here, and no automatic retry is issued.
      this.terminate(error instanceof Error ? error : new Error(String(error)));
      throw error;
    } finally {
      clearTimeout(timer);
      this.labelPending = false;
    }
  }

  verifyLabelPreviewWireReceipt(receipt: NativeLabelPreviewWireReceipt, texts: readonly string[], invocation: object): NativeEvaluationWireVerification {
    if (this.disposed || this.terminated) return { status: "retired-process" };
    const evidence = this.labelReceipts.get(receipt);
    if (!evidence) return { status: "unknown-receipt" };
    if (evidence.invocation !== invocation || !validLabelPreviewTexts(texts)) return { status: "request-mismatch" };
    const envelope = { id: receipt.requestId, labelPresentation: { kind: "preview-text-v1", texts,
      ...(evidence.expectedFace ? { expectedFace: evidence.expectedFace } : {}) } };
    if (JSON.stringify(envelope)+"\n" !== evidence.request) return { status: "request-mismatch" };
    const response = JSON.parse(evidence.response) as { id: number; payload: unknown };
    return response.id === receipt.requestId && equalFinite(response.payload, receipt.payload) &&
      equalFinite(receipt.payload.presentation.face, this.labelFace)
      ? { status: "correlated-native-response" } : { status: "response-modified" };
  }

  exportOutput(exportOutput: unknown): Promise<unknown> {
    if (this.labelPreviewSession) return Promise.reject(new Error("Output export is not available in a label preview session."));
    return this.requestEnvelope({ exportOutput, ...(this.localLabelPresentation ? { requireLocalLabelFont: true as const } : {}) });
  }

  private requestEnvelope(envelope: { input: unknown; localLabelPresentation?: true;scheduleReceipt?:true } | { exportOutput: unknown; requireLocalLabelFont?: true } | { labelPresentation: NativeLabelPreviewRequest },
    attest?: (id: number, request: string, response: string, payload: unknown) => void): Promise<unknown> {
    if (this.disposed || this.terminated) {
      return Promise.reject(new Error("evaluation_stdio is not available"));
    }
    if (!this.child.stdin.writable) {
      const error = new Error("evaluation_stdio stdin is not writable");
      this.terminate(error);
      return Promise.reject(error);
    }
    const id = this.nextRequestId;
    this.nextRequestId += 1;
    let frame: string;
    try {
      // Serialization failure is local to this request; never register unsent work.
      frame = `${JSON.stringify({ id, ...envelope })}\n`;
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return new Promise<unknown>((resolveRequest, reject) => {
      const resolve = attest ? (payload: unknown, responseLine: string) => {
        try {
          attest(id, frame, responseLine, payload);
          resolveRequest(payload);
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      } : resolveRequest;
      this.pending.set(id, { resolve, reject });
      try {
        // false is backpressure: the frame is still buffered by the Writable.
        this.child.stdin.write(frame, (error) => {
          if (error) this.terminate(error);
        });
      } catch (error) {
        this.terminate(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.recentEvaluationReceipts=[];
    this.rejectAll(new Error("evaluation_stdio disposed"));
    this.lines.close();
    this.killChild();
  }

  private handleLine(line: string): void {
    if (this.disposed || this.terminated) return;
    if (this.labelPreviewSession && Buffer.byteLength(line)+1 > LABEL_PREVIEW_MAX_REPLY_BYTES) {
      this.terminate(new Error("Native label preview reply exceeds bound."));
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(line) as unknown;
    } catch (error) {
      this.terminate(new Error(`Invalid evaluation_stdio response: ${String(error)}`));
      return;
    }
    if (typeof message !== "object" || message === null || !("id" in message) ||
        typeof message.id !== "number" || !Number.isSafeInteger(message.id) || message.id < 0) {
      this.terminate(new Error("Invalid evaluation_stdio response id"));
      return;
    }
    const hasPayload = "payload" in message;
    const hasError = "error" in message;
    if (hasPayload === hasError || ("error" in message && typeof message.error !== "string")) {
      this.terminate(new Error("Invalid evaluation_stdio response payload"));
      return;
    }
    if (this.labelPreviewSession && Object.keys(message).length !== 2) {
      this.terminate(new Error("Unexpected native label preview reply fields."));
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    if ("error" in message && typeof message.error === "string") pending.reject(new Error(message.error));
    else if ("payload" in message) pending.resolve(message.payload, line);
  }

  private terminate(error: Error, kill = true): void {
    if (this.disposed || this.terminated) return;
    this.terminated = true;
    this.recentEvaluationReceipts=[];
    this.rejectAll(error);
    this.lines.close();
    if (kill) this.killChild();
    this.onTerminated();
  }

  private killChild(): void {
    if (this.killed) return;
    this.killed = true;
    this.child.kill();
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

export type RustEvaluationProcessFactory = (onTerminated: () => void) => RustEvaluationProcess;

/** Lazy owner shared by Node production hosts. */
export class RustEvaluationProcessOwner {
  private process: RustEvaluationProcess | null = null;

  constructor(private readonly create: RustEvaluationProcessFactory) {}

  get(): RustEvaluationProcess {
    if (this.process) return this.process;
    const created = this.create(() => {
      if (this.process === created) this.process = null;
    });
    this.process = created;
    return created;
  }

  dispose(): void {
    this.process?.dispose();
    this.process = null;
  }
}

export const resolveRustEvaluationBinaryPath = (
  repositoryRoot: string,
  environment: NodeJS.ProcessEnv = process.env
): string => environment.NUINUICAD_RUST_EVALUATION_BINARY ??
  resolve(repositoryRoot, "rust-evaluator", "target", "debug", "evaluation_stdio");

import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { performance } from "node:perf_hooks";

export interface RustStdioLifecycleMetadata {
  caseId?: string;
  pid?: number;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  reason?: string;
  requestElapsedMs?: number;
}

const diagnosticSources = [
  "child-error",
  "child-exit",
  "child-close",
  "stdin-error",
  "stdout-error",
  "stderr-error",
  "request",
  "request-deadline",
  "request-rejection-after-dispose",
  "late-request-rejection",
  "dispose",
  "dispose-error",
  "watchdog",
  "cleanup-error",
  "cleanup-timeout",
  "cleanup-sigkill-error",
  "cleanup-wait",
  "compiler-resource-error",
  "unclassified"
] as const;
type DiagnosticSource = typeof diagnosticSources[number];

const diagnosticSourceSet = new Set<string>(diagnosticSources);
const diagnosticReasonSet = new Set([
  "stdin",
  "stdout",
  "stderr",
  "request-rejected",
  "request-deadline",
  "suite-cleanup",
  "suite-cleanup-retry",
  "repeated-suite-cleanup",
  "watchdog"
]);
const diagnosticErrorCodeSet = new Set([
  "EPIPE",
  "ERR_STREAM_DESTROYED",
  "EIO",
  "ENOENT",
  "EACCES",
  "ECONNRESET",
  "ETIMEDOUT",
  "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
  "ERR_STREAM_PREMATURE_CLOSE"
]);
const diagnosticSignalSet = new Set([
  "SIGABRT", "SIGALRM", "SIGBUS", "SIGCHLD", "SIGCONT", "SIGFPE", "SIGHUP", "SIGILL", "SIGINT", "SIGIO", "SIGIOT",
  "SIGKILL", "SIGPIPE", "SIGPOLL", "SIGPROF", "SIGPWR", "SIGQUIT", "SIGSEGV", "SIGSTOP", "SIGSYS", "SIGTERM",
  "SIGTRAP", "SIGTSTP", "SIGTTIN", "SIGTTOU", "SIGURG", "SIGUSR1", "SIGUSR2", "SIGVTALRM", "SIGWINCH", "SIGXCPU", "SIGXFSZ"
]);

export interface RustStdioLifecycleRecord {
  source: DiagnosticSource;
  elapsedMs: number;
  caseId?: string;
  pid?: number;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  reason?: string;
  requestElapsedMs?: number;
  errorCode?: string;
}

export interface RustStdioLifecycleSnapshot {
  primaryFailure?: RustStdioLifecycleRecord;
  secondaryFailures: RustStdioLifecycleRecord[];
  failureObservations: Array<RustStdioLifecycleRecord & { relation: "primary" | "same-cause" | "secondary" }>;
  expectedTeardownEvents: RustStdioLifecycleRecord[];
  disposed: boolean;
  observing: boolean;
}

interface FailureEntry extends RustStdioLifecycleRecord {
  cause: Error;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function allowlistedErrorCode(error: Error): string | undefined {
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === "string" && diagnosticErrorCodeSet.has(code) ? code : undefined;
}

function diagnosticCaseId(caseId: string | undefined): string | undefined {
  return caseId && /^[\p{L}\p{N}][\p{L}\p{N}._:-]{0,127}$/u.test(caseId) ? caseId : undefined;
}

export class RustStdioTestLifecycle {
  private readonly startedAt: number;
  private readonly requestTimerCleanups = new Set<() => void>();
  private readonly observerCleanups: Array<() => void> = [];
  private readonly secondaryFailures: RustStdioLifecycleRecord[] = [];
  private readonly failureObservations: Array<RustStdioLifecycleRecord & { relation: "primary" | "same-cause" | "secondary" }> = [];
  private readonly expectedTeardownEvents: RustStdioLifecycleRecord[] = [];
  private primaryFailure?: FailureEntry;
  private activeCaseId?: string;
  private lastCaseId?: string;
  private disposed = false;
  private observing = false;

  constructor(private readonly disposeOwnedProcess: () => void, private readonly now: () => number = () => performance.now()) {
    this.startedAt = this.now();
  }

  get primaryError(): Error | undefined {
    return this.primaryFailure?.cause;
  }

  recordFailure(source: string, value: unknown, metadata: RustStdioLifecycleMetadata = {}): Error {
    const error = asError(value);
    const record = this.record(source, error, metadata);
    if (!this.primaryFailure) {
      this.primaryFailure = { ...record, cause: error };
      this.failureObservations.push({ ...record, relation: "primary" });
      return error;
    }

    const relation = error === this.primaryFailure.cause ? "same-cause" : "secondary";
    this.failureObservations.push({ ...record, relation });
    if (relation === "secondary") this.secondaryFailures.push(record);
    return this.primaryFailure.cause;
  }

  observeChild(child: ChildProcessWithoutNullStreams): void {
    if (this.observing) throw new Error("Rust lifecycle is already observing a child");
    this.observing = true;
    const metadata = (): RustStdioLifecycleMetadata => ({ caseId: this.activeCaseId ?? this.lastCaseId, pid: child.pid });
    const onError = (error: Error) => this.recordFailure("child-error", error, metadata());
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      const details = { ...metadata(), exitCode: code, signal };
      if (this.disposed) this.recordExpected("child-exit", undefined, details);
      else this.recordFailure("child-exit", new Error("Rust child exited"), details);
    };
    const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
      const details = { ...metadata(), exitCode: code, signal };
      if (this.disposed) this.recordExpected("child-close", undefined, details);
      else this.recordFailure("child-close", new Error("Rust child closed unexpectedly"), details);
    };
    const onStreamError = (stream: "stdin" | "stdout" | "stderr") => (error: NodeJS.ErrnoException) => {
      const details = { ...metadata(), reason: stream };
      if (this.disposed && ["EPIPE", "ERR_STREAM_DESTROYED"].includes(error.code ?? "")) {
        this.recordExpected(`${stream}-error`, error, details);
      } else {
        this.recordFailure(`${stream}-error`, error, details);
      }
    };
    const onStdinError = onStreamError("stdin");
    const onStdoutError = onStreamError("stdout");
    const onStderrError = onStreamError("stderr");

    child.on("error", onError);
    child.on("exit", onExit);
    child.on("close", onClose);
    child.stdin.on("error", onStdinError);
    child.stdout.on("error", onStdoutError);
    child.stderr.on("error", onStderrError);
    this.observerCleanups.push(() => child.off("error", onError));
    this.observerCleanups.push(() => child.off("exit", onExit));
    this.observerCleanups.push(() => child.off("close", onClose));
    this.observerCleanups.push(() => child.stdin.off("error", onStdinError));
    this.observerCleanups.push(() => child.stdout.off("error", onStdoutError));
    this.observerCleanups.push(() => child.stderr.off("error", onStderrError));
  }

  stopObserving(): void {
    for (const cleanup of this.observerCleanups.splice(0).reverse()) cleanup();
    this.observing = false;
  }

  request<T>(
    startRequest: () => Promise<T>,
    options: { caseId: string; timeoutMs: number; timeoutError: () => Error }
  ): Promise<T> {
    const requestStartedAt = this.now();
    this.activeCaseId = options.caseId;
    this.lastCaseId = options.caseId;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const clearTimer = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        this.requestTimerCleanups.delete(clearTimer);
      };
      const clearCase = () => {
        if (this.activeCaseId === options.caseId) this.activeCaseId = undefined;
      };
      this.requestTimerCleanups.add(clearTimer);

      let requestPromise: Promise<T>;
      try {
        requestPromise = startRequest();
      } catch (error) {
        requestPromise = Promise.reject(error);
      }

      Promise.resolve(requestPromise).then(value => {
        if (settled) return;
        settled = true;
        clearTimer();
        clearCase();
        if (this.primaryFailure) reject(this.primaryFailure.cause);
        else resolve(value);
      }, error => {
        if (settled) {
          if (this.disposed) this.recordExpected("request-rejection-after-dispose", error, { caseId: options.caseId });
          else this.recordFailure("late-request-rejection", error, { caseId: options.caseId });
          return;
        }
        const primary = this.recordFailure("request", error, {
          caseId: options.caseId,
          reason: "request-rejected",
          requestElapsedMs: Math.max(0, this.now() - requestStartedAt)
        });
        settled = true;
        clearTimer();
        clearCase();
        reject(primary);
      });

      timer = setTimeout(() => {
        if (settled) return;
        const timeout = options.timeoutError();
        const primary = this.recordFailure("request-deadline", timeout, {
          caseId: options.caseId,
          reason: "request-deadline",
          requestElapsedMs: Math.max(0, this.now() - requestStartedAt)
        });
        settled = true;
        clearTimer();
        clearCase();
        // Settle the caller's promise before dispose can synchronously reject the request.
        reject(primary);
        this.disposeProcess("request-deadline", { caseId: options.caseId });
      }, options.timeoutMs);
    });
  }

  disposeProcess(reason: string, metadata: RustStdioLifecycleMetadata = {}): boolean {
    if (this.disposed) return false;
    this.disposed = true;
    this.recordExpected("dispose", undefined, { ...metadata, reason });
    for (const clearTimer of [...this.requestTimerCleanups]) clearTimer();
    try {
      this.disposeOwnedProcess();
    } catch (error) {
      this.recordFailure("dispose-error", error, { ...metadata, reason });
    }
    return true;
  }

  snapshot(): RustStdioLifecycleSnapshot {
    return {
      primaryFailure: this.primaryFailure ? this.publicFailure(this.primaryFailure) : undefined,
      secondaryFailures: [...this.secondaryFailures],
      failureObservations: [...this.failureObservations],
      expectedTeardownEvents: [...this.expectedTeardownEvents],
      disposed: this.disposed,
      observing: this.observing
    };
  }

  private record(source: string, error: Error | undefined, metadata: RustStdioLifecycleMetadata): RustStdioLifecycleRecord {
    const { caseId = this.activeCaseId ?? this.lastCaseId, pid, exitCode, signal, reason, requestElapsedMs } = metadata;
    const code = error ? allowlistedErrorCode(error) : undefined;
    const safeSignal = signal === null || (signal !== undefined && diagnosticSignalSet.has(signal)) ? signal : undefined;
    const safeReason = reason && diagnosticReasonSet.has(reason) ? reason : undefined;
    return {
      source: diagnosticSourceSet.has(source) ? source as DiagnosticSource : "unclassified",
      elapsedMs: Math.max(0, this.now() - this.startedAt),
      ...(diagnosticCaseId(caseId) ? { caseId: diagnosticCaseId(caseId) } : {}),
      ...(typeof pid === "number" && Number.isSafeInteger(pid) && pid > 0 ? { pid } : {}),
      ...(exitCode === null || (typeof exitCode === "number" && Number.isSafeInteger(exitCode)) ? { exitCode } : {}),
      ...(safeSignal !== undefined ? { signal: safeSignal } : {}),
      ...(safeReason ? { reason: safeReason } : {}),
      ...(typeof requestElapsedMs === "number" && Number.isFinite(requestElapsedMs) && requestElapsedMs >= 0 ? { requestElapsedMs } : {}),
      ...(code ? { errorCode: code } : {})
    };
  }

  private recordExpected(source: string, error: unknown, metadata: RustStdioLifecycleMetadata): void {
    const normalized = error === undefined ? undefined : asError(error);
    this.expectedTeardownEvents.push(this.record(source, normalized, metadata));
  }

  private publicFailure(entry: FailureEntry): RustStdioLifecycleRecord {
    return {
      source: entry.source,
      elapsedMs: entry.elapsedMs,
      ...(entry.caseId ? { caseId: entry.caseId } : {}),
      ...(typeof entry.pid === "number" ? { pid: entry.pid } : {}),
      ...(entry.exitCode !== undefined ? { exitCode: entry.exitCode } : {}),
      ...(entry.signal !== undefined ? { signal: entry.signal } : {}),
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.requestElapsedMs !== undefined ? { requestElapsedMs: entry.requestElapsedMs } : {}),
      ...(entry.errorCode ? { errorCode: entry.errorCode } : {})
    };
  }
}

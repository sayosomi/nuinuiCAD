import { EventEmitter } from "node:events";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { performance } from "node:perf_hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RustStdioTestLifecycle } from "./rustStdioTestLifecycle";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function observed<T>(promise: Promise<T>) {
  return promise.then(
    value => ({ status: "resolved" as const, value }),
    error => ({ status: "rejected" as const, error })
  );
}

function fakeChild() {
  const child = Object.assign(new EventEmitter(), {
    pid: 48152,
    stdin: new EventEmitter(),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: vi.fn(() => true)
  });
  return child as unknown as ChildProcessWithoutNullStreams;
}

afterEach(() => vi.useRealTimers());

describe("Rust stdio test lifecycle", () => {
  it("reproduces the Base disposal-error masking with a controlled timer", async () => {
    vi.useFakeTimers({ now: 1_000, toFake: ["performance", "setTimeout", "clearTimeout"] });
    const deadlineError = new Error("case-a: persistent Rust timeout");
    const pendingRequest = deferred<never>();
    const process = {
      dispose: vi.fn(() => pendingRequest.reject(new Error("evaluation_stdio disposed")))
    };
    const legacyRace = Promise.race([
      pendingRequest.promise,
      new Promise<never>((_, reject) => setTimeout(() => {
        process.dispose();
        reject(deadlineError);
      }, 10_000))
    ]);
    const resultPromise = observed(legacyRace);

    await vi.advanceTimersByTimeAsync(10_000);
    const result = await resultPromise;

    expect(result.status).toBe("rejected");
    if (result.status === "rejected") expect(result.error).toMatchObject({ message: "evaluation_stdio disposed" });
    expect(process.dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps the deadline when disposal synchronously rejects the pending request", async () => {
    vi.useFakeTimers({ now: 1_000, toFake: ["performance", "setTimeout", "clearTimeout"] });
    const pendingRequest = deferred<never>();
    const process = { dispose: vi.fn(() => pendingRequest.reject(new Error("evaluation_stdio disposed"))) };
    const lifecycle = new RustStdioTestLifecycle(() => process.dispose(), () => performance.now());
    const request = lifecycle.request(() => pendingRequest.promise, {
      caseId: "case-deadline",
      timeoutMs: 10_000,
      timeoutError: () => new Error("case-deadline: persistent Rust timeout")
    });
    const resultPromise = observed(request);

    await vi.advanceTimersByTimeAsync(10_000);

    const result = await resultPromise;
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") expect(result.error).toMatchObject({ message: "case-deadline: persistent Rust timeout" });
    expect(lifecycle.snapshot().primaryFailure).toMatchObject({
      source: "request-deadline",
      caseId: "case-deadline",
      requestElapsedMs: 10_000
    });
    expect(process.dispose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    {
      name: "child error",
      source: "child-error",
      emit: (child: ChildProcessWithoutNullStreams, error: Error) => child.emit("error", error),
      eventError: new Error("spawn failed"),
      expectedMessage: "spawn failed",
      expectedMetadata: {},
      requestError: new Error("pending request rejected")
    },
    {
      name: "child exit",
      source: "child-exit",
      emit: (child: ChildProcessWithoutNullStreams, error: Error) => { void error; child.emit("exit", 17, null); },
      eventError: undefined,
      expectedMessage: "Rust child exited",
      expectedMetadata: { exitCode: 17, signal: null },
      requestError: new Error("evaluation_stdio exited")
    },
    {
      name: "child close",
      source: "child-close",
      emit: (child: ChildProcessWithoutNullStreams, error: Error) => { void error; child.emit("close", 23, "SIGTERM"); },
      eventError: undefined,
      expectedMessage: "Rust child closed unexpectedly",
      expectedMetadata: { exitCode: 23, signal: "SIGTERM" },
      requestError: new Error("request rejected on close")
    },
    {
      name: "stream error",
      source: "stdin-error",
      emit: (child: ChildProcessWithoutNullStreams, error: Error) => child.stdin.emit("error", error),
      eventError: Object.assign(new Error("write failed"), { code: "EIO" }),
      expectedMessage: "write failed",
      expectedMetadata: { errorCode: "EIO" },
      requestError: new Error("request rejected on stream error")
    }
  ])("retains a first $name cause", async ({ source, emit, eventError, expectedMessage, expectedMetadata, requestError }) => {
    vi.useFakeTimers({ now: 2_000, toFake: ["performance", "setTimeout", "clearTimeout"] });
    const child = fakeChild();
    const pendingRequest = deferred<never>();
    const process = { dispose: vi.fn(() => pendingRequest.reject(new Error("evaluation_stdio disposed"))) };
    const lifecycle = new RustStdioTestLifecycle(() => process.dispose(), () => performance.now());
    lifecycle.observeChild(child);
    const request = lifecycle.request(() => pendingRequest.promise, {
      caseId: "case-event-first",
      timeoutMs: 10_000,
      timeoutError: () => new Error("request timeout")
    });
    const resultPromise = observed(request);

    emit(child, eventError ?? requestError);
    pendingRequest.reject(requestError);

    const result = await resultPromise;
    expect(result.status).toBe("rejected");
    const snapshot = lifecycle.snapshot();
    expect(snapshot.primaryFailure).toMatchObject({ source, caseId: "case-event-first", pid: 48152, message: expectedMessage, ...expectedMetadata });
    expect(snapshot.primaryFailure?.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(process.dispose).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    lifecycle.disposeProcess("suite-cleanup");
    lifecycle.stopObserving();
  });

  it("keeps later watchdog and cleanup failures separate from expected teardown", async () => {
    vi.useFakeTimers({ now: 3_000, toFake: ["performance", "setTimeout", "clearTimeout"] });
    const child = fakeChild();
    const pendingRequest = deferred<never>();
    const process = {
      dispose: vi.fn(() => {
        child.emit("exit", null, "SIGTERM");
        child.stdin.emit("error", Object.assign(new Error("pipe closed"), { code: "EPIPE" }));
        child.emit("close", null, "SIGTERM");
        pendingRequest.reject(new Error("evaluation_stdio disposed"));
      })
    };
    const lifecycle = new RustStdioTestLifecycle(() => process.dispose(), () => performance.now());
    lifecycle.observeChild(child);
    const request = lifecycle.request(() => pendingRequest.promise, {
      caseId: "case-timeout-first",
      timeoutMs: 10_000,
      timeoutError: () => new Error("case-timeout-first: persistent Rust timeout")
    });
    const resultPromise = observed(request);

    await vi.advanceTimersByTimeAsync(10_000);
    lifecycle.recordFailure("watchdog", new Error("Rust process lifetime exceeded 10 minutes"), { pid: child.pid });
    lifecycle.recordFailure("cleanup-error", new Error("cleanup observer failed"), { pid: child.pid });
    child.stdin.emit("error", Object.assign(new Error("stream failed after teardown"), { code: "EIO" }));
    child.emit("error", new Error("late child error"));

    const result = await resultPromise;
    const snapshot = lifecycle.snapshot();
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") expect(result.error).toMatchObject({ message: "case-timeout-first: persistent Rust timeout" });
    expect(snapshot.primaryFailure).toMatchObject({ source: "request-deadline", caseId: "case-timeout-first" });
    expect(snapshot.secondaryFailures.map(failure => failure.source)).toEqual(["watchdog", "cleanup-error", "stdin-error", "child-error"]);
    expect(snapshot.expectedTeardownEvents.map(event => event.source)).toEqual(expect.arrayContaining([
      "dispose", "child-exit", "stdin-error", "child-close", "request-rejection-after-dispose"
    ]));
    expect(snapshot.expectedTeardownEvents.find(event => event.source === "stdin-error")).toMatchObject({ errorCode: "EPIPE" });
    expect(lifecycle.disposeProcess("repeated-suite-cleanup")).toBe(false);
    expect(process.dispose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    lifecycle.stopObserving();
    expect(child.listenerCount("error")).toBe(0);
    expect(child.listenerCount("exit")).toBe(0);
    expect(child.listenerCount("close")).toBe(0);
    expect(child.stdin.listenerCount("error")).toBe(0);
  });

  it("clears a successful request deadline without disposing the process", async () => {
    vi.useFakeTimers({ now: 4_000, toFake: ["performance", "setTimeout", "clearTimeout"] });
    const pendingRequest = deferred<string>();
    const process = { dispose: vi.fn() };
    const lifecycle = new RustStdioTestLifecycle(() => process.dispose(), () => performance.now());
    const request = lifecycle.request(() => pendingRequest.promise, {
      caseId: "case-success",
      timeoutMs: 10_000,
      timeoutError: () => new Error("request timeout")
    });
    const resultPromise = observed(request);

    pendingRequest.resolve("ok");

    await expect(resultPromise).resolves.toMatchObject({ status: "resolved", value: "ok" });
    expect(vi.getTimerCount()).toBe(0);
    expect(process.dispose).not.toHaveBeenCalled();
    expect(lifecycle.snapshot().primaryFailure).toBeUndefined();
  });

  it("latches cleanup failures during normal shutdown and still removes observers", () => {
    const child = fakeChild();
    const cleanupError = new Error("dispose failed");
    const lifecycle = new RustStdioTestLifecycle(() => { throw cleanupError; });
    lifecycle.observeChild(child);

    expect(lifecycle.disposeProcess("suite-cleanup", { pid: child.pid })).toBe(true);
    expect(lifecycle.disposeProcess("suite-cleanup-retry", { pid: child.pid })).toBe(false);
    expect(lifecycle.primaryError).toBe(cleanupError);
    lifecycle.stopObserving();
    expect(lifecycle.snapshot().observing).toBe(false);
    expect(child.listenerCount("error")).toBe(0);
    expect(child.stdin.listenerCount("error")).toBe(0);
  });
});

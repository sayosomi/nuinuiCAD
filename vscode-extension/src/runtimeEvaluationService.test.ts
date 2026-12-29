import { describe, expect, it, vi } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationResultToPayload, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { queryDslTextRawNumericEvaluationResult, queryDslTransformationNumericEvaluationResult, queryDslEvaluationResult, queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslSelectedLegacyNumericEvaluationResult, type SourceSnapshot } from "@nuinuicad/nui-language";
import {
  createLanguageAnalysisSession,
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import { createNuiRuntimeEvaluationService } from "./runtimeEvaluationService";

const sourceSnapshotFor = (source: string, sourceRevision: number): SourceSnapshot => ({
  normalizedSource: source.replace(/\r\n/g, "\n"),
  sourceRevision
});

const validSource = "nui 1\npoint A = coordinate(x: 0, y: 1)\n";
const nextSource = "nui 1\npoint B = coordinate(x: 2, y: 3)\n";
const fatalSource = "nui 1\npoint A = coordinate(";
const scalarSource = "nui 1\nconst x: number = 1\npoint A = coordinate(x: x, y: 0)\n";
const recoverableErrorSource = "nui 1\nconst width: number = missing\npoint A = coordinate(x: 0, y: 1)\n";

const payloadFor = (
  session: NuiLanguageAnalysisSession,
  source: SourceSnapshot
): EvaluationPayload => {
  const semantic = currentCompiledSemanticSnapshotFor(session, source);
  if (!semantic || !isLastGoodDslDocument(semantic.compiled)) {
    throw new Error("expected a complete exact-current compiled document");
  }
  const options = buildEvaluationOptions({
    compiledDocument: semantic.compiled,
    evaluationLimitIndex: undefined
  });
  return evaluationResultToPayload(
    evaluateElementsReference(semantic.compiled.document.elements, options)
  );
};

const requestFor = ({
  session,
  source = validSource,
  sourceRevision = 1,
  documentVersion = 1,
  documentKey = "file:///pattern.nui"
}: {
  session: NuiLanguageAnalysisSession;
  source?: string;
  sourceRevision?: number;
  documentVersion?: number;
  documentKey?: string;
}) => ({
  documentKey,
  documentVersion,
  source: sourceSnapshotFor(source, sourceRevision),
  session
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

it("#1943 refuses a forged move selector before dispatch and does not retry a failed Rust attempt", async () => {
  const clause = "move L (from: (0, 0), to: (3, 0), scale: n)";
  const source = ["nui 1", "const n: number = 2", "line L = segment(start: (0, 0), end: (2, 0))", clause].join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const selection = queryDslTransformationNumericEvaluationResult(compiled, { line: 3, character: clause.lastIndexOf("n") });
  if (!selection) throw new Error("missing actual canonical move carrier");
  const request = requestFor({ session, source, sourceRevision: session.getSourceRevision() });
  const transport = vi.fn().mockRejectedValue(new Error("transport failed"));
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: transport }) } as never,
    isDocumentCurrent: () => true
  });
  const forged = { ...selection.selector, targets: [{ ownerId: "other-line", stagePath: [] }] } as const;
  expect(await service.evaluateCurrent({ ...request, inspectionSelector: forged })).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  expect(await service.evaluateCurrent({ ...request, inspectionSelector: selection.selector, allowRustFallback: true })).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(1);
});

describe("VS Code current runtime evaluation service", () => {
  it("keeps an exact-current runtime request available for recoverable language errors", async () => {
    const session = createLanguageAnalysisSession(recoverableErrorSource);
    const source = sourceSnapshotFor(recoverableErrorSource, session.getSourceRevision());
    expect(session.diagnostics().some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(session.runtimeEvaluationSnapshot()).toMatchObject({
      sourceText: recoverableErrorSource,
      sourceRevision: source.sourceRevision
    });
    const requestRust = vi.fn().mockResolvedValue(payloadFor(session, source));
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: () => true
    });

    const snapshot = await service.evaluateCurrent(requestFor({
      session,
      source: recoverableErrorSource,
      sourceRevision: source.sourceRevision
    }));

    expect(snapshot).toMatchObject({
      proof: {
        normalizedSource: recoverableErrorSource,
        sourceRevision: source.sourceRevision
      },
      compiled: expect.any(Object),
      evaluation: expect.any(Object)
    });
  });

  it("evaluates an exact-current document through the shared Rust process owner", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const source = sourceSnapshotFor(validSource, 1);
    const requestRust = vi.fn().mockResolvedValue(payloadFor(session, source));
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: (_documentKey, documentVersion) => documentVersion === 1
    });

    const snapshot = await service.evaluateCurrent(requestFor({ session }));

    expect(requestRust).toHaveBeenCalledTimes(1);
    expect(snapshot).toMatchObject({
      proof: {
        documentKey: "file:///pattern.nui",
        documentVersion: 1,
        sourceRevision: 1,
        normalizedSource: validSource
      },
      source: "rust",
      rustEligible: true,
      compiled: expect.any(Object),
      evaluation: expect.any(Object)
    });
    expect(snapshot?.evaluation.computedGeometry.size).toBe(1);
  });

  it("fails closed for stale source, stale document version, and fatal current source", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const requestRust = vi.fn();
    let currentVersion = 1;
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: (_documentKey, documentVersion) => documentVersion === currentVersion
    });

    expect(await service.evaluateCurrent(requestFor({
      session,
      source: nextSource,
      sourceRevision: 1
    }))).toBeUndefined();

    currentVersion = 2;
    expect(await service.evaluateCurrent(requestFor({ session, documentVersion: 1 }))).toBeUndefined();

    session.replaceSource(fatalSource);
    expect(await service.evaluateCurrent(requestFor({
      session,
      source: fatalSource,
      sourceRevision: 2,
      documentVersion: 2
    }))).toBeUndefined();
    expect(requestRust).not.toHaveBeenCalled();
  });

  it("shares matching in-flight work and reuses the exact-proof cache", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const source = sourceSnapshotFor(validSource, 1);
    const pending = deferred<EvaluationPayload>();
    const requestRust = vi.fn().mockReturnValue(pending.promise);
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: () => true
    });
    const request = requestFor({ session });

    const first = service.evaluateCurrent(request);
    const second = service.evaluateCurrent(request);

    expect(second).toBe(first);
    expect(requestRust).toHaveBeenCalledTimes(1);

    pending.resolve(payloadFor(session, source));
    const firstSnapshot = await first;
    expect(await second).toBe(firstSnapshot);

    const cachedSnapshot = await service.evaluateCurrent(request);
    expect(cachedSnapshot).toBe(firstSnapshot);
    expect(requestRust).toHaveBeenCalledTimes(1);
  });

  it("discards an old completion after text invalidation and accepts the new exact proof", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const oldSource = sourceSnapshotFor(validSource, 1);
    const pending = deferred<EvaluationPayload>();
    const requestRust = vi.fn().mockReturnValueOnce(pending.promise);
    let currentVersion = 1;
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: (_documentKey, documentVersion) => documentVersion === currentVersion
    });

    const oldRequest = service.evaluateCurrent(requestFor({ session }));
    session.replaceSource(nextSource);
    currentVersion = 2;
    service.invalidateDocument("file:///pattern.nui");
    pending.resolve(payloadFor(createLanguageAnalysisSession(validSource), oldSource));

    expect(await oldRequest).toBeUndefined();

    const newSource = sourceSnapshotFor(nextSource, 2);
    requestRust.mockResolvedValueOnce(payloadFor(session, newSource));
    const current = await service.evaluateCurrent(requestFor({
      session,
      source: nextSource,
      sourceRevision: 2,
      documentVersion: 2
    }));

    expect(current?.proof).toMatchObject({ documentVersion: 2, sourceRevision: 2 });
    expect(requestRust).toHaveBeenCalledTimes(2);
  });

  it("drops a completion when the host document version changes while Rust is running", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const source = sourceSnapshotFor(validSource, 1);
    const pending = deferred<EvaluationPayload>();
    const requestRust = vi.fn().mockReturnValue(pending.promise);
    let currentVersion = 1;
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: (_documentKey, documentVersion) => documentVersion === currentVersion
    });

    const result = service.evaluateCurrent(requestFor({ session }));
    currentVersion = 2;
    pending.resolve(payloadFor(session, source));

    expect(await result).toBeUndefined();
  });

  it("invalidates document work on close and all work on dispose", async () => {
    const session = createLanguageAnalysisSession(validSource);
    const source = sourceSnapshotFor(validSource, 1);
    const pending = deferred<EvaluationPayload>();
    const requestRust = vi.fn().mockReturnValue(pending.promise);
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
      isDocumentCurrent: () => true
    });

    const result = service.evaluateCurrent(requestFor({ session }));
    service.closeDocument("file:///pattern.nui");
    pending.resolve(payloadFor(session, source));
    expect(await result).toBeUndefined();

    service.dispose();
    expect(await service.evaluateCurrent(requestFor({ session }))).toBeUndefined();
  });

  it("uses the TypeScript compatibility fallback only for ordinary Rust failures", async () => {
    const plainSession = createLanguageAnalysisSession(validSource);
    const plainRequestRust = vi.fn().mockRejectedValue(new Error("stdio unavailable"));
    const plainService = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: plainRequestRust }) } as never,
      isDocumentCurrent: () => true
    });

    const fallback = await plainService.evaluateCurrent(requestFor({ session: plainSession }));
    expect(fallback).toMatchObject({ source: "fallback", rustEligible: true });
    expect(fallback?.evaluation.computedGeometry.size).toBe(1);

    const scalarSession = createLanguageAnalysisSession(scalarSource);
    const scalarRequestRust = vi.fn().mockRejectedValue(new Error("stdio unavailable"));
    const scalarService = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: scalarRequestRust }) } as never,
      isDocumentCurrent: () => true
    });

    expect(await scalarService.evaluateCurrent(requestFor({
      session: scalarSession,
      source: scalarSource
    }))).toBeUndefined();
    expect(scalarRequestRust).toHaveBeenCalledTimes(1);
  });
});


it("#2148 rejects stale slot or subtree proof before dispatching an evaluator", async () => {
  const source = "nui 1\nconst n: number = 2\npoint A = coordinate(x: n + 3, y: 7)\n";
  const session = createLanguageAnalysisSession(source);
  const request = requestFor({ session, source, sourceRevision: session.getSourceRevision() });
  const semantic = session.runtimeEvaluationSnapshot()!;
  const selector = queryDslDrawableNumericEvaluationResult(semantic.compiled, {
    line: 2, character: source.split("\n")[2]!.indexOf("+")
  })!.selector;
  expect(selector.parameterKey).toBe("x");
  const rust = vi.fn();
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: rust } as never, isDocumentCurrent: () => true
  });
  for (const inspectionSelector of [
    { ...selector, parameterKey: "y" as const },
    { ...selector, elementId: "another-document" },
    { ...selector, targetSpan: { start: 1, end: 4 } },
    { ...selector, targetPath: [{ role: "argument" as const, index: 0 }] }
  ]) {
    expect(await service.evaluateCurrent({ ...request, inspectionSelector })).toBeUndefined();
  }
  expect(rust).not.toHaveBeenCalled();
  service.dispose();
});

it.each([false, true])("#2148 dispatches one exact typed coordinate through the real Host service (ordered=%s)", async ordered => {
  const lines = [
    "nui 1", "const n: number = 2",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "point A = coordinate(x: n + 3, y: n * 4)"
  ];
  const source = lines.join("\n");
  const session = createLanguageAnalysisSession(source);
  const request = requestFor({ session, source, sourceRevision: session.getSourceRevision() });
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const line = lines.length - 1;
  const x = queryDslDrawableNumericEvaluationResult(compiled, { line, character: lines[line]!.indexOf("+") })!.selector;
  const y = queryDslDrawableNumericEvaluationResult(compiled, { line, character: lines[line]!.indexOf("*") })!.selector;
  expect(x.mode).toBe(ordered ? "ordered" : "ordinary");
  const payload = (inspectionSelector: typeof x) => evaluationResultToPayload(
    evaluateElementsReference(compiled.document.elements, { ...options, inspectionSelector })
  );

  const inspect = async (rust: ReturnType<typeof vi.fn>) => {
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: rust }) } as never,
      isDocumentCurrent: () => true
    });
    try {
      return await service.evaluateCurrent({ ...request, inspectionSelector: x });
    } finally {
      service.dispose();
    }
  };
  const successful = vi.fn().mockResolvedValue(payload(x));
  const snapshot = await inspect(successful);
  expect(successful).toHaveBeenCalledTimes(1);
  expect(successful.mock.calls[0]![0]).toMatchObject({ inspectionSelector: x });
  expect(Boolean(successful.mock.calls[0]![0].scalarProgram)).toBe(!ordered);
  expect(Boolean(successful.mock.calls[0]![0].bindingVersions)).toBe(ordered);
  expect(snapshot).toMatchObject({ source: "rust", rustEligible: true,
    evaluation: { inspectionResult: { selector: x, status: "ok", ownerRoot: { kind: "number", value: 5 } } } });

  const wrongSlot = vi.fn().mockResolvedValue(payload(y));
  expect(await inspect(wrongSlot)).toBeUndefined();
  expect(wrongSlot).toHaveBeenCalledTimes(1);
  const failure = vi.fn().mockRejectedValue(new Error("stdio unavailable"));
  expect(await inspect(failure)).toBeUndefined();
  expect(failure).toHaveBeenCalledTimes(1);
});

it.each(["no-program", "ordinary-program", "ordered"] as const)(
  "#2148 dispatches a proved literal exactly once through the Host Rust route (%s)", async mode => {
    const point = "point P = coordinate(x: -2.5, y: 0)";
    const lines = ["nui 1",
      ...(mode === "ordinary-program" ? ["const n: number = 2"] : []),
      ...(mode === "ordered" ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"] : []),
      point
    ];
    const source = lines.join("\n");
    const session = createLanguageAnalysisSession(source);
    const compiled = session.runtimeEvaluationSnapshot()!.compiled;
    const inspectionSelector = queryDslDrawableNumericLiteralEvaluationResult(compiled, {
      line: lines.length - 1, character: point.indexOf("-2.5")
    })!.selector;
    const request = { ...requestFor({ session, source, sourceRevision: session.getSourceRevision() }), inspectionSelector };
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    expect(!!options.scalarProgram).toBe(mode !== "no-program");
    const payload = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, {
      ...options, inspectionSelector
    }));
    const result = payload.inspectionResult;
    if (result?.status !== "ok" || result.selector.ownerKind !== "drawableNumericLiteral") throw new Error("missing literal result");
    const wrongEcho = { ...payload, inspectionResult: { ...result, selector: { ...result.selector, parameterKey: "y" } } };
    const rust = vi.fn().mockResolvedValueOnce(payload).mockResolvedValueOnce(wrongEcho)
      .mockRejectedValueOnce(new Error("stdio unavailable"));
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner: { get: () => ({ request: rust }) } as never, isDocumentCurrent: () => true
    });
    try {
      expect(await service.evaluateCurrent({ ...request, inspectionSelector: { ...inspectionSelector, parameterKey: "y" } }))
        .toBeUndefined();
      expect(rust).not.toHaveBeenCalled();
      expect(await service.evaluateCurrent(request)).toMatchObject({ source: "rust", evaluation: {
        inspectionResult: { status: "ok", selector: inspectionSelector, ownerRoot: { kind: "number", value: -2.5 } }
      } });
      expect(rust).toHaveBeenCalledTimes(1);
      expect(rust.mock.calls[0]?.[0]).toMatchObject({ inspectionSelector });
      expect(Boolean(rust.mock.calls[0]?.[0].scalarProgram)).toBe(mode === "ordinary-program");
      expect(Boolean(rust.mock.calls[0]?.[0].bindingVersions)).toBe(mode === "ordered");
      service.invalidateDocument(request.documentKey);
      expect(await service.evaluateCurrent(request)).toBeUndefined();
      expect(rust).toHaveBeenCalledTimes(2);
      service.invalidateDocument(request.documentKey);
      expect(await service.evaluateCurrent(request)).toBeUndefined();
      expect(rust).toHaveBeenCalledTimes(3);
    } finally {
      service.dispose();
    }
  }
);

it("#2148 sends only the active between key through the typed Host route", async () => {
  const lines = ["nui 1", "const n: number = 2", "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 10, y: 0)", "point Q = between(start: A, end: B, ratio: n / 4)"];
  const source = lines.join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const inspectionSelector = queryDslDrawableNumericEvaluationResult(compiled, {
    line: 4, character: lines[4]!.indexOf("/")
  })!.selector;
  const request = { ...requestFor({ session, source, sourceRevision: session.getSourceRevision() }), inspectionSelector };
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const result = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, { ...options, inspectionSelector }));
  const rust = vi.fn().mockResolvedValue(result);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: rust }) } as never, isDocumentCurrent: () => true
  });
  try {
    expect(await service.evaluateCurrent({ ...request, inspectionSelector: { ...inspectionSelector, parameterKey: "distance" } }))
      .toBeUndefined();
    expect(rust).not.toHaveBeenCalled();
    expect(await service.evaluateCurrent(request)).toMatchObject({ source: "rust", evaluation: {
      inspectionResult: { status: "ok", selector: inspectionSelector, ownerRoot: { kind: "number", value: 0.5 } }
    } });
    expect(rust).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ inspectionSelector }));
  } finally {
    service.dispose();
  }
});

it("#2148 uses exactly one Host transport for the proven property and rejects edited Source before dispatch", async () => {
  const point = "point C = coordinate(x: offset + AB#length, y: 0)";
  const source = ["nui 1", "const offset: number = 2", "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 3, y: 4)", "line AB = segment(start: A, end: B)", point].join("\n");
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const selector = queryDslDrawableNumericEvaluationResult(compiled, { line: 5, character: point.indexOf("length") })!.selector;
  const req = { ...requestFor({ session, source, sourceRevision: session.getSourceRevision() }), inspectionSelector: selector };
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const result = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, { ...options, inspectionSelector: selector }));
  const rust = vi.fn().mockResolvedValue(result);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: rust }) } as never, isDocumentCurrent: () => true
  });
  try {
    expect(await service.evaluateCurrent({ ...req, source: { ...req.source, normalizedSource: source.replace("AB#length", "AB#length + 1") } }))
      .toBeUndefined();
    expect(rust).not.toHaveBeenCalled();
    expect(await service.evaluateCurrent(req)).toMatchObject({ source: "rust", evaluation: { inspectionResult: {
      selector, status: "ok", ownerRoot: { kind: "number", value: 7 },
      nodes: [{ path: [], value: { kind: "number", value: 5 } }]
    } } });
    expect(rust).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ inspectionSelector: selector }));
  } finally {
    service.dispose();
  }
});

it("#2148 routes a flat between literal once through no-program Rust and rejects the inactive key", async () => {
  const point = "point Q = between(start: A, end: B, ratio: 0.5)";
  const source = ["nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)", point].join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const inspectionSelector = queryDslDrawableNumericLiteralEvaluationResult(compiled, {
    line: 3, character: point.indexOf("0.5")
  })!.selector;
  const request = { ...requestFor({ session, source, sourceRevision: session.getSourceRevision() }), inspectionSelector };
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  expect(options.scalarProgram).toBeUndefined();
  const result = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, { ...options, inspectionSelector }));
  const rust = vi.fn().mockResolvedValue(result);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: rust }) } as never, isDocumentCurrent: () => true
  });
  try {
    expect(await service.evaluateCurrent({ ...request, inspectionSelector: { ...inspectionSelector, parameterKey: "distance" } }))
      .toBeUndefined();
    expect(rust).not.toHaveBeenCalled();
    expect(await service.evaluateCurrent(request)).toMatchObject({ source: "rust", evaluation: {
      inspectionResult: { status: "ok", selector: inspectionSelector, ownerRoot: { kind: "number", value: 0.5 } }
    } });
    expect(rust).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ inspectionSelector }));
    expect(rust.mock.calls[0]?.[0]).not.toHaveProperty("scalarProgram");
  } finally {
    service.dispose();
  }
});

it("#2187 separates strict point invocations from legacy fallback in flight and cache", async () => {
  const session = createLanguageAnalysisSession(validSource);
  const request = requestFor({ session, sourceRevision: session.getSourceRevision() });
  const first = deferred<EvaluationPayload>();
  const second = deferred<EvaluationPayload>();
  const requestRust = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
    isDocumentCurrent: () => true
  });
  try {
    const legacy = service.evaluateCurrent(request);
    const strict = service.evaluateCurrent({ ...request, allowRustFallback: false });
    const joined = service.evaluateCurrent({ ...request, allowRustFallback: false });
    expect(requestRust).toHaveBeenCalledTimes(2);
    first.reject(new Error("ordinary transport unavailable"));
    second.reject(new Error("strict transport unavailable"));
    expect(await legacy).toMatchObject({ source: "fallback", rustEligible: true });
    expect(await strict).toBeUndefined();
    expect(await joined).toBeUndefined();
    expect((await service.evaluateCurrent(request))?.source).toBe("fallback");
    expect(requestRust).toHaveBeenCalledTimes(2);
    requestRust.mockResolvedValueOnce(payloadFor(session, request.source));
    const exact = await service.evaluateCurrent({ ...request, allowRustFallback: false });
    expect(exact?.source).toBe("rust");
    expect(await service.evaluateCurrent({ ...request, allowRustFallback: false })).toBe(exact);
    expect(requestRust).toHaveBeenCalledTimes(3);
  } finally {
    service.dispose();
  }
});

it.each([false, true])("#2187 joins the first policy through an interleaved other policy (lead fallback=%s)", async leadFallback => {
  const session = createLanguageAnalysisSession(validSource);
  const request = requestFor({ session, sourceRevision: session.getSourceRevision() });
  const lead = { ...request, allowRustFallback: leadFallback };
  const other = { ...request, allowRustFallback: !leadFallback };
  const first = deferred<EvaluationPayload>();
  const second = deferred<EvaluationPayload>();
  const requestRust = vi.fn()
    .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    .mockRejectedValue(new Error("unexpected additional request"));
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
    isDocumentCurrent: () => true
  });
  try {
    const a = service.evaluateCurrent(lead);
    const b = service.evaluateCurrent(other);
    const c = service.evaluateCurrent(lead);
    const d = service.evaluateCurrent(other);
    expect(requestRust).toHaveBeenCalledTimes(2);
    second.reject(new Error("other transport failed"));
    first.reject(new Error("lead transport failed"));
    const [initial, middle, joinedInitial, joinedMiddle] = await Promise.all([a, b, c, d]);
    expect(joinedInitial).toBe(initial);
    expect(joinedMiddle).toBe(middle);
    expect(leadFallback ? initial?.source : middle?.source).toBe("fallback");
    expect(leadFallback ? middle : initial).toBeUndefined();
    expect((await service.evaluateCurrent({ ...request, allowRustFallback: true }))?.source).toBe("fallback");
    expect(requestRust).toHaveBeenCalledTimes(2);
    requestRust.mockResolvedValueOnce(payloadFor(session, request.source));
    expect((await service.evaluateCurrent({ ...request, allowRustFallback: false }))?.source).toBe("rust");
    expect(requestRust).toHaveBeenCalledTimes(3);
  } finally {
    service.dispose();
  }
});

it("#2187 strict point requests use the reference evaluator when Rust is ineligible from the start", async () => {
  const source = "nui 1\npoint A = coordinate(x: 1, y: 2)\npoint Broken = polar(from: Missing, angle: 0, distance: 5)";
  const session = createLanguageAnalysisSession(source);
  const request = requestFor({ session, source, sourceRevision: session.getSourceRevision() });
  const rust = vi.fn();
  const service = createNuiRuntimeEvaluationService({ rustProcessOwner: { get: rust }, isDocumentCurrent: () => true });
  try {
    const strict = { ...request, allowRustFallback: false };
    const result = await service.evaluateCurrent(strict);
    expect(result).toMatchObject({ source: "reference", rustEligible: false });
    const point = [...result!.evaluation.computedGeometry.values()].find(entry => entry.name === "A");
    expect(point).toMatchObject({ kind: "point", x: 1, y: 2 });
    expect(await service.evaluateCurrent(strict)).toBe(result);
    expect(rust).not.toHaveBeenCalled();
  } finally {
    service.dispose();
  }
});

it("#2171 does not share an explicit inspection across different selected Module terminal identities", async () => {
  const source = [
    "nui 1", "module Sample(value: number) {", "  const answer: number = value", "  export { answer: answer }", "}",
    "instance A = Sample(value: 10)", "instance B = Sample(value: 20)"
  ].join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const choose = (line: number) => queryDslEvaluationResult(compiled, {
    line, character: source.split("\n")[line]!.lastIndexOf(line === 5 ? "10" : "20")
  })!;
  const a = choose(5);
  const b = choose(6);
  expect(a.selectedModuleInstanceIds).not.toEqual(b.selectedModuleInstanceIds);
  const current = requestFor({ source, session, sourceRevision: session.getSourceRevision() });
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const payload = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, {
    ...options, inspectionSelector: a.selector
  }));
  expect(payload.inspectionResult?.status).toBe("ok");
  // Only A's terminal record is present in this response.
  const result = { ...payload, instanceBaseGeometry: payload.instanceBaseGeometry?.filter(
    entry => entry.instanceId === a.selectedModuleInstanceIds?.[0])
  };
  const gate = deferred<EvaluationPayload>();
  const requestRust = vi.fn(() => gate.promise);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
    isDocumentCurrent: () => true
  });
  const start = (selectedModuleInstanceIds: readonly string[] | undefined) => service.evaluateCurrent({
    ...current, inspectionSelector: a.selector, selectedModuleInstanceIds
  });
  const first = start(a.selectedModuleInstanceIds);
  const same = start(a.selectedModuleInstanceIds);
  const different = start(b.selectedModuleInstanceIds);
  expect(requestRust).toHaveBeenCalledTimes(2);
  gate.resolve(result);
  expect(await first).toBeDefined();
  expect(await same).toBe(await first);
  expect(await different).toBeUndefined();
  expect(await start(a.selectedModuleInstanceIds)).toBe(await first);
  expect(requestRust).toHaveBeenCalledTimes(2);
  service.dispose();
});

it("#2172 requires the entire ordered canonical receipt prefix before dispatch", async () => {
  const source = [
    "nui 1", "module M(value: number) {", "  const Local: number = value + 1", "}",
    "module Outer() {", "  instance Inner = M(value: 10)", "}", "instance Only = Outer()"
  ].join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const target = queryDslEvaluationResult(compiled, { line: 2, character: 9 });
  expect(target?.selectedModuleInstanceIds).toHaveLength(2);
  const [outer, inner] = target!.selectedModuleInstanceIds! as readonly [string, string];
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  const result = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, {
    ...options, inspectionSelector: target!.selector
  }));
  const requestRust = vi.fn().mockResolvedValue(result);
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: requestRust }) } as never,
    isDocumentCurrent: () => true
  });
  const current = requestFor({ source, session, sourceRevision: session.getSourceRevision() });
  const start = (selected: readonly string[]) => service.evaluateCurrent({
    ...current, inspectionSelector: target!.selector, selectedModuleInstanceIds: selected
  });
  try {
    for (const invalid of [[inner], [inner, outer], [outer, outer], [outer, "unknown"]]) {
      expect(await start(invalid)).toBeUndefined();
    }
    expect(requestRust).not.toHaveBeenCalled();
    expect(await start([outer, inner])).toBeDefined();
    expect(requestRust).toHaveBeenCalledTimes(1);
  } finally {
    service.dispose();
  }
});

it("dispatches only an exact current legacy additive operator to the existing Rust request", async () => {
  const point = "point P = coordinate(x: 2 + 3 + 4, y: 2 + 3 + 4)";
  const source = ["nui 1", point].join("\n");
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  const inspectionSelector = queryDslSelectedLegacyNumericEvaluationResult(compiled, {
    line: 1, character: point.indexOf("+")
  })!.selector;
  const request = { ...requestFor({ session, source, sourceRevision: session.getSourceRevision() }), inspectionSelector };
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  expect(options.scalarProgram).toBeUndefined();
  // The actual same-slot TS output is used as a mock transport response here;
  // the real Rust kernel is covered by the parity/stdio tests.
  const payload = evaluationResultToPayload(evaluateElementsReference(compiled.document.elements, {
    ...options, inspectionSelector
  }));
  const result = payload.inspectionResult;
  if (result?.status !== "ok" || result.selector.ownerKind !== "drawableLegacyNumeric") throw new Error("missing legacy result");
  const wrongSlot = { ...payload, inspectionResult: { ...result, selector: { ...result.selector, parameterKey: "y" } } };
  const rust = vi.fn().mockResolvedValueOnce(payload).mockResolvedValueOnce(wrongSlot)
    .mockRejectedValueOnce(new Error("stdio unavailable"));
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner: { get: () => ({ request: rust }) } as never, isDocumentCurrent: () => true
  });
  try {
    const index = inspectionSelector.targetSpan.end;
    expect(await service.evaluateCurrent({ ...request, inspectionSelector: {
      ...inspectionSelector, targetSpan: { start: index, end: index + 1 }
    }})).toBeUndefined();
    expect(rust).not.toHaveBeenCalled();
    expect(await service.evaluateCurrent(request)).toMatchObject({
      source: "rust", evaluation: { inspectionResult: {
        selector: inspectionSelector, status: "ok", ownerRoot: { kind: "number", value: 9 },
        nodes: [{ path: [], span: { start: 0, end: 5 }, value: { kind: "number", value: 5 } }]
      } }
    });
    expect(rust).toHaveBeenCalledTimes(1);
    expect(rust.mock.calls[0]?.[0]).toMatchObject({ inspectionSelector });
    service.invalidateDocument(request.documentKey);
    expect(await service.evaluateCurrent(request)).toBeUndefined();
    expect(rust).toHaveBeenCalledTimes(2);
    service.invalidateDocument(request.documentKey);
    expect(await service.evaluateCurrent(request)).toBeUndefined();
    expect(rust).toHaveBeenCalledTimes(3);
  } finally {
    service.dispose();
  }
});


it("#2151 refuses mismatched physical hole proof before dispatch and wrong ordinal echo without retry",async()=>{
  const line='text T=label(text:"raw ${2+3} other ${2+3}",anchor:none,size:3)';
  const source=["nui 1",line].join("\n"),session=createLanguageAnalysisSession(source),compiled=session.runtimeEvaluationSnapshot()!.compiled;
  const target=queryDslTextRawNumericEvaluationResult(compiled,{line:1,character:line.indexOf("+")})!;
  const other=queryDslTextRawNumericEvaluationResult(compiled,{line:1,character:line.lastIndexOf("+")})!;
  expect(target.selector.ordinal).not.toBe(other.selector.ordinal);
  const request={...requestFor({session,source,sourceRevision:session.getSourceRevision()}),inspectionSelector:target.selector};
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const payload=evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,{...options,inspectionSelector:target.selector}));
  expect(payload.inspectionResult?.status).toBe("ok");
  const wrong={...payload,inspectionResult:{...payload.inspectionResult,selector:other.selector}};
  const transport=vi.fn().mockResolvedValueOnce(payload).mockResolvedValueOnce(wrong).mockRejectedValueOnce(Error("stdio unavailable"));
  const service=createNuiRuntimeEvaluationService({rustProcessOwner:{get:()=>({request:transport})} as never,isDocumentCurrent:()=>true});
  try{
    for(const inspectionSelector of [{...target.selector,ordinal:other.selector.ordinal},{...target.selector,sourceRevision:target.selector.sourceRevision+1},
      {...target.selector,contentSpan:other.selector.contentSpan}]){
      expect(await service.evaluateCurrent({...request,inspectionSelector})).toBeUndefined();expect(transport).not.toHaveBeenCalled();
    }
    expect(await service.evaluateCurrent(request)).toMatchObject({source:"rust",evaluation:{inspectionResult:{status:"ok",selector:target.selector}}});
    expect(transport).toHaveBeenCalledTimes(1);
    service.invalidateDocument(request.documentKey);
    expect(await service.evaluateCurrent(request)).toBeUndefined();expect(transport).toHaveBeenCalledTimes(2);
    service.invalidateDocument(request.documentKey);
    expect(await service.evaluateCurrent({...request,allowRustFallback:true})).toBeUndefined();expect(transport).toHaveBeenCalledTimes(3);
  }finally{service.dispose();}
});

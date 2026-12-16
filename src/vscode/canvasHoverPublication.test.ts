import { describe, expect, it, vi } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";
import { canvasHoverCompletionIsCurrent, createCanvasHoverPublisher, localCanvasHoverOwners } from "./canvasHoverPublication";

describe("completed Canvas Hover publication", () => {
  it("builds once, revokes in order, and requalifies the same rows without resending", () => {
    const post = vi.fn();
    const { publish, acknowledge } = createCanvasHoverPublisher(post);
    const source = { sourceGeneration: 1, documentVersion: 7, incarnationId: "first" };
    const result: EvaluationResult = { computedGeometry: new Map(), errors: [], warnings: [] };
    const targets = vi.fn(() => []);
    const complete = { result, artifact: {}, evaluation: { kind: "local" as const }, targets };
    publish(source, undefined);
    publish(source, complete);
    acknowledge({ ...source, type: "canvasHoverReceipt", builtAt: 1 });
    publish({ ...source }, { ...complete });
    publish(source, undefined);
    publish(source, undefined);
    publish(source, complete);
    publish({ ...source, sourceGeneration: 2 }, complete);
    expect(targets).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.map(([message]) => message)).toEqual([
      { ...source, type: "canvasHoverPublication", sequence: 1, status: "current", evaluation: { kind: "local" }, targets: [] },
      { ...source, type: "canvasHoverPublication", sequence: 2, status: "revoked" },
      { ...source, type: "canvasHoverPublication", sequence: 3, status: "requalified", builtAt: 1 },
      { ...source, sourceGeneration: 2, type: "canvasHoverPublication", sequence: 4, status: "requalified", builtAt: 1 }
    ]);
    publish({ ...source, incarnationId: "replacement" }, complete);
    expect(targets).toHaveBeenCalledTimes(2);
  });

  it("recovers rows not admitted in the previous visibility authority without rebuilding them", () => {
    const post = vi.fn();
    const { publish, acknowledge } = createCanvasHoverPublisher(post);
    const source = { sourceGeneration: 1, documentVersion: 5, incarnationId: "retained-webview" };
    const targets = vi.fn(() => []);
    const complete = { result: { computedGeometry: new Map(), errors: [], warnings: [] },
      artifact: {}, evaluation: { kind: "local" as const }, targets };
    publish(source, complete);
    const revealed = { ...source, sourceGeneration: 2 };
    publish(revealed, complete);
    acknowledge({ ...source, type: "canvasHoverReceipt", builtAt: 1 }); // Too late for the old authority.
    acknowledge({ ...revealed, type: "canvasHoverReceipt", builtAt: 2 });
    publish({ ...source, sourceGeneration: 3 }, complete);
    expect(targets).toHaveBeenCalledOnce();
    expect(post.mock.calls.map(([message]) => [message.status, message.sequence, message.builtAt])).toEqual([
      ["current", 1, undefined], ["current", 2, undefined], ["requalified", 3, 2]
    ]);
  });

  it("matches separate compiler identities by authored ownership, not ID or name", () => {
    const source = "nui 1\npoint A = coordinate(x: 1, y: 2)\nline AB = segment(start: A, end: (2, 4))";
    const left = compileDslDocument(source, { assignedStatementIds: new Map([[1, "host-a"], [2, "host-ab"]]) });
    const right = compileDslDocument(source, { assignedStatementIds: new Map([[1, "app-a"], [2, "app-ab"]]) });
    const first = localCanvasHoverOwners(left);
    const second = localCanvasHoverOwners(right);
    expect(first.size).toBe(2);
    expect([...first.keys()]).not.toEqual([...second.keys()]);
    expect([...first.values()]).toEqual([...second.values()]);
  });

  it("distinguishes a completed accepted fallback or reference from a placeholder, failed Rust or obsolete revision", () => {
    const result: EvaluationResult = { computedGeometry: new Map(), errors: [], warnings: [] };
    const state = { evaluation: result, mode: "rust" as const, source: "rust" as const, status: "ready" as const,
      evaluationRevision: 9, evaluationRequestRevision: 3, rustEligible: true, isStale: false, error: null };
    expect(canvasHoverCompletionIsCurrent(state, 9)).toBe(true);
    expect(canvasHoverCompletionIsCurrent({ ...state, source: "reference", status: "idle" }, 9)).toBe(true);
    expect(canvasHoverCompletionIsCurrent({ ...state, source: "fallback", status: "failed" }, 9)).toBe(true);
    expect(canvasHoverCompletionIsCurrent({ ...state, status: "failed" }, 9)).toBe(false);
    expect(canvasHoverCompletionIsCurrent({ ...state, status: "evaluating" }, 9)).toBe(false);
    expect(canvasHoverCompletionIsCurrent({ ...state, isStale: true }, 9)).toBe(false);
    expect(canvasHoverCompletionIsCurrent(state, 10)).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { EvaluationPayload } from "./evaluationPayload";
import { evaluationPayloadToResult } from "./evaluationPayload";
import { prepareRustEvaluation } from "./rustEvaluationRunner";
import {
  compareObservedRuntimeReplay, compareRuntimeReplay, decodeRuntimePublicationWithLegacyCardinality,
  inspectRuntimePublication, observeRuntimePublication, replayCurrentPreparedRuntime, runtimePublicationFields
} from "./runtimePublicationEvidence";
import { equalFinite } from "./runtimePublicationEquality";

const payload = (): EvaluationPayload => ({
  computedGeometry: [{ kind: "point", elementId: "p", name: "P", x: 0, y: 2 }],
  evaluatedElementIds: ["p"], effectiveVisibleElementIds: ["p"], effectiveEnabledElementIds: ["p"],
  evaluationLimitIndex: 1, errors: [], warnings: []
});
const point = () => prepareRustEvaluation([{ id: "p", name: "P", type: "freePoint", activity: "visible", x: 0, y: 2 }]);
const observe = (request: object, prepared = point(), raw = payload(), current = () => true) => {
  const result = observeRuntimePublication(request, prepared, raw, current);
  if (result.status !== "observed") throw Error(result.status);
  return result.observation;
};

describe("runtime publication evidence (consistency, not edit authority)", () => {
  it("covers the full typed wire and result field inventory, including scalar versions and modifier inspection", () => {
    expect(Object.keys(runtimePublicationFields)).toHaveLength(27);
    expect(runtimePublicationFields.computedScalarBindingVersions).toEqual({ role: "value", collection: "map", validation: "specialized-decoder" });
    expect(runtimePublicationFields.effectiveDrawingModifierResolutions.role).toBe("inspection");
    expect(runtimePublicationFields.labelPresentation.role).toBe("presentation");
    expect(inspectRuntimePublication(payload()).status).toBe("decoded");
  });

  it.each(["computedGeometry", "evaluatedElementIds", "effectiveVisibleElementIds", "effectiveEnabledElementIds"] as const)(
    "rejects duplicate %s before Map/Set may hide it", (field) => {
      const raw = payload(), rows = raw[field];
      Object.assign(raw, { [field]: [...rows, ...rows] });
      expect(inspectRuntimePublication(raw)).toEqual({ status: "duplicate-publication", field });
      expect(() => decodeRuntimePublicationWithLegacyCardinality(raw)).toThrow("Duplicate structured Pick publication");
    }
  );

  it("requires a well-shaped finite drawable and mandatory publication fields", () => {
    const raw = payload();
    const invalid = { ...raw.computedGeometry[0], x: Number.NaN } as EvaluationPayload["computedGeometry"][number];
    expect(inspectRuntimePublication({ ...raw, computedGeometry: [invalid] })).toEqual({
      status: "malformed-publication", field: "computedGeometry"
    });
    const missing = { kind: "point", elementId: "p", name: "P", y: 2 } as EvaluationPayload["computedGeometry"][number];
    expect(inspectRuntimePublication({ ...raw, computedGeometry: [missing] })).toEqual({
      status: "malformed-publication", field: "computedGeometry"
    });
    expect(inspectRuntimePublication({ ...raw, evaluationLimitIndex: -1 })).toEqual({
      status: "malformed-publication", field: "evaluationLimitIndex"
    });
    expect(inspectRuntimePublication({ ...raw, errors: undefined } as unknown as EvaluationPayload)).toEqual({
      status: "malformed-publication", field: "errors"
    });
  });

  it("compares ordered effects, keyed rows and exact finite coordinates without cross-kernel tolerance", () => {
    const a = payload(), b = { ...payload(), computedGeometry: [{ kind: "point" as const, elementId: "p", name: "P", x: 1e-12, y: 2 }] };
    expect(compareRuntimeReplay(evaluationPayloadToResult(a), evaluationPayloadToResult(b))).toEqual({
      status: "replay-mismatch", fields: ["computedGeometry"]
    });
    expect(equalFinite(-0, 0)).toBe(false);
    expect(equalFinite(new Map([["a", 1], ["b", 2]]), new Map([["b", 2], ["a", 1]]))).toBe(true);
    expect(equalFinite(["a", "b"], ["b", "a"])).toBe(false);
    expect(compareRuntimeReplay(evaluationPayloadToResult(a), { ...evaluationPayloadToResult(a), computedScalarBindingVersions: new Map() }))
      .toEqual({ status: "replay-mismatch", fields: ["computedScalarBindingVersions"] });
  });

  it("retains request, independently prepared input, raw and decoded snapshots; detects mutation and staleness", () => {
    const request = {}, originalPrepared = point(), raw = payload();
    let current = true;
    const initial = observe(request, originalPrepared, raw, () => current);
    const replay = observe(request, point(), payload());
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "repeatable" });
    expect(compareObservedRuntimeReplay(initial, initial)).toEqual({ status: "stale-request" });
    expect(compareObservedRuntimeReplay(initial, observe({}))).toEqual({ status: "stale-request" });
    originalPrepared.input.evaluationLimitIndex = 0;
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "input-mismatch" });
    delete originalPrepared.input.evaluationLimitIndex;
    raw.computedGeometry.push({ kind: "point", elementId: "q", name: "Q", x: 1, y: 2 });
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "malformed-publication" });
    raw.computedGeometry.pop();
    initial.result.computedGeometry.clear();
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "malformed-publication" });
    current = false;
    expect(compareObservedRuntimeReplay(initial, replay)).toEqual({ status: "stale-request" });
  });

  it("preserves optional wire absence and rejects unknown publication fields",()=>{
    const request={},original=observe(request);
    const replay=observe(request,point(),{...payload(),computedScalarBindingVersions:[]});
    expect(compareObservedRuntimeReplay(original,replay)).toEqual({status:"replay-mismatch",fields:["computedScalarBindingVersions"]});
    const emptyGeometryValues=observe(request,point(),{...payload(),computedGeometryValues:[]});
    expect(compareObservedRuntimeReplay(original,emptyGeometryValues)).toEqual({status:"replay-mismatch",fields:["computedGeometryValues"]});
    expect(inspectRuntimePublication({...payload(),futureField:[] } as EvaluationPayload)).toEqual({status:"malformed-publication"});
  });

  it("does not treat two consistent forged native frames as authentic", () => {
    const request = {};
    const forged = () => ({ ...payload(), computedGeometry: [{ kind: "point" as const, elementId: "p", name: "P", x: 99, y: 2 }] });
    expect(compareObservedRuntimeReplay(observe(request), observe(request, point(), forged()))).toEqual({
      status: "replay-mismatch", fields: ["computedGeometry"]
    });
    // Consistency alone cannot prove the evaluator obeyed its input. The
    // return value deliberately offers no authorization or authenticity.
    expect(compareObservedRuntimeReplay(observe(request, point(), forged()), observe(request, point(), forged())))
      .toEqual({ status: "repeatable" });
  });

  it("reuses a current reconstructed input once and never evaluates stale or mismatched work", async () => {
    const a = point(), b = point(), evaluate = vi.fn(async () => evaluationPayloadToResult(payload()));
    expect((await replayCurrentPreparedRuntime(a, b, evaluate, () => true, equalFinite)).status).toBe("replayed");
    expect(evaluate).toHaveBeenCalledExactlyOnceWith(b);
    b.input.evaluationLimitIndex = 0;
    expect(await replayCurrentPreparedRuntime(a, b, evaluate, () => true, equalFinite)).toEqual({ status: "input-mismatch" });
    expect(await replayCurrentPreparedRuntime(a, point(), evaluate, () => false, equalFinite)).toEqual({ status: "stale-request" });
    expect(evaluate).toHaveBeenCalledTimes(1);
    let current = true;
    expect(await replayCurrentPreparedRuntime(a, point(), async () => {
      current = false; return evaluationPayloadToResult(payload());
    }, () => current, equalFinite)).toEqual({ status: "stale-request" });
  });
});

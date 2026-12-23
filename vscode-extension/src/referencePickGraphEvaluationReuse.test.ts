import { describe, expect, it, vi } from "vitest";
import { evaluationPayloadToResult, evaluationResultToPayload, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { importedPickFixture } from "../../src/vscode/importedReferencePickFixture";
import { ReferencePickGraphEvaluationReuse, referencePickEvaluationWire } from "./referencePickGraphEvaluationReuse";

const payloadFor = async () => evaluationResultToPayload((await importedPickFixture("C")).evaluation);
const controlled = () => {
  let resolve!: (payload: EvaluationPayload) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<EvaluationPayload>((pass, fail) => { resolve = pass; reject = fail; });
  return { promise, resolve, reject };
};
const exampleWire = '{"elements":[],"evaluationLimitIndex":0}';

describe("Canvas-session Reference Pick graph evaluation reuse", () => {
  it.each(["Canvas", "Pick"] as const)("joins a %s-first request and reuses its exact result", async first => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const publication = {}, process = {};
    const rust = controlled();
    const send = vi.fn(() => rust.promise);
    const entry = owner.request(publication, process, exampleWire, send);
    const firstResult = first === "Canvas" ? entry.payload : owner.decoded(entry);
    owner.observe(publication); // exact replay does not change authority
    const joined = owner.request(publication, process, exampleWire, send);
    expect(joined).toBe(entry);
    const pick = owner.decoded(joined);
    const payload = await payloadFor();
    // Abandon one Pick observer without canceling the shared Rust request.
    rust.resolve(payload);
    await expect(firstResult).resolves.toEqual(first === "Canvas" ? payload : evaluationPayloadToResult(payload));
    await expect(pick).resolves.toEqual(evaluationPayloadToResult(payload));
    expect(owner.request(publication, process, exampleWire, send)).toBe(entry);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["publication", "process", "limit", "visibility", "dispose", "session"])(
    "does not use an entry across a different %s and ignores its late failure",
    async changed => {
      const owner = new ReferencePickGraphEvaluationReuse();
      const publication = {}, process = {};
      const rust = controlled();
      const pending = owner.request(publication, process, exampleWire, () => rust.promise);
      if (changed === "publication") owner.observe({});
      if (changed === "dispose") owner.retire();
      if (changed === "process") owner.retireProcess(process);
      const newOwner = changed === "session" ? new ReferencePickGraphEvaluationReuse() : owner;
      const nextPublication = changed === "publication" ? {} : publication;
      const nextProcess = changed === "process" ? {} : process;
      const wire = changed === "limit" ? '{"elements":[],"evaluationLimitIndex":1}' :
        changed === "visibility" ? '{"elements":[{"hidden":true}],"evaluationLimitIndex":0}' : exampleWire;
      const payload = await payloadFor();
      const freshSend = vi.fn(async () => payload);
      const fresh = newOwner.request(nextPublication, nextProcess, wire, freshSend);
      if (changed === "process") owner.retireProcess(process); // late callback cannot retire replacement
      rust.reject(new Error("old transport closed"));
      await expect(pending.payload).rejects.toThrow("old transport closed");
      await expect(fresh.payload).resolves.toBe(payload);
      expect(newOwner.request(nextPublication, nextProcess, wire, freshSend)).toBe(fresh);
      expect(freshSend).toHaveBeenCalledTimes(1);
    }
  );

  it("does not let a late success replace the fresh publication", async () => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const old = {}, current = {}, process = {};
    const rust = controlled();
    const oldEntry = owner.request(old, process, exampleWire, () => rust.promise);
    owner.observe(current);
    const payload = await payloadFor();
    const send = vi.fn(async () => payload);
    const currentEntry = owner.request(current, process, exampleWire, send);
    rust.resolve(payload);
    await expect(oldEntry.payload).resolves.toEqual(payload);
    await expect(currentEntry.payload).resolves.toEqual(payload);
    expect(owner.request(current, process, exampleWire, send)).toBe(currentEntry);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("permits retry after transport or payload decode failure", async () => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const publication = {}, process = {};
    const failed = owner.request(publication, process, exampleWire, async () => { throw new Error("transport closed"); });
    await expect(failed.payload).rejects.toThrow("transport closed");
    const malformed = owner.request(publication, process, exampleWire, async () => ({} as EvaluationPayload));
    expect(malformed).not.toBe(failed);
    await expect(owner.decoded(malformed)).rejects.toThrow();
    const payload = await payloadFor();
    const valid = owner.request(publication, process, exampleWire, async () => payload);
    expect(valid).not.toBe(malformed);
    await expect(owner.decoded(valid)).resolves.toEqual(evaluationPayloadToResult(payload));
  });

  it("retires a malformed Canvas-only response before a same-input retry", async () => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const publication = {}, process = {};
    const validPayload = await payloadFor();
    const send = vi.fn()
      .mockResolvedValueOnce({ ...validPayload, errors: undefined })
      .mockResolvedValueOnce(validPayload);
    const malformed = owner.request(publication, process, exampleWire, send);
    await expect(malformed.payload).resolves.toMatchObject({ errors: undefined });
    const retry = owner.request(publication, process, exampleWire, send);
    expect(retry).not.toBe(malformed);
    await expect(owner.decoded(retry)).resolves.toEqual(evaluationPayloadToResult(validPayload));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("rejects duplicate native geometry keys even when Canvas has shared the raw request", async () => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const publication = {}, process = {};
    const payload = await payloadFor();
    expect(payload.computedGeometry.length).toBeGreaterThan(0);
    const duplicate = { ...payload, computedGeometry: [...payload.computedGeometry, payload.computedGeometry[0]!] };
    const send = vi.fn().mockResolvedValueOnce(duplicate).mockResolvedValueOnce(payload);
    const entry = owner.request(publication, process, exampleWire, send);
    await expect(entry.payload).resolves.toBe(duplicate);
    await expect(owner.decoded(entry)).rejects.toThrow("Duplicate structured Pick publication");
    const retry = owner.request(publication, process, exampleWire, send);
    expect(retry).not.toBe(entry);
    await expect(owner.decoded(retry)).resolves.toEqual(evaluationPayloadToResult(payload));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("admits only a confirmed current delivery and ignores superseded completions", async () => {
    const owner = new ReferencePickGraphEvaluationReuse();
    const first = {}, second = {};
    let deliverFirst!: (value: boolean) => void;
    owner.trackDelivery(first, new Promise(resolve => { deliverFirst = resolve; }), () => true);
    expect(owner.wasIssued(first)).toBe(false);
    const retired = owner.pendingIssue(first);
    owner.trackDelivery(second, Promise.resolve(true), () => true);
    const issued = owner.pendingIssue(second);
    deliverFirst(true);
    await expect(retired).resolves.toBe(false);
    await expect(issued).resolves.toBe(true);
    expect(owner.wasIssued(first)).toBe(false);
    expect(owner.wasIssued(second)).toBe(true);
    owner.trackDelivery(second, Promise.resolve(false), () => true);
    await Promise.resolve();
    expect(owner.wasIssued(second)).toBe(false);
    owner.trackDelivery(second, Promise.resolve(true), () => false);
    await Promise.resolve();
    expect(owner.wasIssued(second)).toBe(false);
  });

  it("only accepts complete JSON wire equality, and rejects unserializable input", () => {
    const first = { elements: [], evaluationLimitIndex: 0 };
    expect(referencePickEvaluationWire(first)).toBe(exampleWire);
    expect(referencePickEvaluationWire({ ...first, evaluationLimitIndex: 1 })).not.toBe(exampleWire);
    const circular = { elements: [], evaluationLimitIndex: 0, extra: {} };
    circular.extra = circular;
    expect(referencePickEvaluationWire(circular)).toBeNull();
  });
});

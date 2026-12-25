import { beforeEach, expect, it, vi } from "vitest";
import type { CanvasReferenceCopyIdentity } from "../../src/vscode/canvasReferenceCopyProtocol";
import { createCanvasReferenceCopyFeature } from "./canvasReferenceCopyFeature";

const write = vi.hoisted(() => vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined));
vi.mock("vscode", () => ({ env: { clipboard: { writeText: write } } }));

const identity: CanvasReferenceCopyIdentity = {
  generation: 1, incarnationId: "incarnation1", documentVersion: 2, hostDocumentUri: "file:///root.nui", normalizedSource: "nui 1",
  runtimeElementId: "line1"
};
const root = { base: "G::Straight" };
const setup = async (checkGraph = vi.fn(async () => true)) => {
  const { referencePickReferenceKey } = await import("../../src/vscode/referencePickProtocol");
  const leafKey = JSON.stringify([referencePickReferenceKey(root), null]);
  const current = vi.fn(() => true);
  const post = vi.fn<(message: unknown) => Promise<boolean>>().mockResolvedValue(true);
  const active = vi.fn(() => true);
  const feature = createCanvasReferenceCopyFeature({ current, active, checkGraph, post, availabilityChanged: vi.fn() });
  const publish = (next: CanvasReferenceCopyIdentity, moduleDefinitionScope?: string) => feature.publish(next.generation, next, [
    { key: leafKey, optionKey: "body", kind: "geometry", reference: root, presentation: { kind: "geometry", label: "Straight", reference: root }, sourceText: "not clipboard authority",
      ...(moduleDefinitionScope ? { moduleDefinitionScope } : {}) }
  ]);
  const select = { type: "canvasReferenceCopyLeaf", generation: 1, requestId: 1, leafKey } as const;
  const confirm = { ...select, type: "canvasReferenceCopyConfirmed" } as const;
  return { feature, post, current, active, checkGraph, publish, select, confirm };
};

beforeEach(() => write.mockClear());
it("rejects stale menu and premature confirmation, then consumes the exact leaf once", async () => {
  const { feature, post, publish, select, confirm, checkGraph } = await setup();
  publish(identity);
  await feature.open(0);
  expect(post).not.toHaveBeenCalled();
  await feature.open(1);
  await feature.receive(confirm);
  expect(write).not.toHaveBeenCalled();
  await feature.receive(select);
  await feature.receive({ ...confirm, leafKey: "unknown" });
  expect(write).not.toHaveBeenCalled();
  await Promise.all([feature.receive(confirm), feature.receive(confirm), feature.open()]);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::Straight");
  expect(checkGraph).not.toHaveBeenCalled();
});

const external = { ...identity, graph: {
  rootDocumentId: identity.hostDocumentUri, graphRevision: 3, sourceRevision: 4, evaluationRequestId: 5,
  sourceDocumentId: "file:///library.nui", instancePath: ["G"], sourceStatementId: "line1"
} };
const chooseExternal = async (checkGraph = vi.fn(async () => true)) => {
  const context = await setup(checkGraph);
  context.publish(external);
  await context.feature.open();
  await context.feature.receive(context.select);
  expect(context.post).toHaveBeenLastCalledWith({ ...context.confirm, type: "canvasReferenceCopyConfirm" });
  return context;
};

it.each(["changed", "exception"])("#3070 rejects a late saved dependency %s without notification", async failure => {
  let saved = true;
  const checkGraph = vi.fn(async () => {
    if (!saved && failure === "exception") throw Error("read failed");
    return saved;
  });
  const { feature, confirm } = await chooseExternal(checkGraph);
  saved = false;
  await feature.receive(confirm);
  expect(write).not.toHaveBeenCalled();
  expect(checkGraph.mock.calls).toEqual([[external], [external], [external]]);
});

it.each(["success", "cancel", "selection", "context", "focus"])("#3070 handles %s during final validation", async outcome => {
  const { feature, confirm, current, active, publish, checkGraph } = await chooseExternal();
  let complete!: (ok: boolean) => void;
  checkGraph.mockImplementationOnce(() => new Promise<boolean>(resolve => { complete = resolve; }));
  const pending = feature.receive(confirm);
  const duplicate = feature.receive(confirm);
  expect(write).not.toHaveBeenCalled();
  expect(checkGraph).toHaveBeenCalledTimes(3);
  if (outcome === "cancel") await feature.receive({ ...confirm, type: "canvasReferenceCopyCancel" });
  if (outcome === "selection") publish({ ...external, generation: 2 });
  if (outcome === "context") current.mockReturnValue(false);
  if (outcome === "focus") active.mockReturnValue(false);
  complete(true);
  await Promise.all([pending, duplicate]);
  expect(write.mock.calls).toEqual(outcome === "success" ? [["G::Straight"]] : []);
});

it("#2540 rechecks an associated saved graph after the local definition-copy choice", async () => {
  const checkGraph = vi.fn(async () => false).mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  const { feature, publish, select, confirm, post } = await setup(checkGraph);
  const current = { ...identity, localGraph: { graphRevision: 3, sourceRevision: 7 } };
  publish(current, "Face");
  await feature.open();
  await feature.receive(select);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "canvasReferenceCopyConfirm" }));
  await feature.receive(confirm);
  expect(checkGraph.mock.calls).toEqual([[current], [current], [current]]);
  expect(write).not.toHaveBeenCalled();
});

it("uses the current compile's copy syntax, not presented text", async () => {
  const { referencePickReferenceKey } = await import("../../src/vscode/referencePickProtocol");
  const reference = { base: "G::I::Out", authoredMember: { receiver: "G::I", name: "Out" } };
  const property = "endPoint.x" as const;
  const leafKey = JSON.stringify([referencePickReferenceKey(reference), property]);
  const sourceSyntax = vi.fn<(identity: CanvasReferenceCopyIdentity) => true | undefined>(() => true);
  const feature = createCanvasReferenceCopyFeature({
    current: () => true, checkGraph: async () => true, post: async () => true,
    availabilityChanged: vi.fn(), stagedAuthoredGeometry: sourceSyntax
  });
  feature.publish(1, identity, [{
    key: leafKey, optionKey: "numeric", kind: "numericProperty", reference, property,
    presentation: { kind: "numericProperty", label: "not the reference", reference, properties: [property], subgeometry: { kind: "body" } },
    sourceText: "not clipboard authority"
  }]);
  await feature.open();
  const action = { generation: 1, requestId: 1, leafKey };
  await feature.receive({ ...action, type: "canvasReferenceCopyLeaf" });
  expect(write).not.toHaveBeenCalled();
  expect(sourceSyntax).not.toHaveBeenCalled();
  await feature.receive({ ...action, type: "canvasReferenceCopyConfirmed" });
  expect(sourceSyntax).toHaveBeenCalledExactlyOnceWith(identity);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::I.Out#end#x");
});

it("does not request final confirmation if selection changes during saved dependency validation", async () => {
  let finishGraphCheck!: (value: boolean) => void;
  const checkGraph = vi.fn(async () => true).mockImplementationOnce(async () => true)
    .mockImplementationOnce(() => new Promise<boolean>(resolve => { finishGraphCheck = resolve; }));
  const { feature, post, publish, select, confirm } = await setup(checkGraph);
  publish({ ...identity, graph: {
    rootDocumentId: identity.hostDocumentUri, graphRevision: 3, sourceRevision: 4, evaluationRequestId: 5,
    sourceDocumentId: "file:///library.nui", instancePath: ["G"], sourceStatementId: "line1"
  } });
  await feature.open();
  const pending = feature.receive(select);
  feature.publish(2, null, []);
  publish({ ...identity, generation: 3 });
  finishGraphCheck(true);
  await pending;
  await feature.receive(confirm);
  expect(post.mock.calls.map(call => call[0])).not.toContainEqual(expect.objectContaining({ type: "canvasReferenceCopyConfirm" }));
  expect(write).not.toHaveBeenCalled();
});

it("#2028 R3 retires a checking invocation without Finish, confirmation, or a clipboard write", async () => {
  let finishGraphCheck!: (current: boolean) => void;
  const graphGate = new Promise<boolean>(resolve => { finishGraphCheck = resolve; });
  const checkGraph = vi.fn(async () => true).mockImplementationOnce(async () => true)
    .mockImplementationOnce(() => graphGate);
  const { feature, post, publish, select, confirm } = await setup(checkGraph);
  publish({ ...identity, graph: {
    rootDocumentId: identity.hostDocumentUri, graphRevision: 3, sourceRevision: 4, evaluationRequestId: 5,
    sourceDocumentId: "file:///library.nui", instancePath: ["G"], sourceStatementId: "line1"
  } });
  await feature.open();
  expect(post.mock.calls.map(([message]) => message)).toEqual([
    expect.objectContaining({ type: "canvasReferenceCopyOpen" })
  ]);
  const checking = feature.receive(select);
  expect(checkGraph).toHaveBeenCalledTimes(2);
  post.mockClear();
  feature.retire();
  feature.retire();
  finishGraphCheck(true);
  await checking;
  await feature.receive(confirm);
  publish({ ...identity, generation: 2 });
  await feature.open();
  expect(feature.availableGeneration()).toBeUndefined();
  expect(post).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();

  const replacement = await setup();
  replacement.publish(identity);
  await replacement.feature.open();
  replacement.feature.cancel();
  expect(replacement.post).toHaveBeenLastCalledWith({ type: "canvasReferenceCopyFinish", requestId: 1, generation: 1 });
  await replacement.feature.open();
  const selected = { ...replacement.select, requestId: 2 };
  const approved = { ...replacement.confirm, requestId: 2 };
  await replacement.feature.receive(selected);
  await replacement.feature.receive(approved);
  await replacement.feature.receive(approved);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::Straight");
});

it("#2028 R3 lets an already issued clipboard write complete without contacting its retired Canvas", async () => {
  let completeWrite!: () => void;
  write.mockImplementationOnce(() => new Promise<void>(resolve => { completeWrite = resolve; }));
  const { feature, post, publish, select, confirm } = await setup();
  publish(identity);
  await feature.open();
  await feature.receive(select);
  const writing = feature.receive(confirm);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::Straight");
  post.mockClear();
  feature.retire();
  completeWrite();
  await writing;
  await feature.receive(confirm);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::Straight");
  expect(post).not.toHaveBeenCalled();
});


it("#2028 R3 still reports a clipboard rejection when the Canvas is live", async () => {
  const denied = new Error("live clipboard denial");
  write.mockRejectedValueOnce(denied);
  const { feature, post, publish, select, confirm } = await setup();
  publish(identity);
  await feature.open();
  await feature.receive(select);
  await expect(feature.receive(confirm)).rejects.toBe(denied);
  expect(write).toHaveBeenCalledExactlyOnceWith("G::Straight");
  expect(post).toHaveBeenLastCalledWith({ type: "canvasReferenceCopyFinish", requestId: 1, generation: 1 });
});

it("#2047 keeps pre-query admission aligned with null, invalid, reset and retired publication", async () => {
  const { feature, current, publish } = await setup();
  expect(feature.canPublish(Number.NaN)).toBe(false);
  expect(feature.canPublish(1)).toBe(true);
  expect(publish(identity)).toHaveLength(1);
  expect(feature.canPublish(1)).toBe(false);

  expect(feature.publish(2, null, [])).toEqual([]);
  expect(feature.canPublish(1)).toBe(false);
  expect(feature.canPublish(2)).toBe(false);

  current.mockReturnValueOnce(false);
  expect(publish({ ...identity, generation: 3 })).toEqual([]);
  expect(feature.availableGeneration()).toBeUndefined();
  expect(feature.canPublish(3)).toBe(false);
  expect(feature.canPublish(4)).toBe(true);

  feature.reset();
  expect(feature.canPublish(1)).toBe(true);
  expect(publish(identity)).toHaveLength(1);
  feature.retire();
  expect(feature.canPublish(2)).toBe(false);
  expect(publish({ ...identity, generation: 2 })).toBeNull();
  expect(feature.availableGeneration()).toBeUndefined();
});

it("#2053 retains a refusal independently of clipboard availability and retires it with the proof", async () => {
  const { feature, current, post, publish } = await setup();
  expect(feature.publish(1, identity, [], true)).toEqual([]);
  expect(feature.availableGeneration()).toBeUndefined();
  expect(feature.privateRefusalGeneration()).toBe(1);
  await feature.open();
  expect(post).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  current.mockReturnValueOnce(false);
  expect(feature.privateRefusalGeneration()).toBeUndefined();
  expect(feature.publish(1, identity, [], false)).toBeNull();
  expect(feature.privateRefusalGeneration()).toBe(1);
  feature.publish(2, null, []);
  expect(feature.privateRefusalGeneration()).toBeUndefined();
  expect(publish({ ...identity, generation: 3 })).toHaveLength(1);
  expect(feature.availableGeneration()).toBe(3);
  expect(feature.privateRefusalGeneration()).toBeUndefined();
  feature.retire();
  expect(feature.privateRefusalGeneration()).toBeUndefined();
});

it("#2246 previews exact authored body references before writing in selection order", async () => {
  const stagedAuthoredGeometry = true;
  const { CANVAS_REFERENCE_COPY_ARRAY_KEY } = await import("../../src/vscode/canvasReferenceCopyProtocol");
  const { referencePickReferenceKey } = await import("../../src/vscode/referencePickProtocol");
  const makeLeaf = (reference: { base: string; pointKey?: string; authoredMember?: { receiver: string; name: string } }, kind: "point" | "geometry") => ({
    key: JSON.stringify([referencePickReferenceKey(reference), null]),
    optionKey: "test", kind, reference,
    presentation: { kind: "geometry" as const, label: "not a source reference", reference },
    sourceText: "not clipboard authority"
  });
  const currentBatch = vi.fn(() => true);
  const currentBatchStamp = vi.fn(() => true);
  const stamp = { generation: 1, count: 2, incarnationId: identity.incarnationId };
  const batchIdentity = { ...identity, batchSelectionGeneration: 1 };
  const post = vi.fn<(message: unknown) => Promise<boolean>>().mockResolvedValue(true);
  const feature = createCanvasReferenceCopyFeature({
    current: () => false, currentBatch, currentBatchStamp, post, checkGraph: vi.fn(async () => true), availabilityChanged: vi.fn(), stagedAuthoredGeometry
  });
  const members = [
    { identity: batchIdentity, leaves: [makeLeaf({ base: "G::Straight", pointKey: "start" }, "point"), makeLeaf({ base: "G::I::Straight", authoredMember: { receiver: "G::I", name: "Straight" } }, "geometry")] },
    { identity: { ...batchIdentity, runtimeElementId: "point1" }, leaves: [makeLeaf({ base: "Point" }, "point")] }
  ];
  const selected = { requestId: 1, generation: 1, leafKey: CANVAS_REFERENCE_COPY_ARRAY_KEY } as const;
  await feature.publishBatch(1, 1, members); // Unsolicited proof is not a request.
  expect(post).not.toHaveBeenCalled();
  await feature.requestBatch(stamp);
  expect(post).toHaveBeenCalledExactlyOnceWith({ ...stamp, requestId: 1, type: "canvasReferenceCopyCollectBatch" });
  await feature.publishBatch(1, 1, members);
  expect(post).toHaveBeenCalledWith({
    type: "canvasReferenceCopyOpen", requestId: 1, generation: 1, batch: true,
    batchPresentation: { kind: "preview", count: 2, incarnationId: stamp.incarnationId, text: "[G::I.Straight, Point]" }
  });
  expect(write).not.toHaveBeenCalled();
  await feature.receive({ ...selected, type: "canvasReferenceCopyLeaf" });
  expect(write).not.toHaveBeenCalled();
  const ack = { ...selected, type: "canvasReferenceCopyConfirmed" } as const;
  await Promise.all([feature.receive(ack), feature.receive(ack)]);
  expect(write).toHaveBeenCalledExactlyOnceWith("[G::I.Straight, Point]");

  // A native write error consumes its request too. Only a fresh user
  // invocation may retry; a delayed duplicate acknowledgement may not.
  await feature.requestBatch(stamp);
  await feature.publishBatch(2, 1, members);
  await feature.receive({ ...selected, requestId: 2, type: "canvasReferenceCopyLeaf" });
  write.mockRejectedValueOnce(new Error("clipboard unavailable"));
  const failedAck = { ...ack, requestId: 2 };
  await expect(feature.receive(failedAck)).rejects.toThrow("clipboard unavailable");
  await feature.receive(failedAck);
  expect(write).toHaveBeenCalledTimes(2);
  await feature.requestBatch(stamp);
  await feature.publishBatch(3, 1, members);
  await feature.receive({ ...selected, requestId: 3, type: "canvasReferenceCopyLeaf" });
  await feature.receive({ ...ack, requestId: 3 });
  expect(write).toHaveBeenCalledTimes(3);

  // If a reused proof object changes its authored spelling after preview, do
  // not re-spell under the user's feet or treat the text they saw as authority.
  await feature.requestBatch(stamp);
  await feature.publishBatch(4, 1, members);
  await feature.receive({ ...selected, requestId: 4, type: "canvasReferenceCopyLeaf" });
  members[0]!.leaves[1]!.reference.authoredMember!.name = "Changed";
  await feature.receive({ ...ack, requestId: 4 });
  expect(write).toHaveBeenCalledTimes(3);
  expect(post).toHaveBeenLastCalledWith({
    type: "canvasReferenceCopyFinish", requestId: 4, generation: 1, batchIncarnationId: stamp.incarnationId
  });
});

it("rejects the whole body-array if any member is unproven or selection changes before the write", async () => {
  const { CANVAS_REFERENCE_COPY_ARRAY_KEY } = await import("../../src/vscode/canvasReferenceCopyProtocol");
  const post = vi.fn<(message: unknown) => Promise<boolean>>().mockResolvedValue(true);
  const currentBatch = vi.fn(() => true);
  const currentBatchStamp = vi.fn(() => true);
  const stamp = { generation: 1, count: 2, incarnationId: identity.incarnationId };
  const batchIdentity = { ...identity, batchSelectionGeneration: 1 };
  const rejectBatch = vi.fn();
  const feature = createCanvasReferenceCopyFeature({
    current: () => false, currentBatch, currentBatchStamp, rejectBatch, post,
    checkGraph: vi.fn(async () => true), availabilityChanged: vi.fn()
  });
  const run = async (generation: number) => {
    await feature.requestBatch({ ...stamp, generation });
    await feature.publishBatch(generation, generation, [
      { identity: { ...batchIdentity, generation, batchSelectionGeneration: generation }, leaves: [], refusal: "private-module" },
      { identity: { ...batchIdentity, generation, batchSelectionGeneration: generation, runtimeElementId: "other" }, leaves: [] }
    ]);
  };
  await run(1);
  expect(post).toHaveBeenCalledWith({
    type: "canvasReferenceCopyOpen", requestId: 1, generation: 1, batch: true,
    batchPresentation: { kind: "refusal", count: 2, incarnationId: stamp.incarnationId }
  });
  const selected = { requestId: 1, generation: 1, leafKey: CANVAS_REFERENCE_COPY_ARRAY_KEY } as const;
  await feature.receive({ ...selected, type: "canvasReferenceCopyLeaf" });
  await feature.receive({ ...selected, type: "canvasReferenceCopyConfirmed" });
  expect(rejectBatch).toHaveBeenCalledWith([
    { identity: batchIdentity, reason: "private-module" },
    { identity: { ...batchIdentity, runtimeElementId: "other" }, reason: "unproven" }
  ]);
  await run(2);
  await feature.receive({ ...selected, generation: 2, requestId: 2, type: "canvasReferenceCopyLeaf" });
  currentBatch.mockReturnValue(false);
  await feature.receive({ ...selected, generation: 2, requestId: 2, type: "canvasReferenceCopyConfirmed" });
  expect(rejectBatch).toHaveBeenCalledTimes(1);
  expect(write).not.toHaveBeenCalled();
});

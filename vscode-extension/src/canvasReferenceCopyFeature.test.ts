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
  const feature = createCanvasReferenceCopyFeature({ current, checkGraph, post, availabilityChanged: vi.fn() });
  const publish = (next: CanvasReferenceCopyIdentity) => feature.publish(next.generation, next, [
    { key: leafKey, optionKey: "body", kind: "geometry", reference: root, presentation: { kind: "geometry", label: "Straight", reference: root }, sourceText: "not clipboard authority" }
  ]);
  const select = { type: "canvasReferenceCopyLeaf", generation: 1, requestId: 1, leafKey } as const;
  const confirm = { ...select, type: "canvasReferenceCopyConfirmed" } as const;
  return { feature, post, current, publish, select, confirm };
};

beforeEach(() => write.mockClear());
it("rejects stale menu and premature confirmation, then consumes the exact leaf once", async () => {
  const { feature, post, publish, select, confirm } = await setup();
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

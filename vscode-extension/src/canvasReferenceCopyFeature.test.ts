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

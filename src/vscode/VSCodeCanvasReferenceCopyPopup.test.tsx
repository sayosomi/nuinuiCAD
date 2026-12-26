import { createRef } from "react";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";
import { VSCodeCanvasReferenceCopyPopup } from "./VSCodeCanvasReferenceCopyPopup";
import { CANVAS_REFERENCE_COPY_ARRAY_KEY, type CanvasReferenceCopyFromWebview } from "./canvasReferenceCopyProtocol";
import { referencePickReferenceKey } from "./referencePickProtocol";
import { useVSCodeCanvasReferenceCopy, type CanvasReferenceCopyPreparation } from "./useVSCodeCanvasReferenceCopy";

const base = { base: "Straight" };
const leaves = [base, { ...base, pointKey: "start" }].map(reference => ({
  kind: "geometry", reference, key: JSON.stringify([referencePickReferenceKey(reference), null]),
  optionKey: "geometry", sourceText: "pointKey" in reference ? "Straight.start" : "Straight",
  presentation: { kind: "geometry", label: "Straight", reference }
} satisfies CanvasReferenceCopyLeaf));
const properties = ["length", "startPoint.x", "startPoint.y"] as const;
const propertyLeaves = properties.map(property => ({
  kind: "numericProperty",
  reference: base,
  property,
  key: JSON.stringify([referencePickReferenceKey(base), property]),
  optionKey: "numeric",
  sourceText: `Straight.${property}`,
  presentation: { kind: "numericProperty", label: "Straight", reference: base, subgeometry: { kind: "body" }, properties: [property] }
} satisfies CanvasReferenceCopyLeaf));
const batchLayout = ({ popupWidth = 220, popupHeight = 116, labelTop = 38, labelHeight = 20 } = {}) => {
  const bounds = (x: number, y: number, width: number, height: number) =>
    ({ x, y, width, height, left: x, right: x + width, top: y, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches('[data-canvas-popup-bounded="true"]') ? popupHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches('[data-canvas-popup-bounded="true"]') ? popupWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.matches('[data-canvas-popup-bounded="true"]')) return bounds(0, 0, popupWidth, popupHeight);
    const popup = this.closest<HTMLElement>('[data-canvas-popup-bounded="true"]');
    if (popup && this.matches('[role="treeitem"], [role="treeitem"] > strong')) {
      return bounds(8, labelTop - popup.scrollTop, popupWidth - 16, labelHeight);
    }
    return bounds(0, 0, 240, 188);
  });
};
const presented = (row: HTMLElement) => waitFor(() =>
  expect(row.closest("[data-canvas-reference-array]")).toHaveAttribute("data-array-preview-presented", "true"));
afterEach(() => vi.restoreAllMocks());

const fixture = (copyLeaves: readonly CanvasReferenceCopyLeaf[] = [...leaves, ...propertyLeaves],
  batchPreview?: { count: number; text: string }, viewportSize = { width: 240, height: 188 }) => {
  const ref = createRef<HTMLDivElement>();
  const onChoose = vi.fn();
  const onCancel = vi.fn();
  const onBackgroundPointerDown = vi.fn();
  const onBackgroundWheel = vi.fn();
  const restoreFocus = vi.fn();
  const element = (size: { width: number; height: number }) =>
    <div ref={ref} data-canvas-viewport="true" onPointerDown={onBackgroundPointerDown} onWheel={onBackgroundWheel}>
      <span>Canvas background</span>
      <VSCodeCanvasReferenceCopyPopup
        viewportSize={size}
        visibleTopInset={56}
        focusRef={ref}
        restoreFocus={restoreFocus}
        elementId="line"
        leaves={copyLeaves}
        batchPreview={batchPreview}
        label="Copy Reference"
        onChoose={onChoose}
        onCancel={onCancel}
      />
    </div>;
  const view = render(element(viewportSize));
  return { ...view, onChoose, onCancel, onBackgroundPointerDown, onBackgroundWheel, resize: (size: { width: number; height: number }) => view.rerender(element(size)) };
};

it("#2540 presents a scoped single leaf and waits for Enter instead of copying on open", () => {
  const leaf = { ...leaves[0]!, moduleDefinitionScope: "Face" };
  const { onChoose, onCancel } = fixture([leaf]);
  const tree = screen.getByRole("tree", { name: "Copy Reference" });
  expect(within(tree).getByText("Use inside the definition of Face (Module body scope)")).toBeVisible();
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.keyDown(tree, { key: "Escape" });
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onChoose).not.toHaveBeenCalled();
});

it("#2701 shows each proved copy candidate's own scope even when mixed",()=>{
  const moduleLeaf={...leaves[0]!,moduleDefinitionScope:"Face"};
  const exampleLeaf={...leaves[1]!,exampleTailScope:true as const};
  const {onChoose}=fixture([moduleLeaf,exampleLeaf]);
  const tree=screen.getByRole("tree",{name:"Copy Reference"});
  expect(within(tree).getByText("Use inside the definition of Face (Module body scope)")).toBeVisible();
  expect(within(tree).getByText("Use inside this Example (at the end of the Example body)")).toBeVisible();
  expect(onChoose).not.toHaveBeenCalled();
});

it("#2540 waits for an explicit choice with a single definition-scoped candidate", async () => {
  const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
  const preparation: CanvasReferenceCopyPreparation = {
    identity: {
      incarnationId: "current", documentVersion: 11, hostDocumentUri: "file:///face.nui",
      normalizedSource: "nui 1", runtimeElementId: "line"
    },
    hiddenLayerIds: new Set(), localPrivateModule: true
  };
  const current = () => true;
  const collectBatch = () => null;
  const { result } = renderHook(() => useVSCodeCanvasReferenceCopy({
    preparation, collectBatch, incarnationId: "current", post, isCurrent: current, popupFits: current
  }));
  await waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "canvasReferenceCopyProof" })));
  const request = post.mock.calls.map(([message]) => message).find(item =>
    item.type === "canvasReferenceCopyProof" && item.identity);
  if (request?.type !== "canvasReferenceCopyProof") throw new Error("Missing copy proof generation");
  const generation = request.generation;
  const leaf = { ...leaves[0]!, moduleDefinitionScope: "Face" };
  act(() => result.current.receive({ type: "canvasReferenceCopyProofResult", generation, leaves: [leaf] }));
  act(() => result.current.receive({ type: "canvasReferenceCopyOpen", generation, requestId: 1 }));
  expect(result.current.popup?.proof.leaves).toEqual([leaf]);
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasReferenceCopyLeaf" }));
  act(() => result.current.choose(leaf.key));
  expect(post).toHaveBeenCalledWith({ type: "canvasReferenceCopyLeaf", generation, requestId: 1, leafKey: leaf.key });
});

it("#2054 exposes exact body and endpoint entries under a noninteractive identity", () => {
  const { onChoose } = fixture();
  expect(screen.getByRole("heading", { name: "Straight" })).toBeVisible();
  expect(screen.queryByRole("treeitem", { name: "Straight" })).toBeNull();
  expect(screen.getByRole("treeitem", { name: "Body" })).toBeVisible();
  fireEvent.click(screen.getByRole("treeitem", { name: "start" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(leaves[1]!.key);
});

it("keeps the nested branch disclosure separate from keyboard copy", () => {
  const { onChoose, onCancel } = fixture();
  const tree = screen.getByRole("tree", { name: "Copy Reference" });
  expect(tree).toHaveFocus();
  expect(screen.getByRole("treeitem", { name: "length" })).toBeVisible();
  const branch = screen.getByRole("treeitem", { name: "startPoint" });
  expect(branch).toHaveAttribute("aria-expanded", "false");
  expect(branch.querySelector('[data-affordance="disclosure"]')).not.toBeNull();
  fireEvent.click(branch);
  expect(onChoose).not.toHaveBeenCalled();
  expect(branch).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  expect(screen.getByRole("treeitem", { name: ".y" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("treeitem", { name: ".y" }).querySelector('[data-affordance="copy"]')).not.toBeNull();
  fireEvent.keyDown(tree, { key: "ArrowLeft" });
  fireEvent.keyDown(tree, { key: "ArrowLeft" });
  expect(branch).toHaveAttribute("aria-expanded", "false");
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.keyDown(tree, { key: "Enter" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "Enter" });
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(propertyLeaves[2]!.key);
  expect(onCancel).not.toHaveBeenCalled();
});

it("preserves qualified headings and exact ordinal leaves when one display selection has multiple roots", () => {
  const display = [2, 7].map(occurrenceIndex => {
    const reference = { base: "module::Mark", occurrenceIndex };
    return {
      ...leaves[0]!,
      reference,
      key: JSON.stringify([referencePickReferenceKey(reference), null]),
      sourceText: `module::Mark[${occurrenceIndex}]`,
      presentation: { kind: "geometry", label: "Mark", reference }
    } satisfies CanvasReferenceCopyLeaf;
  });
  const { onChoose } = fixture(display);
  const first = screen.getByRole("group", { name: "module::Mark[2]" });
  const second = screen.getByRole("group", { name: "module::Mark[7]" });
  expect(within(first).getByRole("treeitem", { name: "Body" })).toBeVisible();
  fireEvent.click(within(second).getByRole("treeitem", { name: "Body" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(display[1]!.key);
});

it("displays the proven public member spelling without changing Copy identity", () => {
  const reference = { base: "G::I::Edge", authoredMember: { receiver: "G::I", name: "Edge" } };
  const endpoint = { ...reference, pointKey: "start" };
  const edgeLeaves = [reference, endpoint].map((ref, index) => ({
    ...leaves[0]!,
    reference: ref,
    key: JSON.stringify([referencePickReferenceKey(ref), null]),
    sourceText: index ? "G::I.Edge#start" : "G::I.Edge",
    presentation: { kind: "geometry", label: "Edge", reference: ref }
  } satisfies CanvasReferenceCopyLeaf));
  const numeric: CanvasReferenceCopyLeaf = {
    ...propertyLeaves[1]!,
    reference,
    key: JSON.stringify([referencePickReferenceKey(reference), "startPoint.x"]),
    sourceText: "G::I.Edge#start#x",
    presentation: { ...propertyLeaves[1]!.presentation, reference }
  };
  const { onChoose } = fixture([...edgeLeaves, numeric]);
  const group = screen.getByRole("group", { name: "G::I.Edge" });
  expect(screen.queryByRole("heading", { name: "G::I::Edge" })).toBeNull();
  fireEvent.click(within(group).getByRole("treeitem", { name: "start" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(edgeLeaves[1]!.key);
  fireEvent.click(within(group).getByRole("treeitem", { name: "#start" }));
  expect(onChoose).toHaveBeenCalledTimes(1);
  fireEvent.click(within(group).getByRole("treeitem", { name: "#x" }));
  expect(onChoose).toHaveBeenLastCalledWith(numeric.key);
});

it.each([true,false])("#2970 Copy heading preserves exact text and styles only proven owners (proof=%s)", (proven) => {
  const reference = { base: "Same::Same::Tip", authoredMember: { receiver: "Same::Same", name: "Tip" } };
  const copyLeaf:CanvasReferenceCopyLeaf={
    ...leaves[0]!,reference,key:JSON.stringify([referencePickReferenceKey(reference),null]),
    sourceText:"Same::Same.Tip",
    presentation:{kind:"geometry",label:"Tip",reference,presentationPath:{name:"Tip",scopes:[
      {id:"ns",label:proven?"Same":"Unproven",kind:"namespace"},
      {id:"instance",label:"Same",kind:"instance"}
    ]}}
  };
  const {onChoose,onCancel}=fixture([copyLeaf]);
  const heading=screen.getByRole("heading",{name:"Same::Same.Tip"});
  expect(heading.textContent).toBe(copyLeaf.sourceText);
  expect([...heading.querySelectorAll("[data-owner-kind]")].map(node=>[node.textContent,node.getAttribute("data-owner-kind")])).toEqual(
    proven?[["Same","namespace"],["Same","instance"]]:[]);
  const tree=screen.getByRole("tree");
  expect(tree).toHaveFocus();
  expect(screen.getAllByRole("treeitem")).toHaveLength(1);
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.keyDown(tree,{key:"Enter"});
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(copyLeaf.key);
  expect(onCancel).not.toHaveBeenCalled();
});

it("cancels on Escape or outside pointer without activating a leaf or selecting behind the popup", () => {
  const first = fixture();
  fireEvent.keyDown(screen.getByRole("tree"), { key: "Escape" });
  expect(first.onCancel).toHaveBeenCalledTimes(1);
  expect(first.onChoose).not.toHaveBeenCalled();
  first.unmount();
  const second = fixture();
  fireEvent.pointerDown(screen.getByText("Canvas background"));
  expect(second.onCancel).toHaveBeenCalledTimes(1);
  expect(second.onChoose).not.toHaveBeenCalled();
  expect(second.onBackgroundPointerDown).not.toHaveBeenCalled();
});


it.each([["en", "3 references"], ["ja", "3件の参照"]])("#2246 displays a single selected array in %s", async (locale, heading) => {
  batchLayout();
  const previous = document.documentElement.lang;
  document.documentElement.lang = locale;
  try {
    const text = "[Root.Out, G1::I.Out, G2::I.Out]";
    const { onChoose, onCancel } = fixture([], { count: 3, text });
    const row = screen.getByRole("treeitem", { name: text });
    await presented(row);
    expect(screen.getByRole("tree")).toHaveFocus();
    expect(screen.getByRole("heading", { name: heading })).toBeVisible();
    expect(screen.getAllByRole("treeitem")).toEqual([row]);
    expect(row).toHaveAttribute("aria-selected", "true");
    expect(row.querySelector('[data-affordance="copy"]')).not.toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("tree"), { key: "ArrowDown" });
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("tree"), { key: "Enter" });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(CANVAS_REFERENCE_COPY_ARRAY_KEY);
    expect(onCancel).not.toHaveBeenCalled();
  } finally {
    document.documentElement.lang = previous;
  }
});

it("#2246 never shows an array candidate without room to display it", () => {
  const { onChoose, onCancel } = fixture([], { count: 2, text: "[A, B]" }, { width: 12, height: 60 });
  expect(screen.queryByRole("treeitem")).toBeNull();
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onChoose).not.toHaveBeenCalled();
});

it("#2246 preserves the full long array, consumes popup wheel, and cancels when narrowed", async () => {
  batchLayout({ labelHeight: 720 });
  const names = Array.from({ length: 48 }, (_, i) => `Group${i}::PatternPiece${i}.Connector`);
  const text = `[${names.join(", ")}]`;
  const { resize, onChoose, onCancel, onBackgroundWheel } = fixture([], { count: names.length, text });
  const row = screen.getByRole("treeitem", { name: text });
  const popup = row.closest<HTMLElement>('[data-canvas-popup-bounded="true"]')!;
  await presented(row);
  expect(row).toHaveTextContent(text);
  expect(popup.scrollTop).toBe(0);
  Object.defineProperties(popup, {
    clientHeight: { value: 110 },
    scrollHeight: { value: 720, configurable: true }
  });
  expect(fireEvent.wheel(row, { deltaY: 50 })).toBe(true);
  popup.scrollTop = 610;
  expect(fireEvent.wheel(row, { deltaY: 50 })).toBe(true);
  Object.defineProperty(popup, "scrollHeight", { value: 110, configurable: true });
  expect(fireEvent.wheel(row, { deltaY: 50 })).toBe(false);
  expect(onBackgroundWheel).not.toHaveBeenCalled();
  expect(onChoose).not.toHaveBeenCalled();
  resize({ width: 40, height: 90 });
  expect(screen.queryByRole("treeitem")).toBeNull();
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onChoose).not.toHaveBeenCalled();
});

it("#2246 rejects Enter if the wrapping heading hides the first candidate line", async () => {
  // Dimension-only fit passes: 56-16 = 40 px, 116-56-16 = 44 px.
  // Measured layout puts the label below that entire initial aperture.
  batchLayout({ popupWidth: 40, popupHeight: 44, labelTop: 53, labelHeight: 38 });
  const { onChoose, onCancel } = fixture([], { count: 2, text: "[A, B]" }, { width: 56, height: 116 });
  const row = screen.getByRole("treeitem", { name: "[A, B]" });
  fireEvent.keyDown(screen.getByRole("tree"), { key: "Enter" });
  expect(onChoose).not.toHaveBeenCalled();
  await waitFor(() => expect(onCancel).toHaveBeenCalled());
  expect(row.closest("[data-canvas-reference-array]")).not.toHaveAttribute("data-array-preview-presented");
});

it("#2803 keeps one live ordinary graph proof on equal preparation rerender", async () => {
  const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
  const current = () => true;
  const collectBatch = () => null;
  const uri = "file:///pattern.nui";
  const preparation: CanvasReferenceCopyPreparation = {
    identity: {
      incarnationId: "incarnation", documentVersion: 1, hostDocumentUri: uri,
      normalizedSource: "nui 1", runtimeElementId: "the-selected-line",
      graph: {
        rootDocumentId: uri, graphRevision: 1, sourceRevision: 1, evaluationRequestId: 1,
        sourceDocumentId: uri, instancePath: []
      }
    },
    hiddenLayerIds: new Set(), ordinarySelectionEpoch: 1
  };
  const { result, rerender } = renderHook(({ selection }: { selection: CanvasReferenceCopyPreparation }) =>
    useVSCodeCanvasReferenceCopy({
      preparation: selection, collectBatch, incarnationId: "incarnation", post,
      isCurrent: current, popupFits: current
    }), { initialProps: { selection: preparation } });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  const first = post.mock.calls[0]![0];
  if (first.type !== "canvasReferenceCopyProof" || !first.identity) throw Error("Expected a real proof");
  act(() => result.current.receive({ type: "canvasReferenceCopyProofResult", generation: first.generation, leaves }));
  expect(result.current.available?.generation).toBe(first.generation);
  await act(async () => {
    rerender({ selection: { ...preparation, identity: { ...preparation.identity, graph: { ...preparation.identity.graph!, instancePath: [] } },
      hiddenLayerIds: new Set() } });
  });
  expect(post.mock.calls.map(([m]) => m.type === "canvasReferenceCopyProof" ?
    [m.generation, m.identity?.runtimeElementId ?? null] : m.type))
    .toEqual([[first.generation, "the-selected-line"]]);
  expect(result.current.available?.generation).toBe(first.generation);

  // A genuine reselect can end on the same ID and graph; it must not keep
  // the first generation's authority.
  await act(async () => { rerender({ selection: { ...preparation, ordinarySelectionEpoch: 2 } }); });
  expect(post.mock.calls.map(([m]) => m.type === "canvasReferenceCopyProof" ?
    [m.generation, m.identity?.runtimeElementId ?? null] : m.type))
    .toEqual([[first.generation, "the-selected-line"], [first.generation + 1, null], [first.generation + 2, "the-selected-line"]]);
  expect(result.current.available).toBeNull();
  act(() => result.current.receive({ type: "canvasReferenceCopyProofResult", generation: first.generation, leaves }));
  expect(result.current.available).toBeNull();

  const nextSelection = { ...preparation, ordinarySelectionEpoch: 2 };
  let lastGeneration = first.generation + 2;
  for (const selection of [
    { ...nextSelection, hiddenLayerIds: new Set(["newly-hidden"]) },
    { ...nextSelection, hiddenLayerIds: new Set(["newly-hidden"]), identity: {
      ...nextSelection.identity, graph: { ...nextSelection.identity.graph!, evaluationRequestId: 2 }
    } }
  ]) {
    act(() => result.current.receive({ type: "canvasReferenceCopyProofResult", generation: lastGeneration, leaves }));
    expect(result.current.available?.generation).toBe(lastGeneration);
    await act(async () => { rerender({ selection }); });
    expect(post.mock.calls.slice(-2).map(([m]) => m.type === "canvasReferenceCopyProof" ?
      [m.generation, m.identity?.runtimeElementId ?? null] : m.type))
      .toEqual([[lastGeneration + 1, null], [lastGeneration + 2, "the-selected-line"]]);
    expect(result.current.available).toBeNull();
    lastGeneration += 2;
  }
});

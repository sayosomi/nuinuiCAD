import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";
import { VSCodeCanvasReferenceCopyPopup } from "./VSCodeCanvasReferenceCopyPopup";
import { referencePickReferenceKey } from "./referencePickProtocol";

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
const fixture = (copyLeaves: readonly CanvasReferenceCopyLeaf[] = [...leaves, ...propertyLeaves]) => {
  const ref = createRef<HTMLDivElement>();
  const onChoose = vi.fn();
  const onCancel = vi.fn();
  const onBackgroundPointerDown = vi.fn();
  const view = render(
    <div ref={ref} data-canvas-viewport="true" onPointerDown={onBackgroundPointerDown}>
      <span>Canvas background</span>
      <VSCodeCanvasReferenceCopyPopup
        viewportSize={{ width: 240, height: 188 }}
        visibleTopInset={56}
        focusRef={ref}
        restoreFocus={vi.fn()}
        elementId="line"
        leaves={copyLeaves}
        label="Copy Reference"
        onChoose={onChoose}
        onCancel={onCancel}
      />
    </div>
  );
  return { ...view, onChoose, onCancel, onBackgroundPointerDown };
};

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

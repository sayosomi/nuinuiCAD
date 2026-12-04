import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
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
const fixture = () => {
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
        leaves={leaves}
        label="Copy Reference"
        onChoose={onChoose}
        onCancel={onCancel}
      />
    </div>
  );
  return { ...view, onChoose, onCancel, onBackgroundPointerDown };
};

it("focuses the tree, expands without copying, and confirms its active leaf on Enter", () => {
  const { onChoose, onCancel } = fixture();
  const tree = screen.getByRole("tree", { name: "Copy Reference" });
  expect(tree).toHaveFocus();
  fireEvent.keyDown(tree, { key: "Enter" });
  expect(onChoose).not.toHaveBeenCalled();
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "Enter" });
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(leaves[1]!.key);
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

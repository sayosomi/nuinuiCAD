import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutputPlaceProjection } from "../output/outputPlaceProjection";
import type { OutputPreviewPlaceDragProof } from "./outputPreviewPlaceDrag";
import { OutputPreviewPlaceOverlay } from "./OutputPreviewPlaceOverlay";

const sourceText = "layout L {\n  place @G(at: (10, 20))\n}\n";
const xFrom = sourceText.indexOf("10");
const yFrom = sourceText.indexOf("20");

const projection = (): OutputPlaceProjection => ({
  placeId: "place-1",
  sourceRevision: 4,
  layoutId: "layout-1",
  layoutName: "Layout",
  groupId: "group-1",
  groupName: "Front",
  transformedOrigin: { x: 10, y: 20 },
  drawables: [],
  statementRange: { from: sourceText.indexOf("place"), to: sourceText.indexOf("\n}") },
  authored: {
    group: { text: "@G", sourceSpan: null, references: [], targetRange: null },
    at: {
      text: "(10, 20)",
      sourceSpan: null,
      references: [],
      x: {
        text: "10",
        sourceSpan: { sourceRevision: 4, segments: [{ from: xFrom, to: xFrom + 2 }] },
        references: []
      },
      y: {
        text: "20",
        sourceSpan: { sourceRevision: 4, segments: [{ from: yFrom, to: yFrom + 2 }] },
        references: []
      }
    }
  },
  dragability: { draggable: true, literals: { x: 10, y: 20 } }
});

const proof: OutputPreviewPlaceDragProof = {
  placeId: "place-1",
  documentVersion: 7,
  sourceRevision: 4,
  normalizedSourceSnapshot: sourceText,
  planIdentity: "print:print-1:layout-1",
  statementRange: { from: sourceText.indexOf("place"), to: sourceText.indexOf("\n}") },
  x: { range: { from: xFrom, to: xFrom + 2 }, sourceText: "10", literal: 10 },
  y: { range: { from: yFrom, to: yFrom + 2 }, sourceText: "20", literal: 20 }
};

type OutputPreviewPlaceAxis = "horizontal" | "vertical";

const axisGuide = (container: HTMLElement, axis: OutputPreviewPlaceAxis): SVGLineElement | null =>
  container.querySelector<SVGLineElement>(`[data-output-preview-place-axis-guide="${axis}"]`);

const anyAxisGuide = (container: HTMLElement): SVGLineElement | null =>
  container.querySelector<SVGLineElement>("[data-output-preview-place-axis-guide]");

const renderDragOverlay = (overrides: Partial<ComponentProps<typeof OutputPreviewPlaceOverlay>> = {}) => {
  const callbacks = {
    onBeginDrag: vi.fn(() => proof),
    onPreviewDrag: vi.fn(() => true),
    onCommitDrag: vi.fn(() => true),
    onCancelDrag: vi.fn()
  };
  const props: ComponentProps<typeof OutputPreviewPlaceOverlay> = {
    projections: [projection()],
    sourceText,
    viewportSize: { width: 400, height: 300 },
    viewport: { panX: 0, panY: 0, zoom: 2 },
    onNavigate: vi.fn(),
    onHighlightPlaceIdChange: vi.fn(),
    dragContextKey: "7:4:print-1",
    ...callbacks,
    ...overrides
  };
  const view = render(<OutputPreviewPlaceOverlay {...props} />);
  return { ...view, callbacks, props };
};

afterEach(() => cleanup());

describe("OutputPreviewPlaceOverlay drag lifecycle", () => {
  it("starts after the drag threshold, updates live with Shift, and commits the final coordinates", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 1, clientX: 100, clientY: 100 });
    expect(callbacks.onBeginDrag).toHaveBeenCalledTimes(1);
    expect(handle).toHaveAttribute("data-dragging", "true");

    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 1, clientX: 102, clientY: 100 });
    expect(callbacks.onPreviewDrag).not.toHaveBeenCalled();
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 1, clientX: 110, clientY: 90 });
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 25 });
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.keyDown(window, { key: "Shift", shiftKey: true });
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 20 });
    const horizontalGuide = axisGuide(container, "horizontal");
    expect(horizontalGuide).not.toBeNull();
    expect(horizontalGuide).toHaveAttribute("x1", "0");
    expect(horizontalGuide).toHaveAttribute("x2", "400");
    expect(horizontalGuide).toHaveAttribute("y1", "110");
    expect(horizontalGuide).toHaveAttribute("y2", "110");
    expect(container.querySelector(".output-preview-place-axis-guides")).toHaveStyle({ pointerEvents: "none" });

    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 1, clientX: 110, clientY: 80 });
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 10, y: 30 });
    expect(axisGuide(container, "horizontal")).toBeNull();
    const verticalGuide = axisGuide(container, "vertical");
    expect(verticalGuide).not.toBeNull();
    expect(verticalGuide).toHaveAttribute("x1", "220");
    expect(verticalGuide).toHaveAttribute("x2", "220");
    expect(verticalGuide).toHaveAttribute("y1", "0");
    expect(verticalGuide).toHaveAttribute("y2", "300");

    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 1, clientX: 120, clientY: 80 });
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 20, y: 20 });
    expect(axisGuide(container, "vertical")).toBeNull();
    expect(axisGuide(container, "horizontal")).not.toBeNull();

    fireEvent.keyUp(window, { key: "Shift" });
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 20, y: 30 });
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.pointerUp(handle, { button: 0, pointerId: 1, clientX: 120, clientY: 80 });
    expect(callbacks.onCommitDrag).toHaveBeenCalledTimes(1);
    expect(callbacks.onCommitDrag).toHaveBeenCalledWith(proof, { x: 20, y: 30 });
    expect(callbacks.onCancelDrag).not.toHaveBeenCalled();
    expect(handle).toHaveAttribute("data-dragging", "false");
  });

  it("captures Shift already held at pointer-down", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 4,
      clientX: 100,
      clientY: 100,
      shiftKey: true
    });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 4, clientX: 110, clientY: 80 });

    expect(callbacks.onPreviewDrag).toHaveBeenCalledWith(proof, { x: 10, y: 30 });
    expect(axisGuide(container, "vertical")).not.toBeNull();
    expect(axisGuide(container, "horizontal")).toBeNull();
  });

  it("does not cancel an active place drag for an outside-dismiss request", () => {
    const { callbacks, props, rerender } = renderDragOverlay({ dismissInteractionKey: 0 });
    const handle = screen.getByRole("button", { name: "Place Front" });
    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 22,
      clientX: 100,
      clientY: 100
    });
    expect(handle).toHaveAttribute("data-dragging", "true");

    rerender(<OutputPreviewPlaceOverlay {...props} dismissInteractionKey={1} />);

    expect(handle).toHaveAttribute("data-dragging", "true");
    expect(callbacks.onCancelDrag).not.toHaveBeenCalled();
    expect(callbacks.onCommitDrag).not.toHaveBeenCalled();
  });

  it("does not let X or Y constrain placement", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });
    const observedKeyEvents: KeyboardEvent[] = [];
    const observeKeyDown = (event: KeyboardEvent) => observedKeyEvents.push(event);
    window.addEventListener("keydown", observeKeyDown, { capture: true });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 5, clientX: 100, clientY: 100 });
    fireEvent.keyDown(window, { key: "x" });
    fireEvent.keyUp(window, { key: "x" });
    fireEvent.keyDown(window, { key: "y" });
    fireEvent.keyUp(window, { key: "y" });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 5, clientX: 110, clientY: 90 });

    window.removeEventListener("keydown", observeKeyDown, { capture: true });
    expect(observedKeyEvents).toHaveLength(2);
    expect(observedKeyEvents.every((event) => !event.defaultPrevented)).toBe(true);
    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 25 });
    expect(anyAxisGuide(container)).toBeNull();
  });

  it("clears Shift after pointer-up before the next drag", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 6, clientX: 100, clientY: 100, shiftKey: true });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 6, clientX: 110, clientY: 80 });
    expect(axisGuide(container, "vertical")).not.toBeNull();
    fireEvent.pointerUp(handle, { button: 0, pointerId: 6, clientX: 110, clientY: 80 });
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 7, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 7, clientX: 110, clientY: 80 });

    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 30 });
  });

  it("clears Shift after pointer cancel before the next drag", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 8, clientX: 100, clientY: 100, shiftKey: true });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 8, clientX: 110, clientY: 80 });
    expect(axisGuide(container, "vertical")).not.toBeNull();
    fireEvent.pointerCancel(handle, { pointerId: 8 });
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 9, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 9, clientX: 110, clientY: 80 });

    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 30 });
  });

  it("cancels with Escape and never commits the source", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 2, clientX: 100, clientY: 100, shiftKey: true });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 2, clientX: 110, clientY: 90 });
    expect(axisGuide(container, "horizontal")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });

    expect(callbacks.onCancelDrag).toHaveBeenCalledWith(proof);
    expect(callbacks.onCommitDrag).not.toHaveBeenCalled();
    expect(handle).toHaveAttribute("data-dragging", "false");
    expect(anyAxisGuide(container)).toBeNull();
  });

  it("clears Shift after Escape cancellation before the next drag", () => {
    const { callbacks } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 10, clientX: 100, clientY: 100, shiftKey: true });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 10, clientX: 110, clientY: 80 });
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 11, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 11, clientX: 110, clientY: 80 });

    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 30 });
  });

  it("clears Shift after blur cancellation before the next drag", () => {
    const { callbacks, container } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 12, clientX: 100, clientY: 100, shiftKey: true });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 12, clientX: 110, clientY: 80 });
    expect(axisGuide(container, "vertical")).not.toBeNull();
    fireEvent.blur(window);
    expect(anyAxisGuide(container)).toBeNull();

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, pointerId: 13, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 13, clientX: 110, clientY: 80 });

    expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(proof, { x: 15, y: 30 });
  });

  it("cancels when the authoritative drag context changes", () => {
    const { callbacks, container, props, rerender } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });
    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 3,
      clientX: 100,
      clientY: 100,
      shiftKey: true
    });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 3, clientX: 110, clientY: 90 });
    expect(axisGuide(container, "horizontal")).not.toBeNull();

    rerender(<OutputPreviewPlaceOverlay {...props} dragContextKey="8:5:print-1" />);

    expect(callbacks.onCancelDrag).toHaveBeenCalledWith(proof);
    expect(callbacks.onCommitDrag).not.toHaveBeenCalled();
    expect(anyAxisGuide(container)).toBeNull();
  });

  it("clears the guide when the interaction clear key changes", () => {
    const { callbacks, container, props, rerender } = renderDragOverlay({ clearInteractionKey: 0 });
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 14,
      clientX: 100,
      clientY: 100,
      shiftKey: true
    });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 14, clientX: 110, clientY: 90 });
    expect(axisGuide(container, "horizontal")).not.toBeNull();

    rerender(<OutputPreviewPlaceOverlay {...props} clearInteractionKey={1} />);

    expect(callbacks.onCancelDrag).toHaveBeenCalledWith(proof);
    expect(anyAxisGuide(container)).toBeNull();
  });

  it("clears the guide when preview rejects the active drag", () => {
    const onPreviewDrag = vi.fn(() => false);
    const { callbacks, container } = renderDragOverlay({ onPreviewDrag });
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 15,
      clientX: 100,
      clientY: 100,
      shiftKey: true
    });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 15, clientX: 110, clientY: 90 });

    expect(onPreviewDrag).toHaveBeenCalledWith(proof, { x: 15, y: 20 });
    expect(callbacks.onCancelDrag).toHaveBeenCalledWith(proof);
    expect(anyAxisGuide(container)).toBeNull();
  });

  it("clears the guide when the component is torn down", () => {
    const { callbacks, container, unmount } = renderDragOverlay();
    const handle = screen.getByRole("button", { name: "Place Front" });

    fireEvent.pointerDown(handle, {
      button: 0,
      buttons: 1,
      pointerId: 16,
      clientX: 100,
      clientY: 100,
      shiftKey: true
    });
    fireEvent.pointerMove(handle, { buttons: 1, pointerId: 16, clientX: 110, clientY: 90 });
    expect(axisGuide(container, "horizontal")).not.toBeNull();

    unmount();

    expect(anyAxisGuide(container)).toBeNull();
    expect(callbacks.onCancelDrag).toHaveBeenCalledWith(proof);
  });
});

it("#2066 routes overlapping point surfaces to the actual nearest source without losing an origin", () => {
  const stroke = { widthMm: 1, style: "solid", colorHex: "#000000" } as const;
  const moving = projection();
  const other = { ...projection(), placeId: "other", groupName: "Other", transformedOrigin: { x: 35, y: 20 } };
  const at = moving.transformedOrigin;
  const placements = [{
    id: moving.placeId, groupId: moving.groupId, at, origin: { x: 0, y: 0 }, scale: 1, mirror: false, angleDeg: 0,
    drawables: [{ kind: "line" as const, elementId: "line", name: "Line", stroke, start: { x: 11.5, y: 20 }, end: { x: 35, y: 20 } }]
  }];
  const onBeginDrag = vi.fn((p: OutputPlaceProjection, candidate?: { point: { x: number; y: number } }) => ({
    ...proof, placeId: p.placeId,
    x: { ...proof.x, literal: p.transformedOrigin.x }, y: { ...proof.y, literal: p.transformedOrigin.y },
    snap: { source: candidate?.point ?? p.transformedOrigin, candidates: { points: [], edges: [] } }
  }));
  const { container, callbacks } = renderDragOverlay({
    projections: [moving, other], snapPlan: { placements } as ComponentProps<typeof OutputPreviewPlaceOverlay>["snapPlan"], onBeginDrag
  });
  fireEvent.click(screen.getByRole("button", { name: "Place Front" }));
  const markers = () => [...container.querySelectorAll<HTMLButtonElement>("button[data-place-point]")];
  const down = (button: HTMLButtonElement, clientX: number, pointerId: number) =>
    fireEvent.pointerDown(button, { button: 0, buttons: 1, pointerId, clientX, clientY: 110 });
  const move = (button: HTMLButtonElement, clientX: number, pointerId: number) =>
    fireEvent.pointerMove(button, { buttons: 1, pointerId, clientX, clientY: 110 });
  const first = markers()[0]!;
  down(first, 220, 61); // DOM point center at 223, but pointer is exactly on the origin.
  expect(onBeginDrag).toHaveBeenLastCalledWith(moving);
  move(first, 240, 61);
  expect(markers()).toHaveLength(2); // capture target was not unmounted
  expect(markers().every(marker => marker.getAttribute("aria-hidden") === "true")).toBe(true);
  fireEvent.pointerCancel(first, { pointerId: 61 });
  expect(markers().every(marker => !marker.hasAttribute("aria-hidden"))).toBe(true);

  down(first, 223, 62);
  expect(onBeginDrag).toHaveBeenLastCalledWith(moving, expect.objectContaining({ point: { x: 11.5, y: 20 } }));
  move(first, 243, 62);
  expect(first.style.left).toBe("243px");
  expect(markers()[1]).toHaveAttribute("aria-hidden", "true");
  fireEvent.pointerCancel(first, { pointerId: 62 });

  const overlapped = markers()[1]!;
  const capture = vi.fn();
  const release = vi.fn();
  Object.assign(overlapped, { setPointerCapture: capture, hasPointerCapture: () => true, releasePointerCapture: release });
  down(overlapped, 270, 63); // the selected place's second marker actually covers another origin
  expect(onBeginDrag).toHaveBeenLastCalledWith(other);
  expect(overlapped.isConnected).toBe(true);
  expect(capture).toHaveBeenCalledWith(63);
  move(overlapped, 290, 63);
  expect(markers()[1]).toBe(overlapped);
  expect(callbacks.onPreviewDrag).toHaveBeenLastCalledWith(expect.objectContaining({ placeId: "other" }), { x: 45, y: 20 });
  fireEvent.pointerCancel(overlapped, { pointerId: 63 });
  expect(release).toHaveBeenCalledWith(63);
  expect(callbacks.onCommitDrag).not.toHaveBeenCalled();
  expect(markers()[1]).toBe(overlapped); // cancelling keeps the original selection

  down(overlapped, 270, 64);
  expect(overlapped.isConnected).toBe(true);
  fireEvent.pointerUp(overlapped, { button: 0, buttons: 0, pointerId: 64, clientX: 270, clientY: 110 });
  expect(release).toHaveBeenCalledWith(64);
  expect(callbacks.onCommitDrag).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Place details for Other")).toBeInTheDocument();
  expect(markers()).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Place Front" }));
  const movedThrough = markers()[1]!;
  down(movedThrough, 270, 65);
  move(movedThrough, 290, 65);
  expect(markers()[1]).toBe(movedThrough);
  fireEvent.pointerUp(movedThrough, { button: 0, buttons: 0, pointerId: 65, clientX: 290, clientY: 110 });
  expect(callbacks.onCommitDrag).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ placeId: "other" }), { x: 45, y: 20 });
  expect(markers()).toHaveLength(0);
});

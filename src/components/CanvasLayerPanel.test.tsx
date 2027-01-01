import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasLayerRow } from "../model/canvasLayerPresentation";
import { CanvasLayerPanel } from "./CanvasLayerPanel";

const layers: CanvasLayerRow[] = [
  { id: 'canvas-layer-name:"default"', name: "default", label: "default", isDefault: true },
  { id: 'canvas-layer-name:"draft"', name: "draft", label: "draft", isDefault: false }
];

const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

type Rect = { left: number; top: number; width: number; height: number };
type PanelMeasurements = {
  viewport: Rect;
  panel: { width: number; height: number };
  ribbons: Map<number, Rect>;
};

const domRect = ({ left, top, width, height }: Rect): DOMRect => ({
  x: left,
  y: top,
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
  toJSON: () => ({})
});

class TestResizeObserver {
  static instances: TestResizeObserver[] = [];
  private readonly targets = new Set<Element>();

  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
  }

  static notify(target: Element) {
    for (const observer of TestResizeObserver.instances) {
      if (!observer.targets.has(target)) continue;
      observer.callback([{ target } as ResizeObserverEntry], observer as unknown as ResizeObserver);
    }
  }
}

const installMeasurements = (measurements: PanelMeasurements) => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    if (this.classList.contains("canvas-viewport")) return domRect(measurements.viewport);
    if (this.classList.contains("canvas-layer-panel")) {
      const left = measurements.viewport.left + (Number.parseFloat(this.style.left) || 0);
      const top = measurements.viewport.top + (Number.parseFloat(this.style.top) || 0);
      return domRect({ left, top, ...measurements.panel });
    }
    if (this.classList.contains("test-ribbon-container")) {
      const index = Number(this.dataset.ribbonIndex);
      return domRect(measurements.ribbons.get(index) ?? { left: 0, top: 0, width: 0, height: 0 });
    }
    return domRect({ left: 0, top: 0, width: 0, height: 0 });
  });
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
};

const renderPanel = ({
  measurements,
  ribbonIndices = [...measurements.ribbons.keys()],
  topInset = 0,
  onToggle = vi.fn(),
  onMouseToggleComplete
}: {
  measurements: PanelMeasurements;
  ribbonIndices?: number[];
  topInset?: number;
  onToggle?: (layerId: string) => void;
  onMouseToggleComplete?: (control: HTMLInputElement) => void;
}) => {
  installMeasurements(measurements);
  const view = render(
    <div className="canvas-viewport">
      <CanvasLayerPanel layers={layers} hiddenLayerIds={new Set()} onToggle={onToggle} onMouseToggleComplete={onMouseToggleComplete} topInset={topInset} />
      <div className="command-ribbon-layer">
        {ribbonIndices.map((index) => <div key={index} data-ribbon-index={index} className="test-ribbon-container">
          <div className="command-ribbon">
            <div className="command-ribbon-buttons"><button type="button">Ribbon action</button></div>
          </div>
        </div>)}
      </div>
    </div>
  );
  const panel = view.container.querySelector<HTMLElement>(".canvas-layer-panel");
  const viewport = view.container.querySelector<HTMLElement>(".canvas-viewport");
  const layer = view.container.querySelector<HTMLElement>(".command-ribbon-layer");
  if (!panel || !viewport || !layer) throw new Error("Expected Layers panel and Canvas ribbon viewport");
  return { ...view, panel, viewport, layer, onToggle };
};

const positionOf = (panel: HTMLElement) => ({
  left: Number.parseFloat(panel.style.left),
  top: Number.parseFloat(panel.style.top)
});

const expectClearance = (panel: HTMLElement, ribbon: HTMLElement, gap = 8) => {
  const panelLeft = positionOf(panel).left;
  const panelTop = positionOf(panel).top;
  const panelRight = panelLeft + 160;
  const panelBottom = panelTop + 120;
  const ribbonRect = ribbon.getBoundingClientRect();
  const viewportRect = ribbon.closest(".canvas-viewport")!.getBoundingClientRect();
  const ribbonLeft = ribbonRect.left - viewportRect.left;
  const ribbonTop = ribbonRect.top - viewportRect.top;
  const ribbonRight = ribbonRect.right - viewportRect.left;
  const ribbonBottom = ribbonRect.bottom - viewportRect.top;
  expect(
    panelRight <= ribbonLeft - gap ||
      panelLeft >= ribbonRight + gap ||
      panelBottom <= ribbonTop - gap ||
      panelTop >= ribbonBottom + gap
  ).toBe(true);
};

afterEach(() => {
  TestResizeObserver.instances = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Canvas layer panel", () => {
  it("reports completed primary mouse activation only, after exactly one native toggle", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map()
    };
    const effects: Array<string | HTMLInputElement> = [];
    const { panel } = renderPanel({ measurements,
      onToggle: id => effects.push(id),
      onMouseToggleComplete: control => effects.push(control)
    });
    const checkbox = screen.getByRole("checkbox", { name: "Show layer draft" }) as HTMLInputElement;
    const labelText = checkbox.closest("label")!.querySelector("span")!;
    const pointer = { pointerType: "mouse", pointerId: 31, isPrimary: true, button: 0, clientX: 12, clientY: 12 };
    const begin = (target: HTMLElement) => fireEvent.pointerDown(target, { ...pointer, buttons: 1 });
    const end = (target: HTMLElement) => fireEvent.pointerUp(target, { ...pointer, buttons: 0 });
    const click = (target: HTMLElement) => fireEvent.click(target, { detail: 1, button: 0 });
    const draft = layers[1]!.id;
    begin(checkbox);
    end(checkbox);
    click(checkbox);
    expect(effects).toEqual([draft, checkbox]);

    for (const abort of [
      () => fireEvent.pointerCancel(checkbox, pointer),
      () => fireEvent.pointerMove(checkbox, { ...pointer, clientX: 42, buttons: 1 }),
      () => fireEvent.wheel(checkbox, { deltaY: 20 }),
      () => fireEvent.pointerUp(panel, pointer)
    ]) {
      effects.length = 0;
      begin(checkbox);
      abort();
      end(checkbox);
      click(checkbox);
      expect(effects).toEqual([]);
      fireEvent.keyDown(checkbox, { key: " ", code: "Space" });
      fireEvent.click(checkbox, { detail: 0 });
      expect(effects).toEqual([draft]);
    }

    effects.length = 0;
    fireEvent.pointerDown(checkbox, { ...pointer, button: 2, buttons: 2 });
    fireEvent.pointerUp(checkbox, { ...pointer, button: 2 });
    fireEvent.contextMenu(checkbox, { button: 2 });
    expect(effects).toEqual([]);
    // An accessibility click is still a native toggle, without focus-transfer intent.
    fireEvent.click(labelText, { detail: 0 });
    expect(effects).toEqual([draft]);
  });


  it("places itself at the upper-right clear of the measured default ribbon stack", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 40, top: 60, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map([
        [0, { left: 48, top: 68, width: 140, height: 34 }],
        [1, { left: 48, top: 110, width: 140, height: 34 }],
        [2, { left: 48, top: 152, width: 140, height: 34 }]
      ])
    };
    const { panel, layer } = renderPanel({ measurements });

    expect(positionOf(panel)).toEqual({ left: 236, top: 4 });
    for (const ribbon of layer.querySelectorAll<HTMLElement>(".test-ribbon-container")) {
      expectClearance(panel, ribbon);
    }
  });

  it("chooses a collision-free alternative below a saved upper-right ribbon", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map([
        [0, { left: 8, top: 8, width: 140, height: 34 }],
        [1, { left: 8, top: 50, width: 140, height: 34 }],
        [2, { left: 8, top: 92, width: 140, height: 34 }],
        [3, { left: 250, top: 8, width: 140, height: 40 }]
      ])
    };
    const { panel, layer } = renderPanel({ measurements });

    expect(positionOf(panel)).toEqual({ left: 236, top: 56 });
    for (const ribbon of layer.querySelectorAll<HTMLElement>(".test-ribbon-container")) {
      expectClearance(panel, ribbon);
    }
  });

  it("recalculates after delayed ribbon rendering and measurement", async () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map()
    };
    const { panel, layer } = renderPanel({ measurements, ribbonIndices: [] });
    expect(positionOf(panel)).toEqual({ left: 236, top: 4 });

    measurements.ribbons.set(0, { left: 250, top: 8, width: 140, height: 40 });
    const delayedRibbon = document.createElement("div");
    delayedRibbon.className = "test-ribbon-container";
    delayedRibbon.dataset.ribbonIndex = "0";
    delayedRibbon.innerHTML = '<div class="command-ribbon"><div class="command-ribbon-buttons"><button>Ribbon action</button></div></div>';
    act(() => layer.append(delayedRibbon));

    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 236, top: 56 }));
    expectClearance(panel, delayedRibbon);
  });

  it("tracks ribbon movement and resizing before manual panel movement", async () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map([[0, { left: 8, top: 8, width: 140, height: 40 }]])
    };
    const { panel, layer } = renderPanel({ measurements });
    const ribbon = layer.querySelector<HTMLElement>(".test-ribbon-container")!;
    expect(positionOf(panel)).toEqual({ left: 236, top: 4 });

    measurements.ribbons.set(0, { left: 250, top: 8, width: 140, height: 40 });
    ribbon.style.left = "250px";
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 236, top: 56 }));
    expectClearance(panel, ribbon);

    measurements.ribbons.set(0, { left: 250, top: 8, width: 100, height: 150 });
    ribbon.style.width = "100px";
    act(() => TestResizeObserver.notify(ribbon));
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 198, top: 166 }));
    expectClearance(panel, ribbon);
  });

  it("keeps a dragged placement through ribbon changes and clamps it after viewport resizing", async () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map([[0, { left: 8, top: 8, width: 140, height: 40 }]])
    };
    const { panel, layer, viewport } = renderPanel({ measurements });
    const handle = screen.getByRole("button", { name: "Move Layers panel" });

    fireEvent.pointerDown(handle, { button: 0, isPrimary: true, clientX: 300, clientY: 20, pointerId: 5 });
    fireEvent.pointerMove(handle, { buttons: 1, clientX: 400, clientY: 260, pointerId: 5 });
    fireEvent.pointerUp(handle, { buttons: 0, clientX: 400, clientY: 260, pointerId: 5 });
    expect(positionOf(panel)).toEqual({ left: 236, top: 176 });

    const ribbon = layer.querySelector<HTMLElement>(".test-ribbon-container")!;
    measurements.ribbons.set(0, { left: 250, top: 8, width: 140, height: 40 });
    ribbon.style.left = "250px";
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 236, top: 176 }));

    measurements.viewport = { left: 0, top: 0, width: 220, height: 180 };
    act(() => fireEvent(window, new Event("resize")));
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 56, top: 56 }));
    expect(positionOf(panel).left + 160).toBeLessThanOrEqual(220 - 4);
    expect(positionOf(panel).top + 120).toBeLessThanOrEqual(180 - 4);
    expect(viewport).toBeInTheDocument();
  });

  it("uses an in-bounds minimum-overlap fallback when no placement can clear a ribbon", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 180, height: 160 },
      panel: { width: 140, height: 100 },
      ribbons: new Map([[0, { left: 120, top: 0, width: 60, height: 160 }]])
    };
    const { panel } = renderPanel({ measurements, topInset: 40 });

    expect(positionOf(panel)).toEqual({ left: 4, top: 44 });
    expect(positionOf(panel).left).toBeGreaterThanOrEqual(4);
    expect(positionOf(panel).left + 140).toBeLessThanOrEqual(180 - 4);
    expect(positionOf(panel).top).toBeGreaterThanOrEqual(44);
    expect(positionOf(panel).top + 100).toBeLessThanOrEqual(160 - 4);
  });

  it("keeps the Canvas mode chrome inset clear at initial placement", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map()
    };
    const { panel } = renderPanel({ measurements, ribbonIndices: [], topInset: 52 });

    expect(positionOf(panel)).toEqual({ left: 236, top: 56 });
  });

  it("repositions for the measured mode chrome after mount and releases the inset on finish", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 393, height: 300 },
      panel: { width: 105, height: 65 },
      ribbons: new Map()
    };
    installMeasurements(measurements);
    const viewAt = (topInset: number) => <div className="canvas-viewport">
      <CanvasLayerPanel layers={layers} hiddenLayerIds={new Set()} onToggle={vi.fn()} topInset={topInset} />
    </div>;
    const view = render(viewAt(0));
    const panel = view.container.querySelector<HTMLElement>(".canvas-layer-panel")!;
    expect(positionOf(panel)).toEqual({ left: 284, top: 4 });
    view.rerender(viewAt(92));
    expect(positionOf(panel)).toEqual({ left: 284, top: 96 });
    view.rerender(viewAt(0));
    expect(positionOf(panel)).toEqual({ left: 284, top: 4 });
  });

  it("temporarily clears the mode chrome for a manually placed panel and preserves the user's placement", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map()
    };
    installMeasurements(measurements);
    const viewAt = (topInset: number) => <div className="canvas-viewport">
      <CanvasLayerPanel layers={layers} hiddenLayerIds={new Set()} onToggle={vi.fn()} topInset={topInset} />
    </div>;
    const view = render(viewAt(0));
    const panel = view.container.querySelector<HTMLElement>(".canvas-layer-panel")!;
    const handle = screen.getByRole("button", { name: "Move Layers panel" });
    fireEvent.pointerDown(handle, { button: 0, isPrimary: true, clientX: 300, clientY: 20, pointerId: 5 });
    fireEvent.pointerMove(handle, { buttons: 1, clientX: 280, clientY: 36, pointerId: 5 });
    fireEvent.pointerUp(handle, { buttons: 0, clientX: 280, clientY: 36, pointerId: 5 });
    expect(positionOf(panel)).toEqual({ left: 216, top: 20 });
    view.rerender(viewAt(64));
    expect(positionOf(panel)).toEqual({ left: 216, top: 68 });
    view.rerender(viewAt(0));
    expect(positionOf(panel)).toEqual({ left: 216, top: 20 });
    view.rerender(viewAt(64));
    fireEvent.pointerDown(handle, { button: 0, isPrimary: true, clientX: 280, clientY: 90, pointerId: 6 });
    fireEvent.pointerMove(handle, { buttons: 1, clientX: 260, clientY: 30, pointerId: 6 });
    fireEvent.pointerUp(handle, { buttons: 0, clientX: 260, clientY: 30, pointerId: 6 });
    expect(positionOf(panel)).toEqual({ left: 196, top: 68 });
    view.rerender(viewAt(0));
    expect(positionOf(panel)).toEqual({ left: 196, top: 68 });
  });

  it("retains measured ribbon obstacles while Reference Pick temporarily hides them", async () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map([[0, { left: 250, top: 8, width: 140, height: 40 }]])
    };
    const { panel, layer, viewport } = renderPanel({ measurements });
    expect(positionOf(panel)).toEqual({ left: 236, top: 56 });

    const popupMarker = document.createElement("div");
    popupMarker.setAttribute("data-reference-pick-ui", "true");
    popupMarker.innerHTML = '<div class="canvas-overlap-candidate-menu"></div>';
    layer.style.visibility = "hidden";
    act(() => {
      viewport.append(popupMarker);
      fireEvent(window, new Event("resize"));
    });
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 236, top: 56 }));

    act(() => {
      popupMarker.remove();
      fireEvent(window, new Event("resize"));
    });
    await waitFor(() => expect(positionOf(panel)).toEqual({ left: 236, top: 4 }));
  });

  it("keeps checkbox keyboard behavior, drag structure, list scroll surface, and pointer isolation", () => {
    const onToggle = vi.fn();
    const parentPointerDown = vi.fn();
    const parentWheel = vi.fn();
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 400, height: 300 },
      panel: { width: 160, height: 120 },
      ribbons: new Map()
    };
    installMeasurements(measurements);
    const view = render(
      <div onPointerDown={parentPointerDown} onWheel={parentWheel}>
        <div className="canvas-viewport">
          <CanvasLayerPanel layers={layers} hiddenLayerIds={new Set()} onToggle={onToggle} />
        </div>
      </div>
    );
    const checkbox = screen.getByRole("checkbox", { name: "Show layer draft" }) as HTMLInputElement;
    const list = view.container.querySelector<HTMLElement>(".canvas-layer-list")!;
    const handle = screen.getByRole("button", { name: "Move Layers panel" });

    expect(screen.queryByText("Layers")).toBeNull();
    expect(screen.getByRole("group", { name: "Canvas layer visibility" })).toBeInTheDocument();
    expect(handle).toHaveClass("command-ribbon-handle", "canvas-layer-move-handle");
    expect(handle.querySelector(".command-ribbon-grip")).toHaveTextContent("⋮⋮");
    expect(handle).toHaveAttribute("title", "Drag to move Layers panel");
    expect(view.container).not.toHaveTextContent("⠿ Move");
    expect(list).toHaveAttribute("aria-label", "Layer visibility list");
    expect(list).toHaveClass("canvas-layer-list");
    expect(checkbox.type).toBe("checkbox");

    checkbox.focus();
    const tabEvent = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    checkbox.dispatchEvent(tabEvent);
    const spaceEvent = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    checkbox.dispatchEvent(spaceEvent);
    expect(tabEvent.defaultPrevented).toBe(false);
    expect(spaceEvent.defaultPrevented).toBe(false);

    fireEvent.pointerDown(checkbox, { button: 0, buttons: 1, pointerId: 2 });
    fireEvent.wheel(list, { deltaY: 50 });
    expect(parentPointerDown).not.toHaveBeenCalled();
    expect(parentWheel).not.toHaveBeenCalled();
    const listRule = stylesheet.match(/\.canvas-layer-list\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(listRule).toMatch(/max-height:\s*min\(30vh,\s*220px\)/);
    expect(listRule).toMatch(/overflow:\s*auto/);

    fireEvent.click(checkbox);
    expect(onToggle).toHaveBeenCalledWith(layers[1]!.id);
  });

  it("connects the ribbon-style grip pointer handlers to a bounded panel drag", () => {
    const measurements: PanelMeasurements = {
      viewport: { left: 0, top: 0, width: 200, height: 150 },
      panel: { width: 120, height: 80 },
      ribbons: new Map()
    };
    const { panel } = renderPanel({ measurements, ribbonIndices: [] });
    const handle = screen.getByRole("button", { name: "Move Layers panel" });

    fireEvent.pointerDown(handle, { button: 0, buttons: 1, isPrimary: true, clientX: 10, clientY: 10, pointerId: 5 });
    fireEvent.pointerMove(handle, { buttons: 1, clientX: 190, clientY: 140, pointerId: 5 });
    fireEvent.pointerUp(handle, { buttons: 0, clientX: 190, clientY: 140, pointerId: 5 });

    expect(positionOf(panel)).toEqual({ left: 76, top: 66 });
  });
});

it("#2310 exposes one keyboard-operated Layer group for a shared binding and keeps its children non-interactive", () => {
  const sourceGroup = { bindingId: "binding:flag", name: "ShowGuide", impact: "nonLayer" as const };
  const rows: CanvasLayerRow[] = [
    { id: "layer-guide", name: "Guide", label: "Guide", isDefault: false, sourceVisible: false,
      sourceTarget: { kind: "declaration", statementId: "guide" }, sourceGroup },
    { id: "layer-notch", name: "Notch", label: "Notch", isDefault: false, sourceVisible: false,
      sourceTarget: { kind: "declaration", statementId: "notch" }, sourceGroup },
    { id: "readonly", name: "ReadOnly", label: "ReadOnly", isDefault: false, sourceVisible: true,
      sourceTarget: { kind: "declaration", statementId: "read-only" }, sourceReadOnly: true }
  ];
  const onToggle = vi.fn(), onGroupToggle = vi.fn(), onGroupDefinition = vi.fn();
  render(<div className="canvas-viewport"><CanvasLayerPanel layers={rows} sourceEdits
    hiddenLayerIds={new Set(["layer-guide", "layer-notch"])} onToggle={onToggle}
    onGroupToggle={onGroupToggle} onGroupDefinition={onGroupDefinition}/></div>);
  const checkbox = screen.getByRole("checkbox", { name: "Show layer group ShowGuide" });
  expect(screen.queryByRole("checkbox", { name: "Show layer Guide" })).toBeNull();
  expect(screen.queryByText("Also affects non-Layer Source")).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer ReadOnly" }).disabled).toBe(true);
  fireEvent.keyDown(checkbox, { key: "F12" });
  expect(onGroupDefinition).toHaveBeenCalledExactlyOnceWith("binding:flag");
  fireEvent.click(checkbox);
  expect(onGroupToggle).toHaveBeenCalledExactlyOnceWith(rows.slice(0, 2));
  expect(onToggle).not.toHaveBeenCalled();
});

it("#2310 resets just a grouped public override and waits for the Source echo to regroup", () => {
  const binding = { bindingId: "binding:flag", name: "ShowGuide", impact: "nonLayer" as const };
  const root: CanvasLayerRow = { id: "root", name: "Root", label: "Root", isDefault: false, sourceVisible: false,
    sourceTarget: { kind: "declaration", statementId: "root" }, sourceGroup: binding };
  const caller: CanvasLayerRow = { id: "caller", name: "Guide", label: "A.Guide", isDefault: false, sourceVisible: false,
    sourceTarget: { kind: "public", reference: "A.Guide", layerStatementId: "guide", instancePath: ["A"] },
    sourceGroup: binding, hasPublicOverride: true };
  const onToggle = vi.fn(), onGroupToggle = vi.fn(), onResetToModuleDefault = vi.fn();
  const view = (rows: readonly CanvasLayerRow[], disabled = false) => <div className="canvas-viewport"><button>Outside Layer panel</button><CanvasLayerPanel
    layers={rows} sourceEdits sourceEditsDisabled={disabled} hiddenLayerIds={new Set(rows.filter(row => row.sourceVisible === false).map(row => row.id))}
    onToggle={onToggle} onGroupToggle={onGroupToggle} onResetToModuleDefault={onResetToModuleDefault} /></div>;
  const mounted = render(view([root, caller]));
  const details = screen.getByLabelText("Controlled Layers").closest("details")!;
  details.open = true;
  expect(screen.queryByRole("checkbox", { name: "Show layer A.Guide" })).toBeNull();
  const action = { name: "Use Module default for A.Guide" };
  const child = screen.getByText("A.Guide");
  expect(screen.queryByRole("button", action)).toBeNull();
  fireEvent.contextMenu(screen.getByText("Root"));
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.contextMenu(child);
  const item = screen.getByRole("menuitem", action);
  expect(document.activeElement).toBe(item);
  fireEvent.keyDown(item, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(child);
  expect(onResetToModuleDefault).not.toHaveBeenCalled();
  fireEvent.keyDown(child, { key: "F10", shiftKey: true });
  fireEvent.click(document.querySelector(".canvas-layer-context-shield")!);
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.keyDown(child, { key: "ContextMenu" });
  const stale = screen.getByRole("menuitem", action);
  mounted.rerender(view([root, caller], true));
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(stale);
  expect(onResetToModuleDefault).not.toHaveBeenCalled();
  fireEvent.contextMenu(child);
  expect(screen.queryByRole("menu")).toBeNull();
  mounted.rerender(view([root, caller]));
  fireEvent.keyDown(child, { key: "ContextMenu" });
  fireEvent.click(screen.getByRole("menuitem", action));
  expect(onResetToModuleDefault).toHaveBeenCalledExactlyOnceWith("caller");
  expect(onGroupToggle).not.toHaveBeenCalled();
  expect(onToggle).not.toHaveBeenCalled();
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Show layer A.Guide" })).toBeNull();

  mounted.rerender(view([root, { ...caller, sourceGroup: undefined, hasPublicOverride: undefined, sourceVisible: true }]));
  expect(screen.queryByRole("button", { name: "Use Module default for A.Guide" })).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer A.Guide" }).checked).toBe(true);
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer group ShowGuide" }).checked).toBe(false);
});

it("#2310 explains a known computed Layer value without admitting a write", () => {
  const onToggle = vi.fn();
  const computed: CanvasLayerRow = { id: "calc", name: "Guide", label: "Guide", isDefault: false, sourceVisible: true,
    sourceTarget: { kind: "declaration", statementId: "guide" }, sourceControl: { kind: "binding", bindingId: "computed" } };
  render(<div className="canvas-viewport"><CanvasLayerPanel layers={[computed]} sourceEdits
    hiddenLayerIds={new Set()} onToggle={onToggle}/></div>);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer Guide" });
  expect(checkbox.checked).toBe(true);
  expect(checkbox.disabled).toBe(true);
  expect(screen.queryByText("This Source value cannot be changed from Canvas.")).toBeNull();
  expect(checkbox).toHaveAttribute("aria-description", "This Source value cannot be changed from Canvas.");
  fireEvent.click(checkbox);
  expect(onToggle).not.toHaveBeenCalled();
});

it.each([false, true])("#2310 opens the known-impact explanation without toggling Layer visibility (ja=%s)", ja => {
  const previousLang = document.documentElement.lang;
  document.documentElement.lang = ja ? "ja" : "en";
  try {
    const binding = { bindingId: "binding:impact", name: "Show", impact: "nonLayer" as const };
    const unknown = { bindingId: "binding:unknown", name: "Other", impact: "unknown" as const };
    const rows: CanvasLayerRow[] = [
      { id: "known", name: "Guide", label: "Guide", isDefault: false, sourceVisible: true, sourceTarget: { kind: "declaration", statementId: "known" }, sourceGroup: binding },
      { id: "unknown", name: "Other", label: "Other", isDefault: false, sourceVisible: true, sourceTarget: { kind: "declaration", statementId: "unknown" }, sourceGroup: unknown }
    ];
    const onGroupDefinition = vi.fn(), onGroupToggle = vi.fn(), onToggle = vi.fn();
    const { container } = render(<div className="canvas-viewport"><CanvasLayerPanel layers={rows}
      hiddenLayerIds={new Set()} sourceEdits onGroupDefinition={onGroupDefinition}
      onGroupToggle={onGroupToggle} onToggle={onToggle}/></div>);
    const trigger = screen.getByRole("button", { name: ja ? "Show の影響" : "Impact of Show" });
    const explanation = ja ? "Show の変更は、Layer表示以外にも影響する可能性があります。"
      : "Changing Show may also affect geometry and output.";
    const unknownImpact = ja ? "他の用途への影響は未確認" : "Other Source effects unknown";
    expect(screen.queryByText(unknownImpact)).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Show layer group Other" })).toHaveAttribute("aria-description", unknownImpact);
    expect(screen.queryByText(explanation)).toBeNull();
    expect(screen.getAllByText("ⓘ")).toHaveLength(1);
    fireEvent.pointerEnter(trigger);
    const detail = screen.getByText(explanation);
    expect(container.querySelector(".canvas-layer-list")?.contains(detail)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: ja ? "定義へ移動" : "Go to Definition" }));
    expect(onGroupDefinition).toHaveBeenCalledExactlyOnceWith(binding.bindingId);
    expect(screen.queryByText(explanation)).toBeNull();
    expect(onGroupToggle).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
  } finally {
    document.documentElement.lang = previousLang;
  }
});


it("#2310 refuses impact navigation when the source becomes stale with the popover open", () => {
  const layer: CanvasLayerRow = {
    id: "guide", name: "Guide", label: "Guide", isDefault: false, sourceVisible: true,
    sourceGroup: { bindingId: "impact", name: "Show", impact: "nonLayer" },
    sourceTarget: { kind: "declaration", statementId: "guide" }
  };
  const onGroupDefinition = vi.fn();
  const onToggle = vi.fn();
  const panel = (stale: boolean) => <CanvasLayerPanel layers={[layer]} hiddenLayerIds={new Set()} sourceEdits
    sourceEditsDisabled={stale} onToggle={onToggle} onGroupDefinition={onGroupDefinition}/>;
  const { rerender } = render(panel(false));
  fireEvent.focus(screen.getByRole("button", { name: "Impact of Show" }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Go to Definition" }).disabled).toBe(false);
  rerender(panel(true));
  const action = screen.getByRole<HTMLButtonElement>("button", { name: "Go to Definition" });
  expect(action.disabled).toBe(true);
  fireEvent.click(action);
  fireEvent.keyDown(screen.getByRole("checkbox", { name: "Show layer group Show" }), { key: "F12" });
  expect(onGroupDefinition).not.toHaveBeenCalled();
  expect(onToggle).not.toHaveBeenCalled();
});

it("#2310 keeps the impact explanation but disables navigation when a group value is unresolved", () => {
  const layer: CanvasLayerRow = {
    id: "guide", name: "Guide", label: "Guide", isDefault: false, sourceVisible: null,
    sourceGroup: { bindingId: "impact", name: "Show", impact: "nonLayer" },
    sourceTarget: { kind: "declaration", statementId: "guide" }
  };
  const onGroupDefinition = vi.fn(), onGroupToggle = vi.fn();
  render(<CanvasLayerPanel layers={[layer]} hiddenLayerIds={new Set()} sourceEdits
    onToggle={vi.fn()} onGroupToggle={onGroupToggle} onGroupDefinition={onGroupDefinition}/>);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer group Show" });
  expect(checkbox.disabled).toBe(true);
  fireEvent.focus(screen.getByRole("button", { name: "Impact of Show" }));
  expect(screen.getByText("Changing Show may also affect geometry and output.")).toBeTruthy();
  const link = screen.getByRole<HTMLButtonElement>("button", { name: "Go to Definition" });
  expect(link.disabled).toBe(true);
  fireEvent.keyDown(checkbox, { key: "F12" });
  fireEvent.click(link);
  expect(onGroupDefinition).not.toHaveBeenCalled();
  expect(onGroupToggle).not.toHaveBeenCalled();
});




it("#2636 navigates named and private detail rows without changing visibility or triggering reset", () => {
  const privateRow: CanvasLayerRow = {
    id: "private", name: "Seam", label: "B::Inner / Under / Seam", isDefault: false, sourceVisible: false,
    definition: { documentId: "file:///piece.nui", statementId: "private-seam", nameRange: { from: 12, to: 16 } }
  };
  const group = { name: "Seam", rows: [privateRow], state: "off" as const, editableName: true };
  const setting = { name: "OverrideOnly", rows: [], state: "on" as const, editableName: true, setting: true };
  const onLayerDefinition = vi.fn(), onToggle = vi.fn(), onNamedToggle = vi.fn(), onNamedReset = vi.fn();
  const view = (withNamedReset: boolean, canNavigate = true) =>
    <CanvasLayerPanel layers={[layers[0]!, privateRow]} namedGroups={[{ ...group, ...(withNamedReset ? { setting: false } : {}) }, setting]}
      sourceEdits hiddenLayerIds={new Set(["private"])} onToggle={onToggle}
      onNamedToggle={onNamedToggle} onNamedReset={onNamedReset} onLayerDefinition={canNavigate ? onLayerDefinition : undefined} />;
  const mounted = render(view(false));
  const action = { name: "Go to Layer Definition" };
  fireEvent.contextMenu(screen.getByText("default"));
  expect(screen.queryByRole("menuitem", action)).toBeNull();
  fireEvent.contextMenu(screen.getByText("OverrideOnly"));
  expect(screen.queryByRole("menuitem", action)).toBeNull();
  fireEvent.keyDown(screen.getByRole("menuitem"), { key: "Escape" });
  fireEvent.contextMenu(screen.getByText("Seam", { selector: ".canvas-layer-name" }));
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  fireEvent.click(screen.getByRole("menuitem", action));
  expect(onLayerDefinition).toHaveBeenCalledExactlyOnceWith(group);
  fireEvent.click(screen.getByRole("button", { name: "Individual layers for Seam" }));
  fireEvent.keyDown(screen.getByText(privateRow.label), { key: "F10", shiftKey: true });
  fireEvent.click(screen.getByRole("menuitem", action));
  expect(onLayerDefinition).toHaveBeenLastCalledWith(privateRow);
  mounted.rerender(view(true));
  fireEvent.contextMenu(screen.getByText("Seam", { selector: ".canvas-layer-name" }));
  const navigation = screen.getByRole("menuitem", action);
  const reset = screen.getByRole("menuitem", { name: "Restore individual settings for Seam" });
  fireEvent.keyDown(navigation, { key: "ArrowDown" });
  expect(document.activeElement).toBe(reset);
  fireEvent.keyDown(reset, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.contextMenu(screen.getByText("Seam", { selector: ".canvas-layer-name" }));
  const stale = screen.getByRole("menuitem", action);
  mounted.rerender(view(false, false));
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(stale);
  expect(onLayerDefinition).toHaveBeenCalledTimes(2);
  expect(onToggle).not.toHaveBeenCalled();
  expect(onNamedToggle).not.toHaveBeenCalled();
  expect(onNamedReset).not.toHaveBeenCalled();
});

it("enables explicit view-only targets, groups and reset without granting Source editing", () => {
  const first: CanvasLayerRow = { id:"first", name:"Seam", label:"left.Seam", isDefault:false,
    sourceVisible:true, effectiveSourceVisible:true, viewVisible:false, hasViewOverride:true,
    sourceReadOnly:true, viewOnlyTarget:true,assignmentSites:["entry.ts:20"] };
  const second: CanvasLayerRow = { ...first, id:"second", label:"right.Seam", viewVisible:true, hasViewOverride:undefined };
  const privateUnknown: CanvasLayerRow = { ...second, id:"private", label:"private.Seam", viewOnlyTarget:undefined };
  const group = { name:"Seam", rows:[first,second,privateUnknown], state:"mixed" as const, editableName:true };
  const onToggle=vi.fn(),onNamedToggle=vi.fn(),onNamedReset=vi.fn(),onResetToModuleDefault=vi.fn(),onLayerAssignment=vi.fn();
  const props={ layers:[first,second,privateUnknown], namedGroups:[group], hiddenLayerIds:new Set(["first"]),
    onToggle,onNamedToggle,onNamedReset,onResetToModuleDefault,onLayerAssignment,sourceEdits:true };
  const mounted=render(<CanvasLayerPanel {...props} viewOnly />);
  const named=screen.getByRole<HTMLInputElement>("checkbox",{name:"Show all layers named Seam"});
  expect(named.indeterminate).toBe(true);
  fireEvent.click(named);expect(onNamedToggle).toHaveBeenCalledWith("Seam");
  fireEvent.click(screen.getByRole("button",{name:"Individual layers for Seam"}));
  const row=screen.getByRole("checkbox",{name:"Show layer left.Seam"});
  expect(row).toBeEnabled();expect(row).not.toBeChecked();
  expect(screen.getByRole("checkbox",{name:"Show layer private.Seam"})).toBeDisabled();
  fireEvent.click(row);expect(onToggle).toHaveBeenCalledWith("first");
  fireEvent.contextMenu(screen.getByText("left.Seam",{selector:".canvas-layer-name"}));
  expect(screen.getByRole("menuitem",{name:"Go to Layer Assignment"})).toHaveFocus();
  fireEvent.click(screen.getByRole("menuitem",{name:"Go to Layer Assignment"}));
  expect(onLayerAssignment).toHaveBeenCalledWith(first);
  fireEvent.contextMenu(screen.getByText("left.Seam",{selector:".canvas-layer-name"}));
  fireEvent.click(screen.getByRole("menuitem",{name:"Restore Source visibility for left.Seam"}));
  expect(onResetToModuleDefault).toHaveBeenCalledWith("first");
  fireEvent.contextMenu(screen.getByText("Seam",{selector:".canvas-layer-name"}));
  fireEvent.click(screen.getByRole("menuitem",{name:"Restore Source visibility for Seam"}));
  expect(onNamedReset).toHaveBeenCalledWith("Seam");
  mounted.rerender(<CanvasLayerPanel {...props} />);
  expect(screen.getByRole("checkbox",{name:"Show layer left.Seam"})).toBeDisabled();
});

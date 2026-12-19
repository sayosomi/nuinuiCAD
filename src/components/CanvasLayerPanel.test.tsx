import { execFileSync } from "node:child_process";
import { accessSync, constants, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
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

  it("retires focus for trusted native mouse activation of a checkbox and its label, not repeated Space", async () => {
    const executablePath = [
      process.env.CHROME_BIN?.trim(),
      "/usr/bin/google-chrome",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      chromium.executablePath()
    ].find(path => {
      if (!path) return false;
      try { accessSync(path, constants.X_OK); return true; } catch { return false; }
    });
    if (!executablePath) throw new Error("Chromium is required for the native layer activation regression");
    // Build outside jsdom so browser React and the production component see real browser events.
    const bundle = execFileSync(process.execPath, [
      "-e",
      "const contents = require('node:fs').readFileSync(0, 'utf8'); " +
      "const result = require('esbuild').buildSync({ stdin: { contents, loader: 'tsx', resolveDir: process.cwd() }, " +
      "bundle: true, jsx: 'automatic', write: false }); process.stdout.write(result.outputFiles[0].text);"
    ], {
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      input: `
        import { useState } from "react";
        import { createRoot } from "react-dom/client";
        import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
        let toggles = 0;
        let focusTransfers = 0;
        const root = document.getElementById("root");
        root.dataset.toggles = "0";
        root.dataset.focusTransfers = "0";
        function Panel() {
          const [hidden, setHidden] = useState(false);
          return <div id="viewport" className="canvas-viewport" tabIndex={0}>
            <CanvasLayerPanel layers={[{id:"draft",name:"draft",label:"draft",isDefault:false}]}
              hiddenLayerIds={new Set(hidden ? ["draft"] : [])}
              onToggle={() => { root.dataset.toggles = String(++toggles); setHidden(value => !value); }}
              onMouseToggleComplete={control => {
                if (document.activeElement === control) {
                  root.dataset.focusTransfers = String(++focusTransfers);
                  document.getElementById("viewport").focus({preventScroll:true});
                }
              }} />
          </div>;
        }
        createRoot(root).render(<Panel />);
      `
    });
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(`
        <style>
          #viewport { position:relative; width:500px; height:250px; }
          .canvas-layer-panel { position:absolute; }
          .canvas-layer-row span { display:inline-block; padding:4px; }
        </style>
        <div id="root"></div><input id="outside" aria-label="Outside">
      `);
      await page.addScriptTag({ content: bundle });
      const checkbox = page.getByRole("checkbox", { name: "Show layer draft" });
      const viewport = page.locator("#viewport");
      const root = page.locator("#root");
      await viewport.focus();
      await page.locator("label span").click();
      const label = [await viewport.evaluate(el => document.activeElement === el), await checkbox.isChecked(),
        await root.getAttribute("data-toggles"), await root.getAttribute("data-focus-transfers")];
      await checkbox.click();
      const direct = [await viewport.evaluate(el => document.activeElement === el), await checkbox.isChecked(),
        await root.getAttribute("data-toggles"), await root.getAttribute("data-focus-transfers")];
      await viewport.focus();
      await page.keyboard.press("Tab"); // move handle
      await page.keyboard.press("Tab"); // ordinary checkbox
      for (const [expectedChecked, expectedCount] of [[false, "3"], [true, "4"]] as const) {
        expect(await checkbox.evaluate(el => document.activeElement === el)).toBe(true);
        await page.keyboard.press("Space");
        expect(await checkbox.evaluate(el => document.activeElement === el)).toBe(true);
        expect(await checkbox.isChecked()).toBe(expectedChecked);
        expect(await root.getAttribute("data-toggles")).toBe(expectedCount);
      }
      expect({ label, direct }).toEqual({
        label: [true, false, "1", "1"],
        direct: [true, true, "2", "2"]
      });
      expect(await root.getAttribute("data-focus-transfers")).toBe("2");

      // A completed mouse activation must still work after a keyboard toggle.
      await page.locator("label span").click();
      expect(await viewport.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await checkbox.isChecked()).toBe(false);
      expect(await root.getAttribute("data-toggles")).toBe("5");
      expect(await root.getAttribute("data-focus-transfers")).toBe("3");

      // A drag that releases within the same label still must not toggle.
      const labelText = page.locator("label span");
      const bounds = await labelText.boundingBox();
      if (!bounds) throw new Error("Missing layer label bounds");
      const x = bounds.x + bounds.width / 2 - 4;
      const y = bounds.y + bounds.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 8, y);
      await page.mouse.up();
      expect(await checkbox.isChecked()).toBe(false);
      expect(await root.getAttribute("data-toggles")).toBe("5");
      expect(await root.getAttribute("data-focus-transfers")).toBe("3");

      // Another surface can claim focus before native label default activation.
      await page.evaluate(() => {
        document.addEventListener("mouseup", () => document.getElementById("outside")?.focus(),
          { capture: true, once: true });
      });
      await labelText.click();
      const outside = page.locator("#outside");
      expect(await outside.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await checkbox.isChecked()).toBe(false);
      expect(await root.getAttribute("data-toggles")).toBe("5");
      expect(await root.getAttribute("data-focus-transfers")).toBe("3");

      // Focus can also leave after the panel captured the originating label
      // click, but before Chromium performs its native forwarding.
      await checkbox.focus();
      await page.evaluate(() => {
        document.addEventListener("click", event => {
          if (event.target instanceof Element && event.target.matches("label span")) {
            document.getElementById("outside")?.focus();
          }
        }, { once: true });
      });
      await labelText.click();
      expect(await outside.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await checkbox.isChecked()).toBe(false);
      expect(await root.getAttribute("data-toggles")).toBe("5");
      expect(await root.getAttribute("data-focus-transfers")).toBe("3");

      // A cancelled label click must not authorize a subsequent Space or a
      // non-pointer checkbox activation, even while the same control remains.
      await checkbox.focus();
      await page.keyboard.press("Space");
      expect(await checkbox.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await checkbox.isChecked()).toBe(true);
      expect(await root.getAttribute("data-toggles")).toBe("6");
      await checkbox.evaluate(el => (el as HTMLInputElement).click());
      expect(await checkbox.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await checkbox.isChecked()).toBe(false);
      expect(await root.getAttribute("data-toggles")).toBe("7");
      expect(await root.getAttribute("data-focus-transfers")).toBe("3");
    } finally {
      await browser.close();
    }
  }, 20_000);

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

it("#2310 keeps the real impact popover clickable beyond a narrow scrolling list", async () => {
  const executablePath = [
    process.env.CHROME_BIN?.trim(),
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromium.executablePath()
  ].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium is required for the native impact popover regression");
  const bundle = execFileSync(process.execPath, [
    "-e",
    "const stdin = require('node:fs').readFileSync(0, 'utf8'); " +
    "const result = require('esbuild').buildSync({ stdin: { contents: stdin, loader: 'tsx', resolveDir: process.cwd() }, " +
    "bundle: true, jsx: 'automatic', write: false }); process.stdout.write(result.outputFiles[0].text);"
  ], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    input: `
      import { createRoot } from "react-dom/client";
      import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
      const root = document.getElementById("root");
      const group = {name: "ShowGuide", bindingId: "impact:known", impact: "nonLayer"};
      const layer = {id: "guide", name: "Guide", label: "Guide", isDefault: false, sourceVisible: true,
        sourceGroup: group, sourceTarget: {kind: "declaration", statementId: "guide"}};
      let toggles = 0;
      let calls = 0;
      const countToggle = () => root.dataset.toggles = String(++toggles);
      createRoot(root).render(<div className="canvas-viewport">
        <CanvasLayerPanel layers={[layer]} sourceEdits hiddenLayerIds={new Set()}
          onGroupDefinition={id => {root.dataset.binding = id; root.dataset.calls = String(++calls);}}
          onGroupToggle={countToggle} onToggle={countToggle} />
      </div>);
    `
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 300, height: 240 } });
    await page.setContent(`<style>${stylesheet}
      .canvas-viewport { position: relative; width: 290px; height: 220px; }
      .canvas-layer-panel { width: 146px; }
      .canvas-layer-list { max-height: 40px; }
    </style><div id="root" data-calls="0" data-toggles="0"></div><input aria-label="Outside">`);
    await page.addScriptTag({ content: bundle });
    const root = page.locator("#root");
    const trigger = page.getByRole("button", { name: "Impact of ShowGuide" });
    const popover = page.getByRole("group", { name: "Impact of ShowGuide" });
    const definition = page.getByRole("button", { name: "Go to Definition" });
    const checkbox = page.getByRole("checkbox", { name: "Show layer group ShowGuide" });
    const list = page.locator(".canvas-layer-list");
    const initialPanelWidth = (await page.locator(".canvas-layer-panel").boundingBox())!.width;
    await trigger.hover();
    expect(await popover.isVisible()).toBe(true);
    expect((await page.locator(".canvas-layer-panel").boundingBox())!.width).toBe(initialPanelWidth);
    const clip = (await list.boundingBox())!;
    const actionBox = (await definition.boundingBox())!;
    expect(actionBox.y + actionBox.height / 2).toBeGreaterThan(clip.y + clip.height);
    const actionCenter = { x: actionBox.x + actionBox.width / 2, y: actionBox.y + actionBox.height / 2 };
    expect(await definition.evaluate((button, { x, y }) => button.contains(document.elementFromPoint(x, y)), actionCenter)).toBe(true);
    await page.mouse.move(actionCenter.x, actionCenter.y);
    // Stay beyond the leave delay: an uncancelled trigger timer would remove the card.
    await page.evaluate(() => new Promise(resolve => window.setTimeout(resolve, 180)));
    expect(await definition.isVisible()).toBe(true);
    expect(await definition.evaluate((button, { x, y }) => button.contains(document.elementFromPoint(x, y)), actionCenter)).toBe(true);
    await page.getByRole("textbox", { name: "Outside" }).hover();
    await popover.waitFor({ state: "hidden", timeout: 1_000 });
    expect(await root.getAttribute("data-calls")).toBe("0");
    expect(await root.getAttribute("data-toggles")).toBe("0");
    await trigger.hover();
    await definition.click();
    expect(await root.getAttribute("data-calls")).toBe("1");
    expect(await root.getAttribute("data-binding")).toBe("impact:known");
    await trigger.focus();
    await page.keyboard.press("Tab");
    expect(await definition.evaluate(button => document.activeElement === button)).toBe(true);
    await page.keyboard.press("Escape");
    expect(await popover.isVisible()).toBe(false);
    expect(await trigger.evaluate(button => document.activeElement === button)).toBe(true);
    await page.getByRole("textbox", { name: "Outside" }).focus();
    await trigger.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    expect(await root.getAttribute("data-calls")).toBe("2");
    expect(await root.getAttribute("data-toggles")).toBe("0");
    expect(await checkbox.isChecked()).toBe(true);
  } finally {
    await browser.close();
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

it("#2310 keeps compact Layers and ribbon positions stable in Chromium with contextual public reset", async () => {
  const executablePath = [
    process.env.CHROME_BIN?.trim(), "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", chromium.executablePath()
  ].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium is required for the compact Layers regression");
  const bundle = execFileSync(process.execPath, [
    "-e", "const stdin = require('node:fs').readFileSync(0, 'utf8'); " +
    "const result = require('esbuild').buildSync({ stdin: { contents: stdin, loader: 'tsx', resolveDir: process.cwd() }, " +
    "bundle: true, jsx: 'automatic', write: false }); process.stdout.write(result.outputFiles[0].text);"
  ], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    input: `
      import { createRoot } from "react-dom/client";
      import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
      const root = document.getElementById("root");
      const group = {name: "ShowExtraordinarilyLongGroupNameForLayerVisibility", bindingId: "grouped", impact: "nonLayer"};
      const publicRow = (id, label, override) => ({ id, name: label, label, isDefault: false, sourceVisible: true,
        sourceTarget: { kind: "public", reference: label, layerStatementId: "layer:" + id, instancePath: [id] },
        ...(override && {hasPublicOverride: true}) });
      const grouped = "A.ExtremelyLongQualifiedLayerNameThatCannotFitInThePanel";
      const rows = [
        publicRow("ordinary-public", "B.OrdinaryExtremelyLongQualifiedLayerName", true),
        { id: "local", name: "Guide", label: "Guide", isDefault: false, sourceVisible: true,
          sourceGroup: group, sourceTarget: { kind: "declaration", statementId: "local" } },
        { ...publicRow("group-public", grouped, true), sourceGroup: group },
        ...Array.from({length: 8}, (_, i) => ({ ...publicRow("peer"+i, "Peer.Layer"+i, false), sourceGroup: group })),
        publicRow("fit", "C.FitAtWide", false)
      ];
      const toggle = () => root.dataset.toggles = String(Number(root.dataset.toggles) + 1);
      createRoot(root).render(<div className="canvas-viewport"><div className="command-ribbon-layer">
        <div style={{position:"absolute", top:8, left:8}}><div data-ribbon-id="tools" className="command-ribbon">
          <button>Ribbon action</button></div></div>
      </div><CanvasLayerPanel layers={rows} sourceEdits hiddenLayerIds={new Set()} onToggle={toggle}
        onGroupToggle={toggle} onGroupDefinition={id => root.dataset.definitions += id + ","}
        onResetToModuleDefault={id => root.dataset.resets += id + ","} /></div>);
    `
  });
  const chromiumBrowser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const ja of [false, true]) {
      const page = await chromiumBrowser.newPage({ viewport: { width: 280, height: 280 } });
      await page.setContent(`<!doctype html><html lang="${ja ? "ja" : "en"}"><style>${stylesheet}
        body { margin: 0; } .canvas-viewport { position: relative; width: 100vw; height: 100vh; }
        #outside { position: fixed; left: 1px; bottom: 1px; }
      </style><div id="root" data-toggles="0" data-resets="" data-definitions=""></div><button id="outside">Outside</button></html>`);
      await page.addScriptTag({ content: bundle });
      const panel = page.locator(".canvas-layer-panel");
      const ribbon = page.locator("[data-ribbon-id=tools]");
      const disclosure = page.locator(".canvas-layer-binding-group summary");
      const list = panel.locator(".canvas-layer-list");
      const child = panel.getByText("A.ExtremelyLongQualifiedLayerNameThatCannotFitInThePanel");
      const menu = page.getByRole("menu");
      const root = page.locator("#root");
      const ordinary = page.getByRole("checkbox", { name: "Show layer B.OrdinaryExtremelyLongQualifiedLayerName" });
      const groupControl = page.getByRole("checkbox", { name: /^Show layer group ShowExtraordinarilyLong/ });
      const fullName = page.locator(".canvas-layer-name-popover");
      const panelBefore = (await panel.boundingBox())!;
      const ribbonBefore = await ribbon.boundingBox();
      expect(await panel.getByRole("button", {name: /Use Module default|Moduleの既定に戻す/}).count()).toBe(0);
      await disclosure.click();
      const expanded = (await panel.boundingBox())!;
      expect(expanded.width).toBe(panelBefore.width);
      expect(expanded.x).toBe(panelBefore.x);
      expect(await ribbon.boundingBox()).toEqual(ribbonBefore);
      expect(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth)).toBe(true);
      expect(await child.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
      // A complete click on an actionable underlying checkbox only dismisses.
      for (const control of [groupControl, ordinary]) {
        await child.click({ button: "right" });
        const controlBox = (await control.boundingBox())!;
        await page.mouse.click(controlBox.x + controlBox.width / 2, controlBox.y + controlBox.height / 2);
        expect(await menu.count()).toBe(0);
        expect(await root.getAttribute("data-toggles")).toBe("0");
        expect(await root.getAttribute("data-resets")).toBe("");
      }
      const outside = page.getByRole("button", {name: "Outside"});
      const showFullName = (name: string) => fullName.filter({hasText: name}).waitFor({state: "visible", timeout: 1_000});
      await outside.focus();
      await child.focus();
      await showFullName((await child.textContent())!);
      await outside.focus();
      await child.hover();
      await showFullName((await child.textContent())!);
      expect((await panel.boundingBox())!.width).toBe(panelBefore.width);
      await groupControl.focus();
      await showFullName("ShowExtraordinarilyLongGroupNameForLayerVisibility");
      await ordinary.focus();
      await showFullName("B.OrdinaryExtremelyLongQualifiedLayerName");
      const outsideGrip = (await panel.getByRole("button", {name: "Move Layers panel"}).boundingBox())!;
      const beforeDismissalDrag = await panel.boundingBox();
      await child.click({button: "right"});
      await page.mouse.move(outsideGrip.x + 8, outsideGrip.y + 8);
      await page.mouse.down();
      await page.mouse.move(outsideGrip.x + 28, outsideGrip.y + 30, {steps: 4});
      await page.mouse.up();
      expect(await menu.count()).toBe(0);
      expect(await panel.boundingBox()).toEqual(beforeDismissalDrag);
      expect(await root.getAttribute("data-resets")).toBe("");
      expect(await root.getAttribute("data-toggles")).toBe("0");
      await panel.getByText("Guide", { exact: true }).click({ button: "right" });
      expect(await menu.count()).toBe(0);
      await child.click({ button: "right" });
      const action = menu.getByRole("menuitem", { name: ja ? /Moduleの既定に戻す/ : /Use Module default/ });
      expect(await action.evaluate(el => document.activeElement === el)).toBe(true);
      const box = (await menu.boundingBox())!;
      expect(box.x >= 0 && box.x + box.width <= 280 && box.y >= 0 && box.y + box.height <= 280).toBe(true);
      expect((await panel.boundingBox())!.width).toBe(panelBefore.width);
      await page.keyboard.press("Escape");
      expect(await child.evaluate(el => document.activeElement === el)).toBe(true);
      expect(await root.getAttribute("data-resets")).toBe("");
      await page.keyboard.press("Shift+F10");
      await page.keyboard.press("Enter");
      expect(await root.getAttribute("data-resets")).toBe("group-public,");
      await disclosure.click();
      expect((await panel.boundingBox())!.width).toBe(panelBefore.width);
      await ordinary.focus();
      await page.keyboard.press("Shift+F10");
      await action.click();
      expect(await root.getAttribute("data-resets")).toBe("group-public,ordinary-public,");
      expect(await root.getAttribute("data-toggles")).toBe("0");
      expect(await ribbon.boundingBox()).toEqual(ribbonBefore);
      const grip = (await panel.getByRole("button", {name: "Move Layers panel"}).boundingBox())!;
      const beforeDrag = (await panel.boundingBox())!;
      await page.mouse.move(grip.x + grip.width / 2, grip.y + 8);
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2 + (beforeDrag.x > 30 ? -24 : 24), grip.y + 32, {steps: 5});
      await page.mouse.up();
      const dragged = (await panel.boundingBox())!;
      expect(dragged.x).not.toBe(beforeDrag.x);
      await disclosure.click();
      const draggedExpanded = (await panel.boundingBox())!;
      expect([draggedExpanded.x, draggedExpanded.width]).toEqual([dragged.x, dragged.width]);
      expect(await ribbon.boundingBox()).toEqual(ribbonBefore);
      await disclosure.click();
      await page.setViewportSize({ width: 170, height: 280 });
      await page.waitForFunction(() => {
        const rect = document.querySelector(".canvas-layer-panel")?.getBoundingClientRect();
        return rect && rect.left >= 0 && rect.right <= innerWidth;
      });
      const resized = (await panel.boundingBox())!;
      expect(resized.width).toBeLessThan(dragged.width);
      expect(resized.x >= 0 && resized.x + resized.width <= 170).toBe(true);
      const resizedRibbon = await ribbon.boundingBox();
      await disclosure.click();
      const resizedExpanded = (await panel.boundingBox())!;
      expect([resizedExpanded.x, resizedExpanded.width]).toEqual([resized.x, resized.width]);
      expect(await ribbon.boundingBox()).toEqual(resizedRibbon);
      await groupControl.click();
      expect(await root.getAttribute("data-toggles")).toBe("1");

      // An already-hovered actionable body portal must be behind the
      // keyboard-open reset menu's outside shield.
      await page.setViewportSize({width: 280, height: 280});
      await ordinary.focus();
      const impactTrigger = panel.locator(".canvas-layer-impact-trigger");
      const definition = page.locator(".canvas-layer-impact-popover button");
      await impactTrigger.hover();
      await definition.hover();
      const defBox = (await definition.boundingBox())!;
      await page.keyboard.press("Shift+F10");
      await menu.waitFor();
      const defPoint = { x: defBox.x + defBox.width / 2, y: defBox.y + defBox.height / 2 };
      expect(await page.evaluate(({x, y}) =>
        document.elementFromPoint(x, y)?.classList.contains("canvas-layer-context-shield"), defPoint)).toBe(true);
      await page.mouse.click(defPoint.x, defPoint.y);
      expect(await menu.count()).toBe(0);
      expect(await root.getAttribute("data-definitions")).toBe("");
      expect(await root.getAttribute("data-resets")).toBe("group-public,ordinary-public,");
      expect(await root.getAttribute("data-toggles")).toBe("1");
      await impactTrigger.hover();
      await definition.click();
      expect(await root.getAttribute("data-definitions")).toBe("grouped,");

      // Keep the same focused name while its available width changes twice.
      const fit = page.getByRole("checkbox", {name: "Show layer C.FitAtWide"});
      await fit.scrollIntoViewIfNeeded();
      await fit.focus();
      await page.mouse.move(2, 275);
      const fitLabel = panel.getByText("C.FitAtWide", {exact: true});
      expect(await fitLabel.evaluate(node => node.scrollWidth === node.clientWidth)).toBe(true);
      expect(await fullName.isVisible()).toBe(false);
      for (let repeat = 0; repeat < 2; repeat += 1) {
        await page.setViewportSize({width: 105, height: 280});
        await showFullName("C.FitAtWide");
        expect(await fit.evaluate(node => document.activeElement === node)).toBe(true);
        await page.setViewportSize({width: 280, height: 280});
        await fullName.waitFor({state: "hidden"});
        expect(await fit.evaluate(node => document.activeElement === node)).toBe(true);
      }
      await page.close();
    }
  } finally {
    await chromiumBrowser.close();
  }
}, 15_000);

it("#2403 keeps name disclosure, reset and whole-panel collapse separate from Source writes in Chromium", async () => {
  const executablePath = [process.env.CHROME_BIN?.trim(), "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", chromium.executablePath()].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium is required for the named Layers interaction regression");
  const bundle = execFileSync(process.execPath, [
    "-e", "const stdin = require('node:fs').readFileSync(0, 'utf8'); " +
    "const result = require('esbuild').buildSync({ stdin: { contents: stdin, loader: 'tsx', resolveDir: process.cwd() }, " +
    "bundle: true, jsx: 'automatic', write: false }); process.stdout.write(result.outputFiles[0].text);"
  ], {
    encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
    input: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
      const root = document.getElementById("root");
      function Surface() {
        const [setting, setSetting] = useState(undefined);
        const rows = [
          { id:"front", name:"Seam", label:"Front / Seam", isDefault:false, sourceVisible:true, effectiveSourceVisible:setting ?? true,
            sourceTarget:{kind:"declaration",statementId:"front"}, sourceGroup:{bindingId:"show",name:"Show",impact:"nonLayer"} },
          { id:"under", name:"Seam", label:"Back::Inner / Seam", isDefault:false, sourceVisible:false, effectiveSourceVisible:setting ?? false },
          { id:"unknown", name:"Seam", label:"Unknown / Seam", isDefault:false, sourceVisible:null, effectiveSourceVisible:setting ?? null },
          ...Array.from({length:8}, (_, i) => ({id:"peer"+i, name:"Seam", label:"Peer "+i, isDefault:false,
            sourceVisible:false, effectiveSourceVisible:setting ?? false}))
        ];
        const namedGroups = [{ name:"Seam", editableName:true, state:setting === undefined ? "mixed" : setting ? "on" : "off", setting, rows }];
        return <><div className="canvas-viewport">
          <div className="command-ribbon-layer"><div style={{position:"absolute",top:8,left:8}}><div data-ribbon-id="tools" className="command-ribbon">
            <button>Ribbon action</button></div></div></div>
          <CanvasLayerPanel layers={rows} namedGroups={namedGroups} sourceEdits hiddenLayerIds={new Set()}
            onToggle={id => root.dataset.ops += "individual:" + id + " "}
            onNamedToggle={name => root.dataset.ops += "toggle:" + name + " "}
            onNamedReset={name => root.dataset.ops += "reset:" + name + " "}
            onGroupDefinition={id => root.dataset.definitions = id}/>
        </div><button id="echo" onClick={() => setSetting(false)}>Authoritative response</button></>;
      }
      createRoot(root).render(<Surface />);
    `
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const ja of [false, true]) {
      const page = await browser.newPage({ viewport: { width: ja ? 245 : 520, height: 420 } });
      try {
        await page.setContent(`<!doctype html><html lang="${ja ? "ja" : "en"}"><style>${stylesheet}
          :root { --vscode-font-size: 14px; }
          body { margin: 0; } .canvas-viewport { position: relative; width: 100vw; height: 100vh; }
          #echo { position: fixed; right: 1px; bottom: 1px; }
        </style><div id="root" data-ops=""></div></html>`);
        await page.addScriptTag({ content: bundle });
        const panel = page.locator(".canvas-layer-panel");
        const control = page.getByRole("checkbox", { name: ja ? "Seamのレイヤーをまとめて表示" : "Show all layers named Seam" });
        const individual = panel.getByRole("checkbox", { name: ja ? "Front / Seamを表示（個別）" : "Show layer Front / Seam", includeHidden: true });
        const hidden = panel.getByRole("checkbox", { name: ja ? "Back::Inner / Seamを表示（個別）" : "Show layer Back::Inner / Seam", includeHidden: true });
        const unknown = panel.getByRole("checkbox", { name: ja ? "Unknown / Seamを表示（個別）" : "Show layer Unknown / Seam", includeHidden: true });
        const list = panel.locator(".canvas-layer-list");
        const details = panel.getByRole("button", { name: ja ? "Seamの個別レイヤー" : "Individual layers for Seam" });
        const disclosure = panel.getByRole("button", { name: ja ? "レイヤーパネル" : "Layers panel", exact: true });
        const ribbon = page.locator("[data-ribbon-id=tools]");
        const operations = () => page.locator("#root").getAttribute("data-ops");
        await control.waitFor({ state: "visible" });
        expect(await control.count()).toBe(1);
        expect(await control.getAttribute("aria-checked")).toBe("mixed");
        expect(await control.evaluate(input => (input as HTMLInputElement).indeterminate)).toBe(true);
        expect(await individual.isVisible()).toBe(false);
        const layout = await panel.boundingBox();
        const ribbonBounds = await ribbon.boundingBox();
        await details.focus();
        await page.keyboard.press("Tab");
        expect(await individual.evaluate(input => document.activeElement === input)).toBe(false);
        await details.focus();
        await page.keyboard.press("Enter");
        expect(await details.getAttribute("aria-expanded")).toBe("true");
        expect(await individual.isVisible()).toBe(true);
        const openLayout = (await panel.boundingBox())!;
        const nestedRow = panel.locator("label").filter({ hasText: "Back::Inner / Seam" });
        const reasonText = ja ? "この文書からはこのLayerを変更できません。" : "This Layer cannot be changed from this document.";
        const gateText = ja ? "実効: 非表示" : "Effective: hidden";
        expect(await panel.getByText(reasonText, { exact: false }).count()).toBe(0);
        expect(await panel.getByText(gateText, { exact: false }).count()).toBe(0);
        expect(await panel.locator(".canvas-layer-name").evaluateAll(names =>
          [...new Set(names.map(name => window.getComputedStyle(name).fontSize))]
        )).toEqual(["14px"]);
        expect(await disclosure.evaluate(el => window.getComputedStyle(el).fontSize)).toBe("14px");
        await nestedRow.focus();
        const info = page.getByRole("tooltip");
        await info.waitFor({ state: "visible" });
        expect(await info.textContent()).toContain(reasonText);
        expect(await info.textContent()).toContain(gateText);
        expect(await info.evaluate(el => el.parentElement === document.body)).toBe(true);
        await nestedRow.press("Escape");
        expect(await info.count()).toBe(0);
        await nestedRow.hover();
        await info.waitFor({ state: "visible" });
        expect(await info.textContent()).toContain(reasonText);

        expect(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth)).toBe(true);
        // Real wheel input scrolls the named details, not the surrounding viewport.
        await list.hover();
        await page.mouse.wheel(0, 120);
        await page.waitForFunction(() => (document.querySelector(".canvas-layer-list")?.scrollTop ?? 0) > 0);
        await list.evaluate(el => { el.scrollTop = 0; });
        const impact = panel.getByRole("button", { name: ja ? "Show の影響" : "Impact of Show" });
        await impact.hover();
        const definition = page.getByRole("button", { name: ja ? "定義へ移動" : "Go to Definition" });
        await definition.click();
        expect(await page.locator("#root").getAttribute("data-definitions")).toBe("show");
        await disclosure.focus();
        await page.keyboard.press("Space");
        expect(await disclosure.getAttribute("aria-expanded")).toBe("false");
        expect(await disclosure.evaluate(el => window.getComputedStyle(el).fontSize)).toBe("14px");
        expect(await individual.isVisible()).toBe(false);
        expect((await panel.boundingBox())!.width).toBeLessThan(layout!.width);
        await disclosure.press("Enter");
        expect(await individual.isVisible()).toBe(true);
        expect((await panel.boundingBox())?.width).toBe(openLayout.width);
        expect(await ribbon.boundingBox()).toEqual(ribbonBounds);
        expect(await operations()).toBe("");
        const grip = (await panel.getByRole("button", { name: "Move Layers panel" }).boundingBox())!;
        const beforeDrag = (await panel.boundingBox())!;
        await page.mouse.move(grip.x + grip.width / 2, grip.y + 8);
        await page.mouse.down();
        await page.mouse.move(grip.x + grip.width / 2 + (beforeDrag.x > 30 ? -22 : 22), grip.y + 27, { steps: 5 });
        await page.mouse.up();
        expect((await panel.boundingBox())?.x).not.toBe(beforeDrag.x);
        expect(await ribbon.boundingBox()).toEqual(ribbonBounds);
        await control.press("Space");
        expect(await operations()).toBe("toggle:Seam ");
        expect(await control.evaluate(input => (input as HTMLInputElement).indeterminate)).toBe(true);
        await page.getByRole("button", { name: "Authoritative response" }).click();
        expect(await control.getAttribute("aria-checked")).toBe("false");
        expect(await individual.isChecked()).toBe(true);
        expect(await individual.isDisabled()).toBe(true);
        expect(await hidden.isChecked()).toBe(false);
        expect(await hidden.evaluate(input => (input as HTMLInputElement).indeterminate)).toBe(false);
        expect(await unknown.isDisabled()).toBe(true);
        expect(await unknown.evaluate(input => (input as HTMLInputElement).indeterminate)).toBe(true);
        expect(await unknown.getAttribute("aria-description")).toContain(ja ? "個別設定: 不明" : "Individual setting: unknown");
        expect(await unknown.getAttribute("aria-description")).toContain(ja ? "実効: 非表示" : "Effective: hidden");
        await control.press("Shift+F10");
        const reset = page.getByRole("menuitem", { name: ja ? "Seamを個別設定に戻す" : "Restore individual settings for Seam" });
        await reset.press("Enter");
        expect(await operations()).toBe("toggle:Seam reset:Seam ");
        expect(await control.evaluate(input => document.activeElement === input)).toBe(true);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}, 25_000);

it("fits visible named Layer text without changing collapsed or narrow Canvas affordances", async () => {
  const executablePath = [process.env.CHROME_BIN?.trim(), "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", chromium.executablePath()].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium is required for the intrinsic named Layers regression");
  const name = "placed_layer_auxiliary_construction_and_seam_allowances";
  const detail = "Demo::Outer::PatternPanel / placed_layer_auxiliary_construction_and_seam_allowance_outline";
  const bundle = execFileSync(process.execPath, [
    "-e",
    "const stdin = require('node:fs').readFileSync(0, 'utf8'); " +
    "const result = require('esbuild').buildSync({ stdin: { contents: stdin, loader: 'tsx', resolveDir: process.cwd() }, " +
    "bundle: true, jsx: 'automatic', write: false }); process.stdout.write(result.outputFiles[0].text);"
  ], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    input: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
      const root = document.getElementById("root");
      function Surface() {
        const [renamed, rename] = useState(false);
        const name = ${JSON.stringify(name)};
        const rows = [{id:"row", name, label: renamed ? "Short child" : ${JSON.stringify(detail)},
          isDefault:false, sourceVisible:true, effectiveSourceVisible:true,
          sourceTarget:{kind:"declaration",statementId:"row"},
          definition:{documentId:"file:///piece.nui",statementId:"row",nameRange:{from:12,to:16}}}];
        const groups = [{name,editableName:true,state:"on",rows}];
        return <><div className="canvas-viewport"><CanvasLayerPanel layers={rows} namedGroups={groups}
          sourceEdits hiddenLayerIds={new Set()} onNamedToggle={() => root.dataset.toggle="true"}
          onToggle={() => root.dataset.child="true"}
          onLayerDefinition={target => root.dataset.definition = "rows" in target ? "group" : target.id} />
        </div><button onClick={() => rename(!renamed)}>Receive changed label</button></>;
      }
      createRoot(root).render(<Surface />);
    `
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1040, height: 450 } });
    await page.setContent(`<!doctype html><html lang="en"><style>${stylesheet}
      :root { --vscode-font-size:14px; } body { margin:0; }
      .canvas-viewport { position:relative; width:900px; height:400px; }
    </style><div id="root"></div></html>`);
    await page.addScriptTag({ content: bundle });
    const canvas = page.locator(".canvas-viewport");
    const panel = page.getByRole("group", { name: "Canvas layer visibility" });
    const panelToggle = page.getByRole("button", {name:"Layers panel",exact:true});
    const rowToggle = page.getByRole("checkbox", {name:`Show all layers named ${name}`});
    const childToggle = page.getByRole("checkbox", {name:`Show layer ${detail}`});
    await rowToggle.waitFor();
    const groupDisclosure = page.getByRole("button", {name:`Individual layers for ${name}`});
    const groupLabel = panel.getByText(name,{exact:true});
    const detailLabel = panel.getByText(detail,{exact:true});
    const layout = async (locator: import("playwright").Locator) => locator.evaluate(node => {
      const text = document.createRange();
      text.selectNodeContents(node);
      return { width: node.clientWidth, ink: node.scrollWidth,
        lines: new Set([...text.getClientRects()].map(rect => Math.round(rect.top))).size };
    });
    const root = page.locator("#root");
    const menu = page.getByRole("menu");
    const jump = page.getByRole("menuitem", { name: "Go to Layer Definition" });
    const openDefinitionMenu = async (label: import("playwright").Locator) => {
      await label.click({ button: "right" });
      await jump.waitFor();
      expect(await jump.evaluate(node => node.ownerDocument.activeElement === node)).toBe(true);
      const box = (await menu.boundingBox())!, anchor = (await label.boundingBox())!, viewport = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(4);
      expect(box.y).toBeGreaterThanOrEqual(4);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 4);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 4);
      expect(box.x).toBeLessThan(anchor.x + anchor.width);
      expect(box.y).toBeGreaterThan(anchor.y);
    };
    const closedGroup = {panel:(await panel.boundingBox())!.width, ...await layout(groupLabel)};
    await openDefinitionMenu(groupLabel);
    await jump.press("Escape");
    await menu.waitFor({ state: "hidden" });
    expect(await rowToggle.evaluate(node => node.ownerDocument.activeElement === node)).toBe(true);
    expect(await root.getAttribute("data-definition")).toBeNull();
    await openDefinitionMenu(groupLabel);
    await jump.click();
    await menu.waitFor({ state: "hidden" });
    expect(await root.getAttribute("data-definition")).toBe("group");
    await groupDisclosure.click();
    await childToggle.waitFor();
    const openedGroup = {panel:(await panel.boundingBox())!.width,...await layout(detailLabel)};
    await panelToggle.click();
    await rowToggle.waitFor({state:"hidden"});
    const collapsed = (await panel.boundingBox())!.width;
    await panelToggle.click();
    await childToggle.waitFor();
    await canvas.evaluate(node => { (node as HTMLElement).style.width = "220px"; });
    await page.waitForFunction(() => {
      const bounds = document.querySelector(".canvas-viewport")?.getBoundingClientRect();
      const panel = document.querySelector(".canvas-layer-panel")?.getBoundingClientRect();
      return !!bounds && !!panel && panel.right <= bounds.right && panel.left >= bounds.left;
    });
    const narrow = {panel:(await panel.boundingBox())!.width,...await layout(detailLabel)};
    const panelRect = (await panel.boundingBox())!, canvasRect = (await canvas.boundingBox())!;
    expect(closedGroup.ink).toBeLessThanOrEqual(closedGroup.width);
    expect(closedGroup.lines).toBe(1);
    expect(openedGroup.panel).toBeGreaterThan(closedGroup.panel);
    expect(openedGroup.ink).toBeLessThanOrEqual(openedGroup.width);
    expect(openedGroup.lines).toBe(1);
    expect(collapsed).toBeLessThanOrEqual(100);
    expect(collapsed).toBeLessThan(closedGroup.panel);
    expect(narrow.ink).toBeLessThanOrEqual(narrow.width);
    expect(narrow.lines).toBeGreaterThan(1);
    expect(panelRect.x).toBeGreaterThanOrEqual(canvasRect.x);
    expect(panelRect.x + panelRect.width).toBeLessThanOrEqual(canvasRect.x + canvasRect.width);
    await page.setViewportSize({ width: 260, height: 450 });
    await openDefinitionMenu(detailLabel);
    await jump.click();
    await menu.waitFor({ state: "hidden" });
    expect(await root.getAttribute("data-definition")).toBe("row");
    await page.setViewportSize({ width: 1040, height: 450 });
    expect(await root.getAttribute("data-toggle")).toBeNull();
    expect(await root.getAttribute("data-child")).toBeNull();
    await childToggle.click();
    expect(await root.getAttribute("data-child")).toBe("true");
    await rowToggle.click();
    expect(await root.getAttribute("data-toggle")).toBe("true");
    await groupDisclosure.click();
    await childToggle.waitFor({ state: "hidden" });
    await groupDisclosure.click();
    await childToggle.waitFor();
    await panelToggle.click();
    await rowToggle.waitFor({ state: "hidden" });
    await panelToggle.click();
    await childToggle.waitFor();
    await canvas.evaluate(node => { (node as HTMLElement).style.width = "900px"; });
    await page.waitForFunction((expectedWidth) =>
      document.querySelector(".canvas-layer-panel")?.getBoundingClientRect().width === expectedWidth, openedGroup.panel);
    expect((await layout(detailLabel)).lines).toBe(1);
    const rename = page.getByRole("button", { name: "Receive changed label" });
    await rename.click();
    await panel.getByText("Short child", { exact: true }).waitFor();
    expect((await panel.boundingBox())!.width).toBeLessThan(openedGroup.panel);
    await rename.click();
    await detailLabel.waitFor();
    expect((await panel.boundingBox())!.width).toBe(openedGroup.panel);
    await panelToggle.click();
    await rowToggle.waitFor({state:"hidden"});
  } finally {
    await browser.close();
  }
}, 15_000);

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

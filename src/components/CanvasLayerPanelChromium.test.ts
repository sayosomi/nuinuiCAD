// @vitest-environment node

import { accessSync, constants, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { createBrowserFixtureLifecycle } from "../test/browserFixtureLifecycle";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
const setupTimeout = 30_000;
const browserFixtures = createBrowserFixtureLifecycle();

// Browser preparation and teardown are suite-owned, not part of the timed
// gesture callback. A timed-out callback must not leave a live context that
// can keep processing actions during the following case.
beforeAll(async () => {
  const executablePath = [
    process.env.CHROME_BIN?.trim(),
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromium.executablePath()
  ].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium is required for the native Canvas Layer regressions");
  await browserFixtures.launch(() => chromium.launch({ executablePath, headless: true, timeout: setupTimeout }));
}, setupTimeout + 5_000);

afterEach(browserFixtures.retireCase, setupTimeout);
afterAll(browserFixtures.closeBrowser, setupTimeout);

type Variant = {
  name: string;
  ja: boolean;
  options: BrowserContextOptions;
  html: string;
};

const nativeCase = (
  name: string,
  fixture: string,
  variants: readonly Variant[],
  verify: (page: Page, ja: boolean) => Promise<void>,
  timeout: number
) => {
  // Source-current build shared across that case's independent language variants.
  let bundle: Promise<string> | undefined;
  for (const variant of variants) describe(name + variant.name, () => {
    let page: Page;
    beforeEach(async () => {
      const scope = browserFixtures.beginCase();
      bundle ??= build({
        stdin: { contents: fixture, loader: "tsx", resolveDir: process.cwd() },
        bundle: true, jsx: "automatic", write: false
      }).then(result => {
        const output = result.outputFiles[0];
        if (!output) throw new Error("esbuild did not produce a Canvas Layer fixture");
        return output.text;
      });
      const code = await bundle;
      page = await scope.newPage(variant.options);
      page.setDefaultTimeout(setupTimeout);
      await page.setContent(variant.html);
      await page.addScriptTag({ content: code });
      await page.locator(".canvas-layer-panel").waitFor({ state: "visible" });
      // The rendered panel must have real layout before the gesture clock starts.
      await page.waitForFunction(() => {
        const panel = document.querySelector(".canvas-layer-panel");
        const bounds = panel?.getBoundingClientRect();
        return Boolean(bounds && bounds.width > 0 && bounds.height > 0);
      });
      page.setDefaultTimeout(Math.min(4_000, timeout - 1_000));
    }, setupTimeout);
    it("actual browser behavior", async () => {
      await verify(page, variant.ja);
    }, timeout);
  });
};

const single = (options: BrowserContextOptions, html: string): Variant[] =>
  [{ name: "", ja: false, options, html }];
const languages = (variant: (ja: boolean) => Omit<Variant, "name" | "ja">): Variant[] =>
  [false, true].map(ja => ({ name: ja ? " [ja]" : " [en]", ja, ...variant(ja) }));

nativeCase("retires focus for trusted native mouse activation of a checkbox and its label, not repeated Space", `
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
      `,
  single({}, `
        <style>
          #viewport { position:relative; width:500px; height:250px; }
          .canvas-layer-panel { position:absolute; }
          .canvas-layer-row span { display:inline-block; padding:4px; }
        </style>
        <div id="root"></div><input id="outside" aria-label="Outside">
      `), async (page) => {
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
  }, 20_000);

nativeCase("#2310 keeps the real impact popover clickable beyond a narrow scrolling list", `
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
    `,
  single({ viewport: { width: 300, height: 240 } }, `<style>${stylesheet}
      .canvas-viewport { position: relative; width: 290px; height: 220px; }
      .canvas-layer-panel { width: 146px; }
      .canvas-layer-list { max-height: 40px; }
    </style><div id="root" data-calls="0" data-toggles="0"></div><input aria-label="Outside">`), async (page) => {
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
  // This scenario verifies behavior, not total wall-clock latency. Like the
  // other multi-gesture cases, each action is bounded separately.
  }, 15_000);

nativeCase("#2310 keeps compact Layers and ribbon positions stable in Chromium with contextual public reset", `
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
    `,
  languages(ja => ({options: { viewport: { width: 280, height: 280 } }, html: `<!doctype html><html lang="${ja ? "ja" : "en"}"><style>${stylesheet}
        body { margin: 0; } .canvas-viewport { position: relative; width: 100vw; height: 100vh; }
        #outside { position: fixed; left: 1px; bottom: 1px; }
      </style><div id="root" data-toggles="0" data-resets="" data-definitions=""></div><button id="outside">Outside</button></html>`})), async (page, ja) => {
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
  }, 15_000);

nativeCase("#2403 keeps name disclosure, reset and whole-panel collapse separate from Source writes in Chromium", `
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
    `,
  languages(ja => ({options: { viewport: { width: ja ? 245 : 520, height: 420 } }, html: `<!doctype html><html lang="${ja ? "ja" : "en"}"><style>${stylesheet}
          :root { --vscode-font-size: 14px; }
          body { margin: 0; } .canvas-viewport { position: relative; width: 100vw; height: 100vh; }
          #echo { position: fixed; right: 1px; bottom: 1px; }
        </style><div id="root" data-ops=""></div></html>`})), async (page, ja) => {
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
    const moveHandle = panel.getByRole("button", { name: "Move Layers panel" });
    // The prior expanded layout must be the actual actionable panel, not a
    // sample taken before its ResizeObserver-driven placement has settled.
    await moveHandle.click({ trial: true });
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
    // Reopening restores the same expanded layout within this fixed viewport.
    // Readiness must precede the gesture; the observer's relocation is not a
    // successful drag. In particular, do not sample grip and panel positions
    // separately across that relocation.
    await page.waitForFunction(expected => {
      const rect = document.querySelector(".canvas-layer-panel")?.getBoundingClientRect();
      return rect && rect.x === expected.x && rect.y === expected.y &&
        rect.width === expected.width && rect.height === expected.height;
    }, openLayout);
    const dragProof = await moveHandle.evaluateHandle(handle => {
      const observed = {
        down: null as { x: number; y: number; panelX: number; hit: boolean } | null,
        captured: false
      };
      document.addEventListener("pointerdown", event => {
        const rect = handle.closest(".canvas-layer-panel")?.getBoundingClientRect();
        if (rect) observed.down = {
          x: event.clientX, y: event.clientY, panelX: rect.x,
          hit: event.target instanceof Node && handle.contains(event.target)
        };
      }, { capture: true, once: true });
      handle.addEventListener("gotpointercapture", () => { observed.captured = true; }, { once: true });
      return observed;
    });
    // Locator hover supplies real mouse movement at an actionable current
    // button; its absolute coordinates must not come from the old layout.
    const center = await moveHandle.evaluate(handle => handle.getBoundingClientRect().width / 2);
    await moveHandle.hover({ position: { x: center, y: 8 } });
    await page.mouse.down();
    const down = await dragProof.evaluate(observed => observed.down);
    expect(down?.hit).toBe(true);
    if (!down) throw new Error("Layers drag did not start on the actual move handle");
    expect(down.panelX).toBe(openLayout.x);
    await page.mouse.move(down.x + (down.panelX > 30 ? -22 : 22), down.y + 19, { steps: 5 });
    await page.mouse.up();
    expect(await dragProof.evaluate(observed => observed.captured)).toBe(true);
    expect((await panel.boundingBox())?.x).not.toBe(down.panelX);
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
  }, 25_000);

const name = "placed_layer_auxiliary_construction_and_seam_allowances";
const detail = "Demo::Outer::PatternPanel / placed_layer_auxiliary_construction_and_seam_allowance_outline";
nativeCase("fits visible named Layer text without changing collapsed or narrow Canvas affordances", `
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
    `,
  single({ viewport: { width: 1040, height: 450 } }, `<!doctype html><html lang="en"><style>${stylesheet}
      :root { --vscode-font-size:14px; } body { margin:0; }
      .canvas-viewport { position:relative; width:900px; height:400px; }
    </style><div id="root"></div></html>`), async (page) => {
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
  }, 15_000);

nativeCase("TypeScript view-only Layer individual, group, assignment and reset preserve native focus", `
  import { useState } from "react";
  import { createRoot } from "react-dom/client";
  import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
  import { resolveCanvasLayerRows,changeCanvasLayerViewOverrides } from "./src/model/canvasLayerPresentation";
  const root=document.getElementById("root");
  const log=value=>root.dataset.choices=(root.dataset.choices??"")+value+" ";
  function Surface(){
    const [overrides,setOverrides]=useState(new Map());
    const rows=["left","right"].map(id=>({id,name:"cut",label:id+".cut",isDefault:false,
      sourceVisible:true,effectiveSourceVisible:true,sourceReadOnly:true,viewOnlyTarget:true,
      definition:{documentId:"piece.ts",statementId:"piece.ts:1",nameRange:{from:1,to:4}},assignmentSites:["piece.ts:20"]}));
    const view=resolveCanvasLayerRows(rows,new Map(),overrides,()=>true);
    const group=view.namedGroups[0];
    const change=(which,visible)=>setOverrides(current=>changeCanvasLayerViewOverrides(current,which,visible));
    return <div id="viewport" tabIndex={0} className="canvas-viewport"><CanvasLayerPanel
      {...view} sourceEdits viewOnly
      onToggle={id=>{const row=view.layers.find(r=>r.id===id);change([row],!row.viewVisible);}}
      onNamedToggle={()=>change(group.rows,group.state!=="on")}
      onResetToModuleDefault={id=>change(view.layers.filter(r=>r.id===id))}
      onNamedReset={()=>change(group.rows)}
      onLayerAssignment={target=>log("assignment:"+("rows" in target?target.name:target.id))}
      onLayerDefinition={target=>log("definition:"+("rows" in target?target.name:target.id))}
      onMouseToggleComplete={()=>document.getElementById("viewport").focus()}
    /></div>;
  }
  createRoot(root).render(<Surface/>);
`,
  single({viewport:{width:960,height:540}}, `<!doctype html><html lang="en"><style>${stylesheet}
    body{margin:0} .canvas-viewport{width:900px;height:480px;position:relative}
  </style><div id="root"></div></html>`),async page=>{
    const panel=page.getByRole("group",{name:"Canvas layer visibility"});
    const group=panel.getByRole("checkbox",{name:"Show all layers named cut"});
    await panel.getByRole("button",{name:"Individual layers for cut"}).click();
    const left=panel.getByRole("checkbox",{name:"Show layer left.cut"});
    const right=panel.getByRole("checkbox",{name:"Show layer right.cut"});
    await left.click();
    expect(await left.isChecked()).toBe(false);
    expect(await right.isChecked()).toBe(true);
    expect(await group.evaluate(input=>(input as HTMLInputElement).indeterminate)).toBe(true);
    expect(await page.locator("#viewport").evaluate(el=>document.activeElement===el)).toBe(true);
    await group.press("Space");
    expect(await left.isChecked()).toBe(true);
    expect(await right.isChecked()).toBe(true);
    expect(await group.evaluate(el=>document.activeElement===el)).toBe(true);
    await group.press("Space");
    expect(await left.isChecked()).toBe(false);
    expect(await right.isChecked()).toBe(false);
    await left.press("Shift+F10");
    const assignment=page.getByRole("menuitem",{name:"Go to Layer Assignment"});
    await assignment.waitFor();
    const definition=page.getByRole("menuitem",{name:"Go to Layer Definition"});
    expect(await definition.evaluate(el=>document.activeElement===el)).toBe(true);
    await definition.press("ArrowDown");
    expect(await assignment.evaluate(el=>document.activeElement===el)).toBe(true);
    await assignment.press("Enter");
    expect(await page.locator("#root").getAttribute("data-choices")).toBe("assignment:left ");
    await left.press("Shift+F10");
    await page.getByRole("menuitem",{name:"Restore Source visibility for left.cut"}).press("Enter");
    expect(await left.isChecked()).toBe(true);
    expect(await right.isChecked()).toBe(false);
    expect(await left.evaluate(el=>document.activeElement===el)).toBe(true);
    await group.press("Shift+F10");
    await page.getByRole("menuitem",{name:"Restore Source visibility for cut"}).press("Enter");
    expect(await left.isChecked()).toBe(true);
    expect(await right.isChecked()).toBe(true);
  },25_000);

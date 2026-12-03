// @vitest-environment node

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repositoryRoot = resolve(process.cwd());
const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browserFixture = `
import React, { createRef } from "react";
import { createRoot } from "react-dom/client";
import { DrawingCanvas } from "./src/components/DrawingCanvas";
import { emptyEvaluationResult } from "./src/geometry/evaluationEngine";
import { LEGACY_CANVAS_THEME } from "./src/components/canvasTheme";
import { VSCodeReferencePickOverlay } from "./src/vscode/VSCodeReferencePickOverlay";

const h = React.createElement;
const numericLineElement = {
  id: "Base",
  name: "Base",
  type: "line",
  activity: "visible",
  startPoint: { mode: "coordinate", x: -100, y: 0 },
  endPoint: { mode: "coordinate", x: 100, y: 0 }
};
const numericLineGeometry = {
  kind: "line",
  elementId: "Base",
  name: "Base",
  startPointId: null,
  endPointId: null,
  start: { kind: "point", elementId: "Base:start", name: "start", x: -100, y: 0 },
  end: { kind: "point", elementId: "Base:end", name: "end", x: 100, y: 0 },
  length: 200,
  startAngleDeg: 0,
  endAngleDeg: 180,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 180
};
const elements = [numericLineElement];
const evaluation = {
  ...emptyEvaluationResult(elements),
  computedGeometry: new Map([["Base", numericLineGeometry]]),
  evaluatedElementIds: new Set(["Base"]),
  effectiveVisibleElementIds: new Set(["Base"]),
  effectiveEnabledElementIds: new Set(["Base"])
};
const viewport = { panX: 0, panY: 0, zoom: 1 };
const pointCandidate = (index) => {
  const base = "Front::VeryLongPatternSeamCandidate" + String(index).padStart(2, "0");
  return {
    elementId: "candidate-" + index,
    actualGeometryInterface: "point",
    options: [{
      kind: "point",
      label: base,
      anchor: { mode: "reference", pointId: "candidate-" + index },
      point: { kind: "point", elementId: "candidate-" + index, name: base, x: 0, y: 0 },
      reference: { base }
    }]
  };
};
const candidates = Array.from({ length: 24 }, (_, index) => pointCandidate(index));
const sessionFor = (requestId, target, routeCandidates, role = "geometry") => ({
  request: { requestId, documentUri: "file:///issue1899.nui", documentVersion: 1 },
  target,
  candidates: routeCandidates,
  draft: {
    expectedGeometryInterface: target?.expectedGeometryInterface ?? "point",
    role,
    multiplicity: "single",
    hover: null,
    draftReferences: [],
    numericProperty: role === "numericPropertyBase" ? {
      target: { kind: "propertySelectionRequired" },
      stage: "geometrySelection",
      selectedGeometry: null,
      properties: [],
      draft: null
    } : null,
    status: "active"
  }
});
const numericCandidate = {
  elementId: "Base",
  actualGeometryInterface: "line",
  options: [{
    kind: "numericProperty",
    label: "Front::NumericLine",
    reference: { base: "Base" },
    subgeometry: { kind: "body" },
    properties: ["length", "startAngleDeg"],
    point: { kind: "point", elementId: "Base", name: "Base", x: 0, y: 0 }
  }]
};
const transformationCandidate = {
  elementId: "Base",
  actualGeometryInterface: "line",
  geometry: numericLineGeometry,
  options: [
    ...Array.from({ length: 24 }, (_, index) => ({
      kind: "geometry",
      label: "Front::Seam[" + index + "]",
      reference: { base: "Front::Seam", occurrenceIndex: index }
    })),
    { kind: "geometry", label: "Front::Seam", reference: { base: "Front::Seam" } }
  ]
};
const sessions = {
  browse: sessionFor(1899, null, candidates),
  targetBound: sessionFor(1900, {
    expectedGeometryInterface: "point",
    role: "geometry",
    multiplicity: "single"
  }, candidates),
  targetBoundDisclosure: sessionFor(1902, {
    syntax: "transformationTarget",
    expectedGeometryInterface: "line",
    role: "geometry",
    multiplicity: "single"
  }, [transformationCandidate]),
  numericProperty: sessionFor(1901, {
    expectedGeometryInterface: "path",
    role: "numericPropertyBase",
    multiplicity: "single",
    numericProperty: { kind: "propertySelectionRequired" }
  }, [numericCandidate], "numericPropertyBase")
};
const canvasFocusRef = createRef();
const root = createRoot(document.getElementById("canvas-root"));
let chromeHeight = 56;
let activeScenario = "browse";
const selected = [];
const selectedProperties = [];
const canceled = [];
const noop = () => {};
const hostAdapter = {
  elements,
  canonicalElements: elements,
  evaluationLimitIndex: undefined,
  compiledDocumentRevision: 0,
  canvasTheme: LEGACY_CANVAS_THEME,
  visibilityProfiles: [],
  activeVisibilityProfileId: null,
  moduleSemanticContext: {},
  selectedElementId: null,
  selectedElementIds: [],
  canvasViewport: viewport,
  showCanvasPointNames: false,
  showCanvasGeometryNames: false,
  showCanvasPoints: true,
  activePointPickTarget: null,
  activeNumericReferencePickTarget: null,
  activeLinePickTarget: null,
  activePickModeSession: null,
  commandLineSession: null,
  flushSourceEditorOnCanvasPointerDown: () => "clean",
  setCommandErrorMessage: noop,
  focusSourceEditor: noop,
  getCurrentCanonicalDocument: () => ({ elements, sourceRevision: 1, compiledDocumentRevision: 0, sourceText: "", docText: "" }),
  panCanvasViewport: noop,
  zoomCanvasViewportAt: noop,
  selectElement: noop,
  getCanvasSelectionSnapshot: () => ({ selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null }),
  previewCanvasSelection: noop,
  finalizeCanvasSelectionSession: noop,
  commitCanvasRectangleSelection: noop,
  clearCanvasSelection: noop,
  movePointElementByDelta: noop,
  moveBezierHandleByDelta: noop,
  applyPickedNumericReference: noop,
  applyNumericExpressionReference: noop,
  applyPickedLine: noop,
  applyPickedPoint: noop,
  toggleCanvasPointNames: noop,
  toggleCanvasGeometryNames: noop,
  toggleCanvasPoints: noop,
  resolveImageSourceUrl: (path) => path,
  renderCanvasModeChrome: () => chromeHeight > 0 ? h("div", {
    "data-issue1899-chrome-content": "true",
    style: { height: String(Math.max(0, chromeHeight - 12)) + "px", width: "100%" }
  }, chromeHeight > 12 ? "Pick controls" : null) : null,
  renderHostDrawingOverlay: (viewportSize, layout) => h("div", {
    "data-issue1899-scenario": activeScenario,
    "data-issue1899-canvas-size": viewportSize.width + "x" + viewportSize.height
  },
    h(VSCodeReferencePickOverlay, {
      canvasFocusRef,
      viewportSize,
      canvasViewport: viewport,
      canvasTheme: LEGACY_CANVAS_THEME,
      elements,
      evaluation,
      visibilityProfiles: [],
      activeVisibilityProfileId: null,
      session: sessions[activeScenario],
      visibleTopInset: layout?.canvasModeChromeHeight,
      onHover: noop,
      onSelect: (selection) => selected.push(selection),
      onSelectNumericProperty: (property) => selectedProperties.push(property),
      onConfirm: noop,
      onCancel: () => canceled.push(sessions[activeScenario].request.requestId)
    })
  )
};
const render = () => root.render(h(DrawingCanvas, { evaluation, canvasFocusRef, hostAdapter }));
render();
window.issue1899Fixture = {
  render,
  setScenario: (scenario) => { activeScenario = scenario; render(); },
  setChromeHeight: (height) => { chromeHeight = height; render(); },
  sessionRequestId: () => sessions[activeScenario].request.requestId,
  selected,
  selectedProperties,
  canceled
};
`;

const buildBrowserFixture = async () => {
  const result = await build({
    stdin: {
      contents: browserFixture,
      resolveDir: repositoryRoot,
      sourcefile: "issue1899-browser-fixture.tsx",
      loader: "tsx"
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    target: "es2022",
    jsx: "automatic",
    define: { "import.meta.env": "{}" }
  });
  return result.outputFiles[0]?.text;
};

const independentVisibleBounds = (width: number, height: number, topInset: number, margin = 8) => ({
  left: margin,
  right: width - margin,
  top: topInset + margin,
  bottom: height - margin,
  maxHeight: Math.max(0, height - topInset - 2 * margin)
});

type Issue1899FixtureApi = {
  render: () => void;
  setScenario: (scenario: "browse" | "targetBound" | "targetBoundDisclosure" | "numericProperty") => void;
  setChromeHeight: (height: number) => void;
  sessionRequestId: () => number;
  selected: unknown[];
  selectedProperties: string[];
  canceled: number[];
};

declare global {
  interface Window {
    issue1899Fixture: Issue1899FixtureApi;
  }
}

let browser: Awaited<ReturnType<typeof chromium.launch>>;
let fixtureBundle: string;
let productionCss: string;

beforeAll(async () => {
  fixtureBundle = await buildBrowserFixture() ?? "";
  if (!fixtureBundle) throw new Error("esbuild did not produce the browser fixture bundle");
  productionCss = await readFile(resolve(repositoryRoot, "src/styles.css"), "utf8");
  browser = await chromium.launch({
    headless: true,
    ...(existsSync(systemChrome) ? { executablePath: systemChrome } : {})
  });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

const mountCanvas = async (width = 320, height = 240) => {
  const page = await browser.newPage({ viewport: { width: 640, height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(5_000);
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.stack ?? error.message));
  await page.setContent(`<style>${productionCss}\n#canvas-root { width: ${width}px; height: 100vh; position: relative; }</style><div id="canvas-root"></div>`);
  await page.addScriptTag({ content: fixtureBundle });
  await page.waitForFunction(({ expectedWidth, expectedHeight }) => {
    const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
    const chrome = document.querySelector<HTMLElement>(".canvas-mode-chrome");
    return viewport?.clientWidth === expectedWidth && viewport.clientHeight === expectedHeight &&
      chrome?.getBoundingClientRect().height === 56;
  }, { expectedWidth: width, expectedHeight: height }, { timeout: 5_000 });
  expect(pageErrors).toEqual([]);
  return { page, pageErrors };
};

const popupMetrics = async (page: import("playwright").Page, selector: string) =>
  page.locator(selector).evaluate((popup) => {
    const rect = popup.getBoundingClientRect();
    const viewport = popup.closest<HTMLElement>(".canvas-viewport")!;
    const viewportRect = viewport.getBoundingClientRect();
    const chrome = viewport.querySelector<HTMLElement>(".canvas-mode-chrome");
    const scrollports = [popup, ...popup.querySelectorAll<HTMLElement>("*")].filter((element) => {
      const overflowY = getComputedStyle(element).overflowY;
      return (overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight + 1;
    }).map((element) => ({
      isPopup: element === popup,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight
    }));
    return {
      left: rect.left - viewportRect.left,
      right: rect.right - viewportRect.left,
      top: rect.top - viewportRect.top,
      bottom: rect.bottom - viewportRect.top,
      width: rect.width,
      height: rect.height,
      topInset: chrome?.getBoundingClientRect().height ?? 0,
      bounded: popup.getAttribute("data-canvas-popup-bounded"),
      visibility: getComputedStyle(popup).visibility,
      display: getComputedStyle(popup).display,
      scrollTop: popup.scrollTop,
      scrollHeight: popup.scrollHeight,
      clientHeight: popup.clientHeight,
      scrollports
    };
  });

const assertContained = (
  measured: Awaited<ReturnType<typeof popupMetrics>>,
  width: number,
  height: number,
  topInset: number
) => {
  const bounds = independentVisibleBounds(width, height, topInset);
  expect(measured.bounded).toBe("true");
  expect(measured.visibility).toBe("visible");
  expect(measured.left).toBeGreaterThanOrEqual(bounds.left - 0.01);
  expect(measured.right).toBeLessThanOrEqual(bounds.right + 0.01);
  expect(measured.top).toBeGreaterThanOrEqual(bounds.top - 0.01);
  expect(measured.bottom).toBeLessThanOrEqual(bounds.bottom + 0.01);
  expect(measured.width).toBeLessThanOrEqual(bounds.right - bounds.left + 0.01);
  expect(measured.height).toBeLessThanOrEqual(Math.min(420, bounds.maxHeight) + 0.01);
};

const assertActiveRowVisibleInPopup = async (page: import("playwright").Page, selector: string) =>
  page.locator(selector).evaluate((popup) => {
    const row = popup.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row) return false;
    const popupRect = popup.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const innerTop = popupRect.top + popup.clientTop;
    const innerBottom = innerTop + popup.clientHeight;
    return rowRect.top >= innerTop - 0.5 && rowRect.bottom <= innerBottom + 0.5;
  });

const waitForMeasuredChrome = async (page: import("playwright").Page, height: number) => {
  await page.waitForFunction((expectedHeight) =>
    document.querySelector<HTMLElement>(".canvas-drawing-layer")?.dataset.canvasModeCropHeight === String(expectedHeight),
  height);
};

const waitForCanvasSize = async (page: import("playwright").Page, width: number, height: number) => {
  await page.waitForFunction((expectedSize) =>
    document.querySelector<HTMLElement>("[data-issue1899-canvas-size]")?.dataset.issue1899CanvasSize === expectedSize,
  width + "x" + height);
};

describe("Issue #1899 actual-browser popup layout", () => {
  it("keeps Browse content visible through expansion, chrome and Canvas resizes, and tiny viewport recovery", async () => {
    const { page } = await mountCanvas();
    try {
      await page.mouse.click(160, 120);
      const popup = page.locator(".reference-pick-candidate-tree");
      await popup.waitFor();
      expect((await popupMetrics(page, ".reference-pick-candidate-tree")).topInset).toBe(56);
      assertContained(await popupMetrics(page, ".reference-pick-candidate-tree"), 320, 240, 56);
      expect(await page.evaluate(() => document.activeElement?.matches(".canvas-viewport"))).toBe(true);

      const collapsedRowCount = await popup.locator("[role='treeitem']").count();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((count) =>
        document.querySelectorAll(".reference-pick-candidate-tree [role='treeitem']").length > count,
      collapsedRowCount);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-tree")).toBe(true);
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction((count) =>
        document.querySelectorAll(".reference-pick-candidate-tree [role='treeitem']").length === count,
      collapsedRowCount);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-tree")).toBe(true);
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((count) =>
        document.querySelectorAll(".reference-pick-candidate-tree [role='treeitem']").length > count,
      collapsedRowCount);
      const rowCount = await popup.locator("[role='treeitem']").count();
      for (let index = 1; index < rowCount; index += 1) await page.keyboard.press("ArrowDown");
      const activeRowText = await popup.locator("[role='treeitem'][aria-selected='true'] strong").textContent();
      expect(activeRowText).toContain("VeryLongPatternSeamCandidate00");
      let measured = await popupMetrics(page, ".reference-pick-candidate-tree");
      expect(measured.scrollports).toHaveLength(1);
      expect(measured.scrollports[0]?.isPopup).toBe(true);
      expect(measured.scrollTop).toBeGreaterThan(0);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-tree")).toBe(true);
      const treeHitAccess = await popup.locator('[aria-selected="true"]').evaluate((row) => {
        const rect = row.getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest("[role='treeitem']") === row;
      });
      expect(treeHitAccess).toBe(true);
      expect(await page.locator(".canvas-viewport").evaluate((element) => element.scrollTop)).toBe(0);
      expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);

      await page.evaluate(() => window.issue1899Fixture.setChromeHeight(80.5));
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".canvas-mode-chrome")?.getBoundingClientRect().height === 80.5);
      await waitForMeasuredChrome(page, 80.5);
      measured = await popupMetrics(page, ".reference-pick-candidate-tree");
      assertContained(measured, 320, 240, 80.5);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-tree")).toBe(true);

      await page.evaluate(() => {
        (document.getElementById("canvas-root") as HTMLElement).style.width = "360px";
      });
      await page.setViewportSize({ width: 640, height: 300 });
      await page.waitForFunction(() => {
        const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
        return viewport?.clientWidth === 360 && viewport.clientHeight === 300;
      });
      await waitForCanvasSize(page, 360, 300);
      measured = await popupMetrics(page, ".reference-pick-candidate-tree");
      assertContained(measured, 360, 300, 80.5);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-tree")).toBe(true);

      await page.evaluate(() => window.issue1899Fixture.setChromeHeight(0));
      await page.waitForFunction(() => !document.querySelector(".canvas-mode-chrome"));
      await waitForMeasuredChrome(page, 0);
      measured = await popupMetrics(page, ".reference-pick-candidate-tree");
      assertContained(measured, 360, 300, 0);

      await page.evaluate(() => {
        (document.getElementById("canvas-root") as HTMLElement).style.width = "12px";
        window.issue1899Fixture.setChromeHeight(20);
      });
      await page.setViewportSize({ width: 640, height: 12 });
      await page.waitForFunction(() => {
        const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
        const chrome = document.querySelector<HTMLElement>(".canvas-mode-chrome");
        return viewport?.clientWidth === 12 && viewport.clientHeight === 12 && chrome?.getBoundingClientRect().height === 20;
      });
      await waitForCanvasSize(page, 12, 12);
      await waitForMeasuredChrome(page, 20);
      measured = await popupMetrics(page, ".reference-pick-candidate-tree");
      expect(measured.display).toBe("none");
      expect(Number.isFinite(measured.left) && Number.isFinite(measured.top)).toBe(true);
      expect(measured.width).toBe(0);
      expect(measured.height).toBe(0);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1899);

      await page.evaluate(() => {
        (document.getElementById("canvas-root") as HTMLElement).style.width = "360px";
        window.issue1899Fixture.setChromeHeight(56);
      });
      await page.setViewportSize({ width: 640, height: 300 });
      await page.waitForFunction(() => {
        const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
        const popup = document.querySelector<HTMLElement>(".reference-pick-candidate-tree");
        return viewport?.clientWidth === 360 && viewport.clientHeight === 300 &&
          popup !== null && getComputedStyle(popup).visibility === "visible";
      });
      await waitForCanvasSize(page, 360, 300);
      await waitForMeasuredChrome(page, 56);
      assertContained(await popupMetrics(page, ".reference-pick-candidate-tree"), 360, 300, 56);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1899);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("bounds target-bound and disclosure candidates, preserving wheel, focus, order and hit access", async () => {
    const { page } = await mountCanvas();
    try {
      await page.evaluate(() => window.issue1899Fixture.setScenario("targetBound"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='targetBound']") !== null);
      await page.mouse.click(160, 120);
      const popup = page.locator(".reference-pick-candidate-menu");
      await popup.waitFor();
      assertContained(await popupMetrics(page, ".reference-pick-candidate-menu"), 320, 240, 56);
      const labels = await popup.locator("[role='option'] strong").allTextContents();
      expect(labels).toHaveLength(24);
      expect(labels).toEqual(Array.from({ length: 24 }, (_, index) =>
        "Front::VeryLongPatternSeamCandidate" + String(23 - index).padStart(2, "0")
      ));
      const initialActive = await popup.locator('[aria-selected="true"]').getAttribute("id");
      const beforeWheel = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(beforeWheel.scrollports).toHaveLength(1);
      expect(beforeWheel.scrollHeight).toBeGreaterThan(beforeWheel.clientHeight);
      const popupBox = await popup.boundingBox();
      if (!popupBox) throw new Error("Reference Pick popup has no browser box");
      await page.mouse.move(popupBox.x + popupBox.width / 2, popupBox.y + popupBox.height / 2);
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(() =>
        (document.querySelector<HTMLElement>(".reference-pick-candidate-menu")?.scrollTop ?? 0) > 0,
      null, { timeout: 1_000 });
      const afterWheel = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(afterWheel.scrollTop, JSON.stringify({ beforeWheel, afterWheel, popupBox })).toBeGreaterThan(0);
      expect(await popup.locator('[aria-selected="true"]').getAttribute("id")).toBe(initialActive);
      expect(afterWheel.scrollports).toHaveLength(1);
      expect(afterWheel.scrollports[0]?.isPopup).toBe(true);

      for (let index = 0; index < 23; index += 1) await page.keyboard.press("ArrowDown");
      const activeCandidate = popup.locator('[aria-selected="true"]');
      const activeCandidateId = await activeCandidate.getAttribute("id");
      expect(await activeCandidate.locator("strong").textContent()).toContain("Candidate00");
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      expect((await popupMetrics(page, ".reference-pick-candidate-menu")).scrollTop).toBeGreaterThan(0);
      expect(await page.locator(".canvas-viewport").evaluate((element) => element.scrollTop)).toBe(0);
      const activeBox = await activeCandidate.boundingBox();
      if (!activeBox) throw new Error("Active target-bound candidate has no browser box");
      const activeRowHitAccess = await page.evaluate(({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("[aria-selected='true']")?.getAttribute("id"),
      { x: activeBox.x + activeBox.width / 2, y: activeBox.y + activeBox.height / 2 });
      expect(activeRowHitAccess).toBe(activeCandidateId);
      await page.mouse.click(activeBox.x + activeBox.width / 2, activeBox.y + activeBox.height / 2);
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([
        { candidateElementId: "candidate-0", reference: { base: "Front::VeryLongPatternSeamCandidate00" } }
      ]);
      expect(await page.evaluate(() => document.activeElement?.matches(".canvas-viewport"))).toBe(true);

      await page.mouse.click(160, 120);
      await popup.waitFor();

      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1900);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);

      await page.evaluate(() => window.issue1899Fixture.setScenario("targetBoundDisclosure"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='targetBoundDisclosure']") !== null);
      await page.mouse.click(160, 120);
      const disclosurePopup = page.locator(".reference-pick-candidate-menu");
      await disclosurePopup.waitFor();
      assertContained(await popupMetrics(page, ".reference-pick-candidate-menu"), 320, 240, 56);
      const disclosure = disclosurePopup.locator("[data-reference-pick-disclosure='true']");
      expect(await disclosure.count()).toBe(1);
      let measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(measured.scrollports).toHaveLength(1);
      expect(measured.scrollports[0]?.isPopup).toBe(true);
      await disclosurePopup.evaluate(element => { element.scrollTop = element.scrollHeight; });
      const disclosureHitAccess = await disclosure.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === button;
      });
      expect(disclosureHitAccess).toBe(true);
      await disclosure.click();
      expect(await disclosure.getAttribute("aria-expanded")).toBe("true");
      measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(measured.scrollports).toHaveLength(1);
      expect(measured.scrollports[0]?.isPopup).toBe(true);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      await disclosure.click();
      expect(await disclosure.getAttribute("aria-expanded")).toBe("false");
      measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(measured.scrollports).toHaveLength(1);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1902);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("bounds numeric-property candidates and keeps keyboard selection inside the active Pick session", async () => {
    const { page } = await mountCanvas();
    try {
      await page.evaluate(() => window.issue1899Fixture.setScenario("numericProperty"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='numericProperty']") !== null);
      await page.mouse.click(160, 120);
      const popup = page.locator(".canvas-overlap-candidate-menu");
      await popup.waitFor();
      assertContained(await popupMetrics(page, ".canvas-overlap-candidate-menu"), 320, 240, 56);
      await expectPopupOption(page, "length");
      await expectPopupOption(page, "startAngleDeg");
      expect(await popupMetrics(page, ".canvas-overlap-candidate-menu")).toMatchObject({ topInset: 56, bounded: "true" });
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector(".canvas-overlap-candidate-menu"));
      expect(await page.evaluate(() => window.issue1899Fixture.selectedProperties)).toEqual(["startAngleDeg"]);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1901);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);
});

const expectPopupOption = async (page: import("playwright").Page, label: string) => {
  expect(await page.locator(".canvas-overlap-candidate-menu [role='option']").allTextContents())
    .toEqual(expect.arrayContaining([expect.stringContaining(label)]));
};

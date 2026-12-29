import { webviewPresentationFor } from "../vscode-extension/src/webviewPresentationLocalization";
// @vitest-environment node

import { readFile } from "node:fs/promises";
import { resolveVSCodeCanvasTheme } from "../src/vscode/vscodeCanvasTheme";
import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createBrowserFixtureLifecycle } from "../src/test/browserFixtureLifecycle";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../src/geometry/evaluate";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { referencePickCandidates } from "../src/model/referencePickCandidates";
import { startReferencePickSession } from "../src/model/referencePickSession";
import { canvasIdentityOwnerPathsFor } from "../src/model/referencePickPresentationPath";
import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import {
  startVscodeReferencePickCanvasSession,
  type VscodeReferencePickCanvasSession
} from "../src/vscode/referencePickCanvasSession";
import { referencePickReferenceKey, referencePickTargetProofFor } from "../src/vscode/referencePickProtocol";

const repositoryRoot = resolve(process.cwd());
const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

type BrowserExecutable = { path: string; source: string };

const usableBrowserExecutable = (): BrowserExecutable | null => {
  const candidates = [
    ...(process.env.CHROME_BIN?.trim() ? [{ path: process.env.CHROME_BIN.trim(), source: "CHROME_BIN" }] : []),
    { path: "/usr/bin/google-chrome", source: "Ubuntu system Chrome" },
    { path: systemChrome, source: "macOS system Chrome" },
    { path: chromium.executablePath(), source: "Playwright-managed Chromium" }
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.path)) continue;
    seen.add(candidate.path);
    try {
      if (!statSync(candidate.path).isFile()) continue;
      accessSync(candidate.path, fsConstants.X_OK);
      return candidate;
    } catch {
      // Keep looking; the error below reports all checked locations.
    }
  }
  return null;
};

const browserFixture = `
import React, { createRef } from "react";
import { createRoot } from "react-dom/client";
import { DrawingCanvas } from "./src/components/DrawingCanvas";
import { emptyEvaluationResult } from "./src/geometry/evaluationEngine";
import { LEGACY_CANVAS_THEME } from "./src/components/canvasTheme";
import { VSCodeReferencePickOverlay } from "./src/vscode/VSCodeReferencePickOverlay";
import { VSCodeCanvasReferenceCopyPopup } from "./src/vscode/VSCodeCanvasReferenceCopyPopup";
import { canvasReferenceCopyLeavesForCandidate } from "./src/vscode/canvasReferenceCopy";
import { referencePickReferenceKey } from "./src/vscode/referencePickProtocol";
import { CanvasCandidateMenus } from "./src/components/CanvasCandidateMenus";
import { CanvasLayerPanel } from "./src/components/CanvasLayerPanel";
import { VSCodeCanvasRibbonOverlay } from "./src/vscode/VSCodeCanvasRibbonOverlay";
import { webviewPresentationTextFor } from "./src/vscode/webviewPresentation";
import { PickModeStatusView } from "./src/components/PickModeStatus";
import { VSCodeReferencePickModeStatus } from "./src/vscode/VSCodeReferencePickModeStatus";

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
let viewport = { panX: 0, panY: 0, zoom: 1 };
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
    occurrenceDraft: { rows: [], nextNewRow: 0 },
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
let activeElements = elements;
let activeEvaluation = evaluation;
let activeSessions = sessions;
let activeLayerPresentation = {
  layers: [{ id: "default", name: "default", label: "default", isDefault: true }],
  hiddenLayerIds: new Set(), layerIdByElementId: new Map(), unmappedModuleDrawableIds: new Set()
};
const canvasFocusRef = createRef();
const root = createRoot(document.getElementById("canvas-root"));
let chromeHeight = 56;
let activeScenario = "browse";
let activeStatusProfile = "fixture";
let ribbonStrings = null;
let pointNamesVisible = false;
let geometryNamesVisible = false;
let directionArrowsVisible = true;
let ordinaryRibbonPositions = {};
const isRealOrdinary = () => activeScenario === "ordinaryProduction";
let ordinarySelection = { selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null };
const ordinarySelectionFor = (id) => ({ selectedElementId: id, selectedElementIds: id ? [id] : [], selectionAnchorElementId: id });
const setOrdinarySelection = (selection) => {
  ordinarySelection = selection;
  render();
};
let activeStatusContext = null;
const pointerHoverEvents = [];
const canonicalFixtureRibbonPositions = {
  viewport: { x: 8, y: 120 },
  display: { x: 8, y: 160 },
  grid: { x: 8, y: 200 }
};
const tallCanonicalFixtureRibbonPositions = {
  viewport: { x: 8, y: 160 },
  display: { x: 8, y: 200 },
  grid: { x: 8, y: 240 }
};
const productionStatusRibbonPositions = {
  viewport: { x: 8, y: 210 },
  display: { x: 8, y: 250 },
  grid: { x: 8, y: 290 }
};
const selected = [];
const selectedProperties = [];
const ordinaryCanvasZoomCalls = [];
const canceled = [];
const canvasSelections = [];
const canvasHistoryEvents = [];
const layerToggleActivations = [];
const ribbonCommandActivations = [];
const modeBarActivations = [];
let canvasPointsVisible = true;
const noop = () => {};
const hostAdapter = {
  elements: activeElements,
  canonicalElements: activeElements,
  evaluationLimitIndex: undefined,
  compiledDocumentRevision: 0,
  canvasTheme: LEGACY_CANVAS_THEME,
  renderFixedCanvasChrome: false,
  visibilityProfiles: [],
  activeVisibilityProfileId: null,
  moduleSemanticContext: {},
  selectedElementId: null,
  selectedElementIds: [],
  canvasViewport: viewport,
  showCanvasPointNames: false,
  showCanvasGeometryNames: false,
  showCanvasPoints: canvasPointsVisible,
  activePointPickTarget: null,
  activeNumericReferencePickTarget: null,
  activeLinePickTarget: null,
  activePickModeSession: null,
  flushSourceEditorOnCanvasPointerDown: () => "clean",
  setCommandErrorMessage: noop,
  focusSourceEditor: noop,
  getCurrentCanonicalDocument: () => ({ elements, sourceRevision: 1, compiledDocumentRevision: 0, sourceText: "", docText: "" }),
  panCanvasViewport: noop,
  zoomCanvasViewportAt: (factor) => ordinaryCanvasZoomCalls.push(factor),
  selectElement: (...args) => canvasSelections.push(args),
  getCanvasSelectionSnapshot: () => isRealOrdinary()
    ? ordinarySelection
    : { selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null },
  previewCanvasSelection: (...args) => {
    canvasSelections.push(args);
    if (isRealOrdinary()) setOrdinarySelection(ordinarySelectionFor(args[1]));
  },
  finalizeCanvasSelectionSession: (...args) => canvasHistoryEvents.push(args),
  cancelCanvasSelectionSession: (before) => {
    if (isRealOrdinary()) setOrdinarySelection(before);
  },
  commitCanvasRectangleSelection: (...args) => canvasHistoryEvents.push(args),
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
  renderCanvasModeChrome: () => {
    if (chromeHeight <= 0 || activeScenario === "cancelled" || activeScenario === "ordinaryOverlap" || isRealOrdinary()) return null;
    const canonicalScenario = activeScenario === "sharedTreeLayout" || activeScenario === "legalTargetBound";
    const contentHeight = Math.max(0, chromeHeight - 12);
    const cancelPick = () => {
      modeBarActivations.push("cancel");
      canceled.push(activeSessions[activeScenario].request.requestId);
      activeScenario = "cancelled";
      render();
    };
    const status = canonicalScenario && activeStatusProfile === "production"
      ? h(VSCodeReferencePickModeStatus, {
          session: activeSessions[activeScenario],
          context: activeStatusContext,
          onFinish: () => modeBarActivations.push("finish"),
          onCopy: () => modeBarActivations.push("copy"),
          onInsert: () => modeBarActivations.push("insert"),
          onCancel: cancelPick
        })
      : canonicalScenario
        ? h("div", { "data-reference-pick-ui": "true", style: { display: "contents" } },
          h(PickModeStatusView, { model: {
              targetLabel: activeScenario === "sharedTreeLayout" ? "Browse" : "Target",
              instruction: "Pick.",
            finishLabel: "Insert",
            finishDisabled: true,
            compactReferencePick: true,
            actions: [{ label: "Cancel", onClick: cancelPick }],
            onFinish: () => modeBarActivations.push("finish")
          } }))
      : h("aside", {
          className: "canvas-mode-status",
          role: "status",
          "data-canvas-mode-status": "true",
          style: {
            height: "100%",
            minHeight: 0,
            boxSizing: "border-box",
            flexWrap: "nowrap",
            alignItems: "center",
            overflow: "hidden"
          }
        }, contentHeight >= 26 ? [
          h("span", { key: "label" }, "Pick"),
          h("button", { key: "cancel", type: "button", onClick: cancelPick }, "Cancel")
        ] : null);
    return h("div", {
      "data-issue1899-chrome-content": "true",
      style: {
        ...(canonicalScenario ? { minHeight: String(contentHeight) + "px" } : { height: String(contentHeight) + "px" }),
        width: "100%"
      }
    }, status);
  },
  renderHostDrawingOverlay: (viewportSize, layout) => {
    if (activeScenario === "referenceCopy" || activeScenario === "referenceCopyAuthored") {
      const authored = activeScenario === "referenceCopyAuthored" ? true : undefined;
      const reference = { base: "Front::VeryLongPatternSeamCandidate", ...(authored
        ? { authoredMember: { receiver: "Front", name: "VeryLongPatternSeamCandidate" } } : {}) };
      const options = [
        { kind: "geometry", reference, label: reference.base },
        { kind: "geometry", reference: { ...reference, pointKey: "start" }, label: reference.base + ".start" },
        ...["length", "startPoint.x", "startPoint.y", "endPoint.x", "endPoint.y"].map(property => ({
          kind: "numericProperty", reference, label: reference.base + "." + property,
          subgeometry: { kind: "body" }, properties: [property]
        }))
      ];
      const leaves = canvasReferenceCopyLeavesForCandidate({
        elementId: "Base",
        identity: { runtimeElementId: "Base", sourceStatementId: "fixture:copy", instancePath: [] },
        options
      }, authored);
      const dismiss = () => { activeScenario = "cancelled"; render(); };
      return h(VSCodeCanvasReferenceCopyPopup, {
        viewportSize, visibleTopInset: layout.canvasModeChromeHeight, focusRef: canvasFocusRef,
        selectionAnchor: { x: viewportSize.width - 15, y: layout.canvasModeChromeHeight + 20 },
        restoreFocus: () => canvasFocusRef.current?.focus(), elementId: "Base", leaves, label: "Copy Reference",
        onCancel: () => { canceled.push("referenceCopy"); dismiss(); },
        onChoose: (key) => { selected.push(key); dismiss(); }
      });
    }
    if (activeScenario === "cancelled" || activeScenario === "conversion" || isRealOrdinary()) return null;
    if (activeScenario === "ordinaryOverlap") return h(CanvasCandidateMenus, {
      measurementCandidateMenu: null,
      pointPickCandidateMenu: null,
      linePickCandidateMenu: null,
      overlapCandidateSession: {
        anchor: { x: 520, y: 150 },
        candidates: [
          { elementId: "ordinary-a", name: "A", kind: "point", representativeScreen: { x: 520, y: 150 } },
          { elementId: "ordinary-b", name: "B", kind: "point", representativeScreen: { x: 520, y: 150 } }
        ],
        activeIndex: 0,
        selectionMode: "replace",
        selectionBefore: { selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null }
      },
      hoverIdentityCandidatePopup: null,
      viewportSize,
      onApplyMeasurementCandidate: noop,
      onApplyPointPickCandidate: noop,
      onApplyLinePickCandidate: noop,
      onActivateOverlapCandidate: noop,
      onFocusCanvas: noop
    });
    const session = activeSessions[activeScenario];
    return h("div", {
      "data-issue1899-scenario": activeScenario,
      "data-issue1899-canvas-size": viewportSize.width + "x" + viewportSize.height
    },
    h(VSCodeReferencePickOverlay, {
      canvasFocusRef,
      viewportSize,
      canvasViewport: viewport,
      canvasTheme: LEGACY_CANVAS_THEME,
      elements: activeElements,
      evaluation: activeEvaluation,
      canvasLayerPresentation: activeLayerPresentation,
      visibilityProfiles: [],
      activeVisibilityProfileId: null,
      session,
      visibleTopInset: layout?.canvasModeChromeHeight,
      onHover: (hover) => pointerHoverEvents.push({
        requestId: session.request.requestId,
        candidateElementId: hover?.candidateElementId ?? null,
        reference: hover?.reference ?? null
      }),
      onSelect: (selection) => selected.push(selection),
      onSelectNumericProperty: (property) => selectedProperties.push(property),
      onConfirm: noop,
      onCancel: () => canceled.push(activeSessions[activeScenario].request.requestId)
    })
    );
  },
  renderHostOverlay: (viewportSize, layout) => h(React.Fragment, null,
    h(CanvasLayerPanel, {
      layers: activeLayerPresentation.layers,
      hiddenLayerIds: activeLayerPresentation.hiddenLayerIds,
      onToggle: (layerId) => {
        layerToggleActivations.push(layerId);
        const hiddenLayerIds = new Set(activeLayerPresentation.hiddenLayerIds);
        if (hiddenLayerIds.has(layerId)) hiddenLayerIds.delete(layerId);
        else hiddenLayerIds.add(layerId);
        activeLayerPresentation = { ...activeLayerPresentation, hiddenLayerIds };
        render();
      },
      topInset: layout?.canvasModeChromeHeight
    }),
    h(VSCodeCanvasRibbonOverlay, {
      canvasFocusRef,
      canvasViewport: viewport,
      canvasRibbonPositions: isRealOrdinary() ? ordinaryRibbonPositions : activeScenario === "sharedTreeLayout" || activeScenario === "legalTargetBound"
        ? activeStatusProfile === "production"
          ? productionStatusRibbonPositions
          : viewportSize.height >= 400 ? tallCanonicalFixtureRibbonPositions : canonicalFixtureRibbonPositions
        : {},
      viewportSize,
      canvasModeChromeHeight: layout?.canvasModeChromeHeight,
      presentation: ribbonStrings ? { text: (key, fallback, parameters) => webviewPresentationTextFor(ribbonStrings, key, fallback, parameters) } : undefined,
      ribbonCommandContext: {
        showCanvasPointNames: pointNamesVisible,
        showCanvasGeometryNames: geometryNamesVisible,
        showCanvasPoints: canvasPointsVisible,
        showCanvasDirectionArrows: directionArrowsVisible,
        canvasGridEnabled: true,
        canvasGridSpacingMm: 10,
        canvasGridMajorEvery: 5,
        canvasGridSnapEnabled: false,
        canvasGridSnapAvailable: true,
        pickModeActive: !isRealOrdinary(),
        canvasModalMode: isRealOrdinary() ? undefined : "pick"
      },
      onCommand: (item) => {
        ribbonCommandActivations.push(item.commandId);
        if (item.commandId === "toggleCanvasPoints") {
          canvasPointsVisible = !canvasPointsVisible;
          hostAdapter.showCanvasPoints = canvasPointsVisible;
          render();
        } else if (item.commandId === "toggleCanvasPointNames") {
          pointNamesVisible = !pointNamesVisible;
          render();
        } else if (item.commandId === "toggleCanvasGeometryNames") {
          geometryNamesVisible = !geometryNamesVisible;
          render();
        } else if (item.commandId === "toggleCanvasDirectionArrows") {
          directionArrowsVisible = !directionArrowsVisible;
          render();
        }
      }
    })
  )
};
let conversionHost = {};
const render = () => root.render(h(DrawingCanvas, {
  evaluation: activeEvaluation, canvasFocusRef,
  hostAdapter: { ...hostAdapter, canvasLayerPresentation: activeLayerPresentation, ...(isRealOrdinary() ? ordinarySelection : {}), ...(activeScenario === "conversion" ? conversionHost : {}), canvasReferenceCopyPopupOpen: activeScenario === "referenceCopy" || activeScenario === "referenceCopyAuthored" }
}));
render();
window.issue1899Fixture = {
  render,
  setScenario: (scenario) => { activeScenario = scenario; render(); },
  setViewport: (next) => { viewport = next; render(); },
  setRibbonStrings: (value) => { ribbonStrings = value; render(); },
  setStatusProfile: (profile) => { activeStatusProfile = profile; render(); },
  setOrdinaryRibbonPositions: (positions) => { ordinaryRibbonPositions = positions; render(); },
  ordinarySelectionId: () => ordinarySelection.selectedElementId,
  setChromeHeight: (height) => { chromeHeight = height; render(); },
  installCanonicalLayoutFixture: (payload) => {
    activeElements = payload.elements;
    hostAdapter.elements = activeElements;
    hostAdapter.canonicalElements = activeElements;
    hostAdapter.identityOwnerPaths = new Map(payload.identityOwnerPaths ?? []);
    canvasPointsVisible = true;
    hostAdapter.showCanvasPoints = true;
    activeEvaluation = {
      ...emptyEvaluationResult(activeElements),
      computedGeometry: new Map(payload.computedGeometry),
      evaluatedElementIds: new Set(payload.evaluatedElementIds),
      effectiveVisibleElementIds: new Set(payload.effectiveVisibleElementIds),
      effectiveEnabledElementIds: new Set(payload.effectiveEnabledElementIds),
      forGroupGeneratedRows: payload.forGroupGeneratedRows
    };
    activeSessions = { sharedTreeLayout: payload.sharedTreeSession, legalTargetBound: payload.targetBoundSession };
    activeStatusContext = payload.statusContext;
    activeLayerPresentation = {
      layers: payload.layers,
      hiddenLayerIds: new Set(payload.hiddenLayerIds), layerIdByElementId: new Map(payload.layerIdByElementId), unmappedModuleDrawableIds: new Set(payload.unmappedModuleDrawableIds)
    };
    activeScenario = "sharedTreeLayout";
    selected.length = 0;
    selectedProperties.length = 0;
    canceled.length = 0;
    canvasSelections.length = 0;
    canvasHistoryEvents.length = 0;
    layerToggleActivations.length = 0;
    ribbonCommandActivations.length = 0;
    modeBarActivations.length = 0;
    pointerHoverEvents.length = 0;
    render();
  },
  sessionRequestId: () => activeSessions[activeScenario].request.requestId,
  sessionIdentity: () => {
    const session = activeSessions[activeScenario];
    return {
      requestId: session.request.requestId,
      documentUri: session.request.documentUri,
      documentVersion: session.request.documentVersion,
      candidateElementIds: session.candidates.map(candidate => candidate.elementId)
    };
  },
  installConversion: (payload) => {
    activeScenario = "conversion";
    activeElements = payload.elements;
    activeEvaluation = {
      ...emptyEvaluationResult(activeElements),
      computedGeometry: new Map(payload.geometry),
      evaluatedElementIds: new Set(activeElements.map(({ id }) => id)),
      effectiveVisibleElementIds: new Set(activeElements.map(({ id }) => id)),
      effectiveEnabledElementIds: new Set(activeElements.map(({ id }) => id))
    };
    const targetElementId = activeElements.find(element => element.name === "Target").id;
    conversionHost = {
      elements: activeElements, canonicalElements: activeElements, showCanvasPoints: true,
      activePointPickTarget: { elementId: targetElementId, parameterKey: "base" },
      activePickModeSession: {
        kind: "point", targetElementId, targetParameterKey: "base", selectionCardinality: "single", draft: []
      },
      conversionPointPickRequestId: 2087,
      pickModeCandidates: activeElements.filter(element => element.id !== targetElementId).map(({ id, name }) => ({
        elementId: id,
        options: [{ kind: "point", label: name, anchor: { mode: "reference", pointId: id } }]
      })),
      applyPickedPoint: (action) => selected.push(action),
      zoomCanvasViewportAt: () => selectedProperties.push("unexpected-zoom")
    };
    selected.length = 0;
    selectedProperties.length = 0;
    render();
  },
  clearPointerHoverEvents: () => { pointerHoverEvents.length = 0; },
  pointerHoverEvents,
  selected,
  selectedProperties,
  ordinaryCanvasZoomCalls,
  canceled,
  canvasSelections,
  canvasHistoryEvents,
  layerToggleActivations,
  ribbonCommandActivations,
  modeBarActivations
};
`;

const combinedSource = `nui 1
point A = coordinate(x: -140, y: 56)
point B = coordinate(x: -140, y: 56)
point C = coordinate(x: 142, y: -108)
namespace Front {
  line Seam = segment(start: A, end: C)
}
namespace Back {
  line Seam = segment(start: B, end: C)
}
arc Arch = arc(center: (45, 20), radius: 14, start: 10, end: 170, direction: @counterclockwise)
for i in range(min: 0, max: 2, step: 1) {
  line Mark = segment(start: (120, -105), end: (140, -105))
}
line Probe = offset(sources: [Front::Seam], distance: 3, side: @left, closed: false, suppressTrimWarnings: false)
// Keep the hovered layout probe independent of the operand under edit.
layer PickTargetLayer
line PickTarget in PickTargetLayer = offset(sources: [Front::Seam], distance: 8, side: @left, closed: false, suppressTrimWarnings: false)
`;

const compileCombinedFixture = () => {
  const compiled = compileFreshCanonicalText(combinedSource).currentCompiled;
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    throw new Error(`combined fixture failed to compile: ${JSON.stringify(compiled.diagnostics)}`);
  }
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const source = { normalizedSource: combinedSource, sourceRevision };
  const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  if (evaluation.errors.length) throw new Error(`combined fixture evaluation failed: ${JSON.stringify(evaluation.errors)}`);
  const visibleLayers = projectCanvasLayerPresentation({ compiledDocument: compiled, elements: compiled.document.elements, evaluation });
  const hidden = visibleLayers.layers.find(layer => layer.name === "PickTargetLayer")!;
  const layerPresentation = projectCanvasLayerPresentation({
    compiledDocument: compiled, elements: compiled.document.elements, evaluation, hiddenLayerIds: new Set([hidden.id])
  });
  const browseCandidates = referencePickCandidates({ compiled, evaluation, target: null });
  const targetOffset = combinedSource.indexOf("Front::Seam", combinedSource.indexOf("line PickTarget")) + 2;
  const target = queryDslReferencePickTarget({
    source,
    position: targetOffset,
    semantic: { sourceRevision, sourceText: combinedSource, compiled }
  });
  if (!target) throw new Error("combined fixture PickTarget does not have a Reference Pick target");
  const targetProof = referencePickTargetProofFor(combinedSource, target);
  if (!targetProof) throw new Error("combined fixture PickTarget does not produce a valid proof");
  const documentUri = "file:///issue1899-combined.nui";
  const startSession = (requestId: number, mode: "browse" | "target-bound") => {
    const request = {
      type: "referencePickStartRequest" as const,
      requestId,
      documentUri,
      documentVersion: 1,
      mode,
      normalizedSourceOffset: targetOffset,
      targetProof: mode === "browse" ? null : targetProof
    };
    const started = startVscodeReferencePickCanvasSession({
      request,
      authoritativeDocumentUri: documentUri,
      authoritativeDocumentVersion: 1,
      source,
      compiled,
      evaluation,
      evaluationIsCurrent: true
    });
    if (started.result.status !== "started" || !started.session) {
      throw new Error(`combined fixture ${mode} session failed to start: ${JSON.stringify(started.result)}`);
    }
    return started.session;
  };
  // #1897: the targetless tree below is only an isolated shared-layout
  // harness, not a session the production Pick protocol can authorize.
  const legacyRequest = { type: "referencePickStartRequest" as const, requestId: 1899,
    documentUri, documentVersion: 1, mode: "browse" as const,
    normalizedSourceOffset: targetOffset, targetProof: null };
  const legacyStart = startVscodeReferencePickCanvasSession({ request: legacyRequest,
    authoritativeDocumentUri: documentUri, authoritativeDocumentVersion: 1, source, compiled,
    evaluation, evaluationIsCurrent: true });
  expect(legacyStart.result.status).toBe("rejected");
  expect(legacyStart.session).toBeNull();
  const sharedTreeSession: VscodeReferencePickCanvasSession = {
    request: legacyRequest, target: null, candidates: browseCandidates,
    draft: startReferencePickSession({ expectedGeometryInterface: "path", role: "geometry", multiplicity: "single" })
  };
  const targetBoundSession = startSession(1900, "target-bound");
  return {
    compiled,
    source,
    evaluation,
    browseCandidates,
    layerPresentation,
    target,
    sharedTreeSession,
    targetBoundSession
  };
};

const browserPayloadFor = (fixture: ReturnType<typeof compileCombinedFixture>) => ({
  elements: fixture.compiled.document!.elements,
  computedGeometry: [...fixture.evaluation.computedGeometry.entries()],
  evaluatedElementIds: [...fixture.evaluation.evaluatedElementIds],
  effectiveVisibleElementIds: [...fixture.evaluation.effectiveVisibleElementIds],
  effectiveEnabledElementIds: [...fixture.evaluation.effectiveEnabledElementIds],
  forGroupGeneratedRows: [...(fixture.evaluation.forGroupGeneratedRows ?? [])],
  statusContext: {
    source: fixture.source,
    compiled: { statements: fixture.compiled.statements }
  },
  identityOwnerPaths: [...(canvasIdentityOwnerPathsFor(fixture.compiled) ?? [])],
  layerIdByElementId: [...fixture.layerPresentation.layerIdByElementId],
  unmappedModuleDrawableIds: [...fixture.layerPresentation.unmappedModuleDrawableIds],
  layers: fixture.layerPresentation.layers,
  hiddenLayerIds: [...fixture.layerPresentation.hiddenLayerIds],
  sharedTreeSession: fixture.sharedTreeSession,
  targetBoundSession: fixture.targetBoundSession
});

const ordinarySource = `nui 1
layer seam
point OrdinaryA = coordinate(x: -40, y: 25)
namespace BackWithAVeryLongNameForHierarchyDisplay {
  namespace NestedWithAnotherLongNameForNaturalWrapping {
    point NestedB in seam = coordinate(x: -40, y: 25)
  }
}
`;

const ordinaryBrowserFixture = (extraCount = 0) => {
  const sourceText = ordinarySource + Array.from({ length: extraCount }, (_, index) =>
    "point Extra" + String(index).padStart(2, "0") + " = coordinate(x: -40, y: 25)"
  ).join("\n");
  const compiled = compileFreshCanonicalText(sourceText).currentCompiled;
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error(JSON.stringify(compiled.diagnostics));
  const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect(evaluation.errors).toEqual([]);
  const layerPresentation = projectCanvasLayerPresentation({ compiledDocument: compiled, elements: compiled.document.elements, evaluation });
  const nested = compiled.document.elements.find(e => e.name === "NestedB");
  expect(nested).toBeDefined();
  const source = { normalizedSource: sourceText, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  return {
    payload: browserPayloadFor({ ...compileCombinedFixture(), compiled, source, evaluation, layerPresentation }),
    nestedId: nested!.id
  };
};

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
  setScenario: (scenario: "browse" | "targetBound" | "targetBoundDisclosure" | "numericProperty" | "sharedTreeLayout" | "legalTargetBound" | "ordinaryOverlap" | "ordinaryProduction" | "referenceCopy" | "referenceCopyAuthored") => void;
  setRibbonStrings: (value: ReturnType<typeof webviewPresentationFor>) => void;
  setViewport: (next: { panX: number; panY: number; zoom: number }) => void;
  setStatusProfile: (profile: "fixture" | "production") => void;
  setOrdinaryRibbonPositions: (positions: Record<string, {x: number; y: number}>) => void;
  ordinarySelectionId: () => string | null;
  setChromeHeight: (height: number) => void;
  installCanonicalLayoutFixture: (payload: {
    elements: unknown[];
    computedGeometry: [string, unknown][];
    evaluatedElementIds: string[];
    effectiveVisibleElementIds: string[];
    effectiveEnabledElementIds: string[];
    forGroupGeneratedRows: unknown[];
    statusContext: {
      source: { normalizedSource: string; sourceRevision: number };
      compiled: { statements: unknown[] };
    };
    layers: { id: string; name: string; label: string; isDefault: boolean }[];
    hiddenLayerIds: string[];
    identityOwnerPaths: [string,string][];
    layerIdByElementId: [string,string][];
    unmappedModuleDrawableIds: string[];
    sharedTreeSession: VscodeReferencePickCanvasSession;
    targetBoundSession: VscodeReferencePickCanvasSession;
  }) => void;
  sessionRequestId: () => number;
  sessionIdentity: () => {
    requestId: number;
    documentUri: string;
    documentVersion: number;
    candidateElementIds: string[];
  };
  installConversion: (payload: { elements: unknown[]; geometry: [string, unknown][] }) => void;
  clearPointerHoverEvents: () => void;
  pointerHoverEvents: {
    requestId: number;
    candidateElementId: string | null;
    reference: { base: string } | null;
  }[];
  selected: unknown[];
  selectedProperties: string[];
  ordinaryCanvasZoomCalls: number[];
  canceled: number[];
  canvasSelections: unknown[];
  canvasHistoryEvents: unknown[];
  layerToggleActivations: string[];
  ribbonCommandActivations: string[];
  modeBarActivations: string[];
};

declare global {
  interface Window {
    issue1899Fixture: Issue1899FixtureApi;
  }
}

const browserFixtures = createBrowserFixtureLifecycle();
let browserExecutableUsed = "";
let fixtureBundle: string;
let productionCss: string;

beforeAll(async () => {
  fixtureBundle = await buildBrowserFixture() ?? "";
  if (!fixtureBundle) throw new Error("esbuild did not produce the browser fixture bundle");
  productionCss = await readFile(resolve(repositoryRoot, "src/styles.css"), "utf8");
  const executable = usableBrowserExecutable();
  if (!executable) {
    throw new Error([
      "Issue #1899 requires an installed Chromium-compatible browser, but none is executable.",
      `Checked CHROME_BIN=${process.env.CHROME_BIN?.trim() || "<unset>"}, /usr/bin/google-chrome, ${systemChrome}, and ${chromium.executablePath()}.`,
      "Set CHROME_BIN to an installed Chrome/Chromium executable, or install Playwright Chromium before running tests with `npx playwright install chromium`.",
      "The test does not download browsers or skip when the browser is unavailable."
    ].join(" "));
  }
  browserExecutableUsed = executable.path;
  try {
    const browser = await browserFixtures.launch(() => chromium.launch({ headless: true, executablePath: executable.path }));
    console.info(`[Issue #1899] browser executable: ${browserExecutableUsed}; version: ${browser.version()}`);
  } catch (cause) {
    throw new Error(`Issue #1899 found ${executable.source} at ${executable.path}, but Playwright could not launch it. Verify that it is a usable Chromium browser.`, { cause });
  }
}, 60_000);

afterEach(browserFixtures.retireCase, 30_000);
afterAll(browserFixtures.closeBrowser, 30_000);

const mountCanvas = async (width = 320, height = 240) => {
  const scope = browserFixtures.beginCase();
  const page = await scope.newPage({ viewport: { width: 640, height }, deviceScaleFactor: 1 });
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

const canonicalChromeGeometry = async (page: import("playwright").Page) =>
  page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
    const viewportRect = viewport.getBoundingClientRect();
    const chrome = viewport.querySelector<HTMLElement>(".canvas-mode-chrome");
    const content = viewport.querySelector<HTMLElement>("[data-issue1899-chrome-content]");
    const status = viewport.querySelector<HTMLElement>(".canvas-mode-status");
    const rect = (element: Element | null) => {
      if (!element) return null;
      const bounds = element.getBoundingClientRect();
      return {
        left: bounds.left - viewportRect.left,
        right: bounds.right - viewportRect.left,
        top: bounds.top - viewportRect.top,
        bottom: bounds.bottom - viewportRect.top,
        width: bounds.width,
        height: bounds.height
      };
    };
    const chromeRect = rect(chrome);
    const statusRect = rect(status);
    return {
      viewport: { width: viewport.clientWidth, height: viewport.clientHeight },
      chrome: chromeRect,
      content: rect(content),
      status: statusRect,
      statusContained: Boolean(chromeRect && statusRect &&
        statusRect.left >= chromeRect.left - 0.5 && statusRect.right <= chromeRect.right + 0.5 &&
        statusRect.top >= chromeRect.top - 0.5 && statusRect.bottom <= chromeRect.bottom + 0.5),
      measuredInset: Number(viewport.querySelector<HTMLElement>(".canvas-drawing-layer")?.dataset.canvasModeCropHeight ?? "NaN")
    };
  });

const pickBarLayoutMetrics = async (page: import("playwright").Page) =>
  page.locator(".canvas-mode-chrome .canvas-mode-status").evaluate(status => {
    const rect = status.getBoundingClientRect();
    const textElements = Array.from(status.querySelectorAll<HTMLElement>(
      ".canvas-mode-status-copy > strong, .canvas-mode-status-copy > small"
    ));
    const textLineCount = textElements.reduce((total, element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return total + Math.max(range.getClientRects().length, 1);
    }, 0);
    const childRows = [...new Set(Array.from(status.children).map(child =>
      Math.round(child.getBoundingClientRect().top * 2) / 2
    ))];
    return {
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
      textLineCount,
      childRows
    };
  });

const nearChromeCanonicalSeamAnchor = async (page: import("playwright").Page) => {
  const geometry = await canonicalChromeGeometry(page);
  expect(geometry.chrome, JSON.stringify(geometry)).not.toBeNull();
  expect(geometry.status, JSON.stringify(geometry)).not.toBeNull();
  expect(geometry.statusContained, JSON.stringify(geometry)).toBe(true);
  const seamVector = { x: 282, y: -164 };
  const seamLength = Math.hypot(seamVector.x, seamVector.y);
  const probeOffset = {
    x: (-seamVector.y / seamLength) * 3,
    y: (seamVector.x / seamLength) * 3
  };
  const probeStart = {
    x: geometry.viewport.width / 2 - 140 + probeOffset.x,
    y: geometry.viewport.height / 2 - 56 - probeOffset.y
  };
  const probeEnd = {
    x: geometry.viewport.width / 2 + 142 + probeOffset.x,
    y: geometry.viewport.height / 2 + 108 - probeOffset.y
  };
  const y = Math.max(probeStart.y + 4, geometry.chrome!.bottom + 4);
  expect(y, JSON.stringify({ geometry, probeStart, probeEnd })).toBeLessThan(probeEnd.y);
  const progress = (y - probeStart.y) / (probeEnd.y - probeStart.y);
  return { x: probeStart.x + progress * (probeEnd.x - probeStart.x), y };
};

const canonicalMarkAnchor = async (page: import("playwright").Page) => {
  const geometry = await canonicalChromeGeometry(page);
  return {
    x: geometry.viewport.width / 2 + 130,
    y: geometry.viewport.height / 2 + 105
  };
};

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

const assertActiveRowHitAccess = async (page: import("playwright").Page, selector: string) =>
  page.locator(selector).evaluate((popup) => {
    const row = popup.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row) return { matches: false, target: null };
    const rect = row.getBoundingClientRect();
    const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      matches: target?.closest('[role="treeitem"],[role="option"]') === row,
      target: target ? { tag: target.tagName, className: target.getAttribute("class"), role: target.getAttribute("role") } : null,
      row: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    };
  });

const treeRowAtLabel = async (
  page: import("playwright").Page,
  popupSelector: string,
  level: number,
  label: string
) => {
  const rows = page.locator(`${popupSelector} [role='treeitem'][aria-level='${level}']`);
  const index = await rows.evaluateAll((elements, expectedLabel) => elements.findIndex((element) =>
    element.querySelector("strong")?.textContent?.replace(/^[▸▾]\s*/, "").trim() === expectedLabel
  ), label);
  if (index < 0) {
    throw new Error(`Missing tree row ${JSON.stringify({ level, label, available: await rows.locator("strong").allTextContents() })}`);
  }
  return rows.nth(index);
};

const waitForMeasuredChrome = async (page: import("playwright").Page, height: number) => {
  await page.waitForFunction((expectedHeight) =>
    document.querySelector<HTMLElement>(".canvas-drawing-layer")?.dataset.canvasModeCropHeight === String(expectedHeight),
  height);
};

const waitForChromeMeasurementToMatchDom = async (page: import("playwright").Page) => {
  await page.waitForFunction(() => {
    const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
    const chrome = viewport?.querySelector<HTMLElement>(".canvas-mode-chrome");
    const measured = Number(viewport?.querySelector<HTMLElement>(".canvas-drawing-layer")?.dataset.canvasModeCropHeight ?? "NaN");
    return Number.isFinite(measured) && measured === (chrome?.getBoundingClientRect().height ?? 0);
  });
};

const waitForCanvasSize = async (page: import("playwright").Page, width: number, height: number) => {
  await page.waitForFunction((expectedSize) =>
    document.querySelector<HTMLElement>("[data-issue1899-canvas-size]")?.dataset.issue1899CanvasSize === expectedSize,
  width + "x" + height);
};

const waitForHostControlsSettled = async (page: import("playwright").Page) => {
  await page.evaluate(async () => {
    let previous = "";
    let stableFrames = 0;
    const deadline = performance.now() + 2_000;
    while (stableFrames < 3) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const viewport = document.querySelector<HTMLElement>(".canvas-viewport");
      const layerPanel = viewport?.querySelector<HTMLElement>(".canvas-layer-panel");
      const ribbon = viewport?.querySelector<HTMLElement>(".command-ribbon-layer > div");
      if (!layerPanel || !ribbon) throw new Error("VS Code host controls must be mounted before layout settles");
      const next = JSON.stringify({
        layer: {
          left: layerPanel.style.left,
          top: layerPanel.style.top,
          width: layerPanel.getBoundingClientRect().width,
          height: layerPanel.getBoundingClientRect().height
        },
        ribbon: {
          left: ribbon.style.left,
          top: ribbon.style.top,
          width: ribbon.getBoundingClientRect().width,
          height: ribbon.getBoundingClientRect().height
        }
      });
      stableFrames = next === previous ? stableFrames + 1 : 0;
      previous = next;
      if (performance.now() > deadline) throw new Error("VS Code host control positions did not settle within 2 seconds");
    }
  });
};

const hostControlSnapshot = async (page: import("playwright").Page) => {
  await waitForHostControlsSettled(page);
  return page.evaluate(() => {
  const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
  const layerPanel = viewport.querySelector<HTMLElement>(".canvas-layer-panel")!;
  const ribbonLayer = viewport.querySelector<HTMLElement>(".command-ribbon-layer")!;
  const ribbonPosition = ribbonLayer.firstElementChild as HTMLElement | null;
  const layerCheckbox = layerPanel.querySelector<HTMLInputElement>("input[type='checkbox']")!;
  const pointsButton = ribbonLayer.querySelector<HTMLButtonElement>("button[data-command-id='toggleCanvasPoints']")!;
  const modeStatus = viewport.querySelector<HTMLElement>(".canvas-mode-chrome .canvas-mode-status");
  const cancelButton = modeStatus
    ? Array.from(modeStatus.querySelectorAll<HTMLButtonElement>("button")).find(button =>
        ["Cancel", "キャンセル"].includes(button.textContent?.trim() ?? "")
      )
    : undefined;
  return {
    popupCount: viewport.querySelectorAll('[data-reference-pick-ui="true"] > .canvas-overlap-candidate-menu').length,
    layerVisibility: getComputedStyle(layerPanel).visibility,
    layerPointerEvents: getComputedStyle(layerPanel).pointerEvents,
    layerPosition: { left: layerPanel.style.left, top: layerPanel.style.top },
    layerChecked: layerCheckbox.checked,
    ribbonVisibility: getComputedStyle(ribbonLayer).visibility,
    ribbonPointerEvents: getComputedStyle(ribbonLayer).pointerEvents,
    ribbonPosition: ribbonPosition ? { left: ribbonPosition.style.left, top: ribbonPosition.style.top } : null,
    pointsPressed: pointsButton.getAttribute("aria-pressed"),
    modeStatusVisibility: modeStatus ? getComputedStyle(modeStatus).visibility : null,
    modeCancelDisabled: cancelButton?.disabled ?? true
  };
  });
};

type CanvasRelativePoint = { x: number; y: number };

const canonicalHostControlsSnapshot = async (page: import("playwright").Page) =>
  page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
    const viewportRect = viewport.getBoundingClientRect();
    const rect = (element: Element | null) => {
      if (!element) return null;
      const bounds = element.getBoundingClientRect();
      return {
        left: bounds.left - viewportRect.left,
        right: bounds.right - viewportRect.left,
        top: bounds.top - viewportRect.top,
        bottom: bounds.bottom - viewportRect.top,
        width: bounds.width,
        height: bounds.height
      };
    };
    const ribbons = Array.from(viewport.querySelectorAll<HTMLElement>(
      ".command-ribbon-layer .command-ribbon[data-ribbon-id]"
    )).map(ribbon => {
      const button = ribbon.querySelector<HTMLButtonElement>("button:not(:disabled)");
      const buttonRect = button?.getBoundingClientRect();
      const buttonHit = buttonRect
        ? document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2)
        : null;
      return {
        id: ribbon.dataset.ribbonId ?? "",
        rect: rect(ribbon),
        visibility: getComputedStyle(ribbon).visibility,
        buttonCount: ribbon.querySelectorAll("button:not(:disabled)").length,
        representativeButtonHitAccess: Boolean(button && buttonHit?.closest("button") === button)
      };
    });
    const layerPanel = viewport.querySelector<HTMLElement>(".canvas-layer-panel");
    const layerCheckbox = layerPanel?.querySelector<HTMLInputElement>("input[type='checkbox']");
    const layerRect = layerCheckbox?.getBoundingClientRect();
    const layerHit = layerRect
      ? document.elementFromPoint(layerRect.left + layerRect.width / 2, layerRect.top + layerRect.height / 2)
      : null;
    return {
      viewport: rect(viewport),
      modeChrome: rect(viewport.querySelector(".canvas-mode-chrome")),
      session: window.issue1899Fixture.sessionIdentity(),
      ribbons,
      ribbonLayerVisibility: getComputedStyle(viewport.querySelector<HTMLElement>(".command-ribbon-layer")!).visibility,
      layers: {
        rect: rect(layerPanel),
        visibility: layerPanel ? getComputedStyle(layerPanel).visibility : null,
        checkboxRect: rect(layerCheckbox ?? null),
        checkboxHitAccess: Boolean(layerCheckbox && layerHit === layerCheckbox)
      },
      popupCount: viewport.querySelectorAll("[data-reference-pick-ui='true'] > .canvas-overlap-candidate-menu").length
    };
  });

const assertCanonicalHostControlsUsable = async (page: import("playwright").Page) => {
  const controls = await canonicalHostControlsSnapshot(page);
  expect(controls.popupCount, JSON.stringify(controls)).toBe(0);
  expect(controls.ribbons.map(ribbon => ribbon.id).sort(), JSON.stringify(controls)).toEqual([
    "display", "grid", "viewport"
  ]);
  expect(controls.ribbonLayerVisibility, JSON.stringify(controls)).toBe("visible");
  for (const ribbon of controls.ribbons) {
    expect(ribbon.visibility, JSON.stringify(controls)).toBe("visible");
    expect(ribbon.buttonCount, JSON.stringify(controls)).toBeGreaterThan(0);
    expect(ribbon.representativeButtonHitAccess, JSON.stringify(controls)).toBe(true);
  }
  expect(controls.layers.visibility, JSON.stringify(controls)).toBe("visible");
  expect(controls.layers.checkboxHitAccess, JSON.stringify(controls)).toBe(true);
  return controls;
};

const canvasInteractionDiagnostics = async (
  page: import("playwright").Page,
  canvasPoint: CanvasRelativePoint
) => page.evaluate(({ x, y }) => {
  const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
  const viewportRect = viewport.getBoundingClientRect();
  const clientPoint = { x: viewportRect.left + x, y: viewportRect.top + y };
  const target = document.elementFromPoint(clientPoint.x, clientPoint.y);
  const drawingSurface = viewport.querySelector<HTMLElement>(".canvas-drawing-layer");
  const modeChrome = viewport.querySelector<HTMLElement>(".canvas-mode-chrome");
  const modeStatus = viewport.querySelector<HTMLElement>(".canvas-mode-status");
  const describe = (element: Element | null) => {
    if (!element) return null;
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName,
      id: element.id,
      className: element.getAttribute("class"),
      role: element.getAttribute("role"),
      text: element.textContent?.trim().slice(0, 80) ?? "",
      rect: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width, height: bounds.height },
      visibility: style.visibility,
      pointerEvents: style.pointerEvents,
      zIndex: style.zIndex,
      html: element.outerHTML.slice(0, 240)
    };
  };
  const popupSelectors = [
    ".reference-pick-candidate-tree",
    ".reference-pick-candidate-menu",
    ".reference-pick-numeric-property-menu"
  ];
  const popups = popupSelectors.flatMap(selector => Array.from(document.querySelectorAll<HTMLElement>(selector))
    .map(popup => ({ selector, ...describe(popup)! })));
  const path: Element[] = [];
  for (let current = target; current; current = current.parentElement) path.push(current);
  const chromeRect = modeChrome?.getBoundingClientRect();
  const statusRect = modeStatus?.getBoundingClientRect();
  const session = window.issue1899Fixture.sessionIdentity();
  return {
    canvasPoint: { x, y },
    clientPoint,
    viewport: describe(viewport),
    drawingSurface: describe(drawingSurface),
    target: describe(target),
    targetInsideDrawingSurface: Boolean(target && drawingSurface?.contains(target)),
    targetInsideRibbon: Boolean(target?.closest(".command-ribbon-layer")),
    targetInsideLayers: Boolean(target?.closest(".canvas-layer-panel")),
    targetInsideModeChrome: Boolean(target?.closest(".canvas-mode-chrome")),
    modeStatusContainedInChrome: Boolean(chromeRect && statusRect &&
      statusRect.left >= chromeRect.left - 0.5 && statusRect.right <= chromeRect.right + 0.5 &&
      statusRect.top >= chromeRect.top - 0.5 && statusRect.bottom <= chromeRect.bottom + 0.5),
    targetPath: path.slice(0, 8).map(element => ({ tag: element.tagName, className: element.getAttribute("class") })),
    controls: {
      modeChrome: describe(viewport.querySelector(".canvas-mode-chrome")),
      modeChromeContent: describe(viewport.querySelector("[data-issue1899-chrome-content]")),
      modeStatus: describe(modeStatus),
      ribbonLayer: describe(viewport.querySelector(".command-ribbon-layer")),
      ribbons: Array.from(viewport.querySelectorAll<HTMLElement>(".command-ribbon-layer .command-ribbon[data-ribbon-id]"))
        .map(ribbon => ({ id: ribbon.dataset.ribbonId, ...describe(ribbon)! })),
      layers: describe(viewport.querySelector(".canvas-layer-panel"))
    },
    session,
    hoverEvents: window.issue1899Fixture.pointerHoverEvents.slice(-8),
    popupState: {
      scenario: document.querySelector<HTMLElement>("[data-issue1899-scenario]")?.dataset.issue1899Scenario ?? null,
      count: popups.length,
      popups
    }
  };
}, canvasPoint);

const openCanonicalCandidatePopup = async (
  page: import("playwright").Page,
  session: VscodeReferencePickCanvasSession,
  popupSelector: string,
  canvasPoint: CanvasRelativePoint,
  expectedHoverBase?: string
) => {
  const expectedCandidateIds = expectedHoverBase
    ? session.candidates.filter(candidate => candidate.options.some(option =>
        option.kind === "geometry" && option.reference.base === expectedHoverBase
      )).map(candidate => candidate.elementId)
    : session.candidates.map(candidate => candidate.elementId);
  expect(expectedCandidateIds.length, `canonical session omitted hover candidate ${expectedHoverBase ?? "identity"}`)
    .toBeGreaterThan(0);
  const controlsBefore = await assertCanonicalHostControlsUsable(page);
  const initial = await canvasInteractionDiagnostics(page, canvasPoint);
  expect(initial.session.requestId, JSON.stringify(initial)).toBe(session.request.requestId);
  expect(initial.session.candidateElementIds, JSON.stringify(initial)).toEqual(session.candidates.map(candidate => candidate.elementId));
  expect(initial.modeStatusContainedInChrome, JSON.stringify(initial)).toBe(true);
  expect(initial.targetInsideDrawingSurface, JSON.stringify(initial)).toBe(true);
  expect(initial.targetInsideRibbon, JSON.stringify(initial)).toBe(false);
  expect(initial.targetInsideLayers, JSON.stringify(initial)).toBe(false);
  expect(initial.targetInsideModeChrome, JSON.stringify(initial)).toBe(false);
  await page.evaluate(() => window.issue1899Fixture.clearPointerHoverEvents());

  await page.mouse.move(initial.clientPoint.x, initial.clientPoint.y);
  try {
    await page.waitForFunction(({ requestId, candidateIds }) => {
      const fixture = window.issue1899Fixture;
      const current = fixture.sessionIdentity();
      return current.requestId === requestId && candidateIds.every(candidateId => current.candidateElementIds.includes(candidateId)) &&
        fixture.pointerHoverEvents.some(event => event.requestId === requestId &&
          event.candidateElementId !== null && candidateIds.includes(event.candidateElementId));
    }, { requestId: session.request.requestId, candidateIds: expectedCandidateIds });
  } catch (cause) {
    const diagnostics = await canvasInteractionDiagnostics(page, canvasPoint);
    throw new Error(`Reference Pick hover readiness failed: ${JSON.stringify(diagnostics)}`, { cause });
  }

  const ready = await canvasInteractionDiagnostics(page, canvasPoint);
  const observedHover = ready.hoverEvents.find(event => event.requestId === session.request.requestId &&
    event.candidateElementId !== null && expectedCandidateIds.includes(event.candidateElementId));
  expect(ready.session.requestId, JSON.stringify(ready)).toBe(session.request.requestId);
  expect(observedHover, JSON.stringify(ready)).toBeDefined();
  if (expectedHoverBase) expect(observedHover?.reference?.base, JSON.stringify(ready)).toBe(expectedHoverBase);
  expect(ready.popupState.count, JSON.stringify(ready)).toBe(0);
  expect(ready.targetInsideDrawingSurface, JSON.stringify(ready)).toBe(true);
  expect(ready.targetInsideRibbon, JSON.stringify(ready)).toBe(false);
  expect(ready.targetInsideLayers, JSON.stringify(ready)).toBe(false);
  expect(ready.targetInsideModeChrome, JSON.stringify(ready)).toBe(false);

  await page.mouse.click(ready.clientPoint.x, ready.clientPoint.y);
  try {
    await page.locator(popupSelector).waitFor();
  } catch (cause) {
    const diagnostics = await canvasInteractionDiagnostics(page, canvasPoint);
    throw new Error(`Reference Pick popup did not open at ${JSON.stringify(canvasPoint)}: ${JSON.stringify(diagnostics)}`, { cause });
  }
  return {
    controlsBefore,
    inputDiagnostics: ready,
    diagnostics: await canvasInteractionDiagnostics(page, canvasPoint)
  };
};

const assertPopupControlsSuppressed = async (page: import("playwright").Page) => {
  const state = await hostControlSnapshot(page);
  expect(state.popupCount).toBe(1);
  expect(state.layerVisibility).toBe("hidden");
  expect(state.layerPointerEvents).toBe("none");
  expect(state.ribbonVisibility).toBe("hidden");
  expect(state.ribbonPointerEvents).toBe("none");
  expect(state.modeStatusVisibility).toBe("visible");
  expect(state.modeCancelDisabled).toBe(false);
  return state;
};

const assertPopupControlsRestored = async (
  page: import("playwright").Page,
  previous?: Awaited<ReturnType<typeof hostControlSnapshot>>
) => {
  const state = await hostControlSnapshot(page);
  expect(state.popupCount).toBe(0);
  expect(state.layerVisibility).toBe("visible");
  expect(state.ribbonVisibility).toBe("visible");
  const controls = await Promise.all([
    page.getByRole("checkbox", { name: "Show layer default" }).evaluate(control => {
      const rect = control.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === control;
    }),
    page.locator(".command-ribbon-layer button[data-command-id='toggleCanvasPoints']").evaluate(control => {
      const rect = control.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest("button") === control;
    })
  ]);
  expect(controls).toEqual([true, true]);
  if (previous) {
    expect(state.layerPosition).toEqual(previous.layerPosition);
    expect(state.ribbonPosition).toEqual(previous.ribbonPosition);
    expect(state.layerChecked).toBe(previous.layerChecked);
    expect(state.pointsPressed).toBe(previous.pointsPressed);
  }
  return state;
};

describe("#2406 compact native-style Canvas ribbons", () => {
  it.each([600, 350, 300])("keeps one row of readable viewport values and equal ribbon heights at %ipx", async width => {
    const { page } = await mountCanvas(width, 400);
    try {
      await page.evaluate(() => {
        document.body.classList.add("vscode-canvas-webview");
        window.issue1899Fixture.setStatusProfile("production");
      });
      const metrics = await page.evaluate(() => {
        const ribbon = (id: string) => document.querySelector<HTMLElement>(`[data-ribbon-id="${id}"]`)!;
        const viewport = ribbon("viewport");
        const values = [...viewport.querySelectorAll("output")];
        const tops = values.map(value => value.getBoundingClientRect().top);
        const label = viewport.querySelector(".command-ribbon-value-field-label");
        return {
          ribbonWidth: viewport.getBoundingClientRect().width,
          ribbonRight: viewport.getBoundingClientRect().right,
          canvasRight: viewport.closest(".canvas-viewport")!.getBoundingClientRect().right,
          valuesInside: values.every(value => {
            const range = document.createRange();
            range.selectNodeContents(value);
            const rect = range.getBoundingClientRect();
            const clip = viewport.closest(".canvas-viewport")!.getBoundingClientRect();
            return rect.left >= clip.left && rect.right <= clip.right;
          }),
          controlReachable: [...viewport.querySelectorAll("button")].every(button => {
            const bounds = button.getBoundingClientRect();
            const clip = viewport.closest(".canvas-viewport")!.getBoundingClientRect();
            const x = (Math.max(bounds.left, clip.left) + Math.min(bounds.right, clip.right)) / 2;
            const y = bounds.top + bounds.height / 2;
            return button.contains(document.elementFromPoint(x, y));
          }),
          heights: ["viewport", "display", "grid"].map(id => ribbon(id).getBoundingClientRect().height),
          buttonHeight: ribbon("display").querySelector("button.command-ribbon-button")!.getBoundingClientRect().height,
          tops,
          text: values.map(value => value.textContent),
          zoomLabel: label?.textContent,
          labelledDisplay: ribbon("display").querySelectorAll(".command-ribbon-button.has-label").length,
          grid: ribbon("grid").textContent
        };
      });
      expect(metrics.text).toEqual(["100%", "—", "—"]);
      expect.soft(metrics.zoomLabel).toBe("");
      expect.soft(metrics.labelledDisplay).toBe(0);
      expect.soft(metrics.grid).toContain("10 mm");
      expect.soft(metrics.grid).toContain("×5");
      expect.soft(Math.max(...metrics.tops) - Math.min(...metrics.tops)).toBeLessThanOrEqual(1);
      expect.soft(Math.max(...metrics.heights) - Math.min(...metrics.heights), JSON.stringify(metrics)).toBeLessThanOrEqual(1);
      // Existing clamp allows some border overflow at 300px; keep the rail
      // narrower than measured Base (338.48px) and prove actual access.
      if (width === 300) expect(metrics.ribbonWidth).toBeLessThan(338.48);
      else expect(metrics.ribbonRight).toBeLessThanOrEqual(metrics.canvasRight);
      expect(metrics.valuesInside).toBe(true);
      expect(metrics.controlReachable).toBe(true);
      expect(metrics.heights[0]).toBeCloseTo(metrics.buttonHeight + 2, 0);
    } finally {
      await page.close();
    }
  }, 30_000);

  it.each([600, 350, 300])("updates long pointer coordinates and zoom without shifting controls at %ipx", async width => {
    const { page } = await mountCanvas(width, 400);
    try {
      await page.evaluate(() => {
        document.body.classList.add("vscode-canvas-webview");
        window.issue1899Fixture.setStatusProfile("production");
      });
      const viewport = await page.locator(".canvas-viewport").boundingBox();
      if (!viewport) throw new Error("Missing Canvas viewport");
      const ribbon = page.locator('[data-ribbon-id="viewport"]');
      const values = () => ribbon.locator("output").allTextContents();
      await expect.poll(values).toEqual(["100%", "—", "—"]);
      const zoomIn = ribbon.locator('[data-command-id="zoomInCanvas"]');
      const before = await zoomIn.boundingBox();
      await page.mouse.move(viewport.x + width / 2 - 120, viewport.y + 320);
      await expect.poll(values).toEqual(["100%", "-120.0", "-120.0"]);
      await page.evaluate(() => window.issue1899Fixture.setViewport({ panX: 20300, panY: 10100, zoom: 2 }));
      await expect.poll(values).toEqual(["200%", "-10210.0", "4990.0"]);
      expect((await zoomIn.boundingBox())?.x).toBeCloseTo(before!.x, 0);
      expect(await ribbon.locator("output").evaluateAll(outputs => outputs.every(output => {
        const range = document.createRange();
        range.selectNodeContents(output);
        const text = range.getBoundingClientRect();
        const clip = output.closest(".canvas-viewport")!.getBoundingClientRect();
        return text.left >= clip.left && text.right <= clip.right;
      }))).toBe(true);
      await page.evaluate(() => window.issue1899Fixture.setViewport({ panX: 20, panY: 10, zoom: 20 }));
      await expect.poll(values).toEqual(["2000%", "-7.0", "-5.5"]);
      expect((await zoomIn.boundingBox())?.x).toBeCloseTo(before!.x, 0);
      await page.mouse.move(viewport.x + width + 10, viewport.y + 320);
      await expect.poll(values).toEqual(["2000%", "—", "—"]);
    } finally {
      await page.close();
    }
  }, 30_000);

  it.each(["en", "ja-JP"] as const)("shows localized %s state on hover and focus for every Display toggle", async locale => {
    const { page } = await mountCanvas(600, 400);
    try {
      await page.evaluate(presentation => {
        document.body.classList.add("vscode-canvas-webview");
        window.issue1899Fixture.setRibbonStrings(presentation);
      }, webviewPresentationFor(locale));
      const display = page.locator('[data-ribbon-id="display"]');
      const cases = [
        ["toggleCanvasPoints", "Points", "点", true],
        ["toggleCanvasPointNames", "Point Names", "点名", false],
        ["toggleCanvasGeometryNames", "Geometry Names", "図形名", false],
        ["toggleCanvasDirectionArrows", "Direction", "方向", true]
      ] as const;
      const stateFor = (on: boolean) => locale === "en" ? (on ? "State: On" : "State: Off") : (on ? "状態: オン" : "状態: オフ");
      let previous = display.locator(".command-ribbon-handle");
      for (const [id, en, ja, initiallyOn] of cases) {
        const label = locale === "en" ? en : ja;
        const button = display.getByRole("button", { name: label, exact: true });
        const tooltip = display.locator(`[data-command-id="${id}"] + [role="tooltip"]`);
        const visibleState = async (on: boolean) => {
          await expect.poll(() => tooltip.evaluate(node => getComputedStyle(node).opacity)).toBe("1");
          expect(await tooltip.textContent()).toMatch(new RegExp(`^${label}: .+ ${stateFor(on)}$`));
        };
        expect(await button.getAttribute("aria-pressed")).toBe(String(initiallyOn));
        expect(await button.textContent()).toBe("");
        await button.hover();
        await visibleState(initiallyOn);
        await page.mouse.move(590, 380);
        await previous.focus();
        await page.keyboard.press("Tab");
        expect(await button.evaluate(node => node === document.activeElement)).toBe(true);
        await visibleState(initiallyOn);
        await page.keyboard.press("Space");
        await expect.poll(() => button.getAttribute("aria-pressed")).toBe(String(!initiallyOn));
        await button.hover();
        await visibleState(!initiallyOn);
        await button.click();
        await expect.poll(() => button.getAttribute("aria-pressed")).toBe(String(initiallyOn));
        previous = button;
      }
    } finally {
      await page.close();
    }
  }, 30_000);
});

describe("Issue #1899 actual-browser popup layout", () => {
  it("compiles the combined legal fixture and obtains candidates through the canonical Pick owners", () => {
    const fixture = compileCombinedFixture();
    const references = fixture.browseCandidates.flatMap(candidate => candidate.options.map(option => ({
      candidateElementId: candidate.elementId,
      label: option.label,
      base: option.reference.base,
      occurrenceIndex: option.reference.occurrenceIndex
    })));
    expect(fixture.compiled.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(fixture.evaluation.errors).toEqual([]);
    expect(references.map(({ base }) => base)).toEqual(expect.arrayContaining([
      "A", "B", "C", "Front::Seam", "Back::Seam", "Arch", "Mark"
    ]));
    expect([...new Set(references.filter(({ base, occurrenceIndex }) => base === "Mark" && occurrenceIndex !== undefined)
      .map(({ occurrenceIndex }) => occurrenceIndex))].sort()).toEqual([0, 1, 2]);
    expect(fixture.target).toMatchObject({ sourceAnchor: expect.any(Object) });
    expect(fixture.targetBoundSession.target).toEqual(fixture.target);
    expect(fixture.targetBoundSession.candidates.flatMap(candidate => candidate.options.map(option => option.reference.base)))
      .toContain("Front::Seam");
    expect(fixture.sharedTreeSession.target).toBeNull();
  });

  it("#2087 bounds and scrolls the conversion overlap popup in the real narrow Canvas", async () => {
    const source = ["nui 1", "point Target = coordinate(x: 0, y: 0)",
      ...Array.from({ length: 16 }, (_, index) =>
        "point Base" + index + "WithAnIntentionallyLongLegiblePatternPointName = coordinate(x: 96, y: -12)")].join("\n");
    const compiled = compileFreshCanonicalText(source);
    if (compiled.status === "fatal") throw new Error("bad conversion fixture");
    expect(compiled.diagnostics).toEqual([]);
    const elements = compiled.doc.document.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex }));
    expect(evaluation.errors).toEqual([]);
    const { page } = await mountCanvas(272, 200);
    try {
      await page.evaluate(payload => {
        window.issue1899Fixture.setViewport({ panX: 0, panY: 0, zoom: 1 });
        window.issue1899Fixture.setChromeHeight(48);
        window.issue1899Fixture.installConversion(payload);
      }, { elements, geometry: [...evaluation.computedGeometry] });
      await waitForChromeMeasurementToMatchDom(page);
      const viewport = page.locator(".canvas-viewport");
      await viewport.click({ position: { x: 232, y: 112 } });
      const popup = page.locator(".conversion-point-candidate-menu");
      await popup.waitFor({ state: "visible" });
      expect(await popup.getByRole("option").count()).toBe(16);
      const metrics = await popup.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const shell = element.closest(".canvas-viewport")!.getBoundingClientRect();
        const chrome = element.closest(".canvas-viewport")!.querySelector(".canvas-mode-chrome")!.getBoundingClientRect();
        return { left: bounds.left - shell.left, right: shell.right - bounds.right,
          top: bounds.top - chrome.bottom, bottom: shell.bottom - bounds.bottom,
          scrollHeight: element.scrollHeight, height: element.clientHeight };
      });
      expect(metrics.left).toBeGreaterThanOrEqual(7);
      expect(metrics.right).toBeGreaterThanOrEqual(7);
      expect(metrics.top).toBeGreaterThanOrEqual(7);
      expect(metrics.bottom).toBeGreaterThanOrEqual(7);
      expect(metrics.scrollHeight).toBeGreaterThan(metrics.height);
      const active = await popup.getAttribute("aria-activedescendant");
      const box = await popup.boundingBox();
      if (!box) throw new Error("missing measured popup box");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 108);
      await page.waitForFunction(() =>
        (document.querySelector(".conversion-point-candidate-menu")?.scrollTop ?? 0) > 0);
      expect(await popup.getAttribute("aria-activedescendant")).toBe(active);
      expect(await page.evaluate(() => window.issue1899Fixture.selectedProperties)).toEqual([]);
      const last = popup.getByRole("option").last();
      const lastName = (await last.locator("strong").textContent())?.trim();
      const lastElement = elements.find(element => element.name === lastName);
      expect(lastElement).toBeDefined();
      await last.click();
      await popup.waitFor({ state: "hidden" });
      expect(await viewport.evaluate(element => element === document.activeElement)).toBe(true);
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([
        expect.objectContaining({ pickedPointCandidateElementId: lastElement!.id,
          pickedPointAnchor: { mode: "reference", pointId: lastElement!.id } })
      ]);
    } catch (error) {
      const state = await page.locator(".canvas-viewport").evaluate(element => ({
        className: element.className,
        modeHeight: element.querySelector<HTMLElement>(".canvas-drawing-layer")?.dataset.canvasModeCropHeight,
        hits: [...element.querySelectorAll(".overlay-point-pick-candidate, .overlay-draggable-point")].slice(0, 4)
          .map(hit => hit.outerHTML),
        popup: element.querySelector(".conversion-point-candidate-menu")?.outerHTML.slice(0, 400)
      }));
      throw new Error(JSON.stringify(state), { cause: error });
    } finally {
      await page.close();
    }
  }, 20_000);

  it("tracks the production Pick bar's natural wrapping height while a candidate popup is open", async () => {
    const fixture = compileCombinedFixture();
    const { page } = await mountCanvas(560, 400);
    try {
      await page.setViewportSize({ width: 600, height: 400 });
      await page.evaluate(payload => window.issue1899Fixture.installCanonicalLayoutFixture(payload), browserPayloadFor(fixture));
      await page.evaluate(() => window.issue1899Fixture.setScenario("legalTargetBound"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='legalTargetBound']") !== null);
      await page.evaluate(() => window.issue1899Fixture.setStatusProfile("production"));
      await waitForChromeMeasurementToMatchDom(page);

      const wideChrome = await canonicalChromeGeometry(page);
      const wideBar = await pickBarLayoutMetrics(page);
      expect(wideChrome.statusContained, JSON.stringify(wideChrome)).toBe(true);
      expect(await page.locator(".canvas-mode-chrome [data-reference-pick-ui='true'] .canvas-mode-status").count()).toBe(1);
      const sessionBefore = await page.evaluate(() => window.issue1899Fixture.sessionIdentity());
      const controlsBeforePopup = await hostControlSnapshot(page);
      await assertCanonicalHostControlsUsable(page);
      const opening = await openCanonicalCandidatePopup(
        page,
        fixture.targetBoundSession,
        ".reference-pick-candidate-menu",
        await nearChromeCanonicalSeamAnchor(page),
        "Probe"
      );
      expect(opening.inputDiagnostics.target.tag).toBe("polyline");
      expect(opening.inputDiagnostics.targetInsideDrawingSurface).toBe(true);

      const activeRowSelector = ".reference-pick-candidate-menu [role='option'][aria-selected='true']";
      const activeCandidateBefore = await page.locator(activeRowSelector).evaluate(row => ({
        text: row.textContent?.trim() ?? "",
        level: row.getAttribute("aria-level"),
        attributes: Array.from(row.attributes).map(attribute => [attribute.name, attribute.value])
      }));
      const pickBarCancel = page.getByRole("button", { name: "キャンセル" });
      expect(await pickBarCancel.isVisible()).toBe(true);
      expect(await pickBarCancel.isEnabled()).toBe(true);
      expect(await pickBarCancel.evaluate(control => {
        const rect = control.getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest("button") === control;
      })).toBe(true);

      await page.evaluate(() => {
        (document.getElementById("canvas-root") as HTMLElement).style.width = "320px";
      });
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".canvas-viewport")?.clientWidth === 320);
      await waitForCanvasSize(page, 320, 400);
      await waitForChromeMeasurementToMatchDom(page);
      const narrowChrome = await canonicalChromeGeometry(page);
      const narrowBar = await pickBarLayoutMetrics(page);
      expect(narrowChrome.statusContained, JSON.stringify(narrowChrome)).toBe(true);
      expect(narrowBar.rect.height, JSON.stringify({ wideBar, narrowBar, wideChrome, narrowChrome }))
        .toBeGreaterThanOrEqual(wideBar.rect.height);
      expect(narrowBar.childRows.length, JSON.stringify({ wideBar, narrowBar }))
        .toBeGreaterThanOrEqual(wideBar.childRows.length);

      const narrowPopup = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(narrowPopup.topInset).toBe(narrowChrome.chrome!.height);
      expect(narrowPopup.topInset).toBeGreaterThanOrEqual(wideChrome.chrome!.height);
      assertContained(narrowPopup, 320, 400, narrowChrome.chrome!.height);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      const narrowActiveRowHit = await assertActiveRowHitAccess(page, ".reference-pick-candidate-menu");
      expect(narrowActiveRowHit.matches, JSON.stringify(narrowActiveRowHit)).toBe(true);
      expect(await page.locator(activeRowSelector).evaluate(row => ({
        text: row.textContent?.trim() ?? "",
        level: row.getAttribute("aria-level"),
        attributes: Array.from(row.attributes).map(attribute => [attribute.name, attribute.value])
      }))).toEqual(activeCandidateBefore);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionIdentity())).toEqual(sessionBefore);
      const suppressedAtNarrowWidth = await assertPopupControlsSuppressed(page);
      expect(suppressedAtNarrowWidth.modeStatusVisibility).toBe("visible");

      await page.evaluate(() => {
        (document.getElementById("canvas-root") as HTMLElement).style.width = "560px";
      });
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".canvas-viewport")?.clientWidth === 560);
      await waitForCanvasSize(page, 560, 400);
      await waitForChromeMeasurementToMatchDom(page);
      const recoveredChrome = await canonicalChromeGeometry(page);
      const recoveredBar = await pickBarLayoutMetrics(page);
      expect(recoveredChrome.statusContained, JSON.stringify(recoveredChrome)).toBe(true);
      expect(recoveredBar.rect.height).toBeCloseTo(wideBar.rect.height, 1);
      expect(recoveredChrome.chrome!.height).toBeCloseTo(wideChrome.chrome!.height, 1);

      const recoveredPopup = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(recoveredPopup.topInset).toBe(recoveredChrome.chrome!.height);
      assertContained(recoveredPopup, 560, 400, recoveredChrome.chrome!.height);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      const recoveredActiveRowHit = await assertActiveRowHitAccess(page, ".reference-pick-candidate-menu");
      expect(recoveredActiveRowHit.matches, JSON.stringify(recoveredActiveRowHit)).toBe(true);
      expect(await page.locator(activeRowSelector).evaluate(row => ({
        text: row.textContent?.trim() ?? "",
        level: row.getAttribute("aria-level"),
        attributes: Array.from(row.attributes).map(attribute => [attribute.name, attribute.value])
      }))).toEqual(activeCandidateBefore);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionIdentity())).toEqual(sessionBefore);
      await assertPopupControlsSuppressed(page);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      await assertPopupControlsRestored(page, controlsBeforePopup);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionIdentity())).toEqual(sessionBefore);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
      console.info(`[Issue #1899] natural Pick bar geometry: ${JSON.stringify({
        sessionRequestId: opening.diagnostics.session.requestId,
        openingClientPoint: opening.inputDiagnostics.clientPoint,
        openingTarget: {
          tag: opening.inputDiagnostics.target.tag,
          className: opening.inputDiagnostics.target.className,
          rect: opening.inputDiagnostics.target.rect
        },
        observedHover: opening.inputDiagnostics.hoverEvents.at(-1),
        wide: { chrome: wideChrome.chrome, content: wideChrome.content, status: wideChrome.status, bar: wideBar },
        narrow: { chrome: narrowChrome.chrome, content: narrowChrome.content, status: narrowChrome.status, bar: narrowBar },
        recovered: { chrome: recoveredChrome.chrome, content: recoveredChrome.content, status: recoveredChrome.status, bar: recoveredBar }
      })}`);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("isolated shared reference tree and actual target-bound popup preserve edge access and Canvas selection", async () => {
    const fixture = compileCombinedFixture();
    const { page } = await mountCanvas(320, 400);
    try {
      await page.evaluate(() => document.body.classList.add("vscode-canvas-webview"));
      await page.setViewportSize({ width: 320, height: 400 });
      await page.evaluate(payload => window.issue1899Fixture.installCanonicalLayoutFixture(payload), browserPayloadFor(fixture));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='sharedTreeLayout']") !== null);
      await waitForChromeMeasurementToMatchDom(page);
      expect(await page.locator(".canvas-display-controls").count()).toBe(0);
      const layerControl = page.getByRole("checkbox", { name: "Show layer default" });
      const ribbonControl = page.locator(".command-ribbon[data-ribbon-id='display'] button[data-command-id='toggleCanvasPoints']");
      await layerControl.waitFor();
      await ribbonControl.waitFor();
      const hostControlBoxes = await Promise.all([layerControl.boundingBox(), ribbonControl.boundingBox()]);
      expect(hostControlBoxes.every(Boolean)).toBe(true);
      const initialChrome = await canonicalChromeGeometry(page);
      expect(initialChrome.statusContained, JSON.stringify(initialChrome)).toBe(true);
      const controlsAtNaturalChromeHeight = await canonicalHostControlsSnapshot(page);
      expect(controlsAtNaturalChromeHeight.layers.checkboxRect!.top)
        .toBeGreaterThanOrEqual(initialChrome.chrome!.bottom);
      expect(controlsAtNaturalChromeHeight.ribbons.find(ribbon => ribbon.id === "display")!.rect!.top)
        .toBeGreaterThanOrEqual(initialChrome.chrome!.bottom);
      const hostControlHitAccess = await Promise.all([
        layerControl.evaluate((control) => {
          const rect = control.getBoundingClientRect();
          return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === control;
        }),
        ribbonControl.evaluate((control) => {
          const rect = control.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return {
            matches: hit?.closest("button") === control,
            control: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
            hit: hit ? { tag: hit.tagName, className: (hit as HTMLElement).className, html: hit.outerHTML } : null,
            hitStack: document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
              .slice(0, 5).map(element => ({ tag: element.tagName, className: (element as HTMLElement).className }))
          };
        })
      ]);
      expect(hostControlHitAccess[0]).toBe(true);
      expect(hostControlHitAccess[1], JSON.stringify({
        hitAccess: hostControlHitAccess[1],
        measuredControls: controlsAtNaturalChromeHeight,
        chrome: initialChrome
      })).toMatchObject({ matches: true });
      await layerControl.click();
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([null]);
      await ribbonControl.click();
      expect(await page.evaluate(() => window.issue1899Fixture.layerToggleActivations)).toEqual([fixture.layerPresentation.layers[0]?.id]);
      expect(await page.evaluate(() => window.issue1899Fixture.ribbonCommandActivations)).toEqual(["toggleCanvasPoints"]);
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([null, null]);
      expect(await page.evaluate(() => ({
        canvasSelections: window.issue1899Fixture.canvasSelections,
        history: window.issue1899Fixture.canvasHistoryEvents,
        requestId: window.issue1899Fixture.sessionRequestId()
      }))).toEqual({ canvasSelections: [], history: [], requestId: 1899 });
      // Restore the visible layer before testing live hit eligibility.
      await layerControl.click();
      const controlsBeforePopup = await assertPopupControlsRestored(page);
      const frontCandidate = fixture.sharedTreeSession.candidates.find(candidate => candidate.options.some(option =>
        option.kind === "geometry" && option.reference.base === "Front::Seam"
      ));
      if (!frontCandidate) throw new Error("shared layout inventory omitted Front::Seam");
      const activePopup = ".reference-pick-candidate-tree";
      const activePopupLocator = page.locator(activePopup);

      await openCanonicalCandidatePopup(
        page, fixture.sharedTreeSession, activePopup, await nearChromeCanonicalSeamAnchor(page), "Probe"
      );
      const seamTree = page.locator(activePopup);
      const browsePopupControls = await assertPopupControlsSuppressed(page);
      expect(browsePopupControls.layerPosition).toEqual(controlsBeforePopup.layerPosition);
      expect(browsePopupControls.ribbonPosition).toEqual(controlsBeforePopup.ribbonPosition);
      expect(browsePopupControls.layerChecked).toBe(controlsBeforePopup.layerChecked);
      expect(browsePopupControls.pointsPressed).toBe(controlsBeforePopup.pointsPressed);
      const hiddenControlsHitAccess = await page.evaluate(() => {
        const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
        const layer = viewport.querySelector<HTMLElement>(".canvas-layer-panel input")!;
        const ribbon = viewport.querySelector<HTMLElement>(".command-ribbon-layer button[data-command-id='toggleCanvasPoints']")!;
        const hitsControl = (control: HTMLElement) => {
          const rect = control.getBoundingClientRect();
          return Boolean(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
            ?.closest(".canvas-layer-panel, .command-ribbon-layer"));
        };
        return { layer: hitsControl(layer), ribbon: hitsControl(ribbon) };
      });
      expect(hiddenControlsHitAccess).toEqual({ layer: false, ribbon: false });
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".canvas-layer-panel, .command-ribbon-layer")))).toBe(false);
      expect(await page.locator(".canvas-mode-chrome .canvas-mode-status").isVisible()).toBe(true);
      const pickBarCancel = page.getByRole("button", { name: "Cancel" });
      expect(await pickBarCancel.isEnabled()).toBe(true);
      expect(await pickBarCancel.evaluate((control) => {
        const rect = control.getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest("button") === control;
      })).toBe(true);
      let measured = await popupMetrics(page, activePopup);
      assertContained(measured, 320, 400, measured.topInset);
      expect(measured.left).toBeGreaterThanOrEqual(8);
      expect(measured.top).toBeGreaterThanOrEqual(measured.topInset + 8 - 0.01);
      const seamRootLabels = await seamTree.locator("[role='treeitem'][aria-level='1'] strong").allTextContents();
      expect(seamRootLabels.some(label => label.includes("Front")),JSON.stringify(seamRootLabels)).toBe(true);
      expect(seamRootLabels.some(label => label.includes("Back"))).toBe(true);
      expect(await assertActiveRowVisibleInPopup(page, activePopup)).toBe(true);
      const frontScope = await treeRowAtLabel(page, activePopup, 1, "Front");
      await frontScope.click();
      const seamRoot = await treeRowAtLabel(page, activePopup, 2, "Seam");
      await seamRoot.click();
      expect(await seamRoot.getAttribute("aria-expanded")).toBe("true");
      const expandedSeamLabels = await seamTree.locator("[role='treeitem'][aria-level='3'] strong").allTextContents();
      expect(expandedSeamLabels).toContain("Front::Seam");
      expect(await seamTree.locator("[role='treeitem'][aria-level='2']").first().evaluate((row) =>
        getComputedStyle(row.querySelector("strong")!).whiteSpace === "normal"
      )).toBe(true);

      const frontLeaf = await treeRowAtLabel(page, activePopup, 3, "Front::Seam");
      await frontLeaf.click();
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-tree"));
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([
        null,
        null,
        null,
        {
          candidateElementId: frontCandidate.elementId,
          reference: { base: "Front::Seam" }
        }
      ]);
      await assertPopupControlsRestored(page, controlsBeforePopup);
      expect(await page.evaluate(() => document.activeElement?.matches(".canvas-viewport"))).toBe(true);
      expect(await page.evaluate(() => ({
        canvas: document.querySelector<HTMLElement>(".canvas-viewport")?.scrollTop ?? -1,
        page: document.scrollingElement?.scrollTop ?? -1,
        canvasSelections: window.issue1899Fixture.canvasSelections,
        history: window.issue1899Fixture.canvasHistoryEvents
      }))).toEqual({ canvas: 0, page: 0, canvasSelections: [], history: [] });
      expect(await page.locator("[id^='canvas-overlap-candidate-']").count()).toBe(0);

      const edgeOpening = await openCanonicalCandidatePopup(
        page, fixture.sharedTreeSession, activePopup, { x: 298, y: 306 }
      );
      const edgePopupControls = await assertPopupControlsSuppressed(page);
      measured = await popupMetrics(page, activePopup);
      assertContained(measured, 320, 400, measured.topInset);
      const viewportRibbonRect = edgeOpening.controlsBefore.ribbons.find(ribbon => ribbon.id === "viewport")?.rect;
      if (!viewportRibbonRect) throw new Error(`Missing measured viewport ribbon rectangle: ${JSON.stringify(edgeOpening.controlsBefore)}`);
      const overlapWidth = Math.max(0, Math.min(measured.right, viewportRibbonRect.right) - Math.max(measured.left, viewportRibbonRect.left));
      const overlapHeight = Math.max(0, Math.min(measured.bottom, viewportRibbonRect.bottom) - Math.max(measured.top, viewportRibbonRect.top));
      expect(overlapWidth * overlapHeight, JSON.stringify({ popup: measured, viewportRibbonRect, edgeOpening: edgeOpening.diagnostics }))
        .toBeGreaterThan(0);
      expect(measured.left).toBeLessThan(298);
      expect(measured.top).toBeLessThan(306);
      expect(await assertActiveRowVisibleInPopup(page, activePopup)).toBe(true);
      const bottomRightHitAccess = await seamTree.locator('[aria-selected="true"]').evaluate((row) => {
        const rect = row.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        const viewport = row.closest<HTMLElement>(".canvas-viewport");
        const describe = (element: Element | null) => {
          if (!(element instanceof HTMLElement)) return null;
          const bounds = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            tag: element.tagName,
            className: element.className,
            role: element.getAttribute("role"),
            rect: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom },
            position: style.position,
            zIndex: style.zIndex,
            pointerEvents: style.pointerEvents
          };
        };
        const popup = row.closest(".canvas-overlap-candidate-menu");
        const drawingLayer = row.closest(".canvas-drawing-layer");
        const ribbonLayer = viewport?.querySelector(".command-ribbon-layer") ?? null;
        const ribbon = hit?.closest(".command-ribbon") ?? null;
        const layerPanel = viewport?.querySelector(".canvas-layer-panel") ?? null;
        return {
          matches: hit?.closest("[role='treeitem']") === row,
          point: { x, y },
          row: { ...describe(row), html: row.outerHTML },
          hit: { ...describe(hit), html: hit?.outerHTML ?? null },
          popup: describe(popup),
          drawingLayer: describe(drawingLayer),
          ribbonLayer: describe(ribbonLayer),
          ribbon: describe(ribbon),
          layerPanel: describe(layerPanel),
          hitStack: document.elementsFromPoint(x, y).slice(0, 8).map(describe)
        };
      });
      expect(bottomRightHitAccess.matches, JSON.stringify(bottomRightHitAccess)).toBe(true);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-tree"));
      await assertPopupControlsRestored(page, edgePopupControls);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1899);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);

      await openCanonicalCandidatePopup(
        page, fixture.sharedTreeSession, activePopup, await canonicalMarkAnchor(page)
      );
      await assertPopupControlsSuppressed(page);
      measured = await popupMetrics(page, activePopup);
      assertContained(measured, 320, 400, measured.topInset);
      const markRoots = seamTree.locator("[role='treeitem'][aria-level='1']");
      const markRootLabels = await markRoots.locator("strong").allTextContents();
      expect(markRootLabels).toEqual([
        "▸ Mark[2]",
        "▸ Mark[1]",
        "▸ Mark[0]",
        "▸ Back",
        "▸ Front"
      ]);
      const generatedRows = fixture.evaluation.forGroupGeneratedRows?.filter(row =>
        row.templateElementId === fixture.compiled.document?.elements.find(element => element.name === "Mark")?.id
      ) ?? [];
      expect(generatedRows.map(row => row.iterationIndex)).toEqual([0, 1, 2]);
      const generatedCandidates = generatedRows.map(row => fixture.browseCandidates.find(candidate =>
        candidate.elementId === row.generatedElementId && candidate.options.some(option =>
          option.reference.base === "Mark" && option.reference.occurrenceIndex === row.iterationIndex
        )
      ));
      expect(generatedCandidates.every(Boolean)).toBe(true);

      for (const occurrenceIndex of [0, 2]) {
        if (occurrenceIndex === 2) {
          expect(await page.locator(".reference-pick-candidate-tree").count()).toBe(0);
          expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
          await openCanonicalCandidatePopup(
            page, fixture.sharedTreeSession, activePopup, await canonicalMarkAnchor(page)
          );
          await assertPopupControlsSuppressed(page);
        }
        const rootRow = await treeRowAtLabel(page, activePopup, 1, `Mark[${occurrenceIndex}]`);
        await rootRow.click();
        expect(await rootRow.getAttribute("aria-expanded")).toBe("true");
        const occurrenceLeaf = await treeRowAtLabel(page, activePopup, 2, `Mark[${occurrenceIndex}]`);
        const popupScrollBefore = await activePopupLocator.evaluate(popup => popup.scrollTop);
        const popupBox = await activePopupLocator.boundingBox();
        const leafBox = await occurrenceLeaf.boundingBox();
        if (!popupBox || !leafBox) throw new Error("shared tree layout popup and row need browser bounds");
        const scrollDelta = leafBox.y < popupBox.y
          ? leafBox.y - popupBox.y - 4
          : leafBox.y + leafBox.height > popupBox.y + popupBox.height
            ? leafBox.y + leafBox.height - popupBox.y - popupBox.height + 4
            : 0;
        if (scrollDelta) {
          await page.mouse.move(popupBox.x + popupBox.width / 2, popupBox.y + popupBox.height / 2);
          await page.mouse.wheel(0, scrollDelta);
          await page.waitForFunction(({ before, direction }) => {
            const popup = document.querySelector<HTMLElement>(".reference-pick-candidate-tree");
            return Boolean(popup && (direction > 0 ? popup.scrollTop > before : popup.scrollTop < before));
          }, { before: popupScrollBefore, direction: scrollDelta });
        }
        expect(await page.evaluate(() => ({
          popup: document.querySelector<HTMLElement>(".reference-pick-candidate-tree")?.scrollTop ?? -1,
          viewport: document.querySelector<HTMLElement>(".canvas-viewport")?.scrollTop ?? -1,
          page: document.scrollingElement?.scrollTop ?? -1
        }))).toMatchObject({ viewport: 0, page: 0 });
        const leafHitAccess = await occurrenceLeaf.evaluate((row) => {
          const rect = row.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          const hit = document.elementFromPoint(x, y);
          const popup = row.closest<HTMLElement>(".canvas-overlap-candidate-menu");
          return {
            matches: hit?.closest("[role='treeitem']") === row,
            row: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
            popup: popup ? {
              left: popup.getBoundingClientRect().left,
              right: popup.getBoundingClientRect().right,
              top: popup.getBoundingClientRect().top,
              bottom: popup.getBoundingClientRect().bottom,
              scrollTop: popup.scrollTop,
              clientHeight: popup.clientHeight,
              scrollHeight: popup.scrollHeight
            } : null,
            hit: hit ? { tag: hit.tagName, className: hit.className, role: hit.getAttribute("role") } : null,
            hitStack: document.elementsFromPoint(x, y).slice(0, 5).map(element => ({
              tag: element.tagName,
              className: element.className,
              role: element.getAttribute("role")
            }))
          };
        });
        expect(leafHitAccess.matches, JSON.stringify(leafHitAccess)).toBe(true);
        await occurrenceLeaf.click();
        await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-tree"));
        const expectedCandidate = generatedCandidates[occurrenceIndex];
        if (!expectedCandidate) throw new Error(`missing canonical Mark[${occurrenceIndex}] candidate`);
        expect(await page.evaluate(() => window.issue1899Fixture.selected.at(-1))).toEqual({
          candidateElementId: expectedCandidate.elementId,
          reference: { base: "Mark", occurrenceIndex }
        });
        await assertPopupControlsRestored(page, controlsBeforePopup);
      }

      expect(await page.evaluate(() => ({
        requestId: window.issue1899Fixture.sessionRequestId(),
        canceled: window.issue1899Fixture.canceled,
        canvasSelections: window.issue1899Fixture.canvasSelections,
        history: window.issue1899Fixture.canvasHistoryEvents,
        canvasScroll: document.querySelector<HTMLElement>(".canvas-viewport")?.scrollTop ?? -1,
        pageScroll: document.scrollingElement?.scrollTop ?? -1
      }))).toEqual({
        requestId: 1899,
        canceled: [],
        canvasSelections: [],
        history: [],
        canvasScroll: 0,
        pageScroll: 0
      });

      await page.evaluate(() => window.issue1899Fixture.setScenario("legalTargetBound"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='legalTargetBound']") !== null);
      await waitForChromeMeasurementToMatchDom(page);
      const selectedCountBeforeTargetBound = await page.evaluate(() => window.issue1899Fixture.selected.length);
      await openCanonicalCandidatePopup(
        page, fixture.targetBoundSession, ".reference-pick-candidate-menu", await nearChromeCanonicalSeamAnchor(page), "Probe"
      );
      const targetPopup = page.locator(".reference-pick-candidate-menu");
      const targetPopupControls = await assertPopupControlsSuppressed(page);
      measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      assertContained(measured, 320, 400, measured.topInset);
      const targetLabels = await targetPopup.locator("[role='option'] strong").allTextContents();
      expect(targetLabels).toEqual(expect.arrayContaining(["Front::Seam", "Back::Seam"]));
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toHaveLength(selectedCountBeforeTargetBound);
      expect(await page.evaluate(() => window.issue1899Fixture.canvasSelections)).toEqual([]);
      expect(await page.evaluate(() => window.issue1899Fixture.canvasHistoryEvents)).toEqual([]);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      await assertPopupControlsRestored(page, targetPopupControls);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1900);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("keeps the isolated shared tree layout visible through expansion, resize and tiny viewport recovery", async () => {
    const { page } = await mountCanvas();
    try {
      await page.mouse.click(160, 120);
      const popup = page.locator(".reference-pick-candidate-tree");
      await popup.waitFor();
      await assertPopupControlsSuppressed(page);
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
      await assertPopupControlsSuppressed(page);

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
      await assertPopupControlsSuppressed(page);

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
      const tinyViewportControlState = await hostControlSnapshot(page);
      expect(tinyViewportControlState.popupCount).toBe(1);
      expect(tinyViewportControlState.layerVisibility).toBe("hidden");
      expect(tinyViewportControlState.ribbonVisibility).toBe("hidden");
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
      const recoveredViewportControlState = await assertPopupControlsSuppressed(page);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1899);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-tree"));
      await assertPopupControlsRestored(page, recoveredViewportControlState);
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
      await page.mouse.move(160, 120);
      await waitForHostControlsSettled(page);
      const controlsBeforeTargetPopup = await assertPopupControlsRestored(page);
      await page.mouse.click(160, 120);
      const popup = page.locator(".reference-pick-candidate-menu");
      await popup.waitFor();
      const controlsDuringTargetPopup = await assertPopupControlsSuppressed(page);
      expect(controlsDuringTargetPopup.layerPosition).toEqual(controlsBeforeTargetPopup.layerPosition);
      expect(controlsDuringTargetPopup.ribbonPosition).toEqual(controlsBeforeTargetPopup.ribbonPosition);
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
      await page.mouse.move(activeBox.x + activeBox.width / 2, activeBox.y + activeBox.height / 2);
      await waitForHostControlsSettled(page);
      const controlsAtTargetSelection = await assertPopupControlsSuppressed(page);
      await page.mouse.click(activeBox.x + activeBox.width / 2, activeBox.y + activeBox.height / 2);
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      await assertPopupControlsRestored(page, controlsAtTargetSelection);
      expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([
        { candidateElementId: "candidate-0", reference: { base: "Front::VeryLongPatternSeamCandidate00" } }
      ]);
      expect(await page.evaluate(() => document.activeElement?.matches(".canvas-viewport"))).toBe(true);

      await page.mouse.click(160, 120);
      await popup.waitFor();
      const controlsBeforeTargetEscape = await assertPopupControlsSuppressed(page);

      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      await assertPopupControlsRestored(page, controlsBeforeTargetEscape);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1900);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);

      await page.evaluate(() => window.issue1899Fixture.setScenario("targetBoundDisclosure"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='targetBoundDisclosure']") !== null);
      await page.mouse.click(160, 120);
      const disclosurePopup = page.locator(".reference-pick-candidate-menu");
      await disclosurePopup.waitFor();
      await assertPopupControlsSuppressed(page);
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
      await assertPopupControlsSuppressed(page);
      measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(measured.scrollports).toHaveLength(1);
      expect(measured.scrollports[0]?.isPopup).toBe(true);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      await disclosure.click();
      expect(await disclosure.getAttribute("aria-expanded")).toBe("false");
      const controlsBeforeDisclosureEscape = await assertPopupControlsSuppressed(page);
      measured = await popupMetrics(page, ".reference-pick-candidate-menu");
      expect(measured.scrollports).toHaveLength(1);
      expect(await assertActiveRowVisibleInPopup(page, ".reference-pick-candidate-menu")).toBe(true);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".reference-pick-candidate-menu"));
      await assertPopupControlsRestored(page, controlsBeforeDisclosureEscape);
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
      await page.mouse.move(160, 120);
      await waitForHostControlsSettled(page);
      const controlsBeforeNumericPopup = await assertPopupControlsRestored(page);
      await page.mouse.click(160, 120);
      const popup = page.locator(".canvas-overlap-candidate-menu");
      await popup.waitFor();
      const controlsDuringNumericPopup = await assertPopupControlsSuppressed(page);
      expect(controlsDuringNumericPopup.layerPosition).toEqual(controlsBeforeNumericPopup.layerPosition);
      expect(controlsDuringNumericPopup.ribbonPosition).toEqual(controlsBeforeNumericPopup.ribbonPosition);
      assertContained(await popupMetrics(page, ".canvas-overlap-candidate-menu"), 320, 240, 56);
      await expectPopupOption(page, "length");
      await expectPopupOption(page, "startAngleDeg");
      expect(await popupMetrics(page, ".canvas-overlap-candidate-menu")).toMatchObject({ topInset: 56, bounded: "true" });
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector(".canvas-overlap-candidate-menu"));
      await assertPopupControlsRestored(page, controlsBeforeNumericPopup);
      expect(await page.evaluate(() => window.issue1899Fixture.selectedProperties)).toEqual(["startAngleDeg"]);
      expect(await page.evaluate(() => window.issue1899Fixture.sessionRequestId())).toBe(1901);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it.each(["Layers", "ribbon"] as const)("#1834 ordinary pointer list wins where a row intersects %s", async (occluder) => {
    const fixture = ordinaryBrowserFixture();
    // Keep the narrow width, but leave a separate bottom band for the exposed
    // control. The separate resized-split case exercises the short viewport.
    const { page, pageErrors } = await mountCanvas(320, 400);
    const displayRibbonHomeY = 362;
    try {
      await page.evaluate(({ payload, displayRibbonHomeY }) => {
        window.issue1899Fixture.installCanonicalLayoutFixture(payload);
        window.issue1899Fixture.setOrdinaryRibbonPositions({ viewport: { x: 8, y: 16 }, display: { x: 8, y: displayRibbonHomeY }, grid: { x: 8, y: 54 } });
        window.issue1899Fixture.setScenario("ordinaryProduction");
      }, { payload: fixture.payload, displayRibbonHomeY });
      await page.locator(".canvas-mode-chrome").waitFor({ state: "detached" });
      await waitForHostControlsSettled(page);

      const viewport = page.locator(".canvas-viewport");
      const popup = viewport.locator(":scope > .canvas-overlap-candidate-menu--ordinary");
      const target = popup.getByRole("option").filter({ hasText: "NestedB" });
      const layer = page.getByRole("checkbox", { name: "Show layer seam" });
      const pointsButton = page.locator(".command-ribbon-layer button[data-command-id='toggleCanvasPoints']");
      const control = occluder === "Layers" ? layer : pointsButton;
      const controlSelector = occluder === "Layers"
        ? 'input[aria-label="Show layer seam"]'
        : ".command-ribbon-layer button[data-command-id='toggleCanvasPoints']";
      const handle = page.getByRole("button", { name: "Move Layers panel" });
      const canvas = (await viewport.boundingBox())!;
      const anchor = { x: canvas.x + canvas.width / 2 - 40, y: canvas.y + canvas.height / 2 - 25 };
      const dragLayers = async (moveX: number, moveY: number) => {
        const grip = (await handle.boundingBox())!;
        const drag = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
        await page.mouse.move(drag.x, drag.y);
        await page.mouse.down();
        await page.mouse.move(drag.x + moveX, drag.y + moveY, { steps: 6 });
        await page.mouse.up();
      };
      // Establish an uncovered opening point without relying on the auto-placed
      // Layers position, which changes with browser font and ribbon measurements.
      const initialPanel = (await viewport.locator(".canvas-layer-panel").boundingBox())!;
      await dragLayers(canvas.x + canvas.width - initialPanel.width - 8 - initialPanel.x,
        canvas.y + canvas.height - initialPanel.height - 8 - initialPanel.y);
      await waitForHostControlsSettled(page);
      const open = async () => {
        // Prove that the opening click itself hits the drawing surface, separately
        // from the measured Layers/ribbon overlap with the resulting candidate row.
        const hit = await page.evaluate(({ x, y }) => {
          const front = document.elementFromPoint(x, y);
          return { drawing: Boolean(front?.closest(".canvas-drawing-layer")), target: front?.outerHTML.slice(0, 200) };
        }, anchor);
        expect(hit.drawing, JSON.stringify(hit)).toBe(true);
        await page.mouse.click(anchor.x, anchor.y);
        await target.waitFor();
        await expect.poll(async () => (await target.boundingBox())?.height ?? 0).toBeGreaterThan(0);
      };

      expect(await popup.count()).toBe(0);
      await open();
      expect(await popup.getByRole("option").count()).toBe(2);
      expect(await target.locator(".canvas-overlap-candidate-menu__group-path").textContent()).toContain("NestedWithAnotherLongNameForNaturalWrapping");
      expect(await popup.getByRole("option").filter({ hasText: "OrdinaryA" })
        .locator(".canvas-overlap-candidate-menu__group-path").textContent()).toBe("::");
      expect(await target.locator(".canvas-overlap-candidate-menu__group-path").evaluate(path => {
        const range = document.createRange();
        range.selectNodeContents(path);
        return range.getClientRects().length;
      })).toBeGreaterThan(1);
      const row = (await target.boundingBox())!;
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "detached" });
      expect(await page.evaluate(() => window.issue1899Fixture.canvasHistoryEvents)).toEqual([]);

      const before = (await control.boundingBox())!;
      const dx = row.x + row.width * 0.6 - before.x - before.width / 2;
      const dy = row.y + row.height / 2 - before.y - before.height / 2;
      if (occluder === "Layers") {
        await dragLayers(dx, dy);
      } else {
        // Layers remains parked in the bottom band as the exposed control.
        // Pass the real ribbon its normal saved position, not test styling.
        await page.evaluate(({ dx, dy, displayRibbonHomeY }) => window.issue1899Fixture.setOrdinaryRibbonPositions({
          viewport: { x: 8, y: 16 }, display: { x: 8 + dx, y: displayRibbonHomeY + dy }, grid: { x: 8, y: 54 }
        }), { dx, dy, displayRibbonHomeY });
      }
      await waitForHostControlsSettled(page);
      const positioned = await control.boundingBox();
      expect(positioned).not.toEqual(before);
      await expect.poll(() => control.evaluate(el => {
        const b = el.getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return top === el || el.contains(top);
      })).toBe(true);
      await open();

      const hit = await target.evaluate((option, controlSelector) => {
        const occluder = document.querySelector(controlSelector)!;
        const a = option.getBoundingClientRect(), b = occluder.getBoundingClientRect();
        const left = Math.max(a.left, b.left), right = Math.min(a.right, b.right);
        const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
        const x = (left + right) / 2, y = (top + bottom) / 2;
        const stack = document.elementsFromPoint(x, y);
        const front = stack[0];
        return { x, y, width: right - left, height: bottom - top,
          hasOption: stack.some(el => el.closest('[role="option"]') === option),
          hasControl: stack.includes(occluder),
          targetWins: front?.closest('[role="option"]') === option,
          front: front?.getAttribute("aria-label") ?? front?.tagName };
      }, controlSelector);
      expect(hit.width, JSON.stringify(hit)).toBeGreaterThan(1);
      expect(hit.height, JSON.stringify(hit)).toBeGreaterThan(1);
      expect(hit.hasOption, JSON.stringify(hit)).toBe(true);
      expect(hit.hasControl, JSON.stringify(hit)).toBe(true);
      expect(hit.targetWins, JSON.stringify(hit)).toBe(true);
      await page.mouse.click(hit.x, hit.y);
      await popup.waitFor({ state: "detached" });
      expect(await page.evaluate(() => window.issue1899Fixture.ordinarySelectionId())).toBe(fixture.nestedId);
      expect(await page.evaluate(() => window.issue1899Fixture.canvasHistoryEvents)).toHaveLength(1);
      expect(await page.evaluate(() => window.issue1899Fixture.layerToggleActivations)).toEqual([]);
      expect(await page.evaluate(() => window.issue1899Fixture.ribbonCommandActivations)).toEqual([]);
      expect(await control.boundingBox()).toEqual(positioned);
      expect(await layer.isChecked()).toBe(true);

      await open();
      // Verify geometric separation and the normal hit before exercising the
      // exposed control, without forcing or bypassing its pointer action.
      const exposedControl = occluder === "Layers" ? pointsButton : layer;
      const exposed = await exposedControl.evaluate(el => {
        const box = el.getBoundingClientRect();
        const menu = el.closest(".canvas-viewport")
          ?.querySelector(".canvas-overlap-candidate-menu--ordinary")?.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        return {
          menuPresent: Boolean(menu),
          intersects: Boolean(menu && box.left < menu.right && box.right > menu.left &&
            box.top < menu.bottom && box.bottom > menu.top),
          hit: el.contains(document.elementFromPoint(x, y)),
          controlBounds: box.toJSON(),
          menuBounds: menu?.toJSON()
        };
      });
      expect(exposed, JSON.stringify(exposed)).toMatchObject({ menuPresent: true, intersects: false, hit: true });
      if (occluder === "Layers") {
        await pointsButton.click();
        expect(await page.evaluate(() => window.issue1899Fixture.ribbonCommandActivations)).toEqual(["toggleCanvasPoints"]);
      } else {
        await layer.click();
        expect(await layer.isChecked()).toBe(false);
        expect(await page.evaluate(() => window.issue1899Fixture.layerToggleActivations)).toHaveLength(1);
      }
      if (await popup.count()) await viewport.press("Escape");
      await popup.waitFor({ state: "detached" });
      expect(await page.evaluate(() => window.issue1899Fixture.canvasHistoryEvents)).toHaveLength(1);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("#1834 ordinary candidate rows stay in a resized split and scroll to the last row", async () => {
    const { payload } = ordinaryBrowserFixture(18);
    const { page, pageErrors } = await mountCanvas();
    const passiveWheelWarnings: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Unable to preventDefault inside passive event listener")) {
        passiveWheelWarnings.push(message.text());
      }
    });
    try {
      await page.evaluate(payload => {
        window.issue1899Fixture.installCanonicalLayoutFixture(payload);
        // The overlap target is fixed by the fixture, not by ribbon font metrics.
        window.issue1899Fixture.setOrdinaryRibbonPositions({
          viewport: { x: 8, y: 8 }, display: { x: 8, y: 205 }, grid: { x: 8, y: 157 }
        });
        window.issue1899Fixture.setScenario("ordinaryProduction");
        const root = document.getElementById("canvas-root")!;
        root.style.width = "240px";
        const neighbor = document.createElement("div");
        neighbor.id = "neighbor-pane";
        neighbor.style.cssText = "position:absolute;left:240px;top:0;width:400px;height:100vh";
        root.after(neighbor);
      }, payload);
      await expect.poll(() => page.locator(".canvas-viewport").evaluate(el => [el.clientWidth, el.clientHeight]))
        .toEqual([240, 240]);
      await waitForHostControlsSettled(page);
      const canvas = (await page.locator(".canvas-viewport").boundingBox())!;
      const anchor = { x: canvas.x + canvas.width / 2 - 40, y: canvas.y + canvas.height / 2 - 25 };
      const hit = await page.evaluate(({ x, y }) => {
        const front = document.elementFromPoint(x, y);
        return { drawing: Boolean(front?.closest(".canvas-drawing-layer")), target: front?.outerHTML.slice(0, 250) };
      }, anchor);
      expect(hit.drawing, JSON.stringify(hit)).toBe(true);
      await page.mouse.click(anchor.x, anchor.y);
      const popup = page.locator(".canvas-viewport > .canvas-overlap-candidate-menu--ordinary");
      await expect.poll(() => popup.getByRole("option").count()).toBe(20);
      const bounds = await popup.evaluate(el => {
        const a = el.getBoundingClientRect(), b = el.parentElement!.getBoundingClientRect();
        return { left: a.left - b.left, top: a.top - b.top, right: b.right - a.right, bottom: b.bottom - a.bottom,
          scroll: el.scrollHeight - el.clientHeight, neighbor: document.elementFromPoint(b.right + 2, a.top + 8)?.id };
      });
      for (const gap of [bounds.left, bounds.top, bounds.right, bounds.bottom]) expect(gap).toBeGreaterThanOrEqual(0);
      expect(bounds.neighbor).toBe("neighbor-pane");
      expect(bounds.scroll).toBeGreaterThan(0);
      // Real wheel observation isolates the first boundary: React's passive
      // handler alone does not cancel the browser default.
      await popup.evaluate(el => {
        el.addEventListener("wheel", (event) => {
          const wheel = event as WheelEvent;
          (el as HTMLElement).dataset.wheelOutcome = `${wheel.cancelable}:${wheel.defaultPrevented}`;
        }, { passive: true });
      });
      const first = popup.getByRole("option").first();
      await popup.hover();
      // Ordinary overlap cycles one option per wheel gesture; backwards from the first wraps to the last.
      await page.mouse.wheel(0, -120);
      await expect.poll(() => popup.getAttribute("data-wheel-outcome")).toBe("true:true");
      const last = popup.getByRole("option").last();
      await expect.poll(() => last.getAttribute("aria-selected")).toBe("true");
      await expect.poll(() => last.evaluate(el => {
        const r = el.getBoundingClientRect(), vp = el.closest(".canvas-overlap-candidate-menu")!.getBoundingClientRect();
        const front = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return {
          fullyInList: r.top >= vp.top && r.bottom <= vp.bottom + 1,
          hit: front?.closest('[role="option"]') === el,
          frontInLayers: Boolean(front?.closest(".canvas-layer-panel"))
        };
      })).toMatchObject({ fullyInList: true, hit: true });
      await page.evaluate(() => {
        const neighbor = document.getElementById("neighbor-pane")!;
        neighbor.style.overflowY = "auto";
        const content = document.createElement("div");
        content.style.height = "1000px";
        neighbor.append(content);
      });
      await page.mouse.move(356, 110);
      await page.mouse.wheel(0, 120);
      await expect.poll(() => page.locator("#neighbor-pane").evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      expect(await page.locator(".canvas-viewport").evaluate(el => el.scrollTop)).toBe(0);
      expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);
      expect(await last.getAttribute("aria-selected")).toBe("true");
      await popup.hover();
      await page.mouse.wheel(0, 120);
      await expect.poll(() => first.getAttribute("aria-selected")).toBe("true");
      await expect.poll(() => popup.evaluate(el => el.scrollTop)).toBe(0);
      await popup.dispatchEvent("wheel", { bubbles: true, cancelable: false, deltaY: -120 });
      expect(await popup.getAttribute("data-wheel-outcome")).toBe("false:false");
      expect(await first.getAttribute("aria-selected")).toBe("true");
      expect(passiveWheelWarnings).toEqual([]);
      expect(await page.evaluate(() => window.issue1899Fixture.ordinaryCanvasZoomCalls)).toEqual([]);
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "detached" });
      expect(await page.evaluate(() => window.issue1899Fixture.canvasHistoryEvents)).toEqual([]);
      // After dismissal, a Canvas wheel still reaches its zoom owner.
      await page.mouse.move(206, 135);
      await page.mouse.wheel(0, 120);
      await expect.poll(() => page.evaluate(() => window.issue1899Fixture.ordinaryCanvasZoomCalls.length)).toBe(1);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("leaves the ordinary Canvas overlap popup and host controls unchanged outside Reference Pick", async () => {
    const fixture = compileCombinedFixture();
    const { page } = await mountCanvas();
    try {
      await page.evaluate(payload => window.issue1899Fixture.installCanonicalLayoutFixture(payload), browserPayloadFor(fixture));
      await page.evaluate(() => window.issue1899Fixture.setScenario("ordinaryOverlap"));
      await page.waitForFunction(() =>
        !document.querySelector(".canvas-mode-chrome") &&
        !document.querySelector("[data-reference-pick-ui='true']") &&
        Boolean(document.querySelector(".canvas-overlap-candidate-menu[role='listbox']"))
      );
      await waitForHostControlsSettled(page);
      const controlsBeforePopup = await assertPopupControlsRestored(page);
      const popup = page.locator(".canvas-overlap-candidate-menu[role='listbox']");
      expect(await page.locator("[data-reference-pick-ui='true']").count()).toBe(0);
      expect(await popup.locator("[role='option'] strong").allTextContents()).toEqual(["A", "B"]);
      const controlsDuringPopup = await assertPopupControlsRestored(page);
      expect(controlsDuringPopup.layerPosition).toEqual(controlsBeforePopup.layerPosition);
      expect(controlsDuringPopup.ribbonPosition).toEqual(controlsBeforePopup.ribbonPosition);
      const activeOption = popup.locator("[aria-selected='true']");
      const activeOptionHitAccess = await activeOption.evaluate(option => {
        const rect = option.getBoundingClientRect();
        const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
        return {matched:hit?.closest("[role='option']")===option,rect:rect.toJSON(),hit:hit?.outerHTML.slice(0,400),viewport:[innerWidth,innerHeight]};
      });
      expect(activeOptionHitAccess,JSON.stringify(activeOptionHitAccess)).toMatchObject({matched:true});
      await page.getByRole("checkbox", { name: "Show layer default" }).click();
      await page.locator(".command-ribbon-layer button[data-command-id='toggleCanvasPoints']").click();
      expect(await page.evaluate(() => window.issue1899Fixture.layerToggleActivations))
        .toEqual(["source-layer:builtin:default"]);
      expect(await page.evaluate(() => window.issue1899Fixture.ribbonCommandActivations)).toEqual(["toggleCanvasPoints"]);
      expect(await popup.locator("[role='option']").count()).toBe(2);
      const controlsAfterOperations = await assertPopupControlsRestored(page);
      expect(controlsAfterOperations.layerChecked).not.toBe(controlsBeforePopup.layerChecked);
      expect(controlsAfterOperations.pointsPressed).not.toBe(controlsBeforePopup.pointsPressed);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("restores ordinary host controls when the Pick operation bar cancels an open popup session", async () => {
    const fixture = compileCombinedFixture();
    const { page } = await mountCanvas();
    try {
      await page.setViewportSize({ width: 320, height: 240 });
      await page.evaluate(payload => window.issue1899Fixture.installCanonicalLayoutFixture(payload), browserPayloadFor(fixture));
      await page.evaluate(() => window.issue1899Fixture.setScenario("legalTargetBound"));
      await page.waitForFunction(() => document.querySelector("[data-issue1899-scenario='legalTargetBound']") !== null);
      await waitForChromeMeasurementToMatchDom(page);
      const controlsBeforePopup = await assertPopupControlsRestored(page);
      await openCanonicalCandidatePopup(
        page, fixture.targetBoundSession, ".reference-pick-candidate-menu", await nearChromeCanonicalSeamAnchor(page), "Probe"
      );
      await assertPopupControlsSuppressed(page);

      const cancelButton = page.getByRole("button", { name: "Cancel" });
      expect(await cancelButton.isEnabled()).toBe(true);
      await cancelButton.click();
      await page.waitForFunction(() =>
        !document.querySelector(".reference-pick-candidate-menu") &&
        !document.querySelector(".canvas-mode-chrome") &&
        document.querySelector("[data-issue1899-scenario='cancelled']") === null
      );
      const restored = await assertPopupControlsRestored(page);
      expect(restored.layerChecked).toBe(controlsBeforePopup.layerChecked);
      expect(restored.pointsPressed).toBe(controlsBeforePopup.pointsPressed);
      expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual([1900]);
      expect(await page.evaluate(() => window.issue1899Fixture.modeBarActivations)).toEqual(["cancel"]);
      expect(restored.popupCount).toBe(0);
    } finally {
      await page.close();
    }
  }, 60_000);
});

const expectPopupOption = async (page: import("playwright").Page, label: string) => {
  expect(await page.locator(".canvas-overlap-candidate-menu [role='option']").allTextContents())
    .toEqual(expect.arrayContaining([expect.stringContaining(label)]));
};


it("#2054 keeps the production Copy Reference headings and leaves accessible in a narrow pane", async () => {
  const { page, pageErrors } = await mountCanvas(196, 184);
  try {
    await page.evaluate(() => window.issue1899Fixture.setScenario("referenceCopyAuthored"));
    const popup = page.locator("[data-canvas-reference-copy-ui] > .canvas-overlap-candidate-menu");
    const tree = popup.getByRole("tree", { name: "Copy Reference" });
    await tree.waitFor({ state: "visible" });
    const identity = tree.getByRole("heading", { name: "Front.VeryLongPatternSeamCandidate" });
    expect(await identity.count()).toBe(1);
    expect(await identity.getAttribute("tabindex")).toBeNull();
    expect(await tree.getByRole("treeitem", { name: "Body", exact: true }).count()).toBe(1);
    expect(await tree.getByRole("treeitem", { name: "start", exact: true }).count()).toBe(1);
    expect(await tree.getByRole("treeitem", { name: "#length", exact: true }).count()).toBe(1);
    const endBranch = tree.getByRole("treeitem", { name: "#end", exact: true });
    await endBranch.click();
    expect(await endBranch.getAttribute("aria-expanded")).toBe("true");
    expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([]);
    const leaf = tree.getByRole("treeitem", { name: "#y", exact: true });
    await leaf.scrollIntoViewIfNeeded();
    const box = await leaf.boundingBox();
    expect(box).not.toBeNull();
    const hit = await leaf.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    });
    expect(hit).toBe(true);
    const bounds = await popupMetrics(page, "[data-canvas-reference-copy-ui] > .canvas-overlap-candidate-menu");
    assertContained(bounds, 196, 184, bounds.topInset);
    expect(bounds.scrollports).toHaveLength(1);
    expect(await page.locator(".canvas-layer-panel").evaluate(node => getComputedStyle(node).visibility)).toBe("hidden");
    await leaf.click();
    await popup.waitFor({ state: "detached" });
    expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([
      JSON.stringify([referencePickReferenceKey({ base: "Front::VeryLongPatternSeamCandidate" }), "endPoint.y"])
    ]);
    expect(await page.locator(".canvas-layer-panel").evaluate(node => getComputedStyle(node).visibility)).toBe("visible");
    expect(pageErrors).toEqual([]);
  } finally {
    await page.close();
  }
});

const copyRoleAppearance = (node: import("playwright").Locator) => node.evaluate(row => {
  const css = getComputedStyle(row);
  const stripe = getComputedStyle(row, "::after");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const luminance = (color: string) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const fg = luminance(css.color);
  const bg = luminance(css.backgroundColor);
  return {
    background: css.backgroundColor, foreground: css.color, separator: css.borderBottomStyle,
    outline: css.outlineStyle, stripe: stripe.inlineSize, stripeInset: stripe.insetInlineStart,
    stripeBackground: stripe.backgroundColor,
    contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
  };
});

it.each([
  { name: "Light", scheme: "light", locale: "en", bodyLabel: "Body", foreground: "#333333", background: "#ffffff", accent: "#0066cc" },
  { name: "Monokai", scheme: "dark", locale: "ja", bodyLabel: "本体", foreground: "#f8f8f2", background: "#272822", accent: "#66d9ef" },
  // VS Code's shipped editor foreground/background/focus colors at c761e098.
  { name: "Solarized Dark", scheme: "dark", locale: "en", bodyLabel: "Body", foreground: "#839496", background: "#002b36", accent: "#2aa19899" },
  { name: "Abyss", scheme: "dark", locale: "en", bodyLabel: "Body", foreground: "#6688cc", background: "#000c18", accent: "#596f99" }
] as const)("#2054 distinguishes Copy Reference roles and interaction states in $name/$locale", async ({
  scheme, locale, bodyLabel, foreground, background, accent
}) => {
  const { page, pageErrors } = await mountCanvas(260, 250);
  try {
    const variables: Record<string, string> = {
      "--vscode-editor-foreground": foreground,
      "--vscode-editor-background": background,
      "--vscode-focusBorder": accent
    };
    const theme = resolveVSCodeCanvasTheme({ getPropertyValue: (name) => variables[name] ?? "" });
    await page.evaluate(({ locale, foreground, background, accent }) => {
      document.documentElement.lang = locale;
      const style = document.querySelector<HTMLElement>(".canvas-viewport")!.style;
      style.setProperty("--canvas-foreground", foreground);
      style.setProperty("--canvas-background", background);
      style.setProperty("--canvas-accent", accent);
      window.issue1899Fixture.setScenario("referenceCopyAuthored");
    }, { locale, ...theme });
    const tree = page.getByRole("tree", { name: "Copy Reference" });
    const heading = tree.getByRole("heading", { name: "Front.VeryLongPatternSeamCandidate" });
    const branch = tree.getByRole("treeitem", { name: "#end", exact: true });
    const leaf = tree.getByRole("treeitem", { name: "#length", exact: true });
    await heading.waitFor();
    expect(await tree.getByRole("treeitem", { name: bodyLabel, exact: true }).count()).toBe(1);
    expect(await heading.evaluate(node => [node.tabIndex, node.matches("button, [role='treeitem']")])).toEqual([-1, false]);
    expect(await branch.getAttribute("aria-expanded")).toBe("false");
    expect(await leaf.getAttribute("aria-expanded")).toBeNull();
    expect(await branch.locator("[aria-hidden='true']").getAttribute("data-glyph")).not.toBe(
      await leaf.locator("[aria-hidden='true']").getAttribute("data-glyph")
    );
    const cleanHeading = await copyRoleAppearance(heading);
    const cleanBranch = await copyRoleAppearance(branch);
    const cleanLeaf = await copyRoleAppearance(leaf);
    expect(cleanHeading.separator).toBe("solid");
    expect(new Set([cleanHeading.background, cleanBranch.background, cleanLeaf.background]).size).toBe(3);
    expect(cleanHeading.foreground).not.toBe(cleanLeaf.foreground);
    expect(cleanBranch.foreground).not.toBe(cleanLeaf.foreground);
    for (const role of [cleanHeading, cleanBranch, cleanLeaf]) expect(role.contrast).toBeGreaterThanOrEqual(4.5);
    await leaf.hover();
    expect((await copyRoleAppearance(leaf)).background).not.toBe(cleanLeaf.background);
    await branch.click();
    expect(await branch.getAttribute("aria-expanded")).toBe("true");
    expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([]);
    await page.mouse.move(500, 15);
    const activeBranch = await copyRoleAppearance(branch);
    expect(activeBranch.background).not.toBe(cleanBranch.background);
    expect(activeBranch.stripe).toBe("3px");
    await tree.press("ArrowLeft");
    expect(await branch.getAttribute("aria-expanded")).toBe("false");
    expect(await tree.getAttribute("aria-activedescendant")).toBe(await branch.getAttribute("id"));
    expect((await copyRoleAppearance(branch)).outline).toBe("solid");
    await branch.hover();
    const activeHovered = await copyRoleAppearance(branch);
    expect(activeHovered.background).not.toBe(activeBranch.background);
    expect(activeHovered.outline).toBe("solid");
    expect(activeHovered.stripe).toBe("3px");
    expect(activeHovered.stripeInset).toBe("0px");
    expect(activeHovered.stripeBackground).not.toBe("rgba(0, 0, 0, 0)");
    expect(activeHovered.contrast).toBeGreaterThanOrEqual(4.5);
    expect(await tree.evaluate(node => document.activeElement === node)).toBe(true);
    await page.emulateMedia({ colorScheme: scheme, forcedColors: "active" });
    expect((await copyRoleAppearance(heading)).separator).toBe("solid");
    expect((await copyRoleAppearance(branch)).outline).toBe("solid");
    expect((await copyRoleAppearance(branch)).stripe).toBe("3px");
    const hoverChangesPixels = async (row: import("playwright").Locator) => {
      await page.mouse.move(500, 15);
      const idle = await row.screenshot();
      await row.hover();
      expect((await row.screenshot()).equals(idle)).toBe(false);
    };
    await hoverChangesPixels(leaf);
    await hoverChangesPixels(branch);
    expect((await copyRoleAppearance(branch)).outline).toBe("solid");
    expect((await copyRoleAppearance(branch)).stripe).toBe("3px");
    await tree.press("Escape");
    await tree.waitFor({ state: "detached" });
    expect(await page.evaluate(() => window.issue1899Fixture.selected)).toEqual([]);
    expect(await page.evaluate(() => window.issue1899Fixture.canceled)).toEqual(["referenceCopy"]);
    expect(pageErrors).toEqual([]);
  } finally {
    await page.close();
  }
});

it.each([
  { theme: "Solarized Dark", foreground: "#839496", background: "#002b36" },
  { theme: "Abyss", foreground: "#6688cc", background: "#000c18" }
])("#2054 keeps contrast, role and interaction surfaces without contrast-color in $theme", async ({
  foreground, background
}) => {
  const { page, pageErrors } = await mountCanvas(260, 250);
  try {
    const removedRules = await page.evaluate(({ foreground, background }) => {
      // On newer Chromium, omit only the modern foreground function so the
      // actual legacy declarations run. Older Chromium already ignores it.
      let removed = 0;
      for (const sheet of document.styleSheets) {
        for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
          const rule = sheet.cssRules[i];
          if (rule instanceof CSSSupportsRule && rule.conditionText.includes("contrast-color(") &&
            rule.cssText.includes("data-canvas-reference-copy-ui")) {
            sheet.deleteRule(i);
            removed += 1;
          }
        }
      }
      const style = document.querySelector<HTMLElement>(".canvas-viewport")!.style;
      style.setProperty("--canvas-foreground", foreground);
      style.setProperty("--canvas-background", background);
      window.issue1899Fixture.setScenario("referenceCopyAuthored");
      return removed;
    }, { foreground, background });
    expect(removedRules).toBe(1);
    const tree = page.getByRole("tree", { name: "Copy Reference" });
    const heading = tree.getByRole("heading");
    const branch = tree.getByRole("treeitem", { name: "#end", exact: true });
    const leaf = tree.getByRole("treeitem", { name: "#length", exact: true });
    await heading.waitFor();
    const roles = await Promise.all([heading, branch, leaf].map(copyRoleAppearance));
    const [headingStyle, branchStyle, leafStyle] = roles;
    expect(new Set(roles.map(row => row.background)).size).toBe(3);
    expect(headingStyle.foreground).not.toBe(leafStyle.foreground);
    expect(branchStyle.foreground).not.toBe(leafStyle.foreground);
    expect(headingStyle.separator).toBe("solid");
    for (const role of roles) expect(role.contrast).toBeGreaterThanOrEqual(4.5);
    await branch.click();
    await tree.press("ArrowLeft");
    await page.mouse.move(500, 15);
    const active = await copyRoleAppearance(branch);
    expect(active.background).not.toBe(branchStyle.background);
    expect(active.contrast).toBeGreaterThanOrEqual(4.5);
    await branch.hover();
    const activeHover = await copyRoleAppearance(branch);
    expect(activeHover.background).not.toBe(active.background);
    expect(activeHover.contrast).toBeGreaterThanOrEqual(4.5);
    expect(activeHover.outline).toBe("solid");
    expect(activeHover.stripe).toBe("3px");
    expect(await branch.evaluate(node => getComputedStyle(node, "::before").content)).toBe('""');
    expect(pageErrors).toEqual([]);
  } finally {
    await page.close();
  }
});

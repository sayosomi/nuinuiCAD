import { seedReferencePickOccurrenceDraft } from "../model/referencePickOrderedOccurrences";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { candidateWheelDeltaFor } from "../components/canvasCandidateWheel";
import { referencePickCandidates, type ReferencePickCandidate } from "../model/referencePickCandidates";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import type { ReferencePickHover, ReferencePickNumericPropertySession } from "../model/referencePickSession";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import type { CadElement, ComputedJoinedPath, ComputedLine, EvaluationResult } from "../types/geometry";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { webviewPresentationFor } from "../../vscode-extension/src/webviewPresentationLocalization";
import type { ReferencePickCandidatePreview, VscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import { webviewCanvasPresentationFor } from "./webviewCanvasPresentation";
import { VSCodeReferencePickOverlay } from "./VSCodeReferencePickOverlay";
import { rankReferencePickPointHits } from "./referencePickPointRanking";
import {
  compositeCssColorOver,
  contrastRatio,
  parseCssColor,
  resolveVSCodeCanvasTheme
} from "./vscodeCanvasTheme";

const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
const cssRules = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, declarations]) => ({
  selectors: selectors?.split(",").map((selector) => selector.trim()) ?? [],
  declarations: declarations ?? ""
}));

const cssValue = (selector: string, property: string): string | null => {
  const propertyPattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "i");
  const matchingRule = [...cssRules].reverse().find((rule) =>
    rule.selectors.includes(selector) && propertyPattern.test(rule.declarations)
  );
  return matchingRule?.declarations.match(propertyPattern)?.[1]?.trim() ?? null;
};

const sessionFor = ({
  expectedGeometryInterface = "line",
  role = "geometry",
  multiplicity = "single",
  draftReferences = [],
  candidates = [],
  syntax,
  requestId = 1,
  numericProperty,
  hover = null,
  status = "active",
  preserveSourceFocus = false
}: {
  expectedGeometryInterface?: "point" | "line" | "path";
  role?: "geometry" | "endpoint" | "numericPropertyBase";
  multiplicity?: "single" | "multiple";
  draftReferences?: readonly { base: string; pointKey?: string }[];
  candidates?: readonly ReferencePickCandidate[];
  syntax?: "transformationTarget";
  requestId?: number;
  numericProperty?: ReferencePickNumericPropertySession | null;
  hover?: ReferencePickHover | null;
  status?: "active" | "confirmed" | "canceled";
  preserveSourceFocus?: boolean;
} = {}): VscodeReferencePickCanvasSession => ({
  stagedAuthoredMembers: true,
  request: { requestId, ...(preserveSourceFocus ? { preserveSourceFocus: true } : {}) },
  target: {
    ...(syntax ? { syntax } : {}),
    expectedGeometryInterface,
    role,
    multiplicity,
    ...(numericProperty ? { numericProperty: numericProperty.target } : role === "numericPropertyBase"
      ? { numericProperty: { kind: "propertySelectionRequired" as const } }
      : {})
  },
  candidates,
  draft: {
    expectedGeometryInterface,
    role,
    multiplicity,
    hover,
    draftReferences,
    occurrenceDraft:seedReferencePickOccurrenceDraft(draftReferences,true),
    numericProperty: numericProperty ?? (role === "numericPropertyBase" ? {
      target: { kind: "propertySelectionRequired" },
      stage: "geometrySelection",
      selectedGeometry: null,
      properties: [],
      draft: null
    } : null),
    status
  }
} as unknown as VscodeReferencePickCanvasSession);

const pointCandidate = ({
  elementId,
  reference,
  label = reference.pointKey ?? reference.base,
  x = 0,
  y = 0,
  anchor = { mode: "reference", pointId: elementId }
}: {
  elementId: string;
  reference: { base: string; pointKey?: string };
  label?: string;
  x?: number;
  y?: number;
  anchor?: { mode: "reference"; pointId: string } | { mode: "derived"; elementId: string; pointKey: string };
}): ReferencePickCandidate => ({
  elementId,
  actualGeometryInterface: "point",
  options: [{
    kind: "point",
    label,
    anchor,
    point: { kind: "point", elementId, name: label, x, y },
    reference
  }]
});

type OverlayCallbacks = {
  onCandidatePreview?: (preview: ReferencePickCandidatePreview | null) => void;
  onHover: (hover: ReferencePickHover | null) => void;
  onSelect: (selection: ReferencePickHover | null, paintedFillIsCurrent?:()=>boolean) => void;
  onSelectNumericProperty: (property: NumericComputedGeometryProperty) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

const renderOverlay = (
  session: VscodeReferencePickCanvasSession,
  overrides: Partial<OverlayCallbacks> = {},
  surface: {
    elements?: CadElement[];
    evaluation?: EvaluationResult;
    canvasLayerPresentation?: CanvasLayerPresentation;
    canvasTheme?: typeof LEGACY_CANVAS_THEME;
    showCanvasGeometryNames?: boolean;
    viewportSize?: { width: number; height: number };
    visibleTopInset?: number;
    rankPointHits?: Parameters<typeof VSCodeReferencePickOverlay>[0]["rankPointHits"];
    paintedFillHit?: Parameters<typeof VSCodeReferencePickOverlay>[0]["paintedFillHit"];
  } = {},
  presentation?: ReturnType<typeof webviewCanvasPresentationFor>
) => {
  const viewport = document.createElement("div");
  viewport.tabIndex = 0;
  document.body.append(viewport);
  const callbacks: OverlayCallbacks = {
    onCandidatePreview: overrides.onCandidatePreview,
    onHover: overrides.onHover ?? vi.fn<(hover: ReferencePickHover | null) => void>(),
    onSelect: overrides.onSelect ?? vi.fn<(selection: ReferencePickHover | null, paintedFillIsCurrent?:()=>boolean) => void>(),
    onSelectNumericProperty: overrides.onSelectNumericProperty ?? vi.fn<(property: NumericComputedGeometryProperty) => void>(),
    onConfirm: overrides.onConfirm ?? vi.fn<() => void>(),
    onCancel: overrides.onCancel ?? vi.fn<() => void>()
  };
  const elementFor = (nextSession: VscodeReferencePickCanvasSession, nextSurface: typeof surface) =>
    createElement(VSCodeReferencePickOverlay, ({
      canvasFocusRef: { current: viewport },
      viewportSize: nextSurface.viewportSize ?? { width: 640, height: 480 },
      visibleTopInset: nextSurface.visibleTopInset,
      rankPointHits: nextSurface.rankPointHits,
      paintedFillHit: nextSurface.paintedFillHit,
      canvasViewport: { panX: 0, panY: 0, zoom: 1 },
      canvasTheme: nextSurface.canvasTheme ?? LEGACY_CANVAS_THEME,
      elements: nextSurface.elements ?? [],
      evaluation: nextSurface.evaluation ?? emptyEvaluationResult(nextSurface.elements ?? []),


      canvasLayerPresentation: nextSurface.canvasLayerPresentation,
      session: nextSession,
      onCandidatePreview: callbacks.onCandidatePreview,
      onHover: callbacks.onHover,
      onSelect: callbacks.onSelect,
      onSelectNumericProperty: callbacks.onSelectNumericProperty,
      onConfirm: callbacks.onConfirm,
      onCancel: callbacks.onCancel,
      presentation,
      showCanvasGeometryNames: nextSurface.showCanvasGeometryNames ?? false
    } as unknown) as Parameters<typeof VSCodeReferencePickOverlay>[0]);
  const view = render(elementFor(session, surface), { container: viewport });
  return {
    viewport,
    callbacks,
    view,
    rerender: (nextSession = session, nextSurface = surface) => view.rerender(elementFor(nextSession, nextSurface))
  };
};

const numericLineElement: CadElement = {
  id: "Base",
  name: "Base",
  type: "line",
  activity: "visible",
  startPoint: { mode: "coordinate", x: -100, y: 0 },
  endPoint: { mode: "coordinate", x: 100, y: 0 }
};

const numericLineGeometry: ComputedLine = {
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

const numericLineEvaluation: EvaluationResult = {
  ...emptyEvaluationResult([numericLineElement]),
  computedGeometry: new Map([["Base", numericLineGeometry]]),
  evaluatedElementIds: new Set(["Base"]),
  effectiveVisibleElementIds: new Set(["Base"]),
  effectiveEnabledElementIds: new Set(["Base"])
};

const numericLineCandidate: ReferencePickCandidate = {
  elementId: "Base",
  actualGeometryInterface: "line",
  options: [{
    kind: "numericProperty",
    label: "Base",
    reference: { base: "Base" },
    subgeometry: { kind: "body" },
    properties: ["length", "startAngleDeg"]
  }]
};

const numericLineStartCandidate: ReferencePickCandidate = {
  elementId: "Base",
  actualGeometryInterface: "line",
  options: [
    {
      kind: "numericProperty",
      label: "Base",
      reference: { base: "Base" },
      subgeometry: { kind: "body" },
      properties: ["length"]
    },
    {
      kind: "numericProperty",
      label: "Base.始点",
      reference: { base: "Base" },
      subgeometry: {
        kind: "point",
        anchor: { mode: "derived", elementId: "Base", pointKey: "start" }
      },
      properties: ["startPoint.x", "startPoint.y", "startAngleDeg"],
      point: numericLineGeometry.start
    },
    {
      kind: "numericProperty",
      label: "Base.終点",
      reference: { base: "Base" },
      subgeometry: {
        kind: "point",
        anchor: { mode: "derived", elementId: "Base", pointKey: "end" }
      },
      properties: ["endPoint.x", "endPoint.y", "endAngleDeg"],
      point: numericLineGeometry.end
    }
  ]
};

const generatedPickNameSource = [
  "nui 1",
  "for i in range(min: 0, max: 2, step: 1) {",
  "  line Mark = segment(start: (i * 30 + 10, i * 18 + 12), end: (i * 30 + 22, i * 18 + 12))",
  "}"
].join("\n");

const generatedPickNameSurface = () => {
  const compiled = compileFreshCanonicalText(generatedPickNameSource).currentCompiled;
  const elements = compiled.document?.elements ?? [];
  const evaluation = evaluateElements(elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: undefined
  }));
  const lines = [...evaluation.computedGeometry.values()]
    .filter((geometry): geometry is ComputedLine => geometry.kind === "line")
    .sort((left, right) => left.name.localeCompare(right.name));
  const candidates: ReferencePickCandidate[] = lines.map((line, index) => ({
    elementId: line.elementId,
    actualGeometryInterface: "line",
    options: [
      { kind: "geometry", label: `Mark[${index}]`, reference: { base: "Mark", occurrenceIndex: index } },
      {
        kind: "geometry",
        label: `Mark[${index}].end`,
        reference: { base: "Mark", occurrenceIndex: index, pointKey: "end" }
      }
    ]
  }));
  return { elements, evaluation, lines, candidates };
};

const vscodeThemeFor = (foreground: string, background: string, accent: string, muted = "#616161") =>
  resolveVSCodeCanvasTheme({
    getPropertyValue: (name) => ({
      "--vscode-editor-foreground": foreground,
      "--vscode-editor-background": background,
      "--vscode-focusBorder": accent,
      "--vscode-descriptionForeground": muted
    })[name as "--vscode-editor-foreground" | "--vscode-editor-background" | "--vscode-focusBorder" | "--vscode-descriptionForeground"] ?? ""
  });

const mixColor = (foreground: string, background: string, amount: number) => {
  const from = parseCssColor(foreground);
  const to = parseCssColor(background);
  if (!from || !to) throw new Error("Expected theme colors to parse");
  return {
    red: from.red * amount + to.red * (1 - amount),
    green: from.green * amount + to.green * (1 - amount),
    blue: from.blue * amount + to.blue * (1 - amount),
    alpha: 1,
    hasExplicitAlpha: false
  };
};

const effectivePickContrast = (theme: typeof LEGACY_CANVAS_THEME, opacity: number) => {
  const pick = parseCssColor(theme.pickCandidate);
  const background = parseCssColor(theme.background);
  if (!pick || !background) throw new Error("Expected pick theme colors to parse");
  const visiblePick = compositeCssColorOver({
    ...pick,
    alpha: pick.alpha * opacity,
    hasExplicitAlpha: true
  }, background);
  return contrastRatio(visiblePick, background);
};

const joinedPathElement: CadElement = {
  id: "Joined",
  name: "Joined",
  type: "joinedPath",
  activity: "visible",
  pathIds: ["Source"],
  closed: false
};

const joinedPathGeometry: ComputedJoinedPath = {
  kind: "joinedPath",
  elementId: "Joined",
  name: "Joined",
  pathIds: ["Source"],
  start: { kind: "point", elementId: "Joined:start", name: "start", x: -20, y: 20 },
  end: { kind: "point", elementId: "Joined:end", name: "end", x: 20, y: 20 },
  segments: [{
    kind: "line",
    start: { kind: "point", elementId: "Joined:start", name: "start", x: -20, y: 20 },
    end: { kind: "point", elementId: "Joined:end", name: "end", x: 20, y: 20 },
    length: 40
  }],
  closed: false,
  length: 40,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 0
};

describe("VSCodeReferencePickOverlay", () => {
  it("#2951 does not revive a painted fill proof under a replacement Pick request",()=>{
    const compiled=compileFreshCanonicalText(["nui 1","line Box=polyline(points:[(-20,-20),(20,-20),(20,20),(-20,20)],closed:true)"].join("\n"));
    if(!compiled.doc.document)throw Error("expected closed path");
    const elements=compiled.doc.document.elements;
    const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
    const box=elements.find(element=>element.name==="Box")!;
    const candidate:ReferencePickCandidate={elementId:box.id,actualGeometryInterface:"path",options:[
      {kind:"geometry",label:"Box",reference:{base:"Box"}}
    ]};
    const paintedFillHit=()=>({rank:1,isCurrent:()=>true});
    const onSelect=vi.fn<(selection:ReferencePickHover|null,current?:()=>boolean)=>void>();
    const session=(requestId:number,status:"active"|"canceled"="active")=>sessionFor({
      expectedGeometryInterface:"path",requestId,status,candidates:[candidate]
    });
    const surface={elements,evaluation,paintedFillHit};
    const {viewport,rerender,view}=renderOverlay(session(71),{onSelect},surface);
    const click=()=>fireEvent.pointerDown(viewport,{button:0,clientX:320,clientY:240});
    try{
      click();
      const old=onSelect.mock.calls.at(-1)?.[1];expect(old?.()).toBe(true);
      rerender(session(72));expect(old?.()).toBe(false);
      click();
      const fresh=onSelect.mock.calls.at(-1)?.[1];
      expect(fresh?.()).toBe(true);expect(fresh).not.toBe(old);
      rerender(session(72,"canceled"));expect(fresh?.()).toBe(false);
      rerender(session(72));expect(fresh?.()).toBe(false);
      click();expect(onSelect.mock.calls.at(-1)?.[1]?.()).toBe(true);
    }finally{view.unmount();viewport.remove();}
  });

  it("applies the visible top inset to Browse, target-bound and numeric candidate popups", () => {
    const surface = {
      viewportSize: { width: 640, height: 480 },
      visibleTopInset: 56,
      elements: [numericLineElement],
      evaluation: numericLineEvaluation
    };
    const expectBoundedPopup = (selector: string) => {
      const popup = document.querySelector(selector);
      expect(popup).toHaveAttribute("data-canvas-popup-bounded", "true");
    };

    const browseCandidates = [
      pointCandidate({ elementId: "browse-A", reference: { base: "BrowseA" } }),
      pointCandidate({ elementId: "browse-B", reference: { base: "BrowseB" } })
    ];
    const browse = renderOverlay({
      ...sessionFor({ expectedGeometryInterface: "point", candidates: browseCandidates }),
      target: null
    }, {}, surface);
    fireEvent.pointerDown(browse.viewport, { button: 0, clientX: 320, clientY: 240 });
    expectBoundedPopup(".reference-pick-candidate-tree");
    browse.view.unmount();
    browse.viewport.remove();

    const targetBound = renderOverlay(sessionFor({
      expectedGeometryInterface: "point",
      candidates: [
        pointCandidate({ elementId: "A", reference: { base: "A" } }),
        pointCandidate({ elementId: "B", reference: { base: "B" } })
      ]
    }), {}, surface);
    fireEvent.pointerDown(targetBound.viewport, { button: 0, clientX: 320, clientY: 240 });
    expectBoundedPopup(".reference-pick-candidate-menu");
    targetBound.view.unmount();
    targetBound.viewport.remove();

    const numeric = renderOverlay(sessionFor({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      candidates: [numericLineCandidate]
    }), {}, surface);
    fireEvent.pointerDown(numeric.viewport, { button: 0, clientX: 320, clientY: 240 });
    expectBoundedPopup(".canvas-overlap-candidate-menu");
    numeric.view.unmount();
    numeric.viewport.remove();
  });

  it("#2901 discards a hover receipt on hidden, deleted and replaced candidates without touching the draft", () => {
    const defaultLayerId = "default", hiddenLayerId = "guide";
    const a = pointCandidate({elementId:"A",reference:{base:"Shift"},x:0,y:0});
    const b = pointCandidate({elementId:"B",reference:{base:"Other"},x:40,y:0});
    const session = sessionFor({expectedGeometryInterface:"point",candidates:[a,b]});
    const layer:CanvasLayerPresentation = {
      layers:[{id:defaultLayerId,name:"default",label:"default",isDefault:true},
        {id:hiddenLayerId,name:"guide",label:"guide",isDefault:false}],
      hiddenLayerIds:new Set(), layerIdByElementId:new Map([["A",hiddenLayerId],["B",defaultLayerId]]),
      unmappedModuleDrawableIds:new Set()
    };
    const onCandidatePreview=vi.fn<(preview:ReferencePickCandidatePreview|null)=>void>();
    const evaluation=emptyEvaluationResult([]);
    const rendered=renderOverlay(session,{onCandidatePreview},{canvasLayerPresentation:layer,evaluation});
    const move=()=>fireEvent.pointerMove(rendered.viewport,{clientX:320,clientY:240});
    move();
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate:a,option:a.options[0]});
    rendered.rerender(session,{canvasLayerPresentation:{...layer,hiddenLayerIds:new Set([hiddenLayerId])},evaluation});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    rendered.rerender(session,{canvasLayerPresentation:layer,evaluation});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null); // no stale resurrection
    move();
    rendered.rerender({...session,candidates:[b]},{canvasLayerPresentation:layer,evaluation});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    rendered.rerender(session,{canvasLayerPresentation:layer,evaluation});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    move();
    rendered.rerender({...session,request:{...session.request,requestId:2}},{canvasLayerPresentation:layer,evaluation});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    // A size change without a pointer move invalidates the old hit position.
    const next={...session,request:{...session.request,requestId:3}};
    rendered.rerender(next,{canvasLayerPresentation:layer,evaluation});
    move();
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:next.request,candidate:a,option:a.options[0]});
    rendered.rerender(next,{canvasLayerPresentation:layer,evaluation,viewportSize:{width:800,height:480}});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    expect(rendered.callbacks.onSelect).not.toHaveBeenCalled();
    expect(rendered.callbacks.onConfirm).not.toHaveBeenCalled();
    rendered.view.unmount();rendered.viewport.remove();
  });

  it("removes newly hidden choices from an already open Pick candidate menu", () => {
    const defaultLayerId = "source-layer:builtin:default";
    const seamLayerId = "canvas-layer-name:\"seam_layer\"";
    const candidates = [
      pointCandidate({ elementId: "A", reference: { base: "A" } }),
      pointCandidate({ elementId: "B", reference: { base: "B" } })
    ];
    const presentation: CanvasLayerPresentation = {
      layers: [
        { id: defaultLayerId, name: "default", label: "default", isDefault: true },
        { id: seamLayerId, name: "seam_layer", label: "seam_layer", isDefault: false }
      ],
      hiddenLayerIds: new Set(),
      layerIdByElementId: new Map([["A", defaultLayerId], ["B", seamLayerId]]),
      unmappedModuleDrawableIds: new Set()
    };
    const rendered = renderOverlay(sessionFor({ expectedGeometryInterface: "point", candidates }), {}, {
      canvasLayerPresentation: presentation
    });
    fireEvent.pointerDown(rendered.viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option").map(option => option.querySelector("strong")?.textContent))
      .toEqual(["B", "A"]);

    rendered.rerender(sessionFor({ expectedGeometryInterface: "point", candidates }), {
      canvasLayerPresentation: { ...presentation, hiddenLayerIds: new Set([defaultLayerId]) }
    });
    expect(screen.getAllByRole("option").map(option => option.querySelector("strong")?.textContent))
      .toEqual(["B"]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(rendered.callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "B", reference: { base: "B" } });

    rendered.view.unmount();
    rendered.viewport.remove();
  });

  it("hides stale Pick visuals and hit targets when their live Canvas Layer is hidden", () => {
    const defaultLayerId = "source-layer:builtin:default";
    const layerPresentation: CanvasLayerPresentation = {
      layers: [{ id: defaultLayerId, name: "default", label: "default", isDefault: true }],
      hiddenLayerIds: new Set([defaultLayerId]),
      layerIdByElementId: new Map([[numericLineElement.id, defaultLayerId]]),
      unmappedModuleDrawableIds: new Set()
    };
    const { viewport, callbacks, view } = renderOverlay(
      sessionFor({ candidates: [numericLineCandidate] }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation, canvasLayerPresentation: layerPresentation }
    );

    expect(viewport.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(0);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(callbacks.onSelect).not.toHaveBeenCalledWith({ candidateElementId: "Base", reference: { base: "Base" } });

    view.unmount();
    viewport.remove();
  });

  it.each([
    { label: "body", x: 320, key: null },
    { label: "start endpoint", x: 220, key: "start" },
    { label: "end endpoint", x: 420, key: "end" }
  ] as const)("#1601 excludes a coincident hidden line from numeric $label picking", ({ x, key }) => {
    const ids = ["Finish", "Draft"] as const;
    const layers = [
      { id: "finish", name: "finish", label: "finish", isDefault: false },
      { id: "draft", name: "draft", label: "draft", isDefault: false }
    ];
    const elements = ids.map(id => ({ ...numericLineElement, id, name: id }));
    const evaluation: EvaluationResult = {
      ...emptyEvaluationResult(elements),
      computedGeometry: new Map(ids.map(id => [id, {
        ...numericLineGeometry, elementId: id, name: id, start: { ...numericLineGeometry.start, elementId: `${id}:start` },
        end: { ...numericLineGeometry.end, elementId: `${id}:end` }
      }])),
      evaluatedElementIds: new Set(ids),
      effectiveVisibleElementIds: new Set(ids),
      effectiveEnabledElementIds: new Set(ids)
    };
    const candidates = ids.map(id => ({
      ...numericLineStartCandidate, elementId: id,
      options: numericLineStartCandidate.options.filter(option => option.kind === "numericProperty" && (
        key === null ? option.subgeometry.kind === "body" :
          option.subgeometry.kind === "point" && option.subgeometry.anchor.mode === "derived" && option.subgeometry.anchor.pointKey === key
      )).map(option => ({
        ...option, label: id, reference: { base: id },
        ...(option.kind === "numericProperty" && option.subgeometry.kind === "point" && option.subgeometry.anchor.mode === "derived"
          ? { subgeometry: { ...option.subgeometry, anchor: { ...option.subgeometry.anchor, elementId: id } } } : {})
      }))
    }));
    const presentation: CanvasLayerPresentation = {
      layers,
      hiddenLayerIds: new Set(["draft"]),
      layerIdByElementId: new Map([["Finish", "finish"], ["Draft", "draft"]]),
      unmappedModuleDrawableIds: new Set()
    };
    const session = sessionFor({ expectedGeometryInterface: "path", role: "numericPropertyBase", candidates });
    const { viewport, callbacks, view } = renderOverlay(session, {}, { elements, evaluation, canvasLayerPresentation: presentation });
    try {
      fireEvent.pointerDown(viewport, { button: 0, clientX: x, clientY: 240 });
      const properties = screen.getAllByRole("option");
      expect(properties.map(option => option.querySelector("small")?.textContent)).toEqual(
        properties.map(() => "Finish")
      );
      expect(properties.map(option => option.querySelector("strong")?.textContent)).toContain(
        key === null ? "Finish#length" : `Finish#${key}#x`
      );
      expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        candidateElementId: "Finish", reference: { base: "Finish" },
        numericSubgeometry: key === null ? { kind: "body" } : {
          kind: "point", anchor: { mode: "derived", elementId: "Finish", pointKey: key }
        }
      }));
    } finally {
      view.unmount();
      viewport.remove();
    }
  });

  it("selects an unambiguous geometry option in one click", () => {
    const candidate: ReferencePickCandidate = { elementId: "Base", actualGeometryInterface: "line",
      options: [{ kind: "geometry", label: "Base", reference: { base: "Base" } }] };
    const { viewport, callbacks, view } = renderOverlay(sessionFor({ candidates: [candidate] }), {}, {
      elements: [numericLineElement], evaluation: numericLineEvaluation
    });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "Base", reference: { base: "Base" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    view.unmount();
    viewport.remove();
  });

  it("keeps qualified overlapping geometry choices readable and activates their exact owners", () => {
    const sampleId = `runtime-${"a".repeat(120)}`;
    const anotherId = `runtime-${"b".repeat(120)}`;
    const elements: CadElement[] = [sampleId, anotherId].map(id => ({
      ...numericLineElement,
      id,
      name: "BC"
    }));
    const geometryFor = (id: string): ComputedLine => ({
      ...numericLineGeometry,
      elementId: id,
      name: "BC",
      start: { ...numericLineGeometry.start, elementId: `${id}:start` },
      end: { ...numericLineGeometry.end, elementId: `${id}:end` }
    });
    const evaluation: EvaluationResult = {
      ...emptyEvaluationResult(elements),
      computedGeometry: new Map(elements.map(({ id }) => [id, geometryFor(id)])),
      evaluatedElementIds: new Set([sampleId, anotherId]),
      effectiveVisibleElementIds: new Set([sampleId, anotherId]),
      effectiveEnabledElementIds: new Set([sampleId, anotherId])
    };
    const candidates: ReferencePickCandidate[] = [
      {
        elementId: sampleId,
        actualGeometryInterface: "line",
        options: [{ kind: "geometry", label: "Sample::BC", reference: { base: "Sample::BC" } }]
      },
      {
        elementId: anotherId,
        actualGeometryInterface: "line",
        options: [{ kind: "geometry", label: "Another::BC", reference: { base: "Another::BC" } }]
      }
    ];
    const expectedByLabel = new Map([
      ["Sample::BC", { candidateElementId: sampleId, reference: { base: "Sample::BC" } }],
      ["Another::BC", { candidateElementId: anotherId, reference: { base: "Another::BC" } }]
    ]);
    const onSelect = vi.fn<(selection: ReferencePickHover | null) => void>();
    const { viewport, view } = renderOverlay(sessionFor({ candidates }), { onSelect }, { elements, evaluation });
    const openMenu = () => fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const options = () => screen.getAllByRole("option");
    const optionLabel = (option: HTMLElement) => option.querySelector("strong")?.textContent ?? "";

    openMenu();
    expect(options()).toHaveLength(2);
    expect(options().map(optionLabel)).toEqual(["Another::BC", "Sample::BC"]);
    expect(options().map(option => option.querySelector("small")?.textContent ?? "")).toEqual(["", ""]);
    expect(document.querySelector(".canvas-overlap-candidate-menu"))
      .toHaveClass("reference-pick-candidate-menu");

    const anotherOption = options().find(option => optionLabel(option) === "Another::BC");
    expect(anotherOption).toBeDefined();
    fireEvent.pointerDown(anotherOption!, { button: 0 });
    fireEvent.click(anotherOption!);
    expect(onSelect).toHaveBeenNthCalledWith(1, expectedByLabel.get("Another::BC"));

    openMenu();
    const keyboardTargetLabel = optionLabel(options()[1]!);
    const keyboardTarget = expectedByLabel.get(keyboardTargetLabel);
    expect(keyboardTargetLabel).toBe("Sample::BC");
    expect(keyboardTarget).toBeDefined();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelect).toHaveBeenNthCalledWith(2, keyboardTarget);

    view.unmount();
    viewport.remove();
  });

  it("uses canonical geometry alternatives, deduplicates options, and dismisses the menu without selecting", () => {
    const candidate: ReferencePickCandidate = { elementId: "Base", actualGeometryInterface: "line",
      options: [
        { kind: "geometry", label: "Base", reference: { base: "Base" } },
        { kind: "geometry", label: "Base#end", reference: { base: "Base", pointKey: "end" } },
        { kind: "geometry", label: "Base", reference: { base: "Base" } }
      ] };
    const onCandidatePreview = vi.fn<(preview: ReferencePickCandidatePreview | null) => void>();
    const session = sessionFor({ candidates: [candidate] });
    const { viewport, callbacks, view } = renderOverlay(session, {onCandidatePreview}, {
      elements: [numericLineElement], evaluation: numericLineEvaluation
    });
    fireEvent.pointerMove(viewport, {clientX:320,clientY:240});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent))
      .toEqual(["Base", "Base#end"]);
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option:candidate.options[0]});
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option:candidate.options[1]});
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    expect(callbacks.onCancel).not.toHaveBeenCalled();
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "Base", reference: { base: "Base", pointKey: "end" } });
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it.each([undefined, "transformationTarget"] as const)("#2901 duplicate canonical geometry options remain a unique hover (%s)", syntax => {
    const option = {kind:"geometry" as const,label:"Base",reference:{base:"Base"}};
    const candidate:ReferencePickCandidate = {elementId:"Base",actualGeometryInterface:"line",options:[option,{...option}]};
    const session=sessionFor({syntax,candidates:[candidate]});
    const onCandidatePreview=vi.fn<(preview:ReferencePickCandidatePreview|null)=>void>();
    const {viewport,callbacks,view}=renderOverlay(session,{onCandidatePreview},{elements:[numericLineElement],evaluation:numericLineEvaluation});
    fireEvent.pointerMove(viewport,{clientX:320,clientY:240});
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option});
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    fireEvent.pointerDown(viewport,{button:0,clientX:320,clientY:240});
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({candidateElementId:"Base",reference:{base:"Base"}});
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();viewport.remove();
  });

  it("keeps bulk selection in Details and never activates a hidden option on collapse", () => {
    const candidate: ReferencePickCandidate = {
      elementId: "Base",
      actualGeometryInterface: "line",
      options: [
        { kind: "geometry", label: "Mark", reference: { base: "Mark" } },
        { kind: "geometry", label: "Mark#end", reference: { base: "Mark", pointKey: "end" } },
        { kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } },
        { kind: "geometry", label: "Mark[1]#end", reference: { base: "Mark", occurrenceIndex: 1, pointKey: "end" } }
      ]
    };
    const onCandidatePreview = vi.fn<(preview: ReferencePickCandidatePreview | null) => void>();
    const session = sessionFor({ syntax: "transformationTarget", candidates: [candidate] });
    const { viewport, callbacks, view } = renderOverlay(
      session,
      {onCandidatePreview},
      { elements: [numericLineElement], evaluation: numericLineEvaluation },
      webviewCanvasPresentationFor(webviewPresentationFor("en"))
    );

    fireEvent.pointerMove(viewport, {clientX:320,clientY:240});
    expect(onCandidatePreview).toHaveBeenLastCalledWith(null);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option:candidate.options[2]});
    const listbox = screen.getByRole("listbox", { name: "Reference Pick geometry candidates" });
    const labels = () => screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent);
    expect(labels()).toEqual(["Mark[1]", "Mark[1]#end"]);
    const disclosure = screen.getByRole("button", { name: "Other candidates / Details" });
    expect(disclosure).not.toHaveAttribute("role", "option");
    expect(listbox).not.toContainElement(disclosure);
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(callbacks.onSelect).not.toHaveBeenCalled();

    fireEvent.keyDown(disclosure, { key: "Enter" });
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(labels()).toEqual(["Mark[1]", "Mark[1]#end", "Mark", "Mark#end"]);
    expect(document.activeElement).toBe(viewport);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[3]).toHaveAttribute("aria-selected", "true");
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option:candidate.options[1]});
    disclosure.focus();
    fireEvent.keyDown(disclosure, { key: " " });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(labels()).toEqual(["Mark[1]", "Mark[1]#end"]);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    expect(onCandidatePreview).toHaveBeenLastCalledWith({request:session.request,candidate,option:candidate.options[2]});
    expect(document.activeElement).toBe(viewport);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
      candidateElementId: "Base",
      reference: { base: "Mark", occurrenceIndex: 1 }
    });
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    view.unmount();
    viewport.remove();
  });

  it.each([
    {
      group: "primary",
      expanded: false,
      optionLabel: "Mark[1]#end",
      expectedReference: { base: "Mark", occurrenceIndex: 1, pointKey: "end" }
    },
    {
      group: "expanded details",
      expanded: true,
      optionLabel: "Mark",
      expectedReference: { base: "Mark" }
    }
  ])("Enter activates the focused non-active $group option", ({ expanded, optionLabel, expectedReference }) => {
    const candidate: ReferencePickCandidate = {
      elementId: "Base",
      actualGeometryInterface: "line",
      options: [
        { kind: "geometry", label: "Mark", reference: { base: "Mark" } },
        { kind: "geometry", label: "Mark#end", reference: { base: "Mark", pointKey: "end" } },
        { kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } },
        { kind: "geometry", label: "Mark[1]#end", reference: { base: "Mark", occurrenceIndex: 1, pointKey: "end" } }
      ]
    };
    const { viewport, callbacks, view } = renderOverlay(
      sessionFor({ syntax: "transformationTarget", candidates: [candidate] }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    if (expanded) fireEvent.click(screen.getByRole("button", { name: "Other candidates / Details" }));

    const focusedOption = screen.getAllByRole("option").find(option =>
      option.querySelector("strong")?.textContent === optionLabel
    );
    expect(focusedOption).toBeDefined();
    focusedOption!.focus();
    expect(document.activeElement).toBe(focusedOption);
    fireEvent.keyDown(focusedOption!, { key: "Enter" });

    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
      candidateElementId: "Base",
      reference: expectedReference
    });
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it("allows pointer selection of an explicitly expanded bulk detail", () => {
    const candidate: ReferencePickCandidate = {
      elementId: "Base",
      actualGeometryInterface: "line",
      options: [
        { kind: "geometry", label: "Mark", reference: { base: "Mark" } },
        { kind: "geometry", label: "Mark#end", reference: { base: "Mark", pointKey: "end" } },
        { kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } },
        { kind: "geometry", label: "Mark[1]#end", reference: { base: "Mark", occurrenceIndex: 1, pointKey: "end" } }
      ]
    };
    const { viewport, callbacks, view } = renderOverlay(
      sessionFor({ syntax: "transformationTarget", candidates: [candidate] }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const disclosure = screen.getByRole("button", { name: "Other candidates / Details" });
    fireEvent.click(disclosure);
    const bulk = screen.getAllByRole("option").find(option => option.querySelector("strong")?.textContent === "Mark");
    expect(bulk).toBeDefined();
    fireEvent.click(bulk!);
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "Base", reference: { base: "Mark" } });
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it("keeps overlapping real owners in hit priority even when their canonical options are equal", () => {
    const baseId = `runtime-${"a".repeat(120)}`;
    const otherId = `runtime-${"b".repeat(120)}`;
    const base = { ...numericLineElement, id: baseId, name: "Base" };
    const other = { ...numericLineElement, id: otherId, name: "Other" };
    const geometryFor = (elementId: string, name: string): ComputedLine => ({
      ...numericLineGeometry,
      elementId,
      name,
      start: { ...numericLineGeometry.start, elementId: `${elementId}:start` },
      end: { ...numericLineGeometry.end, elementId: `${elementId}:end` }
    });
    const evaluation: EvaluationResult = {
      ...emptyEvaluationResult([base, other]),
      computedGeometry: new Map([
        [baseId, geometryFor(baseId, "Base")],
        [otherId, geometryFor(otherId, "Other")]
      ]),
      effectiveVisibleElementIds: new Set([baseId, otherId]),
      effectiveEnabledElementIds: new Set([baseId, otherId]),
      evaluatedElementIds: new Set([baseId, otherId])
    };
    const candidates: ReferencePickCandidate[] = [baseId, otherId].map(elementId => ({
      elementId,
      actualGeometryInterface: "line",
      options: [{ kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } }]
    }));
    const { viewport, callbacks, view } = renderOverlay(
      sessionFor({ syntax: "transformationTarget", candidates }),
      {},
      { elements: [base, other], evaluation }
    );

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option").map(option => option.querySelector("small")!.textContent)).toEqual([
      "This generated occurrence · Other",
      "This generated occurrence · Base"
    ]);
    const baseOption = screen.getAllByRole("option").find(option =>
      option.querySelector("small")?.textContent === "This generated occurrence · Base"
    );
    expect(baseOption).toBeDefined();
    const preview = () => viewport.querySelector("[data-reference-pick-menu-preview]");
    expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", otherId);
    fireEvent.pointerEnter(baseOption!);
    expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", baseId);
    fireEvent.pointerLeave(baseOption!);
    expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", otherId);
    fireEvent.click(baseOption!);
    expect(preview()).toBeNull();
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
      candidateElementId: baseId,
      reference: { base: "Mark", occurrenceIndex: 1 }
    });
    view.unmount();
    viewport.remove();
  });

  it("keeps runtime IDs as owner detail when equal references have no distinct readable owner names", () => {
    const firstId = `runtime-${"c".repeat(120)}`;
    const secondId = `runtime-${"d".repeat(120)}`;
    const elements: CadElement[] = [firstId, secondId].map(id => ({
      ...numericLineElement,
      id,
      name: "BC"
    }));
    const geometryFor = (id: string): ComputedLine => ({
      ...numericLineGeometry,
      elementId: id,
      name: "BC",
      start: { ...numericLineGeometry.start, elementId: `${id}:start` },
      end: { ...numericLineGeometry.end, elementId: `${id}:end` }
    });
    const evaluation: EvaluationResult = {
      ...emptyEvaluationResult(elements),
      computedGeometry: new Map(elements.map(({ id }) => [id, geometryFor(id)])),
      evaluatedElementIds: new Set([firstId, secondId]),
      effectiveVisibleElementIds: new Set([firstId, secondId]),
      effectiveEnabledElementIds: new Set([firstId, secondId])
    };
    const candidates: ReferencePickCandidate[] = [firstId, secondId].map(elementId => ({
      elementId,
      actualGeometryInterface: "line",
      options: [{ kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } }]
    }));
    const { viewport, view } = renderOverlay(
      sessionFor({ syntax: "transformationTarget", candidates }),
      {},
      { elements, evaluation }
    );

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });

    expect(screen.getAllByRole("option").map(option => option.querySelector("small")?.textContent).sort())
      .toEqual([
        `This generated occurrence · ${firstId}`,
        `This generated occurrence · ${secondId}`
      ].sort());

    view.unmount();
    viewport.remove();
  });

  it("cycles candidates with popup wheel and scrolls the active option into view", () => {
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    const scrolledLabels: string[] = [];
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(function (this: HTMLElement) {
        scrolledLabels.push(this.querySelector("strong")?.textContent ?? "");
      })
    });
    try {
      const candidate: ReferencePickCandidate = {
        elementId: "Base",
        actualGeometryInterface: "line",
        options: [
          { kind: "geometry", label: "Mark", reference: { base: "Mark" } },
          { kind: "geometry", label: "Mark#end", reference: { base: "Mark", pointKey: "end" } },
          { kind: "geometry", label: "Mark[1]", reference: { base: "Mark", occurrenceIndex: 1 } },
          { kind: "geometry", label: "Mark[1]#end", reference: { base: "Mark", occurrenceIndex: 1, pointKey: "end" } }
        ]
      };
      const { viewport, callbacks, view } = renderOverlay(
        sessionFor({ syntax: "transformationTarget", candidates: [candidate] }),
        {},
        { elements: [numericLineElement], evaluation: numericLineEvaluation }
      );
      fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
      const labels = () => screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent);
      expect(labels()).toEqual(["Mark[1]", "Mark[1]#end"]);

      const popup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
      if (!popup) throw new Error("Missing Reference Pick candidate popup");
      fireEvent.wheel(popup, { deltaY: 24, deltaMode: 0 });
      expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
      fireEvent.wheel(popup, { deltaY: 24, deltaMode: 0 });
      expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
      expect(labels()).toEqual(["Mark[1]", "Mark[1]#end"]);
      expect(callbacks.onSelect).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Other candidates / Details" }));
      fireEvent.wheel(popup, { deltaY: 24, deltaMode: 0 });
      fireEvent.wheel(popup, { deltaY: 24, deltaMode: 0 });
      fireEvent.wheel(popup, { deltaY: 24, deltaMode: 0 });
      const detailBase = screen.getAllByRole("option").find(option =>
        option.querySelector("strong")?.textContent === "Mark#end"
      );
      expect(detailBase).toHaveAttribute("aria-selected", "true");
      expect(scrolledLabels).toContain("Mark#end");
      expect(document.querySelector(".canvas-overlap-candidate-menu__contents")).toHaveStyle({ overflowY: "auto" });
      expect(document.querySelector(".canvas-overlap-candidate-menu__contents")).toHaveStyle({ maxHeight: "418px" });
      view.unmount();
      viewport.remove();
    } finally {
      if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
      else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("lets a long candidate popup consume wheel for scrolling and leaves outside wheel to Canvas", () => {
    const { viewport, view } = renderOverlay(sessionFor({
      expectedGeometryInterface: "point",
      candidates: [
        pointCandidate({ elementId: "A", reference: { base: "A" } }),
        pointCandidate({ elementId: "B", reference: { base: "B" } })
      ]
    }));
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const popup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
    if (!popup) throw new Error("Missing Reference Pick candidate popup");
    Object.defineProperties(popup, {
      clientHeight: { configurable: true, value: 40 },
      scrollHeight: { configurable: true, value: 160 },
      scrollTop: { configurable: true, value: 0, writable: true }
    });
    const canvasWheel = vi.fn();
    viewport.addEventListener("wheel", canvasWheel);

    const popupWheel = new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => popup.querySelector("button")!.dispatchEvent(popupWheel));
    expect(popupWheel.defaultPrevented).toBe(false);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    expect(canvasWheel).not.toHaveBeenCalled();

    const outsideWheel = new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => viewport.dispatchEvent(outsideWheel));
    expect(outsideWheel.defaultPrevented).toBe(false);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    expect(canvasWheel).toHaveBeenCalledTimes(1);

    viewport.removeEventListener("wheel", canvasWheel);
    view.unmount();
    viewport.remove();
  });

  it("retains shared geometry hit priority when offering overlapping owners", () => {
    const other = { ...numericLineElement, id: "Other", name: "Other" };
    const evaluation: EvaluationResult = { ...numericLineEvaluation,
      computedGeometry: new Map([["Base", numericLineGeometry], ["Other", { ...numericLineGeometry, elementId: "Other", name: "Other" }]]),
      effectiveVisibleElementIds: new Set(["Base", "Other"]),
      effectiveEnabledElementIds: new Set(["Base", "Other"]), evaluatedElementIds: new Set(["Base", "Other"]) };
    const candidates: ReferencePickCandidate[] = ["Base", "Other"].map(elementId => ({ elementId,
      actualGeometryInterface: "line", options: [{ kind: "geometry", label: `${elementId}`, reference: { base: elementId } }] }));
    const { viewport, callbacks, view } = renderOverlay(sessionFor({ candidates }), {}, { elements: [numericLineElement, other], evaluation });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent)).toEqual(["Other", "Base"]);
    fireEvent.click(screen.getAllByRole("option")[1]!);
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "Base", reference: { base: "Base" } });
    view.unmount();
    viewport.remove();
  });
  it("leaves the shared Pick Mode shell as the owner of outer mode chrome", () => {
    renderOverlay(
      sessionFor({ expectedGeometryInterface: "line" }),
      {},
      {},
      webviewCanvasPresentationFor(webviewPresentationFor("en"))
    );

    expect(screen.queryByText("Pick · Line")).not.toBeInTheDocument();
    expect(screen.queryByText("Line target")).not.toBeInTheDocument();
    expect(screen.queryByText("Enter Done")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
  });

  it("keeps the Canvas frame and theme contract", () => {
    const { viewport, view } = renderOverlay(sessionFor());
    const frame = document.querySelector("[data-reference-pick-frame='true']");
    expect(frame).toHaveAttribute("style", expect.stringContaining("border: 4px solid var(--canvas-accent)"));
    expect(document.activeElement).toBe(viewport);

    view.unmount();
    viewport.remove();
  });

  it("keeps candidate popup content and interaction states readable in Light and Monokai themes", () => {
    expect(cssValue(".canvas-overlap-candidate-menu", "background")).toBe("var(--canvas-background)");
    expect(cssValue(".canvas-overlap-candidate-menu", "color")).toBe("var(--canvas-foreground)");
    expect(cssValue(".canvas-overlap-candidate-menu", "border")).toMatch(/var\(--canvas-foreground\)/);
    expect(cssValue(".canvas-overlap-candidate-menu", "border-radius")).toBe("6px");
    expect(cssValue(".canvas-overlap-candidate-menu", "box-shadow")).toBe("0 10px 28px rgb(37 38 34 / 18%)");
    expect(cssValue(".canvas-overlap-candidate-menu button", "color")).toBe("var(--canvas-foreground)");
    expect(cssValue(".canvas-overlap-candidate-menu button small", "color")).toBe("var(--canvas-muted)");
    expect(cssValue(".canvas-overlap-candidate-menu__disclosure", "color")).toBe("var(--canvas-foreground) !important");
    expect(cssValue(".canvas-overlap-candidate-menu__disclosure", "border-top")).toMatch(/var\(--canvas-foreground\)/);
    expect(cssValue(".canvas-overlap-candidate-menu button:hover", "background")).toMatch(/color-mix.*--canvas-accent.*--canvas-background/);
    expect(cssValue(".canvas-overlap-candidate-menu button:focus-visible", "outline")).toMatch(/var\(--canvas-accent\)/);
    expect(cssValue(".canvas-overlap-candidate-menu button.is-active", "background")).toMatch(/color-mix.*--canvas-accent.*--canvas-background/);
    expect(cssValue(".canvas-overlap-candidate-menu button.is-active small", "color")).toBe("var(--canvas-foreground)");
    expect(cssValue(".canvas-overlap-candidate-menu__disclosure[aria-expanded=\"true\"]", "background")).toMatch(/color-mix.*--canvas-accent.*--canvas-background/);

    const themes = [
      ["Light", vscodeThemeFor("#333333", "#ffffff", "#0066cc", "#595959")],
      ["Monokai", vscodeThemeFor("#f8f8f2", "#272822", "#66d9ef", "#a6a6a6")]
    ] as const;
    for (const [name, theme] of themes) {
      const foreground = parseCssColor(theme.foreground);
      const muted = parseCssColor(theme.muted);
      const background = parseCssColor(theme.background);
      if (!foreground || !muted || !background) throw new Error(`Expected ${name} theme colors to parse`);
      expect(contrastRatio(foreground, background), `${name} option and disclosure`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(muted, background), `${name} explanation`).toBeGreaterThanOrEqual(4.5);

      const hover = mixColor(theme.accent, theme.background, 0.1);
      const active = mixColor(theme.accent, theme.background, 0.18);
      const expandedDisclosure = mixColor(theme.accent, theme.background, 0.08);
      const popupBorder = mixColor(theme.foreground, theme.background, 0.54);
      expect(contrastRatio(muted, hover), `${name} hover explanation`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(foreground, hover), `${name} hover option`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(foreground, active), `${name} active option`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(foreground, expandedDisclosure), `${name} expanded disclosure`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(popupBorder, background), `${name} popup and disclosure border`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(parseCssColor(theme.accent)!, hover), `${name} keyboard focus`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps Source focus when a restored Reference Pick session is mounted", () => {
    const sourceEditor = document.createElement("textarea");
    document.body.append(sourceEditor);
    sourceEditor.focus();
    const { viewport, callbacks, view } = renderOverlay(sessionFor({
      requestId: 2,
      expectedGeometryInterface: "point",
      preserveSourceFocus: true,
      candidates: [
        pointCandidate({ elementId: "A", reference: { base: "A" } }),
        pointCandidate({ elementId: "B", reference: { base: "B" } })
      ]
    }));

    expect(document.activeElement).toBe(sourceEditor);
    expect(document.activeElement).not.toBe(viewport);

    viewport.focus();
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("option")[1]!);
    expect(callbacks.onSelect).toHaveBeenCalledTimes(1);
    expect(callbacks.onConfirm).not.toHaveBeenCalled();

    view.unmount();
    sourceEditor.remove();
    viewport.remove();
  });

  it.each([
    ["light", vscodeThemeFor("#333333", "#ffffff", "#0066cc")],
    ["dark", vscodeThemeFor("#d4d4d4", "#1e1e1e", "#007fd4")]
  ])("keeps an idle candidate at 3:1 effective contrast in the %s theme", (_label, theme) => {
    const { viewport, view } = renderOverlay(
      sessionFor({ candidates: [numericLineCandidate] }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation, canvasTheme: theme }
    );
    const line = viewport.querySelector("[data-reference-pick-visuals] line");
    expect(line).not.toBeNull();
    const opacity = Number(line?.getAttribute("opacity") ?? "1");

    expect(effectivePickContrast(theme, opacity)).toBeGreaterThanOrEqual(3);

    view.unmount();
    viewport.remove();
  });

  it("keeps idle, hover, and selected draft candidate styles distinct", () => {
    const candidates = [numericLineCandidate];
    const renderLine = (session: VscodeReferencePickCanvasSession) => {
      const rendered = renderOverlay(session, {}, {
        elements: [numericLineElement], evaluation: numericLineEvaluation
      });
      const line = rendered.viewport.querySelector("[data-reference-pick-visuals] line");
      if (!line) throw new Error("Expected candidate line to render");
      const style = {
        stroke: line.getAttribute("stroke"),
        strokeWidth: line.getAttribute("stroke-width"),
        opacity: line.getAttribute("opacity"),
        dash: line.getAttribute("stroke-dasharray")
      };
      rendered.view.unmount();
      rendered.viewport.remove();
      return style;
    };
    const idle = renderLine(sessionFor({ candidates }));
    const hover = renderLine(sessionFor({
      candidates,
      hover: { candidateElementId: "Base", reference: { base: "Base" } }
    }));
    const selected = renderLine(sessionFor({
      candidates,
      draftReferences: [{ base: "Base" }]
    }));

    expect(idle).not.toEqual(hover);
    expect(hover).not.toEqual(selected);
    expect(selected).not.toEqual(idle);
    expect(hover).toMatchObject({ strokeWidth: "4", dash: "8 4" });
    expect(selected).toMatchObject({ stroke: "var(--canvas-selection)", strokeWidth: "5" });
  });

  it("shows one intrinsic generated name per drawable candidate when names are enabled", () => {
    const { elements, evaluation, lines, candidates } = generatedPickNameSurface();
    expect(lines.map((line) => line.name)).toEqual(["[i=0] Mark", "[i=1] Mark", "[i=2] Mark"]);

    const hidden = renderOverlay(sessionFor({ candidates }), {}, {
      elements,
      evaluation,
      showCanvasGeometryNames: false
    });
    expect(hidden.viewport.querySelectorAll("[data-reference-pick-geometry-identity]")).toHaveLength(0);
    hidden.view.unmount();
    hidden.viewport.remove();

    const shown = renderOverlay(sessionFor({ candidates }), {}, {
      elements,
      evaluation,
      showCanvasGeometryNames: true
    });
    const labels = [...shown.viewport.querySelectorAll("[data-reference-pick-geometry-identity]")];
    expect(labels.map((label) => label.textContent)).toEqual(["[i=0] Mark", "[i=1] Mark", "[i=2] Mark"]);
    expect(labels.every((label) => (label as SVGTextElement).style.pointerEvents === "none")).toBe(true);

    shown.view.unmount();
    shown.viewport.remove();
  });

  it("renders and hit-tests a joinedPath candidate through the shared geometry path", () => {
    const evaluation: EvaluationResult = {
      ...emptyEvaluationResult([joinedPathElement]),
      computedGeometry: new Map([[joinedPathGeometry.elementId, joinedPathGeometry]]),
      evaluatedElementIds: new Set([joinedPathGeometry.elementId]),
      effectiveVisibleElementIds: new Set([joinedPathGeometry.elementId]),
      effectiveEnabledElementIds: new Set([joinedPathGeometry.elementId])
    };
    const candidate: ReferencePickCandidate = {
      elementId: joinedPathGeometry.elementId,
      actualGeometryInterface: "path",
      options: [{ kind: "geometry", label: "Joined", reference: { base: "Joined" } }]
    };
    const { viewport, callbacks, view } = renderOverlay(
      sessionFor({ expectedGeometryInterface: "path", candidates: [candidate] }),
      {},
      { elements: [joinedPathElement], evaluation }
    );

    expect(viewport.querySelectorAll("[data-reference-pick-visuals] polyline")).toHaveLength(1);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 220 });
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
      candidateElementId: "Joined",
      reference: { base: "Joined" }
    });

    view.unmount();
    viewport.remove();
  });

  it("routes Enter confirm and Escape cancel through the active Canvas session", () => {
    const onConfirm = vi.fn<() => void>();
    const onCancel = vi.fn<() => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({ draftReferences: [{ base: "Straight" }] }),
      { onConfirm, onCancel }
    );

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    view.unmount();
    viewport.remove();
  });

  it("cancels on initial Escape after focus moves away from the Canvas viewport", () => {
    const onCancel = vi.fn<() => void>();
    const { viewport, view } = renderOverlay(sessionFor(), { onCancel });
    const hostFocusedElement = document.createElement("button");
    hostFocusedElement.type = "button";
    document.body.append(hostFocusedElement);
    hostFocusedElement.focus();

    expect(document.activeElement).toBe(hostFocusedElement);
    expect(document.activeElement).not.toBe(viewport);

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(1);

    view.unmount();
    hostFocusedElement.remove();
    viewport.remove();
  });

  it("does not render target labels or a property chooser in the subordinate overlay", () => {
    const first = renderOverlay(sessionFor({
      expectedGeometryInterface: "point",
      role: "endpoint"
    }));
    expect(screen.queryByText("Endpoint target")).not.toBeInTheDocument();
    first.view.unmount();
    first.viewport.remove();

    const second = renderOverlay(sessionFor({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase"
    }));
    expect(screen.queryByText("Geometry base target")).not.toBeInTheDocument();
    expect(screen.queryByText(/length|angle/i)).not.toBeInTheDocument();
    second.view.unmount();
    second.viewport.remove();
  });

  it("#2039 previews the exact overlapping reference row without changing the draft", () => {
    const source = `nui 1
module M(width: number) {
  line Out = segment(start: (0, 0), end: (width, 0))
  export { Out: Out }
}
namespace G {
  namespace Nested {
    instance I = M(width: 10)
  }
}
namespace H {
  namespace G {
    namespace Nested {
      instance I = M(width: 30)
    }
  }
  line InnerBase = segment(start: (0, 40), end: (10, 40))
  line InnerTarget = offset(sources: [InnerBase], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)
}`;
    const compiled = compileFreshCanonicalText(source).currentCompiled;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const target = queryDslReferencePickTarget({
      source: { normalizedSource: source, sourceRevision },
      position: source.indexOf("sources: [InnerBase]") + "sources: [".length,
      semantic: { sourceRevision, sourceText: source, compiled }
    });
    expect(target?.expectedGeometryInterface).toBe("path");
    const elements = compiled.document!.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const candidates = referencePickCandidates({ compiled, evaluation, target });
    const absolute = "::G::Nested::I::Out";
    const relative = "G::Nested::I::Out";
    const ownerFor = (base: string) => {
      const matches = candidates.filter(c => c.options.some(o => o.kind === "geometry" && o.reference.base === base));
      expect(matches).toHaveLength(1);
      return matches[0]!.elementId;
    };
    const short = ownerFor(absolute);
    const long = ownerFor(relative);
    expect(short).not.toBe(long);
    const draftReferences = [{ base: relative }];
    const session = sessionFor({ expectedGeometryInterface: "path", multiplicity: "multiple", candidates, draftReferences });
    const { viewport, callbacks, view, rerender } = renderOverlay(session, {}, { elements, evaluation });
    const row = (name: string) => screen.getAllByRole("option").find(option => option.querySelector("strong")?.textContent === name)!;
    const preview = () => viewport.querySelector("[data-reference-pick-menu-preview]");
    const assertPreview = (name: string) => {
      const isShort = name === absolute;
      expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", isShort ? short : long);
      expect(Number(preview()?.getAttribute("x2")) - Number(preview()?.getAttribute("x1"))).toBe(isShort ? 10 : 30);
      expect(viewport.querySelector('line[stroke="var(--canvas-selection)"]')).not.toBeNull();
    };
    try {
      fireEvent.pointerDown(viewport, { button: 0, clientX: 324, clientY: 240 });
      expect(screen.getAllByRole("option").map(option => option.querySelector("strong")?.textContent).sort()).toEqual([absolute, relative]);
      const initial = screen.getAllByRole("option").find(option => option.getAttribute("aria-selected") === "true")!.querySelector("strong")!.textContent!;
      const other = initial === absolute ? relative : absolute;
      assertPreview(initial);
      fireEvent.pointerEnter(row(other));
      assertPreview(other);
      expect(row(initial)).toHaveAttribute("aria-selected", "true");
      fireEvent.pointerLeave(row(other));
      assertPreview(initial);
      act(() => row(other).focus());
      assertPreview(other);
      fireEvent.keyDown(row(other), { key: "ArrowDown" });
      assertPreview(other);
      fireEvent.keyDown(row(other), { key: "ArrowUp" });
      assertPreview(initial);
      fireEvent.keyDown(row(other), { key: "ArrowDown" });
      assertPreview(other);
      const menu = viewport.querySelector(".canvas-overlap-candidate-menu")!;
      fireEvent.pointerEnter(row(other));
      assertPreview(other);
      act(() => menu.dispatchEvent(new WheelEvent("wheel", { deltaY: 12, cancelable: true, bubbles: true })));
      assertPreview(other);
      act(() => menu.dispatchEvent(new WheelEvent("wheel", { deltaY: 12, cancelable: true, bubbles: true })));
      expect(row(initial)).toHaveAttribute("aria-selected", "true");
      assertPreview(initial);
      act(() => row(other).blur());
      assertPreview(initial);
      expect(callbacks.onHover).not.toHaveBeenCalled();
      expect(callbacks.onSelect).not.toHaveBeenCalled();
      expect(callbacks.onConfirm).not.toHaveBeenCalled();
      expect(callbacks.onCancel).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(preview()).toBeNull();
      fireEvent.pointerDown(viewport, { button: 0, clientX: 324, clientY: 240 });
      assertPreview(initial);
      const withoutHovered = { ...session, candidates: candidates.filter(candidate => candidate.elementId !== ownerFor(other)) };
      fireEvent.pointerEnter(row(other));
      assertPreview(other);
      rerender(withoutHovered);
      assertPreview(initial);
      rerender(session);
      assertPreview(initial);
      rerender({ ...session, request: { ...session.request, requestId: 2 } });
      expect(preview()).toBeNull();
      rerender(session);
      expect(preview()).toBeNull();

      fireEvent.pointerDown(viewport, { button: 0, clientX: 324, clientY: 240 });
      fireEvent.keyDown(window, { key: "ArrowDown" });
      expect(row(other)).toHaveAttribute("aria-selected", "true");
      assertPreview(other);
      rerender(withoutHovered);
      expect(screen.getAllByRole("option")).toEqual([row(initial)]);
      assertPreview(initial);
      expect(row(initial)).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("listbox")).toHaveAttribute("aria-activedescendant", row(initial).id);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
        candidateElementId: ownerFor(initial),
        reference: { base: initial }
      });
      expect(callbacks.onConfirm).not.toHaveBeenCalled();
      expect(preview()).toBeNull();
    } finally {
      view.unmount();
      viewport.remove();
    }
  });

  it("#1839 ranks exact overlaps by source scope, then point kind, not reverse hit order", () => {
    const source = `nui 1
point RootPoint = coordinate(x: 0, y: 0)
namespace Parent {
  point ParentPoint = coordinate(x: 0, y: 0)
  namespace Local {
    point LocalPoint = coordinate(x: 0, y: 0)
    line LocalEdge = segment(start: (0, 0), end: (50, 0))
    namespace Child {
      point ChildPoint = coordinate(x: 0, y: 0)
    }
    point Probe = from(source: LocalPoint)
  }
  namespace Sibling {
    point SiblingPoint = coordinate(x: 0, y: 0)
  }
}
namespace Far {
  point FarPoint = coordinate(x: 0, y: 0)
}`;
    const compiled = compileFreshCanonicalText(source).currentCompiled;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const target = queryDslReferencePickTarget({
      source: { normalizedSource: source, sourceRevision },
      position: source.indexOf("source: LocalPoint") + "source: ".length,
      semantic: { sourceRevision, sourceText: source, compiled }
    });
    expect(target?.expectedGeometryInterface).toBe("point");
    const elements = compiled.document!.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const matches = ["LocalPoint", "LocalEdge#start", "ParentPoint", "ChildPoint", "RootPoint", "SiblingPoint", "FarPoint"];
    const candidates = referencePickCandidates({ compiled, evaluation, target }).flatMap(candidate => {
      const options = candidate.options.filter(option => {
        const reference = option.reference;
        return matches.some(name => name === `${reference.base.split("::").at(-1)}${reference.pointKey ? `#${reference.pointKey}` : ""}`);
      });
      return options.length ? [{ ...candidate, options }] : [];
    });
    const rankPointHits = vi.fn<NonNullable<Parameters<typeof VSCodeReferencePickOverlay>[0]["rankPointHits"]>>(hits =>
      rankReferencePickPointHits(hits, { namespace: compiled.sourceLexicalNamespace!, statementIndex: target!.sourceAnchor.statementIndex })
    );
    const session = sessionFor({ expectedGeometryInterface: "point", candidates });
    const rankedOptions = () => screen.getAllByRole("option");
    const selectionFor = (label: string) => {
      const candidate = candidates.find(entry => entry.options.some(o =>
        label === `${o.reference.base.split("::").at(-1)}${o.reference.pointKey ? `#${o.reference.pointKey}` : ""}`))!;
      return { candidateElementId: candidate.elementId, reference: candidate.options[0]!.reference };
    };
    const firstId = selectionFor(matches[0]!).candidateElementId;
    const canvasLayerPresentation: CanvasLayerPresentation = {
      layers: [
        { id: "ordinary", name: "ordinary", label: "ordinary", isDefault: true },
        { id: "first", name: "first", label: "first", isDefault: false }
      ],
      hiddenLayerIds: new Set(),
      layerIdByElementId: new Map(elements.map(element => [element.id, element.id === firstId ? "first" : "ordinary"])),
      unmappedModuleDrawableIds: new Set()
    };
    const surface = { elements, evaluation, rankPointHits, canvasLayerPresentation };
    const { viewport, view, callbacks, rerender } = renderOverlay(session, {}, surface);
    const open = () => fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    try {
      expect(rankPointHits).not.toHaveBeenCalled();
      fireEvent.pointerMove(viewport, { clientX: 320, clientY: 240 });
      expect(rankPointHits).not.toHaveBeenCalled();
      fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
      expect(rankPointHits).toHaveBeenCalledTimes(1);
      const options = screen.getAllByRole("option").map(option => option.textContent ?? "");
      expect(options.map(option => matches.find(name => option.includes(name)))).toEqual(matches);
      expect(rankedOptions()[0]).toHaveAttribute("aria-selected", "true");
      expect(callbacks.onSelect).not.toHaveBeenCalled();
      expect(callbacks.onConfirm).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "ArrowDown" });
      expect(rankedOptions()[1]).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(window, { key: "ArrowUp" });
      expect(rankedOptions()[0]).toHaveAttribute("aria-selected", "true");
      const menu = viewport.querySelector(".canvas-overlap-candidate-menu")!;
      const wheel = new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true });
      act(() => menu.dispatchEvent(wheel));
      expect(wheel.defaultPrevented).toBe(true);
      expect(rankedOptions()[1]).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(window, { key: "Enter" });
      expect(callbacks.onSelect).toHaveBeenLastCalledWith(selectionFor(matches[1]!));
      expect(callbacks.onConfirm).not.toHaveBeenCalled();
      rerender({ ...session, draft: { ...session.draft, draftReferences: [selectionFor(matches[1]!).reference],
        occurrenceDraft:seedReferencePickOccurrenceDraft([selectionFor(matches[1]!).reference],true) } }, surface);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(callbacks.onConfirm).toHaveBeenCalledTimes(1);
      rerender(session, surface);

      open();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(callbacks.onCancel).not.toHaveBeenCalled();
      expect(callbacks.onSelect).toHaveBeenCalledTimes(1);
      for (const [index, name] of matches.entries()) {
        open();
        const option = rankedOptions()[index]!;
        fireEvent.pointerDown(option, { button: 0 });
        fireEvent.click(option);
        expect(callbacks.onSelect).toHaveBeenLastCalledWith(selectionFor(name));
      }
      open();
      const hiddenRow = rankedOptions()[0]!;
      rerender(session, { ...surface, canvasLayerPresentation: { ...canvasLayerPresentation, hiddenLayerIds: new Set(["first"]) } });
      expect(rankedOptions()).toHaveLength(matches.length - 1);
      expect(rankedOptions()[0]).toHaveTextContent(matches[1]!);
      fireEvent.click(hiddenRow);
      expect(callbacks.onSelect).toHaveBeenCalledTimes(matches.length + 1);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(callbacks.onSelect).toHaveBeenLastCalledWith(selectionFor(matches[1]!));
      expect(callbacks.onConfirm).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
      viewport.remove();
    }
  });

  it.each(["zero", "one", "browse", "numeric", "geometry"] as const)(
    "#1839 never ranks clicks outside the target-bound multi-point popup (%s)", scenario => {
      const rankPointHits = vi.fn<NonNullable<Parameters<typeof VSCodeReferencePickOverlay>[0]["rankPointHits"]>>(hits => hits);
      const point = pointCandidate({ elementId: "A", reference: { base: "A" } });
      const other = pointCandidate({ elementId: "B", reference: { base: "B" } });
      const numeric = scenario === "numeric";
      const geometry = scenario === "geometry";
      const session = sessionFor({
        expectedGeometryInterface: numeric ? "path" : geometry ? "line" : "point",
        role: numeric ? "numericPropertyBase" : "geometry",
        candidates: scenario === "zero" ? [] : scenario === "one" ? [point] :
          numeric ? [numericLineCandidate] : geometry ? [{
            ...numericLineCandidate,
            options: [{ kind: "geometry", label: "Base", reference: { base: "Base" } }]
          }] : [point, other]
      });
      const { viewport, view, callbacks } = renderOverlay(
        scenario === "browse" ? { ...session, target: null, mode: "browse" } : session, {},
        { rankPointHits, ...(numeric || geometry ? { elements: [numericLineElement], evaluation: numericLineEvaluation } : {}) }
      );
      try {
        fireEvent.pointerMove(viewport, { clientX: 320, clientY: 240 });
        fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
        expect(rankPointHits).not.toHaveBeenCalled();
        if (scenario === "zero") expect(callbacks.onSelect).toHaveBeenCalledWith(null);
        if (scenario === "one") expect(callbacks.onSelect).toHaveBeenCalledWith({ candidateElementId: "A", reference: { base: "A" } });
        if (scenario === "browse") expect(screen.getByRole("tree")).toBeInTheDocument();
        if (numeric) expect(screen.getByRole("listbox", { name: "Reference Pick numeric properties" })).toBeInTheDocument();
        if (geometry) expect(callbacks.onSelect).toHaveBeenCalledWith(expect.objectContaining({ candidateElementId: "Base" }));
      } finally {
        view.unmount();
        viewport.remove();
      }
    }
  );

  it("opens an exact-reference popup for overlapping point hits without changing the draft", () => {
    const onSelect = vi.fn<(hover: ReferencePickHover | null) => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "point",
        candidates: [
          pointCandidate({ elementId: "C", reference: { base: "C" } }),
          pointCandidate({
            elementId: "Arc",
            reference: { base: "Arc", pointKey: "center" },
            anchor: { mode: "derived", elementId: "Arc", pointKey: "center" },
            label: "center",
            x: 4
          })
        ]
      }),
      { onSelect }
    );

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });

    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("listbox", { name: "Reference Pick point candidates" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /C/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Arc#center/ })).toBeInTheDocument();

    const preview = () => viewport.querySelector("circle[data-reference-pick-menu-preview]");
    fireEvent.pointerEnter(screen.getByRole("option", { name: /Arc#center/ }));
    expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", "Arc");
    expect(preview()).toHaveAttribute("cx", "324");
    fireEvent.pointerEnter(screen.getByRole("option", { name: /^C/ }));
    expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", "C");
    expect(preview()).toHaveAttribute("cx", "320");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(preview()).toBeNull();
    expect(screen.queryByRole("listbox", { name: "Reference Pick point candidates" })).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const arcOption = screen.getByRole("option", { name: /Arc#center/ });
    fireEvent.pointerDown(arcOption, { button: 0 });
    fireEvent.click(arcOption);
    expect(onSelect).toHaveBeenCalledWith({
      candidateElementId: "Arc",
      reference: { base: "Arc", pointKey: "center" }
    });

    view.unmount();
    viewport.remove();
  });

  it("#2039 previews overlapping numeric bases on the same owner, not their property submenu", () => {
    const geometry = {
      ...numericLineGeometry,
      start: { ...numericLineGeometry.start, x: 0 },
      end: { ...numericLineGeometry.end, x: 4 },
      length: 4
    };
    const options = numericLineStartCandidate.options.map(option =>
      option.kind === "numericProperty" && option.subgeometry.kind === "point"
        ? { ...option, point: option.subgeometry.anchor.mode === "derived" &&
          option.subgeometry.anchor.pointKey === "start" ? geometry.start : geometry.end }
        : option
    );
    const { viewport, view, callbacks } = renderOverlay(
      sessionFor({ role: "numericPropertyBase", expectedGeometryInterface: "path",
        candidates: [{ ...numericLineStartCandidate, options }] }),
      {},
      { elements: [numericLineElement], evaluation: {
        ...numericLineEvaluation, computedGeometry: new Map([["Base", geometry]])
      } }
    );
    try {
      fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
      const preview = () => viewport.querySelector("circle[data-reference-pick-menu-preview='Base']");
      const start = screen.getByRole("option", { name: /始点/ });
      const end = screen.getByRole("option", { name: /終点/ });
      fireEvent.pointerEnter(start);
      expect(preview()).toHaveAttribute("cx", "320");
      fireEvent.pointerEnter(end);
      expect(preview()).toHaveAttribute("cx", "324");
      expect(callbacks.onSelect).not.toHaveBeenCalled();
      fireEvent.click(end);
      expect(preview()).toBeNull();
      expect(screen.getByRole("listbox", { name: "Reference Pick numeric properties" })).toBeInTheDocument();
      expect(callbacks.onSelectNumericProperty).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      viewport.remove();
    }
  });

  it("opens the numeric-property chooser after a geometry hit and keeps Pick active on Escape", () => {
    const onSelect = vi.fn<(hover: ReferencePickHover | null) => void>();
    const onSelectNumericProperty = vi.fn<(property: NumericComputedGeometryProperty) => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        requestId: 17,
        candidates: [numericLineCandidate]
      }),
      { onSelect, onSelectNumericProperty },
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );

    fireEvent.pointerMove(viewport, { clientX: 320, clientY: 240 });
    expect(viewport.style.cursor).toBe("pointer");
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(viewport.querySelector("[data-reference-pick-menu-preview]")).toBeNull();
    expect(screen.getByRole("listbox", { name: "Reference Pick numeric properties" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /length/ })).toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledWith({
      candidateElementId: "Base",
      reference: { base: "Base" },
      numericSubgeometry: { kind: "body" }
    });

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelectNumericProperty).toHaveBeenCalledWith("startAngleDeg");
    expect(screen.queryByRole("listbox", { name: "Reference Pick numeric properties" })).toBeNull();

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("listbox", { name: "Reference Pick numeric properties" })).toBeNull();

    fireEvent.pointerMove(viewport, { clientX: 20, clientY: 20 });
    expect(viewport.style.cursor).toBe("");
    view.unmount();
    viewport.remove();
  });

  it("restores the normal Canvas cursor when the active Pick overlay is removed", () => {
    const { viewport, view } = renderOverlay(
      sessionFor({ expectedGeometryInterface: "path", candidates: [numericLineCandidate] }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );
    viewport.style.cursor = "crosshair";
    fireEvent.pointerMove(viewport, { clientX: 320, clientY: 240 });
    expect(viewport.style.cursor).toBe("pointer");
    view.unmount();
    expect(viewport.style.cursor).toBe("crosshair");
    viewport.remove();
  });

  it("prioritizes a numeric semantic endpoint over its body and opens that endpoint's properties", () => {
    const onHover = vi.fn<(hover: ReferencePickHover | null) => void>();
    const onSelect = vi.fn<(hover: ReferencePickHover | null) => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        candidates: [numericLineStartCandidate]
      }),
      { onHover, onSelect },
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );

    fireEvent.pointerMove(viewport, { clientX: 220, clientY: 240 });
    expect(onHover).toHaveBeenCalledWith({
      candidateElementId: "Base",
      reference: { base: "Base" },
      numericSubgeometry: {
        kind: "point",
        anchor: { mode: "derived", elementId: "Base", pointKey: "start" }
      }
    });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 220, clientY: 240 });

    expect(onSelect).toHaveBeenCalledWith({
      candidateElementId: "Base",
      reference: { base: "Base" },
      numericSubgeometry: {
        kind: "point",
        anchor: { mode: "derived", elementId: "Base", pointKey: "start" }
      }
    });
    expect(screen.getByRole("listbox", { name: "Reference Pick numeric properties" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Base#start#x/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /長さ/ })).toBeNull();

    view.unmount();
    viewport.remove();
  });

  it("starts with drawable roots and preserves the geometry, endpoint and numeric leaves", () => {
    const base = { base: "draft::Seam", authoredMember: { receiver: "draft", name: "Seam" }, occurrenceIndex: 2 };
    const candidate: ReferencePickCandidate = {
      ...numericLineCandidate,
      options: [
        { kind: "geometry", label: "Seam", reference: base, authority: { status: "unverified", reason: "Browse" } },
        { ...pointCandidate({ elementId: "Base", reference: { ...base, pointKey: "start" }, x: -100 }).options[0]!,
          reference: { ...base, pointKey: "start" } },
        ...numericLineStartCandidate.options.map(option => ({
          ...option, reference: base,
          ...(option.kind === "numericProperty" && option.subgeometry.kind === "body"
            ? { authority: { status: "incompatible" as const, reason: "Fixture destination excludes length" } }
            : {})
        }))
      ]
    };
    const session = { ...sessionFor({ candidates: [candidate] }), target: null };
    const surface = { elements: [numericLineElement], evaluation: numericLineEvaluation };
    const { viewport, view, callbacks } = renderOverlay(session, {}, surface);
    const open = () => fireEvent.pointerDown(viewport, { button: 0, clientX: 220, clientY: 240 });
    const tree = () => screen.getByRole("tree", { name: "Reference Pick geometry candidates" });
    const rows = () => within(tree()).getAllByRole("treeitem");
    const rowNames = () => rows().map(row => row.querySelector("strong")?.lastChild?.textContent);
    const expand = () => {
      fireEvent.click(rows()[0]!);
      fireEvent.click(within(tree()).getByRole("treeitem", { name: /^#start$/ }));
    };
    open();
    // On the base checkpoint these are four separate options for one drawable.
    expect(screen.queryAllByRole("treeitem").length || screen.getAllByRole("option").length).toBe(1);
    expect(rowNames()).toEqual(["draft.Seam[2]"]);
    expect(rows()[0]).toHaveAttribute("aria-expanded", "false");
    expand();
    expect(rowNames()).toEqual([
      "draft.Seam[2]", "#start", "#x", "#y",
      "#startAngleDeg", "draft.Seam[2]#start", "draft.Seam[2]", "#length"
    ]);
    expect(within(tree()).getByRole("treeitem", { name: "draft.Seam[2] 正規参照 · 未検証" })).toBeInTheDocument();
    expect(within(tree()).getByRole("treeitem", { name: "#length draft.Seam[2]#length · 不適合" })).toBeInTheDocument();
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onSelectNumericProperty).not.toHaveBeenCalled();
    expect(callbacks.onConfirm).not.toHaveBeenCalled();

    const leaves = [
      { index: 2, reference: base, property: "startPoint.x", point: true },
      { index: 3, reference: base, property: "startPoint.y", point: true },
      { index: 4, reference: base, property: "startAngleDeg", point: true },
      { index: 5, reference: { ...base, pointKey: "start" } },
      { index: 6, reference: base },
      { index: 7, reference: base, property: "length", point: false }
    ];
    for (const [index, leaf] of leaves.entries()) {
      if (index > 0) { open(); expand(); }
      vi.mocked(callbacks.onSelect).mockClear();
      vi.mocked(callbacks.onSelectNumericProperty).mockClear();
      fireEvent.click(rows()[leaf.index]!);
      expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({
        candidateElementId: "Base",
        reference: leaf.reference,
        ...(leaf.property ? { numericSubgeometry: leaf.point
          ? { kind: "point", anchor: { mode: "derived", elementId: "Base", pointKey: "start" } }
          : { kind: "body" } } : {})
      });
      if (leaf.property) expect(callbacks.onSelectNumericProperty).toHaveBeenCalledExactlyOnceWith(leaf.property);
      else expect(callbacks.onSelectNumericProperty).not.toHaveBeenCalled();
      expect(screen.queryByRole("tree")).toBeNull();
      expect(viewport).toHaveFocus();
    }
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it("rejects a removed numeric property even when the same drawable remains visible", () => {
    const browse = (candidate: ReferencePickCandidate) => ({ ...sessionFor({ candidates: [candidate] }), target: null });
    const surface = { elements: [numericLineElement], evaluation: numericLineEvaluation };
    const { viewport, view, callbacks, rerender } = renderOverlay(browse(numericLineCandidate), {}, surface);
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    const option = numericLineCandidate.options[0]!;
    if (option.kind !== "numericProperty") throw new Error("Expected numeric option");
    rerender(browse({ ...numericLineCandidate, options: [{ ...option, properties: ["startAngleDeg"] }] }));
    expect(screen.queryByRole("option", { name: /length/ })).toBeNull();
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(callbacks.onSelectNumericProperty).toHaveBeenCalledExactlyOnceWith("startAngleDeg");
    view.unmount();
    viewport.remove();
  });

  it("dismisses the previous Browse property chooser when clicking a different single reference", () => {
    const point = pointCandidate({ elementId: "other", reference: { base: "Other" }, x: 140 });
    const session = { ...sessionFor({ candidates: [numericLineCandidate, point] }), target: null };
    const { viewport, view, callbacks } = renderOverlay(session, {}, {
      elements: [numericLineElement], evaluation: numericLineEvaluation
    });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getByRole("listbox", { name: "Reference Pick numeric properties" })).toBeInTheDocument();
    fireEvent.pointerDown(viewport, { button: 0, clientX: 460, clientY: 240 });
    expect(callbacks.onSelect).toHaveBeenLastCalledWith({ candidateElementId: "other", reference: { base: "Other" } });
    expect(screen.queryByRole("listbox", { name: "Reference Pick numeric properties" })).toBeNull();
    expect(callbacks.onSelectNumericProperty).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it("navigates and scrolls visible Browse rows in a narrow Canvas with same-name drawables", () => {
    const candidates = [
      pointCandidate({ elementId: "first", reference: { base: "group::LongPoint" } }),
      pointCandidate({ elementId: "second", reference: { base: "group::LongPoint" } })
    ];
    const session = { ...sessionFor({ candidates }), target: null };
    const { viewport, view, callbacks } = renderOverlay(session, {}, { viewportSize: { width: 112, height: 96 } });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 56, clientY: 48 });
    const tree = screen.getByRole("tree");
    const active = () => document.getElementById(tree.getAttribute("aria-activedescendant")!);
    expect(tree).toHaveFocus();
    expect(tree).toHaveStyle({ maxHeight: "78px" });
    expect(cssValue(".canvas-overlap-candidate-menu.reference-pick-candidate-tree", "max-width")).toBe("calc(100% - 16px)");
    expect(cssValue(".reference-pick-candidate-tree button", "overflow-wrap")).toBe("anywhere");
    expect(active()).toHaveTextContent("second");
    expect(screen.getAllByRole("treeitem")).toHaveLength(2);

    const key = (key: string) => fireEvent.keyDown(tree, { key });
    key("Enter");
    expect(active()).toHaveAttribute("aria-expanded", "true");
    const [, child] = screen.getAllByRole("treeitem");
    const scrollIntoView = vi.fn();
    Object.defineProperty(child!, "scrollIntoView", { value: scrollIntoView });
    key("ArrowRight");
    expect(active()).toBe(child);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    key("ArrowLeft");
    expect(active()).toHaveTextContent("second");
    key("ArrowLeft");
    expect(active()).toHaveAttribute("aria-expanded", "false");
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    key("ArrowUp");
    expect(active()).toHaveTextContent("first");

    const viewportWheel = vi.fn();
    viewport.addEventListener("wheel", viewportWheel);
    const wheel = () => {
      const event = new WheelEvent("wheel", { deltaY: 24, cancelable: true, bubbles: true });
      act(() => tree.dispatchEvent(event));
      return event;
    };
    expect(wheel().defaultPrevented).toBe(true);
    expect(active()).toHaveTextContent("second");
    Object.defineProperties(tree, { scrollHeight: { value: 150 }, clientHeight: { value: 78 } });
    expect(wheel().defaultPrevented).toBe(false);
    expect(active()).toHaveTextContent("second");
    expect(viewportWheel).not.toHaveBeenCalled();
    key("ArrowDown");
    expect(active()).toHaveTextContent("first");
    fireEvent.click(active()!);
    expect(active()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(active()!);
    expect(active()).toHaveAttribute("aria-expanded", "false");
    key("ArrowRight");
    key("ArrowRight");
    key("Enter");
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith({ candidateElementId: "first", reference: { base: "group::LongPoint" } });
    expect(viewport).toHaveFocus();
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
    viewport.remove();
  });

  it("discards Browse leaves removed by visibility, request replacement and session end", () => {
    const candidates = [
      pointCandidate({ elementId: "A", reference: { base: "A" } }),
      pointCandidate({ elementId: "B", reference: { base: "B" } })
    ];
    const session = { ...sessionFor({ candidates }), target: null };
    const defaultLayerId = "source-layer:builtin:default";
    const presentation: CanvasLayerPresentation = {
      layers: [{ id: defaultLayerId, name: "default", label: "default", isDefault: true },
        { id: "marks", name: "marks", label: "marks", isDefault: false }],
      hiddenLayerIds: new Set(),
      layerIdByElementId: new Map([["A", defaultLayerId], ["B", "marks"]]),
      unmappedModuleDrawableIds: new Set()
    };
    const surface = { canvasLayerPresentation: presentation };
    const { viewport, view, callbacks, rerender } = renderOverlay(session, {}, surface);
    const open = () => fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const expand = () => {
      const tree = screen.getByRole("tree");
      fireEvent.keyDown(tree, { key: "ArrowRight" });
      const leaf = tree.querySelector<HTMLElement>('[role="treeitem"][aria-level="2"]');
      if (!leaf) throw new Error("Expected an expanded leaf");
      return leaf;
    };

    open();
    const hiddenLeaf = expand();
    expect(hiddenLeaf).toHaveTextContent("B");
    rerender(session, { canvasLayerPresentation: { ...presentation, hiddenLayerIds: new Set(["marks"]) } });
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    fireEvent.click(hiddenLeaf);
    expect(callbacks.onSelect).not.toHaveBeenCalled();

    rerender(session, surface);
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    const replacedLeaf = expand();
    expect(replacedLeaf).toHaveTextContent("A");
    const replacement = { ...session, request: { ...session.request, requestId: 2 } };
    rerender(replacement, surface);
    expect(screen.queryByRole("tree")).toBeNull();
    fireEvent.click(replacedLeaf);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(viewport).toHaveFocus();

    open();
    const endedLeaf = expand();
    rerender({ ...replacement, draft: { ...replacement.draft, status: "canceled" } }, surface);
    expect(screen.queryByRole("tree")).toBeNull();
    fireEvent.click(endedLeaf);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(viewport).toHaveFocus();

    rerender(replacement, surface);
    open();
    expand();
    rerender({ ...replacement, candidates: [] }, surface);
    expect(screen.queryByRole("tree")).toBeNull();
    expect(viewport).toHaveFocus();
    open();
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith(null);
    rerender({ ...replacement, candidates: [candidates[0]!] }, surface);
    open();
    expect(screen.queryByRole("tree")).toBeNull();
    expect(callbacks.onSelect).toHaveBeenLastCalledWith({ candidateElementId: "A", reference: { base: "A" } });
    view.unmount();
    viewport.remove();
  });

  it("cycles overlapping point candidates with shared wheel normalization and consumes the wheel event", () => {
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "point",
        candidates: [
          pointCandidate({ elementId: "A", reference: { base: "A" } }),
          pointCandidate({ elementId: "B", reference: { base: "B" } })
        ]
      })
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const canvasWheel = vi.fn();
    viewport.addEventListener("wheel", canvasWheel);
    const popup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
    if (!popup) throw new Error("Missing Reference Pick candidate popup");

    const first = candidateWheelDeltaFor({ remainder: 0, deltaY: 12, deltaMode: 0, viewportHeight: 480 });
    const firstEvent = new WheelEvent("wheel", { deltaY: 12, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => popup.dispatchEvent(firstEvent));
    expect(first.cycles).toBe(0);
    expect(firstEvent.defaultPrevented).toBe(true);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    const second = candidateWheelDeltaFor({ ...first, deltaY: 12, deltaMode: 0, viewportHeight: 480 });
    const secondEvent = new WheelEvent("wheel", { deltaY: 12, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => popup.dispatchEvent(secondEvent));
    expect(second.cycles).toBe(1);
    expect(secondEvent.defaultPrevented).toBe(true);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    expect(canvasWheel).not.toHaveBeenCalled();

    const wrapped = candidateWheelDeltaFor({ remainder: 0, deltaY: 24, deltaMode: 0, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true })));
    expect(wrapped.cycles).toBe(1);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    viewport.removeEventListener("wheel", canvasWheel);
    view.unmount();
    viewport.remove();
  });

  it("accumulates numeric-property wheel deltas by line and page mode and wraps candidates", () => {
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        candidates: [numericLineCandidate]
      }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation }
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const popup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
    if (!popup) throw new Error("Missing Reference Pick numeric property popup");

    const first = candidateWheelDeltaFor({ remainder: 0, deltaY: 1, deltaMode: 1, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: 1, deltaMode: 1, cancelable: true, bubbles: true })));
    expect(first.cycles).toBe(0);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    const second = candidateWheelDeltaFor({ ...first, deltaY: 1, deltaMode: 1, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: 1, deltaMode: 1, cancelable: true, bubbles: true })));
    expect(second.cycles).toBe(1);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const page = candidateWheelDeltaFor({ remainder: 0, deltaY: 1, deltaMode: 2, viewportHeight: 480 });
    const pageEvent = new WheelEvent("wheel", { deltaY: 1, deltaMode: 2, cancelable: true, bubbles: true });
    const reopenedPopup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
    if (!reopenedPopup) throw new Error("Missing reopened Reference Pick numeric property popup");
    act(() => reopenedPopup.dispatchEvent(pageEvent));
    expect(page.cycles).toBe(1);
    expect(pageEvent.defaultPrevented).toBe(true);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");

    view.unmount();
    viewport.remove();
  });

  it("resets partial wheel motion on direction reversal and when a menu lifecycle restarts", () => {
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "point",
        candidates: [
          pointCandidate({ elementId: "A", reference: { base: "A" } }),
          pointCandidate({ elementId: "B", reference: { base: "B" } })
        ]
      })
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    const popup = document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu");
    if (!popup) throw new Error("Missing Reference Pick candidate popup");

    const forward = candidateWheelDeltaFor({ remainder: 0, deltaY: 20, deltaMode: 0, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, deltaMode: 0, cancelable: true, bubbles: true })));
    expect(forward.cycles).toBe(0);
    const reversed = candidateWheelDeltaFor({ ...forward, deltaY: -1, deltaMode: 0, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, deltaMode: 0, cancelable: true, bubbles: true })));
    expect(reversed.remainder).toBe(-1);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    const reverseThreshold = candidateWheelDeltaFor({ ...reversed, deltaY: -23, deltaMode: 0, viewportHeight: 480 });
    act(() => popup.dispatchEvent(new WheelEvent("wheel", { deltaY: -23, deltaMode: 0, cancelable: true, bubbles: true })));
    expect(reverseThreshold.cycles).toBe(-1);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    act(() => document.querySelector<HTMLElement>(".canvas-overlap-candidate-menu")?.dispatchEvent(new WheelEvent("wheel", { deltaY: 12, deltaMode: 0, cancelable: true, bubbles: true })));
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    view.unmount();
    viewport.remove();
  });

  it("shows canonical numeric property keys in English and inline help in Japanese", () => {
    const english = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        candidates: [numericLineStartCandidate]
      }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation },
      webviewCanvasPresentationFor(webviewPresentationFor("en"))
    );
    fireEvent.pointerDown(english.viewport, { button: 0, clientX: 220, clientY: 240 });
    expect(screen.getByRole("option", { name: /Base#start#x/ })).toBeInTheDocument();
    expect(screen.queryByText("始点のX座標")).toBeNull();
    english.view.unmount();
    english.viewport.remove();

    const japanese = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        candidates: [{
          ...numericLineCandidate,
          options: [{
            kind: "numericProperty",
            label: "Base",
            reference: { base: "Base" },
            subgeometry: { kind: "body" },
            properties: ["sweepAngleDeg", "intermediatePoints[2].outgoingHandleLength"]
          }]
        }]
      }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation },
      webviewCanvasPresentationFor(webviewPresentationFor("ja-JP"))
    );
    fireEvent.pointerDown(japanese.viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getByRole("option", { name: /sweepAngleDeg — 円弧の中心角/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /intermediatePoints\[2\]#outgoingHandleLength — 中間点2の出側ハンドル長/ })).toBeInTheDocument();
    japanese.view.unmount();
    japanese.viewport.remove();
  });

  it("keeps a selectable canonical property visible when Reference Pick has no help text", () => {
    const onSelectNumericProperty = vi.fn<(property: NumericComputedGeometryProperty) => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        candidates: [{
          ...numericLineCandidate,
          options: [{
            kind: "numericProperty",
            label: "Base",
            reference: { base: "Base" },
            subgeometry: { kind: "body" },
            properties: ["x"]
          }]
        }]
      }),
      { onSelectNumericProperty },
      { elements: [numericLineElement], evaluation: numericLineEvaluation },
      webviewCanvasPresentationFor(webviewPresentationFor("ja-JP"))
    );
    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(screen.getByRole("option", { name: /^Base#xBase$/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelectNumericProperty).toHaveBeenCalledWith("x");

    view.unmount();
    viewport.remove();
  });

  it("leaves the numeric draft's outer status presentation to the shared Pick Mode shell", () => {
    const draft = {
      candidateElementId: "Base",
      reference: { base: "Base" },
      property: "length" as const
    };
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        numericProperty: {
          target: { kind: "propertySelectionRequired" },
          stage: "draft",
          selectedGeometry: { candidateElementId: "Base", reference: { base: "Base" }, numericSubgeometry: { kind: "body" } },
          properties: ["length"],
          draft
        },
        candidates: [numericLineCandidate]
      }),
      {},
      { elements: [numericLineElement], evaluation: numericLineEvaluation },
      webviewCanvasPresentationFor(webviewPresentationFor("en"))
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Base.length")).toBeNull();

    view.unmount();
    viewport.remove();
  });

  it("does not install a Webview keyboard owner for a terminal session", () => {
    const onCancel = vi.fn<() => void>();
    const { viewport, view } = renderOverlay(sessionFor({ status: "canceled" }), { onCancel });

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onCancel).not.toHaveBeenCalled();

    view.unmount();
    viewport.remove();
  });

  it("selects a single point hit directly", () => {
    const onSelect = vi.fn<(hover: ReferencePickHover | null) => void>();
    const { viewport, view } = renderOverlay(
      sessionFor({
        expectedGeometryInterface: "point",
        candidates: [pointCandidate({ elementId: "C", reference: { base: "C" } })]
      }),
      { onSelect }
    );

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });

    expect(onSelect).toHaveBeenCalledWith({ candidateElementId: "C", reference: { base: "C" } });
    expect(screen.queryByRole("listbox", { name: "Reference Pick point candidates" })).toBeNull();

    view.unmount();
    viewport.remove();
  });

  it("does not render Pick chrome after the session is terminal", () => {
    const { viewport, view } = renderOverlay(sessionFor({ status: "canceled" }));

    expect(document.querySelector("[data-reference-pick-frame='true']")).toBeNull();
    expect(document.querySelector("[data-reference-pick-badge='true']")).toBeNull();

    view.unmount();
    viewport.remove();
  });
});

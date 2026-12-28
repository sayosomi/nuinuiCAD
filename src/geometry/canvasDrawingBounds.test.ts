import { describe, expect, it } from "vitest";
import type { CadElement, ComputedGeometry, EvaluationResult } from "../types/geometry";
import {
  canvasDrawablePresentationElementIds,
  canvasDrawingBoundsForVisibleIds,
  canvasElementDrawingBounds,
  canvasPresentationEligibleElementIds,
  currentCanvasFitDrawingBounds,
  effectiveCanvasVisibleElementIds,
  visibleCanvasDrawingBounds
} from "./canvasDrawingBounds";

const element = (id: string, type: CadElement["type"], activity: CadElement["activity"] = "visible") => ({
  id,
  name: id,
  type,
  activity
} as CadElement);

const evaluationFor = (
  geometry: ComputedGeometry[],
  visibleIds: string[],
  options: {
    evaluatedIds?: string[];
    enabledIds?: string[];
    conditionInactiveIds?: string[];
  } = {}
): EvaluationResult => ({
  computedGeometry: new Map(geometry.map((item) => [item.elementId, item])),
  errors: [],
  warnings: [],
  effectiveVisibleElementIds: new Set(visibleIds),
  evaluatedElementIds: new Set(options.evaluatedIds ?? visibleIds),
  effectiveEnabledElementIds: new Set(options.enabledIds ?? visibleIds),
  conditionInactiveElementIds: new Set(options.conditionInactiveIds ?? [])
});

const textGeometry = ({
  elementId = "text",
  text = "A",
  x = 10,
  y = 20,
  fontSize = 5
}: {
  elementId?: string;
  text?: string;
  x?: number;
  y?: number;
  fontSize?: number;
} = {}): ComputedGeometry => ({
  kind: "text",
  elementId,
  name: elementId,
  text,
  anchor: { kind: "point", elementId: `${elementId}-anchor`, name: `${elementId}-anchor`, x, y },
  fontSize
});

describe("visibleCanvasDrawingBounds", () => {
  it("fits only a caller-proved selected subset and returns no bounds when none can be drawn", () => {
    const point = (id: string, x: number, y: number): ComputedGeometry => ({
      kind: "point", elementId: id, name: id, x, y
    });
    const evaluation = evaluationFor([
      point("generated-left", 10, 5), point("generated-right", 70, 30),
      point("other-visible", -1000, 1000), point("hidden-member", 5000, -5000)
    ], ["generated-left", "generated-right", "other-visible"]);
    const boundsFor = (ids: string[]) => canvasDrawingBoundsForVisibleIds({
      evaluation, visibleIds: new Set(ids), elementById: new Map()
    });
    expect(boundsFor(["generated-left", "generated-right", "retired-member"]))
      .toEqual({minX: 10, minY: 5, maxX: 70, maxY: 30});
    expect(boundsFor(["generated-right"])).toEqual({minX: 70, minY: 30, maxX: 70, maxY: 30});
    expect(boundsFor(["retired-member"])).toBeNull();
    expect(boundsFor([])).toBeNull();
  });
  it("reuses the exact curve extent path for one visible target", () => {
    const curve: ComputedGeometry = {
      kind: "bezierCurve",
      elementId: "curve",
      name: "curve",
      startPointId: null,
      endPointId: null,
      intermediatePointIds: [],
      intermediateSlotIds: [],
      segments: [{
        startPointId: null,
        endPointId: null,
        start: { kind: "point", elementId: "start", name: "start", x: 0, y: 0 },
        control1: { x: 0, y: 100 },
        control2: { x: 100, y: 100 },
        end: { kind: "point", elementId: "end", name: "end", x: 100, y: 0 }
      }],
      length: 0,
      startTangentAngleDeg: null,
      endTangentAngleDeg: null,
      startHandleAngleDeg: 0,
      startHandleLength: 0,
      endHandleAngleDeg: 0,
      endHandleLength: 0
    };
    expect(canvasElementDrawingBounds({
      elementId: "curve",
      elements: [element("curve", "bezierCurve")],
      evaluation: evaluationFor([curve], ["curve"]),


    })).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 75 });
  });
  it("uses actual cubic extrema and excludes hidden, disabled, and image geometry", () => {
    const curve: ComputedGeometry = {
      kind: "bezierCurve",
      elementId: "curve",
      name: "curve",
      startPointId: null,
      endPointId: null,
      intermediatePointIds: [],
      intermediateSlotIds: [],
      segments: [{
        startPointId: null,
        endPointId: null,
        start: { kind: "point", elementId: "start", name: "start", x: 0, y: 0 },
        control1: { x: 0, y: 100 },
        control2: { x: 100, y: 100 },
        end: { kind: "point", elementId: "end", name: "end", x: 100, y: 0 }
      }],
      length: 0,
      startTangentAngleDeg: null,
      endTangentAngleDeg: null,
      startHandleAngleDeg: 0,
      startHandleLength: 0,
      endHandleAngleDeg: 0,
      endHandleLength: 0
    };
    const hiddenPoint: ComputedGeometry = {
      kind: "point",
      elementId: "hidden",
      name: "hidden",
      x: -100,
      y: -100
    };
    const disabledPoint: ComputedGeometry = {
      kind: "point",
      elementId: "disabled",
      name: "disabled",
      x: 200,
      y: 200
    };
    const image: ComputedGeometry = {
      kind: "image",
      elementId: "image",
      name: "image",
      sourcePath: "reference.png",
      origin: { kind: "point", elementId: "image-origin", name: "image-origin", x: -500, y: -500 },
      naturalWidthPx: 100,
      naturalHeightPx: 100,
      sourceDpi: 96,
      targetPixelsPerMm: 1,
      scale: 1,
      angleDeg: 0,
      mirrorX: false,
      widthMm: 1000,
      heightMm: 1000
    };
    const bounds = visibleCanvasDrawingBounds({
      elements: [
        element("curve", "bezierCurve"),
        element("hidden", "freePoint", "hidden"),
        element("disabled", "freePoint", "disabled"),
        element("image", "image")
      ],
      evaluation: evaluationFor([curve, hiddenPoint, disabledPoint, image], ["curve", "hidden", "disabled", "image"]),


    });

    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 75 });
  });

  it("includes cardinal extrema reached by a visible arc", () => {
    const arc: ComputedGeometry = {
      kind: "arcLine",
      elementId: "arc",
      name: "arc",
      centerPointId: null,
      center: { kind: "point", elementId: "center", name: "center", x: 0, y: 0 },
      start: { kind: "point", elementId: "start", name: "start", x: 10, y: 0 },
      end: { kind: "point", elementId: "end", name: "end", x: 0, y: 10 },
      radius: 10,
      startAngleDeg: 0,
      endAngleDeg: 90,
      startTangentAngleDeg: 0,
      endTangentAngleDeg: 90,
      sweepAngleDeg: 90,
      length: 0
    };

    expect(visibleCanvasDrawingBounds({
      elements: [element("arc", "arcLine")],
      evaluation: evaluationFor([arc], ["arc"]),


    })).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });

  it("includes all ordered polyline segment endpoints", () => {
    const start = { kind: "point" as const, elementId: "start", name: "start", x: -5, y: 2 };
    const corner = { kind: "point" as const, elementId: "corner", name: "corner", x: 10, y: 20 };
    const polyline: ComputedGeometry = {
      kind: "polyline",
      elementId: "polyline",
      name: "polyline",
      segments: [{ kind: "line", start, end: corner, length: 0 }],
      closed: false,
      start,
      end: corner,
      length: 0,
      startTangentAngleDeg: null,
      endTangentAngleDeg: null
    };

    expect(visibleCanvasDrawingBounds({
      elements: [element("polyline", "polyline")],
      evaluation: evaluationFor([polyline], ["polyline"]),


    })).toEqual({ minX: -5, minY: 2, maxX: 10, maxY: 20 });
  });

  it("includes the drawable extent of visible text instead of only its anchor", () => {

    expect(visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([textGeometry()], ["text"]),


    })).toEqual({ minX: 10, minY: 15, maxX: 13.1, maxY: 20 });
  });

  it("uses fixed physical advances for ASCII-heavy text", () => {
    const bounds = visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([textGeometry({ text: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", fontSize: 4 })], ["text"]),


    });

    expect(bounds).toEqual({ minX: 10, minY: 16, maxX: 74.48, maxY: 20 });
  });

  it("uses the shared longest logical line for mixed ASCII and CJK text", () => {
    const bounds = visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([textGeometry({ text: "ASCII\n日本語", fontSize: 4 })], ["text"]),


    });

    expect(bounds).toEqual({ minX: 10, minY: 11.2, maxX: 22.4, maxY: 20 });
  });

  it("uses the CanvasOverlay line advance for multiline text", () => {
    const bounds = visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([textGeometry({ text: "first\nsecond\nthird", fontSize: 10 })], ["text"]),


    });

    expect(bounds).toEqual({ minX: 10, minY: -14, maxX: 47.2, maxY: 20 });
  });

  it("excludes hidden and disabled text from Fit Drawing bounds", () => {
    const bounds = visibleCanvasDrawingBounds({
      elements: [
        element("visible", "text"),
        element("hidden", "text", "hidden"),
        element("disabled", "text", "disabled")
      ],
      evaluation: evaluationFor([
        textGeometry({ elementId: "visible", x: 0, y: 0 }),
        textGeometry({ elementId: "hidden", x: -1000, y: 1000, text: "hidden" }),
        textGeometry({ elementId: "disabled", x: 1000, y: -1000, text: "disabled" })
      ], ["visible", "hidden", "disabled"]),


    });

    expect(bounds).toEqual({ minX: 0, minY: -5, maxX: 3.1, maxY: 0 });
  });

  it("ignores malformed text geometry without producing non-finite bounds", () => {
    const malformed = {
      ...textGeometry({ elementId: "malformed" }),
      anchor: { kind: "point", elementId: "malformed-anchor", name: "malformed-anchor", x: Number.NaN, y: 20 },
      fontSize: Number.POSITIVE_INFINITY
    } as ComputedGeometry;
    const bounds = visibleCanvasDrawingBounds({
      elements: [element("valid", "freePoint"), element("malformed", "text")],
      evaluation: evaluationFor([
        { kind: "point", elementId: "valid", name: "valid", x: 3, y: 4 },
        malformed
      ], ["valid", "malformed"]),


    });

    expect(bounds).toEqual({ minX: 3, minY: 4, maxX: 3, maxY: 4 });
    expect(Object.values(bounds ?? {}).every(Number.isFinite)).toBe(true);
  });

  it("fits the rotated multiline label about its unchanged top-left anchor", () => {
    const label = { ...textGeometry({ x: 7, y: 6, text: "AB\n日本", fontSize: 4 }), angleDeg: 90 };
    expect(visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([label], ["text"]),


    })).toEqual({ minX: 7, minY: 6, maxX: 15.8, maxY: 14 });
  });

  it("fits the rotated multiline text block around its chosen bottom-right corner", () => {
    const label = { ...textGeometry({ x: 7, y: 6, text: "AB\n日本", fontSize: 4 }),
      angleDeg: 90, anchorPosition: "bottomRight" as const };
    const bounds = visibleCanvasDrawingBounds({
      elements: [element("text", "text")], evaluation: evaluationFor([label], ["text"])
    });
    expect(bounds?.minX).toBeCloseTo(-1.8, 10);
    expect(bounds).toMatchObject({ minY: -2, maxX: 7, maxY: 6 });
  });

  it("resolves text bounds without browser measurement capability", () => {

    expect(visibleCanvasDrawingBounds({
      elements: [element("text", "text")],
      evaluation: evaluationFor([textGeometry()], ["text"]),


    })).toEqual({ minX: 10, minY: 15, maxX: 13.1, maxY: 20 });
  });
});

describe("currentCanvasFitDrawingBounds", () => {
  it("uses occurrence geometry and activity, not authored-template evaluation state", () => {
    const point = (id: string, x: number, y: number): ComputedGeometry => ({
      kind: "point", elementId: id, name: id, x, y
    });
    const row = (id: string, template = "template"): NonNullable<EvaluationResult["forGroupGeneratedRows"]>[number] => ({
      generatedElementId: id, templateElementId: template, forGroupId: "loop",
      iterationIndex: 0, occurrencePath: [{ templateForGroupId: "loop", iterationIndex: 0 }],
      variableName: "i", variableValue: 0, elementName: id, elementType: "freePoint"
    });
    const elements = [
      element("template", "freePoint"), element("other-template", "freePoint"), element("authored", "freePoint")
    ];
    const evaluation = {
      ...evaluationFor([
        point("a", 10, 20), point("b", 30, 40), point("disabled", -900, 0), point("inactive", 0, 999),
        point("layer-hidden", 999, 0), point("ambiguous", -850, -850), point("unproved", 777, 777),
        point("authored", 500, 500), point("hidden", -999, -999)
      ], ["a", "b", "disabled", "inactive", "layer-hidden", "ambiguous", "unproved", "missing-geometry", "authored"], {
        evaluatedIds: ["template"],
        enabledIds: ["template", "a", "b", "inactive", "layer-hidden", "ambiguous", "unproved", "missing-geometry", "authored", "hidden"],
        conditionInactiveIds: ["inactive"]
      }),
      forGroupGeneratedRows: [
        row("a"), row("b"), row("disabled"), row("inactive"), row("layer-hidden"), row("missing-geometry"),
        row("ambiguous"), row("ambiguous", "other-template"), row("a"),
        row("unproved", "missing-template"), row("hidden")
      ]
    };
    const input = {
      elements, evaluation,
      showCanvasPoints: true,
      canvasLayerPresentation: {
        layers: [], hiddenLayerIds: new Set(["hidden-layer"]),
        layerIdByElementId: new Map([["layer-hidden", "hidden-layer"]]),
        unmappedModuleDrawableIds: new Set<string>()
      }
    };
    expect(currentCanvasFitDrawingBounds(input)).toEqual({ minX: 10, minY: 20, maxX: 30, maxY: 40 });
    expect(currentCanvasFitDrawingBounds({ ...input, showCanvasPoints: false })).toBeNull();
    expect(canvasPresentationEligibleElementIds(input)).toEqual(new Set());
    expect(canvasDrawablePresentationElementIds(input)).toEqual(new Set(["a", "b"]));
    expect(canvasDrawablePresentationElementIds({ ...input, showCanvasPoints: false })).toEqual(new Set());
  });
});

describe("canvasPresentationEligibleElementIds", () => {
  const pointGeometry = (elementId: string, x = 0, y = 0): ComputedGeometry => ({
    kind: "point",
    elementId,
    name: elementId,
    x,
    y
  });

  it("prunes hidden, disabled, Layer-hidden, condition-inactive, limited, and absent presentations", () => {
    const elements = [
      element("visible", "freePoint"),
      element("hidden", "freePoint", "hidden"),
      element("disabled", "freePoint", "disabled"),
      element("profile", "freePoint"),
      element("condition", "freePoint"),
      element("limited", "freePoint"),
      element("absent", "freePoint")
    ];
    const profileGroup = {
      id: "profile-group",
      name: "Profile group",
      type: "group" as const,
      activity: "visible" as const,

    };
    const profileChild = {
      id: "profile-child",
      name: "Profile child",
      type: "freePoint" as const,
      activity: "visible" as const,
      parentGroupId: "profile-group",
      x: 0,
      y: 0
    };
    const allElements = [
      ...elements.map((item) => item.id === "profile" ? { ...item, parentGroupId: "profile-group" } : item),
      profileGroup,
      profileChild
    ];
    const geometry = [
      pointGeometry("visible"),
      pointGeometry("hidden"),
      pointGeometry("disabled"),
      pointGeometry("profile"),
      pointGeometry("condition"),
      pointGeometry("limited"),
      pointGeometry("profile-child")
    ];
    const ids = canvasPresentationEligibleElementIds({
      elements: allElements,
      evaluation: evaluationFor(geometry, allElements.map((item) => item.id), {
        evaluatedIds: ["visible", "hidden", "profile", "condition", "profile-child"],
        enabledIds: ["visible", "hidden", "profile", "condition", "profile-child"],
        conditionInactiveIds: ["condition"]
      }),


      canvasLayerPresentation: {
        layers: [],
        hiddenLayerIds: new Set(["layer:hidden"]),
        layerIdByElementId: new Map([["profile", "layer:hidden"], ["profile-child", "layer:hidden"]]),
        unmappedModuleDrawableIds: new Set()
      },
      showCanvasPoints: true
    });

    expect(ids).toEqual(new Set(["visible"]));
  });

  it("does not infer drawable visibility from a dynamic placeholder or override a literal gate", () => {
    const dynamic = {
      ...element("dynamic", "freePoint", "hidden"),
      visible: false,
      visibleFromScalar: true as const
    };
    const disabled = { ...dynamic, id: "disabled", activity: "disabled" as const, enabled: false };
    const literalAncestor = { ...element("parent", "group", "hidden"), visible: false };
    const descendant = { ...dynamic, id: "descendant", parentGroupId: "parent" };
    const literal = { ...element("literal", "freePoint", "hidden"), visible: false };
    const elements = [dynamic, disabled, literalAncestor, descendant, literal];
    const base = evaluationFor([], []);
    expect(effectiveCanvasVisibleElementIds({ elements, evaluation: base })).toEqual(new Set());
    const { effectiveVisibleElementIds: _, ...missingVisibility } = base;
    void _;
    expect(effectiveCanvasVisibleElementIds({ elements, evaluation: missingVisibility })).toEqual(new Set());
    expect(effectiveCanvasVisibleElementIds({
      elements,
      evaluation: { ...base, effectiveVisibleElementIds: new Set(elements.map(item => item.id).concat("unknown")) }
    })).toEqual(new Set(["dynamic"]));
  });

  it("requires a normal computed presentation and a real text anchor", () => {
    const anchoredText = textGeometry({ elementId: "anchored" });
    const unanchoredText = { ...anchoredText, elementId: "unanchored", anchor: null };
    const staleContainerGeometry = pointGeometry("group");
    const staleRuntimeGeometry = pointGeometry("module");
    const elements = [
      element("anchored", "text"),
      element("unanchored", "text"),
      element("group", "group"),
      element("module", "moduleInstance")
    ];
    const ids = canvasPresentationEligibleElementIds({
      elements,
      evaluation: evaluationFor([anchoredText, unanchoredText, staleContainerGeometry, staleRuntimeGeometry], elements.map((item) => item.id)),


      showCanvasPoints: true
    });

    expect(ids).toEqual(new Set(["anchored"]));
  });

  it("excludes structural/container elements even when stale computed geometry is present", () => {
    const elements = [element("group", "group"), element("module", "moduleInstance")];
    const evaluation = evaluationFor([], ["group", "module"]);

    expect(canvasPresentationEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: true
    })).toEqual(new Set());
  });

  it("excludes normal points when point presentation is disabled without affecting other presented geometry", () => {
    const point = pointGeometry("point", 1_000_000, 1_000_000);
    const image: ComputedGeometry = {
      kind: "image",
      elementId: "image",
      name: "image",
      sourcePath: "reference.png",
      origin: { kind: "point", elementId: "image-origin", name: "origin", x: 0, y: 0 },
      naturalWidthPx: 100,
      naturalHeightPx: 100,
      sourceDpi: 96,
      targetPixelsPerMm: 1,
      scale: 1,
      angleDeg: 0,
      mirrorX: false,
      widthMm: 100,
      heightMm: 100
    };
    const elements = [element("point", "freePoint"), element("image", "image")];
    const evaluation = evaluationFor([point, image], ["point", "image"]);

    expect(canvasPresentationEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: false
    })).toEqual(new Set(["image"]));
    expect(visibleCanvasDrawingBounds({
      elements,
      evaluation,


    })).toEqual({
      minX: 1_000_000,
      minY: 1_000_000,
      maxX: 1_000_000,
      maxY: 1_000_000
    });
  });

  it("keeps ordinary offscreen presented geometry eligible", () => {
    const offscreen = pointGeometry("offscreen", -1_000_000, 1_000_000);
    expect(canvasPresentationEligibleElementIds({
      elements: [element("offscreen", "freePoint")],
      evaluation: evaluationFor([offscreen], ["offscreen"]),


      showCanvasPoints: true
    })).toEqual(new Set(["offscreen"]));
  });
});

it("#2416 includes rotated visible background in Fit but not ordinary element bounds", () => {
  const geometry = { ...textGeometry({ text:"AB\n日本",fontSize:4 }), angleDeg:90 } as ComputedGeometry;
  const elements = [element("text","text")];
  const evaluation = {
    ...evaluationFor([geometry], ["text"]),
    effectiveDrawingModifierResolutions: new Map([["text", { background:{value:{kind:"fixed",hex:"#333333"},winner:null} }]])
  };
  expect(currentCanvasFitDrawingBounds({elements,evaluation,showCanvasPoints:false}))
    .toEqual({minX:9,minY:19,maxX:19.8,maxY:29});
  expect(canvasElementDrawingBounds({elementId:"text",elements,evaluation}))
    .toEqual({minX:10,minY:20,maxX:18.8,maxY:28});
});

describe("#2597 rendered mirror preview Fit bounds", () => {
  it("includes visible reflected strokes and fill-only geometry with exact curve extrema", () => {
    const elements = [
      element("ordinary", "freePoint"), element("mirror", "symmetricCopyLine"),
      element("hiddenMirror", "symmetricCopyLine"), element("base", "line"), element("hiddenBase", "line")
    ];
    const color = { kind: "fixed" as const, hex: "#123456" };
    const stroke = { color, style: "solid" as const, widthPx: 1 };
    const line = (endX: number) => ({
      kind: "line" as const, start: { x: 0, y: 0 }, end: { x: endX, y: 0 }, length: Math.abs(endX)
    });
    const fill = { color, opacity: 0.4 };
    const evaluation: EvaluationResult = {
      ...evaluationFor([{ kind: "point", elementId: "ordinary", name: "ordinary", x: 5, y: 2 }], elements.map(item => item.id)),
      mirrorCopyPreviews: new Map([
        ["mirror", { groups: [
          { sourceElementId: "base", closed: false, stroke, fill: null, segments: [line(-40)] },
          { sourceElementId: "base", closed: true, stroke: { ...stroke, widthPx: 0 }, fill, segments: [
            { kind: "bezier", start: { x: 80, y: 0 }, end: { x: 100, y: 0 },
              control1: { x: 80, y: 100 }, control2: { x: 100, y: 100 }, length: 154.3014 },
            { kind: "line", start: { x: 100, y: 0 }, end: { x: 80, y: 0 }, length: 20 }
          ] },
          { sourceElementId: "hiddenBase", closed: false, stroke, fill: null, segments: [line(-900)] },
          { sourceElementId: "base", closed: false, stroke: { ...stroke, widthPx: 0 }, fill, segments: [line(900)] },
          { sourceElementId: "base", closed: true, stroke: { ...stroke, widthPx: 0 },
            fill: { ...fill, opacity: 0 }, segments: [line(-1000)] }
        ] }],
        ["hiddenMirror", { groups: [
          { sourceElementId: "base", closed: false, stroke, fill: null, segments: [line(2000)] }
        ] }]
      ])
    };
    const canvasLayerPresentation = {
      layers: [], hiddenLayerIds: new Set(["hidden"]),
      layerIdByElementId: new Map([["hiddenMirror", "hidden"], ["hiddenBase", "hidden"]]),
      unmappedModuleDrawableIds: new Set<string>()
    };
    const input = { elements, evaluation, canvasLayerPresentation, showCanvasPoints: true };
    expect(currentCanvasFitDrawingBounds(input)).toEqual({ minX: -40, minY: 0, maxX: 100, maxY: 75 });
    expect(currentCanvasFitDrawingBounds({ ...input, showCanvasFills: false })).toEqual({ minX: -40, minY: 0, maxX: 5, maxY: 2 });
    const original = { minX: 5, minY: 2, maxX: 5, maxY: 2 };
    expect(currentCanvasFitDrawingBounds({ ...input, includeMirrorPreviews: false })).toEqual(original);
    expect(visibleCanvasDrawingBounds(input)).toEqual(original);
    expect(canvasPresentationEligibleElementIds(input)).not.toContain("mirror");
  });
});

it("includes a conditional text backdrop in Fit only against the actual Canvas ground", () => {
  const geometry = { ...textGeometry({ text: "AB\n日本", fontSize: 4 }), angleDeg: 90 } as ComputedGeometry;
  const elements = [element("text", "text")];
  const evaluation = {
    ...evaluationFor([geometry], ["text"]),
    effectiveDrawingModifierResolutions: new Map([["text", {
      background: { value: { kind: "autoContrast", foreground: "#F2D8BE" }, winner: null }
    }]])
  };
  expect(currentCanvasFitDrawingBounds({ elements, evaluation, canvasBackground: "#FFFFFF", showCanvasPoints: false }))
    .toEqual({ minX: 9, minY: 19, maxX: 19.8, maxY: 29 });
  expect(currentCanvasFitDrawingBounds({ elements, evaluation, canvasBackground: "#1E1E1E", showCanvasPoints: false }))
    .toEqual({ minX: 10, minY: 20, maxX: 18.8, maxY: 28 });
});

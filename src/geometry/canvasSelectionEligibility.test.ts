import { describe, expect, it } from "vitest";
import type {
  CadElement,
  ComputedGeometry,
  EvaluationResult,
} from "../types/geometry";
import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import { canvasPresentationEligibleElementIds } from "./canvasDrawingBounds";
import { canvasSelectionEligibleElementIds } from "./canvasSelectionEligibility";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";

const element = (
  id: string,
  type: CadElement["type"],
  patch: Partial<CadElement> = {}
): CadElement => ({
  id,
  name: id,
  type,
  activity: "visible",
  ...patch
} as CadElement);

const point = (elementId: string): ComputedGeometry => ({
  kind: "point",
  elementId,
  name: elementId,
  x: 1,
  y: 2
});

const image = (elementId: string): ComputedGeometry => ({
  kind: "image",
  elementId,
  name: elementId,
  sourcePath: "reference.png",
  origin: { kind: "point", elementId: `${elementId}-origin`, name: "origin", x: 0, y: 0 },
  naturalWidthPx: 100,
  naturalHeightPx: 100,
  sourceDpi: 96,
  targetPixelsPerMm: 1,
  scale: 1,
  angleDeg: 0,
  mirrorX: false,
  widthMm: 100,
  heightMm: 100
});

const textWithoutAnchor = (elementId: string): ComputedGeometry => ({
  kind: "text",
  elementId,
  name: elementId,
  text: "text",
  anchor: null,
  fontSize: 5
});

const textWithAnchor = (elementId: string): ComputedGeometry => ({
  kind: "text",
  elementId,
  name: elementId,
  text: "text",
  anchor: { kind: "point", elementId: `${elementId}-anchor`, name: "anchor", x: 1, y: 2 },
  fontSize: 5
});

const materializationFor = (
  snapshots: ModuleMaterialization["instanceBaseGeometrySnapshots"]
): Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots"> => ({
  instanceBaseGeometrySnapshots: snapshots
});

const evaluationFor = (
  geometry: readonly ComputedGeometry[],
  options: {
    visible?: readonly string[];
    enabled?: readonly string[];
    conditionInactive?: readonly string[];
    evaluated?: readonly string[];
  } = {}
): EvaluationResult => {
  const ids = geometry.map((item) => item.elementId);
  return {
    computedGeometry: new Map(geometry.map((item) => [item.elementId, item])),
    errors: [],
    warnings: [],
    effectiveVisibleElementIds: new Set(options.visible ?? ids),
    effectiveEnabledElementIds: new Set(options.enabled ?? ids),
    conditionInactiveElementIds: new Set(options.conditionInactive ?? []),
    evaluatedElementIds: new Set(options.evaluated ?? ids)
  };
};


const sharedEligibilityFor = ({
  elements,
  geometry,
  materialization,
  canvasLayerPresentation,
  showCanvasPoints,
  ...evaluationOptions
}: {
  elements: readonly CadElement[];
  geometry: readonly ComputedGeometry[];
  materialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots">;
  canvasLayerPresentation?: CanvasLayerPresentation;
  visible?: readonly string[];
  enabled?: readonly string[];
  conditionInactive?: readonly string[];
  evaluated?: readonly string[];
  showCanvasPoints?: boolean;
}) => canvasSelectionEligibleElementIds({
  elements,
  evaluation: evaluationFor(geometry, evaluationOptions),
  moduleMaterialization: materialization,


  showCanvasPoints: showCanvasPoints ?? true,
  canvasLayerPresentation
});

describe("canvasSelectionEligibleElementIds", () => {
  it("filters hidden layer drawables and empty group or Module aggregates from ordinary selection", () => {
    const layerPresentation: CanvasLayerPresentation = {
      layers: [],
      hiddenLayerIds: new Set(["layer:hidden"]),
      layerIdByElementId: new Map([["hidden-child", "layer:hidden"]]),
      unmappedModuleDrawableIds: new Set()
    };
    const groupElements = [
      element("group", "group"),
      element("hidden-child", "freePoint", { parentGroupId: "group" })
    ];
    expect(sharedEligibilityFor({
      elements: groupElements,
      geometry: [point("hidden-child")],
      canvasLayerPresentation: layerPresentation
    })).toEqual(new Set());

    const moduleElements = [
      element("instance", "moduleInstance"),
      element("hidden-child", "freePoint")
    ];
    expect(sharedEligibilityFor({
      elements: moduleElements,
      geometry: [point("hidden-child")],
      materialization: materializationFor([{
        instanceId: "instance",
        endRuntimeIndex: 1,
        descendantIds: ["hidden-child"]
      }]),
      canvasLayerPresentation: layerPresentation
    })).toEqual(new Set());
  });

  it("keeps activity and enabled gates authoritative alongside layer visibility", () => {
    const elements = [
      element("hidden-layer", "freePoint"),
      element("disabled", "freePoint"),
      element("inactive", "freePoint")
    ];
    const layerPresentation: CanvasLayerPresentation = {
      layers: [],
      hiddenLayerIds: new Set(["layer:hidden"]),
      layerIdByElementId: new Map([
        ["hidden-layer", "layer:hidden"],
        ["disabled", "layer:visible"],
        ["inactive", "layer:visible"]
      ]),
      unmappedModuleDrawableIds: new Set()
    };
    expect(sharedEligibilityFor({
      elements,
      geometry: [point("hidden-layer"), point("disabled"), point("inactive")],
      visible: ["disabled", "inactive"],
      enabled: ["inactive"],
      canvasLayerPresentation: layerPresentation
    })).toEqual(new Set(["inactive"]));
  });

  it("keeps ordinary presentation eligibility geometry-driven", () => {
    const elements = [
      element("group", "group"),
      element("point", "freePoint", { parentGroupId: "group" })
    ];
    const evaluation = evaluationFor([point("point")]);
    const base = canvasPresentationEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: true
    });

    expect(canvasSelectionEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: true
    })).toEqual(new Set(["point", "group"]));
    expect(base).toEqual(new Set(["point"]));
    expect(base).not.toContain("group");
  });

  it("adds qualifying authored group-like identities without requiring Module materialization", () => {
    const elements = [
      element("group", "group"),
      element("group-child", "freePoint", { parentGroupId: "group" }),
      element("conditional", "conditionalGroup"),
      element("conditional-child", "freePoint", { parentGroupId: "conditional" }),
      element("for", "forGroup"),
      element("for-child", "freePoint", { parentGroupId: "for" })
    ];

    expect(sharedEligibilityFor({
      elements,
      geometry: [
        point("group-child"),
        point("conditional-child"),
        point("for-child")
      ]
    })).toEqual(new Set([
      "group-child",
      "group",
      "conditional-child",
      "conditional",
      "for-child",
      "for"
    ]));
  });

  it("does not qualify groups without a renderable descendant or safe aggregate bounds", () => {
    const elements = [
      element("empty", "group"),
      element("missing", "group"),
      element("missing-child", "freePoint", { parentGroupId: "missing" }),
      element("unsafe", "group"),
      element("unsafe-text", "text", { parentGroupId: "unsafe" })
    ];
    const unsafeText: ComputedGeometry = {
      kind: "text",
      elementId: "unsafe-text",
      name: "unsafe-text",
      text: "label",
      anchor: { kind: "point", elementId: "anchor", name: "anchor", x: 1, y: 2 },
      fontSize: 5
    };

    expect(sharedEligibilityFor({
      elements,
      geometry: [unsafeText]
    })).toEqual(new Set(["unsafe-text", "unsafe"]));
  });

  it("qualifies a text-only group using shared logical bounds", () => {
    const elements = [
      element("group", "group"),
      element("text", "text", { parentGroupId: "group" })
    ];

    expect(sharedEligibilityFor({
      elements,
      geometry: [textWithAnchor("text")]
    })).toEqual(new Set(["text", "group"]));
  });

  it("adds a qualifying concrete Module instance while keeping it out of base presentation eligibility", () => {
    const elements = [element("instance", "moduleInstance"), element("child", "freePoint")];
    const evaluation = evaluationFor([point("child")]);
    const materialization = materializationFor([{
      instanceId: "instance",
      endRuntimeIndex: 1,
      descendantIds: ["child"]
    }]);

    expect(canvasPresentationEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: true
    })).toEqual(new Set(["child"]));
    expect(canvasSelectionEligibleElementIds({
      elements,
      evaluation,
      moduleMaterialization: materialization,


      showCanvasPoints: true
    })).toEqual(new Set(["child", "instance"]));
  });

  it("#2056 qualifies a generated-only Module without admitting its occurrences as authored selection", () => {
    const elements = [element("instance", "moduleInstance"), element("template", "freePoint")];
    const materialization = materializationFor([{
      instanceId: "instance", endRuntimeIndex: 1, descendantIds: ["template"]
    }]);
    const evaluation: EvaluationResult = {
      ...evaluationFor([point("generated")], { evaluated: ["template"] }),
      forGroupGeneratedRows: [{
        generatedElementId: "generated", templateElementId: "template", forGroupId: "loop",
        iterationIndex: 0, occurrencePath: [{ templateForGroupId: "loop", iterationIndex: 0 }],
        variableName: "i", variableValue: 0, elementName: "P", elementType: "freePoint"
      }]
    };
    const input = { elements, evaluation, moduleMaterialization: materialization, showCanvasPoints: true };
    expect(canvasPresentationEligibleElementIds(input)).toEqual(new Set());
    expect(canvasSelectionEligibleElementIds(input)).toEqual(new Set(["instance"]));
    expect(canvasSelectionEligibleElementIds({ ...input, showCanvasPoints: false })).toEqual(new Set());
    const without = (patch: Partial<EvaluationResult>) => canvasSelectionEligibleElementIds({
      ...input, evaluation: { ...evaluation, ...patch }
    });
    expect(without({ effectiveEnabledElementIds: new Set() })).toEqual(new Set());
    expect(without({ effectiveVisibleElementIds: new Set() })).toEqual(new Set());
    expect(without({ conditionInactiveElementIds: new Set(["generated"]) })).toEqual(new Set());
    expect(without({ computedGeometry: new Map() })).toEqual(new Set());
    expect(without({ forGroupGeneratedRows: [] })).toEqual(new Set());
    expect(canvasSelectionEligibleElementIds({
      ...input,
      canvasLayerPresentation: {
        layers: [], hiddenLayerIds: new Set(["layer"]), layerIdByElementId: new Map([["generated", "layer"]]),
        unmappedModuleDrawableIds: new Set()
      }
    })).toEqual(new Set());
  });

  it("does not add a Module instance with no qualifying descendants", () => {
    const elements = [element("instance", "moduleInstance"), element("child", "freePoint")];

    expect(sharedEligibilityFor({
      elements,
      geometry: [],
      materialization: materializationFor([{
        instanceId: "instance",
        endRuntimeIndex: 1,
        descendantIds: ["child"]
      }])
    })).toEqual(new Set());
  });

  it("does not qualify an instance from hidden, disabled, Layer-hidden, or inactive descendants", () => {
    const elements = [
      element("hidden-instance", "moduleInstance"),
      element("hidden-child", "freePoint"),
      element("disabled-instance", "moduleInstance"),
      element("disabled-child", "freePoint"),
      element("profile-instance", "moduleInstance"),
      element("profile-child", "freePoint", { parentGroupId: "profile-group" }),
      element("profile-group", "group", {  }),
      element("inactive-instance", "moduleInstance"),
      element("inactive-child", "freePoint")
    ];
    const geometry = [
      point("hidden-child"),
      point("disabled-child"),
      point("profile-child"),
      point("inactive-child")
    ];
    const materialization = materializationFor([
      { instanceId: "hidden-instance", endRuntimeIndex: 1, descendantIds: ["hidden-child"] },
      { instanceId: "disabled-instance", endRuntimeIndex: 1, descendantIds: ["disabled-child"] },
      { instanceId: "profile-instance", endRuntimeIndex: 1, descendantIds: ["profile-child"] },
      { instanceId: "inactive-instance", endRuntimeIndex: 1, descendantIds: ["inactive-child"] }
    ]);
    const ids = sharedEligibilityFor({
      elements,
      geometry,
      materialization,
      visible: ["disabled-child", "profile-child", "inactive-child"],
      enabled: ["hidden-child", "profile-child", "inactive-child"],
      conditionInactive: ["inactive-child"],
      canvasLayerPresentation: {
        layers: [],
        hiddenLayerIds: new Set(["layer:hidden"]),
        layerIdByElementId: new Map([["profile-child", "layer:hidden"]]),
        unmappedModuleDrawableIds: new Set()
      }


    });

    expect(ids).toEqual(new Set());
  });

  it("qualifies an instance from a presented reference image even though Fit Drawing excludes images", () => {
    const elements = [element("instance", "moduleInstance"), element("reference", "image")];
    const materialization = materializationFor([{
      instanceId: "instance",
      endRuntimeIndex: 1,
      descendantIds: ["reference"]
    }]);

    expect(sharedEligibilityFor({
      elements,
      geometry: [image("reference")],
      materialization
    })).toEqual(new Set(["reference", "instance"]));
  });

  it("does not qualify a point-only instance when Canvas points are suppressed", () => {
    const elements = [element("instance", "moduleInstance"), element("point", "freePoint")];

    expect(sharedEligibilityFor({
      elements,
      geometry: [point("point")],
      materialization: materializationFor([{
        instanceId: "instance",
        endRuntimeIndex: 1,
        descendantIds: ["point"]
      }]),
      showCanvasPoints: false
    })).toEqual(new Set());
  });

  it("does not qualify a text-only instance when the text has no anchor", () => {
    const elements = [element("instance", "moduleInstance"), element("text", "text")];

    expect(sharedEligibilityFor({
      elements,
      geometry: [textWithoutAnchor("text")],
      materialization: materializationFor([{
        instanceId: "instance",
        endRuntimeIndex: 1,
        descendantIds: ["text"]
      }])
    })).toEqual(new Set());
  });
});

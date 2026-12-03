import { describe, expect, it } from "vitest";
import { sampleElements } from "../test/fixtures/sampleData";
import type { CadElement, CadElementType } from "../types/geometry";
import { createCadElement } from "@nuinuicad/nui-language";

const createTestId = (type: CadElementType) => `${type}-test-id`;

const createPoint = (id: string, name = id): CadElement => ({
  id,
  name,
  type: "freePoint",
  activity: "visible",
  x: 0,
  y: 0
});

const createLine = (id: string, name: string, parentGroupId?: string): CadElement => ({
  id,
  name,
  type: "line",
  activity: "visible",
  ...(parentGroupId ? { parentGroupId } : {}),
  startPoint: { mode: "coordinate", x: 0, y: 0 },
  endPoint: { mode: "coordinate", x: 10, y: 0 }
});

const observeArrayFilters = (elements: CadElement[]) => {
  let filterPasses = 0;
  let predicateCalls = 0;
  const observed = new Proxy(elements, {
    get(target, property, receiver) {
      if (property !== "filter") {
        return Reflect.get(target, property, receiver);
      }

      return (
        predicate: (value: CadElement, index: number, array: CadElement[]) => unknown,
        thisArg?: unknown
      ) => {
        filterPasses += 1;
        const countedPredicate = (value: CadElement, index: number, array: CadElement[]) => {
          predicateCalls += 1;
          return predicate.call(thisArg, value, index, array);
        };
        return Array.prototype.filter.call(receiver, countedPredicate, thisArg) as CadElement[];
      };
    }
  });

  return {
    elements: observed,
    counts: () => ({ filterPasses, predicateCalls })
  };
};

const snapshot = (elements: CadElement[]) => JSON.parse(JSON.stringify(elements)) as CadElement[];

describe("createCadElement", () => {
  it("creates group-like elements collapsed by default", () => {
    expect(createCadElement("group", sampleElements, { createId: createTestId })).toMatchObject({
      id: "group-test-id",
      type: "group",
    });
    expect(createCadElement("conditionalGroup", sampleElements, { createId: createTestId })).toMatchObject({
      id: "conditionalGroup-test-id",
      type: "conditionalGroup",
    });
    expect(createCadElement("forGroup", sampleElements, { createId: createTestId })).toMatchObject({
      id: "forGroup-test-id",
      type: "forGroup",
    });
  });

  it("creates a free point at the origin by default", () => {
    expect(createCadElement("freePoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "freePoint-test-id",
      name: "点D",
      type: "freePoint",
      activity: "visible",
      x: 0,
      y: 0
    });
  });

  it("creates offset points using the first point as the default base", () => {
    expect(createCadElement("offsetPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "offsetPoint-test-id",
      name: "点Aオフセット",
      type: "offsetPoint",
      activity: "visible",
      fromPoint: { mode: "reference", pointId: "point-a" },
      fromPointId: "point-a",
      dx: 0,
      dy: 0
    });
  });

  it("creates polar offset points using the first point as the default base", () => {
    expect(createCadElement("polarOffsetPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "polarOffsetPoint-test-id",
      name: "点A極座標",
      type: "polarOffsetPoint",
      activity: "visible",
      fromPoint: { mode: "reference", pointId: "point-a" },
      fromPointId: "point-a",
      angleDeg: 0,
      distance: 0
    });
  });

  it("creates text elements without a default anchor", () => {
    expect(createCadElement("text", sampleElements, { createId: createTestId })).toMatchObject({
      id: "text-test-id",
      name: "テキスト1",
      type: "text",
      activity: "visible",
      text: "テキスト",
      anchor: null,
      fontSize: 3
    });
  });

  it("creates division points using the first two points as default endpoints", () => {
    expect(createCadElement("divisionPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "divisionPoint-test-id",
      name: "分点AB",
      type: "divisionPoint",
      activity: "visible",
      numericParameterSteps: { ratio: 0.01 },
      startPoint: { mode: "reference", pointId: "point-a" },
      endPoint: { mode: "reference", pointId: "point-b" },
      placement: { kind: "ratio", value: 0.5 }
    });
  });

  it("creates line division points using the first line endpoint as the default endpoint", () => {
    expect(createCadElement("lineDivisionPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "lineDivisionPoint-test-id",
      name: "AB分点",
      type: "lineDivisionPoint",
      activity: "visible",
      numericParameterSteps: { ratio: 0.01 },
      endpoint: { lineId: "line-ab", endpointKey: "start" },
      placement: { kind: "ratio", value: 0.5 }
    });
  });

  // 05: DivisionPlacement union. The native evaluation payload (evaluationEngine.ts
  // passes `elements` through a JSON boundary) must never carry the legacy flat
  // placementMode/distance/ratio fields, and
  // the union shape must not be larger on the wire than the shape it replaced --
  // matching Task 05's own performance condition (payload size must not increase).
  it("keeps the desktop IPC payload free of legacy fields and no larger than the legacy shape", () => {
    const division = createCadElement("divisionPoint", sampleElements, { createId: createTestId });
    const lineDivision = createCadElement("lineDivisionPoint", sampleElements, { createId: createTestId });

    for (const element of [division, lineDivision]) {
      const parsed = JSON.parse(JSON.stringify(element));
      expect(parsed).toHaveProperty("placement");
      expect(parsed).not.toHaveProperty("placementMode");
      expect(parsed).not.toHaveProperty("distance");
      expect(parsed).not.toHaveProperty("ratio");
    }

    const legacyShapeOf = (element: unknown) => {
      const { placement, ...rest } = element as { placement: { kind: string; value: unknown } };
      return { ...rest, placementMode: placement.kind, distance: 0, ratio: placement.value };
    };

    for (const element of [division, lineDivision]) {
      const newSize = JSON.stringify(element).length;
      const legacySize = JSON.stringify(legacyShapeOf(element)).length;
      expect(newSize).toBeLessThanOrEqual(legacySize);
    }
  });

  it("creates intersection points using the first two lines as defaults", () => {
    expect(createCadElement("intersectionPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "intersectionPoint-test-id",
      name: "交点AB_BC",
      type: "intersectionPoint",
      activity: "visible",
      line1Id: "line-ab",
      line2Id: "line-bc",
      intersectionIndex: 0,
      useExtensions: true
    });
  });

  it("creates line tangent offset points using the first line start as the default base", () => {
    expect(createCadElement("lineTangentOffsetPoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "lineTangentOffsetPoint-test-id",
      name: "AB上オフセット点",
      type: "lineTangentOffsetPoint",
      activity: "visible",
      baseLineId: "line-ab",
      basePoint: { mode: "derived", elementId: "line-ab", pointKey: "start" },
      tangentAngleDeg: 0,
      distance: 0
    });
    expect(createCadElement("lineTangentOffsetPoint", sampleElements, { createId: createTestId })).not.toHaveProperty("curveSide");
  });

  it("creates lines using the first two points as default endpoints", () => {
    expect(createCadElement("line", sampleElements, { createId: createTestId })).toMatchObject({
      id: "line-test-id",
      name: "直線AB_2",
      type: "line",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" },
      endPoint: { mode: "reference", pointId: "point-b" }
    });
  });

  it.each([0, 32, 256])(
    "uses one point-selection scan for an authored line with %i unrelated lines",
    (unrelatedLineCount) => {
      const input = [
        createPoint("point-1", "A"),
        createPoint("point-2", "B"),
        ...Array.from({ length: unrelatedLineCount }, (_, index) => createLine(`unrelated-${index}`, `Other ${index}`))
      ];
      const before = snapshot(input);
      const observed = observeArrayFilters(input);

      const created = createCadElement("line", observed.elements, {
        createId: () => "new-line",
        authoredName: "Fan"
      });

      expect(created).toEqual({
        id: "new-line",
        name: "Fan",
        type: "line",
        activity: "visible",
        startPoint: { mode: "reference", pointId: "point-1" },
        endPoint: { mode: "reference", pointId: "point-2" },
        enabled: true,
        visible: true
      });
      expect(input).toEqual(before);
      expect(observed.elements).toEqual(before);
      expect(observed.counts()).toEqual({
        filterPasses: 1,
        predicateCalls: 2 + unrelatedLineCount
      });
    }
  );

  it("preserves fallback endpoints for authored lines with zero, one, two, or more points", () => {
    const cases = [
      { label: "zero", points: [], first: "", second: "" },
      { label: "one", points: [createPoint("point-1")], first: "point-1", second: "point-1" },
      {
        label: "two",
        points: [createPoint("point-1"), createPoint("point-2")],
        first: "point-1",
        second: "point-2"
      },
      {
        label: "more than two",
        points: [createPoint("point-1"), createPoint("point-2"), createPoint("point-3")],
        first: "point-1",
        second: "point-2"
      }
    ];

    for (const { label, points, first, second } of cases) {
      const before = snapshot(points);
      expect(createCadElement("line", points, { createId: () => `${label}-line`, authoredName: "Fan" })).toEqual({
        id: `${label}-line`,
        name: "Fan",
        type: "line",
        activity: "visible",
        startPoint: { mode: "reference", pointId: first },
        endPoint: { mode: "reference", pointId: second },
        enabled: true,
        visible: true
      });
      expect(points).toEqual(before);
    }
  });

  it("keeps an authored line name even when another line already uses it", () => {
    const elements = [createPoint("point-1", "A"), createPoint("point-2", "B"), createLine("existing", "Fan")];
    const before = snapshot(elements);

    expect(createCadElement("line", elements, { createId: () => "new-line", authoredName: "Fan" })).toEqual({
      id: "new-line",
      name: "Fan",
      type: "line",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-1" },
      endPoint: { mode: "reference", pointId: "point-2" },
      enabled: true,
      visible: true
    });
    expect(elements).toEqual(before);
  });

  it("preserves generated line fallback counts, duplicate suffixes, and namespace behavior", () => {
    expect(createCadElement("line", [], { createId: () => "line-1" })).toEqual({
      id: "line-1",
      name: "直線1",
      type: "line",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "" },
      endPoint: { mode: "reference", pointId: "" },
      enabled: true,
      visible: true
    });

    const duplicate = [createLine("existing", "直線2")];
    expect(createCadElement("line", duplicate, { createId: () => "line-2" }).name).toBe("直線2_2");

    const otherNamespace = [createLine("nested", "直線2", "group-1")];
    expect(createCadElement("line", otherNamespace, { createId: () => "line-3" }).name).toBe("直線2");
    expect(duplicate).toEqual([createLine("existing", "直線2")]);
    expect(otherNamespace).toEqual([createLine("nested", "直線2", "group-1")]);
  });

  it("uses explicit referenceElements for line anchors and elements for generated-name counts", () => {
    const elements = [createLine("existing-1", "Existing A"), createLine("existing-2", "Existing B")];
    const referenceElements = [createPoint("reference-1", "A"), createPoint("reference-2", "B")];
    const elementsBefore = snapshot(elements);
    const referencesBefore = snapshot(referenceElements);

    expect(createCadElement("line", elements, {
      createId: () => "new-line",
      referenceElements
    })).toEqual({
      id: "new-line",
      name: "直線AB",
      type: "line",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "reference-1" },
      endPoint: { mode: "reference", pointId: "reference-2" },
      enabled: true,
      visible: true
    });

    expect(createCadElement("line", elements, {
      createId: () => "fallback-line",
      referenceElements: []
    }).name).toBe("直線3");
    expect(elements).toEqual(elementsBefore);
    expect(referenceElements).toEqual(referencesBefore);
  });

  it("preserves non-line constructors' default references when referenceElements is overridden", () => {
    const references = sampleElements;

    expect(createCadElement("lineDivisionPoint", [], {
      createId: () => "line-division",
      referenceElements: references
    })).toMatchObject({
      id: "line-division",
      name: "AB分点",
      type: "lineDivisionPoint",
      activity: "visible",
      endpoint: { lineId: "line-ab", endpointKey: "start" }
    });
    expect(createCadElement("threePointArcLine", [], {
      createId: () => "three-point-arc",
      referenceElements: references
    })).toMatchObject({
      id: "three-point-arc",
      name: "円弧AC",
      type: "threePointArcLine",
      activity: "visible",
      point1: { mode: "reference", pointId: "point-a" },
      point2: { mode: "reference", pointId: "point-b" },
      point3: { mode: "reference", pointId: "point-c" }
    });
  });

  it("creates angle length lines using the first point as the default start", () => {
    expect(createCadElement("angleLengthLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "angleLengthLine-test-id",
      name: "A方向線",
      type: "angleLengthLine",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" },
      angleDeg: 0,
      length: 100
    });
  });

  it("creates arc lines with the existing radius and angle defaults", () => {
    expect(createCadElement("arcLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "arcLine-test-id",
      name: "A円弧",
      type: "arcLine",
      activity: "visible",
      centerPoint: { mode: "reference", pointId: "point-a" },
      radius: 30,
      startAngleDeg: 0,
      endAngleDeg: 90
    });
  });

  it("creates three-point arc lines using the first three points as default circle points", () => {
    expect(createCadElement("threePointArcLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "threePointArcLine-test-id",
      name: "円弧AC",
      type: "threePointArcLine",
      activity: "visible",
      point1: { mode: "reference", pointId: "point-a" },
      point2: { mode: "reference", pointId: "point-b" },
      point3: { mode: "reference", pointId: "point-c" },
      startAngleDeg: 0,
      endAngleDeg: 90
    });
  });

  it("creates corner radius arc lines using the first two line endpoints as defaults", () => {
    expect(createCadElement("cornerRadiusArcLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "cornerRadiusArcLine-test-id",
      name: "AB_BC角R",
      type: "cornerRadiusArcLine",
      activity: "visible",
      endpoint1: { lineId: "line-ab", endpointKey: "start" },
      endpoint2: { lineId: "line-bc", endpointKey: "start" },
      radius: 10,
      intersectionIndex: 0
    });
  });

  it("creates edge modifications using the first two line endpoints as defaults", () => {
    // edge is a bare mutation-statement type: the DSL grammar has no name
    // slot, so createCadElement must return name === "" here.
    expect(createCadElement("edge", sampleElements, { createId: createTestId })).toMatchObject({
      id: "edge-test-id",
      name: "",
      type: "edge",
      activity: "visible",
      endpoint1: { lineId: "line-ab", endpointKey: "start" },
      endpoint2: { lineId: "line-bc", endpointKey: "start" },
      intersectionIndex: 0
    });
  });

  it("creates extend trim modifications using the first line endpoint and first point as defaults", () => {
    expect(createCadElement("extendTrim", sampleElements, { createId: createTestId })).toMatchObject({
      id: "extendTrim-test-id",
      name: "",
      type: "extendTrim",
      activity: "visible",
      endpoint: { lineId: "line-ab", endpointKey: "start" },
      point: { mode: "reference", pointId: "point-a" }
    });
  });

  it("creates pathReverse modifications using the first line as the default target", () => {
    expect(createCadElement("pathReverse", sampleElements, { createId: createTestId })).toMatchObject({
      id: "pathReverse-test-id",
      name: "",
      type: "pathReverse",
      activity: "visible",
      targetLineId: "line-ab"
    });
  });

  it("creates Bezier curves using the first two points as default endpoints", () => {
    expect(createCadElement("bezierCurve", sampleElements, { createId: createTestId })).toMatchObject({
      id: "bezierCurve-test-id",
      name: "曲線AB",
      type: "bezierCurve",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" },
      startHandleAngleDeg: 0,
      startHandleLength: 30,
      intermediatePoints: [],
      endPoint: { mode: "reference", pointId: "point-b" },
      endHandleAngleDeg: 0,
      endHandleLength: 30
    });
  });

  it("creates split lines using the first line and first point as defaults", () => {
    expect(createCadElement("splitLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "splitLine-test-id",
      name: "AB分割",
      type: "splitLine",
      activity: "visible",
      baseLineId: "line-ab",
      splitPoint: { mode: "reference", pointId: "point-a" }
    });
  });

  it("creates Bezier extreme points using the first line as the default source", () => {
    expect(createCadElement("bezierExtremePoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "bezierExtremePoint-test-id",
      name: "方向極値点1",
      type: "bezierExtremePoint",
      activity: "visible",
      baseLineId: "line-ab",
      segmentIndex: 0,
      directionDeg: 0
    });
  });

  it("creates Bezier bulge points using the first line as the default source", () => {
    expect(createCadElement("bezierBulgePoint", sampleElements, { createId: createTestId })).toMatchObject({
      id: "bezierBulgePoint-test-id",
      name: "最大膨らみ点1",
      type: "bezierBulgePoint",
      activity: "visible",
      baseLineId: "line-ab",
      segmentIndex: 0
    });
  });

  it("creates copy lines using the first two points and first line as defaults", () => {
    expect(createCadElement("copyLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "copyLine-test-id",
      name: "ABコピー",
      type: "copyLine",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" },
      endPoint: { mode: "reference", pointId: "point-b" },
      scale: 1,
      angleDeg: 0,
      mirrorX: false,
      baseLineIds: ["line-ab"]
    });
  });

  it("creates move modifications using the first two points and first line as defaults", () => {
    expect(createCadElement("move", sampleElements, { createId: createTestId })).toMatchObject({
      id: "move-test-id",
      name: "",
      type: "move",
      activity: "visible",
      startPoint: { mode: "reference", pointId: "point-a" },
      endPoint: { mode: "reference", pointId: "point-b" },
      scale: 1,
      angleDeg: 0,
      mirrorX: false,
      baseLineIds: ["line-ab"]
    });
  });

  it("creates symmetric copy lines using the first two points and first line as defaults", () => {
    expect(createCadElement("symmetricCopyLine", sampleElements, { createId: createTestId })).toMatchObject({
      id: "symmetricCopyLine-test-id",
      name: "AB対称コピー",
      type: "symmetricCopyLine",
      activity: "visible",
      axisPoint1: { mode: "reference", pointId: "point-a" },
      axisPoint2: { mode: "reference", pointId: "point-b" },
      baseLineIds: ["line-ab"]
    });
  });

  it("creates symmetric move modifications using the first two points and first line as defaults", () => {
    expect(createCadElement("symmetricMove", sampleElements, { createId: createTestId })).toMatchObject({
      id: "symmetricMove-test-id",
      name: "",
      type: "symmetricMove",
      activity: "visible",
      axisPoint1: { mode: "reference", pointId: "point-a" },
      axisPoint2: { mode: "reference", pointId: "point-b" },
      baseLineIds: ["line-ab"]
    });
  });

  it("keeps names unique when the requested default name already exists", () => {
    const existing = [
      ...sampleElements,
      {
        id: "existing",
        name: "直線AB_2",
        type: "line",
        activity: "visible",
        startPoint: { mode: "reference", pointId: "point-a" },
        endPoint: { mode: "reference", pointId: "point-b" }
      }
    ] satisfies Parameters<typeof createCadElement>[1];

    expect(createCadElement("line", existing, { createId: createTestId }).name).toBe("直線AB_3");
  });

  it("keeps the existing empty-reference fallback when no points exist", () => {
    expect(createCadElement("line", [], { createId: createTestId })).toMatchObject({
      startPoint: { mode: "reference", pointId: "" },
      endPoint: { mode: "reference", pointId: "" }
    });
  });
});

import { describe, expect, it } from "vitest";
import { evaluateElements } from "../geometry/evaluate";
import { sampleElements } from "../test/fixtures/sampleData";
import type { CadElement } from "../types/geometry";
import {
  moveBezierHandleByDeltaInElements,
  movePointElementByDeltaInElements
} from "./elementDragTransforms";

const polarPoint: CadElement = {
  id: "polar-point",
  name: "角度距離点",
  type: "polarOffsetPoint",
  activity: "visible",
  fromPointId: "point-a",
  angleDeg: 0,
  distance: 30
};

const withPolarPoint = () => [...sampleElements, polarPoint];

const divisionPoint = (kind: "distance" | "ratio"): CadElement => ({
  id: "division-point",
  name: "分点",
  type: "divisionPoint",
  activity: "visible",
  startPoint: { mode: "reference", pointId: "point-a" },
  endPoint: { mode: "reference", pointId: "point-b" },
  placement: { kind, value: kind === "distance" ? 30 : 0.5 }
});

const lineDivisionPoint: CadElement = {
  id: "line-division-point",
  name: "線上分点",
  type: "lineDivisionPoint",
  activity: "visible",
  endpoint: { lineId: "line-ab", endpointKey: "start" },
  placement: { kind: "distance", value: 10 }
};

const lineTangentOffsetPoint: CadElement = {
  id: "line-tangent-offset-point",
  name: "線上オフセット点",
  type: "lineTangentOffsetPoint",
  activity: "visible",
  baseLineId: "line-ab",
  basePoint: { mode: "reference", pointId: "point-a" },
  tangentAngleDeg: 90,
  distance: 10
};

const curveWithIntermediate = (): CadElement[] =>
  sampleElements.map((element) =>
    element.id === "curve-ac" && element.type === "bezierCurve"
      ? {
          ...element,
          intermediatePoints: [
            {
              id: "mid-b",
              point: { mode: "reference" as const, pointId: "point-b" },
              handleAngleDeg: 0,
              incomingHandleLength: 10,
              outgoingHandleLength: 20
            }
          ]
        }
      : element
  );

const signedBezierElements = (length: number): CadElement[] => [
  { id: "start", name: "Start", type: "freePoint", activity: "visible", x: 0, y: 0 },
  { id: "mid", name: "Middle", type: "freePoint", activity: "visible", x: 45, y: 35 },
  { id: "end", name: "End", type: "freePoint", activity: "visible", x: 100, y: 0 },
  {
    id: "signed-curve",
    name: "Signed curve",
    type: "bezierCurve",
    activity: "visible",
    startPoint: { mode: "reference", pointId: "start" },
    startHandleAngleDeg: 37,
    startHandleLength: length,
    intermediatePoints: [{
      id: "middle-slot",
      point: { mode: "reference", pointId: "mid" },
      handleAngleDeg: 37,
      incomingHandleLength: length,
      outgoingHandleLength: length
    }],
    endPoint: { mode: "reference", pointId: "end" },
    endHandleAngleDeg: 37,
    endHandleLength: length
  }
];

const signedHandleParameter = (
  curve: Extract<CadElement, { type: "bezierCurve" }>,
  role: "start" | "end" | "intermediateIncoming" | "intermediateOutgoing"
) => {
  if (role === "start") return { angle: curve.startHandleAngleDeg, length: curve.startHandleLength };
  if (role === "end") return { angle: curve.endHandleAngleDeg, length: curve.endHandleLength };
  const intermediate = curve.intermediatePoints[0];
  if (!intermediate) throw new Error("Expected an intermediate Bezier handle");
  return {
    angle: intermediate.handleAngleDeg,
    length: role === "intermediateIncoming"
      ? intermediate.incomingHandleLength
      : intermediate.outgoingHandleLength
  };
};

const signedHandleOffset = (role: "start" | "end" | "intermediateIncoming" | "intermediateOutgoing") =>
  role === "end" || role === "intermediateIncoming" ? 180 : 0;

const elementById = (elements: CadElement[], id: string) => {
  const element = elements.find((item) => item.id === id);
  if (!element) throw new Error(`Missing element: ${id}`);
  return element;
};

describe("elementDragTransforms", () => {
  it("moves free points and keeps numeric expressions stable", () => {
    const elements: CadElement[] = [
      {
        ...(sampleElements[0] as Extract<CadElement, { type: "freePoint" }>),
        x: { kind: "expression", expression: "line-ab.length + 10" }
      },
      ...sampleElements.slice(1)
    ];

    const moved = movePointElementByDeltaInElements(elements, "point-a", { dx: 12, dy: -5 });

    expect(moved?.[0]).toMatchObject({
      x: { kind: "expression", expression: "line-ab.length + 22" },
      y: -55
    });
  });

  it("moves offset points by updating dx and dy", () => {
    const moved = movePointElementByDeltaInElements(sampleElements, "point-b", {
      dx: 12,
      dy: -5
    });

    expect(moved?.[1]).toMatchObject({
      fromPointId: "point-a",
      dx: 112,
      dy: -5
    });
  });

  it("moves polar offset points by updating angle and distance", () => {
    const moved = movePointElementByDeltaInElements(withPolarPoint(), "polar-point", {
      dx: 0,
      dy: -10
    });
    const point = moved?.at(-1);

    expect(point).toMatchObject({ type: "polarOffsetPoint" });
    if (point?.type !== "polarOffsetPoint") throw new Error("Expected a polar offset point");
    expect(point.angleDeg).toBeCloseTo(341.565051177078);
    expect(point.distance).toBeCloseTo(31.622776601683793);
  });

  it("reuses the provided evaluation while dragging polar offset points", () => {
    const baseElements = withPolarPoint();
    const baseEvaluation = evaluateElements(baseElements);
    const changedElements = baseElements.map((element) =>
      element.id === "polar-point" && element.type === "polarOffsetPoint"
        ? { ...element, distance: 40 }
        : element
    );
    const moved = movePointElementByDeltaInElements(changedElements, "polar-point", {
      dx: 0,
      dy: -10,
      baseEvaluation
    });
    const point = moved?.at(-1);

    if (point?.type !== "polarOffsetPoint") throw new Error("Expected a polar offset point");
    expect(point.angleDeg).toBeCloseTo(341.565051177078);
    expect(point.distance).toBeCloseTo(31.622776601683793);
  });

  it("respects polar point angle and distance locks", () => {
    const angleLocked = movePointElementByDeltaInElements(withPolarPoint(), "polar-point", {
      dx: 0,
      dy: -10,
      angleLocked: true
    });
    const distanceLocked = movePointElementByDeltaInElements(withPolarPoint(), "polar-point", {
      dx: 0,
      dy: -10,
      distanceLocked: true
    });
    const bothLocked = movePointElementByDeltaInElements(withPolarPoint(), "polar-point", {
      dx: 0,
      dy: -10,
      angleLocked: true,
      distanceLocked: true
    });

    expect(angleLocked).toBeNull();
    expect(distanceLocked?.at(-1)).toMatchObject({ distance: 30 });
    const distanceLockedPoint = distanceLocked?.at(-1);
    if (distanceLockedPoint?.type !== "polarOffsetPoint") {
      throw new Error("Expected a polar offset point");
    }
    expect(distanceLockedPoint.angleDeg).toBeCloseTo(341.565051177078);
    expect(bothLocked).toBeNull();
  });

  it("moves division points by updating distance in distance mode", () => {
    const moved = movePointElementByDeltaInElements(
      [...sampleElements, divisionPoint("distance")],
      "division-point",
      { dx: 10, dy: 0 }
    );
    const point = moved?.at(-1);

    expect(point).toMatchObject({ type: "divisionPoint" });
    if (point?.type !== "divisionPoint") throw new Error("Expected a division point");
    expect(point.placement.value).toBeCloseTo(40);
  });

  it("moves division points by updating ratio in ratio mode", () => {
    const moved = movePointElementByDeltaInElements(
      [...sampleElements, divisionPoint("ratio")],
      "division-point",
      { dx: 10, dy: 0 }
    );
    const point = moved?.at(-1);

    expect(point).toMatchObject({ type: "divisionPoint" });
    if (point?.type !== "divisionPoint") throw new Error("Expected a division point");
    expect(point.placement.value).toBeCloseTo(0.6);
  });

  // 04: DivisionPlacement characterization。lineDivisionPointにはdivisionPointと違い
  // 専用のdrag handlerが存在しない(elementDragTransforms.tsにcase文自体がない)ため、
  // movePointElementByDeltaInElementsのfallback分岐(`return element`)を通り、外側の
  // didMoveも立たないため呼び出し全体がnullを返す。これは他の非対応type(line等)と
  // 同じ前例パターンであり、現行のno-op挙動として固定する(修正しない)。
  it("does not move lineDivisionPoint elements (no drag handler exists for this type)", () => {
    const moved = movePointElementByDeltaInElements(
      [...sampleElements, lineDivisionPoint],
      "line-division-point",
      { dx: 10, dy: 0 }
    );

    expect(moved).toBeNull();
  });

  it("moves line tangent offset points by updating relative angle and distance", () => {
    const moved = movePointElementByDeltaInElements(
      [...sampleElements, lineTangentOffsetPoint],
      "line-tangent-offset-point",
      { dx: 10, dy: 0 }
    );
    const point = moved?.at(-1);

    expect(point).toMatchObject({ type: "lineTangentOffsetPoint" });
    if (point?.type !== "lineTangentOffsetPoint") {
      throw new Error("Expected a line tangent offset point");
    }
    expect(point.tangentAngleDeg).toBeCloseTo(45);
    expect(point.distance).toBeCloseTo(Math.sqrt(200));
  });

  it("returns null for zero movement, missing ids, and non-point targets", () => {
    expect(movePointElementByDeltaInElements(sampleElements, "point-a", { dx: 0, dy: 0 })).toBeNull();
    expect(movePointElementByDeltaInElements(sampleElements, "missing", { dx: 1, dy: 1 })).toBeNull();
    expect(movePointElementByDeltaInElements(sampleElements, "line-ab", { dx: 1, dy: 1 })).toBeNull();
  });

  it("moves Bezier start and end handles", () => {
    const startMoved = moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
      role: "start",
      dx: 0,
      dy: -45
    });
    const endMoved = moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
      role: "end",
      dx: 35,
      dy: 0
    });
    const startCurve = elementById(startMoved ?? [], "curve-ac");
    const endCurve = elementById(endMoved ?? [], "curve-ac");

    if (startCurve.type !== "bezierCurve" || endCurve.type !== "bezierCurve") {
      throw new Error("Expected Bezier curves");
    }
    expect(startCurve.startHandleAngleDeg).toBeCloseTo(315);
    expect(startCurve.startHandleLength).toBeCloseTo(63.63961030678928);
    expect(endCurve.endHandleAngleDeg).toBeCloseTo(135);
    expect(endCurve.endHandleLength).toBeCloseTo(49.49747468305833);
  });

  it("reuses the provided evaluation while dragging Bezier handles", () => {
    const baseEvaluation = evaluateElements(sampleElements);
    const changedElements = sampleElements.map((element) =>
      element.id === "curve-ac" && element.type === "bezierCurve"
        ? { ...element, startHandleLength: 90 }
        : element
    );
    const moved = moveBezierHandleByDeltaInElements(changedElements, "curve-ac", {
      role: "start",
      dx: 0,
      dy: -45,
      baseEvaluation
    });
    const curve = elementById(moved ?? [], "curve-ac");

    if (curve.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    expect(curve.startHandleAngleDeg).toBeCloseTo(315);
    expect(curve.startHandleLength).toBeCloseTo(63.63961030678928);
  });

  it("uses the pre-mutation Bezier snapshot as the handle drag baseline", () => {
    const elements: CadElement[] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 100, y: 0 },
      { id: "target", name: "Target", type: "freePoint", activity: "visible", x: -20, y: 0 },
      {
        id: "curve",
        name: "Curve",
        type: "bezierCurve",
        activity: "visible",
        startPoint: { mode: "reference", pointId: "a" },
        startHandleAngleDeg: 0,
        startHandleLength: 30,
        intermediatePoints: [],
        endPoint: { mode: "reference", pointId: "b" },
        endHandleAngleDeg: 180,
        endHandleLength: 30
      },
      {
        id: "extend",
        name: "Extend",
        type: "extendTrim",
        activity: "visible",
        endpoint: { lineId: "curve", endpointKey: "start" },
        point: { mode: "reference", pointId: "target" }
      }
    ];
    const baseEvaluation = evaluateElements(elements);
    const moved = moveBezierHandleByDeltaInElements(elements, "curve", {
      role: "start",
      dx: 10,
      dy: 0,
      baseEvaluation
    });
    const movedCurve = elementById(moved ?? [], "curve");

    if (movedCurve.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    expect(movedCurve.startHandleAngleDeg).toBe(0);
    expect(movedCurve.startHandleLength).toBe(40);
  });

  it("respects Bezier angle and distance locks", () => {
    const angleLocked = moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
      role: "start",
      dx: 10,
      dy: -45,
      angleLocked: true
    });
    const distanceLocked = moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
      role: "start",
      dx: 0,
      dy: -45,
      distanceLocked: true
    });
    const bothLocked = moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
      role: "start",
      dx: 0,
      dy: -45,
      angleLocked: true,
      distanceLocked: true
    });
    const angleLockedCurve = elementById(angleLocked ?? [], "curve-ac");
    const distanceLockedCurve = elementById(distanceLocked ?? [], "curve-ac");

    if (angleLockedCurve.type !== "bezierCurve" || distanceLockedCurve.type !== "bezierCurve") {
      throw new Error("Expected Bezier curves");
    }
    expect(angleLockedCurve.startHandleAngleDeg).toBe(0);
    expect(angleLockedCurve.startHandleLength).toBeCloseTo(55);
    expect(distanceLockedCurve.startHandleAngleDeg).toBeCloseTo(315);
    expect(distanceLockedCurve.startHandleLength).toBe(45);
    expect(bothLocked).toBeNull();
  });

  it.each([
    { role: "start", initialLength: 12, targetLength: -8 },
    { role: "start", initialLength: -12, targetLength: 8 },
    { role: "start", initialLength: 0, targetLength: -6 },
    { role: "end", initialLength: 12, targetLength: -8 },
    { role: "end", initialLength: -12, targetLength: 8 },
    { role: "end", initialLength: 0, targetLength: -6 },
    { role: "intermediateIncoming", initialLength: 12, targetLength: -8 },
    { role: "intermediateIncoming", initialLength: -12, targetLength: 8 },
    { role: "intermediateIncoming", initialLength: 0, targetLength: -6 },
    { role: "intermediateOutgoing", initialLength: 12, targetLength: -8 },
    { role: "intermediateOutgoing", initialLength: -12, targetLength: 8 },
    { role: "intermediateOutgoing", initialLength: 0, targetLength: -6 }
  ] as const)("uses the authored angle axis for $role from length $initialLength", ({ role, initialLength, targetLength }) => {
    const elements = signedBezierElements(initialLength);
    const baseEvaluation = evaluateElements(elements);
    const axisAngleDeg = 37 + signedHandleOffset(role);
    const axisAngleRad = (axisAngleDeg * Math.PI) / 180;
    const projectedDelta = targetLength - initialLength;
    const moved = moveBezierHandleByDeltaInElements(elements, "signed-curve", {
      role,
      intermediatePointId: role.startsWith("intermediate") ? "middle-slot" : undefined,
      dx: projectedDelta * Math.cos(axisAngleRad),
      dy: projectedDelta * Math.sin(axisAngleRad),
      angleLocked: true,
      baseEvaluation
    });
    const curve = elementById(moved ?? [], "signed-curve");

    if (curve.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    const parameter = signedHandleParameter(curve, role);
    expect(parameter.angle).toBe(37);
    expect(parameter.length).toBeCloseTo(targetLength);
    expect(curve.startHandleLength).toBeCloseTo(role === "start" ? targetLength : initialLength);
    expect(curve.endHandleLength).toBeCloseTo(role === "end" ? targetLength : initialLength);
    expect(curve.intermediatePoints[0]?.incomingHandleLength).toBeCloseTo(
      role === "intermediateIncoming" ? targetLength : initialLength
    );
    expect(curve.intermediatePoints[0]?.outgoingHandleLength).toBeCloseTo(
      role === "intermediateOutgoing" ? targetLength : initialLength
    );
  });

  it("recomputes signed intermediate length from the original drag base across repeated zero crossings", () => {
    const elements = signedBezierElements(9);
    const baseEvaluation = evaluateElements(elements);
    const axisAngleRad = (37 * Math.PI) / 180;
    const projectedDeltas = [-18, 20, -18, 20];
    const expectedLengths = [-9, 29, -9, 29];

    projectedDeltas.forEach((projectedDelta, index) => {
      const moved = moveBezierHandleByDeltaInElements(elements, "signed-curve", {
        role: "intermediateOutgoing",
        intermediatePointId: "middle-slot",
        dx: projectedDelta * Math.cos(axisAngleRad),
        dy: projectedDelta * Math.sin(axisAngleRad),
        angleLocked: true,
        baseEvaluation
      });
      const curve = elementById(moved ?? [], "signed-curve");

      if (curve.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
      expect(curve.intermediatePoints[0]?.handleAngleDeg).toBe(37);
      expect(curve.intermediatePoints[0]?.outgoingHandleLength).toBeCloseTo(expectedLengths[index]!);
      expect(curve.intermediatePoints[0]?.incomingHandleLength).toBe(9);
    });
  });

  it("locks an evaluated expression-backed angle without rewriting the authored expression", () => {
    const authoredAngle = { kind: "expression" as const, expression: "31 + 26" };
    const elements = signedBezierElements(-15).map((element) =>
      element.id === "signed-curve" && element.type === "bezierCurve"
        ? {
            ...element,
            intermediatePoints: [{
              ...element.intermediatePoints[0]!,
              handleAngleDeg: authoredAngle,
              incomingHandleLength: { kind: "expression" as const, expression: "5 - 20" }
            }]
          }
        : element
    );
    const baseEvaluation = evaluateElements(elements);
    const axisAngleRad = ((57 + 180) * Math.PI) / 180;
    const moved = moveBezierHandleByDeltaInElements(elements, "signed-curve", {
      role: "intermediateIncoming",
      intermediatePointId: "middle-slot",
      dx: 20 * Math.cos(axisAngleRad),
      dy: 20 * Math.sin(axisAngleRad),
      angleLocked: true,
      baseEvaluation
    });
    const curve = elementById(moved ?? [], "signed-curve");

    if (curve.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    expect(curve.intermediatePoints[0]?.handleAngleDeg).toEqual(authoredAngle);
    expect(curve.intermediatePoints[0]?.incomingHandleLength).toBeCloseTo(5);
    expect(curve.intermediatePoints[0]?.outgoingHandleLength).toBe(-15);
  });

  it("moves Bezier intermediate incoming and outgoing handles", () => {
    const incomingMoved = moveBezierHandleByDeltaInElements(curveWithIntermediate(), "curve-ac", {
      role: "intermediateIncoming",
      intermediatePointId: "mid-b",
      dx: 0,
      dy: -10
    });
    const outgoingMoved = moveBezierHandleByDeltaInElements(curveWithIntermediate(), "curve-ac", {
      role: "intermediateOutgoing",
      intermediatePointId: "mid-b",
      dx: 0,
      dy: -10
    });
    const incomingCurve = elementById(incomingMoved ?? [], "curve-ac");
    const outgoingCurve = elementById(outgoingMoved ?? [], "curve-ac");

    if (incomingCurve.type !== "bezierCurve" || outgoingCurve.type !== "bezierCurve") {
      throw new Error("Expected Bezier curves");
    }
    expect(incomingCurve.intermediatePoints[0].handleAngleDeg).toBeCloseTo(45);
    expect(incomingCurve.intermediatePoints[0].incomingHandleLength).toBeCloseTo(
      14.142135623730951
    );
    expect(incomingCurve.intermediatePoints[0].outgoingHandleLength).toBe(20);
    expect(outgoingCurve.intermediatePoints[0].handleAngleDeg).toBeCloseTo(333.434948822922);
    expect(outgoingCurve.intermediatePoints[0].incomingHandleLength).toBe(10);
    expect(outgoingCurve.intermediatePoints[0].outgoingHandleLength).toBeCloseTo(
      22.360679774997898
    );
  });

  it("returns null for missing Bezier targets and invalid handle targets", () => {
    expect(
      moveBezierHandleByDeltaInElements(sampleElements, "missing", {
        role: "start",
        dx: 1,
        dy: 1
      })
    ).toBeNull();
    expect(
      moveBezierHandleByDeltaInElements(sampleElements, "point-a", {
        role: "start",
        dx: 1,
        dy: 1
      })
    ).toBeNull();
    expect(
      moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
        role: "intermediateIncoming",
        intermediatePointId: "missing",
        dx: 1,
        dy: 1
      })
    ).toBeNull();
    const evaluationWithoutSnapshot = {
      ...evaluateElements(sampleElements),
      preMutationGeometry: undefined
    };
    expect(
      moveBezierHandleByDeltaInElements(sampleElements, "curve-ac", {
        role: "start",
        dx: 1,
        dy: 1,
        baseEvaluation: evaluationWithoutSnapshot
      })
    ).toBeNull();
  });
});

it("#2949 uses the exact selected source stage during a polar drag",()=>{
  const elements:CadElement[]=[
    {id:"Base",name:"Base",type:"freePoint",activity:"visible",x:0,y:0},
    {id:"Target",name:"Target",type:"polarOffsetPoint",activity:"visible",
      fromPoint:{mode:"reference",pointId:"Base",stagePath:["base"]},angleDeg:0,distance:3}
  ];
  const evaluation=evaluateElements(elements);
  const base=evaluation.computedGeometry.get("Base");
  expect(base?.kind).toBe("point");
  if(base?.kind!=="point")throw Error("missing base");
  const final=new Map(evaluation.computedGeometry);
  final.set("Base",{...base,x:10});
  const frame={...evaluation,computedGeometry:final,preMutationGeometry:new Map([["Base",base]])};
  const moved=movePointElementByDeltaInElements(elements,"Target",{dx:1,dy:0,baseEvaluation:frame});
  expect(moved?.find(row=>row.id==="Target")).toMatchObject({type:"polarOffsetPoint",distance:4,angleDeg:0});
  const forged={...frame,preMutationGeometry:new Map([["Base",{...base,elementId:"Other"}]])};
  const rejected=movePointElementByDeltaInElements(elements,"Target",{dx:1,dy:0,baseEvaluation:forged});
  expect(rejected).toBeNull();
});

import { immutablePointInputForAnchor, runtimeGeometryValuePointAtOccurrence } from "../geometry/runtimeGeometryValuePublication";
import { runtimeDrawableAtStage } from "../geometry/runtimeDrawablePublication";
import { evaluateElements } from "../geometry/evaluate";
import {
  isLineLikeGeometry,
  tangentAtPointOnLineLikeGeometry
} from "../geometry/linePaths";
import { addToNumericValue } from "../geometry/numericExpressions";
import { setNumericParameterOrLocalVariable, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ComputedBezierCurve,
  ElementId,
  EvaluationResult,
  PointAnchor
} from "../types/geometry";
import {
  anchorReferenceElementId,
  pointAnchorForElement,
  resolveDerivedPoint
} from "./pointAnchors";

export type BezierHandleRole =
  | "start"
  | "end"
  | "intermediateIncoming"
  | "intermediateOutgoing";

type DragDeltaOptions = {
  dx?: number;
  dy?: number;
  angleLocked?: boolean;
  distanceLocked?: boolean;
  baseEvaluation?: EvaluationResult;
  dragCompiledDocument?: CompiledDslDocument;
};

type BezierHandleDragDeltaOptions = DragDeltaOptions & {
  role: BezierHandleRole;
  intermediatePointId?: string;
};

const isComputedPoint = (geometry: unknown): geometry is { kind: "point"; x: number; y: number } =>
  typeof geometry === "object" &&
  geometry !== null &&
  "kind" in geometry &&
  geometry.kind === "point";

const isComputedBezierCurve = (geometry: unknown): geometry is ComputedBezierCurve =>
  typeof geometry === "object" &&
  geometry !== null &&
  "kind" in geometry &&
  geometry.kind === "bezierCurve";

const radiansToDegrees = (radians: number) => (radians * 180) / Math.PI;

const degreesToRadians = (degrees: number) => (degrees * Math.PI) / 180;

const normalizeDegrees = (degrees: number) => ((degrees % 360) + 360) % 360;

type DragEvaluationContext = {
  evaluation: EvaluationResult;
  elementsById: Map<ElementId, CadElement>;
  compiled?: CompiledDslDocument;
};

const dragEvaluationContext = (
  sourceElements: CadElement[],
  baseEvaluation?: EvaluationResult,
  compiled?: CompiledDslDocument
): DragEvaluationContext => ({
  evaluation: baseEvaluation ?? evaluateElements(sourceElements),
  elementsById: new Map(sourceElements.map((item) => [item.id, item])), compiled
});

/** Compiler-selected input stage, not a lookup by mutable drawable name/id alone.
 * Legacy model-only callers without a compiler snapshot retain their authored anchor. */
const dragInputDrawable=(context:DragEvaluationContext,element:CadElement,key:string,id:string|null,stagePath?:readonly string[],pointKey?:string)=>{
  if(!id)return null;
  const compiled=context.compiled;
  const target=compiled?.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(element.id)?.get(key) ??
    compiled?.geometryInputTargetsByElementId?.get(element.id)?.get(key);
  if(target){
    if(!("kind" in target)||target.kind!=="drawable"||target.elementId!==id||target.pointKey!==pointKey)return null;
    return runtimeDrawableAtStage(context.evaluation,target.elementId,target.stagePath);
  }
  return runtimeDrawableAtStage(context.evaluation,id,stagePath);
};

const computedPointForAnchor=(anchor:PointAnchor,context:DragEvaluationContext,element:CadElement,key:string)=>{
  const runtimeTarget = context.compiled?.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(element.id)?.get(key);
  const target = runtimeTarget ?? context.compiled?.geometryInputTargetsByElementId?.get(element.id)?.get(key);
  const materialized = Boolean(runtimeTarget &&
    context.compiled?.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.kind === "moduleBody");
  const immutable = immutablePointInputForAnchor(anchor, target, materialized);
  if (immutable) {
    const point = runtimeGeometryValuePointAtOccurrence(context.evaluation, immutable.occurrence, immutable.pointKey);
    return point ? { kind: "point" as const, x: point.x, y: point.y } : null;
  }
  if (anchor.mode === "geometryValue" || (target && "kind" in target && target.kind === "geometryValue")) return null;
  const geometry=dragInputDrawable(context,element,key,anchorReferenceElementId(anchor), "stagePath" in anchor?anchor.stagePath:undefined,anchor.mode==="derived"?anchor.pointKey:undefined);
  if(anchor.mode==="derived")return resolveDerivedPoint(geometry??undefined,anchor.pointKey,context.elementsById);
  return geometry;
};

export const divisionDragAnchors=(element:Extract<CadElement,{type:"divisionPoint"}>,elements:CadElement[],evaluation:EvaluationResult,compiled?:CompiledDslDocument)=>{
  const context=dragEvaluationContext(elements,evaluation,compiled);
  const start=computedPointForAnchor(element.startPoint,context,element,"startPoint");
  const end=computedPointForAnchor(element.endPoint,context,element,"endPoint");
  return isComputedPoint(start)&&isComputedPoint(end)?{start,end}:null;
};

const polarOffsetDragTarget = (element: Extract<CadElement, { type: "polarOffsetPoint" }>, context: DragEvaluationContext) => {
  const point = runtimeDrawableAtStage(context.evaluation,element.id);
  const fromAnchor = pointAnchorForElement(element);
  const fromPoint=fromAnchor?computedPointForAnchor(fromAnchor,context,element,"fromPoint"):null;
  return isComputedPoint(point) && isComputedPoint(fromPoint) ? { point, fromPoint } : null;
};

const movePolarOffsetPointByDelta = ({
  element,
  context,
  dx,
  dy,
  angleLocked,
  distanceLocked
}: {
  element: Extract<CadElement, { type: "polarOffsetPoint" }>;
  context: DragEvaluationContext;
  dx: number;
  dy: number;
  angleLocked?: boolean;
  distanceLocked?: boolean;
}) => {
  if (angleLocked && distanceLocked) return element;

  const prerequisite = polarOffsetDragTarget(element, context);
  if (!prerequisite) return element;
  const { point, fromPoint } = prerequisite;

  const currentVector = {
    x: point.x - fromPoint.x,
    y: point.y - fromPoint.y
  };
  const currentDistance = Math.hypot(currentVector.x, currentVector.y);
  const currentAngleDeg =
    currentDistance === 0
      ? 0
      : normalizeDegrees(radiansToDegrees(Math.atan2(currentVector.y, currentVector.x)));

  const target = {
    x: point.x + dx,
    y: point.y + dy
  };
  const vector = {
    x: target.x - fromPoint.x,
    y: target.y - fromPoint.y
  };

  if (angleLocked) {
    const angleRad = degreesToRadians(currentAngleDeg);
    const unit = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const projectedDistance = Math.max(0, vector.x * unit.x + vector.y * unit.y);
    if (projectedDistance === currentDistance) return element;
    return { ...element, distance: projectedDistance };
  }

  if (distanceLocked) {
    if (Math.hypot(vector.x, vector.y) === 0) return element;
    const angleDeg = normalizeDegrees(radiansToDegrees(Math.atan2(vector.y, vector.x)));
    if (angleDeg === currentAngleDeg) return element;
    return { ...element, angleDeg };
  }

  const distance = Math.hypot(vector.x, vector.y);
  const angleDeg =
    distance === 0
      ? currentAngleDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(vector.y, vector.x)));
  if (distance === currentDistance && angleDeg === currentAngleDeg) return element;
  return {
    ...element,
    distance,
    angleDeg
  };
};

const divisionPointDragTarget = ({
  element,
  context
}: {
  element: Extract<CadElement, { type: "divisionPoint" }>;
  context: DragEvaluationContext;
}) => {
  const point = runtimeDrawableAtStage(context.evaluation,element.id);
  const start=computedPointForAnchor(element.startPoint,context,element,"startPoint");
  const end=computedPointForAnchor(element.endPoint,context,element,"endPoint");
  if (!isComputedPoint(point) || !isComputedPoint(start) || !isComputedPoint(end)) return null;
  const baseVector = { x: end.x - start.x, y: end.y - start.y };
  const baseLength = Math.hypot(baseVector.x, baseVector.y);
  return baseLength === 0 ? null : { point, start, baseVector, baseLength };
};

const moveDivisionPointByDelta = ({
  element,
  context,
  dx,
  dy
}: {
  element: Extract<CadElement, { type: "divisionPoint" }>;
  context: DragEvaluationContext;
  dx: number;
  dy: number;
}) => {
  const target = divisionPointDragTarget({ element, context });
  if (!target) return element;

  const { baseVector, baseLength } = target;

  const movedVector = {
    x: target.point.x + dx - target.start.x,
    y: target.point.y + dy - target.start.y
  };
  const projectedDistance =
    (movedVector.x * baseVector.x + movedVector.y * baseVector.y) / baseLength;

  if (element.placement.kind === "distance") {
    return setNumericParameterOrLocalVariable(element, "distance", projectedDistance);
  }

  return setNumericParameterOrLocalVariable(element, "ratio", projectedDistance / baseLength);
};

const tangentOffsetDragTarget = (element: Extract<CadElement, { type: "lineTangentOffsetPoint" }>, context: DragEvaluationContext) => {
  const { evaluation } = context;
  const point = runtimeDrawableAtStage(evaluation,element.id);
  const baseLine = dragInputDrawable(context,element,"baseLineId",element.baseLineId);
  const basePoint = computedPointForAnchor(element.basePoint, context, element, "basePoint");
  if (!isComputedPoint(point) || !isComputedPoint(basePoint) || !baseLine || !isLineLikeGeometry(baseLine)) {
    return null;
  }

  const tangent = tangentAtPointOnLineLikeGeometry(baseLine, basePoint);
  return tangent ? { point, basePoint, tangent } : null;

};

const moveLineTangentOffsetPointByDelta = ({
  element,
  context,
  dx,
  dy,
  angleLocked,
  distanceLocked
}: {
  element: Extract<CadElement, { type: "lineTangentOffsetPoint" }>;
  context: DragEvaluationContext;
  dx: number;
  dy: number;
  angleLocked?: boolean;
  distanceLocked?: boolean;
}) => {
  if (angleLocked && distanceLocked) return element;

  const prerequisite = tangentOffsetDragTarget(element, context);
  if (!prerequisite) return element;
  const { point, basePoint, tangent } = prerequisite;

  const currentVector = {
    x: point.x - basePoint.x,
    y: point.y - basePoint.y
  };
  const currentDistance = Math.hypot(currentVector.x, currentVector.y);
  const currentAbsoluteAngleDeg =
    currentDistance === 0
      ? tangent.angleDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(currentVector.y, currentVector.x)));
  const currentRelativeAngleDeg = normalizeDegrees(currentAbsoluteAngleDeg - tangent.angleDeg);
  const target = {
    x: point.x + dx,
    y: point.y + dy
  };
  const vector = {
    x: target.x - basePoint.x,
    y: target.y - basePoint.y
  };

  if (angleLocked) {
    const currentAbsoluteAngleRad = degreesToRadians(currentAbsoluteAngleDeg);
    const currentUnit = {
      x: Math.cos(currentAbsoluteAngleRad),
      y: Math.sin(currentAbsoluteAngleRad)
    };
    const projectedDistance = Math.max(0, vector.x * currentUnit.x + vector.y * currentUnit.y);
    if (projectedDistance === currentDistance) return element;
    return setNumericParameterOrLocalVariable(element, "distance", projectedDistance);
  }

  if (distanceLocked) {
    if (Math.hypot(vector.x, vector.y) === 0) return element;
    const absoluteAngleDeg = normalizeDegrees(radiansToDegrees(Math.atan2(vector.y, vector.x)));
    const relativeAngleDeg = normalizeDegrees(absoluteAngleDeg - tangent.angleDeg);
    if (relativeAngleDeg === currentRelativeAngleDeg) return element;
    return setNumericParameterOrLocalVariable(element, "tangentAngleDeg", relativeAngleDeg);
  }

  const distance = Math.hypot(vector.x, vector.y);
  const absoluteAngleDeg =
    distance === 0
      ? currentAbsoluteAngleDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(vector.y, vector.x)));
  const relativeAngleDeg = normalizeDegrees(absoluteAngleDeg - tangent.angleDeg);
  if (distance === currentDistance && relativeAngleDeg === currentRelativeAngleDeg) return element;
  const nextElement = setNumericParameterOrLocalVariable(element, "distance", distance);
  return setNumericParameterOrLocalVariable(nextElement, "tangentAngleDeg", relativeAngleDeg);
};

export const movePointElementByDeltaInElements = (
  elements: CadElement[],
  elementId: ElementId,
  { dx = 0, dy = 0, angleLocked, distanceLocked, baseEvaluation, dragCompiledDocument }: DragDeltaOptions
) => {
  if (dx === 0 && dy === 0) return null;

  let didMove = false;
  let context: DragEvaluationContext | null = null;
  const getContext = () => {
    context ??= dragEvaluationContext(elements, baseEvaluation, dragCompiledDocument);
    return context;
  };
  const nextElements = elements.map((element) => {
    if (element.id !== elementId) return element;

    if (element.type === "freePoint") {
      didMove = true;
      return {
        ...element,
        x: addToNumericValue(element.x, dx),
        y: addToNumericValue(element.y, dy)
      };
    }

    if (element.type === "offsetPoint") {
      didMove = true;
      return {
        ...element,
        dx: addToNumericValue(element.dx, dx),
        dy: addToNumericValue(element.dy, dy)
      };
    }

    if (element.type === "polarOffsetPoint") {
      const nextElement = movePolarOffsetPointByDelta({
        element,
        context: getContext(),
        dx,
        dy,
        angleLocked,
        distanceLocked
      });
      didMove = didMove || nextElement !== element;
      return nextElement;
    }

    if (element.type === "divisionPoint") {
      const nextElement = moveDivisionPointByDelta({
        element,
        context: getContext(),
        dx,
        dy
      });
      didMove = didMove || nextElement !== element;
      return nextElement;
    }

    if (element.type === "lineTangentOffsetPoint") {
      const nextElement = moveLineTangentOffsetPointByDelta({
        element,
        context: getContext(),
        dx,
        dy,
        angleLocked,
        distanceLocked
      });
      didMove = didMove || nextElement !== element;
      return nextElement;
    }

    return element;
  });

  return didMove ? nextElements : null;
};

type BezierHandleTarget = {
  anchor: { x: number; y: number };
  control: { x: number; y: number };
  angleKey: string;
  lengthKey: string;
  storedAngleDeg: number;
  signedLength: number;
  storedAngleOffsetDeg: number;
};

type EvaluatedIntermediateBezierHandle = {
  slotId: string;
  handleAngleDeg: number;
  incomingHandleLength: number;
  outgoingHandleLength: number;
};

type ComputedBezierCurveWithIntermediateHandles = ComputedBezierCurve & {
  intermediateHandleParameters?: EvaluatedIntermediateBezierHandle[];
};

const bezierHandleTarget = ({
  element,
  context,
  role,
  intermediatePointId
}: {
  element: Extract<CadElement, { type: "bezierCurve" }>;
  context: DragEvaluationContext;
  role: BezierHandleRole;
  intermediatePointId?: string;
}): BezierHandleTarget | null => {
  const curve = runtimeDrawableAtStage(context.evaluation,element.id,["base"]);
  if (curve?.kind !== "bezierCurve") return null;
  if (!isComputedBezierCurve(curve) || curve.segments.length === 0) return null;

  if (role === "start") {
    const segment = curve.segments[0];
    return {
      anchor: segment.start,
      control: segment.control1,
      angleKey: "startHandleAngleDeg",
      lengthKey: "startHandleLength",
      storedAngleDeg: curve.startHandleAngleDeg,
      signedLength: curve.startHandleLength,
      storedAngleOffsetDeg: 0
    };
  }

  if (role === "end") {
    const segment = curve.segments.at(-1);
    if (!segment) return null;
    return {
      anchor: segment.end,
      control: segment.control2,
      angleKey: "endHandleAngleDeg",
      lengthKey: "endHandleLength",
      storedAngleDeg: curve.endHandleAngleDeg,
      signedLength: curve.endHandleLength,
      storedAngleOffsetDeg: 180
    };
  }

  const intermediateIndex = element.intermediatePoints.findIndex(
    (point) => point.id === intermediatePointId
  );
  if (intermediateIndex < 0) return null;
  const intermediate = element.intermediatePoints[intermediateIndex];
  const evaluatedIntermediate = (
    curve as ComputedBezierCurveWithIntermediateHandles
  ).intermediateHandleParameters?.find(({ slotId }) => slotId === intermediate.id);
  if (!evaluatedIntermediate) return null;

  if (role === "intermediateIncoming") {
    const segment = curve.segments[intermediateIndex];
    if (!segment) return null;
    return {
      anchor: segment.end,
      control: segment.control2,
      angleKey: `intermediate:${intermediate.id}:handleAngleDeg`,
      lengthKey: `intermediate:${intermediate.id}:incomingHandleLength`,
      storedAngleDeg: evaluatedIntermediate.handleAngleDeg,
      signedLength: evaluatedIntermediate.incomingHandleLength,
      storedAngleOffsetDeg: 180
    };
  }

  const segment = curve.segments[intermediateIndex + 1];
  if (!segment) return null;
  return {
    anchor: segment.start,
    control: segment.control1,
    angleKey: `intermediate:${intermediate.id}:handleAngleDeg`,
    lengthKey: `intermediate:${intermediate.id}:outgoingHandleLength`,
    storedAngleDeg: evaluatedIntermediate.handleAngleDeg,
    signedLength: evaluatedIntermediate.outgoingHandleLength,
    storedAngleOffsetDeg: 0
  };
};

export type ElementDragProofTarget =
  | { kind: "point"; elementId: ElementId }
  | { kind: "bezier"; elementId: ElementId; role: BezierHandleRole; intermediatePointId?: string };

/**
 * Use the existing geometry prerequisites on a caller-proven evaluation.
 * Unlike drag preview, this does not evaluate, build a patch, or guess a
 * delta. A single resolver shares its lookup across all displayed targets.
 */
export const elementDragParameterChoicesFor = (elements: CadElement[], evaluation: EvaluationResult, compiled?:CompiledDslDocument) => {
  const context = dragEvaluationContext(elements, evaluation, compiled);
  return (target: ElementDragProofTarget): readonly (readonly string[])[] => {
    const element = context.elementsById.get(target.elementId);
    if (!element) return [];
    if (target.kind === "bezier") {
      if (element.type !== "bezierCurve") return [];
      const handle = bezierHandleTarget({ element, context, role: target.role, intermediatePointId: target.intermediatePointId });
      // Canvas offers Shift (length-only) and unlocked (angle + length),
      // never the model's distance-locked, angle-only path. Length proof is
      // necessary for either gesture and sufficient for a radial Shift drag.
      return handle ? [[handle.lengthKey]] : [];
    }
    if (!isComputedPoint(runtimeDrawableAtStage(evaluation,element.id))) return [];
    // Point gestures are dispatched unlocked. Free/offset preserve the
    // unchanged axis, while polar/tangent write their coupled pair.
    switch (element.type) {
      case "freePoint":
        return [["x"], ["y"]];
      case "offsetPoint":
        return [["dx"], ["dy"]];
      case "polarOffsetPoint": {
        const resolved = polarOffsetDragTarget(element, context);
        return resolved ? [["distance", "angleDeg"]] : [];
      }
      case "divisionPoint":
        return divisionPointDragTarget({ element, context }) ? [[element.placement.kind]] : [];
      case "lineTangentOffsetPoint": {
        const resolved = tangentOffsetDragTarget(element, context);
        return resolved ? [["distance", "tangentAngleDeg"]] : [];
      }
      default:
        return [];
    }
  };
};

const moveBezierHandle = ({
  element,
  context,
  dx,
  dy,
  role,
  intermediatePointId,
  angleLocked,
  distanceLocked
}: {
  element: Extract<CadElement, { type: "bezierCurve" }>;
  context: DragEvaluationContext;
  dx: number;
  dy: number;
  role: BezierHandleRole;
  intermediatePointId?: string;
  angleLocked?: boolean;
  distanceLocked?: boolean;
}) => {
  if (angleLocked && distanceLocked) return element;

  const target = bezierHandleTarget({ element, context, role, intermediatePointId });
  if (!target) return element;

  const currentVector = {
    x: target.control.x - target.anchor.x,
    y: target.control.y - target.anchor.y
  };
  const currentLength = Math.hypot(currentVector.x, currentVector.y);
  const currentControlAngleDeg =
    currentLength === 0
      ? target.storedAngleOffsetDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(currentVector.y, currentVector.x)));
  const currentStoredAngleDeg = normalizeDegrees(
    currentControlAngleDeg - target.storedAngleOffsetDeg
  );

  const movedControl = {
    x: target.control.x + dx,
    y: target.control.y + dy
  };
  const movedVector = {
    x: movedControl.x - target.anchor.x,
    y: movedControl.y - target.anchor.y
  };

  if (angleLocked) {
    const angleRad = degreesToRadians(
      target.storedAngleDeg + target.storedAngleOffsetDeg
    );
    const unit = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const projectedLength = target.signedLength + dx * unit.x + dy * unit.y;
    if (projectedLength === target.signedLength) return element;
    return setNumericParameterOrLocalVariable(element, target.lengthKey, projectedLength);
  }

  const movedLength = Math.hypot(movedVector.x, movedVector.y);
  if (distanceLocked) {
    if (movedLength === 0) return element;
    const controlAngleDeg = normalizeDegrees(radiansToDegrees(Math.atan2(movedVector.y, movedVector.x)));
    const storedAngleDeg = normalizeDegrees(controlAngleDeg - target.storedAngleOffsetDeg);
    if (storedAngleDeg === currentStoredAngleDeg) return element;
    return setNumericParameterOrLocalVariable(element, target.angleKey, storedAngleDeg);
  }

  const controlAngleDeg =
    movedLength === 0
      ? currentControlAngleDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(movedVector.y, movedVector.x)));
  const storedAngleDeg = normalizeDegrees(controlAngleDeg - target.storedAngleOffsetDeg);
  if (movedLength === currentLength && storedAngleDeg === currentStoredAngleDeg) return element;
  return setNumericParameterOrLocalVariable(
    setNumericParameterOrLocalVariable(element, target.angleKey, storedAngleDeg),
    target.lengthKey,
    movedLength
  );
};

export const moveBezierHandleByDeltaInElements = (
  elements: CadElement[],
  elementId: ElementId,
  {
    dx = 0,
    dy = 0,
    role,
    intermediatePointId,
    angleLocked,
    distanceLocked,
    baseEvaluation
  }: BezierHandleDragDeltaOptions
) => {
  if (dx === 0 && dy === 0) return null;

  let didMove = false;
  const context = dragEvaluationContext(elements, baseEvaluation);
  const nextElements = elements.map((element) => {
    if (element.id !== elementId || element.type !== "bezierCurve") return element;
    const nextElement = moveBezierHandle({
      element,
      context,
      dx,
      dy,
      role,
      intermediatePointId,
      angleLocked,
      distanceLocked
    });
    didMove = nextElement !== element;
    return nextElement;
  });

  return didMove ? nextElements : null;
};

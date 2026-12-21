import type { CadElement, ElementId, NumericValue, PointAnchor } from "../types/geometry";
import {
  extractNumericExpressionReferences as extractLegacyNumericReferences,
  extractTextReferences
} from "../geometry/numericExpressions";
import type { TextTemplateAst } from "../scalars/textTemplate";
import { anchorReferenceElementId, pointAnchorForElement } from "./pointAnchors";

export type DependencyReference = {
  id: ElementId;
  element: CadElement | null;
  ancestorCount: number;
};

export type DependencyChildReference = {
  element: CadElement;
  descendantCount: number;
};

export type DependencySummary = {
  parents: DependencyReference[];
  children: DependencyChildReference[];
  ancestorCount: number;
  descendantCount: number;
};

export type DependencyIndex = {
  elementsById: Map<ElementId, CadElement>;
  parentIdsByElementId: Map<ElementId, ElementId[]>;
  childIdsByElementId: Map<ElementId, ElementId[]>;
  ancestorIdsForElement: (elementId: ElementId) => Set<ElementId>;
  descendantIdsForElement: (elementId: ElementId) => Set<ElementId>;
};

/**
 * Compiled nui 1 text templates retain the distinction between literal,
 * typed, && numeric holes that the cooked `TextElement.text` value loses.
 * Callers with a compiled document should provide this map so only compiled
 * holes participate in geometry dependency collection.
 */
export type DependencyCollectionOptions = {
  textTemplatesByElementId?: ReadonlyMap<ElementId, TextTemplateAst>;
  /** Exact numeric values whose dependencies are already compiler-owned. */
  skipNumericValues?: ReadonlySet<NumericValue>;
};

const pointAnchorParentIdsWith = (
  anchor: PointAnchor,
  extractNumericExpressionReferences: typeof extractLegacyNumericReferences
) =>
  anchor.mode === "coordinate"
    ? [
        ...extractNumericExpressionReferences(anchor.x),
        ...extractNumericExpressionReferences(anchor.y)
      ].map((reference) => reference.elementId)
    : [anchorReferenceElementId(anchor)].filter((id): id is ElementId => Boolean(id));

const textGeometryParentReferences = (
  element: Extract<CadElement, { type: "text" }>,
  textTemplatesByElementId: DependencyCollectionOptions["textTemplatesByElementId"]
) => {
  const template = textTemplatesByElementId?.get(element.id);
  if (!template) return extractTextReferences(element.text);
  return template.segments.flatMap((segment) =>
    segment.kind === "hole" && segment.holeKind === "numeric"
      ? extractLegacyNumericReferences({ kind: "expression", expression: segment.raw })
      : []
  );
};

export const getDirectParentIds = (
  element: CadElement,
  { textTemplatesByElementId, skipNumericValues }: DependencyCollectionOptions = {}
): ElementId[] => {
  const extractNumericExpressionReferences = skipNumericValues?.size
    ? (value: NumericValue) => skipNumericValues.has(value) ? [] : extractLegacyNumericReferences(value)
    : extractLegacyNumericReferences;
  const pointAnchorParentIds = (anchor: PointAnchor) => pointAnchorParentIdsWith(anchor, extractNumericExpressionReferences);
  const numericExpressionParentIds = () => {
    switch (element.type) {
      case "group":
      case "moduleInstance":
      case "materializedPoint":
      case "materializedLine":
      case "materializedPath":
        return [];
      case "conditionalGroup":
        return [
          ...extractNumericExpressionReferences(element.condition)
        ].map((reference) => reference.elementId);
      case "forGroup":
        return [
          ...extractNumericExpressionReferences(element.min),
          ...extractNumericExpressionReferences(element.max),
          ...extractNumericExpressionReferences(element.step)
        ].map((reference) => reference.elementId);
      case "freePoint":
        return [
          ...extractNumericExpressionReferences(element.x),
          ...extractNumericExpressionReferences(element.y)
        ].map((reference) => reference.elementId);
      case "offsetPoint":
        return [
          ...extractNumericExpressionReferences(element.dx),
          ...extractNumericExpressionReferences(element.dy)
        ].map((reference) => reference.elementId);
      case "polarOffsetPoint":
        return [
          ...extractNumericExpressionReferences(element.angleDeg),
          ...extractNumericExpressionReferences(element.distance)
        ].map((reference) => reference.elementId);
      case "divisionPoint":
        return [
          ...pointAnchorParentIds(element.startPoint).map((elementId) => ({ elementId })),
          ...pointAnchorParentIds(element.endPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.placement.value)
        ].map((reference) => reference.elementId);
      case "lineDivisionPoint":
        return [
          { elementId: element.endpoint.lineId },
          ...extractNumericExpressionReferences(element.placement.value)
        ].map((reference) => reference.elementId);
      case "intersectionPoint":
        return [
          { elementId: element.line1Id },
          { elementId: element.line2Id },
          ...extractNumericExpressionReferences(element.intersectionIndex)
        ].map((reference) => reference.elementId);
      case "lineTangentOffsetPoint":
        return [
          { elementId: element.baseLineId },
          ...pointAnchorParentIds(element.basePoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.tangentAngleDeg),
          ...extractNumericExpressionReferences(element.distance)
        ].map((reference) => reference.elementId);
      case "bezierExtremePoint":
        return [
          { elementId: element.baseLineId },
          ...extractNumericExpressionReferences(element.segmentIndex),
          ...extractNumericExpressionReferences(element.directionDeg)
        ].map((reference) => reference.elementId);
      case "bezierBulgePoint":
        return [
          { elementId: element.baseLineId },
          ...extractNumericExpressionReferences(element.segmentIndex)
        ].map((reference) => reference.elementId);
      case "splitLine":
        return [
          { elementId: element.baseLineId },
          ...pointAnchorParentIds(element.splitPoint).map((elementId) => ({ elementId }))
        ].map((reference) => reference.elementId);
      case "line":
        return [
          ...pointAnchorParentIds(element.startPoint).map((elementId) => ({ elementId })),
          ...pointAnchorParentIds(element.endPoint).map((elementId) => ({ elementId }))
        ].map((reference) => reference.elementId);
      case "polyline":
        return element.points.flatMap((point) => pointAnchorParentIds(point));
      case "angleLengthLine":
        return [
          ...pointAnchorParentIds(element.startPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.angleDeg),
          ...extractNumericExpressionReferences(element.length)
        ].map((reference) => reference.elementId);
      case "commonTangentLine":
        return [element.firstLineId, element.secondLineId];
      case "arcLine":
        return [
          ...pointAnchorParentIds(element.centerPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.radius),
          ...extractNumericExpressionReferences(element.startAngleDeg),
          ...extractNumericExpressionReferences(element.endAngleDeg)
        ].map((reference) => reference.elementId);
      case "threePointArcLine":
        return [
          ...pointAnchorParentIds(element.point1).map((elementId) => ({ elementId })),
          ...pointAnchorParentIds(element.point2).map((elementId) => ({ elementId })),
          ...pointAnchorParentIds(element.point3).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.startAngleDeg),
          ...extractNumericExpressionReferences(element.endAngleDeg)
        ].map((reference) => reference.elementId);
      case "cornerRadiusArcLine":
        return [
          { elementId: element.endpoint1.lineId },
          { elementId: element.endpoint2.lineId },
          ...extractNumericExpressionReferences(element.radius),
          ...extractNumericExpressionReferences(element.intersectionIndex)
        ].map((reference) => reference.elementId);
      case "edge":
        return [
          { elementId: element.endpoint1.lineId },
          { elementId: element.endpoint2.lineId },
          ...extractNumericExpressionReferences(element.intersectionIndex)
        ].map((reference) => reference.elementId);
      case "extendTrim":
        return [
          { elementId: element.endpoint.lineId },
          ...pointAnchorParentIds(element.point).map((elementId) => ({ elementId }))
        ].map((reference) => reference.elementId);
      case "pathReverse":
        return [
          { elementId: element.targetLineId }
        ].map((reference) => reference.elementId);
      case "bezierCurve":
        return [
          ...pointAnchorParentIds(element.startPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.startHandleAngleDeg),
          ...extractNumericExpressionReferences(element.startHandleLength),
          ...element.intermediatePoints.flatMap((point) => [
            ...pointAnchorParentIds(point.point).map((elementId) => ({ elementId })),
            ...extractNumericExpressionReferences(point.handleAngleDeg),
            ...extractNumericExpressionReferences(point.incomingHandleLength),
            ...extractNumericExpressionReferences(point.outgoingHandleLength)
          ]),
          ...pointAnchorParentIds(element.endPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.endHandleAngleDeg),
          ...extractNumericExpressionReferences(element.endHandleLength)
        ].map((reference) => reference.elementId);
      case "offsetLine":
        return [
          ...element.baseLineIds.map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.offset)
        ].map((reference) => reference.elementId);
      case "joinedPath":
        return element.pathIds;
      case "copyLine":
      case "move":
        return [
          ...pointAnchorParentIds(element.startPoint).map((elementId) => ({ elementId })),
          ...(element.endPoint === undefined ? [] : pointAnchorParentIds(element.endPoint).map((elementId) => ({ elementId }))),
          ...extractNumericExpressionReferences(element.scale),
          ...extractNumericExpressionReferences(element.angleDeg),
          ...element.baseLineIds.map((elementId) => ({ elementId }))
        ].map((reference) => reference.elementId);
      case "symmetricCopyLine":
      case "symmetricMove":
        return [
          ...pointAnchorParentIds(element.axisPoint1).map((elementId) => ({ elementId })),
          ...pointAnchorParentIds(element.axisPoint2).map((elementId) => ({ elementId })),
          ...element.baseLineIds.map((elementId) => ({ elementId }))
        ].map((reference) => reference.elementId);
      case "image":
        return [
          ...pointAnchorParentIds(element.originPoint).map((elementId) => ({ elementId })),
          ...extractNumericExpressionReferences(element.scale),
          ...extractNumericExpressionReferences(element.angleDeg)
        ].map((reference) => reference.elementId);
      case "text":
        return [
          ...textGeometryParentReferences(element, textTemplatesByElementId),
          ...(element.anchor ? pointAnchorParentIds(element.anchor).map((elementId) => ({ elementId })) : []),
          ...extractNumericExpressionReferences(element.fontSize),
          ...(element.angleDeg === undefined ? [] : extractNumericExpressionReferences(element.angleDeg))
        ].map((reference) => reference.elementId);
    }
  };

  switch (element.type) {
    case "group":
    case "moduleInstance":
      return [];
    case "conditionalGroup":
      return numericExpressionParentIds();
    case "forGroup":
      return numericExpressionParentIds();
    case "freePoint":
    case "materializedPoint":
    case "materializedLine":
    case "materializedPath":
      return numericExpressionParentIds();
    case "offsetPoint":
    case "polarOffsetPoint":
      return [
        ...pointAnchorParentIds(pointAnchorForElement(element) ?? { mode: "reference", pointId: "" }),
        ...numericExpressionParentIds()
      ].filter(Boolean);
    case "divisionPoint":
    case "lineDivisionPoint":
    case "intersectionPoint":
    case "lineTangentOffsetPoint":
    case "bezierExtremePoint":
    case "bezierBulgePoint":
      return numericExpressionParentIds();
    case "line":
    case "polyline":
    case "angleLengthLine":
    case "commonTangentLine":
    case "arcLine":
    case "threePointArcLine":
    case "cornerRadiusArcLine":
    case "edge":
    case "extendTrim":
    case "pathReverse":
      return numericExpressionParentIds();
    case "joinedPath":
      return numericExpressionParentIds();
    case "bezierCurve":
    case "offsetLine":
    case "splitLine":
    case "copyLine":
    case "symmetricCopyLine":
    case "move":
    case "symmetricMove":
    case "image":
    case "text":
      return numericExpressionParentIds();
  }
};

export const createDependencyIndex = (
  elements: CadElement[],
  options: DependencyCollectionOptions = {}
): DependencyIndex => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const parentIdsByElementId = new Map(
    elements.map((element) => [element.id, getDirectParentIds(element, options)])
  );
  const childIdSetsByElementId = new Map<ElementId, Set<ElementId>>();

  for (const element of elements) {
    for (const parentId of parentIdsByElementId.get(element.id) ?? []) {
      if (!elementsById.has(parentId)) continue;
      const childIds = childIdSetsByElementId.get(parentId) ?? new Set<ElementId>();
      childIds.add(element.id);
      childIdSetsByElementId.set(parentId, childIds);
    }
  }

  const childIdsByElementId = new Map(
    elements.map((element) => [
      element.id,
      [...(childIdSetsByElementId.get(element.id) ?? new Set<ElementId>())]
    ])
  );
  const ancestorCache = new Map<ElementId, Set<ElementId>>();
  const descendantCache = new Map<ElementId, Set<ElementId>>();

  const ancestorIdsForElement = (elementId: ElementId, visiting = new Set<ElementId>()) => {
    const cached = ancestorCache.get(elementId);
    if (cached) return new Set(cached);
    if (visiting.has(elementId)) return new Set<ElementId>();

    visiting.add(elementId);
    const ancestors = new Set<ElementId>();
    for (const parentId of parentIdsByElementId.get(elementId) ?? []) {
      if (!elementsById.has(parentId)) continue;
      ancestors.add(parentId);
      for (const ancestorId of ancestorIdsForElement(parentId, visiting)) {
        ancestors.add(ancestorId);
      }
    }
    visiting.delete(elementId);
    ancestorCache.set(elementId, ancestors);
    return new Set(ancestors);
  };

  const descendantIdsForElement = (elementId: ElementId, visiting = new Set<ElementId>()) => {
    const cached = descendantCache.get(elementId);
    if (cached) return new Set(cached);
    if (visiting.has(elementId)) return new Set<ElementId>();

    visiting.add(elementId);
    const descendants = new Set<ElementId>();
    for (const childId of childIdsByElementId.get(elementId) ?? []) {
      descendants.add(childId);
      for (const descendantId of descendantIdsForElement(childId, visiting)) {
        descendants.add(descendantId);
      }
    }
    visiting.delete(elementId);
    descendantCache.set(elementId, descendants);
    return new Set(descendants);
  };

  return {
    elementsById,
    parentIdsByElementId,
    childIdsByElementId,
    ancestorIdsForElement,
    descendantIdsForElement
  };
};

export const getDirectParents = (
  element: CadElement,
  elementsByIdOrIndex: Map<ElementId, CadElement> | DependencyIndex
): DependencyReference[] =>
  (elementsByIdOrIndex instanceof Map
    ? getDirectParentIds(element)
    : elementsByIdOrIndex.parentIdsByElementId.get(element.id) ?? getDirectParentIds(element)
  ).map((id) => {
    const elementsById =
      elementsByIdOrIndex instanceof Map
        ? elementsByIdOrIndex
        : elementsByIdOrIndex.elementsById;
    const parent = elementsById.get(id) ?? null;
    const ancestorCount =
      parent && !(elementsByIdOrIndex instanceof Map)
        ? elementsByIdOrIndex.ancestorIdsForElement(parent.id).size
        : (() => {
            const ancestors = new Set<ElementId>();
            if (parent) collectAncestors(parent, elementsById, ancestors);
            return ancestors.size;
          })();

    return {
      id,
      element: parent,
      ancestorCount
    };
  });

export const getDirectChildren = (
  elementId: ElementId,
  elements: CadElement[],
  index?: DependencyIndex
): CadElement[] => {
  const dependencyIndex = index ?? createDependencyIndex(elements);
  return (dependencyIndex.childIdsByElementId.get(elementId) ?? [])
    .map((id) => dependencyIndex.elementsById.get(id))
    .filter((element): element is CadElement => Boolean(element));
};

const collectAncestors = (
  element: CadElement,
  elementsById: Map<ElementId, CadElement>,
  visited: Set<ElementId>
) => {
  for (const parentId of getDirectParentIds(element)) {
    const parent = elementsById.get(parentId);
    if (!parent || visited.has(parent.id)) continue;
    visited.add(parent.id);
    collectAncestors(parent, elementsById, visited);
  }
};

export const getDependencySummary = (
  element: CadElement,
  elements: CadElement[],
  index?: DependencyIndex
): DependencySummary => {
  const dependencyIndex = index ?? createDependencyIndex(elements);
  const directChildren = getDirectChildren(element.id, elements, dependencyIndex).map((child) => {
    const childDescendants = dependencyIndex.descendantIdsForElement(child.id);

    return {
      element: child,
      descendantCount: childDescendants.size
    };
  });

  const ancestors = dependencyIndex.ancestorIdsForElement(element.id);
  const descendants = dependencyIndex.descendantIdsForElement(element.id);

  return {
    parents: getDirectParents(element, dependencyIndex),
    children: directChildren,
    ancestorCount: ancestors.size,
    descendantCount: descendants.size
  };
};

export const getDependencyJumpTargets = (
  element: CadElement | null,
  elements: CadElement[],
  index?: DependencyIndex
): CadElement[] => {
  if (!element) return [];

  const summary = getDependencySummary(element, elements, index);
  const targets = new Map<ElementId, CadElement>();

  for (const parent of summary.parents) {
    if (parent.element) targets.set(parent.element.id, parent.element);
  }
  for (const child of summary.children) {
    targets.set(child.element.id, child.element);
  }

  return Array.from(targets.values());
};

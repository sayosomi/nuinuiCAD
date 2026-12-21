import type { CadElement, ElementId, GeometryInputTarget, PointAnchor } from "../types/geometry";
import { anchorReferenceElementId, pointAnchorForElement } from "../model/pointAnchors";
import { geometryValueOccurrenceKey, getDirectParentIds } from "@nuinuicad/nui-language";
import type { EvaluateElementsOptions } from "./evaluate";
import { isRustLinearMutationEligible } from "../scalars/linearMutationEvaluator";
import { hasCanonicalForGroupExecutionOwners } from "../scalars/forGroupMutationControl";
import { referencesIn } from "@nuinuicad/nui-language";

/** Value slots can carry raw source names rather than drawable IDs. Bind the
 * ordered typed vector to the current compiled join before passing it to Rust. */
export const compiledJoinPathSlotKey = (rawPathId: string, target: GeometryInputTarget): string | undefined => {
  if (target.kind !== "drawable" && target.kind !== "geometryValue") return undefined;
  return JSON.stringify([rawPathId, target.kind,
    target.kind === "drawable" ? target.elementId : geometryValueOccurrenceKey(target.occurrence),
    target.geometryType, target.pointKey ?? null, target.stagePath ?? null]);
};

export type ProvenMissingSegmentEndpoints = ReadonlyMap<ElementId, "startPoint" | "endPoint">;

const rustSupportedElementTypes = new Set<CadElement["type"]>([
  "group",
  "conditionalGroup",
  "forGroup",
  "moduleInstance",
  "materializedPoint",
  "materializedLine",
  "materializedPath",
  "freePoint",
  "offsetPoint",
  "polarOffsetPoint",
  "divisionPoint",
  "lineDivisionPoint",
  "lineTangentOffsetPoint",
  "intersectionPoint",
  "line",
  "polyline",
  "angleLengthLine",
  "commonTangentLine",
  "arcLine",
  "threePointArcLine",
  "cornerRadiusArcLine",
  "bezierCurve",
  "bezierBulgePoint",
  "bezierExtremePoint",
  "offsetLine",
  "joinedPath",
  "splitLine",
  "edge",
  "extendTrim",
  "copyLine",
  "symmetricCopyLine",
  "move",
  "symmetricMove",
  "pathReverse",
  "image",
  "text"
]);

const rustSupportedLineReferenceTypes = new Set<CadElement["type"]>([
  "materializedLine",
  "materializedPath",
  "line",
  "angleLengthLine",
  "commonTangentLine",
  "arcLine",
  "threePointArcLine",
  "cornerRadiusArcLine",
  "bezierCurve",
  "offsetLine",
  "joinedPath",
  "polyline",
  "splitLine",
  "copyLine",
  "symmetricCopyLine"
]);

const rustSupportedPointReferenceTypes = new Set<CadElement["type"]>([
  "materializedPoint",
  "freePoint",
  "offsetPoint",
  "polarOffsetPoint",
  "divisionPoint",
  "lineDivisionPoint",
  "lineTangentOffsetPoint",
  "intersectionPoint",
  "bezierBulgePoint",
  "bezierExtremePoint"
]);

const rustSupportedDerivedPointSourceTypes = new Set<CadElement["type"]>([
  "materializedLine",
  "materializedPath",
  "line",
  "angleLengthLine",
  "commonTangentLine",
  "arcLine",
  "threePointArcLine",
  "cornerRadiusArcLine",
  "bezierCurve",
  "offsetLine",
  "joinedPath",
  "polyline",
  "splitLine",
  "copyLine",
  "symmetricCopyLine"
]);

const referencesRustSupportedLine = (
  lineId: string,
  elementsById: ReadonlyMap<string, CadElement>
) => {
  const referencedLine = elementsById.get(lineId);
  return referencedLine
    ? rustSupportedLineReferenceTypes.has(referencedLine.type)
    : false;
};

const referencesRustSupportedLineTargetValue = (
  target: GeometryInputTarget,
  elementsById: ReadonlyMap<ElementId, CadElement>
): boolean => {
  if (target.kind === "forGroupOccurrence") return (
    (target.geometryType === "line" || target.geometryType === "path") &&
    referencesRustSupportedLine(target.templateElementId, elementsById));
  if (target.kind === "geometryValue") {
    return target.geometryType === "line" || target.geometryType === "path";
  }
  if (target.kind === "geometryCarry") {
    return target.geometryType === "line" || target.geometryType === "path";
  }
  if (target.kind === "geometryValueMap") {
    return (target.geometryType === "line" || target.geometryType === "path") &&
      (target.source.kind === "rangeNumber" || referencesRustSupportedLineTargetValue(target.source, elementsById));
  }
  if (target.kind === "drawable") {
    return (target.geometryType === "line" || target.geometryType === "path") &&
      referencesRustSupportedLine(target.elementId, elementsById);
  }
  if (target.kind === "collectionIndex") {
    return target.value
      ? referencesRustSupportedLineCollectionNode(target.value, elementsById)
      : target.members.every((member) => referencesRustSupportedLineTargetValue(member, elementsById));
  }
  if (target.kind === "collectionValue") {
    return referencesRustSupportedLineCollectionNode(target.value, elementsById);
  }
  return false;
};

const referencesRustSupportedLineCollectionNode = (
  node: import("../types/geometry").GeometryInputCollectionNode,
  elementsById: ReadonlyMap<ElementId, CadElement>
): boolean => node.kind === "none"
  ? true
  : node.kind === "leaf"
    ? node.targets.every((target) => referencesRustSupportedLineTargetValue(target, elementsById))
    : node.kind === "carryReference"
      ? node.geometryType === "line" || node.geometryType === "path"
    : node.kind === "geometryValueMap"
      ? node.geometryType === "line" || node.geometryType === "path"
    : node.kind === "if"
      ? referencesRustSupportedLineCollectionNode(node.thenBranch, elementsById) && referencesRustSupportedLineCollectionNode(node.elseBranch, elementsById)
      : node.kind === "coalesce"
        ? referencesRustSupportedLineCollectionNode(node.leftBranch, elementsById) && referencesRustSupportedLineCollectionNode(node.rightBranch, elementsById)
        : node.arms.every((arm) => referencesRustSupportedLineCollectionNode(arm.value, elementsById));

const referencesRustSupportedLineTarget = (
  fallbackId: string,
  element: CadElement,
  parameterKey: string,
  options: EvaluateElementsOptions,
  elementsById: ReadonlyMap<ElementId, CadElement>
) => {
  const target = options.geometryInputTargetsByElementId?.get(element.id)?.get(parameterKey);
  const candidates = target && Array.isArray(target) ? target : target ? [target] : [];
  if (candidates.length > 0) return candidates.every((candidate) =>
    referencesRustSupportedLineTargetValue(candidate, elementsById)
  );
  return referencesRustSupportedLine(fallbackId, elementsById);
};

const referencesRustSupportedPointAnchor = (
  anchor: PointAnchor,
  elementsById: ReadonlyMap<string, CadElement>
) => {
  if (anchor.mode === "coordinate" || anchor.mode === "geometryValue") return true;
  const referencedElement = elementsById.get(anchorReferenceElementId(anchor) ?? "");
  if (!referencedElement) return false;
  return anchor.mode === "reference"
    ? rustSupportedPointReferenceTypes.has(referencedElement.type)
    : rustSupportedDerivedPointSourceTypes.has(referencedElement.type);
};

const referencesRustSupportedPointTargetValue = (
  target: GeometryInputTarget,
  elementsById: ReadonlyMap<ElementId, CadElement>
): boolean => {
  if (target.kind === "forGroupOccurrence") return target.geometryType === "point" &&
    referencesRustSupportedPointAnchor(target.pointKey
      ? { mode: "derived", elementId: target.templateElementId, pointKey: target.pointKey }
      : { mode: "reference", pointId: target.templateElementId }, elementsById);
  if (target.kind === "coordinate") return true;
  if (target.kind === "geometryValue") return target.geometryType === "point";
  if (target.kind === "geometryCarry") return target.geometryType === "point";
  if (target.kind === "geometryValueMap") {
    return target.geometryType === "point" &&
      (target.source.kind === "rangeNumber" || referencesRustSupportedPointTargetValue(target.source, elementsById));
  }
  if (target.kind === "drawable") {
    if (target.geometryType !== "point") return false;
    return referencesRustSupportedPointAnchor(
      target.pointKey
        ? { mode: "derived", elementId: target.elementId, pointKey: target.pointKey }
        : { mode: "reference", pointId: target.elementId },
      elementsById
    );
  }
  if (target.kind === "collectionIndex") {
    return target.value
      ? referencesRustSupportedPointCollectionNode(target.value, elementsById)
      : target.members.every((member) => referencesRustSupportedPointTargetValue(member, elementsById));
  }
  if (target.kind === "collectionValue") {
    return referencesRustSupportedPointCollectionNode(target.value, elementsById);
  }
  return false;
};

const referencesRustSupportedPointCollectionNode = (
  node: import("../types/geometry").GeometryInputCollectionNode,
  elementsById: ReadonlyMap<ElementId, CadElement>
): boolean => node.kind === "none"
  ? true
  : node.kind === "leaf"
    ? node.targets.every((target) => referencesRustSupportedPointTargetValue(target, elementsById))
    : node.kind === "carryReference"
      ? node.geometryType === "point"
    : node.kind === "geometryValueMap"
      ? node.geometryType === "point"
    : node.kind === "if"
      ? referencesRustSupportedPointCollectionNode(node.thenBranch, elementsById) && referencesRustSupportedPointCollectionNode(node.elseBranch, elementsById)
      : node.kind === "coalesce"
        ? referencesRustSupportedPointCollectionNode(node.leftBranch, elementsById) && referencesRustSupportedPointCollectionNode(node.rightBranch, elementsById)
        : node.arms.every((arm) => referencesRustSupportedPointCollectionNode(arm.value, elementsById));

const hasRustSupportedDeferredPointTarget = (
  element: CadElement,
  parameterKey: string,
  options: EvaluateElementsOptions,
  elementsById: ReadonlyMap<ElementId, CadElement>
) => {
  const target = options.geometryInputTargetsByElementId?.get(element.id)?.get(parameterKey);
  if (!target) return false;
  const candidates = Array.isArray(target) ? target : [target];
  return candidates.length > 0 && candidates.every((candidate) =>
    (candidate.kind === "collectionIndex" || candidate.kind === "collectionValue" || candidate.kind === "geometryValue" || candidate.kind === "geometryValueMap" || candidate.kind === "geometryCarry" || candidate.kind === "forGroupOccurrence") &&
    referencesRustSupportedPointTargetValue(candidate, elementsById)
  );
};

const pointAnchorInputsForElement = (element: CadElement): { parameterKey: string; anchor: PointAnchor }[] => {
  switch (element.type) {
    case "offsetPoint":
    case "polarOffsetPoint": {
      const fromPoint = pointAnchorForElement(element);
      return fromPoint ? [{ parameterKey: "fromPoint", anchor: fromPoint }] : [];
    }
    case "divisionPoint":
      return [
        { parameterKey: "startPoint", anchor: element.startPoint },
        { parameterKey: "endPoint", anchor: element.endPoint }
      ];
    case "lineTangentOffsetPoint":
      return [{ parameterKey: "basePoint", anchor: element.basePoint }];
    case "angleLengthLine":
      return [{ parameterKey: "startPoint", anchor: element.startPoint }];
    case "line":
      return [
        { parameterKey: "startPoint", anchor: element.startPoint },
        { parameterKey: "endPoint", anchor: element.endPoint }
      ];
    case "polyline":
      return element.points.map((anchor, index) => ({ parameterKey: `points:${index}`, anchor }));
    case "arcLine":
      return [{ parameterKey: "centerPoint", anchor: element.centerPoint }];
    case "threePointArcLine":
      return [
        { parameterKey: "point1", anchor: element.point1 },
        { parameterKey: "point2", anchor: element.point2 },
        { parameterKey: "point3", anchor: element.point3 }
      ];
    case "extendTrim":
      return [{ parameterKey: "point", anchor: element.point }];
    case "bezierCurve":
      return [
        { parameterKey: "startPoint", anchor: element.startPoint },
        ...element.intermediatePoints.map((point) => ({ parameterKey: "intermediatePoints", anchor: point.point })),
        { parameterKey: "endPoint", anchor: element.endPoint }
      ];
    case "splitLine":
      return [{ parameterKey: "splitPoint", anchor: element.splitPoint }];
    case "copyLine":
    case "move":
      return [
        { parameterKey: "startPoint", anchor: element.startPoint },
        ...(element.endPoint === undefined ? [] : [{ parameterKey: "endPoint", anchor: element.endPoint }])
      ];
    case "symmetricCopyLine":
    case "symmetricMove":
      return [
        { parameterKey: "axisPoint1", anchor: element.axisPoint1 },
        { parameterKey: "axisPoint2", anchor: element.axisPoint2 }
      ];
    case "image":
      return [{ parameterKey: "originPoint", anchor: element.originPoint }];
    case "text":
      return element.anchor ? [{ parameterKey: "anchor", anchor: element.anchor }] : [];
    default:
      return [];
  }
};

const textElementHasRequiredCompiledData = (
  element: CadElement,
  textTemplateEntriesByElementId: EvaluateElementsOptions["textTemplateEntriesByElementId"],
  textPropertyBoundElementIds: ReadonlySet<ElementId> | undefined
): boolean =>
  (textTemplateEntriesByElementId?.has(element.id) ?? false) ||
  (textPropertyBoundElementIds?.has(element.id) ?? false);

/**
 * Rust eligibility must include compiled payload references, not merely the
 * element types that happen to own them. Rust validates these at its command
 * boundary; this earlier check prevents a production route from claiming
 * eligibility for a document whose compiled joins cannot be resolved.
 */
const hasRustSupportedCompiledReferences = (
  elementsById: ReadonlyMap<ElementId, CadElement>,
  options: EvaluateElementsOptions
): boolean => {
  const usesMutationPayload = options.bindingVersions && isRustLinearMutationEligible(options.bindingVersions);
  // Eligibility must never decode || reject a malformed scalar payload. The
  // Rust command owns validation && its typed-input failure must stay on the
  // existing fail-closed path rather than becoming a TypeScript exception.
  const scalarStatements = options.scalarProgram?.statements;
  const immutableCarryBindingIds = usesMutationPayload
    ? [...(options.bindingVersions!.immutableForGroups?.values() ?? [])].flatMap((plan) =>
        [
          ...plan.carries.flatMap((carry) => [carry.bindingId, ...(carry.nextBindingId ? [carry.nextBindingId] : [])]),
          ...(plan.geometryCarries?.map((carry) => carry.bindingId) ?? []),
          ...(plan.collectionCarries?.map((carry) => carry.bindingId) ?? []),
          ...(plan.geometryCollectionCarries?.map((carry) => carry.bindingId) ?? [])
        ]
      )
    : [];
  const forGroupIterationBindingIds = [
    ...[...elementsById.values()]
      .filter((element) => element.type === "forGroup")
      .map((element) => `binding:iteration:${element.id}`),
    ...[
      ...(options.forGroupMutationOwnerByElementId?.values() ?? []),
      ...(options.moduleForGroupExecutionOwnerByElementId?.values() ?? [])
    ].map((owner) => owner.iterationBindingId ?? `binding:iteration:${owner.ownerStatementId}`)
  ];
  const availableBindingIds = new Set(
    [
      ...(usesMutationPayload
        ? [...options.bindingVersions!.versionIdsByBindingId.keys(), ...immutableCarryBindingIds]
        : Array.isArray(scalarStatements) ? scalarStatements.map((statement) => statement.bindingId) : []),
      ...forGroupIterationBindingIds
    ]
  );
  const hasBinding = (bindingId: string) => availableBindingIds.has(bindingId);
  const propertyEntries = [
    ...(options.propertyBindingEntries ?? []),
    ...(options.textPropertyBindingEntries ?? [])
  ];
  if (propertyEntries.some((entry) =>
    !elementsById.has(entry.elementId) ||
    (entry.bindingId ? !hasBinding(entry.bindingId) :
      entry.expression ? referencesIn(entry.expression).some((reference) => reference.bindingId === null || !hasBinding(reference.bindingId)) : true)
  )) return false;
  if (options.numericBindingEntries?.some((entry) =>
    !elementsById.has(entry.elementId) || entry.references.some((reference) => !hasBinding(reference.bindingId))
  )) return false;
  if (options.textPropertyBindingEntries?.some((entry) => elementsById.get(entry.elementId)?.type !== "text")) return false;
  if (options.conditionalGroupConditionsByElementId && Array.from(options.conditionalGroupConditionsByElementId).some(
    ([elementId, expression]) => elementsById.get(elementId)?.type !== "conditionalGroup" ||
      referencesIn(expression).some((reference) => reference.bindingId === null || !hasBinding(reference.bindingId))
  )) return false;
  if (options.textTemplateEntriesByElementId && Array.from(options.textTemplateEntriesByElementId).some(
    ([elementId, template]) => elementsById.get(elementId)?.type !== "text" ||
      template.dependencies.some((dependency) => !hasBinding(dependency.bindingId))
  )) return false;
  return true;
};

const canUseRustEvaluationForElement = (
  element: CadElement,
  elementsById: Map<string, CadElement>,
  options: EvaluateElementsOptions,
  textPropertyBoundElementIds: ReadonlySet<ElementId> | undefined,
  provenMissingSegmentEndpoints: ProvenMissingSegmentEndpoints | undefined
) => {
  if (!rustSupportedElementTypes.has(element.type)) return false;
  if (element.type === "text" && !textElementHasRequiredCompiledData(
    element,
    options.textTemplateEntriesByElementId,
    textPropertyBoundElementIds
  )) return false;
  if (element.type === "materializedPoint") {
    const target = options.geometryInputTargetsByElementId?.get(element.id)?.get("source");
    const candidates = target && Array.isArray(target) ? target : target ? [target] : [];
    return candidates.length > 0 && candidates.every((candidate) =>
      referencesRustSupportedPointTargetValue(candidate, elementsById)
    );
  }
  if (element.type === "materializedLine" || element.type === "materializedPath") {
    const target = options.geometryInputTargetsByElementId?.get(element.id)?.get("source");
    const candidates = target && Array.isArray(target) ? target : target ? [target] : [];
    return candidates.length > 0 && candidates.every((candidate) =>
      referencesRustSupportedLineTargetValue(candidate, elementsById)
    );
  }
  if (pointAnchorInputsForElement(element).some(
    ({ parameterKey, anchor }) => !referencesRustSupportedPointAnchor(anchor, elementsById) &&
      !hasRustSupportedDeferredPointTarget(element, parameterKey, options, elementsById) &&
      !(element.type === "line" && anchor.mode === "derived" && !elementsById.has(anchor.elementId) &&
        provenMissingSegmentEndpoints?.get(element.id) === parameterKey)
  )) {
    return false;
  }
  if (
    getDirectParentIds(element, {
      textTemplatesByElementId: options.textTemplateEntriesByElementId
    }).some((parentId) => {
      const parent = elementsById.get(parentId);
      return parent ? !rustSupportedElementTypes.has(parent.type) : false;
    })
  ) {
    return false;
  }
  if (element.type === "lineDivisionPoint") {
    return referencesRustSupportedLineTarget(element.endpoint.lineId, element, "endpoint", options, elementsById);
  }
  if (element.type === "lineTangentOffsetPoint") {
    return referencesRustSupportedLineTarget(element.baseLineId, element, "baseLineId", options, elementsById);
  }
  if (element.type === "bezierExtremePoint") {
    return referencesRustSupportedLineTarget(element.baseLineId, element, "baseLineId", options, elementsById);
  }
  if (element.type === "bezierBulgePoint") {
    return referencesRustSupportedLineTarget(element.baseLineId, element, "baseLineId", options, elementsById);
  }
  if (element.type === "commonTangentLine") {
    return (
      referencesRustSupportedLineTarget(element.firstLineId, element, "firstLineId", options, elementsById) &&
      referencesRustSupportedLineTarget(element.secondLineId, element, "secondLineId", options, elementsById)
    );
  }
  if (element.type === "intersectionPoint") {
    return (
      referencesRustSupportedLineTarget(element.line1Id, element, "line1Id", options, elementsById) &&
      referencesRustSupportedLineTarget(element.line2Id, element, "line2Id", options, elementsById)
    );
  }
  if (element.type === "offsetLine") {
    const target = options.geometryInputTargetsByElementId?.get(element.id)?.get("baseLineIds");
    if (target) {
      const candidates = Array.isArray(target) ? target : [target];
      return candidates.every((candidate) => referencesRustSupportedLineTargetValue(candidate, elementsById));
    }
    return element.baseLineIds.every((baseLineId) => referencesRustSupportedLine(baseLineId, elementsById));
  }
  if (element.type === "joinedPath") {
    const targets = options.geometryInputTargetsByElementId?.get(element.id)?.get("pathIds");
    const compiledSlots = options.compiledJoinPathSlotsByElementId?.get(element.id);
    if (targets === undefined) {
      return !compiledSlots && element.pathIds.every((pathId) => referencesRustSupportedLine(pathId, elementsById));
    }
    // Rust consumes the canonical vector in authored order. Do not recover
    // individual slots from raw drawable IDs when a typed vector is present.
    if (!Array.isArray(targets) || targets.length === 0 || targets.length !== element.pathIds.length) return false;
    if ((compiledSlots || targets.some(target => target.kind === "geometryValue")) &&
        (!compiledSlots || compiledSlots.length !== targets.length ||
         !targets.every((target, index) => compiledJoinPathSlotKey(element.pathIds[index]!, target) === compiledSlots[index]))) return false;
    return targets.every((target, index) => {
      if (target.kind !== "geometryValue" && target.kind !== "drawable") return false;
      if (target.pointKey !== undefined || (target.geometryType !== "line" && target.geometryType !== "path")) return false;
      if (target.kind === "drawable") {
        return target.elementId === element.pathIds[index] && referencesRustSupportedLine(target.elementId, elementsById);
      }
      const key = geometryValueOccurrenceKey(target.occurrence);
      const entries = options.geometryValueProgram?.filter(entry => geometryValueOccurrenceKey(entry.occurrence) === key);
      return entries?.length === 1 && entries[0]?.declaredInterfaceType === target.geometryType;
    });
  }
  if (element.type === "splitLine") {
    return referencesRustSupportedLineTarget(element.baseLineId, element, "baseLineId", options, elementsById);
  }
  if (element.type === "edge") {
    return (
      referencesRustSupportedLine(element.endpoint1.lineId, elementsById) &&
      referencesRustSupportedLine(element.endpoint2.lineId, elementsById)
    );
  }
  if (element.type === "extendTrim") {
    return referencesRustSupportedLine(element.endpoint.lineId, elementsById);
  }
  if (element.type === "pathReverse") {
    return referencesRustSupportedLine(element.targetLineId, elementsById);
  }
  if (element.type === "cornerRadiusArcLine") {
    return (
      referencesRustSupportedLine(element.endpoint1.lineId, elementsById) &&
      referencesRustSupportedLine(element.endpoint2.lineId, elementsById)
    );
  }
  if (
    element.type === "copyLine" ||
    element.type === "symmetricCopyLine"
  ) {
    const target = options.geometryInputTargetsByElementId?.get(element.id)?.get("baseLineIds");
    if (target) {
      const candidates = Array.isArray(target) ? target : [target];
      return candidates.every((candidate) => referencesRustSupportedLineTargetValue(candidate, elementsById));
    }
    return element.baseLineIds.every((baseLineId) => referencesRustSupportedLine(baseLineId, elementsById));
  }
  if (element.type === "move" || element.type === "symmetricMove") {
    return element.baseLineIds.every((baseLineId) => referencesRustSupportedLine(baseLineId, elementsById));
  }
  return true;
};

export const canUseRustEvaluationForElements = (
  elements: CadElement[],
  options: EvaluateElementsOptions = {},
  provenMissingSegmentEndpoints?: ProvenMissingSegmentEndpoints
) => {
  if (options.bindingVersions?.requiresExecutionOrdering === true &&
    !isRustLinearMutationEligible(options.bindingVersions)) return false;
  if (options.bindingVersions?.versions.some((version) => version.control.ownerChain.some((owner) => owner.kind === "conditionalBranch")) &&
    (!options.statementIdByStatementIndex || !options.conditionalOwnerStatementIdByElementId)) return false;
  if (options.bindingVersions?.versions.some((version) => version.control.ownerChain.some((owner) => owner.kind === "forGroup")) &&
    !hasCanonicalForGroupExecutionOwners(
      options.bindingVersions,
      elements,
      options.statementInfoByElementId,
      options.statementIdByStatementIndex,
      options.forGroupMutationOwnerByElementId,
      new Set(options.moduleForGroupExecutionOwnerByElementId ? [...options.moduleForGroupExecutionOwnerByElementId.values()].map((owner) => owner.ownerStatementId) : [])
    )) return false;
  const evaluationLimitIndex = Math.min(
    Math.max(options.evaluationLimitIndex ?? elements.length, 0),
    elements.length
  );
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  if (!hasRustSupportedCompiledReferences(elementsById, options)) return false;
  const textPropertyBoundElementIds = options.textPropertyBindingEntries?.length
    ? new Set(options.textPropertyBindingEntries.map((entry) => entry.elementId))
    : undefined;
  return elements
    .slice(0, evaluationLimitIndex)
    .every((element) =>
      canUseRustEvaluationForElement(element, elementsById, options, textPropertyBoundElementIds, provenMissingSegmentEndpoints)
    );
};

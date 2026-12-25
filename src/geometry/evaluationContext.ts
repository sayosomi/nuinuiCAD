import type { ElementEvaluationContext } from "./elementEvaluatorTypes";
import type {
  CadElement,
  ComputedGeometry,
  ComputedPoint,
  DependencyError,
  ElementId,
  EvaluationWarning,
  NumericValue,
  PointAnchor
} from "../types/geometry";
import { elementDisplayName } from "@nuinuicad/nui-language";
import { resolveDerivedPoint } from "../model/pointAnchors";
import { evaluateNumericValue as ordinaryNumericEvaluation, evaluateSelectedNumericValue } from "./numericExpressions";
import type { ComputedGeometryValueEntry } from "./evaluationTypes";
import { geometryValuePoint } from "./geometryValueKernels";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import type { GeometryValueOccurrenceKey } from "@nuinuicad/nui-language";

export const isPoint = (
  geometry: ComputedGeometry | undefined
): geometry is ComputedPoint => geometry?.kind === "point";

const findElementName = (
  elementsById: Map<ElementId, CadElement>,
  id: ElementId
) => {
  const found = elementsById.get(id);
  return found ? elementDisplayName(found) : undefined;
};

export const dependencyError = (
  element: CadElement,
  missingDependencyId: ElementId,
  elementsById: Map<ElementId, CadElement>,
  disabledByGroupId: Map<ElementId, ElementId> = new Map(),
  priorErrors: DependencyError[] = []
): DependencyError => {
  const elementName = elementDisplayName(element);
  const missingDependencyName = findElementName(elementsById, missingDependencyId);
  const dependencyLabel = missingDependencyName ?? missingDependencyId;
  const disabledGroupId = disabledByGroupId.get(missingDependencyId);
  const disabledGroupName = disabledGroupId ? findElementName(elementsById, disabledGroupId) : null;
  const dependencyElement = elementsById.get(missingDependencyId);
  const dependencyDirectlyDisabled = dependencyElement?.enabled === false || dependencyElement?.activity === "disabled";
  const dependencyEvaluationFailed =
    !disabledGroupName &&
    !dependencyDirectlyDisabled &&
    elementsById.has(missingDependencyId) &&
    priorErrors.some((error) => error.elementId === missingDependencyId);

  return {
    elementId: element.id,
    elementName,
    missingDependencyId,
    missingDependencyName,
    message: disabledGroupName
      ? `${elementName} は ${dependencyLabel} を参照していますが、${dependencyLabel} はグループ ${disabledGroupName} により評価OFFです。${disabledGroupName} を評価ONにするか、参照先を変更してください。`
      : dependencyDirectlyDisabled
        ? `${elementName} は ${dependencyLabel} を参照していますが、${dependencyLabel} は評価OFFです。${dependencyLabel} を評価ONにするか、参照先を変更してください。`
      : dependencyEvaluationFailed
        ? `${elementName} は ${dependencyLabel} を参照していますが、${dependencyLabel} の評価に失敗しているため評価できません。先に ${dependencyLabel} のエラーを解消してください。`
        : `${elementName} は ${dependencyLabel} を参照していますが、${dependencyLabel} が見つからないため評価できません。参照先を確認してください。`
  };
};

export const geometryError = (element: CadElement, message: string): DependencyError => ({
  elementId: element.id,
  elementName: elementDisplayName(element),
  missingDependencyId: element.id,
  missingDependencyName: elementDisplayName(element),
  message
});

export const forGroupAncestorError = (element: CadElement, target: CadElement): DependencyError => ({
  elementId: element.id,
  elementName: elementDisplayName(element),
  missingDependencyId: target.id,
  missingDependencyName: elementDisplayName(target),
  message: `${elementDisplayName(element)} の対象「${elementDisplayName(target)}」はこの反転が属する for の外側にあるため反転できません。対象を同じ for の内側の要素にしてください。`
});

export const geometryWarning = (element: CadElement, message: string): EvaluationWarning => ({
  elementId: element.id,
  elementName: elementDisplayName(element),
  message
});

export const getComputedPointOrError = (
  element: CadElement,
  pointId: ElementId,
  computedGeometry: Map<ElementId, ComputedGeometry>,
  elementsById: Map<ElementId, CadElement>,
  errors: DependencyError[],
  disabledByGroupId?: Map<ElementId, ElementId>
) => {
  const point = computedGeometry.get(pointId);
  if (!isPoint(point)) {
    errors.push(dependencyError(element, pointId, elementsById, disabledByGroupId, errors));
    return undefined;
  }

  return point;
};

type SelectedNumericObservation = {
  operator: Readonly<{ start: number; end: number }>;
  consumedOperand?: true;
  record: (reduction: { span: { start: number; end: number }; value: number }) => void;
};

const createNumericError = (evaluateNumericValue: typeof ordinaryNumericEvaluation) => (
  element: CadElement,
  value: NumericValue,
  computedGeometry: Map<ElementId, ComputedGeometry>,
  elementsById: Map<ElementId, CadElement>,
  errors: DependencyError[],
  localVariables?: Map<string, number>,
  localVariableNames?: Map<string, string>,
  disabledByGroupId?: Map<ElementId, ElementId>,
  elements?: CadElement[],
  computedGeometryValues?: ReadonlyMap<GeometryValueOccurrenceKey, ComputedGeometryValueEntry>
) => {
  void computedGeometryValues;
  const result = evaluateNumericValue({
    value,
    computedGeometry,
    elementsById,
    localVariables,
    localVariableNames,
    currentElement: element,
    elements
  });
  if (result.value !== undefined) return result.value;

  if (result.error) {
    const disabledGroupId = disabledByGroupId?.get(result.error.dependencyId);
    const disabledGroupName = disabledGroupId ? findElementName(elementsById, disabledGroupId) : null;
    errors.push({
      elementId: element.id,
      elementName: element.name,
      missingDependencyId: result.error.dependencyId,
      missingDependencyName: result.error.dependencyName,
      message: disabledGroupName
        ? `${element.name} の数値式を評価できません。参照先はグループ ${disabledGroupName} により評価OFFです。${disabledGroupName} を評価ONにするか、数値式を変更してください。`
        : `${element.name} の数値式を評価できません。${result.error.message}`
    });
  }
  return undefined;
};

export const numericError = createNumericError(ordinaryNumericEvaluation);

export const numericErrorWithObservation = (observation: SelectedNumericObservation): typeof numericError =>
  createNumericError(operands => {
    const result = evaluateSelectedNumericValue(operands, observation.operator, observation.consumedOperand);
    if (result.value !== undefined && result.arithmeticReduction) observation.record(result.arithmeticReduction);
    return result;
  });

const createPointAnchorEvaluator = (evaluateX: typeof numericError, evaluateY: typeof numericError) => (
  element: CadElement,
  anchor: PointAnchor,
  anchorKey: string,
  computedGeometry: Map<ElementId, ComputedGeometry>,
  elementsById: Map<ElementId, CadElement>,
  errors: DependencyError[],
  localVariables?: Map<string, number>,
  localVariableNames?: Map<string, string>,
  disabledByGroupId?: Map<ElementId, ElementId>,
  elements?: CadElement[],
  computedGeometryValues?: ReadonlyMap<GeometryValueOccurrenceKey, ComputedGeometryValueEntry>
) => {
  if (anchor.mode === "reference") {
    return getComputedPointOrError(
      element,
      anchor.pointId,
      computedGeometry,
      elementsById,
      errors,
      disabledByGroupId
    );
  }

  if (anchor.mode === "derived") {
    const source = computedGeometry.get(anchor.elementId);
    const point = resolveDerivedPoint(source, anchor.pointKey, elementsById);
    if (!point) {
      errors.push(dependencyError(element, anchor.elementId, elementsById, disabledByGroupId, errors));
      return undefined;
    }
    return {
      ...point,
      elementId: `${anchor.elementId}:${anchor.pointKey}`,
      name: `${source!.name}.${anchor.pointKey}`
    };
  }

  if (anchor.mode === "geometryValue") {
    const entry = computedGeometryValues?.get(geometryValueOccurrenceKey(anchor.occurrence));
    const value = entry?.value;
    const point = geometryValuePoint(value, anchor.pointKey);
    if (!point) {
      errors.push({
        elementId: element.id,
        elementName: element.name,
        missingDependencyId: anchor.occurrence.sourceStatementId,
        missingDependencyName: anchor.occurrence.sourceStatementId,
        message: `${element.name} は immutable geometry value を参照していますが、先に評価できません。`
      });
      return undefined;
    }
    return {
      kind: "point" as const,
      elementId: `${element.id}:${anchorKey}`,
      name: `${element.name}.${anchorKey}`,
      x: point.x,
      y: point.y
    };
  }

  const x = evaluateX(
    element,
    anchor.x,
    computedGeometry,
    elementsById,
    errors,
    localVariables,
    localVariableNames,
    disabledByGroupId,
    elements
  );
  const y = evaluateY(
    element,
    anchor.y,
    computedGeometry,
    elementsById,
    errors,
    localVariables,
    localVariableNames,
    disabledByGroupId,
    elements
  );
  if (x === undefined || y === undefined) return undefined;

  return {
    kind: "point" as const,
    elementId: `${element.id}:${anchorKey}`,
    name: `${element.name}.${anchorKey}`,
    x,
    y
  };
};

export const getPointAnchorOrError = createPointAnchorEvaluator(numericError, numericError);

/** Bind every geometry reader to the same current evaluator context. The
 * geometry-value store, authored frame, diagnostics and numeric observation
 * cannot be accidentally omitted by one constructor's positional arguments. */
export const pointAnchorFromEvaluationContext=(
  element:CadElement, anchor:PointAnchor, key:string, context:ElementEvaluationContext,
  evaluate:typeof getPointAnchorOrError=getPointAnchorOrError
)=>evaluate(element,anchor,key,context.computedGeometry,context.elementsById,context.errors,
  context.localVariables.localVariableValues,context.localVariables.localVariableNames,
  context.disabledByGroupId,context.elements,context.computedGeometryValues);


export const pointAnchorOrErrorWithObservation = (
  { axis, ...observation }: SelectedNumericObservation & { axis: "x" | "y" }
): typeof getPointAnchorOrError => {
  const observe = numericErrorWithObservation(observation);
  return axis === "x" ? createPointAnchorEvaluator(observe, numericError) : createPointAnchorEvaluator(numericError, observe);
};

import { isTextAnchorPosition } from "@nuinuicad/nui-language";
import type { CadElement, ComputedText } from "../types/geometry";
import { geometryError, getPointAnchorOrError, numericError } from "./evaluationContext";
import type { ElementEvaluationContext } from "./elementEvaluatorTypes";
import { evaluateElementTextTemplate } from "./textTemplateRuntime";

export const evaluateTextElement = (
  element: CadElement,
  context: ElementEvaluationContext
) => {
  if (element.type !== "text") return false;

  const anchorPosition = element.anchorPosition;
  if (anchorPosition !== undefined && !isTextAnchorPosition(anchorPosition)) {
    context.errors.push(geometryError(element, `${element.name} の anchorPosition が不正です。`));
    return true;
  }

  const fontSize = numericError(
    element,
    element.fontSize,
    context.computedGeometry,
    context.elementsById,
    context.errors,
    context.localVariables.localVariableValues,
    context.localVariables.localVariableNames,
    context.disabledByGroupId,
    context.elements
  );
  if (fontSize === undefined) return true;
  if (!(fontSize > 0)) {
    context.errors.push(geometryError(element, `${element.name} の文字サイズは0より大きい値で指定してください。`));
    return true;
  }

  const angleDeg = element.angleDeg === undefined ? 0 : numericError(
    element,
    element.angleDeg,
    context.computedGeometry,
    context.elementsById,
    context.errors,
    context.localVariables.localVariableValues,
    context.localVariables.localVariableNames,
    context.disabledByGroupId,
    context.elements
  );
  if (angleDeg === undefined) return true;
  if (!Number.isFinite(angleDeg)) {
    context.errors.push(geometryError(element, `${element.name} の文字角度は有限値で指定してください。`));
    return true;
  }

  // Source-authored nui 1 text interpolation is compiled before evaluation.
  // A raw element without that compiled entry is literal text; it is never
  // interpreted through the removed document-variable expression lane.
  const text = context.textTemplate
    ? evaluateElementTextTemplate(
        context.textTemplate,
        {
          computedGeometry: context.computedGeometry,
          elementsById: context.elementsById,
          localVariables: context.localVariables.localVariableValues,
          localVariableNames: context.localVariables.localVariableNames,
          currentElement: element,
          resolveGeometryProperty: context.resolveScalarGeometryProperty,
          resolveGeometryTarget: context.resolveScalarGeometryTarget,
          collectionLookups: context.textTemplateCollectionLookups,
          elements: context.elements
        },
        context.resolveScalarBinding!
      )
    : { text: element.text };
  if (text.error) {
    const disabledGroupId = context.disabledByGroupId?.get(text.error.dependencyId);
    const disabledGroupName = disabledGroupId
      ? context.elementsById.get(disabledGroupId)?.name
      : null;
    context.errors.push({
      elementId: element.id,
      elementName: element.name,
      missingDependencyId: text.error.dependencyId,
      missingDependencyName: text.error.dependencyName,
      message: disabledGroupName
        ? `${element.name} のテキストを評価できません。参照先はグループ ${disabledGroupName} により評価OFFです。${disabledGroupName} を評価ONにするか、テキストを変更してください。`
        : `${element.name} のテキストを評価できません。${text.error.message}`
    });
    return true;
  }

  const anchor = element.anchor
    ? getPointAnchorOrError(
        element,
        element.anchor,
        "anchor",
        context.computedGeometry,
        context.elementsById,
        context.errors,
        context.localVariables.localVariableValues,
        context.localVariables.localVariableNames,
        context.disabledByGroupId,
        context.elements,
        context.computedGeometryValues
      )
    : null;
  if (element.anchor && !anchor) return true;

  const computed: ComputedText = {
    kind: "text",
    elementId: element.id,
    name: element.name,
    text: text.text ?? "",
    anchor: anchor ?? null,
    fontSize,
    angleDeg,
    ...(anchorPosition === undefined ? {} : { anchorPosition })
  };
  context.computedGeometry.set(element.id, computed);
  const observer = context.observeLiteralNumericParameter;
  if (observer?.key === "fontSize") observer.applied(fontSize);
  if (observer?.key === "angleDeg") observer.applied(angleDeg);
  return true;
};

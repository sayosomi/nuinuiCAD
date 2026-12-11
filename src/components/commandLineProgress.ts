import { numericValueExpression } from "../geometry/numericExpressions";
import { elementQualifiedName } from "@nuinuicad/nui-language";
import { derivedPointLabel } from "../model/pointAnchors";
import type { CadElement, ElementId, PointAnchor } from "../types/geometry";

const elementName = (elementId: ElementId, elements: CadElement[]) => {
  const element = elements.find((item) => item.id === elementId);
  return element ? elementQualifiedName(element, elements) : elementId;
};

export const pointAnchorName = (anchor: PointAnchor, elements: CadElement[]) => {
  if (anchor.mode === "reference") return elementName(anchor.pointId, elements);
  if (anchor.mode === "derived") return derivedPointLabel(anchor.elementId, anchor.pointKey, elements);
  if (anchor.mode === "geometryValue") return "geometry value";
  return `(${numericValueExpression(anchor.x)}, ${numericValueExpression(anchor.y)})`;
};

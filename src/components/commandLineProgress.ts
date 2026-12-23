import { numericValueExpression } from "../geometry/numericExpressions";
import { elementQualifiedName } from "@nuinuicad/nui-language";
import { derivedPointLabel } from "../model/pointAnchors";
import type { CadElement, ElementId, PointAnchor } from "../types/geometry";

export const canvasProgressElementName = (elementId: ElementId, elements: CadElement[], ownerPaths?: ReadonlyMap<ElementId,string>) => {
  const element = elements.find((item) => item.id === elementId);
  const owner = ownerPaths?.get(elementId);
  if (element && owner && owner !== "::") return owner.split(" › ").join("::")+"::"+(element.name || elementId);
  return element ? elementQualifiedName(element, elements) : elementId;
};

export const pointAnchorName = (anchor: PointAnchor, elements: CadElement[], ownerPaths?: ReadonlyMap<ElementId,string>) => {
  if (anchor.mode === "reference") return canvasProgressElementName(anchor.pointId, elements, ownerPaths);
  if (anchor.mode === "derived") {
    const label = derivedPointLabel(anchor.elementId, anchor.pointKey, elements);
    const owner=ownerPaths?.get(anchor.elementId);
    return owner && owner !== "::" ? owner.split(" › ").join("::")+"::"+label : label;
  }
  if (anchor.mode === "geometryValue") return "geometry value";
  return `(${numericValueExpression(anchor.x)}, ${numericValueExpression(anchor.y)})`;
};

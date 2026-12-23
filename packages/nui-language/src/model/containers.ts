import type {
  CadElement,
  ElementId,
  ConditionalGroupElement,
  ForGroupElement,
  GroupElement,
  ModuleInstanceElement
} from "../types/geometry";

export type ContainerElement =
  | GroupElement
  | ConditionalGroupElement
  | ForGroupElement
  | ModuleInstanceElement;

export type ContainerElementType = ContainerElement["type"];

export const isContainerElementType = (elementType: string): elementType is ContainerElementType =>
  elementType === "group" ||
  elementType === "conditionalGroup" ||
  elementType === "forGroup" ||
  elementType === "moduleInstance";

export const isContainerElement = (element: CadElement): element is ContainerElement =>
  isContainerElementType(element.type);

/** Runtime containment only. A parent edge is not a lexical scope edge.
 * Consumers choose their own policy for which ancestors count. */
export const runtimeAncestors = <T extends { id: ElementId; parentGroupId?: ElementId }>(
  elementsById: ReadonlyMap<ElementId, T>,
  element: T
): readonly T[] => {
  const ancestors: T[] = [];
  const visited = new Set<ElementId>([element.id]);
  let parentId = element.parentGroupId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = elementsById.get(parentId);
    if (!parent) break;
    ancestors.push(parent);
    parentId = parent.parentGroupId;
  }
  return ancestors;
};

/** Index the existing runtime parent edges; retain input order. */
export const runtimeChildIds = (elements: readonly Pick<CadElement, "id" | "parentGroupId">[]) => {
  const children = new Map<ElementId, ElementId[]>();
  for (const element of elements) {
    if (!element.parentGroupId) continue;
    const existing = children.get(element.parentGroupId);
    if (existing) existing.push(element.id);
    else children.set(element.parentGroupId, [element.id]);
  }
  return children;
};

/** Structural descendants, in the original runtime inventory order. This
 * intentionally includes containers, disabled and hidden templates; selection
 * for drawing, evaluation and placement must apply their own existing gates. */
export const runtimeDescendantIds = (
  elements: readonly Pick<CadElement, "id" | "parentGroupId">[],
  rootId: ElementId
): ElementId[] => {
  const children = runtimeChildIds(elements);
  const visited = new Set<ElementId>([rootId]);
  const pending = [rootId];
  while (pending.length) {
    const parentId = pending.pop()!;
    for (const childId of children.get(parentId) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        pending.push(childId);
      }
    }
  }
  visited.delete(rootId);
  return elements.filter(element => visited.has(element.id)).map(element => element.id);
};

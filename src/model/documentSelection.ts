import type { CadElement, ElementId } from "../types/geometry";

export const elementIdsInDocumentOrder = (elements: CadElement[], ids: ElementId[]) => {
  const selectedIds = new Set(ids);
  return elements.filter((element) => selectedIds.has(element.id)).map((element) => element.id);
};

export const selectedIndexes = (elements: CadElement[], selectedIds: ElementId[]) => {
  const idSet = new Set(selectedIds);
  return elements
    .map((element, index) => (idSet.has(element.id) ? index : -1))
    .filter((index) => index >= 0);
};

export const elementIdByOffset = (
  elements: CadElement[],
  selectedElementId: ElementId | null,
  offset: number
) => {
  if (elements.length === 0) return null;

  const selectedIndex = selectedElementId
    ? elements.findIndex((element) => element.id === selectedElementId)
    : -1;
  const currentIndex = selectedIndex < 0 ? 0 : selectedIndex;
  const nextIndex = Math.min(Math.max(currentIndex + offset, 0), elements.length - 1);
  return elements[nextIndex].id;
};

export const selectionRangeIds = (
  elements: CadElement[],
  anchorId: ElementId,
  targetId: ElementId
) => {
  const anchorIndex = elements.findIndex((element) => element.id === anchorId);
  const targetIndex = elements.findIndex((element) => element.id === targetId);
  if (anchorIndex < 0 || targetIndex < 0) return [];

  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return elements.slice(start, end + 1).map((element) => element.id);
};

export type OrderedSelectionUpdateMode = "replace" | "add" | "toggle";

/** Identity-only membership operation, independent of action-specific
 * eligibility, primary member, keyboard anchor and history policy. Prior
 * order is retained; new members follow the caller's requested order. */
export const updateOrderedSelectionMembers = <Member>(
  previous: readonly Member[],
  requested: readonly Member[],
  mode: OrderedSelectionUpdateMode,
  identityOf: (member: Member) => ElementId
): Member[] => {
  const unique = (members: readonly Member[]) => {
    const seen = new Set<ElementId>();
    return members.filter(member => {
      const id = identityOf(member);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  const additions = unique(requested);
  if (mode === "replace") return additions;
  const prior = unique(previous);
  const priorIds = new Set(prior.map(identityOf));
  const requestedIds = new Set(additions.map(identityOf));
  const retained = mode === "toggle" ? prior.filter(member => !requestedIds.has(identityOf(member))) : prior;
  return [...retained, ...additions.filter(member => !priorIds.has(identityOf(member)))];
};

export const toggleSelectionIds = (
  elements: CadElement[],
  selectedElementIds: ElementId[],
  elementId: ElementId
) => {
  if (!elements.some((element) => element.id === elementId)) return null;

  const previous = [...new Set(selectedElementIds)];
  const removing = previous.includes(elementId) && previous.length > 1;
  // A direct authored click keeps its last member selected. Bulk toggles
  // and generated selections have separate, existing empty-set policies.
  const next = updateOrderedSelectionMembers(previous, [elementId], removing ? "toggle" : "add", id => id);
  return {
    selectedElementIds: next,
    selectedElementId: removing ? next[0]! : elementId
  };
};

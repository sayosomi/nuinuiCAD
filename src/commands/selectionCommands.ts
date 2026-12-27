import { sourceEditSession } from "../editor/sourceEditSession";
import {
  elementIdByOffset,
  selectionRangeIds,
  selectedIndexes,
  toggleSelectionIds,
  updateOrderedSelectionMembers
} from "../model/documentSelection";
import {
  materializedRuntimeElementId,
  type CanvasModuleMaterialization
} from "@nuinuicad/nui-language";
import { moveElementsToInsertionIndex as moveDocumentElementsToInsertionIndex } from "../model/documentOrder";
import {
  elementTypeSupportsHiddenActivity,
  nextElementActivity,
  type ElementActivity
} from "@nuinuicad/nui-language";
import { createCadElement } from "@nuinuicad/nui-language";
import {
  adjustEvaluationLimitForDeletion,
  adjustEvaluationLimitForInsertion,
  clampEvaluationLimitIndex
} from "../model/evaluationDivider";
import {
  descendantIdsForGroup,
  isConditionalGroupElement,
  isGroupElement,
  nearestPreviousGroup,
  subtreeIdsForElement,
  visibleOutlineElements
} from "@nuinuicad/nui-language";
import { useCadDocumentStore, type SelectionSnapshot } from "../state/cadDocumentStore";
import {
  canvasSelectionMemberId,
  orderedCanvasSelection,
  selectionEligibleElementIds,
  useCadUiStore,
  type CanvasSelectionMember,
  type CanvasSelectionEligibility
} from "../state/cadUiStore";
import type { CadElement, ElementId } from "../types/geometry";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import type { CommandContext } from "./commandTypes";
import { getSelectedElement, getSelectedElementIds, refuseCanvasSelectionMutation } from "./commandRuntime";
import { commitDocumentChangeAndSelect } from "./commitDocumentChangeAndSelect";
import { focusCanvasAfterCreation } from "./postCreationFocus";

const applyActivityToTargets = (
  elements: CadElement[],
  targetIds: ReadonlySet<ElementId>,
  activity: ElementActivity
): CadElement[] | null => {
  let changed = false;
  const nextElements = elements.map((element) => {
    if (!targetIds.has(element.id)) return element;
    if (activity === "hidden" && !elementTypeSupportsHiddenActivity(element.type)) return element;
    const enabled = activity !== "disabled";
    const visible = activity === "disabled" ? true : activity === "visible";
    if (element.activity === activity && element.enabled === enabled && element.visible === visible) return element;
    changed = true;
    return { ...element, activity, enabled, visible };
  });
  return changed ? nextElements : null;
};

export const cycleElementActivity = (elementId: ElementId | undefined) => {
  if (refuseCanvasSelectionMutation(elementId)) return false;
  const { elements } = useCadDocumentStore.getState();
  const target = elements.find((element) => element.id === elementId);
  if (!target) return;

  const next = nextElementActivity(target.activity, target.type);
  useCadDocumentStore.getState().commitDocumentChange({
    elements: elements.map((element) =>
      element.id === elementId
        ? { ...element, activity: next, enabled: next !== "disabled", visible: next === "disabled" || next === "visible" }
        : element
    )
  });
};

export const setElementActivity = (elementId: ElementId | undefined, activity: ElementActivity) => {
  if (refuseCanvasSelectionMutation(elementId)) return false;
  if (!elementId) return;
  const { elements } = useCadDocumentStore.getState();
  if (!elements.some((element) => element.id === elementId)) return;

  const nextElements = applyActivityToTargets(elements, new Set([elementId]), activity);
  if (!nextElements) return;
  useCadDocumentStore.getState().commitDocumentChange({ elements: nextElements });
};

export const setElementsActivity = (activity: ElementActivity) => {
  if (refuseCanvasSelectionMutation()) return false;
  const { elements } = useCadDocumentStore.getState();
  const selectedIds = new Set(getSelectedElementIds());
  if (selectedIds.size === 0) return;

  const nextElements = applyActivityToTargets(elements, selectedIds, activity);
  if (!nextElements) return;
  useCadDocumentStore.getState().commitDocumentChange({ elements: nextElements });
};

const clearTransientSelectionUi = () => {
  useCadUiStore.getState().clearPickMode();
};

export type CanvasSelectionMode = "replace" | "add" | "toggle" | "range";
export type CanvasSelectionMutationOptions = {
  preservePickMode?: boolean;
};

const mutateCanvasSelection = (recordHistory: boolean, mutate: () => void) => {
  const before = canvasSelectionSnapshot();
  mutate();
  if (recordHistory) useCadDocumentStore.getState().recordCanvasSelection(before);
};

/** Snapshot used by ephemeral Canvas candidate sessions before their first preview. */
export const canvasSelectionSnapshot = (): SelectionSnapshot => {
  const state = useCadUiStore.getState();
  return {
    selectedElementId: state.selectedElementId,
    selectedElementIds: [...state.selectedElementIds],
    selectionAnchorElementId: state.selectionAnchorElementId,
    ...orderedCanvasSelection(state)
  };
};

export const canvasSelectionForElement = (
  elements: readonly CadElement[],
  selectionBefore: SelectionSnapshot,
  elementId: ElementId,
  selectionMode: CanvasSelectionMode,
  canvasEligibility?: CanvasSelectionEligibility
): SelectionSnapshot | null => {
  const selectableIds = selectionEligibleElementIds(elements, canvasEligibility);
  if (!selectableIds.has(elementId)) return null;
  const selectableElements = elements.filter((element) => selectableIds.has(element.id));
  const eligibleBeforeIds = selectionBefore.selectedElementIds.filter((id) => selectableIds.has(id));

  if (selectionMode === "replace") {
    return {
      selectedElementId: elementId,
      selectedElementIds: [elementId],
      selectionAnchorElementId: elementId
    };
  }

  if (selectionMode === "add") {
    const selectedElementIds = updateOrderedSelectionMembers(eligibleBeforeIds, [elementId], "add", id => id);
    return {
      selectedElementId: elementId,
      selectedElementIds,
      selectionAnchorElementId: elementId
    };
  }

  if (selectionMode === "toggle") {
    const selection = toggleSelectionIds([...selectableElements], eligibleBeforeIds, elementId);
    if (!selection) return null;
    return {
      selectedElementId: selection.selectedElementId,
      selectedElementIds: selection.selectedElementIds,
      selectionAnchorElementId: selection.selectedElementId
    };
  }

  const anchorId = selectionBefore.selectionAnchorElementId && selectableIds.has(selectionBefore.selectionAnchorElementId)
    ? selectionBefore.selectionAnchorElementId
    : elementId;
  const rangeElements = selectableElements.filter(element => element.type !== "symmetricCopyLine" ||
    element.id === anchorId || element.id === elementId);
  const selectedElementIds = selectionRangeIds(rangeElements, anchorId, elementId);
  if (selectedElementIds.length === 0) return null;
  return {
    selectedElementId: elementId,
    selectedElementIds,
    selectionAnchorElementId: anchorId
  };
};

/** Pure selection plan for a pointer-resolved ID. Its current frame proof
 * and ordinary eligibility come from the same authoritative presentation.
 * This calculation does not apply selection, grant edit permission, or write history. */
export const canvasSelectionForTarget = (
  elements: readonly CadElement[],
  previousSelection: SelectionSnapshot,
  elementId: ElementId,
  selectionMode: CanvasSelectionMode,
  canvasEligibility: CanvasSelectionEligibility,
  generatedEligibility: GeneratedCanvasSelectionIndex | null
): SelectionSnapshot | null => {
  const generated = generatedEligibility?.get(elementId);
  const previous = orderedCanvasSelection(previousSelection);
  const ordinary = generated ? null : canvasSelectionForElement(elements, previousSelection, elementId, selectionMode, canvasEligibility);
  if ((!ordinary && !generated) || (generated && selectionMode === "range")) return null;
  if (!generated && !(previous && (selectionMode === "add" || selectionMode === "toggle"))) return ordinary;
  if (selectionMode === "range") return null;
  const target: CanvasSelectionMember = generated ? { ...generated, kind: "generated" } : { kind: "ordinary", elementId };
  const members = previous?.canvasMembers ?? previousSelection.selectedElementIds.map(id => ({
    kind: "ordinary" as const, elementId: id
  }));
  const present = members.some(member => canvasSelectionMemberId(member) === elementId);
  const next = updateOrderedSelectionMembers(members, [target], selectionMode, canvasSelectionMemberId);
  const last = next.at(-1);
  // Clicking a member makes it primary; removing it chooses the last
  // remaining ordered member. Rectangle selection has its own primary policy.
  const primary = selectionMode === "toggle" && present
    ? last ? canvasSelectionMemberId(last) : null : elementId;
  return {
    selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null,
    canvasMembers: next, canvasPrimaryId: primary, canvasAnchorId: primary
  };
};

/**
 * Applies one overlap candidate from the session baseline through the normal
 * selection command semantics, without creating a history entry.
 */
export const previewCanvasSelection = (
  previousSelection: SelectionSnapshot,
  elementId: ElementId,
  selectionMode: CanvasSelectionMode = "replace",
  activeElements?: readonly CadElement[]
) => {
  const elements = [...(activeElements ?? useCadDocumentStore.getState().elements)];
  const state = useCadUiStore.getState();
  const selection = canvasSelectionForTarget(elements, previousSelection, elementId, selectionMode,
    state.canvasSelectionEligibleElementIds ?? new Set(), state.generatedCanvasSelectionEligibility);
  if (!selection) return false;
  state.applySelection(elements, selection);
  clearTransientSelectionUi();
  return true;
};

/** Canvas clicks share the same target and history authority as overlap previews. */
export const selectCanvasElement = (
  elementId: ElementId,
  selectionMode: CanvasSelectionMode,
  recordHistory: boolean,
  activeElements?: readonly CadElement[]
): boolean => {
  const before = canvasSelectionSnapshot();
  if (!previewCanvasSelection(before, elementId, selectionMode, activeElements)) return false;
  if (recordHistory) useCadDocumentStore.getState().recordCanvasSelection(before);
  return true;
};

export const selectGeneratedCanvasOccurrence = (elementId: ElementId): boolean => {
  if (!useCadUiStore.getState().generatedCanvasSelectionEligibility?.has(elementId)) return false;
  return selectCanvasElement(elementId, "replace", true);
};

/** Restores a provisional selection through the current Canvas authority, without touching history. */
export const cancelCanvasSelectionSession = (
  previousSelection: SelectionSnapshot,
  activeElements: CadElement[],
  canvasEligibility: CanvasSelectionEligibility
) => {
  useCadUiStore.getState().applySelection(activeElements, previousSelection, canvasEligibility);
};

/** Commits exactly one ephemeral candidate-session transition to the shared history owner. */
export const finalizeCanvasSelectionSession = (previousSelection: SelectionSnapshot) => {
  useCadDocumentStore.getState().recordCanvasSelection(previousSelection);
};

/** Replace Canvas selection through the shared history owner. Document order remains the default. */
export const replaceCanvasSelection = (
  elementIds: readonly ElementId[],
  primaryElementId?: ElementId,
  recordHistory = false,
  ordering: "document" | "requested" = "document",
  canvasEligibility?: CanvasSelectionEligibility,
  activeElements?: readonly CadElement[],
  options: CanvasSelectionMutationOptions = {}
) => {
  const elements = [...(activeElements ?? useCadDocumentStore.getState().elements)];
  const selectableIds = selectionEligibleElementIds(elements, canvasEligibility);
  const requested = new Set(elementIds);
  const orderedIds = ordering === "requested"
    ? Array.from(requested).filter((id) => selectableIds.has(id))
    : elements
        .filter((element) => requested.has(element.id) && selectableIds.has(element.id))
        .map((element) => element.id);
  if (orderedIds.length === 0) return false;
  const primaryId = primaryElementId && orderedIds.includes(primaryElementId)
    ? primaryElementId
    : orderedIds[0];
  mutateCanvasSelection(recordHistory, () =>
    useCadUiStore.getState().applySelection(elements, {
      selectedElementId: primaryId,
      selectedElementIds: orderedIds,
      selectionAnchorElementId: primaryId
    }, canvasEligibility)
  );
  if (!options.preservePickMode) clearTransientSelectionUi();
  return true;
};

/** Commit an ordered current selection atomically. A retired generated
 * proof rejects the entire mutation before selection/history changes. */
export const replaceCanvasSelectionMembers = (
  members: readonly CanvasSelectionMember[],
  activeElements: readonly CadElement[],
  recordHistory: boolean,
  options: CanvasSelectionMutationOptions = {}
): boolean => {
  const state = useCadUiStore.getState();
  const ordinary = state.canvasSelectionEligibleElementIds;
  const current = state.generatedCanvasSelectionEligibility;
  const ids = new Set<string>();
  for (const member of members) {
    const id = canvasSelectionMemberId(member);
    if (ids.has(id)) return false;
    ids.add(id);
    if (member.kind === "generated") {
      const proof = current?.get(id);
      if (!proof?.visibilityToken || proof.visibilityToken!==member.visibilityToken || proof.frame!==member.frame) return false;
    } else if (!ordinary?.has(id)) return false;
  }
  const first = members[0];
  if (!first) return false;
  const primary = canvasSelectionMemberId(first);
  mutateCanvasSelection(recordHistory, () => state.applySelection([...activeElements], {
    selectedElementId:null,selectedElementIds:[],selectionAnchorElementId:null,
    canvasMembers:[...members],canvasPrimaryId:primary,canvasAnchorId:primary
  }));
  if (!options.preservePickMode) clearTransientSelectionUi();
  return true;
};

export type SelectInstanceResolutionInput = {
  selectedElementId: ElementId | null | undefined;
  elements: readonly CadElement[];
  moduleMaterialization?: Pick<CanvasModuleMaterialization, "originByRuntimeElementId">;
};

/** Resolves the concrete Module instance that owns the selected materialized body element. */
export const resolveOwningModuleInstanceId = ({
  selectedElementId,
  elements,
  moduleMaterialization
}: SelectInstanceResolutionInput): ElementId | null => {
  if (!selectedElementId || !moduleMaterialization) return null;

  const elementById = new Map(elements.map((element) => [element.id, element]));
  const selectedElement = elementById.get(selectedElementId);
  if (!selectedElement || selectedElement.type === "moduleInstance") return null;

  const origin = moduleMaterialization.originByRuntimeElementId.get(selectedElementId);
  if (!origin || origin.kind !== "moduleBody") return null;

  const instancePath = origin.runtimeInstancePath ?? origin.instancePath;
  if (
    !Array.isArray(instancePath) ||
    instancePath.length === 0 ||
    instancePath.some((identity) => typeof identity !== "string" || identity.length === 0)
  ) return null;

  const ownerId = materializedRuntimeElementId("moduleInstance", instancePath);
  return elementById.get(ownerId)?.type === "moduleInstance" ? ownerId : null;
};

/** Selects the concrete Module instance owning the current primary Canvas selection. */
export const selectInstance = (recordHistory = false) => {
  const { elements, doc } = useCadDocumentStore.getState();
  const { selectedElementId } = useCadUiStore.getState();
  const ownerId = resolveOwningModuleInstanceId({
    selectedElementId,
    elements,
    moduleMaterialization: doc.moduleMaterialization
  });
  if (!ownerId) return false;

  return replaceCanvasSelection(
    [ownerId],
    ownerId,
    recordHistory,
    "requested",
    useCadUiStore.getState().canvasSelectionEligibleElementIds ?? undefined
  );
};

export const clearCanvasSelection = (recordHistory = false) => {
  mutateCanvasSelection(recordHistory, () => useCadUiStore.getState().clearElementSelection());
  clearTransientSelectionUi();
};

// Display-only mirror owners opt in on their drawn stroke, not through bulk
// selection or keyboard traversal of the document's element order.
const implicitCanvasSelectionElements = (elements: readonly CadElement[]) =>
  elements.filter(element => element.type !== "symmetricCopyLine");

export const selectElementByOffset = (offset: number, recordHistory = false) => {
  const { elements } = useCadDocumentStore.getState();
  const { selectedElementId } = useCadUiStore.getState();
  const selectableIds = selectionEligibleElementIds(implicitCanvasSelectionElements(elements));
  const selectableOutlineElements = visibleOutlineElements(elements, useCadUiStore.getState().groupFoldById)
    .filter((element) => selectableIds.has(element.id));
  const nextElementId = elementIdByOffset(
    selectableOutlineElements,
    selectedElementId,
    offset
  );
  if (!nextElementId) return;

  mutateCanvasSelection(recordHistory, () => useCadUiStore.getState().setSelectedElementId(nextElementId));
  clearTransientSelectionUi();
};

/** Declaration order comes from the active document, occurrence order from the canonical index. */
export const canvasMembersInDeclarationOrder = (
  elements: readonly CadElement[],
  requested?: ReadonlySet<ElementId>
): CanvasSelectionMember[] => {
  const state = useCadUiStore.getState();
  const ordinary = selectionEligibleElementIds(implicitCanvasSelectionElements(elements));
  const generatedByTemplate = new Map<ElementId, Array<Extract<CanvasSelectionMember, { kind: "generated" }>>>();
  for (const [id, proof] of state.generatedCanvasSelectionEligibility ?? []) {
    if (!proof.visibilityToken || (requested && !requested.has(id))) continue;
    const members = generatedByTemplate.get(proof.templateElementId) ?? [];
    members.push({ ...proof, kind: "generated" });
    generatedByTemplate.set(proof.templateElementId, members);
  }
  return elements.flatMap<CanvasSelectionMember>(({ id }) => {
    const generated = generatedByTemplate.get(id)?.sort((a, b) => a.ordinal - b.ordinal) ?? [];
    return ordinary.has(id) && (!requested || requested.has(id))
      ? [{ kind: "ordinary", elementId: id }, ...generated] : generated;
  });
};

export const selectAllElements = (recordHistory = false, activeElements?: readonly CadElement[]) => {
  const elements = activeElements ?? useCadDocumentStore.getState().elements;
  const before = canvasSelectionSnapshot();
  const eligible = canvasMembersInDeclarationOrder(elements);
  const hasGenerated = eligible.some(member => member.kind === "generated");
  const remaining = new Map(eligible.map(member => [canvasSelectionMemberId(member), member]));
  const existing = before.canvasMembers ?? before.selectedElementIds.map(elementId => ({ kind: "ordinary" as const, elementId }));
  const retained = hasGenerated ? existing.flatMap(member => {
    const id = canvasSelectionMemberId(member);
    const current = remaining.get(id);
    if (!current || current.kind !== member.kind) return [];
    if (current.kind === "generated" && member.kind === "generated" &&
        (current.frame !== member.frame || current.visibilityToken !== member.visibilityToken)) return [];
    remaining.delete(id);
    return [current];
  }) : [];
  const members = [...retained, ...remaining.values()];
  const first = members[0];
  if (!first) return;
  const previousPrimary = before.canvasPrimaryId ?? before.selectedElementId;
  const previousAnchor = before.canvasAnchorId ?? before.selectionAnchorElementId;
  const primary = previousPrimary && members.some(member => canvasSelectionMemberId(member) === previousPrimary)
    ? previousPrimary : canvasSelectionMemberId(first);
  const state = useCadUiStore.getState();
  state.applySelection(elements, {
    selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null,
    canvasMembers: members, canvasPrimaryId: primary,
    canvasAnchorId: hasGenerated && previousAnchor && members.some(member => canvasSelectionMemberId(member) === previousAnchor)
      ? previousAnchor : primary
  });
  if (recordHistory) useCadDocumentStore.getState().recordCanvasSelection(before);
  clearTransientSelectionUi();
};

export const extendSelectionByOffset = (offset: number, recordHistory = false) => {
  const { elements } = useCadDocumentStore.getState();
  const { selectedElementId, selectionAnchorElementId } = useCadUiStore.getState();
  const implicitElements = implicitCanvasSelectionElements(elements);
  const selectableIds = selectionEligibleElementIds(implicitElements);
  const visibleElements = visibleOutlineElements(elements, useCadUiStore.getState().groupFoldById)
    .filter((element) => selectableIds.has(element.id));
  const nextElementId = elementIdByOffset(visibleElements, selectedElementId, offset);
  if (!nextElementId) return;

  const anchorId = selectionAnchorElementId ?? selectedElementId ?? elements[0]?.id ?? nextElementId;
  const implicitAnchor = elements.some(element => element.id === anchorId && element.type === "symmetricCopyLine")
    ? nextElementId : anchorId;
  const selectedElementIds = selectionRangeIds(implicitElements, implicitAnchor, nextElementId);
  if (!selectedElementIds.length) return;
  mutateCanvasSelection(recordHistory, () => useCadUiStore.getState().applySelection(elements, {
    selectedElementId: nextElementId, selectedElementIds, selectionAnchorElementId: implicitAnchor
  }));
  clearTransientSelectionUi();
};

export const selectElement = (
  elementId: ElementId,
  selectionMode: CanvasSelectionMode = "replace",
  recordHistory = false
) => {
  const { elements } = useCadDocumentStore.getState();
  const previousSelection = canvasSelectionSnapshot();
  const selection = canvasSelectionForElement(elements, previousSelection, elementId, selectionMode);
  if (!selection) return;
  useCadUiStore.getState().applySelection(elements, selection);
  if (recordHistory) useCadDocumentStore.getState().recordCanvasSelection(previousSelection);
  clearTransientSelectionUi();
};

export const moveElementsToInsertionIndex = (elementIds: ElementId[], insertionIndex: number) => {
  moveElementsToInsertionIndexWithParent(elementIds, insertionIndex);
};

const targetParentIsValid = (
  elements: CadElement[],
  movingRootIds: Set<ElementId>,
  targetParentGroupId: ElementId | null | undefined
) => {
  if (targetParentGroupId === undefined || targetParentGroupId === null) return true;
  const targetParent = elements.find((element) => element.id === targetParentGroupId);
  if (!targetParent || !isGroupElement(targetParent)) return false;
  for (const movingId of movingRootIds) {
    if (movingId === targetParentGroupId) return false;
    if (descendantIdsForGroup(elements, movingId).includes(targetParentGroupId)) return false;
  }
  return true;
};

const applyElementsToInsertionIndexWithParent = (
  elementIds: ElementId[],
  insertionIndex: number,
  targetParentGroupId?: ElementId | null
) => {
  const { elements, evaluationLimitIndex } = useCadDocumentStore.getState();
  const { selectedElementId, selectionAnchorElementId } = useCadUiStore.getState();
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const movingRootIds = new Set(
    elements
      .filter(
        (element) =>
          elementIds.includes(element.id) && !hasSelectedAncestor(element, elementsById, new Set(elementIds))
      )
      .map((element) => element.id)
  );
  if (!targetParentIsValid(elements, movingRootIds, targetParentGroupId)) return;

  const expandedElementIds = elementIds.flatMap((id) => subtreeIdsForElement(elements, id));
  const change = moveDocumentElementsToInsertionIndex({
    elements,
    elementIds: expandedElementIds,
    insertionIndex,
    selectedElementId,
    selectionAnchorElementId,
    evaluationLimitIndex
  });
  if (!change && targetParentGroupId === undefined) return;

  const orderedElements = change?.elements ?? elements;
  const movingIndexes = orderedElements
    .map((element, index) => (expandedElementIds.includes(element.id) ? index : -1))
    .filter((index) => index >= 0);
  const firstMovingIndex = movingIndexes[0] ?? -1;
  const lastMovingIndex = movingIndexes.at(-1) ?? -1;
  const orderedElementsById = new Map(orderedElements.map((element) => [element.id, element]));
  const branchContext = [orderedElements[firstMovingIndex - 1], orderedElements[lastMovingIndex + 1]]
    .flatMap((neighbor) => {
      if (!neighbor?.parentGroupId) return [];
      const parent = orderedElementsById.get(neighbor.parentGroupId);
      return parent && isConditionalGroupElement(parent)
        ? [{ parentId: parent.id, branch: neighbor.conditionalBranch ?? ("then" as const) }]
        : [];
    })[0];
  const movingRoots = orderedElements.filter((element) => movingRootIds.has(element.id));
  const nextElements =
    targetParentGroupId === undefined &&
    branchContext &&
    movingRoots.length > 0 &&
    movingRoots.every((element) => element.parentGroupId === branchContext.parentId)
      ? orderedElements.map((element) =>
          movingRootIds.has(element.id)
            ? { ...element, conditionalBranch: branchContext.branch }
            : element
        )
      : targetParentGroupId !== undefined
        ? orderedElements.map((element) =>
            movingRootIds.has(element.id)
              ? {
                  ...element,
                  parentGroupId: targetParentGroupId ?? undefined,
                  conditionalBranch: undefined
                }
              : element
          )
        : orderedElements;

  useCadUiStore.getState().setCommandErrorMessage(null);
  const selection = change ?? {
    selectedElementId,
    selectedElementIds: elementIds,
    selectionAnchorElementId: selectionAnchorElementId ?? elementIds[0] ?? null
  };
  commitDocumentChangeAndSelect(
    {
      evaluationLimitIndex: change?.evaluationLimitIndex,
      elements: nextElements
    },
    selection
  );
};

export const moveElementsToInsertionIndexWithParent = (
  elementIds: ElementId[],
  insertionIndex: number,
  targetParentGroupId?: ElementId | null
) => {
  if (refuseCanvasSelectionMutation() || elementIds.some(id => refuseCanvasSelectionMutation(id))) return false;
  return applyElementsToInsertionIndexWithParent(elementIds, insertionIndex, targetParentGroupId);
};

export const moveSelectedElementsByOffset = (direction: -1 | 1, context?: CommandContext) => {
  const document = useCadDocumentStore.getState();
  const { elements } = document;
  const source = sourceEditSession.consumeFoldedSourceMove(context, direction);
  if (source) {
    if (document.sourceRevision !== source.sourceRevision || document.sourceText !== source.sourceText ||
        document.docText !== source.sourceText || !document.doc.statementMap.byElementId.has(source.elementId) ||
        !source.isCurrent()) return false;
  } else if (refuseCanvasSelectionMutation()) return false;

  const ids = source ? [source.elementId] : getSelectedElementIds();
  const indexes = selectedIndexes(elements, ids.flatMap(id => subtreeIdsForElement(elements, id)));
  const first = indexes[0];
  const last = indexes.at(-1);
  if (first === undefined || last === undefined || (direction === -1 ? first === 0 : last === elements.length - 1)) return;
  if (source && !source.isCurrent()) return false;
  return applyElementsToInsertionIndexWithParent(ids, direction === -1 ? first - 1 : last + 2);
};

export const moveElementToInsertionIndex = (
  elementId: ElementId,
  insertionIndex: number,
  targetParentGroupId?: ElementId | null
) => {
  if (refuseCanvasSelectionMutation(elementId)) return false;
  const { elements } = useCadDocumentStore.getState();
  const { selectedElementIds } = useCadUiStore.getState();
  const elementIds = selectedElementIds.includes(elementId) ? selectedElementIds : [elementId];
  if (selectedElementIds.includes(elementId) || elements.some((element) => element.id === elementId)) {
    moveElementsToInsertionIndexWithParent(elementIds, insertionIndex, targetParentGroupId);
  }
};

export const setEvaluationLimitIndex = (evaluationLimitIndex: number) => {
  const { elements, evaluationLimitIndex: currentIndex } = useCadDocumentStore.getState();
  const nextIndex = clampEvaluationLimitIndex(elements, evaluationLimitIndex);
  // No explicit boundary means full evaluation. Moving an implicit boundary
  // to the end must not materialize a new source marker or an Undo entry.
  if (currentIndex === undefined && nextIndex === elements.length) return;
  if (currentIndex === nextIndex) return;
  useCadDocumentStore.getState().commitDocumentChange({ evaluationLimitIndex: nextIndex });
};

export const moveEvaluationDividerByOffset = (offset: number) => {
  const { elements, evaluationLimitIndex } = useCadDocumentStore.getState();
  setEvaluationLimitIndex(clampEvaluationLimitIndex(elements, evaluationLimitIndex) + offset);
};

export const moveEvaluationDividerToSelectedElement = () => {
  const { elements } = useCadDocumentStore.getState();
  const { selectedElementId } = useCadUiStore.getState();
  const selectedIndex = elements.findIndex((element) => element.id === selectedElementId);
  if (selectedIndex < 0) return;
  setEvaluationLimitIndex(selectedIndex + 1);
};

export const moveEvaluationDividerToEnd = () => {
  const { elements } = useCadDocumentStore.getState();
  setEvaluationLimitIndex(elements.length);
};

const hasSelectedAncestor = (
  element: CadElement,
  elementsById: Map<ElementId, CadElement>,
  selectedIds: Set<ElementId>
) => {
  let parentId = element.parentGroupId;
  while (parentId) {
    if (selectedIds.has(parentId)) return true;
    parentId = elementsById.get(parentId)?.parentGroupId;
  }
  return false;
};

export const groupSelectedElements = (context?: CommandContext) => {
  if (refuseCanvasSelectionMutation()) return false;
  const { elements, evaluationLimitIndex } = useCadDocumentStore.getState();
  const selectedIds = new Set(getSelectedElementIds());
  if (selectedIds.size === 0) return;

  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const selectedTopLevelElements = elements.filter(
    (element) => selectedIds.has(element.id) && !hasSelectedAncestor(element, elementsById, selectedIds)
  );
  if (selectedTopLevelElements.length === 0) return;

  const firstIndex = elements.findIndex((element) => element.id === selectedTopLevelElements[0].id);
  const parentGroupId = selectedTopLevelElements[0].parentGroupId;
  if (selectedTopLevelElements.some((element) => element.parentGroupId !== parentGroupId)) {
    useCadUiStore
      .getState()
      .setCommandErrorMessage(
        "違う階層の要素はまとめてグループ化できません。ドラッグで同じグループへ入れるか、グループから出してから実行してください。"
      );
    return;
  }

  const group = {
    ...createCadElement("group", elements),
    parentGroupId
  };
  const selectedTopLevelIds = new Set(selectedTopLevelElements.map((element) => element.id));
  const nextElements = [
    ...elements.slice(0, firstIndex),
    group,
    ...elements.slice(firstIndex).map((element) =>
      selectedTopLevelIds.has(element.id)
        ? { ...element, parentGroupId: group.id }
        : element
    )
  ];

  commitDocumentChangeAndSelect({
    elements: nextElements,
    evaluationLimitIndex: adjustEvaluationLimitForInsertion({
      elements,
      evaluationLimitIndex,
      insertionIndex: firstIndex,
      insertedCount: 1
    })
  }, {
    selectedElementId: group.id,
    selectedElementIds: [group.id],
    selectionAnchorElementId: group.id
  });
  useCadUiStore.getState().setCommandErrorMessage(null);
  focusCanvasAfterCreation(context);
};

export const ungroupSelectedGroup = () => {
  if (refuseCanvasSelectionMutation()) return false;
  const selectedElement = getSelectedElement();
  if (!selectedElement || selectedElement.type !== "group") return;

  const { elements, evaluationLimitIndex } = useCadDocumentStore.getState();
  const childIds = new Set(descendantIdsForGroup(elements, selectedElement.id));
  const directChildIds = new Set(
    elements
      .filter((element) => element.parentGroupId === selectedElement.id)
      .map((element) => element.id)
  );
  const nextElements = elements
    .filter((element) => element.id !== selectedElement.id)
    .map((element) =>
      directChildIds.has(element.id)
        ? { ...element, parentGroupId: selectedElement.parentGroupId }
        : element
    );
  const nextSelectedIds = [...childIds].filter((id) =>
    nextElements.some((element) => element.id === id)
  );

  commitDocumentChangeAndSelect({
    elements: nextElements,
    evaluationLimitIndex: adjustEvaluationLimitForDeletion({
      elements,
      evaluationLimitIndex,
      deletedIds: new Set([selectedElement.id])
    })
  }, {
    selectedElementId: nextSelectedIds[0] ?? null,
    selectedElementIds: nextSelectedIds,
    selectionAnchorElementId: nextSelectedIds[0] ?? null
  });
};

export const toggleGroupExpanded = (elementId?: ElementId) => {
  const { elements } = useCadDocumentStore.getState();
  const { selectedElementId } = useCadUiStore.getState();
  const targetId = elementId ?? selectedElementId ?? undefined;
  const target = targetId ? elements.find((element) => element.id === targetId) : null;
  if (!target || !isGroupElement(target)) return;
  useCadUiStore.getState().toggleGroupExpanded(target.id);
};

export const indentSelectedElements = () => {
  if (refuseCanvasSelectionMutation()) return false;
  const { elements } = useCadDocumentStore.getState();
  const selectedIds = new Set(getSelectedElementIds());
  if (selectedIds.size === 0) return;

  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const selectedTopLevel = elements.filter(
    (element) => selectedIds.has(element.id) && !hasSelectedAncestor(element, elementsById, selectedIds)
  );
  if (selectedTopLevel.length === 0) return;

  const targetGroup = nearestPreviousGroup(elements, selectedTopLevel[0].id);
  if (!targetGroup) return;
  const selectedTopLevelIds = new Set(selectedTopLevel.map((element) => element.id));

  useCadDocumentStore.getState().commitDocumentChange({
    elements: elements.map((element) =>
      selectedTopLevelIds.has(element.id) ? { ...element, parentGroupId: targetGroup.id } : element
    )
  });
};

export const outdentSelectedElements = () => {
  if (refuseCanvasSelectionMutation()) return false;
  const { elements } = useCadDocumentStore.getState();
  const selectedIds = new Set(getSelectedElementIds());
  if (selectedIds.size === 0) return;

  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const selectedTopLevel = elements.filter(
    (element) => selectedIds.has(element.id) && !hasSelectedAncestor(element, elementsById, selectedIds)
  );
  if (selectedTopLevel.length === 0) return;

  const firstParentId = selectedTopLevel[0].parentGroupId;
  const firstParent = firstParentId ? elementsById.get(firstParentId) : null;
  if (!firstParent || !isGroupElement(firstParent)) return;
  const selectedTopLevelIds = new Set(selectedTopLevel.map((element) => element.id));

  commitDocumentChangeAndSelect({
    elements: elements.map((element) =>
      selectedTopLevelIds.has(element.id)
        ? { ...element, parentGroupId: firstParent.parentGroupId }
        : element
    )
  }, {
    selectionAnchorElementId: selectedTopLevel[0].id
  });
  useCadUiStore.getState().setGroupFold(firstParent.id, { expanded: true });
};

export const selectParentGroup = () => {
  const selected = getSelectedElement();
  if (!selected?.parentGroupId) return;
  selectElement(selected.parentGroupId);
};

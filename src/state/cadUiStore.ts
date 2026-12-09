import { create } from "zustand";
import type { GeneratedCanvasSelection, GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import type { CommandRibbonSettings } from "../commandRibbons/commandRibbonSettings";
import type { NumericMeasurementKey } from "@nuinuicad/nui-language";
import type { ShortcutSettings } from "../keyboard/shortcutTypes";
import type { ParameterKey } from "@nuinuicad/nui-language";
import { useCadDocumentStore } from "./cadDocumentStore";
import { sourceEditSession } from "../editor/sourceEditSession";
import type { CommandLineSession } from "../commands/commandLineSession";
import type { SourceCreationInsertion } from "../commands/sourceCreationInsertion";
import type {
  CadElement,
  ElementId,
  PointAnchor
} from "../types/geometry";
import { isGroupExpanded } from "@nuinuicad/nui-language";
import type { FoldTarget, GroupFoldById, GroupFoldState } from "@nuinuicad/nui-language";
import type { BindingId } from "@nuinuicad/nui-language";
import type { ModuleSemanticTarget } from "@nuinuicad/nui-language";
import {
  matchingPickModeSessionForTargets,
  type PickModeSelectionCardinality,
  type PickModeSession
} from "../model/pickModeSession";
import {
  panViewportByScreenDelta,
  zoomViewportAt,
  type Viewport
} from "../geometry/viewport";

let nextCommandErrorEventId = 1;

export type MeasurementInsertMode = "distance" | "angle" | "lineDistance";
export type MeasurementPointSlot = "point1" | "point2";
export type MeasurementPickSlot = MeasurementPointSlot | "line";

export type ActivePointPickTarget = {
  elementId: ElementId;
  parameterKey: ParameterKey;
  /** Document index the picked reference will be inserted at when `elementId`
   * is a virtual target that is not in the document yet (future command-line
   * creation). Candidates must precede this index. */
  insertionIndex?: number;
  /** Present only while editing a pointReferenceList; changes remain uncommitted until finish. */
  selectionCardinality?: PickModeSelectionCardinality;
  measurementSlot?: MeasurementPointSlot;
  nextParameterKey?: ParameterKey;
  pickFlow?: "lineEndpointPair" | "lineAndPoint" | "endpointPair" | "endpointAndPoint";
};

export type ActiveNumericReferencePickTarget = {
  elementId: ElementId;
  parameterKey: ParameterKey;
  /** See ActivePointPickTarget.insertionIndex. */
  insertionIndex?: number;
  mode: "replace" | "insert";
  property: NumericMeasurementKey;
  displayedExpression?: string;
  selectionStart?: number | null;
  selectionEnd?: number | null;
};

export type ActiveLinePickTarget = {
  elementId: ElementId;
  parameterKey: ParameterKey;
  /** See ActivePointPickTarget.insertionIndex. */
  insertionIndex?: number;
  /** Present only while editing a lineReferenceList; changes remain uncommitted until finish. */
  selectionCardinality?: PickModeSelectionCardinality;
  measurementSlot?: "line";
  nextPointParameterKey?: ParameterKey;
  pickFlow?: "lineAndPoint";
};

export type ActiveMeasurementInsertTarget = {
  elementId: ElementId;
  parameterKey: ParameterKey;
  mode: MeasurementInsertMode;
  point1Anchor: PointAnchor | null;
  point2Anchor: PointAnchor | null;
  lineId: ElementId | null;
  displayedExpression: string;
  selectionStart: number | null;
  selectionEnd: number | null;
};

export type ActivePickCursor = {
  elementId: ElementId;
  optionIndex: number;
};

export type CanvasViewport = Viewport;

export type ReferenceHelperPosition = {
  x: number;
  y: number;
};

export type PendingImageImport = {
  sourcePath: string;
  displayName: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  detectedDpi: number | null;
  sourceDpi: number;
  targetPixelsPerMm: number;
  sourceInsertion: SourceCreationInsertion | null;
  error: string | null;
};

export const DEFAULT_CANVAS_VIEWPORT: CanvasViewport = {
  panX: 0,
  panY: 0,
  zoom: 1
};

export const MIN_CANVAS_ZOOM = 0.1;
export const MAX_CANVAS_ZOOM = 20;
export const DEFAULT_REFERENCE_HELPER_POSITION: ReferenceHelperPosition = {
  x: 24,
  y: 72
};

const uniqueElementIds = (ids: ElementId[]) => Array.from(new Set(ids));

const currentDocumentElements = () => useCadDocumentStore.getState().elements;

export type CanvasSelectionEligibility = ReadonlySet<ElementId>;

/**
 * A live editor compile may intentionally publish a partial document while a
 * recoverable error (notably missing-attribute-value) is still present. That
 * snapshot is useful for diagnostics/completion, but it is not authoritative
 * enough to prune Canvas selection. The next error-free editor snapshot runs
 * normal reconciliation again, so intentional delete/hidden/disabled changes
 * still clear selection once they are authoritative.
 */
const selectionReconciliationWaitsForEditorRecovery = () => {
  const documentState = useCadDocumentStore.getState();
  if (documentState.sourceUpdate.kind !== "editor") return false;
  return documentState.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    documentState.bindingIssueDiagnostics.some((diagnostic) => diagnostic.severity === "error");
};

/**
 * Projects the authoritative Canvas presentation boundary onto the current
 * element list. Selection fails closed until a Canvas host publishes its
 * first presentation for the current document state.
 */
export const selectionEligibleElementIds = (
  elements: readonly CadElement[],
  canvasEligibility?: CanvasSelectionEligibility
) => {
  const authoritativeEligibility = canvasEligibility ?? useCadUiStore.getState().canvasSelectionEligibleElementIds;
  if (!authoritativeEligibility) return new Set<ElementId>();
  return new Set(elements.filter((element) => authoritativeEligibility.has(element.id)).map((element) => element.id));
};

export const isElementSelectionEligible = (
  elements: readonly CadElement[],
  elementId: ElementId,
  canvasEligibility?: CanvasSelectionEligibility
) => selectionEligibleElementIds(elements, canvasEligibility).has(elementId);

export type CanvasSelectionMember =
  | { kind: "ordinary"; elementId: ElementId }
  | ({ kind: "generated" } & GeneratedCanvasSelection);

export const canvasSelectionMemberId = (member: CanvasSelectionMember) =>
  member.kind === "generated" ? member.generatedElementId : member.elementId;

type OrderedCanvasSelection = {
  canvasMembers: readonly CanvasSelectionMember[];
  canvasPrimaryId: ElementId | null;
  canvasAnchorId: ElementId | null;
};

export type CadElementSelection = Partial<OrderedCanvasSelection> & {
  selectedElementId: ElementId | null;
  selectedElementIds: ElementId[];
  selectionAnchorElementId: ElementId | null;
  generatedSelection?: GeneratedCanvasSelection;
};

/**
 * Single source of truth for which kind of thing is currently selected.
 * Element selection (selectedElementId/selectedElementIds/selectionAnchorElementId)
 * && typed binding selection are mutually exclusive: every setter that
 * changes one side clears the other's fields in the same `set()`, so no
 * consumer (Canvas and the command layer) can observe both as active at
 * once. See setSelectedBindingId / setSelectedElementId et al. below.
 */
export type CadSelectionSubject =
  | { kind: "elements" }
  | { kind: "binding"; bindingId: BindingId }
  | ({ kind: "canvas" } & OrderedCanvasSelection)
  | ({ kind: "generated" } & GeneratedCanvasSelection);

export const canvasSelectionContainsGenerated = (subject: CadSelectionSubject) =>
  subject.kind === "generated" || subject.kind === "canvas";

export const canvasSelectionContainsReadOnly = (
  state: Pick<CadUiState, "selectionSubject" | "selectedElementIds" | "canvasReadOnlyElementIds">,
  explicitElementId?: ElementId
) => canvasSelectionContainsGenerated(state.selectionSubject) ||
  state.selectedElementIds.some(id => state.canvasReadOnlyElementIds?.has(id)) ||
  (explicitElementId !== undefined && state.canvasReadOnlyElementIds?.has(explicitElementId) === true);

export const canvasSelectionMemberCount = (subject: CadSelectionSubject, ordinaryCount: number) =>
  subject.kind === "canvas" ? subject.canvasMembers.length
    : subject.kind === "generated" ? 1
      : subject.kind === "elements" ? ordinaryCount : 0;

export const orderedCanvasSelection = (
  selection: CadElementSelection & { selectionSubject?: CadSelectionSubject }
): OrderedCanvasSelection | undefined => {
  const subject = selection.selectionSubject;
  if (subject?.kind === "canvas") return {
    canvasMembers: subject.canvasMembers,
    canvasPrimaryId: subject.canvasPrimaryId,
    canvasAnchorId: subject.canvasAnchorId
  };
  const generated = subject?.kind === "generated" ? subject : selection.generatedSelection;
  if (generated) return {
    canvasMembers: [{ ...generated, kind: "generated" }],
    canvasPrimaryId: generated.generatedElementId,
    canvasAnchorId: generated.generatedElementId
  };
  return selection.canvasMembers ? {
    canvasMembers: selection.canvasMembers,
    canvasPrimaryId: selection.canvasPrimaryId ?? null,
    canvasAnchorId: selection.canvasAnchorId ?? null
  } : undefined;
};

const reconcileOrderedCanvasSelection = (
  selection: OrderedCanvasSelection,
  ordinaryIds: ReadonlySet<ElementId>,
  generatedEligibility: GeneratedCanvasSelectionIndex | null
): CadElementSelection & { selectionSubject: CadSelectionSubject } => {
  const ids = new Set<ElementId>();
  const members: CanvasSelectionMember[] = [];
  for (const member of selection.canvasMembers) {
    const id = canvasSelectionMemberId(member);
    if (ids.has(id)) continue;
    if (member.kind === "ordinary") {
      if (!ordinaryIds.has(id)) continue;
      members.push(member);
    } else {
      const proof = generatedEligibility?.get(id);
      if (!proof?.visibilityToken || proof.visibilityToken !== member.visibilityToken ||
          proof.frame !== member.frame || proof.generatedElementId !== id) continue;
      members.push({ ...proof, kind: "generated" });
    }
    ids.add(id);
  }
  const first = members[0];
  const fallback = first ? canvasSelectionMemberId(first) : null;
  const primary = selection.canvasPrimaryId !== null && ids.has(selection.canvasPrimaryId)
    ? selection.canvasPrimaryId : fallback;
  const anchor = selection.canvasAnchorId !== null && ids.has(selection.canvasAnchorId)
    ? selection.canvasAnchorId : primary;
  const authored = members.flatMap(member => member.kind === "ordinary" ? [member.elementId] : []);
  const selectedElementId = primary !== null && authored.includes(primary) ? primary : authored[0] ?? null;
  return {
    selectedElementId,
    selectedElementIds: authored,
    selectionAnchorElementId: anchor !== null && authored.includes(anchor) ? anchor : selectedElementId,
    selectionSubject: members.length === 1 && first?.kind === "generated"
      ? first
      : members.some(member => member.kind === "generated")
        ? { kind: "canvas", canvasMembers: members, canvasPrimaryId: primary, canvasAnchorId: anchor }
        : { kind: "elements" }
  };
};

const updateOrderedCanvasSelection = (
  state: CadUiState,
  ordinaryIds: readonly ElementId[],
  generatedEligibility: GeneratedCanvasSelectionIndex | null
) => {
  const selection = orderedCanvasSelection(state);
  if (!selection) return {};
  const next = reconcileOrderedCanvasSelection(selection, new Set(ordinaryIds), generatedEligibility);
  const orderedNext = orderedCanvasSelection(next);
  if (orderedNext && selection.canvasPrimaryId === orderedNext.canvasPrimaryId &&
      selection.canvasAnchorId === orderedNext.canvasAnchorId &&
      selection.canvasMembers.length === orderedNext.canvasMembers.length &&
      selection.canvasMembers.every((member, index) => {
        const other = orderedNext.canvasMembers[index];
        return member.kind === other.kind && canvasSelectionMemberId(member) === canvasSelectionMemberId(other) &&
          (member.kind !== "generated" || (other.kind === "generated" &&
            member.visibilityToken === other.visibilityToken && member.frame === other.frame));
      })) return {};
  return next;
};

const normalizedSelection = (
  elements: readonly CadElement[],
  selection: CadElementSelection,
  canvasEligibility?: CanvasSelectionEligibility
): CadElementSelection => {
  const existingIds = new Set(elements.map((element) => element.id));
  const selectableIds = selectionEligibleElementIds(elements, canvasEligibility);
  const selectedElementIds = uniqueElementIds(selection.selectedElementIds)
    .filter((id) => existingIds.has(id) && selectableIds.has(id));
  const selectedElementId =
    selection.selectedElementId && existingIds.has(selection.selectedElementId) && selectableIds.has(selection.selectedElementId)
      ? selection.selectedElementId
      : selectedElementIds[0] ?? null;
  const normalizedIds =
    selectedElementId && !selectedElementIds.includes(selectedElementId)
      ? [...selectedElementIds, selectedElementId]
      : selectedElementIds;
  const selectionAnchorElementId =
    selection.selectionAnchorElementId &&
    existingIds.has(selection.selectionAnchorElementId) &&
    selectableIds.has(selection.selectionAnchorElementId)
      ? selection.selectionAnchorElementId
      : selectedElementId;
  return {
    selectedElementId,
    selectedElementIds: normalizedIds,
    selectionAnchorElementId
  };
};

const selectionWithExistingElements = (
  elements: readonly CadElement[],
  selection: CadElementSelection
): CadElementSelection => {
  const existingIds = new Set(elements.map((element) => element.id));
  const selectedElementIds = uniqueElementIds(selection.selectedElementIds)
    .filter((id) => existingIds.has(id));
  const selectedElementId =
    selection.selectedElementId && existingIds.has(selection.selectedElementId)
      ? selection.selectedElementId
      : selectedElementIds[0] ?? null;
  const normalizedIds =
    selectedElementId && !selectedElementIds.includes(selectedElementId)
      ? [...selectedElementIds, selectedElementId]
      : selectedElementIds;
  const selectionAnchorElementId =
    selection.selectionAnchorElementId && existingIds.has(selection.selectionAnchorElementId)
      ? selection.selectionAnchorElementId
      : selectedElementId;
  return {
    selectedElementId,
    selectedElementIds: normalizedIds,
    selectionAnchorElementId
  };
};

const selectionHasTargets = (selection: CadElementSelection) =>
  selection.selectedElementId !== null ||
  selection.selectedElementIds.length > 0 ||
  selection.selectionAnchorElementId !== null;

const selectionEqual = (left: CadElementSelection, right: CadElementSelection) =>
  left.selectedElementId === right.selectedElementId &&
  left.selectionAnchorElementId === right.selectionAnchorElementId &&
  left.selectedElementIds.length === right.selectedElementIds.length &&
  left.selectedElementIds.every((id, index) => id === right.selectedElementIds[index]);

const eligibilityEqual = (
  left: CanvasSelectionEligibility | null,
  right: CanvasSelectionEligibility
) => Boolean(left) && left!.size === right.size && [...right].every((id) => left!.has(id));

export type CadUiState = CadElementSelection & {
  /** Which kind of thing selectedElementId/selectedBindingId-style state currently refers to. */
  selectionSubject: CadSelectionSubject;
  /** Primary DSL editor cursor; intentionally independent from Canvas selection. */
  sourceCursorLine: number | null;
  groupFoldById: ReadonlyMap<ElementId, GroupFoldState>;
  activePointPickTarget: ActivePointPickTarget | null;
  activeNumericReferencePickTarget: ActiveNumericReferencePickTarget | null;
  activeLinePickTarget: ActiveLinePickTarget | null;
  activePickModeSession: PickModeSession | null;
  activeMeasurementInsertTarget: ActiveMeasurementInsertTarget | null;
  commandLineSession: CommandLineSession | null;
  activePickCursor: ActivePickCursor | null;
  elementSearchQuery: string;
  elementSearchCursorId: ElementId | null;
  elementSearchPickableOnly: boolean;
  /** Canonical identity-label visibility flags. */
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasPoints: boolean;
  showCanvasDirectionArrows: boolean;
  /** Transient source-layer identities hidden only in the current Canvas session. */
  hiddenCanvasLayerIds: ReadonlySet<string>;
  /** Latest authoritative normal Canvas presentation boundary. */
  canvasSelectionEligibleElementIds: CanvasSelectionEligibility | null;
  generatedCanvasSelectionEligibility: GeneratedCanvasSelectionIndex | null;
  canvasReadOnlyElementIds: ReadonlySet<ElementId> | null;
  showShortcutHelp: boolean;
  showShortcutSettings: boolean;
  showCommandRibbonSettings: boolean;
  renameElementPromptTargetId: ElementId | null;
  renameTypedBindingPromptTargetId: BindingId | null;
  renameModuleSemanticPromptTarget: ModuleSemanticTarget | null;
  commandErrorMessage: string | null;
  commandErrorEvent: { id: number; message: string; alreadyReportedByHost: boolean } | null;
  pendingImageImport: PendingImageImport | null;
  imageImportError: string | null;
  shortcutSettings: ShortcutSettings;
  shortcutSettingsLoading: boolean;
  shortcutSettingsError: string | null;
  commandRibbonSettings: CommandRibbonSettings | null;
  commandRibbonSettingsLoading: boolean;
  commandRibbonSettingsError: string | null;
  showCommandPalette: boolean;
  canvasViewport: CanvasViewport;
  referenceHelperPosition: ReferenceHelperPosition | null;
  setActivePointPickTarget: (activePointPickTarget: ActivePointPickTarget | null) => void;
  setActiveNumericReferencePickTarget: (
    activeNumericReferencePickTarget: ActiveNumericReferencePickTarget | null
  ) => void;
  setActiveLinePickTarget: (activeLinePickTarget: ActiveLinePickTarget | null) => void;
  setActivePickModeSession: (activePickModeSession: PickModeSession | null) => void;
  setActiveMeasurementInsertTarget: (
    activeMeasurementInsertTarget: ActiveMeasurementInsertTarget | null
  ) => void;
  setCommandLineSession: (commandLineSession: CommandLineSession | null) => void;
  /**
   * Replaces a creation session && all in-store pick state atomically. The 4c
   * command layer must first clear pending Canvas pointer intent && pending
   * Source Editor focus reservations, which live outside this store.
   */
  startCommandLineSession: (commandLineSession: CommandLineSession) => void;
  setActivePickCursor: (activePickCursor: ActivePickCursor | null) => void;
  clearPickMode: () => void;
  setElementSearchQuery: (elementSearchQuery: string) => void;
  setElementSearchCursorId: (elementSearchCursorId: ElementId | null) => void;
  setElementSearchPickableOnly: (elementSearchPickableOnly: boolean) => void;
  setShowCanvasPointNames: (showCanvasPointNames: boolean) => void;
  setShowCanvasGeometryNames: (showCanvasGeometryNames: boolean) => void;
  setShowCanvasPoints: (showCanvasPoints: boolean) => void;
  setShowCanvasDirectionArrows: (showCanvasDirectionArrows: boolean) => void;
  toggleCanvasLayerVisibility: (layerId: string) => void;
  resetCanvasLayerVisibility: () => void;
  /** Invalidates the last Canvas presentation snapshot without touching selection. */
  invalidateCanvasSelectionEligibility: () => void;
  setGeneratedCanvasSelectionEligibility: (eligibility: GeneratedCanvasSelectionIndex | null) => void;
  setCanvasSelectionEligibility: (
    elements: readonly CadElement[],
    canvasSelectionEligibleElementIds: CanvasSelectionEligibility,
    canvasReadOnlyElementIds?: ReadonlySet<ElementId>
  ) => void;
  setShowShortcutHelp: (showShortcutHelp: boolean) => void;
  setShowShortcutSettings: (showShortcutSettings: boolean) => void;
  setShowCommandRibbonSettings: (showCommandRibbonSettings: boolean) => void;
  setRenameElementPromptTargetId: (renameElementPromptTargetId: ElementId | null) => void;
  setRenameTypedBindingPromptTargetId: (renameTypedBindingPromptTargetId: BindingId | null) => void;
  setRenameModuleSemanticPromptTarget: (target: ModuleSemanticTarget | null) => void;
  setCommandErrorMessage: (
    commandErrorMessage: string | null,
    options?: { alreadyReportedByHost?: boolean }
  ) => void;
  setPendingImageImport: (pendingImageImport: PendingImageImport | null) => void;
  setImageImportError: (imageImportError: string | null) => void;
  setShortcutSettings: (shortcutSettings: ShortcutSettings) => void;
  setShortcutSettingsLoading: (shortcutSettingsLoading: boolean) => void;
  setShortcutSettingsError: (shortcutSettingsError: string | null) => void;
  setCommandRibbonSettings: (commandRibbonSettings: CommandRibbonSettings | null) => void;
  setCommandRibbonSettingsLoading: (commandRibbonSettingsLoading: boolean) => void;
  setCommandRibbonSettingsError: (commandRibbonSettingsError: string | null) => void;
  setShowCommandPalette: (showCommandPalette: boolean) => void;
  setCanvasViewport: (canvasViewport: CanvasViewport) => void;
  panCanvasViewport: (dx: number, dy: number) => void;
  zoomCanvasViewportAt: (
    zoomFactor: number,
    anchor?: { x: number; y: number; width: number; height: number }
  ) => void;
  resetCanvasViewport: () => void;
  setReferenceHelperPosition: (referenceHelperPosition: ReferenceHelperPosition) => void;
  /** Updates one presentation branch without changing document semantics. */
  setFoldTargetExpanded: (target: FoldTarget, expanded: boolean) => void;
  /** Batches many targets into a single groupFoldById update (one subscription notification). */
  setFoldTargetsExpanded: (targets: readonly FoldTarget[], expanded: boolean) => void;
  setGroupFold: (id: ElementId, patch: GroupFoldState) => void;
  /** Replaces the whole map, so a newly loaded document never inherits fold
   * entries keyed by an element id that happens to repeat across documents. */
  replaceGroupFoldById: (groupFoldById: GroupFoldById) => void;
  toggleGroupExpanded: (id: ElementId) => void;
  toggleElseExpanded: (id: ElementId) => void;
  pruneGroupFold: (existingIds: ReadonlySet<ElementId>) => void;
  setSelectedElementId: (id: ElementId | null) => void;
  setSelectedElementIds: (ids: ElementId[], primaryId?: ElementId | null) => void;
  setSelectedElementRange: (anchorId: ElementId, targetId: ElementId) => void;
  /** Clears element fields while preserving a typed binding as the active subject. */
  clearElementSelection: () => void;
  /** Selects a typed const binding as the current subject, clearing any active element selection. */
  setSelectedBindingId: (bindingId: BindingId) => void;
  setSourceCursorLine: (sourceCursorLine: number | null) => void;
  applySelection: (
    elements: readonly CadElement[],
    selection: CadElementSelection,
    canvasEligibility?: CanvasSelectionEligibility
  ) => void;
  reconcileSelectionWithElements: (
    elements: CadElement[],
    canvasSelectionEligibleElementIds?: CanvasSelectionEligibility
  ) => void;
};

export const initialCadUiState = (): Omit<
  CadUiState,
  | "setActivePointPickTarget"
  | "setActiveNumericReferencePickTarget"
  | "setActiveLinePickTarget"
  | "setActivePickModeSession"
  | "setActiveMeasurementInsertTarget"
  | "setCommandLineSession"
  | "startCommandLineSession"
  | "setActivePickCursor"
  | "clearPickMode"
  | "setElementSearchQuery"
  | "setElementSearchCursorId"
  | "setElementSearchPickableOnly"
  | "setShowCanvasPointNames"
  | "setShowCanvasGeometryNames"
  | "setShowCanvasPoints"
  | "setShowCanvasDirectionArrows"
  | "toggleCanvasLayerVisibility"
  | "resetCanvasLayerVisibility"
  | "invalidateCanvasSelectionEligibility"
  | "setCanvasSelectionEligibility"
  | "setGeneratedCanvasSelectionEligibility"
  | "setShowShortcutHelp"
  | "setShowShortcutSettings"
  | "setShowCommandRibbonSettings"
  | "setRenameElementPromptTargetId"
  | "setRenameTypedBindingPromptTargetId"
  | "setRenameModuleSemanticPromptTarget"
  | "setCommandErrorMessage"
  | "setPendingImageImport"
  | "setImageImportError"
  | "setShortcutSettings"
  | "setShortcutSettingsLoading"
  | "setShortcutSettingsError"
  | "setCommandRibbonSettings"
  | "setCommandRibbonSettingsLoading"
  | "setCommandRibbonSettingsError"
  | "setShowCommandPalette"
  | "setCanvasViewport"
  | "panCanvasViewport"
  | "zoomCanvasViewportAt"
  | "resetCanvasViewport"
  | "setReferenceHelperPosition"
  | "setFoldTargetExpanded"
  | "setFoldTargetsExpanded"
  | "setGroupFold"
  | "replaceGroupFoldById"
  | "toggleGroupExpanded"
  | "toggleElseExpanded"
  | "pruneGroupFold"
  | "setSelectedElementId"
  | "setSelectedElementIds"
  | "setSelectedElementRange"
  | "clearElementSelection"
  | "setSelectedBindingId"
  | "setSourceCursorLine"
  | "applySelection"
  | "reconcileSelectionWithElements"
> => ({
  selectedElementId: null,
  selectedElementIds: [],
  selectionAnchorElementId: null,
  selectionSubject: { kind: "elements" },
  sourceCursorLine: null,
  groupFoldById: new Map(),
  activePointPickTarget: null,
  activeNumericReferencePickTarget: null,
  activeLinePickTarget: null,
  activePickModeSession: null,
  activeMeasurementInsertTarget: null,
  commandLineSession: null,
  activePickCursor: null,
  elementSearchQuery: "",
  elementSearchCursorId: null,
  elementSearchPickableOnly: false,
  showCanvasPointNames: true,
  showCanvasGeometryNames: false,
  showCanvasPoints: true,
  showCanvasDirectionArrows: false,
  hiddenCanvasLayerIds: new Set(),
  canvasSelectionEligibleElementIds: null,
  generatedCanvasSelectionEligibility: null,
  canvasReadOnlyElementIds: null,
  showShortcutHelp: false,
  showShortcutSettings: false,
  showCommandRibbonSettings: false,
  renameElementPromptTargetId: null,
  renameTypedBindingPromptTargetId: null,
  renameModuleSemanticPromptTarget: null,
  commandErrorMessage: null,
  commandErrorEvent: null,
  pendingImageImport: null,
  imageImportError: null,
  shortcutSettings: { version: 1, overrides: [] },
  shortcutSettingsLoading: false,
  shortcutSettingsError: null,
  commandRibbonSettings: null,
  commandRibbonSettingsLoading: false,
  commandRibbonSettingsError: null,
  showCommandPalette: false,
  canvasViewport: DEFAULT_CANVAS_VIEWPORT,
  referenceHelperPosition: null,
});

const isFinitePositive = (value: number): boolean => Number.isFinite(value) && value > 0;

const normalizeCanvasZoom = (zoom: number): number | null =>
  isFinitePositive(zoom) ? zoom : null;

export const useCadUiStore = create<CadUiState>((set, get) => ({
  ...initialCadUiState(),
  setActivePointPickTarget: (activePointPickTarget) =>
    set((state) => ({
      activePointPickTarget,
      activePickModeSession: matchingPickModeSessionForTargets(state.activePickModeSession, {
        point: activePointPickTarget,
        numericReference: state.activeNumericReferencePickTarget,
        line: state.activeLinePickTarget
      }),
      activePickCursor: null
    })),
  setActiveNumericReferencePickTarget: (activeNumericReferencePickTarget) =>
    set((state) => ({
      activeNumericReferencePickTarget,
      activePickModeSession: matchingPickModeSessionForTargets(state.activePickModeSession, {
        point: state.activePointPickTarget,
        numericReference: activeNumericReferencePickTarget,
        line: state.activeLinePickTarget
      }),
      activePickCursor: null
    })),
  setActiveLinePickTarget: (activeLinePickTarget) =>
    set((state) => ({
      activeLinePickTarget,
      activePickModeSession: matchingPickModeSessionForTargets(state.activePickModeSession, {
        point: state.activePointPickTarget,
        numericReference: state.activeNumericReferencePickTarget,
        line: activeLinePickTarget
      }),
      activePickCursor: null
    })),
  setActivePickModeSession: (activePickModeSession) =>
    set((state) => ({
      activePickModeSession: matchingPickModeSessionForTargets(activePickModeSession, {
        point: state.activePointPickTarget,
        numericReference: state.activeNumericReferencePickTarget,
        line: state.activeLinePickTarget
      })
    })),
  setActiveMeasurementInsertTarget: (activeMeasurementInsertTarget) =>
    set({ activeMeasurementInsertTarget }),
  setCommandLineSession: (commandLineSession) => {
    if (commandLineSession === null && get().commandLineSession) {
      useCadDocumentStore.getState().clearPreviewDocumentChange();
    }
    set({ commandLineSession });
  },
  startCommandLineSession: (commandLineSession) => {
    if (get().commandLineSession) useCadDocumentStore.getState().clearPreviewDocumentChange();
    set({
      activePointPickTarget: null,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: null,
      activePickModeSession: null,
      activeMeasurementInsertTarget: null,
      activePickCursor: null,
      commandLineSession
    });
  },
  setActivePickCursor: (activePickCursor) => set({ activePickCursor }),
  // activeMeasurementInsertTarget is deliberately NOT cleared ,here: it is the
  // Source Editor's accumulated measurement-insert state, && selection changes
  // (clearTransientSelectionUi) && rejected commits route through this without
  // meaning to abandon a measurement in progress. Only an explicit creation-
  // session replacement (startCommandLineSession above) resets it.
  clearPickMode: () => {
    if (get().commandLineSession) useCadDocumentStore.getState().clearPreviewDocumentChange();
    set({
      activePointPickTarget: null,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: null,
      activePickModeSession: null,
      activePickCursor: null,
      commandLineSession: null
    });
  },
  setElementSearchQuery: (elementSearchQuery) =>
    set({ elementSearchQuery, elementSearchCursorId: null }),
  setElementSearchCursorId: (elementSearchCursorId) => set({ elementSearchCursorId }),
  setElementSearchPickableOnly: (elementSearchPickableOnly) =>
    set({ elementSearchPickableOnly, elementSearchCursorId: null }),
  setShowCanvasPointNames: (showCanvasPointNames) => set({ showCanvasPointNames }),
  setShowCanvasGeometryNames: (showCanvasGeometryNames) => set({ showCanvasGeometryNames }),
  setShowCanvasPoints: (showCanvasPoints) =>
    set((state) => state.showCanvasPoints === showCanvasPoints
      ? {}
      : { showCanvasPoints, canvasSelectionEligibleElementIds: null }),
  setShowCanvasDirectionArrows: (showCanvasDirectionArrows) => set({ showCanvasDirectionArrows }),
  toggleCanvasLayerVisibility: (layerId) =>
    set((state) => {
      const hiddenCanvasLayerIds = new Set(state.hiddenCanvasLayerIds);
      if (hiddenCanvasLayerIds.has(layerId)) hiddenCanvasLayerIds.delete(layerId);
      else hiddenCanvasLayerIds.add(layerId);
      return { hiddenCanvasLayerIds, canvasSelectionEligibleElementIds: null };
    }),
  resetCanvasLayerVisibility: () =>
    set((state) => state.hiddenCanvasLayerIds.size === 0 && state.canvasSelectionEligibleElementIds === null
      ? {}
      : { hiddenCanvasLayerIds: new Set(), canvasSelectionEligibleElementIds: null }),
  invalidateCanvasSelectionEligibility: () =>
    set((state) => state.canvasSelectionEligibleElementIds === null && state.generatedCanvasSelectionEligibility === null
      ? {}
      : {
          canvasSelectionEligibleElementIds: null,
          generatedCanvasSelectionEligibility: null,
          ...updateOrderedCanvasSelection(state, state.selectedElementIds, null)
        }),
  setGeneratedCanvasSelectionEligibility: (presentation) =>
    set((state) => {
      const previous = state.generatedCanvasSelectionEligibility;
      if (presentation === null && previous === null) return {};
      const generatedCanvasSelectionEligibility = presentation === null ? null : new Map(
        [...presentation].map(([id, proof]) => {
          const oldProof = previous?.get(id);
          // Reuse the proof only if it stayed visible in the exact frame.
          return [id, oldProof?.frame === proof.frame ? oldProof : { ...proof, visibilityToken: {} }] as const;
        })
      );
      return {
        generatedCanvasSelectionEligibility,
        ...updateOrderedCanvasSelection(state, state.selectedElementIds, generatedCanvasSelectionEligibility)
      };
    }),
  setCanvasSelectionEligibility: (elements, canvasSelectionEligibleElementIds, canvasReadOnlyElementIds) =>
    set((state) => {
      const nextEligibility = new Set(canvasSelectionEligibleElementIds);
      const currentSelection = {
        selectedElementId: state.selectedElementId,
        selectedElementIds: state.selectedElementIds,
        selectionAnchorElementId: state.selectionAnchorElementId
      };
      const nextSelection = state.selectionSubject.kind === "binding" || selectionReconciliationWaitsForEditorRecovery()
        ? currentSelection
        : normalizedSelection(elements, currentSelection, nextEligibility);
      const eligibilityUnchanged = eligibilityEqual(state.canvasSelectionEligibleElementIds, nextEligibility);
      const readOnly = canvasReadOnlyElementIds ?? null;
      const readOnlyUnchanged = state.canvasReadOnlyElementIds === readOnly ||
        (readOnly !== null && eligibilityEqual(state.canvasReadOnlyElementIds, readOnly));
      if (eligibilityUnchanged && readOnlyUnchanged && selectionEqual(currentSelection, nextSelection)) return {};
      return {
        ...(readOnlyUnchanged ? {} : { canvasReadOnlyElementIds: readOnly }),
        canvasSelectionEligibleElementIds: eligibilityUnchanged
          ? state.canvasSelectionEligibleElementIds!
          : nextEligibility,
        ...(selectionEqual(currentSelection, nextSelection) ? {} : {
          ...nextSelection,
          ...updateOrderedCanvasSelection(state, nextSelection.selectedElementIds, state.generatedCanvasSelectionEligibility)
        })
      };
    }),
  setShowShortcutHelp: (showShortcutHelp) => set({ showShortcutHelp }),
  setShowShortcutSettings: (showShortcutSettings) => set({ showShortcutSettings }),
  setShowCommandRibbonSettings: (showCommandRibbonSettings) =>
    set({ showCommandRibbonSettings }),
  setRenameElementPromptTargetId: (renameElementPromptTargetId) => set({ renameElementPromptTargetId }),
  setRenameTypedBindingPromptTargetId: (renameTypedBindingPromptTargetId) => set({ renameTypedBindingPromptTargetId }),
  setRenameModuleSemanticPromptTarget: (renameModuleSemanticPromptTarget) => set({ renameModuleSemanticPromptTarget }),
  setCommandErrorMessage: (commandErrorMessage, options) => set({
    commandErrorMessage,
    commandErrorEvent: commandErrorMessage === null
      ? null
      : {
          id: nextCommandErrorEventId++,
          message: commandErrorMessage,
          alreadyReportedByHost: options?.alreadyReportedByHost === true
        }
  }),
  setPendingImageImport: (pendingImageImport) => set({ pendingImageImport }),
  setImageImportError: (imageImportError) => set({ imageImportError }),
  setShortcutSettings: (shortcutSettings) => set({ shortcutSettings }),
  setShortcutSettingsLoading: (shortcutSettingsLoading) => set({ shortcutSettingsLoading }),
  setShortcutSettingsError: (shortcutSettingsError) => set({ shortcutSettingsError }),
  setCommandRibbonSettings: (commandRibbonSettings) => set({ commandRibbonSettings }),
  setCommandRibbonSettingsLoading: (commandRibbonSettingsLoading) =>
    set({ commandRibbonSettingsLoading }),
  setCommandRibbonSettingsError: (commandRibbonSettingsError) =>
    set({ commandRibbonSettingsError }),
  setShowCommandPalette: (showCommandPalette) => set({ showCommandPalette }),
  setCanvasViewport: (canvasViewport) =>
    set(() => {
      if (!isFinitePositive(canvasViewport.zoom) || !Number.isFinite(canvasViewport.panX) || !Number.isFinite(canvasViewport.panY)) {
        return {};
      }
      return { canvasViewport };
    }),
  panCanvasViewport: (dx, dy) =>
    set((state) => ({
      canvasViewport: panViewportByScreenDelta(state.canvasViewport, dx, dy)
    })),
  zoomCanvasViewportAt: (zoomFactor, anchor) =>
    set((state) => {
      const canvasViewport = zoomViewportAt(state.canvasViewport, zoomFactor, anchor, normalizeCanvasZoom);
      return canvasViewport === state.canvasViewport ? {} : { canvasViewport };
    }),
  resetCanvasViewport: () => set({ canvasViewport: DEFAULT_CANVAS_VIEWPORT }),
  setReferenceHelperPosition: (referenceHelperPosition) =>
    set({
      referenceHelperPosition: {
        x: Math.round(referenceHelperPosition.x),
        y: Math.round(referenceHelperPosition.y)
      }
    }),
  setFoldTargetExpanded: (target, expanded) =>
    set((state) => {
      const previous = state.groupFoldById.get(target.elementId) ?? {};
      const patch = target.branch === "statement"
        ? { statementExpanded: expanded }
        : target.branch === "primary"
          ? { expanded }
          : { elseExpanded: expanded };
      const next = { ...previous, ...patch };
      if (
        previous.expanded === next.expanded &&
        previous.elseExpanded === next.elseExpanded &&
        previous.statementExpanded === next.statementExpanded
      ) return {};
      const groupFoldById = new Map(state.groupFoldById);
      groupFoldById.set(target.elementId, next);
      return { groupFoldById };
    }),
  setFoldTargetsExpanded: (targets, expanded) =>
    set((state) => {
      const groupFoldById = new Map(state.groupFoldById);
      let changed = false;
      for (const target of targets) {
        const previous = groupFoldById.get(target.elementId) ?? {};
        const patch = target.branch === "statement"
          ? { statementExpanded: expanded }
          : target.branch === "primary"
            ? { expanded }
            : { elseExpanded: expanded };
        const next = { ...previous, ...patch };
        if (
          previous.expanded === next.expanded &&
          previous.elseExpanded === next.elseExpanded &&
          previous.statementExpanded === next.statementExpanded
        ) continue;
        groupFoldById.set(target.elementId, next);
        changed = true;
      }
      return changed ? { groupFoldById } : {};
    }),
  setGroupFold: (id, patch) =>
    set((state) => {
      const previous = state.groupFoldById.get(id) ?? {};
      const next = { ...previous, ...patch };
      if (
        previous.expanded === next.expanded &&
        previous.elseExpanded === next.elseExpanded &&
        previous.statementExpanded === next.statementExpanded
      ) return {};
      const groupFoldById = new Map(state.groupFoldById);
      groupFoldById.set(id, next);
      return { groupFoldById };
    }),
  replaceGroupFoldById: (groupFoldById) => set(() => ({ groupFoldById: new Map(groupFoldById) })),
  toggleGroupExpanded: (id) =>
    set((state) => {
      const previous = state.groupFoldById.get(id) ?? {};
      const groupFoldById = new Map(state.groupFoldById);
      groupFoldById.set(id, { ...previous, expanded: !isGroupExpanded(id, state.groupFoldById) });
      return { groupFoldById };
    }),
  toggleElseExpanded: (id) =>
    set((state) => {
      const previous = state.groupFoldById.get(id) ?? {};
      const groupFoldById = new Map(state.groupFoldById);
      groupFoldById.set(id, { ...previous, elseExpanded: !(previous.elseExpanded ?? true) });
      return { groupFoldById };
    }),
  pruneGroupFold: (existingIds) =>
    set((state) => {
      const groupFoldById = new Map(
        [...state.groupFoldById].filter(([id]) => existingIds.has(id))
      );
      return groupFoldById.size === state.groupFoldById.size ? {} : { groupFoldById };
    }),
  applySelection: (elements, selection, canvasEligibility) =>
    set((state) => {
      const ordered = orderedCanvasSelection(selection);
      if (ordered) {
        return reconcileOrderedCanvasSelection(ordered, selectionEligibleElementIds(elements, canvasEligibility),
          state.generatedCanvasSelectionEligibility);
      }
      if (selectionHasTargets(selection) &&
        canvasEligibility === undefined && state.canvasSelectionEligibleElementIds === null) return {};
      return {
        ...normalizedSelection(elements, selection, canvasEligibility),
        selectionSubject: { kind: "elements" }
      };
    }),
  reconcileSelectionWithElements: (elements, canvasSelectionEligibleElementIds) =>
    set((state) => {
      const publishesEligibility = canvasSelectionEligibleElementIds !== undefined;
      const nextEligibility = publishesEligibility
        ? new Set(canvasSelectionEligibleElementIds)
        : state.canvasSelectionEligibleElementIds;
      const currentSelection = {
        selectedElementId: state.selectedElementId,
        selectedElementIds: state.selectedElementIds,
        selectionAnchorElementId: state.selectionAnchorElementId
      };
      const nextSelection = state.selectionSubject.kind === "binding" || selectionReconciliationWaitsForEditorRecovery()
        ? currentSelection
        : nextEligibility
          ? normalizedSelection(elements, currentSelection, nextEligibility)
          : selectionWithExistingElements(elements, currentSelection);
      const eligibilityUnchanged =
        !publishesEligibility ||
        eligibilityEqual(state.canvasSelectionEligibleElementIds, nextEligibility!);
      if (eligibilityUnchanged && selectionEqual(currentSelection, nextSelection)) return {};
      return {
        ...(publishesEligibility
          ? {
              canvasSelectionEligibleElementIds: eligibilityUnchanged
                ? state.canvasSelectionEligibleElementIds!
                : nextEligibility!
            }
          : {}),
        ...(selectionEqual(currentSelection, nextSelection) ? {} : {
          ...nextSelection,
          ...updateOrderedCanvasSelection(state, nextSelection.selectedElementIds, state.generatedCanvasSelectionEligibility)
        })
      };
    }),
  setSelectedElementId: (selectedElementId) =>
    set(() => {
      const elements = currentDocumentElements();
      // A direct single-target attempt against an ineligible element is a
      // no-op. In particular, it must not turn an existing valid selection
      // into an implicit clear.
      if (selectedElementId !== null && !isElementSelectionEligible(elements, selectedElementId)) return {};
      return {
        ...normalizedSelection(elements, {
          selectedElementId,
          selectedElementIds: selectedElementId ? [selectedElementId] : [],
          selectionAnchorElementId: selectedElementId
        }),
        selectionSubject: { kind: "elements" }
      };
    }),
  setSelectedElementIds: (selectedElementIds, primaryId) =>
    set((state) => {
      if ((selectedElementIds.length > 0 || (primaryId !== undefined && primaryId !== null)) &&
        state.canvasSelectionEligibleElementIds === null) return {};
      return {
        ...normalizedSelection(currentDocumentElements(), {
          selectedElementId: primaryId ?? selectedElementIds[0] ?? null,
          selectedElementIds,
          selectionAnchorElementId: primaryId ?? selectedElementIds[0] ?? null
        }),
        selectionSubject: { kind: "elements" }
      };
    }),
  setSelectedElementRange: (anchorId, targetId) =>
    set((state) => {
      if (state.canvasSelectionEligibleElementIds === null) return {};
      const elements = currentDocumentElements();
      const anchorIndex = elements.findIndex((element) => element.id === anchorId);
      const targetIndex = elements.findIndex((element) => element.id === targetId);
      if (anchorIndex < 0 || targetIndex < 0) return {};
      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      return {
        ...normalizedSelection(elements, {
          selectedElementId: targetId,
          selectedElementIds: elements.slice(start, end + 1).map((element) => element.id),
          selectionAnchorElementId: anchorId
        }),
        selectionSubject: { kind: "elements" }
      };
    }),
  clearElementSelection: () =>
    set((state) => ({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
      selectionSubject: state.selectionSubject.kind === "binding"
        ? state.selectionSubject
        : { kind: "elements" }
    })),
  setSelectedBindingId: (bindingId) =>
    set({
      selectionSubject: { kind: "binding", bindingId },
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    }),
  setSourceCursorLine: (sourceCursorLine) => {
    if (sourceEditSession.isComposing()) return;
    set({ sourceCursorLine });
  }
}));

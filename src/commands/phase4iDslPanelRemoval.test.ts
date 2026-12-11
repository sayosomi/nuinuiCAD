import { describe, expect, it, vi } from "vitest";
import { commands, dispatchCommand, type CommandId } from "./commands";
import { useCadUiStore } from "../state/cadUiStore";
import { useCadDocumentStore } from "../state/cadDocumentStore";

// Historical negative oracle; deliberately not derived from the live registry or storage.
const retiredCommandIds = [
  "toggleInspectorPanel",
  "toggleElementInfoPanel",
  "openDslPanel",
  "exportDslSelection",
  "validateDslPanel",
  "applyDslPanel",
  "closeDslPanel",
  "enterParameterEditMode",
  "enterDependencyJumpMode",
  "exitParameterEditMode",
  "exitDependencyJumpMode",
  "selectNextParameter",
  "selectPreviousParameter",
  "selectNextDependencyJumpTarget",
  "selectPreviousDependencyJumpTarget",
  "activateSelectedParameter",
  "jumpToSelectedDependencyTarget",
  "focusInspectorParameterRows",
  "focusInspectorDependencyRows",
  "exitInspector",
  "selectNextInspectorRow",
  "selectPreviousInspectorRow",
  "activateInspectorRow",
  "startInspectorParameterPick",
  "selectParameterByKey",
  "focusSelectedParameterInput",
  "increaseSelectedParameterStep",
  "decreaseSelectedParameterStep",
  "cycleSelectedReferenceForward",
  "cycleSelectedReferenceBackward",
  "toggleSelectedParameterValue",
  "toggleSelectedPointAnchorMode",
  "setSelectedPointAnchorReferenceMode",
  "setSelectedPointAnchorCoordinateMode",
  "toggleSelectedBooleanParameter",
  "toggleBooleanParameterByDirectKey",
  "toggleElementLocked",
  "toggleSelectedElementLocked",
  "toggleExpressionInsertTray",
  "openExpressionInsertTray",
  "closeExpressionInsertTray",
  "toggleElementVisibility",
  "toggleElementEnabled",
  "toggleSelectedElementVisibility",
  "toggleSelectedElementEnabled",
  "commandLineAddVariable",
  "addNumericVariable",
  "deleteNumericVariable",
  "addBezierNumericVariable",
  "deleteBezierNumericVariable"
] as const;

// Keep this input independent of settings migration: removing an old ID from
// the migration catalog must not also remove its registry regression check.
const retiredInspectorCommandIds = [
  "toggleInspectorPanel",
  "toggleElementInfoPanel",
  "enterParameterEditMode",
  "enterDependencyJumpMode",
  "selectParameterByKey",
  "incrementSelectedParameter",
  "toggleExpressionInsertTray",
  "focusInspectorParameterRows",
  "focusInspectorDependencyRows",
  "selectNextInspectorRow",
  "selectPreviousInspectorRow",
  "activateInspectorRow",
  "exitInspector",
  "startInspectorParameterPick"
] as const;

const retiredCanvasEditIds = ["deleteSelectedElement", "duplicateSelectedElement", "renameSelectedElement"] as const;
type RetiredCanvasEditId = (typeof retiredCanvasEditIds)[number];
const retiredCanvasEditsAreNotCommandIds: Extract<CommandId, RetiredCanvasEditId> extends never ? true : false = true;

const retiredRegistryCommandIds = new Set([...retiredCommandIds, ...retiredInspectorCommandIds, ...retiredCanvasEditIds]);
type RetiredCommandId = (typeof retiredCommandIds)[number] | (typeof retiredInspectorCommandIds)[number];
const retiredIdsAreNotCommandIds: Extract<CommandId, RetiredCommandId> extends never ? true : false = true;
const migratedElementListCommandIds = ["focusElementList", "enterElementListMode"] as const;
type MigratedElementListCommandId = (typeof migratedElementListCommandIds)[number];
const migratedIdsAreNotCommandIds: Extract<CommandId, MigratedElementListCommandId> extends never ? true : false = true;
const retiredColorAccentCommandId = `toggleElementList${"ColorAccents"}` as const;
const retiredColorAccentStateKey = `showElementList${"ColorAccents"}` as const;
const retiredColorAccentSetterKey = `setShowElementList${"ColorAccents"}` as const;
const retiredColorAccentCommandIsNotInCommandId: Extract<CommandId, typeof retiredColorAccentCommandId> extends never ? true : false = true;

describe("#2210 retired browser-only GUI", () => {
  it("does not expose the old image picker command or mutate state on dispatch", () => {
    const retiredId = "addImage";
    expect(commands).not.toHaveProperty(retiredId);
    const uiBefore = useCadUiStore.getState();
    const documentBefore = useCadDocumentStore.getState();
    expect(dispatchCommand(retiredId as never)).toBe(false);
    expect(useCadUiStore.getState()).toBe(uiBefore);
    expect(useCadDocumentStore.getState()).toBe(documentBefore);
    for (const id of ["insertNumericExpressionSnippet", "startNumericReferenceInsertPick", "startMeasurementFunctionInsert"]) {
      expect(commands).toHaveProperty(id);
    }
  });

  it("does not keep state or setters for the unused dialogs", () => {
    for (const key of ["pendingImageImport", "imageImportError", "referenceHelperPosition", "setPendingImageImport",
      "setImageImportError", "setReferenceHelperPosition"]) {
      expect(useCadUiStore.getState()).not.toHaveProperty(key);
    }
  });
});

describe("#2206 retired configurable Ribbon", () => {
  it("rejects both old command IDs without exposing or dispatching them", () => {
    const uiBefore = useCadUiStore.getState();
    const documentBefore = useCadDocumentStore.getState();
    for (const id of ["openCommandRibbonSettings", "closeCommandRibbonSettings"]) {
      expect(commands).not.toHaveProperty(id);
      expect(dispatchCommand(id as never)).toBe(false);
    }
    expect(useCadUiStore.getState()).toBe(uiBefore);
    expect(useCadDocumentStore.getState()).toBe(documentBefore);
  });
});

describe("#2209 retired rename dialogs", () => {
  it("does not keep any of the three prompt targets or setters", () => {
    for (const key of [
      "renameElementPromptTargetId", "renameTypedBindingPromptTargetId", "renameModuleSemanticPromptTarget",
      "setRenameElementPromptTargetId", "setRenameTypedBindingPromptTargetId", "setRenameModuleSemanticPromptTarget"
    ]) {
      expect(useCadUiStore.getState()).not.toHaveProperty(key);
    }
  });
});

const retiredCreationWizardIds = [
  "addFreePoint", "addText", "addOffsetPoint", "addPolarOffsetPoint",
  "addDivisionPoint", "addLineDivisionPoint", "addIntersectionPoint", "addLineTangentOffsetPoint",
  "addBezierBulgePoint", "addBezierExtremePoint", "addLine", "addPolyline",
  "addJoinedPath", "addAngleLengthLine", "addCommonTangentLine", "addArcLine",
  "addThreePointArcLine", "addCornerRadiusArcLine", "addEdge", "addExtendTrim",
  "addBezierCurve", "addOffsetLine", "addCopyLine", "addSymmetricCopyLine",
  "addMove", "addSymmetricMove", "addSplitLine", "addMaterializedPoint",
  "addMaterializedLine", "addMaterializedPath", "cancelCommandLineSession", "confirmCommandLineSession",
] as const;
type RetiredCreationWizardId = (typeof retiredCreationWizardIds)[number];
const retiredCreationWizardIsAbsent: Extract<CommandId, RetiredCreationWizardId> extends never ? true : false = true;

describe("#2212 retired creation wizard", () => {
  it("rejects all 32 historical IDs without any Source, selection, preview, history or clipboard change", () => {
    expect(retiredCreationWizardIsAbsent).toBe(true);
    expect(new Set(retiredCreationWizardIds).size).toBe(32);
    const uiBefore = useCadUiStore.getState();
    const documentBefore = useCadDocumentStore.getState();
    const writeText = vi.fn();
    const readText = vi.fn();
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText, writeText } });
    try {
      for (const id of retiredCreationWizardIds) {
        expect(commands, id).not.toHaveProperty(id);
        expect(dispatchCommand(id as never), id).toBe(false);
        expect(useCadDocumentStore.getState(), id).toBe(documentBefore);
        expect(useCadUiStore.getState(), id).toBe(uiBefore);
      }
      expect(readText).not.toHaveBeenCalled();
      expect(writeText).not.toHaveBeenCalled();
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
    for (const id of ["addBezierIntermediatePoint", "deleteBezierIntermediatePoint", "startPointPick",
      "startLinePick", "startNumericReferencePick", "startMeasurementFunctionInsert"]) {
      expect(commands).toHaveProperty(id);
    }
  });
});

describe("retired command enforcement", () => {
  it("rejects retired registry commands without changing state", () => {
    expect(retiredIdsAreNotCommandIds).toBe(true);
    expect(retiredCanvasEditsAreNotCommandIds).toBe(true);
    for (const commandId of retiredRegistryCommandIds) {
      expect(commands).not.toHaveProperty(commandId);
      const selectionBefore = useCadUiStore.getState();
      const documentBefore = useCadDocumentStore.getState();
      expect(dispatchCommand(commandId as never)).toBe(false);
      expect(useCadUiStore.getState()).toBe(selectionBefore);
      expect(useCadDocumentStore.getState()).toBe(documentBefore);
    }
  });

  it("keeps only the unified Source Editor focus command active", () => {
    expect(migratedIdsAreNotCommandIds).toBe(true);
    expect(commands).toHaveProperty("focusSourceEditor");
    for (const commandId of migratedElementListCommandIds) {
      expect(commands).not.toHaveProperty(commandId);
      expect(dispatchCommand(commandId as never)).toBe(false);
    }
  });

  it("removes the dead Element List color control", () => {
    expect(retiredColorAccentCommandIsNotInCommandId).toBe(true);
    expect(commands).not.toHaveProperty(retiredColorAccentCommandId);
    expect(dispatchCommand(retiredColorAccentCommandId as never)).toBe(false);
    expect(useCadUiStore.getState()).not.toHaveProperty(retiredColorAccentStateKey);
    expect(useCadUiStore.getState()).not.toHaveProperty(retiredColorAccentSetterKey);
  });
});


it("#2208 rejects the retired CM and private Palette/shortcut commands without mutating state", () => {
  const retired = [
    "stepSourceValueForward", "stepSourceValueBackward", "startCanvasPickFromSourceSelection", "goToSourceDefinition",
    "openCommandPalette", "closeCommandPalette", "openShortcutSettings", "closeShortcutSettings",
    "toggleShortcutHelp", "focusElementSearch"
  ];
  const ui = useCadUiStore.getState();
  const doc = useCadDocumentStore.getState();
  expect(Object.keys(commands).filter(id => retired.includes(id))).toEqual([]);
  for (const id of retired) expect(dispatchCommand(id as never)).toBe(false);
  expect(useCadUiStore.getState()).toBe(ui);
  expect(useCadDocumentStore.getState()).toBe(doc);
});

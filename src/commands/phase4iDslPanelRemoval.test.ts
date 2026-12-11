import { describe, expect, it } from "vitest";
import { commands, dispatchCommand, paletteCommandIds, type CommandId } from "./commands";
import { configurableShortcutBindings, shortcutBindings } from "../keyboard/shortcutDefaultBindings";
import { retiredCommandIds } from "../keyboard/shortcutSettingsStorage";
import { useCadUiStore } from "../state/cadUiStore";
import { useCadDocumentStore } from "../state/cadDocumentStore";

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

const retiredCanvasEditIds = ["deleteSelectedElement", "duplicateSelectedElement"] as const;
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
    expect(paletteCommandIds).not.toContain(retiredId);
    expect(configurableShortcutBindings.map((binding) => binding.commandId)).not.toContain(retiredId);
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
      expect(paletteCommandIds).not.toContain(id);
      expect(shortcutBindings.map(binding => binding.commandId)).not.toContain(id);
      expect(configurableShortcutBindings.map(binding => binding.commandId)).not.toContain(id);
      expect(dispatchCommand(id as never)).toBe(false);
    }
    expect(useCadUiStore.getState()).toBe(uiBefore);
    expect(useCadDocumentStore.getState()).toBe(documentBefore);
  });
});

describe("retired command enforcement", () => {
  it("removes retired commands from the registry, palette, and shortcut bindings", () => {
    expect(retiredIdsAreNotCommandIds).toBe(true);
    expect(retiredCanvasEditsAreNotCommandIds).toBe(true);
    for (const commandId of retiredRegistryCommandIds) {
      expect(commands).not.toHaveProperty(commandId);
      expect(paletteCommandIds).not.toContain(commandId);
      expect(shortcutBindings.map((binding) => binding.commandId)).not.toContain(commandId);
      expect(configurableShortcutBindings.map((binding) => binding.commandId)).not.toContain(commandId);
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
    expect(paletteCommandIds).toContain("focusSourceEditor");
    expect(shortcutBindings).toContainEqual(expect.objectContaining({
      id: "normal.focusSourceEditor",
      commandId: "focusSourceEditor"
    }));
    for (const commandId of migratedElementListCommandIds) {
      expect(commands).not.toHaveProperty(commandId);
      expect(paletteCommandIds).not.toContain(commandId);
      expect(shortcutBindings.map((binding) => binding.commandId)).not.toContain(commandId);
      expect(dispatchCommand(commandId as never)).toBe(false);
    }
  });

  it("removes the dead Element List color control while keeping Pick shortcuts valid", () => {
    expect(retiredColorAccentCommandIsNotInCommandId).toBe(true);
    expect(commands).not.toHaveProperty(retiredColorAccentCommandId);
    expect(paletteCommandIds).not.toContain(retiredColorAccentCommandId);
    expect(dispatchCommand(retiredColorAccentCommandId as never)).toBe(false);
    expect(useCadUiStore.getState()).not.toHaveProperty(retiredColorAccentStateKey);
    expect(useCadUiStore.getState()).not.toHaveProperty(retiredColorAccentSetterKey);
    expect(configurableShortcutBindings).toContainEqual(expect.objectContaining({ scope: "pick" }));
  });
});

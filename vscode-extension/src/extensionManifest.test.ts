import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

type Keybinding = {
  command: string;
  key: string;
  mac?: string;
  when: string;
};

type Command = {
  command: string;
  title: string;
  shortTitle?: string;
  category?: string;
  enablement?: string;
};

type CommandPaletteMenu = {
  command?: string;
  submenu?: string;
  when?: string;
  group?: string;
};

type ExtensionManifest = {
  contributes?: {
    snippets?: Array<{ language: string; path: string }>;
    configuration?: {
      properties?: Record<string, {
        scope?: string;
        type?: string;
        default?: unknown;
        maxItems?: number;
        items?: unknown;
      }>;
    };
    submenus?: Array<{ id: string; label: string }>;
    commands?: Command[];
    keybindings?: Keybinding[];
    menus?: {
      commandPalette?: CommandPaletteMenu[];
      "webview/context"?: CommandPaletteMenu[];
      "editor/context"?: CommandPaletteMenu[];
      "nuinuiCAD.create"?: CommandPaletteMenu[];
      "nuinuiCAD.convertPoint"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasViewport"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasDisplay"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasGrid"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.modulePreviewDisplay"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.convertPoint"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.bake"?: CommandPaletteMenu[];
      "nuinuiCAD.sourceBake"?: CommandPaletteMenu[];
      "view/item/context"?: CommandPaletteMenu[];
      "view/title"?: CommandPaletteMenu[];
    };
  };
};

const manifestPath = resolve(process.cwd(), "vscode-extension/package.json");
const webviewIconSourcePath = resolve(process.cwd(), "src/vscode/vscodeCanvasRibbonIcons.tsx");
const packageNlsPath = resolve(process.cwd(), "vscode-extension/package.nls.json");
const packageNlsJaPath = resolve(process.cwd(), "vscode-extension/package.nls.ja.json");
const agentsPath = resolve(process.cwd(), "AGENTS.md");
const commandIds = [
  "nuinuiCAD.openCanvas",
  "nuinuiCAD.openOutputPreview",
  "nuinuiCAD.openModulePreview",
  "nuinuiCAD.editModulePreviewValues",
  "nuinuiCAD.insertModulePreviewInstance",
  "nuinuiCAD.inlineModuleInstance",
  "nuinuiCAD.extractModule",
  "nuinuiCAD.goToSourceDefinition",
  "nuinuiCAD.revealInCanvas",
  "nuinuiCAD.revealInOutputPreview",
  "nuinuiCAD.pickReferenceFromCanvas",
  "nuinuiCAD.convertPointToXYOffset",
  "nuinuiCAD.convertPointToAngleDistanceOffset",
  "nuinuiCAD.replaceGeometryReferences",
  "nuinuiCAD.stepSourceValueForward",
  "nuinuiCAD.stepSourceValueBackward",
  "nuinuiCAD.canvasUndo",
  "nuinuiCAD.canvasRedo",
  "nuinuiCAD.outputPreviewUndo",
  "nuinuiCAD.outputPreviewRedo",
  "nuinuiCAD.clearCanvasSelection",
  "nuinuiCAD.selectParentGroup",
  "nuinuiCAD.selectInstance",
  "nuinuiCAD.zoomInCanvas",
  "nuinuiCAD.zoomOutCanvas",
  "nuinuiCAD.resetCanvasView",
  "nuinuiCAD.fitDrawing",
  "nuinuiCAD.resetOutputPreviewView",
  "nuinuiCAD.fitOutputPreview",
  "nuinuiCAD.clearOutputPreviewFocus",
  "nuinuiCAD.exportCurrentOutput",
  "nuinuiCAD.toggleCanvasPointNames",
  "nuinuiCAD.toggleCanvasGeometryNames",
  "nuinuiCAD.toggleCanvasDirectionArrows",
  "nuinuiCAD.toggleCanvasElementNames",
  "nuinuiCAD.toggleCanvasPoints",
  "nuinuiCAD.toggleCanvasGridSnap",
  "nuinuiCAD.toggleCanvasGrid",
  "nuinuiCAD.configureCanvasGrid",
  "nuinuiCAD.duplicateAsSnapshot",
  "nuinuiCAD.modulePreview.clearSelection",
  "nuinuiCAD.modulePreview.resetView",
  "nuinuiCAD.modulePreview.fitDrawing",
  "nuinuiCAD.modulePreview.togglePointNames",
  "nuinuiCAD.modulePreview.toggleGeometryNames",
  "nuinuiCAD.modulePreview.togglePoints",
  "nuinuiCAD.createGeometry",
  "nuinuiCAD.insertTemplate",
  "nuinuiCAD.configureOfficialSnippets",
  "nuinuiCAD.createFreePointAtPointer"
] as const;
const webviewContextAliasIds = [
  "nuinuiCAD.webview.showCanvasPointNames",
  "nuinuiCAD.webview.hideCanvasPointNames",
  "nuinuiCAD.webview.showCanvasGeometryNames",
  "nuinuiCAD.webview.hideCanvasGeometryNames",
  "nuinuiCAD.webview.showCanvasDirectionArrows",
  "nuinuiCAD.webview.hideCanvasDirectionArrows",
  "nuinuiCAD.webview.showCanvasPoints",
  "nuinuiCAD.webview.hideCanvasPoints",
  "nuinuiCAD.webview.showCanvasGrid",
  "nuinuiCAD.webview.hideCanvasGrid",
  "nuinuiCAD.webview.canvasGridSettings",
  "nuinuiCAD.webview.enableCanvasGridSnap",
  "nuinuiCAD.webview.disableCanvasGridSnap",
  "nuinuiCAD.webview.modulePreview.showPointNames",
  "nuinuiCAD.webview.modulePreview.hidePointNames",
  "nuinuiCAD.webview.modulePreview.showGeometryNames",
  "nuinuiCAD.webview.modulePreview.hideGeometryNames",
  "nuinuiCAD.webview.modulePreview.showPoints",
  "nuinuiCAD.webview.modulePreview.hidePoints"
] as const;
const sourceContextAliasIds = [
  "nuinuiCAD.sourceContext.insertTemplate",
  "nuinuiCAD.sourceContext.insertModulePreviewInstance"
] as const;
const removedStaticWebviewAliasIds = [
  "nuinuiCAD.webview.createFreePointAtPointer",
  "nuinuiCAD.webview.fitDrawing",
  "nuinuiCAD.webview.resetCanvasView",
  "nuinuiCAD.webview.clearCanvasSelection",
  "nuinuiCAD.webview.convertPointToXYOffset",
  "nuinuiCAD.webview.convertPointToAngleDistanceOffset",
  "nuinuiCAD.webview.selectParentGroup",
  "nuinuiCAD.webview.bakeCurrentShape",
  "nuinuiCAD.webview.bakeBaseShape",
  "nuinuiCAD.webview.modulePreview.fitDrawing",
  "nuinuiCAD.webview.modulePreview.resetView",
  "nuinuiCAD.webview.modulePreview.clearSelection",
  "nuinuiCAD.webview.resetOutputPreviewView",
  "nuinuiCAD.webview.fitOutputPreview",
  "nuinuiCAD.webview.clearOutputPreviewFocus"
] as const;
const obsoleteWebviewContextAliasIds = [
  "nuinuiCAD.webview.selectInstance",
  "nuinuiCAD.webview.goToSourceDefinition",
  "nuinuiCAD.webview.inlineModuleInstance",
  "nuinuiCAD.webview.extractModule"
] as const;
const staticWebviewCanonicalCommandIds = [
  "nuinuiCAD.createFreePointAtPointer",
  "nuinuiCAD.fitDrawing",
  "nuinuiCAD.resetCanvasView",
  "nuinuiCAD.clearCanvasSelection",
  "nuinuiCAD.convertPointToXYOffset",
  "nuinuiCAD.convertPointToAngleDistanceOffset",
  "nuinuiCAD.selectParentGroup",
  "nuinuiCAD.duplicateAsSnapshot",
  "nuinuiCAD.modulePreview.fitDrawing",
  "nuinuiCAD.modulePreview.resetView",
  "nuinuiCAD.modulePreview.clearSelection",
  "nuinuiCAD.resetOutputPreviewView",
  "nuinuiCAD.fitOutputPreview",
  "nuinuiCAD.clearOutputPreviewFocus",
  "nuinuiCAD.selectInstance",
  "nuinuiCAD.goToSourceDefinition",
  "nuinuiCAD.inlineModuleInstance",
  "nuinuiCAD.extractModule",
  "nuinuiCAD.insertModulePreviewInstance"
] as const;
const canonicalCommandsWithCategory = new Set<string>([
  ...staticWebviewCanonicalCommandIds,
  "nuinuiCAD.zoomInCanvas",
  "nuinuiCAD.zoomOutCanvas",
  "nuinuiCAD.insertTemplate"
]);
const canonicalCommandShortTitles: Partial<Record<(typeof commandIds)[number], string>> = {
  "nuinuiCAD.openCanvas": "Open Canvas",
  "nuinuiCAD.openOutputPreview": "Open Output Preview",
  "nuinuiCAD.openModulePreview": "Open Module Preview",
  "nuinuiCAD.editModulePreviewValues": "Edit Module Preview Values...",
  "nuinuiCAD.insertModulePreviewInstance": "Insert Module Preview Instance",
  "nuinuiCAD.convertPointToXYOffset": "XY Offset…",
  "nuinuiCAD.convertPointToAngleDistanceOffset": "Angle-Distance Offset…",
  "nuinuiCAD.selectParentGroup": "Select Parent Group",
  "nuinuiCAD.inlineModuleInstance": "Inline Module Instance",
  "nuinuiCAD.extractModule": "Extract Module",
  "nuinuiCAD.goToSourceDefinition": "Go to Source Definition",
  "nuinuiCAD.selectInstance": "Select Instance",
  "nuinuiCAD.resetCanvasView": "Reset View",
  "nuinuiCAD.fitDrawing": "Fit Drawing",
  "nuinuiCAD.resetOutputPreviewView": "Reset View",
  "nuinuiCAD.fitOutputPreview": "Fit Preview",
  "nuinuiCAD.clearOutputPreviewFocus": "Clear Focus",
  "nuinuiCAD.duplicateAsSnapshot": "Duplicate as Snapshot",
  "nuinuiCAD.clearCanvasSelection": "Clear Selection",
  "nuinuiCAD.modulePreview.clearSelection": "Clear Selection",
  "nuinuiCAD.modulePreview.resetView": "Reset View",
  "nuinuiCAD.modulePreview.fitDrawing": "Fit Drawing",
  "nuinuiCAD.createFreePointAtPointer": "Create Coordinate Points"
};
const sourcePaletteWhen = "editorLangId == nui && resourceScheme == file && resourceExtname == .nui";
const sourceCreationContextWhen = `${sourcePaletteWhen} && !editorReadonly`;
const canvasRevealContextWhen = `${sourcePaletteWhen} && nuinuiCAD.revealInCanvasSourceTarget`;
const canvasOpenFallbackContextWhen = `${sourcePaletteWhen} && !nuinuiCAD.revealInCanvasSourceTarget`;
const outputPreviewRevealContextWhen = `${sourcePaletteWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`;
const outputPreviewOpenFallbackContextWhen = `${sourcePaletteWhen} && !nuinuiCAD.revealInOutputPreviewSourceTarget`;
const referencePickContextWhen = sourcePaletteWhen;
const coordinatePointConversionSourceContextWhen = `${sourcePaletteWhen} && nuinuiCAD.coordinatePointConversionSourceTarget`;
const coordinatePointConversionCanvasContextWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasHasCoordinatePointConversionTarget";
const coordinatePointConversionExplorerContextWhen = "view == nuinuiCAD.elements && viewItem == 'nuinuiCAD.coordinatePointConversionTarget'";
const coordinatePointConversionEnablement = `(${coordinatePointConversionSourceContextWhen}) || (activeWebviewPanelId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasHasCoordinatePointConversionTarget) || (${coordinatePointConversionExplorerContextWhen})`;
const outputPreviewRevealEnablement = `${sourcePaletteWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`;
const sourceValueStepKeybindingWhen = `editorTextFocus && ${sourcePaletteWhen} && !editorReadonly`;
const sourceValueStepContextWhen = `${sourcePaletteWhen} && !editorReadonly && nuinuiCAD.sourceValueStepTarget`;
const modulePreviewContextWhen = `${sourcePaletteWhen} && nuinuiCAD.modulePreviewSourceTarget`;
const inlineModuleCanvasContextWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.inlineModuleCanvasTarget";
const extractModuleCanvasContextWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.extractModuleCanvasTarget";
const sourceOrCanvasPaletteWhen = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui) || activeWebviewPanelId == 'nuinuiCAD.canvas'";
const sourceOrOutputPreviewPaletteWhen = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui) || activeWebviewPanelId == 'nuinuiCAD.outputPreview'";
const modulePreviewPaletteWhen = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui) || activeWebviewPanelId == 'nuinuiCAD.modulePreview'";
const modulePreviewValueEditEnablement = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui && nuinuiCAD.modulePreviewSourceTarget) || activeWebviewPanelId == 'nuinuiCAD.modulePreview'";
const modulePreviewInsertEnablement = "nuinuiCAD.modulePreviewInsertAvailable";
const canvasPaletteWhen = "activeWebviewPanelId == 'nuinuiCAD.canvas'";
const activeCanvasTabPaletteWhen = "nuinuiCAD.activeCanvasTab";
const duplicateSnapshotEnablement = "nuinuiCAD.activeCanvasTab && nuinuiCAD.canvasHasSelection";
const coordinatePointCreationPaletteWhen = "nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive";
const sourceKeybindingWhen = `editorTextFocus && ${sourcePaletteWhen}`;
const sourceCreationKeybindingWhen = `${sourceKeybindingWhen} && !editorReadonly`;
const canvasKeybindingWhen = `${canvasPaletteWhen}`;
const webviewEditableFocusGuard = "!inputFocus && !nuinuiCAD.webviewEditableFocus";
const canvasFocusKeybindingWhen = `${canvasKeybindingWhen} && ${webviewEditableFocusGuard}`;
const modulePreviewKeybindingWhen = `activeWebviewPanelId == 'nuinuiCAD.modulePreview' && ${webviewEditableFocusGuard}`;
const modulePreviewValueEditKeybindingWhen = `(${sourceKeybindingWhen} && nuinuiCAD.modulePreviewSourceTarget) || (${modulePreviewKeybindingWhen})`;
const modulePreviewInsertKeybindingWhen = `(${sourceKeybindingWhen} && ${modulePreviewInsertEnablement}) || (${modulePreviewKeybindingWhen} && ${modulePreviewInsertEnablement})`;
const modulePreviewSelectionKeybindingWhen = `activeWebviewPanelId == 'nuinuiCAD.modulePreview' && nuinuiCAD.canvasHasSelection && ${webviewEditableFocusGuard}`;
const outputPreviewKeybindingWhen = `activeWebviewPanelId == 'nuinuiCAD.outputPreview' && ${webviewEditableFocusGuard}`;
const canvasSelectionKeybindingWhen = `${canvasKeybindingWhen} && nuinuiCAD.canvasHasSelection && ${webviewEditableFocusGuard}`;
const canvasSelectionWithoutEditableFocusKeybindingWhen = `${canvasKeybindingWhen} && nuinuiCAD.canvasHasSelection && !inputFocus`;
const inlineModuleKeybindingWhen = `(${sourceKeybindingWhen} && nuinuiCAD.inlineModuleSourceTarget) || (${canvasKeybindingWhen} && nuinuiCAD.inlineModuleCanvasTarget && ${webviewEditableFocusGuard})`;
const extractModuleKeybindingWhen = `(${sourceKeybindingWhen} && nuinuiCAD.extractModuleSourceTarget) || (${canvasKeybindingWhen} && nuinuiCAD.extractModuleCanvasTarget && ${webviewEditableFocusGuard})`;
const openCanvasKeybindingWhen = `(${sourceKeybindingWhen} && !nuinuiCAD.revealInCanvasSourceTarget) || (${outputPreviewKeybindingWhen})`;
const openOutputPreviewKeybindingWhen = `(${sourceKeybindingWhen} && !nuinuiCAD.revealInOutputPreviewSourceTarget) || (${canvasFocusKeybindingWhen})`;
const coordinatePointConversionKeybindingWhen = `(${sourceKeybindingWhen} && nuinuiCAD.coordinatePointConversionSourceTarget) || (${canvasKeybindingWhen} && nuinuiCAD.canvasHasCoordinatePointConversionTarget && ${webviewEditableFocusGuard})`;
const canvasHistoryWhen = "activeWebviewPanelId == 'nuinuiCAD.canvas' || activeWebviewPanelId == 'nuinuiCAD.modulePreview' || (editorTextFocus && nuinuiCAD.canvasHistoryHandoff)";
const outputPreviewHistoryWhen = "activeWebviewPanelId == 'nuinuiCAD.outputPreview'";
const canvasBlankWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'blank'";
const coordinatePointCreationCanvasBlankWhen = `${canvasBlankWhen} && nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive`;
const coordinatePointCreationKeybindingWhen = "nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive && !inputFocus && !nuinuiCAD.webviewEditableFocus";
const canvasElementWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasHasSelection";
const modulePreviewContextMenuWhen = "webviewId == 'nuinuiCAD.modulePreview'";
const modulePreviewBlankWhen = "webviewId == 'nuinuiCAD.modulePreview' && webviewSection == 'blank'";

async function readManifest(): Promise<ExtensionManifest> {
  return JSON.parse(await readFile(manifestPath, "utf8")) as ExtensionManifest;
}

const nlsKeysReferencedBy = (value: unknown): string[] => {
  const keys: string[] = [];
  const visit = (candidate: unknown): void => {
    if (typeof candidate === "string") {
      for (const match of candidate.matchAll(/%([^%]+)%/g)) keys.push(match[1]!);
      return;
    }
    if (Array.isArray(candidate)) {
      candidate.forEach(visit);
      return;
    }
    if (candidate && typeof candidate === "object") {
      Object.values(candidate).forEach(visit);
    }
  };
  visit(value);
  return [...new Set(keys)].sort();
};

const resolveNlsToken = (value: string, locale: Record<string, unknown>): string => value.replace(
  /%([^%]+)%/g,
  (_, key: string) => {
    const localized = locale[key];
    if (typeof localized !== "string") throw new Error(`Missing NLS key: ${key}`);
    return localized;
  }
);

describe("VS Code extension manifest command contributions", () => {
  it("retires legacy Bake commands and settings while retaining Snapshot", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const contributes = manifest.contributes;
    const commands = contributes?.commands ?? [];
    const keybindings = contributes?.keybindings ?? [];
    const menus = contributes?.menus;
    const retiredCommandIds = [
      "nuinuiCAD.bakeCurrentShape",
      "nuinuiCAD.bakeBaseShape",
      "nuinuiCAD.webview.bakeCurrentShape",
      "nuinuiCAD.webview.bakeBaseShape"
    ];
    const retiredSettings = [
      "nuinuiCAD.bake.emitSkippedComments",
      "nuinuiCAD.bake.includeHiddenGeometry",
      "nuinuiCAD.bake.includeDisabledGeometry"
    ];
    const retiredSubmenus = ["nuinuiCAD.sourceBake", "nuinuiCAD.webview.bake"];
    const snapshotId = "nuinuiCAD.duplicateAsSnapshot";
    const snapshotCanvasContextWhen =
      "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasHasSelection";

    expect(commands.filter(({ command }) => retiredCommandIds.includes(command))).toEqual([]);
    expect(keybindings.filter(({ command }) => retiredCommandIds.includes(command))).toEqual([]);
    expect((menus?.commandPalette ?? []).filter(({ command }) =>
      command !== undefined && retiredCommandIds.includes(command)
    )).toEqual([]);
    expect((menus?.["editor/context"] ?? []).filter(({ command, submenu }) =>
      (command !== undefined && retiredCommandIds.includes(command))
      || (submenu !== undefined && retiredSubmenus.includes(submenu))
    )).toEqual([]);
    expect((menus?.["webview/context"] ?? []).filter(({ command, submenu }) =>
      (command !== undefined && retiredCommandIds.includes(command))
      || (submenu !== undefined && retiredSubmenus.includes(submenu))
    )).toEqual([]);
    expect(contributes?.submenus?.filter(({ id }) => retiredSubmenus.includes(id))).toEqual([]);
    expect(menus?.["nuinuiCAD.sourceBake"]).toBeUndefined();
    expect(menus?.["nuinuiCAD.webview.bake"]).toBeUndefined();
    expect(Object.keys(contributes?.configuration?.properties ?? {}).filter((key) => retiredSettings.includes(key)))
      .toEqual([]);
    for (const key of [
      "submenu.source.bake",
      "submenu.webview.bake",
      "command.bakeCurrentShape.title",
      "command.bakeCurrentShape.shortTitle",
      "command.bakeBaseShape.title",
      "command.bakeBaseShape.shortTitle",
      "configuration.bake.emitSkippedComments.description",
      "configuration.bake.includeHiddenGeometry.description",
      "configuration.bake.includeDisabledGeometry.description"
    ]) {
      expect(english).not.toHaveProperty(key);
      expect(japanese).not.toHaveProperty(key);
    }

    const snapshot = commands.find(({ command }) => command === snapshotId);
    expect(snapshot).toEqual({
      command: snapshotId,
      title: "%command.duplicateAsSnapshot.title%",
      shortTitle: "%command.duplicateAsSnapshot.shortTitle%",
      category: "nuinuiCAD",
      enablement: duplicateSnapshotEnablement
    });
    expect(resolveNlsToken(snapshot!.title, english)).toBe("Duplicate as Snapshot");
    expect(resolveNlsToken(snapshot!.title, japanese)).toBe("スナップショットとして複製");
    expect((menus?.commandPalette ?? []).filter(({ command }) => command === snapshotId)).toEqual([
      { command: snapshotId, when: activeCanvasTabPaletteWhen }
    ]);
    expect((menus?.["webview/context"] ?? []).filter(({ command }) => command === snapshotId)).toEqual([
      { command: snapshotId, when: snapshotCanvasContextWhen, group: "1_modification@9" }
    ]);
    expect(keybindings.some(({ command }) => command === snapshotId)).toBe(false);
  });

  it("provides English and Japanese package NLS entries for every manifest token and localizes command contributions", async () => {
    const rawManifest = JSON.parse(await readFile(manifestPath, "utf8")) as unknown;
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const referencedKeys = nlsKeysReferencedBy(rawManifest);

    expect(referencedKeys.length).toBeGreaterThan(0);
    for (const key of referencedKeys) {
      expect(typeof english[key], key).toBe("string");
      expect(typeof japanese[key], key).toBe("string");
    }

    const manifest = rawManifest as { contributes?: { commands?: Command[] } };
    const commands = (manifest.contributes?.commands ?? []).filter(({ command }) =>
      commandIds.some((id) => id === command)
    );
    expect(commands.every(({ command, title, shortTitle }) => {
      const suffix = command.replace(/^nuinuiCAD\./, "");
      return title === `%command.${suffix}.title%`
        && (shortTitle === undefined || shortTitle === `%command.${suffix}.shortTitle%`);
    })).toBe(true);
    for (const command of commands) {
      expect(typeof english[command.title.slice(1, -1)]).toBe("string");
      expect(typeof japanese[command.title.slice(1, -1)]).toBe("string");
      if (command.shortTitle !== undefined) {
        expect(typeof english[command.shortTitle.slice(1, -1)]).toBe("string");
        expect(typeof japanese[command.shortTitle.slice(1, -1)]).toBe("string");
      }
    }
  });

  it("localizes Japanese command titles while retaining the English canonical labels", async () => {
    const rawManifest = JSON.parse(await readFile(manifestPath, "utf8")) as { contributes?: { commands?: Command[] } };
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const commands = (rawManifest.contributes?.commands ?? []).filter(({ command }) =>
      commandIds.some((id) => id === command)
    );

    for (const command of commands) {
      const titleKey = command.title.slice(1, -1);
      expect(japanese[titleKey]).not.toBe(english[titleKey]);
      if (staticWebviewCanonicalCommandIds.some((id) => id === command.command) && command.command !== "nuinuiCAD.createFreePointAtPointer") {
        expect(command.category).toBe("nuinuiCAD");
        expect(japanese[titleKey]).not.toMatch(/^nuinuiCAD: /);
      } else if (command.command === "nuinuiCAD.zoomInCanvas" || command.command === "nuinuiCAD.zoomOutCanvas") {
        expect(command.category).toBe("nuinuiCAD");
        expect(japanese[titleKey]).not.toMatch(/^nuinuiCAD: /);
      } else if (command.command === "nuinuiCAD.insertTemplate") {
        expect(command.category).toBe("nuinuiCAD");
        expect(english[titleKey]).toBe("Insert Template…");
        expect(japanese[titleKey]).toBe("テンプレートを挿入…");
      } else {
        expect(japanese[titleKey]).toMatch(/^nuinuiCAD: /);
      }
      if (command.shortTitle !== undefined) {
        const shortTitleKey = command.shortTitle.slice(1, -1);
        expect(japanese[shortTitleKey]).not.toBe(english[shortTitleKey]);
      }
    }

    const tShortcutText = /(?:ctrl|cmd|control|command|⌃|⌘)\s*\+\s*(?:shift|⇧)\s*\+\s*t/i;
    for (const commandId of ["nuinuiCAD.insertTemplate", "nuinuiCAD.replaceGeometryReferences"] as const) {
      const command = commands.find(({ command: id }) => id === commandId);
      expect(command).toBeDefined();
      expect(resolveNlsToken(command!.title, english)).not.toMatch(tShortcutText);
      expect(resolveNlsToken(command!.title, japanese)).not.toMatch(tShortcutText);
    }
  });

  it("uses prefixed Source rows and Palette category presentation without changing canonical labels", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const commands = manifest.contributes?.commands ?? [];
    const aliases = commands.filter(({ command }) => sourceContextAliasIds.some((id) => id === command));
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];

    expect(aliases.map(({ command }) => command)).toEqual(sourceContextAliasIds);
    expect(aliases.map(({ command, title }) => [command, title])).toEqual([
      ["nuinuiCAD.sourceContext.insertTemplate", "%command.sourceContext.insertTemplate.title%"],
      ["nuinuiCAD.sourceContext.insertModulePreviewInstance", "%command.sourceContext.insertModulePreviewInstance.title%"]
    ]);
    expect(aliases.map(({ title }) => resolveNlsToken(title, english))).toEqual([
      "nuinuiCAD: Insert Template…",
      "nuinuiCAD: Insert Module Preview Instance"
    ]);
    expect(aliases.map(({ title }) => resolveNlsToken(title, japanese))).toEqual([
      "nuinuiCAD: テンプレートを挿入…",
      "nuinuiCAD: Module Previewのインスタンスを挿入"
    ]);
    expect(commandPalette.filter(({ command }) => sourceContextAliasIds.some((id) => id === command)))
      .toEqual(sourceContextAliasIds.map((command) => ({ command, when: "false" })));
    expect(keybindings.some(({ command }) => sourceContextAliasIds.some((id) => id === command))).toBe(false);

    const sourceMenu = manifest.contributes?.menus?.["editor/context"] ?? [];
    for (const item of sourceMenu) {
      if (item.command) {
        const command = commands.find(({ command: id }) => id === item.command);
        expect(command, item.command).toBeDefined();
        expect(resolveNlsToken(command!.title, english), item.command).toMatch(/^nuinuiCAD: /);
        expect(resolveNlsToken(command!.title, japanese), item.command).toMatch(/^nuinuiCAD: /);
      } else if (item.submenu) {
        const submenu = manifest.contributes?.submenus?.find(({ id }) => id === item.submenu);
        expect(submenu, item.submenu).toBeDefined();
        expect(resolveNlsToken(submenu!.label, english), item.submenu).toMatch(/^nuinuiCAD: /);
        expect(resolveNlsToken(submenu!.label, japanese), item.submenu).toMatch(/^nuinuiCAD: /);
      }
    }

    const sourcePaletteCommands = [
      "nuinuiCAD.openCanvas",
      "nuinuiCAD.openOutputPreview",
      "nuinuiCAD.openModulePreview",
      "nuinuiCAD.editModulePreviewValues",
      "nuinuiCAD.insertModulePreviewInstance",
      "nuinuiCAD.inlineModuleInstance",
      "nuinuiCAD.extractModule",
      "nuinuiCAD.revealInCanvas",
      "nuinuiCAD.revealInOutputPreview",
      "nuinuiCAD.pickReferenceFromCanvas",
      "nuinuiCAD.convertPointToXYOffset",
      "nuinuiCAD.convertPointToAngleDistanceOffset",
      "nuinuiCAD.replaceGeometryReferences",
      "nuinuiCAD.stepSourceValueForward",
      "nuinuiCAD.stepSourceValueBackward",
      "nuinuiCAD.createGeometry",
      "nuinuiCAD.insertTemplate"
    ];
    for (const id of sourcePaletteCommands) {
      expect(commandPalette.some(({ command }) => command === id), id).toBe(true);
      const command = commands.find(({ command }) => command === id);
      expect(command, id).toBeDefined();
      const title = resolveNlsToken(command!.title, english);
      const palettePresentation = command!.category ? `${command!.category}: ${title}` : title;
      expect(palettePresentation, id).toMatch(/^nuinuiCAD: /);
    }
  });

  it("keeps the Source+Output Preview Palette scope in the durable policy", async () => {
    expect(await readFile(agentsPath, "utf8")).toContain("* `Source+Output Preview`");
  });

  it("declares the Inline Module activity settings with their current defaults", async () => {
    const manifest = await readManifest();
    const properties = manifest.contributes?.configuration?.properties ?? {};
    expect(properties).toMatchObject({
      "nuinuiCAD.inlineModule.emitOmittedBranchComments": { type: "boolean", default: true },
      "nuinuiCAD.inlineModule.includeHiddenInstances": { type: "boolean", default: false },
      "nuinuiCAD.inlineModule.includeDisabledInstances": { type: "boolean", default: false }
    });
  });

  it("registers the current command set", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const commands = (manifest.contributes?.commands ?? []).filter(({ command }) =>
      commandIds.some((id) => id === command)
    );

    expect(commands.map(({ command }) => command)).toEqual(commandIds);
    expect(commands.map(({ title }) => resolveNlsToken(title, english))).toEqual([
      "nuinuiCAD: Open Canvas",
      "nuinuiCAD: Open Output Preview",
      "nuinuiCAD: Open Module Preview",
      "nuinuiCAD: Edit Module Preview Values...",
      "Insert Module Preview Instance",
      "Inline Module Instance",
      "Extract Module",
      "Go to Source Definition",
      "nuinuiCAD: Reveal in Canvas",
      "nuinuiCAD: Reveal in Output Preview",
      "nuinuiCAD: Pick from Canvas",
      "XY Offset…",
      "Angle-Distance Offset…",
      "nuinuiCAD: Replace Geometry References",
      "nuinuiCAD: Step Source Value Forward",
      "nuinuiCAD: Step Source Value Backward",
      "nuinuiCAD: Undo Canvas Transition",
      "nuinuiCAD: Redo Canvas Transition",
      "nuinuiCAD: Undo Output Preview Source Edit",
      "nuinuiCAD: Redo Output Preview Source Edit",
      "Clear Selection",
      "Select Parent Group",
      "Select Instance",
      "Zoom In",
      "Zoom Out",
      "Reset View",
      "Fit Drawing",
      "Reset View",
      "Fit Preview",
      "Clear Focus",
      "nuinuiCAD: Export Current Output",
      "nuinuiCAD: Toggle Point Names",
      "nuinuiCAD: Toggle Geometry Names",
      "nuinuiCAD: Toggle Canvas Direction Arrows",
      "nuinuiCAD: Toggle Canvas Element Names (Legacy)",
      "nuinuiCAD: Toggle Canvas Points",
      "nuinuiCAD: Toggle Grid Snap",
      "nuinuiCAD: Toggle Grid",
      "nuinuiCAD: Configure Canvas Grid…",
      "Current Shape",
      "Base Shape",
      "Duplicate as Snapshot",
      "Clear Selection",
      "Reset View",
      "Fit Drawing",
      "nuinuiCAD: Toggle Module Preview Point Names",
      "nuinuiCAD: Toggle Module Preview Geometry Names",
      "nuinuiCAD: Toggle Module Preview Points",
      "nuinuiCAD: Create Geometry…",
      "Insert Template…",
      "Configure Official Snippets…",
      "nuinuiCAD: Create Coordinate Points"
    ]);
    expect(commands.map(({ command, category }) => ({ command, category }))).toEqual(commandIds.map((command) => ({
      command,
      category: canonicalCommandsWithCategory.has(command) ? "nuinuiCAD" : undefined
    })));
    expect(commands.map(({ command, shortTitle }) => ({
      command,
      shortTitle: shortTitle === undefined ? undefined : resolveNlsToken(shortTitle, english)
    }))).toEqual(commandIds.map((command) => ({ command, shortTitle: canonicalCommandShortTitles[command] })));
  });

  it("registers the exact hidden Webview aliases with short localized labels", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const commands = manifest.contributes?.commands ?? [];
    const aliases = commands.filter(({ command }) => webviewContextAliasIds.some((id) => id === command));
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];
    const webviewContext = manifest.contributes?.menus?.["webview/context"] ?? [];
    const ownedWebviewMenuCommands = [
      ...webviewContext,
      ...(manifest.contributes?.menus?.["nuinuiCAD.webview.convertPoint"] ?? [])
    ].map(({ command }) => command);

    expect(aliases.map(({ command }) => command)).toEqual(webviewContextAliasIds);
    expect(aliases.every(({ title, shortTitle, enablement }) =>
      title.startsWith("%command.webview.") && title.endsWith(".title%")
      && shortTitle === undefined
      && enablement === undefined
    )).toBe(true);
    expect(aliases.map(({ title }) => resolveNlsToken(title, english))).toEqual([
      "Show Point Names",
      "Hide Point Names",
      "Show Geometry Names",
      "Hide Geometry Names",
      "Show Direction Arrows",
      "Hide Direction Arrows",
      "Show Points",
      "Hide Points",
      "Show Grid",
      "Hide Grid",
      "Grid Settings…",
      "Enable Grid Snap",
      "Disable Grid Snap",
      "Show Point Names",
      "Hide Point Names",
      "Show Geometry Names",
      "Hide Geometry Names",
      "Show Points",
      "Hide Points"
    ]);
    expect(aliases.map(({ title }) => resolveNlsToken(title, japanese))).toEqual([
      "点名を表示",
      "点名を非表示",
      "ジオメトリ名を表示",
      "ジオメトリ名を非表示",
      "方向を表示",
      "方向を非表示",
      "点を表示",
      "点を非表示",
      "グリッドを表示",
      "グリッドを非表示",
      "グリッド設定…",
      "グリッドスナップを有効にする",
      "グリッドスナップを無効にする",
      "点名を表示",
      "点名を非表示",
      "ジオメトリ名を表示",
      "ジオメトリ名を非表示",
      "点を表示",
      "点を非表示"
    ]);
    expect(commandPalette.filter(({ command }) => webviewContextAliasIds.some((id) => id === command))).toEqual(
      webviewContextAliasIds.map((command) => ({ command, when: "false" }))
    );
    expect(keybindings.filter(({ command }) => webviewContextAliasIds.some((id) => id === command))).toEqual([]);
    for (const obsoleteAlias of [...removedStaticWebviewAliasIds, ...obsoleteWebviewContextAliasIds]) {
      expect(commands.some(({ command }) => command === obsoleteAlias)).toBe(false);
      expect(commandPalette.some(({ command }) => command === obsoleteAlias)).toBe(false);
      expect(ownedWebviewMenuCommands).not.toContain(obsoleteAlias);
      expect(keybindings.some(({ command }) => command === obsoleteAlias)).toBe(false);
    }
  });

  it("keeps Reset Output Preview canonical with its concise Webview label", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.resetOutputPreviewView");
    expect(command).toEqual({
      command: "nuinuiCAD.resetOutputPreviewView",
      title: "%command.resetOutputPreviewView.title%",
      shortTitle: "%command.resetOutputPreviewView.shortTitle%",
      category: "nuinuiCAD"
    });
    expect(manifest.contributes?.menus?.commandPalette).toContainEqual({
      command: "nuinuiCAD.resetOutputPreviewView",
      when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'"
    });
    expect(manifest.contributes?.menus?.["webview/context"]).toContainEqual({
      command: "nuinuiCAD.resetOutputPreviewView",
      when: "webviewId == 'nuinuiCAD.outputPreview' && webviewSection == 'blank'",
      group: "2_view@1"
    });
    expect(manifest.contributes?.keybindings?.some(({ command: id }) => id === "nuinuiCAD.resetOutputPreviewView")).toBe(true);
  });

  it("uses the fixed short title for the Canvas free-point context menu", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.createFreePointAtPointer");

    expect(command?.shortTitle).toBe("%command.createFreePointAtPointer.shortTitle%");
  });

  it("keeps Grid Snap Canvas-only in the Palette and localizes its native Display actions", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.toggleCanvasGridSnap");
    const palette = manifest.contributes?.menus?.commandPalette ?? [];

    expect(command).toMatchObject({
      command: "nuinuiCAD.toggleCanvasGridSnap",
      title: "%command.toggleCanvasGridSnap.title%"
    });
    expect(command?.enablement).toBeUndefined();
    expect(resolveNlsToken(command!.title, english)).toBe("nuinuiCAD: Toggle Grid Snap");
    expect(resolveNlsToken(command!.title, japanese)).toBe("nuinuiCAD: グリッドスナップを切り替え");
    expect(palette.filter(({ command: id }) => id === "nuinuiCAD.toggleCanvasGridSnap")).toEqual([
      { command: "nuinuiCAD.toggleCanvasGridSnap", when: canvasPaletteWhen }
    ]);
    expect(manifest.contributes?.keybindings?.some(({ command: id }) => id === "nuinuiCAD.toggleCanvasGridSnap")).toBe(false);

    const aliases = [
      ["nuinuiCAD.webview.enableCanvasGridSnap", "Enable Grid Snap", "グリッドスナップを有効にする"],
      ["nuinuiCAD.webview.disableCanvasGridSnap", "Disable Grid Snap", "グリッドスナップを無効にする"]
    ] as const;
    for (const [commandId, englishTitle, japaneseTitle] of aliases) {
      const alias = manifest.contributes?.commands?.find(({ command: id }) => id === commandId);
      expect(resolveNlsToken(alias!.title, english)).toBe(englishTitle);
      expect(resolveNlsToken(alias!.title, japanese)).toBe(japaneseTitle);
    }
  });

  it("keeps Grid visibility and settings commands Canvas-only in the Palette", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const palette = manifest.contributes?.menus?.commandPalette ?? [];
    const commands = manifest.contributes?.commands ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];
    const expected = [
      ["nuinuiCAD.toggleCanvasGrid", "%command.toggleCanvasGrid.title%", "nuinuiCAD: Toggle Grid", "nuinuiCAD: グリッドを切り替え"],
      ["nuinuiCAD.configureCanvasGrid", "%command.configureCanvasGrid.title%", "nuinuiCAD: Configure Canvas Grid…", "nuinuiCAD: Canvasグリッドを設定…"]
    ] as const;

    for (const [commandId, title, englishTitle, japaneseTitle] of expected) {
      const command = commands.find(({ command }) => command === commandId);
      expect(command).toMatchObject({ command: commandId, title });
      expect(command?.enablement).toBeUndefined();
      expect(resolveNlsToken(command!.title, english)).toBe(englishTitle);
      expect(resolveNlsToken(command!.title, japanese)).toBe(japaneseTitle);
      expect(palette.filter(({ command: id }) => id === commandId)).toEqual([
        { command: commandId, when: canvasPaletteWhen }
      ]);
      expect(keybindings.some(({ command: id }) => id === commandId)).toBe(false);
    }
  });

  it("preserves concise canonical English and Japanese labels on static Webview commands", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const expected = [
      ["nuinuiCAD.createFreePointAtPointer", "Create Coordinate Points", "座標点を作成"],
      ["nuinuiCAD.fitDrawing", "Fit Drawing", "図面をフィット"],
      ["nuinuiCAD.resetCanvasView", "Reset View", "表示をリセット"],
      ["nuinuiCAD.clearCanvasSelection", "Clear Selection", "選択を解除"],
      ["nuinuiCAD.convertPointToXYOffset", "XY Offset…", "XYオフセット…"],
      ["nuinuiCAD.convertPointToAngleDistanceOffset", "Angle-Distance Offset…", "角度と距離のオフセット…"],
      ["nuinuiCAD.selectParentGroup", "Select Parent Group", "親グループを選択"],
      ["nuinuiCAD.duplicateAsSnapshot", "Duplicate as Snapshot", "スナップショットとして複製"],
      ["nuinuiCAD.modulePreview.fitDrawing", "Fit Drawing", "図面をフィット"],
      ["nuinuiCAD.modulePreview.resetView", "Reset View", "表示をリセット"],
      ["nuinuiCAD.modulePreview.clearSelection", "Clear Selection", "選択を解除"],
      ["nuinuiCAD.resetOutputPreviewView", "Reset View", "表示をリセット"],
      ["nuinuiCAD.fitOutputPreview", "Fit Preview", "プレビューをフィット"],
      ["nuinuiCAD.clearOutputPreviewFocus", "Clear Focus", "フォーカスを解除"],
      ["nuinuiCAD.selectInstance", "Select Instance", "インスタンスを選択"],
      ["nuinuiCAD.goToSourceDefinition", "Go to Source Definition", "ソース定義へ移動"],
      ["nuinuiCAD.inlineModuleInstance", "Inline Module Instance", "Module instanceをインライン化"],
      ["nuinuiCAD.extractModule", "Extract Module", "Moduleを抽出"]
    ] as const;

    for (const [commandId, englishShortTitle, japaneseShortTitle] of expected) {
      const command = manifest.contributes?.commands?.find(({ command }) => command === commandId);
      const shortTitle = command?.shortTitle;
      expect(command?.category).toBe("nuinuiCAD");
      const englishTitle = resolveNlsToken(command!.title, english);
      const japaneseTitle = resolveNlsToken(command!.title, japanese);
      const coordinatePointTitle = commandId === "nuinuiCAD.createFreePointAtPointer";
      expect(englishTitle).toBe(coordinatePointTitle ? `nuinuiCAD: ${englishShortTitle}` : englishShortTitle);
      expect(japaneseTitle).toBe(coordinatePointTitle ? `nuinuiCAD: ${japaneseShortTitle}` : japaneseShortTitle);
      expect(`${command!.category}: ${englishTitle}`).toBe(coordinatePointTitle ? `nuinuiCAD: ${englishTitle}` : `nuinuiCAD: ${englishShortTitle}`);
      expect(`${command!.category}: ${japaneseTitle}`).toBe(coordinatePointTitle ? `nuinuiCAD: ${japaneseTitle}` : `nuinuiCAD: ${japaneseShortTitle}`);
      expect(shortTitle).toBe(`%command.${commandId.replace("nuinuiCAD.", "")}.shortTitle%`);
      expect(resolveNlsToken(shortTitle!, english)).toBe(englishShortTitle);
      expect(resolveNlsToken(shortTitle!, japanese)).toBe(japaneseShortTitle);
    }
  });

  it("uses localized canonical short titles for fixed Canvas shortcut rows", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const expected = [
      ["nuinuiCAD.selectInstance", "Select Instance", "インスタンスを選択"],
      ["nuinuiCAD.goToSourceDefinition", "Go to Source Definition", "ソース定義へ移動"],
      ["nuinuiCAD.inlineModuleInstance", "Inline Module Instance", "Module instanceをインライン化"],
      ["nuinuiCAD.extractModule", "Extract Module", "Moduleを抽出"]
    ] as const;

    for (const [commandId, englishShortTitle, japaneseShortTitle] of expected) {
      const command = manifest.contributes?.commands?.find(({ command }) => command === commandId);
      expect(command?.shortTitle).toBe(`%command.${commandId.replace("nuinuiCAD.", "")}.shortTitle%`);
      expect(resolveNlsToken(command!.shortTitle!, english)).toBe(englishShortTitle);
      expect(resolveNlsToken(command!.shortTitle!, japanese)).toBe(japaneseShortTitle);
    }
  });

  it("keeps target command enablement and permits surface-only Reference Pick", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const enablement = (commandId: string): string | undefined =>
      commands.find(({ command }) => command === commandId)?.enablement;

    expect(enablement("nuinuiCAD.revealInCanvas")).toBe(`${sourcePaletteWhen} && nuinuiCAD.revealInCanvasSourceTarget`);
    expect(enablement("nuinuiCAD.pickReferenceFromCanvas")).toBe(`${sourcePaletteWhen} && !editorReadonly`);
    expect(enablement("nuinuiCAD.goToSourceDefinition")).toBe(`${canvasPaletteWhen} && nuinuiCAD.canvasHasSelection`);
    expect(enablement("nuinuiCAD.duplicateAsSnapshot")).toBe(duplicateSnapshotEnablement);
    expect(enablement("nuinuiCAD.selectInstance")).toBe(`${canvasPaletteWhen} && nuinuiCAD.canvasCanSelectInstance`);
    expect(enablement("nuinuiCAD.inlineModuleInstance")).toBe(
      `(${sourcePaletteWhen} && nuinuiCAD.inlineModuleSourceTarget) || (${canvasPaletteWhen} && nuinuiCAD.inlineModuleCanvasTarget)`
    );
    expect(enablement("nuinuiCAD.extractModule")).toBe(
      `(${sourcePaletteWhen} && nuinuiCAD.extractModuleSourceTarget) || (${canvasPaletteWhen} && nuinuiCAD.extractModuleCanvasTarget)`
    );
  });

  it("keeps the canonical Convert commands and non-Source surfaces intact", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];
    const conversionCommands = [
      {
        id: "nuinuiCAD.convertPointToXYOffset",
        title: "%command.convertPointToXYOffset.title%",
        shortTitle: "%command.convertPointToXYOffset.shortTitle%"
      },
      {
        id: "nuinuiCAD.convertPointToAngleDistanceOffset",
        title: "%command.convertPointToAngleDistanceOffset.title%",
        shortTitle: "%command.convertPointToAngleDistanceOffset.shortTitle%"
      }
    ];

    for (const conversion of conversionCommands) {
      expect(commands.find(({ command }) => command === conversion.id)).toMatchObject({
        command: conversion.id,
        title: conversion.title,
        shortTitle: conversion.shortTitle,
        enablement: coordinatePointConversionEnablement
      });
      expect(commandPalette.find(({ command }) => command === conversion.id)?.when)
        .toBe(sourceOrCanvasPaletteWhen);
      expect(keybindings.some(({ command }) => command === conversion.id)).toBe(true);
    }

    expect((manifest.contributes?.menus?.["editor/context"] ?? []).some(({ submenu }) => submenu === "nuinuiCAD.convertPoint"))
      .toBe(false);
    expect(manifest.contributes?.menus?.["webview/context"]).toContainEqual({
      submenu: "nuinuiCAD.webview.convertPoint",
      when: coordinatePointConversionCanvasContextWhen,
      group: "1_modification@1"
    });
    expect(manifest.contributes?.menus?.["view/item/context"]).toContainEqual({
      submenu: "nuinuiCAD.convertPoint",
      when: coordinatePointConversionExplorerContextWhen,
      group: "1_modification@1"
    });

    expect(manifest.contributes?.menus?.["view/title"]?.some(({ command }) =>
      conversionCommands.some((conversion) => conversion.id === command))).toBe(false);
    expect(manifest.contributes?.configuration?.properties?.["nuinuiCAD.canvasRibbon.ribbons"]).toBeUndefined();
    expect(manifest.contributes?.menus?.["nuinuiCAD.convertPoint"]).toEqual([
      {
        command: "nuinuiCAD.convertPointToXYOffset",
        when: coordinatePointConversionSourceContextWhen
      },
      {
        command: "nuinuiCAD.convertPointToAngleDistanceOffset",
        when: coordinatePointConversionSourceContextWhen
      },
      {
        command: "nuinuiCAD.convertPointToXYOffset",
        when: coordinatePointConversionExplorerContextWhen
      },
      {
        command: "nuinuiCAD.convertPointToAngleDistanceOffset",
        when: coordinatePointConversionExplorerContextWhen
      }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.convertPoint"]).toEqual([
      {
        command: "nuinuiCAD.convertPointToXYOffset",
        when: coordinatePointConversionCanvasContextWhen
      },
      {
        command: "nuinuiCAD.convertPointToAngleDistanceOffset",
        when: coordinatePointConversionCanvasContextWhen
      }
    ]);
  });

  it("scopes open commands without making Module Preview Palette visibility caret-dependent", async () => {
    const manifest = await readManifest();
    const commandPalette = (manifest.contributes?.menus?.commandPalette ?? []).filter(({ command }) =>
      command !== undefined && commandIds.some((id) => id === command)
    );

    expect(commandPalette).toEqual([
      { command: "nuinuiCAD.openCanvas", when: sourceOrOutputPreviewPaletteWhen },
      { command: "nuinuiCAD.openOutputPreview", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.openModulePreview", when: sourcePaletteWhen },
      { command: "nuinuiCAD.editModulePreviewValues", when: modulePreviewPaletteWhen },
      { command: "nuinuiCAD.insertModulePreviewInstance", when: sourcePaletteWhen },
      { command: "nuinuiCAD.zoomInCanvas", when: canvasPaletteWhen },
      { command: "nuinuiCAD.zoomOutCanvas", when: canvasPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGridSnap", when: canvasPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGrid", when: canvasPaletteWhen },
      { command: "nuinuiCAD.configureCanvasGrid", when: canvasPaletteWhen },
      { command: "nuinuiCAD.goToSourceDefinition", when: canvasPaletteWhen },
      { command: "nuinuiCAD.revealInCanvas", when: sourcePaletteWhen },
      { command: "nuinuiCAD.revealInOutputPreview", when: sourcePaletteWhen },
      { command: "nuinuiCAD.pickReferenceFromCanvas", when: sourcePaletteWhen },
      { command: "nuinuiCAD.inlineModuleInstance", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.extractModule", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.convertPointToXYOffset", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.convertPointToAngleDistanceOffset", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.replaceGeometryReferences", when: sourcePaletteWhen },
      { command: "nuinuiCAD.stepSourceValueForward", when: sourcePaletteWhen },
      { command: "nuinuiCAD.stepSourceValueBackward", when: sourcePaletteWhen },
      { command: "nuinuiCAD.clearCanvasSelection", when: canvasPaletteWhen },
      { command: "nuinuiCAD.selectParentGroup", when: canvasPaletteWhen },
      { command: "nuinuiCAD.selectInstance", when: canvasPaletteWhen },
      { command: "nuinuiCAD.resetCanvasView", when: canvasPaletteWhen },
      { command: "nuinuiCAD.fitDrawing", when: canvasPaletteWhen },
      { command: "nuinuiCAD.resetOutputPreviewView", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.fitOutputPreview", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.clearOutputPreviewFocus", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.exportCurrentOutput", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.toggleCanvasPointNames", when: canvasPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGeometryNames", when: canvasPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasDirectionArrows", when: canvasPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasElementNames", when: "false" },
      { command: "nuinuiCAD.toggleCanvasPoints", when: canvasPaletteWhen },
      { command: "nuinuiCAD.duplicateAsSnapshot", when: activeCanvasTabPaletteWhen },
      { command: "nuinuiCAD.canvasUndo", when: "false" },
      { command: "nuinuiCAD.canvasRedo", when: "false" },
      { command: "nuinuiCAD.outputPreviewUndo", when: "false" },
      { command: "nuinuiCAD.outputPreviewRedo", when: "false" },
      { command: "nuinuiCAD.modulePreview.clearSelection", when: "false" },
      { command: "nuinuiCAD.modulePreview.resetView", when: "false" },
      { command: "nuinuiCAD.modulePreview.fitDrawing", when: "false" },
      { command: "nuinuiCAD.modulePreview.togglePointNames", when: "false" },
      { command: "nuinuiCAD.modulePreview.toggleGeometryNames", when: "false" },
      { command: "nuinuiCAD.modulePreview.togglePoints", when: "false" },
      { command: "nuinuiCAD.createGeometry", when: sourcePaletteWhen },
      { command: "nuinuiCAD.insertTemplate", when: sourceCreationContextWhen },
      { command: "nuinuiCAD.configureOfficialSnippets" },
      { command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationPaletteWhen }
    ]);
    expect(commandPalette.find(({ command }) => command === "nuinuiCAD.openModulePreview")?.when)
      .not.toContain("modulePreviewSourceTarget");
  });

  it("keeps the consolidated Source hierarchy and places Snapshot directly in Canvas element context", async () => {
    const manifest = await readManifest();
    expect(manifest.contributes?.menus?.["editor/context"]).toEqual([
      { command: "nuinuiCAD.createGeometry", when: sourceCreationContextWhen, group: "2_nuinuiCAD@0" },
      { command: "nuinuiCAD.sourceContext.insertTemplate", when: sourceCreationContextWhen, group: "2_nuinuiCAD@0.1" },
      { command: "nuinuiCAD.revealInCanvas", when: canvasRevealContextWhen, group: "2_nuinuiCAD@1" },
      { command: "nuinuiCAD.openCanvas", when: canvasOpenFallbackContextWhen, group: "2_nuinuiCAD@1" },
      { command: "nuinuiCAD.revealInOutputPreview", when: outputPreviewRevealContextWhen, group: "2_nuinuiCAD@2" },
      { command: "nuinuiCAD.openOutputPreview", when: outputPreviewOpenFallbackContextWhen, group: "2_nuinuiCAD@2" },
      { command: "nuinuiCAD.openModulePreview", when: modulePreviewContextWhen, group: "2_nuinuiCAD@3" },
      { command: "nuinuiCAD.editModulePreviewValues", when: modulePreviewContextWhen, group: "2_nuinuiCAD@3.1" },
      { command: "nuinuiCAD.sourceContext.insertModulePreviewInstance", when: "editorLangId == nui && resourceScheme == file && resourceExtname == .nui && nuinuiCAD.modulePreviewInsertAvailable", group: "2_nuinuiCAD@3.2" },
      { command: "nuinuiCAD.pickReferenceFromCanvas", when: referencePickContextWhen, group: "2_nuinuiCAD@6" },
      { command: "nuinuiCAD.stepSourceValueForward", when: sourceValueStepContextWhen, group: "2_nuinuiCAD@9" },
      { command: "nuinuiCAD.stepSourceValueBackward", when: sourceValueStepContextWhen, group: "2_nuinuiCAD@10" }
    ]);
    expect(manifest.contributes?.submenus).toEqual([
      { id: "nuinuiCAD.convertPoint", label: "%submenu.convert%" },
      { id: "nuinuiCAD.webview.canvasViewport", label: "%submenu.webview.viewport%" },
      { id: "nuinuiCAD.webview.canvasDisplay", label: "%submenu.webview.display%" },
      { id: "nuinuiCAD.webview.canvasGrid", label: "%submenu.webview.grid%" },
      { id: "nuinuiCAD.webview.modulePreviewDisplay", label: "%submenu.webview.display%" },
      { id: "nuinuiCAD.webview.convertPoint", label: "%submenu.webview.convertPoint%" }
    ]);
    expect(manifest.contributes?.menus?.["webview/context"]).toEqual([
      { command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationCanvasBlankWhen, group: "1_create@0" },
      { submenu: "nuinuiCAD.webview.canvasViewport", when: canvasBlankWhen, group: "2_view@1" },
      { submenu: "nuinuiCAD.webview.canvasDisplay", when: canvasBlankWhen, group: "2_view@2" },
      { submenu: "nuinuiCAD.webview.canvasGrid", when: canvasBlankWhen, group: "2_view@3" },
      { command: "nuinuiCAD.editModulePreviewValues", when: modulePreviewContextMenuWhen, group: "3_edit@2" },
      { command: "nuinuiCAD.insertModulePreviewInstance", when: "webviewId == 'nuinuiCAD.modulePreview' && nuinuiCAD.modulePreviewInsertAvailable && !inputFocus && !nuinuiCAD.webviewEditableFocus", group: "3_edit@3" },
      { command: "nuinuiCAD.clearCanvasSelection", when: `${canvasBlankWhen} && nuinuiCAD.canvasHasSelection`, group: "4_selection@1" },
      { submenu: "nuinuiCAD.webview.convertPoint", when: coordinatePointConversionCanvasContextWhen, group: "1_modification@1" },
      { command: "nuinuiCAD.selectParentGroup", when: canvasElementWhen, group: "1_modification@2" },
      { command: "nuinuiCAD.selectInstance", when: "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasCanSelectInstance", group: "1_modification@3" },
      { command: "nuinuiCAD.goToSourceDefinition", when: canvasElementWhen, group: "1_modification@4" },
      { command: "nuinuiCAD.inlineModuleInstance", when: inlineModuleCanvasContextWhen, group: "1_modification@7" },
      { command: "nuinuiCAD.extractModule", when: extractModuleCanvasContextWhen, group: "1_modification@8" },
      { command: "nuinuiCAD.duplicateAsSnapshot", when: canvasElementWhen, group: "1_modification@9" },
      { command: "nuinuiCAD.resetOutputPreviewView", when: "webviewId == 'nuinuiCAD.outputPreview' && webviewSection == 'blank'", group: "2_view@1" },
      { command: "nuinuiCAD.fitOutputPreview", when: "webviewId == 'nuinuiCAD.outputPreview' && webviewSection == 'blank'", group: "2_view@2" },
      { command: "nuinuiCAD.clearOutputPreviewFocus", when: "webviewId == 'nuinuiCAD.outputPreview' && (webviewSection == 'blank' || webviewSection == 'place')", group: "4_selection@1" },
      { command: "nuinuiCAD.modulePreview.fitDrawing", when: modulePreviewBlankWhen, group: "2_view@1" },
      { command: "nuinuiCAD.modulePreview.resetView", when: modulePreviewBlankWhen, group: "2_view@2" },
      { submenu: "nuinuiCAD.webview.modulePreviewDisplay", when: modulePreviewBlankWhen, group: "2_view@3" },
      { command: "nuinuiCAD.modulePreview.clearSelection", when: `${modulePreviewBlankWhen} && nuinuiCAD.canvasHasSelection`, group: "4_selection@1" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasViewport"]).toEqual([
      { command: "nuinuiCAD.zoomOutCanvas", when: canvasBlankWhen, group: "1_view@1" },
      { command: "nuinuiCAD.zoomInCanvas", when: canvasBlankWhen, group: "1_view@2" },
      { command: "nuinuiCAD.resetCanvasView", when: canvasBlankWhen, group: "1_view@3" },
      { command: "nuinuiCAD.fitDrawing", when: canvasBlankWhen, group: "1_view@4" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasDisplay"]).toEqual([
      { command: "nuinuiCAD.webview.showCanvasPoints", when: `${canvasBlankWhen} && !nuinuiCAD.showCanvasPoints`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.hideCanvasPoints", when: `${canvasBlankWhen} && nuinuiCAD.showCanvasPoints`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.showCanvasPointNames", when: `${canvasBlankWhen} && !nuinuiCAD.showCanvasPointNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.hideCanvasPointNames", when: `${canvasBlankWhen} && nuinuiCAD.showCanvasPointNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.showCanvasGeometryNames", when: `${canvasBlankWhen} && !nuinuiCAD.showCanvasGeometryNames`, group: "1_display@3" },
      { command: "nuinuiCAD.webview.hideCanvasGeometryNames", when: `${canvasBlankWhen} && nuinuiCAD.showCanvasGeometryNames`, group: "1_display@3" },
      { command: "nuinuiCAD.webview.showCanvasDirectionArrows", when: `${canvasBlankWhen} && !nuinuiCAD.showCanvasDirectionArrows`, group: "1_display@4" },
      { command: "nuinuiCAD.webview.hideCanvasDirectionArrows", when: `${canvasBlankWhen} && nuinuiCAD.showCanvasDirectionArrows`, group: "1_display@4" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasGrid"]).toEqual([
      { command: "nuinuiCAD.webview.showCanvasGrid", when: `${canvasBlankWhen} && !nuinuiCAD.canvasGridEnabled`, group: "1_grid@1" },
      { command: "nuinuiCAD.webview.hideCanvasGrid", when: `${canvasBlankWhen} && nuinuiCAD.canvasGridEnabled`, group: "1_grid@1" },
      { command: "nuinuiCAD.webview.canvasGridSettings", when: canvasBlankWhen, group: "1_grid@2" },
      { command: "nuinuiCAD.webview.enableCanvasGridSnap", when: `${canvasBlankWhen} && !nuinuiCAD.canvasGridSnapEnabled`, group: "1_grid@3" },
      { command: "nuinuiCAD.webview.disableCanvasGridSnap", when: `${canvasBlankWhen} && nuinuiCAD.canvasGridSnapEnabled`, group: "1_grid@3" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.modulePreviewDisplay"]).toEqual([
      { command: "nuinuiCAD.webview.modulePreview.showPointNames", when: `${modulePreviewBlankWhen} && !nuinuiCAD.showCanvasPointNames`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.modulePreview.hidePointNames", when: `${modulePreviewBlankWhen} && nuinuiCAD.showCanvasPointNames`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.modulePreview.showGeometryNames", when: `${modulePreviewBlankWhen} && !nuinuiCAD.showCanvasGeometryNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.modulePreview.hideGeometryNames", when: `${modulePreviewBlankWhen} && nuinuiCAD.showCanvasGeometryNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.modulePreview.showPoints", when: `${modulePreviewBlankWhen} && !nuinuiCAD.showCanvasPoints`, group: "1_display@3" },
      { command: "nuinuiCAD.webview.modulePreview.hidePoints", when: `${modulePreviewBlankWhen} && nuinuiCAD.showCanvasPoints`, group: "1_display@3" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.convertPoint"]).toEqual([
      { command: "nuinuiCAD.convertPointToXYOffset", when: coordinatePointConversionCanvasContextWhen },
      { command: "nuinuiCAD.convertPointToAngleDistanceOffset", when: coordinatePointConversionCanvasContextWhen }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.bake"]).toBeUndefined();
    const editorContextCommands = (manifest.contributes?.menus?.["editor/context"] ?? []).map(({ command, submenu }) => command ?? submenu);
    expect(editorContextCommands).toEqual([
      "nuinuiCAD.createGeometry",
      "nuinuiCAD.sourceContext.insertTemplate",
      "nuinuiCAD.revealInCanvas",
      "nuinuiCAD.openCanvas",
      "nuinuiCAD.revealInOutputPreview",
      "nuinuiCAD.openOutputPreview",
      "nuinuiCAD.openModulePreview",
      "nuinuiCAD.editModulePreviewValues",
      "nuinuiCAD.sourceContext.insertModulePreviewInstance",
      "nuinuiCAD.pickReferenceFromCanvas",
      "nuinuiCAD.stepSourceValueForward",
      "nuinuiCAD.stepSourceValueBackward"
    ]);
    expect(editorContextCommands).not.toContain("nuinuiCAD.inlineModuleInstance");
    expect(editorContextCommands).not.toContain("nuinuiCAD.extractModule");
    expect(editorContextCommands).not.toContain("nuinuiCAD.convertPoint");
    expect(editorContextCommands).not.toContain("nuinuiCAD.replaceGeometryReferences");
    expect(editorContextCommands).not.toContain("nuinuiCAD.fitOutputPreview");
    expect(editorContextCommands).not.toContain("nuinuiCAD.resetOutputPreviewView");
    expect(editorContextCommands).not.toContain("nuinuiCAD.clearOutputPreviewFocus");
    const commands = manifest.contributes?.commands ?? [];
    expect(commands.find(({ command }) => command === "nuinuiCAD.revealInCanvas")?.enablement)
      .toBe(`${sourcePaletteWhen} && nuinuiCAD.revealInCanvasSourceTarget`);
    expect(commands.find(({ command }) => command === "nuinuiCAD.openCanvas")?.enablement).toBeUndefined();
    expect(commands.find(({ command }) => command === "nuinuiCAD.revealInOutputPreview")?.enablement)
      .toBe(outputPreviewRevealEnablement);
    expect(commands.find(({ command }) => command === "nuinuiCAD.openOutputPreview")?.enablement).toBeUndefined();
    expect(commands.find(({ command }) => command === "nuinuiCAD.openModulePreview")?.enablement)
      .toBe(`${sourcePaletteWhen} && nuinuiCAD.modulePreviewSourceTarget`);
    expect(commands.find(({ command }) => command === "nuinuiCAD.editModulePreviewValues")?.enablement)
      .toBe(modulePreviewValueEditEnablement);
    expect(commands.find(({ command }) => command === "nuinuiCAD.insertModulePreviewInstance")?.enablement)
      .toBe(modulePreviewInsertEnablement);
    expect(manifest.contributes?.menus?.["editor/context"]?.slice(0, 4).every(({ when }) => !when.includes("canReveal")))
      .toBe(true);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.revealInOutputPreview")).toBe(true);
    const modulePreviewContextCommands = (manifest.contributes?.menus?.["webview/context"] ?? [])
      .filter(({ when }) => when.includes("nuinuiCAD.modulePreview"))
      .map(({ command }) => command);
    expect(modulePreviewContextCommands).not.toContain("nuinuiCAD.duplicateAsSnapshot");
    expect(modulePreviewContextCommands).not.toContain("nuinuiCAD.goToSourceDefinition");
    expect(manifest.contributes?.menus?.commandPalette ?? []).toContainEqual({
      command: "nuinuiCAD.toggleCanvasElementNames",
      when: "false"
    });
    for (const command of ["nuinuiCAD.outputPreviewUndo", "nuinuiCAD.outputPreviewRedo"] as const) {
      expect(manifest.contributes?.menus?.commandPalette ?? []).toContainEqual({ command, when: "false" });
    }
    for (const menuId of ["webview/context", "editor/context"] as const) {
      const contextCommands = (manifest.contributes?.menus?.[menuId] ?? []).map(({ command }) => command);
      expect(contextCommands).not.toContain("nuinuiCAD.toggleCanvasElementNames");
      expect(contextCommands).not.toContain("nuinuiCAD.outputPreviewUndo");
      expect(contextCommands).not.toContain("nuinuiCAD.outputPreviewRedo");
    }
  });

  it("cuts Create Geometry to Source and removes configured Canvas Quick Create", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const webviewContext = manifest.contributes?.menus?.["webview/context"] ?? [];
    expect(commands.filter(({ command }) => command === "nuinuiCAD.createGeometry")).toEqual([{
      command: "nuinuiCAD.createGeometry",
      title: "%command.createGeometry.title%"
    }]);
    expect(commandPalette.filter(({ command }) => command === "nuinuiCAD.createGeometry")).toEqual([{
      command: "nuinuiCAD.createGeometry",
      when: sourcePaletteWhen
    }]);
    expect(commands.filter(({ command }) => command === "nuinuiCAD.insertTemplate")).toEqual([{
      command: "nuinuiCAD.insertTemplate",
      title: "%command.insertTemplate.title%",
      category: "nuinuiCAD"
    }]);
    expect(commandPalette.filter(({ command }) => command === "nuinuiCAD.insertTemplate")).toEqual([{
      command: "nuinuiCAD.insertTemplate",
      when: sourceCreationContextWhen
    }]);
    expect(manifest.contributes?.keybindings?.filter(({ command }) => command === "nuinuiCAD.insertTemplate")).toEqual([{
      command: "nuinuiCAD.insertTemplate",
      key: "ctrl+shift+alt+t",
      mac: "ctrl+shift+t",
      when: sourceCreationKeybindingWhen
    }]);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.replaceGeometryReferences")).toBe(false);
    expect(commandPalette.some(({ command, when }) => command === "nuinuiCAD.createGeometry" && when === canvasPaletteWhen)).toBe(false);
    expect(webviewContext.some(({ command, submenu }) => command === "nuinuiCAD.createGeometry" || submenu === "nuinuiCAD.create")).toBe(false);
    expect(commands.some(({ command }) => command === "nuinuiCAD.configureQuickCreate" || (command ?? "").startsWith("nuinuiCAD.create."))).toBe(false);
    expect(commandPalette.some(({ command }) => command === "nuinuiCAD.configureQuickCreate" || (command ?? "").startsWith("nuinuiCAD.create."))).toBe(false);
    expect(manifest.contributes?.submenus?.some(({ id }) => id === "nuinuiCAD.create")).toBe(false);
    expect(manifest.contributes?.menus?.["nuinuiCAD.create"]).toBeUndefined();
    expect(manifest.contributes?.configuration?.properties?.["nuinuiCAD.canvasQuickCreate.commands"]).toBeUndefined();
    expect(commands.filter(({ command }) => command === "nuinuiCAD.createFreePointAtPointer")).toHaveLength(1);
    expect(webviewContext).toContainEqual({ command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationCanvasBlankWhen, group: "1_create@0" });
  });

  it("keeps official snippets user-owned and exposes configuration globally", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const editorContext = manifest.contributes?.menus?.["editor/context"] ?? [];
    const webviewContext = manifest.contributes?.menus?.["webview/context"] ?? [];

    expect(manifest.contributes?.snippets).toBeUndefined();
    expect(commands.filter(({ command }) => command === "nuinuiCAD.configureOfficialSnippets")).toEqual([{
      command: "nuinuiCAD.configureOfficialSnippets",
      title: "%command.configureOfficialSnippets.title%"
    }]);
    expect(commandPalette.filter(({ command }) => command === "nuinuiCAD.configureOfficialSnippets")).toEqual([{
      command: "nuinuiCAD.configureOfficialSnippets"
    }]);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.configureOfficialSnippets")).toBe(false);
    expect(editorContext.some(({ command }) => command === "nuinuiCAD.configureOfficialSnippets")).toBe(false);
    expect(webviewContext.some(({ command }) => command === "nuinuiCAD.configureOfficialSnippets")).toBe(false);
  });
});

describe("VS Code extension manifest keybindings", () => {
  it("keeps history chords surface-owned and declares broad writable-Source value-step chords", async () => {
    const manifest = await readManifest();
    const keybindings = manifest.contributes?.keybindings ?? [];

    expect(keybindings).toHaveLength(39);
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.stepSourceValueForward.keybinding",
      key: "ctrl+shift+.",
      mac: "shift+cmd+.",
      when: sourceValueStepKeybindingWhen
    });
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.stepSourceValueBackward.keybinding",
      key: "ctrl+shift+,",
      mac: "shift+cmd+,",
      when: sourceValueStepKeybindingWhen
    });
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.canvasUndo",
      key: "ctrl+z",
      mac: "cmd+z",
      when: canvasHistoryWhen
    });
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.canvasRedo",
      key: "ctrl+y",
      mac: "cmd+shift+z",
      when: canvasHistoryWhen
    });
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.outputPreviewUndo",
      key: "ctrl+z",
      mac: "cmd+z",
      when: outputPreviewHistoryWhen
    });
    expect(keybindings).toContainEqual({
      command: "nuinuiCAD.outputPreviewRedo",
      key: "ctrl+y",
      mac: "cmd+shift+z",
      when: outputPreviewHistoryWhen
    });
    expect(keybindings.some(({ key }) => key === "cmd+z")).toBe(false);
    expect(keybindings.some(({ key }) => key === "cmd+shift+z")).toBe(false);
    expect(keybindings.some(({ command }) =>
      command === "nuinuiCAD.toggleCanvasPointNames" || command === "nuinuiCAD.toggleCanvasGeometryNames" ||
      command === "nuinuiCAD.toggleCanvasDirectionArrows")).toBe(false);
    expect(keybindings.filter(({ command }) => command.includes("modulePreview"))).toEqual([
      {
        command: "nuinuiCAD.modulePreview.clearSelection",
        key: "ctrl+shift+alt+d",
        mac: "ctrl+shift+d",
        when: modulePreviewSelectionKeybindingWhen
      },
      {
        command: "nuinuiCAD.modulePreview.fitDrawing",
        key: "ctrl+shift+alt+f",
        mac: "ctrl+shift+f",
        when: modulePreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.modulePreview.resetView",
        key: "ctrl+shift+alt+r",
        mac: "ctrl+shift+r",
        when: modulePreviewKeybindingWhen
      }
    ]);
    for (const command of ["nuinuiCAD.stepSourceValueForward.keybinding", "nuinuiCAD.stepSourceValueBackward.keybinding"]) {
      const binding = keybindings.find((candidate) => candidate.command === command);
      expect(binding?.when).not.toContain("sourceValueStepTarget");
      expect(manifest.contributes?.commands?.some((candidate) => candidate.command === command)).toBe(false);
      expect(manifest.contributes?.menus?.commandPalette?.some((candidate) => candidate.command === command)).toBe(false);
    }
    expect(keybindings.some(({ command }) =>
      command === "nuinuiCAD.stepSourceValueForward" || command === "nuinuiCAD.stepSourceValueBackward")).toBe(false);
    expect(keybindings.some(({ command }) =>
      command === "nuinuiCAD.modulePreviewUndo" || command === "nuinuiCAD.modulePreviewRedo")).toBe(false);
  });

  it("declares the finalized dense v3 command-wide defaults with platform-specific focus ownership", async () => {
    const manifest = await readManifest();
    const keybindings = manifest.contributes?.keybindings ?? [];
    const expectedNewBindings = [
      {
        command: "nuinuiCAD.createGeometry",
        key: "ctrl+shift+alt+n",
        mac: "ctrl+shift+n",
        when: sourceCreationKeybindingWhen
      },
      {
        command: "nuinuiCAD.createFreePointAtPointer",
        key: "ctrl+shift+alt+n",
        mac: "ctrl+shift+n",
        when: coordinatePointCreationKeybindingWhen
      },
      {
        command: "nuinuiCAD.revealInCanvas",
        key: "ctrl+shift+alt+c",
        mac: "ctrl+shift+c",
        when: `${sourceKeybindingWhen} && nuinuiCAD.revealInCanvasSourceTarget`
      },
      {
        command: "nuinuiCAD.openCanvas",
        key: "ctrl+shift+alt+c",
        mac: "ctrl+shift+c",
        when: openCanvasKeybindingWhen
      },
      {
        command: "nuinuiCAD.revealInOutputPreview",
        key: "ctrl+shift+alt+o",
        mac: "ctrl+shift+o",
        when: `${sourceKeybindingWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`
      },
      {
        command: "nuinuiCAD.openOutputPreview",
        key: "ctrl+shift+alt+o",
        mac: "ctrl+shift+o",
        when: openOutputPreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.openModulePreview",
        key: "ctrl+shift+alt+v",
        mac: "ctrl+shift+v",
        when: `${sourceKeybindingWhen} && nuinuiCAD.modulePreviewSourceTarget`
      },
      {
        command: "nuinuiCAD.editModulePreviewValues",
        key: "ctrl+shift+alt+m",
        mac: "ctrl+shift+m",
        when: modulePreviewValueEditKeybindingWhen
      },
      {
        command: "nuinuiCAD.insertModulePreviewInstance",
        key: "ctrl+shift+alt+i",
        mac: "ctrl+shift+i",
        when: modulePreviewInsertKeybindingWhen
      },
      {
        command: "nuinuiCAD.inlineModuleInstance",
        key: "ctrl+shift+alt+l",
        mac: "ctrl+shift+l",
        when: inlineModuleKeybindingWhen
      },
      {
        command: "nuinuiCAD.extractModule",
        key: "ctrl+shift+alt+x",
        mac: "ctrl+shift+x",
        when: extractModuleKeybindingWhen
      },
      {
        command: "nuinuiCAD.selectInstance",
        key: "ctrl+shift+alt+i",
        mac: "ctrl+shift+i",
        when: `${canvasKeybindingWhen} && nuinuiCAD.canvasCanSelectInstance && ${webviewEditableFocusGuard}`
      },
      {
        command: "nuinuiCAD.selectParentGroup",
        key: "ctrl+shift+alt+u",
        mac: "ctrl+shift+u",
        when: canvasSelectionKeybindingWhen
      },
      {
        command: "nuinuiCAD.clearCanvasSelection",
        key: "ctrl+shift+alt+d",
        mac: "ctrl+shift+d",
        when: canvasSelectionKeybindingWhen
      },
      {
        command: "nuinuiCAD.modulePreview.clearSelection",
        key: "ctrl+shift+alt+d",
        mac: "ctrl+shift+d",
        when: modulePreviewSelectionKeybindingWhen
      },
      {
        command: "nuinuiCAD.clearOutputPreviewFocus",
        key: "ctrl+shift+alt+d",
        mac: "ctrl+shift+d",
        when: outputPreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.zoomInCanvas",
        key: "=",
        when: canvasFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.zoomInCanvas",
        key: "shift+=",
        when: canvasFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.zoomOutCanvas",
        key: "-",
        when: canvasFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.fitDrawing",
        key: "ctrl+shift+alt+f",
        mac: "ctrl+shift+f",
        when: canvasFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.modulePreview.fitDrawing",
        key: "ctrl+shift+alt+f",
        mac: "ctrl+shift+f",
        when: modulePreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.fitOutputPreview",
        key: "ctrl+shift+alt+f",
        mac: "ctrl+shift+f",
        when: outputPreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.resetCanvasView",
        key: "ctrl+shift+alt+r",
        mac: "ctrl+shift+r",
        when: canvasFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.modulePreview.resetView",
        key: "ctrl+shift+alt+r",
        mac: "ctrl+shift+r",
        when: modulePreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.resetOutputPreviewView",
        key: "ctrl+shift+alt+r",
        mac: "ctrl+shift+r",
        when: outputPreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.exportCurrentOutput",
        key: "ctrl+shift+alt+e",
        mac: "ctrl+shift+e",
        when: outputPreviewKeybindingWhen
      },
      {
        command: "nuinuiCAD.convertPointToXYOffset",
        key: "ctrl+shift+alt+y",
        mac: "ctrl+shift+y",
        when: coordinatePointConversionKeybindingWhen
      },
      {
        command: "nuinuiCAD.convertPointToAngleDistanceOffset",
        key: "ctrl+shift+alt+p",
        mac: "ctrl+shift+p",
        when: coordinatePointConversionKeybindingWhen
      },
      {
        command: "nuinuiCAD.insertTemplate",
        key: "ctrl+shift+alt+t",
        mac: "ctrl+shift+t",
        when: sourceCreationKeybindingWhen
      },
      {
        command: "nuinuiCAD.pickReferenceFromCanvas",
        key: "alt+enter",
        mac: "alt+enter",
        when: sourceKeybindingWhen
      },
      {
        command: "nuinuiCAD.goToSourceDefinition",
        key: "f12",
        mac: "f12",
        when: canvasSelectionWithoutEditableFocusKeybindingWhen
      }
    ];
    const newBindingCommands = expectedNewBindings.map(({ command }) => command);
    const existingBindingCommands = [
      "nuinuiCAD.stepSourceValueForward.keybinding",
      "nuinuiCAD.stepSourceValueBackward.keybinding",
      "nuinuiCAD.canvasUndo",
      "nuinuiCAD.canvasRedo",
      "nuinuiCAD.outputPreviewUndo",
      "nuinuiCAD.outputPreviewRedo"
    ];

    expect(keybindings).toHaveLength(existingBindingCommands.length + expectedNewBindings.length);
    expect(keybindings.filter(({ command }) => newBindingCommands.includes(command))).toEqual(expectedNewBindings);
    expect(keybindings.every(({ command }) =>
      existingBindingCommands.includes(command) || newBindingCommands.includes(command))).toBe(true);
    const insertBinding = expectedNewBindings.find(({ command }) => command === "nuinuiCAD.insertModulePreviewInstance");
    expect(insertBinding?.key).toBe("ctrl+shift+alt+i");
    expect(insertBinding?.mac).toBe("ctrl+shift+i");
    const insertWhenBranches = insertBinding?.when.split(" || ") ?? [];
    expect(insertWhenBranches).toHaveLength(2);
    const insertSourceWhen = insertWhenBranches[0] ?? "";
    const insertModulePreviewWhen = insertWhenBranches[1] ?? "";
    expect(insertSourceWhen).toContain("editorTextFocus");
    expect(insertSourceWhen).toContain("editorLangId == nui");
    expect(insertSourceWhen).toContain("resourceScheme == file");
    expect(insertSourceWhen).toContain("resourceExtname == .nui");
    expect(insertSourceWhen).toContain(modulePreviewInsertEnablement);
    expect(insertSourceWhen).not.toContain("!inputFocus");
    expect(insertSourceWhen).not.toContain("!nuinuiCAD.webviewEditableFocus");
    expect(insertModulePreviewWhen).toContain("activeWebviewPanelId == 'nuinuiCAD.modulePreview'");
    expect(insertModulePreviewWhen).toContain(modulePreviewInsertEnablement);
    expect(insertModulePreviewWhen).toContain("!inputFocus");
    expect(insertModulePreviewWhen).toContain("!nuinuiCAD.webviewEditableFocus");
    expect(expectedNewBindings.flatMap(({ key, mac }) => [key, mac].filter((shortcut): shortcut is string => typeof shortcut === "string"))
      .every((shortcut) => !shortcut.includes(" "))).toBe(true);
    expect(new Set(expectedNewBindings.map(({ command, key, when }) => `${command}::${key}::${when}`)).size)
      .toBe(expectedNewBindings.length);

    const denseLetterBindings = expectedNewBindings.filter(({ command }) =>
      command !== "nuinuiCAD.pickReferenceFromCanvas" && command !== "nuinuiCAD.goToSourceDefinition" &&
      command !== "nuinuiCAD.zoomInCanvas" && command !== "nuinuiCAD.zoomOutCanvas"
    );
    expect(denseLetterBindings.every(({ key, mac }) =>
      key.split("+").length === 4 && mac.split("+").length === 3
    )).toBe(true);
    expect(denseLetterBindings.some(({ mac }) => /^shift\+alt\+[a-z]$/.test(mac))).toBe(false);
    expect(keybindings.some(({ command, key, mac }) =>
      command === "nuinuiCAD.openModulePreview" && (key === "ctrl+shift+alt+m" || mac === "shift+alt+m")
    )).toBe(false);
    expect(keybindings.some(({ command, key, mac }) =>
      command === "nuinuiCAD.openModulePreview" && (key === "ctrl+shift+alt+v" || mac === "ctrl+shift+v")
    )).toBe(true);
    expect(keybindings.some(({ command }) => command.includes("toggle"))).toBe(false);
    expect(denseLetterBindings.filter(({ when }) => when.includes("activeWebviewPanelId"))
      .every(({ when }) => when.includes("!inputFocus") && when.includes("!nuinuiCAD.webviewEditableFocus"))).toBe(true);
    for (const command of ["nuinuiCAD.openCanvas", "nuinuiCAD.openOutputPreview", "nuinuiCAD.inlineModuleInstance", "nuinuiCAD.extractModule"]) {
      const when = expectedNewBindings.find((binding) => binding.command === command)?.when;
      expect(when).toContain("editorTextFocus");
      expect(when).toContain("!nuinuiCAD.webviewEditableFocus");
      expect(when?.split(" || ")[0]).not.toContain("webviewEditableFocus");
    }
    expect(expectedNewBindings.find(({ command }) => command === "nuinuiCAD.goToSourceDefinition")?.when)
      .toBe(canvasSelectionWithoutEditableFocusKeybindingWhen);

    for (const platform of ["key", "mac"] as const) {
      const seen = new Set<string>();
      for (const binding of keybindings) {
        const shortcut = platform === "mac" ? binding.mac ?? binding.key : binding.key;
        const signature = `${shortcut}::${binding.when}`;
        expect(seen.has(signature), `${platform} duplicate: ${signature}`).toBe(false);
        seen.add(signature);
      }
    }
  });
});

describe("VS Code Canvas fixed Ribbon contract", () => {
  it("removes arbitrary composition settings and Edit Ribbon contributions", async () => {
    const manifest = await readManifest();
    expect(manifest.contributes?.configuration?.properties?.["nuinuiCAD.canvasRibbon.ribbons"]).toBeUndefined();
    expect(manifest.contributes?.commands?.some(({ command }) => command === "nuinuiCAD.editCanvasRibbon")).toBe(false);
    expect(manifest.contributes?.menus?.commandPalette?.some(({ command }) => command === "nuinuiCAD.editCanvasRibbon")).toBe(false);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.editCanvasRibbon")).toBe(false);
    expect(JSON.stringify(manifest)).not.toContain("nuinuiCAD.canvasRibbon.ribbons");
    expect(JSON.stringify(manifest)).not.toContain("editCanvasRibbon");
  });

  it("uses explicit static Lucide imports without the dynamic all-icon path", async () => {
    const iconSource = await readFile(webviewIconSourcePath, "utf8");
    expect(iconSource).toContain('from "lucide-react"');
    expect(iconSource).not.toContain("lucide-react/dynamic");
    expect(iconSource).not.toContain("DynamicIcon");
    expect(iconSource).not.toContain("iconNames");
  });

  it("registers remappable Canvas-only Zoom In and Zoom Out with guarded defaults", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const commands = manifest.contributes?.commands ?? [];
    const palette = manifest.contributes?.menus?.commandPalette ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];

    for (const [id, title, englishTitle, japaneseTitle] of [
      ["nuinuiCAD.zoomInCanvas", "%command.zoomInCanvas.title%", "Zoom In", "拡大"],
      ["nuinuiCAD.zoomOutCanvas", "%command.zoomOutCanvas.title%", "Zoom Out", "縮小"]
    ] as const) {
      const command = commands.find(({ command }) => command === id);
      expect(command).toMatchObject({ command: id, title });
      expect(command?.enablement).toBeUndefined();
      expect(resolveNlsToken(command!.title, english)).toBe(englishTitle);
      expect(resolveNlsToken(command!.title, japanese)).toBe(japaneseTitle);
      expect(palette.filter(({ command: candidate }) => candidate === id)).toEqual([{ command: id, when: canvasPaletteWhen }]);
    }

    expect(keybindings.filter(({ command }) => command === "nuinuiCAD.zoomInCanvas" || command === "nuinuiCAD.zoomOutCanvas"))
      .toEqual([
        { command: "nuinuiCAD.zoomInCanvas", key: "=", when: canvasFocusKeybindingWhen },
        { command: "nuinuiCAD.zoomInCanvas", key: "shift+=", when: canvasFocusKeybindingWhen },
        { command: "nuinuiCAD.zoomOutCanvas", key: "-", when: canvasFocusKeybindingWhen }
      ]);
    expect(keybindings.find(({ command }) => command === "nuinuiCAD.resetCanvasView"))
      .toEqual({ command: "nuinuiCAD.resetCanvasView", key: "ctrl+shift+alt+r", mac: "ctrl+shift+r", when: canvasFocusKeybindingWhen });
    expect(keybindings.find(({ command }) => command === "nuinuiCAD.fitDrawing"))
      .toEqual({ command: "nuinuiCAD.fitDrawing", key: "ctrl+shift+alt+f", mac: "ctrl+shift+f", when: canvasFocusKeybindingWhen });
  });

  it("localizes the fixed Viewport, Display, and Grid context submenu names", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const expected = [
      ["nuinuiCAD.webview.canvasViewport", "Viewport", "表示範囲"],
      ["nuinuiCAD.webview.canvasDisplay", "Display", "表示"],
      ["nuinuiCAD.webview.canvasGrid", "Grid", "グリッド"]
    ] as const;

    for (const [id, englishLabel, japaneseLabel] of expected) {
      const submenu = manifest.contributes?.submenus?.find(({ id: candidate }) => candidate === id);
      expect(submenu).toBeDefined();
      expect(resolveNlsToken(submenu!.label, english)).toBe(englishLabel);
      expect(resolveNlsToken(submenu!.label, japanese)).toBe(japaneseLabel);
    }
  });
});

describe("VS Code Canvas grid configuration contribution", () => {
  it("declares localized settings with safe defaults and numeric validation", async () => {
    const manifest = await readManifest();
    const properties = manifest.contributes?.configuration?.properties ?? {};

    expect(properties["nuinuiCAD.canvas.grid.enabled"]).toMatchObject({
      type: "boolean",
      default: true,
      description: "%configuration.canvas.grid.enabled.description%"
    });
    expect(properties["nuinuiCAD.canvas.grid.spacingMm"]).toMatchObject({
      type: "number",
      default: 10,
      exclusiveMinimum: 0,
      description: "%configuration.canvas.grid.spacingMm.description%"
    });
    expect(properties["nuinuiCAD.canvas.grid.majorEvery"]).toMatchObject({
      type: "integer",
      default: 5,
      minimum: 1,
      description: "%configuration.canvas.grid.majorEvery.description%"
    });
    expect(properties["nuinuiCAD.canvas.grid.snapEnabled"]).toMatchObject({
      type: "boolean",
      default: false,
      description: "%configuration.canvas.grid.snapEnabled.description%"
    });
    expect(properties["nuinuiCAD.canvas.grid.snapEnabled"]).not.toHaveProperty("scope");

    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    for (const key of [
      "configuration.canvas.grid.enabled.description",
      "configuration.canvas.grid.spacingMm.description",
      "configuration.canvas.grid.majorEvery.description",
      "configuration.canvas.grid.snapEnabled.description"
    ]) {
      expect(typeof english[key]).toBe("string");
      expect(typeof japanese[key]).toBe("string");
    }
  });
});

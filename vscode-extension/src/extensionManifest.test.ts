import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

type Keybinding = {
  command: string;
  key: string;
  mac?: string;
  when: string;
  args?: unknown;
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
  activationEvents?: string[];
  contributes?: {
    snippets?: Array<{ language: string; path: string }>;
    configuration?: {
      properties?: Record<string, {
        scope?: string;
        type?: string;
        default?: unknown;
        maxItems?: number;
        description?: string;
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
      "nuinuiCAD.sourceContext"?: CommandPaletteMenu[];
      "nuinuiCAD.create"?: CommandPaletteMenu[];
      "nuinuiCAD.convertPoint"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasViewport"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasDisplay"?: CommandPaletteMenu[];
      "nuinuiCAD.webview.canvasGrid"?: CommandPaletteMenu[];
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
  "nuinuiCAD.addNamedObjectGeometry",
  "nuinuiCAD.editNamedObjectMembers",
  "nuinuiCAD.addReturnGeometry",
  "nuinuiCAD.openCanvas",
  "nuinuiCAD.exportSewingJson",
  "nuinuiCAD.showSeamLengths",
  "nuinuiCAD.openOutputPreview",
  "nuinuiCAD.inlineModuleInstance",
  "nuinuiCAD.extractModule",
  "nuinuiCAD.copyCanvasReference",
  "nuinuiCAD.goToSourceDefinition",
  "nuinuiCAD.revealInCanvas",
  "nuinuiCAD.revealInOutputPreview",
  "nuinuiCAD.pickReferenceFromCanvas",
  "nuinuiCAD.convertPointToXYOffset",
  "nuinuiCAD.convertPointToAngleDistanceOffset",
  "nuinuiCAD.replaceGeometryReferences",
  "nuinuiCAD.shortenReference",
  "nuinuiCAD.expandReference",
  "nuinuiCAD.convertPointToCoordinate",
  "nuinuiCAD.convertGeometryToConst",
  "nuinuiCAD.convertConstToDrawableGeometry",
  "nuinuiCAD.stepSourceValueForward",
  "nuinuiCAD.stepSourceValueBackward",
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
  "nuinuiCAD.toggleCanvasFills",
  "nuinuiCAD.toggleCanvasDraggableTargets",
  "nuinuiCAD.toggleCanvasElementNames",
  "nuinuiCAD.toggleCanvasPoints",
  "nuinuiCAD.toggleCanvasGridSnap",
  "nuinuiCAD.toggleCanvasGrid",
  "nuinuiCAD.configureCanvasGrid",
  "nuinuiCAD.duplicateAsSnapshot",
  "nuinuiCAD.createFreePointAtPointer"
] as const;
const webviewContextAliasIds = [
  "nuinuiCAD.webview.showCanvasPointNames",
  "nuinuiCAD.webview.hideCanvasPointNames",
  "nuinuiCAD.webview.showCanvasGeometryNames",
  "nuinuiCAD.webview.hideCanvasGeometryNames",
  "nuinuiCAD.webview.showCanvasDirectionArrows",
  "nuinuiCAD.webview.hideCanvasDirectionArrows",
  "nuinuiCAD.webview.showCanvasFills",
  "nuinuiCAD.webview.hideCanvasFills",
  "nuinuiCAD.webview.showCanvasDraggableTargets",
  "nuinuiCAD.webview.hideCanvasDraggableTargets",
  "nuinuiCAD.webview.showCanvasPoints",
  "nuinuiCAD.webview.hideCanvasPoints",
  "nuinuiCAD.webview.showCanvasGrid",
  "nuinuiCAD.webview.hideCanvasGrid",
  "nuinuiCAD.webview.canvasGridSettings",
  "nuinuiCAD.webview.enableCanvasGridSnap",
  "nuinuiCAD.webview.disableCanvasGridSnap",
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
  "nuinuiCAD.resetOutputPreviewView",
  "nuinuiCAD.fitOutputPreview",
  "nuinuiCAD.clearOutputPreviewFocus",
  "nuinuiCAD.selectInstance",
  "nuinuiCAD.copyCanvasReference",
  "nuinuiCAD.goToSourceDefinition",
  "nuinuiCAD.inlineModuleInstance",
  "nuinuiCAD.extractModule",
] as const;
const sourceContextTitles = [
  ["nuinuiCAD.addNamedObjectGeometry", "Add to Object…", "オブジェクトに追加…"],
  ["nuinuiCAD.editNamedObjectMembers", "Edit Object Members…", "メンバーを編集…"],
  ["nuinuiCAD.addReturnGeometry", "Add Geometry to Return", "return に図形を追加"],
  ["nuinuiCAD.revealInCanvas", "Reveal in Canvas", "Canvasで表示"],
  ["nuinuiCAD.openCanvas", "Open Canvas", "Canvasを開く"],
  ["nuinuiCAD.revealInOutputPreview", "Reveal in Output Preview", "Output Previewで表示"],
  ["nuinuiCAD.openOutputPreview", "Open Output Preview", "Output Previewを開く"],
  ["nuinuiCAD.pickReferenceFromCanvas", "Pick from Canvas", "Canvasから選択"],
  ["nuinuiCAD.stepSourceValueForward", "Step Source Value Forward", "ソース値を次へ進める"],
  ["nuinuiCAD.stepSourceValueBackward", "Step Source Value Backward", "ソース値を前へ戻す"]
] as const;
const sourceContextMenuId = "nuinuiCAD.sourceContext";
const canonicalCommandsWithCategory = new Set<string>([
  ...staticWebviewCanonicalCommandIds,
  "nuinuiCAD.exportSewingJson",
  "nuinuiCAD.showSeamLengths",
  ...sourceContextTitles.map(([id]) => id),
  "nuinuiCAD.shortenReference",
  "nuinuiCAD.expandReference",
  "nuinuiCAD.convertPointToCoordinate",
  "nuinuiCAD.convertGeometryToConst",
  "nuinuiCAD.convertConstToDrawableGeometry",
  "nuinuiCAD.zoomInCanvas",
  "nuinuiCAD.zoomOutCanvas"
]);
const canonicalCommandShortTitles: Partial<Record<(typeof commandIds)[number], string>> = {
  "nuinuiCAD.openCanvas": "Open Canvas",
  "nuinuiCAD.openOutputPreview": "Open Output Preview",
  "nuinuiCAD.convertPointToXYOffset": "XY Offset…",
  "nuinuiCAD.convertPointToAngleDistanceOffset": "Angle-Distance Offset…",
  "nuinuiCAD.selectParentGroup": "Select Belonging Range",
  "nuinuiCAD.inlineModuleInstance": "Inline Module Instance",
  "nuinuiCAD.extractModule": "Extract Module",
  "nuinuiCAD.goToSourceDefinition": "Go to Source Definition",
  "nuinuiCAD.selectInstance": "Select Instance",
  "nuinuiCAD.resetCanvasView": "Reset View",
  "nuinuiCAD.fitDrawing": "Fit Drawing",
  "nuinuiCAD.resetOutputPreviewView": "Reset View",
  "nuinuiCAD.fitOutputPreview": "Fit Preview",
  "nuinuiCAD.clearOutputPreviewFocus": "Clear Focus",
  "nuinuiCAD.duplicateAsSnapshot": "Save Snapshot to New File",
  "nuinuiCAD.clearCanvasSelection": "Clear Selection",
  "nuinuiCAD.createFreePointAtPointer": "Create Coordinate Points"
};
const sourcePaletteWhen = "editorLangId == nui && resourceScheme == file && resourceExtname == .nui";
const tsRevealContextWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsCanvasRevealAvailable)";
const tsVisualContextWhen = tsRevealContextWhen.replace("tsCanvasRevealAvailable","tsCanvasVisualAvailable");
const tsPickWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && resource in nuinuiCAD.tsCanvasVisualSources)";
const canvasRevealContextWhen = `(${sourcePaletteWhen} && nuinuiCAD.revealInCanvasSourceTarget) || ${tsVisualContextWhen}`;
const returnGeometryPaletteWhen="editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts)";
const returnGeometryContextWhen=returnGeometryPaletteWhen+" && !editorReadonly && nuinuiCAD.tsReturnGeometryAvailable";
const namedObjectContextWhen=returnGeometryPaletteWhen+" && !editorReadonly && nuinuiCAD.tsNamedObjectAvailable";
const sourceRevealPaletteWhen = `(${sourcePaletteWhen}) || ${tsRevealContextWhen}`;
const sourceVisualPaletteWhen = `(${sourcePaletteWhen}) || ${tsVisualContextWhen}`;
const sourceStepPaletteWhen = sourceRevealPaletteWhen.replace("nuinuiCAD.tsCanvasRevealAvailable)", "(nuinuiCAD.tsCanvasRevealAvailable || nuinuiCAD.tsCanvasEntryAvailable || nuinuiCAD.tsSourceValueStepTarget))");
const canvasDefinitionPaletteWhen = "activeCustomEditorId == 'nuinuiCAD.canvas' || activeCustomEditorId == 'nuinuiCAD.tsCanvas'";
const tsCanvasEntryContextWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsCanvasEntryAvailable)";
const canvasOpenFallbackContextWhen = `${sourcePaletteWhen} && !nuinuiCAD.revealInCanvasSourceTarget || (${tsCanvasEntryContextWhen} && !nuinuiCAD.tsCanvasRevealAvailable)`;
const outputPreviewRevealContextWhen = `${sourcePaletteWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`;
const outputPreviewOpenFallbackContextWhen = `${sourcePaletteWhen} && !nuinuiCAD.revealInOutputPreviewSourceTarget`;
const referencePickContextWhen = sourcePaletteWhen;
const tsConversionWhen = "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsCanvasRevealAvailable && !editorReadonly";
const coordinatePointConversionSourceContextWhen = `${sourcePaletteWhen} && !editorReadonly`;
const coordinatePointConversionCanvasContextWhen = "(webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasHasCoordinatePointConversionTarget) || (webviewId == 'nuinuiCAD.tsCanvas' && (webviewSection == 'element' || webviewSection == 'selection-element' || webviewSection == 'selection-blank') && nuinuiCAD.tsCanvasHasPointConversionTarget)";
const coordinatePointConversionEnablement = `((${coordinatePointConversionSourceContextWhen}) || (activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasHasCoordinatePointConversionTarget)) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasPointConversionTarget)`;
const outputPreviewRevealEnablement = `${sourcePaletteWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`;
const sourceValueStepKeybindingWhen = `editorTextFocus && ((${sourcePaletteWhen}) || ${tsRevealContextWhen.replace("nuinuiCAD.tsCanvasRevealAvailable)", "resource in nuinuiCAD.tsSourceValueStepSources)")}) && !editorReadonly`;
const sourceValueStepContextWhen = `(${sourcePaletteWhen} && !editorReadonly && nuinuiCAD.sourceValueStepTarget) || (${tsRevealContextWhen.replace("tsCanvasRevealAvailable","tsSourceValueStepTarget")} && !editorReadonly)`;
const inlineModuleCanvasContextWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.inlineModuleCanvasTarget";
const extractModuleCanvasContextWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.extractModuleCanvasTarget";
const sourceOrCanvasPaletteWhen = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui) || activeCustomEditorId == 'nuinuiCAD.canvas'";
const sourceOrOutputPreviewPaletteWhen = "(editorLangId == nui && resourceScheme == file && resourceExtname == .nui) || activeWebviewPanelId == 'nuinuiCAD.outputPreview' || (editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts))";
const canvasPaletteWhen = "activeCustomEditorId == 'nuinuiCAD.canvas'";
const activeCanvasTabPaletteWhen = "nuinuiCAD.activeCanvasTab";
const duplicateSnapshotEnablement = "nuinuiCAD.activeCanvasTab && nuinuiCAD.canvasHasSelection && (!nuinuiCAD.canvasSelectionReadOnly || nuinuiCAD.canvasPublicSnapshotReady)";
const coordinatePointCreationPaletteWhen = "(nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive) || (nuinuiCAD.tsCanvasCoordinatePointCreationAvailable && !nuinuiCAD.tsCanvasCoordinatePointCreationActive)";
const sourceKeybindingWhen = `editorTextFocus && ${sourcePaletteWhen}`;
const canvasKeybindingWhen = `${canvasPaletteWhen}`;
const webviewEditableFocusGuard = "!inputFocus && !nuinuiCAD.webviewEditableFocus";
const canvasFocusKeybindingWhen = `${canvasKeybindingWhen} && ${webviewEditableFocusGuard}`;
const viewportPaletteWhen = `${canvasPaletteWhen} || activeCustomEditorId == 'nuinuiCAD.tsCanvas'`;
const viewportFocusKeybindingWhen = `(${canvasPaletteWhen} || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && !terminalFocus && !inQuickOpen)) && ${webviewEditableFocusGuard}`;
const outputPreviewKeybindingWhen = `activeWebviewPanelId == 'nuinuiCAD.outputPreview' && ${webviewEditableFocusGuard}`;
const canvasDefinitionWhen = "(nuinuiCAD.canvasHasSelection || nuinuiCAD.canvasCanDefineGeneratedSelection)";
const canvasDefinitionKeybindingWhen = `${canvasKeybindingWhen} && ((nuinuiCAD.canvasHasSelection && !nuinuiCAD.canvasHasMultipleSelection && !nuinuiCAD.canvasCanExplainOverlap) || ((nuinuiCAD.canvasCanDefineGeneratedSelection || nuinuiCAD.canvasCanExplainOverlap || nuinuiCAD.canvasCanExplainMissingDefinition) && !nuinuiCAD.webviewEditableFocus) || (nuinuiCAD.canvasCanExplainMultiDefinition && !nuinuiCAD.webviewEditableFocus && !terminalFocus)) && !inputFocus`;
const canvasClearWhen = "(nuinuiCAD.canvasHasSelection || nuinuiCAD.canvasHasGeneratedSelection || nuinuiCAD.canvasHasMultipleSelection || nuinuiCAD.canvasHasRangeSelection)";
const inlineModuleKeybindingWhen = `(${sourceKeybindingWhen} && !editorReadonly && nuinuiCAD.inlineModuleSourceTarget) || (${canvasKeybindingWhen} && nuinuiCAD.inlineModuleCanvasTarget && ${webviewEditableFocusGuard})`;
const extractModuleKeybindingWhen = `(${sourceKeybindingWhen} && !editorReadonly && nuinuiCAD.extractModuleSourceTarget) || (${canvasKeybindingWhen} && nuinuiCAD.extractModuleCanvasTarget && ${webviewEditableFocusGuard})`;
const tsCanvasEntryKeybindingWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && resource in nuinuiCAD.tsCanvasEntrySources)";
const openCanvasKeybindingWhen = `(${sourceKeybindingWhen} && !nuinuiCAD.revealInCanvasSourceTarget) || (${outputPreviewKeybindingWhen}) || (editorTextFocus && ${tsCanvasEntryKeybindingWhen} && resource not in nuinuiCAD.tsCanvasVisualSources)`;
const openOutputPreviewKeybindingWhen = `(${sourceKeybindingWhen} && !nuinuiCAD.revealInOutputPreviewSourceTarget) || (${canvasFocusKeybindingWhen})`;
const coordinatePointConversionKeybindingWhen = `((${sourceKeybindingWhen} && !editorReadonly) || (${canvasKeybindingWhen} && nuinuiCAD.canvasHasCoordinatePointConversionTarget && ${webviewEditableFocusGuard})) || (editorTextFocus && ${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasPointConversionTarget && !terminalFocus && !inQuickOpen && !inputFocus && !nuinuiCAD.webviewEditableFocus)`;
const canvasBusySaveWhen = "(activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasNativeEditPending && !terminalFocus) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasNativeEditPending && !terminalFocus && !inQuickOpen)";
const canvasHistoryWhen = "(activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasNativeEditPending && !inputFocus && !nuinuiCAD.webviewEditableFocus && !terminalFocus) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasNativeEditPending && !inputFocus && !nuinuiCAD.webviewEditableFocus && !terminalFocus && !inQuickOpen)";
const outputPreviewHistoryWhen = "activeWebviewPanelId == 'nuinuiCAD.outputPreview'";
const canvasBlankWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'blank'";
const sharedCanvasBlankWhen = "(webviewId == 'nuinuiCAD.canvas' || webviewId == 'nuinuiCAD.tsCanvas') && webviewSection == 'blank'";
const sharedCanvasElementWhen = "(webviewId == 'nuinuiCAD.canvas' || webviewId == 'nuinuiCAD.tsCanvas') && webviewSection == 'element'";
const coordinatePointCreationCanvasBlankWhen = `(${canvasBlankWhen} && nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive) || (webviewId == 'nuinuiCAD.tsCanvas' && webviewSection == 'blank' && nuinuiCAD.tsCanvasCoordinatePointCreationAvailable && !nuinuiCAD.tsCanvasCoordinatePointCreationActive)`;
const coordinatePointCreationKeybindingWhen = "((nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive) || (nuinuiCAD.tsCanvasCoordinatePointCreationAvailable && !nuinuiCAD.tsCanvasCoordinatePointCreationActive)) && !inputFocus && !nuinuiCAD.webviewEditableFocus";
const canvasElementWhen = "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasHasSelection";
const duplicateSnapshotCanvasContextWhen = `${canvasElementWhen} && (!nuinuiCAD.canvasSelectionReadOnly || nuinuiCAD.canvasPublicSnapshotReady)`;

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
  it("activates on TypeScript before contextual Source commands need to publish eligibility", async () => {
    const manifest = await readManifest();
    expect(manifest.activationEvents).toContain("onLanguage:typescript");
    expect(manifest.activationEvents).not.toContain("*");
    expect(manifest.activationEvents).not.toContain("onStartupFinished");
  });

  it("#2305 / #2404 contribute five window-scope display booleans with initial-only English and Japanese descriptions", async () => {
    const props = (await readManifest()).contributes?.configuration?.properties ?? {};
    const en = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const ja = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const expected = {
      showPoints: true, showPointNames: true, showGeometryNames: false, showDirectionArrows: false, showFills: true,
    };
    const prefix = "nuinuiCAD.canvas.display.";
    expect(Object.keys(props).filter(key => key.startsWith(prefix)).sort())
      .toEqual(Object.keys(expected).map(key => prefix + key).sort());
    for (const [key, defaultValue] of Object.entries(expected)) {
      const property = props[prefix + key]!;
      expect(property).toMatchObject({ type: "boolean", scope: "window", default: defaultValue });
      expect(property.description).toBe(`%configuration.canvas.display.${key}.description%`);
      expect(resolveNlsToken(property.description!, en)).toContain("when opening a new Canvas");
      expect(resolveNlsToken(property.description!, ja)).toMatch(/新しく Canvas を開いたとき.*初期表示/);
    }
  });

  it("does not contribute retired ordinary Canvas delete or duplicate commands", async () => {
    const manifest = await readManifest();
    const contributions = JSON.stringify(manifest.contributes);
    expect(contributions).not.toContain("deleteSelectedElement");
    expect(contributions).not.toContain("duplicateSelectedElement");
    expect(contributions).toContain("duplicateAsSnapshot");
  });

  it("does not contribute the retired browser image picker to any native surface", async () => {
    const manifest = await readManifest();
    expect(JSON.stringify(manifest.contributes)).not.toContain("addImage");
  });

  it("does not contribute retired Inspector commands to any native surface", async () => {
    const manifest = await readManifest();
    const contributions = JSON.stringify(manifest.contributes);
    expect(contributions).not.toContain("toggleInspectorPanel");
    expect(contributions).not.toContain("toggleElementInfoPanel");
  });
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
    const snapshotMenuId = "nuinuiCAD.webview.duplicateAsSnapshot";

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
    expect(resolveNlsToken(snapshot!.title, english)).toBe("Save Snapshot to New File");
    expect(resolveNlsToken(snapshot!.title, japanese)).toBe("スナップショットを新規ファイルに保存");
    expect((menus?.commandPalette ?? []).filter(({ command }) => command === snapshotId)).toEqual([
      { command: snapshotId, when: activeCanvasTabPaletteWhen }
    ]);
    expect(commands.find(({ command }) => command === snapshotMenuId)).toEqual({
      ...snapshot,
      command: snapshotMenuId,
      enablement: "nuinuiCAD.canvasSnapshotReady || nuinuiCAD.canvasPublicSnapshotReady"
    });
    expect((menus?.commandPalette ?? []).filter(({ command }) => command === snapshotMenuId)).toEqual([
      { command: snapshotMenuId, when: "false" }
    ]);
    expect((menus?.["webview/context"] ?? []).filter(({ command }) => command === snapshotId || command === snapshotMenuId)).toEqual([
      { command: snapshotMenuId, when: duplicateSnapshotCanvasContextWhen, group: "1_modification@9" }
    ]);
    expect(keybindings.some(({ command }) => command === snapshotId || command === snapshotMenuId)).toBe(false);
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
      } else if (command.command === "nuinuiCAD.zoomInCanvas" || command.command === "nuinuiCAD.zoomOutCanvas"
        || command.command === "nuinuiCAD.shortenReference" || command.command === "nuinuiCAD.expandReference"
        || command.command === "nuinuiCAD.convertPointToCoordinate" || command.command === "nuinuiCAD.exportSewingJson"
        || command.command === "nuinuiCAD.showSeamLengths"
        || command.command === "nuinuiCAD.convertGeometryToConst" || command.command === "nuinuiCAD.convertConstToDrawableGeometry"
        || sourceContextTitles.some(([id]) => id === command.command)) {
        expect(command.category).toBe("nuinuiCAD");
        expect(japanese[titleKey]).not.toMatch(/^nuinuiCAD: /);
      } else {
        expect(japanese[titleKey]).toMatch(/^nuinuiCAD: /);
      }
      if (command.shortTitle !== undefined) {
        const shortTitleKey = command.shortTitle.slice(1, -1);
        expect(japanese[shortTitleKey]).not.toBe(english[shortTitleKey]);
      }
    }

    const tShortcutText = /(?:ctrl|cmd|control|command|⌃|⌘)\s*\+\s*(?:shift|⇧)\s*\+\s*t/i;
    for (const commandId of ["nuinuiCAD.replaceGeometryReferences"] as const) {
      const command = commands.find(({ command: id }) => id === commandId);
      expect(command).toBeDefined();
      expect(resolveNlsToken(command!.title, english)).not.toMatch(tShortcutText);
      expect(resolveNlsToken(command!.title, japanese)).not.toMatch(tShortcutText);
    }
  });

  it("uses an unprefixed native Source submenu with exact English/Japanese labels and preserves Palette presentation", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const submenu = manifest.contributes?.submenus?.filter(({ id }) => id === sourceContextMenuId);
    expect(submenu).toEqual([{ id: sourceContextMenuId, label: "%submenu.sourceContext%" }]);
    expect(resolveNlsToken(submenu![0]!.label, english)).toBe("nuinuiCAD");
    expect(resolveNlsToken(submenu![0]!.label, japanese)).toBe("nuinuiCAD");
    for (const [id, expectedEnglish, expectedJapanese] of sourceContextTitles) {
      const command = commands.find(({ command }) => command === id);
      expect(command).toBeDefined();
      expect(command?.category).toBe("nuinuiCAD");
      expect(resolveNlsToken(command!.title, english), id).toBe(expectedEnglish);
      expect(resolveNlsToken(command!.title, japanese), id).toBe(expectedJapanese);
      expect(`${command!.category}: ${resolveNlsToken(command!.title, english)}`).toBe(`nuinuiCAD: ${expectedEnglish}`);
      expect(`${command!.category}: ${resolveNlsToken(command!.title, japanese)}`).toBe(`nuinuiCAD: ${expectedJapanese}`);
    }

    const sourcePaletteCommands = [
      "nuinuiCAD.addNamedObjectGeometry",
      "nuinuiCAD.editNamedObjectMembers",
      "nuinuiCAD.addReturnGeometry",
      "nuinuiCAD.exportSewingJson",
      "nuinuiCAD.showSeamLengths",
      "nuinuiCAD.openCanvas",
      "nuinuiCAD.openOutputPreview",
      "nuinuiCAD.inlineModuleInstance",
      "nuinuiCAD.extractModule",
      "nuinuiCAD.revealInCanvas",
      "nuinuiCAD.revealInOutputPreview",
      "nuinuiCAD.pickReferenceFromCanvas",
      "nuinuiCAD.convertPointToXYOffset",
      "nuinuiCAD.convertPointToAngleDistanceOffset",
      "nuinuiCAD.replaceGeometryReferences",
      "nuinuiCAD.shortenReference",
      "nuinuiCAD.expandReference",
      "nuinuiCAD.stepSourceValueForward",
      "nuinuiCAD.stepSourceValueBackward"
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
      "Add to Object…",
      "Edit Object Members…",
      "Add Geometry to Return",
      "Open Canvas",
      "Export Sewing JSON",
      "Show Seam Lengths",
      "Open Output Preview",
      "Inline Module Instance",
      "Extract Module",
      "Copy Reference",
      "Go to Source Definition",
      "Reveal in Canvas",
      "Reveal in Output Preview",
      "Pick from Canvas",
      "XY Offset…",
      "Angle-Distance Offset…",
      "nuinuiCAD: Replace Geometry References",
      "Shorten Reference",
      "Expand Reference",
      "Convert Point to Coordinate",
      "Convert Geometry to Const",
      "Convert Const to Drawable Geometry",
      "Step Source Value Forward",
      "Step Source Value Backward",
      "nuinuiCAD: Undo Output Preview Source Edit",
      "nuinuiCAD: Redo Output Preview Source Edit",
      "Clear Selection",
      "Select Belonging Range",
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
      "nuinuiCAD: Toggle Canvas Fills",
      "nuinuiCAD: Toggle Draggable Targets",
      "nuinuiCAD: Toggle Canvas Element Names (Legacy)",
      "nuinuiCAD: Toggle Canvas Points",
      "nuinuiCAD: Toggle Grid Snap",
      "nuinuiCAD: Toggle Grid",
      "nuinuiCAD: Configure Canvas Grid…",
      "Save Snapshot to New File",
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
      "Show Fills",
      "Hide Fills",
      "Show Draggable Targets",
      "Hide Draggable Targets",
      "Show Points",
      "Hide Points",
      "Show Grid",
      "Hide Grid",
      "Grid Settings…",
      "Enable Grid Snap",
      "Disable Grid Snap"
    ]);
    expect(aliases.map(({ title }) => resolveNlsToken(title, japanese))).toEqual([
      "点名を表示",
      "点名を非表示",
      "ジオメトリ名を表示",
      "ジオメトリ名を非表示",
      "方向を表示",
      "方向を非表示",
      "塗りを表示",
      "塗りを非表示",
      "ドラッグ可能箇所を表示",
      "ドラッグ可能箇所を非表示",
      "点を表示",
      "点を非表示",
      "グリッドを表示",
      "グリッドを非表示",
      "グリッド設定…",
      "グリッドスナップを有効にする",
      "グリッドスナップを無効にする"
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
      { command: "nuinuiCAD.toggleCanvasGridSnap", when: viewportPaletteWhen }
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
        { command: commandId, when: viewportPaletteWhen }
      ]);
      expect(keybindings.some(({ command: id }) => id === commandId)).toBe(false);
    }
  });

  it("preserves canonical Palette titles and concise static Webview menu labels", async () => {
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
      ["nuinuiCAD.selectParentGroup", "Select Belonging Range", "所属範囲を選択"],
      ["nuinuiCAD.duplicateAsSnapshot", "Save Snapshot to New File", "スナップショットを新規ファイルに保存"],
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
      const japanesePaletteTitle = commandId === "nuinuiCAD.convertPointToXYOffset" ? "XYオフセットに変換…"
        : commandId === "nuinuiCAD.convertPointToAngleDistanceOffset" ? "角度と距離のオフセットに変換…" : japaneseShortTitle;
      expect(japaneseTitle).toBe(coordinatePointTitle ? `nuinuiCAD: ${japanesePaletteTitle}` : japanesePaletteTitle);
      expect(`${command!.category}: ${englishTitle}`).toBe(coordinatePointTitle ? `nuinuiCAD: ${englishTitle}` : `nuinuiCAD: ${englishShortTitle}`);
      expect(`${command!.category}: ${japaneseTitle}`).toBe(coordinatePointTitle ? `nuinuiCAD: ${japaneseTitle}` : `nuinuiCAD: ${japanesePaletteTitle}`);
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

  it("keeps Clear Selection enablement tied to a current Canvas selection", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.clearCanvasSelection");
    expect(command?.enablement).toBe(`(${canvasPaletteWhen} && ${canvasClearWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasSelection)`);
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
        .toBe(`(${sourceOrCanvasPaletteWhen}) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas')`);
      expect(keybindings.some(({ command }) => command === conversion.id)).toBe(true);
    }

    expect((manifest.contributes?.menus?.["editor/context"] ?? []).some(({ submenu }) => submenu === "nuinuiCAD.convertPoint"))
      .toBe(false);
    expect(manifest.contributes?.menus?.["webview/context"]).toContainEqual({
      submenu: "nuinuiCAD.webview.convertPoint",
      when: coordinatePointConversionCanvasContextWhen,
      group: "1_modification@1"
    });
    expect(manifest.contributes?.configuration?.properties?.["nuinuiCAD.canvasRibbon.ribbons"]).toBeUndefined();
    expect(manifest.contributes?.menus?.["nuinuiCAD.convertPoint"]).toBeUndefined();
    expect(JSON.stringify(manifest)).not.toContain("nuinuiCAD.coordinatePointConversionSourceTarget");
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

  it("scopes the Named object addition chord to the eligible editable TypeScript Source", async () => {
    const manifest=await readManifest()
    const keys=manifest.contributes?.keybindings??[]
    expect(keys.filter(key=>key.command==="nuinuiCAD.addNamedObjectGeometry")).toEqual([
      {command:"nuinuiCAD.addNamedObjectGeometry",key:"ctrl+k ctrl+shift+a",mac:"cmd+k cmd+shift+a",when:"editorTextFocus && "+namedObjectContextWhen}
    ])
    expect(keys.filter(key=>key.key==="ctrl+k ctrl+shift+a"||key.mac==="cmd+k cmd+shift+a")).toHaveLength(1)
  });

  it("scopes the current open commands by surface", async () => {
    const manifest = await readManifest();
    const commandPalette = (manifest.contributes?.menus?.commandPalette ?? []).filter(({ command }) =>
      command !== undefined && commandIds.some((id) => id === command)
    );

    expect(commandPalette).toEqual([
      { command: "nuinuiCAD.addNamedObjectGeometry", when: returnGeometryPaletteWhen },
      { command: "nuinuiCAD.editNamedObjectMembers", when: returnGeometryPaletteWhen },
      { command: "nuinuiCAD.addReturnGeometry", when: returnGeometryPaletteWhen },
      { command: "nuinuiCAD.openCanvas", when: sourceOrOutputPreviewPaletteWhen },
      { command: "nuinuiCAD.exportSewingJson", when: sourcePaletteWhen },
      { command: "nuinuiCAD.showSeamLengths", when: sourcePaletteWhen },
      { command: "nuinuiCAD.openOutputPreview", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.zoomInCanvas", when: viewportPaletteWhen },
      { command: "nuinuiCAD.zoomOutCanvas", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGridSnap", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGrid", when: viewportPaletteWhen },
      { command: "nuinuiCAD.configureCanvasGrid", when: viewportPaletteWhen },
      { command: "nuinuiCAD.copyCanvasReference", when: canvasDefinitionPaletteWhen },
      { command: "nuinuiCAD.goToSourceDefinition", when: canvasDefinitionPaletteWhen },
      { command: "nuinuiCAD.revealInCanvas", when: sourceVisualPaletteWhen },
      { command: "nuinuiCAD.revealInOutputPreview", when: sourcePaletteWhen },
      { command: "nuinuiCAD.pickReferenceFromCanvas", when: sourcePaletteWhen+" || "+tsPickWhen },
      { command: "nuinuiCAD.inlineModuleInstance", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.extractModule", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.convertPointToXYOffset", when: `(${sourceOrCanvasPaletteWhen}) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas')` },
      { command: "nuinuiCAD.convertPointToAngleDistanceOffset", when: `(${sourceOrCanvasPaletteWhen}) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas')` },
      { command: "nuinuiCAD.replaceGeometryReferences", when: sourcePaletteWhen },
      { command: "nuinuiCAD.shortenReference", when: sourcePaletteWhen },
      { command: "nuinuiCAD.expandReference", when: sourcePaletteWhen },
      { command: "nuinuiCAD.convertPointToCoordinate", when: `(${sourcePaletteWhen}) || (${tsConversionWhen})` },
      { command: "nuinuiCAD.convertGeometryToConst", when: sourceOrCanvasPaletteWhen },
      { command: "nuinuiCAD.convertConstToDrawableGeometry", when: sourcePaletteWhen },
      { command: "nuinuiCAD.stepSourceValueForward", when: sourceStepPaletteWhen },
      { command: "nuinuiCAD.stepSourceValueBackward", when: sourceStepPaletteWhen },
      { command: "nuinuiCAD.clearCanvasSelection", when: viewportPaletteWhen },
      { command: "nuinuiCAD.selectParentGroup", when: viewportPaletteWhen },
      { command: "nuinuiCAD.selectInstance", when: viewportPaletteWhen },
      { command: "nuinuiCAD.resetCanvasView", when: viewportPaletteWhen },
      { command: "nuinuiCAD.fitDrawing", when: viewportPaletteWhen },
      { command: "nuinuiCAD.resetOutputPreviewView", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.fitOutputPreview", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.clearOutputPreviewFocus", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.exportCurrentOutput", when: "activeWebviewPanelId == 'nuinuiCAD.outputPreview'" },
      { command: "nuinuiCAD.toggleCanvasPointNames", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasGeometryNames", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasDirectionArrows", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasFills", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasDraggableTargets", when: viewportPaletteWhen },
      { command: "nuinuiCAD.toggleCanvasElementNames", when: "false" },
      { command: "nuinuiCAD.toggleCanvasPoints", when: viewportPaletteWhen },
      { command: "nuinuiCAD.duplicateAsSnapshot", when: activeCanvasTabPaletteWhen },
      { command: "nuinuiCAD.outputPreviewUndo", when: "false" },
      { command: "nuinuiCAD.outputPreviewRedo", when: "false" },
      { command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationPaletteWhen }
    ]);
  });

  it("keeps the consolidated Source hierarchy and places Snapshot directly in Canvas element context", async () => {
    const manifest = await readManifest();
    const menus = manifest.contributes?.menus;
    expect(menus?.["editor/context"]).toEqual([
      { submenu: sourceContextMenuId, when: sourceRevealPaletteWhen.replace("nuinuiCAD.tsCanvasRevealAvailable","(nuinuiCAD.tsCanvasRevealAvailable || nuinuiCAD.tsCanvasVisualAvailable)")+` || (${returnGeometryContextWhen.replace("nuinuiCAD.tsReturnGeometryAvailable","(nuinuiCAD.tsReturnGeometryAvailable || nuinuiCAD.tsNamedObjectAvailable)")}) || ${tsCanvasEntryContextWhen} || (editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsSourceValueStepTarget && !editorReadonly)`, group: "2_nuinuiCAD@1" }
    ]);
    expect(menus?.[sourceContextMenuId]).toEqual([
      { command: "nuinuiCAD.addNamedObjectGeometry", when: namedObjectContextWhen, group: "2_reference@3" },
      { command: "nuinuiCAD.editNamedObjectMembers", when: namedObjectContextWhen.replace("tsNamedObjectAvailable","tsNamedMemberEditAvailable"), group: "2_reference@4" },
      { command: "nuinuiCAD.addReturnGeometry", when: returnGeometryContextWhen, group: "2_reference@2" },
      { command: "nuinuiCAD.revealInCanvas", when: canvasRevealContextWhen, group: "1_view@1" },
      { command: "nuinuiCAD.openCanvas", when: canvasOpenFallbackContextWhen, group: "1_view@1" },
      { command: "nuinuiCAD.revealInOutputPreview", when: outputPreviewRevealContextWhen, group: "1_view@2" },
      { command: "nuinuiCAD.openOutputPreview", when: outputPreviewOpenFallbackContextWhen, group: "1_view@2" },
      { command: "nuinuiCAD.pickReferenceFromCanvas", when: referencePickContextWhen+" || "+tsPickWhen, group: "2_reference@1" },
      { command: "nuinuiCAD.stepSourceValueForward", when: sourceValueStepContextWhen, group: "3_value@1" },
      { command: "nuinuiCAD.stepSourceValueBackward", when: sourceValueStepContextWhen, group: "3_value@2" },
      { command: "nuinuiCAD.showEvaluationResult", when: sourceRevealPaletteWhen, group: "3_value@3" }
    ]);
    const placements = Object.entries(menus ?? {});
    expect(placements.flatMap(([menu, items]) => items.filter(({ submenu }) => submenu === sourceContextMenuId)
      .map(() => menu))).toEqual(["editor/context"]);
    for (const [id] of sourceContextTitles) {
      const menuIds = placements.flatMap(([menu, items]) => items.filter(({ command }) => command === id).map(() => menu));
      expect(menuIds.sort(), id).toEqual(["commandPalette", sourceContextMenuId]);
    }
    expect(manifest.contributes?.submenus).toEqual([
      { id: sourceContextMenuId, label: "%submenu.sourceContext%" },
      { id: "nuinuiCAD.webview.canvasViewport", label: "%submenu.webview.viewport%" },
      { id: "nuinuiCAD.webview.canvasDisplay", label: "%submenu.webview.display%" },
      { id: "nuinuiCAD.webview.canvasGrid", label: "%submenu.webview.grid%" },
      { id: "nuinuiCAD.webview.convertPoint", label: "%submenu.webview.convertPoint%" }
    ]);
    expect(manifest.contributes?.menus?.["webview/context"]).toEqual([
      { command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationCanvasBlankWhen, group: "1_create@0" },
      { submenu: "nuinuiCAD.webview.canvasViewport", when: sharedCanvasBlankWhen, group: "2_view@1" },
      { submenu: "nuinuiCAD.webview.canvasDisplay", when: sharedCanvasBlankWhen, group: "2_view@2" },
      { submenu: "nuinuiCAD.webview.canvasGrid", when: sharedCanvasBlankWhen, group: "2_view@3" },
      { command: "nuinuiCAD.clearCanvasSelection", when: "(webviewId == 'nuinuiCAD.canvas' && ((webviewSection == 'blank' && nuinuiCAD.canvasHasSelection) || ((webviewSection == 'blank' || webviewSection == 'element') && (nuinuiCAD.canvasHasGeneratedSelection || nuinuiCAD.canvasHasMultipleSelection || nuinuiCAD.canvasHasRangeSelection)))) || (webviewId == 'nuinuiCAD.tsCanvas' && (webviewSection == 'selection-blank' || webviewSection == 'selection-element'))", group: "4_selection@1" },
      { submenu: "nuinuiCAD.webview.convertPoint", when: coordinatePointConversionCanvasContextWhen, group: "1_modification@1" },
      { command: "nuinuiCAD.convertGeometryToConst", when: "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasSnapshotReady && nuinuiCAD.canvasSnapshotSelectionCount == 1", group: "1_modification@6" },
      { command: "nuinuiCAD.selectParentGroup", when: "(webviewId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasCanSelectBelongingRange) || (webviewId == 'nuinuiCAD.tsCanvas' && (webviewSection == 'element' || webviewSection == 'selection-element' || webviewSection == 'selection-blank') && nuinuiCAD.tsCanvasCanSelectBelongingRange)", group: "1_modification@2" },
      { command: "nuinuiCAD.selectInstance", when: "(webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && nuinuiCAD.canvasCanSelectInstance) || (webviewId == 'nuinuiCAD.tsCanvas' && (webviewSection == 'element' || webviewSection == 'selection-blank') && nuinuiCAD.tsCanvasCanSelectInstance)", group: "1_modification@3" },
      { command: "nuinuiCAD.copyCanvasReference", when: "(webviewId == 'nuinuiCAD.canvas' && (webviewSection == 'element' || webviewSection == 'staleReferenceCopy') && (nuinuiCAD.canvasCanCopyReference || nuinuiCAD.canvasCanExplainMultiCopy)) || (webviewId == 'nuinuiCAD.tsCanvas' && (webviewSection == 'element' || (webviewSection == 'selection-blank' && nuinuiCAD.tsCanvasContextSingleTarget)))", group: "1_modification@5" },
      { command: "nuinuiCAD.goToSourceDefinition", when: `webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && ${canvasDefinitionWhen}`, group: "1_modification@4" },
      { command: "nuinuiCAD.inlineModuleInstance", when: inlineModuleCanvasContextWhen, group: "1_modification@7" },
      { command: "nuinuiCAD.extractModule", when: extractModuleCanvasContextWhen, group: "1_modification@8" },
      { command: "nuinuiCAD.webview.duplicateAsSnapshot", when: duplicateSnapshotCanvasContextWhen, group: "1_modification@9" },
      { command: "nuinuiCAD.webview.showCanvasDraggableTargets",
        when: `${sharedCanvasElementWhen} && !nuinuiCAD.showCanvasDraggableTargets`, group: "2_view@4" },
      { command: "nuinuiCAD.webview.hideCanvasDraggableTargets",
        when: `${sharedCanvasElementWhen} && nuinuiCAD.showCanvasDraggableTargets`, group: "2_view@4" },
      { command: "nuinuiCAD.resetOutputPreviewView", when: "webviewId == 'nuinuiCAD.outputPreview' && webviewSection == 'blank'", group: "2_view@1" },
      { command: "nuinuiCAD.fitOutputPreview", when: "webviewId == 'nuinuiCAD.outputPreview' && webviewSection == 'blank'", group: "2_view@2" },
      { command: "nuinuiCAD.clearOutputPreviewFocus", when: "webviewId == 'nuinuiCAD.outputPreview' && (webviewSection == 'blank' || webviewSection == 'place')", group: "4_selection@1" },
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasViewport"]).toEqual([
      { command: "nuinuiCAD.zoomOutCanvas", when: sharedCanvasBlankWhen, group: "1_view@1" },
      { command: "nuinuiCAD.zoomInCanvas", when: sharedCanvasBlankWhen, group: "1_view@2" },
      { command: "nuinuiCAD.resetCanvasView", when: sharedCanvasBlankWhen, group: "1_view@3" },
      { command: "nuinuiCAD.fitDrawing", when: sharedCanvasBlankWhen, group: "1_view@4" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasDisplay"]).toEqual([
      { command: "nuinuiCAD.webview.showCanvasPoints", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasPoints`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.hideCanvasPoints", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasPoints`, group: "1_display@1" },
      { command: "nuinuiCAD.webview.showCanvasPointNames", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasPointNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.hideCanvasPointNames", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasPointNames`, group: "1_display@2" },
      { command: "nuinuiCAD.webview.showCanvasGeometryNames", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasGeometryNames`, group: "1_display@3" },
      { command: "nuinuiCAD.webview.hideCanvasGeometryNames", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasGeometryNames`, group: "1_display@3" },
      { command: "nuinuiCAD.webview.showCanvasDirectionArrows", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasDirectionArrows`, group: "1_display@4" },
      { command: "nuinuiCAD.webview.hideCanvasDirectionArrows", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasDirectionArrows`, group: "1_display@4" },
      { command: "nuinuiCAD.webview.showCanvasFills", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasFills`, group: "1_display@5" },
      { command: "nuinuiCAD.webview.hideCanvasFills", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasFills`, group: "1_display@5" },
      { command: "nuinuiCAD.webview.showCanvasDraggableTargets", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.showCanvasDraggableTargets`, group: "1_display@6" },
      { command: "nuinuiCAD.webview.hideCanvasDraggableTargets", when: `${sharedCanvasBlankWhen} && nuinuiCAD.showCanvasDraggableTargets`, group: "1_display@6" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.canvasGrid"]).toEqual([
      { command: "nuinuiCAD.webview.showCanvasGrid", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.canvasGridEnabled`, group: "1_grid@1" },
      { command: "nuinuiCAD.webview.hideCanvasGrid", when: `${sharedCanvasBlankWhen} && nuinuiCAD.canvasGridEnabled`, group: "1_grid@1" },
      { command: "nuinuiCAD.webview.canvasGridSettings", when: sharedCanvasBlankWhen, group: "1_grid@2" },
      { command: "nuinuiCAD.webview.enableCanvasGridSnap", when: `${sharedCanvasBlankWhen} && !nuinuiCAD.canvasGridSnapEnabled`, group: "1_grid@3" },
      { command: "nuinuiCAD.webview.disableCanvasGridSnap", when: `${sharedCanvasBlankWhen} && nuinuiCAD.canvasGridSnapEnabled`, group: "1_grid@3" }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.convertPoint"]).toEqual([
      { command: "nuinuiCAD.convertPointToXYOffset", when: coordinatePointConversionCanvasContextWhen },
      { command: "nuinuiCAD.convertPointToAngleDistanceOffset", when: coordinatePointConversionCanvasContextWhen }
    ]);
    expect(manifest.contributes?.menus?.["nuinuiCAD.webview.bake"]).toBeUndefined();
    const sourceContextCommands = (menus?.[sourceContextMenuId] ?? []).map(({ command, submenu }) => command ?? submenu);
    const editorContextCommands = [sourceContextMenuId, ...sourceContextCommands];
    expect(sourceContextCommands).toEqual([
      "nuinuiCAD.addNamedObjectGeometry",
      "nuinuiCAD.editNamedObjectMembers",
      "nuinuiCAD.addReturnGeometry",
      "nuinuiCAD.revealInCanvas",
      "nuinuiCAD.openCanvas",
      "nuinuiCAD.revealInOutputPreview",
      "nuinuiCAD.openOutputPreview",
      "nuinuiCAD.pickReferenceFromCanvas",
      "nuinuiCAD.stepSourceValueForward",
      "nuinuiCAD.stepSourceValueBackward",
      "nuinuiCAD.showEvaluationResult"
    ]);
    expect(editorContextCommands).not.toContain("nuinuiCAD.inlineModuleInstance");
    expect(editorContextCommands).not.toContain("nuinuiCAD.extractModule");
    expect(editorContextCommands).not.toContain("nuinuiCAD.convertPoint");
    expect(editorContextCommands).not.toContain("nuinuiCAD.replaceGeometryReferences");
    for (const id of ["nuinuiCAD.convertPointToCoordinate", "nuinuiCAD.shortenReference", "nuinuiCAD.expandReference", "nuinuiCAD.convertGeometryToConst", "nuinuiCAD.convertConstToDrawableGeometry"]) {
      expect(editorContextCommands).not.toContain(id);
      expect(manifest.contributes?.keybindings?.some(({ command }) => command === id)).toBe(false);
    }
    expect(editorContextCommands).not.toContain("nuinuiCAD.fitOutputPreview");
    expect(editorContextCommands).not.toContain("nuinuiCAD.resetOutputPreviewView");
    expect(editorContextCommands).not.toContain("nuinuiCAD.clearOutputPreviewFocus");
    const commands = manifest.contributes?.commands ?? [];
    expect(commands.find(({ command }) => command === "nuinuiCAD.revealInCanvas")?.enablement)
      .toBe(canvasRevealContextWhen);
    expect(commands.find(({command})=>command==="nuinuiCAD.convertGeometryToConst")?.enablement)
      .toBe("(editorLangId == nui && resourceScheme == file && resourceExtname == .nui && !editorReadonly && activeCustomEditorId != 'nuinuiCAD.canvas') || (activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasHasGeometryConstConversionTarget) || (webviewId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasSnapshotReady && nuinuiCAD.canvasSnapshotSelectionCount == 1)");
    expect(commands.find(({ command }) => command === "nuinuiCAD.openCanvas")?.enablement).toBeUndefined();
    expect(commands.find(({ command }) => command === "nuinuiCAD.revealInOutputPreview")?.enablement)
      .toBe(outputPreviewRevealEnablement);
    expect(commands.find(({ command }) => command === "nuinuiCAD.openOutputPreview")?.enablement).toBeUndefined();
    expect(menus?.[sourceContextMenuId]?.slice(0, 4).every(({ when }) => !when?.includes("canReveal")))
      .toBe(true);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.revealInOutputPreview")).toBe(true);
    expect(manifest.contributes?.menus?.commandPalette ?? []).toContainEqual({
      command: "nuinuiCAD.toggleCanvasElementNames",
      when: "false"
    });
    for (const command of ["nuinuiCAD.outputPreviewUndo", "nuinuiCAD.outputPreviewRedo"] as const) {
      expect(manifest.contributes?.menus?.commandPalette ?? []).toContainEqual({ command, when: "false" });
    }
    for (const menuId of ["webview/context", "editor/context", sourceContextMenuId] as const) {
      const contextCommands = (manifest.contributes?.menus?.[menuId] ?? []).map(({ command }) => command);
      expect(contextCommands).not.toContain("nuinuiCAD.toggleCanvasElementNames");
      expect(contextCommands).not.toContain("nuinuiCAD.outputPreviewUndo");
      expect(contextCommands).not.toContain("nuinuiCAD.outputPreviewRedo");
    }
  });

  it("omits the retired Source Create Geometry command and keeps Canvas point creation", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const editorContext = [
      ...(manifest.contributes?.menus?.["editor/context"] ?? []),
      ...(manifest.contributes?.menus?.[sourceContextMenuId] ?? [])
    ];
    const webviewContext = manifest.contributes?.menus?.["webview/context"] ?? [];
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, unknown>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, unknown>;
    const menuEntries = Object.values(manifest.contributes?.menus ?? {}).flat() as CommandPaletteMenu[];
    expect(commands.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(commandPalette.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(editorContext.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(webviewContext.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(menuEntries.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.createGeometry")).toBe(false);
    expect(english).not.toHaveProperty("command.createGeometry.title");
    expect(japanese).not.toHaveProperty("command.createGeometry.title");
    expect(manifest.contributes?.keybindings?.some(({ command }) => command === "nuinuiCAD.replaceGeometryReferences")).toBe(false);
    expect(webviewContext.some(({ submenu }) => submenu === "nuinuiCAD.create")).toBe(false);
    expect(commands.some(({ command }) => command === "nuinuiCAD.configureQuickCreate" || (command ?? "").startsWith("nuinuiCAD.create."))).toBe(false);
    expect(commandPalette.some(({ command }) => command === "nuinuiCAD.configureQuickCreate" || (command ?? "").startsWith("nuinuiCAD.create."))).toBe(false);
    expect(manifest.contributes?.submenus?.some(({ id }) => id === "nuinuiCAD.create")).toBe(false);
    expect(manifest.contributes?.menus?.["nuinuiCAD.create"]).toBeUndefined();
    expect(manifest.contributes?.configuration?.properties?.["nuinuiCAD.canvasQuickCreate.commands"]).toBeUndefined();
    expect(commands.filter(({ command }) => command === "nuinuiCAD.createFreePointAtPointer")).toHaveLength(1);
    expect(webviewContext).toContainEqual({ command: "nuinuiCAD.createFreePointAtPointer", when: coordinatePointCreationCanvasBlankWhen, group: "1_create@0" });
  });

  it("omits the retired template insertion and official snippet commands", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
    const editorContext = [
      ...(manifest.contributes?.menus?.["editor/context"] ?? []),
      ...(manifest.contributes?.menus?.[sourceContextMenuId] ?? [])
    ];
    const webviewContext = manifest.contributes?.menus?.["webview/context"] ?? [];
    const keybindings = manifest.contributes?.keybindings ?? [];
    const retiredCommands = [
      "nuinuiCAD.insertTemplate",
      "nuinuiCAD.configureOfficialSnippets",
      "nuinuiCAD.sourceContext.insertTemplate"
    ];

    expect(manifest.contributes?.snippets).toBeUndefined();
    for (const command of retiredCommands) {
      expect(commands.some(({ command: id }) => id === command), command).toBe(false);
      expect(commandPalette.some(({ command: id }) => id === command), command).toBe(false);
      expect(keybindings.some(({ command: id }) => id === command), command).toBe(false);
      expect(editorContext.some(({ command: id }) => id === command), command).toBe(false);
      expect(webviewContext.some(({ command: id }) => id === command), command).toBe(false);
    }
  });
});

describe("VS Code extension manifest keybindings", () => {
  it("#2307 keeps history chords surface-owned and preserves writable-Source value-step chords", async () => {
    const manifest = await readManifest();
    const keybindings = manifest.contributes?.keybindings ?? [];

    expect(keybindings.filter(({command})=>command!=='nuinuiCAD.cancelTypeScriptPaintSourceIntent')).toHaveLength(37);
    expect(keybindings.filter(({command})=>command==='nuinuiCAD.cancelTypeScriptPaintSourceIntent')).toEqual([{
      command:'nuinuiCAD.cancelTypeScriptPaintSourceIntent',key:'escape',
      when:'editorTextFocus && editorLangId == typescript && nuinuiCAD.tsCanvasPaintSourceIntentPending'
    }]);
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
    expect(keybindings.filter(binding=>binding.command==="nuinuiCAD.canvasNativeEditBusy")).toHaveLength(4);
    for (const [key, mac] of [["ctrl+s","cmd+s"],["ctrl+z","cmd+z"],["ctrl+y","cmd+shift+z"],["ctrl+shift+z","cmd+y"]]) {
      expect(keybindings).toContainEqual({ command: "nuinuiCAD.canvasNativeEditBusy", key, mac, when: key === "ctrl+s" ? canvasBusySaveWhen : canvasHistoryWhen });
    }
    expect(manifest.contributes?.commands?.some(candidate => candidate.command === "nuinuiCAD.canvasNativeEditBusy")).toBe(false);
    expect(manifest.contributes?.menus?.commandPalette?.some(candidate => candidate.command === "nuinuiCAD.canvasNativeEditBusy")).toBe(false);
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
      command === "nuinuiCAD.toggleCanvasDirectionArrows" || command === "nuinuiCAD.toggleCanvasFills" ||
      command === "nuinuiCAD.toggleCanvasDraggableTargets")).toBe(false);
    expect(keybindings.some(({command})=>command==="editor.action.inPlaceReplace.down"||command==="editor.action.inPlaceReplace.up")).toBe(false);
    for (const command of ["nuinuiCAD.stepSourceValueForward.keybinding", "nuinuiCAD.stepSourceValueBackward.keybinding"]) {
      const binding = keybindings.find((candidate) => candidate.command === command);
      expect(binding?.when).not.toContain("sourceValueStepTarget");
      expect(manifest.contributes?.commands?.some((candidate) => candidate.command === command)).toBe(false);
      expect(manifest.contributes?.menus?.commandPalette?.some((candidate) => candidate.command === command)).toBe(false);
    }
    expect(keybindings.some(({ command }) =>
      command === "nuinuiCAD.stepSourceValueForward" || command === "nuinuiCAD.stepSourceValueBackward")).toBe(false);
  });

  it("declares the finalized dense v3 command-wide defaults with platform-specific focus ownership", async () => {
    const manifest = await readManifest();
    const keybindings = manifest.contributes?.keybindings ?? [];
    const expectedNewBindings = [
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
        when: `(${sourceKeybindingWhen} && nuinuiCAD.revealInCanvasSourceTarget) || (editorTextFocus && ${tsPickWhen})`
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
        when: `(${canvasKeybindingWhen} && nuinuiCAD.canvasCanSelectInstance || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasCanSelectInstance && !terminalFocus && !inQuickOpen)) && ${webviewEditableFocusGuard}`
      },
      {
        command: "nuinuiCAD.selectParentGroup",
        key: "ctrl+shift+alt+u",
        mac: "ctrl+shift+u",
        when: `(${canvasKeybindingWhen} && nuinuiCAD.canvasCanSelectBelongingRange || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasCanSelectBelongingRange && !terminalFocus && !inQuickOpen)) && ${webviewEditableFocusGuard}`
      },
      {
        command: "nuinuiCAD.clearCanvasSelection",
        key: "ctrl+shift+alt+d",
        mac: "ctrl+shift+d",
        when: `(${canvasKeybindingWhen} && ${canvasClearWhen} || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasSelection && !terminalFocus && !inQuickOpen)) && ${webviewEditableFocusGuard}`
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
        when: viewportFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.zoomInCanvas",
        key: "shift+=",
        when: viewportFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.zoomOutCanvas",
        key: "-",
        when: viewportFocusKeybindingWhen
      },
      {
        command: "nuinuiCAD.fitDrawing",
        key: "ctrl+shift+alt+f",
        mac: "ctrl+shift+f",
        when: viewportFocusKeybindingWhen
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
        when: viewportFocusKeybindingWhen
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
        command: "nuinuiCAD.pickReferenceFromCanvas",
        key: "alt+enter",
        mac: "alt+enter",
        when: "editorTextFocus && ("+sourcePaletteWhen+" || ("+tsPickWhen+" && !editorReadonly))"
      },
      {
        command: "nuinuiCAD.copyCanvasReference",
        key: "ctrl+c",
        mac: "cmd+c",
        when: "(activeCustomEditorId == 'nuinuiCAD.canvas' && (nuinuiCAD.canvasCanCopyReference || nuinuiCAD.canvasCanExplainOverlap || nuinuiCAD.canvasCanExplainPrivateCopy || nuinuiCAD.canvasCanExplainMultiCopy) || activeCustomEditorId == 'nuinuiCAD.tsCanvas') && !terminalFocus && !inputFocus && !nuinuiCAD.webviewEditableFocus",
        args: { canvasCopyShortcut: true }
      },
      {
        command: "nuinuiCAD.explainEmptyCanvasCopyShortcut",
        key: "ctrl+c",
        mac: "cmd+c",
        when: "activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasCanExplainEmptyCopy && !nuinuiCAD.canvasCanCopyReference && !nuinuiCAD.canvasCanExplainOverlap && !nuinuiCAD.canvasCanExplainPrivateCopy && !nuinuiCAD.canvasCanExplainMultiCopy && !terminalFocus && !inputFocus && !nuinuiCAD.webviewEditableFocus"
      },
      {
        command: "nuinuiCAD.goToSourceDefinitionFromCanvasShortcut",
        key: "f12",
        mac: "f12",
        when: "(activeCustomEditorId == 'nuinuiCAD.canvas' || activeCustomEditorId == 'nuinuiCAD.tsCanvas') && !inputFocus && !terminalFocus && !nuinuiCAD.webviewEditableFocus"
      },
      {
        command: "nuinuiCAD.explainEmptyCanvasDefinitionShortcut",
        key: "f12",
        mac: "f12",
        when: "activeCustomEditorId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasCanExplainEmptyDefinition && !nuinuiCAD.canvasHasSelection && !nuinuiCAD.canvasCanExplainMultiDefinition && !nuinuiCAD.canvasCanDefineGeneratedSelection && !nuinuiCAD.canvasCanExplainOverlap && !nuinuiCAD.canvasCanExplainMissingDefinition && !nuinuiCAD.webviewEditableFocus && !inputFocus && !terminalFocus",
        args: { canvasDefinitionShortcut: true }
      },
      {
        command: "nuinuiCAD.goToSourceDefinition",
        key: "f12",
        mac: "f12",
        when: canvasDefinitionKeybindingWhen,
        args: { canvasDefinitionShortcut: true }
      }
    ];
    const newBindingCommands = expectedNewBindings.map(({ command }) => command);
    const existingBindingCommands = [
      "nuinuiCAD.stepSourceValueForward.keybinding",
      "nuinuiCAD.stepSourceValueBackward.keybinding",
              "nuinuiCAD.outputPreviewUndo",
      "nuinuiCAD.outputPreviewRedo"
    ];

    expect(keybindings.filter(({command})=>command!=='nuinuiCAD.cancelTypeScriptPaintSourceIntent')).toHaveLength(existingBindingCommands.length + expectedNewBindings.length + 6);
    expect(keybindings.filter(({ command }) => newBindingCommands.includes(command))).toEqual(expectedNewBindings);
    expect(keybindings.every(({ command }) =>
      existingBindingCommands.includes(command) || newBindingCommands.includes(command) ||
      command === "nuinuiCAD.showEvaluationResult" || command === "nuinuiCAD.canvasNativeEditBusy" || command === 'nuinuiCAD.cancelTypeScriptPaintSourceIntent' || command === 'nuinuiCAD.addNamedObjectGeometry')).toBe(true);
    expect(expectedNewBindings.flatMap(({ key, mac }) => [key, mac].filter((shortcut): shortcut is string => typeof shortcut === "string"))
      .every((shortcut) => !shortcut.includes(" "))).toBe(true);
    expect(new Set(expectedNewBindings.map(({ command, key, when }) => `${command}::${key}::${when}`)).size)
      .toBe(expectedNewBindings.length);

    const denseLetterBindings = expectedNewBindings.filter(({ command }) =>
      command !== "nuinuiCAD.pickReferenceFromCanvas" && command !== "nuinuiCAD.goToSourceDefinition" &&
      command !== "nuinuiCAD.copyCanvasReference" && command !== "nuinuiCAD.explainEmptyCanvasCopyShortcut" &&
      command !== "nuinuiCAD.explainEmptyCanvasDefinitionShortcut" && command !== "nuinuiCAD.goToSourceDefinitionFromCanvasShortcut" &&
      command !== "nuinuiCAD.zoomInCanvas" && command !== "nuinuiCAD.zoomOutCanvas"
    );
    expect(denseLetterBindings.every(({ key, mac }) =>
      key.split("+").length === 4 && typeof mac === "string" && mac.split("+").length === 3
    )).toBe(true);
    expect(denseLetterBindings.some(({ mac }) => typeof mac === "string" && /^shift\+alt\+[a-z]$/.test(mac))).toBe(false);
    expect(keybindings.some(({ command }) => command.includes("toggle"))).toBe(false);
    expect(denseLetterBindings.filter(({ when }) => when.includes("activeWebviewPanelId") || when.includes("activeCustomEditorId"))
      .every(({ when }) => when.includes("!inputFocus") && when.includes("!nuinuiCAD.webviewEditableFocus"))).toBe(true);
    for (const command of ["nuinuiCAD.openCanvas", "nuinuiCAD.openOutputPreview", "nuinuiCAD.inlineModuleInstance", "nuinuiCAD.extractModule"]) {
      const when = expectedNewBindings.find((binding) => binding.command === command)?.when;
      expect(when).toContain("editorTextFocus");
      expect(when).toContain("!nuinuiCAD.webviewEditableFocus");
      expect(when?.split(" || ")[0]).not.toContain("webviewEditableFocus");
    }
    expect(expectedNewBindings.find(({ command }) => command === "nuinuiCAD.goToSourceDefinition")?.when)
      .toBe(canvasDefinitionKeybindingWhen);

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
  it("confines refusal F12 to a noneditable Canvas without changing unrelated F12", async () => {
    const manifest = JSON.parse(await readFile(resolve(process.cwd(), "vscode-extension/package.json"), "utf8")) as {
      contributes: { keybindings: Keybinding[] };
    };
    const when = manifest.contributes.keybindings.find(({ command }) => command === "nuinuiCAD.goToSourceDefinition")!.when;
    const enabled = (canvasCanExplainOverlap: boolean, webviewEditableFocus: boolean,
                    inputFocus = false, activeWebviewPanelId = "nuinuiCAD.canvas",
                    canvasHasSelection = true, canvasCanDefineGeneratedSelection = false,
                    canvasCanExplainMissingDefinition = false) => runInNewContext(when, {
      activeCustomEditorId: activeWebviewPanelId === "nuinuiCAD.canvas" ? activeWebviewPanelId : undefined, activeWebviewPanelId: activeWebviewPanelId === "nuinuiCAD.canvas" ? undefined : activeWebviewPanelId, inputFocus, terminalFocus: false, nuinuiCAD: {
        canvasHasMultipleSelection: false, canvasCanExplainMultiDefinition: false,
        canvasHasSelection, canvasCanExplainOverlap, canvasCanDefineGeneratedSelection,
        canvasCanExplainMissingDefinition, webviewEditableFocus
      }
    });
    expect(enabled(true, true)).toBe(false);
    expect(enabled(true, false, true)).toBe(false);
    expect(enabled(true, false)).toBe(true);
    expect(enabled(true, true, false, "nuinuiCAD.canvas", false, true)).toBe(false);
    expect(enabled(true, false, false, "nuinuiCAD.canvas", false)).toBe(true);
    expect(enabled(false, false, false, "nuinuiCAD.canvas", false, true)).toBe(true);
    expect(enabled(false, false, false, "nuinuiCAD.canvas", false)).toBe(false);
    expect(enabled(false, true)).toBe(true); // Existing unrelated ordinary branch.
    expect(enabled(true, false, false, "source")).toBe(false);
    expect(enabled(false, false, false, "nuinuiCAD.canvas", false, false, true)).toBe(true);
    expect(enabled(false, true, false, "nuinuiCAD.canvas", false, false, true)).toBe(false);
    expect(enabled(false, false, true, "nuinuiCAD.canvas", false, false, true)).toBe(false);
    expect(enabled(false, false, false, "source", false, false, true)).toBe(false);
  });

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
      expect(palette.filter(({ command: candidate }) => candidate === id)).toEqual([{ command: id, when: viewportPaletteWhen }]);
    }

    expect(keybindings.filter(({ command }) => command === "nuinuiCAD.zoomInCanvas" || command === "nuinuiCAD.zoomOutCanvas"))
      .toEqual([
        { command: "nuinuiCAD.zoomInCanvas", key: "=", when: viewportFocusKeybindingWhen },
        { command: "nuinuiCAD.zoomInCanvas", key: "shift+=", when: viewportFocusKeybindingWhen },
        { command: "nuinuiCAD.zoomOutCanvas", key: "-", when: viewportFocusKeybindingWhen }
      ]);
    expect(keybindings.find(({ command }) => command === "nuinuiCAD.resetCanvasView"))
      .toEqual({ command: "nuinuiCAD.resetCanvasView", key: "ctrl+shift+alt+r", mac: "ctrl+shift+r", when: viewportFocusKeybindingWhen });
    expect(keybindings.find(({ command }) => command === "nuinuiCAD.fitDrawing"))
      .toEqual({ command: "nuinuiCAD.fitDrawing", key: "ctrl+shift+alt+f", mac: "ctrl+shift+f", when: viewportFocusKeybindingWhen });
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

it("#2206 never registers the retired configurable Ribbon commands in VS Code", async () => {
  const manifest = await readManifest();
  const contributions = JSON.stringify(manifest.contributes);
  expect(contributions).not.toMatch(/(?:open|close)CommandRibbonSettings/);
});

it("#2208 keeps native Source actions and does not expose legacy shared commands", async () => {
  const manifest = await readManifest();
  const commands = (manifest.contributes?.commands ?? []).map(entry => entry.command);
  expect(commands).toEqual(expect.arrayContaining([
    "nuinuiCAD.stepSourceValueForward", "nuinuiCAD.stepSourceValueBackward",
    "nuinuiCAD.goToSourceDefinition", "nuinuiCAD.pickReferenceFromCanvas"
  ]));
  for (const id of [
    "startCanvasPickFromSourceSelection", "openCommandPalette", "closeCommandPalette",
    "openShortcutSettings", "closeShortcutSettings", "toggleShortcutHelp", "focusElementSearch", "renameSelectedElement"
  ]) {
    expect(commands).not.toContain(id);
    expect(commands).not.toContain(`nuinuiCAD.${id}`);
  }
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

it("#1760 removes dedicated Module Preview contributions and localization", async () => {
  const manifest = await readManifest();
  expect(JSON.stringify(manifest.contributes)).not.toMatch(/modulepreview/i);
  for (const path of [packageNlsPath, packageNlsJaPath]) {
    const catalog = JSON.parse(await readFile(path, "utf8")) as Record<string, string>;
    expect(Object.keys(catalog).filter(key => /modulepreview/i.test(key))).toEqual([]);
  }
  const agents = await readFile(agentsPath, "utf8");
  expect(agents).not.toMatch(/Module Preview/);
});


it("#1950 exposes one read-only Source command through its three agreed entry points", async () => {
  const manifest = await readManifest();
  const id = "nuinuiCAD.showEvaluationResult";
  const { commands, menus, keybindings } = manifest.contributes ?? {};
  expect(commands?.filter(row => row.command === id)).toEqual([{
    command: id, title: "%command.showEvaluationResult.title%", category: "nuinuiCAD", enablement: sourceRevealPaletteWhen
  }]);
  const placements = Object.entries(menus ?? {}).flatMap(([menu, rows]) =>
    rows.filter(row => row.command === id).map(row => [menu, row.when]));
  expect(placements).toEqual([["commandPalette", sourceRevealPaletteWhen], ["nuinuiCAD.sourceContext", sourceRevealPaletteWhen]]);
  expect(keybindings?.filter(row => row.command === id)).toEqual([{
    command: id, key: "ctrl+shift+alt+v", mac: "ctrl+shift+v", when: `editorTextFocus && (${sourceRevealPaletteWhen})`
  }]);
  for (const [path, title] of [[packageNlsPath, "Show Evaluation Result"], [packageNlsJaPath, "計算結果を表示"]]) {
    const strings = JSON.parse(await readFile(path!, "utf8")) as Record<string, string>;
    expect(strings["command.showEvaluationResult.title"]).toBe(title);
  }
});

it("#2682 exposes Source reference copy only in the native Palette with localized titles", async () => {
  const manifest = await readManifest();
  const id = "nuinuiCAD.copySourceGeometryReference";
  const { commands, menus, keybindings } = manifest.contributes ?? {};
  expect(commands?.filter(row => row.command === id)).toEqual([{
    command: id, title: "%command.copySourceGeometryReference.title%", category: "nuinuiCAD",
    enablement: `${sourcePaletteWhen} && !editorHasMultipleSelections`
  }]);
  const placements = Object.entries(menus ?? {}).flatMap(([menu, rows]) =>
    rows.filter(row => row.command === id).map(row => [menu, row.when]));
  expect(placements).toEqual([["commandPalette", sourcePaletteWhen]]);
  expect(keybindings?.filter(row => row.command === id)).toEqual([]);
  for (const [path, title] of [[packageNlsPath, "Copy Geometry Reference from Source"], [packageNlsJaPath, "図形参照をコピー"]]) {
    const strings = JSON.parse(await readFile(path!, "utf8")) as Record<string, string>;
    expect(strings["command.copySourceGeometryReference.title"]).toBe(title);
  }
});

describe("VS Code native Canvas copy keybinding admission", () => {
  it("resolves both platform shortcuts using when AND contributed command enablement", async () => {
    const { contributes } = JSON.parse(await readFile(resolve(process.cwd(), "vscode-extension/package.json"), "utf8")) as {
      contributes: { keybindings: Keybinding[]; commands: { command: string; enablement?: string }[] };
    };
    const publicId = "nuinuiCAD.copyCanvasReference";
    const resolveShortcut = (platform: "mac" | "other", flags: Record<string, boolean>, inputFocus = false,
        terminalFocus = false, activeWebviewPanelId = "nuinuiCAD.canvas") => {
      const shortcut = platform === "mac" ? "cmd+c" : "ctrl+c";
      const context = { activeCustomEditorId: activeWebviewPanelId === "nuinuiCAD.canvas" ? activeWebviewPanelId : undefined, activeWebviewPanelId: activeWebviewPanelId === "nuinuiCAD.canvas" ? undefined : activeWebviewPanelId, inputFocus, terminalFocus, nuinuiCAD: {
        canvasCanCopyReference: false, canvasCanExplainOverlap: false, canvasCanExplainPrivateCopy: false,
        canvasCanExplainEmptyCopy: false, canvasCanExplainMultiCopy: false, webviewEditableFocus: false, ...flags
      } };
      const matches = (expression?: string) => !expression || runInNewContext(expression, context, { timeout: 100 }) === true;
      return contributes.keybindings.filter(binding =>
        (platform === "mac" ? binding.mac ?? binding.key : binding.key) === shortcut &&
        matches(binding.when) &&
        matches(contributes.commands.find(command => command.command === binding.command)?.enablement)
      ).map(binding => binding.command);
    };
    for (const platform of ["mac", "other"] as const) {
      const empty = { canvasCanExplainEmptyCopy: true };
      for (const proof of ["canvasCanCopyReference", "canvasCanExplainPrivateCopy", "canvasCanExplainOverlap", "canvasCanExplainMultiCopy"]) {
        expect(resolveShortcut(platform, { ...empty, [proof]: true })).toEqual([publicId]);
      }
      expect(resolveShortcut(platform, {})).toEqual([]);
      expect(resolveShortcut(platform, { ...empty, webviewEditableFocus: true })).toEqual([]);
      expect(resolveShortcut(platform, empty, true)).toEqual([]);
      expect(resolveShortcut(platform, empty, false, true)).toEqual([]);
      expect(resolveShortcut(platform, empty, false, false, "nuinuiCAD.outputPreview")).toEqual([]);
      expect.soft(resolveShortcut(platform, empty), platform).toEqual(["nuinuiCAD.explainEmptyCanvasCopyShortcut"]);
    }
  });
});


it("#2212 never exposes retired creation wizard IDs and keeps active native creation and Pick", async () => {
  const manifest = await readManifest();
  const contributions = JSON.stringify(manifest.contributes);
  const retired = [
    "addFreePoint", "addText", "addOffsetPoint", "addPolarOffsetPoint",
    "addDivisionPoint", "addLineDivisionPoint", "addIntersectionPoint", "addLineTangentOffsetPoint",
    "addBezierBulgePoint", "addBezierExtremePoint", "addLine", "addPolyline",
    "addJoinedPath", "addAngleLengthLine", "addCommonTangentLine", "addArcLine",
    "addThreePointArcLine", "addCornerRadiusArcLine", "addEdge", "addExtendTrim",
    "addBezierCurve", "addOffsetLine", "addCopyLine", "addSymmetricCopyLine",
    "addMove", "addSymmetricMove", "addSplitLine", "addMaterializedPoint",
    "addMaterializedLine", "addMaterializedPath", "cancelCommandLineSession", "confirmCommandLineSession",
  ];
  expect(retired).toHaveLength(32);
  for (const id of retired) {
    expect(contributions).not.toContain(`"${id}"`);
    expect(contributions).not.toContain(`"nuinuiCAD.${id}"`);
  }
  expect((manifest.contributes?.commands ?? []).map(value => value.command)).toEqual(expect.arrayContaining([
    "nuinuiCAD.createFreePointAtPointer", "nuinuiCAD.convertPointToXYOffset",
    "nuinuiCAD.convertPointToAngleDistanceOffset", "nuinuiCAD.pickReferenceFromCanvas"
  ]));
});

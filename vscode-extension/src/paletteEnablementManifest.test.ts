import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

type CommandContribution = {
  command: string;
  enablement?: string;
};

type PaletteContribution = {
  command: string;
  when: string;
};

type ExtensionManifest = {
  contributes?: {
    commands?: CommandContribution[];
    keybindings?: PaletteContribution[];
    menus?: {
      commandPalette?: PaletteContribution[];
      "nuinuiCAD.sourceContext"?: PaletteContribution[];
      "editor/context"?: {submenu?:string;when:string}[];
    };
  };
};

const manifestPath = resolve(process.cwd(), "vscode-extension/package.json");
const agentsPath = resolve(process.cwd(), "AGENTS.md");
const sourceWhen = "editorLangId == nui && resourceScheme == file && resourceExtname == .nui";
const canvasWhen = "activeCustomEditorId == 'nuinuiCAD.canvas'";
const tsCanvasWhen = "activeCustomEditorId == 'nuinuiCAD.tsCanvas'";
const tsSourceWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsCanvasRevealAvailable)";
const tsPickWhen = "(editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && resource in nuinuiCAD.tsCanvasVisualSources)";
const tsConversionWhen = "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && nuinuiCAD.tsCanvasRevealAvailable && !editorReadonly";
const canvasDefinitionWhen = `${canvasWhen} || ${tsCanvasWhen}`;
const sourceRevealWhen = `(${sourceWhen}) || ${tsSourceWhen}`;
const sourceVisualWhen=sourceRevealWhen.replace("tsCanvasRevealAvailable","tsCanvasVisualAvailable");
const sourceStepPaletteWhen = sourceRevealWhen.replace("nuinuiCAD.tsCanvasRevealAvailable)", "(nuinuiCAD.tsCanvasRevealAvailable || nuinuiCAD.tsCanvasEntryAvailable || nuinuiCAD.tsSourceValueStepTarget))");
const sourceRevealEnablement = `(${sourceWhen} && nuinuiCAD.revealInCanvasSourceTarget) || ${tsSourceWhen.replace("tsCanvasRevealAvailable","tsCanvasVisualAvailable")}`;
const outputPreviewWhen = "activeWebviewPanelId == 'nuinuiCAD.outputPreview'";
const activeCanvasTabWhen = "nuinuiCAD.activeCanvasTab";
const coordinatePointCreationPaletteWhen = "(nuinuiCAD.canvasCoordinatePointCreationAvailable && !nuinuiCAD.canvasCoordinatePointCreationActive) || (nuinuiCAD.tsCanvasCoordinatePointCreationAvailable && !nuinuiCAD.tsCanvasCoordinatePointCreationActive)";
const sourceOrCanvasWhen = `(${sourceWhen}) || ${canvasWhen}`;
const duplicateSnapshotEnablement = `${activeCanvasTabWhen} && nuinuiCAD.canvasHasSelection && (!nuinuiCAD.canvasSelectionReadOnly || nuinuiCAD.canvasPublicSnapshotReady)`;

const expectedCommandEnablement = new Map<string, string>([
  ["nuinuiCAD.addNamedObjectGeometry", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && !editorReadonly && nuinuiCAD.tsNamedObjectAvailable"],
  ["nuinuiCAD.editNamedObjectMembers", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && !editorReadonly && nuinuiCAD.tsNamedMemberEditAvailable"],
  ["nuinuiCAD.addReturnGeometry", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts) && !editorReadonly && nuinuiCAD.tsReturnGeometryAvailable"],
  ["nuinuiCAD.inlineModuleInstance", `(${sourceWhen} && !editorReadonly && nuinuiCAD.inlineModuleSourceTarget) || (${canvasWhen} && nuinuiCAD.inlineModuleCanvasTarget)`],
  ["nuinuiCAD.moveElementToGroup", `${sourceWhen} && !editorReadonly`],
  ["nuinuiCAD.extractModule", `(${sourceWhen} && !editorReadonly && nuinuiCAD.extractModuleSourceTarget) || (${canvasWhen} && nuinuiCAD.extractModuleCanvasTarget)`],
  ["nuinuiCAD.copyCanvasReference", `(${canvasWhen} && (nuinuiCAD.canvasCanCopyReference || nuinuiCAD.canvasCanExplainOverlap || nuinuiCAD.canvasCanExplainPrivateCopy || nuinuiCAD.canvasCanExplainMultiCopy)) || (${tsCanvasWhen} && !terminalFocus && !nuinuiCAD.webviewEditableFocus)`],
  ["nuinuiCAD.goToSourceDefinition", `(${canvasWhen} && ((nuinuiCAD.canvasHasSelection && !nuinuiCAD.canvasHasMultipleSelection) || (nuinuiCAD.canvasCanExplainMultiDefinition && !nuinuiCAD.webviewEditableFocus && !terminalFocus) || nuinuiCAD.canvasCanDefineGeneratedSelection || nuinuiCAD.canvasCanExplainOverlap || (nuinuiCAD.canvasCanExplainMissingDefinition && !nuinuiCAD.webviewEditableFocus))) || (${tsCanvasWhen} && !nuinuiCAD.webviewEditableFocus && !terminalFocus)`],
  ["nuinuiCAD.revealInCanvas", sourceRevealEnablement],
  ["nuinuiCAD.revealInOutputPreview", `${sourceWhen} && nuinuiCAD.revealInOutputPreviewSourceTarget`],
  ["nuinuiCAD.pickReferenceFromCanvas", `(${sourceWhen} || ${tsPickWhen}) && !editorReadonly`],
  ["nuinuiCAD.convertPointToXYOffset", `((${sourceWhen} && !editorReadonly) || (${canvasWhen} && nuinuiCAD.canvasHasCoordinatePointConversionTarget)) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasPointConversionTarget)`],
  ["nuinuiCAD.convertPointToAngleDistanceOffset", `((${sourceWhen} && !editorReadonly) || (${canvasWhen} && nuinuiCAD.canvasHasCoordinatePointConversionTarget)) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas' && nuinuiCAD.tsCanvasHasPointConversionTarget)`],
  ["nuinuiCAD.replaceGeometryReferences", `${sourceWhen} && !editorReadonly`],
  ["nuinuiCAD.shortenReference", `${sourceWhen} && !editorReadonly`],
  ["nuinuiCAD.expandReference", `${sourceWhen} && !editorReadonly`],
  ["nuinuiCAD.convertPointToCoordinate", `(${sourceWhen} && !editorReadonly) || (${tsConversionWhen})`],
  ["nuinuiCAD.convertGeometryToConst", `(${sourceWhen} && !editorReadonly && activeCustomEditorId != 'nuinuiCAD.canvas') || (${canvasWhen} && nuinuiCAD.canvasHasGeometryConstConversionTarget) || (webviewId == 'nuinuiCAD.canvas' && nuinuiCAD.canvasSnapshotReady && nuinuiCAD.canvasSnapshotSelectionCount == 1)`],
  ["nuinuiCAD.convertConstToDrawableGeometry", `${sourceWhen} && !editorReadonly`],
  ["nuinuiCAD.stepSourceValueForward", `(${sourceWhen} && !editorReadonly && nuinuiCAD.sourceValueStepTarget) || (${tsSourceWhen.replace('tsCanvasRevealAvailable','tsSourceValueStepTarget')} && !editorReadonly)`],
  ["nuinuiCAD.stepSourceValueBackward", `(${sourceWhen} && !editorReadonly && nuinuiCAD.sourceValueStepTarget) || (${tsSourceWhen.replace('tsCanvasRevealAvailable','tsSourceValueStepTarget')} && !editorReadonly)`],
  ["nuinuiCAD.findUnusedItems", sourceWhen],
  ["nuinuiCAD.showEvaluationResult", sourceRevealWhen],
  ["nuinuiCAD.copySourceGeometryReference", `${sourceWhen} && !editorHasMultipleSelections`],
  ["nuinuiCAD.clearCanvasSelection", `(${canvasWhen} && (nuinuiCAD.canvasHasSelection || nuinuiCAD.canvasHasGeneratedSelection || nuinuiCAD.canvasHasMultipleSelection || nuinuiCAD.canvasHasRangeSelection)) || (${tsCanvasWhen} && nuinuiCAD.tsCanvasHasSelection)`],
  ["nuinuiCAD.selectParentGroup", `(${canvasWhen} && nuinuiCAD.canvasCanSelectBelongingRange) || (${tsCanvasWhen} && nuinuiCAD.tsCanvasCanSelectBelongingRange)`],
  ["nuinuiCAD.selectInstance", `(${canvasWhen} && nuinuiCAD.canvasCanSelectInstance) || (${tsCanvasWhen} && nuinuiCAD.tsCanvasCanSelectInstance)`],
  ["nuinuiCAD.exportCurrentOutput", "nuinuiCAD.outputPreviewExportAvailable"],
  ["nuinuiCAD.duplicateAsSnapshot", duplicateSnapshotEnablement],
  ["nuinuiCAD.webview.duplicateAsSnapshot", "nuinuiCAD.canvasSnapshotReady || nuinuiCAD.canvasPublicSnapshotReady"]
]);

const expectedPaletteScope = new Map<string, string>([
  ["nuinuiCAD.addNamedObjectGeometry", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts)"],
  ["nuinuiCAD.editNamedObjectMembers", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts)"],
  ["nuinuiCAD.addReturnGeometry", "editorLangId == typescript && resourceScheme == file && (resourceExtname == .ts || resourceExtname == .mts)"],
  ["nuinuiCAD.inlineModuleInstance", sourceOrCanvasWhen],
  ["nuinuiCAD.moveElementToGroup", sourceWhen],
  ["nuinuiCAD.extractModule", sourceOrCanvasWhen],
  ["nuinuiCAD.copyCanvasReference", canvasDefinitionWhen],
  ["nuinuiCAD.goToSourceDefinition", canvasDefinitionWhen],
  ["nuinuiCAD.revealInCanvas", sourceVisualWhen],
  ["nuinuiCAD.revealInOutputPreview", sourceWhen],
  ["nuinuiCAD.pickReferenceFromCanvas", `${sourceWhen} || ${tsPickWhen}`],
  ["nuinuiCAD.convertPointToXYOffset", `(${sourceOrCanvasWhen}) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas')`],
  ["nuinuiCAD.convertPointToAngleDistanceOffset", `(${sourceOrCanvasWhen}) || (${tsConversionWhen}) || (activeCustomEditorId == 'nuinuiCAD.tsCanvas')`],
  ["nuinuiCAD.replaceGeometryReferences", sourceWhen],
  ["nuinuiCAD.shortenReference", sourceWhen],
  ["nuinuiCAD.expandReference", sourceWhen],
  ["nuinuiCAD.convertPointToCoordinate", `(${sourceWhen}) || (${tsConversionWhen})`],
  ["nuinuiCAD.convertGeometryToConst", sourceOrCanvasWhen],
  ["nuinuiCAD.convertConstToDrawableGeometry", sourceWhen],
  ["nuinuiCAD.stepSourceValueForward", sourceStepPaletteWhen],
  ["nuinuiCAD.stepSourceValueBackward", sourceStepPaletteWhen],
  ["nuinuiCAD.findUnusedItems", sourceWhen],
  ["nuinuiCAD.showEvaluationResult", sourceRevealWhen],
  ["nuinuiCAD.copySourceGeometryReference", sourceWhen],
  ["nuinuiCAD.clearCanvasSelection", canvasDefinitionWhen],
  ["nuinuiCAD.selectParentGroup", canvasDefinitionWhen],
  ["nuinuiCAD.selectInstance", canvasDefinitionWhen],
  ["nuinuiCAD.exportCurrentOutput", outputPreviewWhen],
  ["nuinuiCAD.duplicateAsSnapshot", activeCanvasTabWhen],
  ["nuinuiCAD.webview.duplicateAsSnapshot", "false"],
  ["nuinuiCAD.createFreePointAtPointer", coordinatePointCreationPaletteWhen]
]);

const readManifest = async (): Promise<ExtensionManifest> =>
  JSON.parse(await readFile(manifestPath, "utf8")) as ExtensionManifest;

describe("VS Code contextual Command Palette enablement", () => {
  it("keeps target availability separate from Palette scope and permits targetless Reference Pick", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];
    const palette = manifest.contributes?.menus?.commandPalette ?? [];

    for (const [commandId, enablement] of expectedCommandEnablement) {
      expect(commands.find(({ command }) => command === commandId)?.enablement, commandId).toBe(enablement);
      expect(palette.find(({ command }) => command === commandId)?.when, commandId).toBe(
        expectedPaletteScope.get(commandId)
      );
    }
  });

  it("keeps Clear Selection availability separate across legacy and current TS Canvas panels", async () => {
    const manifest = await readManifest();
    const id = "nuinuiCAD.clearCanvasSelection";
    const enablement = manifest.contributes?.commands?.find(c => c.command === id)?.enablement;
    const palette = manifest.contributes?.menus?.commandPalette?.find(c => c.command === id)?.when;
    const key = manifest.contributes?.keybindings?.find(c => c.command === id)?.when;
    const context = (surface: "legacy"|"ts"|"source", legacyHas = false, tsHas = false,
      {inputFocus=false, terminalFocus=false, inQuickOpen=false, editable=false} = {}) => ({
      activeCustomEditorId: surface === "legacy" ? "nuinuiCAD.canvas" : surface === "ts" ? "nuinuiCAD.tsCanvas" : undefined,
      activeWebviewPanelId: undefined,
      inputFocus, terminalFocus, inQuickOpen,
      nuinuiCAD: {canvasHasSelection:legacyHas,canvasHasGeneratedSelection:false,canvasHasMultipleSelection:false,canvasHasRangeSelection:false,
        tsCanvasHasSelection:tsHas,webviewEditableFocus:editable}
    });
    const evaluate=(when:string|undefined,scope:ReturnType<typeof context>)=>Boolean(runInNewContext(when??"false",scope));
    expect(evaluate(palette,context("ts"))).toBe(true);
    expect(evaluate(enablement,context("ts",true,false))).toBe(false);
    expect(evaluate(enablement,context("ts",false,true))).toBe(true);
    expect(evaluate(enablement,context("legacy",false,true))).toBe(false);
    expect(evaluate(enablement,context("legacy",true,false))).toBe(true);
    expect(evaluate(palette,context("source",true,true))).toBe(false);
    expect(evaluate(key,context("ts",false,true))).toBe(true);
    for(const guard of [{inputFocus:true},{terminalFocus:true},{inQuickOpen:true},{editable:true}])
      expect(evaluate(key,context("ts",false,true,guard))).toBe(false);
    expect(evaluate(key,context("source",true,true))).toBe(false);
  });

  it.each([["selectInstance","Instance"],["selectParentGroup","BelongingRange"]])("scopes %s availability to the actual current Canvas owner", async (command, capability) => {
    const manifest = await readManifest();
    const id = "nuinuiCAD."+command;
    const enablement = manifest.contributes?.commands?.find(c => c.command === id)?.enablement;
    const palette = manifest.contributes?.menus?.commandPalette?.find(c => c.command === id)?.when;
    const key = manifest.contributes?.keybindings?.find(c => c.command === id)?.when;
    const context = (surface: "legacy"|"ts"|"source", legacyOwner = false, tsOwner = false,
      {inputFocus=false,terminalFocus=false,inQuickOpen=false,editable=false}={}) => ({
      activeCustomEditorId:surface==="legacy"?"nuinuiCAD.canvas":surface==="ts"?"nuinuiCAD.tsCanvas":undefined,
      activeWebviewPanelId:undefined,
      inputFocus,terminalFocus,inQuickOpen,
      nuinuiCAD:{["canvasCanSelect"+capability]:legacyOwner,["tsCanvasCanSelect"+capability]:tsOwner,webviewEditableFocus:editable}
    });
    const evaluate=(when:string|undefined,scope:ReturnType<typeof context>)=>Boolean(runInNewContext(when??"false",scope));
    expect(evaluate(palette,context("ts"))).toBe(true);
    expect(evaluate(enablement,context("ts",true,false))).toBe(false);
    expect(evaluate(enablement,context("ts",false,true))).toBe(true);
    expect(evaluate(enablement,context("legacy",false,true))).toBe(false);
    expect(evaluate(enablement,context("legacy",true,false))).toBe(true);
    expect(evaluate(key,context("ts",false,true))).toBe(true);
    for(const guard of [{inputFocus:true},{terminalFocus:true},{inQuickOpen:true},{editable:true}])
      expect(evaluate(key,context("ts",false,true,guard))).toBe(false);
    expect(evaluate(palette,context("source",true,true))).toBe(false);
    expect(evaluate(key,context("source",true,true))).toBe(false);
  });

  it("does not add other enablement or target conditions to surface-only Reference Pick", async () => {
    const manifest = await readManifest();
    const commands = manifest.contributes?.commands ?? [];

    expect(commands.find(({ command }) => command === "nuinuiCAD.pickReferenceFromCanvas")?.enablement).not.toContain("referencePickSourceTarget");
    expect(commands.filter(({ enablement }) => enablement !== undefined).map(({ command }) => command))
      .toEqual([...expectedCommandEnablement.keys()]);
  });

  it("admits missing Definition feedback only in noneditable Canvas context", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.goToSourceDefinition");
    const palette = manifest.contributes?.menus?.commandPalette?.find(({ command }) => command === "nuinuiCAD.goToSourceDefinition");
    const context = (activeWebviewPanelId: string, inputFocus: boolean, webviewEditableFocus: boolean) => ({
      activeCustomEditorId: activeWebviewPanelId === "nuinuiCAD.canvas" || activeWebviewPanelId === "nuinuiCAD.tsCanvas" ? activeWebviewPanelId : undefined, activeWebviewPanelId: activeWebviewPanelId === "nuinuiCAD.canvas" || activeWebviewPanelId === "nuinuiCAD.tsCanvas" ? undefined : activeWebviewPanelId, inputFocus, terminalFocus:false,
      nuinuiCAD: { canvasCanExplainMissingDefinition: true, canvasHasSelection: false,
        canvasCanDefineGeneratedSelection: false, canvasCanExplainOverlap: false, webviewEditableFocus }
    });
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.canvas", false, false))).toBe(true);
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.canvas", false, true))).toBe(false);
    // The Command Palette's own text box must not disable the command.
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.canvas", true, false))).toBe(true);
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.outputPreview", false, false))).toBe(false);
    expect(runInNewContext(palette!.when, context("nuinuiCAD.canvas", true, true))).toBe(true);
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.tsCanvas", false, false))).toBe(true);
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.tsCanvas", true, false))).toBe(true);
    expect(runInNewContext(command!.enablement!, context("nuinuiCAD.tsCanvas", false, true))).toBe(false);
    expect(runInNewContext(command!.enablement!, {...context("nuinuiCAD.tsCanvas",false,false),terminalFocus:true})).toBe(false);
    expect(runInNewContext(palette!.when, context("nuinuiCAD.tsCanvas", true, false))).toBe(true);
  });

  it("uses the existing Open/Reveal chord for explicit TS Canvas entries without claiming ordinary TS",async()=>{
    const manifest=await readManifest()
    const ids=["nuinuiCAD.openCanvas","nuinuiCAD.revealInCanvas"]
    const bindings=manifest.contributes?.keybindings?.filter(k=>ids.includes(k.command))??[]
    const menus=manifest.contributes?.menus?.["nuinuiCAD.sourceContext"]?.filter(k=>k.command&&ids.includes(k.command))??[]
    const match=(when:string,entry:boolean,reveal:boolean,focus=true,resourceExtname=".ts",activeEntry=entry,activeReveal=reveal)=>runInNewContext(
      when.replace(/== (\.(?:nui|mts|ts))/g,'== "$1"').replace("resource not in nuinuiCAD.tsCanvasVisualSources","!(resource in nuinuiCAD.tsCanvasVisualSources)"),{
      editorLangId:"typescript",typescript:"typescript",nui:"nui",resourceScheme:"file",file:"file",resourceExtname,
      resource:"file:///pattern"+resourceExtname,
      editorTextFocus:focus,activeWebviewPanelId:undefined,inputFocus:!focus,terminalFocus:!focus,
      nuinuiCAD:{revealInCanvasSourceTarget:false,tsCanvasEntryAvailable:activeEntry,tsCanvasRevealAvailable:activeReveal,
        tsCanvasEntrySources:{[entry?"file:///pattern"+resourceExtname:"file:///unrelated.ts"]:true},
        tsCanvasPickSources:{[reveal?"file:///pattern"+resourceExtname:"file:///unrelated.ts"]:true},
        tsCanvasVisualAvailable:activeEntry||activeReveal,tsCanvasVisualSources:{[entry||reveal?"file:///pattern"+resourceExtname:"file:///unrelated.ts"]:true},webviewEditableFocus:false}
    })
    for(const ext of [".ts",".mts"]){
      assertRoutes(true,false,"nuinuiCAD.revealInCanvas",ext)
      assertRoutes(true,true,"nuinuiCAD.revealInCanvas",ext)
      assertRoutes(false,true,"nuinuiCAD.revealInCanvas",ext)
      assertRoutes(false,false,undefined,ext)
      assertRoutes(true,false,undefined,ext,false)
      // A workbench resource switch can precede both extension-host active
      // booleans. Key routing must follow the exact resource, not stale focus.
      expect(bindings.filter(k=>match(k.when,true,false,true,ext,false,true)).map(k=>k.command)).toEqual(["nuinuiCAD.revealInCanvas"])
      expect(bindings.filter(k=>match(k.when,false,true,true,ext,true,false)).map(k=>k.command)).toEqual(["nuinuiCAD.revealInCanvas"])
      expect(bindings.filter(k=>match(k.when,false,false,true,ext,true,true)).map(k=>k.command)).toEqual([])
    }
    function assertRoutes(entry:boolean,reveal:boolean,expected:string|undefined,ext:string,focus=true){
      expect(bindings.filter(k=>match(k.when,entry,reveal,focus,ext)).map(k=>k.command)).toEqual(expected?[expected]:[])
      if(focus)expect(menus.filter(m=>match(m.when,entry,reveal,true,ext)).map(k=>k.command)).toEqual(expected?[expected,...(entry&&!reveal?["nuinuiCAD.openCanvas"]:[])]:[])
    }
  });

  it.each(["Forward","Backward"])("offers TS %s Step only for the authored target, keeping legacy and one CAD keyboard gateway", async direction=>{
    const manifest=await readManifest();
    const command="nuinuiCAD.stepSourceValue"+direction;
    const enable=manifest.contributes?.commands?.find(c=>c.command===command)?.enablement;
    const menu=manifest.contributes?.menus?.["nuinuiCAD.sourceContext"]?.find(c=>c.command===command)?.when;
    const shortcut=manifest.contributes?.keybindings?.find(c=>c.command===command+".keybinding")?.when;
    const evaluate=(when:string|undefined,target:boolean,legacy=false,readonly=false,owned=true,sameResource=true)=>Boolean(runInNewContext(
      (when??"false").replace(/== (\.(?:nui|mts|ts))/g,'== "$1"'),{
        resource:sameResource?"file:///pattern.ts":"file:///ordinary.ts",editorLangId:legacy?"nui":"typescript",resourceExtname:legacy?".nui":".ts",resourceScheme:"file",
        editorReadonly:readonly,editorTextFocus:true,nui:"nui",typescript:"typescript",file:"file",
        nuinuiCAD:{sourceValueStepTarget:legacy&&target,tsSourceValueStepTarget:!legacy&&target,tsSourceValueStepSources:owned?{"file:///pattern.ts":true}:{},tsCanvasRevealAvailable:false,tsReturnGeometryAvailable:false,tsCanvasEntryAvailable:false}
      }));
    expect(manifest.contributes?.keybindings?.some(c=>c.command==="editor.action.inPlaceReplace."+(direction==="Forward"?"down":"up"))).toBe(false);
    expect(evaluate(shortcut,true)).toBe(true);
    expect(evaluate(shortcut,false)).toBe(true);
    expect(evaluate(shortcut,true,false,false,true,false)).toBe(false);
    expect(evaluate(shortcut,true,false,true)).toBe(false);
    expect(evaluate(shortcut,true,false,false,false)).toBe(false);
    const parent=manifest.contributes?.menus?.["editor/context"]?.find(m=>m.submenu==="nuinuiCAD.sourceContext")?.when;
    expect(evaluate(parent,true)).toBe(true); // no Canvas or current entry availability
    expect(evaluate(parent,false)).toBe(false);
    expect(evaluate(parent,true,false,true)).toBe(false);
    for(const condition of [enable,menu]){
      expect(evaluate(condition,true)).toBe(true);
      expect(evaluate(condition,false)).toBe(false);
      expect(evaluate(condition,true,false,true)).toBe(false);
      expect(evaluate(condition,true,true)).toBe(true);
      expect(evaluate(condition,false,true)).toBe(false);
    }
    expect(evaluate(shortcut,false)).toBe(true);
    expect(evaluate(shortcut,false,false,false,false)).toBe(false);
  });

  it("routes TypeScript Pick and Copy only through the explicit Canvas scope", async () => {
    const manifest=await readManifest();
    const pick=manifest.contributes?.commands?.find(({command})=>command==="nuinuiCAD.pickReferenceFromCanvas");
    const copy=manifest.contributes?.commands?.find(({command})=>command==="nuinuiCAD.copyCanvasReference");
    if(!pick?.enablement||!copy?.enablement)throw new Error("Missing Pick or Copy command enablement");
    const source=(available:boolean,editorReadonly=false,resourceExtname=".ts",resourceScheme="file")=>({
      editorLangId:"typescript",resourceExtname,resourceScheme,editorReadonly,nui:"nui",typescript:"typescript",file:"file",
      resource:"file:///pattern.ts",
      nuinuiCAD:{tsCanvasVisualSources:{[available?"file:///pattern.ts":"file:///unrelated.ts"]:true},tsCanvasRevealAvailable:!available}
    });
    const condition=pick.enablement!.replace(/== (\.(?:nui|mts|ts))/g,'== "$1"');
    expect(runInNewContext(condition,source(true))).toBe(true);
    expect(runInNewContext(condition,source(false))).toBe(false);
    expect(runInNewContext(condition,source(true,true))).toBe(false);
    expect(runInNewContext(condition,source(true,false,".js"))).toBe(false);
    expect(runInNewContext(condition,source(true,false,".ts","untitled"))).toBe(false);
    const view=(activeWebviewPanelId:string,terminalFocus=false,webviewEditableFocus=false)=>({
      activeWebviewPanelId:activeWebviewPanelId==="nuinuiCAD.tsCanvas"?undefined:activeWebviewPanelId,activeCustomEditorId:activeWebviewPanelId==="nuinuiCAD.tsCanvas"?activeWebviewPanelId:undefined,terminalFocus,
      nuinuiCAD:{webviewEditableFocus,canvasCanCopyReference:false,canvasCanExplainOverlap:false,canvasCanExplainPrivateCopy:false,canvasCanExplainMultiCopy:false}
    });
    expect(runInNewContext(copy.enablement!,view("nuinuiCAD.tsCanvas"))).toBe(true);
    expect(runInNewContext(copy.enablement!,view("nuinuiCAD.outputPreview"))).toBe(false);
    expect(runInNewContext(copy.enablement!,view("nuinuiCAD.tsCanvas",true))).toBe(false);
    expect(runInNewContext(copy.enablement!,view("nuinuiCAD.tsCanvas",false,true))).toBe(false);
  });

  it("keeps Export visible in Output Preview even when the Host disallows it", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.exportCurrentOutput");
    const palette = manifest.contributes?.menus?.commandPalette?.find(({ command }) => command === "nuinuiCAD.exportCurrentOutput");
    expect(command?.enablement).toBeDefined();
    expect(palette?.when).toBeDefined();

    for (const available of [false, true]) {
      const context = {
        activeWebviewPanelId: "nuinuiCAD.outputPreview",
        nuinuiCAD: { outputPreviewExportAvailable: available }
      };
      expect(runInNewContext(palette!.when, context)).toBe(true);
      expect(runInNewContext(command!.enablement!, context)).toBe(available);
    }
    expect(runInNewContext(palette!.when, {
      activeCustomEditorId: "nuinuiCAD.canvas", activeWebviewPanelId: undefined,
      nuinuiCAD: { outputPreviewExportAvailable: false }
    })).toBe(false);
  });

  it("keeps coordinate-point creation available throughout the Canvas Palette scope", async () => {
    const manifest = await readManifest();
    const command = manifest.contributes?.commands?.find(({ command }) => command === "nuinuiCAD.createFreePointAtPointer");
    const palette = manifest.contributes?.menus?.commandPalette?.find(({ command }) => command === "nuinuiCAD.createFreePointAtPointer");

    expect(command?.enablement).toBeUndefined();
    expect(palette?.when).toBe(coordinatePointCreationPaletteWhen);
  });

  it("evaluates the actual coordinate-point Palette condition against Canvas tab contexts", async () => {
    const manifest = await readManifest();
    const palette = manifest.contributes?.menus?.commandPalette?.find(({ command }) => command === "nuinuiCAD.createFreePointAtPointer");
    expect(palette?.when).toBeDefined();
    const when = palette!.when;
    const visibleFor = (context: Record<string, unknown>): boolean =>
      runInNewContext(when, context) === true;
    const scenarios: Array<{ name: string; context: Record<string, unknown>; visible: boolean }> = [
      {
        name: "ready Canvas tab with no Webview-interior focus and no Source caret",
        context: {
          activeWebviewPanelId: undefined,
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: true, canvasCoordinatePointCreationActive: false },
          sourceCaretSelected: false
        },
        visible: true
      },
      {
        name: "ready Canvas tab with Webview-interior focus",
        context: {
          activeCustomEditorId: "nuinuiCAD.canvas", activeWebviewPanelId: undefined,
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: true, canvasCoordinatePointCreationActive: false }
        },
        visible: true
      },
      {
        name: "ready TypeScript Canvas",
        context: { activeCustomEditorId: "nuinuiCAD.tsCanvas", nuinuiCAD: { tsCanvasCoordinatePointCreationAvailable: true, tsCanvasCoordinatePointCreationActive: false } },
        visible: true
      },
      {
        name: "TypeScript creation already active",
        context: { activeCustomEditorId: "nuinuiCAD.tsCanvas", nuinuiCAD: { tsCanvasCoordinatePointCreationAvailable: false, tsCanvasCoordinatePointCreationActive: true } },
        visible: false
      },
      {
        name: "TypeScript Canvas evaluation not accepted",
        context: { activeCustomEditorId: "nuinuiCAD.tsCanvas", nuinuiCAD: { tsCanvasCoordinatePointCreationAvailable: false, tsCanvasCoordinatePointCreationActive: false } },
        visible: false
      },
      {
        name: "Source tab active",
        context: {
          activeWebviewPanelId: undefined,
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: false, canvasCoordinatePointCreationActive: false }
        },
        visible: false
      },
      {
        name: "Output Preview active",
        context: {
          activeWebviewPanelId: "nuinuiCAD.outputPreview",
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: false, canvasCoordinatePointCreationActive: false }
        },
        visible: false
      },
      {
        name: "unrelated Webview active",
        context: {
          activeWebviewPanelId: "other.webview",
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: false, canvasCoordinatePointCreationActive: false }
        },
        visible: false
      },
      ...["unavailable", "stale", "disposed"].map((state) => ({
        name: `Canvas session ${state}`,
        context: {
          activeWebviewPanelId: undefined,
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: false, canvasCoordinatePointCreationActive: false }
        },
        visible: false
      })),
      {
        name: "coordinate-point mode already active",
        context: {
          activeCustomEditorId: "nuinuiCAD.canvas", activeWebviewPanelId: undefined,
          nuinuiCAD: { canvasCoordinatePointCreationAvailable: true, canvasCoordinatePointCreationActive: true }
        },
        visible: false
      }
    ];

    for (const scenario of scenarios) {
      expect(visibleFor(scenario.context), scenario.name).toBe(scenario.visible);
    }
  });

  it("evaluates Duplicate as Snapshot scope and selection enablement from the active Canvas tab", async () => {
    const manifest = await readManifest();
    const palette = manifest.contributes?.menus?.commandPalette?.find(
      ({ command }) => command === "nuinuiCAD.duplicateAsSnapshot"
    );
    const command = manifest.contributes?.commands?.find(
      ({ command }) => command === "nuinuiCAD.duplicateAsSnapshot"
    );
    expect(palette?.when).toBeDefined();
    expect(command?.enablement).toBeDefined();

    const visibleFor = (context: Record<string, unknown>): boolean =>
      runInNewContext(palette!.when, context) === true;
    const enabledFor = (context: Record<string, unknown>): boolean =>
      runInNewContext(command!.enablement!, context) === true;
    const scenarios: Array<{
      name: string;
      context: Record<string, unknown>;
      visible: boolean;
      enabled: boolean;
    }> = [
      {
        name: "active Canvas tab with selection and no activeWebviewPanelId",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: true } },
        visible: true,
        enabled: true
      },
      {
        name: "active Canvas tab with a read-only selection",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: true, canvasSelectionReadOnly: true } },
        visible: true,
        enabled: false
      },
      {
        name: "active Canvas tab with a proven public read-only selection",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: true, canvasSelectionReadOnly: true, canvasPublicSnapshotReady: true } },
        visible: true,
        enabled: true
      },
      {
        name: "active Canvas tab with a revoked public snapshot proof",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: true, canvasSelectionReadOnly: true, canvasPublicSnapshotReady: false } },
        visible: true,
        enabled: false
      },
      {
        name: "active Canvas tab without selection despite a public snapshot context",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: false, canvasPublicSnapshotReady: true } },
        visible: true,
        enabled: false
      },
      {
        name: "Source tab despite a public snapshot context",
        context: { editorLangId: "nui", resourceScheme: "file", resourceExtname: ".nui", nuinuiCAD: { activeCanvasTab: false, canvasHasSelection: true, canvasSelectionReadOnly: true, canvasPublicSnapshotReady: true } },
        visible: false,
        enabled: false
      },
      {
        name: "active Canvas tab without selection",
        context: { activeWebviewPanelId: undefined, nuinuiCAD: { activeCanvasTab: true, canvasHasSelection: false } },
        visible: true,
        enabled: false
      },
      {
        name: "Source tab",
        context: { editorLangId: "nui", resourceScheme: "file", resourceExtname: ".nui", nuinuiCAD: { activeCanvasTab: false, canvasHasSelection: true } },
        visible: false,
        enabled: false
      },
      {
        name: "Output Preview tab",
        context: { activeWebviewPanelId: "nuinuiCAD.outputPreview", nuinuiCAD: { activeCanvasTab: false, canvasHasSelection: true } },
        visible: false,
        enabled: false
      },
      {
        name: "unrelated tab",
        context: { activeWebviewPanelId: "other.webview", nuinuiCAD: { activeCanvasTab: false, canvasHasSelection: true } },
        visible: false,
        enabled: false
      }
    ];

    for (const scenario of scenarios) {
      expect(visibleFor(scenario.context), `${scenario.name}: Palette`).toBe(scenario.visible);
      expect(enabledFor(scenario.context), `${scenario.name}: enablement`).toBe(scenario.enabled);
    }
  });

  it("keeps execution authoritative in the durable repository policy", async () => {
    const agents = await readFile(agentsPath, "utf8");
    const normalizedAgents = agents.replace(/\s+/g, " ");

    expect(normalizedAgents).toContain("`menus.commandPalette[].when` owns broad surface relevance");
    expect(normalizedAgents).toContain("`contributes.commands[].enablement` owns coarse target availability");
    expect(normalizedAgents).toContain("Command execution remains authoritative and must revalidate exact current state");
  });
});

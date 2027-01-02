/** Migration coverage map for the actual extension manifest. Classifies the
 * operations by the owner they consume, not by their currently visible menu.
 * This is an audit ledger only; registration and enablement stay in the Host. */
export const groupOperationFamilies = {
  "source-and-runtime-identity": [
    "inlineModuleInstance", "moveElementToGroup", "extractModule",
    "copyCanvasReference", "goToSourceDefinition", "revealInCanvas", "revealInOutputPreview",
    "pickReferenceFromCanvas", "replaceGeometryReferences", "shortenReference", "expandReference",
    "findUnusedItems", "showEvaluationResult", "copySourceGeometryReference",
    "convertPointToXYOffset", "convertPointToAngleDistanceOffset", "convertPointToCoordinate",
    "convertGeometryToConst", "convertConstToDrawableGeometry",
    "stepSourceValueForward", "stepSourceValueBackward", "addReturnGeometry", "addNamedObjectGeometry", "editNamedObjectMembers",
  ],
  "runtime-selection-and-mutation": [
    "clearCanvasSelection", "selectParentGroup", "selectInstance", "duplicateAsSnapshot",
    "webview.duplicateAsSnapshot", "createFreePointAtPointer"
  ],
  "output-membership-and-presentation": [
    "openOutputPreview", "resetOutputPreviewView", "fitOutputPreview", "clearOutputPreviewFocus", "exportCurrentOutput",
    "exportSewingJson", "showSeamLengths"
  ],
  "canvas-presentation": [
    "openCanvas", "zoomInCanvas", "zoomOutCanvas", "resetCanvasView", "fitDrawing",
    "toggleCanvasPointNames", "toggleCanvasGeometryNames", "toggleCanvasDirectionArrows",
    "toggleCanvasFills", "toggleCanvasDraggableTargets", "toggleCanvasElementNames", "toggleCanvasPoints",
    "toggleCanvasGridSnap", "toggleCanvasGrid", "configureCanvasGrid",
    "webview.showCanvasPointNames", "webview.hideCanvasPointNames",
    "webview.showCanvasGeometryNames", "webview.hideCanvasGeometryNames",
    "webview.showCanvasDirectionArrows", "webview.hideCanvasDirectionArrows",
    "webview.showCanvasFills", "webview.hideCanvasFills",
    "webview.showCanvasDraggableTargets", "webview.hideCanvasDraggableTargets",
    "webview.showCanvasPoints", "webview.hideCanvasPoints",
    "webview.showCanvasGrid", "webview.hideCanvasGrid", "webview.canvasGridSettings",
    "webview.enableCanvasGridSnap", "webview.disableCanvasGridSnap"
  ],
  "transaction-or-no-group-semantics": [
    "generateRandomNumber", "outputPreviewUndo", "outputPreviewRedo"
  ]
} as const;

export const groupOperationFamily = (commandId: string) =>
  Object.entries(groupOperationFamilies).filter(([, ids]) =>
    (ids as readonly string[]).some(id => "nuinuiCAD." + id === commandId)).map(([family]) => family);


// Reviewed native registrations, including private shortcuts, dynamic
// dispatch and aliased formatting providers. This indexes actual call
// sites, not just manifest IDs or presumed command names. The site
// multiset is checked against the TypeScript AST.
const nativeRegistrationGroups: readonly {
  file: string; method: string; family: string; arguments: readonly string[];
}[] = [
  { file: "canvasFreePointAtPointerFeature.ts", method: "registerCommand", family: "runtime-selection-and-mutation", arguments: ["VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID"] },
  { file: "canvasGridCommandFeature.ts", method: "registerCommand", family: "canvas-presentation", arguments: ["\"nuinuiCAD.toggleCanvasGrid\"", "\"nuinuiCAD.configureCanvasGrid\""] },
  { file: "coordinateOffsetConversionCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID"] },
  { file: "coordinatePointConversionCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID", "VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID"] },
  // The TS Source Refactor lists representations only; the version-bound command delegates to the current native proof.
  { file: "typeScriptPointConversionRefactor.ts", method: "registerCodeActionsProvider", family: "source-and-runtime-identity", arguments: ["[{language:'typescript',scheme:'file',pattern:'**/*.ts'},{language:'typescript',scheme:'file',pattern:'**/*.mts'}]"] },
  { file: "typeScriptPointConversionRefactor.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["command"] },
  // Local checked Named source completion and definition are read-only Source identity providers.
  { file: "typeScriptNamedSourceFeature.ts", method: "registerCompletionItemProvider", family: "source-and-runtime-identity", arguments: ["selector"] },
  { file: "typeScriptNamedSourceFeature.ts", method: "registerDefinitionProvider", family: "source-and-runtime-identity", arguments: ["selector"] },
  { file: "extension.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["\"nuinuiCAD.addReturnGeometry\"", "\"nuinuiCAD.addNamedObjectGeometry\"", "\"nuinuiCAD.editNamedObjectMembers\"", "\"nuinuiCAD.findUnusedItems\"", "\"nuinuiCAD.copyCanvasReference\"", "\"nuinuiCAD.explainEmptyCanvasCopyShortcut\"", "\"nuinuiCAD.explainEmptyCanvasDefinitionShortcut\"", "\"nuinuiCAD.goToSourceDefinition\"", "\"nuinuiCAD.goToSourceDefinitionFromCanvasShortcut\"", "\"nuinuiCAD.revealInCanvas\"", "NUI_CHOICE_QUICK_FIX_APPLY_COMMAND"] },
  { file: "extension.ts", method: "registerCompletionItemProvider", family: "source-and-runtime-identity", arguments: ["nuiCompletionSelector"] },
  { file: "extension.ts", method: "registerSignatureHelpProvider", family: "source-and-runtime-identity", arguments: ["nuiSignatureHelpSelector"] },
  { file: "extension.ts", method: "registerDefinitionProvider", family: "source-and-runtime-identity", arguments: ["nuiDefinitionSelector"] },
  { file: "extension.ts", method: "registerRenameProvider", family: "source-and-runtime-identity", arguments: ["nuiRenameSelector"] },
  { file: "extension.ts", method: "registerReferenceProvider", family: "source-and-runtime-identity", arguments: ["nuiReferenceSelector"] },
  { file: "extension.ts", method: "registerCodeActionsProvider", family: "source-and-runtime-identity", arguments: ["nuiChoiceQuickFixSelector", "nuiRefactorCodeActionSelector"] },
  { file: "extension.ts", method: "registerFoldingRangeProvider", family: "ui-lexical-hierarchy", arguments: ["nuiFoldingSelector"] },
  { file: "extension.ts", method: "registerDocumentSymbolProvider", family: "ui-lexical-hierarchy", arguments: ["nuiDocumentSymbolSelector"] },
  { file: "extension.ts", method: "registerColorProvider", family: "canvas-presentation", arguments: ["nuiColorSelector"] },
  { file: "extension.ts", method: "registerCommand", family: "transaction-or-no-group-semantics", arguments: ["\"nuinuiCAD.canvasNativeEditBusy\"", "\"nuinuiCAD.cancelTypeScriptPaintSourceIntent\""] },
  { file: "extension.ts", method: "registerCommand", family: "canvas-presentation", arguments: ["\"nuinuiCAD.openCanvas\"", "\"nuinuiCAD.toggleCanvasGridSnap\""] },
  // Synthetic ExtensionMode.Test only; no production command or Group semantics.
  { file: "extension.ts", method: "registerCommand", family: "test-only-canvas-observation", arguments: ["\"nuinuiCAD.testTsCanvasObservation\"", "\"nuinuiCAD.testTsCanvasInput\"", "\"nuinuiCAD.testTsSelectiveRead\"", "\"nuinuiCAD.testTsCanvasDiscovery\"", "\"nuinuiCAD.testTsCanvasCommandContext\"", "\"nuinuiCAD.testTsCanvasHistory\"", "\"nuinuiCAD.testTsNativeHistoryFrame\"", "\"nuinuiCAD.testTsCanvasHold\"", "\"nuinuiCAD.testTsCanvasHoldNativeResult\"", "\"nuinuiCAD.testTsSourceStepHold\"", "\"nuinuiCAD.testTsCanvasHoldPick\"", "\"nuinuiCAD.testTsCanvasPaintRefreshFailure\"", "\"nuinuiCAD.testTsCanvasNumericStart\"", "\"nuinuiCAD.testTsCanvasCertifiedStep\"", "\"nuinuiCAD.testTsCanvasKeyboardRoster\"", "\"nuinuiCAD.testTsCanvasDraggableRoster\"", "\"nuinuiCAD.testTsPointConversionDecision\"", "\"nuinuiCAD.testTsPointConversionHold\"", "\"nuinuiCAD.testPairedNativeDragHostRequests\""] },
  { file: "extension.ts", method: "registerCommand", family: "runtime-selection-presentation-transaction-dispatch", arguments: ["command"] },
  { file: "extension.ts", method: "registerCommand", family: "runtime-selection-and-mutation", arguments: ["\"nuinuiCAD.webview.duplicateAsSnapshot\""] },
  { file: "extractModuleCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_EXTRACT_MODULE_COMMAND_ID"] },
  { file: "formattingProvider.ts", method: "registerDocumentFormattingEditProvider", family: "source-formatting", arguments: ["<access-alias>"] },
  { file: "formattingProvider.ts", method: "registerDocumentRangeFormattingEditProvider", family: "source-formatting", arguments: ["<access-alias>"] },
  { file: "generateRandomNumberCommandFeature.ts", method: "registerCommand", family: "transaction-or-no-group-semantics", arguments: ["VSCODE_GENERATE_RANDOM_NUMBER_COMMAND_ID"] },
  { file: "geometryConstConversionCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["geometryConstConversionCommands[direction]"] },
  { file: "geometryReferenceRetargetCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID"] },
  { file: "inlineModuleCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID"] },
  { file: "moveElementToGroupCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID"] },
  { file: "outputPreviewFeature.ts", method: "registerCommand", family: "output-membership-and-presentation", arguments: ["\"nuinuiCAD.openOutputPreview\"", "\"nuinuiCAD.revealInOutputPreview\"", "\"nuinuiCAD.resetOutputPreviewView\"", "\"nuinuiCAD.fitOutputPreview\"", "\"nuinuiCAD.clearOutputPreviewFocus\"", "\"nuinuiCAD.exportCurrentOutput\"", "\"nuinuiCAD.outputPreviewUndo\"", "\"nuinuiCAD.outputPreviewRedo\""] },
  { file: "referencePickCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_REFERENCE_PICK_COMMAND_ID"] },
  { file: "referenceSpellingCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["referenceSpellingCommandId[direction]"] },
  { file: "sewingExport.ts", method: "registerCommand", family: "output-membership-and-presentation", arguments: ["\"nuinuiCAD.exportSewingJson\""] },
  { file: "sewingLengthPanel.ts", method: "registerCommand", family: "output-membership-and-presentation", arguments: ["\"nuinuiCAD.showSeamLengths\""] },
  { file: "showEvaluationResultCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_SHOW_EVALUATION_RESULT"] },
  { file: "sourceGeometryReferenceCopyFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["sourceGeometryReferenceCopyCommandId"] },
  { file: "sourceValueStepCommandFeature.ts", method: "registerCommand", family: "source-and-runtime-identity", arguments: ["VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID", "VSCODE_SOURCE_VALUE_STEP_BACKWARD_COMMAND_ID", "VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID", "VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID"] },
  { file: "surfaceFeedbackDiagnostics.ts", method: "registerTextDocumentContentProvider", family: "diagnostic-transport", arguments: ["VSCODE_SURFACE_FEEDBACK_SCHEME"] },
  { file: "webviewContextCommandAliases.ts", method: "registerCommand", family: "canvas-presentation", arguments: ["alias"] },
 ];
export const reviewedNativeRegistrationSites = nativeRegistrationGroups.flatMap(group =>
  group.arguments.map(argument => ({
    path: "vscode-extension/src/" + group.file, method: group.method, argument, family: group.family
  })));

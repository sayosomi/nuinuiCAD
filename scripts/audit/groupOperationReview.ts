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
    "stepSourceValueForward", "stepSourceValueBackward",
  ],
  "runtime-selection-and-mutation": [
    "clearCanvasSelection", "selectParentGroup", "selectInstance", "duplicateAsSnapshot",
    "webview.duplicateAsSnapshot", "createFreePointAtPointer"
  ],
  "output-membership-and-presentation": [
    "openOutputPreview", "resetOutputPreviewView", "fitOutputPreview", "clearOutputPreviewFocus", "exportCurrentOutput"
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
    "generateRandomNumber", "canvasUndo", "canvasRedo", "outputPreviewUndo", "outputPreviewRedo"
  ]
} as const;

export const groupOperationFamily = (commandId: string) =>
  Object.entries(groupOperationFamilies).filter(([, ids]) =>
    (ids as readonly string[]).some(id => "nuinuiCAD." + id === commandId)).map(([family]) => family);

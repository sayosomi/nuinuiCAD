import * as vscode from "vscode";

export const WEBVIEW_CONTEXT_COMMAND_ALIASES = [
  ["nuinuiCAD.webview.showCanvasPointNames", "nuinuiCAD.toggleCanvasPointNames"],
  ["nuinuiCAD.webview.hideCanvasPointNames", "nuinuiCAD.toggleCanvasPointNames"],
  ["nuinuiCAD.webview.showCanvasGeometryNames", "nuinuiCAD.toggleCanvasGeometryNames"],
  ["nuinuiCAD.webview.hideCanvasGeometryNames", "nuinuiCAD.toggleCanvasGeometryNames"],
  ["nuinuiCAD.webview.showCanvasDirectionArrows", "nuinuiCAD.toggleCanvasDirectionArrows"],
  ["nuinuiCAD.webview.hideCanvasDirectionArrows", "nuinuiCAD.toggleCanvasDirectionArrows"],
  ["nuinuiCAD.webview.showCanvasFills", "nuinuiCAD.toggleCanvasFills"],
  ["nuinuiCAD.webview.hideCanvasFills", "nuinuiCAD.toggleCanvasFills"],
  ["nuinuiCAD.webview.showCanvasDraggableTargets", "nuinuiCAD.toggleCanvasDraggableTargets"],
  ["nuinuiCAD.webview.hideCanvasDraggableTargets", "nuinuiCAD.toggleCanvasDraggableTargets"],
  ["nuinuiCAD.webview.showCanvasPoints", "nuinuiCAD.toggleCanvasPoints"],
  ["nuinuiCAD.webview.hideCanvasPoints", "nuinuiCAD.toggleCanvasPoints"],
  ["nuinuiCAD.webview.showCanvasGrid", "nuinuiCAD.toggleCanvasGrid"],
  ["nuinuiCAD.webview.hideCanvasGrid", "nuinuiCAD.toggleCanvasGrid"],
  ["nuinuiCAD.webview.canvasGridSettings", "nuinuiCAD.configureCanvasGrid"],
  ["nuinuiCAD.webview.enableCanvasGridSnap", "nuinuiCAD.toggleCanvasGridSnap"],
  ["nuinuiCAD.webview.disableCanvasGridSnap", "nuinuiCAD.toggleCanvasGridSnap"],
] as const;

export const registerWebviewContextCommandAliases = (): vscode.Disposable => {
  const registrations = WEBVIEW_CONTEXT_COMMAND_ALIASES.map(([alias, canonical]) =>
    vscode.commands.registerCommand(alias, (...args: unknown[]) =>
      vscode.commands.executeCommand(canonical, ...args)
    )
  );
  return vscode.Disposable.from(...registrations);
};

import type * as vscode from "vscode";

const notImplemented = (): never => {
  throw new Error("This Source editor fixture does not implement that VS Code operation.");
};

export const sourceTestPosition = <P extends { line: number; character: number }>(position: P): P & vscode.Position => {
  const compareTo = (other: vscode.Position) => Math.sign(
    position.line - other.line || position.character - other.character
  );
  return {
    ...position,
    compareTo,
    isBefore: other => compareTo(other) < 0,
    isBeforeOrEqual: other => compareTo(other) <= 0,
    isAfter: other => compareTo(other) > 0,
    isAfterOrEqual: other => compareTo(other) >= 0,
    isEqual: other => compareTo(other) === 0,
    translate: notImplemented,
    with: notImplemented
  };
};

export const sourceTestSelection = <P extends vscode.Position>(
  start: vscode.Position, end: vscode.Position, active: P
): vscode.Selection & { active: P } => ({
  start,
  end,
  active,
  anchor: active.isEqual(start) ? end : start,
  isReversed: !start.isEqual(end) && active.isEqual(start),
  isEmpty: start.isEqual(end),
  isSingleLine: start.line === end.line,
  contains: notImplemented,
  isEqual: notImplemented,
  intersection: notImplemented,
  union: notImplemented,
  with: notImplemented
});

export const sourceEditorTestFixture = <D extends vscode.TextDocument, S extends vscode.Selection>(
  document: D, selection: S, viewColumn: vscode.ViewColumn | undefined = 1
): Omit<vscode.TextEditor, "document" | "selection"> & { document: D; selection: S } => ({
  document,
  selection,
  get selections() { return [this.selection]; },
  visibleRanges: [],
  options: {},
  viewColumn,
  edit: notImplemented,
  insertSnippet: notImplemented,
  setDecorations: notImplemented,
  revealRange: notImplemented,
  show: notImplemented,
  hide: notImplemented
});

export const sourceTestPanel = <P extends vscode.Webview["postMessage"], R extends vscode.WebviewPanel["reveal"]>(
  postMessage: P,
  reveal: R,
  onDidReceiveMessage: vscode.Webview["onDidReceiveMessage"] = notImplemented,
  onDidDispose: vscode.WebviewPanel["onDidDispose"] = notImplemented
): vscode.WebviewPanel & { reveal: R; webview: vscode.Webview & { postMessage: P } } => ({
  viewType: "test",
  title: "",
  webview: {
    options: {},
    html: "",
    cspSource: "",
    asWebviewUri: notImplemented,
    onDidReceiveMessage,
    postMessage
  },
  options: {},
  viewColumn: undefined,
  active: true,
  visible: true,
  onDidChangeViewState: notImplemented,
  onDidDispose,
  reveal,
  dispose: notImplemented
});

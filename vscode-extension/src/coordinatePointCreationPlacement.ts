import type * as vscode from "vscode";
import type { VscodeSourceAuthoringPosition } from "./sourceAuthoringPositionFeature";

export type CoordinatePointCreationPlacement =
  | { kind: "visible"; position: VscodeSourceAuthoringPosition; editors: readonly vscode.TextEditor[] }
  | { kind: "hidden"; position: VscodeSourceAuthoringPosition; editors: readonly [] };

export const coordinatePointCreationPositionIsValid = (
  document: vscode.TextDocument, position: VscodeSourceAuthoringPosition
): boolean => position.documentVersion === document.version &&
  Number.isInteger(position.line) && position.line >= 0 && position.line < document.lineCount &&
  Number.isInteger(position.character) && position.character >= 0 &&
  position.character <= document.lineAt(position.line).text.length;

/** Select the live Source only by exact TextDocument identity.
 * An inactive tab and a remembered selection do not count as visible.
 * Ambiguity or an invalid visible caret is a refusal, never an EOF fallback. */
export const coordinatePointCreationPlacementFor = (
  document: vscode.TextDocument, visibleTextEditors: readonly vscode.TextEditor[]
): CoordinatePointCreationPlacement | null => {
  const editors = visibleTextEditors.filter(editor => editor.document === document);
  if (!editors.length) {
    const line = document.lineCount - 1;
    if (line < 0) return null;
    return { kind: "hidden", editors: [], position: {
      documentVersion: document.version, line, character: document.lineAt(line).text.length
    } };
  }
  const caret = editors[0]?.selection?.active;
  if (!caret) return null;
  const position = { documentVersion: document.version, line: caret.line, character: caret.character };
  if (!coordinatePointCreationPositionIsValid(document,position) ||
      editors.some(editor => editor.selection?.active?.line !== position.line ||
        editor.selection?.active?.character !== position.character)) return null;
  return { kind: "visible", position, editors };
};

/** A continuation uses its own acknowledged insertion anchor, not whatever
 * cursor is later found in a different editor. A changed visible editor set
 * may not silently retarget a queued or in-flight click. */
export const sameCoordinatePointCreationSurface = (
  left: CoordinatePointCreationPlacement, right: CoordinatePointCreationPlacement
): boolean => {
  if (left.kind === "hidden") return right.kind === "hidden";
  return right.kind === "visible" && left.editors.length === right.editors.length &&
    left.editors.every(editor=>right.editors.includes(editor));
};

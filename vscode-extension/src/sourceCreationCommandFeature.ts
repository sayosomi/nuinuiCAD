import * as vscode from "vscode";
import { runSourceCreationFlow } from "./sourceCreationFlow";
import { createSourceCreationMru } from "./sourceCreationMru";

export const VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID = "nuinuiCAD.createGeometry";

export const isWritableSourceDocument = (document: vscode.TextDocument): boolean => {
  if (
    document.languageId !== "nui" ||
    document.uri.scheme !== "file" ||
    !document.fileName.endsWith(".nui")
  ) return false;
  return vscode.workspace.fs?.isWritableFileSystem(document.uri.scheme) !== false;
};

export const isWritableSourceEditor = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  editor !== undefined && isWritableSourceDocument(editor.document);

export const registerVscodeSourceCreationCommandFeature = ({
  activeSourceEditor,
  displayLanguageFor
}: {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  displayLanguageFor: () => string;
}): vscode.Disposable => {
  const sourceCreationMru = createSourceCreationMru();
  const createGeometryCommand = vscode.commands.registerCommand(
    VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID,
    async (): Promise<boolean | undefined> => {
      const editor = activeSourceEditor();
      if (!isWritableSourceEditor(editor)) return undefined;
      const position = editor.selection.active;
      return runSourceCreationFlow(editor, position, displayLanguageFor(), sourceCreationMru);
    }
  );
  return createGeometryCommand;
};

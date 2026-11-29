import * as vscode from "vscode";
import type { SourceExtractTemplate } from "../../src/commands/sourceExtractTemplate";
import type { SourceCreationTemplateMaterialization } from "../../src/commands/sourceCreationTemplateMaterializer";

export type SourceCreationSnippetOptions = {
  /** Text inserted at a statement-safe line boundary before the declaration. */
  prefixText?: string;
  /** Keeps a statement-safe line boundary after a creation-flow snippet. */
  appendNewline?: boolean;
};

export const insertSourceExtractSnippet = (
  editor: vscode.TextEditor,
  template: SourceExtractTemplate,
  position: vscode.Position,
  options: SourceCreationSnippetOptions = {}
): Thenable<boolean> => {
  const snippet = new vscode.SnippetString();
  if (options.prefixText) snippet.appendText(options.prefixText);
  for (const part of template.parts) {
    if (part.kind === "text") snippet.appendText(part.text);
    else snippet.appendPlaceholder(part.defaultText, part.index);
  }
  if (options.appendNewline) snippet.appendText("\n");
  return editor.insertSnippet(snippet, position);
};

export const createSourceCreationSnippet = (
  materialization: SourceCreationTemplateMaterialization,
  options: SourceCreationSnippetOptions = {}
): vscode.SnippetString => {
  const snippet = new vscode.SnippetString();
  let tabstopIndex = 1;

  if (options.prefixText) snippet.appendText(options.prefixText);
  for (const part of materialization.parts) {
    if (part.kind === "text") snippet.appendText(part.text);
    else snippet.appendTabstop(tabstopIndex++);
  }
  if (options.appendNewline) snippet.appendText("\n");
  return snippet;
};

export const insertSourceCreationSnippet = (
  editor: vscode.TextEditor,
  materialization: SourceCreationTemplateMaterialization,
  position: vscode.Position,
  options?: SourceCreationSnippetOptions
): Thenable<boolean> => editor.insertSnippet(createSourceCreationSnippet(materialization, options), position);

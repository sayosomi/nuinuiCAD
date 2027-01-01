import * as vscode from "vscode";
import { queryDslSourceValueStepIntent, type DslSourceValueStepSemanticSnapshot, type NuiLanguageSession } from "@nuinuicad/nui-language";
import type { DslValueStepDirection } from "@nuinuicad/nui-language";
import {
  normalizedOffsetFromRaw,
  normalizedSourceFor,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";
import { isWritableNuiSourceEditor } from "./sourceEditorAvailability";

export const VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID = "nuinuiCAD.stepSourceValueForward";
export const VSCODE_SOURCE_VALUE_STEP_BACKWARD_COMMAND_ID = "nuinuiCAD.stepSourceValueBackward";
export const VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID = "nuinuiCAD.stepSourceValueForward.keybinding";
export const VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID = "nuinuiCAD.stepSourceValueBackward.keybinding";
export const VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY = "nuinuiCAD.sourceValueStepTarget";

const sameDocument = (left: vscode.TextDocument, right: vscode.TextDocument): boolean =>
  left === right || left.uri.toString() === right.uri.toString();

/** Passive context updates must not read source or obtain a semantic session. */
export const sourceValueStepIsAvailableForEditor = (
  editor: vscode.TextEditor | undefined
): editor is vscode.TextEditor => isWritableNuiSourceEditor(editor) && editor.selections.length === 1;

/** Both authoring languages delegate plain numeric source stepping to VS Code. */
export const executeNativeSourceValueStep = (direction:DslValueStepDirection):Thenable<unknown> =>
  vscode.commands.executeCommand(direction > 0 ? "editor.action.inPlaceReplace.down" : "editor.action.inPlaceReplace.up");

type SourceValueStepGraphAuthority = {
  semantic: DslSourceValueStepSemanticSnapshot;
  isCurrent: () => boolean;
};

export const registerVscodeSourceValueStepFeature = ({
  languageAnalysisSessionFor,
  graphAuthorityFor,
  typeScriptStep
}: {
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageSession;
  graphAuthorityFor?: (document: vscode.TextDocument) => Promise<SourceValueStepGraphAuthority | null>;
  typeScriptStep?: (editor:vscode.TextEditor,direction:DslValueStepDirection)=>boolean|Promise<boolean>;
}): vscode.Disposable => {
  let contextUpdate: Promise<void> = Promise.resolve();
  let sourceGeneration = 0;

  const setContext = (available: boolean): void => {
    contextUpdate = contextUpdate
      .catch(() => undefined)
      .then(() => vscode.commands.executeCommand(
        "setContext",
        VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY,
        available
      ))
      .then(() => undefined);
  };

  const refreshContext = (editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor): void => {
    setContext(sourceValueStepIsAvailableForEditor(editor));
  };

  const execute = async (direction: DslValueStepDirection): Promise<void> => {
    const editor = vscode.window.activeTextEditor;
    if(editor && await typeScriptStep?.(editor,direction))return;
    if (!sourceValueStepIsAvailableForEditor(editor)) return;
    const document = editor.document;
    const documentVersion = document.version;
    const documentUri = document.uri.toString();
    const generation = sourceGeneration;
    const rawSource = document.getText();
    const source = normalizedSourceFor(rawSource);
    const selected = editor.selections[0]!;
    const selection = {
      start: normalizedOffsetFromRaw(rawSource, document.offsetAt(selected.start)),
      end: normalizedOffsetFromRaw(rawSource, document.offsetAt(selected.end))
    };
    const session = languageAnalysisSessionFor(document);
    if (session.getSource() !== rawSource) session.replaceSource(rawSource);
    const localRevision = session.getSourceRevision();
    let intent = session.sourceValueStepIntentForSelection(selection, direction);
    let graph: SourceValueStepGraphAuthority | null = null;
    if (intent.kind === "none" && intent.needsGraph && graphAuthorityFor) {
      try {
        graph = await graphAuthorityFor(document);
      } catch {
        return;
      }
      if (!graph || graph.semantic.sourceText !== source || !graph.isCurrent()) return;
      intent = queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: graph.semantic.sourceRevision },
        semantic: graph.semantic, selections: [selection], direction
      });
    }
    if (intent.kind !== "edit" && intent.kind !== "native") return;
    const sourceRevision = intent.kind === "edit" ? intent.plan.sourceRevision : intent.sourceRevision;
    const currentEditor = vscode.window.activeTextEditor;
    if (
      generation !== sourceGeneration || currentEditor !== editor || !sourceValueStepIsAvailableForEditor(currentEditor) ||
      currentEditor.document !== document || document.uri.toString() !== documentUri ||
      document.version !== documentVersion || document.getText() !== rawSource ||
      session.getSourceRevision() !== localRevision ||
      sourceRevision !== (graph?.semantic.sourceRevision ?? localRevision) ||
      (graph && !graph.isCurrent())
    ) return;
    const current = currentEditor.selections[0]!;
    if (document.offsetAt(current.anchor) !== document.offsetAt(selected.anchor) ||
        document.offsetAt(current.active) !== document.offsetAt(selected.active)) return;
    if (intent.kind === "native") {
      await executeNativeSourceValueStep(direction);
      return;
    }
    const plan = intent.plan;
    if (source.slice(plan.edit.from, plan.edit.to) !== plan.edit.expectedText) return;
    const editRange = vscodeRangeForNormalized(document, rawSource, plan.edit);
    const applied = await editor.edit(
      (builder) => builder.replace(editRange, plan.edit.newText),
      { undoStopBefore: true, undoStopAfter: true }
    );
    if (!applied) return;

    const currentRawSource = document.getText();
    const selectionRange = vscodeRangeForNormalized(document, currentRawSource, {
      from: plan.selection.start,
      to: plan.selection.end
    });
    editor.selection = new vscode.Selection(selectionRange.start, selectionRange.end);
    refreshContext(editor);
  };

  const forward = vscode.commands.registerCommand(
    VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID,
    () => execute(1)
  );
  const backward = vscode.commands.registerCommand(
    VSCODE_SOURCE_VALUE_STEP_BACKWARD_COMMAND_ID,
    () => execute(-1)
  );
  // VS Code folds a contributed command's `enablement` into every keybinding
  // that targets that command. Keep the broad Source-owned chords on private
  // dispatch IDs so a transient target context cannot fall through to a core
  // binding; both routes still reuse the same authoritative execute function.
  const forwardKeybinding = vscode.commands.registerCommand(
    VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID,
    () => execute(1)
  );
  const backwardKeybinding = vscode.commands.registerCommand(
    VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID,
    () => execute(-1)
  );
  const activeEditorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
    sourceGeneration += 1;
    refreshContext(editor);
  });
  const selectionListener = vscode.window.onDidChangeTextEditorSelection((event) => {
    if (event.textEditor === vscode.window.activeTextEditor) {
      sourceGeneration += 1;
      refreshContext(event.textEditor);
    }
  });
  const documentChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    const editor = vscode.window.activeTextEditor;
    if (editor && sameDocument(editor.document, event.document)) {
      sourceGeneration += 1;
      refreshContext(editor);
    }
  });
  const closeListener = vscode.workspace.onDidCloseTextDocument((document) => {
    const editor = vscode.window.activeTextEditor;
    if (editor && sameDocument(editor.document, document)) sourceGeneration += 1;
    refreshContext(editor);
  });

  refreshContext();
  return vscode.Disposable.from(
    forward,
    backward,
    forwardKeybinding,
    backwardKeybinding,
    activeEditorListener,
    selectionListener,
    documentChangeListener,
    closeListener,
    { dispose: () => { sourceGeneration += 1; setContext(false); } }
  );
};

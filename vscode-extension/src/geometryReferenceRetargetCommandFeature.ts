import * as vscode from "vscode";
import {
  planDslGeometryReferenceRetargetEditsResult,
  queryDslGeometryReferenceRetargetTarget,
  type DslGeometryReferenceRetargetCandidate,
  type DslGeometryReferenceRetargetEdit,
  type DslGeometryReferenceRetargetSemanticSnapshot
} from "@nuinuicad/nui-language";
import {
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import { geometryReferenceRetargetTranslatorFor } from "./geometryReferenceRetargetLocalization";
import {
  normalizedOffsetFromRaw,
  normalizedSourceFor,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";
import { nativeShowQuickPick } from "./nativeQuickInput";
import {
  geometryRetargetCanvasCandidateProofs,
  type GeometryRetargetCanvasCandidateProof
} from "../../src/vscode/geometryReferenceRetargetCanvasProof";

export const VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID = "nuinuiCAD.replaceGeometryReferences";

type GeometryReferenceRetargetQuickPickItem = vscode.QuickPickItem & (
  { entryType: "name"; candidate: DslGeometryReferenceRetargetCandidate } | { entryType: "canvas" }
);

export type GeometryReferenceRetargetCanvasChoice = (input: {
  editor: vscode.TextEditor;
  documentVersion: number;
  normalizedSource: string;
  proofs: readonly GeometryRetargetCanvasCandidateProof[];
  isSourceCurrent: () => boolean;
}) => Promise<number | null>;

const isSupportedWritableSourceEditor = (
  editor: vscode.TextEditor | undefined
): editor is vscode.TextEditor => Boolean(
  editor &&
  editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" &&
  editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false
);

type SourceState = {
  rawSource: string;
  normalizedSourceOffset: number;
  source: {
    normalizedSource: string;
    sourceRevision: number;
  };
  semantic: DslGeometryReferenceRetargetSemanticSnapshot | undefined;
  session: NuiLanguageAnalysisSession;
};

const sourceStateForEditor = (
  editor: vscode.TextEditor,
  languageAnalysisSession: NuiLanguageAnalysisSession
): SourceState => {
  const rawSource = editor.document.getText();
  if (languageAnalysisSession.getSource() !== rawSource) languageAnalysisSession.replaceSource(rawSource);
  const source = {
    normalizedSource: normalizedSourceFor(rawSource),
    sourceRevision: languageAnalysisSession.getSourceRevision()
  };
  const normalizedSourceOffset = normalizedOffsetFromRaw(
    rawSource,
    editor.document.offsetAt(editor.selection.active)
  );
  const semantic = currentCompiledSemanticSnapshotFor(languageAnalysisSession, source);
  return {
    rawSource,
    normalizedSourceOffset,
    source,
    semantic,
    session: languageAnalysisSession
  };
};

const quickPickItemsFor = (
  candidates: readonly DslGeometryReferenceRetargetCandidate[],
  displayLanguage: string
): readonly GeometryReferenceRetargetQuickPickItem[] => candidates.map((candidate) => {
  const paths = candidate.referencePaths.join(", ");
  const translate = geometryReferenceRetargetTranslatorFor(displayLanguage);
  return {
    entryType: "name",
    label: candidate.name,
    description: translate("geometryReferenceRetarget.geometryDescription", { type: candidate.interfaceType }),
    detail: translate(
      candidate.referencePaths.length === 1
        ? "geometryReferenceRetarget.referencePath"
        : "geometryReferenceRetarget.referencePaths",
      {
        paths
      }
    ),
    candidate
  };
});

const plannerFailureTranslationKeyFor: Record<string, string> = {
  "stale-source": "geometryReferenceRetarget.failure.stale-source",
  "unavailable-semantics": "geometryReferenceRetarget.failure.unavailable-semantics",
  "invalid-target": "geometryReferenceRetarget.failure.invalid-target",
  "incomplete-references": "geometryReferenceRetarget.failure.incomplete-references",
  "candidate-not-found": "geometryReferenceRetarget.failure.candidate-not-found",
  "incompatible-candidate": "geometryReferenceRetarget.failure.incompatible-candidate",
  "unreachable-candidate": "geometryReferenceRetarget.failure.unreachable-candidate",
  "proposed-source-verification-failed": "geometryReferenceRetarget.failure.proposed-source-verification-failed"
};

const plannerFailureMessage = (reason: string, displayLanguage: string): string =>
  geometryReferenceRetargetTranslatorFor(displayLanguage)(
    plannerFailureTranslationKeyFor[reason] ?? "geometryReferenceRetarget.failure.default"
  );

const vscodeDisplayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

const mappedEditFor = (
  document: vscode.TextDocument,
  rawSource: string,
  edit: DslGeometryReferenceRetargetEdit
): { range: vscode.Range; edit: DslGeometryReferenceRetargetEdit } | null => {
  const normalizedSource = normalizedSourceFor(rawSource);
  if (normalizedSource.slice(edit.from, edit.to) !== edit.expectedText) return null;
  const range = vscodeRangeForNormalized(document, rawSource, edit);
  const rawFrom = document.offsetAt(range.start);
  const rawTo = document.offsetAt(range.end);
  if (rawSource.slice(rawFrom, rawTo) !== edit.expectedText) return null;
  return { range, edit };
};

export const registerVscodeGeometryReferenceRetargetFeature = ({
  languageAnalysisSessionFor,
  chooseCanvasCandidate,
  displayLanguageFor = vscodeDisplayLanguage
}: {
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  chooseCanvasCandidate?: GeometryReferenceRetargetCanvasChoice;
  displayLanguageFor?: () => string;
}): vscode.Disposable => {
  const execute = async (): Promise<void> => {
    const editor = vscode.window.activeTextEditor;
    if (!isSupportedWritableSourceEditor(editor)) return;
    const displayLanguage = displayLanguageFor();

    const document = editor.document;
    const documentVersion = document.version;
    const unavailable = () => void vscode.window.showErrorMessage(
      `nuinuiCAD: ${plannerFailureMessage("unavailable-semantics", displayLanguage)}`
    );
    let captured: SourceState;
    try {
      captured = sourceStateForEditor(editor, languageAnalysisSessionFor(document));
    } catch {
      unavailable();
      return;
    }

    if (!captured.semantic) {
      unavailable();
      return;
    }
    const target = queryDslGeometryReferenceRetargetTarget(captured, captured.normalizedSourceOffset);
    if (!target) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.placeCaret")
      );
      return;
    }
    if (target.candidates.length === 0) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.noCandidate")
      );
      return;
    }

    const items = [...quickPickItemsFor(target.candidates, displayLanguage)];
    const proofs = chooseCanvasCandidate && captured.semantic.compiled
      ? geometryRetargetCanvasCandidateProofs(captured.semantic.compiled, target) : [];
    // Only the Canvas route needs a selection fence. A refusal or a
    // name-only catalogue keeps the existing caret-only path untouched.
    const canvasCaret = proofs.length ? {
      anchor: document.offsetAt(editor.selection.anchor),
      active: document.offsetAt(editor.selection.active)
    } : null;
    if (canvasCaret) items.push({
      entryType: "canvas",
      label: geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.chooseCanvas")
    });
    const selected = await nativeShowQuickPick(items, {
      placeHolder: geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.pickerPlaceholder"),
      matchOnDescription: true,
      matchOnDetail: true
    });
    if (!selected) return;
    let candidate = selected.entryType === "name" ? selected.candidate : undefined;
    if (selected.entryType === "canvas" && chooseCanvasCandidate && canvasCaret) {
      // Focus may leave the text editor for this Canvas, but not for another
      // Source editor. Latch actual changes even if focus later comes back.
      let interrupted = false;
      const isSourceCurrent = () => {
        const current = vscode.window.activeTextEditor;
        return !interrupted && (!current || current === editor) &&
          editor.document === document && document.version === documentVersion &&
          document.getText() === captured.rawSource &&
          document.offsetAt(editor.selection.anchor) === canvasCaret.anchor &&
          document.offsetAt(editor.selection.active) === canvasCaret.active;
      };
      const focus = vscode.window.onDidChangeActiveTextEditor(next => {
        if (next && next !== editor) interrupted = true;
      });
      const selection = vscode.window.onDidChangeTextEditorSelection(event => {
        if (event.textEditor === editor && !isSourceCurrent()) interrupted = true;
      });
      try {
        if (vscode.window.activeTextEditor !== editor || !isSourceCurrent()) return;
        const chosenIndex = await chooseCanvasCandidate({
          editor, documentVersion, normalizedSource: captured.source.normalizedSource, proofs, isSourceCurrent
        });
        if (chosenIndex === null || !isSourceCurrent() ||
            !proofs.some(proof => proof.candidateIndex === chosenIndex)) return;
        candidate = target.candidates[chosenIndex];
      } finally {
        focus.dispose();
        selection.dispose();
      }
    }
    if (!candidate) return;

    const currentEditor = vscode.window.activeTextEditor;
    if (
      !isSupportedWritableSourceEditor(currentEditor) ||
      currentEditor !== editor ||
      currentEditor.document !== document ||
      document.version !== documentVersion ||
      document.getText() !== captured.rawSource
    ) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.sourceChangedWhileChoosing")
      );
      return;
    }

    let current: SourceState;
    try {
      current = sourceStateForEditor(editor, captured.session);
    } catch {
      unavailable();
      return;
    }
    const result = planDslGeometryReferenceRetargetEditsResult(
      {
        source: current.source,
        semantic: current.semantic
      },
      captured.normalizedSourceOffset,
      candidate.identity
    );
    if (result.status === "rejected") {
      void vscode.window.showErrorMessage(`nuinuiCAD: ${plannerFailureMessage(result.rejection.reason, displayLanguage)}`);
      return;
    }

    const mappedEdits = result.plan.edits.map((edit) => mappedEditFor(document, current.rawSource, edit));
    if (mappedEdits.some((mapped) => mapped === null)) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.textMismatch")
      );
      return;
    }

    if (
      vscode.window.activeTextEditor !== editor ||
      !isSupportedWritableSourceEditor(editor) ||
      editor.document !== document ||
      document.version !== documentVersion ||
      document.getText() !== captured.rawSource
    ) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.sourceChangedBeforeApply")
      );
      return;
    }

    const applied = await editor.edit((builder) => {
      for (const mapped of mappedEdits) {
        if (mapped) builder.replace(mapped.range, mapped.edit.newText);
      }
    }, { undoStopBefore: true, undoStopAfter: true });
    if (!applied) {
      void vscode.window.showErrorMessage(
        geometryReferenceRetargetTranslatorFor(displayLanguage)("geometryReferenceRetarget.applyFailed")
      );
    }
  };

  return vscode.commands.registerCommand(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID, execute);
};

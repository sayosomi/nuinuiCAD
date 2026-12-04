import * as vscode from "vscode";
import {
  queryDslEvaluationResult,
  readDslEvaluationResult,
  type NuiEvaluableDocumentSnapshot,
  type NuiLanguageSession
} from "@nuinuicad/nui-language";
import { nativeCreateQuickPick } from "./nativeQuickInput";
import { createNuiRuntimeEvaluationService, type NuiRuntimeEvaluationServiceDependencies,
  type NuiRuntimeEvaluationSnapshot } from "./runtimeEvaluationService";
import { normalizedSourceFor } from "./sourceOffsetAdapter";

export const VSCODE_SHOW_EVALUATION_RESULT = "nuinuiCAD.showEvaluationResult";

type Authority = { host: object; rootGeneration: number; session: NuiLanguageSession };
type Options = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  authorityFor: (document: vscode.TextDocument) => Authority | null;
  rustProcessOwner: NuiRuntimeEvaluationServiceDependencies["rustProcessOwner"];
  language: () => string;
};

type Capture = Authority & {
  document: vscode.TextDocument;
  documentKey: string;
  documentVersion: number;
  raw: string;
  semantic: NuiEvaluableDocumentSnapshot;
};

const sameSemantic = (a: NuiEvaluableDocumentSnapshot, b: NuiEvaluableDocumentSnapshot | null) =>
  b !== null && a.compiled === b.compiled && a.sourceRevision === b.sourceRevision &&
  a.documentRevision === b.documentRevision && a.compiledDocumentRevision === b.compiledDocumentRevision &&
  a.sourceText === b.sourceText;

const sameCapture = (a: Capture, b: Capture) =>
  a.document === b.document && a.documentVersion === b.documentVersion && a.raw === b.raw &&
  a.host === b.host && a.rootGeneration === b.rootGeneration && a.session === b.session &&
  sameSemantic(a.semantic, b.semantic);

type Item = vscode.QuickPickItem & { copy?: string };

const messages = {
  en: {
    title: "Show Evaluation Result", busy: "Calculating…", close: "Close",
    unavailable: "The current Source document is not ready for evaluation.",
    unsupported: "Place the cursor on a supported const name or direct const reference.",
    noValue: "No current evaluated value is available."
  },
  ja: {
    title: "計算結果を表示", busy: "計算中…", close: "閉じる",
    unavailable: "現在のソースは計算できる状態ではありません。",
    unsupported: "対応するconst名か、constの直接参照にカーソルを置いてください。",
    noValue: "現在の計算結果を取得できませんでした。"
  }
} as const;

const snapshotMatches = (capture: Capture, result: NuiRuntimeEvaluationSnapshot) =>
  result.compiled === capture.semantic.compiled &&
  result.proof.documentKey === capture.documentKey &&
  result.proof.documentVersion === capture.documentVersion &&
  result.proof.normalizedSource === capture.semantic.sourceText &&
  result.proof.sourceRevision === capture.semantic.sourceRevision &&
  result.proof.documentRevision === capture.semantic.documentRevision &&
  result.proof.compiledDocumentRevision === capture.semantic.compiledDocumentRevision;

export const registerVscodeShowEvaluationResultFeature = ({
  activeSourceEditor, authorityFor, rustProcessOwner, language
}: Options): vscode.Disposable => {
  let disposed = false;
  let closeActive: (() => void) | undefined;
  let flight: { captured: Capture; result: Promise<NuiRuntimeEvaluationSnapshot | undefined> } | undefined;

  const capture = (document: vscode.TextDocument): Capture | null => {
    if (!vscode.workspace.textDocuments.includes(document)) return null;
    const authority = authorityFor(document);
    if (!authority) return null;
    const raw = document.getText();
    if (authority.session.getSource() !== raw) return null;
    const semantic = authority.session.runtimeEvaluationSnapshot();
    if (!semantic || semantic.sourceText !== normalizedSourceFor(raw) || semantic.compiled.moduleRuntimeContext) return null;
    return { ...authority, document, documentKey: document.uri.toString(), documentVersion: document.version, raw, semantic };
  };

  const proofIsCurrent = (proof: Capture): boolean => {
    if (disposed || proof.document.version !== proof.documentVersion ||
        !vscode.workspace.textDocuments.includes(proof.document) || proof.document.getText() !== proof.raw) return false;
    const current = authorityFor(proof.document);
    return current?.host === proof.host && current.session === proof.session &&
      current.rootGeneration === proof.rootGeneration && sameSemantic(proof.semantic, current.session.runtimeEvaluationSnapshot());
  };

  const start = (captured: Capture): NonNullable<typeof flight> => {
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner,
      isDocumentCurrent: (key, version) => key === captured.documentKey &&
        version === captured.documentVersion && proofIsCurrent(captured)
    });
    // One owner and one canonical evaluation. A dismissed picker does not
    // stop transport or invalidate equivalent requests waiting on this work.
    const result = Promise.resolve().then(() => service.evaluateCurrent({
      documentKey: captured.documentKey,
      documentVersion: captured.documentVersion,
      source: { sourceRevision: captured.semantic.sourceRevision, normalizedSource: captured.semantic.sourceText },
      session: captured.session
    })).catch(() => undefined).finally(() => {
      service.dispose();
      if (flight?.result === result) flight = undefined;
    });
    flight = { captured, result };
    return flight;
  };

  const command = vscode.commands.registerCommand(VSCODE_SHOW_EVALUATION_RESULT, async () => {
    closeActive?.();
    if (disposed) return;

    const editor = activeSourceEditor();
    if (!editor || editor.document.languageId !== "nui" || editor.document.uri.scheme !== "file" ||
        !editor.document.fileName.endsWith(".nui")) return;
    const { document } = editor;
    const { line, character } = editor.selection.active;
    const version = document.version;
    const text = language().startsWith("ja") ? messages.ja : messages.en;
    const picker = nativeCreateQuickPick<Item>();
    picker.title = text.title;
    picker.canSelectMany = false;
    const listeners: vscode.Disposable[] = [];
    let closed = false;
    const resultItem: { current?: Item } = {};
    let proof: Capture | null = null;

    const close = () => {
      if (closed) return;
      closed = true;
      if (closeActive === close) closeActive = undefined;
      for (const listener of listeners.splice(0)) listener.dispose();
      picker.hide();
      picker.dispose();
    };
    closeActive = close;
    const selectionIsCurrent = () => {
      const current = activeSourceEditor();
      return !closed && !disposed && closeActive === close && current === editor &&
        current.document === document && document.version === version &&
        current.selection.active.line === line && current.selection.active.character === character;
    };
    const cancelIfStale = () => {
      if (!selectionIsCurrent() || (proof && !proofIsCurrent(proof))) close();
    };
    const setItem = (item: Item) => {
      picker.busy = false;
      picker.placeholder = undefined;
      picker.items = [item];
      picker.activeItems = [item];
    };
    listeners.push(
      picker.onDidHide(close),
      picker.onDidAccept(() => {
        const selected = picker.selectedItems[0] ?? picker.activeItems[0];
        if (!selected) return;
        const copy = selectionIsCurrent() && proof && proofIsCurrent(proof) && selected === resultItem.current
          ? selected.copy : undefined;
        close();
        if (copy !== undefined) return Promise.resolve(vscode.env.clipboard.writeText(copy)).catch(() => undefined);
      }),
      vscode.workspace.onDidChangeTextDocument(({ document: changed }) => { if (changed === document) close(); }),
      vscode.workspace.onDidCloseTextDocument((closedDocument) => { if (closedDocument === document) close(); }),
      vscode.window.onDidChangeActiveTextEditor(cancelIfStale),
      vscode.window.onDidChangeTextEditorSelection(cancelIfStale)
    );
    picker.busy = true;
    picker.placeholder = text.busy;
    picker.show();

    proof = capture(document);
    if (!selectionIsCurrent()) return close();
    if (!proof) return setItem({ label: text.close, detail: text.unavailable });
    const target = queryDslEvaluationResult(proof.semantic.compiled, { line, character });
    if (!target) return setItem({ label: text.close, detail: text.unsupported });

    while (flight && !sameCapture(flight.captured, proof)) {
      await flight.result;
      if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    }
    if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    const evaluated = await (flight ?? start(proof)).result;
    if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    const value = evaluated && snapshotMatches(proof, evaluated) ? readDslEvaluationResult(target, evaluated.evaluation) : null;
    if (!value) return setItem({ label: text.close, detail: text.noValue });
    const copy = value.kind === "number" && Object.is(value.value, -0) ? "-0" : String(value.value);
    // JSON quoting makes strings, including empty strings and newlines,
    // visible without changing what is sent to the clipboard.
    resultItem.current = { label: value.kind === "string" ? JSON.stringify(value.value) : copy, description: target.expression, copy };
    setItem(resultItem.current);
  });
  return { dispose() {
    disposed = true;
    closeActive?.();
    command.dispose();
  } };
};

import * as vscode from "vscode";
import {
  type DslRenameEditPlan,
  type DslRenameEditPlanResult,
  type DslRenameRejection,
  type DslRenameTarget
} from "@nuinuicad/nui-language";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
import {
  normalizedOffsetFromRaw,
  normalizedSourceFor,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";
import { renameRejectionMessageFor, renameTranslatorFor, type PublicAliasDiscoveryRejection } from "./renameLocalization";

export const nuiRenameSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

const vscodeDisplayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

export const renameRejectionMessage = (
  rejection: DslRenameRejection | PublicAliasDiscoveryRejection,
  displayLanguage = vscodeDisplayLanguage()
): string => renameRejectionMessageFor(rejection, displayLanguage);

const vscodeRangeFor = (
  document: vscode.TextDocument,
  rawSource: string,
  range: { from: number; to: number }
): vscode.Range => vscodeRangeForNormalized(document, rawSource, range);

export type NuiRenameSessionFor = (document: vscode.TextDocument) => NuiLanguageSession;

type RenameCallSnapshot = {
  documentVersion: number;
  rawSource: string;
  source: SourceSnapshot;
  session: NuiLanguageSession;
  hasCurrentErrors: boolean;
};

const captureRenameCall = (
  document: vscode.TextDocument,
  sessionFor: NuiRenameSessionFor
): RenameCallSnapshot => {
  const documentVersion = document.version;
  const rawSource = document.getText();
  const session = sessionFor(document);
  if (session.getSource() !== rawSource) session.replaceSource(rawSource);

  const source: SourceSnapshot = {
    normalizedSource: normalizedSourceFor(rawSource),
    sourceRevision: session.getSourceRevision()
  };
  return {
    documentVersion,
    rawSource,
    source,
    session,
    hasCurrentErrors: session.diagnostics().some((diagnostic) => diagnostic.severity === "error")
  };
};

const isCurrentDocument = (document: vscode.TextDocument, snapshot: RenameCallSnapshot): boolean =>
  document.version === snapshot.documentVersion && document.getText() === snapshot.rawSource;

const exactPlanForSource = (
  plan: DslRenameEditPlan,
  source: SourceSnapshot
): boolean =>
  plan.sourceRevision === source.sourceRevision &&
  plan.edits.every((edit) =>
    Number.isInteger(edit.from) &&
    Number.isInteger(edit.to) &&
    edit.from >= 0 &&
    edit.to >= edit.from &&
    edit.to <= source.normalizedSource.length &&
    source.normalizedSource.slice(edit.from, edit.to) === edit.expectedText
  );

const currentTargetRangeFor = (
  document: vscode.TextDocument,
  snapshot: RenameCallSnapshot,
  target: DslRenameTarget
): vscode.Range => vscodeRangeFor(document, snapshot.rawSource, target.range);

export const createNuiRenameProvider = (
  sessionFor: NuiRenameSessionFor,
  displayLanguageFor: () => string = vscodeDisplayLanguage
): vscode.RenameProvider => {
  const latest = new WeakMap<vscode.TextDocument, object>();
  return {
    prepareRename: (document, position) => {
      if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return undefined;
      latest.delete(document);

      const prepareSingleDocument = () => {
        const snapshot = captureRenameCall(document, sessionFor);
        const translator = renameTranslatorFor(displayLanguageFor());
        if (snapshot.hasCurrentErrors) throw new Error(translator("rename.currentSourceInvalid"));

        let target: DslRenameTarget | null;
        try {
          target = snapshot.session.prepareRename(normalizedOffsetFromRaw(
            snapshot.rawSource,
            document.offsetAt(position)
          ));
        } catch {
          throw new Error(renameTranslatorFor(displayLanguageFor())("rename.prepareUnavailable"));
        }
        if (!target || !isCurrentDocument(document, snapshot)) {
          throw new Error(renameTranslatorFor(displayLanguageFor())("rename.prepareUnavailable"));
        }

        return {
          range: currentTargetRangeFor(document, snapshot, target),
          placeholder: target.oldName
        };
      };

      const multiDocument = activeVscodeMultiDocumentHost();
      return multiDocument
        ? multiDocument.prepareRename(document, position).then((handled) => {
            if (!handled.handled) return prepareSingleDocument();
            if (!handled.value) throw new Error(renameTranslatorFor(displayLanguageFor())("rename.prepareUnavailable"));
            return handled.value;
          })
        : prepareSingleDocument();
    },

    provideRenameEdits: (document, position, newName, token) => {
      if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return undefined;

      const request = {};
      latest.set(document, request);
      const version = document.version;
      const refusal = (rejection: DslRenameRejection | PublicAliasDiscoveryRejection, authority?: () => boolean | PromiseLike<boolean>): never => {
        const language = displayLanguageFor();
        const message = renameRejectionMessage(rejection, language);
        if (rejection.reason !== "same-scope-collision" || !rejection.conflictingGroup || !authority) throw new Error(message);
        const proof = rejection.conflictingGroup;

        const rawSource = document.getText();
        const editors = vscode.window.visibleTextEditors.filter(editor => editor.document === document);
        const active = vscode.window.activeTextEditor;
        const editor = active?.document === document ? active : editors.length === 1 ? editors[0] : undefined;
        const current = () => latest.get(document) === request && !token?.isCancellationRequested &&
          document.version === version && document.getText() === rawSource &&
          vscode.workspace.textDocuments.includes(document) && !!editor && vscode.window.visibleTextEditors.includes(editor);
        if (editor && current() &&
            normalizedSourceFor(rawSource).slice(proof.range.from, proof.range.to) === rejection.conflictingName) {
          const action = renameTranslatorFor(language)("rename.revealConflictingDeclaration");
          void (async () => {
            if (!await authority() || !current()) return;
            const chosen = await vscode.window.showErrorMessage(`nuinuiCAD: ${message}`, action);
            if (chosen !== action || !current() || !await authority() || !current()) return;
            const range = vscodeRangeFor(document, rawSource, proof.range);
            editor.selection = new vscode.Selection(range.start, range.end);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
          })().catch(() => { /* The native refusal is still authoritative. */ });
        }
        throw new Error(message);
      };

      const provideSingleDocument = (): vscode.WorkspaceEdit => {
        const snapshot = captureRenameCall(document, sessionFor);
        const translator = renameTranslatorFor(displayLanguageFor());
        if (snapshot.hasCurrentErrors) throw new Error(translator("rename.currentSourceInvalid"));

        let result: DslRenameEditPlanResult;
        try {
          result = snapshot.session.rename(
            normalizedOffsetFromRaw(snapshot.rawSource, document.offsetAt(position)),
            newName
          );
        } catch {
          throw new Error(renameTranslatorFor(displayLanguageFor())("rename.applyUnavailable"));
        }

        if (result.status === "rejected") {
          throw new Error(renameRejectionMessage(result.rejection, displayLanguageFor()));
        }

        const plan: DslRenameEditPlan = result.plan;
        try {
          if (!exactPlanForSource(plan, snapshot.source) || !isCurrentDocument(document, snapshot)) {
            throw new Error(renameTranslatorFor(displayLanguageFor())("rename.applyUnavailable"));
          }

          const workspaceEdit = new vscode.WorkspaceEdit();
          for (const edit of plan.edits) {
            workspaceEdit.replace(
              document.uri,
              vscodeRangeFor(document, snapshot.rawSource, edit),
              edit.newText
            );
          }
          return workspaceEdit;
        } catch {
          throw new Error(renameTranslatorFor(displayLanguageFor())("rename.applyUnavailable"));
        }
      };

      const multiDocument = activeVscodeMultiDocumentHost();
      return multiDocument
        ? multiDocument.provideRenameEdits(document, position, newName).then((handled) => {
            if (!handled.handled) return provideSingleDocument();
            if (handled.rejection) {
              return refusal(handled.rejection, handled.groupConflictIsCurrent);
            }
            if (!handled.value) throw new Error(renameTranslatorFor(displayLanguageFor())("rename.applyUnavailable"));
            return handled.value;
          })
        : provideSingleDocument();
    }
  };
};

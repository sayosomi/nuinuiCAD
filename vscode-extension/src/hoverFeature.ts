import * as vscode from "vscode";
import type { RustEvaluationProcessOwner } from "./rustEvaluationProcessOwner";
import type { NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import {
  createNuiHoverProvider,
  nuiHoverRevealSourceReferenceCommand,
  nuiHoverSelector,
  revealNuiHoverSourceReference,
  type NuiHoverRevealSourceReferenceArgs
} from "./hoverProvider";
import { createNuiRuntimeEvaluationService } from "./runtimeEvaluationService";

export type NuiHoverFeatureSessionFor = (
  document: vscode.TextDocument
) => NuiLanguageAnalysisSession;

export const registerNuiHoverFeature = ({
  rustProcessOwner,
  sessionFor,
  displayLanguageFor
}: {
  rustProcessOwner: Pick<RustEvaluationProcessOwner, "get">;
  sessionFor: NuiHoverFeatureSessionFor;
  displayLanguageFor?: () => string;
}): vscode.Disposable => {
  // Some focused Extension Host tests provide only the language APIs they
  // exercise. Production VS Code always supplies registerHoverProvider.
  const registerHoverProvider = (vscode.languages as typeof vscode.languages & {
    registerHoverProvider?: typeof vscode.languages.registerHoverProvider;
  }).registerHoverProvider;
  if (typeof registerHoverProvider !== "function") {
    return { dispose: () => {} };
  }

  const runtimeEvaluation = createNuiRuntimeEvaluationService({
    rustProcessOwner,
    isDocumentCurrent: (documentKey, documentVersion) =>
      vscode.workspace.textDocuments.some((document) =>
        document.uri.toString() === documentKey && document.version === documentVersion
      )
  });
  const hoverProvider = registerHoverProvider.call(
    vscode.languages,
    nuiHoverSelector,
    createNuiHoverProvider(sessionFor, runtimeEvaluation, displayLanguageFor)
  );

  const registerCommand = (vscode.commands as typeof vscode.commands & {
    registerCommand?: typeof vscode.commands.registerCommand;
  }).registerCommand;
  const navigationCommand = typeof registerCommand === "function"
    ? registerCommand.call(
        vscode.commands,
        nuiHoverRevealSourceReferenceCommand,
        (args: NuiHoverRevealSourceReferenceArgs) => revealNuiHoverSourceReference(args)
      )
    : { dispose: () => {} };

  const changeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.document.uri.scheme !== "file" || !event.document.fileName.endsWith(".nui")) return;
    runtimeEvaluation.invalidateDocument(event.document.uri.toString());
  });
  const closeListener = vscode.workspace.onDidCloseTextDocument((document) => {
    if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return;
    runtimeEvaluation.closeDocument(document.uri.toString());
  });

  return {
    dispose: () => {
      hoverProvider.dispose();
      navigationCommand.dispose();
      changeListener.dispose();
      closeListener.dispose();
      runtimeEvaluation.dispose();
    }
  };
};

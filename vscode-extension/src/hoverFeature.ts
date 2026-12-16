import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import {
  createPreparedNuiHoverProvider,
  nuiHoverRevealSourceReferenceCommand,
  nuiHoverReferenceCommandUri,
  nuiHoverSelector,
  revealNuiHoverSourceReference,
  type NuiHoverRevealSourceReferenceArgs,
  type NuiPreparedHoverEnvironment
} from "./hoverProvider";

export const registerNuiHoverFeature = (
  environment: NuiPreparedHoverEnvironment & { prepareSourceViews(): void }
): vscode.Disposable => {
  // Some focused Extension Host tests provide only the language APIs they
  // exercise. Production VS Code always supplies registerHoverProvider.
  const registerHoverProvider = (vscode.languages as typeof vscode.languages & {
    registerHoverProvider?: typeof vscode.languages.registerHoverProvider;
  }).registerHoverProvider;
  if (typeof registerHoverProvider !== "function") {
    return { dispose: () => {} };
  }

  environment.prepareSourceViews();
  const viewTokens = new WeakMap<object, { document: vscode.TextDocument; value: string }>();
  const referenceHrefFor: NonNullable<NuiPreparedHoverEnvironment["referenceHrefFor"]> = (document, view, reference) => {
    const range = view.declarationRange(reference.elementId);
    if (!range) return null;
    const expectedText = view.source.normalizedSource.slice(range.from, range.to);
    if (!expectedText) return null;
    let token = viewTokens.get(view);
    if (!token || token.document !== document) {
      token = { document, value: randomUUID() };
      viewTokens.set(view, token);
    }
    return nuiHoverReferenceCommandUri({
      documentUri: document.uri.toString(), documentVersion: document.version, ...range, expectedText,
      viewToken: token.value, elementId: reference.elementId
    });
  };
  const viewIsCurrent = (document: vscode.TextDocument, args: NuiHoverRevealSourceReferenceArgs) => {
    if (typeof args.viewToken !== "string" || typeof args.elementId !== "string") return false;
    const raw = document.getText();
    const local = environment.sourceViewFor(document, raw);
    if (!local) return false;
    const view = local.hasImports ? environment.graphViewFor?.(document, raw) ?? local : local;
    const token = viewTokens.get(view);
    if (!token || token.document !== document || token.value !== args.viewToken) return false;
    const range = view.declarationRange(args.elementId);
    return range?.from === args.from && range.to === args.to;
  };
  const hoverProvider = registerHoverProvider.call(
    vscode.languages,
    nuiHoverSelector,
    createPreparedNuiHoverProvider({ ...environment, referenceHrefFor })
  );

  const registerCommand = (vscode.commands as typeof vscode.commands & {
    registerCommand?: typeof vscode.commands.registerCommand;
  }).registerCommand;
  const navigationCommand = typeof registerCommand === "function"
    ? registerCommand.call(
        vscode.commands,
        nuiHoverRevealSourceReferenceCommand,
        (args: NuiHoverRevealSourceReferenceArgs) => revealNuiHoverSourceReference(args, viewIsCurrent)
      )
    : { dispose: () => {} };

  return {
    dispose: () => {
      hoverProvider.dispose();
      navigationCommand.dispose();
    }
  };
};

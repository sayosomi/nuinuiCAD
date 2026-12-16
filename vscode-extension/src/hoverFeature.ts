import * as vscode from "vscode";
import {
  createPreparedNuiHoverProvider,
  nuiHoverRevealSourceReferenceCommand,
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
  const hoverProvider = registerHoverProvider.call(
    vscode.languages,
    nuiHoverSelector,
    createPreparedNuiHoverProvider(environment)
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

  return {
    dispose: () => {
      hoverProvider.dispose();
      navigationCommand.dispose();
    }
  };
};

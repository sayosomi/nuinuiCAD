import * as vscode from "vscode";

/** A selection that leaves and returns to the same caret is not the same
 * interaction. Share the lifetime rule across asynchronous Source conversions. */
export const createSourceRefactorInteractionEpoch = (activeSourceEditor:()=>vscode.TextEditor|undefined,
  selectionChangesInteraction: (event: vscode.TextEditorSelectionChangeEvent) => boolean = () => true) => {
  let epoch=0;
  const active=vscode.window.onDidChangeActiveTextEditor(()=>{epoch++;});
  const selection=vscode.window.onDidChangeTextEditorSelection(event=>{
    if(event.textEditor===activeSourceEditor() && selectionChangesInteraction(event))epoch++;
  });
  return {
    capture:()=>epoch,
    isCurrent:(snapshot:number)=>snapshot===epoch,
    dispose:()=>{epoch++;active.dispose();selection.dispose();}
  };
};

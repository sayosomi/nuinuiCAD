import { lstat } from "node:fs/promises";
import type * as vscode from "vscode";
import { ensureOutputExportExtension } from "@nuinuicad/nui-language/document";
import { createTranslator,resolveLocale,type TranslationCatalog } from "./localization";

const catalog={
  changedTarget:{en:"The file extension changes the save destination to {path}. Replace this existing file?",ja:"拡張子を追加した保存先「{path}」は既に存在します。上書きしますか？"},
  replace:{en:"Replace",ja:"上書き"}
} satisfies TranslationCatalog;

/** The native save dialog approves exactly the path it returned. Appending a
 * missing extension may select an existing sibling instead; obtain explicit
 * consent before writing that different destination. */
export const resolveOutputExportSavePath=async(options:{
  selected:vscode.Uri;extension:"pdf"|"svg"|"sewing.json";displayLanguage:string;
  window:Pick<typeof vscode.window,"showWarningMessage">;
}):Promise<string|null>=>{
  const {selected,extension,window}=options,path=ensureOutputExportExtension(selected.fsPath,extension);
  if(path===selected.fsPath)return path;
  try{await lstat(path);}catch(error){
    if((error as NodeJS.ErrnoException).code==="ENOENT")return path;
    throw error;
  }
  const t=createTranslator(catalog,resolveLocale(options.displayLanguage));
  const replace=t("replace");
  return await window.showWarningMessage(t("changedTarget",{path}),{modal:true},replace)===replace?path:null;
};

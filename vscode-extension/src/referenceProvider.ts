import * as vscode from "vscode";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { activeVscodeMultiDocumentHost, type ReferenceSearchPartial } from "./multiDocumentHost";
import { resolveLocale } from "./localization";
import { nativeShowQuickPick } from "./nativeQuickInput";
import {
  normalizedOffsetFromRaw,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";

export const nuiReferenceSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

export type NuiReferenceSessionFor = (document: vscode.TextDocument) => NuiLanguageSession;

const showPartialReferenceNotice = (partial: ReferenceSearchPartial, displayLanguage: string): void => {
  const japanese = resolveLocale(displayLanguage) === "ja";
  const reason = (value: ReferenceSearchPartial["files"][number]["reason"]): string =>
    japanese
      ? { invalid: "解析エラー", unreadable: "読み取り不可", unavailable: "解析結果なし" }[value]
      : { invalid: "invalid source", unreadable: "unreadable", unavailable: "analysis unavailable" }[value];
  const descriptions = partial.files.map(file => `${file.file} (${reason(file.reason)})`);
  const scope = partial.workspaceEnumerationFailed
    ? japanese ? "ワークスペースの探索範囲が不明です。" : "Workspace enumeration was unavailable."
    : "";
  const details = descriptions.slice(0, 3).join(", ");
  const more = descriptions.length > 3
    ? japanese ? `ほか${descriptions.length - 3}件` : `and ${descriptions.length - 3} more` : "";
  const message = [
    japanese ? "nuinuiCAD: 参照検索の部分結果です。未解析の参照が残る可能性があり、0件でも未使用とは断定できません。"
      : "nuinuiCAD: Partial reference results. Unchecked references may remain; zero results does not prove the value is unused.",
    scope, details, more
  ].filter(Boolean).join(" ");
  if (descriptions.length <= 3) {
    void vscode.window.showWarningMessage(message);
    return;
  }
  const action = japanese ? "未解析ファイル一覧" : "Unchecked files";
  void Promise.resolve(vscode.window.showWarningMessage(message, action)).then(selected => {
    if (selected === action) void nativeShowQuickPick(descriptions, { placeHolder: action });
  });
};

export const createNuiReferenceProvider = (
  sessionFor: NuiReferenceSessionFor,
  displayLanguageFor: () => string = () => vscode.env?.language ?? "en"
): vscode.ReferenceProvider => ({
  provideReferences: (document, position, context, token) => {
    if (token?.isCancellationRequested) return [];
    if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return [];

    const provideSingleDocument = (): vscode.Location[] => {
      const rawSource = document.getText();
      const session = sessionFor(document);
      if (session.getSource() !== rawSource) session.replaceSource(rawSource);

      const result = session.references(normalizedOffsetFromRaw(rawSource, document.offsetAt(position)));
      if (!result) return [];

      const ranges = context.includeDeclaration
        ? [result.declarationRange, ...result.referenceRanges]
        : result.referenceRanges;
      return ranges.map((range) => new vscode.Location(
        document.uri,
        vscodeRangeForNormalized(document, rawSource, range)
      ));
    };

    const version = document.version;
    const source = document.getText();
    const multiDocument = activeVscodeMultiDocumentHost();
    return multiDocument
      ? multiDocument.provideReferences(document, position, context.includeDeclaration, token).then((handled) => {
          if (token?.isCancellationRequested || document.version !== version || document.getText() !== source) return [];
          if (handled.partial) showPartialReferenceNotice(handled.partial, displayLanguageFor());
          return handled.handled ? handled.value : provideSingleDocument();
        })
      : provideSingleDocument();
  }
});

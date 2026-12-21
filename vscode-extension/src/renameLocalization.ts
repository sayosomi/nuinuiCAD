import { diagnosticMessageFor } from "./diagnosticLocalization";
import type { DslDiagnostic, DslRenameRejection } from "@nuinuicad/nui-language";
import {
  createTranslator,
  resolveLocale,
  type TranslationCatalog
} from "./localization";

export type PublicAliasDiscoveryRejection = {
  reason: "public-alias-discovery";
  stage: "unavailable" | "invalid" | "changed";
  file?: string;
  diagnostic?: Pick<DslDiagnostic, "message" | "presentation"> & {
    suffixPresentation?: DslDiagnostic["presentation"];
  };
};

export const renameTranslationCatalog = {
  "rename.prepareUnavailable": {
    en: "Rename is not available at this position.",
    ja: "この位置では名前を変更できません。"
  },
  "rename.applyUnavailable": {
    en: "Rename could not be applied.",
    ja: "名前の変更を適用できませんでした。"
  },
  "rename.discoveryUnavailable": {
    en: "Rename stopped because possible references could not be verified in {file}.",
    ja: "{file} の参照を確認できなかったため、名前の変更を中止しました。"
  },
  "rename.discoveryInvalid": {
    en: "Rename stopped because Source and references could not be validated in {file}.",
    ja: "{file} の Source と参照の整合性を確認できなかったため、名前の変更を中止しました。"
  },
  "rename.discoveryChanged": {
    en: "Rename stopped because the Source could no longer be confirmed unchanged in {file}. Try again.",
    ja: "{file} の Source に変更がないことを確認できなかったため、名前の変更を中止しました。再試行してください。"
  },
  "rename.discoveryWorkspace": { en: "the workspace", ja: "ワークスペース" },
  "rename.currentSourceInvalid": {
    en: "Rename is unavailable because the current Source has errors. Fix them and try again.",
    ja: "現在の Source にエラーがあるため、名前を変更できません。エラーを修正してから再試行してください。"
  },
  "rename.invalidName": { en: "Enter a valid name.", ja: "有効な名前を入力してください。" },
  "rename.sameScope": {
    en: "Rename rejected: '{name}' already exists in this scope. Choose a different name.",
    ja: "名前を変更できませんでした。'{name}' はこのスコープですでに存在します。別の名前を指定してください。"
  },
  "rename.sameScopeAtLine": {
    en: "Rename rejected: '{name}' already exists in this scope on line {line}. Choose a different name.",
    ja: "名前を変更できませんでした。'{name}' はこのスコープの {line} 行目にすでに存在します。別の名前を指定してください。"
  },
  "rename.revealConflictingDeclaration": {
    en: "Go to Conflicting Declaration",
    ja: "衝突した宣言へ移動"
  },
  "rename.typedReferenceChange": {
    en: "Rename would change the reference resolved by '{name}'.",
    ja: "名前を変更すると '{name}' の参照先が変わります。"
  },
  "rename.elementReferenceChange": {
    en: "Rename would change a reference.",
    ja: "名前を変更すると参照先が変わります。"
  },
  "rename.elementReferenceChangeAtLine": {
    en: "Rename would change a reference on line {line}.",
    ja: "名前を変更すると {line} 行目の参照先が変わります。"
  },
  "rename.moduleReferenceChange": {
    en: "Rename would change Module reference resolution.",
    ja: "名前を変更すると Module の参照解決が変わります。"
  },
  "rename.recordReferenceChange": {
    en: "Rename would change record reference resolution.",
    ja: "名前を変更すると record の参照解決が変わります。"
  }
} satisfies TranslationCatalog;

export const renameTranslatorFor = (displayLanguage: string) =>
  createTranslator(renameTranslationCatalog, resolveLocale(displayLanguage));

export const renameRejectionMessageFor = (
  rejection: DslRenameRejection | PublicAliasDiscoveryRejection,
  displayLanguage: string
): string => {
  const translator = renameTranslatorFor(displayLanguage);
  switch (rejection.reason) {
    case "public-alias-discovery": {
      const file = rejection.file ?? translator("rename.discoveryWorkspace");
      const message = translator(rejection.stage === "changed" ? "rename.discoveryChanged" :
        rejection.stage === "invalid" ? "rename.discoveryInvalid" : "rename.discoveryUnavailable", { file });
      const detail = rejection.diagnostic && diagnosticMessageFor(rejection.diagnostic, displayLanguage);
      return detail ? `${message} ${detail}` : message;
    }
    case "invalid-name":
      return translator("rename.invalidName");
    case "same-scope-collision":
      return translator(
        rejection.conflictingLine === undefined ? "rename.sameScope" : "rename.sameScopeAtLine",
        rejection.conflictingLine === undefined
          ? { name: rejection.conflictingName }
          : { name: rejection.conflictingName, line: rejection.conflictingLine }
      );
    case "reference-resolution-change":
      if (rejection.family === "typed") {
        return translator("rename.typedReferenceChange", { name: rejection.referencedName });
      }
      if (rejection.family === "element") {
        return translator(
          rejection.line === undefined ? "rename.elementReferenceChange" : "rename.elementReferenceChangeAtLine",
          rejection.line === undefined ? undefined : { line: rejection.line }
        );
      }
      return translator(rejection.family === "module" ? "rename.moduleReferenceChange" : "rename.recordReferenceChange");
    case "unavailable":
      return translator("rename.applyUnavailable");
  }
};

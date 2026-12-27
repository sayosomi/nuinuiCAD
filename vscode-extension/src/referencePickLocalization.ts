import {
  createTranslator,
  resolveLocale,
  type TranslationCatalog
} from "./localization";

export const referencePickTranslationCatalog = {
  "referencePick.sourceChanged": {
    en: "nuinuiCAD: Source changed. Select a current caret or range and start Reference Pick again before confirming insertion.",
    ja: "nuinuiCAD: Sourceが変更されました。現在のキャレットまたは範囲を選び、Reference Pickを再実行して挿入先を確認してください。"
  },
  "referencePick.canvasUnavailable": {
    en: "nuinuiCAD: Canvas is unavailable. Open Canvas for this file, evaluate geometry, and start Reference Pick again.",
    ja: "nuinuiCAD: Canvasを利用できません。このファイルのCanvasを開いて図形を評価し、Reference Pickを再実行してください。"
  },
  "referencePick.noTarget": {
    en: "nuinuiCAD: There is no reference target that can be selected from Canvas at the current Source caret position. Use Copy reference in the ordinary Canvas to obtain a reference.",
    ja: "nuinuiCAD: 現在の Source のキャレット位置には、Canvas から選択できる参照先がありません。参照を取得するには通常のCanvasで「参照をコピー」を使用してください。"
  },
  "referencePick.candidateUnavailable": {
    en: "nuinuiCAD: Canvas references are unavailable. Complete or evaluate independent geometry, open Canvas, then start Pick again.",
    ja: "nuinuiCAD: Canvas参照を利用できません。独立した図形を完成・評価し、Canvasを開いてPickを再実行してください。"
  },
  "referencePick.unprovedTarget": {
    en: "nuinuiCAD: Safe reference confirmation for this Source field is not available in the current state. Source was not changed.",
    ja: "nuinuiCAD: 現在の入力欄では、安全な参照確定を確認できません。Sourceは変更していません。"
  },
  "referencePick.confirmCandidateInvalid": {
    en: "nuinuiCAD: The selected reference does not match the current Source field or candidate list. Start Pick again.",
    ja: "nuinuiCAD: 選んだ参照が現在の入力欄または候補一覧と一致しません。Pickをやり直してください。"
  },
  "referencePick.confirmGraphChanged": {
    en: "nuinuiCAD: Source dependencies changed or could not be verified during Pick. Start Pick again.",
    ja: "nuinuiCAD: Pick中に参照先のファイルや評価状態が変わったか、現在性を確認できませんでした。Pickをやり直してください。"
  },
  "referencePick.confirmRuntimeUnproved": {
    en: "nuinuiCAD: Could not verify that the selected reference can be written to the current Source field. Source was not changed.",
    ja: "nuinuiCAD: 選んだ参照を現在の入力欄に書き込めるか確認できませんでした。Sourceは変更していません。"
  },
  "referencePick.confirmWriteFailed": {
    en: "nuinuiCAD: The Source edit could not be applied as verified. Check the current Source.",
    ja: "nuinuiCAD: 確認した内容どおりにSourceを書き込めませんでした。現在のSourceを確認してください。"
  },
  "referencePick.targetPickerPlaceholder": {
    en: "Choose a Source target to pick from Canvas",
    ja: "Canvas から選択する Source の対象を選んでください"
  },
  "referencePick.emptyTarget": {
    en: "(empty value)",
    ja: "（空の値）"
  }
} satisfies TranslationCatalog;

export const referencePickTranslatorFor = (displayLanguage: string) =>
  createTranslator(referencePickTranslationCatalog, resolveLocale(displayLanguage));

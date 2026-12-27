import {
  createTranslator,
  resolveLocale,
  type TranslationCatalog,
  type TranslationParameters
} from "./localization";

export const canvasPresentationTranslationCatalog = {
  "canvas.definitionNoSelection": {
    en: "nuinuiCAD: Select an element to go to its definition.",
    ja: "nuinuiCAD: 定義に移動する図形を選択してください。"
  },
  "canvas.definitionMultipleSelection": {
    en: "nuinuiCAD: To go to the definition, select exactly one element.",
    ja: "nuinuiCAD: 定義に移動するには、図形を1つだけ選択してください。"
  },
  "canvas.nativeEditBusy": {
    en:"nuinuiCAD: The Canvas edit is still in progress. Try again when it finishes.",
    ja:"nuinuiCAD: Canvas の編集を反映中です。完了後にもう一度操作してください。"
  },
  "canvas.nativeEditShortcutSuperseded": {
    en: "nuinuiCAD: The Canvas edit state changed. Try the shortcut again.",
    ja: "nuinuiCAD: Canvas の編集状態が変わりました。もう一度ショートカットを実行してください。"
  },
  "canvas.dragSourcePlacement": {
    en: "nuinuiCAD: The drag was not applied. Keep the drawing active and retry.",
    ja: "nuinuiCAD: ドラッグを反映できませんでした。Canvas をアクティブにしてやり直してください。"
  },
  "canvas.dragSourceEdit": {
    en: "nuinuiCAD: The drag was not applied to Source. Check that the file is editable and try again.",
    ja: "nuinuiCAD: ドラッグを Source に反映できませんでした。ファイルを編集できることを確認してからやり直してください。"
  },
  "canvas.sourceAnchor": {
    en: "nuinuiCAD: Confirm the Source insertion position first. Move the Source caret explicitly and try again.",
    ja: "nuinuiCAD: 先に Source の挿入位置を確定してください。Source でキャレットを明示的に移動してから再試行してください。"
  },
  "canvas.staleSourceAnchor": {
    en: "nuinuiCAD: The Source insertion position is stale. Confirm the caret again in the current Source and retry.",
    ja: "nuinuiCAD: Source の挿入位置が古くなっています。現在の Source でキャレットを再確定してから再試行してください。"
  },
  "canvas.pointer": {
    en: "nuinuiCAD: Place the pointer on the Canvas before running this command.",
    ja: "nuinuiCAD: 実行する前に Canvas 上へポインターを置いてください。"
  },
  "canvas.refusalOverlap": {
    en: "nuinuiCAD: Confirm the overlapping selection candidate first.",
    ja: "nuinuiCAD: 先に重複選択の候補を確定してください。"
  },
  "canvas.draftCopyActivePick": {
    en: "nuinuiCAD: Close the active Pick before copying a Canvas reference.",
    ja: "nuinuiCAD: 参照ピック中はコピーできません。確定するかEscで閉じてください。"
  },
  "canvas.draftCopyUnavailable": {
    en: "nuinuiCAD: This reference is not proven in the unfinished preview. Select an independently evaluated drawable or complete the missing input, then retry.",
    ja: "nuinuiCAD: 未完成プレビューでは選んだ図形の参照を確認できません。独立して評価済みの図形を選ぶか、空欄を完成させてから再試行してください。"
  },
  "canvas.sourceDefinitionClosePick": {
    en: "Go to Definition is unavailable while Pick is active. Confirm the pick or press Esc to close it.",
    ja: "ピック中は定義に移動できません。ピックを確定するか、Escで閉じてください。"
  },
  "canvas.sourceDefinitionDirtyDependency": {
    en: "nuinuiCAD: Cannot go to Source because a dependency Module has unsaved changes. Save the changes and try again.",
    ja: "nuinuiCAD: 依存Moduleに未保存の変更があるため、Sourceへ移動できません。保存してから再試行してください。"
  },
  "canvas.sourceDefinitionMissingDependency": {
    en: "nuinuiCAD: Cannot go to Source because a dependency file is missing. Restore the missing file and try again.",
    ja: "nuinuiCAD: 依存ファイルが見つからないため、Sourceへ移動できません。ファイルを復元してから再試行してください。"
  },
  "canvas.referenceCopyNoSelection": {
    en: "nuinuiCAD: Select a geometry element to copy its reference.",
    ja: "nuinuiCAD: コピーする図形を選択してください。"
  },
  "canvas.refusalMultiCopy": {
    en: "nuinuiCAD: No references copied. The current selection could not be verified. Select the elements again and retry.",
    ja: "nuinuiCAD: 参照はコピーされませんでした。現在の選択を確認できません。図形を選び直して、もう一度お試しください。"
  },
  "canvas.multiCopyRejected": {
    en: "nuinuiCAD: No references copied. These selections cannot be copied:",
    ja: "nuinuiCAD: 参照はコピーされませんでした。以下の選択項目はコピーできません："
  },
  "canvas.multiCopyPrivate": { en: "private Module geometry", ja: "非公開のModule内図形" },
  "canvas.multiCopyUnsupported": { en: "unsupported geometry", ja: "非対応の図形" },
  "canvas.multiCopyUnproven": { en: "no verified body reference", ja: "本体参照を確認できません" },
  "canvas.refusalPrivateModule": {
    en: "nuinuiCAD: Cannot copy a reference to private Module geometry.",
    ja: "nuinuiCAD: 非公開のModule内図形は参照をコピーできません。"
  },
  "canvas.snapshotSelectionRequired": {
    en: "nuinuiCAD: Select only editable Canvas geometry, then run Save Snapshot to New File again.",
    ja: "nuinuiCAD: Canvas で編集できる図形だけを選び直してから、スナップショットの新規保存を再実行してください。"
  },
  "canvas.noActiveCanvas": {
    en: "nuinuiCAD: No active Canvas is available. Open Canvas and try again.",
    ja: "nuinuiCAD: アクティブな Canvas がありません。Canvas を開いてから再試行してください。"
  },
  "canvas.snapshotSaveLabel": {
    en: "Save Snapshot to New File", ja: "スナップショットを新規ファイルに保存"
  },
  "canvas.snapshotSaveStale": {
    en: "The Canvas selection, Source or dependencies changed. No snapshot was saved.",
    ja: "Canvasの選択・Source・依存関係が変わったため、スナップショットは保存していません。"
  },
  "canvas.snapshotDestinationUnavailable": {
    en: "Choose an unused local .nui path. Existing or open files cannot be overwritten.",
    ja: "未使用のローカル .nui ファイル名を選んでください。既存・編集中のファイルは上書きできません。"
  },
  "canvas.snapshotSaveFailed": {
    en: "Could not save the snapshot file.", ja: "スナップショットファイルを保存できませんでした。"
  },
  "canvas.snapshotSourceOpenFailed": {
    en: "The snapshot was saved, but its Source editor could not be opened.",
    ja: "スナップショットは保存しましたが、Sourceエディターを開けませんでした。"
  },
  "canvas.history.undoSource": {
    en: "Switched to the target Source editor. Use Undo again.",
    ja: "対象のSourceエディターに切り替えました。再度元に戻す操作を行ってください。"
  },
  "canvas.history.redoSource": {
    en: "Switched to the target Source editor. Use Redo again.",
    ja: "対象のSourceエディターに切り替えました。再度やり直す操作を行ってください。"
  },
  "canvas.history.readOnly": {
    en: "nuinuiCAD: The Source is read-only.",
    ja: "nuinuiCAD: Source は読み取り専用です。"
  },
  "canvas.history.noSourceTab": {
    en: "nuinuiCAD: No existing Source tab was found in another editor group.",
    ja: "nuinuiCAD: 別のエディターグループに既存の Source タブがありません。"
  },
  "canvas.history.unavailable": {
    en: "Could not confirm the switch to the target Source editor. Select the target Source manually.",
    ja: "対象のSourceエディターに切り替わったことを確認できませんでした。対象のSourceを手動で選択してください。"
  },
  "canvas.grid.configure.title": {
    en: "Configure Canvas Grid",
    ja: "Canvas グリッドを設定"
  },
  "canvas.grid.configure.placeholder": {
    en: "Select a Canvas grid setting to edit",
    ja: "編集するCanvasグリッド設定を選択"
  },
  "canvas.grid.configure.gridOn": { en: "Grid: On", ja: "グリッド: オン" },
  "canvas.grid.configure.gridOff": { en: "Grid: Off", ja: "グリッド: オフ" },
  "canvas.grid.configure.spacing": { en: "Spacing: {spacing} mm", ja: "間隔: {spacing} mm" },
  "canvas.grid.configure.majorEvery": { en: "Major interval: ×{majorEvery}", ja: "主線間隔: ×{majorEvery}" },
  "canvas.grid.configure.gridSnapOn": { en: "Grid Snap: On", ja: "グリッドスナップ: オン" },
  "canvas.grid.configure.gridSnapOff": { en: "Grid Snap: Off", ja: "グリッドスナップ: オフ" },
  "canvas.grid.configure.resetToDefaults": { en: "Reset to Defaults", ja: "初期値に戻す" },
  "canvas.grid.configure.spacingTitle": { en: "Canvas Grid Spacing", ja: "Canvasグリッド間隔" },
  "canvas.grid.configure.spacingPrompt": {
    en: "Enter a finite spacing value in millimetres greater than 0.",
    ja: "0より大きい有限のグリッド間隔をミリメートル単位で入力してください。"
  },
  "canvas.grid.configure.spacingInvalid": {
    en: "Enter a finite number greater than 0.",
    ja: "0より大きい有限の数値を入力してください。"
  },
  "canvas.grid.configure.majorEveryTitle": { en: "Canvas Grid Major Interval", ja: "Canvasグリッド主線間隔" },
  "canvas.grid.configure.majorEveryPrompt": {
    en: "Enter an integer of at least 1.",
    ja: "1以上の整数を入力してください。"
  },
  "canvas.grid.configure.majorEveryInvalid": {
    en: "Enter an integer of at least 1.",
    ja: "1以上の整数を入力してください。"
  },
  "canvas.sourceOrCanvasRequired": {
    en: "nuinuiCAD: Activate a .nui Source Editor or Canvas before running this command.",
    ja: "nuinuiCAD: 実行する前に .nui の Source Editor または Canvas をアクティブにしてください。"
  },
  "canvas.matchingOutputPreview": {
    en: "nuinuiCAD: Open Canvas from the matching active Output Preview session.",
    ja: "nuinuiCAD: 対応するアクティブな Output Preview セッションから Canvas を開いてください。"
  },
  "canvas.sourceOrOutputPreview": {
    en: "nuinuiCAD: Activate a .nui Text Editor or Output Preview before running this command.",
    ja: "nuinuiCAD: 実行する前に .nui Text Editor または Output Preview をアクティブにしてください。"
  },
  "canvas.fixedColorContrastWarning": {
    en: "Fixed style color {color} has low contrast against the current Canvas background.",
    ja: "固定Style色 {color} は現在のCanvas背景とのコントラストが低くなっています。"
  },
  "canvas.fixedTextContrastWarning": {
    en: "Fixed style color {color} has low contrast against the background behind the text {name}.",
    ja: "テキスト「{name}」の文字色 {color} は、文字の背後の色とのコントラストが低くなっています。"
  }
} satisfies TranslationCatalog;

export type CanvasPresentationKey = keyof typeof canvasPresentationTranslationCatalog;

export const canvasPresentationTextFor = (
  key: CanvasPresentationKey,
  displayLanguage: string,
  parameters?: TranslationParameters
): string => createTranslator(
  canvasPresentationTranslationCatalog,
  resolveLocale(displayLanguage)
)(key, parameters);

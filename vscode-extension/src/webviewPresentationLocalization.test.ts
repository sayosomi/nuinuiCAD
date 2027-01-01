import { describe, expect, it } from "vitest";
import {
  webviewPresentationFor,
  webviewPresentationTextFor as localizedSurfaceFeedbackTextFor,
  webviewPresentationTranslationCatalog
} from "./webviewPresentationLocalization";
import { webviewPresentationTextFor } from "../../src/vscode/webviewPresentation";

import { canvasPresentationTextFor } from "./canvasPresentationLocalization";

describe("Webview presentation localization", () => {
  it("localizes both Canvas toggle states without changing the command labels", () => {
    const en = webviewPresentationFor("en").strings;
    const ja = webviewPresentationFor("ja-JP").strings;
    expect([en["canvas.ribbon.state.on"], en["canvas.ribbon.state.off"]]).toEqual(["State: On", "State: Off"]);
    expect([ja["canvas.ribbon.state.on"], ja["canvas.ribbon.state.off"]]).toEqual(["状態: オン", "状態: オフ"]);
    expect(ja["canvas.ribbon.command.toggleCanvasPointNames.label"]).toBe("点名");
  });
  it("localizes the Host's missing-dependency definition refusal independently of dirty dependencies", () => {
    const key = "canvas.sourceDefinitionMissingDependency";
    expect(canvasPresentationTextFor(key, "en")).toBe(
      "nuinuiCAD: Cannot go to Source because a dependency file is missing. Restore the missing file and try again."
    );
    expect(canvasPresentationTextFor(key, "ja-JP")).toBe(
      "nuinuiCAD: 依存ファイルが見つからないため、Sourceへ移動できません。ファイルを復元してから再試行してください。"
    );
  });
  it("has complete Japanese and English text for every surface Source fallback category", () => {
    const keys = [
      "surfaceFeedback.fallbackReason.documentNotOpen",
      "surfaceFeedback.fallbackReason.olderDocumentVersion",
      "surfaceFeedback.fallbackReason.canvasNoElementId",
      "surfaceFeedback.fallbackReason.canvasVersionUnconfirmed",
      "surfaceFeedback.fallbackReason.canvasGraphIdentityMissing",
      "surfaceFeedback.fallbackReason.canvasGraphStale",
      "surfaceFeedback.fallbackReason.canvasSourceMapUnavailable",
      "surfaceFeedback.fallbackReason.canvasElementOwnerMissing",
      "surfaceFeedback.fallbackReason.canvasElementStatementStale",
      "surfaceFeedback.fallbackReason.canvasSourceIdentityStale",
      "surfaceFeedback.fallbackReason.canvasInvalidSourceRange",
      "surfaceFeedback.fallbackReason.outputVersionUnconfirmed",
      "surfaceFeedback.fallbackReason.outputNoCurrentSourceSpan",
      "surfaceFeedback.fallbackReason.outputMultipleSourceSpans",
      "surfaceFeedback.fallbackReason.outputInvalidCurrentSpan",
      "surfaceFeedback.fallbackReason.outputGraphStale",
      "surfaceFeedback.fallbackReason.outputSourceStale",
      "surfaceFeedback.fallbackReason.outputNoExactSource",
      "surfaceFeedback.fallbackReason.outputDocumentMismatch"
    ];
    const catalog = webviewPresentationTranslationCatalog as Record<string, { en?: string; ja?: string }>;
    for (const key of keys) {
      expect(catalog[key]?.en, `${key} English`).toBeTruthy();
      expect(catalog[key]?.ja, `${key} Japanese`).toBeTruthy();
      expect(catalog[key]?.ja).not.toBe(catalog[key]?.en);
    }
  });

  it("resolves Japanese presentation and keeps the payload clone-safe", () => {
    const presentation = webviewPresentationFor("ja-JP");

    expect(presentation.locale).toBe("ja");
    expect(presentation.strings["canvas.ariaLabel"]).toBe("CAD作図キャンバス");
    expect(presentation.strings["canvas.updateProgress"]).toBe("Canvasを更新中…");
    expect(presentation.strings["surfaceFeedback.canvas.label"]).toBe("Canvas");
    expect(presentation.strings["surfaceFeedback.outputPreview.label"]).toBe("出力プレビュー");
    expect(localizedSurfaceFeedbackTextFor("surfaceFeedback.documentTitle", "ja-JP", { surface: "Canvas", document: "a.nui" }))
      .toBe("Canvas の診断 — a.nui");
    expect(localizedSurfaceFeedbackTextFor("surfaceFeedback.fallbackReason", "ja", { reason: "current Source span unavailable" }))
      .toBe("Sourceへ移動できない理由: current Source span unavailable");
    expect(presentation.strings["canvas.updateUnavailable"]).toBe("現在のCanvas図形は利用できません。");
    expect(presentation.strings["canvas.updateStale"]).toContain("最後に有効だったフレーム");
    expect(presentation.strings["canvas.commandError.staleSourceAnchor"]).toBe("現在のSource位置が古くなっています。現在のSourceでキャレットを再確定してから再試行してください。");
    expect(presentation.strings["canvas.commandError.lockedBezierLength"]).toBe("角度を保持したままハンドルの長さを変更できませんでした。Sourceは変更していません。");
    expect(presentation.strings["canvas.commandError.pointer"]).toBe("Canvas上にポインターを置いてから実行してください。");
    expect(webviewPresentationTextFor(
      presentation,
      "canvas.staleFeedback.ready",
      "",
      { lastGraphRevision: 1, lastSourceRevision: 2, currentGraphRevision: 3, currentSourceRevision: 4 }
    )).toContain("古い図形");
    expect(presentation.strings["output.surface.unavailable"]).toContain("利用できません");
    expect(presentation.strings["canvas.referencePick.target.conversionBase"]).toBe("変換の基準点");
    expect(presentation.strings["canvas.referencePick.done"]).toBe("決定");
    expect(presentation.strings["canvas.referencePick.menu.otherCandidates"]).toBe("その他の候補／詳細");
    expect(presentation.strings["canvas.referencePick.option.individualOccurrence"]).toBe("この生成図形（個別）");
    expect(presentation.strings["canvas.referencePick.option.allOccurrences"]).toBe("すべての生成図形");
    expect(presentation.strings["canvas.referencePick.propertyHelp.sweepAngleDeg"]).toBe("円弧の中心角");
    expect(presentation.strings["canvas.referencePick.propertyHelp.startAngleDeg"]).toBe("始点からパス内部への角度");
    expect(presentation.strings["canvas.referencePick.propertyHelp.intermediatePoint.incomingHandleAngleDeg"]).toBe("中間点{index}の入側ハンドル角度");
    expect(presentation.strings["canvas.referencePick.propertyHelp.intermediatePoint.outgoingHandleLength"]).toBe("中間点{index}の出側ハンドル長");
    expect(presentation.strings["canvas.ribbon.viewport"]).toBe("表示範囲");
    expect(presentation.strings["canvas.ribbon.display"]).toBe("表示");
    expect(presentation.strings["canvas.ribbon.grid"]).toBe("グリッド");
    expect(presentation.strings["canvas.ribbon.points"]).toBe("点");
    expect(presentation.strings["canvas.ribbon.pointNames"]).toBe("点名");
    expect(presentation.strings["canvas.ribbon.geometryNames"]).toBe("図形名");
    expect(presentation.strings["canvas.display.directionArrows"]).toBe("方向");
    expect(presentation.strings["canvas.ribbon.command.toggleCanvasDirectionArrows.label"]).toBe("方向");
    expect(presentation.strings["canvas.coordinateConversion.apply"]).toBe("適用（Enter）");
    expect(presentation.strings["canvas.coordinatePointCreation.instruction"]).toBe("Canvasをクリックして座標点を作成");
    expect(presentation.strings["canvas.coordinatePointCreation.finish"]).toBe("作成を終了");
    expect(presentation.strings["canvas.coordinatePointCreation.finishHint"]).toBe("Enter で作成を終了");
    expect(presentation.strings["canvas.ribbon.command.toggleCanvasGridSnap.label"]).toBe("グリッドスナップ");
    expect(presentation.strings["canvas.ribbon.command.toggleCanvasGridSnap.description"])
      .toBe("Canvasのグリッドスナップを有効または無効にします。");
    expect(presentation.strings["canvas.ribbon.command.toggleCanvasGrid.label"]).toBe("グリッド");
    expect(presentation.strings["canvas.ribbon.command.toggleCanvasGrid.description"])
      .toBe("Canvasのグリッドを表示または非表示にします。");
    expect(presentation.strings["canvas.ribbon.command.configureCanvasGrid.label"]).toBe("グリッド設定");
    expect(presentation.strings["canvas.ribbon.command.configureCanvasGrid.description"])
      .toBe("Canvasグリッドの表示、間隔、主線間隔を設定します。");
    expect(presentation.strings["output.place.candidateMenu"]).toBe("重なっている配置ハンドル");
    expect(presentation.strings["output.place.dragReason.axes"]).toBe("ドラッグできません: at の {axes} は直接の有限数値リテラルである必要があります。");
    expect(presentation.strings["output.noValidPlan"]).toBe("現在のSourceから有効な出力プランを作成できません。");
    expect(presentation.strings["output.noOutputs"]).toBe("印刷またはSVGの出力がありません");
    expect(presentation.strings["output.emptySelection"]).toBe("出力対象がありません");
    expect(presentation.strings["output.print.physicalPaperOverflowWarning"])
      .toBe("図形が物理用紙からはみ出しています。用紙の外側にある部分はPDF出力から欠落する場合があります。");
    expect(presentation.strings["output.ribbon.reset"]).toBe("出力プレビューの移動とズームをリセット");
    expect(presentation.strings["output.viewportStatus.description"]).toBe("現在の出力プレビューのポインター位置です。");
    expect(presentation.diagnosticTemplates["diagnostic.undefined-binding"]).toBe("未定義の変数「{referencedName}」を参照しています。");
    expect(presentation.diagnosticTemplates["diagnostic.settings-layout-block-required"]).toBe("layout にはブロックが必要です。");
    expect(structuredClone(presentation)).toEqual(presentation);
    expect(Object.getPrototypeOf(presentation)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(presentation.strings)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(presentation.diagnosticTemplates)).toBe(Object.prototype);
  });

  it("uses English for English and unsupported display languages", () => {
    const english = webviewPresentationFor("en");
    const unsupported = webviewPresentationFor("fr-FR");
    const missing = webviewPresentationFor(undefined);

    expect(english.locale).toBe("en");
    expect(unsupported.locale).toBe("en");
    expect(missing.locale).toBe("en");
    expect(english.strings["canvas.ariaLabel"]).toBe("CAD drawing canvas");
    expect(english.strings["canvas.updateProgress"]).toBe("Updating Canvas…");
    expect(localizedSurfaceFeedbackTextFor("surfaceFeedback.status.updatingCount", "en", { count: 2 }))
      .toBe("2 updating");
    expect(english.strings["canvas.updateUnavailable"]).toBe("Current Canvas geometry is unavailable.");
    expect(english.strings["canvas.ribbon.viewport"]).toBe("Viewport");
    expect(english.strings["canvas.ribbon.display"]).toBe("Display");
    expect(english.strings["canvas.ribbon.grid"]).toBe("Grid");
    expect(english.strings["canvas.ribbon.points"]).toBe("Points");
    expect(english.strings["canvas.ribbon.pointNames"]).toBe("Point Names");
    expect(english.strings["canvas.ribbon.geometryNames"]).toBe("Geometry Names");
    expect(english.strings["canvas.display.directionArrows"]).toBe("Direction");
    expect(english.strings["canvas.ribbon.command.toggleCanvasDirectionArrows.label"]).toBe("Direction");
    expect(english.strings["canvas.commandError.staleSourceAnchor"]).toBe("The current Source position is stale. Reconfirm the caret in the current Source and try again.");
    expect(english.strings["canvas.commandError.lockedBezierLength"]).toBe("The handle length could not be changed while preserving its angle. Source was not changed.");
    expect(english.strings["canvas.commandError.pointer"]).toBe("Place the pointer on the Canvas before running this command.");
    expect(english.strings["canvas.referencePick.menu.otherCandidates"]).toBe("Other candidates / Details");
    expect(english.strings["canvas.coordinateConversion.apply"]).toBe("Apply (Enter)");
    expect(english.strings["canvas.coordinatePointCreation.instruction"]).toBe("Click the Canvas to create coordinate points");
    expect(english.strings["canvas.coordinatePointCreation.finish"]).toBe("Finish");
    expect(english.strings["canvas.coordinatePointCreation.finishHint"]).toBe("Press Enter to finish");
    expect(english.strings["canvas.ribbon.command.toggleCanvasGridSnap.label"]).toBe("Grid Snap");
    expect(english.strings["canvas.ribbon.command.toggleCanvasGridSnap.description"])
      .toBe("Enable or disable Canvas grid snapping.");
    expect(english.strings["canvas.ribbon.command.toggleCanvasGrid.label"]).toBe("Grid");
    expect(english.strings["canvas.ribbon.command.configureCanvasGrid.label"]).toBe("Grid Settings");
    expect(english.strings["canvas.referencePick.propertyHelp.sweepAngleDeg"]).toBe("");
    expect(english.strings["canvas.referencePick.propertyHelp.intermediatePoint.incomingHandleLength"]).toBe("");
    expect(english.strings["output.place.candidateMenu"]).toBe("Overlapping place handles");
    expect(english.strings["output.place.dragReason.axes"]).toBe("Cannot drag: {axes} in at must be direct finite numeric literals.");
    expect(english.strings["output.ribbon.reset"]).toBe("Reset Output Preview Pan and Zoom");
    expect(english.strings["output.emptySelection"]).toBe("There are no output targets.");
    expect(english.strings["output.print.physicalPaperOverflowWarning"])
      .toBe("Geometry extends beyond the physical paper. Portions outside the paper may be omitted from PDF output.");
    expect(webviewPresentationTextFor(
      english,
      "canvas.staleFeedback.ready",
      "",
      { lastGraphRevision: 1, lastSourceRevision: 2, currentGraphRevision: 3, currentSourceRevision: 4 }
    )).toContain("graph revision 3");
    expect(english.strings["output.surface.unavailable"]).toBe("Output Preview is unavailable: {error}");
    expect(english.strings["output.viewportStatus.description"]).toBe("Current Output Preview pointer position.");
    expect(english.diagnosticTemplates["diagnostic.settings-layout-block-required"]).toBe("The layout statement requires a block.");
    expect(unsupported.strings["canvas.ariaLabel"]).toBe(english.strings["canvas.ariaLabel"]);
    expect(Object.keys(english.strings)).toEqual(Object.keys(webviewPresentationTranslationCatalog));
  });
});

it("includes localized labels for source point handles and snap cues", () => {
  expect(webviewPresentationFor("en").strings["output.place.pointHandle"]).toBe("Move place from point");
  expect(webviewPresentationFor("ja").strings["output.place.pointHandle"]).toBe("この点を基準に配置を移動");
  expect(webviewPresentationFor("en").strings["output.place.snapTarget"]).toBe("Snap target");
  expect(webviewPresentationFor("ja").strings["output.place.snapTarget"]).toBe("スナップ先");
});


it.each(["en", "ja"] as const)("#2365 publishes only canonical Bézier endpoint labels and help (%s)", locale => {
  const presentation = webviewPresentationFor(locale);
  for (const key of ["startHandleAngleDeg", "endHandleAngleDeg"]) {
    expect(presentation.strings[`geometry.property.${key}`]).toBeUndefined();
    expect(presentation.strings[`canvas.referencePick.propertyHelp.${key}`]).toBeUndefined();
  }
  const expected = locale === "en"
    ? ["Angle from start into path", "Angle from end into path", "Start handle length", "End handle length"]
    : ["始点からパス内部への角度", "終点からパス内部への角度", "始点ハンドル長", "終点ハンドル長"];
  expect(["startAngleDeg", "endAngleDeg", "startHandleLength", "endHandleLength"]
    .map(key => presentation.strings[`geometry.property.${key}`])).toEqual(expected);
});

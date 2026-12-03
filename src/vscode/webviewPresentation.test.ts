import { describe, expect, it } from "vitest";
import {
  webviewDiagnosticTextFor,
  webviewPresentationTextFor
} from "./webviewPresentation";
import { webviewCanvasPresentationFor } from "./webviewCanvasPresentation";

describe("Webview presentation boundary", () => {
  const presentation = {
    locale: "ja" as const,
    strings: {
      "canvas.test.valueFor": "{name}の値",
      "output.print.physicalPaperOverflowWarning": "図形が物理用紙からはみ出しています。用紙の外側にある部分はPDF出力から欠落する場合があります。"
    },
    diagnosticTemplates: {
      "diagnostic.undefined-binding": "未定義の変数「{referencedName}」を参照しています。"
    }
  };

  it("interpolates only primitive parameters in resolved templates", () => {
    expect(webviewPresentationTextFor(
      presentation,
      "canvas.test.valueFor",
      "Value for {name}",
      { name: "Bust" }
    )).toBe("Bustの値");
    expect(webviewPresentationTextFor(
      presentation,
      "output.print.physicalPaperOverflowWarning",
      "fallback warning"
    )).toBe("図形が物理用紙からはみ出しています。用紙の外側にある部分はPDF出力から欠落する場合があります。");
    expect(webviewDiagnosticTextFor(presentation, {
      message: "raw fallback",
      presentation: { key: "diagnostic.undefined-binding", parameters: { referencedName: "missing" } }
    })).toBe("未定義の変数「missing」を参照しています。");
    expect(webviewDiagnosticTextFor(presentation, {
      message: "legacy fallback"
    })).toBe("legacy fallback");
    expect(webviewDiagnosticTextFor(presentation, {
      message: "unsupported fallback",
      presentation: { key: "diagnostic.not-supported", parameters: { name: "x" } }
    })).toBe("unsupported fallback");
  });

  it("projects localized Canvas labels without exposing locale state", () => {
    const canvas = webviewCanvasPresentationFor(presentation);
    expect(canvas.text("canvas.ariaLabel", "fallback")).toBe("fallback");
    expect(canvas.numericReferenceLabels?.length).toBe("長さ");
    expect(canvas.statusFields).toEqual({ zoom: "ZOOM", x: "X", y: "Y" });
    expect(canvas.axisLock?.horizontal).toBe("Horizontal");
  });
});

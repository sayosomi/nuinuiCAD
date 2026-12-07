import { describe, expect, it, vi } from "vitest";
import {
  COORDINATE_POINT_CONVERSION_SHOW_DETAILS_ACTION,
  formatCoordinatePointConversionDetails,
  presentCoordinatePointConversionResult,
  coordinatePointConversionTranslatorFor,
  type CoordinatePointConversionNotificationTarget,
  type CoordinatePointConversionOutputTarget
} from "./coordinatePointConversionPresentation";
import type { VscodeToExtensionMessage } from "../../src/vscode/protocol";

type Result = Extract<VscodeToExtensionMessage, { type: "coordinatePointConversionResult" }>;

const resultFor = (overrides: Partial<Result> = {}): Result => ({
  type: "coordinatePointConversionResult",
  requestId: 1,
  operationId: 2,
  documentUri: "file:///tmp/pattern.nui",
  documentVersion: 4,
  origin: "canvas",
  status: "applied",
  classification: "partial-success",
  successfulTargetIds: ["good"],
  successfulTargetCount: 1,
  skippedTargets: [{
    targetId: "bad",
    reason: { code: "target-not-eligible", message: "not a coordinate point" }
  }],
  skippedTargetCount: 1,
  mode: "xy",
  ...overrides
});

const targets = () => {
  const output: CoordinatePointConversionOutputTarget = {
    clear: vi.fn(),
    appendLine: vi.fn(),
    show: vi.fn()
  };
  const notifications: CoordinatePointConversionNotificationTarget = {
    showInformationMessage: vi.fn(async () => undefined),
    showWarningMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined)
  };
  return { output, notifications };
};

describe("coordinate point conversion presentation", () => {
  it("provides English and Japanese copy for native revalidation failures", () => {
    const english = coordinatePointConversionTranslatorFor("en");
    const japanese = coordinatePointConversionTranslatorFor("ja-JP");

    expect(english("coordinatePointConversion.revalidation.documentChanged")).toBe(
      "The current document, Source, or selection changed. Try the command again."
    );
    expect(japanese("coordinatePointConversion.revalidation.documentChanged")).toBe(
      "現在の文書、Source、または選択が変化しました。コマンドをもう一度実行してください。"
    );
  });

  it("preserves planner classification and writes structured details", async () => {
    const { output, notifications } = targets();
    await presentCoordinatePointConversionResult(resultFor(), output, notifications);

    expect(formatCoordinatePointConversionDetails(resultFor())).toContain("Classification: partial-success");
    expect(output.clear).toHaveBeenCalledOnce();
    expect(output.appendLine).toHaveBeenCalledWith(expect.stringContaining("target-not-eligible"));
    expect(notifications.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining("Converted 1 coordinate point(s) and skipped 1"),
      COORDINATE_POINT_CONVERSION_SHOW_DETAILS_ACTION
    );
  });

  it("opens details only when the established action is selected", async () => {
    const { output, notifications } = targets();
    vi.mocked(notifications.showErrorMessage).mockResolvedValue(COORDINATE_POINT_CONVERSION_SHOW_DETAILS_ACTION);
    await presentCoordinatePointConversionResult(resultFor({
      status: "rejected",
      classification: "all-skipped",
      successfulTargetIds: [],
      successfulTargetCount: 0
    }), output, notifications);

    expect(notifications.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining("Could not apply coordinate-point conversion"),
      COORDINATE_POINT_CONVERSION_SHOW_DETAILS_ACTION
    );
    expect(output.show).toHaveBeenCalledWith(true);
  });

  it("uses Japanese notification and action copy for the same result", async () => {
    const { output, notifications } = targets();
    vi.mocked(notifications.showWarningMessage).mockResolvedValue("詳細を表示");
    await presentCoordinatePointConversionResult(resultFor(), output, notifications, "ja-JP");

    expect(notifications.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining("座標点を 1 件変換し、1 件をスキップ"),
      "詳細を表示"
    );
    expect(output.show).toHaveBeenCalledWith(true);
    expect(output.appendLine).toHaveBeenCalledWith(expect.stringContaining("対象が変換対象外"));
  });
  it("keeps latest structured details when an older partial notice is dismissed later", async () => {
    const { output, notifications } = targets();
    let dismissPartial!: (value: string | undefined) => void;
    let respondToError!: (value: string | undefined) => void;
    vi.mocked(notifications.showWarningMessage).mockReturnValue(new Promise(resolve => { dismissPartial = resolve; }));
    vi.mocked(notifications.showErrorMessage).mockReturnValue(new Promise(resolve => { respondToError = resolve; }));
    const partial = presentCoordinatePointConversionResult(resultFor(), output, notifications);
    const failed = presentCoordinatePointConversionResult(resultFor({
      status: "rejected", classification: "all-skipped", mode: "angle-distance",
      successfulTargetIds: [], successfulTargetCount: 0
    }), output, notifications);
    try {
      expect(output.appendLine).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenLastCalledWith(expect.stringContaining("Mode: angle-distance"));
      expect(output.show).not.toHaveBeenCalled();
      respondToError(COORDINATE_POINT_CONVERSION_SHOW_DETAILS_ACTION);
      await failed;
      dismissPartial(undefined);
      await partial;
      expect(output.show).toHaveBeenCalledExactlyOnceWith(true);
      expect(output.clear).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenLastCalledWith(expect.stringContaining("Mode: angle-distance"));
    } finally {
      dismissPartial(undefined);
      respondToError(undefined);
      await Promise.allSettled([partial, failed]);
    }
  });

  it("writes canceled details without showing or revealing a notification", async () => {
    const { output, notifications } = targets();
    await presentCoordinatePointConversionResult(resultFor({
      status: "canceled", classification: "all-skipped",
      successfulTargetIds: [], successfulTargetCount: 0, skippedTargets: [], skippedTargetCount: 0
    }), output, notifications);

    expect(output.appendLine).toHaveBeenCalledOnce();
    expect(output.show).not.toHaveBeenCalled();
    expect(notifications.showInformationMessage).not.toHaveBeenCalled();
    expect(notifications.showWarningMessage).not.toHaveBeenCalled();
    expect(notifications.showErrorMessage).not.toHaveBeenCalled();
  });

});

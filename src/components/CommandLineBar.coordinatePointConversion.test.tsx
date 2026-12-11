import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { startCoordinatePointConversionSession } from "../commands/coordinatePointConversionSession";
import { webviewPresentationFor } from "../../vscode-extension/src/webviewPresentationLocalization";
import { webviewCanvasPresentationFor } from "../vscode/webviewCanvasPresentation";
import { CommandLineBar } from "./CommandLineBar";

const conversionSession = (multiple = false) => {
  const source = [
    "nui 1",
    "point Base = coordinate(x: 0, y: 0)",
    "point Target = coordinate(x: 10, y: 5)",
    ...(multiple ? [
      "point BaseAlt = coordinate(x: 2, y: 1)",
      "point Target2 = coordinate(x: 20, y: 5)"
    ] : [])
  ].join("\n");
  const compiled = compileFreshCanonicalText(source);
  if (compiled.status === "fatal") throw new Error("expected a valid document");
  const evaluation = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
    compiledDocument: compiled.doc,
    evaluationLimitIndex: undefined
  }));
  const targetNames = multiple ? ["Target", "Target2"] : ["Target"];
  const targetIds = targetNames.map(name => compiled.doc.document.elements.find(element => element.name === name)!.id);
  const started = startCoordinatePointConversionSession({
    requestId: 9,
    documentUri: "file:///tmp/pattern.nui",
    documentVersion: 3,
    mode: "xy",
    origin: "canvas",
    targetIds,
    snapshot: { document: compiled, evaluation }
  });
  if (started.status !== "started") throw new Error("expected a conversion session");
  return started.session;
};

describe("CommandLineBar coordinate point conversion", () => {
  it("keeps the conversion session on blur and applies a direct base on Enter", () => {
    const callbacks = {
      onQuery: vi.fn(),
      onSelectBase: vi.fn(),
      onStartPick: vi.fn(),
      onConfirm: vi.fn(),
      onCancel: vi.fn()
    };
    render(
      <CommandLineBar
        coordinatePointConversion={{
          session: { ...conversionSession(), query: "Base" },
          ...callbacks
        }}
      />
    );

    const input = screen.getByRole("textbox", { name: "Coordinate conversion base reference" });
    expect(input).toHaveAttribute("placeholder", "Base reference, e.g. Base");
    fireEvent.blur(input);
    fireEvent.submit(input.closest("form")!);

    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(callbacks.onSelectBase).toHaveBeenCalledTimes(1);
    expect(callbacks.onConfirm).toHaveBeenCalledTimes(1);
    expect(callbacks.onCancel).not.toHaveBeenCalled();
  });

  it("uses shared suggestions and Canvas pick/cancel actions", () => {
    const callbacks = {
      onQuery: vi.fn(),
      onSelectBase: vi.fn(),
      onStartPick: vi.fn(),
      onConfirm: vi.fn(),
      onCancel: vi.fn()
    };
    render(
      <CommandLineBar
        coordinatePointConversion={{
          session: { ...conversionSession(), query: "Ba" },
          ...callbacks
        }}
      />
    );

    expect(screen.getByRole("listbox", { name: "Coordinate conversion base suggestions" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Canvasで選択" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });

    expect(callbacks.onStartPick).toHaveBeenCalledTimes(1);
    expect(callbacks.onCancel).toHaveBeenCalledTimes(1);
  });

  it("#2212 keeps the conversion form, multiple-target status, errors and keyboard base selection", () => {
    const session = conversionSession(true);
    const callbacks = { onQuery: vi.fn(), onSelectBase: vi.fn(), onStartPick: vi.fn(), onConfirm: vi.fn(), onCancel: vi.fn() };
    render(<CommandLineBar coordinatePointConversion={{
      session: { ...session, query: "Ba", error: { code: "target-not-found", message: "The base changed." } },
      ...callbacks
    }} />);

    const form = screen.getByRole("form", { name: "Convert Point to XY Offset" });
    expect(form).toHaveClass("command-line-bar");
    expect(form).toHaveAttribute("data-coordinate-point-conversion-bar", "true");
    expect(screen.getByText("2 targets · choose one shared base point")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("alert")).toHaveTextContent("The base changed.");

    const main = screen.getByText("Base", { exact: true }).closest('[role="option"]')!;
    const alternate = screen.getByText("BaseAlt", { exact: true }).closest('[role="option"]')!;
    const input = screen.getByRole("textbox", { name: "Coordinate conversion base reference" });
    expect(main).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(alternate).toHaveAttribute("aria-selected", "true");
    fireEvent.submit(form);
    const alternateKey = session.baseCandidates.find(candidate => candidate.point.name === "BaseAlt")?.key;
    expect(alternateKey).toBeDefined();
    expect(callbacks.onSelectBase).toHaveBeenCalledExactlyOnceWith(alternateKey);
    expect(callbacks.onConfirm).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: "BaseAlt" } });
    expect(callbacks.onQuery).toHaveBeenCalledWith("BaseAlt");
  });

  it.each([
    ["ja", "点をXYオフセットに変換", "1件の対象 · 共通の基準点を1つ選択", "座標変換の基準参照", "基準参照（例: Base）", "Canvasで選択", "適用（Enter）", "キャンセル（Esc）"],
    ["en", "Convert Point to XY Offset", "1 target · choose one shared base point", "Coordinate conversion base reference", "Base reference, e.g. Base", "Pick on Canvas", "Apply (Enter)", "Cancel (Esc)"]
  ] as const)("uses the Extension Host presentation for coordinate-conversion chrome (%s)", (language, title, status, inputLabel, placeholder, pick, apply, cancel) => {
    render(
      <CommandLineBar
        presentation={webviewCanvasPresentationFor(webviewPresentationFor(language))}
        coordinatePointConversion={{
          session: { ...conversionSession(), query: "Ba" },
          onQuery: vi.fn(),
          onSelectBase: vi.fn(),
          onStartPick: vi.fn(),
          onConfirm: vi.fn(),
          onCancel: vi.fn()
        }}
      />
    );

    expect(screen.getByRole("form", { name: title })).toBeInTheDocument();
    expect(screen.getByText(status)).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: inputLabel });
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", placeholder);
    expect(screen.getByRole("button", { name: pick })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: apply })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: cancel })).toBeInTheDocument();
  });
});

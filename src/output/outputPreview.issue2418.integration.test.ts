import { createElement } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { OutputPreviewApp } from "../vscode/OutputPreviewApp";
import type { VscodeWebviewApi } from "../vscode/protocol";

vi.mock("./outputCore", async () => {
  const actual = await vi.importActual<typeof import("./outputCore")>("./outputCore");
  return {
    ...actual,
    evaluateOutputPlan: (input: Parameters<typeof actual.evaluateOutputPlan>[0]) =>
      actual.evaluateOutputPlan({...input, evaluate: evaluateElementsReference})
  };
});

afterEach(() => {
  cleanup();
  useCadDocumentStore.setState(initialCadDocumentState());
  vi.restoreAllMocks();
});

it("#2418 renders matching label and fill colors in Output Preview after a supplier edit", async () => {
  const viewport = { x: 0, y: 0, top: 0, left: 0, right: 600, bottom: 400, width: 600, height: 400, toJSON: () => ({}) } as DOMRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(viewport);
  const api: VscodeWebviewApi = {postMessage: vi.fn()};
  render(createElement(OutputPreviewApp, {api}));
  for (const [name, hex, documentVersion] of [["First", "#6f2f00", 1], ["Second", "#d0fbb2", 2]] as const) {
    const source = [
      "nui 1",
      'const First: string = "#6F2F00"',
      'const Second: string = "#D0FBB2"',
      "namespace Figure {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "  style Hair {", `    fill: ${name},`, "    width: 0px,", "  }",
      "  line Patch[Hair] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)",
      "  style Annotation {", '    color: Patch#style#fill ?? "#000000",', "  }",
      '  text Tag[Annotation] = label(text: sourceName(Patch#style#fill) ?? "", anchor: (0, -5), size: 3)',
      "}",
      "group FigurePrint = Figure::*", "layout Page {", "  place FigurePrint(origin: Figure::Origin, at: (20, 20))", "}",
      "print FigurePdf(layout: Page, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
    ].join("\n");
    act(() => {
      useCadDocumentStore.getState().commitText(source, "test");
      window.dispatchEvent(new MessageEvent("message", {data: {type: "replaceTextDocument", sourceText: source, documentVersion}}));
    });
    await waitFor(() => {
      const label = document.querySelector('text[data-output-preview-layer="geometry"]');
      const paint = document.querySelector(`path[data-output-preview-layer="geometry"][fill="${hex}"]`);
      expect(label?.textContent).toBe(name);
      expect(label?.getAttribute("fill")).toBe(hex);
      expect(paint).not.toBeNull();
    });
  }
});

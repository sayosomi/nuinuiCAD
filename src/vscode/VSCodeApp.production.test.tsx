import { act, render, waitFor } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import type { EvaluationResult } from "../types/geometry";
import { VSCodeApp } from "./VSCodeApp";

const canvasCapture = vi.hoisted(() => ({ evaluation: null as unknown }));

vi.mock("./VSCodeDrawingCanvas", () => ({
  VSCodeDrawingCanvas: (props: { evaluation?: unknown }) => {
    canvasCapture.evaluation = props.evaluation;
    return <div data-testid="production-canvas" />;
  }
}));

vi.mock("./VSCodeBenchmarkCaptureRunner", () => ({
  VSCodeBenchmarkCaptureRunner: () => null
}));

const source = [
  "nui 1",
  "style Guide {",
  "  visible: true,",
  "}",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 100, y: 0)",
  "point Derived [Guide] = between(",
  "  start: A,",
  "  end: B,",
  "  ratio: 0.25,",
  ")"
].join("\n");

const rustBinary = process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? resolve(
  process.cwd(),
  "rust-evaluator/target/debug/evaluation_stdio"
);

const productionApi = () => {
  const api = {
    postMessage: vi.fn((message: { type?: string; id?: number; input?: unknown }) => {
      if (message.type !== "rustEvaluationRequest" || message.id === undefined) return;
      const response = JSON.parse(execFileSync(rustBinary, [], {
        encoding: "utf8",
        input: `${JSON.stringify({ id: message.id, input: message.input })}\n`
      })) as { id: number; payload: unknown };
      queueMicrotask(() => {
        act(() => {
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: response.id, payload: response.payload }
          }));
        });
      });
    })
  };
  return api;
};

describe.skipIf(!existsSync(rustBinary))("VS Code production Snapshot path", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvasCapture.evaluation = null;
  });

  it("duplicates the selected Canvas geometry as an unnamed current-coordinate Snapshot with Undo and Redo", async () => {
    const api = productionApi();
    render(<VSCodeApp api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: "file:///tmp/snapshot-production.nui" }
      }));
      await Promise.resolve();
    });

    await waitFor(() => expect(useCadDocumentStore.getState().elements.some((element) => element.name === "Derived")).toBe(true));
    const initialState = useCadDocumentStore.getState();
    const originalSourceText = initialState.sourceText;
    const derived = initialState.elements.find((element) => element.name === "Derived")!;
    const originalIds = new Set(initialState.doc.document.elements.map(({ id }) => id));
    const initialHistoryLength = initialState.past.length;
    act(() => {
      useCadUiStore.getState().setCanvasSelectionEligibility(
        initialState.elements,
        new Set(initialState.elements.map(({ id }) => id))
      );
      useCadUiStore.getState().setSelectedElementId(derived.id);
    });

    await waitFor(() => {
      const evaluation = canvasCapture.evaluation as EvaluationResult | null;
      expect(evaluation?.computedGeometry.get(derived.id)).toMatchObject({ kind: "point", x: 25, y: 0 });
    });
    const initialRustRequestCount = api.postMessage.mock.calls
      .filter(([message]) => message?.type === "rustEvaluationRequest").length;

    for (const [hostDocumentUri, sourcePosition] of [
      ["file:///tmp/snapshot-production.nui", null],
      ["file:///tmp/snapshot-production.nui", { documentVersion: 0, line: 4, character: 12 }],
      ["file:///tmp/other.nui", { documentVersion: 1, line: 4, character: 12 }]
    ] as const) {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri, sourcePosition }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasCommit")).toBe(false);
    }

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-production.nui",
          sourcePosition: { documentVersion: 1, line: 4, character: 12 } }
      }));
    });

    await waitFor(() => expect(useCadDocumentStore.getState().sourceText).not.toBe(source));
    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource).toContain("point A = coordinate(x: 0, y: 0)\ngroup {");
    expect(committedSource.indexOf("group {")).toBeLessThan(committedSource.indexOf("point B ="));
    expect(committedSource.replace(/group \{\n[^}]*\}\n/, "")).toBe(originalSourceText);
    expect(committedSource).toContain("\ngroup {\n  point = coordinate(x: 25, y: 0)\n}\n");
    expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength + 1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
    const committedElements = useCadDocumentStore.getState().doc.document.elements;
    const added = committedElements.filter(({ id }) => !originalIds.has(id));
    expect(added).toHaveLength(2);
    const root = added.find(({ type }) => type === "group");
    const child = added.find(({ id }) => id !== root?.id);
    expect(root).toMatchObject({ name: "" });
    expect(child).toMatchObject({ name: "", parentGroupId: root!.id });
    expect(root?.modifierNames ?? []).toEqual([]);
    expect(child?.modifierNames ?? []).toEqual([]);
    for (const key of ["styleId", "layerId", "style", "layer"]) {
      expect(root).not.toHaveProperty(key);
      expect(child).not.toHaveProperty(key);
    }
    for (const id of originalIds) expect(committedElements.some((element) => element.id === id)).toBe(true);

    const commits = api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasCommit");
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({
      type: "canvasCommit",
      expectedDocumentVersion: 1,
      mutationKind: "model-patch",
      sourceText: committedSource
    });

    await waitFor(() => {
      expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "rustEvaluationRequest").length)
        .toBeGreaterThan(initialRustRequestCount);
      const evaluation = canvasCapture.evaluation as EvaluationResult | null;
      expect(evaluation?.computedGeometry.get(child!.id)).toMatchObject({ kind: "point", x: 25, y: 0 });
    });

    act(() => useCadDocumentStore.getState().undo());
    expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
    expect(useCadDocumentStore.getState().doc.document.elements.some(({ id }) => id === root!.id)).toBe(false);
    act(() => useCadDocumentStore.getState().redo());
    expect(useCadDocumentStore.getState().sourceText).toBe(committedSource);
    const redoneElements = useCadDocumentStore.getState().doc.document.elements;
    const redoneAdded = redoneElements.filter(({ id }) => !originalIds.has(id));
    expect(redoneAdded).toHaveLength(2);
    const redoneRoot = redoneAdded.find(({ type }) => type === "group");
    expect(redoneRoot).toMatchObject({ name: "" });
    expect(redoneAdded.some(({ id }) => id !== redoneRoot?.id &&
      redoneElements.find((element) => element.id === id)?.parentGroupId === redoneRoot?.id)).toBe(true);
  }, 30_000);
});

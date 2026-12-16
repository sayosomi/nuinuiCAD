import { act, render, waitFor } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { canvasSelectionSnapshot, previewCanvasSelection } from "../commands/selectionCommands";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import type { VscodeToExtensionMessage } from "./protocol";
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
  ")",
  "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
  "  point Mark = coordinate(x: i * 6, y: 5)",
  "}"
].join("\n");

const rustBinary = process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? resolve(
  process.cwd(),
  "rust-evaluator/target/debug/evaluation_stdio"
);

const productionApi = () => {
  const api = {
    postMessage: vi.fn((message: VscodeToExtensionMessage) => {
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

  it.each(["valid root", "mid-declaration"] as const)(
    "#1716 duplicates real Rust geometry at the exact Source caret with Undo and Redo (%s)", async variant => {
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

    const latestSelection = () => {
      const messages = api.postMessage.mock.calls.map(([message]) => message);
      const snapshot = messages.filter(message => message.type === "canvasObservationPublication").at(-1)?.snapshot;
      const ready = messages.find(message => message.type === "webviewReady");
      const incarnationId = ready && "incarnationId" in ready ? ready.incarnationId : undefined;
      if (!snapshot?.nativeSelection || !incarnationId) throw new Error("Expected a current Canvas observation");
      return {
        ...snapshot.nativeSelection, incarnationId, compiledDocumentRevision: snapshot.compiledDocumentRevision,
        evaluationRequestRevision: snapshot.evaluationRequestRevision
      };
    };
    const heldOrdinary = latestSelection();
    expect(heldOrdinary).toMatchObject({ count: 1, containsGenerated: false });
    const evaluation = canvasCapture.evaluation as EvaluationResult;
    const generated = indexGeneratedCanvasSelection({ elements: initialState.elements, evaluation, frame: {} });
    const mark = [...generated.values()].find(proof => proof.ordinal === 1)!;
    expect(evaluation.computedGeometry.get(mark.generatedElementId)).toMatchObject({ kind: "point", x: 6, y: 5 });
    act(() => {
      useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(generated);
      expect(previewCanvasSelection(canvasSelectionSnapshot(), mark.generatedElementId, "add", initialState.elements)).toBe(true);
    });
    const heldMixed = latestSelection();
    expect(heldMixed).toMatchObject({ count: 2, containsGenerated: true });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
    act(() => {
      expect(previewCanvasSelection(canvasSelectionSnapshot(), derived.id, "replace", initialState.elements)).toBe(true);
    });
    const selection = latestSelection();
    expect(selection).toMatchObject({ count: 1, containsGenerated: false });
    expect(selection.generation).not.toBe(heldOrdinary.generation);
    expect(selection.generation).not.toBe(heldMixed.generation);
    for (const snapshotSelection of [
      undefined, heldMixed, heldOrdinary,
      { ...selection, incarnationId: "retired-incarnation" },
      { ...selection, evaluationRequestRevision: selection.evaluationRequestRevision - 1 }
    ]) {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-production.nui",
            sourcePosition: { documentVersion: 1, line: 4, character: 12 }, snapshotSelection
          }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      expect(useCadDocumentStore.getState().sourceRevision).toBe(initialState.sourceRevision);
      expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasCommit")).toBe(false);
    }
    const snapshotSelection = selection;

    for (const [hostDocumentUri, sourcePosition] of [
      ["file:///tmp/snapshot-production.nui", null],
      ["file:///tmp/snapshot-production.nui", { documentVersion: 0, line: 4, character: 12 }],
      ["file:///tmp/other.nui", { documentVersion: 1, line: 4, character: 12 }]
    ] as const) {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri, sourcePosition, snapshotSelection }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasCommit")).toBe(false);
    }

    const splitting = variant === "mid-declaration";
    const caret = splitting ? { line: 4, character: 12 } : { line: 5, character: 0 };
    const offset = splitting ? originalSourceText.indexOf("point A =") + 12 : originalSourceText.indexOf("point B =");
    const insertedText = (splitting ? "\n" : "") + "group {\n  point = coordinate(x: 25, y: 0)\n}\n";
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-production.nui",
          sourcePosition: { documentVersion: 1, ...caret }, snapshotSelection }
      }));
    });

    await waitFor(() => expect(useCadDocumentStore.getState().sourceText).not.toBe(source));
    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource).toBe(originalSourceText.slice(0, offset) + insertedText + originalSourceText.slice(offset));
    expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength + 1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
    const commits = api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasCommit");
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({
      type: "canvasCommit",
      expectedDocumentVersion: 1,
      mutationKind: "text-insertion",
      textInsertion: { originalSourceText, offset, insertedText },
      sourceText: committedSource
    });
    if (splitting) {
      expect(useCadDocumentStore.getState().currentCompiled.diagnostics.some(item => item.severity === "error")).toBe(true);
      act(() => useCadDocumentStore.getState().undo());
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      act(() => useCadDocumentStore.getState().redo());
      expect(useCadDocumentStore.getState().sourceText).toBe(committedSource);
      return;
    }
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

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
  "  color: #123456,",
  "}",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 100, y: 0)",
  "point Derived [Guide] = between(",
  "  start: A,",
  "  end: B,",
  "  ratio: 0.25,",
  ")",
  "for i in range(min: 0, max: 1, step: 1) {",
  "  point Mark = coordinate(x: i * 6, y: 5)",
  "}"
].join("\n");

const rustBinary = process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? resolve(
  process.env.CARGO_TARGET_DIR ?? resolve(process.cwd(),"rust-evaluator/target"),
  "debug/evaluation_stdio"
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
    "#3221 produces standalone Rust geometry without changing the old Source (%s)", async variant => {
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
            snapshotSaveRequestId: 1, snapshotSelection
          }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      expect(useCadDocumentStore.getState().sourceRevision).toBe(initialState.sourceRevision);
      expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasCommit" || message.type === "canvasSnapshotSavePlan")).toBe(false);
      expect(api.postMessage.mock.calls.map(([message])=>message).filter(message=>message.type==="canvasSnapshotSaveRejected").at(-1))
        .toMatchObject({requestId:1,incarnationId:selection.incarnationId});
    }
    const snapshotSelection = selection;

    for (const [hostDocumentUri, snapshotSaveRequestId] of [
      ["file:///tmp/snapshot-production.nui", undefined],
      ["file:///tmp/snapshot-production.nui", 1.5],
      ["file:///tmp/other.nui", 1]
    ] as const) {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri, snapshotSaveRequestId, snapshotSelection }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
      expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasCommit" || message.type === "canvasSnapshotSavePlan")).toBe(false);
    }

    const requestId=variant==="mid-declaration"?3:4;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-production.nui",
          snapshotSaveRequestId: requestId, snapshotSelection }
      }));
    });
    await waitFor(()=>expect(api.postMessage.mock.calls.map(([message])=>message)
      .filter(message=>message.type==="canvasSnapshotSavePlan")).toEqual([
        expect.objectContaining({requestId,documentVersion:1,sourceText:"nui 1\n\npoint Derived = coordinate(x: 25, y: 0)\n"})
      ]));
    expect(useCadDocumentStore.getState().sourceText).toBe(originalSourceText);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(initialState.sourceRevision);
    expect(useCadDocumentStore.getState().past).toHaveLength(initialHistoryLength);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([derived.id]);
    expect(api.postMessage.mock.calls.some(([message])=>message.type==="canvasCommit")).toBe(false);
  }, 30_000);
});

import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { forwardRef, useImperativeHandle } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { projectVscodeMultiDocumentCanvasRuntime } from "./multiDocumentRuntimeTransport";
import { vscodeMultiDocumentGraphSnapshot } from "./multiDocumentGraphTransport";
import { projectReferencePickGraphSnapshot } from "./referencePickGraphSnapshot";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import type { DrawingCanvasHandle } from "../components/DrawingCanvas";
import type { CanvasHostAdapter } from "../components/canvasHostAdapter";
import type { RefObject } from "react";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { referencePickSourceForReference, referencePickTargetProofFor } from "./referencePickProtocol";
import { planVscodeReferencePickSourceEdit } from "./referencePickSourceEdit";
import { worldToScreen } from "../geometry/viewport";
import type { EvaluateDocumentInput } from "../geometry/rustEvaluationInput";
import type { ExtensionToVscodeMessage, VscodeToExtensionMessage } from "./protocol";
import { VSCodeApp } from "./VSCodeApp";
import { setVscodeWebviewApi } from "./vscodeWebviewApiContext";
import * as canvasRevisionPresentation from "../components/canvasRevisionPresentation";
import * as candidateProjection from "./referencePickCandidateProjection";

// Exercise the candidate compiler mode through the genuine Store and App.
const authoredFixture = vi.hoisted(() => ({ enabled: false }));
vi.mock(import("@nuinuicad/nui-language/document"), async load => {
  const original = await load();
  return { ...original, compileFreshCanonicalText: (source, authored) =>
    original.compileFreshCanonicalText(source, authoredFixture.enabled ? true : authored) };
});

// Keep the production App, Store, Canvas, Pick hook and overlay. Replace only
// the shared drawing surface/layout; pointer events still hit the real overlay.
vi.mock("../components/DrawingCanvas", () => ({
  DrawingCanvas: forwardRef<DrawingCanvasHandle, {
    hostAdapter: CanvasHostAdapter;
    canvasFocusRef: RefObject<HTMLDivElement | null>;
  }>(({ hostAdapter, canvasFocusRef }, ref) => {
    useImperativeHandle(ref, () => ({
      clearPendingCanvasPointerIntent: () => undefined,
      clearEditorFocusReservation: () => undefined,
      finalizeCanvasInteraction: () => undefined
    }));
    return <div ref={canvasFocusRef} tabIndex={0} data-testid="pick-viewport">
      {hostAdapter.renderCanvasModeChrome?.()}
      {hostAdapter.renderHostDrawingOverlay?.({ width: 400, height: 300 })}
      {hostAdapter.renderHostOverlay?.({ width: 400, height: 300 })}
    </div>;
  })
}));

const base = [
  "nui 1",
  "line A = segment(start: (0, 0), end: (20, 0))",
  "line B = segment(start: (10, -10), end: (10, 10))",
  "line C = segment(start: (40, 0), end: (60, 0))"
].join("\n");
const inserted = (header: string) => base.replace("line C", `${header}\nline C`);
const generatedSource = "nui 1\nfor i in range(min: 0, max: 1, step: 1) {\n  line Mark = segment(start: (i * 20, 0), end: (i * 20 + 10, 0))\n  move Mark(from: (0, 0), to: (5, 0))\n  reverse ()\n}";
const generatedPresentationSource = [
  "nui 1",
  "for i in range(min: 0, max: 2, step: 1) {",
  "  line Mark = segment(start: (i * 80 + 10, i * 60 + 12), end: (i * 80 + 22, i * 60 + 12))",
  "  move Mark(from: (0, 0), to: (35, 24))",
  "  reverse ()",
  "}",
].join("\n");
const binary = process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? resolve(process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target", "debug/evaluation_stdio");
const send = async (data: ExtensionToVscodeMessage) => act(async () => {
  window.dispatchEvent(new MessageEvent("message", { data }));
  await Promise.resolve();
});
const changeSource = (sourceText: string, mode: string, documentVersion = 2) => send(mode === "warm"
  ? { type: "commitText", sourceText, documentVersion, reason: "edit" }
  : { type: "replaceTextDocument", sourceText, documentVersion });
const apiFor = (holdCandidate = false, holdEmpty = false, candidateReply?: "transport-error" | "decode-error" | "different",
  holdRequest?: (message: Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }>) => boolean) => {
  const held: (() => void)[] = [];
  const api = {
    held,
    flush: () => held.splice(0).forEach(respond => respond()),
    postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      const response = JSON.parse(execFileSync(binary, [], {
        encoding: "utf8", timeout: 10_000,
        input: `${JSON.stringify({ id: message.id, input: message.input })}\n`
      }));
      const count = (message.input as EvaluateDocumentInput).elements.length;
      const candidate = count === 3 && candidateReply;
      const data = candidate === "transport-error"
        ? { type: "rustEvaluationError", id: response.id, error: "candidate transport failed" }
        : { type: "rustEvaluationResponse", id: response.id, payload: candidate === "decode-error"
          ? { ...response.payload, computedScalarBindings: [{ bindingId: "bad", evaluation: { status: "invalid" } }] }
          : candidate === "different" ? { ...response.payload, computedGeometry: [] } : response.payload };
      const respond = () => window.dispatchEvent(new MessageEvent("message", { data }));
      if (holdRequest?.(message) || (holdCandidate && count === 3) || (holdEmpty && count === 0)) {
        holdCandidate = false;
        holdEmpty = false;
        held.push(respond);
      } else queueMicrotask(respond);
    })
  };
  setVscodeWebviewApi(api);
  return api;
};
const requestFor = (sourceText: string, documentVersion = 2, operation = "reverse") => {
  const compiled = compileFreshCanonicalText(sourceText).currentCompiled;
  const source = compiled.spans.sourceMap;
  const normalizedSourceOffset = sourceText.indexOf(`${operation} `) + operation.length + 1;
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source.source, sourceRevision: source.sourceRevision },
    position: normalizedSourceOffset,
    semantic: { sourceText, sourceRevision: source.sourceRevision, compiled }
  });
  expect(target).not.toBeNull();
  const targetProof = referencePickTargetProofFor(sourceText, target!);
  expect(targetProof).not.toBeNull();
  return {
    type: "referencePickStartRequest" as const, requestId: 1538,
    documentUri: "file:///issue1538.nui", documentVersion,
    normalizedSourceOffset, targetProof: targetProof!
  };
};
const results = (api: ReturnType<typeof apiFor>) => api.postMessage.mock.calls
  .map(([message]) => message).filter(message => message.type === "referencePickResult");
const settle = async (api: ReturnType<typeof apiFor>) => waitFor(() => {
  expect(api.postMessage.mock.calls.some(([m]) => m.type === "rustEvaluationRequest")).toBe(true);
  expect(document.querySelector("[data-testid='pick-viewport']")).not.toBeNull();
});
const pickAt = (x: number, y: number, explicitOption?: string) => {
  const point = worldToScreen({ x, y }, { width: 400, height: 300 }, useCadUiStore.getState().canvasViewport);
  fireEvent.pointerDown(document.querySelector("[data-testid='pick-viewport']")!, {
    button: 0, clientX: point.x, clientY: point.y
  });
  if (explicitOption && screen.queryByRole("listbox")) {
    const option = screen.getAllByRole("option").find(item => item.querySelector("strong")?.textContent === explicitOption);
    expect(option).toBeDefined();
    fireEvent.click(option!);
  }
};

describe("#1538 production Source → Canvas incomplete target Pick", () => {
  afterEach(() => { authoredFixture.enabled = false; vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  beforeAll(() => {
    if (!process.env.NUINUICAD_RUST_EVALUATION_BINARY) execFileSync("cargo", [
      "build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"
    ], { timeout: 120_000, stdio: "inherit" });
  }, 125_000);

  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadUiStore.setState({ canvasViewport: { panX: 0, panY: 0, zoom: 4 } });
  });

  it("#2561 paints only the current independent draft and authoritatively picks a marked operand", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const api = apiFor();
    const draft = "nui 1\nline A = segment(start: (0, 0), end: (20, 0))\n" +
      "point Cross = intersection(line1: <?>, line2: <?>)\n" +
      "point Hidden = offset(from: Cross, dx: 2, dy: 2)\n" +
      "line B = segment(start: (10, -10), end: (10, 10))";
    const presentation = vi.spyOn(canvasRevisionPresentation, "useRevisionCoherentCanvasPresentation");
    render(<VSCodeApp api={api} />);
    await changeSource(draft, "cold", 1);
    await waitFor(() => expect(presentation.mock.results.some(result =>
      result.type === "return" && result.value.compiledDocument?.spans.sourceMap.source === draft &&
      result.value.renderEvaluation.computedGeometry.size === 2)).toBe(true));
    const compiled = compileFreshCanonicalText(draft).currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const from = draft.indexOf("<?>");
    const target = queryDslReferencePickTarget({ source: { normalizedSource: draft, sourceRevision },
      position: from + 3, semantic: { compiled, sourceRevision } })!;
    const targetProof = referencePickTargetProofFor(draft, target)!;
    await send({ type: "referencePickStartRequest", requestId: 2561, documentUri: "file:///2561.nui",
      documentVersion: 1, normalizedSourceOffset: from, targetProof });
    await waitFor(() => expect(results(api).at(-1)?.status).toBe("started"));
    const viewport = screen.getByTestId("pick-viewport");
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    pickAt(5, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [expect.objectContaining({ base: "A" })],
      targetProof: { range: { from, to: from + 3 } } });
    expect(useCadDocumentStore.getState().sourceText).toBe(draft);
  });

  it("#2561 S2 shows fresh saved-Module draft geometry and accepts the proved Graph Pick request", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const api = apiFor();
    const uri = "file:///root-2561-s2.nui";
    const rootId = documentIdFromHost(uri);
    const draft = 'nui 1\nimport "./part.nui" as lib\n' +
      "point A = coordinate(x: 5, y: 0)\npoint B = coordinate(x: 12, y: 0)\n" +
      "instance Draft = lib::Part(a: <?>, b: <?>)\n" +
      "point Hidden = offset(from: Draft.Mark, dx: 2, dy: 2)";
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: draft, sourceRevision: 1 },
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost("file:///part.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("2561-fp"),
        normalizedSource: "nui 1\nexport module Part(a: point, b: point) {\n" +
          "point Mark = between(start: a, end: b, ratio: .5)\nexport { Mark }\n}"
      } }) }
    });
    const artifact = graph.nodes.get(rootId)!.artifact;
    const compiled = compileDslDocument(draft, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: 1, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
    const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 2 });
    expect(runtime).toMatchObject({ partialEvaluation: true, evaluationOnly: true, unassignedReferenceDraft: true });
    if (!runtime) throw new Error("Missing actual draft transport");
    const presentation = vi.spyOn(canvasRevisionPresentation, "useRevisionCoherentCanvasPresentation");
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", documentVersion: 1, hostDocumentUri: uri, sourceText: draft });
    await send({ type: "multiDocumentGraphPublication", status: "current", documentVersion: 1,
      hostDocumentUri: uri, graph: vscodeMultiDocumentGraphSnapshot(graph, 2), canvasRuntime: runtime });
    await waitFor(() => expect(presentation.mock.results.some(result => result.type === "return" &&
      result.value.graphRootDocumentId === uri && result.value.renderEvaluation.computedGeometry.size === 2 &&
      result.value.elements.map(element => element.name).join(",") === "A,B")).toBe(true));
    const from = draft.indexOf("<?>");
    const source = { normalizedSource: draft, sourceRevision: 1 };
    const target = queryDslReferencePickTarget({ source, position: from, semantic: { compiled, sourceRevision: 1 } })!;
    const request = { type: "referencePickStartRequest" as const, requestId: 2561, documentUri: uri, documentVersion: 1,
      normalizedSourceOffset: from, targetProof: referencePickTargetProofFor(draft, target)! };
    const response = JSON.parse(execFileSync(binary, [], { encoding: "utf8", timeout: 10_000,
      input: `${JSON.stringify({ id: 1, input: runtime.preparedRustEvaluation.input })}\n` }));
    const graphSnapshot = projectReferencePickGraphSnapshot({ request, evaluation: evaluationPayloadToResult(response.payload),
      semantic: { sourceDocumentUri: uri, rootDocumentId: uri, documentVersion: 1, graphRevision: 2,
        sourceRevision: 1, sourceText: draft, compiled } });
    if (!graphSnapshot) throw new Error("Missing actual graph Pick projection");
    await send({ ...request, graphSnapshot });
    await waitFor(() => expect(results(api).at(-1)?.status).toBe("started"));
    const viewport = screen.getByTestId("pick-viewport");
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    pickAt(5, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "A" }] });
    expect(useCadDocumentStore.getState().sourceText).toBe(draft);
  });

  it("#2545 draws fresh prefix geometry instead of a warm frame and picks into the exact hole", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const api = apiFor();
    const viewportRect = { left: 0, top: 0, width: 400, height: 300 } as DOMRect;
    const prefix = `${base}\npoint Anchor = coordinate(x: 5, y: 0)\n`;
    const draft = prefix + "point Out = tangentOffset(line: , base: Anchor, distance: 3)";
    render(<VSCodeApp api={api} />);
    await changeSource(prefix.replace("(20, 0)", "(21, 0)"), "cold", 1);
    await settle(api);
    await changeSource(draft, "warm", 2);
    const compiled = compileFreshCanonicalText(draft).currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const offset = draft.indexOf("line: ,") + "line: ".length;
    const target = queryDslReferencePickTarget({ source: { normalizedSource: draft, sourceRevision },
      position: offset, semantic: { compiled, sourceRevision } })!;
    const targetProof = referencePickTargetProofFor(draft, target)!;
    const project = vi.spyOn(candidateProjection, "projectIncompleteReferencePickCandidate");
    await send({ type: "referencePickStartRequest", requestId: 2545, documentUri: "file:///2545.nui", documentVersion: 2,
      normalizedSourceOffset: offset, targetProof });
    await waitFor(() => expect(results(api).at(-1)?.status).toBe("started"));
    expect(project).toHaveBeenCalledTimes(1);
    const viewport = screen.getByTestId("pick-viewport");
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(viewportRect);
    pickAt(5, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [expect.objectContaining({ base: "A" })],
      targetProof: { range: { from: offset, to: offset } } });
    expect(useCadDocumentStore.getState().sourceText).toBe(draft);
  });

  it.each(["completed", "inserted"].flatMap(transition =>
    ["none", "empty", "generated"].flatMap(prior =>
      ["pending", "ready"].map(delivery => ({ transition, delivery, prior })))
  ))("warm generated $transition → incomplete with $delivery Rust delivery, prior=$prior", async ({ transition, delivery, prior }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const observations: {
      source: string | undefined;
      state: Parameters<typeof canvasRevisionPresentation.useRevisionCoherentCanvasPresentation>[0]["evaluationState"];
      presentation: ReturnType<typeof canvasRevisionPresentation.useRevisionCoherentCanvasPresentation>;
    }[] = [];
    const usePresentation = canvasRevisionPresentation.useRevisionCoherentCanvasPresentation;
    vi.spyOn(canvasRevisionPresentation, "useRevisionCoherentCanvasPresentation").mockImplementation(input => {
      const presentation = usePresentation(input);
      observations.push({ source: input.current.compiledDocument?.spans.sourceMap.source, state: input.evaluationState, presentation });
      return presentation;
    });
    const projection = vi.spyOn(candidateProjection, "projectIncompleteReferencePickCandidate");
    let hold = prior === "none";
    const api = apiFor(false, false, undefined, () => hold);
    render(<VSCodeApp api={api} />);
    const valid = transition === "completed"
      ? generatedSource.replace("reverse ()", "reverse Mark[1]()")
      : generatedSource.replace("  reverse ()\n", "");
    if (prior === "none") await send({ type: "replaceTextDocument", sourceText: base, documentVersion: 0 });
    if (prior === "generated") await send({ type: "replaceTextDocument", sourceText: `${valid}\n// accepted baseline`, documentVersion: 0 });
    if (prior === "empty") await send({ type: "replaceTextDocument", sourceText: "nui 1", documentVersion: 0 });
    if (prior !== "none") {
      await waitFor(() => expect(observations.at(-1)!.state?.status).toBe("ready"));
      expect(observations.at(-1)!.presentation.renderEvaluation.computedGeometry.size).toBe(prior === "generated" ? 2 : 0);
      hold = true;
    }
    await send(prior === "generated"
      ? { type: "commitText", sourceText: valid, documentVersion: 1, reason: "edit" }
      : { type: "replaceTextDocument", sourceText: valid, documentVersion: 1 });
    await waitFor(() => expect(api.held.length).toBeGreaterThan(0));
    // Drain only the explicit fixture Source request. The same single-flight
    // production transport then sends (and holds) the generated baseline request.
    if (prior === "none") await act(async () => { api.flush(); });
    await waitFor(() => expect(api.held).toHaveLength(1));
    const baselineRequest = api.postMessage.mock.calls.map(([message]) => message)
      .filter(message => message.type === "rustEvaluationRequest").at(-1)!;
    expect((baselineRequest.input as EvaluateDocumentInput).elements).not.toHaveLength(0);
    const pending = observations.at(-1)!;
    expect(pending.source).toBe(valid);
    expect(pending.state).toMatchObject({ source: "rust", status: "evaluating", isStale: prior !== "none" });
    expect(pending.state!.evaluation.computedGeometry.size).toBe(prior === "generated" ? 2 : 0);
    // First incorrect boundary on Base: the actual mounted Canvas publishes
    // and retains this unevaluated placeholder as a coherent stable snapshot.
    if (delivery === "pending") expect.soft(pending.presentation.hasCoherentSnapshot).toBe(prior !== "none");
    hold = false;
    if (delivery === "ready") {
      await act(async () => { api.flush(); });
      await waitFor(() => expect(observations.at(-1)!.state?.status).toBe("ready"));
      expect(observations.at(-1)!.presentation.renderEvaluation.computedGeometry.size).toBe(2);
    }
    await changeSource(generatedSource, "warm", 2);
    expect(useCadDocumentStore.getState().sourceUpdate.kind).toBe("editor");
    const pinned = observations.at(-1)!.presentation;
    expect(pinned.isPinned).toBe(true);
    if (delivery === "pending") expect.soft(pinned.hasCoherentSnapshot).toBe(prior !== "none");
    const request = requestFor(generatedSource);
    await send(request);
    if (delivery === "pending") {
      if (prior !== "generated") expect.soft(results(api)).toEqual([]);
      await act(async () => { api.flush(); });
    }
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    expect.soft(started.candidateReferences).toContainEqual({ base: "Mark", occurrenceIndex: 1 });
    expect.soft(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
    expect.soft(projection).toHaveBeenCalledTimes(delivery === "pending" && prior !== "generated" ? 1 : 0);

    const viewport = screen.getByTestId("pick-viewport");
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    fireEvent.click(screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ }));
    // Independently known world bounds are (5,0)–(35,0). Assert the shared
    // command's exact viewport and both occurrences' screen-space endpoints.
    const fitted = useCadUiStore.getState().canvasViewport;
    expect(fitted).toEqual({ zoom: 11.2, panX: -224, panY: 0 });
    const lines = [...document.querySelectorAll("[data-reference-pick-visuals] line")];
    for (const line of lines) {
      for (const attr of ["x1", "x2"]) {
        expect(Number(line.getAttribute(attr))).toBeGreaterThanOrEqual(32);
        expect(Number(line.getAttribute(attr))).toBeLessThanOrEqual(368);
      }
      expect(Number(line.getAttribute("y1"))).toBe(150);
      expect(Number(line.getAttribute("y2"))).toBe(150);
    }
    pickAt(8, 0);
    expect(screen.getByRole("listbox")).toBeInTheDocument(); // First occurrence is hittable too.
    fireEvent.keyDown(window, { key: "Escape" });
    pickAt(28, 0);
    const option = screen.getAllByRole("option").find(item => item.querySelector("strong")?.textContent === "Mark[1]")!;
    expect(option).toBeDefined();
    if (transition === "completed") fireEvent.click(option);
    else {
      fireEvent.keyDown(window, { key: "ArrowUp" });
      fireEvent.keyDown(window, { key: "Enter" });
    }
    fireEvent.keyDown(window, { key: "Enter" });
    const confirmed = results(api).at(-1)!;
    expect(confirmed).toMatchObject({ status: "confirmed", references: [{ base: "Mark", occurrenceIndex: 1 }] });
    if (confirmed.status !== "confirmed" || confirmed.resultKind !== "geometry") throw new Error("Pick did not confirm");
    const state = useCadDocumentStore.getState();
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: generatedSource, sourceRevision: state.currentSourceRevision },
      compiled: state.currentCompiled, normalizedSourceOffset: request.normalizedSourceOffset,
      targetProof: request.targetProof, references: confirmed.references, allowedCandidateReferences: started.candidateReferences
    })!;
    const complete = generatedSource.slice(0, plan.range.from) + plan.replacement + generatedSource.slice(plan.range.to);
    expect(complete).toBe(generatedSource.replace("reverse ()", "reverse Mark[1]()"));
    expect(state.sourceText).toBe(generatedSource);
    await changeSource(complete, "warm", 3);
    await send({ type: "commitText", sourceText: generatedSource, documentVersion: 4, reason: "undo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(generatedSource);
    await send({ type: "commitText", sourceText: complete, documentVersion: 5, reason: "redo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(complete);
    expect(results(api)).toHaveLength(2);
  });

  it.each(["cold", "warm"])("#1538 A: %s partial target retains A when only B is selected", async mode => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    if (mode === "warm") {
      await send({ type: "replaceTextDocument", sourceText: base, documentVersion: 1 });
      await settle(api);
    }
    const sourceText = inserted("move [A, ](from: (0, 0), to: (1, 0)) // keep");
    await changeSource(sourceText, mode);
    const request = requestFor(sourceText, 2, "move");
    await send(request);
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    expect(screen.getByText("A")).toBeInTheDocument();
    pickAt(10, -5, "B");
    fireEvent.keyDown(window, { key: "Enter" });
    const confirmed = results(api).at(-1)!;
    expect(confirmed).toMatchObject({ status: "confirmed", references: [{ base: "A" }, { base: "B" }] });
    if (confirmed.status !== "confirmed" || confirmed.resultKind !== "geometry") throw new Error("Pick did not confirm");
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    const state = useCadDocumentStore.getState();
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: sourceText, sourceRevision: state.currentSourceRevision },
      compiled: state.currentCompiled, normalizedSourceOffset: request.normalizedSourceOffset,
      targetProof: request.targetProof, references: confirmed.references,
      allowedCandidateReferences: started.candidateReferences,requiresGraphDraftValidation:true
    });
    expect(sourceText.slice(0, plan!.range.from) + plan!.replacement + sourceText.slice(plan!.range.to))
      .toBe(sourceText.replace("[A, ]", "[A, B]"));
    expect(state.sourceText).toBe(sourceText);
  });

  it.each(["pointer", "keyboard"])("#1559: keeps the hit occurrence primary when selecting by %s", async input => {
    useCadUiStore.setState({ showCanvasGeometryNames: input === "keyboard" });
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await changeSource(generatedSource, "cold");
    await send(requestFor(generatedSource));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    pickAt(28, 0);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    const labels = screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent);
    expect(labels).toEqual(["Mark[1]"]);
    const disclosure = screen.getByRole("button", { name: "Other candidates / Details" });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(results(api)).toHaveLength(1); // Hidden legal alternatives never auto-select.
    if (input === "pointer") fireEvent.click(disclosure);
    else fireEvent.keyDown(disclosure, { key: "Enter" });
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("option").map(option => option.querySelector("strong")!.textContent)).toEqual(["Mark[1]", "Mark"]);
    expect(results(api)).toHaveLength(1);
    if (input === "pointer") fireEvent.click(disclosure);
    else fireEvent.keyDown(disclosure, { key: " " });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    if (input === "pointer") fireEvent.click(screen.getAllByRole("option")[0]!);
    else {
      fireEvent.keyDown(window, { key: "ArrowUp" });
      fireEvent.keyDown(window, { key: "Enter" });
    }
    expect(results(api)).toHaveLength(1); // Choosing an option does not finish Pick.
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "Mark", occurrenceIndex: 1 }] });
    const confirmed = results(api).at(-1)!;
    const started = results(api)[0]!;
    if (confirmed.status !== "confirmed" || confirmed.resultKind !== "geometry" || started.status !== "started") throw new Error("Pick did not confirm");
    const state = useCadDocumentStore.getState();
    const request = requestFor(generatedSource);
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: generatedSource, sourceRevision: state.currentSourceRevision },
      compiled: state.currentCompiled, normalizedSourceOffset: request.normalizedSourceOffset,
      targetProof: request.targetProof, references: confirmed.references,
      allowedCandidateReferences: started.candidateReferences
    });
    const completed = generatedSource.slice(0, plan!.range.from) + plan!.replacement + generatedSource.slice(plan!.range.to);
    expect(completed).toBe(generatedSource.replace("reverse ()", "reverse Mark[1]()"));
    await changeSource(completed, "warm", 3);
    expect(useCadDocumentStore.getState().diagnostics.filter(item => item.severity === "error")).toEqual([]);
    await send({ type: "commitText", sourceText: generatedSource, documentVersion: 4, reason: "undo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(generatedSource);
    await send({ type: "commitText", sourceText: completed, documentVersion: 5, reason: "redo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(completed);
  });

  it.each(["[Missing, ]", "[C, @]", "[A.final, ]", "[A..bad, ]", "[A, @, @]", "[A,, ]", "[@A, ]"])(
    "#1590: malformed prefixes %s enter Browse without automatic replacement", async list => {
      const api = apiFor();
      render(<VSCodeApp api={api} />);
      const sourceText = inserted(`move ${list}(from: (0, 0), to: (1, 0))`);
      await changeSource(sourceText, "cold");
      await send(requestFor(sourceText, 2, "move"));
      await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started", sessionMode: "browse", candidateReferences: [] }));
      expect(screen.getByText("参照を閲覧中（挿入先未確定）")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Sourceへ挿入…" })).toBeDisabled();
      expect(results(api).some(r => r.status === "confirmed")).toBe(false);
      expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    }
  );

  it("#1538 C: Fit frames real transient generated candidates and normal Fit resumes after cancel", async () => {
    const api = apiFor();
    const observations: {
      source: string | undefined;
      state: Parameters<typeof canvasRevisionPresentation.useRevisionCoherentCanvasPresentation>[0]["evaluationState"];
      presentation: ReturnType<typeof canvasRevisionPresentation.useRevisionCoherentCanvasPresentation>;
    }[] = [];
    const usePresentation = canvasRevisionPresentation.useRevisionCoherentCanvasPresentation;
    vi.spyOn(canvasRevisionPresentation, "useRevisionCoherentCanvasPresentation").mockImplementation(input => {
      const presentation = usePresentation(input);
      observations.push({ source: input.current.compiledDocument?.spans.sourceMap.source, state: input.evaluationState, presentation });
      return presentation;
    });
    render(<VSCodeApp api={api} />);
    const sourceText = generatedSource.replaceAll("i * 20", "1000 + i * 20");
    await changeSource(sourceText, "cold");
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const lines = () => [...document.querySelectorAll("[data-reference-pick-visuals] line")];
    expect(lines()).toHaveLength(2); // Real Rust candidate geometry exists.
    expect(lines().every(line => Number(line.getAttribute("x1")) > 400)).toBe(true);
    const viewport = document.querySelector("[data-testid='pick-viewport']")!;
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    const fit = screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ });
    fireEvent.click(fit);
    for (const line of lines()) {
      for (const attr of ["x1", "x2"]) expect(Number(line.getAttribute(attr))).toBeGreaterThanOrEqual(32);
      for (const attr of ["x1", "x2"]) expect(Number(line.getAttribute(attr))).toBeLessThanOrEqual(368);
      for (const attr of ["y1", "y2"]) expect(Number(line.getAttribute(attr))).toBeGreaterThanOrEqual(32);
      for (const attr of ["y1", "y2"]) expect(Number(line.getAttribute(attr))).toBeLessThanOrEqual(268);
    }
    const line = lines()[1]!;
    fireEvent.pointerDown(viewport, { button: 0,
      clientX: (Number(line.getAttribute("x1")) + Number(line.getAttribute("x2"))) / 2,
      clientY: Number(line.getAttribute("y1")) });
    expect(screen.getByRole("listbox")).toBeInTheDocument(); // Real geometry hit after Fit.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(results(api)).toHaveLength(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(results(api).at(-1)).toMatchObject({ status: "canceled" });
    expect(lines()).toHaveLength(0);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    const afterCancel = { ...useCadUiStore.getState().canvasViewport };
    fireEvent.click(fit);
    expect(useCadUiStore.getState().canvasViewport).toEqual(afterCancel); // Ordinary hidden generated rows have no bounds.
    await changeSource(base, "warm", 3);
    await waitFor(() => {
      const current = observations.filter(observation => observation.source === base).at(-1);
      expect(current?.state).toMatchObject({ source: "rust", status: "ready", isStale: false });
      expect(current?.state?.evaluationRevision).toBe(useCadDocumentStore.getState().currentSourceRevision);
    });
    fireEvent.click(screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ }));
    expect(useCadUiStore.getState().canvasViewport).toEqual({ zoom: 5.6, panX: -168, panY: 0 });
  });

  it("MEDIUM-01: cold reference-mode Pick renders and hit-tests with zero Rust requests", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "reference");
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    const sourceText = inserted("reverse ()");
    await changeSource(sourceText, "cold");
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
    expect(api.postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest")).toHaveLength(0);
    pickAt(4, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "A" }] });
  });

  it("MEDIUM-01: excludes inactive conditional geometry and rejects the retired disabled argument", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "reference");
    const retired = inserted("reverse ()").replace("line C", "line Disabled = segment(start: Missing, end: (1, 0), enabled: false)\nline C");
    expect(compileFreshCanonicalText(retired.replace("reverse ()","")).status).toBe("fatal");
    const sourceText = inserted("reverse ()").replace("line C", "if (false) {\nline Disabled = segment(start: (0, 0), end: (1, 0))\n}\nline C");
    const candidateText = sourceText.replace("reverse ()", "");
    const canonical = compileFreshCanonicalText(candidateText);
    expect(canonical.docText).toBe(candidateText);
    const compiled = canonical.doc;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    expect(evaluateElementsReference(compiled.document.elements, options).errors).toEqual([]);
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await changeSource(sourceText, "cold");
    const before = api.postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest").length;
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    expect(new Set(started.candidateReferences.map(item => item.base))).toEqual(new Set(["A", "B"]));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
    expect(api.postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest")).toHaveLength(before);
    pickAt(4, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "A" }] });
  });

  it.each(["parity", "shadow"])("MEDIUM-01: cold %s Pick uses reference geometry after comparing Rust", async mode => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", mode);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const api = apiFor(false, false, "different");
    render(<VSCodeApp api={api} />);
    const sourceText = inserted("reverse ()");
    await changeSource(sourceText, "cold");
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    expect(warn).toHaveBeenCalledWith("Rust evaluation differs from the TypeScript reference evaluation.", expect.any(Object));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
    pickAt(4, 0, "A");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "A" }] });
  });

  it.each([
    { scalar: false, reply: "transport-error" as const, expected: "started" },
    { scalar: true, reply: "transport-error" as const, expected: "stale" },
    { scalar: false, reply: "decode-error" as const, expected: "stale" }
  ])("MEDIUM-01: cold Rust $reply with scalar=$scalar preserves $expected policy", async ({ scalar, reply, expected }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const api = apiFor(false, false, reply);
    render(<VSCodeApp api={api} />);
    const sourceText = scalar
      ? inserted("reverse ()").replace("line A", "const extent: number = 20\nline A").replace("end: (20, 0)", "end: (extent, 0)")
      : inserted("reverse ()");
    await changeSource(sourceText, "cold");
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: expected }));
    if (expected === "started") {
      expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
      pickAt(4, 0, "A");
      fireEvent.keyDown(window, { key: "Enter" });
      expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [{ base: "A" }] });
    } else expect(document.querySelector("[data-reference-pick-visuals]")).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

  it("starts a completed target with the current compiled geometry (control)", async () => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    const sourceText = inserted("reverse A()");
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await settle(api);
    const before = api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest").length;
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)).toMatchObject([{ status: "started" }]));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
    expect(api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest")).toHaveLength(before);
  });

  it.each(["cold", "warm"])("starts %s incomplete reverse with visible, hit-testable earlier geometry", async (mode) => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    if (mode === "warm") {
      await send({ type: "replaceTextDocument", sourceText: base, documentVersion: 1 });
      await settle(api);
    }
    const sourceText = inserted("reverse ()");
    await changeSource(sourceText, mode);
    const state = useCadDocumentStore.getState();
    expect(state.sourceUpdate.kind).toBe(mode === "warm" ? "editor" : "reset");
    expect(state.docText).not.toBe(sourceText);
    const before = api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest").length;
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)).toMatchObject([{ status: "started" }]));
    const lines = document.querySelectorAll("[data-reference-pick-visuals] line");
    expect(lines).toHaveLength(2); // A/B only; later C must not be offered.
    const a = [...lines].find(line => line.getAttribute("y1") === line.getAttribute("y2"))!;
    const x = Number(a.getAttribute("x1")) * 0.8 + Number(a.getAttribute("x2")) * 0.2;
    const y = Number(a.getAttribute("y1")) * 0.8 + Number(a.getAttribute("y2")) * 0.2;
    fireEvent.pointerDown(document.querySelector("[data-testid='pick-viewport']")!, { button: 0, clientX: x, clientY: y });
    expect(screen.queryByRole("listbox")).toBeNull(); // The sole owner candidate selects directly.
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api)).toMatchObject([{ status: "started" }, { status: "confirmed", references: [{ base: "A" }] }]);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    if (mode === "warm") expect(api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest")).toHaveLength(before);
  });

  const operations = [
    { operation: "reverse", args: "", endpoint: false, multiple: false, expected: "A" },
    { operation: "extend", args: "to: (30, 0)", endpoint: true, multiple: false, expected: "A#start" },
    { operation: "edge", args: "index: 0", endpoint: true, multiple: true, expected: "[A#start, B#end]" },
    { operation: "move", args: "from: (0, 0), to: (1, 0)", endpoint: false, multiple: true, expected: "[A, B]" },
    { operation: "mirrorMove", args: "axis1: (0, 0), axis2: (0, 10)", endpoint: false, multiple: true, expected: "[A, B]" }
  ];
  it.each(operations.flatMap(spec => ["cold", "warm"].flatMap(mode =>
    ["", "[]", spec.endpoint ? "[A#end, ]" : "[A, ]"].map(hole => ({ ...spec, mode, hole }))
  )))("$mode $operation target '$hole': cardinality, ordered confirmation and exact patch", async spec => {
    authoredFixture.enabled = true;
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    if (spec.mode === "warm") {
      await send({ type: "replaceTextDocument", sourceText: base, documentVersion: 1 });
      await settle(api);
    }
    const header = `${spec.operation} ${spec.hole}(${spec.args}) // keep this comment`;
    const sourceText = inserted(header);
    await changeSource(sourceText, spec.mode);
    const request = requestFor(sourceText, 2, spec.operation);
    const before = api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest").length;
    await send(request);
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    expect(new Set(started.candidateReferences.map(ref => ref.base))).toEqual(new Set(["A", "B"]));
    expect(document.querySelectorAll("[data-reference-pick-visuals] circle").length > 0).toBe(spec.endpoint);
    const hasSeed = spec.hole.includes("A");
    if (spec.multiple && hasSeed) expect(screen.getByText(spec.endpoint ? "A#end" : "A")).toBeInTheDocument();
    if (!hasSeed || !spec.multiple) pickAt(spec.endpoint ? 0 : 4, 0, spec.endpoint ? "A#start" : "A");
    if (spec.operation === "edge") {
      fireEvent.keyDown(window, { key: "Enter" });
      expect(results(api)).toHaveLength(1); // One endpoint cannot finish Edge.
    }
    if (spec.multiple) pickAt(10, spec.endpoint ? 10 : -5, spec.endpoint ? "B#end" : "B");
    fireEvent.keyDown(window, { key: "Enter" });
    const confirmed = results(api).at(-1)!;
    expect(confirmed.status).toBe("confirmed");
    if (confirmed.status !== "confirmed" || confirmed.resultKind !== "geometry") throw new Error("Pick did not confirm geometry");
    const state = useCadDocumentStore.getState();
    expect(state.currentCompiled.stagedRootScalarReferenceRoles).toBe(true);
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: sourceText, sourceRevision: state.currentSourceRevision },
      compiled: state.currentCompiled,
      normalizedSourceOffset: request.normalizedSourceOffset,
      targetProof: request.targetProof,
      references: confirmed.references,
      allowedCandidateReferences: started.candidateReferences,
      ...(hasSeed&&spec.operation!=="edge"?{requiresGraphDraftValidation:true}:{})
    });
    const expected = hasSeed && spec.operation === "edge" ? "[A#end, B#end]" : spec.expected;
    expect(plan?.replacement).toBe(expected);
    expect(sourceText.slice(0, plan!.range.from) + plan!.replacement + sourceText.slice(plan!.range.to))
      .toBe(inserted(`${spec.operation} ${expected}(${spec.args}) // keep this comment`));
    expect(state.sourceText).toBe(sourceText);
    expect(state.past).toHaveLength(spec.mode === "warm" ? 1 : 0);
    const needsTransientCanvas = spec.mode === "cold" && (!hasSeed || spec.operation === "edge");
    expect(api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest"))
      .toHaveLength(before + (needsTransientCanvas ? 1 : 0));
  });

  it.each(["cancel", "dispose", "source", "version", "proof", "replacement"])(
    "rejects late cold candidate completion after %s", async invalidation => {
      const api = apiFor(true);
      const view = render(<VSCodeApp api={api} />);
      const sourceText = inserted("reverse ()");
      await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
      const request = requestFor(sourceText);
      await send(request);
      await waitFor(() => expect(api.held).toHaveLength(1));
      await send({ ...request }); // Duplicate delivery must not compile/evaluate twice.
      expect(results(api)).toEqual([]);
      if (invalidation === "cancel") await send({
        type: "referencePickCancelRequest", requestId: request.requestId,
        documentUri: request.documentUri, documentVersion: request.documentVersion
      });
      else if (invalidation === "dispose") view.unmount();
      else if (invalidation === "source" || invalidation === "version") await send({
        type: "commitText", sourceText: invalidation === "source" ? base : sourceText, documentVersion: 3, reason: "edit"
      });
      else if (invalidation === "proof") await send({
        ...request, targetProof: { ...request.targetProof, oldText: "changed proof" }
      });
      else await send({ ...request, requestId: request.requestId + 1 });
      await act(async () => { api.flush(); await Promise.resolve(); });
      if (invalidation === "replacement") {
        await waitFor(() => expect(results(api)).toMatchObject([{ requestId: request.requestId + 1, status: "started" }]));
      } else {
        expect(results(api).some(result => result.status === "started")).toBe(false);
        expect(document.querySelector("[data-reference-pick-visuals]")).toBeNull();
      }
    }
  );

  it.each(["completed", "inserted"].flatMap(transition =>
    ["cancel", "dispose", "source", "version", "proof", "replacement"].map(invalidation => ({ transition, invalidation }))
  ))("warm generated $transition ignores delayed replies after $invalidation", async ({ transition, invalidation }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    let hold = true;
    const api = apiFor(false, false, undefined, () => hold);
    const view = render(<VSCodeApp api={api} />);
    const valid = transition === "completed"
      ? generatedSource.replace("reverse ()", "reverse Mark[1]()")
      : generatedSource.replace("  reverse ()\n", "");
    await send({ type: "replaceTextDocument", sourceText: valid, documentVersion: 1 });
    await waitFor(() => expect(api.held).toHaveLength(1)); // Baseline response is now in flight.
    expect(api.held).toHaveLength(1);
    await changeSource(generatedSource, "warm");
    const request = requestFor(generatedSource);
    await send(request);
    const calls = api.postMessage.mock.calls.length;
    await send({ ...request });
    expect(api.postMessage.mock.calls).toHaveLength(calls);
    expect(results(api)).toEqual([]);
    if (invalidation === "cancel") await send({ type: "referencePickCancelRequest",
      requestId: request.requestId, documentUri: request.documentUri, documentVersion: request.documentVersion });
    else if (invalidation === "dispose") view.unmount();
    else if (invalidation === "source" || invalidation === "version") await send({
      type: "commitText", sourceText: invalidation === "source" ? valid : generatedSource, documentVersion: 3, reason: "edit"
    });
    else if (invalidation === "proof") await send({ ...request, targetProof: { ...request.targetProof, oldText: "changed proof" } });
    else await send({ ...request, requestId: request.requestId + 1 });
    hold = false;
    await act(async () => { api.flush(); });
    if (invalidation === "replacement") {
      await waitFor(() => expect(results(api)).toMatchObject([{ requestId: request.requestId + 1, status: "started" }]));
      expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(results(api).at(-1)).toMatchObject({ status: "canceled" });
    } else {
      expect(results(api).some(result => result.status === "started")).toBe(false);
      expect(document.querySelector("[data-reference-pick-visuals]")).toBeNull();
    }
    if (invalidation !== "dispose") expect(useCadDocumentStore.getState().sourceText).toBe(invalidation === "source" ? valid : generatedSource);
  });

  it.each([
    "edge (index: )", "extend (to: )", "move (from: , to: )",
    "mirrorMove (axis1: , axis2: )", "reverse ()"
  ])("starts an actual cold template with later argument holes: %s", async header => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    const sourceText = inserted(header);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await send(requestFor(sourceText, 2, header.slice(0, header.indexOf(" "))));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(results(api).at(-1)).toMatchObject({ status: "canceled" });
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

  it.each([
    inserted("reverse ()").replace("line C", "point Bad = coordinate(x: !, y: 0)\nline C"),
    inserted("reverse ()").replace("line C", "line Bad = segment(start: Missing, end: (0, 0))\nline C"),
    inserted("reverse (bogus: !)"),
    inserted("reverse @ as ()"),
    inserted("reverse ()\nreverse ()")
  ])("#1590: browses independent geometry despite invalid Source: %s", async sourceText => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started", sessionMode: "browse", candidateReferences: [] }));
    expect(screen.getByText("参照を閲覧中（挿入先未確定）")).toBeInTheDocument();
    expect(results(api).some(r => r.status === "confirmed")).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

  it.each([
    {
      name: "named stage",
      sourceText: `${base}\nmove A(from: (0, 0), to: (5, 0))\nreverse ()`,
      reference: { base: "A" }
    },
    {
      name: "transformed independent captured drawable",
      sourceText: `${base}\nline Captured = from(source: A)\nmove Captured(from: (0, 0), to: (2, 0))\nreverse ()`,
      reference: { base: "Captured" }
    },
    {
      name: "Module-qualified geometry",
      sourceText: "nui 1\nmodule M() {\n  line outline = segment(start: (0, 0), end: (20, 0))\n  export { outline: outline }\n}\ninstance front = M()\nreverse ()",
      reference: { base: "front::outline", authoredMember: { receiver: "front", name: "outline" } }
    },
    {
      name: "generated indexed stage in lexical scope",
      sourceText: generatedSource,
      reference: { base: "Mark", occurrenceIndex: 1 }
    }
  ])("projects cold $name using compiler and Rust candidate semantics", async ({ sourceText, reference }) => {
    authoredFixture.enabled = true;
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    expect(started.candidateReferences).toContainEqual(reference);
    expect(started.candidateReferences.some(item => item.pointKey?.includes("final"))).toBe(false);
    expect(document.querySelector("[data-reference-pick-visuals] line")).not.toBeNull();
    pickAt("occurrenceIndex" in reference ? 28 : 8, 0,
      reference.authoredMember ? "front.outline" : referencePickSourceForReference(reference));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", references: [reference] });
  });

  it("renders completed generated target candidates even when normal Canvas hides generated rows", async () => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    const sourceText = generatedSource.replace("reverse ()", "reverse Mark[1]()");
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await settle(api);
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    expect(document.querySelector("[data-reference-pick-visuals] line")).not.toBeNull();
  });

  it("presents generated Pick candidates and names legibly after Fit, then clears them on cancel", async () => {
    const api = apiFor();
    useCadUiStore.setState({ showCanvasGeometryNames: true });
    render(<VSCodeApp api={api} />);
    await changeSource(generatedPresentationSource, "cold");
    await settle(api);
    await send(requestFor(generatedPresentationSource));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));

    const lines = () => [...document.querySelectorAll("[data-reference-pick-visuals] line")];
    const labels = () => [...document.querySelectorAll("[data-reference-pick-geometry-identity]")];
    expect(lines()).toHaveLength(3);
    expect(labels().map((label) => label.textContent)).toEqual([
      "[i=0] Mark", "[i=1] Mark", "[i=2] Mark"
    ]);
    expect(labels().every((label) => (label as SVGTextElement).style.pointerEvents === "none")).toBe(true);
    expect(lines().every((line) => line.getAttribute("opacity") === "1")).toBe(true);

    const viewport = screen.getByTestId("pick-viewport");
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width: 400, height: 300
    } as DOMRect);
    fireEvent.click(screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ }));
    for (const line of lines()) {
      for (const attr of ["x1", "x2"]) {
        expect(Number(line.getAttribute(attr))).toBeGreaterThanOrEqual(32);
        expect(Number(line.getAttribute(attr))).toBeLessThanOrEqual(368);
      }
      for (const attr of ["y1", "y2"]) {
        expect(Number(line.getAttribute(attr))).toBeGreaterThanOrEqual(32);
        expect(Number(line.getAttribute(attr))).toBeLessThanOrEqual(268);
      }
    }

    const candidate = lines()[0]!;
    fireEvent.pointerDown(viewport, {
      button: 0,
      clientX: (Number(candidate.getAttribute("x1")) + Number(candidate.getAttribute("x2"))) / 2,
      clientY: (Number(candidate.getAttribute("y1")) + Number(candidate.getAttribute("y2"))) / 2
    });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(results(api).at(-1)).toMatchObject({ status: "canceled" });
    expect(labels()).toHaveLength(0);
    expect(useCadDocumentStore.getState().sourceText).toBe(generatedPresentationSource);
  });

  it("does not present normally hidden generated drawables in the incomplete-target Pick overlay", async () => {
    const api = apiFor();
    useCadUiStore.setState({ showCanvasGeometryNames: true });
    render(<VSCodeApp api={api} />);
    const sourceText = generatedPresentationSource.replace("nui 1","nui 1\nlayer HiddenMarks")
      .replace("line Mark =","line Mark in HiddenMarks =");
    await changeSource(sourceText.replace("reverse ()","reverse Mark()"), "cold",1);
    await settle(api);
    // Host-accepted view preference, not a retired Source flag.
    const current=useCadDocumentStore.getState().currentCompiled;
    const layer=projectCanvasLayerPresentation({compiledDocument:current,elements:current.document?.elements??[],
      evaluation:evaluateElementsReference(current.document?.elements??[]),sourceVisibility:true}).layers.find(row=>row.name==="HiddenMarks");
    if(!layer)throw Error("missing generated layer");
    act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[layer.id,{rowId:layer.id,sourceVisible:true,visible:false}]])}));
    await changeSource(sourceText,"warm",2);
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(0);
    expect(document.querySelectorAll("[data-reference-pick-geometry-identity]")).toHaveLength(0);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

  it("clears active transient geometry on a version change and preserves authoritative Undo/Redo", async () => {
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    const sourceText = inserted("reverse ()");
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    const request = requestFor(sourceText);
    await send(request);
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const evaluations = api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest").length;
    await send({ ...request });
    expect(results(api)).toHaveLength(1);
    expect(api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest")).toHaveLength(evaluations);
    const complete = sourceText.replace("reverse ()", "reverse A()");
    await changeSource(complete, "warm", 3);
    expect(document.querySelector("[data-reference-pick-visuals]")).toBeNull();
    await send({ type: "commitText", sourceText, documentVersion: 4, reason: "undo" });
    expect(useCadDocumentStore.getState().currentCompiled.spans.sourceMap.source).toBe(sourceText);
    await send({ type: "commitText", sourceText: complete, documentVersion: 5, reason: "redo" });
    expect(useCadDocumentStore.getState().currentCompiled.spans.sourceMap.source).toBe(complete);
    expect(useCadDocumentStore.getState().sourceText).toBe(complete);
    expect(results(api)).toMatchObject([{ status: "started" }, { status: "stale" }]);
  });

  it("derives cold authority independently of an unrelated previously rendered sample", async () => {
    const api = apiFor(false, true);
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText: base.replaceAll("A", "WrongA").replaceAll("B", "WrongB"), documentVersion: 1 });
    await settle(api);
    const sourceText = inserted("reverse ()");
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await waitFor(() => expect(api.held).toHaveLength(1));
    await send(requestFor(sourceText));
    await act(async () => { api.flush(); await Promise.resolve(); });
    await waitFor(() => expect(results(api)[0]).toMatchObject({ status: "started" }));
    const started = results(api)[0]!;
    if (started.status !== "started") throw new Error("Pick did not start");
    expect(new Set(started.candidateReferences.map(item => item.base))).toEqual(new Set(["A", "B"]));
    expect(document.querySelectorAll("[data-reference-pick-visuals] line")).toHaveLength(2);
  });
  it.each(["confirm", "cancel"])("#1590 WITH_MOVE extract reaches actual Canvas hit and %s without synthetic edits", async action => {
    authoredFixture.enabled = true;
    const sourceText = `nui 1
line Base = segment(start: (0,0), end: (200,0))
point Cut40 = coordinate(x: 40, y: 0)
point Cut100 = coordinate(x: 100, y: 0)
extract F(source: Base, parts: [whole: start..end])
path FromF = from(source: F.whole)
extract E(source: Base, parts: [lower: start..Cut40, upper: Cut40..,])
move E.upper(from: (0,0), to: (0,10))
path Dependent = from(source: E.upper)`;
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    const compiled = useCadDocumentStore.getState().currentCompiled;
    const source = { normalizedSource: sourceText, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const position = sourceText.indexOf("Cut40..,") + "Cut40..".length;
    const target = queryDslReferencePickTarget({ source, position, semantic: { sourceRevision: source.sourceRevision, compiled } })!;
    const request = { type: "referencePickStartRequest" as const, requestId: 1590, documentUri: "file:///issue1538.nui", documentVersion: 2, normalizedSourceOffset: position, targetProof: referencePickTargetProofFor(sourceText, target)! };
    await send(request);
    await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started", sessionMode: "target-bound" }));
    const started = results(api).at(-1)!;
    if (started.status !== "started") throw new Error("extract Pick not started");
    expect(started.candidateReferences.map(r => r.base)).toEqual(expect.arrayContaining(["Cut100", "F::whole", "FromF"]));
    expect(started.candidateReferences.some(r => r.base.startsWith("E::") || r.base === "Dependent")).toBe(false);
    pickAt(100, 0, "Cut100");
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    if (action === "cancel") {
      fireEvent.keyDown(window, { key: "Escape" });
      expect(results(api).at(-1)).toMatchObject({ status: "canceled" });
      expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
      return;
    }
    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    const confirmed = results(api).at(-1)!;
    if (confirmed.status !== "confirmed" || confirmed.resultKind !== "geometry") throw new Error("extract confirmation missing");
    const plan = planVscodeReferencePickSourceEdit({ source, compiled, normalizedSourceOffset: position, targetProof: request.targetProof, references: confirmed.references, allowedCandidateReferences: started.candidateReferences })!;
    const complete = sourceText.slice(0, plan.range.from) + plan.replacement + sourceText.slice(plan.range.to);
    expect(complete).toBe(sourceText.replace("Cut40..,", "Cut40..Cut100,"));
    expect(complete).toContain("move E.upper(from: (0,0), to: (0,10))");
    await send({ type: "commitText", sourceText: complete, documentVersion: 3, reason: "edit" });
    await send({ type: "commitText", sourceText, documentVersion: 4, reason: "undo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    await send({ type: "commitText", sourceText: complete, documentVersion: 5, reason: "redo" });
    expect(useCadDocumentStore.getState().sourceText).toBe(complete);
  });

  it("#1590 preserves normal targets and explicitly switches to Browse for an incompatible reference", async () => {
    const sourceText = inserted("reverse ()");
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await send(requestFor(sourceText));
    await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started" }));
    const started = results(api).at(-1)!;
    if (started.status !== "started") throw new Error("Pick not started");
    expect(started.candidateReferences.some(r => r.base === "C")).toBe(false);
    pickAt(5, 0, "A");
    fireEvent.click(screen.getByRole("button", { name: "その他の参照操作" }));
    fireEvent.click(screen.getByRole("button", { name: "参照をコピー" }));
    expect(results(api).at(-1)).toMatchObject({ status: "copy", reference: { base: "A" }, requestId: started.requestId, snapshot: started.snapshot });
    fireEvent.click(screen.getByRole("button", { name: "参照を閲覧" }));
    expect(screen.getByText("参照を閲覧中（挿入先未確定）")).toBeInTheDocument();
    pickAt(50, 0);
    const browseMenu = within(screen.getByRole("tree"));
    fireEvent.click(browseMenu.getByRole("treeitem", { name: /^C\b/, expanded: false }));
    fireEvent.click(browseMenu.getByRole("treeitem", { name: "C 正規参照 · 未検証" }));
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    fireEvent.click(screen.getByRole("button", { name: "参照をコピー" }));
    expect(results(api).at(-1)).toMatchObject({ status: "copy", reference: { base: "C" }, requestId: started.requestId, snapshot: started.snapshot });
    fireEvent.click(screen.getByRole("button", { name: "Sourceへ挿入…" }));
    expect(results(api).at(-1)).toMatchObject({ status: "explicit-edit", reference: { base: "C" }, requestId: started.requestId, snapshot: started.snapshot });
    expect(results(api).some(r => r.status === "confirmed")).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

  it("#1590 numeric point uses the actual Canvas hit, x/y menu and one-operand confirmation", async () => {
    authoredFixture.enabled = true;
    const sourceText = "nui 1\npoint tip = coordinate(x: 10, y: 20)\npoint other = coordinate(x: 40, y: 50)\nconst bottom_y: number = tip#y - 6.3";
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    const compiled = useCadDocumentStore.getState().currentCompiled;
    const source = { normalizedSource: sourceText, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const position = sourceText.indexOf("tip#y") + 2;
    const target = queryDslReferencePickTarget({ source, position, semantic: { sourceRevision: source.sourceRevision, compiled } })!;
    const request = { type: "referencePickStartRequest" as const, requestId: 1593, documentUri: "file:///issue1538.nui", documentVersion: 2, normalizedSourceOffset: position, targetProof: referencePickTargetProofFor(sourceText, target)!, initialNumericPropertyDraft: { reference: { base: "tip" }, property: "y" as const } };
    await send(request);
    await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started" }));
    expect(screen.getByLabelText("選択した値").textContent).toBe("tip#y");
    expect(screen.queryByLabelText("現在の選択")).toBeNull();
    expect(screen.queryByText(/現在の値:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ }));
    pickAt(40, 50);
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    const labels = options.map(option => option.querySelector("strong")?.textContent);
    const y = options.find(option => option.querySelector("strong")?.textContent === "other#y");
    expect(y, JSON.stringify(labels)).toBeDefined();
    fireEvent.click(y!);
    expect(screen.getByLabelText("選択した値").textContent).toBe("other#y");
    expect(screen.queryByLabelText("現在の選択")).toBeNull();
    expect(screen.queryByText(/現在の値:/)).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    expect(results(api).at(-1)).toMatchObject({ status: "confirmed", resultKind: "numericProperty", reference: { base: "other" }, property: "y" });
  });

  it("#2849 confirms a numeric property through the Rust-backed Canvas for tangentOffset.angle", async () => {
    authoredFixture.enabled = true;
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const sourceText = [
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "point At = coordinate(x: 4, y: 0)",
      "point Measure = coordinate(x: 40, y: 50)",
      "point Out = tangentOffset(",
      "  line: Base,",
      "  base: At,",
      "  angle: 0,",
      "  distance: 10,",
      ")"
    ].join("\n");
    const api = apiFor();
    render(<VSCodeApp api={api} />);
    await send({ type: "replaceTextDocument", sourceText, documentVersion: 2 });
    await settle(api);
    const compiled = useCadDocumentStore.getState().currentCompiled;
    const source = { normalizedSource: sourceText, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const key = sourceText.indexOf("angle:");
    const from = key + "angle: ".length;
    const target = queryDslReferencePickTarget({ source, position: key + 1, semantic: { sourceRevision: source.sourceRevision, compiled } });
    if (!target) throw new Error("Missing tangentOffset.angle Pick target");
    const targetProof = referencePickTargetProofFor(sourceText, target)!;
    expect(targetProof).toMatchObject({ role: "numericPropertyBase", oldText: "0", range: { from, to: from + 1 } });
    await send({ type: "referencePickStartRequest", requestId: 2849, documentUri: "file:///angle-2849.nui",
      documentVersion: 2, normalizedSourceOffset: key + 1, targetProof });
    await waitFor(() => expect(results(api).at(-1)).toMatchObject({ status: "started", targetProof }));
    fireEvent.click(screen.getByRole("button", { name: /Fit the drawing|描画全体を表示/ }));
    pickAt(40, 50);
    const choices = screen.getAllByRole("option");
    expect(choices).toHaveLength(2);
    const y = choices.find(option => option.querySelector("strong")?.textContent === "Measure#y");
    expect(y).toBeDefined();
    fireEvent.click(y!);
    expect(results(api).some(result => result.status === "confirmed")).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    expect(results(api).at(-1)).toMatchObject({
      status: "confirmed", resultKind: "numericProperty", reference: { base: "Measure" }, property: "y", targetProof
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
  });

});

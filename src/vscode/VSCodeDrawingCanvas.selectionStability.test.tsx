import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { canvasExampleCopyOccurrenceFor } from "./canvasReferenceCopy";
/// <reference types="node" />

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferencePickTarget, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateElements } from "../geometry/evaluate";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { canvasGeneratedSelectionEligibility } from "../geometry/canvasDrawingBounds";
import { canvasReferenceCopyLeavesForCandidate } from "./canvasReferenceCopy";
import { isPrivateModuleReferenceOrigin } from "../model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { CadElement, EvaluationResult } from "../types/geometry";
import * as referenceCandidates from "../model/referencePickCandidates";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { VSCodeDrawingCanvas, type VSCodeDrawingCanvasHandle } from "./VSCodeDrawingCanvas";
import { validCanvasReferenceCopyGeneratedIdentity } from "./canvasReferenceCopyProtocol";
import {
  validCanvasGeneratedSelectionProof, type CanvasGeneratedSelectionDraft, type CanvasGeneratedSelectionProof
} from "./canvasGeneratedSelectionProtocol";
import type { CanvasReferenceCopyFromWebview, CanvasReferenceCopyIdentity } from "./canvasReferenceCopyProtocol";
import {
  canvasRuntimePresentationFor, projectVscodeMultiDocumentCanvasRuntime,
  type VscodeMultiDocumentCanvasRuntimePresentation
} from "./multiDocumentRuntimeTransport";
import { canvasPointerBoundaryFallbackShouldRun } from "../components/DrawingCanvas";
import { worldToScreen } from "../components/canvasViewport";
import { buildIssue1651ImportedModuleCanvasEditFixture } from "./testSupport/issue1651ImportedModuleCanvasEditFixture";

import { projectReferencePickGraphSnapshot } from "./referencePickGraphSnapshot";
import { referencePickTargetProofFor, type VscodeReferencePickStartRequest } from "./referencePickProtocol";

const { pickApi } = vi.hoisted(() => ({ pickApi: { postMessage: vi.fn() } }));
vi.mock("./vscodeWebviewApiContext", () => ({ vscodeWebviewApi: () => pickApi }));

const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

const baseline = [
  "nui 1",
  "",
  "point A = coordinate(",
  "  x: 0,",
  "  y: 0,",
  ")",
  "",
  "point B = coordinate(",
  "  x: 60,",
  "  y: 0,",
  ")",
  "",
  "line AB = segment(",
  "  start: A,",
  "  end: B,",
  ")"
].join("\n");

const errorfulWithoutA = [
  "nui 1",
  "",
  "point B = coordinate(",
  "  x: 60,",
  "  y: 0,",
  ")",
  "",
  "line Temp = segment(",
  "  start: B,",
  "  end:",
  ")"
].join("\n");

const evaluationState = (
  evaluation: EvaluationResult,
  evaluationRevision: number,
  evaluationRequestRevision: number,
  overrides: Partial<EvaluationEngineState> = {}
): EvaluationEngineState => ({
  evaluation,
  evaluationRevision,
  evaluationRequestRevision,
  mode: "rust",
  source: "rust",
  status: "ready",
  rustEligible: true,
  isStale: false,
  error: null,
  ...overrides
});

const renderCurrent = (
  evaluation: EvaluationResult,
  state: EvaluationEngineState,
  multiDocumentRuntimePresentation?: VscodeMultiDocumentCanvasRuntimePresentation | null,
  options: {
    suppressUnverifiedGeometry?: boolean;
    coordinatePointCreationActive?: boolean;
    hostRootDocumentId?: string;
    hostDocumentEpoch?: number;
    staleCanvasPresentation?: {
      status: "loading" | "ready" | "failed";
      currentGraphRevision: number;
      currentSourceRevision: number;
      lastGoodGraphRevision: number;
      lastGoodSourceRevision: number;
    } | null;
  } = {}
) => (
  <VSCodeDrawingCanvas
    evaluation={evaluation}
    evaluationState={state}
    canvasFocusRef={createRef()}
    multiDocumentRuntimePresentation={multiDocumentRuntimePresentation}
    postCanonicalSourceText={vi.fn()}
    currentReferencePickAuthorityFor={() => null}
    {...options}
  />
);

const multiDocumentRuntimePresentationFor = (
  graphRevision: number,
  elements: CadElement[],
  importedElementId: string
): VscodeMultiDocumentCanvasRuntimePresentation => ({
  graphRevision,
  rootDocumentId: "file:///workspace/root.nui",
  rootSourceRevision: graphRevision,
  elements,
  evaluationLimitIndex: elements.length,


  layerSourceDocuments: [],
  moduleMaterialization: {
    instanceBaseGeometrySnapshots: [],
    originByRuntimeElementId: new Map([[importedElementId, {
      kind: "moduleBody",
      instancePath: ["use"]
    }]])
  }
});

const mockCanvasContext = () => ({
  arc: vi.fn(),
  bezierCurveTo: vi.fn(),
  beginPath: vi.fn(),
  clearRect: vi.fn(),
  closePath: vi.fn(),
  drawImage: vi.fn(),
  fill: vi.fn(),
  fillRect: vi.fn(),
  fillText: vi.fn(),
  lineTo: vi.fn(),
  measureText: vi.fn(() => ({ width: 0 })),
  moveTo: vi.fn(),
  restore: vi.fn(),
  save: vi.fn(),
  setLineDash: vi.fn(),
  setTransform: vi.fn(),
  stroke: vi.fn()
});

const selectedCopyProofFor = (messages: readonly [CanvasReferenceCopyFromWebview][], id: string) =>
  messages.map(([message]) => message).reverse().find(
    (message): message is Extract<CanvasReferenceCopyFromWebview, {
      type: "canvasReferenceCopyProof"; identity: CanvasReferenceCopyIdentity;
    }> => message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === id
  );

const selectedPointCount = (container: HTMLElement) =>
  container.querySelectorAll(".overlay-selected-point").length;
const selectedGlowCount = (container: HTMLElement) =>
  container.querySelectorAll(".overlay-selected-point-glow").length;

const clickFirstPoint = (container: HTMLElement) => {
  const viewport = container.querySelector<HTMLDivElement>(".canvas-viewport");
  const point = container.querySelector<SVGCircleElement>(".overlay-draggable-point");
  if (!viewport || !point) throw new Error("Expected Canvas viewport and point overlay");
  const clientX = Number(point.getAttribute("cx"));
  const clientY = Number(point.getAttribute("cy"));
  fireEvent.pointerDown(viewport, {
    button: 0,
    buttons: 1,
    clientX,
    clientY,
    pointerId: 1
  });
  fireEvent.pointerUp(viewport, {
    buttons: 0,
    clientX,
    clientY,
    pointerId: 1
  });
};

const renderedLineMidpoint = (line: SVGLineElement) => ({
  clientX: (Number(line.getAttribute("x1")) + Number(line.getAttribute("x2"))) / 2,
  clientY: (Number(line.getAttribute("y1")) + Number(line.getAttribute("y2"))) / 2
});

const clickRenderedGeometry = (
  target: Element,
  coordinates: { clientX: number; clientY: number; shiftKey?: boolean; metaKey?: boolean },
  pointerId = 1
) => {
  fireEvent.pointerDown(target, {
    button: 0,
    buttons: 1,
    ...coordinates,
    pointerId
  });
  fireEvent.pointerUp(target, {
    buttons: 0,
    ...coordinates,
    pointerId
  });
};

describe("VSCodeDrawingCanvas transient invalid-source selection presentation", () => {
  beforeEach(() => {
    pickApi.postMessage.mockClear();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      value: 500
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      value: 400
    });
    HTMLElement.prototype.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 500,
      bottom: 400,
      width: 500,
      height: 400,
      toJSON: () => ({})
    }));
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockCanvasContext() as unknown as CanvasRenderingContext2D
    );

    class ResizeObserverMock {
      private callback: ResizeObserverCallback;

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }

      observe(target: Element) {
        this.callback([{ target } as ResizeObserverEntry], this);
      }

      disconnect() {
        return undefined;
      }

      unobserve() {
        return undefined;
      }
    }

    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  it("#2161 adds and toggles a generated hit through normal Canvas pointer gestures", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: -25, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: i * 24, y: 20)",
      "}",
      "point B = coordinate(x: 30, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    expect(doc.currentCompiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const evaluation = evaluateElementsReference(doc.elements, buildEvaluationOptions({
      compiledDocument: doc.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const a = doc.elements.find(element => element.name === "A")!.id;
    const b = doc.elements.find(element => element.name === "B")!.id;
    const mark = evaluation.forGroupGeneratedRows?.find(row => row.occurrencePath[0]?.iterationIndex === 0);
    if (!mark) throw new Error("Expected ordinal 0 to have a generated occurrence");
    expect(evaluation.computedGeometry.get(mark.generatedElementId)).toMatchObject({ kind: "point", x: 0, y: 20 });
    const ui = useCadUiStore.getState();
    ui.setShowCanvasPoints(true);
    ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 5 });
    const state = evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision);
    const view = render(renderCurrent(evaluation, state));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const click = (x: number, y: number, pointerId: number, modifier?: "shiftKey" | "metaKey") => {
      const p = worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      clickRenderedGeometry(viewport, { clientX: p.x, clientY: p.y, ...(modifier ? { [modifier]: true } : {}) }, pointerId);
    };
    click(-25, 0, 1);
    click(0, 20, 2, "shiftKey");
    click(30, 0, 3, "shiftKey");
    expect(useCadUiStore.getState().selectionSubject).toMatchObject({
      kind: "canvas",
      canvasMembers: [{ elementId: a }, { generatedElementId: mark.generatedElementId }, { elementId: b }],
      canvasPrimaryId: b
    });
    click(0, 20, 4, "metaKey");
    expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
    expect(useCadUiStore.getState().selectedElementIds).toEqual([a, b]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("#2102 labels each generated line with its selected Copy Reference root", async () => {
    const source = [
      "nui 1",
      "for k in range(min: -100, max: 100, step: 100) {",
      "  line Mark = segment(start: (k, 0), end: (k, 30))",
      "}"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    expect(doc.currentCompiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const evaluation = evaluateElementsReference(doc.elements, buildEvaluationOptions({
      compiledDocument: doc.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const lines = [...evaluation.computedGeometry.values()].flatMap(geometry => geometry.kind === "line"
      ? [geometry] : []).sort((a, b) => a.start.x - b.start.x);
    expect(lines.map(line => [line.start.x, line.start.y, line.end.x, line.end.y]))
      .toEqual([[-100, 0, -100, 30], [0, 0, 0, 30], [100, 0, 100, 30]]);
    const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
    const ui = useCadUiStore.getState();
    ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 2 });
    ui.setShowCanvasGeometryNames(true);
    const graphIdentity = { hostDocumentUri: "file:///root.nui", graphRevision: 9, sourceRevision: 29 };
    const show = (identity: typeof graphIdentity | null = null, associated = false, isStale = false) => <VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision, { isStale })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      documentVersion={5}
      hostRootDocumentId="file:///root.nui"
      feedbackGraphIdentity={identity}
      verifiedLocalFrameGraphAssociation={associated ? { normalizedSource: source, graphIdentity } : null}
      surfaceFeedbackIncarnationId="canvas-incarnation"
      postCanonicalSourceText={vi.fn()}
      postCanvasReferenceCopy={post}
      isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
      currentReferencePickAuthorityFor={() => null}
    />;
    const resolveRoots = vi.spyOn(referenceCandidates, "generatedCanvasReferenceRoots");
    try {
      const view = render(show());
      expect(resolveRoots).toHaveBeenCalledTimes(1);
      const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      for (const [ordinal, line] of lines.entries()) {
        const point = worldToScreen(
          { x: line.start.x, y: 15 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport
        );
        clickRenderedGeometry(viewport, { clientX: point.x, clientY: point.y }, 100 + ordinal);
        const root = `Mark[${ordinal}]`;
        await waitFor(() => expect(post.mock.calls.some(([message]) =>
          message.type === "canvasReferenceCopyProof" && message.identity !== null && message.identity.runtimeElementId === line.elementId &&
          message.localLeaves?.some(leaf => leaf.sourceText === root)
        )).toBe(true));
        const label = [...view.container.querySelectorAll<SVGTextElement>("[data-element-identity]")]
          .find(node => node.dataset.elementIdentity === line.elementId);
        expect.soft(label?.textContent).toBe(root);
      }
      act(() => ui.setCanvasViewport({ panX: 11, panY: 8, zoom: 3 }));
      act(() => ui.setShowCanvasGeometryNames(false));
      act(() => ui.setShowCanvasGeometryNames(true));
      fireEvent.pointerMove(viewport, { clientX: 250, clientY: 180, pointerId: 999, buttons: 0 });
      expect(resolveRoots).toHaveBeenCalledTimes(1);
      const names = () => lines.map(line => [...view.container.querySelectorAll<SVGTextElement>("[data-element-identity]")]
        .find(node => node.dataset.elementIdentity === line.elementId)?.textContent);
      view.rerender(show(graphIdentity, true));
      expect(names()).toEqual(["Mark[0]", "Mark[1]", "Mark[2]"]);
      view.rerender(show(graphIdentity));
      expect(names()).toEqual(["[k=-100] Mark", "[k=0] Mark", "[k=100] Mark"]);
      view.rerender(show(null, false, true));
      const computedNames = ["[k=-100] Mark", "[k=0] Mark", "[k=100] Mark"];
      expect(names()).toEqual(computedNames);
      view.rerender(show());
      expect(names()).toEqual(["Mark[0]", "Mark[1]", "Mark[2]"]);
      act(() => useCadDocumentStore.setState({ previewElements: [...doc.elements] }));
      expect(names()).toEqual(computedNames);
      act(() => useCadDocumentStore.setState({ previewElements: null }));
      expect(names()).toEqual(["Mark[0]", "Mark[1]", "Mark[2]"]);
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
    } finally {
      resolveRoots.mockRestore();
    }
  });


  it.each(["full", "root-only"] as const)(
    "#2102 carries compiled roots through the %s graph without rebuilding the Webview namespace",
    async mode => {
      const uri = "file:///workspace/2102.nui";
      const dependencyUri = "file:///workspace/dep.nui";
      const rootId = documentIdFromHost(uri);
      const sourceRevision = 17;
      const graphRevision = 43;
      const source = [
        "nui 1",
        'import "./dep.nui" as dep',
        ...(mode === "full" ? ["instance I = dep::Sample()"]
          : ["const settings: dep::Config = dep::Config(width: 20)", "const w: number = settings.width"]),
        "for k in range(min: 0, max: 2, step: 1) {",
        `  line Mark = segment(start: (k * 20, 0), end: (k * 20, ${mode === "full" ? "20" : "w"}))`,
        "}"
      ].join("\n");
      const dependency = mode === "full" ? [
        "nui 1",
        "export module Sample() {",
        "  point Anchor = coordinate(x: 55, y: 52)",
        "  for k in range(min: 0, max: 1, step: 1) {",
        "    line Private = segment(start: (0, 50), end: (0, 60))",
        "  }", "}"
      ].join("\n") : "nui 1\nexport record Config(width: number)";
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision },
        declarationContributors: [moduleDeclarationContributor],
        loader: { async loadSavedDependency(_importer, path) {
          return path === "./dep.nui" ? {
            status: "loaded",
            snapshot: {
              kind: "dependency-saved", documentId: documentIdFromHost(dependencyUri),
              savedSourceFingerprint: savedSourceFingerprintFromHost(`sha256:2102-${mode}`),
              normalizedSource: dependency
            }
          } : { status: "failed", reason: "missing" };
        } }
      });
      expect(graph.valid).toBe(true);
      const root = graph.nodes.get(rootId)!;
      const semantics = analyzeMultiDocumentModuleSemantics(graph);
      expect(semantics.diagnostics).toEqual([]);
      const compiled = compileDslDocument(source, {
        preparsed: root.artifact.parsed,
        assignedStatementIds: root.artifact.statementIdByStatementIndex,
        sourceRevision,
        moduleRuntimeContext: createModuleRuntimeContext(graph, semantics)
      });
      expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("Expected current graph document");
      const snapshot = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision });
      if (!snapshot) throw new Error("Expected runtime snapshot");
      expect(Boolean(snapshot.rootOnly)).toBe(mode === "root-only");
      const presentation = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot)));
      const template = compiled.document.elements.find(item => item.name === "Mark")!;
      expect(template.type).toBe("line");
      expect([...presentation.generatedReferenceRoots?.keys() ?? []]).toEqual([template.id]);
      const rootProof = presentation.generatedReferenceRoots!.get(template.id)!;
      expect(rootProof.reference.base).toBe("Mark");
      expect(presentation.sourceEditing?.compiled.sourceLexicalNamespace?.namespaceTransition).toBe(true);
      expect(presentation.sourceEditing?.compiled.sourceLexicalNamespace?.allDeclarations.map(d=>[d.kind,d.name,d.statementId]))
        .toEqual(root.artifact.sourceLexicalNamespace.allDeclarations.map(d=>[d.kind,d.name,d.statementId]));
      const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: undefined
      }));
      expect(evaluation.errors).toEqual([]);
      const occurrences = evaluation.forGroupGeneratedRows!.filter(row => row.templateElementId === template.id);
      expect(occurrences).toHaveLength(3);
      expect(occurrences.map(row => evaluation.computedGeometry.get(row.generatedElementId)))
        .toEqual([0, 20, 40].map(x => expect.objectContaining({ kind: "line", start: expect.objectContaining({x, y: 0}) })));
      useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
      useCadUiStore.getState().setShowCanvasGeometryNames(true);
      const state = evaluationState(evaluation, graphRevision, graphRevision);
      const requestId = 83;
      const canvasRef = createRef<VSCodeDrawingCanvasHandle>();
      const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
      const publishGenerated = vi.fn((draft: CanvasGeneratedSelectionDraft | null) =>
        draft && { ...draft, generation: 1 });
      useCadUiStore.getState().setCanvasViewport({ panX: 0, panY: 0, zoom: 4 });
      const renderGraph = (runtime: VscodeMultiDocumentCanvasRuntimePresentation, frameSourceRevision = sourceRevision) =>
        <VSCodeDrawingCanvas
          ref={canvasRef}
          evaluation={evaluation}
          evaluationState={state}
          canvasFocusRef={createRef<HTMLDivElement>()}
          documentVersion={5}
          hostRootDocumentId={uri}
          feedbackGraphIdentity={{ hostDocumentUri: uri, graphRevision, sourceRevision: frameSourceRevision }}
          multiDocumentRuntimePresentation={runtime}
          surfaceFeedbackIncarnationId="2102-graph-test"
          publishGeneratedSelection={publishGenerated}
          canvasReferenceCopyEvaluationRequestId={requestId}
          postCanvasReferenceCopy={post}
          isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
          postCanonicalSourceText={vi.fn()}
          currentReferencePickAuthorityFor={() => null}
        />;
      const view = render(renderGraph(presentation));
      const label = (id: string) => [...view.container.querySelectorAll<SVGTextElement>("[data-element-identity]")]
        .find(node => node.dataset.elementIdentity === id)?.textContent;
      const roots = () => occurrences.map(row => label(row.generatedElementId));
      expect(roots()).toEqual(["Mark[0]", "Mark[1]", "Mark[2]"]);
      const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      const clickAt = (x: number, y: number, pointer: number) => {
        const pt = worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        clickRenderedGeometry(viewport, { clientX: pt.x, clientY: pt.y }, pointer);
      };
      const elements = compiled.document.elements;
      const eligibleOccurrences = canvasGeneratedSelectionEligibility(
        { elements, evaluation, showCanvasPoints: true },
        indexGeneratedCanvasSelection({ elements, evaluation, frame: {} })
      );
      const statementId = compiled.statementMap.statementIdByStatementIndex?.get(
        compiled.statementMap.byElementId.get(template.id)!.statementIndex
      );
      expect(statementId).toBeTruthy();
      for (const [ordinal, row] of occurrences.entries()) {
        clickAt(ordinal * 20, 10, 210 + ordinal);
        await waitFor(() => expect(selectedCopyProofFor(post.mock.calls, row.generatedElementId)).toBeDefined());
        const request = selectedCopyProofFor(post.mock.calls, row.generatedElementId)!;
        expect(request.localLeaves).toBeUndefined();
        expect(request.graphPrivateTemplateId).toBeUndefined();
        expect(validCanvasReferenceCopyGeneratedIdentity(request.identity)).toBe(true);
        expect(request.identity).toMatchObject({
          runtimeElementId: row.generatedElementId, normalizedSource: source,
          graph: { rootDocumentId: uri, graphRevision, sourceRevision, evaluationRequestId: requestId,
            sourceDocumentId: uri, sourceStatementId: statementId, instancePath: [] },
          generated: { sourceDocumentId: uri, sourceRevision, sourceStatementId: statementId,
            templateElementId: template.id, ordinal, occurrencePath: row.occurrencePath,
            evaluationRequestRevision: graphRevision }
        });
        // Cross the current Host seam with the actual posted identity and
        // unrehydrated compiler proof, using the same production leaf builder.
        const candidate = referenceCandidates.referencePickCandidateForSelectedGeneratedOccurrence({
          compiled, evaluation, selectedElementId: request.identity.runtimeElementId,
          eligibleOccurrences, stagedAuthoredMembers: true
        });
        expect(candidate?.identity.generated).toEqual({ templateElementId: template.id, ordinal, occurrencePath: row.occurrencePath });
        expect(candidate?.identity).toMatchObject({ sourceDocumentId: uri, sourceStatementId: statementId });
        const leaves = canvasReferenceCopyLeavesForCandidate(candidate, true);
        const literal = `Mark[${ordinal}]`;
        expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
          literal, `${literal}#start`, `${literal}#length`
        ]));
        expect(label(row.generatedElementId)).toBe(literal);
        act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
          type: "canvasReferenceCopyProofResult", generation: request.generation, leaves
        }));
        act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
          type: "canvasReferenceCopyOpen", requestId: 300 + ordinal, generation: request.generation
        }));
        expect(screen.getByRole("tree")).toHaveTextContent(literal);
        fireEvent.keyDown(screen.getByRole("tree"), { key: "Escape" });
      }
      if (mode === "full") {
        const privateRows = evaluation.forGroupGeneratedRows!.filter(row => row.templateElementId !== template.id);
        expect(privateRows).toHaveLength(2);
        expect(privateRows.map(row => label(row.generatedElementId))).toEqual(["[k=0] Private", "[k=1] Private"]);
        const row = privateRows[0]!;
        clickAt(0, 55, 220);
        const menu = viewport.querySelector(".canvas-overlap-candidate-menu--ordinary");
        const option = [...menu?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []]
          .find(node => node.id === `canvas-overlap-candidate-${row.generatedElementId}`);
        expect(option).toBeDefined();
        fireEvent.click(option!);
        await waitFor(() => expect(selectedCopyProofFor(post.mock.calls, row.generatedElementId)).toBeDefined());
        const request = selectedCopyProofFor(post.mock.calls, row.generatedElementId)!;
        expect(request.graphPrivateTemplateId).toBe(row.templateElementId);
        expect(request.identity.generated).toBeUndefined();
        expect(request.localLeaves).toBeUndefined();
        const native = publishGenerated.mock.results.map(result => result.value as CanvasGeneratedSelectionProof | null)
          .reverse().find(proof => proof?.generatedElementId === row.generatedElementId);
        expect(native && validCanvasGeneratedSelectionProof(native)).toBe(true);
        expect(native).toMatchObject({
          generatedElementId: request.identity.runtimeElementId, templateElementId: request.graphPrivateTemplateId,
          graph: { rootDocumentId: uri, graphRevision, sourceRevision, evaluationRequestId: requestId }
        });
        const owner = compiled.moduleMaterialization?.originByRuntimeElementId.get(row.templateElementId);
        expect(owner?.kind).toBe("moduleBody");
        expect(request.identity.graph).toMatchObject({
          rootDocumentId: uri, graphRevision, sourceRevision, evaluationRequestId: requestId,
          sourceDocumentId: dependencyUri, sourceStatementId: owner?.sourceStatementId, instancePath: owner?.instancePath
        });
        expect(isPrivateModuleReferenceOrigin(row.templateElementId, {
          moduleMaterialization: compiled.moduleMaterialization,
          moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
          moduleRuntimeContext: compiled.moduleRuntimeContext
        })).toBe(true);
        const candidate = referenceCandidates.referencePickCandidateForSelectedGeneratedOccurrence({
          compiled, evaluation, selectedElementId: request.identity.runtimeElementId, eligibleOccurrences
        });
        expect(candidate).toBeNull();
        act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
          type: "canvasReferenceCopyProofResult", generation: request.generation, leaves: [], privateModule: true
        }));
        expect(screen.queryByRole("tree")).toBeNull();
      }
      const computed = ["[k=0] Mark", "[k=1] Mark", "[k=2] Mark"];
      const mismatched = new Map([[template.id, { ...rootProof, sourceStatementId: "different-statement" }]]);
      view.rerender(renderGraph({ ...presentation, generatedReferenceRoots: mismatched }));
      expect(roots()).toEqual(computed);
      view.rerender(renderGraph({ ...presentation, generatedReferenceRoots: undefined }));
      expect(roots()).toEqual(computed);
      view.rerender(renderGraph(presentation, sourceRevision + 1));
      expect(roots()).toEqual(computed);
      view.rerender(renderGraph(presentation));
      expect(roots()).toEqual(["Mark[0]", "Mark[1]", "Mark[2]"]);
    }
  );


  it("#2055 labels each current nested generated Point by identity without changing selection", async () => {
    const source = [
      "nui 1",
      "point First = coordinate(x: -5, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)",
      "  }",
      "}",
      "point Last = coordinate(x: 16, y: 0)",
      "line Guide = segment(start: First, end: Last)"
    ].join("\n");
    const store = useCadDocumentStore.getState();
    store.replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    expect(doc.currentCompiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const evaluation = evaluateElementsReference(doc.elements, buildEvaluationOptions({
      compiledDocument: doc.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const idsAtX = new Map((evaluation.forGroupGeneratedRows ?? []).map(row => {
      const point = evaluation.computedGeometry.get(row.generatedElementId);
      if (point?.kind !== "point") throw new Error("Expected generated point geometry");
      expect(point.y).toBe(5);
      return [point.x, row.generatedElementId] as const;
    }));
    expect(evaluation.forGroupGeneratedRows).toHaveLength(4);
    expect([...idsAtX.keys()].sort((a, b) => a - b)).toEqual([0, 1, 10, 11]);
    expect(new Set(idsAtX.values()).size).toBe(4);
    const ui = useCadUiStore.getState();
    ui.setShowCanvasPoints(true);
    ui.setShowCanvasPointNames(true);
    ui.setShowCanvasGeometryNames(false);
    const state = evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision);
    const postCopy = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
    const renderNested = (evaluated: EvaluationResult, frame: EvaluationEngineState) =>
      <VSCodeDrawingCanvas
        evaluation={evaluated}
        evaluationState={frame}
        canvasFocusRef={createRef<HTMLDivElement>()}
        documentVersion={5}
        hostRootDocumentId="file:///nested.nui"
        surfaceFeedbackIncarnationId="2102-nested-test"
        postCanonicalSourceText={vi.fn()}
        postCanvasReferenceCopy={postCopy}
        isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
        currentReferencePickAuthorityFor={() => null}
      />;
    const view = render(renderNested(evaluation, state));
    const labels = () => Array.from(view.container.querySelectorAll<SVGTextElement>("[data-element-identity]"));
    const labelFor = (id: string) => labels().find(label => label.getAttribute("data-element-identity") === id);
    const generatedLabels = () => labels().filter(label => [...idsAtX.values()].includes(label.dataset.elementIdentity!));
    const assertAnchors = () => {
      for (const [x, name] of [[0, "P[0]"], [1, "P[1]"], [10, "P[2]"], [11, "P[3]"]] as const) {
        const label = labelFor(idsAtX.get(x)!);
        const anchor = worldToScreen({ x, y: 5 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        expect(label).toHaveTextContent(name);
        expect(Number(label?.getAttribute("x"))).toBeCloseTo(anchor.x + 8);
        expect(Number(label?.getAttribute("y"))).toBeCloseTo(anchor.y - 8);
        expect(label?.style.fontSize).toBe("12px");
        expect(label?.style.pointerEvents).toBe("none");
      }
    };
    const generatedProof = () => useCadUiStore.getState().generatedCanvasSelectionEligibility;
    expect([...generatedProof()?.keys() ?? []].sort()).toEqual([...idsAtX.values()].sort());
    expect(useCadUiStore.getState().selectionSubject.kind).not.toBe("generated");
    expect(labels().filter(label => !generatedLabels().includes(label)).map(label => label.textContent).sort()).toEqual(["First", "Last"]);
    // Base RED: the real VSCodeDrawingCanvas/DrawingCanvas/CanvasOverlay path
    // publishes all four eligible occurrences but drops their identity labels.
    expect(generatedLabels()).toHaveLength(4);
    expect(labels()).toHaveLength(6);
    assertAnchors();
    const nestedViewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 20 }));
    for (const [ordinal, x] of [0, 1, 10, 11].entries()) {
      const id = idsAtX.get(x)!;
      const screenPoint = worldToScreen({ x, y: 5 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      clickRenderedGeometry(nestedViewport, { clientX: screenPoint.x, clientY: screenPoint.y }, 250 + ordinal);
      await waitFor(() => expect(selectedCopyProofFor(postCopy.mock.calls, id)).toBeDefined());
      const proof = selectedCopyProofFor(postCopy.mock.calls, id)!;
      expect(proof.identity.generated).toMatchObject({ ordinal, occurrencePath: evaluation.forGroupGeneratedRows!
        .find(row => row.generatedElementId === id)!.occurrencePath });
      expect(proof.localLeaves?.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
        `P[${ordinal}]`, `P[${ordinal}]#x`, `P[${ordinal}]#y`
      ]));
      expect(labelFor(id)?.textContent).toBe(`P[${ordinal}]`);
    }
    act(() => ui.setSelectedElementId(null));
    act(() => ui.setCanvasViewport({ panX: 31, panY: -15, zoom: 12 }));
    assertAnchors();
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const hoverAt = (x: number, y: number, pointerId: number) => {
      const point = worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      fireEvent.pointerMove(viewport, { clientX: point.x, clientY: point.y, pointerId, buttons: 0 });
    };
    act(() => ui.setShowCanvasGeometryNames(true));
    expect(labels().filter(label => !generatedLabels().includes(label)).map(label => label.textContent).sort()).toEqual(["First", "Guide", "Last"]);
    act(() => ui.setShowCanvasPointNames(false));
    expect(labels().map(label => label.textContent)).toEqual(["Guide"]);

    const p = worldToScreen({ x: 0, y: 5 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    hoverAt(0, 5, 1);
    await waitFor(() => expect(labelFor(idsAtX.get(0)!)).toHaveClass("overlay-element-identity-hovered"));
    clickRenderedGeometry(viewport, { clientX: p.x, clientY: p.y });
    expect(labelFor(idsAtX.get(0)!)).toHaveClass("overlay-element-identity-primary-selected");

    // The anchored primary name must not be repeated among the overlap names.
    act(() => ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 4 }));
    hoverAt(0.5, 5, 2);
    const hoverMenu = () => view.container.querySelector(".canvas-hover-identity-candidate-menu");
    const popupNames = () => Array.from(hoverMenu()?.querySelectorAll("strong") ?? [], option => option.textContent);
    await waitFor(() => expect(popupNames()).toEqual(["P[1]"]));
    const midpoint = worldToScreen({ x: 0.5, y: 5 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    clickRenderedGeometry(viewport, { clientX: midpoint.x, clientY: midpoint.y }, 85);
    const overlapMenu = () => viewport.querySelector(".canvas-overlap-candidate-menu--ordinary");
    const options = [...overlapMenu()?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []];
    expect(options.map(option => option.querySelector("strong")?.textContent).sort()).toEqual(["P[0]", "P[1]"]);
    fireEvent.keyDown(options[0]!, { key: "ArrowDown" });
    fireEvent.keyDown(options[0]!, { key: "Escape" });
    expect(overlapMenu()).toBeNull();
    expect(useCadUiStore.getState().selectionSubject).toMatchObject({
      kind: "generated", generatedElementId: idsAtX.get(0)
    });
    expect(generatedLabels()).toHaveLength(1);
    expect(labelFor(idsAtX.get(0)!)).toHaveClass("overlay-element-identity-primary-selected");
    act(() => ui.setShowCanvasPointNames(true));
    expect(generatedLabels()).toHaveLength(4);
    act(() => ui.setShowCanvasPoints(false));
    expect(generatedLabels()).toHaveLength(0);
    expect(generatedProof()?.size ?? 0).toBe(0);
    act(() => ui.setShowCanvasPoints(true));
    expect(generatedLabels()).toHaveLength(4);

    // Overlap uses the existing hover popup only while names are not persistent.
    act(() => ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 4 }));
    act(() => ui.setShowCanvasPointNames(false));
    hoverAt(0.5, 5, 3);
    await waitFor(() => expect(hoverMenu()?.querySelectorAll('[role="option"]')).toHaveLength(2));
    expect(generatedLabels()).toHaveLength(0);
    act(() => ui.setShowCanvasPointNames(true));
    expect(hoverMenu()).toBeNull();
    expect(generatedLabels()).toHaveLength(4);

    const survivorNames = () => [1, 10, 11].map(x => labelFor(idsAtX.get(x)!)?.textContent);
    const [first, ...remaining] = evaluation.forGroupGeneratedRows!;
    expect(first?.generatedElementId).toBe(idsAtX.get(0));
    const ambiguous = { ...evaluation, forGroupGeneratedRows: [first!, ...remaining, { ...first!, iterationIndex: 999 }] };
    view.rerender(renderNested(ambiguous, evaluationState(ambiguous, doc.compiledDocumentRevision, state.evaluationRequestRevision + 1)));
    expect(labelFor(first!.generatedElementId)).toBeUndefined();
    expect(generatedLabels()).toHaveLength(3);
    expect(survivorNames()).toEqual(["P[1]", "P[2]", "P[3]"]);
    const firstId = first!.generatedElementId;
    const visible = new Set(evaluation.effectiveVisibleElementIds);
    const enabled = new Set(evaluation.effectiveEnabledElementIds);
    const computedGeometry = new Map(evaluation.computedGeometry);
    visible.delete(firstId);
    enabled.delete(firstId);
    computedGeometry.delete(firstId);
    const invalidVariants = [
      { effectiveVisibleElementIds: visible },
      { effectiveEnabledElementIds: enabled },
      { conditionInactiveElementIds: new Set([firstId]) },
      { computedGeometry },
      { forGroupGeneratedRows: remaining }
    ];
    invalidVariants.forEach((override, index) => {
      const invalid = { ...evaluation, ...override };
      view.rerender(renderNested(invalid, evaluationState(invalid, doc.compiledDocumentRevision, state.evaluationRequestRevision + 2 + index)));
      expect(labelFor(firstId)).toBeUndefined();
      expect(generatedLabels()).toHaveLength(3);
      expect(survivorNames()).toEqual(index === 4 ? ["P[0]", "P[1]", "P[2]"] : ["P[1]", "P[2]", "P[3]"]);
    });
    act(() => useCadDocumentStore.setState({ previewElements: [...doc.elements] }));
    expect(generatedLabels()).toHaveLength(0);
    act(() => useCadDocumentStore.setState({ previewElements: null }));
    const stale = { ...state, evaluationRequestRevision: state.evaluationRequestRevision + 7, isStale: true };
    view.rerender(renderNested(evaluation, stale));
    expect(generatedLabels()).toHaveLength(0);
    expect(generatedProof()?.size ?? 0).toBe(0);
    view.rerender(renderNested(evaluation, { ...state, evaluationRequestRevision: state.evaluationRequestRevision + 8 }));
    expect(generatedLabels()).toHaveLength(4);
    assertAnchors();
    const after = useCadDocumentStore.getState();
    expect(after.sourceText).toBe(doc.sourceText);
    expect(after.past).toBe(doc.past);

    const presentSource = (next: string) => {
      act(() => store.replaceTextDocument(next, { currentFilePath: null, dirtySinceSave: false }));
      const current = useCadDocumentStore.getState();
      expect(current.currentCompiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      const evaluated = evaluateElementsReference(current.elements, buildEvaluationOptions({
        compiledDocument: current.doc, evaluationLimitIndex: undefined
      }));
      expect(evaluated.errors).toEqual([]);
      view.rerender(renderNested(evaluated, evaluationState(evaluated, current.compiledDocumentRevision, current.compiledDocumentRevision)));
      return evaluated;
    };
    const layerSource = source.replace("nui 1", "nui 1\nlayer marks")
      .replace("point P = ", "point P in marks = ").replace("i * 10", "i * 12");
    const hiddenEvaluation=presentSource(layerSource);
    const hiddenCompiled=useCadDocumentStore.getState().doc;
    const hiddenLayer=projectCanvasLayerPresentation({compiledDocument:hiddenCompiled,elements:hiddenCompiled.document.elements,evaluation:hiddenEvaluation}).layers.find(row=>row.name==="marks");
    if(!hiddenLayer)throw Error("missing generated point layer");
    act(()=>useCadUiStore.getState().toggleCanvasLayerVisibility(hiddenLayer.id));
    const hiddenState=useCadDocumentStore.getState();
    view.rerender(renderNested(hiddenEvaluation,evaluationState(hiddenEvaluation,hiddenState.compiledDocumentRevision,hiddenState.compiledDocumentRevision)));
    expect(generatedProof()?.size ?? 0).toBe(0);
    expect(labels().map(label => label.textContent).sort()).toEqual(["First", "Guide", "Last"]);
    act(()=>useCadUiStore.getState().resetCanvasLayerVisibility());
    const recovered = presentSource(layerSource);
    const recoveredRows = recovered.forGroupGeneratedRows!;
    expect(recoveredRows).toHaveLength(4);
    expect(recoveredRows.map(row => recovered.computedGeometry.get(row.generatedElementId))
      .map(point => point?.kind === "point" ? point.x : null).sort((x, y) => Number(x) - Number(y))).toEqual([0, 1, 12, 13]);
    for (const row of recoveredRows) {
      const point = recovered.computedGeometry.get(row.generatedElementId);
      if (point?.kind !== "point") throw new Error("Expected recovered point geometry");
      const anchor = worldToScreen(point, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      expect(Number(labelFor(row.generatedElementId)?.getAttribute("x"))).toBeCloseTo(anchor.x + 8);
    }
    const toggleLayer = () => fireEvent.click(screen.getByRole("checkbox", { name: "Show layer marks" }));
    toggleLayer();
    expect(generatedProof()?.size ?? 0).toBe(0);
    expect(labels().map(label => label.textContent).sort()).toEqual(["First", "Guide", "Last"]);
    toggleLayer();
    expect(generatedProof()?.size).toBe(4);
    expect(labels()).toHaveLength(7);
  });

  it.each([
    { mode: "browse", graph: false },
    { mode: "target-bound", graph: false },
    { mode: "browse", graph: true },
    { mode: "target-bound", graph: true },
    { mode: "target-bound", graph: "local" }
  ] as const)("cancels ordinary overlap before publishing a $mode Pick (graph=$graph)", ({ mode, graph }) => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point C = coordinate(x: 60, y: 0)",
      ...(graph==="local"?["layer secret", "point Secret in secret = coordinate(x: 0, y: 0)"]:[]),
      "line AC = segment(start: A, end: C)"
    ].join("\n");
    const postCanonicalSourceText = vi.fn();
    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true
    });
    const { elements, doc, compiledDocumentRevision, currentSourceRevision } = useCadDocumentStore.getState();
    const idOf = (name: string) => elements.find(element => element.name === name)!.id;
    const before = {
      selectedElementId: idOf("C"),
      selectedElementIds: [idOf("C")],
      selectionAnchorElementId: idOf("C")
    };
    const evaluation = evaluateElements(elements);
    const documentUri = "file:///workspace/root.nui";
    const runtimePresentation: VscodeMultiDocumentCanvasRuntimePresentation | undefined = graph===true ? {
      graphRevision: compiledDocumentRevision,
      rootDocumentId: documentUri,
      rootSourceRevision: currentSourceRevision,
      elements,
      evaluationLimitIndex: elements.length,


      layerSourceDocuments: [],
      moduleMaterialization: { instanceBaseGeometrySnapshots: [], originByRuntimeElementId: new Map() }
    } : undefined;
    const localGraph=graph==="local"?{hostDocumentUri:documentUri,graphRevision:compiledDocumentRevision+9,sourceRevision:currentSourceRevision+11}:undefined;
    const hostCompiled=localGraph?(()=>{
      const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:localGraph.sourceRevision},true);
      return compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"host-distinct-"+i])),stagedRootScalarReferenceRoles:true});
    })():doc;
    if(!isLastGoodDslDocument(hostCompiled))throw Error("Expected current Host compile");
    if(localGraph)expect(hostCompiled.document.elements.map(e=>e.id)).not.toEqual(elements.map(e=>e.id));
    const hostEvaluation=localGraph?evaluateElements(hostCompiled.document!.elements,buildEvaluationOptions({compiledDocument:hostCompiled,evaluationLimitIndex:undefined})):evaluation;
    const canvas = (
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={evaluationState(evaluation, compiledDocumentRevision, compiledDocumentRevision)}
        canvasFocusRef={createRef()}
        multiDocumentRuntimePresentation={runtimePresentation}
        {...(localGraph ? {hostRootDocumentId:documentUri,documentVersion:7,feedbackGraphIdentity:localGraph,
          verifiedLocalFrameGraphAssociation:{normalizedSource:source,graphIdentity:localGraph}} : {})}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => ({ documentVersion: 7, normalizedSource: source })}
      />
    );
    const view = render(canvas);
    if(localGraph)fireEvent.click(screen.getByRole("checkbox",{name:"Show layer secret"}));
    act(() => useCadUiStore.getState().applySelection(elements, before));
    expect(useCadUiStore.getState().selectedElementId).toBe(idOf("C"));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const ordinaryMenu = () => viewport.querySelector('[id^="canvas-overlap-candidate-"]');
    const pickMenu = () => viewport.querySelector('[data-reference-pick-ui="true"] :is([role="listbox"], [role="tree"])');
    const { x, y } = worldToScreen({ x: 0, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    const coordinates = { clientX: x, clientY: y };
    clickRenderedGeometry(viewport, coordinates);
    expect(ordinaryMenu()).toBeInTheDocument();
    const initial = useCadUiStore.getState().selectedElementId;
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    const selected = useCadUiStore.getState().selectedElementId;
    expect(new Set([initial, selected])).toEqual(new Set([idOf("A"), idOf("B")]));
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);

    const position = source.indexOf("start: A") + "start: ".length;
    const target = queryDslReferencePickTarget({
      source: { normalizedSource: source, sourceRevision: localGraph?.sourceRevision??currentSourceRevision }, position,
      semantic: { sourceRevision: localGraph?.sourceRevision??currentSourceRevision, sourceText: source, compiled: hostCompiled }
    });
    if (!target) throw new Error("Expected a target at segment start");
    const request: VscodeReferencePickStartRequest = {
      type: "referencePickStartRequest", requestId: 44, documentUri,
      documentVersion: 7, mode, normalizedSourceOffset: position,
      targetProof: mode === "browse" ? null : referencePickTargetProofFor(source, target)
    };
    const dispatch = (data: VscodeReferencePickStartRequest) => {
      act(() => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    dispatch({ ...request, requestId: 43, documentVersion: 6 });
    expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 43, status: "stale" }));
    expect(ordinaryMenu()).toBeInTheDocument();
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);

    const assertStarted = (message: { status?: string }) => {
      expect(message.status).toBe("started");
      expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
      expect(useCadUiStore.getState()).toMatchObject(before);
    };
    if (localGraph) {
      // Local graph authority also enables the overlap-focus-watch channel.
      // The start assertion must observe the Pick result, not that UI event.
      pickApi.postMessage.mockImplementation(message => {
        if(message.type==="referencePickResult"&&message.requestId===44&&message.status==="started"){
          assertStarted(message);
          pickApi.postMessage.mockImplementation(()=>undefined);
        }
      });
    } else pickApi.postMessage.mockImplementationOnce(assertStarted);
    if (runtimePresentation||localGraph) {
      const graphSnapshot = projectReferencePickGraphSnapshot({
        request,evaluation:hostEvaluation,...(localGraph?{localCompletedFrame:true as const}:{}), semantic: {
          sourceDocumentUri: documentUri,
          rootDocumentId: runtimePresentation?.rootDocumentId??documentUri,
          documentVersion: request.documentVersion,
          graphRevision: runtimePresentation?.graphRevision??localGraph!.graphRevision,
          sourceRevision: localGraph?.sourceRevision??currentSourceRevision,
          sourceText: source,
          compiled:hostCompiled
        }
      });
      if (!graphSnapshot) throw new Error("Expected a host graph Pick snapshot");
      if(localGraph)expect(graphSnapshot.result.candidateReferences).toContainEqual({base:"Secret"});
      dispatch({ ...request, graphSnapshot });
    } else {
      dispatch(request);
    }
    expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 44, status: "started" }));
    expect(ordinaryMenu()).toBeNull();
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadUiStore.getState()).toMatchObject(before);

    fireEvent.pointerUp(viewport, { button: 0, ...coordinates, pointerId: 1 });
    clickRenderedGeometry(viewport, coordinates, 2);
    expect(pickMenu()).toBeInTheDocument();
    if(localGraph)expect(pickMenu()!.textContent).not.toContain("Secret");
    expect(ordinaryMenu()).toBeNull();
    if (mode === "browse") {
      expect(pickMenu()).toHaveAttribute("role", "tree");
      const tree = pickMenu()!;
      fireEvent.keyDown(tree, { key: "ArrowRight" });
      expect(tree.querySelector('[aria-level="2"]')).toBeInTheDocument();
      fireEvent.keyDown(tree, { key: "ArrowRight" });
      fireEvent.keyDown(tree, { key: "ArrowRight" });
      fireEvent.keyDown(tree, { key: "ArrowRight" });
      expect(tree.querySelector('[aria-selected="true"] small')).toHaveTextContent("AC#start#x");
      fireEvent.keyDown(tree, { key: "Enter" });
      expect(pickMenu()).toBeNull();
      expect(viewport).toHaveFocus();
      expect(screen.getByText("AC#start#x", { exact: true })).toBeInTheDocument();
      expect(pickApi.postMessage.mock.calls.map(([message]) => message.status)).toEqual(["stale", "started"]);
      fireEvent.click(screen.getByRole("button", { name: "参照をコピー" }));
      expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        requestId: 44, status: "copy", reference: { base: "AC" }, property: "startPoint.x"
      }));
      fireEvent.keyDown(viewport, { key: "Enter" });
      expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        requestId: 44, status: "explicit-edit", reference: { base: "AC" }, property: "startPoint.x"
      }));
      expect(useCadUiStore.getState()).toMatchObject(before);
      expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      clickRenderedGeometry(viewport, coordinates, 4);
      expect(pickMenu()).toBeInTheDocument();
    }
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(pickMenu()).toBeNull();
    if (mode === "target-bound") {
      clickRenderedGeometry(viewport, coordinates, 4);
      fireEvent.keyDown(viewport, { key: "Enter" });
      expect(pickMenu()).toBeNull();
      fireEvent.keyDown(viewport, { key: "Enter" });
      expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 44, status: "confirmed" }));
    } else {
      fireEvent.keyDown(viewport, { key: "Escape" });
      expect(pickApi.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 44, status: "canceled" }));
    }
    expect(ordinaryMenu()).toBeNull();
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    clickRenderedGeometry(viewport, coordinates, 3);
    expect(ordinaryMenu()).toBeInTheDocument();
  });

  it.each(["Escape", "focused row Escape", "blank pointer", "in-app focus", "viewport change", "outside context", "unmount"] as const)("#2057 cancels overlap on %s without recording history", (dismissal) => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point C = coordinate(x: 0, y: 0)",
      "point D = coordinate(x: 60, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    const d = doc.elements.find(element => element.name === "D")!.id;
    const baseline = { selectedElementId: d, selectedElementIds: [d], selectionAnchorElementId: d };
    const evaluation = evaluateElements(doc.elements);
    const view = render(<>
      {renderCurrent(evaluation, evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision))}
      <button type="button">Other surface</button>
    </>);
    act(() => useCadUiStore.getState().applySelection(doc.elements, baseline));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const overlap = () => viewport.querySelector('[id^="canvas-overlap-candidate-"]');
    const point = worldToScreen({ x: 0, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    clickRenderedGeometry(viewport, { clientX: point.x, clientY: point.y });
    expect(overlap()).toBeInTheDocument();
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(useCadUiStore.getState().selectedElementId).not.toBe(d);
    const before = useCadDocumentStore.getState();
    expect(before.selectionPast).toEqual([]);
    const dismiss = (pointerId: number) => {
      if (dismissal === "Escape" || dismissal === "focused row Escape") fireEvent.keyDown(viewport, { key: "Escape" });
      else clickRenderedGeometry(viewport, { clientX: 440, clientY: 340 }, pointerId);
    };
    if (dismissal === "focused row Escape") {
      const row = overlap() as HTMLButtonElement;
      act(() => row.focus());
      expect(row).toHaveFocus();
      expect(overlap()).toBeInTheDocument();
      fireEvent.keyDown(row, { key: "Escape" });
    } else if (dismissal === "in-app focus") {
      fireEvent.blur(window);
      expect(overlap()).toBeInTheDocument();
      act(() => screen.getByRole("button", { name: "Other surface" }).focus());
    } else if (dismissal === "viewport change") {
      const ui = useCadUiStore.getState();
      act(() => ui.setCanvasViewport({ ...ui.canvasViewport }));
      expect(overlap()).toBeInTheDocument();
      act(() => ui.setCanvasViewport({ ...ui.canvasViewport, panX: 20 }));
    } else if (dismissal === "outside context") {
      fireEvent.contextMenu(viewport, { button: 2, clientX: 440, clientY: 340 });
      expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
        webviewSection: "element", "nuinuiCAD.canvasHasSelection": true
      });
    } else if (dismissal === "unmount") {
      view.unmount();
    } else {
      dismiss(2);
    }
    if (dismissal !== "unmount") expect(overlap()).toBeNull();
    // Assert independently: Base commits the preview and pushes the D snapshot.
    expect.soft(useCadUiStore.getState()).toMatchObject(baseline);
    const after = useCadDocumentStore.getState();
    expect.soft(after.selectionPast).toBe(before.selectionPast);
    expect(after.selectionFuture).toBe(before.selectionFuture);
    expect(after.sourceText).toBe(source);
    if (dismissal === "Escape" || dismissal === "focused row Escape") {
      fireEvent.keyDown(viewport, { key: "Escape", repeat: true });
      expect(useCadUiStore.getState()).toMatchObject(baseline);
      expect(useCadDocumentStore.getState().selectionPast).toBe(before.selectionPast);
    }
    if (dismissal === "Escape" || dismissal === "focused row Escape" || dismissal === "blank pointer") {
      dismiss(3);
      expect(useCadUiStore.getState().selectedElementId).toBeNull();
    }
  });

  it("#2057 ignores a Bézier handle exposed only by provisional overlap", () => {
    const source = [
      "nui 1",
      "curve A = bezier(start: (0, 0), end: (60, 0), startAngle: 90, startLength: 25, endAngle: 270, endLength: 25)",
      "curve B = bezier(start: (0, 0), end: (60, 0), startAngle: 90, startLength: 25, endAngle: 270, endLength: 25)",
      "point D = coordinate(x: 100, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    const d = doc.elements.find(element => element.name === "D")!.id;
    const evaluation = evaluateElements(doc.elements);
    expect(evaluation.errors).toEqual([]);
    const view = render(renderCurrent(evaluation, evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision)));
    act(() => useCadUiStore.getState().applySelection(doc.elements, {
      selectedElementId: d, selectedElementIds: [d], selectionAnchorElementId: d
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const start = worldToScreen({ x: 0, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    clickRenderedGeometry(viewport, { clientX: start.x, clientY: start.y });
    expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeInTheDocument();
    const handle = view.container.querySelector<SVGCircleElement>("circle.overlay-bezier-handle-point");
    expect(handle).toBeInTheDocument();
    clickRenderedGeometry(viewport, {
      clientX: Number(handle?.getAttribute("cx")), clientY: Number(handle?.getAttribute("cy"))
    }, 2);
    expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
    expect(viewport).not.toHaveClass("is-bezier-handle-dragging");
    expect(useCadUiStore.getState().selectedElementId).toBe(d);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("#2057 does not restore an old baseline across a document epoch", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point D = coordinate(x: 60, y: 0)",
      "point E = coordinate(x: 80, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    const evaluation = evaluateElements(doc.elements);
    const state = evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision);
    const forEpoch = (hostDocumentEpoch: number) => renderCurrent(evaluation, state, null, {
      hostRootDocumentId: "file:///workspace/root.nui", hostDocumentEpoch
    });
    const view = render(forEpoch(1));
    const select = (name: string) => {
      const id = doc.elements.find(element => element.name === name)!.id;
      act(() => useCadUiStore.getState().applySelection(doc.elements, {
        selectedElementId: id, selectedElementIds: [id], selectionAnchorElementId: id
      }));
      return id;
    };
    select("D");
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const point = worldToScreen({ x: 0, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    clickRenderedGeometry(viewport, { clientX: point.x, clientY: point.y });
    const menu = () => viewport.querySelector(".canvas-overlap-candidate-menu--ordinary");
    const detachedRow = menu()?.querySelector('[role="option"]');
    expect(detachedRow).toBeInTheDocument();
    const e = select("E");
    view.rerender(forEpoch(2));
    expect(menu()).toBeNull();
    expect(useCadUiStore.getState().selectedElementId).toBe(e);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    fireEvent.click(detachedRow!);
    expect(useCadUiStore.getState().selectedElementId).toBe(e);
  });

  it.each(["ArrowDown", "ArrowUp", "wheel"] as const)("#2057 confirms the active preview after %s from a focused row", (navigation) => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point C = coordinate(x: 0, y: 0)",
      "point D = coordinate(x: 60, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    const d = doc.elements.find(element => element.name === "D")!.id;
    const before = { selectedElementId: d, selectedElementIds: [d], selectionAnchorElementId: d };
    const evaluation = evaluateElements(doc.elements);
    const view = render(renderCurrent(evaluation, evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision)));
    act(() => useCadUiStore.getState().applySelection(doc.elements, before));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const start = worldToScreen({ x: 0, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    const point = { clientX: start.x, clientY: start.y };
    clickRenderedGeometry(viewport, point);
    const menu = () => viewport.querySelector(".canvas-overlap-candidate-menu--ordinary");
    const rows = Array.from(menu()!.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(rows).toHaveLength(3);
    const [first] = rows;
    const expected = rows[navigation === "ArrowUp" ? 2 : 1]!;
    act(() => first!.focus());
    expect(first).toHaveFocus();
    if (navigation === "wheel") fireEvent.wheel(first!, { ...point, deltaY: 24, deltaMode: 0 });
    else fireEvent.keyDown(first!, { key: navigation });
    expect(expected).toHaveAttribute("aria-selected", "true");
    if (navigation !== "wheel") expect(expected).toHaveFocus();
    const previewId = useCadUiStore.getState().selectedElementId;
    expect(expected.id).toBe(`canvas-overlap-candidate-${previewId}`);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(menu()).toBeNull();
    expect(useCadUiStore.getState().selectedElementId).toBe(previewId);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([before]);
    expect(viewport).toHaveFocus();
  });

  it("records only a directly confirmed overlap row after provisional navigation", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point C = coordinate(x: 60, y: 0)",
      "line AC = segment(start: A, end: C)"
    ].join("\n");
    const postCanonicalSourceText = vi.fn();
    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const idOf = (name: string) => elements.find((element) => element.name === name)!.id;
    const baselineSelection = {
      selectedElementId: idOf("C"),
      selectedElementIds: [idOf("C")],
      selectionAnchorElementId: idOf("C")
    };
    const evaluation = evaluateElements(elements);
    const view = render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={evaluationState(evaluation, compiledDocumentRevision, compiledDocumentRevision)}
        canvasFocusRef={createRef()}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => ({ documentVersion: 7, normalizedSource: source })}
      />
    );
    act(() => useCadUiStore.getState().applySelection(elements, baselineSelection));

    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const coordinates = worldToScreen(
      { x: 0, y: 0 },
      { width: 500, height: 400 },
      useCadUiStore.getState().canvasViewport
    );
    clickRenderedGeometry(viewport, { clientX: coordinates.x, clientY: coordinates.y });
    const ordinaryMenu = () => viewport.querySelector('[id^="canvas-overlap-candidate-"]');
    expect(ordinaryMenu()).toBeInTheDocument();

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    fireEvent.wheel(viewport, { deltaY: -24, deltaMode: 0, clientX: coordinates.x, clientY: coordinates.y });
    expect(ordinaryMenu()).toBeInTheDocument();
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);

    const confirmedRow = viewport.querySelector<HTMLButtonElement>(`#canvas-overlap-candidate-${idOf("B")}`);
    expect(confirmedRow).toBeInTheDocument();
    fireEvent.click(confirmedRow!);

    expect(ordinaryMenu()).toBeNull();
    expect(viewport).toHaveFocus();
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: idOf("B"),
      selectedElementIds: [idOf("B")],
      selectionAnchorElementId: idOf("B")
    });
    expect(useCadDocumentStore.getState().selectionPast).toEqual([baselineSelection]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    const confirmedHistory = useCadDocumentStore.getState().selectionPast;
    const confirmedRightClick = new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 450,
      clientY: 350
    });
    const confirmedRightClickPreventDefault = vi.spyOn(confirmedRightClick, "preventDefault");
    viewport.dispatchEvent(confirmedRightClick);
    const confirmedContext = JSON.parse(viewport.dataset.vscodeContext ?? "{}");
    expect(confirmedContext).toMatchObject({
      webviewSection: "element",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(confirmedContext).not.toHaveProperty("nuinuiCAD.canvasPointerWorldX");
    expect(confirmedContext).not.toHaveProperty("nuinuiCAD.canvasPointerWorldY");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: idOf("B"),
      selectedElementIds: [idOf("B")],
      selectionAnchorElementId: idOf("B")
    });
    expect(useCadDocumentStore.getState().selectionPast).toEqual(confirmedHistory);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(confirmedRightClickPreventDefault).not.toHaveBeenCalled();

    act(() => {
      expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    });
    expect(useCadUiStore.getState()).toMatchObject(baselineSelection);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);

    act(() => {
      expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    });
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: idOf("B"),
      selectedElementIds: [idOf("B")],
      selectionAnchorElementId: idOf("B")
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
  });

  it("keeps no-op active-row confirmation out of selection history", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)",
      "point C = coordinate(x: 60, y: 0)"
    ].join("\n");
    const postCanonicalSourceText = vi.fn();
    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const idOf = (name: string) => elements.find((element) => element.name === name)!.id;
    const baselineSelection = {
      selectedElementId: idOf("B"),
      selectedElementIds: [idOf("B")],
      selectionAnchorElementId: idOf("B")
    };
    const evaluation = evaluateElements(elements);
    const view = render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={evaluationState(evaluation, compiledDocumentRevision, compiledDocumentRevision)}
        canvasFocusRef={createRef()}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => null}
      />
    );
    act(() => useCadUiStore.getState().applySelection(elements, baselineSelection));

    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const coordinates = worldToScreen(
      { x: 0, y: 0 },
      { width: 500, height: 400 },
      useCadUiStore.getState().canvasViewport
    );
    clickRenderedGeometry(viewport, { clientX: coordinates.x, clientY: coordinates.y });
    const activeRow = viewport.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]');
    expect(activeRow).toHaveAttribute("id", `canvas-overlap-candidate-${idOf("B")}`);
    fireEvent.click(activeRow!);

    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(useCadUiStore.getState()).toMatchObject(baselineSelection);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadDocumentStore.getState().selectionFuture).toEqual([]);
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(false);
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
  });

  it("excludes the complete Layers overlay from native Canvas pointer fallback while keeping geometry eligible", () => {
    const layerPanel = document.createElement("fieldset");
    layerPanel.className = "canvas-layer-panel";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    layerPanel.append(checkbox);
    const label = document.createElement("span");
    layerPanel.append(label);
    const list = document.createElement("div");
    list.className = "canvas-layer-list";
    layerPanel.append(list);
    const handle = document.createElement("button");
    handle.className = "canvas-layer-move-handle";
    layerPanel.append(handle);

    for (const target of [checkbox, label, list, handle]) {
      const event = new PointerEvent("pointerdown", { bubbles: true });
      target.dispatchEvent(event);
      expect(canvasPointerBoundaryFallbackShouldRun(event)).toBe(false);
    }

    const geometry = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const geometryEvent = new PointerEvent("pointerdown", { bubbles: true });
    geometry.dispatchEvent(geometryEvent);
    expect(canvasPointerBoundaryFallbackShouldRun(geometryEvent)).toBe(true);
  });

  it("toggles layers independently through the production Canvas adapter without changing source or evaluation inputs", async () => {
    const source = [
      "nui 1",
      "layer seams",
      "layer marks",
      "point A in seams = coordinate(x: 0, y: 0)",
      "point B in marks = coordinate(x: 40, y: 0)",
      "point Plain = coordinate(x: 80, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const sourceBeforeToggle = state.sourceText;
    const revisionBeforeToggle = state.compiledDocumentRevision;
    const evaluation = evaluateElements(state.elements);
    const postCanonicalSourceText = vi.fn();
    const view = render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={evaluationState(evaluation, revisionBeforeToggle, revisionBeforeToggle)}
        canvasFocusRef={createRef()}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => null}
      />
    );

    await act(async () => { await Promise.resolve(); });
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(3);
    const firstPoint = view.container.querySelector<SVGCircleElement>(".overlay-draggable-point");
    if (!firstPoint) throw new Error("Expected a rendered ordinary point");
    const hiddenPointCoordinates = {
      clientX: Number(firstPoint.getAttribute("cx")),
      clientY: Number(firstPoint.getAttribute("cy"))
    };
    clickRenderedGeometry(firstPoint, hiddenPointCoordinates);
    expect(useCadUiStore.getState().selectedElementId).not.toBeNull();
    expect(state.elements.find((element) => element.id === useCadUiStore.getState().selectedElementId)?.name).toBe("A");

    fireEvent.click(screen.getByRole("checkbox", { name: "Show layer seams" }));
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(2);
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Expected Canvas viewport");
    fireEvent.pointerMove(viewport, { ...hiddenPointCoordinates, pointerId: 9 });
    await act(async () => {
      await new Promise<void>((resolve) => {
        if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(() => resolve());
        else window.setTimeout(resolve, 0);
      });
    });
    expect(view.container.querySelector(".overlay-element-identity-hovered")).toBeNull();
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, ...hiddenPointCoordinates, pointerId: 10 });
    fireEvent.pointerUp(viewport, { buttons: 0, ...hiddenPointCoordinates, pointerId: 10 });
    expect(useCadUiStore.getState().selectedElementId).toBeNull();

    const marks = screen.getByRole("checkbox", { name: "Show layer marks" }) as HTMLInputElement;
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const focusSpy = vi.spyOn(viewport, "focus");
    const pointer = { pointerId: 2138, pointerType: "mouse", button: 0, isPrimary: true };
    const toggleMarksWithMouse = () => {
      fireEvent.pointerDown(marks, { ...pointer, buttons: 1 });
      marks.focus();
      fireEvent.pointerUp(marks, { ...pointer, buttons: 0 });
      fireEvent.click(marks, { detail: 1, button: 0 });
    };
    fireEvent.click(screen.getByRole("checkbox", { name: "Show layer seams" }));
    clickRenderedGeometry(view.container.querySelector<SVGCircleElement>(".overlay-draggable-point")!, hiddenPointCoordinates);
    focusSpy.mockClear();
    toggleMarksWithMouse();
    expect(focusSpy).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(document.activeElement).toBe(viewport);
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(2);
    expect(state.elements.find((element) => element.id === useCadUiStore.getState().selectedElementId)?.name).toBe("A");
    toggleMarksWithMouse(); // ON also returns focus; the remaining selection survives.
    expect(focusSpy).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(viewport);
    expect(state.elements.find((element) => element.id === useCadUiStore.getState().selectedElementId)?.name).toBe("A");
    toggleMarksWithMouse();
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(2);
    const otherSurface = document.body.appendChild(document.createElement("input"));
    try {
      fireEvent.pointerDown(marks, { ...pointer, buttons: 1 });
      marks.focus();
      fireEvent.pointerUp(marks, { ...pointer, buttons: 0 });
      otherSurface.focus();
      fireEvent.click(marks, { detail: 1, button: 0 });
      expect(document.activeElement).toBe(otherSurface);
      expect(focusSpy).toHaveBeenCalledTimes(3);
      expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(2);
    } finally {
      otherSurface.remove();
    }
    focusSpy.mockRestore();
    hasFocus.mockRestore();
    expect(useCadUiStore.getState().hiddenCanvasLayerIds.size).toBe(1);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBeforeToggle);
    expect(useCadDocumentStore.getState().compiledDocumentRevision).toBe(revisionBeforeToggle);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
  });

  it("keeps the clicked A marker through the exact Unit 1 error and recovery", async () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const baselineState = useCadDocumentStore.getState();
    const baselineRevision = baselineState.compiledDocumentRevision;
    const baselineEvaluation = evaluateElements(baselineState.elements);
    const view = render(renderCurrent(
      baselineEvaluation,
      evaluationState(baselineEvaluation, baselineRevision, baselineRevision)
    ));

    await act(async () => {
      await Promise.resolve();
    });

    clickFirstPoint(view.container);
    // A shares its position with the starting point of AB. This test concerns
    // retained confirmed selection, not a provisional overlap preview.
    const priorPointId = baselineState.elements.find(element => element.name === "A")!.id;
    const pointRow = view.container.querySelector<HTMLButtonElement>(`#canvas-overlap-candidate-${priorPointId}`);
    if (pointRow) fireEvent.click(pointRow);
    expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
    expect(useCadUiStore.getState().selectedElementIds).toHaveLength(1);
    const selectedA = useCadUiStore.getState().selectedElementId;
    expect(selectedA).not.toBeNull();
    expect(baselineState.elements.find((element) => element.id === selectedA)?.name).toBe("A");
    expect(selectedPointCount(view.container)).toBe(1);
    expect(selectedGlowCount(view.container)).toBe(1);

    act(() => useCadDocumentStore.getState().commitText(errorfulWithoutA, "editor"));
    const errorfulState = useCadDocumentStore.getState();
    const errorfulRevision = errorfulState.compiledDocumentRevision;
    expect(errorfulState.elements.some((element) => element.name === "A")).toBe(false);
    expect(errorfulState.diagnostics).toContainEqual(
      expect.objectContaining({ code: "missing-attribute-value", severity: "error" })
    );

    await act(async () => {
      view.rerender(renderCurrent(
        baselineEvaluation,
        evaluationState(baselineEvaluation, baselineRevision, errorfulRevision, {
          status: "evaluating",
          isStale: true
        })
      ));
      await Promise.resolve();
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(selectedA);
    expect(selectedPointCount(view.container)).toBe(1);
    expect(selectedGlowCount(view.container)).toBe(1);

    const staleViewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!staleViewport) throw new Error("Expected Canvas viewport while the previous frame is pinned");
    const staleSourceBeforeContext = useCadDocumentStore.getState().sourceText;
    const staleElementsBeforeContext = useCadDocumentStore.getState().elements;
    const staleHistoryBeforeContext = useCadDocumentStore.getState().selectionPast;
    fireEvent.contextMenu(staleViewport, { button: 2, clientX: 450, clientY: 350 });
    const staleContext = JSON.parse(staleViewport.dataset.vscodeContext ?? "{}");
    expect(staleContext).toMatchObject({
      webviewSection: "blank",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(staleContext["nuinuiCAD.canvasPointerWorldX"]).toBe(200);
    expect(staleContext["nuinuiCAD.canvasPointerWorldY"]).toBe(-150);
    expect(useCadUiStore.getState().selectedElementId).toBe(selectedA);
    expect(useCadDocumentStore.getState().selectionPast).toEqual(staleHistoryBeforeContext);
    expect(useCadDocumentStore.getState().sourceText).toBe(staleSourceBeforeContext);
    expect(useCadDocumentStore.getState().elements).toBe(staleElementsBeforeContext);

    const errorfulEvaluation = evaluateElements(errorfulState.elements);
    await act(async () => {
      view.rerender(renderCurrent(
        errorfulEvaluation,
        evaluationState(errorfulEvaluation, errorfulRevision, errorfulRevision)
      ));
      await Promise.resolve();
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(selectedA);
    expect(selectedPointCount(view.container)).toBe(1);
    expect(selectedGlowCount(view.container)).toBe(1);

    act(() => useCadDocumentStore.getState().commitText(baseline, "editor"));
    const restoredState = useCadDocumentStore.getState();
    const restoredRevision = restoredState.compiledDocumentRevision;
    const restoredA = restoredState.elements.find((element) => element.name === "A");
    expect(restoredA?.id).toBe(selectedA);

    const restoredEvaluation = evaluateElements(restoredState.elements);
    await act(async () => {
      view.rerender(renderCurrent(
        restoredEvaluation,
        evaluationState(restoredEvaluation, restoredRevision, restoredRevision)
      ));
      await Promise.resolve();
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(selectedA);
    expect(selectedPointCount(view.container)).toBe(1);
    expect(selectedGlowCount(view.container)).toBe(1);
  });

  it("selects a point when the pointer events target the rendered SVG point", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const point = view.container.querySelector<SVGCircleElement>(".overlay-draggable-point");
    if (!point) throw new Error("Expected rendered SVG point overlay");

    const coordinates = {
      clientX: Number(point.getAttribute("cx")),
      clientY: Number(point.getAttribute("cy"))
    };
    clickRenderedGeometry(point, coordinates);

    const selectedId = useCadUiStore.getState().selectedElementId;
    expect(state.elements.find((element) => element.id === selectedId)?.name).toBe("A");
  });

  it("selects a point when the React root pointer boundary is interrupted", async () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const container = document.createElement("div");
    document.body.append(container);
    const blockReactPointerBoundary = (event: Event) => event.stopImmediatePropagation();
    const pointerEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel"];
    pointerEvents.forEach((eventName) => container.addEventListener(eventName, blockReactPointerBoundary));

    try {
      const view = render(
        renderCurrent(
          evaluation,
          evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
        ),
        { container }
      );
      const point = container.querySelector<SVGCircleElement>(".overlay-draggable-point");
      if (!point) throw new Error("Expected rendered SVG point overlay");
      const coordinates = {
        clientX: Number(point.getAttribute("cx")),
        clientY: Number(point.getAttribute("cy"))
      };

      await act(async () => {
        fireEvent.pointerDown(point, {
          button: 0,
          buttons: 1,
          ...coordinates,
          pointerId: 1
        });
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.pointerUp(point, {
          buttons: 0,
          ...coordinates,
          pointerId: 1
        });
        await Promise.resolve();
      });

      const selectedId = useCadUiStore.getState().selectedElementId;
      expect(state.elements.find((element) => element.id === selectedId)?.name).toBe("A");
      view.unmount();
    } finally {
      pointerEvents.forEach((eventName) => container.removeEventListener(eventName, blockReactPointerBoundary));
      container.remove();
    }
  });

  it("recovers ordinary point selection on the same Canvas after an imported runtime refresh", async () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const rootPoint = state.elements.find((element) => element.name === "A");
    if (!rootPoint) throw new Error("Expected the importer-authored point");
    const importedPoint: CadElement = {
      id: "runtime-library-point",
      name: "P",
      type: "freePoint",
      activity: "visible",
      x: 120,
      y: 20
    };
    const runtimeElements = [...state.elements, importedPoint];
    const initialRevision = state.compiledDocumentRevision;
    const initialEvaluation = evaluateElements(runtimeElements);
    const view = render(renderCurrent(
      initialEvaluation,
      evaluationState(initialEvaluation, initialRevision, initialRevision),
      multiDocumentRuntimePresentationFor(initialRevision, runtimeElements, importedPoint.id)
    ));

    await act(async () => {
      await Promise.resolve();
    });

    const pointsBeforeNavigation = view.container.querySelectorAll<SVGCircleElement>(".overlay-draggable-point");
    const importedRenderedPoint = pointsBeforeNavigation.item(pointsBeforeNavigation.length - 1);
    if (!importedRenderedPoint) throw new Error("Expected the imported runtime point");
    clickRenderedGeometry(importedRenderedPoint, {
      clientX: Number(importedRenderedPoint.getAttribute("cx")),
      clientY: Number(importedRenderedPoint.getAttribute("cy"))
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(importedPoint.id);

    const transitionRevision = 42;
    const transitionEvaluation = evaluateElements(state.elements);
    await act(async () => {
      view.rerender(renderCurrent(
        transitionEvaluation,
        evaluationState(transitionEvaluation, transitionRevision, transitionRevision),
        null
      ));
      await Promise.resolve();
    });

    const recoveredEvaluation = evaluateElements(runtimeElements);
    await act(async () => {
      view.rerender(renderCurrent(
        recoveredEvaluation,
        evaluationState(recoveredEvaluation, transitionRevision, transitionRevision),
        multiDocumentRuntimePresentationFor(transitionRevision, runtimeElements, importedPoint.id)
      ));
      await Promise.resolve();
    });

    const pointsAfterNavigation = view.container.querySelectorAll<SVGCircleElement>(".overlay-draggable-point");
    const recoveredRootPoint = pointsAfterNavigation.item(0);
    if (!recoveredRootPoint) throw new Error("Expected the importer-authored point after recovery");
    clickRenderedGeometry(recoveredRootPoint, {
      clientX: Number(recoveredRootPoint.getAttribute("cx")),
      clientY: Number(recoveredRootPoint.getAttribute("cy"))
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(rootPoint.id);
  });

  it("selects a line when the pointer events target the rendered SVG line", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const line = view.container.querySelector<SVGLineElement>(".drawing-overlay line");
    if (!line) throw new Error("Expected rendered SVG line overlay");

    clickRenderedGeometry(line, renderedLineMidpoint(line));

    const selectedId = useCadUiStore.getState().selectedElementId;
    expect(state.elements.find((element) => element.id === selectedId)?.name).toBe("AB");
  });

  it("publishes element context for a right-click on rendered geometry", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    const line = view.container.querySelector<SVGLineElement>(".drawing-overlay line");
    if (!viewport || !line) throw new Error("Expected Canvas viewport and rendered SVG line overlay");
    const selectionBefore = {
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: [...useCadUiStore.getState().selectedElementIds],
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    };

    fireEvent.contextMenu(line, { button: 2, ...renderedLineMidpoint(line) });

    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "element"
    });
    expect(useCadUiStore.getState()).toMatchObject(selectionBefore);
  });

  it.each([
    { pub: false, imported: false, pending: false }, { pub: true, imported: false, pending: false },
    { pub: true, imported: true, pending: false }, { pub: false, imported: false, pending: true }
  ])("#2562 confirmed Example overlap owner proof (public $pub; saved import $imported; pending $pending)", async ({ pub, imported, pending }) => {
    const uri = "file:///root.nui";
    const rootId = documentIdFromHost(uri);
    const sourceRevision = 17;
    const graphRevision = 43;
    const requestId = 83;
    const source = [
      "nui 1", ...(imported ? ['import "./parts.nui" as parts'] : []), "point Subject = coordinate(x: 3, y: 4)",
      "module Face() {", "  namespace box {", "    point Subject = coordinate(x: 3, y: 4)", "  }",
      ...(pub ? ["  export { Public: box::Subject }"] : []),
      "}", "example {", "  instance Preview = Face()", ...(imported ? ["  instance Other = parts::External()"] : []), "}", ""
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true
    });
    const doc = useCadDocumentStore.getState();
    let compiled = doc.doc;
    let presentation: VscodeMultiDocumentCanvasRuntimePresentation | null = null;
    if (imported) {
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision },
        declarationContributors: [moduleDeclarationContributor],
        loader: { async loadSavedDependency() {
          return { status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost("file:///parts.nui"),
            savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:2562-parts"),
            normalizedSource: "nui 1\nexport module External() {\n  point ExternalPoint = coordinate(x: 60, y: 4)\n}"
          } };
        } }
      });
      const root = graph.nodes.get(rootId)!;
      const current = compileDslDocument(source, {
        preparsed: root.artifact.parsed, assignedStatementIds: root.artifact.statementIdByStatementIndex,
        sourceRevision, stagedRootScalarReferenceRoles: true,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
      expect(graph.valid).toBe(true);
      if (!isLastGoodDslDocument(current)) throw new Error("Expected compiled graph");
      compiled = current;
      const snapshot = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision });
      if (!snapshot) throw new Error("Missing Canvas graph");
      presentation = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(snapshot)));
    }
    if (!compiled) throw new Error("Missing local compiled document");
    expect(compiled.diagnostics).toEqual([]);
    const elements = compiled.document.elements;
    const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    const owned = elements.find(element => element.name === "Subject" &&
      compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.kind === "moduleBody");
    const ordinary = elements.find(element => element.name === "Subject" && element.id !== owned?.id);
    if (!owned || !ordinary) throw new Error("Missing overlapping same-name authored and materialized points");
    expect(evaluation.computedGeometry.get(owned.id)).toMatchObject({ kind: "point", x: 3, y: 4 });
    const localGraphIdentity = { hostDocumentUri: uri, graphRevision, sourceRevision };
    const hostCompiled = !imported ? compileDslDocument(source, { sourceRevision, stagedRootScalarReferenceRoles: true }) : null;
    const hostOwned = hostCompiled?.document?.elements.find(element => element.name === "Subject" &&
      hostCompiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.kind === "moduleBody");
    const hostOwner = hostOwned && hostCompiled && canvasExampleCopyOccurrenceFor(hostCompiled, hostOwned.id);
    if (!imported && (!hostOwner || hostOwner.runtimeElementId === owned.id)) throw new Error("Missing independent Host occurrence");
    const copyId = hostOwner?.runtimeElementId ?? owned.id;
    const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
    const canvasRef = createRef<VSCodeDrawingCanvasHandle>();
    const view = render(<VSCodeDrawingCanvas
      ref={canvasRef}
      evaluation={evaluation}
      evaluationState={evaluationState(evaluation, imported ? graphRevision : doc.compiledDocumentRevision, imported ? graphRevision : doc.compiledDocumentRevision)}
      canvasFocusRef={createRef<HTMLDivElement>()}
      documentVersion={5}
      hostRootDocumentId={uri}
      feedbackGraphIdentity={localGraphIdentity}
      verifiedLocalFrameGraphAssociation={hostOwner ? { normalizedSource: source, graphIdentity: localGraphIdentity,
        localExampleCopyOccurrences: pending ? [] : [hostOwner] } : null}
      multiDocumentRuntimePresentation={presentation}
      canvasReferenceCopyEvaluationRequestId={imported ? requestId : null}
      surfaceFeedbackIncarnationId="canvas-incarnation"
      postCanonicalSourceText={vi.fn()}
      postCanvasReferenceCopy={post}
      isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
      currentReferencePickAuthorityFor={() => null}
    />);
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const hit = worldToScreen({ x: 3, y: 4 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    clickRenderedGeometry(viewport, { clientX: hit.x, clientY: hit.y });
    const rows = [...viewport.querySelectorAll<HTMLButtonElement>(".canvas-overlap-candidate-menu--ordinary button")];
    const ownedRow = rows.find(row => row.id === `canvas-overlap-candidate-${owned.id}`);
    expect(rows.some(row => row.id === `canvas-overlap-candidate-${ordinary.id}`)).toBe(true);
    expect(ownedRow).toBeDefined();
    const active = rows.find(row => row.getAttribute("aria-selected") === "true")!;
    if (active !== ownedRow) fireEvent.keyDown(active, { key: "ArrowDown" });
    expect(ownedRow).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(ownedRow!, { key: "Enter" });
    expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
    expect(useCadUiStore.getState().selectedElementId).toBe(owned.id);
    if (pending) {
      fireEvent.contextMenu(viewport, { button: 2, clientX: hit.x, clientY: hit.y });
      expect(post.mock.calls.some(([message]) => message.type === "canvasReferenceCopyProof" && message.identity)).toBe(false);
      expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")["nuinuiCAD.canvasCanCopyReference"]).not.toBe(true);
      return;
    }
    await waitFor(() => expect(selectedCopyProofFor(post.mock.calls, copyId)?.identity).toMatchObject({
      runtimeElementId: copyId, documentVersion: 5, incarnationId: "canvas-incarnation", normalizedSource: source,
      ...(imported ? { graph: {
        rootDocumentId: rootId, graphRevision, sourceRevision, evaluationRequestId: requestId,
        sourceDocumentId: rootId,
        sourceStatementId: compiled.moduleMaterialization?.originByRuntimeElementId.get(owned.id)?.sourceStatementId
      } } : { localExample: true, localGraph: { graphRevision, sourceRevision } })
    }));
    const proof = selectedCopyProofFor(post.mock.calls, copyId)!;
    expect(proof.localLeaves ?? []).toEqual([]);
    expect(proof.localPrivateModule).toBeUndefined();
    expect(post.mock.calls.some(([message]) => message.type === "canvasReferenceCopyProof" &&
      message.identity?.runtimeElementId === owned.id)).toBe(imported);
    const reference = { base: "box::Subject" };
    const leaf = {
      key: "Face:Subject", optionKey: "geometry", kind: "geometry", reference,
      presentation: { kind: "geometry", label: "Subject", reference },
      sourceText: "box::Subject", moduleDefinitionScope: "Face"
    } satisfies import("./canvasReferenceCopy").CanvasReferenceCopyLeaf;
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
      type: "canvasReferenceCopyProofResult", generation: proof.generation, leaves: [leaf]
    }));
    fireEvent.contextMenu(viewport, { button: 2, clientX: hit.x, clientY: hit.y });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      "nuinuiCAD.canvasCanCopyReference": true, "nuinuiCAD.canvasReferenceCopyGeneration": proof.generation
    });
  });

  it.each([false, true])("#1761 uses a confirmed local frame and invalidates A→B→A (transformCopy $0)", async transformed => {
    const source = transformed ? [
      "nui 1", "module Ear() {", "  line B = segment(start: (0, 0), end: (8, 0))",
      "  transformCopy moved(startPoint: (0, 0), endPoint: (10, 5), parts: [A: B])",
      "  export { outer: moved.A }", "}", "example {", "  instance ear = Ear()", "}"
    ].join("\n") : baseline;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true });
    const before = useCadDocumentStore.getState();
    const evalResult = evaluateElements(before.elements, buildEvaluationOptions({
      compiledDocument: before.doc!, evaluationLimitIndex: undefined
    }));
    const frame = evaluationState(evalResult, before.compiledDocumentRevision, before.compiledDocumentRevision);
    const canvasRef = createRef<VSCodeDrawingCanvasHandle>();
    const focusRef = createRef<HTMLDivElement>();
    const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
    const edit = vi.fn();
    const a = before.elements.find(el => el.name === "A")!.id;
    const b = before.elements.find(el => el.name === "B")!.id;
    const view = render(<VSCodeDrawingCanvas
      ref={canvasRef}
      evaluation={evalResult}
      evaluationState={frame}
      canvasFocusRef={focusRef}
      documentVersion={5}
      hostRootDocumentId="file:///root.nui"
      surfaceFeedbackIncarnationId="canvas-incarnation"
      postCanonicalSourceText={edit}
      postCanvasReferenceCopy={post}
      isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
      currentReferencePickAuthorityFor={() => null}
    />);
    const originalViewport = useCadUiStore.getState().canvasViewport;
    const originalHistory = useCadDocumentStore.getState().selectionPast;
    await act(async () => useCadUiStore.getState().setSelectedElementId(a));
    const findProof = () => post.mock.calls.map(([message]) => message).reverse().find(
      (message): message is Extract<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof"; identity: CanvasReferenceCopyIdentity }> =>
        message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === a
    );
    const proof = findProof();
    expect(proof?.localLeaves?.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining(
      transformed ? ["ear.outer", "ear.outer#end", "ear.outer#length"] : ["A", "A#x", "A#y"]
    ));
    const leaf = proof?.localLeaves?.find(candidate => candidate.sourceText === (transformed ? "ear.outer" : "A#x"));
    if (!proof || !leaf) throw new Error("Missing selected Canvas leaf");
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
      type: "canvasReferenceCopyProofResult", generation: proof.generation, leaves: [leaf]
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    fireEvent.contextMenu(viewport, { clientX: 480, clientY: 390 });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "element",
      "nuinuiCAD.canvasCanCopyReference": true,
      "nuinuiCAD.canvasReferenceCopyGeneration": proof.generation
    });
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
      type: "canvasReferenceCopyOpen", generation: proof.generation, requestId: 1
    }));
    const confirm = {
      type: "canvasReferenceCopyConfirm", generation: proof.generation, requestId: 1, leafKey: leaf.key
    } as const;
    expect(post).toHaveBeenCalledWith({ ...confirm, type: "canvasReferenceCopyLeaf" });
    expect(view.container.querySelector("[data-canvas-reference-copy-ui='true']")).toBeNull();
    await act(async () => {
      useCadUiStore.getState().setSelectedElementId(b);
      useCadUiStore.getState().setSelectedElementId(a);
    });
    expect(findProof()!.generation).toBeGreaterThan(proof.generation);
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.(confirm));
    expect(post).not.toHaveBeenCalledWith({ ...confirm, type: "canvasReferenceCopyConfirmed" });
    expect(useCadUiStore.getState().canvasViewport).toEqual(originalViewport);
    expect(useCadDocumentStore.getState().selectionPast).toEqual(originalHistory);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(edit).not.toHaveBeenCalled();
  });

  it("#2054 places Reference Copy by the confirmed ordinary and generated Canvas identity", async () => {
    const source = [
      "nui 1",
      "point Left = coordinate(x: -170, y: 80)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  point Mark = coordinate(x: -140 + i * 140, y: -40)",
      "}",
      "point Right = coordinate(x: 170, y: 80)",
      "line Crossing = segment(start: (-170, -40), end: (-110, -40))"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const doc = useCadDocumentStore.getState();
    const evaluation = evaluateElements(doc.elements, buildEvaluationOptions({
      compiledDocument: doc.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const canvasRef = createRef<VSCodeDrawingCanvasHandle>();
    const focusRef = createRef<HTMLDivElement>();
    const post = vi.fn<(message: CanvasReferenceCopyFromWebview) => void>();
    const ui = useCadUiStore.getState();
    ui.setShowCanvasPoints(true);
    ui.setCanvasViewport({ panX: 0, panY: 0, zoom: 1 });
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const popup = this.classList.contains("reference-pick-candidate-tree");
      const width = popup ? 100 : 500, height = popup ? 80 : 400;
      return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({}) };
    });
    const view = render(<VSCodeDrawingCanvas
      ref={canvasRef}
      evaluation={evaluation}
      evaluationState={evaluationState(evaluation, doc.compiledDocumentRevision, doc.compiledDocumentRevision)}
      canvasFocusRef={focusRef}
      documentVersion={5}
      hostRootDocumentId="file:///root.nui"
      surfaceFeedbackIncarnationId="canvas-incarnation"
      postCanonicalSourceText={vi.fn()}
      postCanvasReferenceCopy={post}
      isCanvasReferenceCopyAuthorityCurrent={identity => identity.normalizedSource === source}
      currentReferencePickAuthorityFor={() => null}
    />);
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const ids = new Map((evaluation.forGroupGeneratedRows ?? []).map(row => {
      const point = evaluation.computedGeometry.get(row.generatedElementId);
      if (point?.kind !== "point") throw new Error("Expected a generated Mark");
      return [point.x, row.generatedElementId] as const;
    }));
    expect([...ids.keys()]).toEqual([-140, 0, 140]);
    const cases = [
      { x: -170, y: 80, id: doc.elements.find(item => item.name === "Left")!.id },
      ...[-140, 0, 140].map(x => ({ x, y: -40, id: ids.get(x)! })),
      { x: 170, y: 80, id: doc.elements.find(item => item.name === "Right")!.id }
    ];
    const { canvasViewport: originalViewport } = useCadUiStore.getState();
    const originalHistory = useCadDocumentStore.getState().past;
    const lefts: number[] = [];
    for (const [index, target] of cases.entries()) {
      const point = worldToScreen(target, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      if (index === 0 || index === cases.length - 1) {
        await act(async () => useCadUiStore.getState().setSelectedElementId(target.id));
      } else {
        // Use an off-center hit to distinguish click position from the bounds center.
        clickRenderedGeometry(viewport, { clientX: point.x + 3, clientY: point.y }, 200 + index);
        if (index === 1) {
          const row = [...viewport.querySelectorAll<HTMLButtonElement>(".canvas-overlap-candidate-menu--ordinary button")]
            .find(item => item.id === `canvas-overlap-candidate-${target.id}`);
          expect(row).toBeDefined();
          fireEvent.click(row!);
        }
      }
      const findProof = () => post.mock.calls.map(([message]) => message).reverse().find(
        (message): message is Extract<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof"; identity: CanvasReferenceCopyIdentity }> =>
          message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === target.id
      );
      await waitFor(() => expect(findProof()).toBeDefined());
      const proof = findProof();
      if (!proof?.localLeaves || proof.localLeaves.length < 2) throw new Error(`Missing authorized copy candidates for figure ${index}`);
      act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
        type: "canvasReferenceCopyProofResult", generation: proof.generation, leaves: proof.localLeaves!,
      }));
      // A separate right-click does not rebind the selected figure.
      fireEvent.contextMenu(viewport, { clientX: 481, clientY: 21 });
      act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
        type: "canvasReferenceCopyOpen", generation: proof.generation, requestId: 300 + index
      }));
      const popup = view.container.querySelector<HTMLElement>(".reference-pick-candidate-tree")!;
      expect(popup).toBeTruthy();
      lefts.push(Number.parseFloat(popup.style.left));
      fireEvent.keyDown(screen.getByRole("tree"), { key: "Escape" });
      expect(view.container.querySelector(".reference-pick-candidate-tree")).toBeNull();
    }
    // Authored x=80/420 use the current bound center. Generated x=113/253/393
    // retain the exact confirmed hit. Width is mocked at 100px: flip if needed.
    expect(lefts).toEqual([92, 125, 265, 281, 308]);
    expect(useCadUiStore.getState().canvasViewport).toEqual(originalViewport);

    const leftTarget = cases[0]!;
    const rightTarget = cases.at(-1)!;
    const proofFor = (id: string) => post.mock.calls.map(([message]) => message).reverse().find(
      (message): message is Extract<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof"; identity: CanvasReferenceCopyIdentity }> =>
        message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === id
    );
    const popupForSelection = async (requestId: number, expected: [string, string], rightClickOther = false) => {
      await waitFor(() => expect(proofFor(leftTarget.id)?.localLeaves?.length).toBeGreaterThan(1));
      const proof = proofFor(leftTarget.id)!;
      const before = useCadUiStore.getState();
      const documentBefore = useCadDocumentStore.getState();
      const writes = post.mock.calls.filter(([message]) => message.type === "canvasReferenceCopyLeaf").length;
      act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
        type: "canvasReferenceCopyProofResult", generation: proof.generation, leaves: proof.localLeaves!,
      }));
      if (rightClickOther) {
        // The other circle is actually rendered at the right-click location.
        const other = [...viewport.querySelectorAll<SVGCircleElement>(".drawing-overlay circle")]
          .find(circle => circle.getAttribute("cx") === "420" && circle.getAttribute("cy") === "120");
        expect(other).toBeDefined();
        fireEvent.contextMenu(other!, { button: 2, clientX: 420, clientY: 120 });
        expect(useCadUiStore.getState().selectedElementId).toBe(leftTarget.id);
        expect(proofFor(leftTarget.id)?.generation).toBe(proof.generation);
      }
      act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
        type: "canvasReferenceCopyOpen", generation: proof.generation, requestId
      }));
      const popup = view.container.querySelector<HTMLElement>(".reference-pick-candidate-tree");
      expect([popup?.style.left, popup?.style.top]).toEqual(expected);
      fireEvent.keyDown(screen.getByRole("tree"), { key: "Escape" });
      expect(view.container.querySelector(".reference-pick-candidate-tree")).toBeNull();
      expect(useCadUiStore.getState().selectedElementIds).toBe(before.selectedElementIds);
      expect(useCadUiStore.getState().canvasViewport).toBe(before.canvasViewport);
      expect(useCadDocumentStore.getState().sourceText).toBe(documentBefore.sourceText);
      expect(useCadDocumentStore.getState().past).toBe(documentBefore.past);
      expect(useCadDocumentStore.getState().selectionPast).toBe(documentBefore.selectionPast);
      expect(post.mock.calls.filter(([message]) => message.type === "canvasReferenceCopyLeaf")).toHaveLength(writes);
    };

    // Authored left center=(80,120), confirmed hit=(83,120). A right-click
    // on the actual right circle at (420,120) must not steal its anchor.
    await act(async () => clickRenderedGeometry(viewport, { clientX: 83, clientY: 120 }, 260));
    expect(useCadUiStore.getState().selectedElementId).toBe(leftTarget.id);
    await popupForSelection(390, ["95px", "132px"], true);

    // Keep exactly the same selection; now its center=(206,104), distinct
    // from both old screen pixels and a reprojected off-center click.
    act(() => useCadUiStore.getState().setCanvasViewport({ panX: 160, panY: 0, zoom: 1.2 }));
    expect(useCadUiStore.getState().selectedElementId).toBe(leftTarget.id);
    await popupForSelection(391, ["218px", "116px"]);

    // A new click at (209,104) is accepted, but focus/selection history can
    // select another figure and return to the same ID without a new click.
    await act(async () => clickRenderedGeometry(viewport, { clientX: 209, clientY: 104 }, 261));
    await popupForSelection(392, ["221px", "116px"]);
    const oldGeneration = proofFor(leftTarget.id)!.generation;
    await act(async () => {
      useCadUiStore.getState().setSelectedElementId(rightTarget.id);
      useCadUiStore.getState().setSelectedElementId(leftTarget.id);
    });
    await waitFor(() => expect(proofFor(leftTarget.id)!.generation).toBeGreaterThan(oldGeneration));
    await popupForSelection(393, ["218px", "116px"]);

    const target = cases[0]!;
    await act(async () => useCadUiStore.getState().setSelectedElementId(target.id));
    act(() => useCadUiStore.getState().setCanvasViewport({ panX: -100, panY: 10, zoom: 1.3 }));
    const proof = post.mock.calls.map(([message]) => message).reverse().find(
      (message): message is Extract<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof"; identity: CanvasReferenceCopyIdentity }> =>
        message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === target.id
    );
    if (!proof?.localLeaves) throw new Error("Expected current ordinary proof after pan and zoom");
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
      type: "canvasReferenceCopyProofResult", generation: proof.generation, leaves: proof.localLeaves!
    }));
    act(() => canvasRef.current?.receiveCanvasReferenceCopy?.({
      type: "canvasReferenceCopyOpen", generation: proof.generation, requestId: 400
    }));
    // Its current bounds center is (-71,106): an authorized authored
    // selection may be offscreen, but its popup stays in the viewport.
    const clipped = view.container.querySelector<HTMLElement>(".reference-pick-candidate-tree");
    expect(clipped?.style.left).toBe("12px");
    expect(clipped?.style.top).toBe("118px");
    fireEvent.keyDown(screen.getByRole("tree"), { key: "Escape" });
    expect(useCadDocumentStore.getState().past).toEqual(originalHistory);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(post.mock.calls.some(([message]) => message.type === "canvasReferenceCopyLeaf")).toBe(false);
  });

  it.each([false, true])("clears a real Canvas selection on blank release, multiple=%s", (multiple) => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const documentBefore = useCadDocumentStore.getState();
    const { elements, compiledDocumentRevision } = documentBefore;
    const a = elements.find((element) => element.name === "A")!.id;
    const b = elements.find((element) => element.name === "B")!.id;
    const before = {
      selectedElementId: a,
      selectedElementIds: multiple ? [b, a] : [a],
      selectionAnchorElementId: multiple ? b : a
    };
    const empty = { selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null };
    const evaluation = evaluateElements(elements);
    const view = render(renderCurrent(evaluation, evaluationState(
      evaluation, compiledDocumentRevision, compiledDocumentRevision
    )));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.getState().applySelection(elements, before));

    const blank = { button: 0, clientX: 450, clientY: 350, pointerId: 19 };
    fireEvent.pointerDown(viewport, { ...blank, buttons: 1 });
    expect(useCadUiStore.getState()).toMatchObject(before);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    fireEvent.pointerUp(viewport, { ...blank, buttons: 0 });
    expect(useCadUiStore.getState()).toMatchObject(empty);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([before]);
    expect(viewport).toHaveFocus();

    fireEvent.contextMenu(viewport, blank);
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({ webviewSection: "blank" });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")["nuinuiCAD.canvasHasSelection"]).not.toBe(true);
    act(() => { expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true); });
    expect(useCadUiStore.getState()).toMatchObject(before);
    act(() => { expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true); });
    expect(useCadUiStore.getState()).toMatchObject(empty);
    fireEvent.pointerDown(viewport, { ...blank, pointerId: 20, buttons: 1 });
    fireEvent.pointerUp(viewport, { ...blank, pointerId: 20, buttons: 0 });
    expect(useCadDocumentStore.getState().selectionPast).toEqual([before]);
    expect(useCadDocumentStore.getState().past).toBe(documentBefore.past);
    expect(useCadDocumentStore.getState().elements).toBe(elements);
    expect(useCadDocumentStore.getState().sourceText).toBe(baseline);
  });

  it("uses a committed selection for blank Canvas context without changing selection or blank pointer context after clear", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const documentBefore = useCadDocumentStore.getState();
    const evaluation = evaluateElements(documentBefore.elements);
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, documentBefore.compiledDocumentRevision, documentBefore.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    const elementA = documentBefore.elements.find((element) => element.name === "A");
    if (!viewport || !elementA) throw new Error("Expected Canvas viewport and fixture point A");

    act(() => useCadUiStore.getState().setSelectedElementId(elementA.id));
    const selectionBefore = {
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: [...useCadUiStore.getState().selectedElementIds],
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    };
    const historyBefore = {
      past: useCadDocumentStore.getState().selectionPast,
      future: useCadDocumentStore.getState().selectionFuture
    };
    const sourceBefore = useCadDocumentStore.getState().sourceText;
    const elementsBefore = useCadDocumentStore.getState().elements;
    const selectedBlankEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 450,
      clientY: 350
    });
    const selectedBlankPreventDefault = vi.spyOn(selectedBlankEvent, "preventDefault");
    viewport.dispatchEvent(selectedBlankEvent);

    const selectedContext = JSON.parse(viewport.dataset.vscodeContext ?? "{}");
    expect(selectedContext).toMatchObject({
      webviewSection: "element",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(selectedContext).not.toHaveProperty("nuinuiCAD.canvasPointerWorldX");
    expect(selectedContext).not.toHaveProperty("nuinuiCAD.canvasPointerWorldY");
    expect(useCadUiStore.getState()).toMatchObject(selectionBefore);
    expect(useCadDocumentStore.getState().selectionPast).toEqual(historyBefore.past);
    expect(useCadDocumentStore.getState().selectionFuture).toEqual(historyBefore.future);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBefore);
    expect(useCadDocumentStore.getState().elements).toBe(elementsBefore);
    expect(selectedBlankPreventDefault).not.toHaveBeenCalled();

    act(() => useCadUiStore.getState().setSelectedElementId(null));
    const clearedBlankEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 450,
      clientY: 350
    });
    viewport.dispatchEvent(clearedBlankEvent);
    const clearedContext = JSON.parse(viewport.dataset.vscodeContext ?? "{}");
    expect(clearedContext).toMatchObject({ webviewSection: "blank" });
    expect(clearedContext["nuinuiCAD.canvasPointerWorldX"]).toBe(200);
    expect(clearedContext["nuinuiCAD.canvasPointerWorldY"]).toBe(-150);
  });

  it("keeps the existing single and multiple selection targets when right-clicking another element or blank space", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const idOf = (name: string) => state.elements.find((element) => element.name === name)!.id;
    const pointAId = idOf("A");
    const pointBId = idOf("B");
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    const line = view.container.querySelector<SVGLineElement>(".drawing-overlay line");
    if (!viewport || !line) throw new Error("Expected Canvas viewport and rendered fixture line");

    act(() => useCadUiStore.getState().setSelectedElementId(pointAId));
    fireEvent.contextMenu(line, { button: 2, ...renderedLineMidpoint(line) });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "element",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: pointAId,
      selectedElementIds: [pointAId],
      selectionAnchorElementId: pointAId
    });

    act(() => useCadUiStore.getState().setSelectedElementIds([pointAId, pointBId], pointAId));
    fireEvent.contextMenu(viewport, { button: 2, clientX: 450, clientY: 350 });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "element",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: pointAId,
      selectedElementIds: [pointAId, pointBId],
      selectionAnchorElementId: pointAId
    });
  });

  it("keeps invalidated selection IDs in blank context without granting element context", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const pointAId = state.elements.find((element) => element.name === "A")!.id;
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.getState().setSelectedElementId(pointAId));
    act(() => useCadUiStore.getState().invalidateCanvasSelectionEligibility());
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);
    expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();

    fireEvent.contextMenu(viewport, { button: 2, clientX: 450, clientY: 350 });

    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "blank",
      "nuinuiCAD.canvasHasSelection": true
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);
  });

  it("does not promote preview geometry selections to committed element context", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const pointAId = state.elements.find((element) => element.name === "A")!.id;
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.getState().setSelectedElementId(pointAId));
    act(() => useCadDocumentStore.setState({
      previewElements: [...useCadDocumentStore.getState().elements],
      previewEvaluationLimitIndex: null
    }));
    expect(useCadDocumentStore.getState().previewElements).not.toBeNull();

    fireEvent.contextMenu(viewport, { button: 2, clientX: 450, clientY: 350 });

    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "blank"
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);
  });

  it("does not promote an unverified presentation or an active Canvas modal selection", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const revision = state.compiledDocumentRevision;
    const pointAId = state.elements.find((element) => element.name === "A")!.id;
    const unverifiedView = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, revision, revision),
      null,
      { suppressUnverifiedGeometry: true }
    ));
    const unverifiedViewport = unverifiedView.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.setState({
      selectedElementId: pointAId,
      selectedElementIds: [pointAId],
      selectionAnchorElementId: pointAId,
      selectionSubject: { kind: "elements" }
    }));
    fireEvent.contextMenu(unverifiedViewport, { button: 2, clientX: 450, clientY: 350 });
    expect(JSON.parse(unverifiedViewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "blank"
    });

    unverifiedView.unmount();
    useCadUiStore.setState(initialCadUiState());
    const modalView = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, revision, revision),
      null,
      { coordinatePointCreationActive: true }
    ));
    const modalViewport = modalView.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.getState().setSelectedElementId(pointAId));
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);
    fireEvent.contextMenu(modalViewport, { button: 2, clientX: 450, clientY: 350 });
    expect(JSON.parse(modalViewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "blank"
    });
  });

  it("does not promote a stale frame pinned for a module graph", async () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const pointAId = state.elements.find((element) => element.name === "A")!.id;
    const evaluation = evaluateElements(state.elements);
    const currentState = evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision);
    const graph = multiDocumentRuntimePresentationFor(
      state.compiledDocumentRevision,
      state.elements,
      pointAId
    );
    const view = render(renderCurrent(evaluation, currentState, graph));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    act(() => useCadUiStore.getState().setSelectedElementId(pointAId));

    await act(async () => {
      view.rerender(renderCurrent(evaluation, { ...currentState, isStale: true }, graph));
      await Promise.resolve();
    });

    fireEvent.contextMenu(viewport, { button: 2, clientX: 450, clientY: 350 });
    expect(JSON.parse(viewport.dataset.vscodeContext ?? "{}")).toMatchObject({
      webviewSection: "blank"
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);
  });

  it("keeps blank Canvas right-click on the blank context path", () => {
    useCadDocumentStore.getState().replaceTextDocument(baseline, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const view = render(renderCurrent(
      evaluation,
      evaluationState(evaluation, state.compiledDocumentRevision, state.compiledDocumentRevision)
    ));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Expected Canvas viewport");

    fireEvent.contextMenu(viewport, { button: 2, clientX: 450, clientY: 350 });

    const context = JSON.parse(viewport.dataset.vscodeContext ?? "{}");
    expect(context).toMatchObject({
      webviewSection: "blank"
    });
    expect(context["nuinuiCAD.canvasPointerWorldX"]).toBe(200);
    expect(context["nuinuiCAD.canvasPointerWorldY"]).toBe(-150);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
  });


  it("keeps rendered SVG geometry targetable in the production stylesheet", () => {
    expect(stylesheet).toMatch(
      /\.drawing-overlay line,\s*\.drawing-overlay polyline\s*\{[\s\S]*?pointer-events:\s*stroke;/
    );
    expect(stylesheet).toMatch(
      /\.drawing-overlay \.overlay-draggable-point\s*\{[\s\S]*?pointer-events:\s*all;/
    );
  });

  it.each([false, true])("#1651 previews and commits the graph-authored root point through real pointer events (geometry=%s)", async (withGeometry) => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(withGeometry);
    act(() => useCadDocumentStore.getState().replaceTextDocument(fixture.source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    const runtimeElements = fixture.runtimePresentation.elements;
    const graphPoint = runtimeElements.find((element) => element.name === "A");
    if (!graphPoint || graphPoint.type !== "freePoint") throw new Error("Expected graph-authored root point A");
    const localPoint = useCadDocumentStore.getState().elements.find((element) => element.name === "A");
    expect(localPoint?.id).not.toBe(graphPoint.id);
    const evaluation = evaluateElements(runtimeElements);
    const graphPointGeometry = evaluation.computedGeometry.get(graphPoint.id);
    if (!graphPointGeometry || graphPointGeometry.kind !== "point") throw new Error("Expected evaluated root point A");
    const evaluationRevision = fixture.runtimePresentation.graphRevision;
    const postCanonicalSourceText = vi.fn();
    const view = render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={evaluationState(evaluation, evaluationRevision, evaluationRevision)}
        canvasFocusRef={createRef()}
        multiDocumentRuntimePresentation={fixture.runtimePresentation}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => null}
      />
    );
    const importedPoint = runtimeElements.find((element) => element.name === "Imported");
    const pointOverlays = [...view.container.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")];
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (pointOverlays.length === 0 || !viewport) throw new Error("Expected graph runtime point overlay and Canvas viewport");
    const rootScreen = worldToScreen({ x: graphPointGeometry.x, y: graphPointGeometry.y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
    const pointOverlay = pointOverlays.reduce((nearest, candidate) => {
      const candidateDistance = Math.hypot(Number(candidate.getAttribute("cx")) - rootScreen.x, Number(candidate.getAttribute("cy")) - rootScreen.y);
      const nearestDistance = Math.hypot(Number(nearest.getAttribute("cx")) - rootScreen.x, Number(nearest.getAttribute("cy")) - rootScreen.y);
      return candidateDistance < nearestDistance ? candidate : nearest;
    });
    const start = { clientX: rootScreen.x, clientY: rootScreen.y };

    fireEvent.pointerDown(pointOverlay, { button: 0, buttons: 1, ...start, pointerId: 71 });
    expect(useCadUiStore.getState().selectedElementId).toBe(graphPoint.id);
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: start.clientX + 40,
      clientY: start.clientY - 20,
      pointerId: 71
    });
    const previewPoint = useCadDocumentStore.getState().previewElements?.find((element) => element.id === graphPoint.id);
    if (!previewPoint || previewPoint.type !== "freePoint" || typeof previewPoint.x !== "number" || typeof previewPoint.y !== "number") {
      throw new Error("Expected numeric root point A drag preview");
    }
    expect(previewPoint.x).toBeGreaterThan(graphPointGeometry.x);
    expect(previewPoint.y).toBeGreaterThan(graphPointGeometry.y);
    expect(useCadDocumentStore.getState().sourceText).toBe(fixture.source);

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: start.clientX + 40,
      clientY: start.clientY - 20,
      pointerId: 71
    });

    const committed = useCadDocumentStore.getState();
    expect(committed.previewElements).toBeNull();
    expect(committed.sourceText).not.toBe(fixture.source);
    expect(committed.sourceText).toMatch(/point A = coordinate\(x: (?!0(?:\.0+)?[,)] )[\d.-]+, y: [\d.-]+\)/);
    expect(committed.sourceText).toContain(`x: ${previewPoint.x}, y: ${previewPoint.y}`);
    expect(committed.sourceText).toContain(`y: ${previewPoint.y}`);
    expect(postCanonicalSourceText).toHaveBeenCalledWith(committed.sourceText, expect.any(Number), {
      rootDocumentId: fixture.runtimePresentation.rootDocumentId,
      graphRevision: fixture.runtimePresentation.graphRevision
    });
    if (importedPoint) expect(runtimeElements.some((element) => element.id === importedPoint.id)).toBe(true);
  });

  it("projects the coordinate-point creation cursor through the production stylesheet", () => {
    expect(stylesheet).toMatch(
      /\.drawing-overlay \.overlay-draggable-point\s*\{[\s\S]*?cursor:\s*grab;[\s\S]*?pointer-events:\s*all;/
    );
    expect(stylesheet).toMatch(
      /\.canvas-viewport\.is-coordinate-point-creation \.drawing-overlay \.overlay-draggable-point\s*\{\s*cursor:\s*inherit;\s*\}/
    );
    expect(stylesheet).toMatch(
      /\.canvas-viewport\.is-panning\s*\{\s*cursor:\s*grabbing;\s*\}/
    );
  });
});

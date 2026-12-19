import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { ExtensionToVscodeMessage, VscodeToExtensionMessage, VscodeWebviewApi } from "./protocol";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { sourceOwnerByRuntimeElementId } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, applyLineSplices } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { VSCodeApp } from "./VSCodeApp";
import { setVscodeWebviewApi, vscodeWebviewApi } from "./vscodeWebviewApiContext";
import { activePickCandidates } from "../commands/pickCommands";

type ConversionMenuInteraction = {
  onActivate: (index: number) => void;
  onOptionPreview?: (index: number, input: "pointer" | "focus", active: boolean) => void;
};

const lifecycle = vi.hoisted(() => ({
  evaluationCurrent: true,
  conversionMenuInteraction: null as ConversionMenuInteraction | null
}));

vi.mock("../components/CanvasOverlapCandidateMenu", async importOriginal => {
  const original = await importOriginal<typeof import("../components/CanvasOverlapCandidateMenu")>();
  return {
    ...original,
    CanvasOverlapCandidateMenu: (props: Parameters<typeof original.CanvasOverlapCandidateMenu>[0]) => {
      if (props.idPrefix === "conversion-point-candidate") lifecycle.conversionMenuInteraction = props;
      return <original.CanvasOverlapCandidateMenu {...props} />;
    }
  };
});

vi.mock("../geometry/useEvaluationEngine", async () => {
  const { useCadDocumentStore } = await import("../state/cadDocumentStore");
  const { evaluateElements } = await import("../geometry/evaluate");
  return {
    evaluationStateIsCurrentFor: () => lifecycle.evaluationCurrent,
    useEvaluationEngine: (): EvaluationEngineState => {
      const elements = useCadDocumentStore((state) => state.elements);
      const revision = useCadDocumentStore((state) => state.compiledDocumentRevision);
      const evaluation = evaluateElements(elements);
      return {
        evaluation,
        evaluationRevision: revision,
        evaluationRequestRevision: revision,
        mode: "reference",
        source: "reference",
        status: "ready",
        rustEligible: true,
        isStale: false,
        error: null
      };
    }
  };
});

vi.mock("./VSCodeBenchmarkCaptureRunner", () => ({
  VSCodeBenchmarkCaptureRunner: () => null
}));

const source = [
  "nui 1",
  "const boundX: number = 40",
  "point TargetA = coordinate(x: 40, y: 0)",
  "point Base = coordinate(x: -40, y: -40)",
  "point BaseOther = coordinate(x: -20, y: -20)",
  "point TargetB = coordinate(x: 0, y: 40)",
  "point BindingTarget = coordinate(x: boundX, y: 40)"
].join("\n");

const post = (message: ExtensionToVscodeMessage): void => {
  act(() => {
    window.dispatchEvent(new MessageEvent<ExtensionToVscodeMessage>("message", { data: message }));
  });
};

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
  });
};

describe("SAY-193 coordinate conversion Canvas lifecycle", () => {
  beforeEach(() => {
    lifecycle.evaluationCurrent = true;
    lifecycle.conversionMenuInteraction = null;
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 500 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, value: 400 });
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
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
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
    } as unknown as CanvasRenderingContext2D);
    class ResizeObserverMock {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback([{ target } as ResizeObserverEntry], this);
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  it("#2087 renders the conversion overlap in the shared listbox without committing", async () => {
    const fixture = ["nui 1", "point Base = coordinate(x: 10, y: 20)",
      "point Target = coordinate(x: 13, y: 24)", "point Other = coordinate(x: 16, y: 28)",
      "line Use = segment(start: (8, 20), end: Base)",
      "line Cyclic = segment(start: Target, end: Base)"].join("\n");
    const uri = "file:///tmp/2087-probe.nui";
    const independent = compileFreshCanonicalText(fixture);
    if (independent.status === "fatal") throw Error("fixture invalid");
    expect(independent.diagnostics).toEqual([]);
    const target = independent.doc.document.elements.find(e => e.name === "Target")!.id;
    const owner = sourceOwnerByRuntimeElementId(independent.doc).get(target);
    if (owner?.kind !== "ordinary") throw Error("missing canonical owner");
    const messages: VscodeToExtensionMessage[] = [];
    const api: VscodeWebviewApi = { postMessage: message => { messages.push(message); } };
    setVscodeWebviewApi(api);
    const mounted = render(<VSCodeApp api={api} />);
    try {
      post({ type: "replaceTextDocument", sourceText: fixture, documentVersion: 1, hostDocumentUri: uri });
      await flush();
      const elements = useCadDocumentStore.getState().elements;
      act(() => useCadUiStore.getState().setCanvasSelectionEligibility(elements, new Set(elements.map(e => e.id))));
      post({ type: "coordinatePointConversionStart", requestId: 2087, documentVersion: 1, documentUri: uri,
        mode: "xy", origin: "source", targetIds: [target], canvasBasePick: true,
        sourceTarget: { sourceStatementIndex: owner.sourceStatementIndex, normalizedSource: fixture, hostDocumentUri: uri } });
      await flush();
      const viewport = mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      const base = [...viewport.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
        .find(circle => circle.getAttribute("cx") === "260" && circle.getAttribute("cy") === "180");
      expect(base).toBeTruthy();
      const open = async (pointerId: number, x = 260) => {
        const projectedBase = [...viewport.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
          .find(circle => circle.getAttribute("cx") === String(x) && circle.getAttribute("cy") === "180");
        expect(projectedBase).toBeInTheDocument();
        fireEvent.pointerDown(projectedBase!, { button: 0, buttons: 1, clientX: x, clientY: 180, pointerId });
        fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x, clientY: 180, pointerId });
        await flush();
        return viewport.querySelector<HTMLElement>(".conversion-point-candidate-menu[role=listbox]");
      };
      const popup = await open(50);
      expect(popup).toBeInTheDocument();
      const options = [...popup!.querySelectorAll<HTMLElement>('[role="option"]')];
      const label = (option: HTMLElement) => option.querySelector("strong")?.textContent?.trim();
      expect(options.map(label)).toEqual(expect.arrayContaining(["Base", expect.stringMatching(/^Use[.#]/)]));
      expect(options.map(label)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^Cyclic[.#]/)]));
      expect(new Set(options.map(option => option.id)).size).toBe(options.length);
      expect(popup).toHaveAttribute("aria-activedescendant", options[0]!.id);
      const preview = () => viewport.querySelector("[data-reference-pick-menu-preview]");
      const draft = () => useCadUiStore.getState().activePickModeSession?.draft;
      expect(draft()).toEqual([]);
      const otherRow = options.find(row => label(row) === "Other")!;
      expect(otherRow).toBeInTheDocument();
      fireEvent.pointerEnter(otherRow);
      expect(preview()).toHaveAttribute("cx", "266");
      expect(preview()).toHaveAttribute("cy", "172");
      fireEvent.pointerLeave(otherRow);
      fireEvent.pointerEnter(options[1]!);
      expect(preview()).toHaveAttribute("data-reference-pick-menu-preview",
        options[1]!.id.slice("conversion-point-candidate-".length));
      fireEvent.pointerLeave(options[1]!);
      expect(preview()).toHaveAttribute("data-reference-pick-menu-preview",
        options[0]!.id.slice("conversion-point-candidate-".length));
      const beforeZoom = useCadUiStore.getState().canvasViewport;
      fireEvent.wheel(options[0]!, { deltaY: 9 });
      expect(popup).toHaveAttribute("aria-activedescendant", options[0]!.id);
      fireEvent.wheel(options[0]!, { deltaY: 24 });
      expect(popup).toHaveAttribute("aria-activedescendant", options[1]!.id);
      expect(useCadUiStore.getState().canvasViewport).toEqual(beforeZoom);
      fireEvent.keyDown(viewport, { key: "ArrowUp" });
      expect(popup).toHaveAttribute("aria-activedescendant", options[0]!.id);
      expect(draft()).toEqual([]);
      fireEvent.keyDown(viewport, { key: "Escape" });
      expect(popup).not.toBeInTheDocument();
      expect(viewport).toHaveFocus();
      expect(draft()).toEqual([]);
      const reopened = await open(51);
      const baseRow = [...reopened!.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(row => label(row) === "Base")!;
      act(() => baseRow.focus());
      fireEvent.keyDown(baseRow, { key: "Enter" });
      expect(reopened).not.toBeInTheDocument();
      expect(viewport).toHaveFocus();
      const canonicalBase = elements.find(element => element.name === "Base")!;
      expect(draft()).toEqual([expect.objectContaining({ kind: "point", anchor: { mode: "reference", pointId: canonicalBase.id } })]);
      const forEndpoint = await open(52);
      const derived = [...forEndpoint!.querySelectorAll<HTMLButtonElement>('[role="option"]')]
        .find(row => /^Use[.#]/.test(label(row) ?? ""))!;
      fireEvent.click(derived);
      expect(forEndpoint).not.toBeInTheDocument();
      const use = elements.find(element => element.name === "Use")!;
      expect(draft()).toEqual([expect.objectContaining({ kind: "point",
        anchor: { mode: "derived", elementId: use.id, pointKey: "end" } })]);
      expect(messages.some(message => message.type === "canvasCommit")).toBe(false);
      expect(useCadDocumentStore.getState().sourceText).toBe(fixture);

      const initialRevision = useCadDocumentStore.getState().sourceRevision;
      const beforeExpiry = draft();
      const hiddenMenu = await open(53);
      const hiddenCallbacks = lifecycle.conversionMenuInteraction!;
      fireEvent.wheel(hiddenMenu!, { deltaY: 20 });
      const setVisibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      try {
        act(() => document.dispatchEvent(new Event("visibilitychange")));
        expect(hiddenMenu).not.toBeInTheDocument();
        expect(preview()).toBeNull();
        setVisibility.mockReturnValue("visible");
        act(() => document.dispatchEvent(new Event("visibilitychange")));
        const fresh = await open(54);
        const freshActive = fresh!.getAttribute("aria-activedescendant");
        const newPreview = preview()?.getAttribute("data-reference-pick-menu-preview");
        fireEvent.wheel(fresh!, { deltaY: 8 }); // Would cycle if pre-hide wheel remainder leaked.
        expect(fresh).toHaveAttribute("aria-activedescendant", freshActive);
        act(() => {
          hiddenCallbacks.onOptionPreview?.(1, "pointer", true);
          hiddenCallbacks.onActivate(1);
        });
        expect(fresh).toBeInTheDocument();
        expect(preview()).toHaveAttribute("data-reference-pick-menu-preview", newPreview);
        expect(draft()).toBe(beforeExpiry);

        const reprojectionCallbacks = lifecycle.conversionMenuInteraction!;
        act(() => useCadUiStore.getState().panCanvasViewport(12, 0));
        expect(fresh).not.toBeInTheDocument();
        expect(preview()).toBeNull();
        expect(draft()).toBe(beforeExpiry);
        expect(useCadDocumentStore.getState().sourceRevision).toBe(initialRevision);
        expect(await open(55, 272)).toBeInTheDocument();
        const replacedCallbacks = lifecycle.conversionMenuInteraction!;
        const replacement = await open(56, 272);
        expect(replacement).toBeInTheDocument();
        expect(lifecycle.conversionMenuInteraction?.onActivate).not.toBe(replacedCallbacks.onActivate);
        act(() => {
          reprojectionCallbacks.onActivate(0);
          replacedCallbacks.onActivate(0);
        });
        expect(replacement).toBeInTheDocument();
        expect(draft()).toBe(beforeExpiry);
      } finally { setVisibility.mockRestore(); }
      const staleMenu = await open(57, 272);
      const staleCallbacks = lifecycle.conversionMenuInteraction!;
      const revised = fixture + "\n// new source revision";
      post({ type: "commitText", sourceText: revised, documentVersion: 2, reason: "edit", hostDocumentUri: uri });
      await flush();
      expect(staleMenu).not.toBeInTheDocument();
      act(() => staleCallbacks.onActivate(0));
      expect(useCadUiStore.getState().activePickModeSession).toBeNull();
      expect(messages.some(message => message.type === "canvasCommit")).toBe(false);
      expect(useCadDocumentStore.getState().sourceText).toBe(revised);
    } finally {
      mounted.unmount(); setVscodeWebviewApi({ postMessage: () => undefined });
    }
  });

  it("#2087 Canvas-origin polar overlap chooses an exact draft and Esc closes one level at a time", async () => {
    const fixture = ["nui 1", "point Base = coordinate(x: 10, y: 20)",
      "point Target = coordinate(x: 13, y: 24)", "line Use = segment(start: (8, 20), end: Base)",
      "line Cyclic = segment(start: Target, end: Base)"].join("\n");
    const uri = "file:///tmp/2087-canvas-polar.nui";
    const messages: VscodeToExtensionMessage[] = [];
    const api: VscodeWebviewApi = { postMessage: message => { messages.push(message); } };
    const previousApi = vscodeWebviewApi();
    setVscodeWebviewApi(api);
    const mounted = render(<VSCodeApp api={api} />);
    try {
      post({ type: "replaceTextDocument", sourceText: fixture, documentVersion: 1, hostDocumentUri: uri });
      await flush();
      const before = useCadDocumentStore.getState();
      const target = before.elements.find(element => element.name === "Target")!;
      const baseElement = before.elements.find(element => element.name === "Base")!;
      act(() => {
        const ui = useCadUiStore.getState();
        ui.setCanvasSelectionEligibility(before.elements, new Set(before.elements.map(element => element.id)));
        ui.setSelectedElementIds([target.id], target.id);
      });
      await flush();
      const observed = messages.filter(message => message.type === "canvasObservationPublication").at(-1)?.snapshot;
      expect(observed).toMatchObject({ selectedElementIds: [target.id], documentVersion: 1, nativeSelection: { count: 1 } });
      post({ type: "coordinatePointConversionStart", requestId: 20871, documentVersion: 1, documentUri: uri,
        mode: "angle-distance", origin: "canvas", targetIds: [target.id], canvasBasePick: true,
        selectionGeneration: observed!.nativeSelection!.generation });
      await flush();
      const viewport = mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      const currentDraft = () => useCadUiStore.getState().activePickModeSession?.draft;
      const open = (pointerId: number) => {
        const baseCircle = [...viewport.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
          .find(circle => circle.getAttribute("cx") === "260" && circle.getAttribute("cy") === "180")!;
        fireEvent.pointerDown(baseCircle, { button: 0, buttons: 1, clientX: 260, clientY: 180, pointerId });
        fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 260, clientY: 180, pointerId });
        const menu = viewport.querySelector<HTMLElement>(".conversion-point-candidate-menu[role=listbox]");
        expect(menu).toBeInTheDocument();
        return menu!;
      };
      const menu = open(2087);
      expect([...menu.querySelectorAll("[role=option]")].map(row => row.querySelector("strong")?.textContent?.trim()))
        .not.toEqual(expect.arrayContaining([expect.stringMatching(/^Cyclic[.#]/)]));
      const baseRow = [...menu.querySelectorAll("[role=option]")].find(row => row.querySelector("strong")?.textContent?.trim() === "Base")!;
      fireEvent.click(baseRow);
      expect(currentDraft()).toEqual([expect.objectContaining({ kind: "point",
        anchor: { mode: "reference", pointId: baseElement.id } })]);
      expect(menu).not.toBeInTheDocument();
      const draftBeforeEscape = currentDraft();
      const reopened = open(2088);
      fireEvent.keyDown(viewport, { key: "Escape" });
      expect(reopened).not.toBeInTheDocument();
      expect(currentDraft()).toBe(draftBeforeEscape);
      expect(viewport).toHaveFocus();
      fireEvent.keyDown(viewport, { key: "Escape" });
      await flush();
      expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
      expect(messages.some(message => message.type === "canvasCommit")).toBe(false);
      expect(useCadDocumentStore.getState().sourceText).toBe(fixture);
      expect(useCadDocumentStore.getState().past).toBe(before.past);
    } finally {
      mounted.unmount();
      setVscodeWebviewApi(previousApi);
    }
  });

  it("#1914 sends one owned Source-origin Canvas edit and accepts one authoritative Undo", async () => {
    const hostDocumentUri = "file:///tmp/say-193.nui";
    const independentHost = compileFreshCanonicalText(source);
    if (independentHost.status === "fatal") throw Error("invalid test fixture");
    const hostTarget = independentHost.doc.document.elements.find(e=>e.name==="TargetA")!.id;
    const owner = sourceOwnerByRuntimeElementId(independentHost.doc).get(hostTarget);
    if (owner?.kind !== "ordinary") throw Error("missing exact Source owner");
    const messages: VscodeToExtensionMessage[] = [];
    const api: VscodeWebviewApi = {postMessage:m=>{messages.push(m);}};
    setVscodeWebviewApi(api);
    const mounted = render(<VSCodeApp api={api} />);
    try {
      post({type:"replaceTextDocument",sourceText:source,documentVersion:1,hostDocumentUri});
      await flush();
      const before = useCadDocumentStore.getState();
      const localTarget = before.elements.find(e=>e.name==="TargetA")!.id;
      const unrelated = before.elements.find(e=>e.name==="TargetB")!.id;
      expect(localTarget).not.toBe(hostTarget);
      useCadUiStore.getState().setCanvasSelectionEligibility(before.elements, new Set(before.elements.map(e=>e.id)));
      useCadUiStore.getState().setSelectedElementIds([unrelated], unrelated);
      post({type:"coordinatePointConversionStart",requestId:1914,documentVersion:1,documentUri:hostDocumentUri,
        mode:"xy",origin:"source",targetIds:[hostTarget],canvasBasePick:true,
        sourceTarget:{sourceStatementIndex:owner.sourceStatementIndex,normalizedSource:source,hostDocumentUri}});
      await flush();
      const viewport = mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      const base = [...mounted.container.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
        .find(point=>point.getAttribute("cx")==="210"&&point.getAttribute("cy")==="240")!;
      expect(viewport).toBeTruthy();
      expect(base).toBeTruthy();
      const commits = () => messages.filter(m=>m.type==="canvasCommit");
      expect(commits()).toHaveLength(0);
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      viewport.focus();
      fireEvent.pointerDown(base,{button:0,buttons:1,clientX:210,clientY:240,pointerId:14});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:210,clientY:240,pointerId:14});
      await flush();
      expect(commits()).toHaveLength(0);
      fireEvent.keyDown(viewport,{key:"Enter"});
      await flush();
      expect(commits()).toHaveLength(1);
      const write = commits()[0]!;
      expect(write).toMatchObject({coordinatePointConversionRequestId:1914,mutationKind:"model-patch",expectedDocumentVersion:1});
      const saved = applyLineSplices(source,write.splices!);
      expect(saved).toBe(write.sourceText);
      expect(saved).toMatch(/point TargetA = offset\(\s*from: Base,\s*dx: 80,\s*dy: 40,?\s*\)/);
      expect(saved).toContain("point TargetB = coordinate(x: 0, y: 40)");
      post({type:"canvasCommitResult",operationId:write.operationId!,status:"accepted",documentVersion:2});
      post({type:"commitText",sourceText:saved,documentVersion:2,reason:"edit",hostDocumentUri});
      await flush();
      const result = useCadDocumentStore.getState();
      const converted = result.elements.find(e=>e.name==="TargetA")!;
      expect(evaluateElements(result.elements).computedGeometry.get(converted.id)).toMatchObject({kind:"point",x:40,y:0});
      expect(messages).toContainEqual(expect.objectContaining({type:"coordinatePointConversionResult",requestId:1914,status:"applied"}));
      post({type:"commitText",sourceText:source,documentVersion:3,reason:"undo",hostDocumentUri});
      await flush();
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(commits()).toHaveLength(1);
    } finally { mounted.unmount(); setVscodeWebviewApi({postMessage:()=>undefined}); }
  });

  it.each(["xy", "angle-distance"] as const)(
    "retires a pending start and Base-pick confirmation after same-version Canvas reselection (%s)",
    async (mode) => {
      const hostDocumentUri = "file:///tmp/2161-conversion.nui";
      const messages: VscodeToExtensionMessage[] = [];
      const api: VscodeWebviewApi = { postMessage: message => { messages.push(message); } };
      const previousApi = vscodeWebviewApi();
      setVscodeWebviewApi(api);
      const mounted = render(<VSCodeApp api={api} />);
      try {
        post({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri });
        await flush();
        const initial = useCadDocumentStore.getState();
        const target = initial.elements.find(element => element.name === "TargetA")!;
        const alternative = initial.elements.find(element => element.name === "TargetB")!;
        const select = (id: string) => act(() => {
          const ui = useCadUiStore.getState();
          ui.setCanvasSelectionEligibility(initial.elements, new Set(initial.elements.map(element => element.id)));
          ui.setSelectedElementIds([id], id);
        });
        const generation = () => {
          const observed = messages.filter(
            (message): message is Extract<VscodeToExtensionMessage, { type: "canvasObservationPublication" }> =>
              message.type === "canvasObservationPublication"
          ).at(-1)?.snapshot;
          expect(observed).toMatchObject({ documentVersion: 1, selectedElementIds: [target.id] });
          expect(observed?.nativeSelection?.count).toBe(1);
          return observed!.nativeSelection!.generation;
        };
        const start = (requestId: number, selectionGeneration?: number) => post({
          type: "coordinatePointConversionStart", requestId, documentVersion: 1, documentUri: hostDocumentUri,
          mode, origin: "canvas", targetIds: [target.id], canvasBasePick: true, selectionGeneration
        });
        const commits = () => messages.filter(message => message.type === "canvasCommit");
        const unchanged = () => {
          expect(commits()).toHaveLength(0);
          expect(useCadDocumentStore.getState().sourceText).toBe(source);
          expect(useCadDocumentStore.getState().sourceRevision).toBe(initial.sourceRevision);
          expect(useCadDocumentStore.getState().past).toBe(initial.past);
          expect(useCadUiStore.getState().selectedElementIds).toEqual([target.id]);
        };
        const pickBase = (pointerId: number) => {
          const viewport = mounted.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
          const base = [...mounted.container.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
            .find(point => point.getAttribute("cx") === "210" && point.getAttribute("cy") === "240")!;
          expect(base).toBeTruthy();
          viewport.focus();
          fireEvent.pointerDown(base, { button: 0, buttons: 1, clientX: 210, clientY: 240, pointerId });
          fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 210, clientY: 240, pointerId });
          expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
          return viewport;
        };

        select(target.id);
        await flush();
        // A legacy/proofless Host message must not inherit a fresh ordinary
        // selection even after A -> B -> A at the same Source version.
        select(alternative.id);
        select(target.id);
        await flush();
        start(21609);
        await flush();
        expect(messages).toContainEqual(expect.objectContaining({
          type: "coordinatePointConversionResult", requestId: 21609, status: "rejected"
        }));
        expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
        unchanged();
        const pendingGeneration = generation();
        lifecycle.evaluationCurrent = false;
        mounted.rerender(<VSCodeApp api={api} />);
        start(21610, pendingGeneration);
        expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
        select(alternative.id);
        select(target.id);
        lifecycle.evaluationCurrent = true;
        mounted.rerender(<VSCodeApp api={api} />);
        await flush();
        expect(messages).toContainEqual(expect.objectContaining({
          type: "coordinatePointConversionResult", requestId: 21610, status: "rejected"
        }));
        expect(generation()).not.toBe(pendingGeneration);
        expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
        unchanged();

        const activeGeneration = generation();
        start(21611, activeGeneration);
        await flush();
        const viewport = pickBase(17);
        // Reselect the same authored target and invoke the real Canvas Enter route.
        act(() => {
          const ui = useCadUiStore.getState();
          ui.setSelectedElementIds([alternative.id], alternative.id);
          ui.setSelectedElementIds([target.id], target.id);
          fireEvent.keyDown(viewport, { key: "Enter" });
        });
        await flush();
        expect(generation()).not.toBe(activeGeneration);
        expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
        unchanged();

        start(21612, generation());
        await flush();
        fireEvent.keyDown(pickBase(18), { key: "Enter" });
        await flush();
        expect(commits()).toHaveLength(1);
        expect(commits()[0]).toMatchObject({
          mutationKind: "model-patch", expectedDocumentVersion: 1, coordinatePointConversionRequestId: 21612
        });
        expect(commits()[0]!.sourceText).toMatch(mode === "xy"
          ? /point TargetA = offset\(\s*from: Base,\s*dx: 80,\s*dy: 40/
          : /point TargetA = polar\(\s*from: Base,\s*angle: 26\.565[0-9]*,\s*distance: 89\.442[0-9]*/);
      } finally {
        mounted.unmount();
        if (previousApi) setVscodeWebviewApi(previousApi);
      }
    }
  );

  it("keeps successful post-edit targets after a late terminal Base-pick delivery", async () => {
    const messages: VscodeToExtensionMessage[] = [];
    let sourceStatementIndexesByRuntimeId = new Map<string, number>();
    const pendingCanvasCommit: {
      value: Extract<VscodeToExtensionMessage, { type: "canvasCommit" }> | null;
    } = { value: null };
    const api: VscodeWebviewApi = {
      postMessage: (message) => {
        messages.push(message);
        if (message.type === "canvasCommit" && message.coordinatePointConversionRequestId !== undefined) {
          lifecycle.evaluationCurrent = false;
          pendingCanvasCommit.value = message;
        }
        if (message.type === "coordinatePointConversionResult" && message.status === "applied") {
          const successfulTargetSourceStatementIndexes = message.successfulTargetIds
            .map((targetId) => sourceStatementIndexesByRuntimeId.get(targetId));
          if (successfulTargetSourceStatementIndexes.some((index) => index === undefined)) return;
          queueMicrotask(() => post({
            type: "coordinatePointConversionSelection",
            requestId: message.requestId,
            documentVersion: 2,
            successfulTargetSourceStatementIndexes: successfulTargetSourceStatementIndexes as number[]
          }));
        }
      }
    };
    setVscodeWebviewApi(api);
    const container = document.createElement("div");
    document.body.append(container);
    let blockReactPointerBoundary = false;
    container.addEventListener("pointerdown", (event) => {
      if (blockReactPointerBoundary) event.stopImmediatePropagation();
    });
    render(<VSCodeApp api={api} />, { container });

    post({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: "file:///tmp/say-193.nui" });
    await flush();
    const preEditState = useCadDocumentStore.getState();
    const base = preEditState.elements.find((element) => element.name === "Base");
    const targetA = preEditState.elements.find((element) => element.name === "TargetA");
    const targetB = preEditState.elements.find((element) => element.name === "TargetB");
    const bindingTarget = preEditState.elements.find((element) => element.name === "BindingTarget");
    if (!base || !targetA || !targetB || !bindingTarget) throw new Error("Expected conversion fixture points");
    const owners = sourceOwnerByRuntimeElementId(preEditState.doc);
    sourceStatementIndexesByRuntimeId = new Map(
      [targetA, targetB, bindingTarget].map((element) => [
        element.id,
        owners.get(element.id)?.sourceStatementIndex
      ] as const).filter((entry): entry is readonly [string, number] => entry[1] !== undefined)
    );
    useCadUiStore.getState().setCanvasSelectionEligibility(
      preEditState.elements,
      new Set(preEditState.elements.map((element) => element.id))
    );
    useCadUiStore.getState().setSelectedElementIds(
      [targetA.id, targetB.id, bindingTarget.id],
      targetB.id
    );

    const observedGeneration = () => {
      const observation = messages.filter(message => message.type === "canvasObservationPublication").at(-1)?.snapshot;
      if (!observation?.nativeSelection) throw Error("Missing current Canvas observation");
      return observation.nativeSelection.generation;
    };
    await flush();
    post({
      type: "coordinatePointConversionStart",
      requestId: 901,
      documentUri: "file:///tmp/say-193.nui",
      documentVersion: 1,
      mode: "angle-distance",
      targetIds: [targetA.id, targetB.id, bindingTarget.id],
      origin: "canvas",
      selectionGeneration: observedGeneration(),
      canvasBasePick: true
    });
    await flush();

    const viewport = document.querySelector<HTMLDivElement>(".canvas-viewport");
    const basePoint = [...document.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
      .find((point) => point.getAttribute("cx") === "210" && point.getAttribute("cy") === "240");
    if (!viewport || !basePoint) throw new Error("Expected Canvas viewport and Base point");
    expect(useCadUiStore.getState().activePointPickTarget).toMatchObject({
      elementId: "__coordinate-point-conversion__",
      parameterKey: "base"
    });
    viewport.focus();
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);

    expect(activePickCandidates()[0]?.elementId).toBe(targetA.id);
    const baseOther = useCadDocumentStore.getState().elements.find((element) => element.name === "BaseOther");
    if (!baseOther) throw new Error("Expected the second visible Base candidate");
    expect(document.querySelectorAll(".overlay-derived-point-pick-candidate")).toHaveLength(2);
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(useCadUiStore.getState().activePickCursor).toMatchObject({ elementId: base.id });
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(useCadUiStore.getState().activePickCursor).toMatchObject({ elementId: baseOther.id });
    fireEvent.keyDown(viewport, { key: "ArrowUp" });
    expect(useCadUiStore.getState().activePickCursor).toMatchObject({ elementId: base.id });
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    fireEvent.keyDown(viewport, { key: "ArrowLeft" });
    expect(useCadUiStore.getState().activePickCursor?.elementId).toBe(base.id);
    fireEvent.keyDown(viewport, { key: " " });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);
    fireEvent.keyUp(viewport, { key: " " });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
    expect(useCadUiStore.getState().activePickModeSession?.draft[0]).toMatchObject({
      kind: "point",
      anchor: { mode: "reference", pointId: base.id }
    });
    fireEvent.keyDown(viewport, { key: " " });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
    fireEvent.keyUp(viewport, { key: " " });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);

    fireEvent.pointerDown(basePoint, {
      button: 0,
      buttons: 1,
      clientX: 210,
      clientY: 240,
      pointerId: 91
    });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
    expect(useCadUiStore.getState().activePickModeSession?.draft[0]).toMatchObject({
      kind: "point",
      anchor: { mode: "reference", pointId: base.id }
    });
    await flush();
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 210,
      clientY: 240,
      pointerId: 91
    });
    await flush();

    fireEvent.pointerDown(basePoint, {
      button: 0,
      buttons: 1,
      clientX: 210,
      clientY: 240,
      pointerId: 92
    });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 210,
      clientY: 240,
      pointerId: 92
    });
    await flush();

    fireEvent.pointerDown(basePoint, {
      button: 0,
      buttons: 1,
      clientX: 210,
      clientY: 240,
      pointerId: 93
    });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 210,
      clientY: 240,
      pointerId: 93
    });
    await flush();

    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePointPickTarget).toBeNull();
    expect(useCadUiStore.getState().activePickModeSession).toBeNull();

    post({
      type: "coordinatePointConversionStart",
      requestId: 902,
      documentUri: "file:///tmp/say-193.nui",
      documentVersion: 1,
      mode: "angle-distance",
      targetIds: [targetA.id, targetB.id, bindingTarget.id],
      origin: "canvas",
      selectionGeneration: observedGeneration(),
      canvasBasePick: true
    });
    await flush();
    const restartedBasePoint = [...document.querySelectorAll<SVGCircleElement>(".overlay-draggable-point")]
      .find((point) => point.getAttribute("cx") === "210" && point.getAttribute("cy") === "240");
    if (!restartedBasePoint) throw new Error("Expected Canvas Base point after restarting conversion pick");
    fireEvent.pointerDown(restartedBasePoint, {
      button: 0,
      buttons: 1,
      clientX: 210,
      clientY: 240,
      pointerId: 94
    });
    expect(pendingCanvasCommit.value).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 210,
      clientY: 240,
      pointerId: 94
    });
    await flush();

    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(pendingCanvasCommit.value).toMatchObject({ coordinatePointConversionRequestId: 902 });
    await flush();

    // Model a late duplicate delivery of the same terminal pointer gesture
    // while the authoritative post-edit evaluation is still pending.
    blockReactPointerBoundary = true;
    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 210,
      clientY: 240,
      pointerId: 91
    });
    blockReactPointerBoundary = false;
    await flush();

    const canvasCommit = pendingCanvasCommit.value;
    if (!canvasCommit) throw new Error("Expected the conversion Canvas commit");
    post({
      type: "canvasCommitResult",
      operationId: canvasCommit.operationId ?? 0,
      status: "accepted",
      documentVersion: 2
    });
    await flush();

    // The host can deliver the successful-target selection before the
    // post-edit document is authoritative in the Webview. It must remain
    // pending until the normal host document message applies the edit.
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    post({
      type: "commitText",
      sourceText: canvasCommit.sourceText,
      documentVersion: 2,
      reason: "edit"
    });
    await flush();

    const postEditState = useCadDocumentStore.getState();
    const postEditTargetA = postEditState.elements.find((element) => element.name === "TargetA");
    const postEditTargetB = postEditState.elements.find((element) => element.name === "TargetB");
    if (!postEditTargetA || !postEditTargetB) throw new Error("Expected post-edit target points");
    expect(postEditTargetA.id).not.toBe(targetA.id);
    expect(postEditTargetB.id).not.toBe(targetB.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([postEditTargetA.id, postEditTargetB.id]);
    lifecycle.evaluationCurrent = true;
    useCadUiStore.getState().setCanvasSelectionEligibility(
      postEditState.elements,
      new Set(postEditState.elements.map((element) => element.id))
    );
    await flush();
    expect(useCadUiStore.getState().selectedElementIds).toEqual([postEditTargetA.id, postEditTargetB.id]);

    const selectedNames = useCadUiStore.getState().selectedElementIds.map((elementId) =>
      useCadDocumentStore.getState().elements.find((element) => element.id === elementId)?.name
    );
    expect(selectedNames).toEqual(["TargetA", "TargetB"]);
    expect(selectedNames).not.toContain("Base");
    expect(selectedNames).not.toContain("BindingTarget");
    expect(messages.some((message) => message.type === "canvasCommit")).toBe(true);
    const conversionResult = messages.find((message): message is Extract<
      VscodeToExtensionMessage,
      { type: "coordinatePointConversionResult" }
    > => message.type === "coordinatePointConversionResult" && message.requestId === 902);
    expect(messages).toContainEqual(expect.objectContaining({
      type: "coordinatePointConversionResult", requestId: 901, status: "canceled"
    }));
    expect(conversionResult?.status).toBe("applied");
    expect(conversionResult?.successfulTargetIds).toEqual([targetA.id, targetB.id]);
    expect(conversionResult?.skippedTargets.map((target) => target.targetId)).toContain(bindingTarget.id);
    container.remove();
  });
});

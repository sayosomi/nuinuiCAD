import { act, render, screen } from "@testing-library/react";
import type { RefObject } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComputedLine, ComputedPoint, EvaluationResult } from "../types/geometry";
import { evaluateElements } from "../geometry/evaluate";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { pickModeSessionForTarget } from "../model/pickModeSession";
import { effectiveCompiledDocument, initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { VSCodeApp as VSCodeAppForTest } from "./VSCodeApp";

const drawingCanvasProps = vi.hoisted(() => ({
  evaluationIsCurrent: true,
  evaluation: { computedGeometry: new Map(), errors: [], warnings: [] } as EvaluationResult
}));

vi.mock("../geometry/productionEvaluationContext", () => ({
  buildEvaluationOptions: () => ({})
}));

vi.mock("../geometry/evaluationEngine", () => ({
  evaluateElementsWithRust: vi.fn(async () => ({}))
}));

vi.mock("../geometry/useEvaluationEngine", () => ({
  evaluationStateIsCurrentFor: () => drawingCanvasProps.evaluationIsCurrent,
  useEvaluationEngine: () => ({
    evaluation: drawingCanvasProps.evaluation
  })
}));

vi.mock("./VSCodeDrawingCanvas", () => ({
  VSCodeDrawingCanvas: ({ canvasFocusRef,immutableGeometryReveal }: { canvasFocusRef: RefObject<HTMLDivElement | null>;immutableGeometryReveal?: import("./canvasTemporaryRevealGeometry").TemporaryRevealPresentation|import("./logicalContainerReveal").LogicalContainerRevealPresentation|null }) =>
    <div ref={canvasFocusRef} data-testid="canvas" tabIndex={-1} data-query-reveal={immutableGeometryReveal?.kind} data-reveal-count={immutableGeometryReveal?.kind==="cohort"?immutableGeometryReveal.shapes.length:undefined} />
}));

vi.mock("./VSCodeBenchmarkCaptureRunner", () => ({
  VSCodeBenchmarkCaptureRunner: () => null
}));

const pointGeometry = (elementId: string, name: string, x: number, y: number): ComputedPoint => ({
  kind: "point",
  elementId,
  name,
  x,
  y
});

const lineGeometry = (
  elementId: string,
  name: string,
  start: ComputedPoint,
  end: ComputedPoint
): ComputedLine => ({
  kind: "line",
  elementId,
  name,
  startPointId: start.elementId,
  endPointId: end.elementId,
  start,
  end,
  length: Math.hypot(end.x - start.x, end.y - start.y),
  startAngleDeg: null,
  endAngleDeg: null,
  startTangentAngleDeg: null,
  endTangentAngleDeg: null
});

const setViewportRect = () => {
  vi.spyOn(screen.getByTestId("canvas"), "getBoundingClientRect").mockReturnValue({
    width: 400,
    height: 300
  } as DOMRect);
};

describe("VSCodeApp Reveal viewport fitting", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    drawingCanvasProps.evaluationIsCurrent = true;
    drawingCanvasProps.evaluation = { computedGeometry: new Map(), errors: [], warnings: [] };
  });

  it("refits and centers ordinary geometry even when it was already visible", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 50)",
      "line AB = segment(start: A, end: B)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    setViewportRect();
    useCadUiStore.getState().setCanvasViewport({ panX: 12, panY: -8, zoom: 1 });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 51 }
      }));
    });

    const state = useCadDocumentStore.getState();
    const pointA = state.elements.find((element) => element.name === "A")!;
    const pointB = state.elements.find((element) => element.name === "B")!;
    const line = state.elements.find((element) => element.name === "AB")!;
    const start = pointGeometry(pointA.id, pointA.name, 0, 0);
    const end = pointGeometry(pointB.id, pointB.name, 100, 50);
    drawingCanvasProps.evaluation.computedGeometry.set(line.id, lineGeometry(line.id, line.name, start, end));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 511,
          documentVersion: 51,
          normalizedSourceOffset: source.indexOf("AB = segment")
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(line.id);
    expect(useCadUiStore.getState().canvasViewport).toEqual({
      zoom: 3.36,
      panX: -168,
      panY: 84
    });
  });

  it("#2951 applies resolved derived geometry owners without any pointer hit and refuses stale requests", async () => {
    const source=[
      "nui 1",
      "point A=coordinate(x:0,y:0)","point B=coordinate(x:30,y:0)","point C=coordinate(x:15,y:10)",
      "arc Arc=arc(center:A,radius:20,start:0,end:90)",
      "arc OtherArc=arc(center:A,radius:20,start:0,end:90)",
      "curve Curve=bezier(start:A,end:B,startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:C,angle:45,incoming:5,outgoing:5)])",
      "curve OtherCurve=bezier(start:A,end:B,startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:C,angle:45,incoming:5,outgoing:5)])",
      "point FromCenter=offset(from:Arc#center,dx:0,dy:1)",
      "point FromKnot=offset(from:A,dx:Curve#intermediatePoints[1]#x,dy:1)"
    ].join("\n");
    const api={postMessage:vi.fn()};
    render(<VSCodeAppForTest api={api}/>);setViewportRect();
    const send=async(data:unknown)=>act(async()=>window.dispatchEvent(new MessageEvent("message",{data})));
    await send({type:"replaceTextDocument",sourceText:source,documentVersion:72});
    const elements=useCadDocumentStore.getState().elements;
    const byName=(name:string)=>elements.find(e=>e.name===name)!.id;
    const realContext=await vi.importActual<typeof import("../geometry/productionEvaluationContext")>("../geometry/productionEvaluationContext");
    const compiled=effectiveCompiledDocument(useCadDocumentStore.getState());
    const runtime=evaluateElements(elements,realContext.buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    Object.assign(drawingCanvasProps.evaluation,runtime);
    expect(runtime.errors).toEqual([]);
    const requests=[["Arc#center","Arc","OtherArc",29511],["Curve#intermediatePoints[1]#x","Curve","OtherCurve",29512]] as const;
    for(const [token,expected,decoy,requestId] of requests){
      await act(async()=>useCadUiStore.getState().setSelectedElementId(byName(decoy)));
      await send({type:"canvasNavigationRequest",requestId,documentVersion:72,
        normalizedSourceOffset:source.indexOf(token)+token.length-2});
      expect(useCadUiStore.getState().selectedElementId).toBe(byName(expected));
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type:"canvasNavigationResult",requestId,status:"resolved",degradations:[]
      }));
    }
    await send({type:"canvasRevealStarted",requestId:29514});
    await send({type:"canvasNavigationRequest",requestId:29513,documentVersion:72,normalizedSourceOffset:source.indexOf("Arc#center")+3});
    expect(useCadUiStore.getState().selectedElementId).toBe(byName("Curve"));
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("#2941 the host query shape is a temporary overlay and cannot enter normal selection or survive a stale request",async()=>{
    const source="nui 1\npoint A=coordinate(x:0,y:0)\npoint B=coordinate(x:4,y:0)";
    const api={postMessage:vi.fn()};
    render(<VSCodeAppForTest api={api}/>);setViewportRect();
    await act(async()=>window.dispatchEvent(new MessageEvent("message",{data:{type:"replaceTextDocument",sourceText:source,documentVersion:61}})));
    const elements=useCadDocumentStore.getState().elements;
    const a=elements.find(element=>element.name==="A")!;
    const b=elements.find(element=>element.name==="B")!;
    drawingCanvasProps.evaluation.computedGeometry.set(b.id,pointGeometry(b.id,b.name,4,0));
    drawingCanvasProps.evaluation.effectiveVisibleElementIds=new Set([b.id]);
    drawingCanvasProps.evaluation.effectiveEnabledElementIds=new Set([b.id]);
    drawingCanvasProps.evaluation.evaluatedElementIds=new Set([b.id]);
    await act(async()=>useCadUiStore.getState().setSelectedElementId(b.id));
    const priorSelected=useCadUiStore.getState().selectedElementId;
    const request={type:"canvasNavigationRequest",requestId:900,documentVersion:61,normalizedSourceOffset:source.indexOf("A=coordinate"),
      calculationOnlyReveal:{kind:"point",point:{x:7,y:2}}};
    const send=async(data:unknown)=>act(async()=>window.dispatchEvent(new MessageEvent("message",{data})));
    await send(request);
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("point");
    expect(useCadUiStore.getState().selectedElementId).toBe(priorSelected);
    expect(useCadUiStore.getState().selectedElementId).not.toBe(a.id);
    expect(drawingCanvasProps.evaluation.computedGeometry.has(a.id)).toBe(false);
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({type:"canvasNavigationResult",requestId:900,status:"resolved"}));
    await act(async()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"})));
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:901});
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("point");
    await send({type:"canvasRevealStarted",requestId:902});
    await send({...request,requestId:901});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:902});
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("point");
    await send({type:"replaceTextDocument",sourceText:source.replace("x:0","x:1"),documentVersion:62});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:903});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
  });

  it("#3295 exact hidden semantic target temporarily displays without replacing the visible statement owner or prior selection", async()=>{
    const source=["nui 1","layer Guide",
      "point Hidden in Guide = coordinate(x: 30, y: 20)",
      "point Unrelated in Guide = coordinate(x: 90, y: 70)",
      "point Owner = from(source: Hidden)","point Prior = coordinate(x: 1, y: 2)"].join("\n");
    const api={postMessage:vi.fn()};
    const view=render(<VSCodeAppForTest api={api}/>);setViewportRect();
    const send=async(data:unknown)=>act(async()=>window.dispatchEvent(new MessageEvent("message",{data})));
    await send({type:"replaceTextDocument",sourceText:source,documentVersion:3295});
    const state=useCadDocumentStore.getState(),compiled=effectiveCompiledDocument(state);
    const realContext=await vi.importActual<typeof import("../geometry/productionEvaluationContext")>("../geometry/productionEvaluationContext");
    const runtime=evaluateElements(state.elements,realContext.buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    Object.assign(drawingCanvasProps.evaluation,runtime);
    expect(runtime.errors).toEqual([]);
    const byName=(name:string)=>state.elements.find(element=>element.name===name)!.id;
    const layer=projectCanvasLayerPresentation({compiledDocument:compiled,elements:state.elements,evaluation:runtime,sourceVisibility:true})
      .layers.find(row=>row.name==="Guide")!;
    await act(async()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[layer.id,{rowId:layer.id,sourceVisible:true,visible:false}]])}));
    await send({type:"canvasNavigationRequest",requestId:32950,documentVersion:3295,normalizedSourceOffset:source.indexOf("Prior =")});
    expect(useCadUiStore.getState().selectedElementId).toBe(byName("Prior"));
    const originalHistory=useCadDocumentStore.getState().selectionPast;
    const originalLayerOverrides=useCadUiStore.getState().canvasLayerViewOverrides;
    const request={type:"canvasNavigationRequest",requestId:32951,documentVersion:3295,normalizedSourceOffset:source.lastIndexOf("Hidden")};
    await send(request);
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("cohort");
    expect(screen.getByTestId("canvas").getAttribute("data-reveal-count")).toBe("1");
    expect(useCadUiStore.getState().selectedElementId).toBe(byName("Prior"));
    expect(useCadDocumentStore.getState().selectionPast).toBe(originalHistory);
    expect(useCadUiStore.getState().canvasLayerViewOverrides).toBe(originalLayerOverrides);
    expect(api.postMessage).toHaveBeenCalledWith({type:"canvasNavigationResult",requestId:32951,status:"resolved",degradations:[]});
    await act(async()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"})));
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send(request); // delayed duplicate cannot resurrect the canceled overlay
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:32952});
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("cohort");
    await act(async()=>useCadUiStore.setState({showCanvasPoints:false}));
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:32953,normalizedSourceOffset:source.indexOf("Hidden in Guide")});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({type:"canvasNavigationResult",requestId:32953,status:"failed"}));
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    await act(async()=>useCadUiStore.setState({showCanvasPoints:true}));
    // Esc between Host start and its selected-occurrence/native receipt must
    // prevent a delayed fresh request from presenting any overlay.
    await send({type:"canvasRevealStarted",requestId:32954});
    await act(async()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"})));
    await send({...request,requestId:32954});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:32955});
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("cohort");
    // The shared immutable/temporary presentation accepts only the exact
    // evaluation object, even when an equivalent frame is newly current.
    drawingCanvasProps.evaluation={...drawingCanvasProps.evaluation};
    view.rerender(<VSCodeAppForTest api={api}/>);
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
    await send({...request,requestId:32956});
    expect(screen.getByTestId("canvas").getAttribute("data-query-reveal")).toBe("cohort");
    await send({type:"replaceTextDocument",documentVersion:3296,sourceText:source+"\n// modified"});
    expect(screen.getByTestId("canvas").hasAttribute("data-query-reveal")).toBe(false);
  });

  it("keeps the exact active Pick session while Reveal applies normal selection and framing", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 50)",
      "line AB = segment(start: A, end: B)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    setViewportRect();

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 61 }
      }));
    });

    const state = useCadDocumentStore.getState();
    const line = state.elements.find((element) => element.name === "AB")!;
    const target = { elementId: "target", parameterKey: "points" };
    const session = pickModeSessionForTarget("point", target, "ordered-multiple", [{
      kind: "point",
      key: "draft-point",
      anchor: { mode: "coordinate", x: 12, y: 8 }
    }]);
    useCadUiStore.setState({
      activePointPickTarget: { ...target, selectionCardinality: "ordered-multiple" },
      activePickModeSession: session,
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
    const start = pointGeometry(state.elements[0]!.id, state.elements[0]!.name, 0, 0);
    const end = pointGeometry(state.elements[1]!.id, state.elements[1]!.name, 100, 50);
    drawingCanvasProps.evaluation.computedGeometry.set(line.id, lineGeometry(line.id, line.name, start, end));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 611,
          documentVersion: 61,
          normalizedSourceOffset: source.indexOf("AB = segment")
        }
      }));
    });

    expect(useCadUiStore.getState().activePickModeSession).toEqual(session);
    expect(useCadUiStore.getState().activePointPickTarget).toEqual({
      ...target,
      selectionCardinality: "ordered-multiple"
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(line.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([line.id]);
    expect(useCadUiStore.getState().canvasViewport).toEqual({
      zoom: 3.36,
      panX: -168,
      panY: 84
    });
  });

  it("fits a pure namespace without inventing selectable geometry and invalidates its frame", async () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  point P = coordinate(x: 0, y: 0)",
      "  point Q = coordinate(x: 100, y: 50)",
      "}"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    setViewportRect();
    useCadUiStore.getState().setCanvasViewport({ panX: 30, panY: 10, zoom: 2 });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 54 }
      }));
    });

    const state=useCadDocumentStore.getState();
    expect(state.elements.map(e=>e.name)).toEqual(["P","Q"]);
    Object.assign(drawingCanvasProps.evaluation,evaluateElements(state.elements,{}));
    const selectionBefore=state.selectionPast;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data:{type:"canvasNavigationRequest",requestId:541,documentVersion:54,normalizedSourceOffset:source.indexOf("G {")}
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    expect(useCadUiStore.getState().canvasViewport).toEqual({panX:-168,panY:84,zoom:3.36});
    expect(useCadDocumentStore.getState().selectionPast).toBe(selectionBefore);
    expect(api.postMessage).toHaveBeenCalledWith({type:"canvasNavigationResult",requestId:541,status:"resolved",degradations:[]});
    expect(screen.getByTestId("canvas")).toHaveAttribute("data-query-reveal","logical-container");
    await act(async()=>window.dispatchEvent(new MessageEvent("message",{data:{
      type:"replaceTextDocument",documentVersion:55,sourceText:source+"\n// changed"
    }})));
    expect(screen.getByTestId("canvas")).not.toHaveAttribute("data-query-reveal");
  });

  it("fits and selects a concrete Module instance from its presented descendants", async () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  point Q = coordinate(x: 100, y: 50)",
      "}",
      "instance A = M()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    setViewportRect();
    useCadUiStore.getState().setCanvasViewport({ panX: -40, panY: 25, zoom: 2 });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 52 }
      }));
    });

    const state = useCadDocumentStore.getState();
    const instance = state.elements.find((element) => element.type === "moduleInstance" && element.name === "A")!;
    const childP = state.elements.find((element) => element.parentGroupId === instance.id && element.name === "P")!;
    const childQ = state.elements.find((element) => element.parentGroupId === instance.id && element.name === "Q")!;
    drawingCanvasProps.evaluation.computedGeometry.set(
      childP.id,
      pointGeometry(childP.id, childP.name, 0, 0)
    );
    drawingCanvasProps.evaluation.computedGeometry.set(
      childQ.id,
      pointGeometry(childQ.id, childQ.name, 100, 50)
    );

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 521,
          documentVersion: 52,
          normalizedSourceOffset: source.indexOf("A = M")
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(instance.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([instance.id]);
    expect(useCadUiStore.getState().canvasViewport).toEqual({
      zoom: 3.36,
      panX: -168,
      panY: 84
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 521,
      status: "resolved",
      degradations: []
    });
  });

  it("keeps the viewport and selection unchanged when a Module instance has no own presentation", async () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 80, y: 0)",
      "}",
      "instance A = M()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    setViewportRect();
    const initialViewport = { panX: 17, panY: -9, zoom: 4 };
    useCadUiStore.getState().setCanvasViewport(initialViewport);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 53 }
      }));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 531,
          documentVersion: 53,
          normalizedSourceOffset: source.indexOf("A = M")
        }
      }));
    });

    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
    expect(useCadUiStore.getState().canvasViewport).toEqual(initialViewport);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 531,
      status: "failed",
      reason: "no-revealable-runtime-target"
    });
  });
});

import { describe, expect, it, vi } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { ComputedOffsetLine, ComputedPolyline } from "../types/geometry";
import { canvasFillInteriorHitTest, projectCanvasFills, sameCanvasFillPath, traceCanvasSegments } from "./canvasFillPresentation";
import { renderCanvasGeometryFixture as renderCanvasGeometry } from "../../test/canvasRendererFixture";
import { hitTestCanvasGeometryAll, hitTestCanvasGeometryReceipts } from "./DrawingCanvasHitTest";

const canvasFixture = () => {
  const compiled = compileFreshCanonicalText([
    "nui 1", "style Filled {", "  width: 0px,", "  fill: #123456,", "  fillOpacity: 0.4,", "}",
    "style Solid {", "  width: 1px,", "  fill: #345678,", "}",
    "style Zero {", "  fill: #123456,", "  fillOpacity: 0,", "}",
    "style None {", "  fill: none,", "}",
    "line Painted [Filled] = polyline(points: [(0, 0), (10, 0), (10, 10), (0, 10)], closed: true)",
    "line Foremost [Solid] = polyline(points: [(0, 0), (10, 0), (10, 10), (0, 10)], closed: true)",
    "line Open [Filled] = polyline(points: [(0, 0), (10, 0), (10, 10), (0, 0)], closed: false)",
    "line Crossed [Filled] = polyline(points: [(0, 0), (10, 10), (0, 10), (10, 0)], closed: true)",
    "line Transparent [Zero] = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: true)",
    "line Unfilled [None] = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: true)"
  ].join("\n"));
  if (compiled.status === "fatal") throw new Error(JSON.stringify(compiled.diagnostics));
  const evaluation = evaluateElementsReference(compiled.doc.document.elements, buildEvaluationOptions({
    compiledDocument: compiled.doc, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex
  }));
  const asPolyline = (name: string): ComputedPolyline => {
    const element = compiled.doc.document.elements.find(candidate => candidate.name === name)!;
    const geometry = evaluation.computedGeometry.get(element.id);
    if (geometry?.kind !== "polyline") throw new Error(`Missing compiled polyline ${name}`);
    return geometry;
  };
  return { evaluation, asPolyline };
};

describe("#2404 evaluated Canvas fill projection", () => {
  it("#2763 matches only the same painted path and runtime occurrence", () => {
    const { asPolyline } = canvasFixture();
    const painted = asPolyline("Painted");
    const differentOccurrence = asPolyline("Foremost");
    const sameOccurrence = structuredClone(painted);
    expect(sameCanvasFillPath(painted, sameOccurrence)).toBe(true);
    expect(sameCanvasFillPath(painted, differentOccurrence)).toBe(false);
    expect(sameCanvasFillPath(painted, { ...sameOccurrence, closed: false })).toBe(false);
    sameOccurrence.segments[0]!.start.x += 1;
    expect(sameCanvasFillPath(painted, sameOccurrence)).toBe(false);
  });

  it("only paints eligible closed contours and keeps width zero, ordering and alpha stable", () => {
    const { evaluation, asPolyline } = canvasFixture();
    const painted = asPolyline("Painted"), foremost = asPolyline("Foremost");
    const fills = projectCanvasFills(evaluation);
    expect([...fills.keys()]).toEqual([painted.elementId, foremost.elementId]);
    expect(fills.get(painted.elementId)?.paint).toEqual({ color: { kind: "fixed", hex: "#123456" }, opacity: 0.4 });
    const events: unknown[] = [];
    let alpha = 1, color = "", width = 1;
    const stack: Array<[number, string, number]> = [];
    const ctx = {
      get globalAlpha() { return alpha; }, set globalAlpha(a: number) { alpha = a; },
      set fillStyle(c: string) { color = c; }, set lineWidth(w: number) { width = w; },
      clearRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      setLineDash: vi.fn(), save: () => stack.push([alpha, color, width]),
      restore: () => { [alpha, color, width] = stack.pop()!; },
      fill: (rule: CanvasFillRule) => events.push(["fill", color, alpha, rule]),
      stroke: () => events.push(["stroke", width, alpha])
    } as unknown as CanvasRenderingContext2D;
    const mirror = {
      groups: [{ sourceElementId: painted.elementId, closed: true, segments: painted.segments,
        stroke: { widthPx: 0, style: "solid" as const, color: { kind: "fixed" as const, hex: "#123456" } },
        fill: { color: { kind: "fixed" as const, hex: "#abcdef" }, opacity: 0.6 } }]
    };
    const size = {width: 200, height: 100}, viewport = {panX: 0, panY: 0, zoom: 1};
    const render = (showCanvasFills: boolean, selectedElementIdSet = new Set<string>(), mirrorVisible = true) =>
      renderCanvasGeometry({
        ctx, size, viewport, polylines: [painted, foremost], lines: [], arcs: [], curves: [], offsetLines: [], points: [],
        mirrorCopyPreviews: new Map([["mirror", mirror]]), canvasFills: fills, showCanvasFills,
        visibleElementIds: new Set([painted.elementId, foremost.elementId, ...(mirrorVisible ? ["mirror"] : [])]),
        effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
        selectedElementIdSet, selectedElementId: null,
        canvasGridSettings: { enabled: false, snapEnabled: false, spacingMm: 10, majorEvery: 5 },
        showCanvasPoints: true, isPointPickActive: false, isLinePickActive: false, isNumericReferencePickActive: false
      });
    render(true);
    expect(events.splice(0)).toEqual([
      ["fill", "#123456", 0.4, "nonzero"], ["fill", "#345678", 1, "nonzero"],
      ["stroke", 1, 1], ["fill", "#abcdef", 0.6, "nonzero"]
    ]);
    render(false);
    expect(events.splice(0)).toEqual([["stroke", 1, 1]]);
    render(true, new Set([painted.elementId]), false);
    expect(events.splice(0)).toEqual([
      ["fill", "#123456", 0.4, "nonzero"], ["fill", "#345678", 1, "nonzero"],
      ["stroke", 1, 1], ["stroke", 1.2, 1]
    ]);
    expect(alpha).toBe(1);
  });

  it("keeps an exact arc and Bezier in the common contour tracer", () => {
    const path = { moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(), bezierCurveTo: vi.fn() };
    traceCanvasSegments(path, { width: 200, height: 100 }, { panX: 4, panY: -4, zoom: 2 }, [
      { kind: "arc", start: { x: 4, y: 0 }, end: { x: 0, y: 4 }, center: { x: 0, y: 0 },
        radius: 4, startAngleDeg: 0, sweepAngleDeg: 90, length: 2 * Math.PI },
      { kind: "bezier", start: { x: 0, y: 4 }, control1: { x: -3, y: 5 }, control2: { x: 3, y: -3 },
        end: { x: 4, y: 0 }, length: 8 }
    ]);
    expect(path.moveTo.mock.calls).toEqual([[112, 46]]);
    expect(path.arc.mock.calls).toEqual([[104, 46, 8, -0, -Math.PI / 2, true]]);
    expect(path.bezierCurveTo.mock.calls).toEqual([[98, 36, 110, 52, 112, 46]]);
    expect(path.lineTo).not.toHaveBeenCalled();
  });

  it("keeps ordinary interior hit opt-in, projected, deduplicated and ordered", () => {
    const { asPolyline, evaluation } = canvasFixture();
    const painted = asPolyline("Painted"), foremost = asPolyline("Foremost");
    const open = asPolyline("Open");
    const canvasPath = new Set<unknown>();
    class TracePath {
      moveTo = vi.fn();
      lineTo = vi.fn();
    }
    vi.stubGlobal("Path2D", TracePath);
    try {
      const context = {
        save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
        isPointInPath: vi.fn((path: TracePath, x: number, y: number, rule: CanvasFillRule) => {
          canvasPath.add(path);
          expect(path.moveTo).toHaveBeenCalledWith(104, 46);
          expect(path.lineTo).toHaveBeenCalledWith(124, 26);
          expect(rule).toBe("nonzero");
          return x > 104 && x < 124 && y > 26 && y < 46;
        })
      };
      const fills = projectCanvasFills(evaluation);
      const inside = canvasFillInteriorHitTest(fills, {width: 200, height: 100}, {panX: 4, panY: -4, zoom: 2},
        () => context as unknown as CanvasRenderingContext2D);
      const args = {
        screen: {x: 114, y: 36}, lines: [], points: [],
        polylines: [painted, foremost, open].map(polyline => ({polyline, points: [{x:104, y:46}, {x:124, y:46}]}))
      };
      expect(hitTestCanvasGeometryAll(args)).toEqual([]);
      expect(hitTestCanvasGeometryAll({ ...args, isFilledInterior: inside }).map(x => x.elementId))
        .toEqual([foremost.elementId, painted.elementId]);
      expect(hitTestCanvasGeometryAll({ ...args, isFilledInterior: inside, screen: {x:114, y:45} }).map(x => x.elementId))
        .toEqual([open.elementId, foremost.elementId, painted.elementId]);
      expect(hitTestCanvasGeometryAll({ ...args, isFilledInterior: inside, screen: {x:145, y:36} })).toEqual([]);
      const paintedRanks = new Map([[foremost.elementId, 0], [painted.elementId, 1]]);
      const paintedHit=(id:string,screen:{x:number;y:number})=>{
        const rank=inside(id,screen)?paintedRanks.get(id):undefined;
        return rank===undefined?undefined:{rank,isCurrent:()=>true};
      };
      const pick = hitTestCanvasGeometryAll({
        ...args,
        polylines: [...args.polylines.slice(0, 2), {
          polyline: open, points: [{ x:104, y:36 }, { x:124, y:36 }]
        }],
        paintedFillHit: paintedHit
      });
      expect(pick.map(x => x.elementId)).toEqual([open.elementId, painted.elementId, foremost.elementId]);
      const facts = hitTestCanvasGeometryReceipts({
        ...args,
        polylines: [...args.polylines.slice(0, 2), {polyline:open,points:[{x:104,y:36},{x:124,y:36}]}],
        paintedFillHit:paintedHit
      });
      expect(facts.map(row=>[row.elementId,row.part,row.order,row.paintRank])).toEqual([
        [open.elementId,{kind:"stroke",distancePx:0},0,undefined],
        [painted.elementId,{kind:"fillInterior"},1,1],
        [foremost.elementId,{kind:"fillInterior"},2,0]
      ]);
      expect(facts[0]?.paintedFillReceipt).toBeUndefined();
      expect(facts.slice(1).map(row=>row.paintedFillReceipt?.isCurrent())).toEqual([true,true]);
      expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
      expect(context.save).toHaveBeenCalledTimes(context.restore.mock.calls.length);
      expect(canvasPath.size).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});


it("starts a new native offset subpath instead of bridging a trimmed gap",()=>{
  const path={moveTo:vi.fn(),lineTo:vi.fn(),arc:vi.fn(),bezierCurveTo:vi.fn()};
  traceCanvasSegments(path,{width:200,height:100},{panX:0,panY:0,zoom:1},[
    {kind:"line",start:{x:0,y:0},end:{x:20,y:0},length:20},
    {kind:"line",start:{x:80,y:0},end:{x:100,y:0},length:20}
  ],true);
  expect(path.moveTo.mock.calls).toEqual([[100,50],[180,50]]);
  expect(path.lineTo.mock.calls).toEqual([[120,50],[200,50]]);
});

it("uses the same disconnected native offset subpaths for fill hit testing",()=>{
  const point=(x:number)=>({kind:"point" as const,elementId:String(x),name:String(x),x,y:0});
  const geometry:ComputedOffsetLine={kind:"offsetLine",elementId:"gap",name:"gap",baseLineIds:[],start:point(0),end:point(100),closed:true,length:40,startTangentAngleDeg:0,endTangentAngleDeg:180,segments:[
    {kind:"line",start:point(0),end:point(20),length:20},{kind:"line",start:point(80),end:point(100),length:20}
  ]};
  class TracePath {moveTo=vi.fn();lineTo=vi.fn();}
  vi.stubGlobal("Path2D",TracePath);
  try{
    const context={save:vi.fn(),restore:vi.fn(),setTransform:vi.fn(),isPointInPath:vi.fn((path:TracePath)=>{
      expect(path.moveTo.mock.calls).toEqual([[100,50],[180,50]]);
      return false;
    })};
    const hit=canvasFillInteriorHitTest(new Map([["gap",{geometry,paint:{color:{kind:"fixed" as const,hex:"#123456"},opacity:1}}]]),{width:200,height:100},{panX:0,panY:0,zoom:1},()=>context as unknown as CanvasRenderingContext2D);
    expect(hit("gap",{x:150,y:50})).toBe(false);
    expect(context.isPointInPath).toHaveBeenCalledOnce();
  }finally{vi.unstubAllGlobals();}
});

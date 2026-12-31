import { describe, expect, it } from "vitest";
import {
  hitTestCanvasGeometry,
  hitTestCanvasGeometryAll,
  hitTestCanvasGeometryFrame,
  hitTestCanvasGeometryReceipts,
  hitTestLineMeasurementReceipts,
  hitTestLineMeasurementCandidates,
  hitTestLineCandidates,
  screenSpaceCumulativeLengthMidpoint,
  sampleOffsetLineScreenRuns,
  textHitBounds
} from "./DrawingCanvasHitTest";
import { proveStaticSegmentMoveSelectionAtPoint } from "./staticSegmentMoveCanvasOrderProof";
import type { ComputedLine, ComputedPoint, ComputedPolyline, ComputedArcLine, ComputedBezierCurve, ComputedOffsetLine, ComputedJoinedPath } from "../types/geometry";

const point = (elementId: string, name: string): ComputedPoint => ({
  kind: "point",
  elementId,
  name,
  x: 0,
  y: 0
});

const line = (elementId: string, name: string): ComputedLine => ({
  kind: "line",
  elementId,
  name,
  startPointId: null,
  endPointId: null,
  start: point(`${elementId}-start`, "start"),
  end: point(`${elementId}-end`, "end"),
  length: 100,
  startAngleDeg: 0,
  endAngleDeg: 0,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 0
});

const polyline = (): ComputedPolyline => {
  const start = { kind: "point" as const, elementId: "polyline-start", name: "start", x: 0, y: 0 };
  const corner = { kind: "point" as const, elementId: "polyline-corner", name: "corner", x: 50, y: 0 };
  const end = { kind: "point" as const, elementId: "polyline-end", name: "end", x: 50, y: 50 };
  return {
    kind: "polyline",
    elementId: "polyline",
    name: "Outline",
    segments: [
      { kind: "line", start, end: corner, length: 50 },
      { kind: "line", start: corner, end, length: 50 }
    ],
    closed: false,
    start,
    end,
    length: 100,
    startTangentAngleDeg: 0,
    endTangentAngleDeg: 90
  };
};

const textHitTest = (fontSizePx: number) => hitTestCanvasGeometry({
  screen: { x: 20, y: 10 },
  lines: [],
  texts: [{
    text: { elementId: "label", text: "text" },
    screen: { x: 0, y: 0 },
    fontSizePx
  }],
  points: []
});

describe("text Canvas hit testing", () => {
  it("uses the rendered font size for text bounds", () => {
    expect(textHitTest(3)).toBeNull();
    expect(textHitTest(30)).toBe("label");
  });
});

describe("Canvas identity hit candidates", () => {
  it("selects the whole polyline when any non-zero segment is hit", () => {
    expect(hitTestCanvasGeometry({
      screen: { x: 50, y: 25 },
      lines: [],
      polylines: [{ polyline: polyline(), points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }] }],
      points: []
    })).toBe("polyline");
  });

  it("returns frontmost categories first, later items first, and deduplicates by element id", () => {
    const hits = hitTestCanvasGeometryAll({
      screen: { x: 50, y: 50 },
      lines: [
        { line: line("line-a", "A"), start: { x: 0, y: 50 }, end: { x: 100, y: 50 } },
        { line: line("line-b", "B"), start: { x: 0, y: 50 }, end: { x: 100, y: 50 } }
      ],
      points: [
        { point: point("line-b", "B point"), screen: { x: 50, y: 50 } },
        { point: point("point-c", "C"), screen: { x: 50, y: 50 } }
      ]
    });

    expect(hits).toEqual([
      { elementId: "point-c", kind: "point", name: "C" },
      { elementId: "line-b", kind: "point", name: "B point" },
      { elementId: "line-a", kind: "line", name: "A" }
    ]);
    expect(hitTestCanvasGeometry({
      screen: { x: 50, y: 50 },
      lines: [],
      points: [{ point: point("point-c", "C"), screen: { x: 50, y: 50 } }]
    })).toBe("point-c");
  });

  it("orders every base category from front to back and deduplicates after ordering", () => {
    const hits = hitTestCanvasGeometryAll({
      screen: { x: 20, y: 20 },
      images: [{ image: { elementId: "image", name: "Image" }, corners: [
        { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }
      ] }],
      lines: [{ line: line("line", "Line"), start: { x: 0, y: 20 }, end: { x: 40, y: 20 } }],
      texts: [{
        text: { elementId: "text", name: "Text", text: "Text" },
        screen: { x: 0, y: 0 },
        fontSizePx: 20
      }],
      points: [
        { point: point("point", "Point"), screen: { x: 20, y: 20 } },
        { point: point("line", "Line point"), screen: { x: 20, y: 20 } }
      ]
    });

    expect(hits.map(({ elementId }) => elementId)).toEqual(["line", "point", "text", "image"]);
    expect(hits[0]).toEqual({ elementId: "line", kind: "point", name: "Line point" });
  });
});

describe("screen-space identity representative helpers", () => {
  it("uses cumulative screen length and safe zero-length fallbacks", () => {
    expect(screenSpaceCumulativeLengthMidpoint([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 101, y: 0 }
    ])).toEqual({ x: 50.5, y: 0 });
    expect(screenSpaceCumulativeLengthMidpoint([])).toEqual({ x: 0, y: 0 });
    expect(screenSpaceCumulativeLengthMidpoint([
      { x: 4, y: 5 },
      { x: 4, y: 5 }
    ])).toEqual({ x: 4, y: 5 });
    expect(screenSpaceCumulativeLengthMidpoint([
      { x: 8, y: 9 },
      { x: 8, y: 9 },
      { x: 8, y: 9 },
      { x: 8, y: 9 }
    ])).toEqual({ x: 8, y: 9 });
    expect(screenSpaceCumulativeLengthMidpoint([], { x: 7, y: 8 })).toEqual({ x: 7, y: 8 });
  });

  it("hits the rotated text block, not its axis-aligned bounding box", () => {
    const texts = [{ text: { elementId: "label", text: "AB\n日本", angleDeg: 30 }, screen: { x: 100, y: 100 }, fontSizePx: 4 }];
    const pick = (x: number, y: number) => hitTestCanvasGeometryAll({ screen: { x, y }, texts, lines: [], points: [] }).map(hit => hit.elementId);
    expect(pick(105, 102)).toEqual(["label"]);
    expect(pick(100.1, 96.1)).toEqual([]);
  });

  it("hits a rotated multiline label around its selected bottom-right point", () => {
    const texts = [{
      text: { elementId: "label", text: "AB\n日本", angleDeg: 90, anchorPosition: "bottomRight" as const },
      screen: { x: 100, y: 100 }, fontSizePx: 4
    }];
    const pick = (x: number, y: number) => hitTestCanvasGeometryAll({
      screen: { x, y }, texts, lines: [], points: []
    }).map(hit => hit.elementId);
    expect(pick(95, 104)).toEqual(["label"]);
    expect(pick(100, 100)).toEqual(["label"]);
    expect(pick(103, 96)).toEqual([]);
  });

  it("shares text hit bounds for the label representative center", () => {
    const bounds = textHitBounds({ text: "abc\ndef", screen: { x: 10, y: 20 }, fontSizePx: 10 });
    expect(bounds.left + bounds.width / 2).toBeCloseTo(19.3, 12);
    expect(bounds.top + bounds.height / 2).toBe(31);
  });
});


describe("#2761 normal selection uses authored order only for eligible co-hits", () => {
  const reversal = {
    behindBefore: "outline",
    inFrontBefore: "moved",
    layers: ["color", "draft"] as const,
    fillEligible: [true, false] as const
  };
  const order = { reversals: [reversal] };
  const moved = new Set(["moved"]);

  it.each([
    { name: "stroke co-hit when zoomed out", zoom: 1, fill: false, hidden: false, reverses: true },
    { name: "no co-hit when zoomed in", zoom: 10, fill: false, hidden: false, reverses: false },
    { name: "visible painted interior restores co-hit", zoom: 10, fill: true, hidden: false, reverses: true },
    { name: "hidden layer cannot enter the hit set", zoom: 1, fill: true, hidden: true, reverses: false }
  ])("$name", ({ zoom, fill, hidden, reverses }) => {
    const screen = { x: 50 * zoom, y: 3 * zoom };
    const bounds = [{ x: 0, y: 0 }, { x: 100 * zoom, y: 0 },
      { x: 100 * zoom, y: 20 * zoom }, { x: 0, y: 20 * zoom }, { x: 0, y: 0 }];
    const hits = {
      screen,
      lines: [{ line: line("moved", "Moved"), start: { x: 0, y: screen.y }, end: { x: 100 * zoom, y: screen.y } }],
      points: [],
      polylines: hidden ? [] : [{ polyline: { ...polyline(), elementId: "outline" }, points: bounds }],
      // Path2D containment comes from the acknowledged Canvas paint in
      // production. This polygon has the exact rectangular bounds above.
      ...(fill && !hidden ? { isFilledInterior: (id: string, at: typeof screen) =>
        id === "outline" && 0 < at.x && at.x < 100 * zoom && 0 < at.y && at.y < 20 * zoom } : {})
    };
    const before = { ...hits, paintRank: new Map([["outline", 0], ["moved", 1]]) };
    const after = { ...hits, paintRank: new Map([["outline", 1], ["moved", 0]]) };
    expect(hitTestCanvasGeometryAll(before).map(hit => hit.elementId))
      .toEqual(reverses ? ["moved", "outline"] : ["moved"]);
    expect(hitTestCanvasGeometryAll(after).map(hit => hit.elementId))
      .toEqual(reverses ? ["outline", "moved"] : ["moved"]);
    expect(proveStaticSegmentMoveSelectionAtPoint(order, moved, before, after))
      .toEqual(reverses ? [reversal] : []);
  });
});

describe("#2951 factual Canvas hit receipts", () => {
  it("keeps the winning identity, part, measured distance and rank independently of screen distance", () => {
    const args = {
      screen: { x: 20, y: 20 },
      lines: [
        { line: line("front", "same"), start: { x: 0, y: 24 }, end: { x: 40, y: 24 } },
        { line: line("rear", "same"), start: { x: 0, y: 20 }, end: { x: 40, y: 20 } },
        { line: line("excluded", "same"), start: { x: 0, y: 20 }, end: { x: 40, y: 20 } },
        { line: line("duplicate", "same"), start: { x: 0, y: 20 }, end: { x: 40, y: 20 } }
      ],
      points: [
        { point: point("duplicate", "same"), screen: { x: 23, y: 24 } },
        { point: point("point", "same"), screen: { x: 20, y: 28 } },
        { point: point("outside", "same"), screen: { x: 20, y: 28.01 } }
      ],
      paintRank: new Map([["front", 2], ["rear", 1], ["duplicate", 3]])
    };
    const result = hitTestCanvasGeometryReceipts(args);
    expect(result).toEqual([
      { elementId: "point", name: "same", kind: "point", part: { kind: "pointMarker", distancePx: 8 }, order: 0 },
      { elementId: "duplicate", name: "same", kind: "point", part: { kind: "pointMarker", distancePx: 5 }, order: 1 },
      { elementId: "front", name: "same", kind: "line", part: { kind: "stroke", distancePx: 4 }, order: 2, paintRank: 2 },
      { elementId: "rear", name: "same", kind: "line", part: { kind: "stroke", distancePx: 0 }, order: 3, paintRank: 1 }
    ]);
    expect(hitTestCanvasGeometryAll(args)).toEqual(result.map(({elementId, name, kind}) => ({elementId, name, kind})));
  });

  it("derives the non-fill hit fact from the same frame before identity deduplication", () => {
    const common={
      screen:{x:20,y:20},points:[],
      polylines:[{polyline:polyline(),points:[{x:0,y:0},{x:50,y:0},{x:50,y:50}]}],
      isFilledInterior:(id:string)=>id==="polyline",
      paintRank:new Map([["polyline",1]])
    };
    const onlyFill=hitTestCanvasGeometryFrame({...common,lines:[]});
    expect(onlyFill).toEqual({hits:[{elementId:"polyline",kind:"polyline",name:"Outline"}],hasNonFillHit:false});
    const overlapping={...common,lines:[{line:line("polyline","same owner"),start:{x:0,y:20},end:{x:40,y:20}}]};
    const frame=hitTestCanvasGeometryFrame(overlapping);
    expect(frame.hits).toEqual(onlyFill.hits); // fill wins same-ID ordering, but stroke fact still exists
    expect(frame.hasNonFillHit).toBe(true);
    expect(frame.hasNonFillHit).toBe(hitTestCanvasGeometryAll({...overlapping,isFilledInterior:undefined}).length>0);
    expect(hitTestCanvasGeometryReceipts(overlapping)[0]?.part.kind).toBe("fillInterior");
    const hidden={...overlapping,paintRank:new Map<string,number>()};
    expect(hitTestCanvasGeometryFrame(hidden)).toEqual({hits:[],hasNonFillHit:false});
  });

  it("does not walk a thousand stroke candidates twice just to distinguish fill-only selection",()=>{
    let reads=0;
    const lines=Array.from({length:1000},(_,i)=>({
      line:line("candidate-"+i,"same"),start:{get x(){reads++;return 0;},y:100+i*10},end:{x:50,y:100+i*10}
    }));
    const args={screen:{x:20,y:20},lines,points:[],
      polylines:[{polyline:polyline(),points:[{x:0,y:0},{x:50,y:0},{x:50,y:50}]}],
      isFilledInterior:(id:string)=>id==="polyline"};
    const before=hitTestCanvasGeometryAll(args);
    const ordinary=hitTestCanvasGeometryAll({...args,isFilledInterior:undefined});
    const twoQueryReads=reads;
    reads=0;
    const frame=hitTestCanvasGeometryFrame(args);
    expect(frame.hits).toEqual(before);expect(frame.hasNonFillHit).toBe(ordinary.length>0);
    expect(frame.hits).toHaveLength(1);expect(frame.hasNonFillHit).toBe(false);
    expect(reads).toBeGreaterThan(0);expect(reads*2).toBe(twoQueryReads);
  });

  it("retains painted evidence only for the winning fill hit, never a same-ID stroke",()=>{
    const fillProof={rank:2,isCurrent:()=>true};
    const args={
      screen:{x:20,y:20},points:[],
      polylines:[{polyline:polyline(),points:[{x:0,y:0},{x:50,y:0},{x:50,y:50}]}],
      paintedFillHit:(id:string)=>id==="polyline"?fillProof:undefined
    };
    const fill=hitTestCanvasGeometryReceipts({...args,lines:[]});
    expect(fill).toHaveLength(1);expect(fill[0]?.part.kind).toBe("fillInterior");
    expect(fill[0]?.paintedFillReceipt).toBe(fillProof);
    const stroke=hitTestCanvasGeometryReceipts({...args,
      lines:[{line:line("polyline","same owner"),start:{x:0,y:20},end:{x:40,y:20}}]});
    expect(stroke).toHaveLength(1);expect(stroke[0]?.part.kind).toBe("stroke");
    expect(stroke[0]?.paintedFillReceipt).toBeUndefined();
  });

  it("distinguishes actual text/image containment and the particular mirror path hit", () => {
    const args = {
      screen: { x: 20, y: 20 }, lines: [], points: [],
      texts: [{text: {elementId: "text", text: "Text", name: "text"}, screen: {x:0,y:0}, fontSizePx: 30}],
      images: [{image: {elementId: "image"}, corners: [{x:0,y:0},{x:40,y:0},{x:40,y:40},{x:0,y:40}]}],
      mirrorPreviewLines: [{elementId: "mirror", name: "mirror", paths: [
        [{x:0,y:40},{x:40,y:40}], [{x:0,y:23},{x:40,y:23}]
      ]}],
      paintRank:new Map([["text",2],["mirror",1]])
    };
    expect(hitTestCanvasGeometryReceipts(args)).toEqual([
      {elementId:"text",name:"text",kind:"text",part:{kind:"textBounds"},order:0,paintRank:2},
      {elementId:"mirror",name:"mirror",kind:"line",part:{kind:"mirrorPreview",distancePx:3,pathIndex:1},order:1,paintRank:1},
      {elementId:"image",name:"",kind:"image",part:{kind:"imageBounds"},order:2}
    ]);
  });

  it("preserves real projected stroke identities for arc, Bezier, offset, join and polyline", () => {
    const start = {...point("s","s"),x:0,y:0}, end = {...point("e","e"),x:100,y:0};
    const arc: ComputedArcLine = {
      kind:"arcLine",elementId:"arc",name:"arc",centerPointId:null,center:{...point("c","c"),x:50,y:0},
      start,end,radius:50,startAngleDeg:180,endAngleDeg:360,startTangentAngleDeg:270,endTangentAngleDeg:450,sweepAngleDeg:180,length:50*Math.PI
    };
    const curve: ComputedBezierCurve = {
      kind:"bezierCurve",elementId:"curve",name:"curve",startPointId:null,endPointId:null,intermediatePointIds:[],intermediateSlotIds:[],
      segments:[{startPointId:null,endPointId:null,start,end,control1:{x:30,y:0},control2:{x:70,y:0}}],
      length:100,startTangentAngleDeg:0,endTangentAngleDeg:0,startHandleAngleDeg:0,startHandleLength:30,endHandleAngleDeg:180,endHandleLength:30
    };
    const segment = {kind:"line" as const,start,end,length:100};
    const offset:ComputedOffsetLine = {kind:"offsetLine",elementId:"offset",name:"offset",baseLineIds:["line"],start,end,segments:[segment],closed:false,length:100,startTangentAngleDeg:0,endTangentAngleDeg:0};
    const join:ComputedJoinedPath = {kind:"joinedPath",elementId:"join",name:"join",pathIds:["line"],start,end,segments:[segment],closed:false,length:100,startTangentAngleDeg:0,endTangentAngleDeg:0};
    const points = [{x:0,y:0},{x:100,y:0}];
    const args = {
      screen:{x:0,y:0}, lines:[], points:[],
      arcs:[{arc,points:[{x:0,y:0},{x:50,y:-50},{x:100,y:0}]}], curves:[{curve,points}],
      offsetLines:[{line:offset,points}],joinedPaths:[{line:join,points}],
      polylines:[{polyline:polyline(),points:[{x:0,y:0},{x:50,y:0},{x:50,y:50}]}],
      paintRank:new Map([["arc",4],["curve",1],["offset",0],["join",2],["polyline",3]])
    };
    expect(hitTestCanvasGeometryReceipts(args)).toEqual([
      {elementId:"arc",kind:"arcLine",name:"arc",part:{kind:"stroke",distancePx:0},order:0,paintRank:4},
      {elementId:"polyline",kind:"polyline",name:"Outline",part:{kind:"stroke",distancePx:0},order:1,paintRank:3},
      {elementId:"join",kind:"joinedPath",name:"join",part:{kind:"stroke",distancePx:0},order:2,paintRank:2},
      {elementId:"curve",kind:"bezierCurve",name:"curve",part:{kind:"stroke",distancePx:0},order:3,paintRank:1},
      {elementId:"offset",kind:"offsetLine",name:"offset",part:{kind:"stroke",distancePx:0},order:4,paintRank:0}
    ]);
    const screen={x:0,y:0};
    const lines=[{line:line("line","line"),start,end},{line:arc,start,end,points:args.arcs[0]!.points},{line:curve,start,end,points}];
    expect(hitTestLineMeasurementReceipts({screen,lines}).map(r=>[r.line.elementId,r.property,r.part,r.distancePx,r.order])).toEqual([
      ["curve","length","stroke",0,0],["arc","length","stroke",0,1],["arc","startAngleDeg","start",0,2],["line","startAngleDeg","start",0,3]
    ]);
    expect(hitTestLineMeasurementCandidates({screen,lines}).map(r=>[r.line.elementId,r.property])).toEqual([
      ["curve","length"],["arc","length"],["arc","startAngleDeg"],["line","startAngleDeg"]
    ]);
    expect(hitTestLineCandidates({screen,lines}).map(r=>r.elementId)).toEqual(["curve","arc","line"]);
    expect(hitTestLineMeasurementReceipts({screen:{x:100,y:0},lines}).map(r=>[r.line.elementId,r.part])).toEqual([
      ["curve","stroke"],["arc","stroke"],["arc","end"],["line","end"]
    ]);
  });
});


it("does not hit a native offset gap as a fabricated connecting stroke",()=>{
  const point=(x:number)=>({kind:"point" as const,elementId:String(x),name:String(x),x,y:0});
  const line={kind:"offsetLine" as const,elementId:"offset-gap",name:"offset-gap",baseLineIds:[],start:point(0),end:point(100),closed:false,length:40,
    startTangentAngleDeg:0,endTangentAngleDeg:180,
    segments:[{kind:"line" as const,start:point(0),end:point(20),length:20},{kind:"line" as const,start:point(80),end:point(100),length:20}]};
  const runs=sampleOffsetLineScreenRuns(line,p=>p);
  expect(runs).toHaveLength(2);
  const joined={...line,kind:"joinedPath" as const,pathIds:[]};
  const joinedPaths=[{line:joined,points:[],runs:sampleOffsetLineScreenRuns(joined,p=>p)}];
  expect(hitTestCanvasGeometry({screen:{x:50,y:0},lines:[],points:[],joinedPaths})).toBeNull();
  expect(hitTestCanvasGeometry({screen:{x:90,y:0},lines:[],points:[],joinedPaths})).toBe("offset-gap");
  expect(hitTestCanvasGeometry({screen:{x:50,y:0},lines:[],points:[],offsetLines:[{line,points:runs.flat(),runs}]})).toBeNull();
  expect(hitTestCanvasGeometry({screen:{x:10,y:0},lines:[],points:[],offsetLines:[{line,points:runs.flat(),runs}]})).toBe("offset-gap");
  expect(hitTestLineCandidates({screen:{x:50,y:0},lines:[{line,points:runs.flat(),runs}]})).toEqual([]);
  expect(hitTestLineMeasurementCandidates({screen:{x:50,y:0},lines:[{line,points:runs.flat(),runs}]})).toEqual([]);
  expect(hitTestLineCandidates({screen:{x:10,y:0},lines:[{line,points:runs.flat(),runs}]})).toEqual([line]);
  expect(hitTestLineMeasurementCandidates({screen:{x:90,y:0},lines:[{line,points:runs.flat(),runs}]})).toEqual([{line,property:"length"}]);
});

import {describe,expect,it} from "vitest";
import {orderedPathStationFor,orderedSegmentStationFor} from "../geometry/linePaths";
import {stepRelativePathStationDrag,type RelativePathStationDragState} from "./relativePathStationDrag";
import type {ComputedOffsetLineSegment,ComputedJoinedPath,ComputedPoint} from "../geometry/evaluationTypes";
const p=(x:number,y:number):ComputedPoint=>({kind:"point",elementId:"",name:"",x,y});
const line=(start:ComputedPoint,end:ComputedPoint):ComputedOffsetLineSegment=>({kind:"line",start,end,length:Math.hypot(end.x-start.x,end.y-start.y)});
const path=(segments:ComputedOffsetLineSegment[]):ComputedJoinedPath=>({
  kind:"joinedPath",elementId:"path",name:"Path",pathIds:[],segments,start:segments[0]!.start,end:segments.at(-1)!.end,
  length:segments.reduce((total,segment)=>total+segment.length,0),closed:false,
  startTangentAngleDeg:null,endTangentAngleDeg:null
});
const state=(station:number,direction:-1|1|null=null):RelativePathStationDragState=>({station,direction});

describe("#2771 relative ordered path-station movement",()=>{
  it("uses the full oblique distance, clamps at the end, and immediately reverses",()=>{
    const traversal=orderedSegmentStationFor(p(0,0),p(20,0))!;
    let next=stepRelativePathStationDrag(traversal,state(10),6,8)!;
    expect(next).toEqual(state(20,1));
    next=stepRelativePathStationDrag(traversal,next,12,0)!;
    expect(next).toEqual(state(20,1));
    next=stepRelativePathStationDrag(traversal,next,-3,4)!;
    expect(next).toEqual(state(15,-1));
    expect(stepRelativePathStationDrag(traversal,next,0,4)).toEqual(next);
  });
  it.each([[-8,-5,0,-8],[-8,3,0,-5],[27,5,0,27],[27,-3,0,24],[27,-10,0,17]] as const)(
    "does not snap an existing out-of-range station %s on input %s,%s",(start,dx,dy,expected)=>{
      expect(stepRelativePathStationDrag(orderedSegmentStationFor(p(0,0),p(20,0))!,state(start),dx,dy)?.station).toBe(expected);
    });
  it("uses the ordered branch, even at two identical drawing coordinates",()=>{
    const geometry=path([line(p(0,0),p(10,0)),line(p(10,0),p(0,0))]);
    const fromStart=orderedPathStationFor(geometry,"start")!;
    expect(stepRelativePathStationDrag(fromStart,state(5),3,0)).toEqual(state(8,1));
    expect(stepRelativePathStationDrag(fromStart,state(15),3,0)).toEqual(state(12,-1));
    expect(stepRelativePathStationDrag(fromStart,state(10),-2,0)).toEqual(state(10));
    expect(stepRelativePathStationDrag(fromStart,state(10,1),-2,0)).toEqual(state(12,1));
    expect(stepRelativePathStationDrag(fromStart,state(10,-1),-2,0)).toEqual(state(8,-1));
    const fromEnd=orderedPathStationFor(geometry,"end")!;
    expect(stepRelativePathStationDrag(fromEnd,state(15),3,0)).toEqual(state(12,-1));
  });
  it("uses one-sided direction at a non-smooth corner without guessing ambiguous first input",()=>{
    const traversal=orderedPathStationFor(path([line(p(0,0),p(10,0)),line(p(10,0),p(10,10))]),"start")!;
    expect(stepRelativePathStationDrag(traversal,state(10),0,3)).toEqual(state(13,1));
    expect(stepRelativePathStationDrag(traversal,state(10),-3,0)).toEqual(state(7,-1));
    expect(stepRelativePathStationDrag(traversal,state(10),-3,4)).toEqual(state(10));
    expect(stepRelativePathStationDrag(traversal,state(10,1),-3,4)).toEqual(state(15,1));
  });
  it("uses the exact ordered arc direction at the station and reverse",()=>{
    const arc:ComputedOffsetLineSegment={kind:"arc",start:p(10,0),end:p(0,10),center:p(0,0),radius:10,
      startAngleDeg:0,sweepAngleDeg:90,length:5*Math.PI};
    const forward=orderedPathStationFor(path([arc]),"start")!;
    const reverse=orderedPathStationFor(path([arc]),"end")!;
    expect(stepRelativePathStationDrag(forward,state(0),0,4)).toEqual(state(4,1));
    expect(stepRelativePathStationDrag(reverse,state(0),4,0)).toEqual(state(4,1));
    expect(stepRelativePathStationDrag(forward,state(0),3,0)).toEqual(state(0));
    expect(stepRelativePathStationDrag(forward,state(forward.length),1,0)?.station).toBeCloseTo(forward.length-1,10);
  });
  it("reads the analytic cubic tangent at a canonical sampled station in both directions",()=>{
    const segment:ComputedOffsetLineSegment={kind:"bezier",start:p(0,0),control1:p(0,10),
      control2:p(10,10),end:p(10,0),length:20};
    const forward=orderedPathStationFor(path([segment]),"start")!;
    const reverse=orderedPathStationFor(path([segment]),"end")!;
    expect(stepRelativePathStationDrag(forward,state(0),3,0)).toEqual(state(0));
    expect(stepRelativePathStationDrag(forward,state(0),3,4)).toEqual(state(5,1));
    expect(stepRelativePathStationDrag(reverse,state(0),-3,4)).toEqual(state(5,1));
    const middle=forward.length/2;
    expect(stepRelativePathStationDrag(forward,state(middle),2,0)?.station).toBeCloseTo(middle+2,10);
    expect(stepRelativePathStationDrag(reverse,state(middle),2,0)?.station).toBeCloseTo(middle-2,10);
  });
  it("recovers a zero-handle endpoint and keeps the one-sided direction at a stationary fold",()=>{
    const stop:ComputedOffsetLineSegment={kind:"bezier",start:p(0,0),control1:p(0,0),control2:p(20,0),end:p(20,0),length:20};
    const forward=orderedPathStationFor(path([stop]),"start")!,reverse=orderedPathStationFor(path([stop]),"end")!;
    expect(stepRelativePathStationDrag(forward,state(0),5,0)).toEqual(state(5,1));
    expect(stepRelativePathStationDrag(forward,state(20),-5,0)).toEqual(state(15,-1));
    expect(stepRelativePathStationDrag(reverse,state(0),-5,0)).toEqual(state(5,1));
    expect(stepRelativePathStationDrag(reverse,state(20),5,0)).toEqual(state(15,-1));
    const folded:ComputedOffsetLineSegment={kind:"bezier",start:p(0,0),control1:p(20,0),control2:p(10,0),end:p(10,0),length:15};
    const traversal=orderedPathStationFor(path([folded]),"start")!;
    const fold=stepRelativePathStationDrag(traversal,state(0),12.5,0)!;
    expect(fold).toEqual(state(12.5,1));
    expect(stepRelativePathStationDrag(traversal,fold,-2,0)).toEqual(state(14.5,1));
    expect(stepRelativePathStationDrag(traversal,state(12.5,-1),-2,0)).toEqual(state(10.5,-1));
    expect(stepRelativePathStationDrag(traversal,state(12.5),-2,0)).toEqual(state(12.5));
  });
  it("rejects degenerate, disconnected and non-finite traversal or samples",()=>{
    expect(orderedSegmentStationFor(p(0,0),p(0,0))).toBeNull();
    expect(orderedSegmentStationFor(p(0,0),p(Infinity,0))).toBeNull();
    expect(orderedPathStationFor(path([line(p(0,0),p(1,0)),line(p(2,0),p(3,0))]),"start")).toBeNull();
    expect(stepRelativePathStationDrag(orderedSegmentStationFor(p(0,0),p(1,0))!,state(0),NaN,0)).toBeNull();
  });
});

it("uses the evaluator endpoint continuity threshold without welding the path",()=>{
 for(const end of ["start","end"] as const){
  const tiny=path([line(p(-1,0),p(0,0)),line(p(1e-9,0),p(1,0))]);
  const traversal=orderedPathStationFor(tiny,end);expect(traversal).not.toBeNull();
  expect(traversal!.length).toBe(1+(1-1e-9));
  expect(orderedPathStationFor(path([line(p(-1,0),p(0,0)),line(p(1.00001e-9,0),p(1,0))]),end)).toBeNull();
 }
});

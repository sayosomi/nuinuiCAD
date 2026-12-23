import { describe, expect, it } from "vitest";
import { lineTangentAngles, offsetLineEndpointMeasurements } from "./lineMeasurements";
import { finiteArithmeticPublicationMatches, sameConstructionPublication } from "./runtimeArithmeticPublication";
import type { ComputedOffsetLineSegment, ComputedPoint } from "./evaluationTypes";

const point = (id: string, x: number, y: number): ComputedPoint => ({ kind: "point", elementId: id, name: id, x, y });
const straight = (y: number) => {
  const start=point("start",0,0),end=point("end",0.1,y);
  return {kind:"line",elementId:"rail",name:"Rail",start,end,length:Math.hypot(end.x,end.y),...lineTangentAngles(start,end)};
};
const segmented = (kind: "offsetLine"|"joinedPath"|"polyline", y: number) => {
  const line=straight(y);
  const segments: ComputedOffsetLineSegment[]=[{kind:"line",start:line.start,end:line.end,length:line.length}];
  return {kind,elementId:"rail",name:"Rail",segments,length:line.length,...offsetLineEndpointMeasurements(segments)};
};

describe("construction publication derived metrics",()=>{
  it.each(["line","offsetLine","joinedPath","polyline"] as const)("validates %s angle from already-checked native primitives without increasing tolerance",kind=>{
    const reference=kind==="line"?straight(0.03):segmented(kind,0.03);
    const actual=kind==="line"?straight(0.03+1e-11):segmented(kind,0.03+1e-11);
    expect(finiteArithmeticPublicationMatches(reference.startTangentAngleDeg!,actual.startTangentAngleDeg!)).toBe(false);
    expect(sameConstructionPublication(reference,actual)).toBe(true);
    expect(sameConstructionPublication(reference,{...actual,startTangentAngleDeg:actual.startTangentAngleDeg!+1e-5})).toBe(false);
    expect(sameConstructionPublication(reference,{...actual,elementId:"foreign"})).toBe(false);
    const wrong=kind==="line"?straight(0.03+1e-6):segmented(kind,0.03+1e-6);
    expect(sameConstructionPublication(reference,wrong)).toBe(false);
    const missing: Partial<typeof actual>={...actual}; delete missing.startTangentAngleDeg;
    expect(sameConstructionPublication(reference,missing)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { lineTangentAngles, offsetLineEndpointMeasurements } from "./lineMeasurements";
import { finiteArithmeticPublicationMatches, sameConstructionPublication, witnessedArithmeticSanityMatches } from "./runtimeArithmeticPublication";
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
    expect(sameConstructionPublication(reference,actual)).toBe(false);
    expect(witnessedArithmeticSanityMatches(reference,actual)).toBe(true);
    expect(witnessedArithmeticSanityMatches(reference,{...actual,startTangentAngleDeg:actual.startTangentAngleDeg!+1e-5})).toBe(false);
    expect(sameConstructionPublication(reference,{...actual,elementId:"foreign"})).toBe(false);
    const wrong=kind==="line"?straight(0.03+1e-6):segmented(kind,0.03+1e-6);
    expect(sameConstructionPublication(reference,wrong)).toBe(false);
    const missing: Partial<typeof actual>={...actual}; delete missing.startTangentAngleDeg;
    expect(sameConstructionPublication(reference,missing)).toBe(false);
  });
  it("uses the existing parity precision only for witness sanity, not discrete identity",()=>{
    expect(witnessedArithmeticSanityMatches({kind:"number",value:1.000000000003},{kind:"number",value:1})).toBe(true);
    expect(witnessedArithmeticSanityMatches({kind:"number",value:359.9999999997},{kind:"number",value:0})).toBe(false);
    expect(witnessedArithmeticSanityMatches({kind:"point",elementId:"A",x:1},{kind:"point",elementId:"B",x:1})).toBe(false);
    expect(witnessedArithmeticSanityMatches({kind:"point",elementId:"A",x:1},{kind:"point",elementId:"A"})).toBe(false);
    const reference=straight(-5e-13);
    expect(reference.startAngleDeg).toBeGreaterThan(359);
    expect(witnessedArithmeticSanityMatches(reference,{...reference,startAngleDeg:0,startTangentAngleDeg:0})).toBe(true);
    expect(witnessedArithmeticSanityMatches(reference,{...reference,startAngleDeg:1,startTangentAngleDeg:1})).toBe(false);
  });

  it.each(["line","offsetLine","joinedPath","polyline"] as const)("does not admit a %s angle-presence change at the degenerate-segment threshold",kind=>{
    const row=(length:number)=>{
      const start=point("start",0,0),end=point("end",length,0);
      const segments:ComputedOffsetLineSegment[]=[{kind:"line",start,end,length}];
      return kind==="line"?{kind,start,end,length,...lineTangentAngles(start,end)}:
        {kind,segments,length,...offsetLineEndpointMeasurements(segments)};
    };
    const reference=row(1.04e-9),actual=row(0.96e-9);
    expect(reference.startTangentAngleDeg).toBe(0);
    expect(actual.startTangentAngleDeg).toBeNull();
    for(const [a,b] of [[reference,actual],[actual,reference]]){
      expect(sameConstructionPublication(a,b)).toBe(false);
      expect(witnessedArithmeticSanityMatches(a,b)).toBe(false);
    }
  });

});

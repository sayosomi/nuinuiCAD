import { describe, expect, it } from "vitest";
import { projectBezierHandleMotion } from "./bezierHandleDragProjection";

describe("shared Bezier handle projection",()=>{
  const start={anchor:{x:5,y:3},control:{x:15,y:3},storedAngleDeg:0,signedLength:10,storedAngleOffsetDeg:0}
  const end={anchor:{x:5,y:3},control:{x:-5,y:3},storedAngleDeg:0,signedLength:10,storedAngleOffsetDeg:180}
  it("preserves the old free angle convention for incoming and outgoing controls",()=>{
    expect(projectBezierHandleMotion(start,-10,20)).toEqual({angle:90,length:20})
    expect(projectBezierHandleMotion(end,10,-20)).toEqual({angle:90,length:20})
    expect(projectBezierHandleMotion(start,0,0)).toBeNull()
  })
  it("projects Shift along the authored handle, preserving signed length across the anchor",()=>{
    expect(projectBezierHandleMotion(start,-14,20,true)).toEqual({length:-4})
    expect(projectBezierHandleMotion(end,14,0,true)).toEqual({length:-4})
    const negative={...start,control:{x:1,y:3},signedLength:-4}
    expect(projectBezierHandleMotion(negative,9,20,true)).toEqual({length:5})
    expect(projectBezierHandleMotion(start,0,20,true)).toBeNull()
  })
  it("uses the stored direction for a zero-length shifted handle",()=>{
    const zero={...start,control:start.anchor,signedLength:0,storedAngleDeg:90}
    expect(projectBezierHandleMotion(zero,0,10,true)).toEqual({length:10})
    expect(projectBezierHandleMotion(zero,0,0,true)).toBeNull()
  })
})

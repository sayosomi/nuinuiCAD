import { describe, expect, it } from "vitest";
import { orderedSegmentStationFor } from "../geometry/linePaths";
import { RelativePathStationGesture } from "./relativePathStationGesture";

const line=()=>orderedSegmentStationFor({x:0,y:0},{x:10,y:0})!;
describe("relative path station gesture",()=>{
  it("replays pre-admission samples in order, not merely the last delta",()=>{
    const gesture=new RelativePathStationGesture();
    expect(gesture.record({x:20,y:0})).toBe(true);
    expect(gesture.record({x:15,y:0})).toBe(true);
    expect(gesture.admit(line(),5)).toBe(true);
    expect(gesture.value).toBe(5); // clamp at 10 then move backward 5
    expect(gesture.record({x:15,y:0})).toBe(true);
    expect(gesture.value).toBe(5);
    expect(gesture.record({x:18,y:4})).toBe(true);
    expect(gesture.value).toBe(10);
  });
  it("uses canonical ratio denominator, retains no-op signed zero",()=>{
    const gesture=new RelativePathStationGesture();
    expect(gesture.admit(line(),-0,10)).toBe(true);
    expect(gesture.record({x:0,y:4})).toBe(true);
    expect(Object.is(gesture.value,-0)).toBe(true);
    expect(gesture.record({x:3,y:8})).toBe(true);
    expect(gesture.value).toBe(0.5);
  });
  it("moves an out-of-range opening station inward without snapping",()=>{
    const gesture=new RelativePathStationGesture();
    expect(gesture.admit(line(),15)).toBe(true);
    expect(gesture.record({x:-2,y:0})).toBe(true);
    expect(gesture.value).toBe(13);
    expect(gesture.record({x:-1,y:0})).toBe(true);
    expect(gesture.value).toBe(13);
  });
  it("refuses nonfinite samples and invalid denominator",()=>{
    const gesture=new RelativePathStationGesture();
    expect(gesture.record({x:Infinity,y:0})).toBe(false);
    expect(gesture.admit(line(),0,0)).toBe(false);
    expect(gesture.admit(line(),0,10)).toBe(true);
  });
});

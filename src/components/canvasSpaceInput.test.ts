import { describe,expect,it } from "vitest";
import { CanvasSpaceInput,isCanvasSpaceKey } from "./canvasSpaceInput";

describe("shared Canvas Space ownership",()=>{
  it("preserves the initial unmodified Pick session across repeated keydown and applies once on release",()=>{
    const space=new CanvasSpaceInput<object>(),pick={},later={};
    space.press(false,true,pick);space.press(true,true,later);
    expect(space.held).toBe(true);
    space.release();
    expect(space.held).toBe(false);
    expect(space.takePending()).toBe(pick);
    expect(space.takePending()).toBeNull();
  });
  it("Space-pan consumes the tap and blur clears both identities",()=>{
    const space=new CanvasSpaceInput<object>(),pick={};
    space.press(false,true,pick);space.cancelTap();
    expect(space.held).toBe(true);space.release();expect(space.takePending()).toBeNull();
    space.press(false,true,pick);space.clear();
    expect(space.held).toBe(false);expect(space.takePending()).toBeNull();
    space.press(false,false,pick);space.release();expect(space.takePending()).toBeNull();
  });
  it("detects only Space keys",()=>{
    expect(isCanvasSpaceKey({key:" ",code:"Space"})).toBe(true);
    expect(isCanvasSpaceKey({key:"Unidentified",code:"Space"})).toBe(true);
    expect(isCanvasSpaceKey({key:"Escape",code:"Escape"})).toBe(false);
  });
});

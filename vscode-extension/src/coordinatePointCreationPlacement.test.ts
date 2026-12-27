import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";
import { coordinatePointCreationPlacementFor, coordinatePointCreationPositionIsValid, sameCoordinatePointCreationSurface } from "./coordinatePointCreationPlacement";
const doc = (text:string,version=4,path="file:///a/pattern.nui")=>{
  const lines=text.split(/\r?\n/);
  return {version,uri:{toString:()=>path},lineCount:lines.length,lineAt:(n:number)=>({text:lines[n]})} as unknown as vscode.TextDocument;
};
const editor=(document:vscode.TextDocument,line:number,character:number)=>({
  document,selection:{active:{line,character}}
}) as vscode.TextEditor;

describe("#3223 exact live coordinate-point Source placement",()=>{
  it.each(["\n","\r\n"])("uses the currently visible exact document's caret and not an unrelated Source (%s)",newline=>{
    const a=doc(["nui 1","// before","","point P=coordinate(x:1,y:2)"].join(newline));
    const b=doc("nui 1\n// same filename",4,"file:///b/pattern.nui");
    const visibleA=editor(a,2,0),visibleB=editor(b,1,1);
    expect(coordinatePointCreationPlacementFor(a,[visibleB,visibleA])).toMatchObject({
      kind:"visible",position:{documentVersion:4,line:2,character:0},editors:[visibleA]
    });
    expect(coordinatePointCreationPlacementFor(a,[visibleB])).toEqual({
      kind:"hidden",position:{documentVersion:4,line:3,character:a.lineAt(3).text.length},editors:[]
    });
  });
  it("uses current EOF with or without a final physical newline, ignoring stale editors from the same URI",()=>{
    for(const text of ["nui 1\npoint P=coordinate(x:1,y:2)","nui 1\r\npoint P=coordinate(x:1,y:2)\r\n"]){
      const a=doc(text,9),reopened=doc(text,9);
      expect(coordinatePointCreationPlacementFor(a,[editor(reopened,0,0)])).toMatchObject({
        kind:"hidden",position:{documentVersion:9,line:a.lineCount-1,character:a.lineAt(a.lineCount-1).text.length}
      });
    }
  });
  it("rejects invalid visible carets and two conflicting visible editors without falling back",()=>{
    const a=doc("nui 1\n");
    for(const [line,character] of [[-1,0],[0,30],[2,0],[0,1.5]])expect(coordinatePointCreationPlacementFor(a,[editor(a,line,character)])).toBeNull();
    expect(coordinatePointCreationPlacementFor(a,[editor(a,0,0),editor(a,1,0)])).toBeNull();
    expect(coordinatePointCreationPlacementFor(a,[editor(a,1,0),editor(a,1,0)])).toMatchObject({kind:"visible",position:{line:1,character:0}});
    expect(coordinatePointCreationPositionIsValid(a,{documentVersion:3,line:1,character:0})).toBe(false);
  });
  it("binds a continuation to its exact set of visible editors regardless of list order",()=>{
    const a=doc("nui 1\n");
    const x=editor(a,1,0), y=editor(a,1,0);
    const captured=coordinatePointCreationPlacementFor(a,[x,y])!;
    expect(sameCoordinatePointCreationSurface(captured,coordinatePointCreationPlacementFor(a,[y,x])!)).toBe(true);
    expect(sameCoordinatePointCreationSurface(captured,coordinatePointCreationPlacementFor(a,[x])!)).toBe(false);
    expect(sameCoordinatePointCreationSurface(captured,coordinatePointCreationPlacementFor(a,[])!)).toBe(false);
    expect(sameCoordinatePointCreationSurface(captured,coordinatePointCreationPlacementFor(a,[x,editor(a,1,0)])!)).toBe(false);
  });
});

import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { ImmutableGeometryRevealOverlay } from "./ImmutableGeometryRevealOverlay";
import type { ImmutableGeometryReveal } from "./canvasImmutableGeometryReveal";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const point = (x:number,y:number) => ({x,y});
const size = {width:400,height:200};
const viewport = {panX:0,panY:0,zoom:1};
const theme = LEGACY_CANVAS_THEME;
const cases: {shape:ImmutableGeometryReveal;anchor:{x:number;y:number}}[] = [
  {shape:{kind:"point",point:point(10,10),displayName:"HiddenPoint"},anchor:point(10,10)},
  {shape:{kind:"path",segments:[{kind:"line",start:point(0,0),end:point(20,0)}],displayName:"HiddenLine"},anchor:point(10,0)},
  {shape:{kind:"path",segments:[{kind:"arc",center:point(0,0),radius:10,startAngleDeg:0,sweepAngleDeg:180}],displayName:"HiddenArc"},anchor:point(0,10)},
  {shape:{kind:"path",segments:[{kind:"bezier",start:point(0,0),control1:point(0,8),control2:point(20,8),end:point(20,0)}],displayName:"HiddenBezier"},anchor:point(10,6)},
  {shape:{kind:"path",segments:[{kind:"line",start:point(0,0),end:point(4,0)},{kind:"line",start:point(4,0),end:point(20,0)}],displayName:"HiddenJoined"},anchor:point(10,0)},
  {shape:{kind:"point",point:point(20,0),displayName:"HiddenLine.end"},anchor:point(20,0)}
];

it.each(cases)("uses independent name settings and current ordinary screen offsets for $shape.displayName",({shape,anchor}) => {
  const stroke=vi.fn();
  const context=new Proxy({stroke},{get:(target,key)=>key==="stroke"?target.stroke:()=>undefined,set:()=>true}) as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(context);
  const view=render(<ImmutableGeometryRevealOverlay {...{shape,size,viewport,theme}} showPointNames={false} showGeometryNames={false}/>);
  const name=()=>view.container.querySelectorAll("[data-immutable-geometry-reveal-name]");
  const highlight=()=>view.container.querySelector("[data-immutable-geometry-reveal]");
  for(const [showPointNames,showGeometryNames] of [[false,false],[true,false],[true,true],[false,true],[false,false]]){
    view.rerender(<ImmutableGeometryRevealOverlay {...{shape,size,viewport,theme,showPointNames,showGeometryNames}}/>);
    expect(highlight()).not.toBeNull();
    const shown=shape.kind==="point"?showPointNames:showGeometryNames;
    expect(name()).toHaveLength(shown?1:0);
    if(shown){
      expect(name()[0]?.textContent).toBe(shape.displayName);
      expect(Number(name()[0]?.getAttribute("x"))).toBeCloseTo(200+anchor.x+8,5);
      expect(Number(name()[0]?.getAttribute("y"))).toBeCloseTo(100-anchor.y-8,5);
      expect(name()[0]?.getAttribute("fill")).toBe(theme.info);
      expect((name()[0] as SVGElement).style.pointerEvents).toBe("none");
    }
  }
  // Pan/zoom/viewport and theme changes update the present display without new Reveal.
  view.rerender(<ImmutableGeometryRevealOverlay shape={shape} size={{width:600,height:400}}
    viewport={{panX:13,panY:-21,zoom:2}} theme={{...theme,info:"#abcded"}}
    showPointNames showGeometryNames/>);
  expect(name()).toHaveLength(1);
  expect(Number(name()[0]?.getAttribute("x"))).toBeCloseTo(300+13+2*anchor.x+8,5);
  expect(Number(name()[0]?.getAttribute("y"))).toBeCloseTo(200-21-2*anchor.y-8,5);
  expect(name()[0]?.getAttribute("fill")).toBe("#abcded");
  expect(stroke).toHaveBeenCalled();
  view.rerender(<ImmutableGeometryRevealOverlay shape={{...shape,displayName:undefined}} {...{size,viewport,theme}}
    showPointNames showGeometryNames/>);
  expect(name()).toHaveLength(0);
  expect(highlight()).not.toBeNull();
});

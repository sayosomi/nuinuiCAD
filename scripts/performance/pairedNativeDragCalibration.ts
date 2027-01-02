import assert from "node:assert/strict";
import type {BenchmarkRenderSurface} from "../../src/performance/benchmarkResultSchema";
import type {DragPoint} from "./preparePairedDragFixture";
export type CanvasRect=Readonly<{x:number;y:number;width:number;height:number}>;
export type CanvasClientRect=CanvasRect&Readonly<{clientWidth:number;clientHeight:number;backingWidth:number;backingHeight:number}>;
/** Use the real renderer's logical coordinate transform (integer client
 * size), not fractional layout bounds. The actual DOM rect still owns the
 * input origin and verifies both physical points are on the real surface. */
export function calibrateNativeDragPointer(pageRect:CanvasRect,localRect:CanvasClientRect,surface:BenchmarkRenderSurface,viewport:{zoom:number;panX:number;panY:number},target:DragPoint,delta:DragPoint){
  assert([pageRect.x,pageRect.y,pageRect.width,pageRect.height,localRect.x,localRect.y,localRect.width,localRect.height,viewport.zoom,viewport.panX,viewport.panY,target.x,target.y,delta.x,delta.y].every(Number.isFinite));
  assert(pageRect.width>0&&pageRect.height>0&&viewport.zoom>0);
  assert.equal(pageRect.width,localRect.width);assert.equal(pageRect.height,localRect.height);
  assert.equal(localRect.clientWidth,surface.cssWidthPx);assert.equal(localRect.clientHeight,surface.cssHeightPx);
  assert.equal(localRect.backingWidth,surface.backingWidthPx);assert.equal(localRect.backingHeight,surface.backingHeightPx);
  const driverPageOrigin={x:pageRect.x-localRect.x,y:pageRect.y-localRect.y};
  const start={x:pageRect.x+localRect.clientWidth/2+viewport.panX+target.x*viewport.zoom,y:pageRect.y+localRect.clientHeight/2+viewport.panY-target.y*viewport.zoom};
  const end={x:start.x+delta.x*viewport.zoom,y:start.y-delta.y*viewport.zoom};
  for(const point of [start,end])assert(point.x>=pageRect.x&&point.x<pageRect.x+pageRect.width&&point.y>=pageRect.y&&point.y<pageRect.y+pageRect.height,"gesture target must be on actual canvas");
  return {start,end,driverPageOrigin};
}

import type { ComputedImage } from "../types/geometry";
import type { CanvasViewport } from "../state/cadUiStore";
import { worldToScreen, type ViewportSize } from "./canvasViewport";

/** Shared current image placement for the ordinary renderer and the
 * read-only temporary Reveal overlay. The caller owns asset admission. */
export const paintCanvasImageProjection = (
  ctx:CanvasRenderingContext2D,image:ComputedImage,size:ViewportSize,viewport:CanvasViewport,
  paint:(width:number,height:number)=>void
) => {
  const origin=worldToScreen(image.origin,size,viewport);
  ctx.save();
  try{
    ctx.translate(origin.x,origin.y);
    ctx.rotate(-(image.angleDeg*Math.PI/180));
    ctx.scale(image.mirrorX?-1:1,1);
    paint(image.widthMm*viewport.zoom,image.heightMm*viewport.zoom);
  }finally{ctx.restore();}
};

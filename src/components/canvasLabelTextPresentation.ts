import { textHitCorners } from "./DrawingCanvasHitTest";
import type { CanvasOverlayText } from "./DrawingCanvasTypes";

/** The canonical Canvas SVG label origin/rotation, reused by read-only Reveal. */
export const canvasLabelTextRunProps=({text,screen,fontSizePx,labelReceipt}:CanvasOverlayText,fontFamily?:string)=>{
  const origin=text.anchorPosition&&text.anchorPosition!=="topLeft"
    ? textHitCorners({text:text.text,screen,fontSizePx,labelReceipt,angleDeg:text.angleDeg,
      anchorPosition:text.anchorPosition})[0]??screen:screen;
  return {text:text.text,fontFamily,x:origin.x,y:origin.y,anchor:"top-left" as const,fontSize:fontSizePx,
    transform:text.angleDeg?`rotate(${-(text.angleDeg%360)} ${origin.x} ${origin.y})`:undefined};
};

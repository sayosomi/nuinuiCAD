import { useLayoutEffect, useRef } from "react";
import type { ImmutableGeometryReveal } from "./canvasImmutableGeometryReveal";
import { worldToScreen } from "../geometry/viewport";
import { traceCanvasSegments } from "../components/canvasFillPresentation";
import { canvasIdentityLabelPosition, samplePathSegmentScreenPoints, screenSpaceCumulativeLengthMidpoint } from "../components/DrawingCanvasHitTest";
import type { CanvasTheme } from "../components/canvasTheme";

/** Presentation only: no element ID, hit region, layer membership, or editor
 * state. The normal Canvas path projector traces the current native shape. */
export const ImmutableGeometryRevealOverlay=({shape,size,viewport,theme,showPointNames,showGeometryNames}:{
  shape:ImmutableGeometryReveal;
  size:Parameters<typeof worldToScreen>[1];
  viewport:Parameters<typeof worldToScreen>[2];
  theme:CanvasTheme;
  showPointNames:boolean;
  showGeometryNames:boolean;
})=>{
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const canvas=ref.current,ctx=canvas?.getContext("2d");
    if(!canvas||!ctx)return;
    const ratio=window.devicePixelRatio||1;
    canvas.width=Math.max(1,Math.round(size.width*ratio));
    canvas.height=Math.max(1,Math.round(size.height*ratio));
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,size.width,size.height);
    ctx.strokeStyle=theme.info;
    ctx.lineWidth=3;ctx.lineCap="round";ctx.setLineDash([7,4]);ctx.beginPath();
    if(shape.kind==="point"){
      const point=worldToScreen(shape.point,size,viewport);
      ctx.arc(point.x,point.y,6,0,2*Math.PI);
    }else traceCanvasSegments(ctx,size,viewport,shape.segments);
    ctx.stroke();
  },[shape,size,viewport,theme.info]);
  const showName = shape.displayName && (shape.kind === "point" ? showPointNames : showGeometryNames);
  const screen = (point: Parameters<typeof worldToScreen>[0]) => worldToScreen(point,size,viewport);
  const nameAnchor = showName
    ? shape.kind === "point" ? screen(shape.point) :
      screenSpaceCumulativeLengthMidpoint(shape.segments.flatMap(segment => samplePathSegmentScreenPoints(segment,screen)))
    : null;
  const layerStyle = {position:"absolute" as const,inset:0,pointerEvents:"none" as const,width:size.width,height:size.height};
  return <><canvas ref={ref} aria-hidden="true" data-immutable-geometry-reveal={shape.kind}
    style={layerStyle}/>
    {nameAnchor ? <svg aria-hidden="true" style={layerStyle}>
      <text data-immutable-geometry-reveal-name {...canvasIdentityLabelPosition(nameAnchor)}
        fill={theme.info} style={{fontSize:12,pointerEvents:"none"}}>{shape.displayName}</text>
    </svg> : null}</>;
};

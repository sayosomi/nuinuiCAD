import { useLayoutEffect, useRef } from "react";
import type { TemporaryRevealPresentation, TemporaryRevealShape } from "./canvasTemporaryRevealGeometry";
import { worldToScreen } from "../geometry/viewport";
import { traceCanvasSegments } from "../components/canvasFillPresentation";
import { canvasIdentityLabelPosition, samplePathSegmentScreenPoints, screenSpaceCumulativeLengthMidpoint, textHitCorners } from "../components/DrawingCanvasHitTest";
import type { CanvasTheme } from "../components/canvasTheme";
import { imageWorldCorners } from "../geometry/imageGeometry";
import { LabelTextRuns } from "../components/LabelTextRuns";
import { canvasLabelTextRunProps } from "../components/canvasLabelTextPresentation";

/** Presentation only: no element ID, hit region, layer membership, or editor
 * state. The normal Canvas path/label projector traces the current native shape. */
export const ImmutableGeometryRevealOverlay=({shape,size,viewport,theme,showPointNames,showGeometryNames,labelFontFamily,labelFontReady=true}:{
  shape:TemporaryRevealPresentation;
  size:Parameters<typeof worldToScreen>[1];
  viewport:Parameters<typeof worldToScreen>[2];
  theme:CanvasTheme;
  showPointNames:boolean;
  showGeometryNames:boolean;
  labelFontFamily?:string;
  labelFontReady?:boolean;
})=>{
  const ref=useRef<HTMLCanvasElement>(null);
  const screen = (point: Parameters<typeof worldToScreen>[0]) => worldToScreen(point,size,viewport);
  const shapes:readonly TemporaryRevealShape[]=shape.kind==="cohort"?shape.shapes:[shape];
  useLayoutEffect(()=>{
    const canvas=ref.current,ctx=canvas?.getContext("2d");
    if(!canvas||!ctx)return;
    const ratio=window.devicePixelRatio||1;
    canvas.width=Math.max(1,Math.round(size.width*ratio));
    canvas.height=Math.max(1,Math.round(size.height*ratio));
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,size.width,size.height);
    ctx.strokeStyle=theme.info;
    ctx.lineWidth=3;ctx.lineCap="round";ctx.setLineDash([7,4]);
    const polygon=(points:readonly {x:number;y:number}[])=>{
      if(!points.length)return;
      ctx.moveTo(points[0]!.x,points[0]!.y);
      for(const point of points.slice(1))ctx.lineTo(point.x,point.y);
      ctx.closePath();
    };
    for(const item of shape.kind==="cohort"?shape.shapes:[shape]){
      ctx.beginPath();
      if(item.kind==="point"){
        const point=worldToScreen(item.point,size,viewport);
        ctx.arc(point.x,point.y,6,0,2*Math.PI);
      }else if(item.kind==="path")traceCanvasSegments(ctx,size,viewport,item.segments);
      else if(item.kind==="text"){
        // The admitted native layout still proves the exact extent while the
        // normal current local face loads. Never paint a substitute glyph.
        polygon(textHitCorners({text:item.text.text,screen:worldToScreen(item.text.anchor!,size,viewport),
          fontSizePx:item.text.fontSize*viewport.zoom,labelReceipt:item.labelReceipt,angleDeg:item.text.angleDeg,
          anchorPosition:item.text.anchorPosition}));
      }else{
        const origin=worldToScreen(item.image.origin,size,viewport);
        ctx.save();
        ctx.translate(origin.x,origin.y);
        ctx.rotate(-(item.image.angleDeg*Math.PI/180));
        ctx.scale(item.image.mirrorX?-1:1,1);
        ctx.drawImage(item.asset,0,0,item.image.widthMm*viewport.zoom,item.image.heightMm*viewport.zoom);
        ctx.restore();
        polygon(imageWorldCorners(item.image).map(point=>worldToScreen(point,size,viewport)));
      }
      ctx.stroke();
    }
  },[shape,size,viewport,theme.info,labelFontReady]);
  const showNameFor=(item:TemporaryRevealShape)=>item.displayName&&(item.kind==="point"?showPointNames:showGeometryNames);
  const nameAnchorFor=(item:TemporaryRevealShape)=>{
    switch(item.kind){
      case "point":return screen(item.point);
      case "path":return screenSpaceCumulativeLengthMidpoint(item.segments.flatMap(segment=>samplePathSegmentScreenPoints(segment,screen)));
      case "text":case "image":return screen({x:(item.bounds.minX+item.bounds.maxX)/2,y:(item.bounds.minY+item.bounds.maxY)/2});
    }
  };
  const layerStyle = {position:"absolute" as const,inset:0,pointerEvents:"none" as const,width:size.width,height:size.height};
  return <><canvas ref={ref} aria-hidden="true" data-immutable-geometry-reveal={shape.kind} data-layer-only-reveal-count={shape.kind==="cohort"?shapes.length:undefined} style={layerStyle}/>
    <svg aria-hidden="true" style={layerStyle}>
      {shapes.map((item,index)=>item.kind==="text"&&labelFontReady?<LabelTextRuns key={`text-${index}`}
        {...canvasLabelTextRunProps({text:item.text,screen:screen(item.text.anchor!),fontSizePx:item.text.fontSize*viewport.zoom,
          labelReceipt:item.labelReceipt},labelFontFamily)} fill={theme.info} pointerEvents="none"/>:null)}
      {shapes.map((item,index)=>{
        const anchor=showNameFor(item)?nameAnchorFor(item):null;
        return anchor?<text key={`name-${index}`} data-immutable-geometry-reveal-name {...canvasIdentityLabelPosition(anchor)}
          fill={theme.info} style={{fontSize:12,pointerEvents:"none"}}>{item.displayName}</text>:null;
      })}
    </svg></>;
};

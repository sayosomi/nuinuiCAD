import { canvasIdentityLabelPosition, type ScreenPoint } from "./DrawingCanvasHitTest";
import type { CanvasTheme } from "./canvasTheme";

/** Name and arrow appearance is shared by the legacy and TypeScript surfaces. */
export const CanvasIdentityNameLabel = ({elementId,name,anchor,primary=false,hovered=false}:{
  elementId:string;name:string|null;anchor:ScreenPoint;primary?:boolean;hovered?:boolean
}) => (
  <text
    className={[
      "overlay-element-identity",
      primary ? "overlay-element-identity-primary-selected" : "",
      hovered ? "overlay-element-identity-hovered" : ""
    ].filter(Boolean).join(" ")}
    data-element-identity={elementId}
    {...canvasIdentityLabelPosition(anchor)}
    fill="var(--canvas-foreground)"
    style={{fontSize:12,pointerEvents:"none"}}
  >{name}</text>
);

export const CanvasDirectionArrowMarker = ({elementId,center,direction,canvasTheme}:{
  elementId:string;center:ScreenPoint;direction:ScreenPoint;canvasTheme:CanvasTheme
}) => {
  const normal={x:-direction.y,y:direction.x};
  const point=(along:number,across:number)=>({
    x:center.x+direction.x*along+normal.x*across,
    y:center.y+direction.y*along+normal.y*across
  });
  const arrowPoints=[
    point(10,0),point(0,6),point(0,2.6),point(-10,2.6),point(-10,-2.6),point(0,-2.6),point(0,-6)
  ].map(({x,y})=>`${x},${y}`).join(" ");
  return <polygon points={arrowPoints} className="overlay-direction-arrow" data-canvas-direction-arrow={elementId}
    fill={canvasTheme.accent} stroke={canvasTheme.background} strokeWidth={1.5}
    vectorEffect="non-scaling-stroke" style={{pointerEvents:"none"}}/>;
};

/** One screen-space ring, shared by both Canvas point overlays. */
export const CanvasDraggableTargetRing = ({elementId,screen,highlighted=false}:{
  elementId:string;screen:ScreenPoint;highlighted?:boolean
}) => <circle cx={screen.x} cy={screen.y} r={highlighted ? 13 : 10.5}
    className="overlay-draggable-target-ring" data-draggable-point={elementId}
    data-drag-target-highlighted={highlighted ? "true" : undefined}/>;

/** Shared actual screen-space Bézier control, retaining the legacy marker. */
export const CanvasBezierHandleMarker = ({id,anchor,control,draggable=false,highlighted=false}:{
  id:string;anchor:ScreenPoint;control:ScreenPoint;draggable?:boolean;highlighted?:boolean
}) => (
  <g className="overlay-bezier-handle" data-draggable-handle={draggable?id:undefined}
    data-drag-target-highlighted={highlighted?"true":undefined}>
    <line x1={anchor.x} y1={anchor.y} x2={control.x} y2={control.y} className="overlay-bezier-handle-line"/>
    <circle cx={control.x} cy={control.y} r={highlighted?7:5} className="overlay-bezier-handle-point"/>
    {draggable&&<circle cx={control.x} cy={control.y} r={highlighted?13:10.5}
      className="overlay-draggable-target-ring" data-drag-target-highlighted={highlighted?"true":undefined}/>}
  </g>
);

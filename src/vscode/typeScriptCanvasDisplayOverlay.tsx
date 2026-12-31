import { CanvasDirectionArrowMarker, CanvasIdentityNameLabel, CanvasDraggableTargetRing } from "../components/CanvasDisplayMarkers";
import { canvasThemeCssVariables, type CanvasTheme } from "../components/canvasTheme";
import { canvasDirectionArrowGeometryForPath } from "../components/canvasDirectionArrow";
import { screenSpaceCumulativeLengthMidpoint, type ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { CanvasDisplayDefaults } from "../state/canvasDisplayDefaults";
import type { ViewportSize } from "../geometry/viewport";

export type TypeScriptDisplayPath = {id:string;name:string;points:readonly ScreenPoint[]};
export type TypeScriptDisplayPoint = {id:string;name:string;screen:ScreenPoint};

/** Present only actual accepted TS paths; no legacy document or selection is synthesized. */
export const TypeScriptCanvasDisplayOverlay = ({size,theme,display,paths,points,selected,hovered,draggablePoints=[],testRosterGeneration}:{
  size:ViewportSize;theme:CanvasTheme;display:CanvasDisplayDefaults;
  paths:readonly TypeScriptDisplayPath[];points:readonly TypeScriptDisplayPoint[];selected:string|null;hovered?:ReadonlySet<string>;draggablePoints?:readonly TypeScriptDisplayPoint[];testRosterGeneration?:number
})=>{
  const lone=(id:string)=>hovered?.size===1&&hovered.has(id);
  const identities=[
    ...paths.filter(p=>(display.showCanvasGeometryNames||p.id===selected||lone(p.id))&&p.points.length>0)
      .map(p=>({id:p.id,name:p.name,anchor:screenSpaceCumulativeLengthMidpoint(p.points)})),
    ...points.filter(p=>display.showCanvasPointNames||p.id===selected||lone(p.id)).map(p=>({id:p.id,name:p.name,anchor:p.screen}))
  ].filter(p=>p.name.trim());
  // Keep the primary identity painted last, just as in the existing Canvas.
  const primary=identities.find(p=>p.id===selected);
  return <svg className="drawing-overlay" style={canvasThemeCssVariables(theme)} viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" data-draggable-roster-generation={testRosterGeneration}>
    {display.showCanvasDirectionArrows&&paths.map(p=>{
      const arrow=canvasDirectionArrowGeometryForPath(p.points);
      return arrow?<CanvasDirectionArrowMarker key={`arrow-${p.id}`} elementId={p.id} {...arrow} canvasTheme={theme}/>:null;
    })}
    {draggablePoints.map(p=><CanvasDraggableTargetRing key={p.id} elementId={p.id} screen={p.screen}/>)}
    {identities.filter(p=>p!==primary).map(p=><CanvasIdentityNameLabel key={p.id} elementId={p.id} name={p.name} anchor={p.anchor} hovered={hovered?.has(p.id)}/>)}
    {primary&&<CanvasIdentityNameLabel key={primary.id} elementId={primary.id} name={primary.name} anchor={primary.anchor} hovered={hovered?.has(primary.id)} primary/>}
  </svg>;
};

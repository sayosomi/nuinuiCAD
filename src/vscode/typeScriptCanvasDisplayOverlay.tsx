import { CanvasContainerFrame } from "../components/CanvasContainerFrame";
import type { ModuleInstanceSelectionFrameOverlay } from "../components/moduleInstanceSelectionFrame";
import { useMemo } from "react";
import { CanvasDirectionArrowMarker, CanvasIdentityNameLabel, CanvasDraggableTargetRing, CanvasBezierHandleMarker, CanvasSelectionStroke, CanvasPointMarker } from "../components/CanvasDisplayMarkers";
import { canvasThemeCssVariables, type CanvasTheme } from "../components/canvasTheme";
import { canvasDirectionArrowGeometryForPath } from "../components/canvasDirectionArrow";
import { screenSpaceCumulativeLengthMidpoint, type ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { CanvasDisplayDefaults } from "../state/canvasDisplayDefaults";
import type { ViewportSize } from "../geometry/viewport";

export type TypeScriptDisplayPath = {
  id:string;name:string;points:readonly ScreenPoint[];runs?:readonly (readonly ScreenPoint[])[];width?:number
};
export type TypeScriptDisplayHandle = {id:string;anchor:ScreenPoint;control:ScreenPoint;draggable?:boolean;highlighted?:boolean};
export type TypeScriptDisplayPoint = {id:string;name:string;screen:ScreenPoint;persistentName?:boolean};

/** Present only actual accepted TS paths; no legacy document or selection is synthesized. */
export const TypeScriptCanvasDisplayOverlay = ({size,theme,display,paths,points,selected,selectionIds,obscuredPointNames,rangeFrame,hovered,transient,draggablePoints=[],bezierHandles=[],testBezierRosterGeneration,testRosterGeneration}:{
  selectionIds?:ReadonlySet<string>;
  obscuredPointNames?:ReadonlySet<string>;
  rangeFrame?:{id:string;frame:Omit<ModuleInstanceSelectionFrameOverlay,"instanceId">};
  size:ViewportSize;theme:CanvasTheme;display:CanvasDisplayDefaults;
  paths:readonly TypeScriptDisplayPath[];points:readonly TypeScriptDisplayPoint[];selected:string|null;hovered?:ReadonlySet<string>;transient?:TypeScriptDisplayPath|TypeScriptDisplayPoint;draggablePoints?:readonly TypeScriptDisplayPoint[];bezierHandles?:readonly TypeScriptDisplayHandle[];testBezierRosterGeneration?:number;testRosterGeneration?:number
})=>{
  // A label/arrow may use just one representative run. Selection must
  // cover the whole path without painting across a construction gap.
  const strokes=useMemo(()=>selectionIds?.size ? paths.map(({id,points,runs,width})=>{
    if(!selectionIds.has(id)||!points.length)return null;
    const shape=runs&&runs.length>1
      ? {d:runs.map(run=>run.map((p,i)=>`${i===0?'M':'L'} ${p.x},${p.y}`).join(' ')).join(' ')}
      : {points:points.map(p=>`${p.x},${p.y}`).join(' ')};
    return <CanvasSelectionStroke key={id} shape={shape} width={width}/>;
  }):null,[paths,selectionIds]);
  const pointSelection=useMemo(()=>selectionIds?.size ? points.map(p=>selectionIds.has(p.id)
    ? <CanvasPointMarker key={p.id} screen={p.screen} selected primary={p.id===selected} passive/>
    : null):null,[points,selectionIds,selected]);
  const persistent=useMemo(()=>{
    const identities=[
      ...paths.filter(p=>(display.showCanvasGeometryNames||p.id===selected)&&p.points.length>0)
        .map(p=>({id:p.id,name:p.name,anchor:screenSpaceCumulativeLengthMidpoint(p.points)})),
      ...points.filter(p=>p.id===selected||display.showCanvasPointNames&&p.persistentName!==false).map(p=>({id:p.id,name:p.name,anchor:p.screen}))
    ].filter(p=>p.name.trim());
    const primary=identities.find(p=>p.id===selected);
    const others=identities.filter(p=>p!==primary);
    const index=new Map(others.map((p,i)=>[p.id,i]));
    const labels=others.map(p=><CanvasIdentityNameLabel key={p.id} elementId={p.id} name={p.name} anchor={p.anchor} obscured={obscuredPointNames?.has(p.id)}/>);
    return {primary,others,index,labels};
  },[paths,points,display,selected,obscuredPointNames]);
  const arrows=useMemo(()=>display.showCanvasDirectionArrows&&paths.map(p=>{
    const arrow=canvasDirectionArrowGeometryForPath(p.points);
    return arrow?<CanvasDirectionArrowMarker key={`arrow-${p.id}`} elementId={p.id} {...arrow} canvasTheme={theme}/>:null;
  }),[display,paths,theme]);
  const handles=useMemo(()=>bezierHandles.map(h=><CanvasBezierHandleMarker key={h.id} {...h}/>),[bezierHandles]);
  const rings=useMemo(()=>draggablePoints.map(p=><CanvasDraggableTargetRing key={p.id} elementId={p.id} screen={p.screen}/>),[draggablePoints]);
  // Reuse unchanged React elements even when moving between persistent names.
  const {primary,others,index}=persistent;
  let labels:typeof persistent.labels|undefined;
  for(const id of hovered??[]){
    const i=index.get(id);
    if(i===undefined||obscuredPointNames?.has(id))continue;
    labels??=persistent.labels.slice();
    const p=others[i]!;
    labels[i]=<CanvasIdentityNameLabel key={id} elementId={id} name={p.name} anchor={p.anchor} hovered/>;
  }
  // Path names precede point names, and the primary identity always paints last.
  return <svg className="drawing-overlay" style={canvasThemeCssVariables(theme)} viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" data-draggable-roster-generation={testRosterGeneration} data-bezier-roster-generation={testBezierRosterGeneration}>
    {strokes}
    {arrows}
    {rings}
    {handles}
    {rangeFrame&&<CanvasContainerFrame frame={rangeFrame.frame} identity={{kind:"range",key:rangeFrame.id,containerKind:"moduleInstance"}}/>}
    {pointSelection}
    {transient&&"points" in transient&&transient.points.length>0&&<CanvasIdentityNameLabel elementId={transient.id} name={transient.name} anchor={screenSpaceCumulativeLengthMidpoint(transient.points)} hovered/>}
    {labels??persistent.labels}
    {transient&&"screen" in transient&&<CanvasIdentityNameLabel elementId={transient.id} name={transient.name} anchor={transient.screen} hovered/>}
    {primary&&<CanvasIdentityNameLabel elementId={primary.id} name={primary.name} anchor={primary.anchor} hovered={hovered?.has(primary.id)} primary/>}
  </svg>;
};

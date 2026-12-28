import type { ModuleInstanceSelectionFrameOverlay } from "./moduleInstanceSelectionFrame";

type FrameIdentity={kind:"selection";instanceId:string} | {kind:"temporary-instance";instanceId:string} |
  {kind:"range";key:string;containerKind:"geometrySet"|"namespace"|"moduleInstance"|"extract"|"transformCopy"} |
  {kind:"reveal";statementId:string;containerKind:"geometrySet"|"namespace"|"moduleInstance";ownerId?:string};

/** One noninteractive rectangle and label presentation for both the normal
 * selected runtime instance and a logical read-only Reveal frame. */
export const CanvasContainerFrame=({frame,identity}:{
  frame:Omit<ModuleInstanceSelectionFrameOverlay,"instanceId">;identity:FrameIdentity
})=>(
  <g
    {...(identity.kind==="selection"?{"data-module-instance-selection-frame":identity.instanceId}:identity.kind==="temporary-instance"?{"data-temporary-instance-reveal-frame":identity.instanceId}:identity.kind==="range"?{"data-belonging-range-frame":identity.key,"data-belonging-range-kind":identity.containerKind}:{
      "data-container-reveal-frame":identity.statementId,"data-container-reveal-kind":identity.containerKind,
      "data-container-reveal-owner":identity.ownerId
    })}
    style={{pointerEvents:"none"}}
  >
    <rect x={frame.left} y={frame.top} width={frame.width} height={frame.height}
      fill="none" stroke="var(--canvas-selection-outline)" strokeWidth={1.5}
      strokeDasharray="6 4" vectorEffect="non-scaling-stroke" style={{pointerEvents:"none"}} />
    <text x={frame.left+2} y={Math.max(12,frame.top-4)}
      {...(identity.kind==="selection"?{"data-module-instance-selection-label":identity.instanceId}:identity.kind==="temporary-instance"?{"data-temporary-instance-reveal-label":identity.instanceId}:identity.kind==="range"?{"data-belonging-range-label":identity.key}:{"data-container-reveal-label":identity.statementId})}
      fill="var(--canvas-selection)" style={{fontSize:12,fontWeight:700,pointerEvents:"none"}}>
      {frame.name}
    </text>
  </g>
);

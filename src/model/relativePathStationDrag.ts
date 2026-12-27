import type { OrderedPathStation } from "../geometry/linePaths";

export type RelativePathStationDragState = {station:number;direction:-1|1|null};

/** The input is one new pointer sample in world coordinates. The tangent
 * decides only direction; oblique movement retains its entire magnitude.
 * A coalesced/duplicate input belongs to the gesture owner, not this math. */
export const stepRelativePathStationDrag = (
  traversal:OrderedPathStation,state:RelativePathStationDragState,dx:number,dy:number
):RelativePathStationDragState|null=>{
  if(!Number.isFinite(state.station)||!Number.isFinite(traversal.length)||traversal.length<=0||
      !Number.isFinite(dx)||!Number.isFinite(dy))return null;
  const magnitude=Math.hypot(dx,dy);
  if(!Number.isFinite(magnitude))return null;
  if(magnitude===0)return state;
  const tangents=traversal.directionsAt(state.station);
  if(!tangents)return null;
  const ux=dx/magnitude,uy=dy/magnitude;
  const epsilon=1e-9; // dimensionless direction only, not geometric identity
  const forward=tangents.outgoing && ux*tangents.outgoing.x+uy*tangents.outgoing.y>epsilon;
  const backward=tangents.incoming && ux*tangents.incoming.x+uy*tangents.incoming.y < -epsilon;
  const direction=forward&&backward?state.direction:forward?1:backward?-1:null;
  if(!direction)return state;
  // An already out-of-range authored value is never snapped into range
  // by the first sample. It may only move toward the path.
  const station=direction===1
    ? state.station>=traversal.length?state.station:Math.min(traversal.length,state.station+magnitude)
    : state.station<=0?state.station:Math.max(0,state.station-magnitude);
  return station===state.station?state:{station,direction};
};

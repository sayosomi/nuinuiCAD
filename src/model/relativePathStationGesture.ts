import type { OrderedPathStation } from "../geometry/linePaths";
import { stepRelativePathStationDrag, type RelativePathStationDragState } from "./relativePathStationDrag";

type Sample = Readonly<{x:number;y:number}>;

/** Retain the ordered pointer trace until exact consumed-path admission.
 * Afterwards each absolute sample is reduced once, independently of the
 * transient evaluator's coalescing. No nearest-point search is involved. */
export class RelativePathStationGesture {
  private previous:Sample={x:0,y:0};
  private pending:Sample[]=[];
  private admitted?:{traversal:OrderedPathStation;ratioLength:number;original:number;state:RelativePathStationDragState};
  record(sample:Sample):boolean {
    if(!Number.isFinite(sample.x)||!Number.isFinite(sample.y))return false;
    if(sample.x===this.previous.x&&sample.y===this.previous.y)return true;
    const delta={x:sample.x-this.previous.x,y:sample.y-this.previous.y};
    if(!Number.isFinite(delta.x)||!Number.isFinite(delta.y))return false;
    this.previous={...sample};
    if(!this.admitted){this.pending.push(delta);return true;}
    return this.advance(delta);
  }
  admit(traversal:OrderedPathStation,original:number,ratioLength=1):boolean {
    if(this.admitted||!Number.isFinite(original)||!Number.isFinite(ratioLength)||ratioLength<=0||
      !Number.isFinite(traversal.length)||traversal.length<=0||!Number.isFinite(original*ratioLength))return false;
    this.admitted={traversal,ratioLength,original,state:{station:original*ratioLength,direction:null}};
    const samples=this.pending;this.pending=[];
    for(const delta of samples)if(!this.advance(delta))return false;
    return true;
  }
  private advance(delta:Sample):boolean {
    const admitted=this.admitted!;
    const next=stepRelativePathStationDrag(admitted.traversal,admitted.state,delta.x,delta.y);
    if(!next)return false;
    admitted.state=next;return true;
  }
  get value():number|undefined {
    const admitted=this.admitted;
    if(!admitted)return;
    const {state,original,ratioLength}=admitted;
    return state.station===original*ratioLength?original:state.station/ratioLength;
  }
}

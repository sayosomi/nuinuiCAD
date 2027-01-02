import assert from "node:assert/strict";
import { DEFAULT_CANVAS_OPEN_COLD_SAMPLES, DEFAULT_CANVAS_OPEN_WARMUPS, DEFAULT_CANVAS_OPEN_WARM_SAMPLES, DEFAULT_CANVAS_OPEN_HOST_TIMEOUT_MS, DEFAULT_CANVAS_OPEN_PANEL_TIMEOUT_MS } from "../../src/performance/canvasOpenCapture";
import { pairedNativeSourceCycleSlots } from "../../src/performance/pairedNativeSourceCycles";
import type { PairedNativeSourceCycleConfig } from "../../src/performance/canvasOpenCapture";
import type { PairedOperationManifest } from "./pairedVscodeOperations";

type Slot = PairedOperationManifest["schedule"][number];
type Side = Slot["side"];
export type OpeningHost = Readonly<{side:Side;mode:"cold"|"warm";index:number;id:string;warmups:number;measured:number;nativeSourceEdit:boolean;sourceCycles?:Pick<PairedNativeSourceCycleConfig,"warmups"|"measured">}>;
export type OpeningPurpose = "smoke"|"measurement";

export function openingRunPlan(purpose:OpeningPurpose,scope:"opening"|"source"="opening"): readonly OpeningHost[] {
  const measurement=purpose==="measurement";
  if(scope==="source")return (["legacy","typescript"] as const).map(side=>({side,mode:"warm",index:0,id:`${side}-source`,warmups:0,measured:1,nativeSourceEdit:true,
    sourceCycles:{warmups:measurement?DEFAULT_CANVAS_OPEN_WARMUPS:1,measured:measurement?DEFAULT_CANVAS_OPEN_WARM_SAMPLES:2}}));
  const cold=(side:Side,index:number):OpeningHost=>({side,mode:"cold",index,id:`${side}-cold${measurement?`-${index}`:""}`,warmups:0,measured:1,nativeSourceEdit:false});
  const warm=(side:Side):OpeningHost=>({side,mode:"warm",index:0,id:`${side}-warm`,warmups:measurement?DEFAULT_CANVAS_OPEN_WARMUPS:1,measured:measurement?DEFAULT_CANVAS_OPEN_WARM_SAMPLES:1,nativeSourceEdit:!measurement});
  if(!measurement)return [cold("legacy",0),warm("legacy"),cold("typescript",0),warm("typescript")];
  const sides:readonly Side[]=["legacy","typescript"];
  const runs=Array.from({length:DEFAULT_CANVAS_OPEN_COLD_SAMPLES},(_,i)=>(i%2===0?sides:[...sides].reverse()).map(s=>cold(s,i))).flat();
  return [...runs,warm("typescript"),warm("legacy")];
}

// Whole-Host budget includes every predeclared native forward/reset
// operation. The existing per-frame budget remains unchanged.
export function pairedOpeningHostTimeoutMs(run:OpeningHost):number {
  return DEFAULT_CANVAS_OPEN_HOST_TIMEOUT_MS+(run.sourceCycles?pairedNativeSourceCycleSlots(run.sourceCycles).length*DEFAULT_CANVAS_OPEN_PANEL_TIMEOUT_MS:0);
}

export function openingHostSlots(run:OpeningHost): readonly Slot[] {
  const slot=(caseId:string,phase:Slot["phase"],index:number):Slot=>({side:run.side,caseId,phase,index});
  if(run.mode==="cold")return [slot("cold-first-panel","measured",run.index)];
  return [slot("warm-first-panel","measured",0),
    ...Array.from({length:run.warmups},(_,i)=>slot("warm-reopen","warmup",i)),
    ...Array.from({length:run.measured},(_,i)=>slot("warm-reopen","measured",i)),
    ...(run.sourceCycles?pairedNativeSourceCycleSlots(run.sourceCycles).map(c=>slot(c.direction==="edit"?"native-source-edit":"native-source-reset",c.phase,c.index)):run.nativeSourceEdit?[slot("native-source-edit","measured",0)]:[])];
}

// Raw Host indices are panel-local. Every cold Host itself has a single
// measured row index 0; translate to the predeclared cohort index only here.
export function openingPanelSlot(run:OpeningHost,phase:"prime"|"warmup"|"measured",index:number):Slot {
  if(run.mode==="cold")assert(phase==="measured"&&index===0,"cold Host must report exactly one first panel");
  else if(phase==="prime")assert(index===-1,"warm prime must be separate from reopens");
  else assert(Number.isSafeInteger(index)&&index>=0&&index<(phase==="warmup"?run.warmups:run.measured),"unexpected warm panel slot");
  return {side:run.side,caseId:run.mode==="cold"?"cold-first-panel":phase==="prime"?"warm-first-panel":"warm-reopen",phase:phase==="warmup"?"warmup":"measured",index:run.mode==="cold"?run.index:phase==="prime"?0:index};
}

export function assertOpeningRows(run:OpeningHost,rows:readonly {phase:"prime"|"warmup"|"measured";index:number}[],sourceEditCount:number):void {
  assert.equal(sourceEditCount,run.sourceCycles?pairedNativeSourceCycleSlots(run.sourceCycles).length:run.nativeSourceEdit?1:0,"exact predeclared native Source attempt count");
  assert.deepEqual(rows.map(row=>openingPanelSlot(run,row.phase,row.index)),openingHostSlots(run).filter(slot=>slot.caseId!=="native-source-edit"&&slot.caseId!=="native-source-reset"),"missing, repeated, or out-of-order actual opening sample");
}

export function assertProtectedMeasurementHead(head:string,remoteMain:string):void {
  assert(/^[a-f0-9]{40}$/.test(head)&&head===remoteMain,"Paired measurement requires the exact current protected main SHA; use smoke for a candidate");
}

export type OpeningHostJournal = {run:OpeningHost;status:"unattempted"|"running"|"complete"|"failed";error:string|null};
// Journal the full predeclared order before launching anything. On failure
// leave the rest explicitly unattempted; never repeat/replace a failed Host.
export async function executeOpeningPlan(runs:readonly OpeningHost[],run:(plan:OpeningHost)=>Promise<void>,persist:(journal:readonly OpeningHostJournal[])=>void):Promise<void>{
  const journal:OpeningHostJournal[]=runs.map(run=>({run,status:"unattempted",error:null}));
  persist(journal);
  for(const entry of journal){
    entry.status="running";persist(journal);
    try{await run(entry.run);entry.status="complete";persist(journal);}
    catch(error){entry.status="failed";entry.error=String(error);persist(journal);throw error;}
  }
}

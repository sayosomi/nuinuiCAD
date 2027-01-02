import type { NumericCanvasScope } from '../vscode/typeScriptCanvasActivation';
import type { PairedCanvasGeometry } from "./pairedCanvasGeometryContract";
import type { BenchmarkRenderSurface } from "./benchmarkResultSchema";

export type BrowserPairedDragFocus=Readonly<{documentFocused:boolean;visibility:string;activeElement:string;target:string;relatedTarget?:string;pointerCaptured?:boolean}>;
export type BrowserPairedDragLifecycle=Readonly<{type:string;at:number;focus:BrowserPairedDragFocus;pointerId?:number;trusted:boolean}>;
export type BrowserPairedDragCancellation=Readonly<{producer:string;at:number;notify:boolean;diagnostic?:string;cause?:string;focus?:BrowserPairedDragFocus}>;
export type BrowserPairedDragPointer=Readonly<{sequence:number;at:number;pointerId:number;trusted:boolean;buttons:number;client:{x:number;y:number};sourceVersion:number;gesture:string;type:"pointerdown"|"pointermove"|"pointerup"|"pointercancel";focus?:BrowserPairedDragFocus}>;
export type BrowserPairedDragPaint=Readonly<{paintId:string;at:number;gesture:string;inputSequence:number;kind:"projected"|"preview"|"formal";sourceVersion:number;geometry:PairedCanvasGeometry;surface:BenchmarkRenderSurface;current:true;producer:string}>;
export type BrowserPairedDragUnboundFormalPaint=Readonly<Omit<BrowserPairedDragPaint,"inputSequence"|"producer"|"kind">&{kind:"formal"}>;
export type BrowserPairedDragAdmission=Readonly<{pointerId:number;targetPath:string;producer:string;ordinary:boolean}>;
export type BrowserPairedDragInteraction=Readonly<{generation:number;epoch:number;enabled:boolean;active:boolean;awaitingOwner:boolean;scope?:NumericCanvasScope;at:number}>;
export type BrowserPairedDragPointerPlan=Readonly<{generation:number;epoch:number;enabled:boolean;pointerId:number;targetPath?:string;rectangle:boolean;at:number}>;
export type BrowserPairedDragPointerRetirement=Readonly<{generation:number;epoch:number;pointerId:number;candidatePath?:string;moved:boolean;reason:string;at:number}>;
export type BrowserPairedDragWorkerObservation=Readonly<{producer:string;at:number;phase:"motion-frame"|"release";partEvaluations:number;partReuses:number;workerStarts:number;workerRequests:number;workerResponses:number}>;
export type BrowserPairedDragRelease=Readonly<{producer:string;operationId:number;sourceVersion:number;at:number}>;
export type BrowserPairedDragSource=Readonly<{version:number;text:string;receivedAt:number}>;
export type BrowserPairedDragSnapshot=Readonly<{gesture:string;admission?:BrowserPairedDragAdmission;releases:readonly BrowserPairedDragRelease[];lifecycle:readonly BrowserPairedDragLifecycle[];cancellations:readonly BrowserPairedDragCancellation[];worker:readonly BrowserPairedDragWorkerObservation[];interactions:readonly BrowserPairedDragInteraction[];pointerPlans:readonly BrowserPairedDragPointerPlan[];pointerRetirements:readonly BrowserPairedDragPointerRetirement[];pointers:readonly BrowserPairedDragPointer[];inputs:readonly {producer:string;key:string;sequence:number}[];paints:readonly BrowserPairedDragPaint[];unboundFormalPaints:readonly BrowserPairedDragUnboundFormalPaint[];discardedPaints:number;source:readonly BrowserPairedDragSource[];unmatchedPaints:number}>;
export type BrowserPairedDragArm=Readonly<{gesture:string;targetPath:string;sourceVersion:number}>;

/** Test-only passive observer. Actual native producer values bind each paint
 * to an observed move. No geometry equality is used to infer input identity,
 * and a later pointer event cannot retag an earlier in-flight result. */
export function createPairedDragBrowserObserver(clock:()=>number,raf:(callback:()=>void)=>void){
  type State={arm:BrowserPairedDragArm;version:number;admission?:BrowserPairedDragAdmission;releases:BrowserPairedDragRelease[];lifecycle:BrowserPairedDragLifecycle[];cancellations:BrowserPairedDragCancellation[];worker:BrowserPairedDragWorkerObservation[];interactions:BrowserPairedDragInteraction[];pointerPlans:BrowserPairedDragPointerPlan[];pointerRetirements:BrowserPairedDragPointerRetirement[];pointers:BrowserPairedDragPointer[];inputs:{producer:string;key:string;sequence:number}[];paints:BrowserPairedDragPaint[];unboundFormalPaints:BrowserPairedDragUnboundFormalPaint[];discardedPaints:number;source:BrowserPairedDragSource[];unmatchedPaints:number;keys:Map<string,number>};
  let state:State|undefined;
  let paintSequence=0,formalAttempts=0,formalSourceRefusals=0,formalDiscarded=0,formalAccepted=0,formalNormalizationRefusals=0;
  let latestSource:BrowserPairedDragSource|undefined;
  let latestNumericInteraction:BrowserPairedDragInteraction|undefined;
  let contradictoryVersion:number|undefined;
  let latestFormal:Readonly<{geometry:PairedCanvasGeometry;surface:BenchmarkRenderSurface;sourceVersion:number;zoom:number;viewport:{panX:number;panY:number};at:number}>|undefined;
  const binding=(producer:string,key:string)=>JSON.stringify([producer,key]);
  const snapshot=():BrowserPairedDragSnapshot|undefined=>state&&({gesture:state.arm.gesture,admission:state.admission,
    releases:[...state.releases],lifecycle:[...state.lifecycle],cancellations:[...state.cancellations],worker:[...state.worker],interactions:[...state.interactions],pointerPlans:[...state.pointerPlans],pointerRetirements:[...state.pointerRetirements],pointers:[...state.pointers],inputs:[...state.inputs],paints:[...state.paints],unboundFormalPaints:[...state.unboundFormalPaints],discardedPaints:state.discardedPaints,source:[...state.source],unmatchedPaints:state.unmatchedPaints});
  return {
    arm(arm:BrowserPairedDragArm){
      if(!arm.gesture||!arm.targetPath||latestFormal?.sourceVersion!==arm.sourceVersion||latestSource?.version!==arm.sourceVersion||contradictoryVersion===arm.sourceVersion)return false;
      state={arm:{...arm},version:arm.sourceVersion,releases:[],lifecycle:[],cancellations:[],worker:[],interactions:[],pointerPlans:[],pointerRetirements:[],pointers:[],inputs:[],paints:[],unboundFormalPaints:[],discardedPaints:0,source:[],unmatchedPaints:0,keys:new Map()};return true;
    },
    snapshot,
    diagnostics:()=>({paintSequence,formalAttempts,formalSourceRefusals,formalDiscarded,formalAccepted,formalNormalizationRefusals,latestSourceVersion:latestSource?.version,latestFormalSourceVersion:latestFormal?.sourceVersion,lastNotifiedCancellation:state?.cancellations.find(c=>c.notify),lastNativeEscape:state?.lifecycle.find(e=>e.type==="key:Escape"&&e.trusted),lastUnboundFormalAt:state?.unboundFormalPaints.at(-1)?.at,latestNumericInteraction}),
    noteFormalNormalizationRefusal(){formalNormalizationRefusals++},
    settled:()=>latestFormal&&latestSource?.version===latestFormal.sourceVersion&&contradictoryVersion!==latestFormal.sourceVersion?latestFormal:undefined,
    disarm(){state=undefined},
    source(version:number,text:string){
      const receipt={version,text,receivedAt:clock()};
      if(state)state.source.push(receipt);
      // Retain contradictory raw notifications, but never make an older or
      // same-version/different-text notification eligible as current custody.
      if(!Number.isSafeInteger(version)||version<1||latestSource&&version<latestSource.version)return;
      if(latestSource?.version===version){if(latestSource.text!==text){latestFormal=undefined;contradictoryVersion=version;}return;}
      latestSource=receipt;if(state)state.version=version;
    },
    pointer(event:{type:string;pointerId:number;isTrusted:boolean;buttons:number;clientX:number;clientY:number},focus?:BrowserPairedDragFocus){
      const s=state;if(!s||!(event.type==="pointerdown"||event.type==="pointermove"||event.type==="pointerup"||event.type==="pointercancel"))return;
      if(!s.pointers.length&&event.type!=="pointerdown"||["pointerup","pointercancel"].includes(s.pointers.at(-1)?.type??""))return;
      s.pointers.push({sequence:s.pointers.length,at:clock(),pointerId:event.pointerId,trusted:event.isTrusted,buttons:event.buttons,client:{x:event.clientX,y:event.clientY},sourceVersion:s.version,gesture:s.arm.gesture,type:event.type,focus});
    },
    lifecycle(event:Omit<BrowserPairedDragLifecycle,"at">){if(state)state.lifecycle.push({...event,at:clock()})},
    cancelled(event:Omit<BrowserPairedDragCancellation,"at">){if(state)state.cancellations.push({...event,at:clock()})},
    interaction(event:Omit<BrowserPairedDragInteraction,"at">){latestNumericInteraction={...event,at:clock()};if(state)state.interactions.push(latestNumericInteraction)},
    pointerPlan(event:Omit<BrowserPairedDragPointerPlan,"at">){if(state)state.pointerPlans.push({...event,at:clock()})},
    pointerRetirement(event:Omit<BrowserPairedDragPointerRetirement,"at">){if(state)state.pointerRetirements.push({...event,at:clock()})},
    worker(event:Omit<BrowserPairedDragWorkerObservation,"at">){if(state?.admission?.producer===event.producer)state.worker.push({...event,at:clock()})},
    admit(admission:BrowserPairedDragAdmission){
      const s=state,down=s?.pointers[0];
      if(!s||!down||down.type!=="pointerdown"||s.admission||down.pointerId!==admission.pointerId)return;
      s.admission={...admission,ordinary:admission.ordinary&&admission.targetPath===s.arm.targetPath&&down.trusted};
    },
    refuseOrdinary(producer:string){if(state?.admission?.producer===producer)state.admission={...state.admission,ordinary:false}},
    input(producer:string,key:string){
      const s=state;if(!s?.admission||s.admission.producer!==producer)return;
      // The current native move is recorded before its production input
      // handler. A repeated key keeps its original dispatch association.
      const move=[...s.pointers].reverse().find(p=>p.type==="pointermove"&&p.pointerId===s.admission!.pointerId);
      if(!move)return;
      const id=binding(producer,key);if(!s.keys.has(id)){s.keys.set(id,move.sequence);s.inputs.push({producer,key,sequence:move.sequence});}
    },
    release(producer:string,operationId:number){
      const s=state;if(!s?.admission?.ordinary||s.admission.producer!==producer||s.pointers.at(-1)?.type!=="pointerup"||!Number.isSafeInteger(operationId))return;
      s.releases.push({producer,operationId,sourceVersion:s.version,at:clock()});
    },
    paintOccurred(){paintSequence++},
    motionPaint(paint:{producer:string;key:string;kind:"projected"|"preview";geometry:PairedCanvasGeometry;surface:BenchmarkRenderSurface;stillCurrent:()=>boolean}){
      const s=state;if(!s?.admission||s.admission.producer!==paint.producer)return;
      const sequence=s.keys.get(binding(paint.producer,paint.key));
      if(sequence===undefined){s.unmatchedPaints++;return;}
      const drawn=paintSequence,version=s.version;
      raf(()=>{
        if(state!==s||paintSequence!==drawn||s.version!==version||!paint.stillCurrent()){s.discardedPaints++;return;}
        s.paints.push({paintId:`${s.arm.gesture}:${drawn}`,at:clock(),gesture:s.arm.gesture,inputSequence:sequence,kind:paint.kind,sourceVersion:version,geometry:paint.geometry,surface:paint.surface,current:true,producer:paint.producer});
      });
    },
    formalPaint(paint:{sourceVersion:number;geometry:PairedCanvasGeometry;surface:BenchmarkRenderSurface;zoom:number;viewport:{panX:number;panY:number};stillCurrent:()=>boolean}){
      const accepted=latestSource,s=state,drawn=paintSequence;formalAttempts++;
      if(!accepted||paint.sourceVersion!==accepted.version||contradictoryVersion===accepted.version){formalSourceRefusals++;return;}
      raf(()=>{
        if(latestSource!==accepted||contradictoryVersion===accepted.version||state!==s||paintSequence!==drawn||!paint.stillCurrent()){formalDiscarded++;if(s)s.discardedPaints++;return;}
        const at=clock();formalAccepted++;latestFormal={geometry:paint.geometry,surface:paint.surface,sourceVersion:accepted.version,zoom:paint.zoom,viewport:paint.viewport,at};
        if(s?.admission){
          const formal={paintId:`${s.arm.gesture}:${drawn}`,at,gesture:s.arm.gesture,kind:"formal" as const,sourceVersion:accepted.version,geometry:paint.geometry,surface:paint.surface,current:true as const};
          // Same-source formal redraws have no native motion producer. Never
          // retag them to a pointer merely because it moved more recently.
          if(accepted.version===s.arm.sourceVersion){s.unboundFormalPaints.push(formal);return;}
          const last=[...s.pointers].reverse().find(p=>p.type==="pointermove");
          s.paints.push({...formal,inputSequence:last?.sequence??0,producer:s.admission.producer});
        }
      });
    }
  };
}
export type PairedDragBrowserObserver=ReturnType<typeof createPairedDragBrowserObserver>;
export type PairedDragBrowserCaptureReader=Pick<PairedDragBrowserObserver,"arm"|"snapshot"|"settled"|"disarm"|"diagnostics">&Readonly<{documentId:string}>;

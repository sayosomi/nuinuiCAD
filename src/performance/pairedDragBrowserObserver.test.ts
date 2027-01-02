import { test, expect } from "vitest";
import { createPairedDragBrowserObserver } from "./pairedDragBrowserObserver";
import type { PairedCanvasGeometry } from "./pairedCanvasGeometryContract";

const geometry:PairedCanvasGeometry={rows:[{path:"Motion.A",kind:"point",coordinates:[1,2]}],transportRows:1,derivedRows:0};
const surface={cssWidthPx:400,cssHeightPx:500,backingWidthPx:400,backingHeightPx:500,devicePixelRatio:1};
const arm={gesture:"g1",targetPath:"Motion.A",sourceVersion:1};
function harness(){
  let at=0;const callbacks:(()=>void)[]=[];
  const observer=createPairedDragBrowserObserver(()=>++at,callback=>callbacks.push(callback));
  const flush=()=>{for(const callback of callbacks.splice(0))callback()};
  const formal=(sourceVersion:number,stillCurrent=()=>true)=>{
    observer.paintOccurred();observer.formalPaint({sourceVersion,geometry,surface,zoom:1,viewport:{panX:0,panY:0},stillCurrent});
  };
  const pointer=(type:string,x:number,buttons=1)=>observer.pointer({type,pointerId:4,isTrusted:true,buttons,clientX:x,clientY:10});
  const motion=(key:string,stillCurrent=()=>true)=>{observer.paintOccurred();observer.motionPaint({producer:"p1",key,kind:"preview",geometry,surface,stillCurrent})};
  const setup=()=>{observer.source(1,"A");formal(1);flush();expect(observer.arm(arm)).toBe(true);pointer("pointerdown",0);observer.admit({pointerId:4,targetPath:"Motion.A",producer:"p1",ordinary:true})};
  return {observer,flush,formal,pointer,motion,setup};
}

test("formal witness requires the exact accepted current source version and subsequent frame",()=>{
  const {observer,formal,flush}=harness();observer.source(1,"A");formal(1);
  expect(observer.arm(arm)).toBe(false);flush();expect(observer.arm(arm)).toBe(true);
  observer.source(2,"B");expect(observer.settled()).toBeUndefined();formal(1);flush();expect(observer.settled()).toBeUndefined();
  formal(2);observer.source(3,"C");flush();expect(observer.settled()).toBeUndefined();
  formal(3,()=>false);flush();expect(observer.settled()).toBeUndefined();formal(3);flush();expect(observer.settled()?.sourceVersion).toBe(3);
  observer.source(2,"B");expect(observer.settled()?.sourceVersion).toBe(3);
  observer.source(3,"wrong");observer.source(3,"C");formal(3);flush();expect(observer.settled()).toBeUndefined();
  observer.source(4,"D");formal(4);flush();expect(observer.settled()?.sourceVersion).toBe(4);
});

test("associate delayed producer paint with its original move, discard replaced paints and unknown keys",()=>{
  const {observer,pointer,motion,flush,setup}=harness();setup();
  pointer("pointermove",1);observer.input("p1","one");pointer("pointermove",2);observer.input("p1","two");
  observer.input("p1","one");motion("one");flush();expect(observer.snapshot()?.paints.map(p=>p.inputSequence)).toEqual([1]);
  motion("one");motion("two");flush();expect(observer.snapshot()?.paints.map(p=>p.inputSequence)).toEqual([1,2]);
  motion("unknown");flush();expect(observer.snapshot()?.unmatchedPaints).toBe(1);expect(observer.snapshot()?.discardedPaints).toBe(1);
  motion("two");observer.source(2,"B");flush();expect(observer.snapshot()?.paints).toHaveLength(2);
});

test("record private or wrong native target as nonordinary; terminal pointer cannot restamp motion",()=>{
  const {observer,pointer,formal,flush}=harness();observer.source(1,"A");formal(1);flush();expect(observer.arm(arm)).toBe(true);
  pointer("pointerdown",0);observer.admit({pointerId:4,targetPath:"Motion.B",producer:"p1",ordinary:true});
  expect(observer.snapshot()?.admission?.ordinary).toBe(false);
  pointer("pointermove",1);pointer("pointerup",1,0);pointer("pointermove",2,0);
  expect(observer.snapshot()?.pointers.map(p=>p.type)).toEqual(["pointerdown","pointermove","pointerup"]);
});

test("release receipt originates only after admitted native pointerup and preserves the exact operation id",()=>{
  const {observer,pointer,setup}=harness();setup();pointer("pointermove",5);
  observer.release("p1",42);expect(observer.snapshot()?.releases).toEqual([]);
  pointer("pointerup",5,0);observer.release("another",42);expect(observer.snapshot()?.releases).toEqual([]);
  observer.release("p1",42);expect(observer.snapshot()?.releases).toEqual([{producer:"p1",operationId:42,sourceVersion:1,at:expect.any(Number)}]);
  observer.refuseOrdinary("p1");observer.release("p1",43);expect(observer.snapshot()?.releases).toHaveLength(1);
});

test("same-source formal redraw retains no fabricated pointer association, new Source formal duplicates remain separate",()=>{
  const {observer,pointer,formal,flush,setup}=harness();setup();pointer("pointermove",5);
  formal(1);flush();const stationary=observer.snapshot()?.unboundFormalPaints[0];expect(stationary?.sourceVersion).toBe(1);expect(stationary).not.toHaveProperty("inputSequence");expect(observer.snapshot()?.paints).toEqual([]);
  pointer("pointerup",5,0);observer.source(2,"B");formal(2);flush();formal(2);flush();
  expect(observer.snapshot()?.paints.map(p=>({sourceVersion:p.sourceVersion,inputSequence:p.inputSequence}))).toEqual([{sourceVersion:2,inputSequence:1},{sourceVersion:2,inputSequence:1}]);
});

test("before arming, an ordinary replacement paint invalidates an earlier queued formal witness",()=>{
  const {observer,formal,flush}=harness();observer.source(1,"A");formal(1);observer.paintOccurred();flush();
  expect(observer.settled()).toBeUndefined();expect(observer.diagnostics().formalDiscarded).toBe(1);
  formal(1);flush();expect(observer.settled()?.sourceVersion).toBe(1);expect(observer.diagnostics().formalAccepted).toBe(1);
});

test("initial formal geometry without its ready Source notification is refused, not silently attributed",()=>{
  const {observer,formal,flush}=harness();formal(1);flush();
  expect(observer.diagnostics().formalSourceRefusals).toBe(1);expect(observer.settled()).toBeUndefined();
  observer.source(1,"A");formal(1);flush();expect(observer.settled()?.sourceVersion).toBe(1);expect(observer.diagnostics().formalAccepted).toBe(1);
});

test("passive cancellation witnesses record actual focus and terminal notification without manufacturing Source events",()=>{
  const {observer,setup,pointer}=harness();setup();pointer("pointermove",5);
  const focus={documentFocused:false,visibility:"visible",activeElement:"iframe[hidden]",target:"window",relatedTarget:"iframe[hidden]",pointerCaptured:true};
  observer.lifecycle({type:"blur",trusted:true,focus});observer.cancelled({producer:"p1",notify:true,cause:"blur",focus});
  const snapshot=observer.snapshot()!;expect(snapshot.lifecycle[0]?.focus).toEqual(focus);expect(snapshot.cancellations[0]?.cause).toBe("blur");expect(observer.diagnostics().lastNotifiedCancellation?.notify).toBe(true);expect(snapshot.releases).toEqual([]);expect(snapshot.source).toEqual([]);
});

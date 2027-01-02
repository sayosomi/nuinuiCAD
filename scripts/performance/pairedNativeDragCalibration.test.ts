import assert from "node:assert/strict";
import {test} from "vitest";
import {calibrateNativeDragPointer} from "./pairedNativeDragCalibration";
import {PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
const surface={cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1},viewport={zoom:1,panX:0,panY:0};
const page={x:776,y:90,width:423,height:676.625},local={x:0,y:0,width:423,height:676.625,clientWidth:423,clientHeight:677,backingWidth:423,backingHeight:677};
test("actual fractional TS layout uses same exact render transform as integer legacy canvas",()=>{
  const ts=calibrateNativeDragPointer(page,local,surface,viewport,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA);
  const legacy=calibrateNativeDragPointer({...page,height:677},{...local,height:677},surface,viewport,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA);
  assert.deepEqual(ts,legacy);assert.deepEqual(ts.start,{x:897.5,y:668.5});assert.deepEqual(ts.end,{x:929.5,y:692.5});
});
test("refuses wrong logical renderer size, wrong physical box, backing store or off-surface gesture",()=>{
  assert.throws(()=>calibrateNativeDragPointer(page,{...local,clientHeight:676},surface,viewport,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA));
  assert.throws(()=>calibrateNativeDragPointer(page,{...local,height:677},surface,viewport,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA));
  assert.throws(()=>calibrateNativeDragPointer(page,{...local,backingHeight:676},surface,viewport,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA));
  assert.throws(()=>calibrateNativeDragPointer(page,local,surface,viewport,{x:-260,y:70},PAIRED_DRAG_DELTA));
});

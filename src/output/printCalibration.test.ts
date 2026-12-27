import { describe, expect, it } from "vitest";
import {calculatePrintCalibration,capturePrintCalibration,readPrintCalibrationState,savePrintCalibrationProfile,
  setDefaultPrintCalibration,removePrintCalibrationProfile,type PrintCalibrationResult} from "./printCalibration";

const value = <T>(result:PrintCalibrationResult<T>)=> {
  if(!result.ok)throw Error(result.error);
  return result.value;
};
const measured={targetMm:180,measuredXmm:179.2,measuredYmm:180.2};

describe("#1786 device-local print calibration",()=>{
  it("computes independent unrounded factors from the measured lengths",()=>{
    const factors=value(calculatePrintCalibration(measured));
    expect(factors.x).toBe(180/179.2);expect(factors.y).toBe(180/180.2);
    expect(factors.x*100).toBeCloseTo(100.44642857,7);expect(factors.y*100).toBeCloseTo(99.8890122,7);
    expect(factors.x*measured.measuredXmm).toBeCloseTo(180,12);
    expect(factors.y*measured.measuredYmm).toBeCloseTo(180,12);
  });
  it.each([0,-1,NaN,Infinity,-Infinity,"180",undefined,null])("rejects invalid measurements %s on all axes",bad=>{
    for(const field of Object.keys(measured)) expect(calculatePrintCalibration({...measured,[field]:bad})).toEqual({ok:false,error:"invalid-measurement"});
  });
  it.each([{...measured,measuredXmm:1},{...measured,measuredYmm:1000},
    {targetMm:Number.MAX_VALUE,measuredXmm:1,measuredYmm:Number.MIN_VALUE}])("rejects extreme factors without rounding",input=>{
    expect(calculatePrintCalibration(input)).toEqual({ok:false,error:"extreme-factor"});
  });
  it("supports explicit default, immutable one-export snapshot, rename and removal",()=>{
    const empty=readPrintCalibrationState(undefined);
    const first=value(savePrintCalibrationProfile(empty,"p1",{name:"Brother 自宅",measurements:measured},"create"));
    expect(first.defaultProfileId).toBeNull();
    const second=value(savePrintCalibrationProfile(first,"p2",{name:"コンビニ",measurements:{targetMm:180,measuredXmm:181,measuredYmm:180}},"create"));
    const selected=value(setDefaultPrintCalibration(second,"p1"));
    const captured=capturePrintCalibration(selected,"p1")!;
    expect(Object.isFrozen(captured)).toBe(true);expect(Object.isFrozen(captured.factors)).toBe(true);
    expect(capturePrintCalibration(selected,null)).toBeNull();
    expect(capturePrintCalibration(selected,"p2")?.id).toBe("p2");
    expect(selected.defaultProfileId).toBe("p1");
    const edited=value(savePrintCalibrationProfile(selected,"p1",{name:"Brother 新設定",measurements:{...measured,measuredXmm:178}},"edit"));
    expect(edited.defaultProfileId).toBe("p1");
    expect(capturePrintCalibration(edited,"p1")!.name).toBe("Brother 新設定");
    expect(captured.name).toBe("Brother 自宅");expect(captured.factors.x).toBe(180/179.2);
    const removed=value(removePrintCalibrationProfile(edited,"p1"));
    expect(removed.defaultProfileId).toBeNull();expect(removed.profiles.map(p=>p.id)).toEqual(["p2"]);
    expect(capturePrintCalibration(removed,"p1")).toBeNull();
    expect(setDefaultPrintCalibration(removed,"p1")).toEqual({ok:false,error:"missing-profile"});
    expect(readPrintCalibrationState(JSON.parse(JSON.stringify(removed)))).toEqual(removed);
  });
  it("rejects empty names, duplicate normalized names and ambiguous identity",()=>{
    const state=value(savePrintCalibrationProfile(readPrintCalibrationState(null),"p1",{name:" Café ",measurements:measured},"create"));
    expect(savePrintCalibrationProfile(state,"p2",{name:"CAFE\u0301",measurements:measured},"create")).toEqual({ok:false,error:"duplicate-name"});
    expect(savePrintCalibrationProfile(state,"p2",{name:"  ",measurements:measured},"create")).toEqual({ok:false,error:"invalid-name"});
    expect(savePrintCalibrationProfile(state,"p1",{name:"Other",measurements:measured},"create")).toEqual({ok:false,error:"duplicate-id"});
    expect(savePrintCalibrationProfile(state,"missing",{name:"Other",measurements:measured},"edit")).toEqual({ok:false,error:"missing-profile"});
  });
  it("recovery rejects corrupt stored values without discarding independent profiles or deriving a default",()=>{
    const one=value(savePrintCalibrationProfile(readPrintCalibrationState(null),"p1",{name:"One",measurements:measured},"create"));
    const both=value(savePrintCalibrationProfile(one,"p2",{name:"Two",measurements:measured},"create"));
    const state=value(setDefaultPrintCalibration(both,"p1"));
    const [p1,p2]=state.profiles;
    const corrupt={...p1,factors:{x:2,y:2}};
    expect(readPrintCalibrationState({...state,profiles:[corrupt,p2]})).toEqual({version:1,profiles:[p2],defaultProfileId:null});
    expect(readPrintCalibrationState({...state,profiles:[p1,corrupt,p2]})).toEqual({version:1,profiles:[p2],defaultProfileId:null});
    expect(readPrintCalibrationState({...state,profiles:[p1,{...p2,name:"ONE"}]})).toEqual(readPrintCalibrationState(null));
    expect(readPrintCalibrationState({...state,version:99})).toEqual(readPrintCalibrationState(null));
  });
});

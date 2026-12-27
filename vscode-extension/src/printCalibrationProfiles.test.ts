import {describe,expect,it,vi} from "vitest";
import {createPrintCalibrationProfiles,PRINT_CALIBRATION_STATE_KEY} from "./printCalibrationProfiles";

describe("#1786 local profile persistence",()=>{
  const draft={name:"Brother 自宅",measurements:{targetMm:180,measuredXmm:179.2,measuredYmm:180.2}};
  it("serializes source-independent changes, persists explicit default and reads snapshots without writing",async()=>{
    let saved:unknown;
    const storage={get:vi.fn(()=>saved),update:vi.fn(async(key:string,value:unknown)=>{
      expect(key).toBe(PRINT_CALIBRATION_STATE_KEY);await Promise.resolve();saved=JSON.parse(JSON.stringify(value));
    })};
    let next=0;
    const owner=createPrintCalibrationProfiles(storage,()=>String(++next));
    expect(owner.state().defaultProfileId).toBeNull();
    await Promise.all([owner.create(draft),owner.create({...draft,name:"コンビニA4"})]);
    expect(owner.state().profiles.map(p=>p.id)).toEqual(["1","2"]);
    expect(await owner.setDefault("1")).toMatchObject({ok:true});
    const snapshot=owner.capture("1")!;
    const restarted=createPrintCalibrationProfiles(storage);
    expect(restarted.state().defaultProfileId).toBe("1");
    const writes=storage.update.mock.calls.length;
    expect(restarted.capture(null)).toBeNull();
    expect(restarted.capture("2")?.id).toBe("2");
    expect(storage.update).toHaveBeenCalledTimes(writes);
    await restarted.edit("1",{...draft,name:"自宅 新設定"});
    expect(restarted.state().defaultProfileId).toBe("1");
    expect(snapshot.name).toBe(draft.name);
    await restarted.remove("1");
    expect(restarted.state().defaultProfileId).toBeNull();
    expect(restarted.capture("1")).toBeNull();
  });
  it("captures the explicitly submitted values before queued persistence",async()=>{
    let saved:unknown;
    const storage={get:()=>saved,update:async(_key:string,value:unknown)=>{saved=value;}};
    const owner=createPrintCalibrationProfiles(storage,()=>"snapshot");
    const submitted={name:"Original",measurements:{...draft.measurements}};
    const creating=owner.create(submitted);
    submitted.name="Not submitted";
    submitted.measurements.measuredXmm=170;
    await creating;
    expect(owner.capture("snapshot")).toMatchObject({name:"Original",measurements:{measuredXmm:179.2}});
  });
  it("a rejected write does not poison a later update; invalid selection cannot become a default",async()=>{
    let saved:unknown;
    const storage={get:()=>saved,update:vi.fn(async(_key:string,value:unknown)=>{saved=value;})};
    storage.update.mockRejectedValueOnce(new Error("disk"));
    const owner=createPrintCalibrationProfiles(storage,()=>"id");
    await expect(owner.create(draft)).rejects.toThrow("disk");
    expect(await owner.setDefault("id")).toEqual({ok:false,error:"missing-profile"});
    expect(await owner.create(draft)).toMatchObject({ok:true});
    expect(owner.state().profiles).toHaveLength(1);
    expect(owner.state().defaultProfileId).toBeNull();
  });
});

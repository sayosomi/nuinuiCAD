import { randomUUID } from "node:crypto";
import {
  capturePrintCalibration, readPrintCalibrationState, removePrintCalibrationProfile, savePrintCalibrationProfile,
  setDefaultPrintCalibration, type PrintCalibrationMeasurements, type PrintCalibrationResult, type PrintCalibrationState
} from "../../src/output/printCalibration";

/** Host globalState is device-local unless explicitly opted into Settings
 * Sync. Never register this key for sync, nor use workspace state. */
export const PRINT_CALIBRATION_STATE_KEY = "nuinuiCAD.localPrintCalibration.v1";

type Storage = {
  get(key: string): unknown;
  update(key: string, value: unknown): Thenable<void>;
};
type Draft = {name:string;measurements:PrintCalibrationMeasurements};
const captureDraft = (draft:Draft):Draft => ({name:draft.name,measurements:{...draft.measurements}});

export const createPrintCalibrationProfiles = (storage:Storage,newId:()=>string=randomUUID) => {
  const state = () => readPrintCalibrationState(storage.get(PRINT_CALIBRATION_STATE_KEY));
  // Serialize read/modify/write operations so rapid edits do not overwrite
  // a different profile or an explicitly changed default.
  let tail:Promise<unknown>=Promise.resolve();
  const mutate = (change:(before:PrintCalibrationState)=>PrintCalibrationResult<PrintCalibrationState>) => {
    const operation=tail.then(async()=>{
      const result=change(state());
      if(result.ok)await storage.update(PRINT_CALIBRATION_STATE_KEY,result.value);
      return result;
    });
    tail=operation.catch(()=>undefined);
    return operation;
  };
  return {
    state,
    create:(draft:Draft)=>{
      const captured=captureDraft(draft);
      return mutate(before=>savePrintCalibrationProfile(before,newId(),captured,"create"));
    },
    edit:(id:string,draft:Draft)=>{
      const captured=captureDraft(draft);
      return mutate(before=>savePrintCalibrationProfile(before,id,captured,"edit"));
    },
    remove:(id:string)=>mutate(before=>removePrintCalibrationProfile(before,id)),
    setDefault:(id:string|null)=>mutate(before=>setDefaultPrintCalibration(before,id)),
    capture:(id:string|null)=>capturePrintCalibration(state(),id)
  };
};

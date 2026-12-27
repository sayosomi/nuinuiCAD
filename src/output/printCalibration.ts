/** Printer compensation is an export-only, device-local value. Never attach
 * this to a drawing, layout, canonical output plan or shared document. */
export type PrintCalibrationMeasurements = Readonly<{
  targetMm: number;
  measuredXmm: number;
  measuredYmm: number;
}>;

export type PrintCalibrationFactors = Readonly<{ x: number; y: number }>;

export type PrintCalibrationProfile = Readonly<{
  id: string;
  name: string;
  measurements: PrintCalibrationMeasurements;
  factors: PrintCalibrationFactors;
}>;

export type PrintCalibrationState = Readonly<{
  version: 1;
  profiles: readonly PrintCalibrationProfile[];
  defaultProfileId: string | null;
}>;

export type PrintCalibrationError = "invalid-measurement" | "extreme-factor" | "invalid-name" |
  "duplicate-name" | "duplicate-id" | "missing-profile";

export type PrintCalibrationResult<T> = { ok: true; value: T } | { ok: false; error: PrintCalibrationError };

const emptyState = (): PrintCalibrationState => ({version:1,profiles:[],defaultProfileId:null});
const validNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const nameIdentity = (name: string) => name.normalize("NFC").trim().toLowerCase();

export const printCalibrationFactorBounds = {min:0.5,max:2} as const;

export const calculatePrintCalibration = (input: unknown): PrintCalibrationResult<PrintCalibrationFactors> => {
  const measurement = record(input);
  if (!validNumber(measurement?.targetMm) || !validNumber(measurement?.measuredXmm) ||
      !validNumber(measurement?.measuredYmm)) return {ok:false,error:"invalid-measurement"};
  const x = measurement.targetMm / measurement.measuredXmm;
  const y = measurement.targetMm / measurement.measuredYmm;
  const admissible = (factor: number) => Number.isFinite(factor) &&
    factor >= printCalibrationFactorBounds.min && factor <= printCalibrationFactorBounds.max;
  return admissible(x) && admissible(y) ? {ok:true,value:{x,y}} : {ok:false,error:"extreme-factor"};
};

const savedProfile = (input: unknown): PrintCalibrationProfile | undefined => {
  const profile = record(input), measurement = record(profile?.measurements), factors = record(profile?.factors);
  if (typeof profile?.id !== "string" || !profile.id.trim() || typeof profile.name !== "string" || !profile.name.trim() ||
      !validNumber(measurement?.targetMm) || !validNumber(measurement?.measuredXmm) || !validNumber(measurement?.measuredYmm)) return undefined;
  const calculated = calculatePrintCalibration(measurement);
  if (!calculated.ok || factors?.x !== calculated.value.x || factors.y !== calculated.value.y) return undefined;
  return {id:profile.id,name:profile.name.normalize("NFC").trim(),
    measurements:{targetMm:measurement.targetMm,measuredXmm:measurement.measuredXmm,measuredYmm:measurement.measuredYmm},
    factors:calculated.value};
};

/** Malformed profiles and ambiguous IDs/names fail closed. Never infer a
 * default from list order, nor restore a corrupt stored factor. */
export const readPrintCalibrationState = (input: unknown): PrintCalibrationState => {
  const state = record(input);
  if (state?.version !== 1 || !Array.isArray(state.profiles)) return emptyState();
  const candidates = state.profiles.flatMap(profile => {
    const valid = savedProfile(profile);
    return valid ? [valid] : [];
  });
  const ids = new Map<string, number>(), names = new Map<string,number>();
  for (const entry of state.profiles) {
    const profile=record(entry);
    if (typeof profile?.id==="string") ids.set(profile.id,(ids.get(profile.id)??0)+1);
    if (typeof profile?.name==="string") {
      const name = nameIdentity(profile.name);
      names.set(name,(names.get(name)??0)+1);
    }
  }
  const profiles = candidates.filter(profile => ids.get(profile.id)===1 && names.get(nameIdentity(profile.name))===1);
  return {version:1,profiles,
    defaultProfileId: typeof state.defaultProfileId==="string" && profiles.some(profile => profile.id===state.defaultProfileId) ? state.defaultProfileId : null};
};

export const savePrintCalibrationProfile = (
  state: PrintCalibrationState, id: string, draft: {name:string;measurements:PrintCalibrationMeasurements}, mode:"create"|"edit"
): PrintCalibrationResult<PrintCalibrationState> => {
  const existing = state.profiles.find(profile => profile.id===id);
  if (mode==="create" && existing) return {ok:false,error:"duplicate-id"};
  if (mode==="edit" && !existing) return {ok:false,error:"missing-profile"};
  if (!id.trim()) return {ok:false,error:"duplicate-id"};
  const name = draft.name.normalize("NFC").trim();
  if (!name) return {ok:false,error:"invalid-name"};
  if (state.profiles.some(profile=>profile.id!==id && nameIdentity(profile.name)===nameIdentity(name))) return {ok:false,error:"duplicate-name"};
  const factors=calculatePrintCalibration(draft.measurements);
  if(!factors.ok)return factors;
  const profile: PrintCalibrationProfile = {id,name,measurements:{...draft.measurements},factors:factors.value};
  return {ok:true,value:{...state,profiles:existing
    ? state.profiles.map(current=>current.id===id?profile:current) : [...state.profiles,profile]}};
};

export const removePrintCalibrationProfile = (state:PrintCalibrationState,id:string):PrintCalibrationResult<PrintCalibrationState> =>
  !state.profiles.some(profile=>profile.id===id) ? {ok:false,error:"missing-profile"} :
    {ok:true,value:{...state,profiles:state.profiles.filter(profile=>profile.id!==id),
      defaultProfileId:state.defaultProfileId===id?null:state.defaultProfileId}};

export const setDefaultPrintCalibration = (state:PrintCalibrationState,id:string|null):PrintCalibrationResult<PrintCalibrationState> =>
  id!==null&&!state.profiles.some(profile=>profile.id===id) ? {ok:false,error:"missing-profile"} :
    {ok:true,value:{...state,defaultProfileId:id}};

/** The selection is read-only; an export never changes the default. Return
 * a detached, immutable value to fix ID/name/measurements/factors for the
 * single export even if the settings change during the save dialog. */
export const capturePrintCalibration = (state:PrintCalibrationState,id:string|null):PrintCalibrationProfile|null => {
  const profile=state.profiles.find(candidate=>candidate.id===id);
  return profile ? Object.freeze({...profile,measurements:Object.freeze({...profile.measurements}),
    factors:Object.freeze({...profile.factors})}) : null;
};

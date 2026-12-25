import type {GeometryInputTarget} from "../types/geometry";
import type {NativeScheduleEvent} from "../node/nativeScheduleReceipt";
type LoopEnter=Extract<NativeScheduleEvent,{kind:"loopEnter"}>;
type Member=LoopEnter["members"][number]["value"];
export const nativeGeometryTargetIdentity=(target:GeometryInputTarget|{kind:"rangeNumber";value:number}):Member|undefined=>{
  if(target.kind==="drawable"||target.kind==="geometryValue"){
    const common={geometryType:target.geometryType,pointKey:target.pointKey??null,stagePath:target.stagePath?[...target.stagePath]:null};
    return target.kind==="drawable"?{kind:"drawable",elementId:target.elementId,...common}:{kind:"geometryValue",occurrence:target.occurrence,...common};
  }
  if(target.kind==="coordinate")return {kind:"coordinate",anchor:target.anchor};
  if(target.kind==="rangeNumber")return {kind:"number",value:target.value};
  if(target.kind==="geometryValueMap"){
    const source=nativeGeometryTargetIdentity(target.source);return source&&{kind:"geometryValueMap",occurrence:target.occurrence,
      binderId:target.binderId,geometryType:target.geometryType,pointKey:target.pointKey??null,source};
  }
  return undefined;
};


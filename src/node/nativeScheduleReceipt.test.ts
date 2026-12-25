import {expect,it} from "vitest";
import {parseNativeScheduleReceipt} from "./nativeScheduleReceipt";
const enter={kind:"loopEnter",invocationId:0,templateForGroupId:"L",runtimeForGroupId:"L",ancestorOccurrencePath:[],iterationBindingId:"binding:iteration:L",
  source:{kind:"collection",valueId:"values",elementValueType:{kind:"optional",valueType:{kind:"point"}}},members:[
    {ordinal:0,variableValue:0,value:{kind:"explicitNone"}},{ordinal:1,variableValue:1,value:{kind:"unavailable"}}
  ]};
const complete={schemaVersion:1,status:"complete",coverage:["loopInvocation"],events:[enter,{kind:"loopExit",invocationId:0,completed:true}]};
it("#3046 distinguishes a complete receipt from an overflow or an unfinished capture",()=>{
  expect(parseNativeScheduleReceipt(complete)?.status).toBe("complete");
  expect(parseNativeScheduleReceipt({...complete,events:[enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,status:"overflow",events:[enter]})?.status).toBe("overflow");
  expect(parseNativeScheduleReceipt({...complete,schemaVersion:2})).toBeUndefined();
});
it("#3046 rejects invalid order, duplicate runtime invocation and noncanonical member ordinals",()=>{
  const exit={kind:"loopExit",invocationId:0,completed:true};
  expect(parseNativeScheduleReceipt({...complete,events:[exit,enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[enter,exit,{...enter,invocationId:2},{...exit,invocationId:2}]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,members:[enter.members[1],enter.members[0]]},exit]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,ancestorOccurrencePath:[{templateForGroupId:"Other",iterationIndex:0}]},exit]})).toBeUndefined();
});

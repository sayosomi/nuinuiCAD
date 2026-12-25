import {expect,it} from "vitest";
import {parseNativeScheduleReceipt} from "./nativeScheduleReceipt";
const enter={kind:"loopEnter",invocationId:0,templateForGroupId:"L",runtimeForGroupId:"L",ancestorOccurrencePath:[],iterationBindingId:"binding:iteration:L",
  source:{kind:"collection",valueId:"values",elementValueType:{kind:"optional",valueType:{kind:"point"}}},members:[
    {ordinal:0,variableValue:0,value:{kind:"explicitNone"}},{ordinal:1,variableValue:1,value:{kind:"unavailable"}}
  ]};
const frames=[0,1].flatMap(ordinal=>[{kind:"frameEnter",invocationId:0,ordinal},{kind:"frameExit",invocationId:0,ordinal,completed:true}]);
const exit={kind:"loopExit",invocationId:0,completed:true};
const complete={schemaVersion:1,status:"complete",coverage:["loopInvocation","iterationFrame","scalarVersion","scalarCarry","geometryValue","geometryControl","transformation","localScalar","typedCarry","generatedRow","recordFields","moduleDemand"],events:[enter,...frames,exit]};
it("#3046 distinguishes a complete receipt from an overflow or an unfinished capture",()=>{
  expect(parseNativeScheduleReceipt(complete)?.status).toBe("complete");
  expect(parseNativeScheduleReceipt({...complete,events:[enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,status:"overflow",events:[enter]})?.status).toBe("overflow");
  expect(parseNativeScheduleReceipt({...complete,schemaVersion:2})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,coverage:["loopInvocation"]})).toBeUndefined();
});
it("#3046 rejects invalid order, duplicate runtime invocation and noncanonical member ordinals",()=>{
  expect(parseNativeScheduleReceipt({...complete,events:[exit,enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[enter,...frames,exit,{...enter,invocationId:6},...frames.map(frame=>({...frame,invocationId:6})),{...exit,invocationId:6}]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,members:[enter.members[1],enter.members[0]]},...frames,exit]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,ancestorOccurrencePath:[{templateForGroupId:"Other",iterationIndex:0}]},...frames,exit]})).toBeUndefined();
});

it("#3046 refuses a malformed coordinate target even inside a valid receipt",()=>{
  const changed={...enter,members:[{ordinal:0,variableValue:0,value:{kind:"coordinate",anchor:{completelyWrong:true}}},enter.members[1]]};
  expect(parseNativeScheduleReceipt({...complete,events:[changed,...frames,exit]})).toBeUndefined();
  const valid={...changed,members:[{ordinal:0,variableValue:0,value:{kind:"coordinate",anchor:{mode:"coordinate",x:2,y:3}}},enter.members[1]]};
  expect(parseNativeScheduleReceipt({...complete,events:[valid,...frames,exit]})).toBeDefined();
});

it("#2941 rejects noncanonical, conflicting or misplaced demand facts",()=>{
  const fact={kind:"moduleDemand",owner:"L",ordinal:1,key:"module-index:selector",selection:"0"};
  const parse=(...events:unknown[])=>parseNativeScheduleReceipt({...complete,events:[...complete.events,...events]});
  expect(parse(fact)).toBeDefined();
  for(const selection of ["","1.0","-1","0.5","01","9007199254740992","NaN"])
    expect(parse({...fact,selection})).toBeUndefined();
  for(const invalid of [{owner:null},{owner:""},{ordinal:-1},{ordinal:1.5},{key:"module-index:"},{extra:true}])
    expect(parse({...fact,...invalid})).toBeUndefined();
  expect(parse(fact,{...fact,selection:"1"})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[enter,fact,...frames,exit]})).toBeUndefined();
});
